-- Casas que uma pessoa não vê (21/12/2026, pedido do dono: o Piotr não precisa ver Filha da Lua nem Sempre Vivo).
-- Quem tem linha em acessos_casas_ocultas não recebe os dados daquela casa em tela nenhuma: a trava é do banco (regras de
-- acesso restritivas + as funções de leitura). Para quem não tem linha (todo o resto da equipe) nada muda: a lista vem vazia.
-- Pode rodar de novo. Quem esconde o quê fica só no banco (aqui não vai login de ninguém).
--   esconder:  insert into public.acessos_casas_ocultas (user_id, unidade_id) values ('<login>', 'filha-da-lua');
--   projetos:  insert into public.acessos_projetos_ocultos (user_id, workspace_id) values (...); select public.acessos_aplicar('<login>');

-- 1. Listas -----------------------------------------------------------------------------------------------------------
create table if not exists public.acessos_casas_ocultas (
  user_id uuid not null references auth.users(id), unidade_id text not null references public.unidades(id),
  criado_em timestamptz not null default now(), primary key (user_id, unidade_id));
create table if not exists public.acessos_projetos_ocultos (
  user_id uuid not null references auth.users(id), workspace_id uuid not null references public.workspaces(id) on delete cascade,
  criado_em timestamptz not null default now(), primary key (user_id, workspace_id));
alter table public.acessos_casas_ocultas enable row level security;
alter table public.acessos_projetos_ocultos enable row level security;
revoke all on public.acessos_casas_ocultas, public.acessos_projetos_ocultos from public, anon, authenticated;
grant select on public.acessos_casas_ocultas, public.acessos_projetos_ocultos to authenticated;
drop policy if exists "admin ve" on public.acessos_casas_ocultas;
create policy "admin ve" on public.acessos_casas_ocultas for select to authenticated using ((select public.acesso_eh_admin((select auth.uid()))));
drop policy if exists "admin ve" on public.acessos_projetos_ocultos;
create policy "admin ve" on public.acessos_projetos_ocultos for select to authenticated using ((select public.acesso_eh_admin((select auth.uid()))));

-- Grupo do WhatsApp de uma casa só (os grupos de várias casas ficam sem casa)
alter table public.wa_grupos add column if not exists unidade_id text references public.unidades(id);

-- 2. O que está escondido, no código de cada sistema ---------------------------------------------------------------------
create or replace function public.casas_ocultas_de(p_user uuid, p_sistema text) returns text[]
language sql stable security definer set search_path to 'public' as $$
  select case when not exists (select 1 from public.acessos_casas_ocultas where user_id = p_user) then '{}'::text[]
    when p_sistema = 'unidade' then (select coalesce(array_agg(unidade_id), '{}') from public.acessos_casas_ocultas where user_id = p_user)
    when p_sistema = 'wa_grupo' then (select coalesce(array_agg(g.id), '{}') from public.wa_grupos g
      join public.acessos_casas_ocultas o on o.user_id = p_user and o.unidade_id = g.unidade_id)
    -- o CNPJ que vende ou compra só pela casa escondida (um CNPJ que também atende outra casa continua à vista)
    when p_sistema = 'cnpj' then (select coalesce(array_agg(distinct e.cnpj), '{}') from public.unidade_empresas e
      join public.acessos_casas_ocultas o on o.user_id = p_user and o.unidade_id = e.unidade_id
      where e.papel in ('vende', 'compra') and not exists (select 1 from public.unidade_empresas x
        where x.cnpj = e.cnpj and x.papel in ('vende', 'compra')
          and x.unidade_id not in (select unidade_id from public.acessos_casas_ocultas where user_id = p_user)))
    else (select coalesce(array_agg(distinct i.codigo), '{}') from public.unidade_ids_externos i
      join public.acessos_casas_ocultas o on o.user_id = p_user and o.unidade_id = i.unidade_id where i.sistema = p_sistema) end
$$;
create or replace function public.casas_ocultas(p_sistema text) returns text[]
language sql stable security definer set search_path to 'public' as $$ select public.casas_ocultas_de(auth.uid(), p_sistema) $$;

