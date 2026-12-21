-- Blindagem (etapa 5 da reestruturação), aplicada em produção em 20/12/2026 em 6 migrações (blindagem_1_regras … blindagem_6_padrao_e_prova).
-- O que faz: quem não é da equipe não grava nem abre página; as funções abertas sem login caem de 220 para 117 (conector, robôs
-- e links públicos, cada uma conferindo link, segredo ou chave); função nova nasce fechada; e a prova automática acusa o que escapar:
--   select * from provas.blindagem() where not ok;   -- tem de vir vazia
-- Os blocos abaixo rodam na ordem. Os blocos 2, 3, 5 e 6 podem rodar de novo; o 1 para se as funções já estiverem corrigidas.

-- ============ 1 de 6 · regras de acesso ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · PRIMEIRO DE TODOS · travas que não disparam para quem não tem papel nenhum
-- operacao_pessoa_salvar e estoque_pessoa_ligar perguntam "papel <> 'socio'". Para um login sem papel o resultado é nulo, e nulo
-- não dispara a recusa: provado na cópia, um franqueado de mentira cadastrou uma pessoa na equipe e trocou o papel de outra.
-- estoque_pode_lancar (usada pelo conector) devolvia nulo em vez de "não", com o mesmo efeito no "se não pode, recusa".
-- É o defeito já corrigido nas Compras (supabase/compras_checagem_papel.sql). Para sócios e equipe nada muda.
do $$
declare t text[]; v text; v_novo text;
begin
  foreach t slice 1 in array array[
    ['public.operacao_pessoa_salvar(uuid,text,text,text,text,text,text,boolean)', 'public.operacao_papel(auth.uid()) <> ''socio''', 'coalesce(public.operacao_papel(auth.uid()), '''') <> ''socio'''],
    ['public.estoque_pessoa_ligar(uuid,boolean)', 'public.operacao_papel(auth.uid()) <> ''socio''', 'coalesce(public.operacao_papel(auth.uid()), '''') <> ''socio'''],
    ['public.estoque_pode_lancar(uuid)', 'or public.acesso_nivel(''camara_fria'', p_user) = ''editar''', 'or coalesce(public.acesso_nivel(''camara_fria'', p_user), '''') = ''editar''']]
  loop
    v := pg_get_functiondef(t[1]::regprocedure);
    v_novo := replace(v, t[2], t[3]);
    if v_novo = v then raise exception '% mudou desde 19/12/2026: confira à mão antes de aplicar', t[1]; end if;
    execute v_novo;
  end loop;
end $$;

-- Etapa 5 · Login que só tem vínculo (franqueado, gerente, funcionário) deixa de contar como sócio
-- Antes: quem não está em "acessos" passava em toda trava de gravação (acesso_pode_editar / acesso_edita devolviam sim),
-- abria todas as páginas (minhas_areas devolvia nulo = "tudo") e, no conector, aparecia como administrador.
-- Agora a pergunta é "é da equipe?". Equipe = está em acessos, ou em operacao_pessoas (ativo), ou numa das tabelas *_acesso.
-- Para a equipe, as quatro funções respondem exatamente o mesmo que antes. Quem não é da equipe: não grava, não abre página
-- (volta para o login) e não é administrador. O que o franqueado vai poder gravar entra depois, por casa, com trava própria.
-- De propósito NÃO conta como equipe: ser membro de projeto (quem cria um projeto vira membro dele e se liberaria sozinho) e
-- ter linha em usuario_areas.
-- Não mexe no código do site. Só o middleware em texto (middleware-trecho.txt) fica para o dia em que o franqueado tiver página.

create or replace function public.acesso_da_equipe(p_user uuid) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select p_user is not null and (
       exists (select 1 from public.acessos where user_id = p_user)
    or exists (select 1 from public.operacao_pessoas where user_id = p_user and ativo)
    or exists (select 1 from public.notas_acesso where user_id = p_user)
    or exists (select 1 from public.rhid_acesso where user_id = p_user)
    or exists (select 1 from public.totvs_acesso where user_id = p_user)
    or exists (select 1 from public.receita_acesso where user_id = p_user)
    or exists (select 1 from public.esocial_acesso where user_id = p_user)
    or exists (select 1 from public.cicchetti_acesso where user_id = p_user)
    or exists (select 1 from public.wa_acesso where user_id = p_user)
    or exists (select 1 from public.pms_gestao_acesso where user_id = p_user))
$function$;
comment on function public.acesso_da_equipe(uuid) is 'A pessoa é da equipe do Brasico? Login que só tem vínculo (vinculos) não é. Uso interno: ninguém chama pela API.';
revoke execute on function public.acesso_da_equipe(uuid) from public, anon, authenticated;

create or replace function public.acesso_pode_editar(p_area text) returns boolean
language plpgsql stable security definer set search_path to 'public' as $function$
declare v uuid := public.acesso_usuario();
begin
  if v is null then return true; end if;                                          -- rotinas automáticas
  if exists (select 1 from public.acessos where user_id = v) then return public.acesso_nivel(p_area, v) = 'editar'; end if;
  return public.acesso_da_equipe(v);                                              -- equipe das casas: regras antigas
end $function$;

