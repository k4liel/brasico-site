-- =====================================================================
-- Índice de preços · leitura da página nova (14/12/2026; prévia "B com o topo da A", escolhida pelo dono):
-- números no topo, menu lateral (Visão geral, Produtos, Fornecedores, Altas e baixas, Cruzamentos, Juntar produtos)
-- e a ficha de cada produto e de cada fornecedor. Tudo sobre indice_compras (supabase/indice_compras.sql).
--
-- Convenções:
--   compras que contam = ativo, não duplicada, tipo 'compra', fornecedor de fora do grupo (indice_base)
--   preço comparável    = preco_base (por kg/L/un) com conv <> 'sem' e fora_da_curva = false
--   "agora"             = mediana dos últimos 90 dias; "há um ano" = mediana de 455 a 275 dias atrás
--   filtros da página   = período em dias (null = tudo), casa, categoria e "só insumos"
-- Quem lê: precos_pode.
-- =====================================================================

create or replace function public.indice_base(p_dias int, p_casa text, p_categoria text, p_insumos boolean)
returns setof public.indice_compras language sql stable set search_path = public as $$
  select * from public.indice_compras c
  where c.ativo and not c.duplicada and c.tipo = 'compra' and not c.fornecedor_grupo
    and (p_dias is null or c.data > current_date - p_dias)
    and (p_casa is null or c.casa = p_casa)
    and (p_categoria is null or c.categoria = p_categoria)
    and (not coalesce(p_insumos, false) or public.precos_e_insumo(c.categoria))
$$;

-- nome do fornecedor: o do cadastro de compras (se houver) ou o mais usado nas notas
create or replace function public.indice_nome_fornecedor(p_raiz text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce(nullif(f.nome, ''), f.razao_social) from public.compras_fornecedores f
     where f.mesclado_em is null and left(regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g'), 8) = p_raiz limit 1),
    (select mode() within group (order by fornecedor_nome) from public.indice_compras where fornecedor_raiz = p_raiz))
$$;

-- confere a busca: cada palavra tem de estar no nome do produto ou num dos nomes de nota dele
create or replace function public.indice_bate(p_id bigint, p_nome text, p_busca text) returns boolean
language sql stable set search_path = public as $$
  select coalesce(nullif(trim(p_busca), ''), '') = ''
    or not exists (
      select 1 from regexp_split_to_table(public.precos_normalizar(p_busca), ' ') w
      where w <> '' and public.precos_normalizar(p_nome) not like '%' || w || '%'
        and not exists (select 1 from public.indice_produto_nomes pn where pn.produto_id = p_id and pn.descricao_norm like '%' || w || '%'))
$$;

-- ---------------------------------------------------------------------
-- Topo: os números que ficam sempre em cima
-- ---------------------------------------------------------------------
create or replace function public.indice_topo(p_dias int default 365, p_casa text default null, p_categoria text default null, p_insumos boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with p as (select * from public.indice_base(p_dias, p_casa, p_categoria, p_insumos)),
  forn as (select fornecedor_raiz, sum(gasto) g from p group by 1),
  agora as (select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) pr, sum(gasto) g
            from public.indice_base(90, p_casa, p_categoria, p_insumos)
            where produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2 having count(*) >= 2),
  antes as (select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) pr
            from public.indice_base(455, p_casa, p_categoria, p_insumos)
            where data <= current_date - 275 and produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2 having count(*) >= 2),
  cesta as (select a.g, a.pr / o.pr - 1 v from agora a join antes o using (produto_id, unidade_base)
            where o.pr > 0 and a.pr / o.pr between 0.2 and 5),
  pf as (select produto_id, unidade_base, fornecedor_raiz, percentile_cont(0.5) within group (order by preco_base) pr, sum(qtd_base) q, sum(gasto) g
         from public.indice_base(180, p_casa, p_categoria, p_insumos)
         where produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2, 3),
  eco as (select greatest(pf.q * pf.pr - pf.q * m.mp, 0) e from pf
          join (select produto_id, unidade_base, min(pr) mp, count(*) n from pf group by 1, 2) m using (produto_id, unidade_base) where m.n >= 2),
  meses as (select date_trunc('month', data)::date m, sum(gasto) g from p
            where data >= date_trunc('month', current_date) - interval '23 months' group by 1)
  select jsonb_build_object(
    'gasto', (select coalesce(sum(gasto), 0) from p),
    'gasto_ant', case when p_dias is null then null else
       (select coalesce(sum(gasto), 0) from public.indice_base(2 * p_dias, p_casa, p_categoria, p_insumos) where data <= current_date - p_dias) end,
    'itens', (select count(*) from p),
    'produtos', (select count(distinct produto_id) from p),
    'fornecedores', (select count(*) from forn),
    'top10_pct', (select round(100 * sum(g) / nullif((select sum(g) from forn), 0)) from (select g from forn order by g desc limit 10) t),
    'inflacao', (select round((100 * sum(g * v) / nullif(sum(g), 0))::numeric, 1) from cesta),
    'inflacao_itens', (select count(*) from cesta),
    'economia', (select round(coalesce(sum(e), 0)) from eco),
    'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'gasto', round(g)) order by m), '[]') from meses),
    'desde', (select min(data) from public.indice_compras where ativo),
    'linhas', (select count(*) from public.indice_compras where ativo),
    'atualizado_em', (select max(atualizado_em) from public.indice_compras),
    'casas', (select coalesce(jsonb_agg(casa order by o), '[]') from (select casa, min(ordem) o from public.indice_casas group by 1) c),
    'categorias', (select coalesce(jsonb_agg(categoria order by categoria), '[]') from (select distinct categoria from public.indice_categorias_ncm) c)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Visão geral
-- ---------------------------------------------------------------------
create or replace function public.indice_geral(p_dias int default 365, p_casa text default null, p_categoria text default null, p_insumos boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with p as (select * from public.indice_base(p_dias, p_casa, p_categoria, p_insumos)),
  tudo as (select * from public.indice_base(null, p_casa, p_categoria, p_insumos)),
  tot as (select nullif(sum(gasto), 0) t from p)
  select jsonb_build_object(
    'anos', (select coalesce(jsonb_agg(jsonb_build_object('ano', a, 'gasto', round(g), 'itens', n, 'fornecedores', f) order by a), '[]')
             from (select extract(year from data)::int a, sum(gasto) g, count(*) n, count(distinct fornecedor_raiz) f from tudo group by 1) x),
    'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'gasto', round(g)) order by m), '[]')
              from (select date_trunc('month', data)::date m, sum(gasto) g from p
                    where data >= date_trunc('month', current_date) - interval '23 months' group by 1) x),
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'gasto', round(g), 'produtos', n,
                     'pct', round(100 * g / (select t from tot), 1)) order by g desc), '[]')
                   from (select categoria, sum(gasto) g, count(distinct produto_id) n from p group by 1) x),
    'grupos', (select coalesce(jsonb_agg(jsonb_build_object('grupo', grupo, 'categoria', categoria, 'gasto', round(g)) order by g desc), '[]')
               from (select grupo, categoria, sum(gasto) g from p group by 1, 2 order by 3 desc limit 15) x),
    'fornecedores', (select coalesce(jsonb_agg(jsonb_build_object('raiz', fornecedor_raiz, 'nome', public.indice_nome_fornecedor(fornecedor_raiz),
                       'gasto', round(g), 'produtos', n, 'pct', round(100 * g / (select t from tot), 1)) order by g desc), '[]')
                     from (select fornecedor_raiz, sum(gasto) g, count(distinct produto_id) n from p group by 1 order by 2 desc limit 10) x),
    'casas', (select coalesce(jsonb_agg(jsonb_build_object('casa', casa, 'gasto', round(g), 'pct', round(100 * g / (select t from tot), 1)) order by g desc), '[]')
              from (select casa, sum(gasto) g from p group by 1) x),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object('id', produto_id, 'nome', nome, 'gasto', round(g)) order by g desc), '[]')
                 from (select p.produto_id, max(ip.nome) nome, sum(p.gasto) g from p join public.indice_produtos ip on ip.id = p.produto_id
                       group by 1 order by 3 desc limit 10) x)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Produtos: lista com busca, preço agora × há um ano, mais barato e a linha de 18 meses
