-- Contagem de estoque, perdas e CMV de cada casa (21/12/2026, pedido do dono; conceito do Cicchetti Management, melhorado).
-- Telas: /unidade/<casa>/estoque/{contagem,itens,perdas,cmv}. Começa em João Pessoa; toda linha tem a casa (unidade_id).
--   compra (as notas da casa, sozinhas) → comida, bebida ou fora → item contado × quanto vem em cada embalagem → contagem → CMV
--   CMV = o que tinha + o que entrou − o que sobrou, da contagem de um mês à do mês seguinte (cada área na data dela).
-- Não confundir com estoque_* (câmara fria da Produção) nem com producao_* (estoque da produção do Sempre Vivo).
-- As tabelas são fechadas para todo login: só estas funções leem e gravam, e cada uma confere a casa e o papel na primeira linha.
-- (Por isso não têm acesso_guarda, que só conhece a equipe do grupo: o dono da franquia e os chefes entram por `vinculos`.)
-- Nada se apaga: contagem cancelada, item fora da lista e perda retirada ficam guardados; tudo em cmv_historico.
-- A lista de itens de cada casa é dado dela e fica fora do GitHub.

create table if not exists public.cmv_itens (
  id uuid primary key default gen_random_uuid(),
  unidade_id text not null references public.unidades(id),
  nome text not null check (length(btrim(nome)) between 1 and 120),
  area text not null check (area in ('cozinha', 'bar')),
  grupo text not null check (length(btrim(grupo)) between 1 and 60),
  lugar text,                                   -- onde fica guardado, para contar andando
  unidade text not null check (length(btrim(unidade)) between 1 and 30),  -- como se conta: garrafa, lata, kg, porção…
  preco_base numeric check (preco_base >= 0),   -- usado só quando não há compra ligada
  origem text not null default 'tela' check (origem in ('nota', 'cardapio', 'camara', 'contagem', 'tela')),
  duvida text,                                  -- o que alguém precisa confirmar neste item
  ativo boolean not null default true,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);
create unique index if not exists cmv_itens_nome on public.cmv_itens (unidade_id, area, lower(btrim(nome))) where ativo;

-- O que cada descrição de nota é. Vale para as notas que ainda vão chegar do mesmo fornecedor.
create table if not exists public.cmv_ligacoes (
  id bigint generated always as identity primary key,
  unidade_id text not null references public.unidades(id),
  fornecedor_raiz text not null, descricao_norm text not null, unidade_compra text not null,
  destino text not null check (destino in ('item', 'cozinha', 'bar', 'fora')),  -- cozinha/bar = entra no custo, mas não se conta
  item_id uuid references public.cmv_itens(id),
  fator numeric check (fator > 0),              -- 1 unidade da nota = fator unidades do item (1 CX = 24 garrafas)
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  unique (unidade_id, fornecedor_raiz, descricao_norm, unidade_compra),
  check ((destino = 'item') = (item_id is not null and fator is not null))
);
create index if not exists cmv_ligacoes_item on public.cmv_ligacoes (item_id);

-- Quando a mercadoria chegou, se foi em outro dia que não o da emissão da nota
create table if not exists public.cmv_notas (
  unidade_id text not null references public.unidades(id), chave text not null, chegou_em date not null,
  atualizado_em timestamptz not null default now(), atualizado_por uuid, primary key (unidade_id, chave)
);

create table if not exists public.cmv_contagens (
  id uuid primary key default gen_random_uuid(),
  unidade_id text not null references public.unidades(id),
  area text not null check (area in ('cozinha', 'bar')),
  tipo text not null default 'mensal' check (tipo in ('mensal', 'conferencia')),  -- conferência não fecha mês
  mes date not null check (extract(day from mes) = 1),   -- o mês que esta contagem fecha
  fecha_em date not null,                                -- o último dia de venda que já passou quando se contou
  situacao text not null default 'aberta' check (situacao in ('aberta', 'fechada', 'cancelada')),
  contado_por text, motivo text,
  criada_em timestamptz not null default now(), criada_por uuid,
  fechada_em timestamptz, fechada_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);
create unique index if not exists cmv_contagens_aberta on public.cmv_contagens (unidade_id, area) where situacao = 'aberta';
create unique index if not exists cmv_contagens_mes on public.cmv_contagens (unidade_id, area, mes) where tipo = 'mensal' and situacao <> 'cancelada';

create table if not exists public.cmv_contagem_itens (
  contagem_id uuid not null references public.cmv_contagens(id),
  item_id uuid not null references public.cmv_itens(id),
  nome text not null, grupo text not null, unidade text not null,   -- como era no dia
  quantidade numeric check (quantidade between 0 and 999999),       -- nulo = não contado; zero = não tem
  conta text,                                                       -- como a pessoa digitou: 12+5,5
  preco numeric check (preco >= 0), preco_de text check (preco_de in ('nota', 'base', 'digitado')), preco_info jsonb,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  primary key (contagem_id, item_id)
);
create index if not exists cmv_contagem_itens_item on public.cmv_contagem_itens (item_id);

create table if not exists public.cmv_perdas (
  id uuid primary key default gen_random_uuid(),
  unidade_id text not null references public.unidades(id),
  dia date not null, area text not null check (area in ('cozinha', 'bar')),
  motivo text not null check (motivo in ('quebrou', 'venceu', 'voltou', 'erro', 'equipe', 'outro')),  -- equipe = refeição da equipe, não é perda
  item_id uuid references public.cmv_itens(id),
  descricao text not null check (length(btrim(descricao)) between 1 and 160),
  quantidade numeric not null check (quantidade > 0 and quantidade <= 999999), unidade text not null,
  preco numeric check (preco >= 0), observacao text,
  criada_em timestamptz not null default now(), criada_por uuid,
  removida_em timestamptz, atualizado_por uuid
);
create index if not exists cmv_perdas_dia on public.cmv_perdas (unidade_id, dia);

-- Quem é "equipe da casa" e conta uma área (o chefe de cozinha, o chefe de bar)
create table if not exists public.cmv_quem_conta (
  unidade_id text not null references public.unidades(id), user_id uuid not null references auth.users(id),
  area text not null check (area in ('cozinha', 'bar')), ativo boolean not null default true,
  atualizado_em timestamptz not null default now(), atualizado_por uuid, primary key (unidade_id, user_id, area)
);

