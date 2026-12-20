-- Ponto de volta do sistema (19/12/2026, pedido do dono antes da blindagem).
-- Guarda COMO O SISTEMA FUNCIONA (funções, permissões, regras de acesso, gatilhos, visões, rotinas, privilégios
-- padrão, quem acessa o quê), não os dados do dia a dia: voltar por aqui não perde venda, nota nem escala.
-- Para os dados existe o backup diário do Supabase (7 dias). Os valores do Vault não são copiados (só os nomes).
--
--   select ponto_de_volta.guardar('antes-da-blindagem', 'observação');              -- guarda
--   select * from ponto_de_volta.diferencas('antes-da-blindagem');                  -- o que mudou desde então
--   select * from ponto_de_volta.voltar('antes-da-blindagem', array['funcao_permissao'], '%notas%');        -- só mostra
--   select * from ponto_de_volta.voltar('antes-da-blindagem', array['funcao_permissao'], '%notas%', false); -- volta
--
-- Só o dono do banco (postgres) usa: o esquema não aparece na API e não tem permissão para mais ninguém.
-- Cuidado com o tipo 'rotina': não religue rotina de data marcada que já rodou (ex.: receita-tetos-voltar-2112).
-- O que foi criado depois do ponto aparece como 'novo' e nunca é apagado sozinho.
create schema if not exists ponto_de_volta;
revoke all on schema ponto_de_volta from public, anon, authenticated, service_role;

create table if not exists ponto_de_volta.pontos (
  id bigint generated always as identity primary key,
  nome text not null unique,
  obs text,
  criado_em timestamptz not null default now()
);
create table if not exists ponto_de_volta.itens (
  ponto_id bigint not null references ponto_de_volta.pontos(id),
  tipo text not null,
  nome text not null,
  conteudo text,
  voltar text,               -- comando para voltar; '=' quando é o próprio conteúdo; nulo = só consulta
  primary key (ponto_id, tipo, nome)
);
alter table ponto_de_volta.pontos enable row level security;
alter table ponto_de_volta.itens enable row level security;
revoke all on all tables in schema ponto_de_volta from public, anon, authenticated, service_role;

-- Permissões em ordem fixa: "papel=privilégio", com * quando pode repassar
create or replace function ponto_de_volta.acl_texto(p_acl aclitem[]) returns text
language sql stable set search_path to '' as $f$
  select coalesce(string_agg(x.quem || '=' || x.privs, ', ' order by x.quem), '(ninguém)')
  from (select case when a.grantee = 0 then 'PUBLIC' else pg_catalog.pg_get_userbyid(a.grantee)::text end quem,
          string_agg(a.privilege_type || case when a.is_grantable then '*' else '' end, '/' order by a.privilege_type) privs
        from pg_catalog.aclexplode(p_acl) a group by 1) x
$f$;

-- Comando que deixa as permissões exatamente como estavam para os papéis do site (o dono não muda)
create or replace function ponto_de_volta.acl_sql(p_obj text, p_acl aclitem[], p_dono oid) returns text
language sql stable set search_path to '' as $f$
  select 'revoke all on ' || p_obj || ' from public, anon, authenticated, service_role;'
    || coalesce((select string_agg(' grant ' || x.privs || ' on ' || p_obj || ' to ' || x.quem || ';', '' order by x.quem)
      from (select case when a.grantee = 0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(a.grantee)::text) end quem,
              string_agg(a.privilege_type, ', ' order by a.privilege_type) privs
            from pg_catalog.aclexplode(p_acl) a where a.grantee <> p_dono group by 1) x), '')
$f$;

