-- Busca rápida das compras (09/12/2026).
-- compras_auto_buscar refazia, a cada busca, a limpeza (unaccent) de todos os itens das notas dos últimos 120 dias e
-- das compras do Cicchetti Management. A análise dispara 10 buscas juntas e cada uma passou a levar 34 s: o banco
-- (plano Micro) ficou sem processador e as rotinas de cada minuto deram "job startup timeout".
-- Agora os itens ficam prontos (já sem acento) em duas visões materializadas, atualizadas de hora em hora
-- (pg_cron compras-busca-atualizar, minuto 7), e a busca só lê delas. Uma nota nova entra na busca em até 1 hora.

create materialized view if not exists public.compras_busca_itens as
  select lower(extensions.unaccent(i.descricao)) d, i.descricao, upper(trim(coalesce(i.unidade, ''))) un, n.emitente_nome forn, n.chave,
    i.n_item, n.emissao, i.quantidade, i.preco_efetivo, public.compras_casa_cnpj(n.empresa_cnpj) casa
  from public.notas_itens i join public.notas n on n.chave = i.chave
  where n.emissao > now() - interval '130 days' and coalesce(n.situacao, '') not ilike '%cancel%' and i.quantidade > 0;
create unique index if not exists compras_busca_itens_u on public.compras_busca_itens (chave, n_item);
create index if not exists compras_busca_itens_d on public.compras_busca_itens (d);

create materialized view if not exists public.compras_busca_cicchetti as
  select lower(extensions.unaccent(h.descricao)) dl, h.data_emissao, h.unidade, h.fornecedor, h.descricao, h.unidade_compra, h.quantidade, h.preco_efetivo
  from public.precos_historico h
  where h.data_emissao > now() - interval '130 days' and h.unidade <> 'midway';

revoke all on public.compras_busca_itens, public.compras_busca_cicchetti from anon, authenticated;

create or replace function public.compras_busca_atualizar() returns void
language plpgsql security definer set search_path to 'public', 'extensions' set work_mem to '16MB' as $$
begin
  refresh materialized view concurrently public.compras_busca_itens;
  refresh materialized view public.compras_busca_cicchetti;
end $$;
revoke all on function public.compras_busca_atualizar() from public, anon, authenticated;

create or replace function public.compras_auto_buscar(p_busca text, p_unidade text default null)
 returns jsonb language plpgsql stable security definer
 set search_path to 'public', 'extensions' set work_mem to '8MB'
as $function$
declare v_q text := lower(extensions.unaccent(trim(coalesce(p_busca, ''))));
begin
  if length(v_q) < 3 then return '{"candidatos": [], "recentes": []}'::jsonb; end if;
  return jsonb_build_object(
    'candidatos', coalesce((
      with itens as (select * from public.compras_busca_itens where emissao > now() - interval '120 days'),
      nomes as (select distinct d from itens),
      por_nome as (
        select d, greatest(extensions.word_similarity(v_q, d), extensions.similarity(v_q, d)) sem from nomes
        where extensions.word_similarity(v_q, d) > 0.35 or extensions.similarity(v_q, d) > 0.25
      ),
      ins as (
        select x.insumo_id, max(x.sem) sem from (
          select id insumo_id, greatest(extensions.word_similarity(v_q, lower(extensions.unaccent(nome))), extensions.similarity(v_q, lower(extensions.unaccent(nome)))) sem
          from public.insumos where ativo
          union all
          select insumo_id, greatest(extensions.word_similarity(v_q, lower(extensions.unaccent(apelido))), extensions.similarity(v_q, lower(extensions.unaccent(apelido))))
          from public.insumos_apelidos) x
        where x.sem >= 0.45 group by x.insumo_id order by max(x.sem) desc limit 5
      ),
      por_insumo as (
        select lower(extensions.unaccent(a.apelido)) d, max(ins.sem * case when a.confirmado then 0.95 else 0.75 end) sem, min(s.nome) insumo
        from ins join public.insumos_apelidos a on a.insumo_id = ins.insumo_id and a.origem = 'nota'
        join public.insumos s on s.id = ins.insumo_id
        group by 1
      ),
      cand as (
        select d, max(sem) sem, max(insumo) insumo, string_agg(distinct via, ' + ') via from (
          select d, sem, null::text insumo, 'nome parecido' via from por_nome
          union all select d, sem, insumo, 'cadastro de insumos' from por_insumo) u
        group by d order by max(sem) desc limit 25
      ),
      metr as (
        select c.d, c.sem, c.insumo, c.via, it.descricao, it.un, it.forn,
          sum(it.quantidade) filter (where it.casa = p_unidade and it.emissao > now() - interval '28 days') casa_4s,
          count(distinct it.chave) filter (where it.casa = p_unidade and it.emissao > now() - interval '28 days') casa_compras_4s,
          sum(it.quantidade) filter (where it.emissao > now() - interval '28 days') grupo_4s,
          count(distinct it.chave) filter (where it.emissao > now() - interval '28 days') grupo_compras_4s,
          count(distinct it.chave) filter (where it.emissao > now() - interval '56 days') compras_8s,
          max(it.emissao)::date ultima,
          (array_agg(it.quantidade order by it.emissao desc))[1] ultima_qtd,
          (array_agg(it.preco_efetivo order by it.emissao desc))[1] ultimo_preco,
          (array_agg(it.casa order by it.emissao desc))[1] ultima_casa
        from cand c join itens it on it.d = c.d
        group by c.d, c.sem, c.insumo, c.via, it.descricao, it.un, it.forn
      )
      select jsonb_agg(jsonb_build_object(
          'descricao_na_nota', descricao, 'unidade', un, 'fornecedor', forn, 'semelhanca', round(sem::numeric, 2), 'entrou_por', via,
          'insumo_cadastrado', insumo,
          'casa_da_pessoa', jsonb_build_object('comprado_4s', round(coalesce(casa_4s, 0), 3), 'media_semanal_4s', round(coalesce(casa_4s, 0) / 4.0, 3),
                                               'compras_4s', casa_compras_4s),
          'grupo_todo', jsonb_build_object('comprado_4s', round(coalesce(grupo_4s, 0), 3), 'media_semanal_4s', round(coalesce(grupo_4s, 0) / 4.0, 3),
                                           'compras_4s', grupo_compras_4s, 'compras_8s', compras_8s),
          'ultima', ultima, 'ultima_qtd', ultima_qtd, 'ultimo_preco', round(ultimo_preco, 2), 'ultima_casa', ultima_casa)
        order by sem desc, ultima desc)
      from (select * from metr order by sem desc, ultima desc limit 15) z), '[]'::jsonb),
    'recentes', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('data', h.data_emissao::date, 'fonte', 'cicchetti_' || h.unidade, 'fornecedor', h.fornecedor,
        'descricao', h.descricao, 'unidade', h.unidade_compra, 'quantidade', h.quantidade, 'preco', round(h.preco_efetivo, 2)) x
      from public.compras_busca_cicchetti h
      where h.data_emissao > now() - interval '120 days'
        and extensions.word_similarity(v_q, h.dl) > 0.4
      order by extensions.word_similarity(v_q, h.dl) desc, h.data_emissao desc limit 6) s), '[]'::jsonb));
end $function$;

select cron.schedule('compras-busca-atualizar', '7 * * * *', $$set statement_timeout = '120s'; select public.compras_busca_atualizar()$$);