create table if not exists public.cmv_historico (
  id bigint generated always as identity primary key, tabela text not null, unidade_id text, antes jsonb, depois jsonb, por uuid, em timestamptz not null default now()
);
create index if not exists cmv_historico_em on public.cmv_historico (unidade_id, em desc);

create or replace function public.cmv_historico_gravar() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_un text := to_jsonb(new)->>'unidade_id';
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - 'atualizado_em' = to_jsonb(new) - 'atualizado_em' then return null; end if;
  if tg_table_name = 'cmv_contagem_itens' then select c.unidade_id into v_un from public.cmv_contagens c where c.id = new.contagem_id; end if;
  insert into public.cmv_historico (tabela, unidade_id, antes, depois, por) values (tg_table_name, v_un, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), public.acesso_usuario());
  return null;
end $$;
revoke execute on function public.cmv_historico_gravar() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['cmv_itens', 'cmv_ligacoes', 'cmv_notas', 'cmv_contagens', 'cmv_contagem_itens', 'cmv_perdas', 'cmv_quem_conta', 'cmv_historico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
    if t <> 'cmv_historico' then execute format('create or replace trigger historico after insert or update on public.%I for each row execute function public.cmv_historico_gravar()', t); end if;
  end loop;
end $$;

-- ---------- quem pode o quê ----------
-- gestao = vê valores e muda a lista; conta = conta e lança perda, sem ver dinheiro; nulo = nada
create or replace function public.cmv_nivel(p_unidade text) returns text language sql stable security definer set search_path to 'public' as $$
  select case when not public.unidade_pode_ver(p_unidade) then null else (
    select case when p in ('administrador', 'equipe_central', 'franqueado') then 'gestao'
                when p = 'gerente' or exists (select 1 from public.cmv_quem_conta q where q.unidade_id = p_unidade and q.user_id = public.acesso_usuario() and q.ativo) then 'conta' end
    from public.unidade_papel_de(public.acesso_usuario(), p_unidade) p) end
$$;
create or replace function public.cmv_areas(p_unidade text) returns text[] language sql stable security definer set search_path to 'public' as $$
  select case when public.cmv_nivel(p_unidade) is null then '{}'::text[]
    when public.unidade_papel_de(public.acesso_usuario(), p_unidade) in ('administrador', 'equipe_central', 'franqueado', 'gerente') then array['cozinha', 'bar']
    else (select coalesce(array_agg(q.area order by q.area desc), '{}') from public.cmv_quem_conta q where q.unidade_id = p_unidade and q.user_id = public.acesso_usuario() and q.ativo) end
$$;
-- Para na hora se a pessoa não pode; p_area nula = só confere a casa
create or replace function public.cmv_exigir(p_unidade text, p_nivel text, p_area text default null) returns void language plpgsql stable security definer set search_path to 'public' as $$
declare v text := public.cmv_nivel(p_unidade);
begin
  if v is null then raise exception 'Seu acesso não inclui o estoque desta casa.' using errcode = '42501'; end if;
  if p_nivel = 'gestao' and v <> 'gestao' then raise exception 'Só quem cuida da casa pode fazer isso.' using errcode = '42501'; end if;
  if p_area is not null and not (p_area = any(public.cmv_areas(p_unidade))) then raise exception 'Você conta só a sua área.' using errcode = '42501'; end if;
end $$;

-- O dia de venda que ainda corre (em João Pessoa vira às 6h) e o caixa da casa
create or replace function public.cmv_caixa(p_unidade text, out caixa text, out corre date) language plpgsql stable security definer set search_path to 'public' as $$
begin
  select e.codigo, (now() at time zone 'America/Fortaleza' - make_interval(hours => coalesce(t.vira_dia_hora, 0)))::date into caixa, corre
  from public.unidade_ids_externos e join public.totvs_unidades t on t.id = e.codigo
  where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.ate is null and e.parte is distinct from 'producao' and t.loja is not null limit 1;
  corre := coalesce(corre, (now() at time zone 'America/Fortaleza')::date);
end $$;

-- ---------- as compras da casa, linha a linha ----------
-- as vendas da Produção cuja nota ainda não chegou: poucas linhas, achadas sem ler o índice de compras inteiro
create index if not exists indice_compras_emi on public.indice_compras (empresa_cnpj) where ref like 'emi:%' and ativo;
-- custo = o item com a parte dele no imposto, no frete e no desconto da nota (a soma dá sempre o valor da nota)
create or replace function public.cmv_linhas(p_unidade text)
returns table (chave text, dia date, emissao date, fornecedor text, raiz text, norm text, un text, descricao text, categoria text, grupo text, quantidade numeric, custo numeric, brinde boolean,
  area text, destino text, item_id uuid, fator numeric)
language sql stable security definer set search_path to 'public' as $$
  with n as materialized (
    select t.chave, (t.emissao at time zone 'America/Fortaleza')::date emissao, t.valor,
      -- o dia da chegada marcado quando a nota ainda era só a da Produção (emi:<id>) continua valendo
      (select z.chegou_em from public.nfe_emitidas m join public.cmv_notas z on z.unidade_id = p_unidade and z.chave = 'emi:' || m.id where m.chave = t.chave limit 1) chegou_antes
    from public.unidade_empresas e join public.notas t on t.empresa_cnpj = e.cnpj
    where e.unidade_id = p_unidade and e.papel = 'compra' and e.ate is null and t.situacao is distinct from 'cancelada'
    union all   -- a Produção já emitiu e a nota ainda não chegou à casa: o índice guarda como emi:<id> e desliga quando ela chega
    select i.ref, min(i.data), null, null from public.unidade_empresas e join public.indice_compras i on i.empresa_cnpj = e.cnpj
    where e.unidade_id = p_unidade and e.papel = 'compra' and e.ate is null and i.ref like 'emi:%' and i.ativo group by i.ref
  ), c as materialized (
    select i.* , sum(i.gasto) over (partition by i.ref) soma from public.indice_compras i where i.ref in (select n.chave from n) and i.ativo and not coalesce(i.duplicada, false)
  )
  select n.chave, coalesce(cn.chegou_em, n.chegou_antes, n.emissao), n.emissao, case when c.fornecedor_grupo then 'Produção' else coalesce(nullif(btrim(c.fornecedor_nome), ''), 'Fornecedor sem nome') end, coalesce(c.fornecedor_raiz, ''), c.descricao_norm, upper(coalesce(c.unidade, '')),
    c.descricao, c.categoria, c.grupo, c.quantidade,
    case when c.tipo = 'bonificacao' then 0 else c.gasto * case when c.soma > 0 and n.valor / c.soma between 0.9 and 1.6 then n.valor / c.soma else 1 end end, c.tipo = 'bonificacao',
    case when l.destino = 'item' then i.area when l.destino in ('cozinha', 'bar') then l.destino when l.destino = 'fora' then null when c.categoria = 'Bebida' then 'bar' when c.categoria = 'Comida' then 'cozinha' end,
    case when l.destino <> 'item' or i.ativo then l.destino end, l.item_id, l.fator   -- item tirado da lista: destino vazio, volta a pedir ligação; o preço dele continua
  from n join c on c.ref = n.chave and c.tipo in ('compra', 'interna', 'bonificacao')
  left join public.cmv_notas cn on cn.unidade_id = p_unidade and cn.chave = n.chave
  left join public.cmv_ligacoes l on l.unidade_id = p_unidade and l.fornecedor_raiz = coalesce(c.fornecedor_raiz, '') and l.descricao_norm = c.descricao_norm and l.unidade_compra = upper(coalesce(c.unidade, ''))
  left join public.cmv_itens i on i.id = l.item_id
$$;

-- O preço de cada item num dia: a última compra até ali; sem ela, a primeira depois; sem nota, o preço do cadastro
create or replace function public.cmv_precos(p_unidade text, p_ate date)
returns table (item_id uuid, preco numeric, de text, info jsonb) language sql stable security definer set search_path to 'public' as $$
  select i.id, coalesce(u.preco, i.preco_base), case when u.preco is not null then 'nota' when i.preco_base is not null then 'base' end,
    case when u.preco is not null then jsonb_build_object('dia', u.dia, 'fornecedor', u.fornecedor, 'chave', u.chave) end
  from public.cmv_itens i left join (
    select distinct on (l.item_id) l.item_id, round(l.custo / (l.quantidade * l.fator), 4) preco, l.dia, l.fornecedor, l.chave
    from public.cmv_linhas(p_unidade) l where l.item_id is not null and not l.brinde and l.custo > 0 and l.quantidade > 0
    order by l.item_id, (l.dia <= p_ate) desc, case when l.dia <= p_ate then p_ate - l.dia else l.dia - p_ate end, l.chave) u on u.item_id = i.id
  where i.unidade_id = p_unidade
$$;

do $$ declare f text; begin
  foreach f in array array['cmv_nivel(text)', 'cmv_areas(text)', 'cmv_exigir(text, text, text)', 'cmv_caixa(text)', 'cmv_linhas(text)', 'cmv_precos(text, date)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- ---------- LER ----------
-- A lista de itens, as contagens e o que sobrou na última de cada área
create or replace function public.cmv_estoque(p_unidade text) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_gestao boolean; v_areas text[]; v_hoje date;
begin
  perform public.cmv_exigir(p_unidade, 'conta');
  v_gestao := public.cmv_nivel(p_unidade) = 'gestao'; v_areas := public.cmv_areas(p_unidade); v_hoje := (select corre from public.cmv_caixa(p_unidade));
  return (
    with ult as (select distinct on (c.area) c.id, c.area, c.fecha_em from public.cmv_contagens c where c.unidade_id = p_unidade and c.situacao = 'fechada' order by c.area, c.fecha_em desc, c.fechada_em desc),
    pr as materialized (select * from public.cmv_precos(p_unidade, v_hoje) where v_gestao),
    lig as (select l.item_id, count(*) n from public.cmv_ligacoes l where l.unidade_id = p_unidade and l.item_id is not null group by 1)
    select jsonb_build_object('gestao', v_gestao, 'areas', v_areas, 'hoje', v_hoje,
      'itens', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'nome', i.nome, 'area', i.area, 'grupo', i.grupo, 'lugar', i.lugar, 'unidade', i.unidade, 'origem', i.origem, 'duvida', case when v_gestao then i.duvida end, 'ativo', i.ativo,
            'ultima', case when u.id is not null then jsonb_build_object('quantidade', x.quantidade, 'unidade', x.unidade, 'em', u.fecha_em) end)
            || case when v_gestao then jsonb_build_object('preco_base', i.preco_base, 'preco', pr.preco, 'preco_de', pr.de, 'preco_info', pr.info, 'ligadas', coalesce(lig.n, 0), 'ultimo_preco', x.preco) else '{}' end
            order by i.grupo, i.nome), '[]')
          from public.cmv_itens i left join ult u on u.area = i.area left join public.cmv_contagem_itens x on x.contagem_id = u.id and x.item_id = i.id
          left join pr on pr.item_id = i.id left join lig on lig.item_id = i.id
          where i.unidade_id = p_unidade and i.area = any(v_areas) and (i.ativo or v_gestao or x.quantidade > 0)),
      'contagens', (select coalesce(jsonb_agg(to_jsonb(k) order by k.fecha_em desc, k.criada_em desc), '[]') from (
          select c.id, c.area, c.tipo, c.mes, c.fecha_em, c.situacao, c.contado_por, c.criada_em, c.fechada_em, s.contados, s.faltam, case when v_gestao then s.sem_preco end sem_preco, case when v_gestao then s.valor end valor
          from public.cmv_contagens c cross join lateral (
            select count(*) filter (where x.quantidade is not null) contados, count(*) filter (where x.quantidade is null) faltam,
                   count(*) filter (where x.quantidade > 0 and x.preco is null) sem_preco, coalesce(sum(round(x.quantidade * x.preco, 2)), 0) valor
            from public.cmv_contagem_itens x where x.contagem_id = c.id) s
          where c.unidade_id = p_unidade and c.area = any(v_areas) and c.situacao <> 'cancelada' order by c.fecha_em desc, c.criada_em desc limit 60) k),
      'a_ligar', case when v_gestao then (select count(distinct (l.raiz, l.norm, l.un)) from public.cmv_linhas(p_unidade) l where l.destino is null and l.area is not null) end));
