-- Escala de evento (12/12/2026, pedido do dono: "uma área de escala para o Let's Pipa ... uma escala de evento, com
-- horário, bem visual", e depois "A com a B": linha do tempo do dia + a semana de cada pessoa, dia a dia e hora a hora).
-- Diferente da escala das casas (um código por pessoa e dia), aqui cada dia tem várias operações em horários diferentes:
--   evento → dias (festa do dia) → operações (Beach Club, Restaurante…) → horários de serviço ao público por dia
--          → vagas (função, turno pedido e quantidade, por operação e dia) → turnos (quem cobre cada vaga).
-- Horas em minutos desde a 00:00 do dia do evento; o dia vai das 06:00 até as 10:00 do dia seguinte, então um turno
-- que vira a noite é um só (ex.: 22:00–07:30 = 1320–1890). Tela: components/EscalaEvento.tsx (página Escala, modo
-- "Evento"); contas em lib/escala/evento.ts. Só sócios veem e editam (operacao_papel = 'socio'); nada se apaga
-- (arquivado_em) e toda mudança vai para evento_escala_historico.

create table if not exists public.evento_escalas (
  id text primary key,
  nome text not null,
  local text not null default '',
  inicio date not null,
  fim date not null,
  dia_ini int not null default 360,   -- 06:00: o dia do evento começa aqui
  dia_fim int not null default 2040,  -- 10:00 do dia seguinte: e termina aqui
  criado_em timestamptz not null default now(),
  arquivado_em timestamptz
);

create table if not exists public.evento_escala_dias (
  evento_id text not null references public.evento_escalas(id),
  dia date not null,
  titulo text not null default '',
  festa_ini int, festa_fim int,       -- a festa do dia (faixa no topo da linha do tempo)
  obs text not null default '',
  primary key (evento_id, dia)
);

create table if not exists public.evento_escala_operacoes (
  id bigserial primary key,
  evento_id text not null references public.evento_escalas(id),
  nome text not null,
  cor text not null default 'pre',
  local text not null default '',
  publico text not null default '',
  ordem int not null default 0,
  arquivado_em timestamptz
);

create table if not exists public.evento_escala_servicos (
  id bigserial primary key,
  operacao_id bigint not null references public.evento_escala_operacoes(id),
  dia date not null,
  ini int not null, fim int not null,
  arquivado_em timestamptz,
  check (fim > ini)
);

create table if not exists public.evento_escala_vagas (
  id bigserial primary key,
  operacao_id bigint not null references public.evento_escala_operacoes(id),
  dia date not null,
  funcao text not null,
  ini int not null, fim int not null,
  quantidade int not null default 1 check (quantidade between 0 and 200),
  ordem int not null default 0,
  obs text not null default '',
  arquivado_em timestamptz,
  check (fim > ini)
);

create table if not exists public.evento_escala_pessoas (
  id bigserial primary key,
  evento_id text not null references public.evento_escalas(id),
  nome text not null,
  apelido text not null default '',
  funcao text not null default '',
  contato text not null default '',
  cliente_id bigint, pessoa_id bigint, -- quando é da equipe das casas (escala_membros)
  obs text not null default '',
  arquivado_em timestamptz
);

create table if not exists public.evento_escala_turnos (
  id bigserial primary key,
  vaga_id bigint not null references public.evento_escala_vagas(id),
  pessoa_id bigint not null references public.evento_escala_pessoas(id),
  ini int not null, fim int not null,
  obs text not null default '',
  arquivado_em timestamptz,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  check (fim > ini)
);
create unique index if not exists evento_escala_turnos_um on public.evento_escala_turnos (vaga_id, pessoa_id) where arquivado_em is null;
create index if not exists evento_escala_vagas_op on public.evento_escala_vagas (operacao_id, dia);
create index if not exists evento_escala_turnos_pessoa on public.evento_escala_turnos (pessoa_id) where arquivado_em is null;

create table if not exists public.evento_escala_historico (
  id bigserial primary key,
  evento_id text not null,
  tipo text not null,
  registro_id text not null,
  antes jsonb, depois jsonb,
  por uuid, em timestamptz not null default now()
);

-- RLS ligada, sem políticas: tudo passa pelas funções abaixo
do $$
declare t text;
begin
  foreach t in array array['evento_escalas','evento_escala_dias','evento_escala_operacoes','evento_escala_servicos',
    'evento_escala_vagas','evento_escala_pessoas','evento_escala_turnos','evento_escala_historico'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_trigger where tgname = 'acesso_guarda' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.acesso_guarda(''rh'')', t);
    end if;
    if not exists (select 1 from pg_trigger where tgname = t || '_sem_exclusao' and tgrelid = ('public.' || t)::regclass) then
      execute format('create trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    end if;
  end loop;
end $$;

create or replace function public.evento_escala_pode() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.operacao_papel(auth.uid()), '') = 'socio'
$$;

-- Tudo de um evento numa leitura só ("casas" = a escala das casas de quem também está no evento, nos dias do evento)
create or replace function public.evento_escala_dados(p_evento text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e public.evento_escalas;
begin
  if not public.evento_escala_pode() then raise exception 'Só os sócios veem a escala de evento.' using errcode = '42501'; end if;
  select * into e from public.evento_escalas where id = p_evento;
  if e.id is null then raise exception 'Evento não encontrado.'; end if;
  return jsonb_build_object(
    'evento', to_jsonb(e),
    'dias', coalesce((select jsonb_agg(to_jsonb(d) order by d.dia) from public.evento_escala_dias d where d.evento_id = e.id), '[]'),
    'operacoes', coalesce((select jsonb_agg(to_jsonb(o) order by o.ordem, o.id) from public.evento_escala_operacoes o where o.evento_id = e.id and o.arquivado_em is null), '[]'),
    'servicos', coalesce((select jsonb_agg(to_jsonb(s) order by s.dia, s.ini) from public.evento_escala_servicos s join public.evento_escala_operacoes o on o.id = s.operacao_id
      where o.evento_id = e.id and o.arquivado_em is null and s.arquivado_em is null), '[]'),
    'vagas', coalesce((select jsonb_agg(to_jsonb(v) order by v.dia, v.ordem, v.id) from public.evento_escala_vagas v join public.evento_escala_operacoes o on o.id = v.operacao_id
      where o.evento_id = e.id and o.arquivado_em is null and v.arquivado_em is null), '[]'),
    'pessoas', coalesce((select jsonb_agg(to_jsonb(p) order by p.nome) from public.evento_escala_pessoas p where p.evento_id = e.id and p.arquivado_em is null), '[]'),
    'turnos', coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.evento_escala_turnos t
      join public.evento_escala_vagas v on v.id = t.vaga_id join public.evento_escala_operacoes o on o.id = v.operacao_id
      where o.evento_id = e.id and t.arquivado_em is null and v.arquivado_em is null and o.arquivado_em is null), '[]'),
    'casas', coalesce((select jsonb_agg(jsonb_build_object('pessoa', p.id, 'dia', ep.dia, 'codigo', ep.codigo, 'entrada', ep.entrada, 'saida', ep.saida))
      from public.evento_escala_pessoas p join public.escala_planejada ep on ep.cliente_id = p.cliente_id and ep.pessoa_id = p.pessoa_id
      where p.evento_id = e.id and p.arquivado_em is null and ep.dia between e.inicio and e.fim and ep.codigo <> ''), '[]')
  );
end $$;

-- A equipe das casas, para escalar no evento sem cadastrar de novo
create or replace function public.evento_escala_equipe_casas() returns table (cliente_id bigint, pessoa_id bigint, nome text, local text, setor text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.evento_escala_pode() then raise exception 'Só os sócios.' using errcode = '42501'; end if;
  return query
  select m.cliente_id, m.pessoa_id,
    coalesce(nullif(a.apelido, ''), case when m.cliente_id = 0 then x.nome else coalesce(nullif(rp.nome_social, ''), rp.nome) end)::text,
    g.local::text, g.setor::text
  from public.escala_membros m
  join public.escala_grupos g on g.id = m.grupo_id and g.arquivado_em is null
  left join public.rhid_pessoas rp on m.cliente_id <> 0 and rp.cliente_id = m.cliente_id and rp.id = m.pessoa_id
  left join public.escala_extras x on m.cliente_id = 0 and x.id = m.pessoa_id
  left join public.escala_apelidos a on a.cliente_id = m.cliente_id and a.pessoa_id = m.pessoa_id
  left join public.rhid_escala_ordem o on o.cliente_id = m.cliente_id and o.pessoa_id = m.pessoa_id
  where o.fora_da_escala is null and (m.cliente_id <> 0 or x.situacao = 'na_escala')
  order by 4, 5, 3;
end $$;

-- Gravar: p_tipo = dia | operacao | servico | vaga | pessoa | turno; p_dados com o id (vazio = novo) e os campos.
-- {"arquivar": true} tira (nada se apaga). Mudar o horário de uma vaga leva junto os turnos que estavam no horário
-- antigo; tirar uma vaga ou uma pessoa tira os turnos dela. Devolve o registro gravado.
create or replace function public.evento_escala_salvar(p_evento text, p_tipo text, p_dados jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e public.evento_escalas; v_id bigint := nullif(p_dados->>'id', '')::bigint; v_arq boolean := coalesce((p_dados->>'arquivar')::boolean, false);
  v_antes jsonb; v_depois jsonb; v_dia date; v_ini int; v_fim int; v_op bigint; v_vaga public.evento_escala_vagas; v_pessoa bigint;
begin
  if not public.evento_escala_pode() then raise exception 'Só os sócios editam a escala de evento.' using errcode = '42501'; end if;
  select * into e from public.evento_escalas where id = p_evento and arquivado_em is null;
  if e.id is null then raise exception 'Evento não encontrado.'; end if;
  v_dia := nullif(p_dados->>'dia', '')::date;
  v_ini := nullif(p_dados->>'ini', '')::int; v_fim := nullif(p_dados->>'fim', '')::int;
  if v_dia is not null and (v_dia < e.inicio or v_dia > e.fim) then raise exception 'O dia está fora do evento.'; end if;
  if not v_arq and v_ini is not null and (v_fim is null or v_fim <= v_ini) then raise exception 'O fim precisa ser depois do começo.'; end if;
  if not v_arq and v_ini is not null and (v_ini < 0 or v_fim > 2880 or v_fim - v_ini > 1080) then raise exception 'Horário inválido (no máximo 18 h seguidas).'; end if;

  if p_tipo = 'dia' then
    select to_jsonb(d) into v_antes from public.evento_escala_dias d where evento_id = e.id and dia = v_dia;
    insert into public.evento_escala_dias (evento_id, dia, titulo, festa_ini, festa_fim, obs)
    values (e.id, v_dia, coalesce(trim(p_dados->>'titulo'), ''), nullif(p_dados->>'festa_ini', '')::int, nullif(p_dados->>'festa_fim', '')::int, coalesce(p_dados->>'obs', ''))
    on conflict (evento_id, dia) do update set titulo = excluded.titulo, festa_ini = excluded.festa_ini, festa_fim = excluded.festa_fim, obs = excluded.obs
    returning to_jsonb(evento_escala_dias.*) into v_depois;
    v_id := 0;

  elsif p_tipo = 'operacao' then
    if v_id is null then
      if coalesce(trim(p_dados->>'nome'), '') = '' then raise exception 'Dê um nome à operação.'; end if;
      insert into public.evento_escala_operacoes (evento_id, nome, cor, local, publico, ordem)
      values (e.id, trim(p_dados->>'nome'), coalesce(p_dados->>'cor', 'pre'), coalesce(p_dados->>'local', ''), coalesce(p_dados->>'publico', ''),
        coalesce((p_dados->>'ordem')::int, (select coalesce(max(ordem), 0) + 1 from public.evento_escala_operacoes where evento_id = e.id)))
      returning id, to_jsonb(evento_escala_operacoes.*) into v_id, v_depois;
    else
      select to_jsonb(o) into v_antes from public.evento_escala_operacoes o where id = v_id and evento_id = e.id;
      if v_antes is null then raise exception 'Operação não encontrada.'; end if;
      update public.evento_escala_operacoes set
        nome = coalesce(nullif(trim(p_dados->>'nome'), ''), nome), cor = coalesce(p_dados->>'cor', cor),
        local = coalesce(p_dados->>'local', local), publico = coalesce(p_dados->>'publico', publico), ordem = coalesce((p_dados->>'ordem')::int, ordem),
        arquivado_em = case when v_arq then now() else arquivado_em end
      where id = v_id returning to_jsonb(evento_escala_operacoes.*) into v_depois;
    end if;

  elsif p_tipo in ('servico', 'vaga') then
    v_op := coalesce(nullif(p_dados->>'operacao_id', '')::bigint,
      case when p_tipo = 'servico' then (select operacao_id from public.evento_escala_servicos where id = v_id) else (select operacao_id from public.evento_escala_vagas where id = v_id) end);
    if not exists (select 1 from public.evento_escala_operacoes where id = v_op and evento_id = e.id) then raise exception 'Operação não encontrada.'; end if;
    if p_tipo = 'servico' then
      if v_id is null then
        insert into public.evento_escala_servicos (operacao_id, dia, ini, fim) values (v_op, v_dia, v_ini, v_fim)
        returning id, to_jsonb(evento_escala_servicos.*) into v_id, v_depois;
      else
        select to_jsonb(s) into v_antes from public.evento_escala_servicos s where id = v_id;
        update public.evento_escala_servicos set ini = coalesce(v_ini, ini), fim = coalesce(v_fim, fim), dia = coalesce(v_dia, dia),
          arquivado_em = case when v_arq then now() else arquivado_em end
        where id = v_id returning to_jsonb(evento_escala_servicos.*) into v_depois;
      end if;
    else
      if v_id is null then
        if coalesce(trim(p_dados->>'funcao'), '') = '' then raise exception 'Escreva a função (ex.: Garçons).'; end if;
        insert into public.evento_escala_vagas (operacao_id, dia, funcao, ini, fim, quantidade, ordem, obs)
        values (v_op, v_dia, trim(p_dados->>'funcao'), v_ini, v_fim, coalesce((p_dados->>'quantidade')::int, 1),
          coalesce((p_dados->>'ordem')::int, (select coalesce(max(ordem), 0) + 1 from public.evento_escala_vagas where operacao_id = v_op and dia = v_dia)), coalesce(p_dados->>'obs', ''))
        returning id, to_jsonb(evento_escala_vagas.*) into v_id, v_depois;
      else
        select to_jsonb(v) into v_antes from public.evento_escala_vagas v where id = v_id;
        update public.evento_escala_vagas set funcao = coalesce(nullif(trim(p_dados->>'funcao'), ''), funcao), ini = coalesce(v_ini, ini), fim = coalesce(v_fim, fim),
          quantidade = coalesce((p_dados->>'quantidade')::int, quantidade), obs = coalesce(p_dados->>'obs', obs), ordem = coalesce((p_dados->>'ordem')::int, ordem),
          arquivado_em = case when v_arq then now() else arquivado_em end
        where id = v_id returning to_jsonb(evento_escala_vagas.*) into v_depois;
        if not v_arq and v_ini is not null then
          update public.evento_escala_turnos set ini = v_ini, fim = v_fim, atualizado_em = now(), atualizado_por = auth.uid()
          where vaga_id = v_id and arquivado_em is null and ini = (v_antes->>'ini')::int and fim = (v_antes->>'fim')::int;
        end if;
        if v_arq then update public.evento_escala_turnos set arquivado_em = now(), atualizado_por = auth.uid() where vaga_id = v_id and arquivado_em is null; end if;
      end if;
    end if;

  elsif p_tipo = 'pessoa' then
    if v_id is null then
      if coalesce(trim(p_dados->>'nome'), '') = '' then raise exception 'Escreva o nome da pessoa.'; end if;
      if nullif(p_dados->>'pessoa_id', '') is not null then
        select id into v_id from public.evento_escala_pessoas where evento_id = e.id and arquivado_em is null
          and cliente_id = (p_dados->>'cliente_id')::bigint and pessoa_id = (p_dados->>'pessoa_id')::bigint;
      end if;
      if v_id is null then
        insert into public.evento_escala_pessoas (evento_id, nome, apelido, funcao, contato, cliente_id, pessoa_id, obs)
        values (e.id, trim(p_dados->>'nome'), coalesce(trim(p_dados->>'apelido'), ''), coalesce(trim(p_dados->>'funcao'), ''), coalesce(trim(p_dados->>'contato'), ''),
          nullif(p_dados->>'cliente_id', '')::bigint, nullif(p_dados->>'pessoa_id', '')::bigint, coalesce(p_dados->>'obs', ''))
        returning id, to_jsonb(evento_escala_pessoas.*) into v_id, v_depois;
      else
        select to_jsonb(p) into v_depois from public.evento_escala_pessoas p where id = v_id;
      end if;
    else
      select to_jsonb(p) into v_antes from public.evento_escala_pessoas p where id = v_id and evento_id = e.id;
      if v_antes is null then raise exception 'Pessoa não encontrada.'; end if;
      update public.evento_escala_pessoas set nome = coalesce(nullif(trim(p_dados->>'nome'), ''), nome), apelido = coalesce(trim(p_dados->>'apelido'), apelido),
        funcao = coalesce(trim(p_dados->>'funcao'), funcao), contato = coalesce(trim(p_dados->>'contato'), contato), obs = coalesce(p_dados->>'obs', obs),
        arquivado_em = case when v_arq then now() else arquivado_em end
      where id = v_id returning to_jsonb(evento_escala_pessoas.*) into v_depois;
      if v_arq then update public.evento_escala_turnos set arquivado_em = now(), atualizado_por = auth.uid() where pessoa_id = v_id and arquivado_em is null; end if;
    end if;

  elsif p_tipo = 'turno' then
    if v_id is null then
      select v.* into v_vaga from public.evento_escala_vagas v join public.evento_escala_operacoes o on o.id = v.operacao_id
        where v.id = nullif(p_dados->>'vaga_id', '')::bigint and o.evento_id = e.id and v.arquivado_em is null;
      if v_vaga.id is null then raise exception 'Vaga não encontrada.'; end if;
      v_pessoa := nullif(p_dados->>'pessoa_id', '')::bigint;
      if not exists (select 1 from public.evento_escala_pessoas where id = v_pessoa and evento_id = e.id and arquivado_em is null) then raise exception 'Pessoa não encontrada.'; end if;
      if exists (select 1 from public.evento_escala_turnos where vaga_id = v_vaga.id and pessoa_id = v_pessoa and arquivado_em is null) then raise exception 'Essa pessoa já está nessa vaga.'; end if;
      insert into public.evento_escala_turnos (vaga_id, pessoa_id, ini, fim, obs, atualizado_por)
      values (v_vaga.id, v_pessoa, coalesce(v_ini, v_vaga.ini), coalesce(v_fim, v_vaga.fim), coalesce(p_dados->>'obs', ''), auth.uid())
      returning id, to_jsonb(evento_escala_turnos.*) into v_id, v_depois;
    else
      select to_jsonb(t) into v_antes from public.evento_escala_turnos t where id = v_id;
      if v_antes is null then raise exception 'Turno não encontrado.'; end if;
      update public.evento_escala_turnos set ini = coalesce(v_ini, ini), fim = coalesce(v_fim, fim), obs = coalesce(p_dados->>'obs', obs),
        arquivado_em = case when v_arq then now() else arquivado_em end, atualizado_em = now(), atualizado_por = auth.uid()
      where id = v_id returning to_jsonb(evento_escala_turnos.*) into v_depois;
    end if;
  else
    raise exception 'Tipo desconhecido: %', p_tipo;
  end if;

  insert into public.evento_escala_historico (evento_id, tipo, registro_id, antes, depois, por)
  values (e.id, p_tipo, coalesce(v_id::text, ''), v_antes, v_depois, auth.uid());
  return v_depois;
end $$;

revoke all on function public.evento_escala_dados(text), public.evento_escala_salvar(text, text, jsonb), public.evento_escala_equipe_casas(), public.evento_escala_pode() from public, anon;
grant execute on function public.evento_escala_dados(text), public.evento_escala_salvar(text, text, jsonb), public.evento_escala_equipe_casas(), public.evento_escala_pode() to authenticated;
