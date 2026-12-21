-- =====================================================================
-- Produção · Estoque (21/12/2026, pedido do dono): contagem do que está guardado na produção do Sempre Vivo.
--  - Página /producao/estoque (components/ProducaoEstoque.tsx), no grupo Operação do menu.
--  - É OUTRO lugar, não a Câmara fria (/estoque = a câmara da fazenda, para onde a produção manda): as contagens
--    daqui não mexem em estoque_movimentos nem no saldo de lá.
--  - Lista de itens tirada da folha "Contagem de estoque · Sempre Vivo" (36 itens em 5 grupos).
--  - Cada contagem é aberta, preenchida item por item (grava na hora, dá para parar e continuar) e concluída.
--    O estoque da página = a última contagem concluída em que cada item foi contado. Item não contado não vira zero.
--  - Quem vê: estoque_pode. Quem edita: Câmara fria = editar (a Camila), administradores e quem já registra na câmara.
-- Nada se apaga: contagem retirada = removida_em, item fora da lista = ativo false; tudo em producao_estoque_historico.
-- Pelo chat do Claude: producao_estoque_conector.sql. Nele quem usa vem do link, por isso as funções daqui perguntam acesso_usuario().
-- =====================================================================

create table if not exists public.producao_estoque_itens (
  id uuid primary key default gen_random_uuid(),
  unidade_id text not null default 'sempre-vivo' references public.unidades(id),
  nome text not null check (length(trim(nome)) > 0),
  grupo text not null check (length(trim(grupo)) > 0),
  unidade text not null check (length(trim(unidade)) > 0),   -- L, kg, porção, un, bolinha…
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id)
);
create unique index if not exists producao_estoque_itens_nome on public.producao_estoque_itens (unidade_id, lower(nome)) where ativo;

create table if not exists public.producao_contagens (
  id uuid primary key default gen_random_uuid(),
  unidade_id text not null default 'sempre-vivo' references public.unidades(id),
  quando timestamptz not null default now(),
  contado_por text,
  observacao text,
  origem text not null default 'tela' check (origem in ('tela', 'conector')),  -- conector = lançada pelo chat do Claude
  concluida_em timestamptz,                                  -- nulo = em andamento
  removida_em timestamptz,
  criada_em timestamptz not null default now(),
  criada_por uuid references auth.users(id),
  atualizada_por uuid references auth.users(id)
);
-- uma contagem em andamento por casa: quem abre de novo continua a mesma
create unique index if not exists producao_contagens_aberta on public.producao_contagens (unidade_id) where concluida_em is null and removida_em is null;
create index if not exists producao_contagens_quando on public.producao_contagens (unidade_id, quando desc);

create table if not exists public.producao_contagem_itens (
  contagem_id uuid not null references public.producao_contagens(id),
  item_id uuid not null references public.producao_estoque_itens(id),
  contado boolean not null default true,                     -- false = desmarcado (volta a "não contado")
  total numeric not null default 0 check (total >= 0),       -- soma dos lotes
  lotes jsonb not null default '[]',                         -- [{"quantidade": 12, "validade": "2027-03-19" | null}]
  unidade text not null,                                     -- a unidade do item no dia da contagem
  observacao text,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id),
  primary key (contagem_id, item_id)
);
create index if not exists producao_contagem_itens_item on public.producao_contagem_itens (item_id);

create table if not exists public.producao_estoque_historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  antes jsonb,
  depois jsonb,
  por uuid,
  em timestamptz not null default now()
);

create or replace function public.producao_estoque_historico_gravar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return null; end if;
  insert into public.producao_estoque_historico (tabela, antes, depois, por)
  values (tg_table_name, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), public.acesso_usuario());
  return null;
