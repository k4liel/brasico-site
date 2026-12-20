-- Feriados por esfera e por cidade (19/12/2026, pedido do dono: separar federais, estaduais e municipais na Escala).
-- Etapa 2 da reestruturação. Antes a Escala usava uma lista só (escala_feriados, a de Tibau do Sul) para todas as casas:
-- Ponta Negra (Natal) e João Pessoa viam os feriados de Pipa e não viam os delas.
--
--   feriados                 cada feriado com a esfera, o estado ou a cidade, a lei e se está confirmado
--   escala_local_municipio   cidade dos locais da Escala que não são uma casa do cadastro (Fazenda, Hello Barra, Hello Pipa)
--   feriados_do_local()      os feriados que valem num local da Escala, pela cidade da casa (unidades.municipio_ibge)
--   escala_local_do_dia()    onde a pessoa trabalha naquele dia (empréstimo, código CC/FL/SV/JP ou a casa dela)
--
-- tipo: feriado = vale na Escala e gera compensa · facultativo = só repartição pública · categoria = dia da convenção
-- coletiva (Pipa e Natal: 11/08). Os dois últimos ficam guardados para consulta e NÃO entram na Escala, nem o que
-- estiver 'a_confirmar'. O feriado segue a cidade onde a pessoa trabalha no dia, não a casa de registro.
-- escala_feriados fica como histórico, sem uso: ano novo se cadastra em `feriados`. Aplique o arquivo numa transação só.

create table if not exists public.feriados (
  id bigint generated always as identity primary key,
  dia date not null,
  nome text not null,
  esfera text not null check (esfera in ('federal', 'estadual', 'municipal', 'convencao')),
  uf text check (uf ~ '^[A-Z]{2}$'),
  municipio_ibge text check (municipio_ibge ~ '^\d{7}$'),
  tipo text not null default 'feriado' check (tipo in ('feriado', 'facultativo', 'categoria')),
  lei text not null,
  certeza text not null default 'a_confirmar' check (certeza in ('confirmado', 'a_confirmar')),
  criado_em timestamptz not null default now(),
  check ((esfera = 'federal' and uf is null and municipio_ibge is null)
      or (esfera = 'estadual' and uf is not null and municipio_ibge is null)
      or (esfera in ('municipal', 'convencao') and uf is not null and municipio_ibge is not null))
);
create unique index if not exists feriados_unico on public.feriados (dia, esfera, coalesce(uf, ''), coalesce(municipio_ibge, ''), nome);

create table if not exists public.escala_local_municipio (
  local text primary key,
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  municipio_ibge text not null check (municipio_ibge ~ '^\d{7}$')
);