create or replace function public.acesso_edita(p_user uuid, p_area text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select case when p_user is null then false
              when exists (select 1 from public.acessos where user_id = p_user) then public.acesso_nivel(p_area, p_user) = 'editar'
              else public.acesso_da_equipe(p_user) end
$function$;

create or replace function public.minhas_areas() returns text[]
language sql stable security definer set search_path to 'public' as $function$
  -- nulo = todas as páginas (sócios e equipe, que têm as regras próprias); lista vazia = nenhuma (login que só tem vínculo)
  select coalesce((select areas from public.usuario_areas where user_id = auth.uid()),
                  case when auth.uid() is null or public.acesso_da_equipe(auth.uid()) then null else '{}'::text[] end)
$function$;

-- Conector: só quem é admin em "acessos" é administrador. Quem não está em "acessos" não tem nada definido.
do $$
declare v text := pg_get_functiondef('public.mcp_meus_acessos(text)'::regprocedure); v_novo text;
begin
  v_novo := replace(v, $a$  if v_tipo = 'admin' or v_tipo is null then
    return jsonb_build_object('pessoa', (select display_name from public.profiles where id = v), 'tipo', coalesce(v_tipo, 'socio'),
      'resumo', 'Administrador: pode ver e editar tudo.');
  end if;$a$, $b$  if v_tipo is null then
    return jsonb_build_object('pessoa', (select display_name from public.profiles where id = v), 'tipo', 'sem_acesso',
      'pode_editar', '[]'::jsonb, 'so_pode_ver', '[]'::jsonb,
      'resumo', 'Este link não tem acesso definido no Brasico. Não grave nada e peça a um administrador para liberar na página Usuários.');
  end if;
  if v_tipo = 'admin' then
    return jsonb_build_object('pessoa', (select display_name from public.profiles where id = v), 'tipo', v_tipo,
      'resumo', 'Administrador: pode ver e editar tudo.');
  end if;$b$);
  if v_novo = v then raise exception 'mcp_meus_acessos mudou desde 19/12/2026: confira à mão antes de aplicar'; end if;
  execute v_novo;
end $$;

-- Etapa 5 · escala_setores_ordem por casa
-- Hoje qualquer login lê os nomes dos setores de todas as casas (é a única tabela assim). Passa a ver:
--   quem vê o ponto inteiro (rhid_acesso: sócios, Elvis…) = tudo, como antes;
--   líder ou "só ver" = as casas dos grupos da escala dele (as mesmas que a tela mostra);
--   login com vínculo = só a casa do vínculo;  os outros = nada (não abrem a Escala).
-- Gravar continua só pela função escala_setores_ordenar (sócios).
create or replace function public.escala_locais_visiveis() returns text[]
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(array_agg(distinct z.local), '{}') from (
    select g.local from public.escala_grupos g where g.id = any(public.escala_grupos_do(auth.uid()))
    union
    select e.codigo from public.unidade_ids_externos e
     where e.sistema = 'escala_local' and e.unidade_id = any(public.unidades_minhas())
       and (now() at time zone 'America/Fortaleza')::date between coalesce(e.desde, '-infinity'::date) and coalesce(e.ate, 'infinity'::date)
  ) z
$function$;
comment on function public.escala_locais_visiveis() is 'Casas (nome na escala) que o login enxerga: as dos grupos que lidera ou vê e a do vínculo dele.';
revoke execute on function public.escala_locais_visiveis() from public, anon;
grant execute on function public.escala_locais_visiveis() to authenticated;
alter policy escala_setores_ordem_ver on public.escala_setores_ordem to authenticated
  using ((select public.rhid_pode_ver((select auth.uid()))) or local = any((select public.escala_locais_visiveis())::text[]));

commit;

-- ============ 2 de 6 · função nova nasce fechada e funções auxiliares ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · Função nova já nasce fechada, passo 1 (a quem NÃO tem login)
-- Quem cria as funções: tudo em public (662 de 662 no backup de 19/12) é do papel postgres, e é com ele que
-- execute_sql, apply_migration e o SQL Editor do Supabase rodam. Por isso a regra é "for role postgres".
-- São dois caminhos abertos e os dois têm de sair: a regra do próprio Postgres (PUBLIC; só sai na regra geral, sem dizer o
-- esquema) e a do Supabase em public (anon). As funções que já existem não mudam.
-- Efeito: conector, robô, carga e rota /api nova precisam de "grant execute ... to anon"; função nova em op_<casa>_dados
-- precisa de "grant execute ... to op_<casa>". As funções que a Camila cria têm outro dono (op_<casa>) e não mudam.
-- create or replace mantém a permissão; drop + create (ou mudar os parâmetros) perde e precisa liberar de novo.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
-- prova: cria uma função de teste e desfaz; se ela nascer aberta, o arquivo para e nada muda
do $$
declare v_anon boolean; v_login boolean; v_servidor boolean;
begin
  begin
    create function public.teste_padrao_etapa5() returns int language sql as 'select 1';
    v_anon := has_function_privilege('anon', 'public.teste_padrao_etapa5()', 'execute');
    v_login := has_function_privilege('authenticated', 'public.teste_padrao_etapa5()', 'execute');
    v_servidor := has_function_privilege('service_role', 'public.teste_padrao_etapa5()', 'execute');
    raise exception using errcode = 'P0E05';
  exception when sqlstate 'P0E05' then null; end;
  if v_anon or not v_login or not v_servidor then
    raise exception 'Não pegou: sem login %, com login %, servidor %', v_anon, v_login, v_servidor; end if;
end $$;

-- Etapa 5 · G1 · desenho do relatório antigo de preços (19 funções)

revoke execute on function public.precos_cab(integer,text,text,text,text) from public, anon;
revoke execute on function public.precos_calor(numeric,numeric) from public, anon;
revoke execute on function public.precos_cel(text) from public, anon;
revoke execute on function public.precos_chips(text) from public, anon;
revoke execute on function public.precos_curto(numeric,text) from public, anon;
revoke execute on function public.precos_dt(date,text) from public, anon;
revoke execute on function public.precos_dt_curta(date,text) from public, anon;
revoke execute on function public.precos_esc(text) from public, anon;
revoke execute on function public.precos_graf_barras(text[],jsonb,text,integer,integer) from public, anon;
revoke execute on function public.precos_graf_linhas(text[],jsonb,text,integer,integer) from public, anon;
revoke execute on function public.precos_mes(date,text) from public, anon;
revoke execute on function public.precos_num(numeric,text,integer) from public, anon;
revoke execute on function public.precos_passo(numeric) from public, anon;
revoke execute on function public.precos_pct(numeric,text) from public, anon;
revoke execute on function public.precos_rs(numeric,text) from public, anon;
revoke execute on function public.precos_selo(numeric,text) from public, anon;
revoke execute on function public.precos_sigla(text) from public, anon;
revoke execute on function public.precos_spark(numeric[],integer,integer,text) from public, anon;
revoke execute on function public.precos_txt(text) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.precos_cab(integer,text,text,text,text)',
    'public.precos_calor(numeric,numeric)',
    'public.precos_cel(text)',
    'public.precos_chips(text)',
    'public.precos_curto(numeric,text)',
    'public.precos_dt(date,text)',
    'public.precos_dt_curta(date,text)',
    'public.precos_esc(text)',
    'public.precos_graf_barras(text[],jsonb,text,integer,integer)',
    'public.precos_graf_linhas(text[],jsonb,text,integer,integer)',
    'public.precos_mes(date,text)',
    'public.precos_num(numeric,text,integer)',
    'public.precos_passo(numeric)',
    'public.precos_pct(numeric,text)',
    'public.precos_rs(numeric,text)',
    'public.precos_selo(numeric,text)',
    'public.precos_sigla(text)',
    'public.precos_spark(numeric[],integer,integer,text)',
    'public.precos_txt(text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G2a · preços e índice de compras (14 funções)

revoke execute on function public.precos_categoria(text,text) from public, anon;
revoke execute on function public.precos_cicchetti_classe(text) from public, anon;
revoke execute on function public.precos_classe_ncm(text) from public, anon;
revoke execute on function public.precos_e_insumo(text) from public, anon;
revoke execute on function public.precos_embalagem(text,text) from public, anon;
revoke execute on function public.precos_familia(text,text) from public, anon;
revoke execute on function public.precos_nome_base(text) from public, anon;
revoke execute on function public.precos_normalizar(text) from public, anon;
revoke execute on function public.precos_padronizar(text) from public, anon;
revoke execute on function public.precos_palavras(text) from public, anon;
revoke execute on function public.precos_raiz_casa(text) from public, anon;
revoke execute on function public.precos_raiz_grupo(text) from public, anon;
revoke execute on function public.precos_tipo(text,boolean) from public, anon;
revoke execute on function public.precos_unidade(text,text) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.precos_categoria(text,text)',
    'public.precos_cicchetti_classe(text)',
    'public.precos_classe_ncm(text)',
    'public.precos_e_insumo(text)',
    'public.precos_embalagem(text,text)',
    'public.precos_familia(text,text)',
    'public.precos_nome_base(text)',
    'public.precos_normalizar(text)',
    'public.precos_padronizar(text)',
    'public.precos_palavras(text)',
    'public.precos_raiz_casa(text)',
    'public.precos_raiz_grupo(text)',
    'public.precos_tipo(text,boolean)',
    'public.precos_unidade(text,text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G2b · compras, insumos, fichas e busca (18 funções)

revoke execute on function public.busca_norm(text) from public, anon;
revoke execute on function public.compras_arred(numeric,text,boolean) from public, anon;
revoke execute on function public.compras_casa_cnpj(text) from public, anon;
revoke execute on function public.compras_empresa_padrao(text,text) from public, anon;
revoke execute on function public.compras_fantasia_boa(text,text,text) from public, anon;
revoke execute on function public.compras_fone_fmt(text) from public, anon;
revoke execute on function public.compras_janela(date) from public, anon;
revoke execute on function public.compras_lista_ativa(text) from public, anon;
revoke execute on function public.compras_nome(text) from public, anon;
revoke execute on function public.compras_semana_alvo(timestamp with time zone) from public, anon;
revoke execute on function public.compras_tpag_nome(text) from public, anon;
revoke execute on function public.doc_raiz(text) from public, anon;
revoke execute on function public.fichas_numero(text) from public, anon;
revoke execute on function public.fichas_texto(text) from public, anon;
revoke execute on function public.insumos_converter(numeric,text,text) from public, anon;
revoke execute on function public.insumos_fator(text,text,text) from public, anon;
revoke execute on function public.insumos_normalizar(text) from public, anon;
revoke execute on function public.insumos_unidade_base(text) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.busca_norm(text)',
    'public.compras_arred(numeric,text,boolean)',
    'public.compras_casa_cnpj(text)',
    'public.compras_empresa_padrao(text,text)',
    'public.compras_fantasia_boa(text,text,text)',
    'public.compras_fone_fmt(text)',
    'public.compras_janela(date)',
    'public.compras_lista_ativa(text)',
    'public.compras_nome(text)',
    'public.compras_semana_alvo(timestamp with time zone)',
    'public.compras_tpag_nome(text)',
    'public.doc_raiz(text)',
    'public.fichas_numero(text)',
    'public.fichas_texto(text)',
    'public.insumos_converter(numeric,text,text)',
    'public.insumos_fator(text,text,text)',
    'public.insumos_normalizar(text)',
    'public.insumos_unidade_base(text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G2c · as outras auxiliares (22 funções; op_texto_proibido já foi fechada em 20/12 pela trava da Operação)

revoke execute on function public.acesso_usuario() from public, anon;
revoke execute on function public.escala_casa_do_local(text) from public, anon;
revoke execute on function public.escala_codigo_do_local(text) from public, anon;
revoke execute on function public.escala_local_do_codigo(text) from public, anon;
revoke execute on function public.esocial_agora() from public, anon;
revoke execute on function public.esocial_cpf_valido(text) from public, anon;
revoke execute on function public.nfce_categoria(text,text) from public, anon;
revoke execute on function public.nfce_x(text,xml) from public, anon;
revoke execute on function public.nfce_xn(text,xml) from public, anon;
revoke execute on function public.op_area(text) from public, anon;
revoke execute on function public.op_caminho(text) from public, anon;
revoke execute on function public.op_dividir_sql(text) from public, anon;
revoke execute on function public.op_local_existe(text) from public, anon;
revoke execute on function public.receita_achar_pdf(jsonb) from public, anon;
revoke execute on function public.receita_ciclo_inicio(timestamp with time zone) from public, anon;
revoke execute on function public.receita_data(text) from public, anon;
revoke execute on function public.receita_preco(text,integer) from public, anon;
revoke execute on function public.receita_resposta_pdf(uuid,integer) from public, anon;
revoke execute on function public.receita_sem_pdf(jsonb) from public, anon;
revoke execute on function public.rhid_tipo_afasta(text) from public, anon;
revoke execute on function public.vendas_hotel_categoria(text,text,text) from public, anon;
revoke execute on function public.wa_nome_valido(text) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.acesso_usuario()',
    'public.escala_casa_do_local(text)',
    'public.escala_codigo_do_local(text)',
    'public.escala_local_do_codigo(text)',
    'public.esocial_agora()',
    'public.esocial_cpf_valido(text)',
    'public.nfce_categoria(text,text)',
    'public.nfce_x(text,xml)',
    'public.nfce_xn(text,xml)',
    'public.op_area(text)',
    'public.op_caminho(text)',
    'public.op_dividir_sql(text)',
    'public.op_local_existe(text)',
    'public.receita_achar_pdf(jsonb)',
    'public.receita_ciclo_inicio(timestamp with time zone)',
    'public.receita_data(text)',
    'public.receita_preco(text,integer)',
    'public.receita_resposta_pdf(uuid,integer)',
    'public.receita_sem_pdf(jsonb)',
    'public.rhid_tipo_afasta(text)',
    'public.vendas_hotel_categoria(text,text,text)',
    'public.wa_nome_valido(text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

commit;

-- ============ 3 de 6 · perguntas de acesso e funções de tela ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · G3 · perguntas de acesso (10 funções)

revoke execute on function public.acesso_eh_admin(uuid) from public, anon;
revoke execute on function public.acesso_nivel(text,uuid) from public, anon;
revoke execute on function public.acesso_pode_editar(text) from public, anon;
revoke execute on function public.acesso_tipo(uuid) from public, anon;
revoke execute on function public.area_restrita(uuid,text) from public, anon;
revoke execute on function public.compras_pode_ver_midia(text) from public, anon;
revoke execute on function public.compras_pode_ver_pessoa(uuid) from public, anon;
revoke execute on function public.escala_pode_pessoa(uuid,bigint,bigint) from public, anon;
revoke execute on function public.escala_recebe_pessoa(uuid,bigint,bigint) from public, anon;
revoke execute on function public.op_nivel(text,uuid) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.acesso_eh_admin(uuid)',
    'public.acesso_nivel(text,uuid)',
    'public.acesso_pode_editar(text)',
    'public.acesso_tipo(uuid)',
    'public.area_restrita(uuid,text)',
    'public.compras_pode_ver_midia(text)',
    'public.compras_pode_ver_pessoa(uuid)',
    'public.escala_pode_pessoa(uuid,bigint,bigint)',
    'public.escala_recebe_pessoa(uuid,bigint,bigint)',
    'public.op_nivel(text,uuid)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G4 · funções de tela, só depois do login (7 funções)

revoke execute on function public.acessos_lista() from public;
revoke execute on function public.acessos_projeto_restrito(uuid,boolean) from public, anon;
revoke execute on function public.acessos_salvar(uuid,text,jsonb) from public, anon;
revoke execute on function public.operacao_chamar(text,text,jsonb) from public, anon;
revoke execute on function public.operacao_completa(uuid) from anon;
revoke execute on function public.operacao_paginas_site(text) from public, anon;
revoke execute on function public.operacao_publicar_site(text,text) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.acessos_lista()',
    'public.acessos_projeto_restrito(uuid,boolean)',
    'public.acessos_salvar(uuid,text,jsonb)',
    'public.operacao_chamar(text,text,jsonb)',
    'public.operacao_completa(uuid)',
    'public.operacao_paginas_site(text)',
    'public.operacao_publicar_site(text,text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

commit;

-- ============ 4 de 6 · notas, fichas e a regra das fotos antigas ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · G5 · notas_pode_ler e fichas_pode, com a regra das fotos antigas (2 funções)

-- A regra das fotos antigas valia para todo mundo: sem login, o banco a avaliava ao abrir um PDF público e,
-- com fichas_pode fechada, dava erro no lugar de "não". Por isso a regra muda ANTES, na mesma transação.
alter policy "fichas fotos antigas ver" on storage.objects to authenticated;
revoke execute on function public.fichas_pode(uuid) from anon;
revoke execute on function public.notas_pode_ler(uuid) from public, anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.fichas_pode(uuid)',
    'public.notas_pode_ler(uuid)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'storage' and roles && '{public,anon}'::name[]
             and coalesce(qual, '') || coalesce(with_check, '') ~ '(fichas_pode|notas_pode_ler)') then
    raise exception 'uma regra do armazenamento para quem não tem login ainda usa a função'; end if;
