-- Ficha de cada casa (19/12/2026, pedido do dono). Etapa 2 da reestruturação; a base está em supabase/unidades.sql.
--
-- Uma função só entrega a ficha inteira: unidade_ficha('<casa>'). Quase tudo é lido na hora das tabelas que já existem
-- (fiscal, certificados, Escala, TOTVS, PMS, menus, avaliações, feriados); só se digita o que não vem sozinho.
--   unidade_campos        a lista fechada do que se digita, quem vê cada campo e em que casas ele faz falta
--   unidade_dados         uma linha por casa e campo, com situação, fonte, data e quem resolve
--   unidade_licencas      licenças e certidões, com os mesmos campos da tabela da página da unidade de João Pessoa
--                         (op_joao_pessoa.licencas_unidade); as licenças de João Pessoa são lidas de lá, nunca copiadas
--   convencoes_coletivas  convenções por cidade; a casa se liga pela cidade, sem coluna de casa
-- Os dados ficam fora do GitHub: privado/multiunidade/fichas_carga.sql. Rode antes supabase/feriados.sql.
-- Rode o arquivo inteiro numa transação só (begin; ... commit;): ele não abre a própria, e parar no meio deixaria função
-- nova ainda sem a trava do fim.
--
-- Quem vê o quê é cortado aqui, não na tela: o bloco proibido nem vai na resposta (a chave `blocos` diz o que foi).
--   administrador e equipe central   tudo. Equipe central é a do grupo ou da franqueadora; a que está ligada à empresa de
--                   um franqueado vê como franqueado
--   franqueado      tudo da casa dele, com notas de compra, impostos e situação fiscal; sem as anotações internas, sem
--                   a fonte do que foi digitado, sem os alertas fiscais internos e sem os nomes da equipe (só os líderes)
--   gerente         cadastro, equipe com nomes, licenças, dados, convenção, feriados, vendas, menus e avaliações;
--                   sem o fiscal, as empresas, os sócios e o contrato
--   funcionário     cadastro básico, horário, menus e feriados
-- DECISÃO PENDENTE DO DONO (etapa do franqueado): se o franqueado passa a ver os nomes da equipe e os alertas fiscais.
--
-- Pendências: cada uma tem `chave` (a linha da ficha a que pertence, nunca repetida), `grupo` (acao = resolver agora,
-- vence = prazo chegando, falta = completar ou confirmar) e `empresa_toda` (é da empresa inteira e aparece também em
-- outra casa). A lista das casas conta as mesmas pendências. Um fato conta uma vez só: o alerta lido à mão que só repete
-- uma certidão negada ou uma dívida já contada não vira outra pendência (ver unidade_ficha_alerta_coberto).
--
-- As tabelas novas não têm leitura pela API: tudo passa pelas funções. Só administrador grava, e nada se apaga.
-- Prova: supabase/unidades_ficha_prova.sql (select * from provas.fichas_isolamento()).

-- ---------- tabelas ----------

create table if not exists public.unidade_campos (
  campo text primary key check (campo ~ '^[a-z_]+$'),
  nome text not null,
  esperado_em text not null check (esperado_em in ('todas', 'hotel', 'franqueada', 'nenhuma')),
  papeis text[] not null check (papeis <@ array['franqueado', 'gerente', 'funcionario']),
  quem_resolve text not null,
  ordem integer not null
);
comment on column public.unidade_campos.esperado_em is 'Em que casas o campo tem de existir: sem linha em unidade_dados, a ficha mostra que falta';
comment on column public.unidade_campos.papeis is 'Quem vê, além do administrador e da equipe central';
insert into public.unidade_campos as c (campo, nome, esperado_em, papeis, quem_resolve, ordem) values
  ('endereco_operacao', 'Endereço da casa', 'todas', '{franqueado,gerente,funcionario}', 'Gerente da casa', 1),
  ('horario_funcionamento', 'Horário de funcionamento', 'todas', '{franqueado,gerente,funcionario}', 'Gerente da casa', 2),
  ('como_funciona', 'Como a casa funciona', 'todas', '{franqueado,gerente}', 'Gerente da casa', 3),
  ('inscricao_estadual', 'Inscrição estadual', 'todas', '{franqueado}', 'Contador', 4),
  ('inscricao_municipal', 'Inscrição municipal', 'todas', '{franqueado}', 'Contador', 5),
  ('regime_tributario', 'Regime tributário', 'franqueada', '{franqueado}', 'Contador', 6),
  ('contador', 'Contador', 'franqueada', '{franqueado}', 'Franqueado', 7),
  ('socios', 'Sócios', 'todas', '{franqueado}', 'Contador', 8),
  ('contrato_franquia', 'Contrato de franquia', 'franqueada', '{franqueado}', 'Franqueadora', 9),
  ('licencas_resumo', 'Licenças da casa', 'nenhuma', '{franqueado,gerente}', 'Gerente da casa', 10),
  ('certidoes_resumo', 'Certidões', 'todas', '{franqueado}', 'Contador', 11),
  ('fnrh_digital', 'Ficha digital do hóspede (FNRH)', 'hotel', '{franqueado,gerente}', 'Gerência do hotel', 12),
  ('whatsapp_grupos', 'Grupos de WhatsApp', 'nenhuma', '{franqueado,gerente}', 'Gerente da casa', 13),
  ('anotacoes_internas', 'Anotações internas', 'nenhuma', '{}', 'Administradores', 14)
on conflict (campo) do update set nome = excluded.nome, esperado_em = excluded.esperado_em, papeis = excluded.papeis,
  quem_resolve = excluded.quem_resolve, ordem = excluded.ordem
where (c.nome, c.esperado_em, c.papeis, c.quem_resolve, c.ordem) is distinct from
      (excluded.nome, excluded.esperado_em, excluded.papeis, excluded.quem_resolve, excluded.ordem);

create table if not exists public.unidade_dados (
  unidade_id text not null references public.unidades(id),
  campo text not null references public.unidade_campos(campo),
  valor text check (valor <> ''),
  situacao text not null default 'a_confirmar' check (situacao in ('ok', 'velho', 'falta', 'a_confirmar')),
  fonte text,
  conferido_em date,
  quem_resolve text,
  interno boolean not null default false,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default public.acesso_usuario(),
  primary key (unidade_id, campo),
  check ((situacao = 'falta') = (valor is null))
);
comment on column public.unidade_dados.fonte is 'De onde veio o valor; quando falta, a pista que já temos. Só sai para administrador e equipe central';
comment on column public.unidade_dados.quem_resolve is 'Quem resolve nesta casa. Para os de fora sai a função que está em unidade_campos';

create table if not exists public.unidade_licencas (
  id bigint generated always as identity primary key,
  unidade_id text not null references public.unidades(id),
  tipo text not null default 'licenca' check (tipo in ('licenca', 'certidao')),
  ordem integer not null default 0,
  nome text not null check (nome <> ''),
  orgao text,
  situacao text not null default 'a_confirmar'
    check (situacao in ('em_vigor', 'provisorio', 'em_andamento', 'a_confirmar', 'vencido', 'negado', 'dispensado')),
  empresa_toda boolean not null default false,
  carga text,
  responsavel text,
  numero text,
  detalhes text,
  emitido_em date,
  validade date,
  renovar_ate date,
  exibir_no_local boolean not null default false,
  proxima_acao text,
  arquivo text,
  observacao text,
  fonte text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default public.acesso_usuario()
);
create unique index if not exists unidade_licencas_unica on public.unidade_licencas (unidade_id, tipo, nome);
comment on column public.unidade_licencas.empresa_toda is 'Vale para a empresa inteira (matriz e filiais): está cadastrada também nas outras casas dela';
comment on column public.unidade_licencas.carga is 'Nome com que a carga criou a linha. Não muda quando alguém troca o nome na tela, para a carga não criar outra';
comment on column public.unidade_licencas.observacao is 'Anotação interna: só sai para administrador e equipe central, como a fonte';

create table if not exists public.convencoes_coletivas (
  id bigint generated always as identity primary key,
  registro text not null check (registro ~ '^[A-Z]{2}\d{6}/\d{4}$'),
  aditivos text[] not null default '{}',
  nome text not null,
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  municipio_ibge text not null check (municipio_ibge ~ '^\d{7}$'),
  inicio date not null,
  fim date not null check (fim >= inicio),
  data_base text,
  situacao text not null default 'a_confirmar' check (situacao in ('confirmado', 'a_confirmar')),
  regra_feriado text,
  dia_categoria text check (dia_categoria ~ '^\d{2}/\d{2}$'),
  nome_dia_categoria text,
  sindicato text,
  fonte text,
  conferido_em date,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default public.acesso_usuario()
);
create unique index if not exists convencoes_unica on public.convencoes_coletivas (municipio_ibge, registro);
comment on column public.convencoes_coletivas.dia_categoria is 'DD/MM do dia da categoria (vale como feriado pela convenção)';

create or replace function public.unidade_ficha_carimbo()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new is not distinct from old then return new; end if;   -- gravar o mesmo não muda a data nem vai para o histórico
  new.atualizado_por := public.acesso_usuario();
  -- a carga (sem usuário) pode dizer o dia em que aquilo foi visto; mudança feita por alguém é sempre de agora
  if new.atualizado_por is not null or new.atualizado_em is not distinct from old.atualizado_em then new.atualizado_em := now(); end if;
  return new;
end $$;

-- Travas, iguais às de unidades.sql: RLS, nada se apaga, histórico do valor anterior e só administrador grava.
-- Nenhuma permissão na API: a regra de leitura existe para o dia em que alguém der `select` a estas tabelas.
do $$
declare t text;
begin
  foreach t in array array['unidade_campos', 'unidade_dados', 'unidade_licencas', 'convencoes_coletivas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "so administradores" on public.%I', t);
    execute format('create policy "so administradores" on public.%I for select to authenticated using ((select public.acesso_eh_admin((select auth.uid()))))', t);
    execute format('create or replace trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.unidades_guarda()', t);
    execute format('create or replace trigger %I after insert or update on public.%I for each row execute function public.unidades_historico_gravar()', t || '_historico', t);
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
    if t <> 'unidade_campos' then
      execute format('create or replace trigger carimbo before update on public.%I for each row execute function public.unidade_ficha_carimbo()', t);
    end if;
  end loop;
end $$;
revoke all on sequence public.unidade_licencas_id_seq, public.convencoes_coletivas_id_seq from anon, authenticated;

-- ---------- quem é a pessoa nesta casa ----------

-- O papel mais alto da pessoa naquela casa, com as mesmas regras de unidades_do (null = não vê a casa).
-- Equipe central só é central pelo grupo ou pela franqueadora: ligada à empresa de um franqueado, vê como franqueado.
create or replace function public.unidade_papel_de(p_user uuid, p_unidade text)
returns text language sql stable security definer set search_path to 'public' as $$
  with recursive meus as (
    select v.papel, v.unidade_id, v.organizacao_id from public.vinculos v
    where v.user_id = p_user
      and (now() at time zone 'America/Fortaleza')::date between v.inicio and coalesce(v.fim, 'infinity'::date)
  ), orgs as (
    select organizacao_id id from meus where papel = 'equipe_central' and organizacao_id is not null
    union
    select o.id from public.organizacoes o join orgs on o.pertence_a = orgs.id
  )
  select case when public.acesso_eh_admin(p_user) then 'administrador' else (
    select p.id from meus m left join public.organizacoes o on o.id = m.organizacao_id
    join public.papeis p on p.id = case when m.papel = 'equipe_central' and o.tipo not in ('grupo', 'franqueadora') then 'franqueado' else m.papel end
    join public.unidades u on u.id = p_unidade
    where m.unidade_id = u.id or m.organizacao_id = u.organizacao_id
       or (m.papel = 'equipe_central' and (u.organizacao_id in (select id from orgs) or u.franqueadora_id in (select id from orgs)))
    order by p.ordem limit 1) end
$$;

create or replace function public.unidade_ficha_blocos(p_papel text)
returns text[] language sql immutable set search_path to 'public' as $$
  select case
    when p_papel in ('administrador', 'equipe_central', 'franqueado') then array['cadastro', 'empresas', 'fiscal', 'licencas', 'dados',
      'convencao', 'feriados', 'equipe', 'vendas', 'avaliacoes', 'menus', 'sistemas', 'pendencias']
    when p_papel = 'gerente' then array['cadastro', 'licencas', 'dados', 'convencao', 'feriados', 'equipe', 'vendas', 'avaliacoes', 'menus', 'pendencias']
    when p_papel = 'funcionario' then array['cadastro', 'dados', 'feriados', 'menus']
    else '{}'::text[] end
$$;

create or replace function public.unidade_ficha_central(p_papel text)
returns boolean language sql immutable set search_path to 'public' as $$
  select coalesce(p_papel in ('administrador', 'equipe_central'), false)
$$;

-- A hora da ficha. Para ensaiar outra data, só direto no banco: set brasico.agora = '2027-01-05 10:00-03'.
create or replace function public.unidade_ficha_agora()
returns timestamptz language sql stable set search_path to 'public' as $$
  select case when session_user = 'authenticator' then now()
              else coalesce(nullif(current_setting('brasico.agora', true), '')::timestamptz, now()) end
$$;

create or replace function public.unidade_ficha_reais(p_valor numeric)
returns text language sql immutable set search_path to 'public' as $$
  select 'R$ ' || replace(to_char(round(p_valor), 'FM999,999,999,990'), ',', '.')
$$;

-- ---------- partes da ficha (uso interno) ----------

-- Lê o texto da situação fiscal da Receita e devolve só os números. É o leitor de lib/receita/sitfis.ts no banco: se a
-- Receita mudar o relatório, mude os dois. Nunca devolve sócios nem CPF.
create or replace function public.unidade_sitfis_ler(p_texto text, p_dia date)
returns jsonb language plpgsql immutable set search_path to 'public' as $$
declare
  c_prefixos constant text[] := array['Pendência', '-', '–', 'com', 'Parcelamento', 'Inscrição', 'Débito', 'Processo'];
  c_cabecalho constant text[] := array['Receita', 'PA/Exerc.', 'Dt.', 'Vcto', 'Vl. Original', 'Sdo. Devedor', 'Multa', 'Juros', 'Sdo. Dev. Cons.', 'Situação'];
  c_valor constant text := '^-?[0-9.]+,[0-9]{2}$';
  l text[] := '{}'; x text; v_ant text; v_pula boolean := false; n int; i int; j int; k int; v_de int; v_ate int; v_max int;
  v_junto text; v_orgao text := 'Receita'; v_tipo text; v_pos int; v_validade date; v_emitido date;
  t_i int[] := '{}'; t_titulo text[] := '{}'; t_orgao text[] := '{}'; t_pref int[] := '{}'; v_titulo text; v_pref int;
  c text[]; m int[]; v_suspensa boolean; v_texto text; v_ini int; v_desc int; v_fim int; v_cinco boolean; v_trim boolean; v_sit text;
  v_receita text; v_total numeric; v_venc date; v_cat text;
  v_vencido numeric := 0; v_avencer numeric := 0; v_qtd int := 0; v_suspenso numeric := 0; v_por jsonb := '{}';
  v_simples int := 0; v_simples_valor numeric := 0; v_parc_maior int := 0;
  v_parc int := 0; v_parc_atraso int := 0; v_parc_valor numeric := 0; v_parc_dia numeric := 0; v_parc_dia_qtd int := 0;
  v_insc int := 0; v_ajuizadas int := 0; v_negociadas int := 0; v_gfip numeric := 0;
  r record;