-- p_ordem: gasto · alta · baixa · recente · nome
-- ---------------------------------------------------------------------
create or replace function public.indice_produtos(p_busca text default null, p_dias int default 365, p_casa text default null, p_categoria text default null,
  p_insumos boolean default false, p_ordem text default 'gasto', p_limite int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with m as (select produto_id, sum(gasto) g, count(*) n, count(distinct fornecedor_raiz) nf, max(data) ultima
             from public.indice_base(p_dias, p_casa, p_categoria, p_insumos) where produto_id is not null group by 1),
  f as (select m.*, ip.nome, ip.categoria, ip.grupo, ip.unidade_base ub from m join public.indice_produtos ip on ip.id = m.produto_id
        where public.indice_bate(ip.id, ip.nome, p_busca)),
  pr as (select c.produto_id,
           percentile_cont(0.5) within group (order by c.preco_base) filter (where c.data > current_date - 90) agora,
           percentile_cont(0.5) within group (order by c.preco_base) filter (where c.data <= current_date - 275) ano,
           (array_agg(c.preco_base order by c.data desc))[1] ultimo
         from public.indice_base(455, p_casa, null, false) c join f on f.produto_id = c.produto_id and c.unidade_base = f.ub
         where c.conv <> 'sem' and not c.fora_da_curva group by 1),
  j as (select f.*, pr.agora, pr.ano, pr.ultimo,
          case when pr.agora > 0 and pr.ano > 0 and pr.agora / pr.ano between 0.2 and 5 then round(((pr.agora / pr.ano - 1) * 100)::numeric, 1) end var
        from f left join pr using (produto_id)),
  top as (select * from j
          order by case when p_ordem = 'alta' and g >= 500 then var end desc nulls last,
                   case when p_ordem = 'baixa' and g >= 500 then var end asc nulls last,
                   case when p_ordem = 'recente' then ultima end desc,
                   case when p_ordem = 'nome' then nome end,
                   g desc
          limit greatest(1, least(coalesce(p_limite, 100), 500))),
  pf as (select c.produto_id, c.fornecedor_raiz, percentile_cont(0.5) within group (order by c.preco_base) pr, sum(c.qtd_base) q, sum(c.gasto) g
         from public.indice_base(180, p_casa, null, false) c join top on top.produto_id = c.produto_id and c.unidade_base = top.ub
         where c.conv <> 'sem' and not c.fora_da_curva group by 1, 2),
  barato as (select produto_id, (array_agg(fornecedor_raiz order by pr))[1] raiz, min(pr) pr, count(*) n,
               sum(q * pr) - sum(q) * min(pr) eco from pf group by 1),
  faisca as (select c.produto_id, jsonb_agg(round(x.pr::numeric, 2) order by x.m) pts
             from top c cross join lateral (
               select date_trunc('month', k.data) m, percentile_cont(0.5) within group (order by k.preco_base) pr
               from public.indice_compras k
               where k.produto_id = c.produto_id and k.unidade_base = c.ub and k.ativo and not k.duplicada and not k.fora_da_curva
                 and k.conv <> 'sem' and k.data >= date_trunc('month', current_date) - interval '17 months'
                 and (p_casa is null or k.casa = p_casa)
               group by 1) x group by 1)
  select jsonb_build_object(
    'total', (select count(*) from j),
    'itens', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.produto_id, 'nome', t.nome, 'categoria', t.categoria, 'grupo', t.grupo, 'unidade', t.ub,
        'gasto', round(t.g), 'compras', t.n, 'fornecedores', t.nf, 'ultima', t.ultima,
        'agora', round(t.agora::numeric, 2), 'ano', round(t.ano::numeric, 2), 'ultimo', round(t.ultimo::numeric, 2), 'var', t.var,
        'barato', case when b.n >= 2 then jsonb_build_object('raiz', b.raiz, 'nome', public.indice_nome_fornecedor(b.raiz), 'preco', round(b.pr::numeric, 2)) end,
        'economia', case when b.n >= 2 then round(greatest(b.eco, 0)) end,
        'faisca', fa.pts)
      order by case when p_ordem = 'alta' and t.g >= 500 then t.var end desc nulls last,
               case when p_ordem = 'baixa' and t.g >= 500 then t.var end asc nulls last,
               case when p_ordem = 'recente' then t.ultima end desc,
               case when p_ordem = 'nome' then t.nome end,
               t.g desc)
      from top t left join barato b using (produto_id) left join faisca fa using (produto_id)), '[]')
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Ficha do produto (todas as casas)
-- ---------------------------------------------------------------------
create or replace function public.indice_produto(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_ub text;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  select unidade_base into v_ub from public.indice_produtos where id = p_id;
  with b as (select * from public.indice_base(null, null, null, false) where produto_id = p_id),
  bp as (select * from b where unidade_base = v_ub and conv <> 'sem' and not fora_da_curva),
  agora as (select percentile_cont(0.5) within group (order by preco_base) pr from bp where data > current_date - 90),
  ano as (select percentile_cont(0.5) within group (order by preco_base) pr from bp where data between current_date - 455 and current_date - 275),
  forn as (select fornecedor_raiz raiz, count(*) n, percentile_cont(0.5) within group (order by preco_base) pr, sum(gasto) g, sum(qtd_base) q,
             max(data) ultima, (array_agg(preco_base order by data desc))[1] ultimo
           from bp where data > current_date - 365 group by 1),
  med as (select percentile_cont(0.5) within group (order by preco_base) pr from bp)
  select jsonb_build_object(
    'id', ip.id, 'nome', ip.nome, 'nome_manual', ip.nome_manual, 'grupo', ip.grupo, 'categoria', ip.categoria, 'unidade', ip.unidade_base,
    'familia', ip.familia, 'insumo', ip.insumo_id is not null,
    'ncm', (select mode() within group (order by ncm) from b where ncm is not null),
    'compras', (select count(*) from b), 'gasto', (select round(sum(gasto)) from b), 'desde', (select min(data) from b), 'ultima', (select max(data) from b),
    'qtd_12m', (select round(sum(qtd_base)) from b where data > current_date - 365 and unidade_base = v_ub),
    'gasto_12m', (select round(sum(gasto)) from b where data > current_date - 365),
    'agora', (select round(pr::numeric, 2) from agora), 'ano', (select round(pr::numeric, 2) from ano),
    'ultimo', (select jsonb_build_object('preco', round(preco_base::numeric, 2), 'data', data, 'fornecedor', fornecedor_nome, 'casa', casa)
               from bp order by data desc, id desc limit 1),
    'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'preco', round(pr::numeric, 2), 'menor', round(mn::numeric, 2), 'maior', round(mx::numeric, 2),
                 'qtd', round(q::numeric, 1), 'gasto', round(g)) order by m), '[]')
              from (select date_trunc('month', data)::date m, percentile_cont(0.5) within group (order by preco_base) pr, min(preco_base) mn, max(preco_base) mx,
                      sum(qtd_base) q, sum(gasto) g from bp where data >= date_trunc('month', current_date) - interval '35 months' group by 1) x),
    'fornecedores', (select coalesce(jsonb_agg(jsonb_build_object('raiz', raiz, 'nome', public.indice_nome_fornecedor(raiz), 'compras', n,
                        'preco', round(pr::numeric, 2), 'ultimo', round(ultimo::numeric, 2), 'ultima', ultima, 'gasto', round(g), 'qtd', round(q::numeric, 1),
                        'economia', round(greatest(q * pr - q * (select min(pr) from forn), 0))) order by g desc), '[]') from forn),
    'casas', (select coalesce(jsonb_agg(jsonb_build_object('casa', casa, 'compras', n, 'preco', round(pr::numeric, 2), 'qtd', round(q::numeric, 1),
                 'gasto', round(g), 'ultima', ultima) order by g desc), '[]')
              from (select casa, count(*) n, percentile_cont(0.5) within group (order by preco_base) pr, sum(qtd_base) q, sum(gasto) g, max(data) ultima
                    from bp where data > current_date - 365 group by 1) x),
    'epoca', (select coalesce(jsonb_agg(jsonb_build_object('mes', mes, 'indice', round((idx * 100)::numeric), 'anos', anos) order by mes), '[]')
              from (select mes, avg(rel) idx, count(distinct ano) anos from (
                      select extract(month from bp.data)::int mes, ym.ano, bp.preco_base / nullif(ym.md, 0) rel
                      from bp join (select extract(year from data)::int ano, percentile_cont(0.5) within group (order by preco_base) md
                                    from bp group by 1) ym on ym.ano = extract(year from bp.data)::int) z group by mes) y),
    'nomes', (select coalesce(jsonb_agg(jsonb_build_object('descricao', pn.descricao_norm, 'origem', pn.origem, 'exemplo', x.ex, 'compras', coalesce(x.n, 0),
                 'ultima', x.ultima, 'fornecedor', x.forn) order by coalesce(x.n, 0) desc), '[]')
              from public.indice_produto_nomes pn
              left join lateral (select count(*) n, max(data) ultima, (array_agg(descricao order by data desc))[1] ex,
                                        (array_agg(fornecedor_nome order by data desc))[1] forn
                                 from public.indice_compras c where c.descricao_norm = pn.descricao_norm and c.ativo) x on true
              where pn.produto_id = p_id),
    'recentes', (select coalesce(jsonb_agg(jsonb_build_object('data', data, 'descricao', descricao, 'fornecedor', fornecedor_nome, 'raiz', fornecedor_raiz,
                    'casa', casa, 'quantidade', quantidade, 'unidade', unidade, 'preco', round(preco, 2), 'preco_base', round(preco_base::numeric, 2),
                    'gasto', round(gasto, 2), 'fonte', fonte, 'ref', ref, 'fora', fora_da_curva) order by data desc, id desc), '[]')
                 from (select * from b order by data desc, id desc limit 30) x),
    'parecidos', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.nome, 'unidade', o.unidade_base, 'gasto', round(o.g), 'preco', round(o.pr::numeric, 2))
                     order by o.g desc), '[]')
                  from (select p2.id, p2.nome, p2.unidade_base, sum(c.gasto) g,
                               percentile_cont(0.5) within group (order by c.preco_base) filter (where c.conv <> 'sem' and not c.fora_da_curva) pr
                        from public.indice_produtos p2 join public.indice_compras c on c.produto_id = p2.id and c.ativo
                        where p2.familia = ip.familia and p2.id <> ip.id and c.data > current_date - 730
                        group by 1, 2, 3 order by 4 desc limit 12) o)
  ) into r
  from public.indice_produtos ip where ip.id = p_id;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Fornecedores