end $$;

-- As linhas de uma contagem: aberta = a lista de hoje; fechada = o retrato do dia
create or replace function public.cmv_contagem(p_unidade text, p_contagem uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare c public.cmv_contagens; v_gestao boolean;
begin
  perform public.cmv_exigir(p_unidade, 'conta');
  select * into c from public.cmv_contagens where id = p_contagem and unidade_id = p_unidade;
  if c.id is null then raise exception 'Contagem não encontrada.'; end if;
  perform public.cmv_exigir(p_unidade, 'conta', c.area);
  v_gestao := public.cmv_nivel(p_unidade) = 'gestao';
  return jsonb_build_object('id', c.id, 'area', c.area, 'tipo', c.tipo, 'mes', c.mes, 'fecha_em', c.fecha_em, 'situacao', c.situacao, 'contado_por', c.contado_por, 'motivo', c.motivo, 'fechada_em', c.fechada_em,
    'linhas', (select coalesce(jsonb_agg(z.j order by z.grupo, z.nome), '[]') from (
      select coalesce(case when c.situacao <> 'aberta' then x.nome end, i.nome) nome, coalesce(case when c.situacao <> 'aberta' then x.grupo end, i.grupo) grupo,
        jsonb_build_object('item', i.id, 'nome', coalesce(case when c.situacao <> 'aberta' then x.nome end, i.nome), 'grupo', coalesce(case when c.situacao <> 'aberta' then x.grupo end, i.grupo), 'lugar', i.lugar,
          'unidade', coalesce(x.unidade, i.unidade), 'duvida', case when v_gestao then i.duvida end, 'quantidade', x.quantidade, 'conta', x.conta, 'visto', x.atualizado_em)
        || case when v_gestao then jsonb_build_object('preco', x.preco, 'preco_de', x.preco_de, 'preco_info', x.preco_info) else '{}' end j
      from public.cmv_itens i left join public.cmv_contagem_itens x on x.item_id = i.id and x.contagem_id = c.id
      where i.unidade_id = p_unidade and (x.contagem_id is not null or (c.situacao = 'aberta' and i.ativo and i.area = c.area))) z));
end $$;

-- O que veio nas notas e o que cada coisa é
create or replace function public.cmv_ligacoes_ver(p_unidade text) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform public.cmv_exigir(p_unidade, 'gestao');
  return (select coalesce(jsonb_agg(to_jsonb(z) order by z.dia desc, z.descricao), '[]') from (
    select l.raiz, l.norm, l.un, (array_agg(l.descricao order by l.dia desc))[1] descricao, max(l.fornecedor) fornecedor, max(l.dia) dia, sum(l.quantidade) quantidade, round(sum(l.custo), 2) valor, bool_and(l.brinde) brinde,
      max(l.categoria) categoria, max(l.grupo) grupo, max(l.area) area, max(l.destino) destino, (array_agg(l.item_id) filter (where l.destino = 'item'))[1] item, max(l.fator) filter (where l.destino = 'item') fator
    from public.cmv_linhas(p_unidade) l group by 1, 2, 3) z);
end $$;

create or replace function public.cmv_perdas_ver(p_unidade text, p_mes date) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_gestao boolean;
begin
  perform public.cmv_exigir(p_unidade, 'conta');
  v_gestao := public.cmv_nivel(p_unidade) = 'gestao';
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'dia', p.dia, 'area', p.area, 'motivo', p.motivo, 'item', p.item_id, 'descricao', p.descricao, 'quantidade', p.quantidade, 'unidade', p.unidade, 'observacao', p.observacao,
        'pode_tirar', v_gestao or (p.criada_por = public.acesso_usuario() and p.criada_em > now() - interval '24 hours'))
      || case when v_gestao then jsonb_build_object('valor', round(p.quantidade * p.preco, 2)) else '{}' end order by p.dia desc, p.criada_em desc), '[]')
    from public.cmv_perdas p where p.unidade_id = p_unidade and p.removida_em is null and p.area = any(public.cmv_areas(p_unidade))
      and p.dia >= date_trunc('month', p_mes)::date and p.dia < (date_trunc('month', p_mes) + interval '1 month')::date);