end $$;
revoke execute on function public.producao_estoque_historico_gravar() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['producao_estoque_itens', 'producao_contagens', 'producao_contagem_itens', 'producao_estoque_historico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "ver" on public.%I', t);
    execute format('create policy "ver" on public.%I for select to authenticated using (public.estoque_pode((select auth.uid())))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
    execute format('create or replace trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.acesso_guarda(''operacao'', ''camara_fria'')', t);
    if t <> 'producao_estoque_historico' then
      execute format('create or replace trigger historico after insert or update on public.%I for each row execute function public.producao_estoque_historico_gravar()', t);
    end if;
  end loop;
end $$;
do $$ begin alter publication supabase_realtime add table public.producao_contagem_itens; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.producao_contagens; exception when duplicate_object then null; end $$;

-- Quem edita: para quem está em acessos vale o nível da área; a equipe das casas segue a regra da câmara fria
create or replace function public.producao_estoque_edita()
returns boolean language sql stable security definer set search_path = public as $$
  select public.acesso_usuario() is not null and case
    when exists (select 1 from public.acessos where user_id = public.acesso_usuario())
      then coalesce(public.acesso_nivel('camara_fria', public.acesso_usuario()), '') = 'editar' or coalesce(public.acesso_nivel('operacao', public.acesso_usuario()), '') = 'editar'
    else coalesce(public.estoque_pode_lancar(public.acesso_usuario()), false) end
$$;

-- Tudo o que a página precisa, de uma vez
create or replace function public.producao_estoque_dados(p_unidade text default 'sempre-vivo')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.estoque_pode(public.acesso_usuario()), false) then return null; end if;
  return jsonb_build_object(
    'edita', public.producao_estoque_edita(),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'nome', i.nome, 'grupo', i.grupo, 'unidade', i.unidade, 'ordem', i.ordem, 'ativo', i.ativo)
                order by i.ordem, i.nome), '[]') from public.producao_estoque_itens i where i.unidade_id = p_unidade),
    'atual', (select coalesce(jsonb_agg(to_jsonb(u)), '[]') from (
        select distinct on (l.item_id) l.item_id, l.contagem_id, l.total, l.lotes, l.unidade, l.observacao, c.quando
        from public.producao_contagem_itens l join public.producao_contagens c on c.id = l.contagem_id
        where c.unidade_id = p_unidade and c.concluida_em is not null and c.removida_em is null and l.contado
        order by l.item_id, c.quando desc, c.criada_em desc) u),
    'contagens', (select coalesce(jsonb_agg(to_jsonb(k) order by k.quando desc, k.criada_em desc), '[]') from (
        select c.id, c.quando, c.contado_por, c.observacao, c.concluida_em, c.criada_em, c.origem,
          (select count(*) from public.producao_contagem_itens l where l.contagem_id = c.id and l.contado) contados
        from public.producao_contagens c where c.unidade_id = p_unidade and c.removida_em is null
        order by c.quando desc limit 60) k));
end $$;

-- As linhas de uma contagem
create or replace function public.producao_contagem_ler(p_contagem uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.estoque_pode(public.acesso_usuario()), false) then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('item_id', l.item_id, 'total', l.total, 'lotes', l.lotes, 'unidade', l.unidade,
      'observacao', l.observacao, 'atualizado_em', l.atualizado_em)), '[]')
    from public.producao_contagem_itens l where l.contagem_id = p_contagem and l.contado);
end $$;

-- As últimas contagens de um item (o gráfico da ficha dele)
create or replace function public.producao_estoque_item_historico(p_item uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.estoque_pode(public.acesso_usuario()), false) then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(h) order by h.quando), '[]') from (
    select l.contagem_id, c.quando, l.total, l.unidade
    from public.producao_contagem_itens l join public.producao_contagens c on c.id = l.contagem_id
    where l.item_id = p_item and l.contado and c.concluida_em is not null and c.removida_em is null
    order by c.quando desc, c.criada_em desc limit 12) h);
end $$;

-- Abre uma contagem; se já houver uma em andamento, devolve a mesma
create or replace function public.producao_contagem_abrir(p_contado_por text default null, p_unidade text default 'sempre-vivo')
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  insert into public.producao_contagens (unidade_id, contado_por, criada_por, atualizada_por)
  values (p_unidade, nullif(trim(p_contado_por), ''), public.acesso_usuario(), public.acesso_usuario())
  on conflict (unidade_id) where concluida_em is null and removida_em is null do nothing
  returning id into v;
  if v is null then
    select id into v from public.producao_contagens where unidade_id = p_unidade and concluida_em is null and removida_em is null;
  end if;
  return v;
end $$;

