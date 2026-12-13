-- Busca geral nas notas (13/12/2026, pedido do dono: "pesquise nome ou qualquer coisa em todas as notas existentes,
-- não apenas de um mês; fornecedor, item, qualquer coisa"). Tela: components/BuscaNotas.tsx, no topo da página Notas.
-- Uma função só, notas_busca_geral, procura em todos os tipos de nota guardados:
--   nfe      = NF-e recebidas (notas: SEFAZ, UVT e avulsas) e os itens delas (notas_itens)
--   emitida  = NF-e emitidas pela Brasico77 0002 no emissor do Sebrae (nfe_emitidas + itens)
--   nfse     = NFS-e emitidas e tomadas (nfse_notas)
--   cte      = CT-e (cte_notas)
-- (As NFC-e de venda ficam de fora: são vendas ao consumidor, com página própria.)
-- Cada palavra digitada precisa aparecer (sem acento e sem maiúscula) no nome do fornecedor/cliente ou na descrição de
-- um mesmo item. Palavra só de números (3 ou mais dígitos) também procura no número, no CNPJ e na chave.
-- Rápida: busca_norm (unaccent imutável) + índices de trigramas no nome do fornecedor e na descrição dos itens; a
-- palavra mais longa usa o índice e as outras conferem por cima.
-- Quem vê: as NF-e recebidas para quem lê notas (notas_pode_ler: sócios e o setor de compras); os outros tipos só os
-- sócios (notas_pode_ver), como nas tabelas.
-- Devolve { total, valor, primeira, ultima, por_tipo, contrapartes, itens, resultados }.

create or replace function public.busca_norm(p text) returns text
language sql immutable parallel safe
set search_path = public, extensions
as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))) $$;

create index if not exists notas_busca_nome on public.notas
  using gin (public.busca_norm(coalesce(emitente_nome, '') || ' ' || coalesce(observacao, '')) extensions.gin_trgm_ops);
create index if not exists notas_itens_busca on public.notas_itens
  using gin (public.busca_norm(descricao) extensions.gin_trgm_ops);

create or replace function public.notas_busca_geral(
  p_termo text,
  p_tipos text[] default null,          -- null = todos os que a pessoa pode ver
  p_empresa text default null,          -- CNPJ da empresa do grupo (ou raiz de 8 dígitos)
  p_de date default null,
  p_ate date default null,
  p_valor_min numeric default null,
  p_valor_max numeric default null,
  p_onde text default 'tudo',           -- tudo · nome · item · numero
  p_situacao text default null,         -- null · validas (sem canceladas) · canceladas · completas · resumo
  p_ordem text default 'recentes',      -- recentes · antigas · valor
  p_limite int default 50,
  p_inicio int default 0
) returns jsonb
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_ler boolean := coalesce(public.notas_pode_ler(v_uid), false);
  v_ver boolean := coalesce(public.notas_pode_ver(v_uid), false);
  v_palavras text[];
  v_pats text[];
  v_longa text;
  v_num text[];
  v_tem boolean;
  v_nome boolean := coalesce(p_onde, 'tudo') in ('tudo', 'nome');
  v_item boolean := coalesce(p_onde, 'tudo') in ('tudo', 'item');
  v_numero boolean := coalesce(p_onde, 'tudo') in ('tudo', 'numero');
  v_tipos text[];
  v_emp text := nullif(regexp_replace(coalesce(p_empresa, ''), '\D', '', 'g'), '');
  v_res jsonb;