begin
  if coalesce(p_texto, '') = '' then return null; end if;
  -- tira o cabeçalho que se repete em cada página (de "Página:" até o "CNPJ:" com o nome da empresa)
  for x in select btrim(s, E' \t\r\u00a0') from string_to_table(p_texto, E'\n') s loop
    if x = '' then continue; end if;
    if v_pula then
      if v_ant = 'CNPJ:' and x ~ '^[0-9]{2}\.[0-9]{3}\.[0-9]{3} - ' then v_pula := false; end if;
      v_ant := x; continue;
    end if;
    if x like 'Página:%' then v_pula := true; v_ant := null; continue; end if;
    l := l || x;
  end loop;
  n := coalesce(cardinality(l), 0);
  v_junto := array_to_string(l, ' ');

  v_emitido := to_date(substring(p_texto from '([0-9]{2}/[0-9]{2}/[0-9]{4}) [0-9]{2}:[0-9]{2}:[0-9]{2}'), 'DD/MM/YYYY');
  v_tipo := substring(v_junto from 'Certidão (Positiva com Efeitos de Negativa|Positiva|Negativa)');
  v_pos := strpos(v_junto, 'Certidão ' || v_tipo);
  if v_pos > 0 then
    x := substr(v_junto, v_pos);
    v_pos := strpos(x, 'Data de Validade:');
    if v_pos > 0 then v_validade := to_date(substring(substr(x, v_pos, 40) from '[0-9]{2}/[0-9]{2}/[0-9]{4}'), 'DD/MM/YYYY'); end if;
  end if;

  -- títulos: as linhas que terminam em "_____", com as palavras soltas que vêm antes
  for i in 1 .. n loop
    if l[i] like '%Diagnóstico Fiscal na Procuradoria%' then v_orgao := 'PGFN'; continue; end if;
    if l[i] like '%Diagnóstico Fiscal na Receita%' then v_orgao := 'Receita'; continue; end if;
    if l[i] !~ '_{5,}$' then continue; end if;
    x := regexp_replace(l[i], '[[:space:]]*_{5,}$', '');
    if x = '' or x ~ '^(Dados Cadastrais|da Matriz|Administradores|Emitida|Certidão)' then continue; end if;
    v_titulo := x; v_pref := 0; k := i - 1;
    while k >= 1 and l[k] = any(c_prefixos) and v_pref < 5 loop v_titulo := l[k] || ' ' || v_titulo; v_pref := v_pref + 1; k := k - 1; end loop;
    t_i := t_i || i; t_titulo := t_titulo || v_titulo; t_orgao := t_orgao || v_orgao; t_pref := t_pref || v_pref;
  end loop;

  for j in 1 .. coalesce(cardinality(t_i), 0) loop
    v_de := t_i[j] + 1;
    v_ate := case when j < cardinality(t_i) then t_i[j + 1] - t_pref[j + 1] - 1 else n end;
    c := '{}';
    for i in v_de .. v_ate loop
      if l[i] !~ '^_{5,}' and l[i] not like '%Final do Relatório%' then c := c || l[i]; end if;
    end loop;
    v_max := coalesce(cardinality(c), 0);
    v_suspensa := t_titulo[j] like '%Suspensa%';
    v_texto := btrim(regexp_replace(regexp_replace(array_to_string(c, ' '), 'CNPJ: [0-9./-]+ *', '', 'g'), '[[:space:]]+', ' ', 'g'));

    -- tabela de débitos: cada um tem período, vencimento e 5 valores (ou 2, quando suspenso ou em análise)
    m := '{}';
    if t_titulo[j] like '%Débito%' or t_titulo[j] like '%(SIEF)%' then
      v_ini := coalesce(array_position(c, 'Situação'), 0) + 1;
      for i in v_ini .. v_max - 3 loop
        if (c[i] ~ '^([0-9]{2}/)?[0-9]{4}$' or c[i] ~ '^TRIM/[0-9]{4}$') and c[i + 1] ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$'
           and c[i + 2] ~ c_valor and c[i + 3] ~ c_valor then m := m || i; end if;
      end loop;
      v_desc := v_ini;
      for k in 1 .. coalesce(cardinality(m), 0) loop
        i := m[k];
        v_trim := c[i] like 'TRIM/%' and i > 1 and c[i - 1] ~ '^[0-9]º$';
        v_cinco := coalesce(c[i + 4] ~ c_valor and c[i + 5] ~ c_valor and c[i + 6] ~ c_valor, false);
        v_fim := case when v_cinco then i + 7 else i + 4 end;
        v_sit := coalesce(c[v_fim], '');
        if v_sit = 'Situação:' then   -- "A ANALISAR-A VENCER" vem em várias linhas
          v_sit := '';
          while v_fim + 1 <= v_max and (k = cardinality(m) or v_fim + 1 < m[k + 1]) and c[v_fim + 1] <> all(c_cabecalho)
                and c[v_fim + 1] !~ '^([0-9]{4}-[0-9]{2} - |SIMPLES$)' loop
            v_fim := v_fim + 1; v_sit := btrim(v_sit || ' ' || c[v_fim]);
          end loop;
        end if;
        select coalesce(string_agg(y, ' ' order by o), '') into v_receita
        from unnest(c[v_desc : case when v_trim then i - 2 else i - 1 end]) with ordinality z(y, o) where y <> all(c_cabecalho);
        v_total := replace(replace(c[case when v_cinco then i + 6 else i + 3 end], '.', ''), ',', '.')::numeric;
        v_venc := to_date(c[i + 1], 'DD/MM/YYYY');
        v_desc := v_fim + 1;
        if v_suspensa then
          if v_sit like '%VENCER%' then v_avencer := v_avencer + v_total; else v_suspenso := v_suspenso + v_total; end if;
        else
          v_qtd := v_qtd + 1;
          if v_sit like '%VENCER%' or v_venc >= p_dia then v_avencer := v_avencer + v_total; else v_vencido := v_vencido + v_total; end if;
          v_receita := upper(v_receita);
          -- Simples deste ano ou do passado sem pagar: risco de exclusão (a mesma regra de components/Receita.tsx)
          if v_receita like '%SIMPLES%' and v_sit not like '%VENCER%' and v_venc < p_dia and right(c[i], 4)::int >= extract(year from p_dia) - 1 then
            v_simples := v_simples + 1; v_simples_valor := v_simples_valor + v_total;
          end if;
          v_cat := case
            when v_receita like '%IRRF%' then 'IRRF retido'
            when v_receita ~ 'CP.?SEGUR|SEGURADO' then 'INSS descontado dos funcionários'
            when v_receita ~ 'CSRF|PIS.COFINS.CSLL' then 'CSRF retida'
            when v_receita ~ 'TERCEIROS|OUTRAS ENT' then 'INSS de terceiros'
            when v_receita ~ 'PATRONAL|CP-EMPRESA' then 'INSS patronal'
            when v_receita like '%SIMPLES%' then 'Simples Nacional'
            when v_receita like '%IRPJ%' then 'IRPJ'
            when v_receita like '%CSLL%' then 'CSLL'
            when v_receita like '%COFINS%' then 'Cofins'
            when v_receita like '%PIS%' then 'PIS'
            else 'Outros' end;
          v_por := v_por || jsonb_build_object(v_cat, coalesce((v_por->>v_cat)::numeric, 0) + v_total);
        end if;
      end loop;
    end if;

    if t_titulo[j] like '%Divergência%' then
      select v_gfip + coalesce(sum(replace(replace(y[1], '.', ''), ',', '.')::numeric), 0) into v_gfip
      from regexp_matches(v_texto, '([0-9]{1,3}(?:\.[0-9]{3})*,[0-9]{2})', 'g') y;
    elsif v_suspensa and coalesce(cardinality(m), 0) = 0 then
      -- em parcelamento ou negociado, sem atraso
      select v_parc_dia + coalesce(sum(replace(replace(y[1], '.', ''), ',', '.')::numeric), 0), v_parc_dia_qtd + greatest(count(*), 1)
        into v_parc_dia, v_parc_dia_qtd from regexp_matches(v_texto, 'Valor Suspenso: *([0-9.]+,[0-9]{2})', 'g') y;
      if t_orgao[j] = 'PGFN' then v_negociadas := v_negociadas + 1; end if;
    elsif not v_suspensa then
      if t_orgao[j] = 'PGFN' and t_titulo[j] like '%Inscrição%' then
        for r in select s from regexp_split_to_table(v_texto, '(?=\m[0-9]{2}\.[0-9]\.[0-9]{2}\.[0-9]{6}-[0-9]{2})') s
                 where s ~ '^[0-9]{2}\.[0-9]\.[0-9]{2}\.[0-9]{6}-[0-9]{2} .+ [0-9]{2}/[0-9]{2}/[0-9]{4}' loop
          v_insc := v_insc + 1;
          if r.s like '%AJUIZADA%' and r.s !~ 'A SER AJUIZADA|NAO *AJUIZ' then v_ajuizadas := v_ajuizadas + 1; end if;
        end loop;
      end if;
      select v_parc + count(*) filter (where y[1]::int > 0), v_parc_atraso + coalesce(sum(y[1]::int), 0), greatest(v_parc_maior, max(y[1]::int)) into v_parc, v_parc_atraso, v_parc_maior
      from regexp_matches(v_texto, 'Parcelas em [Aa]traso:? *([0-9]+)', 'g') y;
      select v_parc_valor + coalesce(sum(replace(replace(y[1], '.', ''), ',', '.')::numeric), 0) into v_parc_valor
      from regexp_matches(v_texto, 'Valor em Atraso: *([0-9.]+,[0-9]{2})', 'g') y;
    end if;
  end loop;

  return jsonb_build_object(
    'emitido_em', v_emitido,
    'certidao', case when v_tipo is not null and v_validade is not null then jsonb_build_object('tipo', v_tipo, 'validade', v_validade, 'vencida', v_validade < p_dia) end,
    'total', v_vencido + v_avencer + v_gfip, 'vencido', v_vencido + v_gfip, 'a_vencer', v_avencer, 'debitos', v_qtd, 'em_discussao', v_suspenso,
    'por_imposto', (select coalesce(jsonb_agg(jsonb_build_object('nome', key, 'total', value::numeric) order by value::numeric desc), '[]') from jsonb_each_text(v_por)),
    'divergencia_inss', v_gfip,   -- declarado na GFIP e não pago (já somado no total)
    'simples_recente', jsonb_build_object('meses', v_simples, 'valor', v_simples_valor),
    'parcelamentos', jsonb_build_object('com_atraso', v_parc, 'parcelas_atrasadas', v_parc_atraso, 'maior_atraso', v_parc_maior, 'valor_atrasado', v_parc_valor,
                                        'em_dia', v_parc_dia_qtd, 'valor_em_dia', v_parc_dia),
    'divida_ativa', jsonb_build_object('inscricoes', v_insc, 'na_justica', v_ajuizadas, 'negociacoes', v_negociadas));
end $$;

-- As empresas (CNPJs) da casa num dia, com tudo o que cada uma faz nela
create or replace function public.unidade_ficha_cnpjs(p_unidade text, p_dia date)
returns table (cnpj text, raiz text, papeis text[], a_confirmar text[], negocio boolean, ordem bigint)
language sql stable security definer set search_path to 'public' as $$
  select ue.cnpj, left(ue.cnpj, 8), array_agg(ue.papel order by o.n), coalesce(array_agg(ue.papel order by o.n) filter (where ue.situacao = 'a_confirmar'), '{}'),
         bool_or(ue.papel in ('vende', 'compra')), row_number() over (order by min(o.n), ue.cnpj)
  from public.unidade_empresas ue
  join (values ('vende', 1), ('compra', 2), ('registra_equipe', 3), ('nota_da_producao', 4)) o(papel, n) on o.papel = ue.papel
  join public.unidades u on u.id = ue.unidade_id
  where ue.unidade_id = p_unidade
    and least(p_dia, coalesce(u.encerrada_em, p_dia)) between coalesce(ue.desde, '-infinity'::date) and coalesce(ue.ate, 'infinity'::date)
  group by ue.cnpj
$$;

-- As outras casas abertas que usam a mesma empresa (matriz e filiais). Nome só das casas que a pessoa enxerga.
-- `vende` = a casa vende ou compra pela empresa (então as dívidas dela aparecem lá também); `mesmo_cnpj` = pelo mesmo CNPJ.
create or replace function public.unidade_ficha_outras_casas(p_cnpjs text[], p_unidade text, p_ve text[], p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'como', case when x.vende then 'vende ou compra por ela' when x.registra then 'registra a equipe nela' else 'a produção emite nota por ela' end,
                                               'vende', x.vende, 'mesmo_cnpj', x.mesmo_cnpj) order by x.ordem), '[]')
  from (select u.id, u.nome, u.ordem, bool_or(ue.papel in ('vende', 'compra')) vende, bool_or(ue.papel = 'registra_equipe') registra, bool_or(ue.cnpj = any(p_cnpjs)) mesmo_cnpj
        from public.unidade_empresas ue join public.unidades u on u.id = ue.unidade_id
        where left(ue.cnpj, 8) = left(p_cnpjs[1], 8) and u.id <> p_unidade and u.encerrada_em is null and u.id = any(p_ve)
          and p_dia between coalesce(ue.desde, '-infinity'::date) and coalesce(ue.ate, 'infinity'::date)
        group by u.id, u.nome, u.ordem) x
$$;

create or replace function public.unidade_ficha_endereco(p_cnpj text)
returns text language sql stable security definer set search_path to 'public' as $$
  select nullif(concat_ws(', ', nullif(concat_ws(' ', f.dados->>'descricao_tipo_de_logradouro', f.dados->>'logradouro'), ''),
                          nullif(f.dados->>'numero', ''), nullif(f.dados->>'complemento', ''), nullif(f.dados->>'bairro', ''),
                          nullif(concat_ws('/', f.municipio, f.uf), ''),
                          'CEP ' || regexp_replace(nullif(f.dados->>'cep', ''), '^(\d{5})(\d{3})$', '\1-\2')), '')
  from public.fiscal_empresas f where f.cnpj = p_cnpj
$$;