end $$;

-- A conta do mês, cada área no período dela: do dia seguinte à contagem que fechou o mês anterior até a que fecha este
create or replace function public.cmv_mes(p_unidade text, p_mes date) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_mes date := date_trunc('month', p_mes)::date; v_caixa text; v_corre date; v_primeira date; v_areas jsonb := '[]'; a text; ini public.cmv_contagens; fim public.cmv_contagens; v_de date; v_ate date; j jsonb; v_fora jsonb; v_sem jsonb; v_ini date; v_fim date;
begin
  perform public.cmv_exigir(p_unidade, 'gestao');
  select caixa, corre into v_caixa, v_corre from public.cmv_caixa(p_unidade);
  select min(t.dia) into v_primeira from public.totvs_dias t where t.unidade_id = v_caixa and t.total > 0;
  foreach a in array array['cozinha', 'bar'] loop
    ini := null; fim := null;
    select * into fim from public.cmv_contagens c where c.unidade_id = p_unidade and c.area = a and c.tipo = 'mensal' and c.situacao = 'fechada' and c.mes = v_mes;
    select * into ini from public.cmv_contagens c where c.unidade_id = p_unidade and c.area = a and c.tipo = 'mensal' and c.situacao = 'fechada' and c.mes < v_mes order by c.mes desc limit 1;
    v_de := ini.fecha_em + 1; v_ate := coalesce(fim.fecha_em, v_corre);
    with l as materialized (select * from public.cmv_linhas(p_unidade) l where l.area = a and not l.brinde and (v_de is null or l.dia >= v_de) and l.dia <= v_ate),
    v as (select coalesce(sum((t.resumo->>(case a when 'bar' then 'bebida' else 'comida' end))::numeric), 0) vendas, count(*) dias from public.totvs_dias t
      where t.unidade_id = v_caixa and t.total > 0 and t.status is distinct from 'sem_movimento' and (v_de is null or t.dia >= v_de) and t.dia <= v_ate),
    p as (select coalesce(sum(round(x.quantidade * x.preco, 2)) filter (where x.motivo <> 'equipe'), 0) perdas, coalesce(sum(round(x.quantidade * x.preco, 2)) filter (where x.motivo = 'equipe'), 0) equipe, count(*) filter (where x.preco is null) sem_preco
      from public.cmv_perdas x where x.unidade_id = p_unidade and x.area = a and x.removida_em is null and (v_de is null or x.dia >= v_de) and x.dia <= v_ate),
    -- sem nenhuma contagem antes, o mês da abertura começa do zero; um mês depois dele espera a contagem que falta
    e as (select case when ini.id is null and v_primeira is not null and v_mes > date_trunc('month', v_primeira) then 'falta_inicial'
                      when ini.id is not null and ini.mes < v_mes - interval '1 month' then 'falta_inicial' when fim.id is not null then 'pronto' else 'aberto' end estado)
    select jsonb_build_object('area', a, 'estado', e.estado, 'de', v_de, 'ate', v_ate, 'inicial', public.cmv_contagem_resumo(ini.id), 'final', public.cmv_contagem_resumo(fim.id),
      'compras', (select round(coalesce(sum(custo), 0), 2) from l), 'notas', (select count(distinct chave) from l), 'sem_ligacao', (select count(distinct (raiz, norm, un)) from l where destino is null),
      'fornecedores', (select coalesce(jsonb_agg(to_jsonb(f) order by f.valor desc), '[]') from (select fornecedor, round(sum(custo), 2) valor, count(distinct chave) notas from l group by 1) f),
      'grupos', (select coalesce(jsonb_agg(to_jsonb(g) order by g.valor desc), '[]') from (select coalesce(i.grupo, l.grupo) grupo, round(sum(l.custo), 2) valor from l left join public.cmv_itens i on i.id = l.item_id group by 1) g),
      -- notas do mês antes da contagem e do dia seguinte a ela: a mercadoria pode ter chegado depois de contar, ou antes da nota
      'virada', case when fim.id is not null then (select coalesce(jsonb_agg(to_jsonb(z) order by z.emissao desc, z.fornecedor), '[]') from (
          select x.chave, max(x.fornecedor) fornecedor, max(x.emissao) emissao, max(x.dia) chegou, round(sum(x.custo), 2) valor from public.cmv_linhas(p_unidade) x
          where x.area = a and not x.brinde and x.emissao between fim.fecha_em - 30 and fim.fecha_em + 1 group by 1) z) end,
      'vendas', v.vendas, 'dias_com_venda', v.dias, 'perdas', p.perdas, 'equipe', p.equipe, 'perdas_sem_preco', p.sem_preco) into j from v, p, e;
    v_areas := v_areas || j; v_ini := least(v_ini, coalesce(v_de, '2000-01-01')); v_fim := greatest(v_fim, v_ate);
  end loop;
  select coalesce(jsonb_agg(to_jsonb(f) order by f.valor desc), '[]') into v_fora from (
    select l.categoria, round(sum(l.custo), 2) valor from public.cmv_linhas(p_unidade) l where l.area is null and not l.brinde and l.dia >= v_mes and l.dia < v_mes + interval '1 month' group by 1) f;
  -- nota que chegou só em resumo: o valor existe, os itens não, então ainda não está no custo
  select coalesce(jsonb_agg(to_jsonb(f) order by f.dia desc), '[]') into v_sem from (
    select coalesce(nullif(btrim(t.emitente_nome), ''), 'Fornecedor sem nome') fornecedor, (t.emissao at time zone 'America/Fortaleza')::date dia, t.valor from public.unidade_empresas u join public.notas t on t.empresa_cnpj = u.cnpj
    where u.unidade_id = p_unidade and u.papel = 'compra' and u.ate is null and t.situacao is distinct from 'cancelada' and (t.emissao at time zone 'America/Fortaleza')::date between v_ini and v_fim
      and not exists (select 1 from public.indice_compras i where i.ref = t.chave)) f;
  return jsonb_build_object('mes', v_mes, 'hoje', v_corre, 'primeira_venda', v_primeira, 'areas', v_areas, 'fora', v_fora, 'sem_itens', v_sem);