-- ---------------------------------------------------------------------
create or replace function public.indice_fornecedores(p_busca text default null, p_dias int default 365, p_casa text default null, p_categoria text default null,
  p_insumos boolean default false, p_limite int default 300)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with p as (select * from public.indice_base(p_dias, p_casa, p_categoria, p_insumos) where fornecedor_raiz is not null),
  ant as (select fornecedor_raiz, sum(gasto) g from public.indice_base(2 * p_dias, p_casa, p_categoria, p_insumos)
          where p_dias is not null and data <= current_date - p_dias group by 1),
  f as (select fornecedor_raiz raiz, sum(gasto) g, count(*) n, count(distinct produto_id) np, count(distinct ref) notas, max(data) ultima,
          min(data) primeira, count(distinct casa) nc, mode() within group (order by categoria) cat, array_agg(distinct casa) casas
        from p group by 1),
  tot as (select nullif(sum(g), 0) t from f),
  j as (select f.*, public.indice_nome_fornecedor(f.raiz) nome, ant.g g_ant from f left join ant on ant.fornecedor_raiz = f.raiz),
  jf as (select * from j
         where coalesce(nullif(trim(p_busca), ''), '') = '' or public.busca_norm(nome) like '%' || public.busca_norm(trim(p_busca)) || '%'
            or (regexp_replace(coalesce(p_busca, ''), '\D', '', 'g') <> '' and raiz like regexp_replace(p_busca, '\D', '', 'g') || '%'))
  select jsonb_build_object(
    'total', (select count(*) from jf),
    'itens', coalesce((select jsonb_agg(x order by (x->>'gasto')::numeric desc) from (
        select jsonb_build_object('raiz', raiz, 'nome', nome, 'gasto', round(g), 'gasto_ant', round(g_ant), 'compras', n, 'produtos', np, 'notas', notas,
          'ultima', ultima, 'primeira', primeira, 'categoria', cat, 'casas', casas, 'pct', round(100 * g / (select t from tot), 1)) x
        from jf order by g desc limit greatest(1, least(coalesce(p_limite, 300), 1000))) y), '[]')
  ) into r;
  return r;
