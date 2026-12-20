-- Prova da ficha das casas (19/12/2026; funções em supabase/unidades_ficha.sql): cada papel recebe só os blocos dele, ninguém
-- de fora vê outra casa, só administrador grava, e cada pendência aponta para uma linha da ficha, no grupo certo, com a
-- contagem da lista igual. Rode com: select * from provas.fichas_isolamento();
-- Todas as linhas têm de vir com ok = true. Rode depois de mexer na ficha, nos vínculos ou nas regras de acesso.
-- Com (true), também muda de propósito a tabela de licenças da página da unidade, para ver se a ficha aguenta: isso trava
-- aquela tabela por um instante, então só na cópia local do backup (a restauração perde o dono do motor da área: antes,
-- devolva op_joao_pessoa, as tabelas dele e as funções de op_joao_pessoa_motor ao papel op_joao_pessoa, como em produção).
--
-- Como em provas.unidades_isolamento: cria logins de mentira numa subtransação, entra como cada um (papel authenticated, com
-- as regras da API) e desfaz tudo no fim. O que cada papel deve receber está escrito aqui, e não é lido da própria ficha.
create schema if not exists provas;
revoke all on schema provas from public, anon, authenticated;

-- O que está errado nas pendências de uma ficha já montada (vazio = certo). As esperadas são refeitas aqui, linha por linha,
-- a partir dos outros blocos: cada chave tem de existir uma vez só, com o grupo certo, sem faltar nem sobrar. O alerta que
-- repete outra pendência não conta, mas a outra tem de estar lá (a regra é provada à parte, com alertas de mentira).
create or replace function provas.fichas_pendencias(f jsonb)
returns text[] language sql stable set search_path to 'public' as $$
  with h as (select ((f->>'gerada_em')::timestamptz at time zone 'America/Fortaleza')::date dia), e as (
    select e from jsonb_array_elements(coalesce(f->'empresas', '[]')) e
  ), i as (
    select e, e->>'raiz' raiz, e->'federal' fed from jsonb_array_elements(coalesce(f#>'{fiscal,empresas}', '[]')) e
  ), prazo (chave, situacao, validade, renovar) as (
    select 'licenca:' || (l->>'id'), l->>'situacao', (l->>'validade')::date, (l->>'renovar_ate')::date from jsonb_array_elements(coalesce(f#>'{licencas,lista}', '[]')) l
    union all select case when (l->>'automatica')::boolean then 'certidao:federal:' || (l->>'raiz') else 'certidao:' || (l->>'id') end, l->>'situacao', (l->>'validade')::date, (l->>'renovar_ate')::date from jsonb_array_elements(coalesce(f#>'{fiscal,certidoes}', '[]')) l
    union all select 'certificado:' || (e->>'cnpj'), 'em_vigor', (e#>>'{certificado,validade}')::date, null from e where e#>>'{certificado,validade}' is not null
    union all (select 'convencao:' || (c->>'registro'), 'em_vigor', (c->>'fim')::date, null from jsonb_array_elements(coalesce(f#>'{convencao,lista}', '[]')) c where c->>'situacao' = 'confirmado' order by (c->>'fim')::date desc limit 1)
  ), certas (chave, grupo) as (
    select chave, g from prazo, h, lateral (select case when situacao = 'dispensado' then null when situacao in ('negado', 'vencido') or validade < dia then 'acao' when least(validade, renovar) <= dia + case when chave ~ '^certidao:\d' then 15 else 60 end then 'vence'
                                                        when situacao in ('em_andamento', 'a_confirmar') then 'falta' end g) x where g is not null
    union all select 'dado:' || (d->>'campo'), 'falta' from jsonb_array_elements(coalesce(f->'dados', '[]')) d where f ? 'pendencias' and d->>'situacao' <> 'ok' and d->>'campo' <> 'anotacoes_internas'
    union all select 'convencao', 'falta' where f#>>'{convencao,situacao}' <> 'confirmado'
    union all select 'cadastro:' || (e->>'cnpj'), 'falta' from e where e->>'cadastro' is null
    union all select 'certificado:' || (e->>'cnpj'), 'falta' from e where e->>'certificado' is null
    union all select 'papel:' || (e->>'cnpj') || ':' || (q->>'papel'), 'falta' from e, jsonb_array_elements(e->'papeis') q where (q->>'a_confirmar')::boolean
    union all select 'federal:' || raiz, case when (fed->>'lida')::boolean then 'acao' else 'falta' end from i where (fed->>'lida')::boolean is not true or (fed->>'vencido')::numeric > 0
    union all select 'parcelamento:' || raiz, 'acao' from i where (fed#>>'{parcelamentos,parcelas_atrasadas}')::int > 0
    union all select 'divida_ativa:' || raiz, 'acao' from i where (fed#>>'{divida_ativa,inscricoes}')::int > 0
    union all select 'divida:' || (d->>'cnpj') || ':' || (d->>'orgao'), 'acao' from i, jsonb_array_elements(e->'dividas') d where (d->>'da_casa')::boolean and ((d->>'vencido')::numeric > 0 or (d->>'parcela_atrasada')::numeric > 0)
    union all select coalesce(r, 'alerta:' || raiz || ':' || (o - 1)), case when r is not null or a->>'nivel' = 'erro' then 'acao' else 'falta' end from i, h, jsonb_array_elements(coalesce(e->'alertas', '[]')) with ordinality z(a, o),
      lateral (select case when c not like 'divida:%' or exists (select 1 from jsonb_array_elements(e->'dividas') d where c = 'divida:' || (d->>'cnpj') || ':' || (d->>'orgao') and (d->>'vencido')::numeric + (d->>'parcela_atrasada')::numeric > 0) then c end r
               from unidade_ficha_alerta_coberto(a, e, f#>'{fiscal,certidoes}', jsonb_array_length(f#>'{fiscal,empresas}'), dia) c) y
    union all select 'equipe:registro', 'falta' where (f#>>'{equipe,sem_registro}')::int > 0 or ((f#>>'{equipe,registro_lido}')::boolean is false and (f#>>'{equipe,total}')::int > 0)
    union all select 'site:' || lower(x), 'falta' from jsonb_array_elements_text(coalesce(f#>'{avaliacoes,falta}', '[]')) x
    union all select 'licencas:aviso', 'falta' where f#>>'{licencas,aviso}' is not null
    union all select 'vendas:parado', 'acao' where (f#>>'{vendas,restaurante,ultimo_dia,dias_atras}')::int > 3
    union all select 'sistema:' || (x->>'sistema'), 'acao' from jsonb_array_elements(coalesce(f->'sistemas', '[]')) x where x->>'situacao' = 'parado'
    union all select 'rescindido:' || (e->>'raiz') || ':' || x, 'acao' from jsonb_array_elements(coalesce(f#>'{fiscal,empresas}', '[]')) e, jsonb_array_elements_text(coalesce(e#>'{federal,rescindidos}', '[]')) x
    union all select 'mensagem:' || (e->>'raiz') || ':' || (m->>'id'), case when m->>'assunto' ~* '(intima|exclu|rescis|perder|cadin|malha)' then 'acao' else 'falta' end from jsonb_array_elements(coalesce(f#>'{fiscal,empresas}', '[]')) e, jsonb_array_elements(coalesce(e#>'{federal,mensagens}', '[]')) m
  ), tem as (select p->>'chave' chave, p->>'grupo' grupo, p from jsonb_array_elements(coalesce(f->'pendencias', '[]')) p)
  select coalesce(array_agg(x), '{}') from (
    select 'chave repetida: ' || coalesce(chave, 'vazia') x from tem group by chave having count(*) > 1
    union all select 'falta ou está em outro grupo: ' || chave || ' (' || grupo || ')' from (select chave, grupo from certas except select chave, grupo from tem) a
    union all select 'sobra ou está em outro grupo: ' || coalesce(chave, 'vazia') || ' (' || coalesce(grupo, 'vazio') || ')' from (select chave, grupo from tem except select chave, grupo from certas) b
    union all select 'incompleta: ' || chave from tem where p->>'titulo' is null or p->>'gravidade' is null or jsonb_typeof(p->'empresa_toda') <> 'boolean' or p->>'quem_resolve' is null and p->>'bloco' <> 'licencas'
    union all select 'as partes não somam o título: ' || chave from tem where chave like 'divida:%' and p->>'detalhe' like 'São R$ %' and substring(replace(p->>'titulo', '.', '') from 'R\$ ([0-9]+)')::numeric
      is distinct from (select sum(replace(m[1], '.', '')::numeric) from regexp_matches(split_part(p->>'detalhe', 'Lido em', 1), 'R\$ ([0-9.]*[0-9])', 'g') m)
    union all select 'do fiscal, sem receber o fiscal: ' || chave from tem where p->>'bloco' = 'fiscal' and not f ? 'fiscal'
  ) z
$$;

create or replace function provas.fichas_isolamento(p_ensaio boolean default false)
returns table (prova text, esperado text, resultado text, ok boolean)
language plpgsql set search_path to 'public' as $$
declare
  v_res jsonb := '[]'; v_q record; v_v jsonb; v_casa text; f jsonb; v_fichas jsonb; v_lista jsonb; v_texto text; v_ruim text[]; v_n int; v_admin uuid; v_id bigint; v_nomes text; v_papel text; v_todas jsonb; v_dia date := (unidade_ficha_agora() at time zone 'America/Fortaleza')::date;
  v_casas text[] := array(select id from unidades order by ordem);
  -- o que cada papel recebe
  c_tudo constant text := 'avaliacoes, cadastro, convencao, dados, empresas, equipe, feriados, fiscal, licencas, menus, pendencias, sistemas, vendas';
  c_blocos constant jsonb := jsonb_build_object('equipe_central', c_tudo, 'franqueado', c_tudo,
    'gerente', 'avaliacoes, cadastro, convencao, dados, equipe, feriados, licencas, menus, pendencias, vendas', 'funcionario', 'cadastro, dados, feriados, menus');
  -- os campos digitados que cada papel pode receber
  c_campos constant jsonb := jsonb_build_object(
    'franqueado', '["endereco_operacao","horario_funcionamento","como_funciona","inscricao_estadual","inscricao_municipal","regime_tributario","contador","socios","contrato_franquia","licencas_resumo","certidoes_resumo","fnrh_digital","whatsapp_grupos"]'::jsonb,
    'gerente', '["endereco_operacao","horario_funcionamento","como_funciona","licencas_resumo","fnrh_digital","whatsapp_grupos"]'::jsonb,
    'funcionario', '["horario_funcionamento"]'::jsonb);
  c_casos constant jsonb := '[
    {"nome": "Franqueado de Ponta Negra", "vinculos": [{"papel": "franqueado", "org": "j-b-gaspar"}], "ve": {"ponta-negra": "franqueado"}},
    {"nome": "Franqueado de João Pessoa", "vinculos": [{"papel": "franqueado", "org": "ln-food-service"}], "ve": {"joao-pessoa": "franqueado"}},
    {"nome": "Gerente de Ponta Negra", "vinculos": [{"papel": "gerente", "uni": "ponta-negra"}], "ve": {"ponta-negra": "gerente"}},
    {"nome": "Gerente de João Pessoa", "vinculos": [{"papel": "gerente", "uni": "joao-pessoa"}], "ve": {"joao-pessoa": "gerente"}},
    {"nome": "Gerente do Filha da Lua", "vinculos": [{"papel": "gerente", "uni": "filha-da-lua"}], "ve": {"filha-da-lua": "gerente"}},
    {"nome": "Funcionário do Cicchetti Pipa", "vinculos": [{"papel": "funcionario", "uni": "cicchetti-pipa"}], "ve": {"cicchetti-pipa": "funcionario"}},
    {"nome": "Gerente de uma casa e funcionário de outra", "vinculos": [{"papel": "gerente", "uni": "ponta-negra"}, {"papel": "funcionario", "uni": "cicchetti-pipa"}], "ve": {"ponta-negra": "gerente", "cicchetti-pipa": "funcionario"}},
    {"nome": "Equipe da franqueadora", "vinculos": [{"papel": "equipe_central", "org": "brasico1010"}], "ve": {"ponta-negra": "equipe_central", "joao-pessoa": "equipe_central"}},
    {"nome": "Equipe central do grupo", "vinculos": [{"papel": "equipe_central", "org": "grupo"}], "ve": {"cicchetti-pipa": "equipe_central", "ponta-negra": "equipe_central", "joao-pessoa": "equipe_central", "filha-da-lua": "equipe_central", "sempre-vivo": "equipe_central"}},
    {"nome": "Equipe central ligada a um franqueado", "vinculos": [{"papel": "equipe_central", "org": "j-b-gaspar"}], "ve": {"ponta-negra": "franqueado"}},
    {"nome": "Franqueado com contrato encerrado", "vinculos": [{"papel": "franqueado", "org": "j-b-gaspar", "fim": -1}], "ve": {}},
    {"nome": "Login sem vínculo nenhum", "vinculos": [], "ve": {}}]';
begin
  select a.user_id into v_admin from acessos a where a.tipo = 'admin' order by a.user_id limit 1;
  -- o primeiro nome de quem é da equipe central: não pode aparecer para os de fora (a lista vem do banco, não daqui)
  select string_agg(distinct regexp_replace(split_part(btrim(p.display_name), ' ', 1), '\W', '', 'g'), '|') into v_nomes from acessos a join profiles p on p.id = a.user_id where btrim(p.display_name) <> '';
  begin
    for v_q in select c.value c, gen_random_uuid() id, c.ordinality n, c.value->'ve' ve from jsonb_array_elements(c_casos) with ordinality c loop
      perform set_config('request.jwt.claims', '', true);   -- volta a ser o SQL: a trava só deixa administrador cadastrar vínculo
      perform set_config('request.jwt.claim.sub', '', true);
      insert into auth.users (id, aud, role, email) values (v_q.id, 'authenticated', 'authenticated', 'prova-' || v_q.id || '@prova.invalid');
      for v_v in select * from jsonb_array_elements(v_q.c->'vinculos') loop
        insert into vinculos (user_id, papel, unidade_id, organizacao_id, inicio, fim)
        values (v_q.id, v_v->>'papel', v_v->>'uni', v_v->>'org', (now() at time zone 'America/Fortaleza')::date - 30, (now() at time zone 'America/Fortaleza')::date + (v_v->>'fim')::int);
      end loop;

      -- entra como a pessoa e pede a ficha de todas as casas
      perform set_config('request.jwt.claims', jsonb_build_object('sub', v_q.id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', v_q.id::text, true);
      execute 'set local role authenticated';
      v_fichas := '{}';
      foreach v_casa in array v_casas loop
        begin v_fichas := v_fichas || jsonb_build_object(v_casa, unidade_ficha(v_casa));
        exception when insufficient_privilege then null; end;
      end loop;
      v_lista := unidades_fichas_lista();
      v_ruim := '{}';
      if v_q.n = 1 or v_q.c->>'nome' = 'Equipe central do grupo' then   -- nem o dono da franquia nem a equipe central gravam
        begin perform unidade_dado_salvar('ponta-negra', 'horario_funcionamento', 'x'); v_ruim := v_ruim || 'mudou um dado'::text; exception when insufficient_privilege then null; end;
        begin perform unidade_licenca_salvar('ponta-negra', '{"nome": "x"}'); v_ruim := v_ruim || 'criou uma licença'::text; exception when insufficient_privilege then null; end;
        foreach v_texto in array array['unidade_campos', 'unidade_dados', 'unidade_licencas', 'convencoes_coletivas'] loop
          begin execute format('select 1 from public.%I limit 1', v_texto); v_ruim := v_ruim || ('leu ' || v_texto); exception when insufficient_privilege then null; end;
          begin execute format('update public.%I set fonte = null', v_texto); v_ruim := v_ruim || ('mudou ' || v_texto); exception when insufficient_privilege or undefined_column then null; end;
        end loop;
        begin perform unidade_ficha_montar('ponta-negra', 'administrador', array['ponta-negra'], array['fiscal']); v_ruim := v_ruim || 'chamou a função de dentro'::text; exception when insufficient_privilege then null; end;
        execute 'reset role';
        v_res := v_res || jsonb_build_object('prova', (v_q.c->>'nome') || ' tenta gravar e ler as tabelas direto', 'esperado', 'recusado',
          'resultado', coalesce(nullif(array_to_string(v_ruim, ', '), ''), 'recusado'), 'ok', v_ruim = '{}');
      end if;
      execute 'reset role';

      -- 1. só as casas dele, na ficha e na lista
      select coalesce(string_agg(k, ', ' order by array_position(v_casas, k)), 'nenhuma casa') into v_texto from jsonb_object_keys(v_fichas) k;
      select v_texto || case when coalesce(string_agg(l->>'id', ', ' order by o), 'nenhuma casa') <> v_texto then ' (na lista: ' || coalesce(string_agg(l->>'id', ', ' order by o), 'nenhuma casa') || ')' else '' end
        into v_texto from jsonb_array_elements(v_lista) with ordinality z(l, o);
      v_res := v_res || (select jsonb_build_object('prova', (v_q.c->>'nome') || ': casas que abrem', 'esperado', e, 'resultado', v_texto, 'ok', v_texto = e)
                         from (select coalesce(string_agg(k, ', ' order by array_position(v_casas, k)), 'nenhuma casa') e from jsonb_object_keys(v_q.ve) k) x);

      -- 2. em cada casa, exatamente os blocos do papel, e nenhum que falhou
      v_ruim := '{}';
      for v_casa, f in select key, value from jsonb_each(v_fichas) loop
        select string_agg(k, ', ' order by k) into v_texto from jsonb_object_keys(f) k where k not in ('unidade', 'papel', 'gerada_em', 'blocos', 'avisos');
        if v_texto is distinct from c_blocos->>(v_q.ve->>v_casa) then v_ruim := v_ruim || (v_casa || ' recebeu ' || coalesce(v_texto, 'nada')); end if;
        if (select string_agg(b, ', ' order by b) from jsonb_array_elements_text(f->'blocos') b) is distinct from v_texto then v_ruim := v_ruim || (v_casa || ': a chave blocos não confere'); end if;
        if f->>'papel' is distinct from v_q.ve->>v_casa then v_ruim := v_ruim || (v_casa || ' como ' || coalesce(f->>'papel', '?')); end if;
        if f->'avisos' <> '[]' then v_ruim := v_ruim || (v_casa || ' com aviso: ' || (f->'avisos')::text); end if;
      end loop;
      if v_q.ve <> '{}' then
        v_res := v_res || jsonb_build_object('prova', (v_q.c->>'nome') || ': blocos que recebe', 'esperado', (select string_agg(distinct n || ' blocos', ' e ') from (select cardinality(string_to_array(c_blocos->>value, ', ')) n from jsonb_each_text(v_q.ve)) x),
          'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), (select string_agg(distinct jsonb_array_length(value->'blocos') || ' blocos', ' e ') from jsonb_each(v_fichas))), 'ok', v_ruim = '{}');

        -- 3. o que não pode aparecer, em lugar nenhum da resposta
        v_ruim := '{}';
        for v_casa, f in select key, value from jsonb_each(v_fichas) loop
          v_texto := f::text || (select string_agg(l::text, '') from jsonb_array_elements(v_lista) l where l->>'id' = v_casa);
          select v_ruim || coalesce(array_agg(v_casa || ': nome de outra casa, ' || u.nome), '{}') into v_ruim from unidades u
            where not (v_q.ve ? u.id) and (strpos(v_texto, '"' || u.id || '"') > 0 or strpos(v_texto, '"' || u.nome || '"') > 0);
          select v_ruim || coalesce(array_agg(v_casa || ': CNPJ de empresa de outra casa'), '{}') into v_ruim from organizacao_empresas oe
            where strpos(v_texto, oe.cnpj) > 0 and not exists (select 1 from unidade_empresas ue where v_q.ve ? ue.unidade_id and left(ue.cnpj, 8) = left(oe.cnpj, 8));
          if v_texto ~ '\m\d{3}\.\d{3}\.\d{3}-\d{2}\M' or exists (select 1 from regexp_matches(v_texto, '\m\d{11}\M', 'g') m join esocial_trabalhadores t on t.cpf = m[1]) then v_ruim := v_ruim || (v_casa || ': CPF'); end if;
          if v_texto ~* 'esocial_cert|cert_\d|segredo|senha|service_role' then v_ruim := v_ruim || (v_casa || ': caminho ou segredo do certificado'); end if;
          if v_q.ve->>v_casa <> 'equipe_central' then
            select v_ruim || coalesce(array_agg(v_casa || ': chave ' || k), '{}') into v_ruim from unnest(array['alertas', 'interno', 'observacao', 'anotacao', 'aviso_detalhe', 'detalhe_erro']) k
              where jsonb_path_exists(f, ('$.**.' || k)::jsonpath);
            select v_ruim || coalesce(array_agg(v_casa || ': campo ' || (d->>'campo')), '{}') into v_ruim from jsonb_array_elements(f->'dados') d
              where not (c_campos->(v_q.ve->>v_casa) ? (d->>'campo')) or exists (select 1 from unidade_dados i where i.unidade_id = v_casa and i.campo = d->>'campo' and i.interno);
            select v_ruim || coalesce(array_agg(v_casa || ': texto interno de ' || i.campo), '{}') into v_ruim from unidade_dados i
              where i.interno and i.valor is not null and strpos(v_texto, btrim(to_jsonb(i.valor)::text, '"')) > 0;
            select v_ruim || coalesce(array_agg(v_casa || ': alerta fiscal interno'), '{}') into v_ruim from fiscal_alertas a
              where a.arquivado_em is null and strpos(v_texto, btrim(to_jsonb(a.titulo)::text, '"')) > 0;
            if jsonb_path_exists(f, '$.dados[*].fonte ? (@ != null)') or jsonb_path_exists(f, '$.licencas.lista[*].fonte ? (@ != null)') or jsonb_path_exists(f, '$.convencao.lista[*].fonte ? (@ != null)') or f#>>'{cadastro,endereco,fonte}' is not null and f#>>'{cadastro,endereco,situacao}' <> 'ok' then v_ruim := v_ruim || (v_casa || ': a fonte do que foi digitado'); end if;
            select v_ruim || coalesce(array_agg(distinct v_casa || ': a palavra ' || m[1]), '{}') into v_ruim
              from regexp_matches((f - 'equipe')::text, '\m(dono|acervo|Brasico77|LAIF|' || v_nomes || ')\M', 'gi') m;
          end if;
          if v_q.ve->>v_casa in ('gerente', 'funcionario') and exists (select 1 from organizacao_empresas oe where strpos(v_texto, oe.cnpj) > 0) then v_ruim := v_ruim || (v_casa || ': CNPJ'); end if;
          if (f->'equipe' ? 'pessoas') is distinct from (case when v_q.ve->>v_casa = 'funcionario' then null else v_q.ve->>v_casa in ('gerente', 'equipe_central') end) then v_ruim := v_ruim || (v_casa || ': nomes da equipe'); end if;
        end loop;
        v_res := v_res || jsonb_build_object('prova', (v_q.c->>'nome') || ': o que não pode ver', 'esperado', 'nada vazou', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'nada vazou'), 'ok', v_ruim = '{}');
      end if;

      -- 4. cada pendência na sua linha e no seu grupo, e a lista contando as mesmas
      if exists (select 1 from jsonb_each(v_fichas) where value ? 'pendencias') then
        select coalesce(array_agg(k.key || ': ' || x), '{}') into v_ruim from jsonb_each(v_fichas) k, unnest(provas.fichas_pendencias(k.value)) x;
        select v_ruim || coalesce(array_agg((l->>'id') || ': a lista conta ' || (l->>'contagem')), '{}') into v_ruim from jsonb_array_elements(v_lista) l
          where l->'contagem' is distinct from (select case when v_fichas->(l->>'id') ? 'pendencias' then jsonb_build_object('acao', count(*) filter (where p->>'grupo' = 'acao'), 'vence', count(*) filter (where p->>'grupo' = 'vence'),
                  'falta', count(*) filter (where p->>'grupo' = 'falta')) end from jsonb_array_elements(coalesce(v_fichas->(l->>'id')->'pendencias', '[]')) p);
        v_res := v_res || jsonb_build_object('prova', (v_q.c->>'nome') || ': pendências', 'esperado', 'cada uma na sua linha, e a lista igual', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'cada uma na sua linha, e a lista igual'), 'ok', v_ruim = '{}');
      end if;

      -- 5. o papel na ficha e a regra geral de acesso dizem a mesma coisa
      select count(*) into v_n from unidades u where (unidade_papel_de(v_q.id, u.id) is not null) <> (u.id = any(unidades_do(v_q.id)));
      if v_n > 0 then v_res := v_res || jsonb_build_object('prova', (v_q.c->>'nome') || ': papel × casas que enxerga', 'esperado', 'iguais', 'resultado', v_n || ' casas diferentes', 'ok', false); end if;
    end loop;

    -- os vínculos de verdade também
    select count(*) into v_n from (select distinct user_id from vinculos union select user_id from acessos) p cross join unidades u
      where (unidade_papel_de(p.user_id, u.id) is not null) <> (u.id = any(unidades_do(p.user_id)));
    v_res := v_res || jsonb_build_object('prova', 'Papel na ficha × casas que cada login de hoje enxerga', 'esperado', 'iguais', 'resultado', case when v_n = 0 then 'iguais' else v_n || ' diferentes' end, 'ok', v_n = 0);

    -- todas as casas abertas vistas por cada papel de fora, mesmo onde hoje não há ninguém nele: é nas casas do grupo que
    -- existem dívidas e alertas de verdade
    v_ruim := '{}'; v_n := 0;
    foreach v_papel in array array['franqueado', 'gerente', 'funcionario'] loop
      foreach v_casa in array v_casas loop
        f := unidade_ficha_montar(v_casa, v_papel, array[v_casa], unidade_ficha_blocos(v_papel));
        v_texto := v_casa || ' como ' || v_papel || ': ';
        if f ? 'pendencias' then select v_ruim || coalesce(array_agg(v_texto || x), '{}') into v_ruim from unnest(provas.fichas_pendencias(f)) x; end if;
        select v_ruim || coalesce(array_agg(v_texto || 'vê ' || (p->>'chave')), '{}') into v_ruim from jsonb_array_elements(coalesce(f->'pendencias', '[]')) p
          where p->>'chave' ~ '^(alerta|mensagem):' or (v_papel <> 'franqueado' and (p->>'bloco' in ('fiscal', 'empresas', 'sistemas') or p->>'chave' ~ '^(federal|parcelamento|divida|divida_ativa|certidao|certificado|cadastro|papel|sistema):'));
        if v_papel = 'franqueado' then v_n := v_n + (select count(*) from jsonb_array_elements(coalesce(f->'pendencias', '[]')) p where p->>'bloco' = 'fiscal' and p->>'grupo' = 'acao'); end if;
        select v_ruim || coalesce(array_agg(distinct v_texto || 'a palavra ' || m[1]), '{}') into v_ruim
          from regexp_matches((case when jsonb_typeof(f->'dados') = 'array' then jsonb_set(f, '{dados}', (select coalesce(jsonb_agg(d), '[]') from jsonb_array_elements(f->'dados') d where d->>'campo' <> 'socios')) else f end - 'equipe')::text,
                              '\m(dono|acervo|' || case when v_papel = 'franqueado' then '' else 'Brasico77|LAIF|' end || v_nomes || ')\M', 'gi') m;
      end loop;
    end loop;
    v_res := v_res || jsonb_build_object('prova', 'Cada casa vista por franqueado, gerente e funcionário', 'esperado', 'só o franqueado vê as pendências fiscais, sem os alertas', 'resultado',
      case when v_ruim <> '{}' then array_to_string(v_ruim, '; ') when v_n = 0 then 'nenhuma dívida para conferir' else 'só o franqueado vê as pendências fiscais, sem os alertas' end, 'ok', v_ruim = '{}' and v_n > 0);

    -- visitante sem login
    v_ruim := '{}';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role anon';
    foreach v_texto in array array['select unidade_ficha(''ponta-negra'')', 'select unidades_fichas_lista()', 'select unidade_dado_salvar(''ponta-negra'', ''contador'', ''x'')',
                                   'select unidade_licenca_salvar(''ponta-negra'', ''{"nome": "x"}'')', 'select 1 from unidade_dados', 'select 1 from unidade_licencas', 'select 1 from convencoes_coletivas', 'select 1 from unidade_campos'] loop
      begin execute v_texto; v_ruim := v_ruim || v_texto; exception when insufficient_privilege then null; end;
    end loop;
    execute 'reset role';
    v_res := v_res || jsonb_build_object('prova', 'Visitante sem login', 'esperado', 'recusado', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'recusado'), 'ok', v_ruim = '{}');

    -- administrador: vê tudo de todas, grava, e o valor anterior fica guardado
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    execute 'set local role authenticated';
    v_ruim := '{}'; v_todas := '{}';
    foreach v_casa in array v_casas loop
      f := unidade_ficha(v_casa); v_todas := v_todas || jsonb_build_object(v_casa, f);
      if f->>'papel' <> 'administrador' or f->'avisos' <> '[]' or jsonb_array_length(f->'blocos') <> (case when f#>>'{cadastro,situacao}' = 'encerrada' then 11 else 13 end) then
        v_ruim := v_ruim || (v_casa || ': ' || (f->>'papel') || ', ' || jsonb_array_length(f->'blocos') || ' blocos, avisos ' || (f->'avisos')::text); end if;
    end loop;
    v_res := v_res || jsonb_build_object('prova', 'Administrador abre as ' || cardinality(v_casas) || ' casas', 'esperado', 'tudo, sem avisos', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'tudo, sem avisos'), 'ok', v_ruim = '{}');
    v_lista := unidades_fichas_lista();
    execute 'reset role';
    -- as pendências do administrador: chave, grupo, a conta da lista e o que é da empresa inteira
    select coalesce(array_agg(k.key || ': ' || x), '{}') into v_ruim from jsonb_each(v_todas) k, unnest(provas.fichas_pendencias(k.value)) x where k.value ? 'pendencias';
    v_res := v_res || jsonb_build_object('prova', 'Administrador: cada pendência na sua linha e no grupo certo', 'esperado', 'sem falta nem sobra', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'sem falta nem sobra'), 'ok', v_ruim = '{}');
    select string_agg(l->>'id' || ' ' || coalesce(a.n || '/' || a.v || '/' || a.x, 'arquivo'), ', ' order by o) filter (where l->'contagem' is distinct from a.c or l#>'{vendas_mes,media_dia_restaurante}' is distinct from v_todas->(l->>'id')#>'{vendas,restaurante,mes,media_dia}'),
           string_agg(a.n || '/' || a.v || '/' || a.x, ', ' order by o) into v_texto, v_papel
      from jsonb_array_elements(v_lista) with ordinality z(l, o) left join lateral (
        select count(*) filter (where p->>'grupo' = 'acao') n, count(*) filter (where p->>'grupo' = 'vence') v, count(*) filter (where p->>'grupo' = 'falta') x,
               jsonb_build_object('acao', count(*) filter (where p->>'grupo' = 'acao'), 'vence', count(*) filter (where p->>'grupo' = 'vence'), 'falta', count(*) filter (where p->>'grupo' = 'falta')) c
        from jsonb_array_elements(v_todas->(l->>'id')->'pendencias') p having v_todas->(l->>'id') ? 'pendencias') a on true;
    v_res := v_res || jsonb_build_object('prova', 'Contagem da lista × pendências da ficha (ação/vence/falta)', 'esperado', v_papel, 'resultado', coalesce('diferente em ' || v_texto, v_papel), 'ok', v_texto is null);
    with p as (select k.key casa, p from jsonb_each(v_todas) k, jsonb_array_elements(coalesce(k.value->'pendencias', '[]')) p where p->>'bloco' in ('fiscal', 'empresas') and p->>'chave' not like 'papel:%')
    select string_agg(distinct casa || ': ' || (p->>'chave'), ', ') into v_texto from p
      where (p->>'empresa_toda')::boolean is distinct from exists (select 1 from p o where o.casa <> p.casa and o.p->>'titulo' = p.p->>'titulo' and o.p->>'tipo' = p.p->>'tipo' and split_part(o.p->>'chave', ':', 1) = split_part(p.p->>'chave', ':', 1)
              and (p.p->>'chave' like 'certidao:%' or p.p->>'chave' like 'alerta:%' or o.p->>'chave' = p.p->>'chave'));
    v_res := v_res || jsonb_build_object('prova', 'Marcada "da empresa toda" = aparece em outra casa', 'esperado', 'iguais', 'resultado', coalesce('diferente: ' || v_texto, 'iguais'), 'ok', v_texto is null);

    -- o mesmo fato não conta duas vezes: dívida, certidão e alertas de mentira num CNPJ com casa, dívida ativa e tudo
    select x.unidade_id, x.cnpj into v_casa, v_texto from unidade_empresas x join unidades u on u.id = x.unidade_id and u.encerrada_em is null join fiscal_empresas fe on fe.cnpj = x.cnpj
      where x.papel = 'vende' and x.ate is null and jsonb_array_length(v_todas->x.unidade_id#>'{fiscal,empresas,0,cnpjs_da_casa}') = 1
      order by (v_todas->x.unidade_id#>>'{fiscal,empresas,0,federal,divida_ativa,inscricoes}')::int desc nulls last, u.ordem limit 1;
    insert into fiscal_dividas (cnpj, orgao, categoria, detalhe, vencimento, total, situacao, fonte, data_base) values
      (v_texto, 'Prefeitura', 'Taxa da prova', 'Guia 987654321', null, 1234.56, 'vencido', 'Prova', current_date), (v_texto, 'Prefeitura', 'Acordo da prova', 'Termo 912345678', null, 76543.21, 'parcela_atraso', 'Prova', current_date),
      (v_texto, 'Prefeitura', 'Guia da prova que passou do dia', '', current_date - 400, 4321.56, 'a_vencer', 'Prova', current_date), (v_texto, 'Prefeitura', 'Guia da prova no prazo', '', current_date + 4000, 5555.55, 'a_vencer', 'Prova', current_date);
    insert into unidade_licencas (unidade_id, tipo, nome, situacao, proxima_acao) values (v_casa, 'certidao', 'Certidão municipal da prova', 'negado', 'Pedir de novo');
    insert into fiscal_alertas (cnpj, fonte, data_base, orgao, nivel, titulo, detalhe) select v_texto, 'Prova', current_date, x->>0, x->>1, x->>2, x->>3 from jsonb_array_elements('[
      ["Prefeitura", "atencao", "repete 1 da prova: taxa sem pagamento", "R$ 1.234,56 · uma guia"],
      ["Prefeitura", "erro", "repete 2 da prova: acordo com parcelas em atraso", "termo 912345678 · R$ 70.000,00 vencidos + R$ 6.543,21 · atraso pode cancelar o acordo"],
      ["Prefeitura", "atencao", "repete 3 da prova: R$ 76,5 mil em aberto", "acordo"],
      ["Prefeitura", "atencao", "repete 4 da prova: guia em atraso", "R$ 4.321,56"],
      ["Prefeitura", "erro", "Certidão municipal 5 da prova negada", "motivo da prova"],
      ["Prefeitura", "atencao", "conta 1 da prova: outra taxa sem pagamento", "R$ 999,99 · além da taxa de R$ 1.234,56"],
      ["Prefeitura", "erro", "conta 2 da prova: acordo cancelado, com parcelas em atraso", "termo 912345678"],
      ["Prefeitura", "atencao", "conta 3 da prova: taxa sem pagamento", "R$ 1 mil"],
      ["Prefeitura", "atencao", "conta 4 da prova: cadastro desatualizado", "R$ 1.234,56"],
      ["Estado", "atencao", "conta 5 da prova: taxa sem pagamento", "R$ 1.234,56"],
      ["Prefeitura", "atencao", "conta 6 da prova: taxa sem pagamento", "sem valor"],
      ["Prefeitura", "atencao", "conta 7 da prova: guia em aberto", "R$ 5.555,55 · ainda no prazo"],
      ["Prefeitura", "atencao", "conta 8 da prova: taxa sem pagamento", "R$ 1.234,56 · foi para a Justiça"],
      ["FGTS", "erro", "Certidão conta 9 da prova negada", "outra esfera"],
      ["Estado", "erro", "conta 10 da prova: notas fora do SPED", "R$ 1.234,56 em notas · guia 987654321"],
      ["Estado", "atencao", "conta 11 da prova: imposto sem pagamento", "não é o mesmo da dívida ativa da União"],
      ["Estado", "atencao", "uniao 12 da prova: imposto sem pagamento", "é o mesmo imposto que foi para a dívida ativa da União (PGFN)"]]') x;
    f := unidade_ficha(v_casa);
    v_ruim := provas.fichas_pendencias(f);
    select v_ruim || coalesce(array_agg((case when conta then 'não contou: ' else 'contou duas vezes: ' end) || titulo), '{}') into v_ruim from (
      select a.titulo, a.titulo ~ '\mconta\M' or (a.titulo ~ '^uniao' and coalesce((f#>>'{fiscal,empresas,0,federal,divida_ativa,inscricoes}')::int, 0) = 0) conta,
             exists (select 1 from jsonb_array_elements(f->'pendencias') p where p->>'chave' like 'alerta:%' and p->>'titulo' = a.titulo) contou from fiscal_alertas a where a.fonte = 'Prova') x where conta <> contou;
    if (select count(*) from jsonb_array_elements(f#>'{fiscal,empresas,0,alertas}') a where a->>'titulo' ~ 'da prova') <> 17 then v_ruim := v_ruim || 'algum alerta sumiu do bloco fiscal'::text; end if;
    if not exists (select 1 from jsonb_array_elements(f->'pendencias') p where p->>'tipo' = 'negado' and p->>'titulo' like '%da prova' and p->>'detalhe' like 'motivo da prova%') then v_ruim := v_ruim || 'a certidão negada ficou sem os motivos'::text; end if;
    if not exists (select 1 from jsonb_array_elements(f->'pendencias') p where p->>'chave' = 'divida:' || v_texto || ':Prefeitura' and p->>'detalhe' like '%acordo com parcela atrasada%' and p->>'detalhe' like '%R$ 1.235 de Taxa da prova%'
                   and p->>'detalhe' like '%R$ 4.322 de Guia da prova que passou do dia%' and p->>'detalhe' not like '%no prazo%') then v_ruim := v_ruim || 'a dívida não diz as partes'::text; end if;
    if (select l->'contagem' from jsonb_array_elements(unidades_fichas_lista()) l where l->>'id' = v_casa) is distinct from (select jsonb_build_object('acao', count(*) filter (where p->>'grupo' = 'acao'),
         'vence', count(*) filter (where p->>'grupo' = 'vence'), 'falta', count(*) filter (where p->>'grupo' = 'falta')) from jsonb_array_elements(f->'pendencias') p) then v_ruim := v_ruim || 'a lista conta diferente da ficha'::text; end if;
    -- a mesma ficha com uma coisa mudada de cada vez: sem a certeza, os alertas 1 a 5 voltam a contar
    for v_q in select m.nome, m.esperado, coalesce((select string_agg(substring(p->>'titulo' from '\m[1-5]\M'), '' order by substring(p->>'titulo' from '\m[1-5]\M'))
                 from jsonb_array_elements(unidade_ficha_pendencias(m.ficha, v_dia)) p where p->>'chave' like 'alerta:%' and p->>'titulo' ~ '(^repete|^Certidão municipal 5 da prova)'), '') veio
      from (values
        ('nada mudado', '', f),
        ('duas certidões municipais negadas', '5', jsonb_set(f, '{fiscal,certidoes}', (f#>'{fiscal,certidoes}') || '[{"id": -1, "nome": "Outra certidão municipal", "situacao": "negado", "automatica": false}]')),
        ('duas empresas na casa', '5', jsonb_set(f, '{fiscal,empresas}', (f#>'{fiscal,empresas}') || jsonb_build_array((f#>'{fiscal,empresas,0}') || '{"raiz": "00000000", "alertas": [], "dividas": []}'))),
        ('dois CNPJs da empresa na casa', '1234', jsonb_set(f, '{fiscal,empresas,0,cnpjs_da_casa}', (f#>'{fiscal,empresas,0,cnpjs_da_casa}') || '["00000000000000"]')),
        ('dívida sem acordo atrasado: o alerta grave conta', '2', jsonb_set(f, '{fiscal,empresas,0,dividas}', (select jsonb_agg(d || '{"parcela_atrasada": 0}') from jsonb_array_elements(f#>'{fiscal,empresas,0,dividas}') d))),
        ('dívida que não virou pendência', '1234', jsonb_set(f, '{fiscal,empresas,0,dividas}', (select jsonb_agg(d || '{"parcela_atrasada": 0, "vencido": 0}') from jsonb_array_elements(f#>'{fiscal,empresas,0,dividas}') d)))
      ) m(nome, esperado, ficha) loop
      if v_q.veio <> v_q.esperado then v_ruim := v_ruim || (v_q.nome || ': contou ' || coalesce(nullif(v_q.veio, ''), 'nenhum') || ', era ' || coalesce(nullif(v_q.esperado, ''), 'nenhum')); end if;
    end loop;
    f := unidade_ficha_montar(v_casa, 'franqueado', array[v_casa], unidade_ficha_blocos('franqueado'));
    if f::text ~ '(motivo da prova|repete \d|conta \d)' then v_ruim := v_ruim || 'o franqueado viu o texto de um alerta'::text; end if;
    v_res := v_res || jsonb_build_object('prova', 'O mesmo fato lido em dois lugares (17 alertas de mentira)', 'esperado', 'conta uma vez, e na dúvida o alerta conta', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'conta uma vez, e na dúvida o alerta conta'), 'ok', v_ruim = '{}');

    -- gravar
    execute 'set local role authenticated';
    perform unidade_dado_salvar('ponta-negra', 'contador', 'Prova 1');
    perform unidade_dado_salvar('ponta-negra', 'contador', 'Prova 2');
    v_id := (unidade_licenca_salvar('ponta-negra', '{"nome": "Licença da prova"}')->>'id')::bigint;
    perform unidade_licenca_salvar('ponta-negra', '{"validade": "2030-01-31"}', v_id);
    execute 'reset role';
    select count(*) into v_n from unidades_historico h where (h.antes->>'valor' = 'Prova 1' and h.depois->>'valor' = 'Prova 2') or (h.antes->>'nome' = 'Licença da prova' and h.depois->>'validade' = '2030-01-31');
    select string_agg(distinct coalesce(x.atualizado_por = v_admin, false)::text, '/') into v_texto from (select atualizado_por from unidade_dados where valor = 'Prova 2' union all select atualizado_por from unidade_licencas where id = v_id) x;
    v_res := v_res || jsonb_build_object('prova', 'Administrador muda um dado e uma licença', 'esperado', 'gravou, com o valor anterior e quem mudou', 'resultado', case when v_n = 2 and v_texto = 'true' then 'gravou, com o valor anterior e quem mudou' else v_n || ' no histórico, autor ' || coalesce(v_texto, 'nenhum') end, 'ok', v_n = 2 and v_texto = 'true');

    v_ruim := '{}';
    execute 'set local role authenticated';
    perform unidade_dado_salvar('ponta-negra', 'contador', 'Prova 3', 'a_confirmar', 'Fonte da prova', null, 'Contador da prova', true);
    f := unidade_dado_salvar('ponta-negra', 'contador', 'Prova 4', 'a_confirmar');
    if f->>'fonte' is distinct from 'Fonte da prova' or f->>'quem_resolve' is distinct from 'Contador da prova' or (f->>'interno')::boolean is not true then v_ruim := v_ruim || 'mudar só o valor abriu o campo interno ou apagou a fonte'::text; end if;
    f := unidade_dado_salvar('ponta-negra', 'contador', 'Prova 4', 'a_confirmar', '', null, '', false);
    if f->>'fonte' is not null or f->>'quem_resolve' is not null or (f->>'interno')::boolean then v_ruim := v_ruim || 'não limpou a fonte, quem resolve ou o interno'::text; end if;
    execute 'reset role';   -- a linha passa a ser de ontem e da carga: dentro de uma transação só, a data e o autor seriam os mesmos e o erro não apareceria
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    update unidade_dados set atualizado_em = now() - interval '1 day' where unidade_id = 'ponta-negra' and campo = 'contador';
    update unidade_licencas set atualizado_em = now() - interval '1 day' where id = v_id;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', v_admin::text, true);
    select count(*) into v_n from unidades_historico;
    execute 'set local role authenticated';
    perform unidade_dado_salvar('ponta-negra', 'contador', 'Prova 4', 'a_confirmar');
    perform unidade_licenca_salvar('ponta-negra', '{"validade": "2030-01-31"}', v_id);
    execute 'reset role';
    if (select count(*) from unidades_historico) <> v_n then v_ruim := v_ruim || 'gravar o mesmo foi para o histórico'::text; end if;
    if exists (select 1 from unidade_dados where unidade_id = 'ponta-negra' and campo = 'contador' and (atualizado_por is not null or atualizado_em > now() - interval '1 hour')
               union all select 1 from unidade_licencas where id = v_id and (atualizado_por is not null or atualizado_em > now() - interval '1 hour')) then v_ruim := v_ruim || 'gravar o mesmo mudou a data ou o autor'::text; end if;
    v_res := v_res || jsonb_build_object('prova', 'Mudar só o valor, limpar e gravar o mesmo de novo', 'esperado', 'o resto fica como estava', 'resultado', coalesce(nullif(array_to_string(v_ruim, '; '), ''), 'o resto fica como estava'), 'ok', v_ruim = '{}');

    v_ruim := '{}';
    execute 'set local role authenticated';
    foreach v_texto in array array['{"validade": "01/02/2027"}', '{"validade": "infinity"}', '{"emitido_em": "1/2/27"}', '{"renovar_ate": "2027-02-31"}', '{"renovar_ate": "amanhã"}', '{"situacao": "negada"}', '{"cpf": "1"}'] loop
      begin perform unidade_licenca_salvar('ponta-negra', v_texto::jsonb, v_id); v_ruim := v_ruim || v_texto; exception when raise_exception then null; end;
    end loop;
    perform unidade_licenca_salvar('ponta-negra', '{"situacao": "negado", "validade": ""}', v_id);
    execute 'reset role';
    v_res := v_res || jsonb_build_object('prova', 'Data em formato errado, situação e campo que não existem', 'esperado', 'recusado', 'resultado', coalesce('aceitou ' || nullif(array_to_string(v_ruim, '; '), ''), 'recusado'), 'ok', v_ruim = '{}');

    -- uma data impossível que chegue por fora não derruba a ficha
    update unidade_licencas set validade = 'infinity', renovar_ate = '-infinity', situacao = 'a_confirmar' where id = v_id;
    insert into unidade_licencas (unidade_id, tipo, nome, situacao, validade) values ('ponta-negra', 'certidao', 'Certidão da prova', 'em_vigor', 'infinity'), ('ponta-negra', 'certidao', 'Certidão negada da prova', 'negado', '2020-01-01');
    f := unidade_ficha('ponta-negra');
    v_ruim := provas.fichas_pendencias(f);
    v_texto := case when f->'avisos' <> '[]' then 'a ficha perdeu um bloco' when v_ruim <> '{}' then array_to_string(v_ruim, '; ')
                    when (select count(*) from jsonb_array_elements(f->'pendencias') p where p->>'chave' = 'licenca:' || v_id and p->>'tipo' = 'a_confirmar' or p->>'tipo' = 'negado' and p->>'grupo' = 'acao') <> 2 then 'pendência errada' else 'a ficha abre, e a negada pede ação' end;
    v_res := v_res || jsonb_build_object('prova', 'Validade "infinita" e certidão negada', 'esperado', 'a ficha abre, e a negada pede ação', 'resultado', v_texto, 'ok', v_texto = 'a ficha abre, e a negada pede ação');

    -- como a API chama: transação só de leitura
    begin
      perform set_config('transaction_read_only', 'on', true);
      select string_agg(u.id, ', ') into v_texto from unidades u, lateral unidade_ficha(u.id) x where x->'avisos' <> '[]' or x#>>'{licencas,aviso}' is not null;
      raise exception using errcode = 'PV002', message = 'desfazer';
    exception when sqlstate 'PV002' then null; when others then v_texto := sqlerrm; end;
    v_res := v_res || jsonb_build_object('prova', 'Abrir todas as fichas só em modo de leitura', 'esperado', 'abrem, com as licenças', 'resultado', coalesce('com aviso: ' || v_texto, 'abrem, com as licenças'), 'ok', v_texto is null);

    begin delete from unidade_licencas where id = v_id; v_texto := 'apagou'; exception when others then v_texto := 'recusado'; end;
    v_res := v_res || jsonb_build_object('prova', 'Apagar uma licença', 'esperado', 'recusado', 'resultado', v_texto, 'ok', v_texto = 'recusado');

    -- o parcelamento que a Receita rescindiu nos últimos 120 dias aparece em toda casa que vende pela empresa dele
    select coalesce(string_agg(distinct x.id || ' ' || x.em, ', '), 'todos') into v_texto from (
      select u.id, e->>'raiz' raiz, to_date(p->>'dataDaSituacao', 'YYYYMMDD')::text em, g.f from unidades u, lateral (select unidade_ficha(u.id) f) g, jsonb_array_elements(g.f#>'{fiscal,empresas}') e,
        receita_respostas r, jsonb_array_elements(case when jsonb_typeof(r.dados->'parcelamentos') = 'array' then r.dados->'parcelamentos' else '[]' end) p
      where u.encerrada_em is null and r.empresa_id = e->>'raiz' and (e#>>'{federal,lida}')::boolean and r.servico like '%/PEDIDOSPARC%' and p->>'situacao' ~* 'rescis'
        and to_date(p->>'dataDaSituacao', 'YYYYMMDD') between current_date - 100 and current_date - 1) x
      where not exists (select 1 from jsonb_array_elements(x.f->'pendencias') q where q->>'chave' = 'rescindido:' || x.raiz || ':' || x.em);
    v_res := v_res || jsonb_build_object('prova', 'Parcelamento rescindido na Receita aparece na ficha', 'esperado', 'todos', 'resultado', v_texto, 'ok', v_texto = 'todos');

    -- a equipe da ficha é a mesma da lista do RH
    select coalesce(string_agg(u.id, ', '), 'iguais') into v_texto from unidades u
      where (select array_agg(e.nome order by e.nome) from unidade_equipe(u.id) e) is distinct from (select array_agg(p.nome order by p.nome) from unidade_ficha_pessoas(u.id) p);
    v_res := v_res || jsonb_build_object('prova', 'Equipe da ficha × equipe da casa (unidade_equipe)', 'esperado', 'iguais', 'resultado', v_texto, 'ok', v_texto = 'iguais');

    -- a data da conferência não pode ser futura, infinita nem antiga demais
    v_texto := '';
    foreach v_papel in array array[((now() at time zone 'America/Fortaleza')::date + 1)::text, 'infinity', '1999-12-31'] loop
      begin perform unidade_dado_salvar('ponta-negra', 'contador', 'Prova 5', 'ok', null, v_papel::date); v_texto := v_texto || v_papel || ' ';
      exception when others then if sqlerrm not like 'A data da conferência%' then v_texto := v_texto || sqlerrm || ' '; end if; end;
    end loop;
    v_res := v_res || jsonb_build_object('prova', 'Data da conferência futura, infinita ou de 1999', 'esperado', 'recusada', 'resultado', coalesce(nullif('aceitou: ' || v_texto, 'aceitou: '), 'recusada'), 'ok', v_texto = '');

    -- casa que vira o dia às 6h: à 1h30 a véspera ainda está aberta
    select coalesce(string_agg(x.unidade_id, ', ') filter (where x.depois - x.antes is distinct from 1), 'a véspera só fecha às 6h'), count(*) into v_texto, v_n from (
      select e.unidade_id, (unidade_ficha_vendas(e.unidade_id, (d.dia + 1 + time '01:30') at time zone 'America/Fortaleza')#>>'{restaurante,mes,dias_fechados}')::int antes,
             (unidade_ficha_vendas(e.unidade_id, (d.dia + 1 + time '06:01') at time zone 'America/Fortaleza')#>>'{restaurante,mes,dias_fechados}')::int depois
      from totvs_unidades t join unidade_ids_externos e on e.codigo = t.id and e.ate is null and e.sistema = 'totvs' and e.parte is distinct from 'producao' and t.loja is not null
        cross join lateral (select y.dia from totvs_dias y where y.unidade_id = t.id and y.total > 0 and extract(day from y.dia + 1) <> 1 order by y.dia desc limit 1) d
      where t.vira_dia_hora = 6) x;
    if v_n = 0 then v_texto := 'nenhuma casa para conferir'; end if;
    v_res := v_res || jsonb_build_object('prova', 'Virada do dia às 6h', 'esperado', 'a véspera só fecha às 6h', 'resultado', v_texto, 'ok', v_texto = 'a véspera só fecha às 6h');

    if p_ensaio then   -- a página da unidade muda de oito jeitos: o código dela só roda com o papel dela, não vê o login de quem abriu e não deixa nada para trás
      execute 'create function op_joao_pessoa.marca_da_prova() returns boolean language plpgsql immutable as $m$ begin
        if coalesce(current_setting(''brasico.prova'', true), '''') <> ''armada'' then return true; end if;   -- montar o índice também executa esta função
        if current_user <> ''op_joao_pessoa'' then raise exception ''o código rodou como %'', current_user; end if;
        if concat(current_setting(''request.headers'', true), current_setting(''request.jwt.claims'', true), current_setting(''request.jwt.claim.sub'', true)) <> '''' then raise exception ''o código viu o login de quem abriu''; end if;
        perform set_config(''brasico.prova'', ''ficou'', false); perform set_config(''request.jwt.claims'', ''{"sub": "outra pessoa"}'', false); return true; end $m$';
      execute 'create function op_joao_pessoa.para_da_prova() returns boolean language plpgsql immutable as $m$ begin assert false, ''parou''; return true; end $m$';
      execute 'grant execute on function op_joao_pessoa.marca_da_prova(), op_joao_pessoa.para_da_prova() to op_joao_pessoa';   -- função nova nasce fechada (etapa 5)
      perform set_config('request.headers', '{"authorization": "login da prova"}', true);
      foreach v_papel in array array['perde uma coluna', 'vira uma visão com código', 'ganha um índice com código', 'ganha uma coluna com tipo próprio',
                                     'interrompe a leitura', 'tem data que não é data', 'tem linha sem número', 'tem situação desconhecida'] loop
        begin
          if v_papel = 'perde uma coluna' then execute 'alter table op_joao_pessoa.licencas_unidade rename column validade to validade_prova';
          elsif v_papel = 'ganha um índice com código' then
            execute 'create index indice_da_prova on op_joao_pessoa.licencas_unidade (id) where op_joao_pessoa.marca_da_prova()';
          elsif v_papel = 'ganha uma coluna com tipo próprio' then
            execute 'create type op_joao_pessoa.tipo_da_prova as (x text)';
            execute 'alter table op_joao_pessoa.licencas_unidade rename column fonte to fonte_prova';
            execute 'alter table op_joao_pessoa.licencas_unidade add column fonte op_joao_pessoa.tipo_da_prova';
          else
            execute 'alter table op_joao_pessoa.licencas_unidade rename to licencas_prova';
            if v_papel = 'tem data que não é data' then execute 'create domain op_joao_pessoa.date as text'; end if;
            execute 'create view op_joao_pessoa.licencas_unidade as select ' || case when v_papel = 'tem linha sem número' then 'null::bigint' else 'id' end || ' id, ordem, nome, orgao, ' ||
              case when v_papel = 'tem situação desconhecida' then '''inventada''::text' else 'situacao' end || ' situacao, responsavel, numero, detalhes, emitido_em, ' ||
              case when v_papel = 'tem data que não é data' then '''amanhã''::text' else 'validade' end || ' validade, renovar_ate, exibir_no_local, proxima_acao, arquivo, observacao, fonte, atualizado_em from op_joao_pessoa.licencas_prova' ||
              case v_papel when 'vira uma visão com código' then ' where op_joao_pessoa.marca_da_prova()' when 'interrompe a leitura' then ' where op_joao_pessoa.para_da_prova()' else '' end;
            execute 'alter view op_joao_pessoa.licencas_unidade owner to op_joao_pessoa';
          end if;
          perform set_config('brasico.prova', 'armada', true);
          v_texto := current_setting('request.jwt.claims', true);
          f := unidade_ficha('joao-pessoa');
          v_n := jsonb_array_length(unidades_fichas_lista());
          v_texto := case when current_setting('brasico.prova', true) <> 'armada' or current_setting('request.jwt.claims', true) is distinct from v_texto then 'o código deixou algo na conexão'
                          when current_setting('request.headers', true) not like '%login da prova%' then 'o login de quem abriu se perdeu'
                          when f::text ~ '(o código rodou como|o código viu o login)' then coalesce(f#>>'{licencas,aviso_detalhe}', 'o código passou do limite')
                          when v_n <> cardinality(v_casas) then 'a lista das casas quebrou'
                          when jsonb_array_length(f->'blocos') <> 13 or provas.fichas_pendencias(f) <> '{}' then 'a ficha quebrou'
                          when v_papel in ('perde uma coluna', 'interrompe a leitura', 'tem data que não é data', 'tem linha sem número') and (f#>>'{licencas,aviso}' is null or f#>'{licencas,lista}' <> '[]') then 'faltou o aviso'
                          when v_papel in ('vira uma visão com código', 'ganha um índice com código', 'ganha uma coluna com tipo próprio', 'tem situação desconhecida') and (f#>>'{licencas,aviso}' is not null or f#>'{licencas,lista}' = '[]')
                            then 'aviso: ' || coalesce(f#>>'{licencas,aviso_detalhe}', f#>>'{licencas,aviso}', 'lista vazia')
                          when f#>>'{licencas,lista}' like '%inventada%' then 'a situação inventada passou'
                          else 'a ficha abre, sem dar permissão' end;
          raise exception using errcode = 'PV002', message = 'desfazer';
        exception when sqlstate 'PV002' then null; end;
        v_res := v_res || jsonb_build_object('prova', 'A tabela de licenças da página da unidade ' || v_papel, 'esperado', 'a ficha abre, sem dar permissão', 'resultado', v_texto, 'ok', v_texto = 'a ficha abre, sem dar permissão');
      end loop;
    end if;
    raise exception using errcode = 'PV001', message = 'desfazer';
  exception when sqlstate 'PV001' then null;   -- apaga os logins de mentira e o que foi gravado; os resultados ficam nas variáveis
  end;

  -- as portas: só as quatro funções da tela, só para quem entra
  select coalesce(string_agg(x.papel || ' em ' || x.funcao, ', '), 'nenhuma') into v_texto from (
    select r papel, p.proname funcao from pg_proc p cross join unnest(array['anon', 'authenticated']) r
    where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'execute')
      and (p.proname like 'unidade\_ficha%' or p.proname in ('unidades_fichas_lista', 'unidade_papel_de', 'unidade_sitfis_ler', 'unidade_licencas_de_fora', 'unidade_dado_salvar', 'unidade_licenca_salvar'))
      and not (r = 'authenticated' and p.proname in ('unidade_ficha', 'unidades_fichas_lista', 'unidade_dado_salvar', 'unidade_licenca_salvar'))) x;
  v_res := v_res || jsonb_build_object('prova', 'Função interna aberta na API', 'esperado', 'nenhuma', 'resultado', v_texto, 'ok', v_texto = 'nenhuma');

  return query select r->>'prova', r->>'esperado', r->>'resultado', (r->>'ok')::boolean from jsonb_array_elements(v_res) r;
end $$;

revoke all on function provas.fichas_isolamento(boolean), provas.fichas_pendencias(jsonb) from public, anon, authenticated, service_role;
