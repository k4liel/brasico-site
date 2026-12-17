-- AINDA NÃO APLICADO (17/12/2026): falta a confirmação do dono no Supabase.
-- Escalas alternativas de João Pessoa: canceladas em 16/12/2026, a pedido do dono ("exclua essas escalas alternativas e
-- deixe só a escala principal"). Criadas em 13/12/2026 (o SQL antigo está no histórico do git, supabase/escala_alternativa.sql).
-- As duas tabelas estavam vazias: a trava abaixo para tudo se houver algum dia montado. A escala principal
-- (escala_planejada) é outra tabela e não é tocada aqui.
begin;
set local lock_timeout = '5s';
set local brasico.permitir_exclusao = 'sim';

do $$
begin
  if exists (select 1 from public.escala_alternativa) or exists (select 1 from public.escala_alternativa_historico) then
    raise exception 'As escalas alternativas têm dados: nada foi tirado.';
  end if;
end $$;

drop function public.escala_alternativa_dados(date, date, smallint);
drop function public.escala_alternativa_gravar(jsonb, smallint);
drop function public.escala_alternativa_copiar(text, date, date, smallint);
drop table public.escala_alternativa;
drop table public.escala_alternativa_historico;
commit;
