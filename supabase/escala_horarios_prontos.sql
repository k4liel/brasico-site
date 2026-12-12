-- Horários prontos da escala, por casa (12/12/2026, pedido do dono: "quero poder criar e excluir esses horários,
-- e cada casa terá seus próprios horários pré-definidos").
-- Antes eram fixos no código (HORARIOS_FIXOS em components/EscalaPlanejada.tsx) e iguais para todas as casas, mais os
-- 8 horários mais usados da tela. Agora a janelinha do bloquinho mostra só os horários prontos da casa da pessoa.
-- Carga inicial: os 5 horários fixos em todas as casas, com a saída 1 hora mais tarde (na escala nova, com a semana
-- de 42 h e 2 folgas, cada dia de trabalho tem 1 hora a mais).
-- `casa` = id de lib/escala/casas.ts (filha-da-lua, sempre-vivo, cicchetti-centro…). Nada se apaga: excluir = arquivar
-- (quem e quando ficam na própria linha: criado_por/criado_em e arquivado_por/arquivado_em).

create table if not exists public.escala_horarios_prontos (
  id bigserial primary key,
  casa text not null,
  entrada text not null check (entrada ~ '^\d{2}:\d{2}$'),
  saida text not null check (saida ~ '^\d{2}:\d{2}$'),
  intervalo text check (intervalo is null or intervalo ~ '^\d{2}:\d{2}-\d{2}:\d{2}$'),
  criado_em timestamptz not null default now(),
  criado_por uuid,
  arquivado_em timestamptz,
  arquivado_por uuid
);
create unique index if not exists escala_horarios_prontos_unico
  on public.escala_horarios_prontos (casa, entrada, saida, coalesce(intervalo, '')) where arquivado_em is null;
alter table public.escala_horarios_prontos enable row level security;
revoke all on public.escala_horarios_prontos from anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'acesso_guarda' and tgrelid = 'public.escala_horarios_prontos'::regclass) then
    create trigger acesso_guarda before insert or delete or update on public.escala_horarios_prontos for each row execute function public.acesso_guarda('rh');
    create trigger escala_so_ver_guarda before insert or update on public.escala_horarios_prontos for each row execute function public.escala_so_ver_guarda();
    create trigger escala_horarios_prontos_sem_exclusao before delete on public.escala_horarios_prontos for each row execute function public.bloquear_exclusao();
    create trigger escala_horarios_prontos_sem_truncate before truncate on public.escala_horarios_prontos for each statement execute function public.bloquear_exclusao();
  end if;
end $$;

-- A casa de um local da grade (o mesmo que casaDoLocal em lib/escala/casas.ts)
create or replace function public.escala_casa_do_local(p_local text)
returns text language sql immutable set search_path = public as $$
  select case lower(trim(coalesce(p_local, '')))
    when 'filha da lua' then 'filha-da-lua'
    when 'sempre vivo' then 'sempre-vivo'
    when 'filho do vento' then 'filho-do-vento'
    when 'cicchetti pipa' then 'cicchetti-centro'
    when 'cicchetti centro' then 'cicchetti-centro'
    when 'cicchetti ponta negra' then 'cicchetti-ponta-negra'
    when 'cicchetti joão pessoa' then 'cicchetti-joao-pessoa'
    when 'cicchetti joao pessoa' then 'cicchetti-joao-pessoa'
    else 'outras-casas' end
$$;

-- Quem mexe nos horários de uma casa: sócio, ou quem lidera algum grupo da escala dessa casa
create or replace function public.escala_horarios_pode(p_user uuid, p_casa text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.rhid_pode_ver(p_user)
      or (not public.escala_so_ver(p_user) and exists (
            select 1 from public.escala_grupos g
             where g.id = any(public.escala_grupos_do(p_user)) and public.escala_casa_do_local(g.local) = p_casa))
$$;

-- Lista (quem vê a escala): os horários ativos de todas as casas
create or replace function public.escala_horarios_prontos_lista()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.rhid_pode_ver(auth.uid()) or public.escala_eh_lider(auth.uid())) then
    raise exception 'Sem acesso à escala.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'casa', casa, 'entrada', entrada, 'saida', saida, 'intervalo', intervalo)
                                    order by casa, entrada, saida)
                     from public.escala_horarios_prontos where arquivado_em is null), '[]'::jsonb);
end $$;

create or replace function public.escala_horario_pronto_criar(p_casa text, p_entrada text, p_saida text, p_intervalo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_int text := nullif(trim(coalesce(p_intervalo, '')), '');
begin
  if not public.escala_horarios_pode(auth.uid(), p_casa) then
    raise exception 'Só quem monta a escala desta casa cria horários prontos.' using errcode = '42501';
  end if;
  if coalesce(p_entrada, '') !~ '^\d{2}:\d{2}$' or coalesce(p_saida, '') !~ '^\d{2}:\d{2}$' then raise exception 'Horário inválido.'; end if;
  if v_int is not null and v_int !~ '^\d{2}:\d{2}-\d{2}:\d{2}$' then raise exception 'Descanso inválido.'; end if;
  select id into v_id from public.escala_horarios_prontos
   where casa = p_casa and entrada = p_entrada and saida = p_saida and coalesce(intervalo, '') = coalesce(v_int, '') and arquivado_em is null;
  if v_id is not null then return v_id; end if;
  insert into public.escala_horarios_prontos (casa, entrada, saida, intervalo, criado_por)
  values (p_casa, p_entrada, p_saida, v_int, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.escala_horario_pronto_arquivar(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_casa text;
begin
  select casa into v_casa from public.escala_horarios_prontos where id = p_id and arquivado_em is null;
  if v_casa is null then return; end if;
  if not public.escala_horarios_pode(auth.uid(), v_casa) then
    raise exception 'Só quem monta a escala desta casa exclui horários prontos.' using errcode = '42501';
  end if;
  update public.escala_horarios_prontos set arquivado_em = now(), arquivado_por = auth.uid() where id = p_id;
end $$;

revoke execute on function public.escala_horarios_pode(uuid, text) from public, anon;
revoke execute on function public.escala_horarios_prontos_lista() from public, anon;
revoke execute on function public.escala_horario_pronto_criar(text, text, text, text) from public, anon;
revoke execute on function public.escala_horario_pronto_arquivar(bigint) from public, anon;
grant execute on function public.escala_horarios_prontos_lista() to authenticated;
grant execute on function public.escala_horario_pronto_criar(text, text, text, text) to authenticated;
grant execute on function public.escala_horario_pronto_arquivar(bigint) to authenticated;

-- Carga inicial: os horários fixos de antes (14:00–22:20, 07:00–19:00, 08:00–20:00, 10:00–18:20, 17:00–05:00),
-- com a saída 1 hora mais tarde, em todas as casas
insert into public.escala_horarios_prontos (casa, entrada, saida, intervalo)
select c.casa, h.entrada, h.saida, h.intervalo
  from unnest(array['filha-da-lua', 'sempre-vivo', 'filho-do-vento', 'cicchetti-centro', 'cicchetti-ponta-negra',
                    'cicchetti-joao-pessoa', 'outras-casas']) as c(casa)
 cross join (values ('14:00', '23:20', '17:00-18:00'),
                    ('07:00', '20:00', '12:00-13:00'),
                    ('08:00', '21:00', '12:00-13:00'),
                    ('10:00', '19:20', '13:00-14:00'),
                    ('17:00', '06:00', '22:00-23:00')) as h(entrada, saida, intervalo)
 where not exists (select 1 from public.escala_horarios_prontos x where x.casa = c.casa and x.arquivado_em is null);
