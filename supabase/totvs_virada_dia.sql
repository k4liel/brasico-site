-- Virada do dia do restaurante (20/12/2026, pedido do dono: o fechamento de João Pessoa ficou dividido).
-- Em João Pessoa a TOTVS troca a data de movimento à meia-noite com a casa aberta: as contas fechadas depois
-- da 00h caíam no dia seguinte. totvs_unidades.vira_dia_hora = até que hora a conta ainda é do dia anterior
-- (nulo = vale a data da TOTVS). Quem separa é a Edge Function totvs-extrair, pela hora em que a conta fechou.
-- As NFC-e (nfce_notas.dia) continuam na data de movimento da TOTVS, que é a fiscal.

alter table public.totvs_unidades add column if not exists vira_dia_hora int
  check (vira_dia_hora between 1 and 10);
comment on column public.totvs_unidades.vira_dia_hora is
  'Conta fechada antes desta hora (Fortaleza) é do dia anterior. Nulo = vale a data de movimento da TOTVS.';
update public.totvs_unidades set vira_dia_hora = 6 where id in ('joao_pessoa', 'pipa_centro');

-- Ao vivo: antes da virada, a unidade lê só o dia que ainda está aberto (o de ontem). Se a última leitura boa
-- desse dia foi pesada (mais de 20 s: no Pipa um dia cheio leva 1 a 2 min), espera 30 min para a próxima.
create or replace function public.totvs_ao_vivo()
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  u record; v_dia date;
  v_agora timestamp := now() at time zone 'America/Fortaleza';
begin
  perform public.totvs_destravar();
  for u in select id, vira_dia_hora from public.totvs_unidades where ativa and loja is not null and encerrada_em is null order by ordem loop
    v_dia := v_agora::date;
    if u.vira_dia_hora is not null then
      v_dia := (v_agora - make_interval(hours => u.vira_dia_hora))::date;
      continue when v_dia < v_agora::date and exists (select 1 from public.totvs_execucoes e
        where e.unidade_id = u.id and e.dia = v_dia and e.created_at > now() - interval '30 minutes'
          and e.status in ('ok', 'revisar') and e.fim - e.inicio > interval '20 seconds');
    elsif extract(hour from v_agora) < 6 and extract(minute from v_agora)::int % 2 = 0
       and not exists (select 1 from public.totvs_dias t where t.unidade_id = u.id and t.dia = v_agora::date - 1
                       and t.vendas > 0 and t.atualizado_em > now() - interval '30 minutes') then
      v_dia := v_dia - 1;
    end if;
    continue when exists (select 1 from public.totvs_execucoes e where e.unidade_id = u.id
      and e.status in ('na_fila', 'rodando') and e.created_at > now() - interval '5 minutes');
    continue when (select count(*) = 3 and bool_and(x.status = 'falha') and max(x.created_at) > now() - interval '15 minutes'
                   from (select e.status, e.created_at from public.totvs_execucoes e
                         where e.unidade_id = u.id and e.origem = 'ao_vivo' order by e.created_at desc limit 3) x);
    perform public.totvs_pedir(u.id, v_dia, 'ao_vivo', null);
  end loop;
end $$;
revoke execute on function public.totvs_ao_vivo() from public, anon, authenticated;
