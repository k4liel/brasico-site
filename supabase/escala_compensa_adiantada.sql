-- Folga compensada adiantada (30/11/2026; caso da Camila, Sempre Vivo · Cozinha: compensa do feriado de 20/11 e
-- a FC que se queria dar em 12/11 era recusada). A regra da escala (lib/escala/regras.ts, "feriado trabalhado")
-- aceita a folga em até 60 dias depois do feriado ou até 30 dias antes: agora o banco também aceita dar a FC com
-- a compensa de um feriado que vem em até 30 dias. Muda só a condição do feriado em escala_gravar
-- (a versão no ar, a partir de supabase/escala_emprestimo.sql).
do $$
declare d text := pg_get_functiondef('public.escala_gravar(jsonb)'::regprocedure);
begin
  if position('c.feriado <= v_dia + 30' in d) = 0 then
    d := replace(d, 'c.feriado <= v_dia)', 'c.feriado <= v_dia + 30)');
    d := replace(d, '(ou o feriado é depois de %)', '(ou o feriado é mais de 30 dias depois de %)');
    execute d;
  end if;
end $$;