-- Grava um item da contagem. p_lotes nulo = desmarcar; lista vazia = contado, não tem nada (zero)
create or replace function public.producao_contagem_item(p_contagem uuid, p_item uuid, p_lotes jsonb, p_observacao text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_un text; v_lotes jsonb := '[]'; v_total numeric := 0; l jsonb; q numeric; v public.producao_contagem_itens;
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  select i.unidade into v_un from public.producao_estoque_itens i
    join public.producao_contagens c on c.unidade_id = i.unidade_id and c.id = p_contagem and c.removida_em is null where i.id = p_item;
  if v_un is null then raise exception 'Item ou contagem não encontrados.'; end if;
  if p_lotes is not null and jsonb_typeof(p_lotes) = 'array' then
    for l in select * from jsonb_array_elements(p_lotes) loop
      q := (l->>'quantidade')::numeric;
      if q is null or q < 0 then raise exception 'Quantidade inválida.'; end if;
      if v_un not in ('L', 'kg') and q <> trunc(q) then raise exception 'Este item se conta em número inteiro (%).', v_un; end if;
      if q = 0 then continue; end if;
      v_lotes := v_lotes || jsonb_build_object('quantidade', q, 'validade', nullif(l->>'validade', '')::date);
      v_total := v_total + q;
    end loop;
  end if;
  insert into public.producao_contagem_itens as x (contagem_id, item_id, contado, total, lotes, unidade, observacao, atualizado_em, atualizado_por)
  values (p_contagem, p_item, p_lotes is not null and jsonb_typeof(p_lotes) = 'array', v_total, v_lotes, v_un, nullif(trim(p_observacao), ''), clock_timestamp(), public.acesso_usuario())
  on conflict (contagem_id, item_id) do update set contado = excluded.contado, total = excluded.total, lotes = excluded.lotes,
    unidade = excluded.unidade, observacao = excluded.observacao, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por
  returning * into v;
  return jsonb_build_object('item_id', v.item_id, 'total', v.total, 'lotes', v.lotes, 'unidade', v.unidade, 'observacao', v.observacao, 'atualizado_em', v.atualizado_em);
end $$;

-- Data, quem contou e observação; p_concluir fecha a contagem (depois de concluída continua podendo corrigir)
create or replace function public.producao_contagem_salvar(p_contagem uuid, p_quando timestamptz, p_contado_por text, p_observacao text, p_concluir boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  if p_quando > now() + interval '1 day' then raise exception 'A data da contagem está no futuro.'; end if;
  if p_concluir and not exists (select 1 from public.producao_contagem_itens where contagem_id = p_contagem and contado) then
    raise exception 'Conte pelo menos um item antes de concluir.';
  end if;
  update public.producao_contagens set quando = coalesce(p_quando, quando), contado_por = nullif(trim(p_contado_por), ''),
    observacao = nullif(trim(p_observacao), ''), atualizada_por = public.acesso_usuario(),
    concluida_em = case when p_concluir then coalesce(concluida_em, now()) else concluida_em end
  where id = p_contagem and removida_em is null;
  if not found then raise exception 'Contagem não encontrada.'; end if;
end $$;

create or replace function public.producao_contagem_remover(p_contagem uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  update public.producao_contagens set removida_em = now(), atualizada_por = public.acesso_usuario() where id = p_contagem and removida_em is null;
end $$;

-- Lista de itens: incluir, mudar, tirar da lista (ativo = false) e pôr em ordem
create or replace function public.producao_estoque_item_salvar(p_id uuid, p_nome text, p_grupo text, p_unidade text, p_ativo boolean default true, p_casa text default 'sempre-vivo')
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := p_id; v_ordem int;
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  if p_ativo and exists (select 1 from public.producao_estoque_itens where unidade_id = p_casa and ativo and lower(nome) = lower(trim(p_nome)) and id is distinct from p_id) then
    raise exception 'Já existe um item com esse nome.';
  end if;
  if v is null then
    select coalesce(max(ordem), 0) + 10 into v_ordem from public.producao_estoque_itens where unidade_id = p_casa;
    insert into public.producao_estoque_itens (unidade_id, nome, grupo, unidade, ordem, atualizado_por)
    values (p_casa, trim(p_nome), trim(p_grupo), trim(p_unidade), v_ordem, public.acesso_usuario()) returning id into v;
  else
    update public.producao_estoque_itens set nome = trim(p_nome), grupo = trim(p_grupo), unidade = trim(p_unidade), ativo = p_ativo, atualizado_por = public.acesso_usuario() where id = v;
    if not found then raise exception 'Item não encontrado.'; end if;
  end if;
  return v;
end $$;

create or replace function public.producao_estoque_itens_ordenar(p_ids uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.producao_estoque_edita() then raise exception 'Você só tem acesso para ver esta página.' using errcode = '42501'; end if;
  update public.producao_estoque_itens i set ordem = o.n * 10, atualizado_por = public.acesso_usuario()
  from unnest(p_ids) with ordinality o(id, n) where i.id = o.id and i.ordem <> o.n * 10;
end $$;

do $$ declare f text; begin
  foreach f in array array['producao_estoque_edita()', 'producao_estoque_dados(text)', 'producao_contagem_ler(uuid)', 'producao_estoque_item_historico(uuid)', 'producao_contagem_abrir(text, text)',
    'producao_contagem_item(uuid, uuid, jsonb, text)', 'producao_contagem_salvar(uuid, timestamptz, text, text, boolean)', 'producao_contagem_remover(uuid)',
    'producao_estoque_item_salvar(uuid, text, text, text, boolean, text)', 'producao_estoque_itens_ordenar(uuid[])'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- A lista da folha (só entra se ainda não houver nenhum item)
insert into public.producao_estoque_itens (grupo, nome, unidade, ordem)
select g, n, u, (row_number() over (order by o)) * 10 from (values
  (1, 'Molhos e caldos', 'Molho de tomate', 'L'), (2, 'Molhos e caldos', 'Bisque de camarão', 'L'), (3, 'Molhos e caldos', 'Demi-glace', 'L'),
  (4, 'Molhos e caldos', 'Bolonhesa', 'L'), (5, 'Molhos e caldos', 'Matriciana', 'L'), (6, 'Molhos e caldos', 'Ragu de ossobuco', 'kg'),
  (7, 'Molhos e caldos', 'Legumes fermentados', 'kg'),
  (8, 'Massas', 'Ravioli trufado', 'porção'), (9, 'Massas', 'Lasagnetta', 'porção'), (10, 'Massas', 'Nhoque', 'kg'),
  (11, 'Massas', 'Pappardelle', 'porção'), (12, 'Massas', 'Massa de pizza', 'bolinha'), (13, 'Massas', 'Arancini', 'porção'),
  (14, 'Carnes', 'Bife de chorizo', 'porção'), (15, 'Carnes', 'Medalhão de filé', 'porção'), (16, 'Carnes', 'Carpaccio de angus', 'porção'),
  (17, 'Carnes', 'Filé para steak tartar', 'kg'), (18, 'Carnes', 'Cupim braseado', 'porção'), (19, 'Carnes', 'Hambúrguer', 'un'),
  (20, 'Carnes', 'Almôndega', 'un'), (21, 'Carnes', 'Frango defumado', 'kg'),
  (22, 'Peixes e frutos do mar', 'Camarão limpo', 'kg'), (23, 'Peixes e frutos do mar', 'Gamberoni', 'porção'), (24, 'Peixes e frutos do mar', 'Polvo', 'kg'),
  (25, 'Peixes e frutos do mar', 'Robalo', 'porção'), (26, 'Peixes e frutos do mar', 'Ceviche de robalo', 'kg'),
  (27, 'Pães e padaria', 'Pão natural (branco)', 'un'), (28, 'Pães e padaria', 'Pão preto', 'un'), (29, 'Pães e padaria', 'Pão castanha', 'un'),
  (30, 'Pães e padaria', 'Pão de hambúrguer', 'un'), (31, 'Pães e padaria', 'Brioche de forma', 'un'), (32, 'Pães e padaria', 'Pão de leite', 'un'),
  (33, 'Pães e padaria', 'Pão australiano', 'un'), (34, 'Pães e padaria', 'Mini croissant', 'un'), (35, 'Pães e padaria', 'Pão de queijo', 'kg'),
  (36, 'Pães e padaria', 'Tortas', 'un')) v(o, g, n, u)
where not exists (select 1 from public.producao_estoque_itens);