-- Travas: todos que entram leem; só administrador grava (pelo SQL); nada se apaga
do $$
declare t text;
begin
  foreach t in array array['feriados', 'escala_local_municipio'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "quem entra ve" on public.%I', t);
    execute format('create policy "quem entra ve" on public.%I for select to authenticated using ((select auth.uid()) is not null)', t);
    execute format('create or replace trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.unidades_guarda()', t);
    execute format('create or replace trigger %I after insert or update on public.%I for each row execute function public.unidades_historico_gravar()', t || '_historico', t);
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
  end loop;
end $$;
revoke all on sequence public.feriados_id_seq from anon, authenticated;

-- Carga: 2026 a 2028 (60 feriados confirmados na lei). 2026 entra inteiro para as compensas já lançadas continuarem valendo.
with anos as (select generate_series(2026, 2028) a),
fixos (mes, d, nome, esfera, uf, ibge, lei) as (values
  (1, 1, 'Confraternização Universal', 'federal', null, null, 'Lei 10.607/2002'),
  (4, 21, 'Tiradentes', 'federal', null, null, 'Lei 10.607/2002'),
  (5, 1, 'Dia do Trabalho', 'federal', null, null, 'Lei 10.607/2002'),
  (9, 7, 'Independência do Brasil', 'federal', null, null, 'Lei 10.607/2002'),
  (10, 12, 'Nossa Senhora Aparecida', 'federal', null, null, 'Lei 6.802/1980'),
  (11, 2, 'Finados', 'federal', null, null, 'Lei 10.607/2002'),
  (11, 15, 'Proclamação da República', 'federal', null, null, 'Lei 10.607/2002'),
  (11, 20, 'Dia Nacional de Zumbi e da Consciência Negra', 'federal', null, null, 'Lei 14.759/2023'),
  (12, 25, 'Natal', 'federal', null, null, 'Lei 10.607/2002'),
  (10, 3, 'Mártires de Cunhaú e Uruaçu', 'estadual', 'RN', null, 'Lei Estadual 8.913/2006 (RN)'),
  (8, 5, 'Data magna da Paraíba', 'estadual', 'PB', null, 'Lei Estadual 10.601/2015 (PB)'),
  (4, 4, 'Emancipação Política de Tibau do Sul', 'municipal', 'RN', '2414209', 'Lei Municipal 814/2023'),
  (6, 13, 'Santo Antônio (padroeiro de Tibau do Sul)', 'municipal', 'RN', '2414209', 'Lei Municipal 813/2023'),
  (1, 6, 'Santos Reis', 'municipal', 'RN', '2408102', 'Lei Municipal 1.617/1967'),
  (11, 21, 'Nossa Senhora da Apresentação (padroeira de Natal)', 'municipal', 'RN', '2408102', 'Lei Municipal 1.617/1967'),
  (6, 24, 'São João', 'municipal', 'PB', '2507507', 'Lei Municipal 13.768/2019'),
  (8, 5, 'Nossa Senhora das Neves (padroeira de João Pessoa)', 'municipal', 'PB', '2507507', 'Lei Municipal 13.768/2019'),
  (12, 8, 'Nossa Senhora da Conceição', 'municipal', 'PB', '2507507', 'Lei Municipal 13.768/2019')),
moveis (dia, nome, esfera, uf, ibge, lei) as (values
  (date '2026-04-03', 'Sexta-feira Santa', 'federal', null, null, 'Lei 9.093/1995'),
  (date '2027-03-26', 'Sexta-feira Santa', 'federal', null, null, 'Lei 9.093/1995'),
  (date '2028-04-14', 'Sexta-feira Santa', 'federal', null, null, 'Lei 9.093/1995'),
  (date '2026-06-04', 'Corpus Christi', 'municipal', 'RN', '2408102', 'Lei Municipal 1.617/1967'),
  (date '2027-05-27', 'Corpus Christi', 'municipal', 'RN', '2408102', 'Lei Municipal 1.617/1967'),
  (date '2028-06-15', 'Corpus Christi', 'municipal', 'RN', '2408102', 'Lei Municipal 1.617/1967'))
insert into public.feriados (dia, nome, esfera, uf, municipio_ibge, tipo, lei, certeza)
select make_date(a, mes, d), nome, esfera, uf, ibge, 'feriado', lei, 'confirmado' from anos, fixos
union all
select dia, nome, esfera, uf, ibge, 'feriado', lei, 'confirmado' from moveis
on conflict do nothing;

-- Dia da categoria (convenções de Pipa e de Natal): mesma regra do feriado para quem trabalha, mas ainda fora da Escala
insert into public.feriados (dia, nome, esfera, uf, municipio_ibge, tipo, lei, certeza) values
  ('2026-08-11', 'Dia do Trabalhador Hoteleiro', 'convencao', 'RN', '2414209', 'categoria', 'CCT RN000194/2026, cláusula 33ª', 'confirmado'),
  ('2027-08-11', 'Dia do Trabalhador Hoteleiro', 'convencao', 'RN', '2414209', 'categoria', 'Convenção de 2027 ainda não publicada', 'a_confirmar'),
  ('2026-08-11', 'Dia do Garçom', 'convencao', 'RN', '2408102', 'categoria', 'CCT RN000184/2025, cláusula 13ª', 'confirmado'),
  ('2027-08-11', 'Dia do Garçom', 'convencao', 'RN', '2408102', 'categoria', 'Convenção a partir de 03/2027 ainda não publicada', 'a_confirmar')
on conflict do nothing;

insert into public.escala_local_municipio values
  ('Fazenda', 'RN', '2414209'), ('Hello Barra', 'RN', '2414209'), ('Hello Pipa', 'RN', '2414209')
on conflict do nothing;

-- Os feriados de um local da Escala. Local sem cidade cadastrada recebe só os federais (não herda Pipa em silêncio).
-- Um feriado por dia: no dia repetido (05/08 em João Pessoa) vale a esfera maior.
create or replace function public.feriados_do_local(p_de date, p_ate date, p_local text)
returns table (dia date, nome text, esfera text, lei text)
language sql stable security definer set search_path to 'public' as $$
  with lugar as (
    select u.uf, u.municipio_ibge from public.unidades u where u.id = public.unidade_de('escala_local', p_local)
    union all
    select m.uf, m.municipio_ibge from public.escala_local_municipio m where m.local = p_local
    limit 1
  )
  select distinct on (f.dia) f.dia, f.nome, f.esfera, f.lei
  from public.feriados f left join lugar l on true
  where f.dia between p_de and p_ate and f.tipo = 'feriado' and f.certeza = 'confirmado'
    and (f.uf is null or f.uf = l.uf)
    and (f.municipio_ibge is null or f.municipio_ibge = l.municipio_ibge)
  order by f.dia, case f.esfera when 'federal' then 1 when 'estadual' then 2 else 3 end
$$;
revoke execute on function public.feriados_do_local(date, date, text) from public, anon;
grant execute on function public.feriados_do_local(date, date, text) to authenticated;

-- {"Cicchetti Ponta Negra": [{"dia": "2027-01-06", "nome": "Santos Reis", "esfera": "municipal"}, ...], ...}
create or replace function public.feriados_por_local(p_de date, p_ate date, p_locais text[])
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(l.local, f.lista), '{}')
  from (select distinct unnest(p_locais) local) l
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('dia', x.dia, 'nome', x.nome, 'esfera', x.esfera) order by x.dia), '[]') lista
    from public.feriados_do_local(p_de, p_ate, l.local) x) f
  where l.local is not null