create or replace function ponto_de_volta.atual() returns table (tipo text, nome text, conteudo text, voltar text)
language sql volatile set search_path to '' as $f$
  with esq as (
    select n.oid, n.nspname, n.nspacl, n.nspowner from pg_catalog.pg_namespace n
    where n.nspname in ('public', 'privado') or n.nspname like 'op\_%'
  ), fn as (
    select p.*, p.oid::regprocedure::text as nome from pg_catalog.pg_proc p join esq on esq.oid = p.pronamespace where p.prokind in ('f', 'p')
  ), rel as (
    select c.*, c.oid::regclass::text as nome from pg_catalog.pg_class c join esq on esq.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'S')
  )
  -- funções: texto inteiro e, à parte, quem pode executar
  select 'funcao', fn.nome, pg_catalog.pg_get_functiondef(fn.oid), '=' from fn
  union all
  select 'funcao_permissao', fn.nome, ponto_de_volta.acl_texto(coalesce(fn.proacl, pg_catalog.acldefault('f', fn.proowner))),
    ponto_de_volta.acl_sql('function ' || fn.nome, coalesce(fn.proacl, pg_catalog.acldefault('f', fn.proowner)), fn.proowner) from fn
  union all
  select 'funcao_dono', fn.nome, pg_catalog.pg_get_userbyid(fn.proowner)::text, null from fn
  -- tabelas, visões e sequências
  union all
  select 'tabela_permissao', rel.nome, ponto_de_volta.acl_texto(coalesce(rel.relacl, pg_catalog.acldefault((case rel.relkind when 'S' then 's' else 'r' end)::"char", rel.relowner))),
    ponto_de_volta.acl_sql(case rel.relkind when 'S' then 'sequence ' else 'table ' end || rel.nome,
      coalesce(rel.relacl, pg_catalog.acldefault((case rel.relkind when 'S' then 's' else 'r' end)::"char", rel.relowner)), rel.relowner) from rel
  union all
  select 'coluna_permissao', rel.nome || '.' || quote_ident(a.attname), ponto_de_volta.acl_texto(a.attacl), null
    from rel join pg_catalog.pg_attribute a on a.attrelid = rel.oid and a.attacl is not null and not a.attisdropped
  union all
  select 'tabela_rls', rel.nome, 'rls=' || rel.relrowsecurity::text || ' forcado=' || rel.relforcerowsecurity::text,
    'alter table ' || rel.nome || case when rel.relrowsecurity then ' enable' else ' disable' end || ' row level security; alter table '
      || rel.nome || case when rel.relforcerowsecurity then ' force' else ' no force' end || ' row level security;'
    from rel where rel.relkind in ('r', 'p')
  union all
  select 'visao', rel.nome, 'opcoes=' || coalesce(array_to_string(rel.reloptions, ', '), '-') || E'\n' || pg_catalog.pg_get_viewdef(rel.oid),
    case when rel.relkind = 'v' then 'create or replace view ' || rel.nome
      || coalesce(' with (' || array_to_string(rel.reloptions, ', ') || ')', '') || ' as ' || pg_catalog.pg_get_viewdef(rel.oid) end
    from rel where rel.relkind in ('v', 'm')
  union all
  select 'tabela_colunas', rel.nome, (select string_agg(quote_ident(a.attname) || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod)
      || case when a.attnotnull then ' not null' else '' end || case when a.attidentity <> '' then ' identity(' || a.attidentity::text || ')' else '' end
      || case when a.attgenerated <> '' then ' generated' else '' end
      || coalesce(' default ' || pg_catalog.pg_get_expr(d.adbin, d.adrelid), ''), E',\n' order by a.attnum)
      from pg_catalog.pg_attribute a left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = rel.oid and a.attnum > 0 and not a.attisdropped), null
    from rel where rel.relkind in ('r', 'p')
  union all
  select 'restricao', rel.nome || ' / ' || k.conname, pg_catalog.pg_get_constraintdef(k.oid), null
    from rel join pg_catalog.pg_constraint k on k.conrelid = rel.oid where k.contype <> 'n'
  union all
  select 'indice', i.indexrelid::regclass::text, pg_catalog.pg_get_indexdef(i.indexrelid), null
    from rel join pg_catalog.pg_index i on i.indrelid = rel.oid
  union all
  select 'gatilho', t.tgrelid::regclass::text || ' / ' || t.tgname, pg_catalog.pg_get_triggerdef(t.oid) || ' [' || t.tgenabled::text || ']',
    case when t.tgconstraint = 0 then regexp_replace(pg_catalog.pg_get_triggerdef(t.oid), '^CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER') || '; alter table '
      || t.tgrelid::regclass::text || case t.tgenabled when 'D' then ' disable' when 'A' then ' enable always' when 'R' then ' enable replica' else ' enable' end
      || ' trigger ' || quote_ident(t.tgname) || ';' end
    from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and (c.relnamespace in (select oid from esq) or t.tgfoid in (select oid from fn))
  -- regras de acesso às linhas (RLS), inclusive as dos arquivos
  union all
  select 'politica', quote_ident(p.schemaname) || '.' || quote_ident(p.tablename) || ' / ' || p.policyname,
    p.permissive || ' ' || p.cmd || ' to ' || array_to_string(p.roles, ', ') || E'\nusing: ' || coalesce(p.qual, '-') || E'\ncheck: ' || coalesce(p.with_check, '-'),
    'drop policy if exists ' || quote_ident(p.policyname) || ' on ' || quote_ident(p.schemaname) || '.' || quote_ident(p.tablename) || '; create policy '
      || quote_ident(p.policyname) || ' on ' || quote_ident(p.schemaname) || '.' || quote_ident(p.tablename) || ' as ' || p.permissive || ' for ' || p.cmd || ' to '
      || (select string_agg(case when r::text = 'public' then 'public' else quote_ident(r::text) end, ', ') from unnest(p.roles) r)
      || coalesce(' using (' || p.qual || ')', '') || coalesce(' with check (' || p.with_check || ')', '') || ';'
    from pg_catalog.pg_policies p where p.schemaname in ('public', 'storage', 'privado') or p.schemaname like 'op\_%'
  union all
  select 'esquema_permissao', quote_ident(esq.nspname), ponto_de_volta.acl_texto(coalesce(esq.nspacl, pg_catalog.acldefault('n', esq.nspowner))), null from esq
  union all
  select 'privilegio_padrao', pg_catalog.pg_get_userbyid(d.defaclrole)::text || ' / ' || coalesce(nullif(d.defaclnamespace, 0)::regnamespace::text, '(todos)') || ' / ' || d.defaclobjtype::text,
    ponto_de_volta.acl_texto(d.defaclacl),
    case when pg_catalog.pg_get_userbyid(d.defaclrole) = 'postgres' and d.defaclobjtype in ('f', 'r', 'S') then
      (select 'alter default privileges for role postgres' || z.em || ' revoke all on ' || z.o || ' from public, anon, authenticated, service_role;'
        || coalesce(string_agg(' alter default privileges for role postgres' || z.em || ' grant ' || x.privs || ' on ' || z.o || ' to ' || x.quem || ';', ''), '')
       from (select case when d.defaclnamespace = 0 then '' else ' in schema ' || d.defaclnamespace::regnamespace::text end em,
               case d.defaclobjtype when 'f' then 'functions' when 'r' then 'tables' else 'sequences' end o) z
       left join (select case when a.grantee = 0 then 'public' else quote_ident(pg_catalog.pg_get_userbyid(a.grantee)::text) end quem,
               string_agg(a.privilege_type, ', ' order by a.privilege_type) privs
             from pg_catalog.aclexplode(d.defaclacl) a where a.grantee <> d.defaclrole group by 1) x on true group by z.em, z.o) end
    from pg_catalog.pg_default_acl d
  union all
  select 'gatilho_de_evento', e.evtname::text, e.evtevent || ' ' || e.evtfoid::regproc::text || ' [' || e.evtenabled::text || ']', null from pg_catalog.pg_event_trigger e
  union all
  select 'papel', r.rolname::text, coalesce(array_to_string(r.rolconfig, ' ; '), '-') || ' | ignora RLS=' || r.rolbypassrls::text || ' | entra=' || r.rolcanlogin::text, null
    from pg_catalog.pg_roles r where r.rolname in ('anon', 'authenticated', 'authenticator', 'service_role', 'postgres') or r.rolname like 'op\_%'
  union all
  select 'extensao', x.extname::text, x.extversion || ' em ' || x.extnamespace::regnamespace::text, null from pg_catalog.pg_extension x
  union all
  select 'tempo_real', pt.pubname || ' / ' || pt.schemaname || '.' || pt.tablename, 'publicada', null
    from pg_catalog.pg_publication_tables pt where pt.pubname = 'supabase_realtime'
  -- rotinas automáticas
  union all
  select 'rotina', j.jobname, j.schedule || ' | ' || case when j.active then 'ligada' else 'desligada' end || ' | ' || j.command,
    format('select cron.schedule(%L, %L, %L); select cron.alter_job((select jobid from cron.job where jobname = %L), active := %L::boolean);',
      j.jobname, j.schedule, j.command, j.jobname, j.active) from cron.job j where j.jobname is not null
  -- arquivos: só a configuração dos buckets
  union all
  select 'bucket', b.id, pg_catalog.to_jsonb(b)::text, null from storage.buckets b
  -- cofre: só os nomes e quando mudaram
  union all
  select 'segredo_nome', coalesce(s.name, s.id::text), 'alterado em ' || s.updated_at::text, null from vault.secrets s
  -- quem acessa o quê (só consulta)
  union all select 'acesso', 'acessos / ' || x.user_id, (pg_catalog.to_jsonb(x) - 'atualizado_em' - 'atualizado_por')::text, null from public.acessos x
  union all select 'acesso', 'acessos_areas / ' || x.user_id || ' / ' || x.area, x.nivel, null from public.acessos_areas x
  union all select 'acesso', 'usuario_areas / ' || x.user_id, x.areas::text, null from public.usuario_areas x
  union all select 'acesso', 'notas_acesso / ' || x.user_id, 'sim', null from public.notas_acesso x
  union all select 'acesso', 'esocial_acesso / ' || x.user_id, 'sim', null from public.esocial_acesso x
  union all select 'acesso', 'rhid_acesso / ' || x.user_id, 'sim', null from public.rhid_acesso x
  union all select 'acesso', 'receita_acesso / ' || x.user_id, 'sim', null from public.receita_acesso x
  union all select 'acesso', 'totvs_acesso / ' || x.user_id, 'sim', null from public.totvs_acesso x
  union all select 'acesso', 'wa_acesso / ' || x.user_id, 'sim', null from public.wa_acesso x
  union all select 'acesso', 'cicchetti_acesso / ' || x.user_id, 'sim', null from public.cicchetti_acesso x
  union all select 'acesso', 'pms_gestao_acesso / ' || md5(pg_catalog.to_jsonb(x)::text), pg_catalog.to_jsonb(x)::text, null from public.pms_gestao_acesso x
  union all select 'acesso', 'workspace_members / ' || x.workspace_id || ' / ' || x.user_id, pg_catalog.to_jsonb(x)::text, null from public.workspace_members x
  union all select 'acesso', 'operacao_pessoas / ' || x.id, pg_catalog.to_jsonb(x)::text, null from public.operacao_pessoas x
  union all select 'acesso', 'escala_lideres / ' || x.grupo_id || ' / ' || x.pessoa_id, coalesce(x.arquivado_em::text, 'ativo'), null from public.escala_lideres x
  union all select 'acesso', 'login / ' || u.id, coalesce('bloqueado até ' || u.banned_until::text, 'liberado'), null from auth.users u