end $$;
-- prova na própria transação: sem login, o armazenamento responde sem erro
do $$ begin
  begin
    set local role anon;
    perform 1 from storage.objects where bucket_id = 'workspace-files' limit 1;
    raise exception using errcode = 'P0E05';
  exception when sqlstate 'P0E05' then null; end;   -- desfaz só a troca de papel; qualquer outro erro para tudo
end $$;

commit;

-- ============ 5 de 6 · conector, robôs e funções internas ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · G6 · ferramentas antigas do conector, que ninguém chama (11 funções)

revoke execute on function public.mcp_anotar_ideia(text,text,text,text,uuid) from anon;
revoke execute on function public.mcp_atualizar_ideia(text,uuid,text,text,text,uuid,boolean,text,date,date,text,boolean) from anon;
revoke execute on function public.mcp_atualizar_tarefa(text,uuid,text,text,text,date,uuid) from anon;
revoke execute on function public.mcp_comentar_ideia(text,uuid,text) from anon;
revoke execute on function public.mcp_criar_tarefa(text,text,text,date,uuid) from anon;
revoke execute on function public.mcp_ler_ideia(text,uuid) from anon;
revoke execute on function public.mcp_listar_arquivos(text) from anon;
revoke execute on function public.mcp_listar_ideias(text,text,text) from anon;
revoke execute on function public.mcp_listar_metricas(text,text,integer) from anon;
revoke execute on function public.mcp_listar_tarefas(text,text) from anon;
revoke execute on function public.mcp_registrar_metrica(text,text,numeric,text,text) from anon;
do $$
declare x text;
begin
  foreach x in array array[
    'public.mcp_anotar_ideia(text,text,text,text,uuid)',
    'public.mcp_atualizar_ideia(text,uuid,text,text,text,uuid,boolean,text,date,date,text,boolean)',
    'public.mcp_atualizar_tarefa(text,uuid,text,text,text,date,uuid)',
    'public.mcp_comentar_ideia(text,uuid,text)',
    'public.mcp_criar_tarefa(text,text,text,date,uuid)',
    'public.mcp_ler_ideia(text,uuid)',
    'public.mcp_listar_arquivos(text)',
    'public.mcp_listar_ideias(text,text,text)',
    'public.mcp_listar_metricas(text,text,integer)',
    'public.mcp_listar_tarefas(text,text)',
    'public.mcp_registrar_metrica(text,text,numeric,text,text)']
  loop
    if has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem não tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') then raise exception 'quem tem login ou o servidor perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G7a · robô, carga e conector: tira de quem tem login (continuam para o robô, que usa a chave pública + segredo) (4 funções)

