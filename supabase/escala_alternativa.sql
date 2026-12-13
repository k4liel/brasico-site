-- Escala alternativa (13/12/2026, pedido do dono: "na escala de João Pessoa eu possa ter duas escalas, coloca uma
-- subaba dentro de JP com escala alternativa; precisamos imprimir essas duas escalas, pois vamos projetar pra ver").
-- Uma segunda escala só para planejar e comparar: mesmas pessoas e setores da casa, mesmos códigos e horários, mas
-- guardada à parte. Não mexe na escala de verdade (escala_planejada), no banco de compensas (FC não consome
-- compensa), nos empréstimos entre casas nem no ponto. Hoje a tela mostra a subaba só no Cicchetti João Pessoa
-- (components/EscalaPlanejada.tsx, CASAS_COM_ALTERNATIVA); o banco serve qualquer casa.
-- Nada se apaga: limpar = código vazio; toda mudança vai para escala_alternativa_historico.
-- No mesmo dia o dono pediu "mais uma escala, então serão 3 no total, e deixe os PDFs separados": a coluna `escala`
-- diz qual alternativa é (1 ou 2), e a tela mostra Principal | Alternativa 1 | Alternativa 2.

create table if not exists public.escala_alternativa (
  cliente_id bigint not null,
  pessoa_id bigint not null,
  dia date not null,
  escala smallint not null default 1 check (escala in (1, 2)),
  codigo text not null default '' check (codigo = any (array['', 'T', 'F', 'FC', 'FE', 'AT', 'BH', 'LIC', 'DM', 'FA', 'VN', 'HO', 'CC', 'FL', 'SV', 'FX', 'JP', 'TR'])),
  entrada text check (entrada is null or entrada ~ '^\d{2}:\d{2}$'),
  saida text check (saida is null or saida ~ '^\d{2}:\d{2}$'),
  intervalo text check (intervalo is null or intervalo ~ '^\d{2}:\d{2}-\d{2}:\d{2}$'),
  posto text not null default '',
  obs text not null default '',
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id),
  primary key (cliente_id, pessoa_id, dia, escala)
);
create index if not exists escala_alternativa_dia on public.escala_alternativa (dia);

create table if not exists public.escala_alternativa_historico (
  id bigserial primary key,
  cliente_id bigint not null,
  pessoa_id bigint not null,
  dia date not null,
  escala smallint not null default 1,
  antes jsonb,
  depois jsonb,
  motivo text not null default 'manual',
  por uuid,
  em timestamptz not null default now()
);
create index if not exists escala_alternativa_historico_pessoa on public.escala_alternativa_historico (cliente_id, pessoa_id, dia);

-- Banco criado na primeira versão (uma alternativa só, 13/12/2026): a coluna `escala` entra na chave e as funções
-- antigas, sem p_escala, saem (senão ficariam duas versões e a chamada sem p_escala ficaria ambígua). Aplicado em
-- 13/12/2026 depois que se viu que o site já pedia p_escala e o banco respondia 404 (a tabela estava vazia).
alter table public.escala_alternativa add column if not exists escala smallint not null default 1 check (escala in (1, 2));
alter table public.escala_alternativa_historico add column if not exists escala smallint not null default 1;
do $$ begin
  if (select count(*) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = 'public.escala_alternativa'::regclass and i.indisprimary) = 3 then
    alter table public.escala_alternativa drop constraint escala_alternativa_pkey;
    alter table public.escala_alternativa add primary key (cliente_id, pessoa_id, dia, escala);
  end if;
end $$;
drop function if exists public.escala_alternativa_dados(date, date);
drop function if exists public.escala_alternativa_gravar(jsonb);
drop function if exists public.escala_alternativa_copiar(text, date, date);

alter table public.escala_alternativa enable row level security;
alter table public.escala_alternativa_historico enable row level security;
drop policy if exists ver on public.escala_alternativa;
create policy ver on public.escala_alternativa for select using (public.rhid_pode_ver(auth.uid()));
drop policy if exists ver on public.escala_alternativa_historico;
create policy ver on public.escala_alternativa_historico for select using (public.rhid_pode_ver(auth.uid()));

