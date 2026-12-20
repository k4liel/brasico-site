-- Operação (hotéis e João Pessoa): o código das áreas não vê o login de quem abre a tela (20/12/2026, autorizado pelo dono).
-- O PostgREST deixa os cabeçalhos do pedido e a identidade da pessoa em variáveis da conexão, que qualquer função lê. As telas
-- das áreas rodam funções escritas por quem edita a área; agora essas variáveis ficam em branco enquanto elas rodam (quem está
-- usando continua em eu(), montado pelo servidor). E a trava do texto fecha as saídas que faltavam: funções do sistema que
-- executam SQL escrito em texto, comando SET solto no corpo, objeto temporário, comentário no meio de "net." e dois comandos
-- passados como se fossem um. Nada muda nas telas. Rode depois de operacao_telas_equipe.sql; pode rodar de novo.

-- ---------- 1. o que não pode aparecer no texto ----------
create or replace function public.op_texto_proibido(p text)
returns text language sql immutable set search_path to 'pg_catalog' as $$
  select case
    when l ~ '(^|[^a-z0-9_$])"?net"?\s*(\.|--|/\*)' then 'o schema net (fila de pedidos do Brasico) não pode ser usado'
    when l ~ 'search_path' then 'não pode mudar onde o banco procura as tabelas (search_path)'
    when l ~ 'set_config' then 'set_config não é permitido'
    when l ~ 'u&["'']' then 'texto com escape unicode (U&) não é permitido'
    when l ~ '_motor|__executar|__explicar|__chamar|__conferir' then 'o motor da Operação não pode ser alterado'
    when l ~ '\mset\s+(local\s+|session\s+)?(role|session)' then 'não pode trocar de papel'
    when l ~ '(pg_sleep|dblink|lo_import|lo_export|lo_unlink|pg_terminate_backend|pg_cancel_backend|pg_advisory|pg_read_|pg_ls_|pg_reload_conf|pg_rotate_logfile)'
      then 'essa função do sistema não é permitida'
    when l ~ '(_to_xml|\mts_stat\M|\mts_rewrite\M)' then 'função do sistema que executa SQL escrito em texto não é permitida'
    when regexp_replace(l, $q$current_setting\s*\(\s*'(op\.usuario|statement_timeout)'$q$, '', 'g') ~ '(current_setting|pg_settings|pg_show_all_settings)' then 'as variáveis da conexão não podem ser lidas; para saber quem está usando, use eu()'
    when l ~ 'pg_temp' then 'objeto temporário (pg_temp) não é permitido'
    else null end
  from (select lower(p) l) x
$$;

-- o que não pode no corpo de uma função (num texto comum, como "execute a limpeza", pode)
create or replace function public.op_corpo_proibido(p text)
returns text language sql immutable set search_path to 'pg_catalog' as $$
  select case
    when l ~ '\mexecute\M' then 'EXECUTE (SQL montado na hora) não é permitido; escreva os comandos direto (nem use a palavra execute em textos e comentários da função)'
    when l ~ '(^|;|>>|\*/|\mbegin\M|\mthen\M|\melse\M|\mloop\M|\matomic\M)(\s|--[^\n]*(\n|$))*(re)?set\s' then 'o comando SET (mudar a configuração da conexão) não é permitido'
    else null end
  from (select lower(p) l) x
$$;
revoke all on function public.op_texto_proibido(text), public.op_corpo_proibido(text) from public, anon, authenticated;

-- ---------- 2. o login fica em branco enquanto o código da área roda ----------
-- Guarda os valores, põe em branco e devolve o que guardou; com o que foi guardado, devolve ao lugar. Vale só para a transação.
create or replace function public.op_login_esconder()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v jsonb; x text;
begin
  select jsonb_object_agg(n, coalesce(current_setting(n, true), '')) into v
  from unnest(array['request.headers', 'request.cookies', 'request.jwt.claims', 'request.jwt.claim.sub', 'request.jwt.claim.role', 'request.jwt.claim.email', 'brasico.usuario']) n;
  for x in select jsonb_object_keys(v) loop perform set_config(x, '', true); end loop;
  return v;
end $$;
create or replace function public.op_login_devolver(p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare x record;
begin
  for x in select key, value from jsonb_each_text(p) loop perform set_config(x.key, x.value, true); end loop;
end $$;
revoke all on function public.op_login_esconder(), public.op_login_devolver(jsonb) from public, anon, authenticated;

-- ---------- 3. o motor ganha a conferência de "um comando só" ----------
create or replace function public.op_preparar_motor(p_hotel text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  k text := replace(p_hotel, '-', '_');
  r text := 'op_' || k;
  d text := 'op_' || k || '_dados';
  m text := 'op_' || k || '_motor';
begin
  execute format('create schema if not exists %I', m);
  execute format('revoke all on schema %I from public', m);
  -- tira o motor antigo do schema do hotel (o hotel podia trocá-lo)
  execute format('drop function if exists %I.__executar(text)', r);
  execute format('drop function if exists %I.__chamar(text, jsonb, jsonb)', r);

  execute format($f$
    create or replace function %1$I.__executar(p_sql text)
    returns jsonb language plpgsql security definer set search_path = %2$I, %3$I, pg_catalog as $b$
    declare v_r jsonb; v_n bigint; v_sql text := btrim(p_sql, E' \n\r\t;');
    begin
      if v_sql ~* '^(select|with|values|table)\M' then
        begin
          execute pg_catalog.format('select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)), ''[]''::jsonb) from (%%s) t', v_sql) into v_r;
          return pg_catalog.jsonb_build_object('linhas', v_r);
        exception when sqlstate '0A000' then null;
        end;
      end if;
      execute v_sql;
      get diagnostics v_n = row_count;
      return pg_catalog.jsonb_build_object('ok', true, 'linhas_afetadas', v_n);
    end $b$
  $f$, m, r, d);
  execute format($f$
    create or replace function %1$I.__explicar(p_sql text)
    returns text language plpgsql security definer set search_path = pg_catalog, %2$I, %3$I as $b$
    declare v_r text;
    begin
      execute 'explain (verbose, format json) ' || p_sql into v_r;
      return v_r;
    end $b$
  $f$, m, r, d);
  execute format($f$
    create or replace function %1$I.__chamar(p_funcao text, p_args jsonb, p_usuario jsonb)
    returns jsonb language plpgsql security definer set search_path = pg_catalog, %2$I, %3$I as $b$
    declare v_r jsonb;
    begin
      if p_funcao !~ '^api_[a-z0-9_]{1,60}$' then
        raise exception 'A tela só chama funções que começam com api_ (recebido: %%)', p_funcao;
      end if;
      perform set_config('op.usuario', coalesce(p_usuario, '{}'::jsonb)::text, true);
      execute format('select to_jsonb(%%I.%%I($1))', %4$L, p_funcao) into v_r using coalesce(p_args, '{}'::jsonb);
      return v_r;
    end $b$
  $f$, m, r, d, r);
  -- confere que o texto é um comando só, sem executar: abrir um cursor só analisa, e texto com dois comandos é recusado
  execute format($f$
    create or replace function %1$I.__conferir(p_sql text)
    returns void language plpgsql security definer set search_path = %2$I, %3$I, pg_catalog as $b$
    declare c refcursor;
    begin
      open c for execute p_sql;
      close c;
    exception when invalid_cursor_definition then
      if sqlerrm like '%%multi-query%%' then raise exception 'Recusado: mande um comando por vez.' using errcode = '42501'; end if;
    end $b$
  $f$, m, r, d);
  -- o dono precisa de CREATE no schema só na hora de trocar o dono; depois sai
  execute format('grant create on schema %I to %I', m, r);
  execute format('alter function %I.__executar(text) owner to %I', m, r);
  execute format('alter function %I.__explicar(text) owner to %I', m, r);
  execute format('alter function %I.__conferir(text) owner to %I', m, r);
  execute format('alter function %I.__chamar(text, jsonb, jsonb) owner to %I', m, r);
  execute format('revoke create on schema %I from %I', m, r);
  execute format('revoke all on function %I.__executar(text) from public', m);
  execute format('revoke all on function %I.__explicar(text) from public', m);
  execute format('revoke all on function %I.__conferir(text) from public, anon, authenticated', m);
  execute format('revoke all on function %I.__chamar(text, jsonb, jsonb) from public', m);
end $$;
revoke all on function public.op_preparar_motor(text) from public, anon, authenticated;
select public.op_preparar_motor(x) from unnest(array['filha-da-lua', 'sempre-vivo', 'joao-pessoa']) x;

-- ---------- 4. quem chama o motor ----------
-- Muda só os trechos necessários da versão que está no banco, e recusa se algum não estiver como esperado.
do $muda$
declare
  t record; v text;
begin
  for t in select * from (values
    ('public.operacao_chamar(text,text,jsonb)', $a$  v_r jsonb;
begin$a$, $b$  v_r jsonb; v_login jsonb; v_quem jsonb;
begin$b$),
    ('public.operacao_chamar(text,text,jsonb)', $a$  execute format('select %I.__chamar($1, $2, $3)', 'op_' || replace(p_hotel, '-', '_') || '_motor') into v_r
    using p_funcao, p_args, jsonb_build_object('id', auth.uid(),$a$, $b$  v_quem := jsonb_build_object('id', auth.uid(),$b$),
    ('public.operacao_chamar(text,text,jsonb)', $a$'root', coalesce(public.acesso_tipo(auth.uid()) = 'admin', false));
  return v_r;$a$, $b$'root', coalesce(public.acesso_tipo(auth.uid()) = 'admin', false));
  v_login := public.op_login_esconder();   -- o código da área não vê o login de quem abriu a tela
  execute format('select %I.__chamar($1, $2, $3)', 'op_' || replace(p_hotel, '-', '_') || '_motor') into v_r using p_funcao, p_args, v_quem;
  perform public.op_login_devolver(v_login);
  return v_r;$b$),
    ('public.mcp_operacao_testar(text,text,text,jsonb)', $a$ v_r jsonb;
begin
  execute format('select %I.__chamar($1, $2, $3)', 'op_' || replace(p_hotel, '-', '_') || '_motor') into v_r
    using p_funcao, p_args, jsonb_build_object($a$, $b$ v_r jsonb; v_login jsonb; v_quem jsonb;
begin
  v_quem := jsonb_build_object($b$),
    ('public.mcp_operacao_testar(text,text,text,jsonb)', $a$'root', coalesce(public.acesso_tipo(v_user) = 'admin', false));
  return v_r;$a$, $b$'root', coalesce(public.acesso_tipo(v_user) = 'admin', false));
  v_login := public.op_login_esconder();
  execute format('select %I.__chamar($1, $2, $3)', 'op_' || replace(p_hotel, '-', '_') || '_motor') into v_r using p_funcao, p_args, v_quem;
  perform public.op_login_devolver(v_login);
  return v_r;$b$),
    ('public.op_sql_seguro(text,text)', $a$ f record;
begin$a$, $b$ f record; v_login jsonb;
begin$b$),
    ('public.op_sql_seguro(text,text)', $a$    if v_kw in ('select', 'with', 'values', 'table', 'insert', 'update', 'delete', 'merge') then$a$,
     $b$    v_login := public.op_login_esconder();   -- daqui até devolver, roda código da área
    execute format('select %I.__conferir($1)', m) using v_cmd;

    if v_kw in ('select', 'with', 'values', 'table', 'insert', 'update', 'delete', 'merge') then$b$),
    ('public.op_sql_seguro(text,text)', $a$    execute format('select %I.__executar($1)', m) into v_r using v_cmd;
$a$, $b$    execute format('select %I.__executar($1)', m) into v_r using v_cmd;
    perform public.op_login_devolver(v_login);
$b$),
    ('public.op_sql_seguro(text,text)', $a$select p.proname, l.lanname, p.proconfig, p.prosrc from$a$, $b$select p.proname, l.lanname, p.proconfig, coalesce(nullif(p.prosrc, ''), pg_get_function_sqlbody(p.oid), '') prosrc from$b$),
    ('public.op_sql_seguro(text,text)', $a$where p.pronamespace = s::regnamespace loop$a$, $b$where p.pronamespace = s::regnamespace or (p.proowner = s::regrole and p.pronamespace <> m::regnamespace) loop$b$),
    ('public.op_sql_seguro(text,text)', $a$      if v_prob is null and f.lanname = 'plpgsql' and lower(f.prosrc) ~ '\mexecute\M' then
        v_prob := 'EXECUTE (SQL montado na hora) não é permitido; escreva os comandos direto';
      end if;$a$, $b$      if v_prob is null then v_prob := public.op_corpo_proibido(f.prosrc); end if;$b$)
  ) x(funcao, antes, depois) loop
    v := replace(pg_get_functiondef(t.funcao::regprocedure), E'\r\n', E'\n');
    if strpos(v, t.depois) > 0 then continue; end if;   -- já está com a mudança
    if strpos(v, t.antes) = 0 then raise exception '% não está como esperado; trecho: %', t.funcao, left(t.antes, 80); end if;
    execute replace(v, t.antes, t.depois);
  end loop;
end $muda$;

-- ---------- 5. nada do que já existe nas áreas pode bater nas regras novas ----------
do $confere$
declare v text;
begin
  select string_agg(n.nspname || '.' || p.proname || ': ' || coalesce(public.op_texto_proibido(x.src), public.op_corpo_proibido(x.src)), '; ') into v
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace, lateral (select coalesce(nullif(p.prosrc, ''), pg_get_function_sqlbody(p.oid), '') src) x
  where n.nspname in (select 'op_' || replace(h, '-', '_') from unnest(array['filha-da-lua', 'sempre-vivo', 'joao-pessoa']) h)
    and coalesce(public.op_texto_proibido(x.src), public.op_corpo_proibido(x.src)) is not null;
  if v is not null then raise exception 'Já existe função que a regra nova recusaria: %', v; end if;
end $confere$;
