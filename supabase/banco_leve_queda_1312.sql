-- Banco mais leve depois da queda de 13/12/2026 (20h45–22h25 de Fortaleza).
-- O plano Micro ficou sem fôlego: a varredura da Receita, uma aba da /receita que relia tudo a cada pedido
-- e as rotinas pesadas de sempre. Aqui: (1) a correção da ocupação do PMS só refaz a conta quando o PMS
-- mudou; (2) o resumo das agendas do painel de Integrações lê menos histórico e a cada 10 min;
-- (3) a tabela totvs_execucoes sai do Realtime (nenhuma tela escuta; ela muda a cada minuto).

-- (1) Ocupação oficial: só recalcula se algum dado do PMS mudou desde a última conta ---------------------
create index if not exists pms_transacoes_lido_em_idx on public.pms_transacoes (lido_em);
create index if not exists pms_kpi_dia_lido_em_idx on public.pms_kpi_dia (lido_em);
create index if not exists pms_reservas_lido_em_idx on public.pms_reservas (lido_em);
create index if not exists pms_estadias_visto_em_idx on public.pms_estadias (visto_em);
create index if not exists pms_estadias_alterado_em_idx on public.pms_estadias (alterado_em);

create table if not exists public.pms_ocupacao_assinatura (
  id int primary key default 1 check (id = 1),
  assinatura text not null,
  calculado_em timestamptz not null default now(),
  mudou int
);
alter table public.pms_ocupacao_assinatura enable row level security; -- só a função (security definer) usa
drop trigger if exists acesso_guarda on public.pms_ocupacao_assinatura;
create trigger acesso_guarda before insert or update or delete on public.pms_ocupacao_assinatura
  for each row execute function public.acesso_guarda('hoteis');

-- Devolve quantas linhas mudou, ou -1 quando nada do PMS mudou (pulou a conta).
-- A assinatura leva o dia de hoje: a conta roda ao menos uma vez por dia mesmo sem leitura nova.
create or replace function public.pms_corrigir_ocupacao_se_mudou(p_desde date)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_assin text;
  v_antes text;
  n int;
begin
  v_assin := concat_ws('|',
    (now() at time zone 'America/Fortaleza')::date, p_desde,
    (select max(lido_em) from pms_transacoes),
    (select max(lido_em) from pms_kpi_dia),
    (select max(lido_em) from pms_relatorio_dados),
    (select max(lido_em) from pms_reservas),
    (select max(visto_em) from pms_estadias),
    (select max(alterado_em) from pms_estadias));
  select assinatura into v_antes from pms_ocupacao_assinatura where id = 1;
  if v_antes is not distinct from v_assin then return -1; end if;
  n := public.pms_corrigir_ocupacao_desde(p_desde);
  insert into pms_ocupacao_assinatura (id, assinatura, calculado_em, mudou) values (1, v_assin, now(), n)
  on conflict (id) do update set assinatura = excluded.assinatura, calculado_em = excluded.calculado_em, mudou = excluded.mudou;
  return n;
end $$;
revoke all on function public.pms_corrigir_ocupacao_se_mudou(date) from public, anon, authenticated;

select cron.alter_job(jobid, command := $c$set statement_timeout = '120s'; select public.pms_corrigir_ocupacao_se_mudou(((now() at time zone 'America/Fortaleza')::date - 60))$c$)
from cron.job where jobname = 'pms-ocupacao-oficial';

-- (2) Agendas do painel de Integrações: ~1 dia de histórico (10 mil rodadas, 7,5 mil por dia hoje) e a cada 10 min.
-- Agenda que não rodou nesse trecho guarda a última rodada que já estava no resumo.
create or replace function public.integracoes_agendas_atualizar()
returns void
language plpgsql
security definer
set search_path to 'public', 'cron'
as $function$
declare
  v_max bigint;
  v_antes jsonb;
begin
  set local work_mem = '32MB';
  select max(runid) into v_max from cron.job_run_details;
  select dados into v_antes from public.integracoes_agendas_cache where id = 1;

  insert into public.integracoes_agendas_cache (id, dados, montado_em)
  select 1, (
    with recentes as (
      select jobid, start_time, status, return_message
      from cron.job_run_details where runid > coalesce(v_max, 0) - 10000
    ),
    ultima as (
      select distinct on (jobid) jobid, start_time, status, return_message
      from recentes order by jobid, start_time desc nulls last
    ),
    conta as (
      select jobid, count(*) n, count(*) filter (where status = 'failed') f
      from recentes where start_time > now() - interval '24 hours' group by jobid
    ),
    anterior as (
      select e->>'nome' nome, e from jsonb_array_elements(coalesce(v_antes, '[]'::jsonb)) e
    )
    select coalesce(jsonb_agg(jsonb_build_object('nome', j.jobname, 'horario', j.schedule, 'ativa', j.active,
        'ultima', coalesce(to_jsonb(u.start_time), a.e->'ultima'),
        'ultima_status', coalesce(to_jsonb(u.status), a.e->'ultima_status'),
        'ultima_msg', coalesce(to_jsonb(left(u.return_message, 200)), case when u.jobid is null then a.e->'ultima_msg' end),
        'rodadas_24h', coalesce(c.n, 0), 'falhas_24h', coalesce(c.f, 0)) order by j.jobname), '[]'::jsonb)
    from cron.job j
    left join ultima u on u.jobid = j.jobid
    left join conta c on c.jobid = j.jobid
    left join anterior a on a.nome = j.jobname
  ), now()
  on conflict (id) do update set dados = excluded.dados, montado_em = excluded.montado_em;
end $function$;
revoke all on function public.integracoes_agendas_atualizar() from public, anon, authenticated;

select cron.alter_job(jobid, schedule := '*/10 * * * *') from cron.job where jobname = 'integracoes-agendas';

-- (3) Realtime: nenhuma tela escuta totvs_execucoes (a página da TOTVS consulta a execução direto)
do $$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'totvs_execucoes') then
    alter publication supabase_realtime drop table public.totvs_execucoes;
  end if;
end $$;
