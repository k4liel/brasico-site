-- Guias e comprovantes emitidos pelo Integra Contador (08/12/2026, área do e-CAC na aba de cada CNPJ da página Fiscal).
-- Cada serviço de emissão devolve o PDF num campo de nome diferente (PDFByteArrayBase64, pdf, comprovante...).
-- O PDF em base64 sempre começa com "JVBER" (%PDF): receita_achar_pdf procura em qualquer lugar da resposta.

create or replace function public.receita_achar_pdf(p jsonb)
returns text language sql immutable set search_path = '' as $$
  select case
    when p is null then null
    when jsonb_typeof(p) = 'string' and left(p #>> '{}', 5) = 'JVBER' then p #>> '{}'
    when jsonb_typeof(p) in ('object', 'array') then
      coalesce(p ->> 'PDFByteArrayBase64',
               jsonb_path_query_first(p, '$.** ? (@.type() == "string" && @ starts with "JVBER")') #>> '{}')
    else null end
$$;

-- Tira os PDFs (strings "JVBER...") da resposta, para a lista da página não carregar os arquivos
create or replace function public.receita_sem_pdf(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; r jsonb; i int;
begin
  if p is null then return null; end if;
  if jsonb_typeof(p) = 'string' then
    return case when left(p #>> '{}', 5) = 'JVBER' then to_jsonb('[pdf]'::text) else p end;
  elsif jsonb_typeof(p) = 'object' then
    r := '{}'::jsonb;
    for k, v in select * from jsonb_each(p) loop
      if k in ('PDFByteArrayBase64', 'XMLStringBase64') then continue; end if;
      r := r || jsonb_build_object(k, public.receita_sem_pdf(v));
    end loop;
    return r;
  elsif jsonb_typeof(p) = 'array' then
    r := '[]'::jsonb;
    for i in 0 .. jsonb_array_length(p) - 1 loop r := r || jsonb_build_array(public.receita_sem_pdf(p -> i)); end loop;
    return r;
  end if;
  return p;
end $$;

create or replace function public.receita_resposta_pdf(p_execucao uuid, p_indice integer)
returns text language sql stable set search_path to 'public' as $$
  select public.receita_achar_pdf(x.resultado->'respostas'->(p_indice - 1)->'dados')
  from public.receita_execucoes x where x.id = p_execucao
$$;

-- Só as 4 emissões procuram o PDF em qualquer campo (procurar em tudo deixava a vista 20× mais lenta: 0,66 s × 0,03 s)
create or replace view public.receita_respostas with (security_invoker = true) as
 select distinct on (x.empresa_id, (r.v ->> 'servico'), coalesce((r.v ->> 'dados_pedido'), ''))
    x.empresa_id,
    (r.v ->> 'servico') as servico,
    (r.v -> 'dados_pedido') as pedido,
    case when (r.v ->> 'servico') in ('PAGTOWEB/COMPARRECADACAO72', 'DCTFWEB/GERARGUIA31', 'PGDASD/GERARDAS12', 'PARCSN/GERARDAS161')
           then public.receita_sem_pdf(r.v -> 'dados')
         when jsonb_typeof(r.v -> 'dados') = 'object' then ((r.v -> 'dados') - 'PDFByteArrayBase64') - 'XMLStringBase64'
         else (r.v -> 'dados') end as dados,
    case when (r.v ->> 'servico') in ('PAGTOWEB/COMPARRECADACAO72', 'DCTFWEB/GERARGUIA31', 'PGDASD/GERARDAS12', 'PARCSN/GERARDAS161')
           then public.receita_achar_pdf(r.v -> 'dados') is not null
         else coalesce(jsonb_typeof(r.v -> 'dados') = 'object' and (r.v -> 'dados') ? 'PDFByteArrayBase64', false) end as tem_pdf,
    x.id as execucao_id,
    r.i as indice,
    x.created_at
   from public.receita_execucoes x
     cross join lateral jsonb_array_elements((x.resultado -> 'respostas')) with ordinality r(v, i)
  where x.tipo = 'servico' and x.ambiente = 'producao' and ((r.v ->> 'ok'))::boolean
  order by x.empresa_id, (r.v ->> 'servico'), coalesce((r.v ->> 'dados_pedido'), ''), x.created_at desc;

-- Catálogo: as 4 emissões passam a "em uso" (sob pedido, na aba do CNPJ)
update public.receita_servicos set situacao = 'em_uso', rotina = 'Sob pedido, na aba do CNPJ (Guias e documentos)'
 where (id_sistema, id_servico) in (('PAGTOWEB','COMPARRECADACAO72'),('DCTFWEB','GERARGUIA31'),('PGDASD','GERARDAS12'),('PARCSN','GERARDAS161'));