revoke execute on function public.fgts_gravar(text,text,jsonb) from authenticated;
revoke execute on function public.mcp_definir_abas(text,boolean,boolean) from authenticated;
revoke execute on function public.pms_nfce_robo_gravar(text,text,date,date,jsonb,jsonb,boolean) from authenticated;
revoke execute on function public.pms_nfce_robo_pedir(text,text) from authenticated;
do $$
declare x text;
begin
  foreach x in array array[
    'public.fgts_gravar(text,text,jsonb)',
    'public.mcp_definir_abas(text,boolean,boolean)',
    'public.pms_nfce_robo_gravar(text,text,date,date,jsonb,jsonb,boolean)',
    'public.pms_nfce_robo_pedir(text,text)']
  loop
    if has_function_privilege('authenticated', x::regprocedure, 'execute') then raise exception 'ainda aberta a quem tem login: %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') or not has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'o robô ou o conector perdeu: %', x; end if;
  end loop;
end $$;

-- Etapa 5 · G7b · funções internas: tira de quem tem login (só depois do G3) (10 funções)

revoke execute on function public.acesso_nivel(text,uuid) from authenticated;
revoke execute on function public.area_restrita(uuid,text) from authenticated;
revoke execute on function public.compras_lista_tocada(uuid) from authenticated;
revoke execute on function public.compras_pode_ver_pessoa(uuid) from authenticated;
revoke execute on function public.escala_feriados_de(date,date) from authenticated;
revoke execute on function public.escala_pode_pessoa(uuid,bigint,bigint) from authenticated;
revoke execute on function public.escala_recebe_pessoa(uuid,bigint,bigint) from authenticated;
revoke execute on function public.esocial_acessos_hoje(text,integer) from authenticated;
revoke execute on function public.indice_nome_fornecedor(text) from authenticated;
revoke execute on function public.op_nivel(text,uuid) from authenticated;
do $$
declare x text;
begin
  foreach x in array array[
    'public.acesso_nivel(text,uuid)',
    'public.area_restrita(uuid,text)',
    'public.compras_lista_tocada(uuid)',
    'public.compras_pode_ver_pessoa(uuid)',
    'public.escala_feriados_de(date,date)',
    'public.escala_pode_pessoa(uuid,bigint,bigint)',
    'public.escala_recebe_pessoa(uuid,bigint,bigint)',
    'public.esocial_acessos_hoje(text,integer)',
    'public.indice_nome_fornecedor(text)',
    'public.op_nivel(text,uuid)']
  loop
    if has_function_privilege('authenticated', x::regprocedure, 'execute') or has_function_privilege('anon', x::regprocedure, 'execute') then raise exception 'ainda aberta (o G3 já foi?): %', x; end if;
    if not has_function_privilege('service_role', x::regprocedure, 'execute') then raise exception 'service_role perdeu: %', x; end if;
  end loop;