$f$;

create or replace function ponto_de_volta.guardar(p_nome text, p_obs text default null) returns table (tipo text, quantos bigint)
language plpgsql set search_path to '' as $f$
declare v_id bigint;
begin
  insert into ponto_de_volta.pontos (nome, obs) values (p_nome, p_obs) returning id into v_id;
  insert into ponto_de_volta.itens (ponto_id, tipo, nome, conteudo, voltar) select v_id, a.tipo, a.nome, a.conteudo, a.voltar from ponto_de_volta.atual() a;
  return query select i.tipo, count(*) from ponto_de_volta.itens i where i.ponto_id = v_id group by i.tipo order by i.tipo;
end $f$;

create or replace function ponto_de_volta.diferencas(p_ponto text) returns table (situacao text, tipo text, nome text, antes text, agora text)
language sql set search_path to '' as $f$
  select case when i.nome is null then 'novo' when a.nome is null then 'sumiu' else 'mudou' end,
    coalesce(i.tipo, a.tipo), coalesce(i.nome, a.nome), i.conteudo, a.conteudo
  from (select * from ponto_de_volta.itens where ponto_id = (select id from ponto_de_volta.pontos p where p.nome = p_ponto)) i
  full join ponto_de_volta.atual() a on a.tipo = i.tipo and a.nome = i.nome
  where exists (select 1 from ponto_de_volta.pontos p where p.nome = p_ponto) and (i.nome is null or a.nome is null or i.conteudo is distinct from a.conteudo)
  order by 2, 3