create or replace function public.unidade_ficha_cadastro(p_unidade text, p_papel text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', u.id, 'nome', u.nome, 'nome_curto', u.nome_curto, 'partes', to_jsonb(u.partes), 'cidade', u.cidade, 'uf', u.uf,
           'situacao', case when u.encerrada_em <= p_dia then 'encerrada' when u.aberta_em > p_dia then 'abrindo' else 'aberta' end,
           'aberta_em', u.aberta_em, 'encerrada_em', u.encerrada_em,
           'endereco', (select jsonb_build_object('texto', d.valor, 'situacao', d.situacao, 'fonte', case when public.unidade_ficha_central(p_papel) then d.fonte end, 'data', d.conferido_em)
                        from public.unidade_dados d where d.unidade_id = u.id and d.campo = 'endereco_operacao' and d.valor is not null
                          and (not d.interno or public.unidade_ficha_central(p_papel))))
      || case when p_papel = 'funcionario' then '{}'::jsonb else jsonb_build_object(
           'tipo', case when u.franqueadora_id is null then 'propria' else 'franqueada' end,
           'organizacao', (select jsonb_build_object('id', o.id, 'nome', o.nome, 'tipo', o.tipo) from public.organizacoes o where o.id = u.organizacao_id),
           'franqueadora', (select jsonb_build_object('id', o.id, 'nome', o.nome) from public.organizacoes o where o.id = u.franqueadora_id)) end
      || case when public.unidade_ficha_central(p_papel) then jsonb_build_object('anotacao', u.observacao) else '{}'::jsonb end
  from public.unidades u where u.id = p_unidade
$$;

create or replace function public.unidade_ficha_empresas(p_unidade text, p_ve text[], p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'cnpj', c.cnpj,
    'nome', coalesce(f.razao, oe.nome), 'apelido', oe.nome, 'fantasia', nullif(f.fantasia, ''),
    'papeis', (select jsonb_agg(jsonb_build_object('papel', p, 'texto', case p when 'vende' then 'Vende' when 'compra' then 'Compra'
                 when 'registra_equipe' then 'Registra a equipe' else 'Emite a nota da produção' end, 'a_confirmar', p = any(c.a_confirmar)) order by o)
               from unnest(c.papeis) with ordinality z(p, o)),
    'negocio', c.negocio,
    'matriz', substr(c.cnpj, 9, 4) = '0001',
    'cadastro', case when f.cnpj is not null then jsonb_build_object('situacao', f.situacao, 'aberta_em', f.abertura, 'endereco', public.unidade_ficha_endereco(c.cnpj),
        'atividade', f.cnae, 'natureza', f.natureza, 'porte', f.porte, 'capital', f.capital, 'socios', f.socios,
        'fonte', 'Cadastro da Receita Federal', 'data', (f.atualizado_em at time zone 'America/Fortaleza')::date) end,
    'certificado', case when cert.validade is not null then jsonb_build_object('validade', cert.validade::date, 'dias', cert.validade::date - p_dia,
        'vencido', cert.validade::date < p_dia, 'proprio', cert.cnpj = c.cnpj, 'so_guardado', cert.so_guardar) end,
    'compartilhada_com', public.unidade_ficha_outras_casas(array[c.cnpj], p_unidade, p_ve, p_dia)) order by c.ordem), '[]')
  from public.unidade_ficha_cnpjs(p_unidade, p_dia) c
  join public.organizacao_empresas oe on oe.cnpj = c.cnpj
  left join public.fiscal_empresas f on f.cnpj = c.cnpj
  -- o certificado próprio ou, sem ele, o da matriz
  left join lateral (select k.cnpj, (k.validade at time zone 'America/Fortaleza') validade, k.so_guardar from public.certificados k
                     where k.cnpj = c.cnpj or (k.raiz = c.raiz and k.matriz) order by (k.cnpj = c.cnpj) desc limit 1) cert on true
$$;

