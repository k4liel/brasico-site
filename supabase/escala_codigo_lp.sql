-- Código novo no bloquinho da escala (27/12/2026, pedido do dono): LP = Let's Pipa, na aba "Outro lugar". É o evento,
-- não uma casa do grupo: como a Viagem de negócios (VN), vai sem horário, conta como dia trabalhado e a pessoa não
-- aparece na escala de outra casa (escala_local_do_codigo não conhece o LP, de propósito).
alter table public.escala_planejada drop constraint if exists escala_planejada_codigo_check;
alter table public.escala_planejada add constraint escala_planejada_codigo_check
  check (codigo = any (array['', 'T', 'F', 'FC', 'FE', 'AT', 'BH', 'LIC', 'DM', 'FA', 'VN', 'HO', 'CC', 'FL', 'SV', 'FX', 'JP', 'TR', 'LP']));

-- Feriado a confirmar e "trabalham hoje" da área da unidade: o LP conta como trabalho
do $$
declare d text;
begin
  d := pg_get_functiondef('public.escala_compensas_dados()'::regprocedure);
  if position('''LP''' in d) = 0 then
    if position('''JP'', ''TR'')' in d) = 0 then raise exception 'escala_compensas_dados mudou: ajuste este script'; end if;
    execute replace(d, '''JP'', ''TR'')', '''JP'', ''TR'', ''LP'')');
  end if;
  d := pg_get_functiondef('public.unidade_painel(text, boolean)'::regprocedure);
  if position('''LP''' in d) = 0 then
    if position('''SV'',''JP'')' in d) = 0 then raise exception 'unidade_painel mudou: ajuste este script'; end if;
    execute replace(d, '''SV'',''JP'')', '''SV'',''JP'',''LP'')');
  end if;
end $$;

-- A escala de evento Let's Pipa saiu da tela no mesmo dia ("não vamos usar"). Nada foi apagado: só arquivada.
update public.evento_escalas set arquivado_em = now() where id = 'lets-pipa-2027' and arquivado_em is null;
