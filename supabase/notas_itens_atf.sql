-- Itens de NF-e lidos na tela "Consulta Completa" (FIS_1004/1005) do ATF da SEFAZ-PB, 14/12/2026.
-- Só para notas de origem 'uvt' (resumo sem XML). Grava em notas_itens (upsert por chave + n_item; nada se apaga)
-- e guarda em notas.resumo os campos completos de cada item (itens_atf) e os totais da nota (totais_atf).
create or replace function public.notas_itens_atf_importar(p_chave text, p_empresa text, p_nota text, p_itens jsonb, p_extra jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = public, extensions as $f$
declare it jsonb; n int := 0; v_origem text;
begin
  if not exists (select 1 from public.notas_uvt_chaves where chave_hash = encode(digest(p_chave, 'sha256'), 'hex') and expira_em > now()) then
    raise exception 'chave inválida ou vencida' using errcode = '42501';
  end if;
  select origem into v_origem from public.notas where chave = p_nota and empresa_cnpj = p_empresa;
  if v_origem is null then raise exception 'nota % não está no Brasico para %', p_nota, p_empresa; end if;
  if v_origem <> 'uvt' then return jsonb_build_object('pulada', 'nota já veio da SEFAZ'); end if;
  for it in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    insert into public.notas_itens (chave, n_item, codigo, descricao, ncm, cfop, unidade, quantidade, valor_unitario, valor_total, desconto, frete)
    values (p_nota, (it->>'n')::int, it->>'codigo', it->>'descricao', nullif(it->>'ncm',''), nullif(it->>'cfop',''), it->>'unidade',
            nullif(it->>'quantidade','')::numeric, nullif(it->>'valor_unitario','')::numeric, nullif(it->>'valor_total','')::numeric,
            coalesce(nullif(it->>'desconto','')::numeric, 0), coalesce(nullif(it->>'frete','')::numeric, 0))
    on conflict (chave, n_item) do update set codigo = excluded.codigo, descricao = excluded.descricao, ncm = excluded.ncm, cfop = excluded.cfop,
      unidade = excluded.unidade, quantidade = excluded.quantidade, valor_unitario = excluded.valor_unitario, valor_total = excluded.valor_total,
      desconto = excluded.desconto, frete = excluded.frete;
    n := n + 1;
  end loop;
  update public.notas set resumo = coalesce(resumo, '{}') || jsonb_build_object('itens_fonte', 'ATF SEFAZ-PB (Detalhar)', 'itens_lidos_em', now()) || coalesce(p_extra, '{}'),
    atualizado_em = now() where chave = p_nota;
  return jsonb_build_object('itens', n);
end $f$;
revoke all on function public.notas_itens_atf_importar(text, text, text, jsonb, jsonb) from public, authenticated;
grant execute on function public.notas_itens_atf_importar(text, text, text, jsonb, jsonb) to anon;

-- Lista as notas de origem 'uvt' de uma empresa ainda sem itens (para a leitura dos itens pelo portal), só com chave temporária.
-- O PostgREST devolve no máximo 1000 linhas por chamada: chame de novo até vir vazio.
create or replace function public.notas_uvt_sem_itens(p_chave text, p_empresa text, p_limite int default 2000)
returns setof text language plpgsql security definer set search_path = public, extensions as $f$
begin
  if not exists (select 1 from public.notas_uvt_chaves where chave_hash = encode(digest(p_chave, 'sha256'), 'hex') and expira_em > now()) then
    raise exception 'chave inválida ou vencida' using errcode = '42501';
  end if;
  return query select n.chave from public.notas n
    where n.empresa_cnpj = p_empresa and n.origem = 'uvt' and not exists (select 1 from public.notas_itens i where i.chave = n.chave)
    order by n.emissao desc limit least(greatest(p_limite, 1), 5000);
end $f$;
revoke all on function public.notas_uvt_sem_itens(text, text, int) from public, authenticated;
grant execute on function public.notas_uvt_sem_itens(text, text, int) to anon;