$$;
revoke execute on function public.feriados_por_local(date, date, text[]) from public, anon, authenticated;

-- Onde a pessoa trabalha num dia: a casa do empréstimo, a do código (CC, FL, SV, JP) ou a casa dela na Escala
create or replace function public.escala_local_do_dia(p_cliente bigint, p_pessoa bigint, p_dia date)
returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    (select coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo)) from public.escala_planejada e
     where e.cliente_id = p_cliente and e.pessoa_id = p_pessoa and e.dia = p_dia and e.codigo <> ''),
    (select g.local from public.escala_membros m join public.escala_grupos g on g.id = m.grupo_id
     where m.cliente_id = p_cliente and m.pessoa_id = p_pessoa limit 1))
$$;
revoke execute on function public.escala_local_do_dia(bigint, bigint, date) from public, anon, authenticated;

-- A lista única de antes (Tibau do Sul) agora sai da tabela nova e ganha 2028
create or replace function public.escala_feriados_de(p_de date, p_ate date)
returns setof date language sql stable security definer set search_path to 'public' as $$
  select f.dia from public.feriados_do_local(p_de, p_ate, 'Cicchetti Pipa') f
$$;

-- Marcar "trabalhou no feriado": confere o feriado na cidade onde a pessoa trabalhou naquele dia
create or replace function public.escala_compensa_feriado(p_cliente bigint, p_pessoa bigint, p_feriado date, p_trabalhou boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_usada date; v_local text := public.escala_local_do_dia(p_cliente, p_pessoa, p_feriado);
begin
  if not (public.escala_pode_pessoa(auth.uid(), p_cliente, p_pessoa) or public.escala_recebe_pessoa(auth.uid(), p_cliente, p_pessoa)) then
    raise exception 'Sem permissão para esta pessoa.' using errcode = '42501';
  end if;
  -- O que já foi lançado sempre se desmarca, mesmo que o dia (ou a casa da pessoa) tenha mudado depois
  if not exists (select 1 from public.feriados_do_local(p_feriado, p_feriado, v_local))
     and (p_trabalhou or not exists (select 1 from public.escala_compensas c
          where c.cliente_id = p_cliente and c.pessoa_id = p_pessoa and c.origem = 'feriado' and c.feriado = p_feriado)) then
    raise exception '% não é feriado em %.', to_char(p_feriado, 'DD/MM'), coalesce(v_local, 'nenhuma casa');
  end if;
  if p_feriado > (now() at time zone 'America/Fortaleza')::date then raise exception 'O feriado ainda não chegou.'; end if;
  select usada_dia into v_usada from public.escala_compensas
  where cliente_id = p_cliente and pessoa_id = p_pessoa and origem = 'feriado' and feriado = p_feriado and situacao = 'usada';
  if not p_trabalhou and v_usada is not null then
    raise exception 'Essa compensa já foi dada (folga em %): tire a FC antes.', to_char(v_usada, 'DD/MM');
  end if;
  insert into public.escala_compensas as c (cliente_id, pessoa_id, origem, feriado, vence_em, situacao, motivo, criado_por, atualizado_por)
  values (p_cliente, p_pessoa, 'feriado', p_feriado, p_feriado + 60, case when p_trabalhou then 'aberta' else 'cancelada' end,
          case when p_trabalhou then '' else 'não trabalhou' end, auth.uid(), auth.uid())
  on conflict (cliente_id, pessoa_id, feriado) where origem = 'feriado' do update set
    situacao = case when c.situacao = 'usada' then 'usada' when p_trabalhou then 'aberta' else 'cancelada' end,
    motivo = case when p_trabalhou then '' else 'não trabalhou' end, atualizado_em = now(), atualizado_por = auth.uid();
end $function$;

-- escala_dados e escala_compensas_dados ganham a chave `feriados_por_local`; `feriados` continua como era (a lista de
-- Pipa), para a tela antiga não mudar. Troca só os trechos abaixo na função que está no banco e para se o texto mudou.
do $$
declare v text; v_novo text;
begin
  v := pg_get_functiondef('public.escala_dados(date,date)'::regprocedure);
  if v not like '%feriados_por_local%' then
    v_novo := replace(v,
$a$      'feriados', (select coalesce(jsonb_agg(f order by f), '[]') from public.escala_feriados_de(p_de, p_ate) f)
$a$,
$b$      'feriados', (select coalesce(jsonb_agg(f order by f), '[]') from public.escala_feriados_de(p_de, p_ate) f),
      'feriados_por_local', public.feriados_por_local(p_de, p_ate, v_locais || (select array_agg(public.escala_local_do_codigo(k)) from unnest(array['CC', 'FL', 'SV', 'JP']) k)
        || (select array_agg(distinct x.origem_local) from emprestados x))
$b$);
    if v_novo = v then raise exception 'escala_dados mudou: confira o trecho dos feriados.'; end if;
    execute v_novo;
  end if;

  v := pg_get_functiondef('public.escala_compensas_dados()'::regprocedure);
  if v not like '%feriados_por_local%' then
    v_novo := replace(v,
$a$    ), feriados as (select f dia from public.escala_feriados_de(v_hoje - 120, v_hoje) f)
$a$,
$b$    ), lugares as materialized (
      select distinct l from (select unnest(v_locais) l union all select public.escala_local_do_codigo(k) from unnest(array['CC', 'FL', 'SV', 'JP']) k
                              union all select local from membros) x where l is not null
    ), feriados as materialized (select lugares.l as local, f.dia from lugares cross join lateral public.feriados_do_local(v_hoje - 120, v_hoje, lugares.l) f)
