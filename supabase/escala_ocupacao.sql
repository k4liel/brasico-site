-- Ocupação dos hotéis no cabeçalho dos dias da escala (13/12/2026, pedido do dono: "na escala do Sempre Vivo e
-- do Filha da Lua, a quantidade de quartos e a porcentagem da ocupação de cada dia, para ajudar a montar a escala,
-- atualizando em tempo real").
--
-- De onde vem cada dia:
--  * dias que já passaram: a ocupação oficial do PMS (relatório 2491, pms_ocupacao_oficial.ocupadas = UHs na noite,
--    igual ao painel do PMS); dia sem o 2491 = as noites das reservas;
--  * hoje e os próximos dias: as reservas que o robô do PMS lê a cada rodada (~30 min; pms_estadias, status
--    Confirmada, Check-In, Check-Out ou Pendente, uma UH por reserva na noite). Conferido em 13/12/2026: nos dias
--    futuros bate em todos os dias com a "ocupação prevista" do 2491 nos dois hotéis.
-- Total de UHs = o do PMS ajustado (pms_dia_hotel, com pms_categoria_uhs): Filha da Lua 18, Sempre Vivo 26.
-- Só números: nenhum nome de hóspede sai daqui.
-- Quem vê: os sócios (notas_pode_ver) e quem vê a escala daquela casa (escala_grupos_do: líderes e o RH "só ver").

create or replace function public.escala_ocupacao(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_hoteis text[];
  v_out jsonb;
begin
  if v_uid is null then raise exception 'sem login'; end if;
  if p_ate < p_de or p_ate - p_de > 400 then raise exception 'período inválido'; end if;

  -- Hotéis que a pessoa pode ver pela escala (o local do grupo é o nome da casa)
  select coalesce(array_agg(distinct h.id), '{}') into v_hoteis
  from (values ('filha-da-lua', 'Filha da Lua'), ('sempre-vivo', 'Sempre Vivo')) as h(id, local)
  where public.notas_pode_ver(v_uid)
     or exists (select 1 from public.escala_grupos g
                where g.id = any(public.escala_grupos_do(v_uid)) and g.local = h.local);

  if cardinality(v_hoteis) = 0 then
    return jsonb_build_object('hoteis', '[]'::jsonb, 'lido_em', null);
  end if;

  with dias as (
    select h as hotel_id, d::date as dia
    from unnest(v_hoteis) h, generate_series(p_de, p_ate, interval '1 day') d
  ),
  est as (
    select e.hotel_id, e.checkin, e.checkout, coalesce(e.adultos, 0) + coalesce(e.criancas, 0) as pessoas
    from public.pms_estadias e
    where e.hotel_id = any(v_hoteis) and e.status_id in (1, 2, 3, 4)
      and e.checkin <= p_ate + 1 and e.checkout >= p_de
  ),
  res as (
    select d.hotel_id, d.dia,
      count(*) filter (where e.checkin <= d.dia and e.checkout > d.dia) as noites,
      count(*) filter (where e.checkin = d.dia) as chegadas,
      count(*) filter (where e.checkout = d.dia) as saidas,
      coalesce(sum(e.pessoas) filter (where e.checkin <= d.dia and e.checkout > d.dia), 0) as hospedes
    from dias d left join est e on e.hotel_id = d.hotel_id
    group by d.hotel_id, d.dia
  ),
  tot as (
    select h as hotel_id,
      (select t.total from public.pms_dia_hotel t where t.hotel_id = h and t.dia <= v_hoje and t.dia >= v_hoje - 60
       order by t.dia desc limit 1) as total
    from unnest(v_hoteis) h
  ),
  linhas as (
    select r.hotel_id, r.dia,
      case when r.dia < v_hoje and o.ocupadas is not null then o.ocupadas else r.noites end as ocupadas,
      case when r.dia < v_hoje and o.ocupadas is not null then 'oficial' else 'reservas' end as fonte,
      coalesce(t.total, 0) as total, r.chegadas, r.saidas, r.hospedes
    from res r
    join tot t on t.hotel_id = r.hotel_id
    left join public.pms_ocupacao_oficial o on o.hotel_id = r.hotel_id and o.dia = r.dia
  )
  select jsonb_build_object(
    'hoteis', coalesce((
      select jsonb_agg(jsonb_build_object(
        'hotel', x.hotel_id,
        'local', case x.hotel_id when 'filha-da-lua' then 'Filha da Lua' else 'Sempre Vivo' end,
        'dias', x.dias))
      from (select hotel_id, jsonb_object_agg(dia::text, jsonb_build_object(
              'o', ocupadas, 't', total, 'c', chegadas, 's', saidas, 'h', hospedes, 'f', fonte)) as dias
            from linhas group by hotel_id) x), '[]'::jsonb),
    -- Hora da última leitura das reservas no PMS (o robô marca visto_em em cada reserva que lê)
    'lido_em', (select max(e.visto_em) from public.pms_estadias e where e.hotel_id = any(v_hoteis))
  ) into v_out;

  return v_out;
end
$$;

revoke all on function public.escala_ocupacao(date, date) from public, anon;
grant execute on function public.escala_ocupacao(date, date) to authenticated;
