-- Base das unidades (19/12/2026, pedido do dono: estrutura para várias casas). Etapa 1 da reestruturação.
--
-- Um cadastro único das casas, por trás das telas: nenhuma tela de hoje lê estas tabelas e nenhuma regra de acesso
-- antiga muda. Serve de base para a ficha de cada casa, a área do franqueado e as travas por casa.
--   organizacoes          quem opera as casas (o grupo, a franqueadora, cada franqueado)
--   organizacao_empresas  os CNPJs de cada organização
--   unidades              as casas; cada hotel junto com o seu restaurante (partes)
--   unidade_empresas      casa x CNPJ x papel (quem vende, quem compra, quem registra a equipe)
--   unidade_ids_externos  o nome ou código da casa em cada sistema (TOTVS, PMS, Escala, menus, avaliações...)
--   papeis, vinculos      quem tem qual papel em qual casa ou organização, com começo e fim
--   unidades_historico    toda mudança nas tabelas acima
-- Os dados (CNPJs, códigos) ficam fora do GitHub: privado/multiunidade/unidades_carga.sql.
--
-- Quem vê: os administradores (acessos.tipo = 'admin') veem tudo; as outras pessoas, só as casas dos seus vínculos.
-- As anotações internas (observacao, fonte) não saem pela API: por isso `select *` é recusado; peça as colunas.
-- Ninguém grava pela API: por enquanto só pelo SQL, e a trava recusa quem não é administrador. Nada se apaga (fim do vínculo = `fim`; casa fechada = `encerrada_em`).
-- Prova automática do isolamento: supabase/unidades_prova.sql (select * from provas.unidades_isolamento()).

create table if not exists public.organizacoes (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  nome text not null,
  tipo text not null check (tipo in ('grupo', 'franqueadora', 'franqueado', 'desligada')),
  pertence_a text references public.organizacoes(id),
  observacao text,
  criado_em timestamptz not null default now(),
  check (pertence_a is distinct from id)
);

create table if not exists public.organizacao_empresas (
  cnpj text primary key check (cnpj ~ '^\d{14}$'),
  organizacao_id text not null references public.organizacoes(id),
  nome text not null,
  uf text check (uf ~ '^[A-Z]{2}$'),
  situacao text not null default 'ativa' check (situacao in ('ativa', 'baixada', 'desligada')),
  observacao text,
  criado_em timestamptz not null default now()
);

create table if not exists public.unidades (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  nome text not null,
  nome_curto text not null,
  partes text[] not null check (cardinality(partes) > 0 and partes <@ array['hotel', 'restaurante', 'producao']),
  cidade text not null,
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  municipio_ibge text not null check (municipio_ibge ~ '^\d{7}$'),
  organizacao_id text not null references public.organizacoes(id),
  franqueadora_id text references public.organizacoes(id),
  aberta_em date,
  encerrada_em date,
  ordem integer not null,
  observacao text,
  criado_em timestamptz not null default now(),
  check (encerrada_em is null or aberta_em is null or encerrada_em >= aberta_em)
);

create table if not exists public.unidade_empresas (
  id bigint generated always as identity primary key,
  unidade_id text not null references public.unidades(id),
  cnpj text not null references public.organizacao_empresas(cnpj),
  papel text not null check (papel in ('vende', 'compra', 'registra_equipe', 'nota_da_producao')),
  situacao text not null default 'confirmado' check (situacao in ('confirmado', 'a_confirmar')),
  desde date,
  ate date,
  fonte text not null,
  observacao text,
  check (ate is null or desde is null or ate >= desde)
);
create unique index if not exists unidade_empresas_vigente on public.unidade_empresas (unidade_id, cnpj, papel) where ate is null;
create index if not exists unidade_empresas_cnpj on public.unidade_empresas (cnpj);

create table if not exists public.unidade_ids_externos (
  id bigint generated always as identity primary key,
  sistema text not null check (sistema ~ '^[a-z_]+$'),
  codigo text not null,
  unidade_id text not null references public.unidades(id),
  parte text check (parte in ('hotel', 'restaurante', 'producao')),
  cnpj text references public.organizacao_empresas(cnpj),
  desde date,
  ate date,
  observacao text,
  check (ate is null or desde is null or ate >= desde)
);
create unique index if not exists unidade_ids_vigente on public.unidade_ids_externos (sistema, codigo) where ate is null;
create index if not exists unidade_ids_unidade on public.unidade_ids_externos (unidade_id);