drop trigger if exists acesso_guarda on public.escala_alternativa;
create trigger acesso_guarda before insert or update or delete on public.escala_alternativa for each row execute function public.acesso_guarda('rh');
drop trigger if exists escala_so_ver_guarda on public.escala_alternativa;
create trigger escala_so_ver_guarda before insert or update on public.escala_alternativa for each row execute function public.escala_so_ver_guarda();
drop trigger if exists escala_alternativa_sem_exclusao on public.escala_alternativa;
create trigger escala_alternativa_sem_exclusao before delete on public.escala_alternativa for each row execute function public.bloquear_exclusao();
drop trigger if exists escala_alternativa_sem_truncate on public.escala_alternativa;
create trigger escala_alternativa_sem_truncate before truncate on public.escala_alternativa for each statement execute function public.bloquear_exclusao();
drop trigger if exists escala_alternativa_hist_sem_exclusao on public.escala_alternativa_historico;
create trigger escala_alternativa_hist_sem_exclusao before delete on public.escala_alternativa_historico for each row execute function public.bloquear_exclusao();

-- Ler: os dias da escala alternativa das pessoas dos grupos de quem vê (como escala_dados)
create or replace function public.escala_alternativa_dados(p_de date, p_ate date, p_escala smallint default 1)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_socio boolean := public.rhid_pode_ver(auth.uid()); v_grupos uuid[] := public.escala_grupos_do(auth.uid());
begin
  if not v_socio and cardinality(v_grupos) = 0 then raise exception 'Sem acesso à escala' using errcode = '42501'; end if;
  if p_ate < p_de or p_ate - p_de > 75 then raise exception 'Período inválido (até 75 dias).'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('cliente_id', a.cliente_id, 'pessoa_id', a.pessoa_id, 'dia', a.dia,
      'codigo', a.codigo, 'entrada', a.entrada, 'saida', a.saida, 'intervalo', a.intervalo, 'obs', a.obs, 'posto', a.posto,
      'atualizado_em', a.atualizado_em)), '[]')
    from public.escala_alternativa a
    join public.escala_membros m on m.cliente_id = a.cliente_id and m.pessoa_id = a.pessoa_id and m.grupo_id = any(v_grupos)
    where a.dia between p_de and p_ate and a.escala = p_escala and a.codigo <> ''
  );
end $$;

-- Gravar: mesmas regras de quem pode (sócio ou líder do grupo da pessoa); sem compensas nem empréstimos
create or replace function public.escala_alternativa_gravar(p_itens jsonb, p_escala smallint default 1)
returns integer language plpgsql security definer set search_path = public as $$
declare v jsonb; v_grupos uuid[] := public.escala_grupos_do(auth.uid()); v_antes jsonb; v_n int := 0;
  v_cli bigint; v_pes bigint; v_dia date; v_cod text; v_hora boolean;
