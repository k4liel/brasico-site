-- Funções que qualquer um podia chamar sem login (19/12/2026, revisão para a multiunidade).
-- 1) Só o próprio banco usa estas três (pg_cron e outras funções, que rodam como dono). Pela API, a primeira
--    refazia todo o histórico de ocupação do PMS e conseguia sobrecarregar o banco.
revoke execute on function public.pms_corrigir_ocupacao_desde(date) from public, anon, authenticated;
revoke execute on function public.totvs_destravar() from public, anon, authenticated;
revoke execute on function public.op_net_dependencias() from public, anon, authenticated;

-- 2) Funções de gatilho: quem dispara é a tabela, sem conferir esta permissão. Ninguém precisa chamá-las.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