end $$;

create or replace function public.indice_fornecedor(p_raiz text, p_casa text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with b as (select * from public.indice_base(null, p_casa, null, false) where fornecedor_raiz = p_raiz),
  prod as (select c.produto_id, max(ip.nome) nome, max(ip.unidade_base) ub, count(*) n, sum(c.gasto) g, max(c.data) ultima,
             percentile_cont(0.5) within group (order by c.preco_base) filter (where c.unidade_base = ip.unidade_base and c.conv <> 'sem' and not c.fora_da_curva and c.data > current_date - 180) pr,
             percentile_cont(0.5) within group (order by c.preco_base) filter (where c.unidade_base = ip.unidade_base and c.conv <> 'sem' and not c.fora_da_curva and c.data between current_date - 545 and current_date - 365) pr_ano
           from b c join public.indice_produtos ip on ip.id = c.produto_id where c.data > current_date - 730 group by 1),
  outros as (select c.produto_id, min(x.pr) melhor from prod c cross join lateral (
               select k.fornecedor_raiz, percentile_cont(0.5) within group (order by k.preco_base) pr
               from public.indice_base(180, p_casa, null, false) k
               where k.produto_id = c.produto_id and k.unidade_base = c.ub and k.conv <> 'sem' and not k.fora_da_curva and k.fornecedor_raiz <> p_raiz
               group by 1) x group by 1)
  select jsonb_build_object(
    'raiz', p_raiz, 'nome', public.indice_nome_fornecedor(p_raiz),
    'cnpjs', (select coalesce(jsonb_agg(distinct fornecedor_doc), '[]') from b where fornecedor_doc is not null),
    'nomes', (select coalesce(jsonb_agg(distinct fornecedor_nome), '[]') from b),
    'cadastro', (select jsonb_build_object('categoria', f.categoria, 'contato', f.contato_nome, 'whatsapp', coalesce(f.whatsapp, f.telefone),
                   'como_pedir', f.como_pedir, 'entrega', f.dias_entrega, 'pagamento', coalesce(f.forma_pagamento, '') || coalesce(' · ' || f.prazo_pagamento, ''),
                   'cidade', nullif(concat_ws('/', f.cidade, f.uf), ''))
                 from public.compras_fornecedores f where f.mesclado_em is null and left(regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g'), 8) = p_raiz limit 1),
    'gasto', (select round(sum(gasto)) from b), 'compras', (select count(*) from b), 'notas', (select count(distinct ref) from b),
    'desde', (select min(data) from b), 'ultima', (select max(data) from b),
    'gasto_12m', (select round(sum(gasto)) from b where data > current_date - 365),
    'gasto_12m_ant', (select round(sum(gasto)) from b where data between current_date - 730 and current_date - 366),
    'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'gasto', round(g), 'notas', n) order by m), '[]')
              from (select date_trunc('month', data)::date m, sum(gasto) g, count(distinct ref) n from b
                    where data >= date_trunc('month', current_date) - interval '23 months' group by 1) x),
    'casas', (select coalesce(jsonb_agg(jsonb_build_object('casa', casa, 'gasto', round(g), 'ultima', u) order by g desc), '[]')
              from (select casa, sum(gasto) g, max(data) u from b where data > current_date - 365 group by 1) x),
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'gasto', round(g)) order by g desc), '[]')
                   from (select categoria, sum(gasto) g from b where data > current_date - 365 group by 1) x),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object('id', p.produto_id, 'nome', p.nome, 'unidade', p.ub, 'compras', p.n, 'gasto', round(p.g),
                    'ultima', p.ultima, 'preco', round(p.pr::numeric, 2),
                    'var', case when p.pr > 0 and p.pr_ano > 0 and p.pr / p.pr_ano between 0.2 and 5 then round(((p.pr / p.pr_ano - 1) * 100)::numeric, 1) end,
                    'melhor', round(o.melhor::numeric, 2)) order by p.g desc), '[]')
                 from (select * from prod order by g desc limit 80) p left join outros o using (produto_id))
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Altas e baixas: últimos p_meses × os mesmos meses do ano anterior
-- ---------------------------------------------------------------------
create or replace function public.indice_altas_baixas(p_meses int default 3, p_casa text default null, p_categoria text default null,
  p_insumos boolean default false, p_minimo numeric default 1000)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; v_d int := greatest(1, least(coalesce(p_meses, 3), 12)) * 30;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with agora as (select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) pr, sum(gasto) g, count(*) n,
                   mode() within group (order by fornecedor_raiz) raiz
                 from public.indice_base(v_d, p_casa, p_categoria, p_insumos)
                 where produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2 having count(*) >= 2),
  antes as (select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) pr, count(*) n
            from public.indice_base(365 + v_d, p_casa, p_categoria, p_insumos)
            where data <= current_date - 365 and produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2 having count(*) >= 2),
  v as (select a.produto_id, a.unidade_base, ip.nome, ip.categoria, a.pr agora, o.pr antes, a.g, a.n, a.raiz, (a.pr / o.pr - 1) var
        from agora a join antes o using (produto_id, unidade_base) join public.indice_produtos ip on ip.id = a.produto_id
        where o.pr > 0 and a.pr / o.pr between 0.2 and 5),
  j as (select jsonb_build_object('id', produto_id, 'nome', nome, 'categoria', categoria, 'unidade', unidade_base, 'antes', round(antes::numeric, 2),
          'agora', round(agora::numeric, 2), 'var', round((var * 100)::numeric, 1), 'gasto', round(g), 'compras', n,
          'impacto', round((g - g / (1 + var))::numeric), 'fornecedor', public.indice_nome_fornecedor(raiz)) x, var, g from v where g >= coalesce(p_minimo, 0))
  select jsonb_build_object(
    'dias', v_d, 'comparados', (select count(*) from v),
    'inflacao', (select round((100 * sum(g * var) / nullif(sum(g), 0))::numeric, 1) from v),
    'impacto', (select round(sum(g - g / (1 + var))) from v),
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('categoria', categoria, 'inflacao', round((100 * s / nullif(t, 0))::numeric, 1), 'produtos', n, 'gasto', round(t)) order by t desc), '[]')
                   from (select categoria, sum(g * var) s, sum(g) t, count(*) n from v group by 1) x),
    'altas', (select coalesce(jsonb_agg(x order by var desc), '[]') from (select * from j where var > 0 order by var desc limit 40) a),
    'baixas', (select coalesce(jsonb_agg(x order by var), '[]') from (select * from j where var < 0 order by var limit 40) b),
    'impacto_maior', (select coalesce(jsonb_agg(x order by (x->>'impacto')::numeric desc), '[]') from (select * from j order by abs(g - g / (1 + var)) desc limit 15) c)
  ) into r;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Cruzamentos: casas · fornecedor · epoca · producao
