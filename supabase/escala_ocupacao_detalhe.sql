-- Balão da ocupação na escala com mais detalhes (14/12/2026, pedido do dono: "esse hover tá horrível, precisa
-- melhorar e deixar com mais detalhes e bonito"). Mesma função de supabase/escala_ocupacao.sql, com mais campos
-- em cada dia (as chaves antigas continuam iguais):
--   a / k  = adultos e crianças hospedados na noite
--   cm     = hóspedes da noite anterior (= quem toma o café da manhã no dia)
--   p      = quartos da noite com reserva ainda pendente (status 4, a confirmar)
--   tp     = quartos ocupados por tipo de UH { tipo: n } (dias passados: pms_kpi_dia_ajustado, que soma o oficial;
--            hoje e os próximos: as reservas)
--   aa     = quartos ocupados no mesmo dia da semana do ano passado (dia − 364, ocupação oficial)
--   pk     = quanto a noite mudou nos últimos 7 dias (hoje e futuro: reservas de agora − a previsão lida
--            ~7 dias atrás em pms_previsao; nulo se não há leitura daquela época)
--   q      = cada quarto com movimento no dia { "4A": "nes" } (14/12/2026, pedido do dono: "ver o número dos quartos"):
--            n = ocupado na noite, e = chegada, s = saída, p = reserva pendente, b = bloqueado no PMS;
--            quarto que não aparece está livre (pelas reservas do PMS, também nos dias passados)
-- e, por hotel, 'tipos' = total de quartos de cada tipo (UHs ativas no PMS, limitado por pms_categoria_uhs)
-- e 'quartos' = os números dos quartos ativos de cada tipo { tipo: ["4A", "5A", ...] }.
-- Só números: nenhum nome de hóspede nem receita sai daqui. Quem vê: o mesmo de antes.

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
    select e.hotel_id, e.checkin, e.checkout, e.status_id, coalesce(e.tipo, 'Sem tipo') as tipo, e.uh_numero,
      coalesce(e.adultos, 0) as adultos, coalesce(e.criancas, 0) as criancas,
      coalesce(e.adultos, 0) + coalesce(e.criancas, 0) as pessoas
    from public.pms_estadias e
    where e.hotel_id = any(v_hoteis) and e.status_id in (1, 2, 3, 4)
      and e.checkin <= p_ate + 1 and e.checkout >= p_de
  ),
  res as (
    select d.hotel_id, d.dia,
      count(e.*) filter (where e.checkin <= d.dia and e.checkout > d.dia) as noites,
      count(e.*) filter (where e.checkin = d.dia) as chegadas,
      count(e.*) filter (where e.checkout = d.dia) as saidas,
      coalesce(sum(e.pessoas) filter (where e.checkin <= d.dia and e.checkout > d.dia), 0) as hospedes,
      coalesce(sum(e.adultos) filter (where e.checkin <= d.dia and e.checkout > d.dia), 0) as adultos,
      coalesce(sum(e.criancas) filter (where e.checkin <= d.dia and e.checkout > d.dia), 0) as criancas,
      coalesce(sum(e.pessoas) filter (where e.checkin < d.dia and e.checkout >= d.dia), 0) as cafe,
      count(e.*) filter (where e.checkin <= d.dia and e.checkout > d.dia and e.status_id = 4) as pendentes
    from dias d left join est e on e.hotel_id = d.hotel_id
    group by d.hotel_id, d.dia
  ),
  tipo_res as (
    select d.hotel_id, d.dia, jsonb_object_agg(e.tipo, e.n) as tp
    from dias d
    join lateral (select x.tipo, count(*) as n from est x
                  where x.hotel_id = d.hotel_id and x.checkin <= d.dia and x.checkout > d.dia
                  group by x.tipo) e on true
    group by d.hotel_id, d.dia
  ),
  tipo_ofi as (
    select k.hotel_id, k.dia, jsonb_object_agg(k.categoria, k.ocupadas) filter (where k.ocupadas > 0) as tp
    from public.pms_kpi_dia_ajustado k
    where k.hotel_id = any(v_hoteis) and k.dia between p_de and least(p_ate, v_hoje - 1)
    group by k.hotel_id, k.dia
  ),
  -- Situação de cada quarto em cada dia (só os quartos com algo no dia)
  quartos_dia as (
    select q.hotel_id, q.dia, jsonb_object_agg(q.uh, q.flags) as q
    from (
      select d.hotel_id, d.dia, x.uh,
        concat_ws('',
          case when bool_or(x.noite) then 'n' end, case when bool_or(x.entra) then 'e' end,
          case when bool_or(x.sai) then 's' end, case when bool_or(x.pend) then 'p' end,
          case when bool_or(x.bloq) then 'b' end) as flags
      from dias d
      join lateral (
        select e.uh_numero as uh, e.checkin <= d.dia and e.checkout > d.dia as noite, e.checkin = d.dia as entra,
          e.checkout = d.dia as sai, e.status_id = 4 and e.checkin <= d.dia and e.checkout > d.dia as pend, false as bloq
        from est e
        where e.hotel_id = d.hotel_id and e.uh_numero is not null and e.checkin <= d.dia and e.checkout >= d.dia
        union all
        select u.numero, false, false, false, false, true
        from public.pms_bloqueios_atuais b join public.pms_uhs u on u.hotel_id = b.hotel_id and u.uh_id = b.uh_id
        where b.hotel_id = d.hotel_id and b.inicio::date <= d.dia and b.fim::date >= d.dia
      ) x on true
      group by d.hotel_id, d.dia, x.uh
    ) q
    group by q.hotel_id, q.dia
  ),
  tot as (
    select h as hotel_id,
      (select t.total from public.pms_dia_hotel t where t.hotel_id = h and t.dia <= v_hoje and t.dia >= v_hoje - 60
       order by t.dia desc limit 1) as total
    from unnest(v_hoteis) h
  ),
  -- Previsão lida há ~7 dias (a leitura mais nova entre 7 e 14 dias atrás), para o "mudou na semana"
  prev_dia as (
    select h as hotel_id,
      (select max(p.lido_dia) from public.pms_previsao p
       where p.hotel_id = h and p.lido_dia between v_hoje - 14 and v_hoje - 7) as lido_dia
    from unnest(v_hoteis) h
  ),
  prev as (
    select distinct on (p.hotel_id, p.dia) p.hotel_id, p.dia, p.ocupadas
    from public.pms_previsao p join prev_dia pd on pd.hotel_id = p.hotel_id and pd.lido_dia = p.lido_dia
    where p.dia between greatest(p_de, v_hoje) and p_ate
    order by p.hotel_id, p.dia, p.lido_em desc
  ),
  linhas as (
    select r.hotel_id, r.dia,
      case when r.dia < v_hoje and o.ocupadas is not null then o.ocupadas else r.noites end as ocupadas,
      case when r.dia < v_hoje and o.ocupadas is not null then 'oficial' else 'reservas' end as fonte,
      coalesce(t.total, 0) as total, r.chegadas, r.saidas, r.hospedes, r.adultos, r.criancas, r.cafe, r.pendentes,
      case when r.dia < v_hoje and tof.tp is not null then tof.tp else coalesce(tr.tp, '{}'::jsonb) end as tp,
      oa.ocupadas as ano_passado, qd.q,
      case when r.dia >= v_hoje and pv.ocupadas is not null then r.noites - pv.ocupadas end as pickup
    from res r
    join tot t on t.hotel_id = r.hotel_id
    left join public.pms_ocupacao_oficial o on o.hotel_id = r.hotel_id and o.dia = r.dia
    left join public.pms_ocupacao_oficial oa on oa.hotel_id = r.hotel_id and oa.dia = r.dia - 364
    left join tipo_res tr on tr.hotel_id = r.hotel_id and tr.dia = r.dia
    left join tipo_ofi tof on tof.hotel_id = r.hotel_id and tof.dia = r.dia
    left join prev pv on pv.hotel_id = r.hotel_id and pv.dia = r.dia
    left join quartos_dia qd on qd.hotel_id = r.hotel_id and qd.dia = r.dia
  ),
  tipos as (
    select u.hotel_id, jsonb_object_agg(u.tipo, u.n) as tipos, jsonb_object_agg(u.tipo, u.nums) as quartos
    from (select uh.hotel_id, uh.tipo, least(count(*), coalesce(min(c.uhs), count(*)))::int as n,
            jsonb_agg(uh.numero order by uh.numero) as nums
          from public.pms_uhs uh
          left join public.pms_categoria_uhs c on c.hotel_id = uh.hotel_id and c.categoria = uh.tipo
          where uh.hotel_id = any(v_hoteis) and uh.ativa and not coalesce(uh.fora_inventario, false)
          group by uh.hotel_id, uh.tipo) u
    group by u.hotel_id
  )
  select jsonb_build_object(
    'hoteis', coalesce((
      select jsonb_agg(jsonb_build_object(
        'hotel', x.hotel_id,
        'local', case x.hotel_id when 'filha-da-lua' then 'Filha da Lua' else 'Sempre Vivo' end,
        'tipos', coalesce(tp.tipos, '{}'::jsonb),
        'quartos', coalesce(tp.quartos, '{}'::jsonb),
        'dias', x.dias))
      from (select hotel_id, jsonb_object_agg(dia::text, jsonb_strip_nulls(jsonb_build_object(
              'o', ocupadas, 't', total, 'c', chegadas, 's', saidas, 'h', hospedes, 'f', fonte,
              'a', adultos, 'k', criancas, 'cm', cafe, 'p', pendentes, 'tp', tp,
              'aa', ano_passado, 'pk', pickup, 'q', q))) as dias
            from linhas group by hotel_id) x
      left join tipos tp on tp.hotel_id = x.hotel_id), '[]'::jsonb),
    'lido_em', (select max(e.visto_em) from public.pms_estadias e where e.hotel_id = any(v_hoteis))
  ) into v_out;

  return v_out;
end
$$;

revoke all on function public.escala_ocupacao(date, date) from public, anon;
grant execute on function public.escala_ocupacao(date, date) to authenticated;