-- Papéis no Brasico. `perfil_na_unidade` = o perfil correspondente no sistema de gestão da unidade feito pela Camila
-- (op_joao_pessoa.perfis), para as duas partes falarem a mesma língua. O administrador não tem vínculo: vale `acessos`.
create table if not exists public.papeis (
  id text primary key,
  nome text not null,
  descricao text not null,
  perfil_na_unidade text,
  ordem integer not null
);
insert into public.papeis (id, nome, descricao, perfil_na_unidade, ordem) values
  ('administrador', 'Administrador', 'Vê e muda tudo, em todas as casas. Vem da página Usuários (tipo admin).', 'admin', 1),
  ('equipe_central', 'Equipe central', 'Trabalha para uma organização inteira e enxerga as casas dela.', 'franqueadora', 2),
  ('franqueado', 'Franqueado', 'Dono da casa franqueada. Enxerga só a casa dele.', 'franqueado', 3),
  ('gerente', 'Gerente', 'Cuida de uma casa. Enxerga só essa casa.', 'gestor', 4),
  ('funcionario', 'Funcionário', 'Trabalha numa casa. Enxerga só essa casa.', null, 5)
on conflict (id) do nothing;

create table if not exists public.vinculos (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  papel text not null references public.papeis(id),
  unidade_id text references public.unidades(id),
  organizacao_id text references public.organizacoes(id),
  inicio date not null default (now() at time zone 'America/Fortaleza')::date,
  fim date,
  observacao text,
  criado_por uuid default public.acesso_usuario(),
  criado_em timestamptz not null default now(),
  check (num_nonnulls(unidade_id, organizacao_id) = 1),
  check (papel <> 'administrador'),
  check (papel <> 'equipe_central' or organizacao_id is not null),
  check (papel not in ('gerente', 'funcionario') or unidade_id is not null),
  check (fim is null or fim >= inicio)
);
create unique index if not exists vinculos_vigente
  on public.vinculos (user_id, papel, coalesce(unidade_id, ''), coalesce(organizacao_id, '')) where fim is null;
create index if not exists vinculos_unidade on public.vinculos (unidade_id) where unidade_id is not null;
create index if not exists vinculos_organizacao on public.vinculos (organizacao_id) where organizacao_id is not null;

create table if not exists public.unidades_historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  antes jsonb,
  depois jsonb,
  por uuid,
  em timestamptz not null default now()
);

create or replace function public.unidades_historico_gravar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.unidades_historico (tabela, depois, por) values (tg_table_name, to_jsonb(new), public.acesso_usuario());
  elsif to_jsonb(old) is distinct from to_jsonb(new) then
    insert into public.unidades_historico (tabela, antes, depois, por) values (tg_table_name, to_jsonb(old), to_jsonb(new), public.acesso_usuario());
  end if;
  return null;
end $$;

-- As casas que uma pessoa enxerga: administrador = todas; vínculo com a casa = ela; vínculo com a organização = as
-- casas operadas por ela. Só a equipe central vê também as franqueadas e as das organizações que pertencem à dela.
create or replace function public.unidades_do(p_user uuid)
returns text[] language sql stable security definer set search_path to 'public' as $$
  with recursive meus as (
    select v.papel, v.unidade_id, v.organizacao_id from public.vinculos v
    where v.user_id = p_user
      and (now() at time zone 'America/Fortaleza')::date between v.inicio and coalesce(v.fim, 'infinity'::date)
  ), orgs as (
    select organizacao_id id from meus where papel = 'equipe_central' and organizacao_id is not null
    union
    select o.id from public.organizacoes o join orgs on o.pertence_a = orgs.id
  )
  select coalesce(array_agg(u.id order by u.ordem), '{}') from public.unidades u
  where public.acesso_eh_admin(p_user)
     or u.id in (select unidade_id from meus where unidade_id is not null)
     or u.organizacao_id in (select organizacao_id from meus where organizacao_id is not null)
     or u.organizacao_id in (select id from orgs)
     or u.franqueadora_id in (select id from orgs)
$$;

create or replace function public.unidades_minhas()
returns text[] language sql stable security definer set search_path to 'public' as $$
  select public.unidades_do(auth.uid())
$$;

create or replace function public.unidade_pode_ver(p_unidade text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_unidade = any(public.unidades_do(public.acesso_usuario())), false)
$$;

-- O código de um sistema vira a casa: unidade_de('totvs_loja', '20', '2026-11-25') = 'ponta-negra'.
create or replace function public.unidade_de(p_sistema text, p_codigo text, p_dia date default null)
returns text language sql stable set search_path to 'public' as $$
  select e.unidade_id from public.unidade_ids_externos e
  where e.sistema = p_sistema and e.codigo = p_codigo
    and coalesce(p_dia, (now() at time zone 'America/Fortaleza')::date)
        between coalesce(e.desde, '-infinity'::date) and coalesce(e.ate, 'infinity'::date)
  limit 1
