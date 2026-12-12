-- Código novo no bloquinho da escala (12/12/2026, pedido do dono: "quando eu coloco outro lugar, tem que aparecer
-- João Pessoa também"): JP = trabalha no Cicchetti João Pessoa. Igual a CC, FL e SV (supabase/escala_emprestimo.sql e
-- escala_emprestimo_completo.sql): o dia JP faz a pessoa aparecer na escala de João Pessoa, onde o líder de lá põe o
-- horário. No código: OUTRA_CASA e CODIGOS em lib/escala/regras.ts.
alter table public.escala_planejada drop constraint if exists escala_planejada_codigo_check;
alter table public.escala_planejada add constraint escala_planejada_codigo_check
  check (codigo = any (array['', 'T', 'F', 'FC', 'FE', 'AT', 'BH', 'LIC', 'DM', 'FA', 'VN', 'HO', 'CC', 'FL', 'SV', 'FX', 'JP']));

create or replace function public.escala_local_do_codigo(p_codigo text) returns text language sql immutable as $$
  select case p_codigo when 'CC' then 'Cicchetti Pipa' when 'FL' then 'Filha da Lua' when 'SV' then 'Sempre Vivo'
    when 'JP' then 'Cicchetti João Pessoa' end
$$;
create or replace function public.escala_codigo_do_local(p_local text) returns text language sql immutable as $$
  select case p_local when 'Cicchetti Pipa' then 'CC' when 'Filha da Lua' then 'FL' when 'Sempre Vivo' then 'SV'
    when 'Cicchetti João Pessoa' then 'JP' end
$$;

-- Feriado a confirmar: quem estava em João Pessoa num feriado também conta como trabalhando
do $$
declare d text := pg_get_functiondef('public.escala_compensas_dados()'::regprocedure);
begin
  if position('''SV'', ''FX'')' in d) > 0 then
    d := replace(d, '''SV'', ''FX'')', '''SV'', ''FX'', ''JP'')');
    execute d;
  elsif position('''JP''' in d) = 0 then
    raise exception 'escala_compensas_dados mudou: ajuste este script';
  end if;
end $$;
