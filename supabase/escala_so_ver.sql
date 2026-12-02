-- Escala só para ver (02/12/2026, pedido do dono: logins do RH — Cristina, Manuelle e DiversaRH — que veem a escala
-- de todas as casas, "por enquanto somente as escalas", sem mudar nada).
-- operacao_pessoas.escala_so_ver = a pessoa (papel 'lider', entra por /colaboradores) vê todos os grupos da escala,
-- inclusive casas novas, e o ponto deles; o banco recusa qualquer gravação dela nas tabelas da escala (gatilho
-- escala_so_ver_guarda), venha da tela ou de outra função. Na tela (components/EscalaLider.tsx) a grade abre sem a
-- edição, sem as compensas e sem o apelido; o PDF e os avisos da lei continuam.
alter table public.operacao_pessoas add column if not exists escala_so_ver boolean not null default false;

create or replace function public.escala_so_ver(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select bool_or(escala_so_ver) from public.operacao_pessoas where user_id = p_user and ativo), false)
$$;
revoke execute on function public.escala_so_ver(uuid) from public, anon;
grant execute on function public.escala_so_ver(uuid) to authenticated;

create or replace function public.escala_so_ver_eu()
returns boolean language sql stable security definer set search_path = public as $$
  select public.escala_so_ver(auth.uid())
$$;
revoke execute on function public.escala_so_ver_eu() from public, anon;
grant execute on function public.escala_so_ver_eu() to authenticated;

-- Grupos: sócio e "só ver" = todos; líder = os setores dele + as casas inteiras dele
create or replace function public.escala_grupos_do(p_user uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when public.rhid_pode_ver(p_user) or public.escala_so_ver(p_user)
    then (select coalesce(array_agg(id), '{}') from public.escala_grupos where arquivado_em is null)
    else (select coalesce(array_agg(distinct g.id), '{}') from public.escala_grupos g
          join public.operacao_pessoas o on o.user_id = p_user and o.ativo
          where g.arquivado_em is null
            and (exists (select 1 from public.escala_lideres l where l.pessoa_id = o.id and l.grupo_id = g.id and l.arquivado_em is null)
              or exists (select 1 from public.escala_lideres_locais ll where ll.pessoa_id = o.id and ll.local = g.local and ll.arquivado_em is null)))
  end
$$;

-- Quem só vê também abre a página Escala (middleware e topo simples usam esta função)
create or replace function public.escala_eh_lider(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.escala_lideres l join public.operacao_pessoas o on o.id = l.pessoa_id
                 where o.user_id = p_user and o.ativo and l.arquivado_em is null)
      or exists (select 1 from public.escala_lideres_locais ll join public.operacao_pessoas o on o.id = ll.pessoa_id
                 where o.user_id = p_user and o.ativo and ll.arquivado_em is null)
      or public.escala_so_ver(p_user)
$$;

-- A trava: quem só vê não grava nada na escala
create or replace function public.escala_so_ver_guarda()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.escala_so_ver(auth.uid()) then
    raise exception 'Seu acesso à escala é só para ver.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['escala_apelidos', 'escala_compensacoes_ajustes', 'escala_compensas', 'escala_extras', 'escala_feriados',
    'escala_grupos', 'escala_lideres', 'escala_lideres_locais', 'escala_membros', 'escala_planejada', 'escala_setores_ordem',
    'rhid_escala_ordem'] loop
    execute format('drop trigger if exists escala_so_ver_guarda on public.%I', t);
    execute format('create trigger escala_so_ver_guarda before insert or update on public.%I for each row execute function public.escala_so_ver_guarda()', t);
  end loop;
end $$;
