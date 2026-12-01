-- NFC-e do PDV do Sempre Vivo (LAIF), lidas do PMS da TOTVS Hospitalidade (01/12/2026, pedido do dono).
-- Na UVT da SEFAZ-RN apareceu que o PDV do Sempre Vivo emite NFC-e pela LAIF (setembro e outubro de 2026), mas o Brasico só
-- lia as NFC-e da TOTVS Chef Web. O PMS tem a tela "Download XML NFC-e" (billing-account/invoice-nfce-download), que baixa
-- um ZIP com os XMLs por período: GET group05.totvshospitalidade.com/pmsintegration/api/BillingInvoiceIntegration/
-- property/{propriedade}/invoice/download?initialDate&finalDate&initialNumber&finalNumber&Xml=true.
-- O robô do PMS (robos/pms-navegador/extras.mjs) pede os períodos a pms_nfce_robo_pedir, baixa o ZIP, abre e manda os XMLs
-- para pms_nfce_robo_gravar. Cada XML fica guardado em nfce_pms_xml e vira uma linha de nfce_notas na unidade
-- 'sempre_vivo' (unidade só de leitura: ativa = false e sem loja, então nenhuma rotina da TOTVS a lê).

insert into public.totvs_unidades (id, nome, loja, ativa, ordem)
values ('sempre_vivo', 'Sempre Vivo (PDV do hotel)', null, false, 90)
on conflict (id) do nothing;

create table if not exists public.nfce_pms_xml (
  hotel_id text not null,
  chave text not null,               -- chave de acesso (44) ou nome do arquivo quando não for nota
  tipo text not null default 'nfce', -- nfce | evento | outro
  xml text not null,
  recebido_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  erro text,
  primary key (hotel_id, chave)
);
alter table public.nfce_pms_xml enable row level security;
drop trigger if exists nfce_pms_xml_sem_exclusao on public.nfce_pms_xml;
create trigger nfce_pms_xml_sem_exclusao before delete on public.nfce_pms_xml for each row execute function public.bloquear_exclusao();