begin
  for v in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_cli := (v->>'cliente_id')::bigint; v_pes := (v->>'pessoa_id')::bigint; v_dia := (v->>'dia')::date;
    v_cod := coalesce(v->>'codigo', '');
    if not exists (select 1 from public.escala_membros m where m.cliente_id = v_cli and m.pessoa_id = v_pes and m.grupo_id = any(v_grupos)) then
      raise exception 'Sem permissão para mudar a escala desta pessoa.' using errcode = '42501';
    end if;
    if v_cod = 'DM' and extract(dow from v_dia) <> 0 then
      raise exception 'Domingo do mês só pode ser num domingo (%).', to_char(v_dia, 'DD/MM') using errcode = 'P0001';
    end if;
    select to_jsonb(a) - 'atualizado_em' - 'atualizado_por' into v_antes from public.escala_alternativa a
    where a.cliente_id = v_cli and a.pessoa_id = v_pes and a.dia = v_dia and a.escala = p_escala;
    v_hora := v_cod = 'T' or public.escala_local_do_codigo(v_cod) is not null;
    insert into public.escala_alternativa as a (cliente_id, pessoa_id, dia, escala, codigo, entrada, saida, intervalo, posto, obs, atualizado_por)
    values (v_cli, v_pes, v_dia, p_escala, v_cod,
      case when v_hora then nullif(v->>'entrada', '') end, case when v_hora then nullif(v->>'saida', '') end,
      case when v_hora then nullif(v->>'intervalo', '') end,
      case when v_cod = 'T' then coalesce(v->>'posto', '') else '' end, coalesce(v->>'obs', ''), auth.uid())
    on conflict (cliente_id, pessoa_id, dia, escala) do update set
      codigo = excluded.codigo, entrada = excluded.entrada, saida = excluded.saida, intervalo = excluded.intervalo, posto = excluded.posto,
      obs = case when v ? 'obs' then excluded.obs else a.obs end, atualizado_em = now(), atualizado_por = auth.uid();
    insert into public.escala_alternativa_historico (cliente_id, pessoa_id, dia, escala, antes, depois, motivo, por)
    values (v_cli, v_pes, v_dia, p_escala, v_antes, v, 'manual', auth.uid());
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Começar da principal: copia a escala de verdade da casa no período para a alternativa (o que já estava na
-- alternativa nesses dias é trocado; fica no histórico). Dia emprestado a outra casa vem como o código da casa.
create or replace function public.escala_alternativa_copiar(p_local text, p_de date, p_ate date, p_escala smallint default 1)
returns integer language plpgsql security definer set search_path = public as $$
declare v_grupos uuid[] := public.escala_grupos_do(auth.uid()); v_n int := 0;
begin
  if public.escala_so_ver(auth.uid()) then raise exception 'Seu acesso à escala é só para ver.' using errcode = '42501'; end if;
  if p_ate < p_de or p_ate - p_de > 93 then raise exception 'Período inválido (até 93 dias).'; end if;
  if not exists (select 1 from public.escala_grupos g where g.id = any(v_grupos) and g.local = p_local) then
    raise exception 'Sem permissão na escala de %.', p_local using errcode = '42501';
  end if;
  with pessoas as (
    select distinct m.cliente_id, m.pessoa_id from public.escala_membros m join public.escala_grupos g on g.id = m.grupo_id
    where g.local = p_local and g.id = any(v_grupos)
      -- só quem está na escala (como escala_dados): do relógio, ativo e não tirado; de fora do ponto, na_escala
      and ((m.cliente_id <> 0
            and exists (select 1 from public.rhid_pessoas r where r.cliente_id = m.cliente_id and r.id = m.pessoa_id and r.situacao = 1 and r.presente)
            and not exists (select 1 from public.rhid_escala_ordem f where f.cliente_id = m.cliente_id and f.pessoa_id = m.pessoa_id and f.fora_da_escala is not null))
        or (m.cliente_id = 0 and exists (select 1 from public.escala_extras x where x.id = m.pessoa_id and x.situacao = 'na_escala')))
  ), novos as (
    select p.cliente_id, p.pessoa_id, d::date as dia,
      coalesce(e.codigo, '') as codigo, e.entrada, e.saida, e.intervalo, coalesce(e.posto, '') as posto
    from pessoas p cross join generate_series(p_de, p_ate, interval '1 day') d
    left join public.escala_planejada e on e.cliente_id = p.cliente_id and e.pessoa_id = p.pessoa_id and e.dia = d::date
  ), mudam as (
    select n.*, to_jsonb(a) - 'atualizado_em' - 'atualizado_por' as antes
    from novos n left join public.escala_alternativa a on a.cliente_id = n.cliente_id and a.pessoa_id = n.pessoa_id and a.dia = n.dia and a.escala = p_escala
    where (coalesce(a.codigo, ''), a.entrada, a.saida, a.intervalo, coalesce(a.posto, '')) is distinct from (n.codigo, n.entrada, n.saida, n.intervalo, n.posto)
  ), gravados as (
    insert into public.escala_alternativa as a (cliente_id, pessoa_id, dia, escala, codigo, entrada, saida, intervalo, posto, atualizado_por)
    select cliente_id, pessoa_id, dia, p_escala, codigo, entrada, saida, intervalo, posto, auth.uid() from mudam
    on conflict (cliente_id, pessoa_id, dia, escala) do update set codigo = excluded.codigo, entrada = excluded.entrada, saida = excluded.saida,
      intervalo = excluded.intervalo, posto = excluded.posto, atualizado_em = now(), atualizado_por = auth.uid()
    returning 1
  ), hist as (
    insert into public.escala_alternativa_historico (cliente_id, pessoa_id, dia, escala, antes, depois, motivo, por)
    select cliente_id, pessoa_id, dia, p_escala, antes,
      jsonb_build_object('codigo', codigo, 'entrada', entrada, 'saida', saida, 'intervalo', intervalo, 'posto', posto), 'copiada da principal', auth.uid()
    from mudam
    returning 1
  )
  select count(*) into v_n from gravados;
  return v_n;
end $$;

revoke all on function public.escala_alternativa_dados(date, date, smallint) from public, anon;
revoke all on function public.escala_alternativa_gravar(jsonb, smallint) from public, anon;
revoke all on function public.escala_alternativa_copiar(text, date, date, smallint) from public, anon;
grant execute on function public.escala_alternativa_dados(date, date, smallint) to authenticated;
grant execute on function public.escala_alternativa_gravar(jsonb, smallint) to authenticated;
grant execute on function public.escala_alternativa_copiar(text, date, date, smallint) to authenticated;