$b$);
    if v_novo = v then raise exception 'escala_compensas_dados mudou: confira o trecho dos feriados.'; end if;
    v := v_novo;
    v_novo := replace(v,
$a$from public.escala_planejada e join feriados f on f.dia = e.dia
$a$,
$b$from public.escala_planejada e join feriados f on f.dia = e.dia
                            and f.local = coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo), mb.local)
$b$);
    if v_novo = v then raise exception 'escala_compensas_dados mudou: confira o trecho a confirmar.'; end if;
    v := v_novo;
    v_novo := replace(v,
$a$      'feriados', (select coalesce(jsonb_agg(jsonb_build_object('dia', ef.dia, 'nome', ef.nome, 'origem', ef.origem) order by ef.dia), '[]')
                   from public.escala_feriados ef where ef.dia between v_hoje - 120 and v_hoje + 400),
$a$,
$b$      'feriados', (select coalesce(jsonb_agg(jsonb_build_object('dia', ef.dia, 'nome', ef.nome, 'origem', case ef.esfera when 'federal' then 'nacional' else ef.esfera end) order by ef.dia), '[]')
                   from public.feriados_do_local(v_hoje - 120, v_hoje + 400, 'Cicchetti Pipa') ef),
      'feriados_por_local', (select public.feriados_por_local(v_hoje - 120, v_hoje + 400, array_agg(l)) from lugares),
$b$);
    if v_novo = v then raise exception 'escala_compensas_dados mudou: confira a lista dos feriados.'; end if;
    execute v_novo;
  end if;
end $$;

comment on table public.escala_feriados is 'Histórico (até 19/12/2026): a lista única de Tibau do Sul. Desde então vale public.feriados.';

-- Conferência: se o cadastro das casas (unidade_ids_externos, escala_local) não estiver carregado, desfaz tudo
do $$
declare x record;
begin
  for x in select * from (values ('Cicchetti Pipa', 13), ('Filha da Lua', 13), ('Sempre Vivo', 13), ('Cicchetti Ponta Negra', 14), ('Cicchetti João Pessoa', 13)) v(local, n) loop
    if (select count(*) from public.feriados_do_local('2027-01-01', '2027-12-31', x.local)) <> x.n then
      raise exception 'Feriados de 2027 em %: esperava %. Confira unidade_ids_externos (escala_local).', x.local, x.n;
    end if;
  end loop;
end $$;