create table if not exists public.nfce_pms_leituras (
  id bigint generated always as identity primary key,
  hotel_id text not null,
  ini date not null,
  fim date not null,
  status text not null,              -- ok | vazio | falha
  xmls int not null default 0,
  notas int not null default 0,
  info jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists nfce_pms_leituras_hotel on public.nfce_pms_leituras (hotel_id, ini, criado_em desc);
alter table public.nfce_pms_leituras enable row level security;
drop policy if exists "socios leem leituras nfce pms" on public.nfce_pms_leituras;
create policy "socios leem leituras nfce pms" on public.nfce_pms_leituras for select to authenticated using ((select public.notas_pode_ver((select auth.uid()))));

-- Um valor do XML (namespace da NF-e)
create or replace function public.nfce_x(p_caminho text, p_doc xml)
returns text language sql immutable set search_path = '' as $$
  select (xpath(p_caminho || '/text()', p_doc, array[array['n', 'http://www.portalfiscal.inf.br/nfe']]))[1]::text
$$;
create or replace function public.nfce_xn(p_caminho text, p_doc xml)
returns numeric language sql immutable set search_path = '' as $$
  select nullif(public.nfce_x(p_caminho, p_doc), '')::numeric
$$;

-- Transforma um XML guardado numa linha de nfce_notas (ou marca a nota cancelada, se for o evento de cancelamento)
create or replace function public.nfce_pms_processar(p_hotel text, p_chave text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_txt text; v_doc xml; v_inf xml; v_chave text; v_unidade text := 'sempre_vivo';
  v_itens jsonb; v_pags jsonb; v_emissao timestamptz; v_cstat text; v_tp text; v_ch_ev text;
begin
  select xml into v_txt from public.nfce_pms_xml where hotel_id = p_hotel and chave = p_chave;
  if v_txt is null then return 'sem xml'; end if;
  begin
    v_doc := xmlparse(document regexp_replace(replace(v_txt, chr(65279), ''), '^\s*<\?xml[^>]*\?>', ''));
  exception when others then
    update public.nfce_pms_xml set erro = 'xml inválido: ' || left(sqlerrm, 200), tipo = 'outro' where hotel_id = p_hotel and chave = p_chave;
    return 'xml inválido';
  end;

  -- Evento (cancelamento 110111)
  v_tp := public.nfce_x('//n:infEvento/n:tpEvento', v_doc);
  if v_tp is not null then
    v_ch_ev := public.nfce_x('//n:infEvento/n:chNFe', v_doc);
    update public.nfce_pms_xml set tipo = 'evento', erro = null where hotel_id = p_hotel and chave = p_chave;
    if v_tp = '110111' and v_ch_ev is not null then
      update public.nfce_notas set situacao = 'cancelada', status_nfce = 2, atualizado_em = now(),
        cancelamento = jsonb_build_object('quando', public.nfce_x('//n:infEvento/n:dhEvento', v_doc),
                                          'protocolo', public.nfce_x('//n:retEvento//n:nProt', v_doc),
                                          'motivo', public.nfce_x('//n:detEvento/n:xJust', v_doc))
       where unidade_id = v_unidade and chave = v_ch_ev;
    end if;
    return 'evento ' || v_tp;
  end if;

  v_inf := (xpath('//n:infNFe', v_doc, array[array['n', 'http://www.portalfiscal.inf.br/nfe']]))[1];
  if v_inf is null then
    update public.nfce_pms_xml set tipo = 'outro', erro = 'sem infNFe' where hotel_id = p_hotel and chave = p_chave;
    return 'sem infNFe';
  end if;
  v_chave := regexp_replace(coalesce((xpath('//n:infNFe/@Id', v_doc, array[array['n', 'http://www.portalfiscal.inf.br/nfe']]))[1]::text, ''), '\D', '', 'g');
  if length(v_chave) <> 44 then v_chave := public.nfce_x('//n:protNFe/n:infProt/n:chNFe', v_doc); end if;
  v_emissao := public.nfce_x('//n:ide/n:dhEmi', v_doc)::timestamptz;
  v_cstat := public.nfce_x('//n:protNFe/n:infProt/n:cStat', v_doc);

  select coalesce(jsonb_agg(jsonb_build_object(
      'n', (xpath('/*/@nItem', d))[1]::text::int,
      'codigo', public.nfce_x('/*/n:prod/n:cProd', d),
      'nome', public.nfce_x('/*/n:prod/n:xProd', d),
      'ncm', public.nfce_x('/*/n:prod/n:NCM', d),
      'cest', public.nfce_x('/*/n:prod/n:CEST', d),
      'cfop', public.nfce_x('/*/n:prod/n:CFOP', d),
      'unidade', public.nfce_x('/*/n:prod/n:uCom', d),
      'quantidade', public.nfce_xn('/*/n:prod/n:qCom', d),
      'valor_unitario', public.nfce_xn('/*/n:prod/n:vUnCom', d),
      'valor_total', public.nfce_xn('/*/n:prod/n:vProd', d),
      'desconto', coalesce(public.nfce_xn('/*/n:prod/n:vDesc', d), 0),
      'acrescimo', coalesce(public.nfce_xn('/*/n:prod/n:vOutro', d), 0),
      'grupo', null,
      'cancelado', false,
      'cst', case when public.nfce_x('/*/n:imposto/n:ICMS/*/n:CST', d) is not null
                  then coalesce(public.nfce_x('/*/n:imposto/n:ICMS/*/n:orig', d), '0') || public.nfce_x('/*/n:imposto/n:ICMS/*/n:CST', d) end,
      'csosn', public.nfce_x('/*/n:imposto/n:ICMS/*/n:CSOSN', d),
      'icms', jsonb_build_object('base', public.nfce_xn('/*/n:imposto/n:ICMS/*/n:vBC', d),
                                 'aliquota', public.nfce_xn('/*/n:imposto/n:ICMS/*/n:pICMS', d),
                                 'valor', public.nfce_xn('/*/n:imposto/n:ICMS/*/n:vICMS', d)),
      'pis', jsonb_build_object('cst', public.nfce_x('/*/n:imposto/n:PIS/*/n:CST', d),
                                'base', public.nfce_xn('/*/n:imposto/n:PIS/*/n:vBC', d),
                                'aliquota', public.nfce_xn('/*/n:imposto/n:PIS/*/n:pPIS', d),
                                'valor', public.nfce_xn('/*/n:imposto/n:PIS/*/n:vPIS', d)),
      'cofins', jsonb_build_object('cst', public.nfce_x('/*/n:imposto/n:COFINS/*/n:CST', d),
                                   'base', public.nfce_xn('/*/n:imposto/n:COFINS/*/n:vBC', d),
                                   'aliquota', public.nfce_xn('/*/n:imposto/n:COFINS/*/n:pCOFINS', d),
                                   'valor', public.nfce_xn('/*/n:imposto/n:COFINS/*/n:vCOFINS', d)),
      'ibscbs', case when public.nfce_x('/*/n:imposto/n:IBSCBS/n:CST', d) is not null then jsonb_build_object(
                  'cst', public.nfce_x('/*/n:imposto/n:IBSCBS/n:CST', d),
                  'cclasstrib', public.nfce_x('/*/n:imposto/n:IBSCBS/n:cClassTrib', d),
                  'base', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:vBC', d),
                  'cbs', jsonb_build_object('aliquota', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gCBS/n:pCBS', d),
                                            'valor', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gCBS/n:vCBS', d)),
                  'ibs_uf', jsonb_build_object('aliquota', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gIBSUF/n:pIBSUF', d),
                                               'valor', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gIBSUF/n:vIBSUF', d)),
                  'ibs_mun', jsonb_build_object('aliquota', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gIBSMun/n:pIBSMun', d),
                                                'valor', public.nfce_xn('/*/n:imposto/n:IBSCBS/*/n:gIBSMun/n:vIBSMun', d))) end
    ) order by (xpath('/*/@nItem', d))[1]::text::int), '[]'::jsonb)
    into v_itens
    from unnest(xpath('//n:det', v_doc, array[array['n', 'http://www.portalfiscal.inf.br/nfe']])) d;

  select coalesce(jsonb_agg(jsonb_build_object(
      'tipo', nullif(public.nfce_x('/*/n:tPag', p), '')::int,
      'valor', public.nfce_xn('/*/n:vPag', p),
      'recebido', public.nfce_xn('/*/n:vPag', p),
      'descricao', case public.nfce_x('/*/n:tPag', p)
        when '01' then 'DINHEIRO' when '02' then 'CHEQUE' when '03' then 'CARTAO DE CREDITO' when '04' then 'CARTAO DE DEBITO'
        when '05' then 'CREDITO LOJA' when '10' then 'VALE ALIMENTACAO' when '11' then 'VALE REFEICAO' when '12' then 'VALE PRESENTE'
        when '13' then 'VALE COMBUSTIVEL' when '15' then 'BOLETO' when '16' then 'DEPOSITO' when '17' then 'PIX'
        when '18' then 'TRANSFERENCIA' when '19' then 'FIDELIDADE' when '90' then 'SEM PAGAMENTO'
        else coalesce(public.nfce_x('/*/n:xPag', p), 'OUTROS') end)), '[]'::jsonb)
    into v_pags
    from unnest(xpath('//n:pag/n:detPag', v_doc, array[array['n', 'http://www.portalfiscal.inf.br/nfe']])) p;

  insert into public.nfce_notas as t (unidade_id, chave_venda, dia, emissao, chave, emitente_cnpj, numero, serie, modelo, status_nfce,
      situacao, protocolo, consumidor_identificado, valor, subtotal, servico, desconto, acrescimo, troco,
      base_icms, icms, base_pis, pis, base_cofins, cofins, cbs, ibs, itens, pagamentos, atualizado_em)
  values (v_unidade, 'pms:' || v_chave, (v_emissao at time zone 'America/Fortaleza')::date, v_emissao, v_chave,
      public.nfce_x('//n:emit/n:CNPJ', v_doc), public.nfce_xn('//n:ide/n:nNF', v_doc)::bigint, public.nfce_x('//n:ide/n:serie', v_doc),
      2, case when v_cstat in ('100', '150') then 1 else 0 end,
      case when v_cstat in ('100', '150') then 'autorizada' when v_cstat in ('101', '135', '151', '155') then 'cancelada' else 'pendente' end,
      public.nfce_x('//n:protNFe/n:infProt/n:nProt', v_doc),
      public.nfce_x('//n:dest/n:CPF', v_doc) is not null or public.nfce_x('//n:dest/n:CNPJ', v_doc) is not null,
      public.nfce_xn('//n:total/n:ICMSTot/n:vNF', v_doc), public.nfce_xn('//n:total/n:ICMSTot/n:vProd', v_doc), null,
      coalesce(public.nfce_xn('//n:total/n:ICMSTot/n:vDesc', v_doc), 0), coalesce(public.nfce_xn('//n:total/n:ICMSTot/n:vOutro', v_doc), 0),
      coalesce(public.nfce_xn('//n:pag/n:vTroco', v_doc), 0),
      public.nfce_xn('//n:total/n:ICMSTot/n:vBC', v_doc), public.nfce_xn('//n:total/n:ICMSTot/n:vICMS', v_doc),
      null, public.nfce_xn('//n:total/n:ICMSTot/n:vPIS', v_doc), null, public.nfce_xn('//n:total/n:ICMSTot/n:vCOFINS', v_doc),
      public.nfce_xn('//n:total/n:IBSCBSTot/n:gCBS/n:vCBS', v_doc), public.nfce_xn('//n:total/n:IBSCBSTot/n:gIBS/n:vIBS', v_doc),
      v_itens, v_pags, now())
  on conflict (unidade_id, chave_venda) do update set
      dia = excluded.dia, emissao = excluded.emissao, chave = excluded.chave, emitente_cnpj = excluded.emitente_cnpj,
      numero = excluded.numero, serie = excluded.serie, protocolo = coalesce(excluded.protocolo, t.protocolo),
      -- uma nota já cancelada pelo evento não volta a autorizada
      situacao = case when t.situacao = 'cancelada' then 'cancelada' else excluded.situacao end,
      status_nfce = case when t.situacao = 'cancelada' then t.status_nfce else excluded.status_nfce end,
      consumidor_identificado = excluded.consumidor_identificado, valor = excluded.valor, subtotal = excluded.subtotal,
      desconto = excluded.desconto, acrescimo = excluded.acrescimo, troco = excluded.troco, base_icms = excluded.base_icms,
      icms = excluded.icms, pis = excluded.pis, cofins = excluded.cofins, cbs = excluded.cbs, ibs = excluded.ibs,
      itens = excluded.itens, pagamentos = excluded.pagamentos, atualizado_em = now();
  update public.nfce_pms_xml set tipo = 'nfce', erro = null where hotel_id = p_hotel and chave = p_chave;
  return 'nfce';
end $$;

-- Quais períodos o robô deve baixar agora (para um hotel): os últimos 3 dias toda rodada, o mês atual a cada 6 h,
-- o mês passado a cada 24 h e 2 meses antigos ainda não lidos por rodada (do mais novo para trás, até 4 meses vazios
-- antes do primeiro mês com nota, ou janeiro de 2023).
create or replace function public.pms_nfce_robo_pedir(p_segredo text, p_hotel text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_mes date := date_trunc('month', (now() at time zone 'America/Fortaleza'))::date;
  v_out jsonb := '[]'; v_primeiro date; v_vazios int; m date; v_n int := 0;
begin
  if not public.pms_robo_ok(p_segredo) then raise exception 'sem permissão' using errcode = '42501'; end if;
  -- Só o hotel cujo restaurante vende pelo PDV do PMS (o Filha da Lua vende pela TOTVS Chef Web, que já é lida)
  if p_hotel <> 'sempre-vivo' then return '[]'::jsonb; end if;
  v_out := v_out || jsonb_build_object('ini', v_hoje - 2, 'fim', v_hoje, 'motivo', 'recentes');
  if not exists (select 1 from public.nfce_pms_leituras where hotel_id = p_hotel and ini = v_mes and status <> 'falha'
                   and criado_em > now() - interval '6 hours') then
    v_out := v_out || jsonb_build_object('ini', v_mes, 'fim', v_hoje, 'motivo', 'mes atual');
  end if;
  if not exists (select 1 from public.nfce_pms_leituras where hotel_id = p_hotel and ini = (v_mes - interval '1 month')::date
                   and fim = (v_mes - 1) and status <> 'falha' and criado_em > now() - interval '24 hours') then
    v_out := v_out || jsonb_build_object('ini', (v_mes - interval '1 month')::date, 'fim', v_mes - 1, 'motivo', 'mes passado');
  end if;
  -- Histórico
  select min(ini) into v_primeiro from public.nfce_pms_leituras
   where hotel_id = p_hotel and status = 'ok' and xmls > 0 and fim = (date_trunc('month', ini) + interval '1 month - 1 day')::date;
  select count(distinct ini) into v_vazios from public.nfce_pms_leituras
   where hotel_id = p_hotel and status = 'vazio' and v_primeiro is not null and ini < v_primeiro
     and fim = (date_trunc('month', ini) + interval '1 month - 1 day')::date;
  if coalesce(v_vazios, 0) < 4 then
    m := (v_mes - interval '2 months')::date;
    while m >= date '2023-01-01' and v_n < 2 loop
      if not exists (select 1 from public.nfce_pms_leituras where hotel_id = p_hotel and ini = m
                       and fim = (m + interval '1 month - 1 day')::date
                       and (status <> 'falha' or (select count(*) from public.nfce_pms_leituras f where f.hotel_id = p_hotel
                              and f.ini = m and f.status = 'falha') >= 3)) then
        v_out := v_out || jsonb_build_object('ini', m, 'fim', (m + interval '1 month - 1 day')::date, 'motivo', 'historico');
        v_n := v_n + 1;
      end if;
      m := (m - interval '1 month')::date;
    end loop;
  end if;
  return v_out;
end $$;

-- Recebe um lote de XMLs de um período. p_final = true na última chamada do período (registra a leitura).
create or replace function public.pms_nfce_robo_gravar(p_segredo text, p_hotel text, p_ini date, p_fim date,
  p_xmls jsonb, p_info jsonb default null, p_final boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; v_chave text; v_r text; v_notas int := 0; v_xmls int := 0; v_status text;
begin
  if not public.pms_robo_ok(p_segredo) then raise exception 'sem permissão' using errcode = '42501'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_xmls, '[]')) loop
    v_xmls := v_xmls + 1;
    v_chave := coalesce(substring(x->>'xml' from 'Id="(?:NFe|ID)?(\d{44}\d*)"'), substring(x->>'xml' from '<chNFe>(\d{44})</chNFe>'), x->>'nome');
    if x->>'xml' ~ '<tpEvento>' then v_chave := 'evento:' || coalesce(substring(x->>'xml' from 'Id="ID(\d+)"'), x->>'nome'); end if;
    insert into public.nfce_pms_xml (hotel_id, chave, xml) values (p_hotel, left(v_chave, 200), x->>'xml')
    on conflict (hotel_id, chave) do update set xml = excluded.xml, atualizado_em = now()
      where public.nfce_pms_xml.xml is distinct from excluded.xml;
    v_r := public.nfce_pms_processar(p_hotel, left(v_chave, 200));
    if v_r = 'nfce' then v_notas := v_notas + 1; end if;
  end loop;
  if p_final then
    v_status := case when coalesce(p_info->>'erro', '') <> '' then 'falha'
                     when coalesce((p_info->>'total_xmls')::int, v_xmls) > 0 then 'ok' else 'vazio' end;
    insert into public.nfce_pms_leituras (hotel_id, ini, fim, status, xmls, notas, info)
    values (p_hotel, p_ini, p_fim, v_status, coalesce((p_info->>'total_xmls')::int, v_xmls),
            coalesce((p_info->>'notas_antes')::int, 0) + v_notas, p_info);
  end if;
  return jsonb_build_object('xmls', v_xmls, 'notas', v_notas);
end $$;

revoke all on function public.pms_nfce_robo_pedir(text, text) from public;
revoke all on function public.pms_nfce_robo_gravar(text, text, date, date, jsonb, jsonb, boolean) from public;
grant execute on function public.pms_nfce_robo_pedir(text, text) to anon;
grant execute on function public.pms_nfce_robo_gravar(text, text, date, date, jsonb, jsonb, boolean) to anon;
revoke all on function public.nfce_pms_processar(text, text) from public, anon, authenticated;