begin
  if not v_ler and not v_ver then raise exception 'sem acesso às notas'; end if;

  v_palavras := array(select w from unnest(regexp_split_to_array(public.busca_norm(trim(coalesce(p_termo, ''))), '\s+')) w where length(w) > 0);
  v_tem := cardinality(v_palavras) > 0;
  v_pats := array(select '%' || replace(replace(w, '%', ''), '_', '\_') || '%' from unnest(v_palavras) w);
  v_longa := coalesce((select p from unnest(v_pats) p order by length(p) desc limit 1), '%');
  -- a busca por número só vale quando todas as palavras são números (3+ dígitos)
  v_num := case when v_tem and (select bool_and(w ~ '^[0-9./-]{3,}$') from unnest(v_palavras) w)
                then array(select regexp_replace(w, '\D', '', 'g') from unnest(v_palavras) w) end;
  if v_num is not null and (select bool_or(length(x) < 3) from unnest(v_num) x) then v_num := null; end if;

  v_tipos := coalesce(p_tipos, array['nfe','emitida','nfse','cte']);
  if not v_ver then v_tipos := array(select t from unnest(v_tipos) t where t = 'nfe'); end if;
  if not v_ler then v_tipos := array(select t from unnest(v_tipos) t where t <> 'nfe'); end if;
  p_limite := least(greatest(coalesce(p_limite, 50), 1), 200);

  with
  -- NF-e recebidas: quem bateu pelo nome, pelo número e pelos itens (com índice)
  nfe_nome as (
    select n.chave from notas n
     where v_tem and v_nome and 'nfe' = any(v_tipos)
       and public.busca_norm(coalesce(n.emitente_nome, '') || ' ' || coalesce(n.observacao, '')) like v_longa
       and public.busca_norm(coalesce(n.emitente_nome, '') || ' ' || coalesce(n.observacao, '')) like all (v_pats)
  ),
  nfe_num as (
    select n.chave from notas n
     where v_num is not null and v_numero and 'nfe' = any(v_tipos)
       and (select bool_and(coalesce(n.emitente_cnpj, '') || ' ' || n.chave like '%' || x || '%') from unnest(v_num) x)
  ),
  itens_nfe as (
    select i.chave, i.descricao, i.quantidade, i.unidade, i.valor_unitario, i.valor_total
      from notas_itens i
     where v_tem and v_item and 'nfe' = any(v_tipos)
       and public.busca_norm(i.descricao) like v_longa
       and public.busca_norm(i.descricao) like all (v_pats)
  ),
  itens_emit as (
    select x.nota_id::text id, x.nome descricao, x.quantidade, x.unidade, x.valor_unitario, x.total valor_total
      from nfe_emitidas_itens x
     where v_tem and v_item and 'emitida' = any(v_tipos) and not coalesce(x.removido, false)
       and public.busca_norm(x.nome) like all (v_pats)
  ),
  achados_itens as (
    select 'nfe'::text tipo, chave id, descricao, quantidade, unidade, valor_unitario, valor_total from itens_nfe
    union all
    select 'emitida', id, descricao, quantidade, unidade, valor_unitario, valor_total from itens_emit
  ),
  cand_nfe as (
    select chave from nfe_nome union select chave from nfe_num union select chave from itens_nfe
  ),
  base as (
    select 'nfe'::text tipo, n.chave id, n.chave, n.empresa_cnpj,
           n.emitente_nome contraparte, n.emitente_cnpj contraparte_doc, 'fornecedor'::text papel,
           case when n.chave ~ '^\d{44}$' then (substr(n.chave, 26, 9))::bigint::text end numero,
           case when n.chave ~ '^\d{44}$' then (substr(n.chave, 23, 3))::int::text end serie,
           n.emissao, n.valor, n.situacao, n.completa, n.origem,
           n.chave in (select chave from nfe_nome) por_nome,
           n.chave in (select chave from nfe_num) por_numero
      from notas n
     where 'nfe' = any(v_tipos) and (not v_tem or n.chave in (select chave from cand_nfe))
    union all
    select 'emitida', e.id::text, e.chave, e.emitente_cnpj,
           e.cliente_nome, e.cliente_cnpj, 'cliente',
           e.numero::text, e.serie, e.emitida_em at time zone 'America/Fortaleza', e.total, e.situacao, true, 'sebrae',
           v_tem and v_nome and public.busca_norm(coalesce(e.cliente_nome, '') || ' ' || coalesce(e.cliente_cidade, '')) like all (v_pats),
           v_num is not null and v_numero and (select bool_and(coalesce(e.cliente_cnpj, '') || ' ' || coalesce(e.chave, '') || ' ' || coalesce(e.numero::text, '') like '%' || x || '%') from unnest(v_num) x)
      from nfe_emitidas e
     where 'emitida' = any(v_tipos)
    union all
    select 'nfse', s.empresa_cnpj || ':' || s.chave, s.chave, s.empresa_cnpj,
           case when s.papel = 'emitida' then s.tomador_nome else s.emitente_nome end,
           case when s.papel = 'emitida' then s.tomador_doc else s.emitente_cnpj end,
           case when s.papel = 'emitida' then 'tomador' else 'prestador' end,
           s.numero, null, s.emissao, s.valor_servico, s.situacao, true, s.papel,
           v_tem and v_nome and public.busca_norm(concat_ws(' ', s.emitente_nome, s.tomador_nome, s.descricao, s.emitente_municipio)) like all (v_pats),
           v_num is not null and v_numero and (select bool_and(concat_ws(' ', s.emitente_cnpj, s.tomador_doc, s.chave, s.numero) like '%' || x || '%') from unnest(v_num) x)
      from nfse_notas s
     where 'nfse' = any(v_tipos)
    union all
    select 'cte', c.empresa_cnpj || ':' || c.chave, c.chave, c.empresa_cnpj,
           c.emitente_nome, c.emitente_cnpj, 'transportadora',
           c.numero, c.serie, c.emissao, c.valor_prestacao, c.situacao, true, array_to_string(c.papeis, ','),
           v_tem and v_nome and public.busca_norm(concat_ws(' ', c.emitente_nome, c.remetente_nome, c.destinatario_nome, c.tomador_nome, c.produto, c.origem, c.destino)) like all (v_pats),
           v_num is not null and v_numero and (select bool_and(concat_ws(' ', c.emitente_cnpj, c.remetente_doc, c.destinatario_doc, c.tomador_doc, c.chave, c.numero) like '%' || x || '%') from unnest(v_num) x)
      from cte_notas c
     where 'cte' = any(v_tipos)
  ),
  com_item as (select distinct tipo, id from achados_itens),
  resultado as (
    select b.*, (ci.id is not null) por_item
      from base b
      left join com_item ci on ci.tipo = b.tipo and ci.id = b.id
     where (not v_tem or b.por_nome or b.por_numero or ci.id is not null)
       and (v_emp is null or b.empresa_cnpj = v_emp or (length(v_emp) = 8 and left(b.empresa_cnpj, 8) = v_emp))
       and (p_de is null or b.emissao >= (p_de::timestamp at time zone 'America/Fortaleza'))
       and (p_ate is null or b.emissao < ((p_ate + 1)::timestamp at time zone 'America/Fortaleza'))
       and (p_valor_min is null or b.valor >= p_valor_min)
       and (p_valor_max is null or b.valor <= p_valor_max)
       and (p_situacao is null
            or (p_situacao = 'validas' and coalesce(b.situacao, '') not in ('cancelada', 'rascunho'))
            or (p_situacao = 'canceladas' and b.situacao = 'cancelada')
            or (p_situacao = 'completas' and b.tipo = 'nfe' and b.completa and b.origem = 'sefaz')
            or (p_situacao = 'resumo' and b.tipo = 'nfe' and not b.completa and b.origem in ('sefaz', 'uvt')))
  ),
  ordenado as (
    select r.*, row_number() over (order by
              case when p_ordem = 'valor' then r.valor end desc nulls last,
              case when p_ordem = 'antigas' then r.emissao end asc nulls last,
              r.emissao desc nulls last, r.id) rn
      from resultado r
  ),
  pagina as (
    select o.*, (select jsonb_agg(jsonb_build_object('descricao', a.descricao, 'quantidade', a.quantidade, 'unidade', a.unidade,
                   'valor_unitario', a.valor_unitario, 'valor_total', a.valor_total))
                   from (select * from achados_itens a where a.tipo = o.tipo and a.id = o.id limit 4) a) itens,
                 (select count(*) from achados_itens a where a.tipo = o.tipo and a.id = o.id) itens_qtd
      from ordenado o
     where o.rn > greatest(coalesce(p_inicio, 0), 0) and o.rn <= greatest(coalesce(p_inicio, 0), 0) + p_limite
  )
  select jsonb_build_object(
    'palavras', to_jsonb(v_palavras),
    'tipos', to_jsonb(v_tipos),
    'total', (select count(*) from resultado),
    'valor', (select coalesce(sum(valor) filter (where coalesce(situacao, '') not in ('cancelada', 'rascunho')), 0) from resultado),
    'primeira', (select min(emissao) from resultado),
    'ultima', (select max(emissao) from resultado),
    'por_tipo', (select coalesce(jsonb_object_agg(tipo, jsonb_build_object('notas', n, 'valor', v)), '{}'::jsonb)
                   from (select tipo, count(*) n, coalesce(sum(valor) filter (where coalesce(situacao, '') not in ('cancelada', 'rascunho')), 0) v
                           from resultado group by tipo) t),
    'contrapartes', (select coalesce(jsonb_agg(c order by ord desc), '[]'::jsonb) from (
                      select jsonb_build_object('nome', max(contraparte), 'doc', contraparte_doc, 'notas', count(*),
                               'valor', coalesce(sum(valor) filter (where coalesce(situacao, '') not in ('cancelada', 'rascunho')), 0),
                               'ultima', max(emissao)) c,
                             coalesce(sum(valor), 0) ord
                        from resultado where contraparte_doc is not null group by contraparte_doc order by ord desc limit 6) x),
    -- quando achou por item: quanto foi comprado e por quanto (só NF-e recebidas)
    'itens', (select jsonb_build_object('linhas', count(*), 'valor', coalesce(sum(i.valor_total), 0),
                       'preco_min', min(i.valor_unitario), 'preco_max', max(i.valor_unitario),
                       'ultimo', (select jsonb_build_object('descricao', i2.descricao, 'valor_unitario', i2.valor_unitario, 'unidade', i2.unidade,
                                          'emissao', r2.emissao, 'fornecedor', r2.contraparte)
                                    from itens_nfe i2 join resultado r2 on r2.tipo = 'nfe' and r2.id = i2.chave
                                   order by r2.emissao desc nulls last limit 1))
                from itens_nfe i join resultado r on r.tipo = 'nfe' and r.id = i.chave and coalesce(r.situacao, '') <> 'cancelada'),
    'resultados', (select coalesce(jsonb_agg(jsonb_build_object(
                      'tipo', tipo, 'id', id, 'chave', chave, 'empresa_cnpj', empresa_cnpj, 'contraparte', contraparte,
                      'contraparte_doc', contraparte_doc, 'papel', papel, 'numero', numero, 'serie', serie, 'emissao', emissao,
                      'valor', valor, 'situacao', situacao, 'completa', completa, 'origem', origem,
                      'por_nome', por_nome, 'por_numero', por_numero, 'por_item', por_item, 'itens', itens, 'itens_qtd', itens_qtd) order by rn), '[]'::jsonb)
                    from pagina)
  ) into v_res;
  return v_res;
end $$;

revoke all on function public.notas_busca_geral(text, text[], text, date, date, numeric, numeric, text, text, text, int, int) from public, anon;
grant execute on function public.notas_busca_geral(text, text[], text, date, date, numeric, numeric, text, text, text, int, int) to authenticated;