end $$;

commit;

-- ============ 6 de 6 · padrão para quem tem login e a prova automática ============
begin;
set local lock_timeout = '3s';

-- Etapa 5 · Função nova já nasce fechada, passo 2 (também a quem TEM login)
-- Só depois que o texto do CLAUDE.md estiver valendo para os dois Claudes: daqui em diante, toda função nova de tela, de
-- regra de acesso ou usada por visão precisa de "grant execute ... to authenticated". A chave do servidor continua liberada.
-- Antes do primeiro franqueado: sem isto, função nova esquecida fica aberta a qualquer login, inclusive o dele.
alter default privileges for role postgres in schema public revoke execute on functions from authenticated;
do $$
declare v_login boolean; v_servidor boolean;
begin
  begin
    create function public.teste_padrao_etapa5() returns int language sql as 'select 1';
    v_login := has_function_privilege('authenticated', 'public.teste_padrao_etapa5()', 'execute');
    v_servidor := has_function_privilege('service_role', 'public.teste_padrao_etapa5()', 'execute');
    raise exception using errcode = 'P0E05';
  exception when sqlstate 'P0E05' then null; end;
  if v_login or not v_servidor then raise exception 'Não pegou (o passo 1 já foi?): com login %, servidor %', v_login, v_servidor; end if;
end $$;

-- Etapa 5 · Prova automática da blindagem (só cria coisas no esquema provas, que não aparece na API)
-- Rodar sempre que mexer em função, tabela ou acesso:   select * from provas.blindagem();        (segundos; todas ok = true)
-- De vez em quando, na cópia local do backup:           select * from provas.blindagem(true);    (entra sem login em toda tabela)
-- Só o que falhou:                                      select * from provas.blindagem() where not ok;
-- "ok" não prova tudo: a busca é pelo texto da função. Função nova que pergunta o papel numa variável, confira à mão.
-- Função nova que PRECISA atender sem login (conector, robô, rota /api): ponha a assinatura exata na lista, com o motivo:
--   insert into provas.abertas_sem_login values ('public.minha_funcao(text, uuid)', 'conector: confere o link da pessoa');
-- A lista vai pela assinatura, não pelo nome: uma mcp_* nova também é acusada até alguém conferir que ela pede o link.
create schema if not exists provas;
revoke all on schema provas from public, anon, authenticated;

