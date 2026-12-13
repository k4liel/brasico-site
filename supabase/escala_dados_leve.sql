-- Escala mais leve (13/12/2026, pedido do dono: "na escala ao carregar está lento e aparece canceling statement due
-- to statement timeout"). O escala_dados é a leitura mais pesada da página (~4 MB por trecho de 75 dias para os sócios,
-- todas as casas); quando o banco fica ocupado (rotinas de 1 s levando 18 s), ela passava dos 8 s do papel
-- authenticated e era cancelada. Aqui: as batidas de cada dia deixam de passar por jsonb_array_elements + jsonb_agg
-- (uma subconsulta por dia de cada pessoa) — o dia sem batida "F" vai direto, e só o que tem "F" é filtrado com
-- jsonb_path_query_array (mesmo resultado, ~40% menos tempo na parte do ponto).
-- Na tela (components/EscalaPlanejada.tsx): leitura em trechos de 31 dias (antes 75), nova tentativa quando o banco
-- cancela por tempo, e a atualização ao vivo (ontem e hoje) no máximo uma vez por minuto e só com a aba visível.
do $$
declare d text; velho text := '''batidas'', (select coalesce(jsonb_agg(b) filter (where coalesce(b->>''classificacao'', '''') <> ''F''), ''[]'') from jsonb_array_elements(d.batidas) b)';
  novo text := '''batidas'', case when d.batidas is null or d.batidas = ''[]''::jsonb then ''[]''::jsonb
            when not d.batidas @> ''[{"classificacao": "F"}]'' then d.batidas
            else jsonb_path_query_array(d.batidas, ''$[*] ? (!(@.classificacao == "F"))'') end';
begin
  d := pg_get_functiondef('public.escala_dados(date,date)'::regprocedure);
  if position(velho in d) = 0 then raise exception 'trecho das batidas não encontrado'; end if;
  d := replace(d, velho, novo);
  execute d;
end $$;
