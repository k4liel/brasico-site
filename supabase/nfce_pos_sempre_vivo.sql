-- NFC-e do restaurante do Sempre Vivo pelo POS da TOTVS (Thex POS), 09/12/2026, pedido do dono.
-- O restaurante do Sempre Vivo não vende pela TOTVS Chef Web nem pelo PMS: usa o POS da TOTVS Hotelaria
-- (admin.thexpos.net, "TOTVS Hotelaria Admin"), que emite as NFC-e pela LAIF. O download do PMS (supabase/nfce_pms.sql)
-- vinha sempre vazio porque o PMS da LAIF só tem a série de NFS-e.
--
-- API interna da tela Relatórios › Exportar notas do POS (código público do site, chunk 989):
--   GET  https://api.thexpos.net/olympus/api/payment/fiscaldocument/simplified-getinvoice?initialDate=AAAA-MM-DD&endDate=AAAA-MM-DD
--        (lista; no máximo 93 dias por consulta; fiscalStatus 4 = autorizada, 6 = cancelada, 7 = contingência)
--   POST https://api.thexpos.net/olympus/api/payment/fiscaldocument/generatexmldanfe {fiscalDocumentId: [ids]}
--        (ZIP com o XML nfeProc de cada nota; é a exportação da tela, só leitura)
-- Login: Bearer = localStorage "pos.token" da aba do POS (vale ~24 h). Quem entra é uma pessoa, na aba do POS aberta no
-- Chrome do robô do PMS (porta 9333); o robô nunca digita senha. Histórico a partir de dez/2023.
--
-- O robô (robos/pms-navegador/extras.mjs, nfcePos) usa os mesmos pms_nfce_robo_pedir/pms_nfce_robo_gravar (hotel
-- 'sempre-vivo', unidade 'sempre_vivo' em nfce_notas) e manda em p_info.canceladas as chaves que o POS marca como
-- canceladas: o XML exportado é o da autorização e não traz o evento de cancelamento.

-- Canceladas (09/12/2026, pedido do dono): para nota cancelada o POS exporta só o XML do evento de cancelamento, sem a nota.
-- O robô manda em p_info.canceladas_dados [{chave, data, valor}] (da lista do POS) e a nota entra em nfce_notas como
-- cancelada, só com o cabeçalho (sem itens); o evento já guardado em nfce_pms_xml completa os dados do cancelamento.
create or replace function public.nfce_pos_canceladas(p_dados jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare d jsonb; v_ch text; v_n int := 0; v_ev text; v_quando timestamp;
begin
  for d in select * from jsonb_array_elements(coalesce(p_dados, '[]')) loop
    v_ch := d->>'chave';
    continue when v_ch !~ '^\d{44}$';
    v_quando := nullif(d->>'data', '')::timestamp;
    insert into public.nfce_notas (unidade_id, chave_venda, dia, emissao, chave, emitente_cnpj, numero, serie, modelo,
        status_nfce, situacao, valor, itens, pagamentos, atualizado_em)
    values ('sempre_vivo', 'pms:' || v_ch, v_quando::date, v_quando at time zone 'America/Fortaleza', v_ch,
        substr(v_ch, 7, 14), substr(v_ch, 26, 9)::bigint, coalesce(nullif(ltrim(substr(v_ch, 23, 3), '0'), ''), '0'), 2,
        2, 'cancelada', nullif(d->>'valor', '')::numeric, '[]', '[]', now())
    on conflict (unidade_id, chave_venda) do nothing;
    if found then
      v_n := v_n + 1;
      select chave into v_ev from public.nfce_pms_xml
       where hotel_id = 'sempre-vivo' and tipo = 'evento' and xml like '%<chNFe>' || v_ch || '</chNFe>%' limit 1;
      if v_ev is not null then perform public.nfce_pms_processar('sempre-vivo', v_ev); end if;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.nfce_pos_canceladas(jsonb) from public, anon, authenticated;

create or replace function public.pms_nfce_robo_gravar(p_segredo text, p_hotel text, p_ini date, p_fim date,
  p_xmls jsonb, p_info jsonb default null, p_final boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; v_chave text; v_r text; v_notas int := 0; v_xmls int := 0; v_status text; v_canc int := 0;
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
  -- Canceladas segundo o POS (a lista do POS é a fonte; o XML exportado continua o da autorização)
  if p_hotel = 'sempre-vivo' and jsonb_typeof(p_info->'canceladas') = 'array' then
    update public.nfce_notas set situacao = 'cancelada', status_nfce = 2, atualizado_em = now(),
           cancelamento = coalesce(cancelamento, jsonb_build_object('fonte', 'POS da TOTVS'))
     where unidade_id = 'sempre_vivo' and situacao <> 'cancelada'
       and chave in (select jsonb_array_elements_text(p_info->'canceladas'));
    get diagnostics v_canc = row_count;
  end if;
  if p_hotel = 'sempre-vivo' and jsonb_typeof(p_info->'canceladas_dados') = 'array' then
    v_canc := v_canc + public.nfce_pos_canceladas(p_info->'canceladas_dados');
  end if;
  if p_final then
    v_status := case when coalesce(p_info->>'erro', '') <> '' then 'falha'
                     when coalesce((p_info->>'total_xmls')::int, v_xmls) > 0 then 'ok' else 'vazio' end;
    insert into public.nfce_pms_leituras (hotel_id, ini, fim, status, xmls, notas, info)
    values (p_hotel, p_ini, p_fim, v_status, coalesce((p_info->>'total_xmls')::int, v_xmls),
            coalesce((p_info->>'notas_antes')::int, 0) + v_notas, p_info);
  end if;
  return jsonb_build_object('xmls', v_xmls, 'notas', v_notas, 'canceladas', v_canc);
end $$;

revoke all on function public.pms_nfce_robo_gravar(text, text, date, date, jsonb, jsonb, boolean) from public;
grant execute on function public.pms_nfce_robo_gravar(text, text, date, date, jsonb, jsonb, boolean) to anon;