$$;

-- A equipe de cada casa, sempre na hora (nada copiado): a casa onde a pessoa trabalha vem da Escala; a empresa onde é
-- registrada, do RH (eSocial). Só administradores e quem vê o RH. Nunca devolve o CPF.
create or replace function public.unidade_equipe(p_unidade text default null)
returns table (unidade_id text, local text, setor text, nome text, cargo text, bate_ponto boolean,
               registro_cnpj text, registro_empresa text, registro_unidade text, registro_em_outra_casa boolean, hoje_em text)
language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_user uuid := public.acesso_usuario();
begin
  if (v_user is not null or session_user = 'authenticator')
     and not coalesce(public.acesso_eh_admin(v_user) or public.rhid_pode_ver(v_user), false) then
    raise exception 'Só quem vê o RH pode ver a equipe das casas.' using errcode = '42501';
  end if;
  return query
  with casas as (
    select e.codigo, e.unidade_id uid, u.ordem from public.unidade_ids_externos e join public.unidades u on u.id = e.unidade_id
    where e.sistema = 'escala_local' and e.ate is null
  ), pessoas as (
    select distinct on (g.local, coalesce(nullif(r.cpf, ''), x.cpf, m.cliente_id || ':' || m.pessoa_id))
      g.local lugar, g.setor area, m.cliente_id cli, m.pessoa_id pes, coalesce(nullif(r.cpf, ''), x.cpf) doc,
      coalesce(r.nome, x.nome) quem, coalesce(c.nome, x.cargo) funcao,
      case when m.cliente_id = 0 then x.empresa_id
           else (select left(e.cnpj, 8) from public.rhid_empresas e where e.cliente_id = m.cliente_id limit 1) end raiz
    from public.escala_membros m
    join public.escala_grupos g on g.id = m.grupo_id and g.arquivado_em is null
    left join public.rhid_pessoas r on m.cliente_id <> 0 and r.cliente_id = m.cliente_id and r.id = m.pessoa_id
    left join public.rhid_cargos c on c.cliente_id = r.cliente_id and c.id = r.cargo_id
    left join public.escala_extras x on m.cliente_id = 0 and x.id = m.pessoa_id
    where (m.cliente_id <> 0 and r.situacao = 1 and r.presente) or (m.cliente_id = 0 and x.situacao = 'na_escala')
    order by g.local, coalesce(nullif(r.cpf, ''), x.cpf, m.cliente_id || ':' || m.pessoa_id), (m.cliente_id = 0)
  )
  select k.uid, p.lugar, p.area, p.quem, p.funcao, p.cli <> 0,
         emp.cnpj, emp.nome, ru.unidade_id,
         coalesce(ru.unidade_id <> k.uid, false),
         hoje.uid
  from pessoas p
  left join casas k on k.codigo = p.lugar
  left join lateral (
    select t.empresa_id, t.unidade from public.esocial_trabalhadores t
    where t.cpf = p.doc and t.ativo order by (t.empresa_id = p.raiz) desc nulls last limit 1) t on true
  left join public.unidade_ids_externos ru on ru.sistema = 'rh_unidade' and ru.codigo = t.unidade and ru.ate is null
  left join lateral (
    select oe.cnpj, oe.nome from public.organizacao_empresas oe
    where oe.cnpj = ru.cnpj or (ru.cnpj is null and oe.situacao = 'ativa' and left(oe.cnpj, 8) = t.empresa_id)
    order by oe.cnpj limit 1) emp on true
  left join public.escala_planejada e on e.cliente_id = p.cli and e.pessoa_id = p.pes
       and e.dia = (now() at time zone 'America/Fortaleza')::date
  left join casas hoje on hoje.codigo = coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo))
  where p_unidade is null or k.uid = p_unidade
  order by k.ordem nulls last, p.lugar, p.area, p.quem;
end $$;

-- Só administrador muda o cadastro das casas (o acesso_guarda comum deixa passar quem não está em `acessos`, e é o caso
-- de um franqueado). Sem usuário = SQL Editor e rotinas.
create or replace function public.unidades_guarda()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if public.acesso_usuario() is not null and not public.acesso_eh_admin(public.acesso_usuario()) then
    raise exception 'Só um administrador muda o cadastro das casas.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

