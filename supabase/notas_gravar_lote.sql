-- Gravação das NF-e em lote (19/12/2026).
-- Desde 14/12 (supabase/indice_compras.sql) cada comando em notas_itens refaz o índice de compras daquela nota.
-- notas_gravar gravava item por item: uma nota de 39 itens levava 10,7 s, e a rota /api/notas chama o banco com o
-- papel anon, que tem limite de 3 s. A leitura caía com "canceling statement due to statement timeout", desfazia o
-- lote e o NSU não andava: a matriz da Brasico77 ficou parada desde 15/12 e a LAIF desde 18/12.
-- Agora os itens do lote inteiro entram num comando só (o índice roda uma vez): 50 notas e 300 itens em 2 s.
-- Regra: quem grava em notas_itens grava em lote, nunca item por item.
create or replace function public.notas_gravar(p_cnpj text, p_notas jsonb, p_eventos jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare n jsonb; v jsonb; v_notas int := 0; v_itens int := 0; v_eventos int := 0;
begin
  for n in select * from jsonb_array_elements(coalesce(p_notas, '[]')) loop
    insert into public.notas as t (chave, empresa_cnpj, origem, emitente_cnpj, emitente_nome, emissao, valor, situacao,
      completa, nsu, resumo, xml)
    values (n->>'chave', p_cnpj, 'sefaz', n->>'emitente_cnpj', n->>'emitente_nome', (n->>'emissao')::timestamptz,
      (n->>'valor')::numeric, coalesce(n->>'situacao', 'autorizada'), coalesce((n->>'completa')::boolean, false),
      n->>'nsu', coalesce(n->'resumo', '{}'), n->>'xml')
    on conflict (chave) do update set
      emitente_cnpj = coalesce(excluded.emitente_cnpj, t.emitente_cnpj),
      emitente_nome = coalesce(excluded.emitente_nome, t.emitente_nome),
      emissao = coalesce(excluded.emissao, t.emissao),
      valor = coalesce(excluded.valor, t.valor),
      situacao = case when t.situacao = 'cancelada' then t.situacao else excluded.situacao end,
      completa = t.completa or excluded.completa,
      nsu = case when excluded.completa then excluded.nsu else t.nsu end,
      resumo = case when excluded.completa or not t.completa then excluded.resumo else t.resumo end,
      xml = case when excluded.completa then excluded.xml when t.completa then t.xml else excluded.xml end,
      atualizado_em = now();
    v_notas := v_notas + 1;
  end loop;

  -- Itens de todas as notas completas do lote, num comando só (repetidos no lote: vale o último)
  insert into public.notas_itens (chave, n_item, codigo, descricao, ncm, cfop, unidade, quantidade,
    valor_unitario, valor_total, desconto, frete)
  select distinct on (x.chave, x.n_item) x.chave, x.n_item, x.i->>'codigo', coalesce(x.i->>'descricao', '?'),
    x.i->>'ncm', x.i->>'cfop', x.i->>'unidade', (x.i->>'quantidade')::numeric, (x.i->>'valor_unitario')::numeric,
    (x.i->>'valor_total')::numeric, coalesce((x.i->>'desconto')::numeric, 0), coalesce((x.i->>'frete')::numeric, 0)
  from (
    select nn.n->>'chave' as chave, (ii.i->>'n_item')::int as n_item, ii.i, nn.o as ordem_nota, ii.o as ordem_item
    from jsonb_array_elements(coalesce(p_notas, '[]')) with ordinality nn(n, o)
    cross join lateral jsonb_array_elements(coalesce(nn.n->'itens', '[]')) with ordinality ii(i, o)
    where coalesce((nn.n->>'completa')::boolean, false)
  ) x
  order by x.chave, x.n_item, x.ordem_nota desc, x.ordem_item desc
  on conflict (chave, n_item) do update set codigo = excluded.codigo, descricao = excluded.descricao,
    ncm = excluded.ncm, cfop = excluded.cfop, unidade = excluded.unidade, quantidade = excluded.quantidade,
    valor_unitario = excluded.valor_unitario, valor_total = excluded.valor_total,
    desconto = excluded.desconto, frete = excluded.frete;
  get diagnostics v_itens = row_count;

  for v in select * from jsonb_array_elements(coalesce(p_eventos, '[]')) loop
    insert into public.notas_eventos (chave, empresa_cnpj, tipo, sentido, cstat, motivo, protocolo, quando, xml)
    values (v->>'chave', p_cnpj, v->>'tipo', v->>'sentido', (v->>'cstat')::int, v->>'motivo', v->>'protocolo',
      (v->>'quando')::timestamptz, nullif(v->>'xml', ''))
    on conflict do nothing;
    v_eventos := v_eventos + 1;
    if v->>'sentido' = 'recebido' and v->>'tipo' = '110111' then
      update public.notas set situacao = 'cancelada', atualizado_em = now() where chave = v->>'chave';
    end if;
  end loop;
  return jsonb_build_object('notas', v_notas, 'itens', v_itens, 'eventos', v_eventos);
end $function$;

-- Folga para lote cheio com o banco ocupado: o PostgREST aplica na chamada o limite da própria função
alter function public.notas_worker_gravar(text, uuid, jsonb, jsonb, text, text) set statement_timeout = '30s';