-- Pessoas do ponto (cliente × 100 milhões + pessoa): vale o lugar na escala; sem ele, o departamento e o centro de custo do RHiD
-- (a mesma ordem de lib/esocial/locais.ts). Contratado fora do ponto (cliente 0) = o local em escala_extras.
create or replace function public.pessoas_ocultas() returns bigint[]
language plpgsql stable security definer set search_path to 'public' as $$
declare v_locais text[] := public.casas_ocultas('escala_local');
begin
  if cardinality(v_locais) = 0 then return '{}'; end if;
  return (select coalesce(array_agg(k), '{}') from (
    select p.cliente_id * 100000000 + p.id k, coalesce(g.local, nullif(o.local, ''), case
        when d.nome ~* '^produ[çc][ãa]o' then 'Sempre Vivo' when d.nome ~* '\(CC\)' then 'Cicchetti Pipa'
        when d.nome ~* '\(FDL\)' then 'Filha da Lua' when d.nome ~* '\(SV\)' then 'Sempre Vivo'
        when c.nome in ('Filha da Lua', 'Sempre Vivo') then c.nome else d.nome end) local
    from public.rhid_pessoas p
    left join public.escala_membros m on m.cliente_id = p.cliente_id and m.pessoa_id = p.id
    left join public.escala_grupos g on g.id = m.grupo_id
    left join public.rhid_escala_ordem o on o.cliente_id = p.cliente_id and o.pessoa_id = p.id
    left join public.rhid_departamentos d on d.cliente_id = p.cliente_id and d.id = p.departamento_id
    left join public.rhid_centros_custo c on c.cliente_id = p.cliente_id and c.id = p.centro_custo_id
    union all select e.id, e.local from public.escala_extras e) x
    where x.local = any(v_locais));
end $$;

-- CPFs do RH: quem está na escala de uma casa à vista aparece; o resto segue a escala da casa escondida ou a unidade do RH
create or replace function public.cpfs_ocultos() returns text[]
language plpgsql stable security definer set search_path to 'public' as $$
declare v_locais text[] := public.casas_ocultas('escala_local'); v_rh text[] := public.casas_ocultas('rh_unidade');
begin
  if cardinality(v_locais) = 0 and cardinality(v_rh) = 0 then return '{}'; end if;
  return (with lugar as (
      select p.cpf, g.local from public.rhid_pessoas p
        join public.escala_membros m on m.cliente_id = p.cliente_id and m.pessoa_id = p.id
        join public.escala_grupos g on g.id = m.grupo_id where p.cpf is not null and p.situacao = 1
      union all select e.cpf, e.local from public.escala_extras e where e.cpf is not null and e.situacao = 'na_escala'
    ), quem as (
      select t.cpf, (select bool_and(l.local = any(v_locais)) from lugar l where l.cpf = t.cpf) escala, bool_and(coalesce(t.unidade, '') = any(v_rh)) rh
      from public.esocial_trabalhadores t group by t.cpf)
    select coalesce(array_agg(cpf), '{}') from quem where coalesce(escala, rh));
end $$;

create or replace function public.compras_pessoas_ocultas() returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(id), '{}') from public.operacao_pessoas where unidade = any(public.casas_ocultas('compras')) $$;
create or replace function public.compras_listas_ocultas() returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(id), '{}') from public.compras_listas where pessoa_id = any(public.compras_pessoas_ocultas()) $$;

revoke execute on function public.casas_ocultas_de(uuid, text), public.casas_ocultas(text), public.pessoas_ocultas(), public.cpfs_ocultos(),
  public.compras_pessoas_ocultas(), public.compras_listas_ocultas() from public, anon, authenticated;
grant execute on function public.casas_ocultas(text), public.pessoas_ocultas(), public.cpfs_ocultos(),
  public.compras_pessoas_ocultas(), public.compras_listas_ocultas() to authenticated;