$f$;

-- Volta só o que mudou ou sumiu, dos tipos pedidos e com o nome no filtro. Por padrão apenas mostra.
create or replace function ponto_de_volta.voltar(p_ponto text, p_tipos text[], p_filtro text default '%', p_so_mostrar boolean default true)
returns table (tipo text, nome text, resultado text)
language plpgsql set search_path to '' as $f$
declare r record; v_id bigint;
begin
  select p.id into v_id from ponto_de_volta.pontos p where p.nome = p_ponto;
  if v_id is null then raise exception 'Não existe o ponto de volta "%".', p_ponto; end if;
  if coalesce(cardinality(p_tipos), 0) = 0 then raise exception 'Diga os tipos (ex.: array[''funcao'',''funcao_permissao'']).'; end if;
  perform set_config('check_function_bodies', 'off', true);
  for r in
    select i.tipo, i.nome, case when i.voltar = '=' then i.conteudo else i.voltar end cmd
    from ponto_de_volta.itens i
    left join ponto_de_volta.atual() a on a.tipo = i.tipo and a.nome = i.nome
    where i.ponto_id = v_id and i.tipo = any(p_tipos) and i.nome like p_filtro and (a.nome is null or a.conteudo is distinct from i.conteudo)
    order by array_position(array['funcao','visao','tabela_rls','politica','gatilho','funcao_permissao','tabela_permissao','privilegio_padrao','rotina'], i.tipo), i.nome
  loop
    tipo := r.tipo; nome := r.nome;
    if r.cmd is null then resultado := 'só consulta: voltar à mão';
    elsif p_so_mostrar then resultado := 'voltaria';
    else execute r.cmd; resultado := 'voltou';
    end if;
    return next;
  end loop;
end $f$;

revoke all on all functions in schema ponto_de_volta from public, anon, authenticated, service_role;