-- A situação com os impostos. A dívida federal é da empresa inteira (matriz e filiais), não da casa: vem marcada com as
-- outras casas em `compartilhada_com` e não se soma entre as casas. Estado, prefeitura e FGTS são por CNPJ.
create or replace function public.unidade_ficha_fiscal(p_unidade text, p_papel text, p_ve text[], p_dia date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_empresas jsonb := '[]'; v_certidoes jsonb := '[]'; v_outras jsonb; e record; v_texto text; v_em timestamptz; v_fed jsonb; v_ligada boolean; v_nome text; v_curto text;
  v_cnpjs text[]; v_mes date := date_trunc('month', p_dia)::date;
begin
  select coalesce(array_agg(c.cnpj order by c.ordem), '{}') into v_cnpjs from public.unidade_ficha_cnpjs(p_unidade, p_dia) c where c.negocio;
  for e in select left(x, 8) raiz, array_agg(x order by o) cnpjs from unnest(v_cnpjs) with ordinality z(x, o) group by 1 order by min(o) loop
    select coalesce(f.razao, oe.nome), split_part(oe.nome, ' · ', 1) into v_nome, v_curto from public.organizacao_empresas oe left join public.fiscal_empresas f on f.cnpj = oe.cnpj where oe.cnpj = e.cnpjs[1];
    v_ligada := coalesce((select r.producao_ligada from public.receita_empresas r where r.id = e.raiz), false);
    v_texto := null; v_em := null; v_fed := null;
    v_outras := public.unidade_ficha_outras_casas(e.cnpjs, p_unidade, p_ve, p_dia);
    if v_ligada then
      select r.resultado->>'texto', r.created_at into v_texto, v_em from public.receita_execucoes r
      where r.empresa_id = e.raiz and r.tipo = 'situacao_fiscal' and r.status = 'ok' and r.ambiente = 'producao' and coalesce(r.resultado->>'texto', '') <> ''
      order by r.created_at desc limit 1;
      v_fed := public.unidade_sitfis_ler(v_texto, p_dia);
    end if;
    v_fed := case when v_fed is not null then v_fed || jsonb_build_object('lida', true, 'fonte', 'Situação fiscal da Receita',
                    'data', (v_em at time zone 'America/Fortaleza')::date, 'desatualizada', (v_em at time zone 'America/Fortaleza')::date < p_dia - 30)
                  else jsonb_build_object('lida', false, 'motivo', case when v_ligada then 'A Receita ainda não devolveu a situação fiscal desta empresa.'
                    else 'Esta empresa não está ligada à Receita no Brasico: a situação fiscal não é lida.' end) end;
    if (v_fed->>'lida')::boolean then   -- rescindidos nos últimos 120 dias e mensagens sem ler que pedem ação, como em components/Receita.tsx
      v_fed := v_fed || jsonb_build_object(
        'rescindidos', (select coalesce(jsonb_agg(distinct to_char(q.em, 'YYYY-MM-DD')), '[]')
          from (select to_date(p->>'dataDaSituacao', 'YYYYMMDD') em from public.receita_respostas r,
                  jsonb_array_elements(case when jsonb_typeof(r.dados->'parcelamentos') = 'array' then r.dados->'parcelamentos' else '[]' end) p
                where r.empresa_id = e.raiz and r.servico like '%/PEDIDOSPARC%' and p->>'situacao' ~* 'rescis') q where q.em between p_dia - 119 and p_dia),
        'mensagens', case when public.unidade_ficha_central(p_papel) then (select coalesce(jsonb_agg(jsonb_build_object('id', m.isn, 'assunto', m.assunto, 'enviada', m.enviada_em, 'ciencia', m.ciencia_em) order by m.ciencia_em, m.isn), '[]')
          from public.receita_mensagens m where m.ambiente = 'producao' and m.empresa_id = e.raiz and not m.lida_na_receita
            and m.assunto ~* '(intima|exclu|rescis|perder|cadin|malha|parcelamento|negocia|relp|compensa)') else '[]' end);
    end if;
    if v_fed->'certidao' ? 'validade' then
      v_certidoes := v_certidoes || jsonb_build_object('nome', 'Certidão federal', 'orgao', 'Receita Federal e PGFN', 'empresa', v_curto, 'raiz', e.raiz, 'automatica', true, 'empresa_toda', true,
        'situacao', case when (v_fed#>>'{certidao,vencida}')::boolean then 'vencido' else 'em_vigor' end, 'detalhes', 'Certidão ' || (v_fed#>>'{certidao,tipo}'),
        'validade', v_fed#>'{certidao,validade}', 'dias', (v_fed#>>'{certidao,validade}')::date - p_dia, 'fonte', v_fed->'fonte', 'data', v_fed->'data');
    end if;

    v_empresas := v_empresas || (jsonb_build_object('raiz', e.raiz, 'nome', v_nome, 'apelido', v_curto, 'cnpjs_da_casa', to_jsonb(e.cnpjs),
      'compartilhada_com', v_outras,
      -- o do cadastro da Receita; sem ele, o digitado na ficha
      'regime', coalesce(
        (select jsonb_build_object('nome', case when f.simples then 'Simples Nacional' else initcap(f.regime) end, 'situacao', 'ok',
                  'desde', case when f.simples then to_char(f.simples_desde, 'YYYY-MM-DD') else f.regime_ano::text end,
                  'fonte', 'Cadastro da Receita Federal', 'data', (f.atualizado_em at time zone 'America/Fortaleza')::date)
         from public.fiscal_empresas f where f.raiz = e.raiz and substr(f.cnpj, 9, 4) = '0001' and (f.simples or f.regime is not null)),
        (select jsonb_build_object('nome', d.valor, 'situacao', d.situacao, 'desde', null, 'fonte', case when public.unidade_ficha_central(p_papel) then d.fonte end, 'data', d.conferido_em)
         from public.unidade_dados d where d.unidade_id = p_unidade and d.campo = 'regime_tributario' and d.valor is not null and (not d.interno or public.unidade_ficha_central(p_papel)))),
      'federal', v_fed,
      -- Receita e PGFN só saem do levantamento à mão quando não há situação fiscal lida; CNPJ sem casa (filial baixada) vem marcado.
      -- Guia do levantamento que passou do vencimento conta como vencida, como em components/Receita.tsx
      'dividas', (select coalesce(jsonb_agg(jsonb_build_object('orgao', d.orgao, 'cnpj', d.cnpj, 'da_casa', d.da_casa, 'total', d.total, 'vencido', d.vencido,
                    'parcela_atrasada', d.parcela_atrasada, 'a_vencer', d.a_vencer, 'parcelado_em_dia', d.parcelado, 'sem_valor', d.sem_valor, 'lancamentos', d.n,
                    'fonte', d.fonte, 'data', d.data, 'desatualizada', d.data < p_dia - 30) order by d.da_casa desc, d.total desc nulls last), '[]')
        from (select x.orgao, x.cnpj, x.cnpj = any(e.cnpjs) da_casa, coalesce(sum(x.total), 0) total, coalesce(sum(x.total) filter (where x.agora = 'vencido'), 0) vencido,
                coalesce(sum(x.total) filter (where x.agora = 'parcela_atraso'), 0) parcela_atrasada, coalesce(sum(x.total) filter (where x.agora = 'a_vencer'), 0) a_vencer,
                coalesce(sum(x.total) filter (where x.agora = 'parcelado'), 0) parcelado, count(*) filter (where x.total is null) sem_valor, count(*) n,
                (array_agg(split_part(x.fonte, ' · ', 1) order by x.data_base desc, x.id desc))[1] fonte, max(x.data_base) data
              from (select v.*, case when v.situacao = 'a_vencer' and v.vencimento < p_dia then 'vencido' else v.situacao end agora from public.fiscal_dividas v) x
              where left(x.cnpj, 8) = e.raiz and x.arquivado_em is null and (v_texto is null or x.orgao not in ('Receita Federal', 'PGFN'))
                and (x.cnpj = any(e.cnpjs) or not exists (select 1 from public.unidade_empresas ue where ue.cnpj = x.cnpj and p_dia between coalesce(ue.desde, '-infinity'::date) and coalesce(ue.ate, 'infinity'::date)))
              group by x.orgao, x.cnpj) d))
      || case when public.unidade_ficha_central(p_papel) then jsonb_build_object('alertas',
        (select coalesce(jsonb_agg(jsonb_build_object('orgao', a.orgao, 'nivel', a.nivel, 'titulo', a.titulo, 'detalhe', a.detalhe, 'fonte', a.fonte, 'data', a.data_base)
                                   order by (a.nivel = 'erro') desc, a.id), '[]')
         from public.fiscal_alertas a where a.arquivado_em is null
           and (a.cnpj = any(e.cnpjs) or (left(a.cnpj, 8) = e.raiz and a.orgao in ('Receita Federal', 'PGFN'))))) else '{}'::jsonb end);
  end loop;

  return jsonb_build_object(
    'empresas', v_empresas,
    'certidoes', v_certidoes || (select coalesce(jsonb_agg(public.unidade_ficha_licenca(to_jsonb(l), p_papel, p_dia) order by l.ordem, l.id), '[]')
                                 from public.unidade_licencas l where l.unidade_id = p_unidade and l.tipo = 'certidao'),
    'notas_compra', (select jsonb_build_object('mes', jsonb_build_object('notas', count(*) filter (where d >= v_mes), 'valor', coalesce(sum(valor) filter (where d >= v_mes), 0)),
                       'mes_passado', jsonb_build_object('notas', count(*) filter (where d < v_mes), 'valor', coalesce(sum(valor) filter (where d < v_mes), 0)),
                       'ultima', max(d), 'fonte', 'Notas recebidas pelo CNPJ da casa (inclui remessas e bonificações)')
                     from (select (nt.emissao at time zone 'America/Fortaleza')::date d, nt.valor from public.notas nt
                           where nt.empresa_cnpj = any(v_cnpjs) and nt.situacao = 'autorizada' and nt.origem <> 'avulsa'
                             and nt.emissao >= (v_mes - interval '1 month') at time zone 'America/Fortaleza' and nt.emissao < (p_dia + 1)::timestamp at time zone 'America/Fortaleza') nt));
end $$;

-- As licenças que a casa guarda na área de criação dela (hoje João Pessoa, tabela da página da unidade), lidas na hora.
-- A área é de outra pessoa, e quem escreve lá pode pôr código numa visão, num índice ou num tipo. Por isso a leitura passa
-- pelo motor da área (operacao_hoteis_trava.sql), que roda com o papel limitado dela: nada de lá roda com a permissão
-- daqui. NUNCA leia tabela de op_* direto numa função do public. Se algo mudou de formato, vem o aviso e a ficha abre.
create or replace function public.unidade_licencas_de_fora(p_unidade text)
returns jsonb language plpgsql volatile security definer set search_path to 'public' set lock_timeout to '1s' as $$
declare v_area text; v_lista jsonb; v_leu boolean := false; v_total int;
begin
  select 'op_' || replace(e.codigo, '-', '_') into v_area from public.unidade_ids_externos e
  where e.sistema = 'operacao' and e.unidade_id = p_unidade and e.ate is null limit 1;
  if v_area is null then return null; end if;
  if to_regclass(format('%I.licencas_unidade', v_area)) is null then
    return case when p_unidade = 'joao-pessoa' then jsonb_build_object('lista', '[]'::jsonb, 'aviso', 'As licenças desta casa ficam na página da unidade, e a lista não foi encontrada lá.') end;
  end if;
  if not exists (select 1 from pg_catalog.pg_proc f join pg_catalog.pg_roles r on r.oid = f.proowner
                 where f.oid = to_regprocedure(format('%I.__executar(text)', v_area || '_motor')) and f.prosecdef and r.rolname = v_area and not r.rolsuper and not r.rolbypassrls) then
    return jsonb_build_object('lista', '[]'::jsonb, 'aviso', 'As licenças da página da unidade não puderam ser lidas agora.', 'detalhe', 'o motor da área não está com o papel dela');
  end if;
  -- o limite de tempo da API só corta uma vez por pedido: se já cortou aqui, não tenta de novo no mesmo pedido
  if current_setting('brasico.area_parada', true) = statement_timestamp()::text then
    return jsonb_build_object('lista', '[]'::jsonb, 'aviso', 'As licenças da página da unidade não puderam ser lidas agora.', 'detalhe', 'a leitura passou do tempo');
  end if;
  -- Durante a leitura o código da área não vê o login de quem abriu a ficha (cabeçalhos e identidade ficam em branco), e o erro
  -- BR001 desfaz tudo o que ele tiver mudado na conexão, que é reaproveitada por outras pessoas. Só a lista lida sobrevive.
  begin
    perform set_config(x, '', true) from unnest(array['request.headers', 'request.cookies', 'request.jwt.claims', 'request.jwt.claim.sub', 'brasico.usuario']) x;
    execute format('select %I.__executar($1)', v_area || '_motor') into v_lista using format($f$select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', l.id::bigint, 'ordem', l.ordem::int,
        'nome', l.nome::text, 'orgao', l.orgao::text, 'situacao', l.situacao::text, 'responsavel', l.responsavel::text, 'numero', l.numero::text, 'detalhes', l.detalhes::text,
        'emitido_em', l.emitido_em::date, 'validade', l.validade::date, 'renovar_ate', l.renovar_ate::date, 'exibir_no_local', l.exibir_no_local::boolean, 'proxima_acao', l.proxima_acao::text,
        'arquivo', l.arquivo::text, 'observacao', l.observacao::text, 'fonte', l.fonte::text, 'atualizado_em', l.atualizado_em::timestamptz) order by l.ordem::int, l.id::bigint) lista from %I.licencas_unidade l$f$, v_area);
    v_leu := true;
    raise exception using errcode = 'BR001';
  exception when sqlstate 'BR001' then null; end;
  if not v_leu then raise exception 'a leitura foi interrompida pela área'; end if;
  -- os tipos usados lá dentro podem ser da área: cada linha é remontada aqui com os do banco
  select jsonb_agg(to_jsonb(l) order by l.ordem, l.id), count(*) into v_lista, v_total from (
    select r.id, r.ordem, left(r.nome, 2000) nome, left(r.orgao, 2000) orgao,
           case when r.situacao in ('em_vigor', 'provisorio', 'em_andamento', 'a_confirmar', 'vencido', 'negado', 'dispensado') then r.situacao else 'a_confirmar' end situacao,
           left(r.responsavel, 2000) responsavel, left(r.numero, 2000) numero, left(r.detalhes, 2000) detalhes, r.emitido_em, r.validade, r.renovar_ate, r.exibir_no_local,
           left(r.proxima_acao, 2000) proxima_acao, left(r.arquivo, 2000) arquivo, left(r.observacao, 2000) observacao, left(r.fonte, 2000) fonte, r.atualizado_em
    from jsonb_to_recordset(coalesce(nullif(v_lista#>'{linhas,0,lista}', 'null'), '[]')) r(id bigint, ordem int, nome text, orgao text, situacao text, responsavel text, numero text, detalhes text,
      emitido_em date, validade date, renovar_ate date, exibir_no_local boolean, proxima_acao text, arquivo text, observacao text, fonte text, atualizado_em timestamptz)) l;
  if v_total > 200 or exists (select 1 from jsonb_array_elements(v_lista) l where l->>'id' is null or coalesce(btrim(l->>'nome'), '') = '')
     or (select count(distinct l->>'id') from jsonb_array_elements(v_lista) l) <> v_total then
    raise exception 'lista com mais de 200 linhas, sem nome ou com número repetido' using errcode = '22023'; end if;
  return jsonb_build_object('lista', coalesce(v_lista, '[]'));
exception when others or assert_failure or query_canceled then   -- os dois últimos não entram em "others"
  if sqlstate = '57014' then perform set_config('brasico.area_parada', statement_timestamp()::text, true); end if;
  return jsonb_build_object('lista', '[]'::jsonb, 'aviso', case when sqlstate like '42%' or sqlstate like '22%' then 'A lista de licenças na página da unidade mudou de formato e não pôde ser lida.'
                                                                else 'As licenças da página da unidade não puderam ser lidas agora.' end, 'detalhe', left(sqlerrm, 300));
end $$;

-- Uma licença ou certidão como a tela mostra: com os dias que faltam e, para quem é de fora, sem a anotação interna nem a fonte
create or replace function public.unidade_ficha_licenca(p_linha jsonb, p_papel text, p_dia date)
returns jsonb language sql stable set search_path to 'public' as $$
  select (p_linha - 'unidade_id' - 'tipo' - 'carga' - 'criado_em' - 'atualizado_em' - 'atualizado_por' - case when public.unidade_ficha_central(p_papel) then '{}'::text[] else array['observacao', 'fonte'] end)
    || jsonb_build_object('emitido_em', v.emitido, 'validade', v.dia, 'renovar_ate', v.renovar,
         'situacao', case when v.dia < p_dia and p_linha->>'situacao' not in ('dispensado', 'negado') then 'vencido' else p_linha->>'situacao' end,
         'dias', v.dia - p_dia, 'empresa_toda', coalesce((p_linha->>'empresa_toda')::boolean, false),
         'data', ((p_linha->>'atualizado_em')::timestamptz at time zone 'America/Fortaleza')::date, 'automatica', false)
  from (select case when isfinite((p_linha->>'validade')::date) then (p_linha->>'validade')::date end dia,   -- "infinity" conta como sem data
               case when isfinite((p_linha->>'renovar_ate')::date) then (p_linha->>'renovar_ate')::date end renovar,
               case when isfinite((p_linha->>'emitido_em')::date) then (p_linha->>'emitido_em')::date end emitido) v
$$;

create or replace function public.unidade_ficha_licencas(p_unidade text, p_papel text, p_dia date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_fora jsonb := public.unidade_licencas_de_fora(p_unidade); v_lista jsonb;
begin
  select coalesce(v_fora->'lista', '[]') || coalesce(jsonb_agg(to_jsonb(l) order by l.ordem, l.id), '[]') into v_lista
  from public.unidade_licencas l where l.unidade_id = p_unidade and l.tipo = 'licenca';
  return jsonb_build_object(
    'lista', (select coalesce(jsonb_agg(public.unidade_ficha_licenca(x, p_papel, p_dia) order by o), '[]') from jsonb_array_elements(v_lista) with ordinality z(x, o)),
    'onde_se_edita', case when v_fora is null then 'ficha' else 'pagina_da_unidade' end,
    'aviso', v_fora->'aviso') || case when p_papel = 'administrador' and v_fora ? 'detalhe' then jsonb_build_object('aviso_detalhe', v_fora->'detalhe') else '{}'::jsonb end;
end $$;

-- O que é digitado. Campo que a casa deveria ter e não tem linha aparece como "falta".
-- A fonte e o nome de quem resolve são anotações nossas: para os de fora vai só a função (gerente, contador).
create or replace function public.unidade_ficha_dados(p_unidade text, p_papel text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('campo', c.campo, 'nome', c.nome, 'valor', d.valor, 'situacao', coalesce(d.situacao, 'falta'), 'fonte', case when public.unidade_ficha_central(p_papel) then d.fonte end, 'conferido_em', d.conferido_em,
           'quem_resolve', case when coalesce(d.situacao, 'falta') = 'ok' then null when public.unidade_ficha_central(p_papel) then coalesce(d.quem_resolve, c.quem_resolve) else c.quem_resolve end)
         || case when public.unidade_ficha_central(p_papel) then jsonb_build_object('interno', coalesce(d.interno, false)) else '{}'::jsonb end order by c.ordem), '[]')
  from public.unidades u cross join public.unidade_campos c
  left join public.unidade_dados d on d.unidade_id = u.id and d.campo = c.campo
  where u.id = p_unidade
    and (d.campo is not null or (u.encerrada_em is null and (c.esperado_em = 'todas' or (c.esperado_em = 'hotel' and 'hotel' = any(u.partes))
                                                             or (c.esperado_em = 'franqueada' and u.franqueadora_id is not null))))
    and (public.unidade_ficha_central(p_papel) or (p_papel = any(c.papeis) and not coalesce(d.interno, false)))
    and (p_papel <> 'funcionario' or c.campo = 'horario_funcionamento')   -- o endereço já vai no cadastro
$$;

create or replace function public.unidade_ficha_convencao(p_unidade text, p_papel text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with c as (
    select k.*, row_number() over (order by k.situacao desc, k.fim desc, k.registro) n
    from public.unidades u join public.convencoes_coletivas k on k.municipio_ibge = u.municipio_ibge
    where u.id = p_unidade and k.inicio <= p_dia + 60 and k.fim >= p_dia - 180
  )
  select jsonb_build_object(
    'situacao', case when not exists (select 1 from c) then 'falta' when exists (select 1 from c where situacao = 'confirmado') then 'confirmado' else 'a_confirmar' end,
    'texto', case when not exists (select 1 from c) then 'Nenhuma convenção cadastrada para a cidade.'
                  when not exists (select 1 from c where situacao = 'confirmado') and (select count(*) from c) > 1 then 'Há ' || (select count(*) from c) || ' convenções possíveis: o contador precisa dizer qual vale.'
                  when not exists (select 1 from c where situacao = 'confirmado') then 'O contador precisa confirmar se é esta.' end,
    'lista', (select coalesce(jsonb_agg(jsonb_build_object('registro', c.registro, 'aditivos', to_jsonb(c.aditivos), 'nome', c.nome, 'situacao', c.situacao, 'inicio', c.inicio, 'fim', c.fim,
                'dias', c.fim - p_dia, 'vencida', c.fim < p_dia, 'data_base', c.data_base, 'regra_feriado', c.regra_feriado,
                'dia_categoria', case when c.dia_categoria is not null then jsonb_build_object('dia', c.dia_categoria, 'nome', c.nome_dia_categoria) end,
                'sindicato', c.sindicato, 'fonte', case when public.unidade_ficha_central(p_papel) then c.fonte end, 'data', c.conferido_em) order by c.n), '[]') from c))
$$;

create or replace function public.unidade_ficha_feriados(p_unidade text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with f as (
    select x.dia, x.nome, x.esfera, x.lei from public.unidade_ids_externos e cross join lateral public.feriados_do_local(p_dia, p_dia + 365, e.codigo) x
    where e.sistema = 'escala_local' and e.unidade_id = p_unidade and e.ate is null
  )
  select jsonb_build_object('cidade', (select u.cidade || '/' || u.uf from public.unidades u where u.id = p_unidade),
    'proximo', (select jsonb_build_object('dia', f.dia, 'nome', f.nome, 'esfera', f.esfera, 'dias', f.dia - p_dia) from f order by f.dia limit 1),
    'lista', (select coalesce(jsonb_agg(jsonb_build_object('dia', f.dia, 'nome', f.nome, 'esfera', f.esfera, 'lei', f.lei) order by f.dia), '[]') from f),
    'ate', p_dia + 365)
$$;

-- As pessoas da casa pela Escala: a mesma regra de unidade_equipe (supabase/unidades.sql), que só atende quem vê o RH.
-- Mudou lá, mude aqui: a prova compara as duas. Nunca devolve o CPF.
create or replace function public.unidade_ficha_pessoas(p_unidade text)
returns table (setor text, nome text, cargo text, bate_ponto boolean, registrada boolean, cliente_id bigint, pessoa_id bigint)
language sql stable security definer set search_path to 'public' as $$
  with pessoas as (
    select distinct on (g.local, coalesce(nullif(r.cpf, ''), x.cpf, m.cliente_id || ':' || m.pessoa_id))
      g.setor area, m.cliente_id cli, m.pessoa_id pes, coalesce(nullif(r.cpf, ''), x.cpf) doc, coalesce(r.nome, x.nome) quem, coalesce(c.nome, x.cargo) funcao
    from public.unidade_ids_externos e
    join public.escala_grupos g on g.local = e.codigo and g.arquivado_em is null
    join public.escala_membros m on m.grupo_id = g.id
    left join public.rhid_pessoas r on m.cliente_id <> 0 and r.cliente_id = m.cliente_id and r.id = m.pessoa_id
    left join public.rhid_cargos c on c.cliente_id = r.cliente_id and c.id = r.cargo_id
    left join public.escala_extras x on m.cliente_id = 0 and x.id = m.pessoa_id
    where e.sistema = 'escala_local' and e.ate is null and e.unidade_id = p_unidade
      and ((m.cliente_id <> 0 and r.situacao = 1 and r.presente) or (m.cliente_id = 0 and x.situacao = 'na_escala'))
    order by g.local, coalesce(nullif(r.cpf, ''), x.cpf, m.cliente_id || ':' || m.pessoa_id), (m.cliente_id = 0)
  )
  select p.area, p.quem, p.funcao, p.cli <> 0, p.doc in (select t.cpf from public.esocial_trabalhadores t where t.ativo), p.cli, p.pes from pessoas p
$$;

create or replace function public.unidade_ficha_equipe(p_unidade text, p_papel text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with p as materialized (select * from public.unidade_ficha_pessoas(p_unidade)),
  locais as (select e.codigo local from public.unidade_ids_externos e where e.sistema = 'escala_local' and e.unidade_id = p_unidade and e.ate is null),
  lidera as (
    select o.nome, 'Casa toda' onde, 0 ordem from public.escala_lideres_locais l join public.operacao_pessoas o on o.id = l.pessoa_id and o.ativo
    where l.arquivado_em is null and l.local in (select local from locais)
    union all
    select o.nome, g.setor, 1 from public.escala_lideres l join public.operacao_pessoas o on o.id = l.pessoa_id and o.ativo
    join public.escala_grupos g on g.id = l.grupo_id and g.arquivado_em is null
    where l.arquivado_em is null and g.local in (select local from locais)
  ),
  -- só dá para dizer "sem registro" se o Brasico lê o eSocial de alguma empresa que registra a equipe
  lido as (select exists (select 1 from public.unidade_ficha_cnpjs(p_unidade, p_dia) c join public.esocial_empresas e on e.id = c.raiz
                          where 'registra_equipe' = any(c.papeis) and e.leitura_automatica) sim)
  select jsonb_build_object('total', (select count(*) from p), 'com_ponto', (select count(*) from p where bate_ponto), 'sem_ponto', (select count(*) from p where not bate_ponto),
    'registro_lido', lido.sim, 'sem_registro', case when lido.sim then (select count(*) from p where registrada is not true) end,
    'setores', (select coalesce(jsonb_agg(jsonb_build_object('setor', s.setor, 'pessoas', s.n) order by s.posicao, s.n desc, s.setor), '[]')
                from (select p.setor, count(*) n, case when p.setor = 'Afastados' then 9999 else coalesce(min(o.posicao), 5000) end posicao
                      from p left join public.escala_setores_ordem o on o.setor = p.setor and o.local in (select local from locais) group by p.setor) s),
    'lideres', (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'onde', onde) order by ordem, onde, nome), '[]') from lidera),
    'escala_ate', (select max(e.dia) from p join public.escala_planejada e on e.cliente_id = p.cliente_id and e.pessoa_id = p.pessoa_id and e.dia >= p_dia - 14 and e.codigo <> ''),
    'fonte', 'Escala do Brasico', 'data', p_dia)
    -- nomes da equipe: administradores, equipe central e o gerente da casa; o franqueado recebe os números e os líderes
    || case when public.unidade_ficha_central(p_papel) or p_papel = 'gerente' then jsonb_build_object('pessoas',
         (select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'cargo', cargo, 'setor', setor, 'bate_ponto', bate_ponto, 'registrada', case when lido.sim then coalesce(registrada, false) end)
                                    order by setor, nome), '[]') from p)) else '{}'::jsonb end
  from lido