-- ---------------------------------------------------------------------
create or replace function public.indice_cruzamento(p_tipo text, p_casa text default null, p_categoria text default null, p_insumos boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;

  if p_tipo = 'casas' then
    -- o mesmo produto comprado por mais de uma casa (6 meses): quanto cada uma paga e quanto a mais custou
    with pc as (select produto_id, unidade_base, casa, percentile_cont(0.5) within group (order by preco_base) pr, sum(qtd_base) q, sum(gasto) g, count(*) n,
                  mode() within group (order by fornecedor_raiz) raiz
                from public.indice_base(180, null, p_categoria, p_insumos)
                where produto_id is not null and conv <> 'sem' and not fora_da_curva and casa not like '%encerrado%' group by 1, 2, 3 having count(*) >= 2),
    m as (select produto_id, unidade_base, min(pr) mn, max(pr) mx, count(*) nc, sum(g) g, sum(q * pr) - sum(q) * min(pr) extra from pc group by 1, 2 having count(*) >= 2)
    select jsonb_build_object('tipo', 'casas',
      'extra', (select round(sum(extra)) from m where mx / mn <= 5),
      'itens', coalesce((select jsonb_agg(jsonb_build_object('id', m.produto_id, 'nome', ip.nome, 'unidade', m.unidade_base, 'menor', round(m.mn::numeric, 2),
          'maior', round(m.mx::numeric, 2), 'dif', round(((m.mx / m.mn - 1) * 100)::numeric), 'gasto', round(m.g), 'extra', round(m.extra),
          'casas', (select jsonb_agg(jsonb_build_object('casa', casa, 'preco', round(pr::numeric, 2), 'compras', n, 'fornecedor', public.indice_nome_fornecedor(raiz)) order by pr)
                    from pc where pc.produto_id = m.produto_id and pc.unidade_base = m.unidade_base)) order by m.extra desc)
        from (select * from m where mx / mn <= 5 and (p_casa is null or exists (select 1 from pc where pc.produto_id = m.produto_id and pc.casa = p_casa))
              order by extra desc limit 60) m join public.indice_produtos ip on ip.id = m.produto_id), '[]')) into r;

  elsif p_tipo = 'fornecedor' then
    -- o mesmo produto, mais barato em outro fornecedor (6 meses)
    with pf as (select produto_id, unidade_base, fornecedor_raiz raiz, percentile_cont(0.5) within group (order by preco_base) pr, sum(qtd_base) q, sum(gasto) g,
                  count(*) n, max(data) ultima
                from public.indice_base(180, p_casa, p_categoria, p_insumos)
                where produto_id is not null and conv <> 'sem' and not fora_da_curva group by 1, 2, 3),
    m as (select produto_id, unidade_base, min(pr) mn, count(*) nf, sum(g) g, sum(q * pr) - sum(q) * min(pr) eco from pf group by 1, 2 having count(*) >= 2)
    select jsonb_build_object('tipo', 'fornecedor',
      'economia', (select round(sum(eco)) from m),
      'itens', coalesce((select jsonb_agg(jsonb_build_object('id', m.produto_id, 'nome', ip.nome, 'unidade', m.unidade_base, 'gasto', round(m.g), 'economia', round(m.eco),
          'fornecedores', (select jsonb_agg(jsonb_build_object('raiz', raiz, 'nome', public.indice_nome_fornecedor(raiz), 'preco', round(pr::numeric, 2), 'compras', n,
                             'gasto', round(g), 'ultima', ultima) order by pr)
                           from pf where pf.produto_id = m.produto_id and pf.unidade_base = m.unidade_base)) order by m.eco desc)
        from (select * from m order by eco desc limit 60) m join public.indice_produtos ip on ip.id = m.produto_id), '[]')) into r;

  elsif p_tipo = 'epoca' then
    -- em que mês cada produto costuma ficar mais caro (preço do mês ÷ mediana do ano, média dos anos com dados)
    with b as (select produto_id, unidade_base, data, preco_base, gasto
               from public.indice_base(1460, p_casa, p_categoria, p_insumos)
               where produto_id is not null and conv <> 'sem' and not fora_da_curva),
    pg as (select produto_id, unidade_base, sum(gasto) g from b where data > current_date - 365 group by 1, 2 order by 3 desc limit 400),
    ym as (select b.produto_id, b.unidade_base, extract(year from b.data)::int ano, percentile_cont(0.5) within group (order by b.preco_base) md
           from b join pg using (produto_id, unidade_base) group by 1, 2, 3),
    rel as (select b.produto_id, b.unidade_base, ym.ano, extract(month from b.data)::int mes, b.preco_base / nullif(ym.md, 0) rel
            from b join ym on ym.produto_id = b.produto_id and ym.unidade_base = b.unidade_base and ym.ano = extract(year from b.data)::int),
    mm as (select produto_id, unidade_base, mes, avg(rel) idx, count(distinct ano) anos from rel group by 1, 2, 3),
    prod as (select produto_id, unidade_base, max(idx) - min(idx) amp, count(*) meses, min(anos) anos_min,
               (array_agg(mes order by idx desc))[1] pico, (array_agg(mes order by idx))[1] vale
             from mm group by 1, 2 having count(*) >= 9 and max(anos) >= 2)
    select jsonb_build_object('tipo', 'epoca',
      'itens', coalesce((select jsonb_agg(jsonb_build_object('id', p.produto_id, 'nome', ip.nome, 'unidade', p.unidade_base, 'gasto', round(pg.g),
          'amplitude', round((p.amp * 100)::numeric), 'pico', p.pico, 'vale', p.vale,
          'meses', (select jsonb_object_agg(mes, round((idx * 100)::numeric)) from mm where mm.produto_id = p.produto_id and mm.unidade_base = p.unidade_base))
          order by p.amp * sqrt(pg.g) desc)
        from (select * from prod where amp >= 0.15) p join pg using (produto_id, unidade_base) join public.indice_produtos ip on ip.id = p.produto_id
        ), '[]')) into r;
    r := jsonb_set(r, '{itens}', coalesce((select jsonb_agg(e) from (select e from jsonb_array_elements(r->'itens') e limit 60) x), '[]'));

  elsif p_tipo = 'producao' then
    -- o que a produção do Pipa vendeu às outras casas (NF-e emitidas)
    with e as (select c.*, ip.nome pnome from public.indice_compras c left join public.indice_produtos ip on ip.id = c.produto_id
               where c.fonte = 'emitida' and c.ativo and (p_casa is null or c.casa = p_casa))
    select jsonb_build_object('tipo', 'producao',
      'total', (select round(sum(gasto)) from e), 'notas', (select count(distinct ref) from e), 'desde', (select min(data) from e), 'ultima', (select max(data) from e),
      'casas', (select coalesce(jsonb_agg(jsonb_build_object('casa', casa, 'gasto', round(g), 'notas', n, 'ultima', u) order by g desc), '[]')
                from (select casa, sum(gasto) g, count(distinct ref) n, max(data) u from e group by 1) x),
      'meses', (select coalesce(jsonb_agg(jsonb_build_object('mes', m, 'gasto', round(g)) order by m), '[]')
                from (select date_trunc('month', data)::date m, sum(gasto) g from e group by 1) x),
      'produtos', (select coalesce(jsonb_agg(jsonb_build_object('id', produto_id, 'nome', coalesce(pnome, descricao), 'unidade', unidade, 'qtd', round(q::numeric, 1),
                     'gasto', round(g), 'preco', round(pr::numeric, 2), 'primeiro', round(p1::numeric, 2), 'ultimo', round(pu::numeric, 2)) order by g desc), '[]')
                   from (select produto_id, max(pnome) pnome, max(descricao) descricao, max(unidade) unidade, sum(quantidade) q, sum(gasto) g,
                           percentile_cont(0.5) within group (order by preco) pr, (array_agg(preco order by data))[1] p1, (array_agg(preco order by data desc))[1] pu
                         from e group by 1 order by 6 desc limit 60) x)) into r;
  else
    raise exception 'Cruzamento desconhecido: %', p_tipo;
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- Juntar produtos: pares parecidos na mesma família (nome parecido) para conferir
-- ---------------------------------------------------------------------
create table if not exists public.indice_produtos_distintos (
  a     bigint not null,
  b     bigint not null,
  por   uuid,
  em    timestamptz not null default now(),
  primary key (a, b)
);
alter table public.indice_produtos_distintos enable row level security;
drop policy if exists "precos le" on public.indice_produtos_distintos;
create policy "precos le" on public.indice_produtos_distintos for select to authenticated using (public.precos_pode((select auth.uid())));
revoke all on public.indice_produtos_distintos from anon;
grant select on public.indice_produtos_distintos to authenticated;
drop trigger if exists indice_produtos_distintos_sem_exclusao on public.indice_produtos_distintos;
create trigger indice_produtos_distintos_sem_exclusao before delete on public.indice_produtos_distintos for each row execute function public.bloquear_exclusao();

create or replace function public.indice_juntar_sugestoes(p_busca text default null, p_limite int default 60)
returns jsonb language plpgsql stable security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  if not public.precos_pode(auth.uid()) then raise exception 'Sem acesso ao índice de preços' using errcode = '42501'; end if;
  with ativos as (select c.produto_id id, sum(c.gasto) g, count(*) n,
                    percentile_cont(0.5) within group (order by c.preco_base) filter (where c.conv <> 'sem' and not c.fora_da_curva) pr
                  from public.indice_compras c where c.ativo and c.data > current_date - 730 and c.produto_id is not null group by 1),
  p as (select ip.id, ip.nome, ip.familia, ip.unidade_base, public.precos_nome_base(public.precos_normalizar(ip.nome)) base, a.g, a.n, a.pr
        from public.indice_produtos ip join ativos a on a.id = ip.id
        where ip.familia is not null and ip.familia not like '|%' and public.indice_bate(ip.id, ip.nome, p_busca)),
  pares as (select x.id a, y.id b, x.nome na, y.nome nb, x.g ga, y.g gb, x.n ca, y.n cb, x.pr pa, y.pr pb, x.unidade_base u,
              similarity(x.base, y.base) s
            from p x join p y on y.familia = x.familia and y.unidade_base = x.unidade_base and y.id > x.id
            where similarity(x.base, y.base) >= 0.55
              and (x.pr is null or y.pr is null or greatest(x.pr, y.pr) / nullif(least(x.pr, y.pr), 0) <= 2.5)
              and not exists (select 1 from public.indice_produtos_distintos d where d.a = x.id and d.b = y.id))
  select jsonb_build_object('itens', coalesce((select jsonb_agg(jsonb_build_object(
      'a', jsonb_build_object('id', a, 'nome', na, 'gasto', round(ga), 'compras', ca, 'preco', round(pa::numeric, 2)),
      'b', jsonb_build_object('id', b, 'nome', nb, 'gasto', round(gb), 'compras', cb, 'preco', round(pb::numeric, 2)),
      'unidade', u, 'semelhanca', round((s * 100)::numeric)) order by ga + gb desc)
    from (select * from pares order by ga + gb desc limit greatest(1, least(coalesce(p_limite, 60), 200))) z), '[]')) into r;
  return r;
end $$;

create or replace function public.indice_produtos_diferentes(p_a bigint, p_b bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.indice_pode_editar(auth.uid()) then raise exception 'Sem acesso para arrumar produtos' using errcode = '42501'; end if;
  insert into public.indice_produtos_distintos (a, b, por) values (least(p_a, p_b), greatest(p_a, p_b), auth.uid()) on conflict do nothing;
end $$;

-- quem pode arrumar (a página mostra os botões só para quem pode)
create or replace function public.indice_posso_editar() returns boolean
language sql stable security definer set search_path = public as $$ select public.indice_pode_editar(auth.uid()) $$;

revoke all on function public.indice_base(int, text, text, boolean), public.indice_nome_fornecedor(text), public.indice_bate(bigint, text, text) from public, anon;
revoke all on function public.indice_topo(int, text, text, boolean), public.indice_geral(int, text, text, boolean),
  public.indice_produtos(text, int, text, text, boolean, text, int), public.indice_produto(bigint),
  public.indice_fornecedores(text, int, text, text, boolean, int), public.indice_fornecedor(text, text),
  public.indice_altas_baixas(int, text, text, boolean, numeric), public.indice_cruzamento(text, text, text, boolean),
  public.indice_juntar_sugestoes(text, int), public.indice_produtos_diferentes(bigint, bigint), public.indice_posso_editar() from public, anon;
grant execute on function public.indice_topo(int, text, text, boolean), public.indice_geral(int, text, text, boolean),
  public.indice_produtos(text, int, text, text, boolean, text, int), public.indice_produto(bigint),
  public.indice_fornecedores(text, int, text, text, boolean, int), public.indice_fornecedor(text, text),
  public.indice_altas_baixas(int, text, text, boolean, numeric), public.indice_cruzamento(text, text, text, boolean),
  public.indice_juntar_sugestoes(text, int), public.indice_produtos_diferentes(bigint, bigint), public.indice_posso_editar() to authenticated;

-- 14/12/2026: economia = quantidade × (mediana do fornecedor − mediana do mais barato); antes usava o gasto real,
-- e as compras do próprio fornecedor mais barato acima da mediana dele contavam como economia.
