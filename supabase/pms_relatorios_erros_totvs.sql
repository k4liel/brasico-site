-- Relatórios do PMS com erro do lado da TOTVS (06/12/2026, pedido do dono: "arrume o ponto 4").
--
-- 212 "Lançamentos de POS": 77 leituras desde 08/11/2026 nos três hotéis e nenhuma deu certo (o Metabase da TOTVS
-- responde "Um erro ocorreu durante o processamento desta query"). Como os meses com erro eram relidos a cada 24 h,
-- o robô gastava ~35 s por mês × 24 meses × 2 hotéis todo dia só nesse relatório. O consumo do PDV já vem do 11850
-- (produtos do PDV, dia a dia) e das transações (relatório 4). Desligado; para religar: ativo = true.
--
-- 1685 "Orçado x Realizado dia a dia": funciona em parte dos meses. Testado em 06/12/2026 no Sempre Vivo: novembro
-- inteiro e cada quinzena dão o mesmo erro em 3 a 8 s, um dia solto (20/11) e dezembro funcionam. Ou seja, alguns
-- dias quebram a consulta da TOTVS (erro de dado, não de demora). Esse erro não muda de um dia para o outro: o mês com
-- esse erro passa a ser relido a cada 7 dias, não a cada rodada/24 h.

update public.pms_relatorios_config set ativo = false where chave = 212;

create or replace function public.pms_robo_relatorios_fila(p_segredo text, p_hotel text, p_limite integer default 30)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_hoje date := (now() at time zone 'America/Fortaleza')::date; v_mes date := date_trunc('month', v_hoje)::date; r jsonb;
begin
  if not public.pms_robo_ok(p_segredo) then raise exception 'sem permissão' using errcode = '42501'; end if;
  with alvo as (
    select c.chave, c.ordem, 1 as prioridade, v_hoje as ini, v_hoje as fim, c.intervalo_min, false as diario
    from public.pms_relatorios_config c where c.ativo and c.modo = 'foto'
    union all
    select c.chave, c.ordem, case when g.n = 0 then 2 when g.n = 1 then 3 else 4 end, (v_mes - make_interval(months => g.n))::date,
           ((v_mes - make_interval(months => g.n - 1))::date - 1), c.intervalo_min, false
    from public.pms_relatorios_config c cross join lateral generate_series(0, c.meses_historico) g(n)
    where c.ativo and c.modo = 'mensal'
    union all
    select c.chave, c.ordem, case when g.n <= 1 then 2 when g.n <= 7 then 3 else 4 end, v_hoje - g.n, v_hoje - g.n, c.intervalo_min, true
    from public.pms_relatorios_config c cross join lateral generate_series(0, c.diario_dias) g(n)
    where c.ativo and c.diario_dias > 0
      and not exists (select 1 from public.pms_hoteis h where h.id = p_hotel and h.totvs_unidade is not null)
  ), vencidos as (
    select a.*, d.lido_em, d.erro from alvo a
    left join public.pms_relatorio_dados d on d.hotel_id = p_hotel and d.chave = a.chave and d.ini = a.ini and d.fim = a.fim
    where (d.lido_em is null
       or (a.prioridade in (1, 2) and d.lido_em < now() - make_interval(mins => a.intervalo_min))
       or (a.prioridade = 3 and d.lido_em < now() - interval '24 hours')
       or (a.prioridade = 4 and d.erro is not null and d.lido_em < now() - interval '24 hours'))
      -- erro da consulta na TOTVS (dado que quebra o relatório): tenta de novo só depois de 7 dias
      and not (coalesce(d.erro, '') ilike '%processamento desta query%' and d.lido_em > now() - interval '7 days')
  ), devidos as (
    select * from (
      select v.*, row_number() over (partition by v.chave, (v.diario and v.prioridade > 2) order by v.ini desc) as rn from vencidos v
    ) x where not (x.diario and x.prioridade > 2 and x.rn > 8)
  )
  select coalesce(jsonb_agg(jsonb_build_object('chave', chave, 'ini', ini, 'fim', fim) order by prioridade, ini desc, ordem), '[]') into r
  from (select * from devidos order by prioridade, ini desc, ordem limit greatest(1, least(coalesce(p_limite, 30), 100))) x;
  return r;
end $function$;