-- Franqueado só se liga à empresa franqueada ou à casa dela: um código trocado não pode abrir a franqueadora nem o grupo.
create or replace function public.vinculos_conferir()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.papel = 'franqueado' and not exists (
    select 1 from public.organizacoes o left join public.unidades u on u.organizacao_id = o.id
    where o.tipo = 'franqueado' and (o.id = new.organizacao_id or u.id = new.unidade_id)) then
    raise exception 'Franqueado só pode ser ligado à empresa franqueada ou à casa dela.' using errcode = '23514';
  end if;
  return new;
end $$;
create or replace trigger vinculos_conferir before insert or update on public.vinculos
  for each row execute function public.vinculos_conferir();

-- Travas: RLS, nada se apaga, histórico, e só administrador grava
do $$
declare t text;
begin
  foreach t in array array['organizacoes','organizacao_empresas','unidades','unidade_empresas','unidade_ids_externos','papeis','vinculos','unidades_historico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
    if t <> 'unidades_historico' then
      execute format('create or replace trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.unidades_guarda()', t);
      execute format('create or replace trigger %I after insert or update on public.%I for each row execute function public.unidades_historico_gravar()', t || '_historico', t);
    end if;
  end loop;
end $$;

-- Pela API saem só estas colunas: sem as anotações internas
grant select (id, nome, tipo, pertence_a) on public.organizacoes to authenticated;
grant select (cnpj, organizacao_id, nome, uf, situacao) on public.organizacao_empresas to authenticated;
grant select (id, nome, nome_curto, partes, cidade, uf, municipio_ibge, organizacao_id, franqueadora_id, aberta_em, encerrada_em, ordem)
  on public.unidades to authenticated;
grant select (id, unidade_id, cnpj, papel, situacao, desde, ate) on public.unidade_empresas to authenticated;
grant select (id, sistema, codigo, unidade_id, parte, cnpj, desde, ate) on public.unidade_ids_externos to authenticated;
grant select (id, user_id, papel, unidade_id, organizacao_id, inicio, fim) on public.vinculos to authenticated;
grant select on public.papeis, public.unidades_historico to authenticated;
revoke all on sequence public.unidade_empresas_id_seq, public.unidade_ids_externos_id_seq, public.vinculos_id_seq,
  public.unidades_historico_id_seq from anon, authenticated;

drop policy if exists "ve as suas casas" on public.unidades;
create policy "ve as suas casas" on public.unidades for select to authenticated
  using (id = any((select public.unidades_minhas())::text[]));
drop policy if exists "ve as empresas das suas casas" on public.unidade_empresas;
create policy "ve as empresas das suas casas" on public.unidade_empresas for select to authenticated
  using (unidade_id = any((select public.unidades_minhas())::text[]));
drop policy if exists "ve os codigos das suas casas" on public.unidade_ids_externos;
create policy "ve os codigos das suas casas" on public.unidade_ids_externos for select to authenticated
  using (unidade_id = any((select public.unidades_minhas())::text[]));
drop policy if exists "ve as organizacoes das suas casas" on public.organizacoes;
create policy "ve as organizacoes das suas casas" on public.organizacoes for select to authenticated
  using ((select public.acesso_eh_admin((select auth.uid())))
         or id in (select u.organizacao_id from public.unidades u
                   union select u.franqueadora_id from public.unidades u where u.franqueadora_id is not null));
drop policy if exists "ve os cnpjs das suas casas" on public.organizacao_empresas;
create policy "ve os cnpjs das suas casas" on public.organizacao_empresas for select to authenticated
  using ((select public.acesso_eh_admin((select auth.uid()))) or cnpj in (select ue.cnpj from public.unidade_empresas ue));
drop policy if exists "papeis para quem entra" on public.papeis;
create policy "papeis para quem entra" on public.papeis for select to authenticated using (true);
drop policy if exists "ve os seus vinculos" on public.vinculos;
create policy "ve os seus vinculos" on public.vinculos for select to authenticated
  using (user_id = (select auth.uid()) or (select public.acesso_eh_admin((select auth.uid()))));
drop policy if exists "historico so dos administradores" on public.unidades_historico;
create policy "historico so dos administradores" on public.unidades_historico for select to authenticated
  using ((select public.acesso_eh_admin((select auth.uid()))));

revoke execute on function public.unidades_historico_gravar(), public.unidades_guarda(), public.vinculos_conferir(), public.unidades_do(uuid), public.unidades_minhas(),
  public.unidade_pode_ver(text), public.unidade_de(text, text, date), public.unidade_equipe(text) from public, anon, authenticated;
grant execute on function public.unidades_minhas(), public.unidade_pode_ver(text), public.unidade_de(text, text, date),
  public.unidade_equipe(text) to authenticated;