create table if not exists provas.abertas_sem_login (funcao text primary key, motivo text not null, posta_em timestamptz not null default now());
alter table provas.abertas_sem_login enable row level security;
revoke all on provas.abertas_sem_login from public, anon, authenticated;
-- as 117 que precisam continuar abertas (etapa5-funcoes.md, parte 2)
insert into provas.abertas_sem_login (funcao, motivo) values
  ('public.avaliacoes_gravar(text, text, jsonb, jsonb, text, uuid)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.avaliacoes_robo_comecar(text, integer, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.avaliacoes_robo_fim(text, uuid, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.cardapio_arquivo_e_publico(text)', 'link público: devolve só o que está publicado'),
  ('public.cardapio_publico_arquivo(text, text, boolean)', 'link público: devolve só o que está publicado'),
  ('public.cardapios_publicos(text)', 'link público: devolve só o que está publicado'),
  ('public.celulas_publicas(text)', 'link público: devolve só o que está publicado'),
  ('public.chefweb_importar_produtos(text, integer, text, jsonb)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.chefweb_robo_comecar(text, boolean)', 'rota ou robô: confere o segredo do cofre'),
  ('public.chefweb_robo_gravar(text, uuid, text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.cte_worker_concluir(text, uuid, text, integer, text, jsonb, timestamp with time zone)', 'rota ou robô: confere o segredo do cofre'),
  ('public.cte_worker_gravar(text, uuid, jsonb, jsonb, text, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.cte_worker_lacunas(text, uuid, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.cte_worker_pegar(text, uuid)', 'rota ou robô: confere o segredo do cofre'),
  ('public.documento_publico(text)', 'link público: devolve só o que está publicado'),
  ('public.esocial_worker_concluir(text, uuid, text, integer, text, jsonb, text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.esocial_worker_pegar(text, uuid)', 'rota ou robô: confere o segredo do cofre'),
  ('public.fgts_gravar(text, text, jsonb)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.mcp_adicionar_item(text, text, text, text, date, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_arquivar_capitulo(text, uuid, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_atualizar_item(text, uuid, text, boolean, text, date, boolean, text, text, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_atualizar_nota(text, uuid, text, text, timestamp with time zone, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_celulas(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_cicchetti(text, text, text, date, date, text, text, integer, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_compartilhar(text, boolean, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_compras_buscar(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_compras_gravar_lista(text, uuid, jsonb, text, date, boolean, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_compras_semana(text, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_criar_lista(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_criar_nota(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_criar_projeto(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_definir_abas(text, boolean, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_definir_estilo(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_definir_rodape(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_documento(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_esocial_equipe(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_esocial_eventos(text, text, text, text, text, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_esocial_situacao(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_estoque_desfazer(text, bigint)', 'conector: confere o link da pessoa'),
  ('public.mcp_estoque_lancar(text, jsonb)', 'conector: confere o link da pessoa'),
  ('public.mcp_estoque_registrar(text, jsonb)', 'conector: confere o link da pessoa'),
  ('public.mcp_estoque_situacao(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_ler_nota(text, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_ler_versao(text, bigint)', 'conector: confere o link da pessoa'),
  ('public.mcp_listar_listas(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_listar_notas(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_listar_projetos(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_listar_versoes(text, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_membros(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_meus_acessos(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_notas(text, text, text, text, date, date, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_arquivar_pagina(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_dados(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_ler_pagina(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_paginas(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_publicar(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_salvar_pagina(text, text, text, text, text, text, text, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_sql(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_operacao_testar(text, text, text, jsonb)', 'conector: confere o link da pessoa'),
  ('public.mcp_precos(text, text, text, text, date, date, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_producao(text, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_registrar_recusa(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_remover_projeto(text, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_renomear_projeto(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_restaurar_projeto(text, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_restaurar_versao(text, bigint)', 'conector: confere o link da pessoa'),
  ('public.mcp_resumo(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_atualizar(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_banco_horas(text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_equipe(text, text, text)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_justificativas(text, text, text, date, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_ponto(text, text, text, date, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_rhid_situacao(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_totvs_extrair(text, text, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_totvs_unidades(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_totvs_vendas(text, text, date, date, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_usar_projeto(text, uuid)', 'conector: confere o link da pessoa'),
  ('public.mcp_ver_atividade(text, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_ver_estilo(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_ver_lista(text, text, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_wa_grupos(text)', 'conector: confere o link da pessoa'),
  ('public.mcp_wa_mensagens(text, text, date, date, text, integer)', 'conector: confere o link da pessoa'),
  ('public.mcp_wa_monitorar(text, text, boolean)', 'conector: confere o link da pessoa'),
  ('public.mcp_wa_resumos(text, text, date, date)', 'conector: confere o link da pessoa'),
  ('public.mcp_wa_salvar_resumo(text, text, date, date, jsonb)', 'conector: confere o link da pessoa'),
  ('public.nfe_emitidas_importar(text, text, jsonb, jsonb)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.nfse_worker_concluir(text, uuid, text, text, jsonb, timestamp with time zone)', 'rota ou robô: confere o segredo do cofre'),
  ('public.nfse_worker_gravar(text, uuid, jsonb, jsonb, bigint)', 'rota ou robô: confere o segredo do cofre'),
  ('public.nfse_worker_pegar(text, uuid)', 'rota ou robô: confere o segredo do cofre'),
  ('public.notas_itens_atf_importar(text, text, text, jsonb, jsonb)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.notas_uvt_importar(text, text, jsonb)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.notas_uvt_sem_itens(text, text, integer)', 'carga: confere chave temporária (ou segredo do robô)'),
  ('public.notas_worker_concluir(text, uuid, text, integer, text, jsonb, jsonb, jsonb, text, text, timestamp with time zone)', 'rota ou robô: confere o segredo do cofre'),
  ('public.notas_worker_gravar(text, uuid, jsonb, jsonb, text, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.notas_worker_lacunas(text, uuid, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.notas_worker_pegar(text, uuid)', 'rota ou robô: confere o segredo do cofre'),
  ('public.notas_worker_tentou_chave(text, text, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_nfce_robo_gravar(text, text, date, date, jsonb, jsonb, boolean)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_nfce_robo_pedir(text, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_credenciais(text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_detalhes_fila(text, text, integer)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar(text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_hospedes(text, text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_menu(text, text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_mes(text, text, text, date, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_relatorio(text, text, integer, date, date, jsonb, jsonb, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_reservas(text, text, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_gravar_transacoes(text, text, date, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_historico_completo(text, text, text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_intervalo(text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_meses_lidos(text)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_relatorios_fila(text, text, integer)', 'rota ou robô: confere o segredo do cofre'),
  ('public.pms_robo_reservas_conferir(text, text, integer)', 'rota ou robô: confere o segredo do cofre'),
  ('public.projeto_aberto(text)', 'link público: devolve só o que está publicado'),
  ('public.projeto_publico(text)', 'link público: devolve só o que está publicado'),
  ('public.receita_worker_concluir(text, uuid, text, jsonb, text, jsonb, jsonb, jsonb, jsonb)', 'rota ou robô: confere o segredo do cofre'),
  ('public.receita_worker_pegar(text, uuid)', 'rota ou robô: confere o segredo do cofre')
