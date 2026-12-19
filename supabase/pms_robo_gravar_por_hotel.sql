-- Robô do PMS: grava o painel de cada hotel logo depois de lê-lo (19/12/2026, pedido do dono).
-- Antes, o painel do dia (ocupação, check-ins, check-outs, previsão de 60 dias) só era gravado no fim da rodada, depois
-- das reservas, hóspedes e relatórios. Depois de uma parada longa (login vencido, notebook suspenso) a primeira rodada
-- recuperava o atraso, passava dos 28 min do computador do escritório e era encerrada antes de gravar o painel
-- (17/12 e 19/12/2026): era preciso rodar de novo.
-- Agora o robô chama pms_robo_gravar depois de cada hotel, mandando o id da execução que a primeira chamada devolveu
-- (p_leitura.execucao): a mesma linha de pms_execucoes é atualizada, e não uma por chamada (o painel de Integrações
-- contaria leituras em dobro). Hotel com "ja_gravado": true conta como lido, mas não grava de novo.
-- Sem "execucao" e sem "ja_gravado" a função faz o que sempre fez (a VPS e versões antigas do robô seguem iguais).
create or replace function public.pms_robo_gravar(p_segredo text, p_leitura jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_ex uuid; h jsonb; p jsonb; d jsonb; v_ok int := 0; v_total int := 0;
  v_agora timestamptz := now();
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_resultado jsonb;
begin
  if not public.pms_robo_ok(p_segredo) then raise exception 'sem permissão' using errcode = '42501'; end if;

  v_resultado := jsonb_build_object('hoteis', (select coalesce(jsonb_agg(x - 'disponibilidade' - 'ja_gravado'), '[]')
    from jsonb_array_elements(coalesce(p_leitura->'hoteis', '[]')) x));
  if coalesce(p_leitura->>'execucao', '') ~ '^[0-9a-f-]{36}$' then
    update public.pms_execucoes set fim = coalesce((p_leitura->>'fim')::timestamptz, v_agora),
      erro = left(coalesce(p_leitura->>'erro', ''), 500), resultado = v_resultado
    where id = (p_leitura->>'execucao')::uuid and origem = 'robo'
    returning id into v_ex;
  end if;
  if v_ex is null then
    insert into public.pms_execucoes (origem, status, inicio, fim, erro, resultado)
    values ('robo', 'rodando', coalesce((p_leitura->>'inicio')::timestamptz, v_agora), coalesce((p_leitura->>'fim')::timestamptz, v_agora),
            left(coalesce(p_leitura->>'erro', ''), 500), v_resultado)
    returning id into v_ex;
  end if;

  for h in select * from jsonb_array_elements(coalesce(p_leitura->'hoteis', '[]')) loop
    v_total := v_total + 1;
    continue when coalesce((h->>'ok')::boolean, false) is false
      or not exists (select 1 from public.pms_hoteis where id = h->>'hotel');
    v_ok := v_ok + 1;
    continue when coalesce((h->>'ja_gravado')::boolean, false);
    p := coalesce(h->'painel', '{}');

    insert into public.pms_horas (hotel_id, lido_em, ocupacao, ocupacao_prevista, ocupadas, livres, bloqueadas,
      checkins, checkouts, checkins_previstos, checkouts_previstos, execucao_id)
    values (h->>'hotel', v_agora, (p->>'ocupacao')::numeric, (p->>'ocupacao_prevista')::numeric, (p->>'ocupadas')::int,
      (p->>'livres')::int, (p->>'bloqueadas')::int, (p->>'checkins')::int, (p->>'checkouts')::int,
      (p->>'checkins_previstos')::int, (p->>'checkouts_previstos')::int, v_ex)
    on conflict (hotel_id, lido_em) do nothing;

    insert into public.pms_dias (hotel_id, dia, uhs, ocupadas, livres, bloqueadas, ocupacao, ocupacao_prevista,
      checkins, checkouts, checkins_previstos, checkouts_previstos, walk_in, day_use, painel, lido_em, execucao_id)
    values (h->>'hotel', v_hoje, (h->'disponibilidade'->>'uhs')::int, (p->>'ocupadas')::int, (p->>'livres')::int,
      (p->>'bloqueadas')::int, (p->>'ocupacao')::numeric, (p->>'ocupacao_prevista')::numeric, (p->>'checkins')::int,
      (p->>'checkouts')::int, (p->>'checkins_previstos')::int, (p->>'checkouts_previstos')::int, (p->>'walk_in')::int,
      (p->>'day_use')::int, p, v_agora, v_ex)
    on conflict (hotel_id, dia) do update set uhs = coalesce(excluded.uhs, pms_dias.uhs), ocupadas = excluded.ocupadas,
      livres = excluded.livres, bloqueadas = excluded.bloqueadas, ocupacao = excluded.ocupacao,
      ocupacao_prevista = excluded.ocupacao_prevista, checkins = excluded.checkins, checkouts = excluded.checkouts,
      checkins_previstos = excluded.checkins_previstos, checkouts_previstos = excluded.checkouts_previstos,
      walk_in = excluded.walk_in, day_use = excluded.day_use, painel = excluded.painel, lido_em = excluded.lido_em,
      execucao_id = excluded.execucao_id;

    for d in select * from jsonb_array_elements(coalesce(h->'disponibilidade'->'dias', '[]')) loop
      continue when (d->>'dia') is null or (d->>'dia')::date < v_hoje;
      insert into public.pms_previsao (hotel_id, dia, lido_dia, uhs, ocupadas, disponiveis, bloqueadas, ocupacao,
        individuais, grupo, confirmadas, a_confirmar, tentativas, por_tipo, lido_em, execucao_id)
      values (h->>'hotel', (d->>'dia')::date, v_hoje, (h->'disponibilidade'->>'uhs')::int, (d->>'ocupadas')::int,
        (d->>'disponiveis')::int, (d->>'bloqueadas')::int, (d->>'ocupacao')::numeric, (d->>'individuais')::int,
        (d->>'grupo')::int, (d->>'confirmadas')::int, (d->>'a_confirmar')::int, (d->>'tentativas')::int,
        coalesce(d->'por_tipo', '[]'), v_agora, v_ex)
      on conflict (hotel_id, dia, lido_dia) do update set uhs = excluded.uhs, ocupadas = excluded.ocupadas,
        disponiveis = excluded.disponiveis, bloqueadas = excluded.bloqueadas, ocupacao = excluded.ocupacao,
        individuais = excluded.individuais, grupo = excluded.grupo, confirmadas = excluded.confirmadas,
        a_confirmar = excluded.a_confirmar, tentativas = excluded.tentativas, por_tipo = excluded.por_tipo,
        lido_em = excluded.lido_em, execucao_id = excluded.execucao_id;
    end loop;
  end loop;

  update public.pms_execucoes set status = case when v_total > 0 and v_ok = v_total then 'ok' when v_ok > 0 then 'parcial' else 'falha' end
  where id = v_ex;
  return jsonb_build_object('execucao', v_ex, 'hoteis_ok', v_ok, 'hoteis', v_total);
end $function$;
