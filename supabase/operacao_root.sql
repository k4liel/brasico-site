-- Administrador do Brasico = acesso total também dentro das áreas de criação (16/12/2026, pedido do dono: "meu usuário
-- deve ser root, com acesso a tudo"). A Gestão da Unidade de João Pessoa tem perfis próprios (op_joao_pessoa.perfis) e
-- barrava os administradores. Agora eu() traz "root": true para quem é admin em `acessos` (montado pelo servidor, a
-- tela não consegue forjar) e o controle de perfil de João Pessoa trata root como admin, sem depender da lista.
do $$
declare t record; v_def text;
begin
  perform set_config('search_path', 'public, op_joao_pessoa', true);
  for t in select * from (values
    ('public.operacao_chamar(text,text,jsonb)', $a$'nivel', v_nivel);$a$, $b$'nivel', v_nivel, 'root', coalesce(public.acesso_tipo(auth.uid()) = 'admin', false));$b$),
    ('public.mcp_operacao_testar(text,text,text,jsonb)', $a$'nivel', 'editar', 'teste', true)$a$, $b$'nivel', 'editar', 'teste', true, 'root', coalesce(public.acesso_tipo(v_user) = 'admin', false))$b$),
    ('op_joao_pessoa.fn_perfil()', $a$select perfil from perfis where usuario_id = eu()->>'id' and ativo$a$, $b$select case when eu()->>'root' = 'true' then 'admin' else (select perfil from perfis where usuario_id = eu()->>'id' and ativo) end$b$)
  ) as x(f, de, para) loop
    v_def := pg_get_functiondef(t.f::regprocedure);
    if strpos(v_def, t.de) = 0 then raise exception 'trecho não encontrado em %', t.f; end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end $$;
