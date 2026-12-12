-- Código novo no bloquinho da escala (12/12/2026, pedido do dono: "na escala de joão pessoa inclua a opção de
-- treinamento abaixo de flexível"): TR = Treinamento. Como o Flexível, fica na aba "Trabalha" da janelinha, sem
-- horário, e conta como dia trabalhado nas regras. Na tela só aparece para quem é do Cicchetti João Pessoa
-- (treinoDe em components/EscalaPlanejada.tsx).
alter table public.escala_planejada drop constraint if exists escala_planejada_codigo_check;
alter table public.escala_planejada add constraint escala_planejada_codigo_check
  check (codigo = any (array['', 'T', 'F', 'FC', 'FE', 'AT', 'BH', 'LIC', 'DM', 'FA', 'VN', 'HO', 'CC', 'FL', 'SV', 'FX', 'JP', 'TR']));

-- Feriado a confirmar: quem estava em treinamento num feriado também conta como trabalhando
do $$
declare d text := pg_get_functiondef('public.escala_compensas_dados()'::regprocedure);
begin
  if position('''FX'', ''JP'')' in d) > 0 then
    d := replace(d, '''FX'', ''JP'')', '''FX'', ''JP'', ''TR'')');
    execute d;
  elsif position('''TR''' in d) = 0 then
    raise exception 'escala_compensas_dados mudou: ajuste este script';
  end if;
end $$;
