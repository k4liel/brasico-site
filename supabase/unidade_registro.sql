-- Registro da equipe por casa (30/12/2026, pedido do dono: "criar a possibilidade de registrar a equipe para o meu usuário").
-- Página Casas → Equipe: quem trabalha na casa, o vínculo (CLT ou PJ) e a empresa em que é registrado. Onde o Brasico lê o eSocial, a empresa vem de lá
-- e não se digita. Pessoa nova entra na Escala e, em João Pessoa, também no cadastro da Camila: as mesmas pessoas, sem lista à parte.
-- Só entra quem está em `unidade_registro_quem` (o dono, em teste); as outras telas não mudam. Nunca guarda CPF nem salário. Nada se apaga. Pode rodar de novo.

create table if not exists public.unidade_registro_quem (user_id uuid primary key references auth.users(id), desde timestamptz not null default now());
create table if not exists public.unidade_registros (
  cliente_id bigint not null, pessoa_id bigint not null,  -- a pessoa, como na Escala (0 = fora do ponto, escala_extras)
  unidade_id text not null references public.unidades(id),
  vinculo text not null default 'a definir' check (vinculo in ('CLT', 'PJ', 'a definir')),  -- as palavras do cadastro da Camila
  empresa_cnpj text check (empresa_cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'), empresa_nome text check (length(empresa_nome) <= 120),
  carteira_em date,
  ficha_id int,  -- a mesma pessoa no cadastro da área da casa (colaboradores.id)
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  primary key (cliente_id, pessoa_id)
);
create index if not exists unidade_registros_casa on public.unidade_registros (unidade_id);
alter table public.unidade_registro_quem enable row level security;
alter table public.unidade_registros enable row level security;  -- sem regra nenhuma: só as funções leem e gravam
revoke all on public.unidade_registro_quem, public.unidade_registros from public, anon, authenticated;
create or replace trigger acesso_guarda before insert or update or delete on public.unidade_registros for each row execute function public.unidades_guarda();
create or replace trigger acesso_guarda before insert or update or delete on public.unidade_registro_quem for each row execute function public.unidades_guarda();
create or replace trigger unidade_registros_historico after insert or update on public.unidade_registros for each row execute function public.unidades_historico_gravar();
create or replace trigger unidade_registros_sem_exclusao before delete on public.unidade_registros for each row execute function public.bloquear_exclusao();
create or replace trigger unidade_registros_sem_truncate before truncate on public.unidade_registros for each statement execute function public.bloquear_exclusao();

create or replace function public.unidade_registro_pode() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(public.acesso_eh_admin(auth.uid()) and exists (select 1 from public.unidade_registro_quem q where q.user_id = auth.uid()), false)
$$;
create or replace function public.unidade_registro_exigir(p_unidade text) returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.unidade_registro_pode() then raise exception 'O registro da equipe ainda não está liberado para o seu login.' using errcode = '42501'; end if;
  if not exists (select 1 from public.unidades where id = p_unidade and encerrada_em is null) then raise exception 'Casa não encontrada.'; end if;
end $$;

-- As pessoas do cadastro da área da casa (hoje só João Pessoa), pelo motor dela e sem o login de quem abriu (regra de unidades_ficha.sql)
create or replace function public.unidade_registro_da_area(p_unidade text)
returns table (id int, nome text, vinculo text, carteira_em date, saiu boolean) language plpgsql security definer set search_path to 'public' as $$
declare v_area text; v_login jsonb; v_r jsonb;
begin
  select 'op_' || replace(e.codigo, '-', '_') into v_area from public.unidade_ids_externos e where e.sistema = 'operacao' and e.unidade_id = p_unidade and e.ate is null limit 1;
  if v_area is null or to_regclass(format('%I.colaboradores', v_area)) is null then return; end if;
  v_login := public.op_login_esconder();
  execute format('select %I.__executar($1)', v_area || '_motor') into v_r using format(
    $f$select c.id::int id, c.nome::text nome, c.vinculo::text vinculo, c.ctps_assinada_em::date ctps, (c.situacao_contratual::text = 'desligado' or c.etapa::text = 'encerrado') saiu from %I.colaboradores c where not c.arquivado$f$, v_area);
  perform public.op_login_devolver(v_login);
  return query select x.id, left(x.nome, 200), case when x.vinculo in ('CLT', 'PJ') then x.vinculo else 'a definir' end, x.ctps, coalesce(x.saiu, false)
    from jsonb_to_recordset(coalesce(v_r->'linhas', '[]')) x(id int, nome text, vinculo text, ctps date, saiu boolean) where x.id is not null;
end $$;

create or replace function public.unidade_registro_nome(p text) returns text language sql immutable set search_path to 'public' as $$
  select btrim(regexp_replace(public.busca_norm(p), '\s+', ' ', 'g'))
$$;

-- A equipe da casa com o registro de cada um. Nulo = quem abriu não tem esta parte (a tela não mostra nada).
-- origem: esocial (lido do governo, não se muda aqui) · digitado
create or replace function public.unidade_registro_lista(p_unidade text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_local text; v_ficha boolean; v jsonb;
begin
  if not public.unidade_registro_pode() then return null; end if;
  perform public.unidade_registro_exigir(p_unidade);
  select e.codigo into v_local from public.unidade_ids_externos e where e.sistema = 'escala_local' and e.unidade_id = p_unidade and e.ate is null limit 1;
  v_ficha := exists (select 1 from public.unidade_ids_externos e where e.sistema = 'operacao' and e.unidade_id = p_unidade and e.ate is null
                     and to_regclass(format('%I.colaboradores', 'op_' || replace(e.codigo, '-', '_'))) is not null);
  with area as materialized (select * from public.unidade_registro_da_area(p_unidade)),
  gente as materialized (
    select p.cliente_id cli, p.pessoa_id pes, p.nome, p.cargo, p.setor, false saiu from public.unidade_ficha_pessoas(p_unidade) p
    union all
    select 0, x.id, x.nome, x.cargo, x.setor, true from public.escala_extras x where x.local = v_local and x.situacao = 'fora' and x.empresa_id = 'terceiro'
  ), tudo as (
    select g.*, r.empresa_cnpj, r.empresa_nome, a.id ficha_id, coalesce(a.nome, g.nome) nome_certo, coalesce(a.vinculo, r.vinculo, 'a definir') vinculo,
      coalesce(a.carteira_em, r.carteira_em) carteira_em, a.carteira_em is not null da_ficha, x.empresa_id = 'terceiro' as muda, t.empresa_id raiz, t.admissao
    from gente g
    left join public.unidade_registros r on r.cliente_id = g.cli and r.pessoa_id = g.pes
    left join public.escala_extras x on g.cli = 0 and x.id = g.pes
    left join public.rhid_pessoas h on g.cli <> 0 and h.cliente_id = g.cli and h.id = g.pes
    left join lateral (select t.empresa_id, t.admissao from public.esocial_trabalhadores t where t.cpf = coalesce(nullif(h.cpf, ''), x.cpf) and t.ativo order by t.admissao desc nulls last limit 1) t on true
    left join lateral (select a.* from area a where a.id = r.ficha_id or (r.ficha_id is null and public.unidade_registro_nome(a.nome) = public.unidade_registro_nome(g.nome)) limit 1) a on true
  )
  select jsonb_build_object('ficha', v_ficha,
    'setores', (select coalesce(jsonb_agg(s.setor order by s.p, s.setor), '[]') from (select g.setor, coalesce(min(o.posicao), 999) p from public.escala_grupos g
      left join public.escala_setores_ordem o on o.local = g.local and o.setor = g.setor where g.local = v_local and g.arquivado_em is null and g.setor not in ('', 'Afastados') group by g.setor) s),
    'empresas', (select coalesce(jsonb_agg(jsonb_build_object('cnpj', e.cnpj, 'nome', e.nome) order by e.n, e.nome), '[]') from (
      select distinct on (z.cnpj) z.* from (
        select ue.cnpj, oe.nome, case ue.papel when 'registra_equipe' then 0 else 1 end n from public.unidade_empresas ue join public.organizacao_empresas oe on oe.cnpj = ue.cnpj and oe.situacao = 'ativa'
          where ue.unidade_id = p_unidade and ue.ate is null
        union all select r.empresa_cnpj, coalesce(r.empresa_nome, r.empresa_cnpj), 2 from public.unidade_registros r where r.unidade_id = p_unidade and r.empresa_cnpj is not null) z order by z.cnpj, z.n) e),
    'pessoas', (select coalesce(jsonb_agg(jsonb_build_object('id', t.cli || ':' || t.pes, 'nome', t.nome_certo, 'cargo', coalesce(t.cargo, ''), 'setor', t.setor, 'saiu', t.saiu, 'muda', coalesce(t.muda, false),
        'origem', case when t.raiz is not null then 'esocial' else 'digitado' end,
        'vinculo', case when t.raiz is not null then 'CLT' else t.vinculo end,
        'empresa_cnpj', case when t.raiz is null then t.empresa_cnpj end,
        'empresa', case when t.raiz is not null then coalesce((select oe.nome from public.organizacao_empresas oe where left(oe.cnpj, 8) = t.raiz order by oe.cnpj limit 1), t.raiz)
                        else coalesce(t.empresa_nome, t.empresa_cnpj) end,
        'carteira_em', case when t.raiz is not null then t.admissao else t.carteira_em end, 'carteira_da_ficha', t.da_ficha, 'ficha_id', t.ficha_id) order by t.setor, t.nome_certo), '[]') from tudo t)) into v;
  return v;
end $$;

-- Muda a pessoa no cadastro da área da casa, sem perder os outros campos (a função de lá troca o registro inteiro)
create or replace function public.unidade_registro_na_area(p_unidade text, p_ficha int, p_muda jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare v jsonb;
begin
  v := public.unidade_area(p_unidade, 'api_colaborador', jsonb_build_object('id', p_ficha))->'colaborador';
  if v->>'id' is null then raise exception 'A ficha desta pessoa não foi encontrada em Pessoas.'; end if;
  if v @> p_muda then return; end if;
  perform public.unidade_area(p_unidade, 'api_colaborador_salvar', v || p_muda);
end $$;

-- Setor da Escala → setor do cadastro de lá (que tem menos nomes)
create or replace function public.unidade_registro_setor(p text) returns text language sql immutable set search_path to 'public' as $$
  select case p when 'Hostess' then 'Salão' when 'Limpeza' then 'Serviços' when 'Vigias' then 'Serviços' else p end
$$;

-- Vínculo, empresa e carteira de uma pessoa (uso interno, já conferido)
create or replace function public.unidade_registro_gravar(p_unidade text, p_cli bigint, p_pes bigint, p_ficha int, p_vinculo text, p_cnpj text, p_empresa text, p_carteira date)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_cnpj text := nullif(upper(regexp_replace(coalesce(p_cnpj, ''), '[^0-9A-Za-z]', '', 'g')), ''); v_nome text;
begin
  if coalesce(p_vinculo, '') not in ('CLT', 'PJ', 'a definir') then raise exception 'Escolha o vínculo.'; end if;
  if v_cnpj is not null and v_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$' then raise exception 'O CNPJ precisa ter 14 posições.'; end if;
  if p_carteira > (now() at time zone 'America/Fortaleza')::date + 60 or p_carteira < '1980-01-01' then raise exception 'Confira a data da carteira.'; end if;
  v_nome := coalesce((select nome from public.organizacao_empresas where cnpj = v_cnpj), nullif(btrim(p_empresa), ''));
  if v_cnpj is not null and v_nome is null then raise exception 'Escreva o nome da empresa.'; end if;
  insert into public.unidade_registros as r (cliente_id, pessoa_id, unidade_id, vinculo, empresa_cnpj, empresa_nome, carteira_em, ficha_id, atualizado_por)
  values (p_cli, p_pes, p_unidade, p_vinculo, v_cnpj, case when v_cnpj is not null then v_nome end, case when p_vinculo = 'CLT' then p_carteira end, p_ficha, auth.uid())
  on conflict (cliente_id, pessoa_id) do update set unidade_id = excluded.unidade_id, vinculo = excluded.vinculo, empresa_cnpj = excluded.empresa_cnpj, empresa_nome = excluded.empresa_nome,
    carteira_em = excluded.carteira_em, ficha_id = coalesce(excluded.ficha_id, r.ficha_id), atualizado_em = now(), atualizado_por = auth.uid()
  where (r.unidade_id, r.vinculo, r.empresa_cnpj, r.empresa_nome, r.carteira_em, r.ficha_id) is distinct from
        (excluded.unidade_id, excluded.vinculo, excluded.empresa_cnpj, excluded.empresa_nome, excluded.carteira_em, coalesce(excluded.ficha_id, r.ficha_id));
end $$;

-- A pessoa da lista, ou erro. Quem vem do eSocial só se muda no governo.
create or replace function public.unidade_registro_um(p_unidade text, p_id text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v jsonb;
begin
  select x into v from jsonb_array_elements(public.unidade_registro_lista(p_unidade)->'pessoas') x where x->>'id' = p_id;
  if v is null then raise exception 'Esta pessoa não está mais na equipe desta casa. Atualize a página.'; end if;
  return v;
end $$;

-- Inclui (sem id) ou muda uma pessoa. p_dados: id, nome, cargo, setor, vinculo, empresa_cnpj, empresa_nome, carteira_em
create or replace function public.unidade_registro_salvar(p_unidade text, p_dados jsonb) returns text language plpgsql security definer set search_path to 'public' as $$
declare
  v_id text := nullif(p_dados->>'id', ''); v_um jsonb; v_cli bigint := 0; v_pes bigint; v_ficha int; v_local text; v_setores jsonb; v_lista jsonb;
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g')); v_cargo text := btrim(coalesce(p_dados->>'cargo', ''));
  v_setor text := btrim(coalesce(p_dados->>'setor', '')); v_vinculo text := coalesce(p_dados->>'vinculo', 'a definir'); v_carteira date := nullif(p_dados->>'carteira_em', '')::date; v_x public.escala_extras;
begin
  perform public.unidade_registro_exigir(p_unidade);
  perform pg_advisory_xact_lock(hashtext('unidade_registro:' || p_unidade));
  v_lista := public.unidade_registro_lista(p_unidade);
  select e.codigo into v_local from public.unidade_ids_externos e where e.sistema = 'escala_local' and e.unidade_id = p_unidade and e.ate is null limit 1;
  if v_local is null then raise exception 'Esta casa ainda não está na Escala.'; end if;
  if v_id is not null then
    v_um := public.unidade_registro_um(p_unidade, v_id);
    if v_um->>'origem' = 'esocial' then raise exception 'O registro desta pessoa é lido do eSocial. Não se muda aqui.'; end if;
    v_cli := split_part(v_id, ':', 1)::bigint; v_pes := split_part(v_id, ':', 2)::bigint;
  end if;
  if v_id is null or (v_um->>'muda')::boolean then
    if length(v_nome) < 5 or position(' ' in v_nome) = 0 then raise exception 'Escreva o nome completo.'; end if;
    if length(v_nome) > 120 or length(v_cargo) > 80 then raise exception 'O nome ou o cargo está comprido demais.'; end if;
    if v_cargo = '' then raise exception 'Escreva o cargo.'; end if;
    if not v_lista->'setores' ? v_setor then raise exception 'Escolha o setor.'; end if;
    if exists (select 1 from jsonb_array_elements(v_lista->'pessoas') x where x->>'id' is distinct from v_id and public.unidade_registro_nome(x->>'nome') = public.unidade_registro_nome(v_nome)) then
      raise exception 'Já existe alguém com este nome na equipe desta casa, trabalhando ou em Saíram.'; end if;
  end if;
  -- a mesma pessoa no cadastro da área (João Pessoa): pela ligação guardada ou pelo nome
  v_ficha := case when v_id is not null then (v_um->>'ficha_id')::int
    else (select a.id from public.unidade_registro_da_area(p_unidade) a where public.unidade_registro_nome(a.nome) = public.unidade_registro_nome(v_nome) limit 1) end;

  if v_id is null then
    v_pes := public.escala_pessoa_nova(v_nome, v_cargo, v_local, v_setor);
    if (v_lista->>'ficha')::boolean and v_ficha is null then
      v_ficha := (public.unidade_area(p_unidade, 'api_colaborador_salvar', jsonb_build_object('nome', v_nome, 'cargo', v_cargo, 'setor', public.unidade_registro_setor(v_setor), 'vinculo', v_vinculo))->>'id')::int;
    end if;
  elsif (v_um->>'muda')::boolean then
    select * into v_x from public.escala_extras where id = v_pes;
    if (v_x.nome, v_x.cargo) is distinct from (upper(v_nome), v_cargo) then
      update public.escala_extras set nome = upper(v_nome), cargo = v_cargo, atualizado_em = now(), atualizado_por = auth.uid() where id = v_pes; end if;
    if v_x.setor <> v_setor then
      if (v_um->>'saiu')::boolean then update public.escala_extras set setor = v_setor where id = v_pes;
      else perform public.escala_contratado_definir(v_x.empresa_id, v_x.cpf, 'na_escala', v_local, v_setor); end if;
    end if;
  end if;
  if v_ficha is not null and (v_id is null or (v_um->>'muda')::boolean) then
    perform public.unidade_registro_na_area(p_unidade, v_ficha, jsonb_build_object('nome', v_nome, 'cargo', v_cargo, 'vinculo', v_vinculo)
      || case when v_um->>'setor' is distinct from v_setor then jsonb_build_object('setor', public.unidade_registro_setor(v_setor)) else '{}'::jsonb end);
  end if;
  -- a data que já está na ficha da pessoa vale sobre a digitada aqui
  if (v_um->>'carteira_da_ficha')::boolean then v_carteira := (v_um->>'carteira_em')::date; end if;
  perform public.unidade_registro_gravar(p_unidade, v_cli, v_pes, v_ficha, v_vinculo, p_dados->>'empresa_cnpj', p_dados->>'empresa_nome', v_carteira);
  return v_cli || ':' || v_pes;
end $$;

-- A mesma empresa para várias pessoas de uma vez. p_vinculo nulo = cada um fica com o que já tem.
create or replace function public.unidade_registro_varios(p_unidade text, p_ids text[], p_vinculo text, p_cnpj text, p_empresa text) returns int language plpgsql security definer set search_path to 'public' as $$
declare v jsonb; v_ficha int; n int := 0; v_vinculo text;
begin
  perform public.unidade_registro_exigir(p_unidade);
  perform pg_advisory_xact_lock(hashtext('unidade_registro:' || p_unidade));
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Escolha as pessoas.'; end if;
  if coalesce(btrim(p_cnpj), '') = '' then raise exception 'Escolha a empresa.'; end if;
  for v in select x from jsonb_array_elements(public.unidade_registro_lista(p_unidade)->'pessoas') x where x->>'id' = any(p_ids) loop
    if v->>'origem' = 'esocial' then continue; end if;
    v_ficha := (v->>'ficha_id')::int;
    v_vinculo := coalesce(p_vinculo, v->>'vinculo');
    if v_ficha is not null and v_vinculo <> v->>'vinculo' then perform public.unidade_registro_na_area(p_unidade, v_ficha, jsonb_build_object('vinculo', v_vinculo)); end if;
    perform public.unidade_registro_gravar(p_unidade, split_part(v->>'id', ':', 1)::bigint, split_part(v->>'id', ':', 2)::bigint, v_ficha, v_vinculo, p_cnpj, p_empresa, (v->>'carteira_em')::date);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nenhuma dessas pessoas pode ser mudada aqui. Atualize a página.'; end if;
  return n;
end $$;

-- Saiu da casa: some da Escala e, em João Pessoa, fica como desligado na ficha. p_voltar desfaz.
create or replace function public.unidade_registro_saida(p_unidade text, p_id text, p_voltar boolean default false) returns void language plpgsql security definer set search_path to 'public' as $$
declare v jsonb; v_x public.escala_extras; v_ficha int;
begin
  perform public.unidade_registro_exigir(p_unidade);
  perform pg_advisory_xact_lock(hashtext('unidade_registro:' || p_unidade));
  v := public.unidade_registro_um(p_unidade, p_id);
  if not (v->>'muda')::boolean then raise exception 'Esta pessoa bate ponto ou está no eSocial: a saída vem de lá.'; end if;
  if (v->>'saiu')::boolean = not p_voltar then return; end if;
  select * into v_x from public.escala_extras where id = split_part(p_id, ':', 2)::bigint;
  perform public.escala_contratado_definir(v_x.empresa_id, v_x.cpf, case when p_voltar then 'na_escala' else 'fora' end, v_x.local, v_x.setor);
  v_ficha := (v->>'ficha_id')::int;
  if v_ficha is not null then
    perform public.unidade_registro_na_area(p_unidade, v_ficha, jsonb_build_object('situacao_contratual',
      case when not p_voltar then 'desligado' when v->>'vinculo' = 'PJ' or v->>'carteira_em' is not null then 'ativo' else 'admissao_em_preparacao' end));
  end if;
end $$;

-- A ficha da casa passa a contar o que foi informado aqui: PJ com empresa, ou CLT com empresa e carteira, está registrado.
-- E a empresa "a confirmar" fica confirmada enquanto houver alguém registrado nela.
do $$
declare v text := pg_get_functiondef('public.unidade_ficha_pessoas(text)'::regprocedure);
begin
  if position('unidade_registros' in v) = 0 then
    if position('p.doc in (select t.cpf from public.esocial_trabalhadores t where t.ativo), p.cli' in v) = 0 then raise exception 'unidade_ficha_pessoas mudou: confira antes'; end if;
    execute replace(v, 'p.doc in (select t.cpf from public.esocial_trabalhadores t where t.ativo), p.cli',
      'p.doc in (select t.cpf from public.esocial_trabalhadores t where t.ativo) or exists (select 1 from public.unidade_registros z where z.cliente_id = p.cli and z.pessoa_id = p.pes and z.empresa_cnpj is not null and (z.vinculo = ''PJ'' or z.carteira_em is not null)), p.cli');
  end if;
  v := pg_get_functiondef('public.unidade_ficha_equipe(text, text, date)'::regprocedure);
  if position('unidade_registros' in v) = 0 then
    if position('and e.leitura_automatica) sim)' in v) = 0 then raise exception 'unidade_ficha_equipe mudou: confira antes'; end if;
    execute replace(v, 'and e.leitura_automatica) sim)', 'and e.leitura_automatica) or exists (select 1 from public.unidade_registros z where z.unidade_id = p_unidade and z.empresa_cnpj is not null) sim)');
  end if;
  v := pg_get_functiondef('public.unidade_ficha_cnpjs(text, date)'::regprocedure);
  if position('unidade_registros' in v) = 0 then
    if position('filter (where ue.situacao = ''a_confirmar'')' in v) = 0 then raise exception 'unidade_ficha_cnpjs mudou: confira antes'; end if;
    execute replace(v, 'filter (where ue.situacao = ''a_confirmar'')', 'filter (where ue.situacao = ''a_confirmar'' and not (ue.papel = ''registra_equipe'' and exists (
      select 1 from public.unidade_registros z join public.escala_extras x on z.cliente_id = 0 and x.id = z.pessoa_id and x.situacao = ''na_escala''
      where z.unidade_id = ue.unidade_id and z.empresa_cnpj = ue.cnpj and z.vinculo = ''CLT'' and z.carteira_em is not null)))');
  end if;
  v := pg_get_functiondef('public.unidade_ficha_pendencias(jsonb, date)'::regprocedure);
  execute replace(v, 'Na Escala, mas fora do eSocial das empresas que o Brasico lê.', 'Na Escala, mas fora do eSocial que o Brasico lê e sem o registro completo em Equipe.');
end $$;

revoke execute on function public.unidade_registro_pode(), public.unidade_registro_exigir(text), public.unidade_registro_da_area(text), public.unidade_registro_nome(text), public.unidade_registro_lista(text),
  public.unidade_registro_na_area(text, int, jsonb), public.unidade_registro_setor(text), public.unidade_registro_gravar(text, bigint, bigint, int, text, text, text, date), public.unidade_registro_um(text, text),
  public.unidade_registro_salvar(text, jsonb), public.unidade_registro_varios(text, text[], text, text, text), public.unidade_registro_saida(text, text, boolean) from public, anon, authenticated;
grant execute on function public.unidade_registro_lista(text), public.unidade_registro_salvar(text, jsonb), public.unidade_registro_varios(text, text[], text, text, text), public.unidade_registro_saida(text, text, boolean) to authenticated;

-- Quem usa (direto no banco, sem e-mail aqui): insert into public.unidade_registro_quem (user_id) values ('<id do login>');
