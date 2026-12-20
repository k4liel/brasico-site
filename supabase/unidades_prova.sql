-- Prova automática da base das unidades (19/12/2026; tabelas em supabase/unidades.sql): quem é de uma casa não lê
-- nada de outra. Rode com: select * from provas.unidades_isolamento();   (todas as linhas têm de vir com ok = true)
-- Com (true), também passa por todas as tabelas do site e diz quais um login só com vínculo conseguiria ler. Lê as
-- tabelas inteiras: rode na cópia local do backup, nunca no banco do ar.
--
-- Cria logins de mentira dentro de uma subtransação, entra como cada um deles (papel authenticated, com as mesmas regras
-- da API) e desfaz tudo no fim: nada fica gravado. O esquema `provas` não é exposto na API.
create schema if not exists provas;
revoke all on schema provas from public, anon, authenticated;

create or replace function provas.unidades_isolamento(p_site_todo boolean default false)
returns table (prova text, esperado text, resultado text, ok boolean)
language plpgsql set search_path to 'public' as $$
declare
  v_res jsonb := '[]';
  v_quem record; v_caso record; v_tab record;
  v_texto text; v_outros bigint; v_lidas text[] := '{}'; v_erros text[] := '{}'; v_n int := 0;
  -- papel, casa, organização, começo, fim -> casas que tem de enxergar
  v_casos jsonb := jsonb_build_array(
    jsonb_build_object('nome', 'Franqueado de Ponta Negra', 'papel', 'franqueado', 'org', 'j-b-gaspar', 've', 'ponta-negra'),
    jsonb_build_object('nome', 'Franqueado de João Pessoa', 'papel', 'franqueado', 'org', 'ln-food-service', 've', 'joao-pessoa'),
    jsonb_build_object('nome', 'Gerente de Ponta Negra', 'papel', 'gerente', 'uni', 'ponta-negra', 've', 'ponta-negra'),
    jsonb_build_object('nome', 'Funcionário do Cicchetti Pipa', 'papel', 'funcionario', 'uni', 'cicchetti-pipa', 've', 'cicchetti-pipa'),
    jsonb_build_object('nome', 'Gerente do Filha da Lua', 'papel', 'gerente', 'uni', 'filha-da-lua', 've', 'filha-da-lua'),
    jsonb_build_object('nome', 'Equipe da franqueadora', 'papel', 'equipe_central', 'org', 'brasico1010', 've', 'ponta-negra,joao-pessoa'),
    jsonb_build_object('nome', 'Equipe central do grupo', 'papel', 'equipe_central', 'org', 'grupo', 've', 'cicchetti-pipa,ponta-negra,joao-pessoa,filha-da-lua,sempre-vivo'),
    jsonb_build_object('nome', 'Franqueado no último dia do contrato', 'papel', 'franqueado', 'org', 'j-b-gaspar', 'fim', 0, 've', 'ponta-negra'),
    jsonb_build_object('nome', 'Franqueado com contrato encerrado', 'papel', 'franqueado', 'org', 'j-b-gaspar', 'fim', -1, 've', ''),
    jsonb_build_object('nome', 'Franqueado que só começa amanhã', 'papel', 'franqueado', 'org', 'j-b-gaspar', 'ini', 1, 've', ''),
    jsonb_build_object('nome', 'Login sem vínculo nenhum', 've', ''));