end $$;

create or replace function public.cmv_contagem_resumo(p_contagem uuid) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', c.id, 'fecha_em', c.fecha_em, 'mes', c.mes, 'contado_por', c.contado_por, 'valor', coalesce(sum(round(x.quantidade * x.preco, 2)), 0),
    'nao_contados', count(*) filter (where x.item_id is not null and x.quantidade is null), 'sem_preco', count(*) filter (where x.quantidade > 0 and x.preco is null))
  from public.cmv_contagens c left join public.cmv_contagem_itens x on x.contagem_id = c.id where c.id = p_contagem group by c.id
$$;
revoke execute on function public.cmv_contagem_resumo(uuid) from public, anon, authenticated;

-- ---------- CONTAR ----------
create or replace function public.cmv_contagem_abrir(p_unidade text, p_area text, p_fecha_em date, p_mes date, p_contado_por text default null, p_tipo text default 'mensal') returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v uuid; v_mes date := date_trunc('month', p_mes)::date; v_corre date;
begin
  perform public.cmv_exigir(p_unidade, 'conta', coalesce(p_area, '?'));
  select id into v from public.cmv_contagens where unidade_id = p_unidade and area = p_area and situacao = 'aberta';
  if v is not null then return v; end if;   -- já há uma em andamento: continua a mesma
  v_corre := (select corre from public.cmv_caixa(p_unidade));
  if p_fecha_em is null or p_mes is null then raise exception 'Escolha o dia e o mês da contagem.'; end if;
  if p_fecha_em > (now() at time zone 'America/Fortaleza')::date then raise exception 'O dia da contagem ainda não chegou.'; end if;
  if p_fecha_em < v_corre - 45 then raise exception 'Esse dia já passou há muito tempo. A contagem é do que está na casa agora.'; end if;
  if coalesce(p_tipo, 'mensal') = 'mensal' then
    if p_fecha_em not between v_mes + 20 and (v_mes + interval '1 month')::date + 14 then raise exception 'A contagem que fecha o mês é feita nos últimos dias dele ou nos primeiros do mês seguinte.'; end if;
    if exists (select 1 from public.cmv_contagens where unidade_id = p_unidade and area = p_area and tipo = 'mensal' and situacao <> 'cancelada' and mes = v_mes) then raise exception 'Este mês já tem a contagem desta área.'; end if;
    if exists (select 1 from public.cmv_contagens where unidade_id = p_unidade and area = p_area and tipo = 'mensal' and situacao <> 'cancelada' and ((mes < v_mes and fecha_em >= p_fecha_em) or (mes > v_mes and fecha_em <= p_fecha_em))) then
      raise exception 'O dia não combina com a contagem do outro mês.'; end if;
  end if;
  insert into public.cmv_contagens (unidade_id, area, tipo, mes, fecha_em, contado_por, criada_por, atualizado_por)
  values (p_unidade, p_area, coalesce(p_tipo, 'mensal'), v_mes, p_fecha_em, nullif(left(btrim(p_contado_por), 80), ''), public.acesso_usuario(), public.acesso_usuario())
  on conflict do nothing returning id into v;
  if v is null then select id into v from public.cmv_contagens where unidade_id = p_unidade and area = p_area and situacao = 'aberta'; end if;
  if v is null then raise exception 'Não deu para abrir a contagem. Tente de novo.'; end if;
  return v;