on conflict (funcao) do nothing;

create or replace function provas.blindagem(p_completo boolean default false)
returns table (prova text, esperado text, resultado text, ok boolean)
language plpgsql set search_path to 'pg_catalog' as $$
declare
  v text; v_n int; v_dono text := current_user; v_u uuid := gen_random_uuid(); v_tab record; v_achou boolean;
  v_res jsonb := '[]'; v_lidas text[] := '{}'; v_gravou text[] := '{}';
begin
  -- 1. função aberta a quem não tem login fora da lista (security definer = roda com poder de dono do banco)
  for v_tab in select d, case when d then 'com poder de dono' else 'comum' end nome from (values (true), (false)) x(d) loop
    select string_agg(f, ', ' order by f), count(*) into v, v_n from (
      select 'public.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' f from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prosecdef = v_tab.d and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype)
         and has_function_privilege('anon', p.oid, 'execute')) z
     where not exists (select 1 from provas.abertas_sem_login a where a.funcao = z.f);
    prova := 'Função ' || v_tab.nome || ' aberta sem login, fora da lista'; esperado := 'nenhuma';
    resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;
  end loop;

  -- 2. o contrário: função da lista que sumiu ou fechou (apagar e criar de novo perde a permissão; o conector ou o robô para)
  select string_agg(a.funcao, ', ' order by a.funcao), count(*) into v, v_n from provas.abertas_sem_login a
   where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
                       and 'public.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' = a.funcao);
  prova := 'Conector, robôs e links públicos continuam abertos'; esperado := 'todas as da lista';
  resultado := case when v_n = 0 then 'todas as da lista' else 'fechada ou apagada: ' || v end; ok := v_n = 0; return next;

  -- a da lista tem de conferir quem chama: link do conector, segredo do cofre ou chave temporária (os links públicos só leem o publicado)
  select string_agg(a.funcao, ', ' order by a.funcao), count(*) into v, v_n from provas.abertas_sem_login a
    join pg_proc p on p.pronamespace = 'public'::regnamespace and 'public.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' = a.funcao
   where a.motivo not like 'link público%'
     and p.prosrc !~* '(_auth\(|op_mcp_editor\(|mcp_dono|_ok\(|conferir_segredo|_chaves|codigo_hash = |token_hash|decrypted_secret)';
  prova := 'Função aberta que não confere link, segredo ou chave'; esperado := 'nenhuma';
  resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;

  -- 3. função com poder de dono sem search_path fixo
  select string_agg(p.proname, ', ' order by p.proname), count(*) into v, v_n from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search\_path=%');
  prova := 'Função com poder de dono sem search_path fixo'; esperado := 'nenhuma';
  resultado := coalesce(v_n || ': ' || v, 'nenhuma'); ok := v_n = 0; return next;

  -- papel nulo: "operacao_papel(...) <> 'socio'" não recusa quem não tem papel; tem de ser coalesce(operacao_papel(...), '')
  select string_agg(p.proname, ', ' order by p.proname), count(*) into v, v_n from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.prosrc ~* '(operacao_papel|acesso_tipo)\((auth\.uid\(\)|[a-z_.]+)\)\s*(<>|!=|not\s+in)';
  prova := 'Trava que não recusa quem não tem papel (falta coalesce)'; esperado := 'nenhuma';
  resultado := coalesce(v_n || ': ' || v, 'nenhuma'); ok := v_n = 0; return next;

  -- 4. função nova nasce fechada
  select string_agg(x, ' e ') into v from (
    select 'todo mundo (PUBLIC)' x where not exists (select 1 from pg_default_acl d where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f')
       or exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a where d.defaclrole = 'postgres'::regrole and d.defaclobjtype = 'f' and d.defaclnamespace = 0 and a.grantee = 0)
    union all
    select distinct pg_get_userbyid(a.grantee)::text from pg_default_acl d, aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclobjtype = 'f' and d.defaclnamespace in (0, 'public'::regnamespace)
       and a.grantee in ('anon'::regrole, 'authenticated'::regrole)) z;
  prova := 'Função nova nasce fechada'; esperado := 'só o servidor'; resultado := coalesce('nasce aberta para ' || v, 'só o servidor'); ok := v is null; return next;

  -- 5. tabelas, visões e esquemas
  select string_agg(c.relname, ', ' order by c.relname), count(*) into v, v_n from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  prova := 'Tabela sem regra de acesso (RLS)'; esperado := 'nenhuma'; resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;

  select string_agg(tablename || ' (' || policyname || ')', ', ' order by tablename), count(*) into v, v_n from pg_policies
   where schemaname in ('public', 'storage') and roles && '{public,anon}'::name[]
     and (btrim(coalesce(qual, '')) = 'true' or btrim(coalesce(with_check, '')) = 'true');
  prova := 'Regra de acesso que libera tudo sem login'; esperado := 'nenhuma'; resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;

  -- regra "true" para quem tem login = qualquer login lê, até franqueado (papeis é só a lista dos nomes dos papéis)
  select string_agg(tablename || ' (' || policyname || ')', ', ' order by tablename), count(*) into v, v_n from pg_policies
   where schemaname in ('public', 'storage') and 'authenticated' = any(roles) and tablename <> 'papeis'
     and (btrim(coalesce(qual, '')) = 'true' or btrim(coalesce(with_check, '')) = 'true');
  prova := 'Regra de acesso que libera tudo a qualquer login'; esperado := 'nenhuma'; resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;

  select string_agg(b.id, ', ' order by b.id), count(*) into v, v_n from storage.buckets b where b.public;
  prova := 'Pasta de arquivos aberta para a internet'; esperado := 'nenhuma'; resultado := case when v_n = 0 then 'nenhuma' else v end; ok := v_n = 0; return next;

  select string_agg(c.relname, ', ' order by c.relname), count(*) into v, v_n from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and ((c.relkind = 'v' and c.relname not in ('fichas_venda', 'menus_produtos')   -- as duas filtram por fichas_pode
           and not exists (select 1 from unnest(coalesce(c.reloptions, '{}')) o where o in ('security_invoker=true', 'security_invoker=on', 'security_invoker=1')))
       or c.relkind in ('m', 'f'))
     and (has_any_column_privilege('anon', c.oid, 'select') or has_any_column_privilege('authenticated', c.oid, 'select'));
  prova := 'Visão que passa por cima das regras de acesso'; esperado := 'nenhuma'; resultado := case when v_n = 0 then 'nenhuma' else v_n || ': ' || v end; ok := v_n = 0; return next;

  select string_agg(n.nspname, ', ' order by n.nspname), count(*) into v, v_n from pg_namespace n
   where (n.nspname ~ '^op_' or n.nspname in ('privado', 'provas', 'ponto_de_volta', 'vault', 'cron', 'net'))
     and n.nspname <> 'net'   -- o net é aberto pela própria Supabase; a Operação passa por op_sql_seguro
     and (has_schema_privilege('anon', n.oid, 'usage') or has_schema_privilege('authenticated', n.oid, 'usage'));
  prova := 'Esquema interno aberto a login ou sem login'; esperado := 'nenhum'; resultado := case when v_n = 0 then 'nenhum' else v end; ok := v_n = 0; return next;

  -- 6. armadilha do armazenamento: regra que vale sem login e usa função fechada derruba os PDFs públicos
  select string_agg(distinct pol.polname || ' usa ' || p.proname, ', '), count(*) into v, v_n
    from pg_policy pol join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = pol.oid and d.refclassid = 'pg_proc'::regclass
    join pg_proc p on p.oid = d.refobjid
   where pol.polrelid = 'storage.objects'::regclass and pol.polcmd in ('r', '*')
     and (0 = any(pol.polroles) or 'anon'::regrole = any(pol.polroles)) and not has_function_privilege('anon', p.oid, 'execute');
  prova := 'Regra dos arquivos públicos usa função fechada'; esperado := 'nenhuma'; resultado := coalesce(v, 'nenhuma'); ok := v_n = 0; return next;

  -- 7. sem login e com login que só tem vínculo: entra de verdade, tenta e desfaz tudo
  begin
    perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true);
    execute 'set local role anon';
    begin
      perform 1 from storage.objects where bucket_id = 'workspace-files' limit 1; v := 'responde';
    exception when others then v := 'erro: ' || sqlerrm; end;
    v_res := v_res || jsonb_build_object('prova', 'Sem login, o armazenamento responde (PDFs dos menus)', 'esperado', 'responde', 'resultado', v, 'ok', v = 'responde');
    if p_completo then
      for v_tab in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
                    and has_any_column_privilege('anon', c.oid, 'select') order by c.relname loop
        begin
          execute format('select exists (select 1 from public.%I)', v_tab.relname) into v_achou;
          if v_achou then v_lidas := v_lidas || v_tab.relname::text; end if;
        exception when others then null; end;   -- recusou: é o que se quer
      end loop;
      v_res := v_res || jsonb_build_object('prova', 'Sem login, lê alguma tabela', 'esperado', 'nenhuma',
        'resultado', coalesce(nullif(array_to_string(v_lidas, ', '), ''), 'nenhuma'), 'ok', cardinality(v_lidas) = 0);
    end if;
    execute format('set local role %I', v_dono);

    perform set_config('request.jwt.claims', '', true);
    insert into auth.users (id, aud, role, email) values (v_u, 'authenticated', 'authenticated', 'prova-' || v_u || '@prova.invalid');
    insert into public.vinculos (user_id, papel, organizacao_id, inicio)
      values (v_u, 'franqueado', 'j-b-gaspar', (now() at time zone 'America/Fortaleza')::date - 1);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', v_u::text, true);
    -- as perguntas que abrem portas (como dono: algumas não são chamáveis por login)
    select string_agg(x, ', ') into v from (
      select 'acesso_pode_editar' x where public.acesso_pode_editar('projetos')
      union all select 'acesso_edita' where public.acesso_edita(v_u, 'projetos')
      union all select 'minhas_areas abre tudo' where public.minhas_areas() is null
      union all select 'operacao_papel' where public.operacao_papel(v_u) is not null
      union all select 'rhid_pode_ver' where public.rhid_pode_ver(v_u)
      union all select 'fichas_pode' where public.fichas_pode(v_u)) z;
    v_res := v_res || jsonb_build_object('prova', 'Franqueado passa por sócio ou por equipe', 'esperado', 'não', 'resultado', coalesce(v, 'não'), 'ok', v is null);
    execute 'set local role authenticated';
    foreach v in array array['insert into public.workspaces (name, created_by) values (''prova'', auth.uid())',
                             'insert into public.listas (nome, criado_por) values (''prova'', auth.uid())',
                             'insert into public.ideias (titulo, criado_por) values (''prova'', auth.uid())'] loop
      begin
        execute v; v_gravou := v_gravou || split_part(split_part(v, '.', 2), ' ', 1);
      exception when insufficient_privilege then null;
        when others then v_gravou := v_gravou || (split_part(split_part(v, '.', 2), ' ', 1) || ' (erro: ' || sqlerrm || ')'); end;
    end loop;
    v_res := v_res || jsonb_build_object('prova', 'Franqueado tenta criar projeto, lista e ideia', 'esperado', 'recusado',
      'resultado', coalesce('gravou: ' || nullif(array_to_string(v_gravou, ', '), ''), 'recusado'), 'ok', cardinality(v_gravou) = 0);
    select string_agg(distinct local, ', ') into v from public.escala_setores_ordem;
    v_res := v_res || jsonb_build_object('prova', 'Franqueado vê setores da escala de que casa', 'esperado', 'Cicchetti Ponta Negra',
      'resultado', coalesce(v, 'nenhuma'), 'ok', coalesce(v, 'Cicchetti Ponta Negra') = 'Cicchetti Ponta Negra');
    raise exception using errcode = 'P0E05';   -- desfaz o login de mentira e volta o papel
  exception when sqlstate 'P0E05' then null; end;
  return query select x->>'prova', x->>'esperado', x->>'resultado', (x->>'ok')::boolean from jsonb_array_elements(v_res) x;
end $$;
revoke execute on function provas.blindagem(boolean) from public, anon, authenticated;

commit;