begin
  begin
    for v_quem in select c.value c, gen_random_uuid() id, c.ordinality n from jsonb_array_elements(v_casos) with ordinality c loop
      perform set_config('request.jwt.claims', '', true);   -- volta a ser o SQL: a trava só deixa administrador cadastrar vínculo
      perform set_config('request.jwt.claim.sub', '', true);
      insert into auth.users (id, aud, role, email) values (v_quem.id, 'authenticated', 'authenticated', 'prova-' || v_quem.id || '@prova.invalid');
      if v_quem.c ? 'papel' then
        insert into vinculos (user_id, papel, unidade_id, organizacao_id, inicio, fim)
        values (v_quem.id, v_quem.c->>'papel', v_quem.c->>'uni', v_quem.c->>'org',
                (now() at time zone 'America/Fortaleza')::date + coalesce((v_quem.c->>'ini')::int, -30),
                (now() at time zone 'America/Fortaleza')::date + (v_quem.c->>'fim')::int);
      end if;
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_quem.id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_quem.id::text, true);
      execute 'set local role authenticated';

      select coalesce(string_agg(id, ',' order by ordem), '') into v_texto from unidades;
      -- linhas de qualquer tabela nova que sejam de uma casa que não é a dele
      select (select count(*) from unidade_empresas where unidade_id <> all(string_to_array(v_quem.c->>'ve', ',')))
           + (select count(*) from unidade_ids_externos where unidade_id <> all(string_to_array(v_quem.c->>'ve', ',')))
           + (select count(*) from vinculos where user_id <> v_quem.id)
           + (select count(*) from unidades_historico)
           + (select count(*) from organizacao_empresas oe where not exists (select 1 from unidade_empresas ue where ue.cnpj = oe.cnpj))
           + (select count(*) from organizacoes o where not exists (select 1 from unidades u where o.id in (u.organizacao_id, u.franqueadora_id))) into v_outros;
      v_res := v_res || jsonb_build_object('prova', v_quem.c->>'nome', 'esperado', coalesce(nullif(v_quem.c->>'ve', ''), 'nenhuma casa'),
        'resultado', coalesce(nullif(v_texto, ''), 'nenhuma casa') || case when v_outros > 0 then ' + ' || v_outros || ' linhas de outros' else '' end,
        'ok', v_texto = v_quem.c->>'ve' and v_outros = 0);

      if v_quem.n = 1 then
        -- as portas: não vê a equipe, não grava, não vê a outra casa pela função
        begin
          perform 1 from unidade_equipe('ponta-negra'); v_texto := 'viu';
        exception when insufficient_privilege then v_texto := 'recusado'; end;
        v_res := v_res || jsonb_build_object('prova', 'Franqueado pede a lista da equipe', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
        begin
          insert into vinculos (user_id, papel, unidade_id) values (v_quem.id, 'gerente', 'joao-pessoa'); v_texto := 'gravou';
        exception when insufficient_privilege then v_texto := 'recusado'; end;
        v_res := v_res || jsonb_build_object('prova', 'Franqueado tenta se dar acesso a outra casa', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
        begin
          update unidades set nome = 'x' where id = 'ponta-negra'; v_texto := 'mudou';
        exception when insufficient_privilege then v_texto := 'recusado'; end;
        v_res := v_res || jsonb_build_object('prova', 'Franqueado tenta mudar a própria casa', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
        begin
          perform observacao from unidades; v_texto := 'leu';
        exception when insufficient_privilege then v_texto := 'recusado'; end;
        v_res := v_res || jsonb_build_object('prova', 'Franqueado tenta ler as anotações internas', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
        v_texto := unidade_pode_ver('ponta-negra')::text || '/' || unidade_pode_ver('joao-pessoa')::text;
        v_res := v_res || jsonb_build_object('prova', 'Pode ver Ponta Negra / João Pessoa', 'esperado', 'true/false', 'resultado', v_texto, 'ok', v_texto = 'true/false');

        if p_site_todo then
          -- o resto do site: um login que só tem vínculo não pode ler tabela nenhuma
          for v_tab in
            select c.relname from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('authenticated', c.oid, 'select')
              and c.relname not in ('unidades', 'unidade_empresas', 'unidade_ids_externos', 'organizacoes', 'organizacao_empresas', 'papeis', 'vinculos',
                                  'profiles', 'escala_feriados', 'feriados', 'escala_local_municipio')   -- o próprio perfil e o calendário de feriados são para todos
          loop
            v_n := v_n + 1;
            begin
              execute format('select count(*) from (select 1 from public.%I limit 1) z', v_tab.relname) into v_outros;
              if v_outros > 0 then v_lidas := v_lidas || v_tab.relname::text; end if;
            exception when insufficient_privilege then null;
              when others then v_erros := v_erros || (v_tab.relname || ': ' || left(sqlerrm, 60)); end;
          end loop;
          v_res := v_res || jsonb_build_object('prova', 'Franqueado abre as outras ' || v_n || ' tabelas do site', 'esperado', 'nada',
            'resultado', coalesce(nullif(array_to_string(v_lidas, ', '), ''), 'nada') || case when v_erros <> '{}' then ' | sem resposta: ' || array_to_string(v_erros, '; ') else '' end,
            'ok', v_lidas = '{}' and v_erros = '{}');
        end if;
      end if;
      execute 'reset role';
    end loop;

    -- um código trocado no cadastro: franqueado ligado à franqueadora, ao grupo ou a uma casa do grupo
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    for v_caso in select * from (values ('brasico1010', null), ('grupo', null), (null, 'cicchetti-pipa')) t(org, uni) loop
      begin
        insert into vinculos (user_id, papel, organizacao_id, unidade_id) values (v_quem.id, 'franqueado', v_caso.org, v_caso.uni); v_texto := 'gravou';
      exception when check_violation then v_texto := 'recusado'; end;
      v_res := v_res || jsonb_build_object('prova', 'Franqueado ligado por engano a ' || coalesce(v_caso.org, v_caso.uni), 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
    end loop;

    -- visitante sem login
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    begin
      perform id from unidades; v_texto := 'leu';
    exception when insufficient_privilege then v_texto := 'recusado'; end;
    v_res := v_res || jsonb_build_object('prova', 'Visitante sem login', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');
    execute 'reset role';

    -- cada administrador de hoje vê todas
    for v_caso in select a.user_id, row_number() over () n from acessos a where a.tipo = 'admin' loop
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_caso.user_id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_caso.user_id::text, true);
      execute 'set local role authenticated';
      select count(*)::text into v_texto from unidades;
      execute 'reset role';
      v_res := v_res || jsonb_build_object('prova', 'Administrador ' || v_caso.n, 'esperado', (select count(*) from unidades) || ' casas',
        'resultado', v_texto || ' casas', 'ok', v_texto = (select count(*)::text from unidades));
    end loop;
    raise exception using errcode = 'PV001', message = 'desfazer';
  exception when sqlstate 'PV001' then null;   -- apaga os logins de mentira; os resultados ficam nas variáveis
  end;

  -- os códigos: nenhum vale para duas casas no mesmo dia
  select coalesce(string_agg(distinct a.sistema || ' ' || a.codigo, ', '), 'nenhum') into v_texto
  from unidade_ids_externos a join unidade_ids_externos b on b.sistema = a.sistema and b.codigo = a.codigo and b.id > a.id
   and daterange(a.desde, a.ate, '[]') && daterange(b.desde, b.ate, '[]');
  v_res := v_res || jsonb_build_object('prova', 'Código que vale para duas casas no mesmo dia', 'esperado', 'nenhum', 'resultado', v_texto, 'ok', v_texto = 'nenhum');

  -- nenhuma casa em uso ficou sem cadastro em algum sistema (os lugares da Genesis e o Filho do Vento ficam de fora de propósito)
  select coalesce(string_agg(x.s || ' ' || x.c, ', '), 'nenhum') into v_texto from (
    select 'totvs' s, id c from totvs_unidades
    union select 'pms', id from pms_hoteis where ativa
    union select 'pms_propriedade', property_id::text from pms_hoteis where ativa
    union select 'totvs_loja', loja::text from totvs_unidades where loja is not null and ativa
    union select 'escala_local', local from escala_grupos where arquivado_em is null and local not in ('Fazenda', 'Hello Barra', 'Hello Pipa')
    union select 'rh_unidade', unidade from esocial_trabalhadores where ativo and unidade <> 'Genesis'
    union select 'compras', unidade from operacao_pessoas where unidade is not null
    union select 'avaliacoes', casa from avaliacoes_fontes
    union select 'menus', chave from cardapios_casas
    union select 'indice_precos', casa from indice_casas where casa not like 'Genesis%'
    union select 'cicchetti_management', unidade from precos_coleta
    union select 'camara_fria', destino from estoque_movimentos where destino is not null and destino <> 'Filho do Vento'
  ) x where unidade_de(x.s, x.c) is null;
  v_res := v_res || jsonb_build_object('prova', 'Nome em uso nos sistemas sem casa no cadastro', 'esperado', 'nenhum', 'resultado', v_texto, 'ok', v_texto = 'nenhum');

  return query select r->>'prova', r->>'esperado', r->>'resultado', (r->>'ok')::boolean from jsonb_array_elements(v_res) r;
end $$;

revoke all on function provas.unidades_isolamento(boolean) from public, anon, authenticated, service_role;