end $$;

-- Grava um item. p_quantidade nula = volta a "não contado"; zero = não tem.
-- p_visto = o momento da linha que a pessoa tinha na tela: se outra pessoa mudou depois, nada é gravado e volta o que está lá.
create or replace function public.cmv_contar(p_contagem uuid, p_item uuid, p_quantidade numeric, p_conta text default null, p_visto timestamptz default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare c public.cmv_contagens; i public.cmv_itens; x public.cmv_contagem_itens;
begin
  select * into c from public.cmv_contagens where id = p_contagem for share;
  perform public.cmv_exigir(c.unidade_id, 'conta', coalesce(c.area, '?'));
  if c.situacao <> 'aberta' then raise exception 'Esta contagem já foi concluída.'; end if;
  select * into i from public.cmv_itens where id = p_item and unidade_id = c.unidade_id and area = c.area;
  if i.id is null then raise exception 'Este item não é desta contagem.'; end if;
  if p_quantidade < 0 or p_quantidade > 999999 then raise exception 'Confira a quantidade.'; end if;
  if p_conta is not null and p_conta !~ '^[0-9., +]{1,60}$' then raise exception 'Use só números, vírgula e +.'; end if;
  insert into public.cmv_contagem_itens as t (contagem_id, item_id, nome, grupo, unidade, quantidade, conta, atualizado_em, atualizado_por)
  values (c.id, i.id, i.nome, i.grupo, i.unidade, round(p_quantidade, 3), p_conta, clock_timestamp(), public.acesso_usuario())
  on conflict (contagem_id, item_id) do update set quantidade = excluded.quantidade, conta = excluded.conta, nome = excluded.nome, grupo = excluded.grupo,   -- a unidade da linha não muda: é a que está na tela
    atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por
    where t.atualizado_em is not distinct from p_visto or t.quantidade is not distinct from excluded.quantidade
      or t.quantidade is null   -- em branco (concluída e reaberta): o número contado sem internet entra
  returning * into x;
  if x.item_id is null then
    select * into x from public.cmv_contagem_itens where contagem_id = c.id and item_id = i.id;
    return jsonb_build_object('conflito', true, 'quantidade', x.quantidade, 'conta', x.conta, 'visto', x.atualizado_em);
  end if;
  return jsonb_build_object('quantidade', x.quantidade, 'conta', x.conta, 'visto', x.atualizado_em);
end $$;

-- Fecha e congela o preço de cada item. Item em branco não vira zero: sem p_faltando, não fecha.
create or replace function public.cmv_contagem_concluir(p_contagem uuid, p_faltando boolean default false) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c public.cmv_contagens; v_faltam int; v_feitos int;
begin
  select * into c from public.cmv_contagens where id = p_contagem for update;
  perform public.cmv_exigir(c.unidade_id, 'conta', coalesce(c.area, '?'));
  if c.situacao <> 'aberta' then raise exception 'Esta contagem já foi concluída.'; end if;
  select count(*) filter (where x.quantidade is null), count(x.quantidade) into v_faltam, v_feitos
  from public.cmv_itens i left join public.cmv_contagem_itens x on x.item_id = i.id and x.contagem_id = c.id where i.unidade_id = c.unidade_id and i.area = c.area and (i.ativo or x.quantidade is not null);
  if v_feitos = 0 then raise exception 'Conte pelo menos um item antes de concluir.'; end if;
  if v_faltam > 0 and not coalesce(p_faltando, false) then raise exception 'Faltam % itens. Item em branco não é zero.', v_faltam; end if;
  insert into public.cmv_contagem_itens (contagem_id, item_id, nome, grupo, unidade, atualizado_por)
  select c.id, i.id, i.nome, i.grupo, i.unidade, public.acesso_usuario() from public.cmv_itens i where i.unidade_id = c.unidade_id and i.area = c.area and i.ativo on conflict do nothing;
  -- reaberta: fica o preço que alguém digitou e o de item que mudou de unidade depois; o resto é refeito
  update public.cmv_contagem_itens x set nome = i.nome, grupo = i.grupo, preco = p.preco, preco_de = p.de, preco_info = p.info
  from public.cmv_itens i, public.cmv_precos(c.unidade_id, c.fecha_em) p where x.contagem_id = c.id and i.id = x.item_id and p.item_id = x.item_id and x.preco_de is distinct from 'digitado'
    and x.unidade = i.unidade and (p.preco is not null or x.preco is null);
  update public.cmv_contagens set situacao = 'fechada', fechada_em = now(), fechada_por = public.acesso_usuario(), atualizado_em = now(), atualizado_por = public.acesso_usuario() where id = c.id;
  return jsonb_build_object('faltam', v_faltam, 'contados', v_feitos);
end $$;

create or replace function public.cmv_contagem_reabrir(p_contagem uuid, p_motivo text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c public.cmv_contagens;
begin
  select * into c from public.cmv_contagens where id = p_contagem for update;
  perform public.cmv_exigir(c.unidade_id, 'gestao');
  if c.situacao <> 'fechada' then raise exception 'Só dá para reabrir uma contagem concluída.'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  if exists (select 1 from public.cmv_contagens where unidade_id = c.unidade_id and area = c.area and situacao = 'aberta') then raise exception 'Há outra contagem desta área em andamento. Conclua antes.'; end if;
  update public.cmv_contagens set situacao = 'aberta', motivo = left(btrim(p_motivo), 300), fechada_em = null, fechada_por = null, atualizado_em = now(), atualizado_por = public.acesso_usuario() where id = c.id;
end $$;

create or replace function public.cmv_contagem_cancelar(p_contagem uuid, p_motivo text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c public.cmv_contagens;
begin
  select * into c from public.cmv_contagens where id = p_contagem for update;
  perform public.cmv_exigir(c.unidade_id, 'gestao');
  if c.situacao = 'cancelada' then return; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  update public.cmv_contagens set situacao = 'cancelada', motivo = left(btrim(p_motivo), 300), atualizado_em = now(), atualizado_por = public.acesso_usuario() where id = c.id;
end $$;

-- Preço de um item numa contagem fechada: põe onde falta; trocar o que já tem pede reabrir
create or replace function public.cmv_contagem_preco(p_contagem uuid, p_item uuid, p_preco numeric) returns void language plpgsql security definer set search_path to 'public' as $$
declare c public.cmv_contagens;
begin
  select * into c from public.cmv_contagens where id = p_contagem for update;
  perform public.cmv_exigir(c.unidade_id, 'gestao');
  if c.situacao = 'cancelada' then raise exception 'Esta contagem foi cancelada.'; end if;
  if p_preco is null or p_preco < 0 or p_preco > 100000 then raise exception 'Confira o preço.'; end if;
  update public.cmv_contagem_itens x set preco = round(p_preco, 4), preco_de = 'digitado', preco_info = null, atualizado_em = clock_timestamp(), atualizado_por = public.acesso_usuario()
  where x.contagem_id = c.id and x.item_id = p_item and (c.situacao = 'aberta' or x.preco is null or x.preco_de = 'digitado');
  if not found then raise exception 'Este preço veio da nota. Para mudar, reabra a contagem.'; end if;
end $$;

-- ---------- LISTA DE ITENS, NOTAS E PERDAS ----------
-- Quem só conta pode incluir um item que faltou na lista (fica marcado para conferir); mudar e tirar é da gestão.
-- Trocar a unidade exige dizer quanto vale (fator_unidade: 1 da antiga = quantas da nova): as notas ligadas e o preço acompanham.
create or replace function public.cmv_item_salvar(p_unidade text, p_item jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v uuid := (p_item->>'id')::uuid; a public.cmv_itens; v_nome text := btrim(p_item->>'nome'); v_area text := p_item->>'area'; v_un text := btrim(p_item->>'unidade'); v_ativo boolean := coalesce((p_item->>'ativo')::boolean, true);
  v_fator numeric := (p_item->>'fator_unidade')::numeric; v_preco numeric := (p_item->>'preco_base')::numeric; v_gestao boolean;
begin
  perform public.cmv_exigir(p_unidade, 'conta', coalesce(v_area, '?'));
  v_gestao := public.cmv_nivel(p_unidade) = 'gestao';
  if coalesce(v_nome, '') = '' or coalesce(v_un, '') = '' or coalesce(btrim(p_item->>'grupo'), '') = '' then raise exception 'Preencha o nome, o grupo e como se conta.'; end if;
  if v_ativo and exists (select 1 from public.cmv_itens where unidade_id = p_unidade and area = v_area and ativo and lower(btrim(nome)) = lower(v_nome) and id is distinct from v) then raise exception 'Já existe um item com esse nome.'; end if;
  if v is null then
    insert into public.cmv_itens (unidade_id, nome, area, grupo, lugar, unidade, preco_base, origem, duvida, criado_por, atualizado_por)
    values (p_unidade, v_nome, v_area, btrim(p_item->>'grupo'), nullif(btrim(p_item->>'lugar'), ''), v_un, case when v_gestao then (p_item->>'preco_base')::numeric end,
      case when v_gestao then 'tela' else 'contagem' end, case when v_gestao then nullif(btrim(p_item->>'duvida'), '') else 'Incluído na contagem: confira o nome e ligue à nota.' end, public.acesso_usuario(), public.acesso_usuario()) returning id into v;
    return v;
  end if;
  perform public.cmv_exigir(p_unidade, 'gestao');
  select * into a from public.cmv_itens where id = v and unidade_id = p_unidade for update;
  if a.id is null then raise exception 'Item não encontrado.'; end if;
  if (a.unidade <> v_un or a.area <> v_area) and exists (select 1 from public.cmv_contagens c where c.unidade_id = p_unidade and c.area in (a.area, v_area) and c.situacao = 'aberta') then
    raise exception 'Há uma contagem em andamento. Conclua antes de mudar a unidade ou a área de um item.'; end if;
  if a.area <> v_area and exists (select 1 from public.cmv_contagem_itens x join public.cmv_contagens c on c.id = x.contagem_id where x.item_id = v and c.situacao = 'fechada') then
    raise exception 'Este item já foi contado nesta área. Tire da lista e crie o item na outra, para os meses fechados não mudarem.'; end if;
  if a.unidade <> v_un and (a.preco_base is not null or exists (select 1 from public.cmv_ligacoes where item_id = v)) then
    if v_fator is null or v_fator <= 0 then raise exception 'Diga quanto vale 1 % em %.', a.unidade, v_un; end if;
    update public.cmv_ligacoes set fator = fator * v_fator, atualizado_em = now(), atualizado_por = public.acesso_usuario() where item_id = v;
    if v_preco = a.preco_base then v_preco := round(v_preco / v_fator, 4); end if;   -- o mesmo preço, na unidade nova
  end if;
  update public.cmv_itens set nome = v_nome, area = v_area, grupo = btrim(p_item->>'grupo'), lugar = nullif(btrim(p_item->>'lugar'), ''), unidade = v_un, preco_base = v_preco,
    duvida = nullif(btrim(p_item->>'duvida'), ''), ativo = v_ativo, atualizado_em = now(), atualizado_por = public.acesso_usuario() where id = v;
  return v;
end $$;

create or replace function public.cmv_ligar(p_unidade text, p_raiz text, p_norm text, p_un text, p_destino text, p_item uuid default null, p_fator numeric default null) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.cmv_exigir(p_unidade, 'gestao');
  if not exists (select 1 from public.cmv_linhas(p_unidade) l where l.raiz = p_raiz and l.norm = p_norm and l.un = p_un) then raise exception 'Este produto não está nas notas desta casa.'; end if;
  if p_destino = 'item' then
    if not exists (select 1 from public.cmv_itens where id = p_item and unidade_id = p_unidade and ativo) then raise exception 'Escolha o item da lista.'; end if;
    if p_fator is null or p_fator <= 0 or p_fator > 100000 then raise exception 'Diga quanto vem em 1 %.', coalesce(nullif(lower(p_un), ''), 'unidade'); end if;
  elsif p_destino is null or p_destino not in ('cozinha', 'bar', 'fora') then raise exception 'Escolha o que este produto é.'; end if;
  insert into public.cmv_ligacoes (unidade_id, fornecedor_raiz, descricao_norm, unidade_compra, destino, item_id, fator, atualizado_por)
  values (p_unidade, p_raiz, p_norm, p_un, p_destino, case when p_destino = 'item' then p_item end, case when p_destino = 'item' then p_fator end, public.acesso_usuario())
  on conflict (unidade_id, fornecedor_raiz, descricao_norm, unidade_compra) do update set destino = excluded.destino, item_id = excluded.item_id, fator = excluded.fator, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end $$;

create or replace function public.cmv_nota_chegou(p_unidade text, p_chave text, p_dia date) returns void language plpgsql security definer set search_path to 'public' as $$
declare v date;
begin
  perform public.cmv_exigir(p_unidade, 'gestao');
  select max(l.emissao) into v from public.cmv_linhas(p_unidade) l where l.chave = p_chave;
  if v is null then raise exception 'Esta nota não é desta casa.'; end if;
  -- um dia antes da emissão: a mercadoria veio de manhã, antes de contar, e a nota saiu no mesmo dia
  if p_dia is null or p_dia < v - 1 or p_dia > v + 60 or p_dia > (now() at time zone 'America/Fortaleza')::date then raise exception 'Confira o dia da chegada: ele não passa de hoje nem vem antes da véspera da nota.'; end if;
  insert into public.cmv_notas (unidade_id, chave, chegou_em, atualizado_por) values (p_unidade, p_chave, p_dia, public.acesso_usuario())
  on conflict (unidade_id, chave) do update set chegou_em = excluded.chegou_em, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end $$;

create or replace function public.cmv_perda_lancar(p_unidade text, p_dia date, p_area text, p_motivo text, p_item uuid, p_descricao text, p_quantidade numeric, p_unidade_medida text, p_observacao text default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v uuid; i public.cmv_itens; v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  perform public.cmv_exigir(p_unidade, 'conta', coalesce(p_area, '?'));
  if p_dia is null or p_dia > v_hoje or p_dia < v_hoje - 45 then raise exception 'Confira o dia.'; end if;
  if p_quantidade is null or round(p_quantidade, 3) <= 0 or p_quantidade > 999999 then raise exception 'Diga a quantidade.'; end if;
  if p_motivo is null or p_motivo not in ('quebrou', 'venceu', 'voltou', 'erro', 'equipe', 'outro') then raise exception 'Escolha o motivo.'; end if;
  if p_item is not null then
    select * into i from public.cmv_itens where id = p_item and unidade_id = p_unidade and area = p_area;
    if i.id is null then raise exception 'Este item não é desta área.'; end if;
  elsif coalesce(btrim(p_descricao), '') = '' then raise exception 'Diga o que foi.'; end if;
  insert into public.cmv_perdas (unidade_id, dia, area, motivo, item_id, descricao, quantidade, unidade, preco, observacao, criada_por, atualizado_por)
  values (p_unidade, p_dia, p_area, p_motivo, i.id, left(coalesce(i.nome, btrim(p_descricao)), 160), round(p_quantidade, 3), coalesce(i.unidade, nullif(btrim(p_unidade_medida), ''), 'un'),
    (select p.preco from public.cmv_precos(p_unidade, p_dia) p where p.item_id = i.id), nullif(left(btrim(p_observacao), 300), ''), public.acesso_usuario(), public.acesso_usuario()) returning id into v;
  return v;
end $$;

-- Quem lançou tira o próprio engano no mesmo dia; depois, só a gestão
create or replace function public.cmv_perda_tirar(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare p public.cmv_perdas;
begin
  select * into p from public.cmv_perdas where id = p_id for update;
  perform public.cmv_exigir(p.unidade_id, 'conta', coalesce(p.area, '?'));
  if public.cmv_nivel(p.unidade_id) <> 'gestao' and (p.criada_por is distinct from public.acesso_usuario() or p.criada_em < now() - interval '24 hours') then raise exception 'Peça a quem cuida da casa para tirar este lançamento.' using errcode = '42501'; end if;
  update public.cmv_perdas set removida_em = now(), atualizado_por = public.acesso_usuario() where id = p_id and removida_em is null;
end $$;

do $$ declare f text; begin
  foreach f in array array['cmv_estoque(text)', 'cmv_contagem(text, uuid)', 'cmv_ligacoes_ver(text)', 'cmv_perdas_ver(text, date)', 'cmv_mes(text, date)', 'cmv_contagem_abrir(text, text, date, date, text, text)',
    'cmv_contar(uuid, uuid, numeric, text, timestamptz)', 'cmv_contagem_concluir(uuid, boolean)', 'cmv_contagem_reabrir(uuid, text)', 'cmv_contagem_cancelar(uuid, text)', 'cmv_contagem_preco(uuid, uuid, numeric)',
    'cmv_item_salvar(text, jsonb)', 'cmv_ligar(text, text, text, text, text, uuid, numeric)', 'cmv_nota_chegou(text, text, date)', 'cmv_perda_lancar(text, date, text, text, uuid, text, numeric, text, text)', 'cmv_perda_tirar(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