$$;

-- Vendas deste mês, de hoje, do mês passado e mês a mês desde três meses atrás
create or replace function public.unidade_ficha_vendas(p_unidade text, p_agora timestamptz)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_dia date := (p_agora at time zone 'America/Fortaleza')::date; v_mes date; v_passado date; v_ini date; v_primeira date; v_corre date;
  v_caixa text; v_hotel text; v_rest jsonb; v_hosp jsonb; v_rest_meses jsonb; v_hosp_meses jsonb;
begin
  v_mes := date_trunc('month', v_dia)::date; v_passado := (v_mes - interval '1 month')::date; v_ini := (v_mes - interval '3 months')::date;
  select h.id into v_hotel from public.unidade_ids_externos e join public.pms_hoteis h on h.id = e.codigo
  where e.sistema = 'pms' and e.unidade_id = p_unidade and e.ate is null limit 1;
  -- o dia de venda que ainda corre: em casa que vira o dia às 6h, de madrugada é o de ontem
  select e.codigo, (p_agora at time zone 'America/Fortaleza' - make_interval(hours => coalesce(t.vira_dia_hora, 0)))::date into v_caixa, v_corre
  from public.unidade_ids_externos e join public.totvs_unidades t on t.id = e.codigo
  where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.ate is null and e.parte is distinct from 'producao' and t.loja is not null limit 1;

  if v_caixa is not null then
    select u.dia into v_primeira from public.totvs_dias u where u.unidade_id = v_caixa and u.total > 0 order by u.dia limit 1;
    with d as materialized (
      select x.dia, x.total, x.vendas, x.pessoas, x.atualizado_em, date_trunc('month', x.dia)::date mes from public.totvs_dias x where x.unidade_id = v_caixa and x.dia between v_ini and v_dia
    )
    select jsonb_build_object('origem', 'caixa', 'fonte', 'Caixa do restaurante (TOTVS)',
      'mes', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.mes = v_mes), 0), 'ate_ontem', coalesce(sum(d.total) filter (where d.mes = v_mes and d.dia < v_corre), 0),
        'contas', coalesce(sum(d.vendas) filter (where d.mes = v_mes), 0), 'pessoas', coalesce(sum(d.pessoas) filter (where d.mes = v_mes), 0),
        'dias_com_venda', count(*) filter (where d.mes = v_mes and d.total > 0), 'dias_fechados', count(*) filter (where d.mes = v_mes and d.dia < v_corre and d.total > 0)),
      'hoje', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.dia = v_dia), 0), 'contas', coalesce(sum(d.vendas) filter (where d.dia = v_dia), 0)),
      'mes_passado', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.mes = v_passado), 0), 'contas', coalesce(sum(d.vendas) filter (where d.mes = v_passado), 0),
        'pessoas', coalesce(sum(d.pessoas) filter (where d.mes = v_passado), 0), 'dias_com_venda', count(*) filter (where d.mes = v_passado and d.total > 0)),
      'ultimo_dia', (select jsonb_build_object('dia', u.dia, 'total', u.total, 'dias_atras', v_dia - u.dia) from public.totvs_dias u where u.unidade_id = v_caixa and u.total > 0 and u.dia <= v_dia order by u.dia desc limit 1),
      'primeira_venda', v_primeira, 'lida_em', max(d.atualizado_em) filter (where d.mes >= v_passado)),
      (select jsonb_object_agg(m.mes, jsonb_build_object('total', m.total, 'dias', m.dias)) from (select x.mes, sum(x.total) total, count(*) dias from d x where x.total > 0 group by x.mes) m)
      into v_rest, v_rest_meses
    from d;
  elsif v_hotel is not null then
    -- o restaurante que vende pelo caixa do próprio hotel (hoje o Sempre Vivo): a mesma fonte da página de vendas
    with d as materialized (select x.dia, x.total, date_trunc('month', x.dia)::date mes from public.vendas_hoteis_pdv_dia(v_ini, v_dia) x where x.hotel_id = v_hotel)
    select jsonb_build_object('origem', 'caixa_do_hotel', 'fonte', 'Caixa do restaurante dentro do sistema do hotel (PMS), com os 10% de serviço',
      'mes', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.mes = v_mes), 0), 'ate_ontem', coalesce(sum(d.total) filter (where d.mes = v_mes and d.dia < v_dia), 0),
        'contas', null, 'pessoas', null, 'dias_com_venda', count(*) filter (where d.mes = v_mes and d.total > 0), 'dias_fechados', count(*) filter (where d.mes = v_mes and d.dia < v_dia and d.total > 0)),
      'hoje', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.dia = v_dia), 0), 'contas', null),
      'mes_passado', jsonb_build_object('total', coalesce(sum(d.total) filter (where d.mes = v_passado), 0), 'contas', null, 'pessoas', null, 'dias_com_venda', count(*) filter (where d.mes = v_passado and d.total > 0)),
      'ultimo_dia', (select jsonb_build_object('dia', u.dia, 'total', u.total, 'dias_atras', v_dia - u.dia) from d u where u.total > 0 order by u.dia desc limit 1),
      'primeira_venda', null, 'lida_em', (select r.lido_em from public.pms_relatorio_dados r where r.hotel_id = v_hotel and r.chave = 11850 order by r.lido_em desc limit 1),
      'com_nota_fiscal', (select jsonb_build_object('mes', coalesce(sum(n.valor) filter (where n.dia >= v_mes), 0), 'mes_passado', coalesce(sum(n.valor) filter (where n.dia < v_mes), 0))
        from public.nfce_notas n where n.dia between v_passado and v_dia and n.situacao = 'autorizada'
          and n.unidade_id in (select e.codigo from public.unidade_ids_externos e where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.parte is distinct from 'producao'))),
      (select jsonb_object_agg(m.mes, jsonb_build_object('total', m.total, 'dias', m.dias)) from (select x.mes, sum(x.total) total, count(*) dias from d x where x.total > 0 group by x.mes) m)
      into v_rest, v_rest_meses
    from d;
  end if;
  -- a média por dia serve para comparar as casas: só dias fechados em que o restaurante vendeu
  v_rest := jsonb_set(jsonb_set(v_rest, '{mes,media_dia}', coalesce(to_jsonb(round((v_rest#>>'{mes,ate_ontem}')::numeric / nullif((v_rest#>>'{mes,dias_fechados}')::int, 0), 2)), 'null')),
    '{mes_passado,media_dia}', coalesce(to_jsonb(round((v_rest#>>'{mes_passado,total}')::numeric / nullif((v_rest#>>'{mes_passado,dias_com_venda}')::int, 0), 2)), 'null'));

  if v_hotel is not null then
    -- direto da tabela por dia e tipo de quarto: a visão do mês recalcularia o histórico inteiro a cada abertura.
    -- Só dias lidos depois de terminar: o dia que ainda corre e os futuros também estão na tabela, pela metade ou zerados.
    with dias as (
      select k.dia, date_trunc('month', k.dia)::date mes, sum(k.ocupadas) ocupadas, sum(k.total) quartos, sum(k.receita) receita from public.pms_kpi_dia_ajustado k
      where k.hotel_id = v_hotel and k.dia >= v_ini and k.dia < v_dia
        and exists (select 1 from public.pms_kpi_dia b where b.hotel_id = k.hotel_id and b.dia = k.dia and (b.lido_em at time zone 'America/Fortaleza')::date > b.dia)
      group by k.dia
    ), meses as materialized (
      select mes, sum(receita) receita, jsonb_build_object('receita', sum(receita), 'diarias', sum(ocupadas), 'ocupacao', round(100.0 * sum(ocupadas) / nullif(sum(quartos), 0), 1),
               'diaria_media', round(sum(receita) / nullif(sum(ocupadas), 0), 2), 'ate', max(dia)) tudo from dias group by mes
    )
    select jsonb_build_object('fonte', 'Sistema do hotel (PMS): só as diárias, sem taxas, spa e consumo',
      'mes', (select tudo from meses where mes = v_mes), 'mes_passado', (select tudo from meses where mes = v_passado),
      'agora', (select jsonb_build_object('quartos', h.ocupadas + h.livres + h.bloqueadas, 'ocupados', h.ocupadas, 'livres', h.livres, 'bloqueados', h.bloqueadas, 'ocupacao', h.ocupacao,
                  'chegadas', h.checkins_previstos, 'saidas', h.checkouts_previstos, 'lida_em', h.lido_em)
                from public.pms_horas h where h.hotel_id = v_hotel and h.lido_em <= p_agora order by h.lido_em desc limit 1)),
      (select jsonb_object_agg(mes, receita) from meses) into v_hosp, v_hosp_meses;
  end if;

  return jsonb_build_object('restaurante', v_rest, 'hotel', v_hosp, 'mes', v_mes, 'hoje', v_dia,
    -- três meses fechados e o atual, do mais antigo ao mais novo; nulo = não vendeu. `dias` são os dias em que o restaurante
    -- vendeu; `parcial` = o mês ainda corre ou o caixa começou no meio dele
    'meses', (select jsonb_agg(jsonb_build_object('mes', m::date, 'restaurante', v_rest_meses->m::date::text->'total', 'hotel', v_hosp_meses->m::date::text,
                'dias', coalesce((v_rest_meses->m::date::text->>'dias')::int, 0), 'parcial', m::date = v_mes or coalesce(v_primeira > m::date and v_primeira < (m + interval '1 month')::date, false)) order by m)
              from generate_series(v_ini::timestamp, v_mes::timestamp, interval '1 month') m));
end $$;

create or replace function public.unidade_ficha_avaliacoes(p_unidade text, p_dia date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with f as (
    select a.* from public.unidade_ids_externos e join public.avaliacoes_fontes a on a.casa = e.codigo
    where e.sistema = 'avaliacoes' and e.unidade_id = p_unidade and e.ate is null and a.ativa
  )
  select jsonb_build_object(
    'sites', (select coalesce(jsonb_agg(jsonb_build_object('site', f.site, 'nome', case f.site when 'google' then 'Google' when 'tripadvisor' then 'TripAdvisor' when 'booking' then 'Booking' when 'expedia' then 'Expedia' else f.site end,
        'sobre', f.tipo, 'nota', f.nota, 'de', f.escala, 'avaliacoes', f.total, 'posicao', f.posicao, 'endereco', f.url, 'lida_em', f.lida_em,
        'desatualizada', (f.lida_em at time zone 'America/Fortaleza')::date < p_dia - 30) order by f.ordem, f.id), '[]') from f),
    'falta', (select coalesce(jsonb_agg(s.nome), '[]') from (values ('google', 'Google'), ('tripadvisor', 'TripAdvisor')) s(site, nome)
      where not exists (select 1 from f where f.site = s.site) and exists (select 1 from public.unidades u where u.id = p_unidade and u.encerrada_em is null)))
$$;

create or replace function public.unidade_ficha_menus(p_unidade text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with c as (
    select k.* from public.unidade_ids_externos e join public.cardapios_casas k on k.chave = e.codigo
    where e.sistema = 'menus' and e.unidade_id = p_unidade and e.ate is null limit 1
  ), m as (
    select i.* from c join public.cardapios_impressos i on i.workspace_id = c.workspace_id and i.arquivado_em is null
  )
  select jsonb_build_object('instagram', (select instagram from c), 'endereco', case when (select no_link from c) then 'https://menus.brasico.com.br' end,
    'ativos', (select count(*) from m where situacao = 'ativo'),
    'lista', (select coalesce(jsonb_agg(jsonb_build_object('codigo', m.codigo, 'titulo', m.titulo, 'situacao', m.situacao, 'paginas', m.paginas, 'formato', m.formato,
                'atualizado_em', (m.atualizado_em at time zone 'America/Fortaleza')::date) order by (m.situacao = 'ativo') desc, m.ordem, m.titulo), '[]') from m))
$$;

-- Um sistema ligado à casa: só "funcionando" ou "parado desde", nunca o erro. p_limite null = alguém lê à mão.
create or replace function public.unidade_ficha_estado(p_sistema text, p_nome text, p_ultima timestamptz, p_limite interval, p_agora timestamptz, p_nao_tem text default null)
returns jsonb language sql stable set search_path to 'public' as $$
  select jsonb_build_object('sistema', p_sistema, 'nome', p_nome, 'situacao', x.s, 'ultima_leitura', p_ultima, 'texto', case x.s
      when 'nao_tem' then p_nao_tem
      when 'funcionando' then 'Funcionando'
      when 'manual' then 'Lido à mão em ' || to_char(p_ultima at time zone 'America/Fortaleza', 'DD/MM/YYYY')
      else 'Parado desde ' || to_char(p_ultima at time zone 'America/Fortaleza', 'DD/MM "às" HH24:MI') end)
  from (select case when p_ultima is null then 'nao_tem' when p_limite is null then 'manual' when p_ultima >= p_agora - p_limite then 'funcionando' else 'parado' end s) x
$$;

create or replace function public.unidade_ficha_sistemas(p_unidade text, p_agora timestamptz)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_dia date := (p_agora at time zone 'America/Fortaleza')::date; v jsonb := '[]'; v_caixa text; v_hotel text; v_em timestamptz; v_cnpjs text[]; v_raizes text[]; v_equipe text[]; r record;
begin
  select coalesce(array_agg(c.cnpj) filter (where c.negocio), '{}'), coalesce(array_agg(distinct c.raiz) filter (where c.negocio), '{}'),
         coalesce(array_agg(distinct c.raiz) filter (where 'registra_equipe' = any(c.papeis)), '{}') into v_cnpjs, v_raizes, v_equipe
  from public.unidade_ficha_cnpjs(p_unidade, v_dia) c;
  select e.codigo into v_hotel from public.unidade_ids_externos e join public.pms_hoteis h on h.id = e.codigo and h.ativa
  where e.sistema = 'pms' and e.unidade_id = p_unidade and e.ate is null limit 1;
  select e.codigo into v_caixa from public.unidade_ids_externos e join public.totvs_unidades t on t.id = e.codigo
  where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.ate is null and e.parte is distinct from 'producao' and t.loja is not null and t.ativa limit 1;

  if v_caixa is not null then
    select max(d.atualizado_em) into v_em from public.totvs_dias d where d.unidade_id = v_caixa and d.dia >= v_dia - 30;
    v := v || public.unidade_ficha_estado('caixa', 'Caixa do restaurante (TOTVS)', v_em, interval '3 hours', p_agora, 'Nenhuma leitura nos últimos 30 dias');
  end if;
  if v_hotel is not null then
    select h.lido_em into v_em from public.pms_horas h where h.hotel_id = v_hotel order by h.lido_em desc limit 1;
    v := v || public.unidade_ficha_estado('hotel', 'Sistema do hotel (PMS)', v_em, interval '3 hours', p_agora, 'Ainda não foi lido');
    if v_caixa is null then
      select d.lido_em into v_em from public.pms_relatorio_dados d where d.hotel_id = v_hotel and d.chave = 11850 order by d.lido_em desc limit 1;
      v := v || public.unidade_ficha_estado('caixa', 'Caixa do restaurante (no sistema do hotel)', v_em, interval '15 hours', p_agora, 'Ainda não foi lido');
      select max(l.criado_em) into v_em from public.nfce_pms_leituras l where l.hotel_id = v_hotel and l.status = 'ok';
      v := v || public.unidade_ficha_estado('notas_do_caixa', 'Notas emitidas pelo restaurante', v_em, interval '36 hours', p_agora, 'Ainda não foram lidas');
    end if;
  end if;

  -- a leitura boa mais antiga entre os CNPJs da casa: se uma parou, aparece
  select min(x.em) into v_em from unnest(v_cnpjs) c cross join lateral (select n.created_at em from public.notas_execucoes n where n.empresa_cnpj = c and n.status in ('ok', 'sem_dados') order by n.created_at desc limit 1) x;
  v := v || public.unidade_ficha_estado('notas_compra', 'Notas de compra (NF-e)', v_em, interval '30 hours', p_agora, 'Esta empresa não é lida');
  select min(x.em) into v_em from unnest(v_cnpjs) c cross join lateral (select n.created_at em from public.nfse_execucoes n where n.empresa_cnpj = c and n.status in ('ok', 'sem_dados') order by n.created_at desc limit 1) x;
  v := v || public.unidade_ficha_estado('notas_servico', 'Notas de serviço (NFS-e)', v_em, interval '30 hours', p_agora, 'Esta empresa não é lida');
  select min(x.em) into v_em from unnest(v_cnpjs) c cross join lateral (select n.created_at em from public.cte_execucoes n where n.empresa_cnpj = c and n.status in ('ok', 'sem_dados') order by n.created_at desc limit 1) x;
  v := v || public.unidade_ficha_estado('fretes', 'Fretes (CT-e)', v_em, interval '6 hours', p_agora, 'Esta empresa não é lida');
  select min(x.em) into v_em from unnest(v_raizes) c join public.receita_empresas e on e.id = c and e.producao_ligada
  cross join lateral (select n.created_at em from public.receita_execucoes n where n.empresa_id = c and n.ambiente = 'producao' and n.status in ('ok', 'sem_dados') order by n.created_at desc limit 1) x;
  v := v || public.unidade_ficha_estado('receita', 'Receita Federal', v_em, interval '54 hours', p_agora, 'Esta empresa não está ligada à Receita');
  select min(x.em) into v_em from unnest(v_equipe) c join public.esocial_empresas e on e.id = c and e.leitura_automatica
  cross join lateral (select n.created_at em from public.esocial_execucoes n where n.empresa_id = c and n.ambiente = 1 and n.status in ('ok', 'sem_dados') order by n.created_at desc limit 1) x;
  -- o governo fecha a consulta do dia 1 ao 7 de cada mês
  v := v || public.unidade_ficha_estado('esocial', 'Registro da equipe (eSocial)', v_em, case when extract(day from v_dia) <= 9 then interval '13 days' else interval '5 days' end, p_agora, 'O Brasico não lê o eSocial desta empresa');
  -- um endereço lido em toda leitura: com ele o banco usa o índice em vez de varrer a tabela
  select min(b.lido_em) into v_em from public.fgts_bruto b where b.empregador = any(v_equipe) and b.caminho = '/certidao/api/pendencias';
  v := v || public.unidade_ficha_estado('fgts', 'FGTS Digital', v_em, null, p_agora, 'Nunca foi lido');
  if exists (select 1 from public.unidade_ids_externos e join public.escala_grupos g on g.local = e.codigo and g.arquivado_em is null
             join public.escala_membros m on m.grupo_id = g.id and m.cliente_id <> 0
             where e.sistema = 'escala_local' and e.unidade_id = p_unidade and e.ate is null) then
    select x.created_at into v_em from public.rhid_execucoes x where x.status = 'ok' and x.tipo in ('agora', 'batidas') order by x.created_at desc limit 1;
  else v_em := null; end if;
  v := v || public.unidade_ficha_estado('ponto', 'Relógio de ponto', v_em, interval '2 hours', p_agora, 'A casa não tem relógio de ponto');
  for r in select a.site, max(a.leitura) leitura, min(a.lida_em) em from public.unidade_ids_externos e join public.avaliacoes_fontes a on a.casa = e.codigo and a.ativa
           where e.sistema = 'avaliacoes' and e.unidade_id = p_unidade and e.ate is null group by a.site order by a.site loop
    v := v || public.unidade_ficha_estado('avaliacoes_' || r.site, 'Avaliações: ' || case r.site when 'google' then 'Google' when 'tripadvisor' then 'TripAdvisor' when 'booking' then 'Booking' when 'expedia' then 'Expedia' else r.site end,
      r.em, case when r.leitura = 'app' then null else interval '2 days' end, p_agora, 'Ainda não foi lido');
  end loop;
  return v;
end $$;

-- Tudo o que tem prazo na ficha montada: certificados, licenças, certidões e a convenção confirmada mais nova
create or replace function public.unidade_ficha_prazos(p_ficha jsonb)
returns table (chave text, bloco text, nome text, data date, renovar_ate date, situacao text, acao text, quem text, empresa_toda boolean)
language sql immutable set search_path to 'public' as $$
  select 'certificado:' || (e->>'cnpj'), 'empresas', 'Certificado digital · ' || (e->>'apelido'), (e#>>'{certificado,validade}')::date, null::date, 'em_vigor', 'Renovar o certificado antes do prazo.', 'Contador',
         jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.mesmo_cnpj == true)')
  from jsonb_array_elements(case when jsonb_typeof(p_ficha->'empresas') = 'array' then p_ficha->'empresas' else '[]' end) e where e#>>'{certificado,validade}' is not null
  union all
  select 'licenca:' || (l->>'id'), 'licencas', l->>'nome', (l->>'validade')::date, (l->>'renovar_ate')::date, l->>'situacao', l->>'proxima_acao', l->>'responsavel', (l->>'empresa_toda')::boolean
  from jsonb_array_elements(coalesce(p_ficha#>'{licencas,lista}', '[]')) l
  union all
  select case when (l->>'automatica')::boolean then 'certidao:federal:' || (l->>'raiz') else 'certidao:' || (l->>'id') end, 'fiscal', (l->>'nome') || coalesce(' · ' || (l->>'empresa'), ''),
         (l->>'validade')::date, (l->>'renovar_ate')::date, l->>'situacao', coalesce(l->>'proxima_acao', 'Resolver as pendências da empresa e tirar outra.'), coalesce(l->>'responsavel', 'Contador'),
         case when (l->>'automatica')::boolean then exists (select 1 from jsonb_array_elements(p_ficha#>'{fiscal,empresas}') e where e->>'raiz' = l->>'raiz' and jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.vende == true)'))
              else (l->>'empresa_toda')::boolean end
  from jsonb_array_elements(coalesce(p_ficha#>'{fiscal,certidoes}', '[]')) l
  union all
  (select 'convencao:' || (c->>'registro'), 'convencao', 'Convenção coletiva ' || (c->>'registro'), (c->>'fim')::date, null, 'em_vigor', 'Ver a convenção nova com o sindicato ou o contador.', 'Contador ou sindicato', false
   from jsonb_array_elements(coalesce(p_ficha#>'{convencao,lista}', '[]')) c where c->>'situacao' = 'confirmado' order by (c->>'fim')::date desc limit 1)
$$;

-- As partes em atraso de uma dívida, da maior para a menor. `reais` é o valor sem centavos, ajustado na maior para as partes
-- somarem o total do título. Guia que passou do vencimento conta como vencida, como no bloco fiscal.
create or replace function public.unidade_ficha_divida_partes(p_cnpj text, p_orgao text, p_dia date)
returns table (nome text, acordo boolean, valor numeric, reais numeric, textos text) language sql stable security definer set search_path to 'public' as $$
  with p as (
    select x.categoria, x.situacao = 'parcela_atraso' acordo, sum(x.total) valor, string_agg(x.detalhe, ' ') textos from public.fiscal_dividas x
    where x.cnpj = p_cnpj and x.orgao = p_orgao and x.arquivado_em is null and (x.situacao in ('vencido', 'parcela_atraso') or (x.situacao = 'a_vencer' and x.vencimento < p_dia))
    group by 1, 2
  )
  select categoria, acordo, valor, round(valor) + case when row_number() over (order by valor desc nulls last, categoria) = 1 then round(sum(valor) over ()) - sum(round(valor)) over () else 0 end, textos
  from p order by valor desc nulls last, categoria
$$;

-- Um alerta lido à mão pode repetir algo que a ficha já conta: devolve a chave dessa pendência, ou nulo quando o alerta é um
-- fato próprio. Na dúvida é nulo, e o alerta conta: ser do mesmo órgão não basta, precisa de uma prova no próprio texto.
--   certidão negada: o título começa em "Certidão", termina em "negada", e a casa tem UMA certidão negada daquela esfera
--   dívida sem pagar: o título termina em "sem pagamento", "em atraso" ou "em aberto", nada fala de cancelamento, cobrança
--     na Justiça, credenciamento etc., e o PRIMEIRO valor (ou número de documento) citado é o de uma parte em atraso dela
--   dívida ativa da União: o alerta, também só de falta de pagamento, tem uma frase que começa em "é o mesmo ... dívida ativa da União"
-- O alerta continua inteiro em fiscal.empresas[].alertas.
create or replace function public.unidade_ficha_alerta_coberto(p_alerta jsonb, p_empresa jsonb, p_certidoes jsonb, p_empresas int, p_dia date)
returns text language sql stable set search_path to 'public' as $$
  with a as (
    select p_alerta->>'orgao' orgao, btrim(p_alerta->>'titulo') titulo, p_alerta->>'detalhe' detalhe, p_alerta->>'nivel' nivel, concat_ws(' · ', p_alerta->>'titulo', p_alerta->>'detalhe') tudo
  ), b as (
    select a.*, titulo ~* '(com parcelas? em atraso|sem pagamento|em atraso|em aberto)$'
                and tudo !~* '(cancelad|rescindid|rescis|protest|execuç|executad|ajuiz|justiça|judicial|penhor|leilão|bloque|exclus|excluíd|suspens|suspend|inibid|intima|notifica|multa de|negad)' so_falta_pagar,
           (select x from regexp_matches(tudo, 'R\$ ?([0-9.]+)(?:,([0-9]+))?( mil\M| milh)?') x) dinheiro, substring(tudo from '\m[0-9]{8,}\M') documento
    from a
  ), c as (
    select b.*, v.valor, v.folga from b left join lateral (   -- "R$ 1,5 mil" vale 1.500, com folga de 100
      select (replace(dinheiro[1], '.', '') || '.' || coalesce(dinheiro[2], '0'))::numeric * u.vezes valor, u.vezes * power(10::numeric, -length(coalesce(dinheiro[2], ''))) folga
      from (select case when dinheiro[3] ~ 'milh' then 1000000 when dinheiro[3] is not null then 1000 else 1 end vezes) u where dinheiro[1] ~ '^[0-9]') v on true
  )
  select coalesce(
    (select 'certidao:' || min(l->>'id') from c, jsonb_array_elements(coalesce(p_certidoes, '[]')) l
     where p_empresas = 1 and c.titulo ~* '^([^:]{1,20}: )?certid(ão|ões)\M.*\mnegadas?$' and l->>'situacao' = 'negado' and (l->>'automatica')::boolean is not true
       and l->>'nome' ~* case c.orgao when 'Estado' then 'estadual' when 'Prefeitura' then 'municipal' when 'FGTS' then '(FGTS|CRF)' else '^$' end
     having count(*) = 1),
    -- o alerta não traz o CNPJ: só liga quando a casa tem um CNPJ só desta empresa
    (select 'divida:' || (d->>'cnpj') || ':' || (d->>'orgao') from c, jsonb_array_elements(coalesce(p_empresa->'dividas', '[]')) d
     where c.so_falta_pagar and c.tudo !~* 'dívida ativa' and jsonb_array_length(p_empresa->'cnpjs_da_casa') = 1 and (d->>'da_casa')::boolean and d->>'orgao' = c.orgao
       and (c.nivel <> 'erro' or (d->>'parcela_atrasada')::numeric > 0)   -- alerta grave não some dentro de uma pendência menos grave
       and exists (select 1 from public.unidade_ficha_divida_partes(d->>'cnpj', d->>'orgao', p_dia) p
                   where (c.folga <= c.valor * 0.002 and abs(p.valor - c.valor) < c.folga) or p.textos ~ ('\m' || c.documento || '\M')) limit 1),
    (select 'divida_ativa:' || (p_empresa->>'raiz') from c
     where c.so_falta_pagar and c.detalhe ~* '(^|· )é [oa] mesm[oa] [^·]{0,60}dívida ativa da União' and (p_empresa#>>'{federal,divida_ativa,inscricoes}')::int > 0))
$$;

-- O que falta e o que vence, calculado só do que a pessoa recebeu na ficha (por isso segue o mesmo corte por papel)
create or replace function public.unidade_ficha_pendencias(p_ficha jsonb, p_dia date)
returns jsonb language sql stable set search_path to 'public' as $$
  with empresas as (
    select e from jsonb_array_elements(case when jsonb_typeof(p_ficha->'empresas') = 'array' then p_ficha->'empresas' else '[]' end) e
  ), fisco as (   -- só existe para quem recebe o bloco fiscal
    select e, e->>'raiz' raiz, ' · ' || (e->>'apelido') de, jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.vende == true)') toda
    from jsonb_array_elements(coalesce(p_ficha#>'{fiscal,empresas}', '[]')) e
  ), alertas as (   -- os avisos lidos à mão nos portais: só estão na ficha de quem pode vê-los. `repete` = a pendência que já conta o mesmo fato
    select 'alerta:' || raiz || ':' || (o - 1) chave, e, raiz, toda, a, o,
           public.unidade_ficha_alerta_coberto(a, e, p_ficha#>'{fiscal,certidoes}', jsonb_array_length(p_ficha#>'{fiscal,empresas}'), p_dia) repete
    from fisco, jsonb_array_elements(coalesce(e->'alertas', '[]')) with ordinality z(a, o)
  ), prazos as (
    select p.*, case when p.situacao = 'dispensado' then null when p.situacao = 'negado' then 'negado' when p.data < p_dia or p.situacao = 'vencido' then 'vencido'
                     when p.data <= p_dia + j.dias or p.renovar_ate <= p_dia + j.dias then 'vence_em_breve' when p.situacao in ('em_andamento', 'a_confirmar') then p.situacao end tipo
    -- certidão de prefeitura, Estado ou FGTS dura 30 ou 60 dias e sai na hora: com 60 dias de aviso ficaria sempre vencendo
    from public.unidade_ficha_prazos(p_ficha) p cross join lateral (select case when p.chave ~ '^certidao:\d' then 15 else 60 end dias) j
  ), itens (chave, bloco, tipo, gravidade, titulo, detalhe, quem, data, empresa_toda) as (
    -- licenças, certidões, certificados e convenção: vencidos, negados, perto de vencer (60 dias; certidão comum, 15) ou ainda sem conclusão
    select p.chave, p.bloco, p.tipo, case when p.tipo in ('vencido', 'negado') or (p.tipo = 'vence_em_breve' and (p.data <= p_dia + 15 or p.renovar_ate < p_dia)) then 'urgente' else 'atencao' end,
           case p.tipo when 'negado' then 'Pedido negado: ' when 'vencido' then 'Vencido: ' when 'em_andamento' then 'Em andamento: ' when 'a_confirmar' then 'Confirmar: '
             else case when p.data = p_dia then 'Vence hoje: ' when p.data = p_dia + 1 then 'Vence amanhã: ' when p.data <= p_dia + 60 then 'Vence em ' || (p.data - p_dia) || ' dias: ' else 'Hora de renovar: ' end end || p.nome,
           -- pedido negado: os motivos (do alerta ou da anotação, que os de fora não recebem) e depois o que fazer
           case when p.tipo = 'negado' then coalesce(coalesce((select a.a->>'detalhe' from alertas a where a.repete = p.chave order by a.o limit 1),
             (select l->>'observacao' from jsonb_array_elements(coalesce(p_ficha#>'{fiscal,certidoes}', '[]') || coalesce(p_ficha#>'{licencas,lista}', '[]')) l where p.chave in ('certidao:' || (l->>'id'), 'licenca:' || (l->>'id')) and l->>'situacao' = 'negado' limit 1)) || coalesce(' ' || p.acao, ''), p.acao) else p.acao end,
           p.quem, case when p.tipo in ('vencido', 'vence_em_breve') then case when p.data <= p_dia + 60 then p.data else coalesce(p.renovar_ate, p.data) end end, p.empresa_toda
    from prazos p where p.tipo is not null
    union all
    select 'dado:' || (d->>'campo'), 'dados', d->>'situacao', case d->>'situacao' when 'falta' then 'atencao' else 'info' end,
           case d->>'situacao' when 'falta' then 'Falta: ' when 'velho' then 'Atualizar: ' else 'Confirmar: ' end || (d->>'nome'),
           coalesce(d->>'fonte', case d->>'situacao' when 'falta' then 'Ainda não foi informado.' when 'velho' then 'A informação é antiga: veja se ainda vale.' else 'Falta alguém confirmar se está certo.' end),
           d->>'quem_resolve', null::date, false
    from jsonb_array_elements(case when jsonb_typeof(p_ficha->'dados') = 'array' then p_ficha->'dados' else '[]' end) d where d->>'situacao' <> 'ok' and d->>'campo' <> 'anotacoes_internas'
    union all
    select 'convencao', 'convencao', p_ficha#>>'{convencao,situacao}', 'atencao', case p_ficha#>>'{convencao,situacao}' when 'falta' then 'Falta: ' else 'Confirmar: ' end || 'Convenção coletiva', p_ficha#>>'{convencao,texto}', 'Contador', null, false
    where p_ficha#>>'{convencao,situacao}' in ('falta', 'a_confirmar')
    union all
    select 'cadastro:' || (e->>'cnpj'), 'empresas', 'falta', 'atencao', 'Falta: Cadastro da Receita · ' || (e->>'apelido'), 'O CNPJ ainda não está na rotina que lê o cadastro todo mês.', 'Administradores', null,
           jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.mesmo_cnpj == true)') from empresas where jsonb_typeof(e->'cadastro') = 'null'
    union all
    select 'certificado:' || (e->>'cnpj'), 'empresas', 'falta', 'atencao', 'Falta: Certificado digital · ' || (e->>'apelido'), 'Sem o certificado, as notas da empresa não são lidas.', 'Contador', null,
           jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.mesmo_cnpj == true)') from empresas where jsonb_typeof(e->'certificado') = 'null'
    union all
    select 'papel:' || (e->>'cnpj') || ':' || (q->>'papel'), 'empresas', 'a_confirmar', 'info', 'Confirmar: ' || lower(q->>'texto') || ' · ' || (e->>'apelido'), 'O papel desta empresa na casa ainda não foi confirmado.', 'Contador', null, false
    from empresas, jsonb_array_elements(e->'papeis') q where (q->>'a_confirmar')::boolean

    -- impostos: as mesmas regras e a mesma gravidade da página Fiscal (components/Receita.tsx). Vencido não inclui o que está
    -- a vencer, em análise ou em discussão na Receita.
    union all
    select 'federal:' || raiz, 'fiscal', 'falta', 'info', 'Falta: Situação fiscal' || de, e#>>'{federal,motivo}', 'Administradores', null, toda from fisco where not (e#>>'{federal,lida}')::boolean
    union all
    select 'federal:' || raiz, 'fiscal', 'divida', case when (e#>>'{federal,simples_recente,meses}')::int > 0 then 'urgente' else 'atencao' end,
           public.unidade_ficha_reais((e#>>'{federal,vencido}')::numeric) || ' em débitos federais vencidos' || de,
           concat_ws(' ', case (e#>>'{federal,debitos}')::int when 0 then null when 1 then '1 débito em aberto na Receita.' else (e#>>'{federal,debitos}') || ' débitos em aberto na Receita.' end,
             case when (e#>>'{federal,divergencia_inss}')::numeric > 0 then 'Inclui ' || public.unidade_ficha_reais((e#>>'{federal,divergencia_inss}')::numeric) || ' de INSS declarado e não pago.' end,
             case when (e#>>'{federal,simples_recente,meses}')::int > 0 then public.unidade_ficha_reais((e#>>'{federal,simples_recente,valor}')::numeric) || ' são do Simples Nacional deste ano ou do ano passado: sem pagar nem parcelar, a empresa pode ser excluída do Simples.' end),
           'Contador', null, toda
    from fisco where (e#>>'{federal,vencido}')::numeric > 0
    union all
    select 'parcelamento:' || raiz, 'fiscal', 'parcela_atrasada', 'urgente',
           case when (e#>>'{federal,parcelamentos,maior_atraso}')::int >= 3 then 'Parcelamento pode ser rescindido: ' else '' end
             || case (e#>>'{federal,parcelamentos,parcelas_atrasadas}')::int when 1 then '1 parcela em atraso' else (e#>>'{federal,parcelamentos,parcelas_atrasadas}') || ' parcelas em atraso' end
             || case (e#>>'{federal,parcelamentos,com_atraso}')::int when 1 then ' no parcelamento federal' else ' em ' || (e#>>'{federal,parcelamentos,com_atraso}') || ' parcelamentos federais' end || de,
           concat_ws(' ', case when (e#>>'{federal,parcelamentos,valor_atrasado}')::numeric > 0 then public.unidade_ficha_reais((e#>>'{federal,parcelamentos,valor_atrasado}')::numeric) || ' em atraso.' end,
             case when (e#>>'{federal,parcelamentos,maior_atraso}')::int >= 3 then 'Já há um com 3 parcelas em atraso ou mais, e a lei rescinde com 3, seguidas ou não'
                  when (e#>>'{federal,parcelamentos,com_atraso}')::int = 1 then 'A terceira parcela em atraso, seguida ou não, rescinde o parcelamento'
                  else 'O mais atrasado tem ' || (e#>>'{federal,parcelamentos,maior_atraso}') || '. A terceira parcela em atraso, seguida ou não, rescinde o parcelamento' end
               || '.'),
           'Contador', null, toda
    from fisco where (e#>>'{federal,parcelamentos,com_atraso}')::int > 0
    union all
    select 'rescindido:' || raiz || ':' || x, 'fiscal', 'divida', 'urgente', 'Parcelamento do Simples rescindido em ' || to_char(x::date, 'DD/MM/YYYY') || de,
           'A Receita encerrou o parcelamento: o que faltava pagar voltou a ser cobrado inteiro. Ver com o contador se dá para parcelar de novo.', 'Contador', null::date, toda
    from fisco, jsonb_array_elements_text(coalesce(e#>'{federal,rescindidos}', '[]')) x
    union all
    select 'mensagem:' || raiz || ':' || (m->>'id'), 'fiscal', 'alerta', case when m->>'assunto' ~* '(intima|exclu|rescis|perder|cadin|malha)' then 'urgente' else 'atencao' end, 'Mensagem da Receita sem ler' || de,
           (m->>'assunto') || ' · enviada em ' || to_char((m->>'enviada')::date, 'DD/MM/YYYY') || coalesce(case when (m->>'ciencia')::date >= p_dia then ' · conta como lida a partir de ' else ' · conta como lida desde ' end || to_char((m->>'ciencia')::date, 'DD/MM/YYYY'), ''),
           'Contador', null::date, toda
    from fisco, jsonb_array_elements(coalesce(e#>'{federal,mensagens}', '[]')) m
    union all
    select 'divida_ativa:' || raiz, 'fiscal', 'divida_ativa', 'urgente',
           'Dívida ativa sem negociação: ' || case (e#>>'{federal,divida_ativa,inscricoes}')::int when 1 then '1 inscrição' else (e#>>'{federal,divida_ativa,inscricoes}') || ' inscrições' end || de,
           concat_ws(' ', case (e#>>'{federal,divida_ativa,na_justica}')::int when 0 then null when 1 then '1 já está na Justiça.' else (e#>>'{federal,divida_ativa,na_justica}') || ' já estão na Justiça.' end,
             (select 'Inclui: ' || string_agg(a.a->>'titulo', '; ' order by a.o) || '.' from alertas a where a.repete = 'divida_ativa:' || fisco.raiz),
             'Os valores ficam no Regularize da PGFN; negociar suspende a cobrança.'), 'Contador', null, toda
    from fisco where (e#>>'{federal,divida_ativa,inscricoes}')::int > 0
    union all
    select 'divida:' || (d->>'cnpj') || ':' || (d->>'orgao'), 'fiscal', case when (d->>'parcela_atrasada')::numeric > 0 then 'parcela_atrasada' else 'divida' end, case when (d->>'parcela_atrasada')::numeric > 0 then 'urgente' else 'atencao' end,
           public.unidade_ficha_reais((d->>'vencido')::numeric + (d->>'parcela_atrasada')::numeric) || ' em atraso '
             || case d->>'orgao' when 'Prefeitura' then 'na prefeitura' when 'Estado' then 'no Estado' when 'FGTS' then 'no FGTS' when 'PGFN' then 'na dívida ativa (PGFN)' else 'na Receita Federal' end || de,
           concat_ws(' ', (select 'São ' || string_agg(public.unidade_ficha_reais(p.reais) || case when p.acordo then ' de acordo com parcela atrasada (o atraso pode cancelar o acordo)' else ' de ' || p.nome end, ' e ') || '.'
                           from public.unidade_ficha_divida_partes(d->>'cnpj', d->>'orgao', p_dia) p where p.valor is not null having bool_or(p.acordo or p.nome <> d->>'orgao')),
             case when (d->>'sem_valor')::int > 0 then 'Há também ' || case (d->>'sem_valor')::int when 1 then '1 lançamento' else (d->>'sem_valor') || ' lançamentos' end || ' sem o valor.' end,
             'Lido em ' || to_char((d->>'data')::date, 'DD/MM/YYYY') || ': o que foi pago depois ainda aparece.'),
           'Contador', null, jsonb_path_exists(e->'compartilhada_com', '$[*] ? (@.vende == true && @.mesmo_cnpj == true)')
    from fisco, jsonb_array_elements(e->'dividas') d where (d->>'da_casa')::boolean and (d->>'vencido')::numeric + (d->>'parcela_atrasada')::numeric > 0
    union all
    select a.chave, 'fiscal', 'alerta', case a.a->>'nivel' when 'erro' then 'urgente' when 'atencao' then 'atencao' else 'info' end, a.a->>'titulo', a.a->>'detalhe', 'Contador', null,
           case when a.a->>'orgao' in ('Receita Federal', 'PGFN') then a.toda else jsonb_path_exists(a.e->'compartilhada_com', '$[*] ? (@.vende == true && @.mesmo_cnpj == true)') end
    from alertas a

    union all
    select 'equipe:registro', 'equipe', 'falta', 'atencao', 'Conferir: ' || (p_ficha#>>'{equipe,sem_registro}') || case when (p_ficha#>>'{equipe,sem_registro}')::int = 1 then ' pessoa' else ' pessoas' end || ' na escala sem registro',
           'Na Escala, mas fora do eSocial das empresas que o Brasico lê.', 'Contador', null, false
    where (p_ficha#>>'{equipe,sem_registro}')::int > 0
    union all
    select 'equipe:registro', 'equipe', 'falta', 'atencao', 'Falta: Registro da equipe', 'O Brasico não lê o eSocial da empresa desta casa: não dá para saber quem está registrado.', 'Contador', null, false
    where (p_ficha#>>'{equipe,registro_lido}')::boolean is false and (p_ficha#>>'{equipe,total}')::int > 0
    union all
    select 'site:' || lower(s), 'avaliacoes', 'falta', 'info', 'Falta: Perfil da casa no ' || s, 'Se a página já existe, ligar na tela Avaliações; se não existe, criar.', 'Gerente da casa', null, false from jsonb_array_elements_text(coalesce(p_ficha#>'{avaliacoes,falta}', '[]')) s
    union all
    select 'licencas:aviso', 'licencas', 'falta', 'atencao', 'Conferir: lista de licenças da página da unidade', p_ficha#>>'{licencas,aviso}', 'Administradores', null, false where p_ficha#>>'{licencas,aviso}' is not null
    union all
    select 'vendas:parado', 'vendas', 'parado', 'urgente', 'Sem venda há ' || (p_ficha#>>'{vendas,restaurante,ultimo_dia,dias_atras}') || ' dias no caixa', 'Conferir se a casa abriu e se o caixa está mandando as vendas.', 'Gerente da casa', (p_ficha#>>'{vendas,restaurante,ultimo_dia,dia}')::date, false
    where (p_ficha#>>'{vendas,restaurante,ultimo_dia,dias_atras}')::int > 3
    union all
    select 'sistema:' || (s->>'sistema'), 'sistemas', 'parado', 'atencao', 'Parado: ' || (s->>'nome'), s->>'texto', 'Administradores', null, false
    from jsonb_array_elements(case when jsonb_typeof(p_ficha->'sistemas') = 'array' then p_ficha->'sistemas' else '[]' end) s where s->>'situacao' = 'parado'
  )
  select coalesce(jsonb_agg(jsonb_build_object('chave', chave, 'bloco', bloco, 'tipo', tipo, 'grupo', case when tipo = 'vence_em_breve' then 'vence'
                              when tipo in ('vencido', 'negado', 'parado', 'divida', 'divida_ativa', 'parcela_atrasada') or (tipo = 'alerta' and gravidade = 'urgente') then 'acao' else 'falta' end,
                              'gravidade', gravidade, 'titulo', titulo, 'detalhe', detalhe, 'quem_resolve', quem, 'data', data, 'dias', data - p_dia, 'empresa_toda', coalesce(empresa_toda, false))
                            order by case gravidade when 'urgente' then 1 when 'atencao' then 2 else 3 end, data nulls last, titulo, chave), '[]') from itens i
  -- o alerta repetido só sai se a pendência que o conta está mesmo aqui
  where not exists (select 1 from alertas a join itens j on j.chave = a.repete where a.chave = i.chave)
$$;

-- Monta os blocos pedidos. Um bloco que falha vira aviso e não derruba os outros.
create or replace function public.unidade_ficha_montar(p_unidade text, p_papel text, p_ve text[], p_blocos text[])
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb := '{}'; v_avisos jsonb := '[]'; v_feitos text[] := '{}'; b text; r jsonb; v_agora timestamptz := public.unidade_ficha_agora();
        v_dia date := (v_agora at time zone 'America/Fortaleza')::date;
        v_aberta boolean := exists (select 1 from public.unidades u where u.id = p_unidade and (u.encerrada_em is null or u.encerrada_em > v_dia));
begin
  foreach b in array p_blocos loop
    if b in ('sistemas', 'pendencias') and not v_aberta then continue; end if;   -- casa encerrada é só arquivo
    begin
      r := case b
        when 'cadastro' then public.unidade_ficha_cadastro(p_unidade, p_papel, v_dia)
        when 'empresas' then public.unidade_ficha_empresas(p_unidade, p_ve, v_dia)
        when 'fiscal' then public.unidade_ficha_fiscal(p_unidade, p_papel, p_ve, v_dia)
        when 'licencas' then public.unidade_ficha_licencas(p_unidade, p_papel, v_dia)
        when 'dados' then public.unidade_ficha_dados(p_unidade, p_papel, v_dia)
        when 'convencao' then public.unidade_ficha_convencao(p_unidade, p_papel, v_dia)
        when 'feriados' then public.unidade_ficha_feriados(p_unidade, v_dia)
        when 'equipe' then public.unidade_ficha_equipe(p_unidade, p_papel, v_dia)
        when 'vendas' then public.unidade_ficha_vendas(p_unidade, v_agora)
        when 'avaliacoes' then public.unidade_ficha_avaliacoes(p_unidade, v_dia)
        when 'menus' then public.unidade_ficha_menus(p_unidade)
        when 'sistemas' then public.unidade_ficha_sistemas(p_unidade, v_agora)
        when 'pendencias' then public.unidade_ficha_pendencias(v, v_dia) end;
      v := v || jsonb_build_object(b, r);
      v_feitos := v_feitos || b;
    exception when others then
      v_avisos := v_avisos || (jsonb_build_object('bloco', b, 'texto', 'Esta parte não pôde ser lida agora. Tente de novo mais tarde.')
                               || case when p_papel = 'administrador' then jsonb_build_object('detalhe', sqlerrm) else '{}'::jsonb end);
    end;
  end loop;
  return jsonb_build_object('unidade', p_unidade, 'papel', p_papel, 'gerada_em', v_agora, 'blocos', to_jsonb(v_feitos), 'avisos', v_avisos) || v;
end $$;

-- ---------- o que a tela chama ----------

-- A ficha inteira de uma casa, já cortada para o papel de quem pede
create or replace function public.unidade_ficha(p_unidade text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_user uuid := public.acesso_usuario(); v_papel text; v_ve text[];
begin
  if v_user is null and session_user <> 'authenticator' then   -- SQL Editor e rotinas
    v_papel := 'administrador'; v_ve := array(select id from public.unidades);
  elsif public.unidade_pode_ver(p_unidade) then
    v_papel := public.unidade_papel_de(v_user, p_unidade); v_ve := public.unidades_do(v_user);
  end if;
  if v_papel is null or not exists (select 1 from public.unidades where id = p_unidade) then
    raise exception 'Você não tem acesso a esta casa.' using errcode = '42501';
  end if;
  return public.unidade_ficha_montar(p_unidade, v_papel, v_ve, public.unidade_ficha_blocos(v_papel));
end $$;

-- As casas que a pessoa enxerga, em resumo, para a tela de escolha. Cada número sai da mesma conta da ficha.
create or replace function public.unidades_fichas_lista()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_user uuid := public.acesso_usuario(); v_ve text[]; v_dia date := (public.unidade_ficha_agora() at time zone 'America/Fortaleza')::date;
  u record; f jsonb; v_papel text; v jsonb := '[]'; v_rest numeric; v_hotel numeric;
begin
  if v_user is null and session_user <> 'authenticator' then v_ve := array(select id from public.unidades);
  else v_ve := public.unidades_do(v_user); end if;
  for u in select x.id, x.ordem from public.unidades x where x.id = any(v_ve) order by x.ordem loop
    v_papel := case when v_user is null then 'administrador' else public.unidade_papel_de(v_user, u.id) end;
    f := public.unidade_ficha_montar(u.id, v_papel, v_ve, array(select b from unnest(public.unidade_ficha_blocos(v_papel)) with ordinality z(b, o) where b not in ('menus', 'feriados') order by o));
    v_rest := (f#>>'{vendas,restaurante,mes,total}')::numeric; v_hotel := (f#>>'{vendas,hotel,mes,receita}')::numeric;
    v := v || (jsonb_build_object('id', u.id, 'papel', v_papel, 'nome', f#>'{cadastro,nome}', 'nome_curto', f#>'{cadastro,nome_curto}', 'cidade', f#>'{cadastro,cidade}', 'uf', f#>'{cadastro,uf}',
                                  'partes', f#>'{cadastro,partes}', 'situacao', f#>'{cadastro,situacao}')
      || case when f ? 'equipe' then jsonb_build_object('equipe', f#>'{equipe,total}') else '{}'::jsonb end
      || case when f ? 'vendas' then jsonb_build_object('vendas_mes', jsonb_build_object('restaurante', v_rest, 'hotel', v_hotel, 'total', coalesce(v_rest, 0) + coalesce(v_hotel, 0),
                                                        'dias', coalesce((f#>>'{vendas,restaurante,mes,dias_fechados}')::int, 0), 'media_dia_restaurante', f#>'{vendas,restaurante,mes,media_dia}')) else '{}'::jsonb end
      || case when f ? 'pendencias' then jsonb_build_object('pendencias', jsonb_array_length(f->'pendencias'),
           'urgentes', (select count(*) from jsonb_array_elements(f->'pendencias') p where p->>'gravidade' = 'urgente'),
           'contagem', (select jsonb_build_object('acao', count(*) filter (where p->>'grupo' = 'acao'), 'vence', count(*) filter (where p->>'grupo' = 'vence'), 'falta', count(*) filter (where p->>'grupo' = 'falta'))
                        from jsonb_array_elements(f->'pendencias') p),
           'proxima_validade', (select jsonb_build_object('nome', p.nome, 'data', p.data, 'dias', p.data - v_dia) from public.unidade_ficha_prazos(f) p
                                where p.data >= v_dia and p.situacao not in ('dispensado', 'negado') order by p.data, p.nome limit 1)) else '{}'::jsonb end);
  end loop;
  return v;
end $$;

-- Grava um campo digitado (só administrador). O valor anterior fica em unidades_historico.
-- O que não vier (fonte, quem resolve, interno) fica como estava; '' limpa a fonte e quem resolve.
create or replace function public.unidade_dado_salvar(p_unidade text, p_campo text, p_valor text, p_situacao text default 'ok', p_fonte text default null,
  p_conferido_em date default null, p_quem_resolve text default null, p_interno boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_valor text := nullif(btrim(p_valor), ''); v_user uuid := public.acesso_usuario(); v_linha public.unidade_dados;
begin
  if not (public.acesso_eh_admin(v_user) or (v_user is null and session_user <> 'authenticator')) then
    raise exception 'Só um administrador muda a ficha das casas.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.unidades where id = p_unidade) then raise exception 'Casa não encontrada: %.', p_unidade; end if;
  if not exists (select 1 from public.unidade_campos where campo = p_campo) then raise exception 'Campo não encontrado: %.', p_campo; end if;
  if coalesce(p_situacao, '') not in ('ok', 'velho', 'falta', 'a_confirmar') then raise exception 'Situação inválida. Use ok, velho, falta ou a_confirmar.'; end if;
  if p_conferido_em > (now() at time zone 'America/Fortaleza')::date or p_conferido_em < '2000-01-01' then raise exception 'A data da conferência tem de ser hoje ou antes.'; end if;
  if p_situacao = 'falta' and v_valor is not null then raise exception 'Se falta, deixe o valor vazio. Se já sabe o valor, use "a_confirmar".'; end if;
  if p_situacao <> 'falta' and v_valor is null then raise exception 'Escreva o valor ou marque como "falta".'; end if;
  insert into public.unidade_dados as d (unidade_id, campo, valor, situacao, fonte, conferido_em, quem_resolve, interno)
  values (p_unidade, p_campo, v_valor, p_situacao, nullif(btrim(p_fonte), ''), coalesce(p_conferido_em, case when p_situacao = 'ok' then (now() at time zone 'America/Fortaleza')::date end),
          nullif(btrim(p_quem_resolve), ''), coalesce(p_interno, false))
  on conflict (unidade_id, campo) do update set valor = excluded.valor, situacao = excluded.situacao, conferido_em = excluded.conferido_em,
    fonte = case when p_fonte is null then d.fonte else excluded.fonte end, quem_resolve = case when p_quem_resolve is null then d.quem_resolve else excluded.quem_resolve end,
    interno = coalesce(p_interno, d.interno)
  returning * into v_linha;
  return to_jsonb(v_linha);
end $$;

-- Cria (p_id nulo) ou muda uma licença ou certidão. p_dados traz só o que muda; '' limpa o campo. Só administrador.
create or replace function public.unidade_licenca_salvar(p_unidade text, p_dados jsonb, p_id bigint default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  c_campos constant text[] := array['tipo', 'ordem', 'nome', 'orgao', 'situacao', 'responsavel', 'numero', 'detalhes', 'emitido_em', 'validade', 'renovar_ate',
                                    'exibir_no_local', 'proxima_acao', 'arquivo', 'observacao', 'fonte', 'empresa_toda'];
  v_user uuid := public.acesso_usuario(); v public.unidade_licencas; v_dados jsonb; v_ruim text;
begin
  if not (public.acesso_eh_admin(v_user) or (v_user is null and session_user <> 'authenticator')) then
    raise exception 'Só um administrador muda a ficha das casas.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_dados) is distinct from 'object' then raise exception 'Nada para gravar.'; end if;
  select string_agg(k, ', ') into v_ruim from jsonb_object_keys(p_dados) k where k <> all(c_campos);
  if v_ruim is not null then raise exception 'Campo não encontrado: %.', v_ruim; end if;
  select coalesce(jsonb_object_agg(key, case when jsonb_typeof(value) = 'string' and btrim(value #>> '{}') = '' then 'null'::jsonb
                                             when jsonb_typeof(value) = 'string' then to_jsonb(btrim(value #>> '{}')) else value end), '{}') into v_dados from jsonb_each(p_dados);
  -- "01/02/2027" viraria 2 de janeiro, e "infinity" não é validade de papel nenhum
  if exists (select 1 from jsonb_each_text(v_dados) where key in ('emitido_em', 'validade', 'renovar_ate') and value !~ '^\d{4}-\d{2}-\d{2}$') then
    raise exception 'Data inválida. Use datas como 2027-01-31.'; end if;
  if p_id is null then
    if not exists (select 1 from public.unidades where id = p_unidade) then raise exception 'Casa não encontrada: %.', p_unidade; end if;
    v.unidade_id := p_unidade; v.tipo := 'licenca'; v.ordem := 0; v.situacao := 'a_confirmar'; v.exibir_no_local := false; v.empresa_toda := false;
  else
    select * into v from public.unidade_licencas where id = p_id and unidade_id = p_unidade for update;
    if not found then raise exception 'Licença não encontrada nesta casa.'; end if;
  end if;
  begin
    v := jsonb_populate_record(v, v_dados);
  exception when data_exception then raise exception 'Data ou número inválido. Use datas como 2027-01-31.'; end;
  if v.nome is null then raise exception 'Escreva o nome da licença ou certidão.'; end if;
  if coalesce(v.tipo, '') not in ('licenca', 'certidao') then raise exception 'Tipo inválido. Use licenca ou certidao.'; end if;
  if coalesce(v.situacao, '') not in ('em_vigor', 'provisorio', 'em_andamento', 'a_confirmar', 'vencido', 'negado', 'dispensado') then
    raise exception 'Situação inválida. Use em_vigor, provisorio, em_andamento, a_confirmar, vencido, negado ou dispensado.'; end if;
  if v.tipo = 'licenca' and public.unidade_licencas_de_fora(p_unidade) is not null then
    raise exception 'As licenças desta casa ficam na página da unidade: mude lá, para não existirem duas listas.'; end if;
  if exists (select 1 from public.unidade_licencas l where l.unidade_id = p_unidade and l.tipo = v.tipo and l.nome = v.nome and l.id is distinct from p_id) then
    raise exception 'Esta casa já tem "%". Mude a que existe.', v.nome; end if;
  if p_id is null then
    insert into public.unidade_licencas (unidade_id, tipo, ordem, nome, orgao, situacao, responsavel, numero, detalhes, emitido_em, validade, renovar_ate, exibir_no_local, proxima_acao, arquivo, observacao, fonte, empresa_toda)
    values (v.unidade_id, v.tipo, coalesce(v.ordem, 0), v.nome, v.orgao, v.situacao, v.responsavel, v.numero, v.detalhes, v.emitido_em, v.validade, v.renovar_ate, coalesce(v.exibir_no_local, false), v.proxima_acao, v.arquivo, v.observacao, v.fonte, coalesce(v.empresa_toda, false))
    returning * into v;
  else
    update public.unidade_licencas l set tipo = v.tipo, ordem = coalesce(v.ordem, 0), nome = v.nome, orgao = v.orgao, situacao = v.situacao, responsavel = v.responsavel, numero = v.numero, detalhes = v.detalhes,
      emitido_em = v.emitido_em, validade = v.validade, renovar_ate = v.renovar_ate, exibir_no_local = coalesce(v.exibir_no_local, false), proxima_acao = v.proxima_acao, arquivo = v.arquivo, observacao = v.observacao, fonte = v.fonte, empresa_toda = coalesce(v.empresa_toda, false)
    where l.id = p_id returning * into v;
  end if;
  return to_jsonb(v);
end $$;

-- ---------- portas ----------
-- Tudo fechado na API; só as quatro que a tela chama ficam abertas para quem entra
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and (p.proname like 'unidade\_ficha%' or p.proname in ('unidades_fichas_lista', 'unidade_papel_de', 'unidade_sitfis_ler', 'unidade_licencas_de_fora', 'unidade_dado_salvar', 'unidade_licenca_salvar')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.unidade_ficha(text), public.unidades_fichas_lista(),
  public.unidade_dado_salvar(text, text, text, text, text, date, text, boolean), public.unidade_licenca_salvar(text, jsonb, bigint) to authenticated;