-- 3. Regras de acesso (restritivas: só tiram, nunca dão) -----------------------------------------------------------------
do $do$
declare r record; v text;
begin
  set local lock_timeout = '4s';
  for r in
    select t, format('coalesce(%s::text, '''') <> all ((select public.casas_ocultas(%L))::text[])', c, s) regra from (values
      ('totvs_unidades', 'id', 'totvs'), ('totvs_dias', 'unidade_id', 'totvs'), ('totvs_dias_copia_20261022', 'unidade_id', 'totvs'),
      ('totvs_execucoes', 'unidade_id', 'totvs'), ('totvs_historico', 'unidade_id', 'totvs'), ('nfce_notas', 'unidade_id', 'totvs'),
      ('nfce_dias', 'unidade_id', 'totvs'), ('nfce_inutilizadas', 'unidade_id', 'totvs'), ('fichas_totvs', 'unidade_totvs', 'totvs'),
      ('fichas', 'unidade_negocio', 'compras'),
      ('totvs_produtos_cadastro', 'loja_codigo', 'totvs_loja'), ('totvs_regras_fiscais', 'loja_codigo', 'totvs_loja'),
      ('avaliacoes_fontes', 'casa', 'avaliacoes'), ('indice_compras', 'casa', 'indice_precos'),
      ('operacao_pessoas', 'unidade', 'compras'), ('compras_final', 'empresa', 'cnpj'), ('compras_pedidos', 'empresa', 'cnpj'),
      ('notas', 'empresa_cnpj', 'cnpj'), ('notas_eventos', 'empresa_cnpj', 'cnpj'), ('notas_execucoes', 'empresa_cnpj', 'cnpj'),
      ('notas_uvt', 'empresa_cnpj', 'cnpj'), ('notas_empresas', 'cnpj', 'cnpj'),
      ('nfse_notas', 'empresa_cnpj', 'cnpj'), ('nfse_eventos', 'empresa_cnpj', 'cnpj'), ('nfse_execucoes', 'empresa_cnpj', 'cnpj'), ('nfse_empresas', 'cnpj', 'cnpj'),
      ('cte_notas', 'empresa_cnpj', 'cnpj'), ('cte_eventos', 'empresa_cnpj', 'cnpj'), ('cte_execucoes', 'empresa_cnpj', 'cnpj'), ('cte_empresas', 'cnpj', 'cnpj'),
      ('escala_grupos', 'local', 'escala_local'), ('escala_setores_ordem', 'local', 'escala_local'), ('escala_lideres_locais', 'local', 'escala_local'),
      ('wa_grupos', 'id', 'wa_grupo'), ('wa_mensagens', 'grupo_id', 'wa_grupo'),
      ('hoteis', 'id', 'pms'), ('hoteis_capitulos', 'hotel', 'pms'), ('pms_hoteis', 'id', 'pms')) x(t, c, s)
    union all
    select c.relname, 'coalesce(hotel_id::text, '''') <> all ((select public.casas_ocultas(''pms''))::text[])'
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'hotel_id' and not a.attisdropped
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^(pms_|nfce_pms_)' and c.relrowsecurity
    union all
    select c.relname, '(cliente_id * 100000000 + pessoa_id) <> all ((select public.pessoas_ocultas())::bigint[])'
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname in ('rhid_dias', 'rhid_batidas', 'rhid_justificativas',
        'rhid_escala_ordem', 'escala_membros', 'escala_planejada', 'escala_planejada_historico', 'escala_compensas', 'escala_compensas_historico',
        'escala_apelidos', 'escala_apelidos_historico', 'escala_compensacoes_ajustes')
    union all select * from (values
      ('rhid_pessoas', '(cliente_id * 100000000 + id) <> all ((select public.pessoas_ocultas())::bigint[])'),
      ('escala_extras', 'id <> all ((select public.pessoas_ocultas())::bigint[])'),
      ('esocial_trabalhadores', 'cpf <> all ((select public.cpfs_ocultos())::text[])'),
      ('esocial_eventos', 'coalesce(cpf_trab, '''') <> all ((select public.cpfs_ocultos())::text[])'),
      ('compras_listas', 'pessoa_id <> all ((select public.compras_pessoas_ocultas())::uuid[])'),
      ('compras_analises', 'pessoa_id <> all ((select public.compras_pessoas_ocultas())::uuid[])'),
      ('compras_itens', 'lista_id <> all ((select public.compras_listas_ocultas())::uuid[])'),
      ('avaliacoes', 'cardinality((select public.casas_ocultas(''avaliacoes''))::text[]) = 0 or exists (select 1 from public.avaliacoes_fontes f where f.id = fonte_id)'),
      ('avaliacoes_notas', 'cardinality((select public.casas_ocultas(''avaliacoes''))::text[]) = 0 or exists (select 1 from public.avaliacoes_fontes f where f.id = fonte_id)'),
      ('notas_itens', 'cardinality((select public.casas_ocultas(''cnpj''))::text[]) = 0 or exists (select 1 from public.notas n where n.chave = notas_itens.chave)'),
      ('notas_fiscal', 'cardinality((select public.casas_ocultas(''cnpj''))::text[]) = 0 or exists (select 1 from public.notas n where n.chave = notas_fiscal.chave)'),
      ('notas_itens_fiscal', 'cardinality((select public.casas_ocultas(''cnpj''))::text[]) = 0 or exists (select 1 from public.notas n where n.chave = notas_itens_fiscal.chave)')) y
  loop
    execute format('drop policy if exists "casa escondida" on public.%I', r.t);
    execute format('create policy "casa escondida" on public.%I as restrictive for select to authenticated using (%s)', r.t, r.regra);
  end loop;
end $do$;

-- 4. Funções de leitura que passam por cima das regras de acesso: cada tabela com casa entra já filtrada --------------------
create or replace function pg_temp.trocar(p_nome text, p_de text, p_para text, p_vezes int) returns void language plpgsql as $$
declare v text := pg_get_functiondef((select oid from pg_proc where pronamespace = 'public'::regnamespace and proname = p_nome)); n int;
begin
  if position(p_para in v) > 0 then return; end if;
  n := (length(v) - length(replace(v, p_de, ''))) / length(p_de);
  if n <> p_vezes then raise exception '%: esperava % vez(es), achei %: %', p_nome, p_vezes, n, p_de; end if;
  execute replace(v, p_de, p_para);
end $$;
do $do$
declare f text; t record; v text; novo text;
begin
  foreach f in array array['compras_painel', 'compras_painel_casas', 'compras_listas_situacao', 'compras_fornecedor_notas', 'compras_fornecedores_lista',
    'compras_notas_do_fornecedor', 'compras_notas_recentes', 'usuarios_lista', 'escala_contratados_fora', 'escala_grupos_fixos', 'evento_escala_equipe_casas',
    'indice_cruzamento', 'indice_juntar_sugestoes', 'indice_produto', 'indice_produtos', 'indice_topo', 'notas_busca_geral', 'nfce_visao_geral', 'nfce_pendencias',
    'nfce_reforma', 'totvs_regras_conferencia', 'totvs_produtos_lista', 'totvs_produto_detalhe', 'precificacao_vinhos_notas'] loop
    v := pg_get_functiondef((select oid from pg_proc where pronamespace = 'public'::regnamespace and proname = f));
    if v like '%ocult%' then continue; end if;
    novo := v;
    for t in select * from (values
      ('operacao_pessoas', 'coalesce(operacao_pessoas.unidade, '''') <> all ((select public.casas_ocultas(''compras''))::text[])'),
      ('compras_listas', 'compras_listas.pessoa_id <> all ((select public.compras_pessoas_ocultas())::uuid[])'),
      ('compras_final', 'coalesce(compras_final.empresa, '''') <> all ((select public.casas_ocultas(''cnpj''))::text[])'),
      ('compras_pedidos', 'coalesce(compras_pedidos.empresa, '''') <> all ((select public.casas_ocultas(''cnpj''))::text[])'),
      ('notas', 'notas.empresa_cnpj <> all ((select public.casas_ocultas(''cnpj''))::text[])'),
      ('nfse_notas', 'nfse_notas.empresa_cnpj <> all ((select public.casas_ocultas(''cnpj''))::text[])'),
      ('cte_notas', 'cte_notas.empresa_cnpj <> all ((select public.casas_ocultas(''cnpj''))::text[])'),
      ('indice_compras', 'coalesce(indice_compras.casa, '''') <> all ((select public.casas_ocultas(''indice_precos''))::text[])'),
      ('indice_casas', 'indice_casas.casa <> all ((select public.casas_ocultas(''indice_precos''))::text[])'),
      ('escala_grupos', 'escala_grupos.local <> all ((select public.casas_ocultas(''escala_local''))::text[])'),
      ('escala_extras', 'escala_extras.id <> all ((select public.pessoas_ocultas())::bigint[])'),
      ('esocial_trabalhadores', 'esocial_trabalhadores.cpf <> all ((select public.cpfs_ocultos())::text[])'),
      ('totvs_unidades', 'totvs_unidades.id <> all ((select public.casas_ocultas(''totvs''))::text[])'),
      ('nfce_meses', 'nfce_meses.unidade_id <> all ((select public.casas_ocultas(''totvs''))::text[])'),
      ('nfce_notas', 'nfce_notas.unidade_id <> all ((select public.casas_ocultas(''totvs''))::text[])'),
      ('nfce_produtos_mes', 'nfce_produtos_mes.unidade_id <> all ((select public.casas_ocultas(''totvs''))::text[])'),
      ('totvs_produtos_cadastro', 'totvs_produtos_cadastro.loja_codigo::text <> all ((select public.casas_ocultas(''totvs_loja''))::text[])'),
      ('totvs_regras_fiscais', 'totvs_regras_fiscais.loja_codigo::text <> all ((select public.casas_ocultas(''totvs_loja''))::text[])')) x(tab, regra)
    loop
      novo := regexp_replace(novo, '\m(from|join)(\s+)(public\.)?' || t.tab || '\M(?!\s*\()', '\1\2(select * from public.' || t.tab || ' where ' || t.regra || ')', 'gi');
    end loop;
    if novo = v then raise exception '% não mudou', f; end if;
    execute novo;
  end loop;
end $do$;

select pg_temp.trocar('indice_base', 'where c.ativo and', 'where coalesce(c.casa, '''') <> all ((select public.casas_ocultas(''indice_precos''))::text[]) and c.ativo and', 1);
select pg_temp.trocar('escala_grupos_do', 'public.escala_grupos where arquivado_em is null)', 'public.escala_grupos where arquivado_em is null and local <> all (public.casas_ocultas_de(p_user, ''escala_local'')))', 1);
select pg_temp.trocar('escala_ocupacao', '  if cardinality(v_hoteis) = 0 then', '  v_hoteis := array(select x from unnest(v_hoteis) x where x <> all (public.casas_ocultas(''pms'')));
  if cardinality(v_hoteis) = 0 then', 1);
select pg_temp.trocar('escala_horarios_prontos_lista', 'where arquivado_em is null)', 'where arquivado_em is null and casa <> all (public.casas_ocultas(''escala_casa'')))', 1);
select pg_temp.trocar('escala_lideranca', 'where g.arquivado_em is null group by g.local', 'where g.arquivado_em is null and g.local <> all (public.casas_ocultas(''escala_local'')) group by g.local', 1);
select pg_temp.trocar('escala_lideranca', 'where ll.arquivado_em is null and o.ativo', 'where ll.arquivado_em is null and o.ativo and ll.local <> all (public.casas_ocultas(''escala_local''))', 1);
select pg_temp.trocar('escala_lideranca', 'where l.arquivado_em is null and o.ativo', 'where l.arquivado_em is null and o.ativo and g.local <> all (public.casas_ocultas(''escala_local''))', 1);
select pg_temp.trocar('escala_lideranca', 'where o.ativo and o.user_id is not null', 'where o.ativo and o.user_id is not null and coalesce(o.unidade, '''') <> all (public.casas_ocultas(''compras''))', 1);
select pg_temp.trocar('escala_historico', 'where p_por is null or t.por is not distinct from p_por', 'where (p_por is null or t.por is not distinct from p_por) and coalesce(t.cliente_id * 100000000 + t.pessoa_id, 0) <> all ((select public.pessoas_ocultas())::bigint[])', 1);
select pg_temp.trocar('compras_alertas_semana', 'and (v_eu is null or c.pessoa_id = v_eu)', 'and (v_eu is null or c.pessoa_id = v_eu) and coalesce(c.pessoa_id <> all ((select public.compras_pessoas_ocultas())::uuid[]), true)', 1);
select pg_temp.trocar('compras_alertas_semana', 'and (v_eu is null or r.pessoa_id = v_eu)', 'and (v_eu is null or r.pessoa_id = v_eu) and coalesce(r.pessoa_id <> all ((select public.compras_pessoas_ocultas())::uuid[]), true)', 1);
select pg_temp.trocar('fgts_pessoas_aberto', 'from v join c on c.empregador = v.empregador and c.vid = v.id', 'from v join c on c.empregador = v.empregador and c.vid = v.id where v.cpf <> all ((select public.cpfs_ocultos())::text[])', 1);

-- Fichas: as duas visões rodam como dono (security definer view)
do $do$
declare n text; v text; novo text;
begin
  foreach n in array array['fichas_venda', 'menus_produtos'] loop
    v := pg_get_viewdef(('public.' || n)::regclass);
    if v like '%casas_ocultas%' then continue; end if;
    novo := replace(v, 'COALESCE(fichas_pode(auth.uid()), false) AS "coalesce")', 'COALESCE(fichas_pode(auth.uid()), false) AS "coalesce") AND (d.unidade_id <> ALL ((SELECT public.casas_ocultas(''totvs''))::text[]))');
    if novo = v then raise exception 'visão % não mudou', n; end if;
    execute 'create or replace view public.' || quote_ident(n) || ' as ' || novo;
  end loop;
end $do$;

-- 5. Projetos escondidos não voltam quando o acesso é salvo de novo em Usuários --------------------------------------------
select pg_temp.trocar('acessos_aplicar', 'from public.workspaces w where not w.restrito on conflict do nothing;',
  'from public.workspaces w where not w.restrito and not exists (select 1 from public.acessos_projetos_ocultos h where h.user_id = p_user and h.workspace_id = w.id) on conflict do nothing;', 1);
