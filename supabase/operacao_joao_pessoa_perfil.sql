-- Área de criação de João Pessoa (op_joao_pessoa): quem é quem quando a área da unidade chama as funções da Camila (21/12/2026).
-- Rodar pelo conector (operacao_sql, hotel "joao-pessoa"), nunca por fora. `perfil` só chega por unidade_area (supabase/unidade_franquia.sql);
-- `root` = administrador do Brasico (regra de 16/12/2026). Sem os dois vale a tabela perfis, como antes: as telas dela não mudam.
create or replace function fn_perfil() returns text language sql stable as $$
  select coalesce(nullif(eu()->>'perfil', ''), case when eu()->>'root' = 'true' then 'admin' end,
    (select case perfil when 'franqueado' then 'representante' else perfil end from perfis where usuario_id = eu()->>'id' and ativo))
$$;
create or replace function fn_perfil_bruto() returns text language sql stable as $$
  select coalesce(nullif(eu()->>'perfil', ''), case when eu()->>'root' = 'true' then 'admin' end, (select perfil from perfis where usuario_id = eu()->>'id' and ativo))
$$;
