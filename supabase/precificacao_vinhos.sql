-- Precificação (menu → Precificação; 12/12/2026, pedido do dono).
-- Primeira precificação: vinhos vendidos no RN (Natal e Tibau do Sul: o mesmo estado, a mesma conta).
-- A conta é a da planilha "Simulador Preço" que o grupo já usa (lib/precificacao/vinho.ts), de propósito
-- igual a ela ("vamos montar como está na planilha pra iniciar"). João Pessoa (PB) vem depois: outra região.
-- Só os admins (sócio sem linha em usuario_areas) veem e mudam. Nada se apaga (arquivar); toda mudança vai para o histórico.

create table if not exists public.precificacao_vinhos_parametros (
  regiao text primary key,                       -- 'rn' (depois 'pb')
  ipi numeric not null default 6.5,              -- % sobre o custo
  icms_compra numeric not null default 4,        -- % sobre o custo
  icms numeric not null default 34,              -- % sobre o custo net
  imp_federal numeric not null default 6.9,      -- % sobre o custo
  margem numeric not null default 70,            -- % sobre o "val"
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.precificacao_vinhos_parametros (regiao) values ('rn') on conflict do nothing;

create table if not exists public.precificacao_vinhos (
  id uuid primary key default gen_random_uuid(),
  regiao text not null default 'rn' references public.precificacao_vinhos_parametros(regiao),
  nome text not null,
  fornecedor text,
  custo numeric not null default 0,              -- custo da garrafa (valor na nota, sem IPI)
  nota_descricao text,                           -- de que item das notas de compra veio (para avisar custo novo)
  nota_emitente text,                            -- CNPJ do fornecedor na nota
  observacao text,
  arquivado_em timestamptz,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
create index if not exists precificacao_vinhos_regiao on public.precificacao_vinhos (regiao) where arquivado_em is null;

create table if not exists public.precificacao_historico (
  id bigserial primary key,
  tabela text not null,
  registro text not null,
  antes jsonb,
  depois jsonb,
  por uuid,
  em timestamptz not null default now()
);

alter table public.precificacao_vinhos_parametros enable row level security;
alter table public.precificacao_vinhos enable row level security;
alter table public.precificacao_historico enable row level security;

create or replace function public.precificacao_pode(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.notas_pode_ver(p_user) and not exists (select 1 from public.usuario_areas where user_id = p_user)
$$;
revoke execute on function public.precificacao_pode(uuid) from public, anon;
grant execute on function public.precificacao_pode(uuid) to authenticated;

drop policy if exists "precificacao le" on public.precificacao_vinhos_parametros;
create policy "precificacao le" on public.precificacao_vinhos_parametros for select to authenticated using (public.precificacao_pode(auth.uid()));
drop policy if exists "precificacao le" on public.precificacao_vinhos;
create policy "precificacao le" on public.precificacao_vinhos for select to authenticated using (public.precificacao_pode(auth.uid()));
drop policy if exists "precificacao le" on public.precificacao_historico;
create policy "precificacao le" on public.precificacao_historico for select to authenticated using (public.precificacao_pode(auth.uid()));

-- Tudo de uma vez para a página: parâmetros da região e os vinhos (os arquivados também, marcados)
create or replace function public.precificacao_vinhos_dados(p_regiao text default 'rn')
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios veem a precificação.'; end if;
  return jsonb_build_object(
    'parametros', (select to_jsonb(p) from public.precificacao_vinhos_parametros p where regiao = p_regiao),
    'vinhos', coalesce((select jsonb_agg(to_jsonb(v) order by v.arquivado_em nulls first, lower(v.nome))
                        from public.precificacao_vinhos v where v.regiao = p_regiao), '[]'::jsonb));
end $$;

create or replace function public.precificacao_vinhos_parametros_salvar(p_regiao text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_antes jsonb; v_depois jsonb;
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios mudam a precificação.'; end if;
  select to_jsonb(p) into v_antes from public.precificacao_vinhos_parametros p where regiao = p_regiao for update;
  if v_antes is null then raise exception 'Região % não existe.', p_regiao; end if;
  update public.precificacao_vinhos_parametros set
    ipi = coalesce((p_dados->>'ipi')::numeric, ipi),
    icms_compra = coalesce((p_dados->>'icms_compra')::numeric, icms_compra),
    icms = coalesce((p_dados->>'icms')::numeric, icms),
    imp_federal = coalesce((p_dados->>'imp_federal')::numeric, imp_federal),
    margem = coalesce((p_dados->>'margem')::numeric, margem),
    atualizado_em = now(), atualizado_por = auth.uid()
  where regiao = p_regiao
  returning to_jsonb(precificacao_vinhos_parametros.*) into v_depois;
  if v_antes - 'atualizado_em' - 'atualizado_por' is distinct from v_depois - 'atualizado_em' - 'atualizado_por' then
    insert into public.precificacao_historico (tabela, registro, antes, depois, por)
    values ('precificacao_vinhos_parametros', p_regiao, v_antes, v_depois, auth.uid());
  end if;
  return v_depois;
end $$;

-- Cria (p_id nulo) ou muda um vinho
create or replace function public.precificacao_vinho_salvar(p_id uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_antes jsonb; v_depois jsonb; v_nome text := nullif(trim(p_dados->>'nome'), '');
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios mudam a precificação.'; end if;
  if p_dados ? 'custo' and coalesce((p_dados->>'custo')::numeric, 0) < 0 then raise exception 'O custo não pode ser negativo.'; end if;
  if p_id is null then
    if v_nome is null then raise exception 'Dê um nome ao vinho.'; end if;
    insert into public.precificacao_vinhos (regiao, nome, fornecedor, custo, nota_descricao, nota_emitente, observacao, criado_por, atualizado_por)
    values (coalesce(p_dados->>'regiao', 'rn'), v_nome, nullif(trim(p_dados->>'fornecedor'), ''),
            coalesce((p_dados->>'custo')::numeric, 0), nullif(p_dados->>'nota_descricao', ''), nullif(p_dados->>'nota_emitente', ''),
            nullif(trim(p_dados->>'observacao'), ''), auth.uid(), auth.uid())
    returning to_jsonb(precificacao_vinhos.*) into v_depois;
  else
    select to_jsonb(v) into v_antes from public.precificacao_vinhos v where id = p_id for update;
    if v_antes is null then raise exception 'Vinho não encontrado.'; end if;
    update public.precificacao_vinhos set
      nome = case when p_dados ? 'nome' then coalesce(v_nome, nome) else nome end,
      fornecedor = case when p_dados ? 'fornecedor' then nullif(trim(p_dados->>'fornecedor'), '') else fornecedor end,
      custo = case when p_dados ? 'custo' then coalesce((p_dados->>'custo')::numeric, 0) else custo end,
      nota_descricao = case when p_dados ? 'nota_descricao' then nullif(p_dados->>'nota_descricao', '') else nota_descricao end,
      nota_emitente = case when p_dados ? 'nota_emitente' then nullif(p_dados->>'nota_emitente', '') else nota_emitente end,
      observacao = case when p_dados ? 'observacao' then nullif(trim(p_dados->>'observacao'), '') else observacao end,
      arquivado_em = case when p_dados ? 'arquivar' then (case when (p_dados->>'arquivar')::boolean then now() end) else arquivado_em end,
      atualizado_em = now(), atualizado_por = auth.uid()
    where id = p_id
    returning to_jsonb(precificacao_vinhos.*) into v_depois;
  end if;
  insert into public.precificacao_historico (tabela, registro, antes, depois, por)
  values ('precificacao_vinhos', v_depois->>'id', v_antes, v_depois, auth.uid());
  return v_depois;
end $$;

-- Vinhos das notas de compra (NCM 2204): o último custo da garrafa de cada item de cada fornecedor,
-- para trazer para a lista e avisar quando o custo muda.
create or replace function public.precificacao_vinhos_notas(p_dias int default 365)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios veem a precificação.'; end if;
  return coalesce((
    with itens as (
      select i.descricao, n.emitente_cnpj, n.emitente_nome, n.emissao, i.unidade, i.quantidade,
             round((i.valor_total - coalesce(i.desconto, 0)) / nullif(i.quantidade, 0), 4) as custo,
             f.orig, f.v_ipi, f.v_prod, f.p_icms
      from public.notas_itens i
      join public.notas n using (chave)
      left join public.notas_itens_fiscal f on f.chave = i.chave and f.n_item = i.n_item
      where i.ncm like '2204%' and n.situacao is distinct from 'cancelada'
        and n.emissao > now() - make_interval(days => p_dias) and i.quantidade > 0
    ), ult as (
      select distinct on (descricao, emitente_cnpj) descricao, emitente_cnpj, emitente_nome, emissao, unidade, custo, orig,
             round(100 * v_ipi / nullif(v_prod, 0), 2) as ipi_pct, p_icms
      from itens order by descricao, emitente_cnpj, emissao desc
    ), tot as (
      select descricao, emitente_cnpj, sum(quantidade) as quantidade, count(*) as compras from itens group by 1, 2
    )
    select jsonb_agg(jsonb_build_object(
      'descricao', u.descricao, 'emitente_cnpj', u.emitente_cnpj, 'emitente_nome', u.emitente_nome,
      'ultima', u.emissao, 'unidade', u.unidade, 'custo', u.custo, 'importado', u.orig in ('1', '2', '3', '8'),
      'ipi_pct', u.ipi_pct, 'icms_pct', u.p_icms, 'quantidade', t.quantidade, 'compras', t.compras)
      order by u.emissao desc)
    from ult u join tot t using (descricao, emitente_cnpj)
  ), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['precificacao_vinhos_dados(text)', 'precificacao_vinhos_parametros_salvar(text, jsonb)',
                           'precificacao_vinho_salvar(uuid, jsonb)', 'precificacao_vinhos_notas(int)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Vinhos · PB (12/12/2026): João Pessoa na mesma página, numa aba. A planilha adaptada troca o ICMS da venda pela ST:
-- base da ST = (custo + IPI) × (1 + MVA), ST = base × alíquota (25% + 2% FUNCEP) − ICMS interestadual (4%).
-- MVA 65,17% e 27% conferidos com o orçamento de João Pessoa de 08/12/2026 (quatro vinhos batem no centavo).
alter table public.precificacao_vinhos_parametros add column if not exists mva numeric, add column if not exists icms_st numeric;
insert into public.precificacao_vinhos_parametros (regiao, ipi, icms_compra, icms, imp_federal, margem, mva, icms_st)
values ('pb', 6.5, 4, 0, 6.9, 70, 65.17, 27) on conflict (regiao) do nothing;

create or replace function public.precificacao_vinhos_parametros_salvar(p_regiao text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_antes jsonb; v_depois jsonb;
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios mudam a precificação.'; end if;
  select to_jsonb(p) into v_antes from public.precificacao_vinhos_parametros p where regiao = p_regiao for update;
  if v_antes is null then raise exception 'Região % não existe.', p_regiao; end if;
  update public.precificacao_vinhos_parametros set
    ipi = coalesce((p_dados->>'ipi')::numeric, ipi),
    icms_compra = coalesce((p_dados->>'icms_compra')::numeric, icms_compra),
    icms = coalesce((p_dados->>'icms')::numeric, icms),
    imp_federal = coalesce((p_dados->>'imp_federal')::numeric, imp_federal),
    margem = coalesce((p_dados->>'margem')::numeric, margem),
    mva = coalesce((p_dados->>'mva')::numeric, mva),
    icms_st = coalesce((p_dados->>'icms_st')::numeric, icms_st),
    atualizado_em = now(), atualizado_por = auth.uid()
  where regiao = p_regiao
  returning to_jsonb(precificacao_vinhos_parametros.*) into v_depois;
  if v_antes - 'atualizado_em' - 'atualizado_por' is distinct from v_depois - 'atualizado_em' - 'atualizado_por' then
    insert into public.precificacao_historico (tabela, registro, antes, depois, por)
    values ('precificacao_vinhos_parametros', p_regiao, v_antes, v_depois, auth.uid());
  end if;
  return v_depois;
end $$;

-- Doses (12/12/2026, pedido do dono): terceira aba da página, ao lado de Vinhos RN e PB.
-- Valor da garrafa, ml da garrafa e ml da dose → custo da dose; preço de venda opcional (CMV e lucro na tela).
create table if not exists public.precificacao_doses (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text,
  valor_garrafa numeric not null default 0 check (valor_garrafa >= 0),
  ml_garrafa numeric not null default 750 check (ml_garrafa > 0),
  ml_dose numeric not null default 50 check (ml_dose > 0),
  preco_venda numeric check (preco_venda is null or preco_venda >= 0),
  observacao text,
  arquivado_em timestamptz,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);
alter table public.precificacao_doses enable row level security;
drop policy if exists "precificacao le" on public.precificacao_doses;
create policy "precificacao le" on public.precificacao_doses for select to authenticated using (public.precificacao_pode(auth.uid()));
revoke insert, update, delete on public.precificacao_doses from anon, authenticated;

create or replace function public.precificacao_doses_dados()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios veem a precificação.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(d) order by lower(d.nome)) from public.precificacao_doses d), '[]'::jsonb);
end $$;

create or replace function public.precificacao_dose_salvar(p_id uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_antes jsonb; v_depois jsonb; v_nome text := nullif(trim(p_dados->>'nome'), '');
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios mudam a precificação.'; end if;
  if p_id is null then
    if v_nome is null then raise exception 'Dê um nome à bebida.'; end if;
    insert into public.precificacao_doses (nome, categoria, valor_garrafa, ml_garrafa, ml_dose, preco_venda, observacao)
    values (v_nome, nullif(trim(p_dados->>'categoria'), ''), coalesce((p_dados->>'valor_garrafa')::numeric, 0),
            coalesce((p_dados->>'ml_garrafa')::numeric, 750), coalesce((p_dados->>'ml_dose')::numeric, 50),
            nullif(p_dados->>'preco_venda', '')::numeric, nullif(trim(p_dados->>'observacao'), ''))
    returning to_jsonb(precificacao_doses.*) into v_depois;
  else
    select to_jsonb(d) into v_antes from public.precificacao_doses d where id = p_id for update;
    if v_antes is null then raise exception 'Bebida não encontrada.'; end if;
    update public.precificacao_doses set
      nome = coalesce(case when p_dados ? 'nome' then v_nome end, nome),
      categoria = case when p_dados ? 'categoria' then nullif(trim(p_dados->>'categoria'), '') else categoria end,
      valor_garrafa = case when p_dados ? 'valor_garrafa' then coalesce((p_dados->>'valor_garrafa')::numeric, 0) else valor_garrafa end,
      ml_garrafa = case when p_dados ? 'ml_garrafa' then (p_dados->>'ml_garrafa')::numeric else ml_garrafa end,
      ml_dose = case when p_dados ? 'ml_dose' then (p_dados->>'ml_dose')::numeric else ml_dose end,
      preco_venda = case when p_dados ? 'preco_venda' then nullif(p_dados->>'preco_venda', '')::numeric else preco_venda end,
      observacao = case when p_dados ? 'observacao' then nullif(trim(p_dados->>'observacao'), '') else observacao end,
      arquivado_em = case when p_dados ? 'arquivar' then (case when (p_dados->>'arquivar')::boolean then now() end) else arquivado_em end,
      atualizado_em = now(), atualizado_por = auth.uid()
    where id = p_id
    returning to_jsonb(precificacao_doses.*) into v_depois;
  end if;
  insert into public.precificacao_historico (tabela, registro, antes, depois, por)
  values ('precificacao_doses', (v_depois->>'id'), v_antes, v_depois, auth.uid());
  return v_depois;
end $$;

revoke all on function public.precificacao_doses_dados() from public, anon;
revoke all on function public.precificacao_dose_salvar(uuid, jsonb) from public, anon;
grant execute on function public.precificacao_doses_dados() to authenticated;
grant execute on function public.precificacao_dose_salvar(uuid, jsonb) to authenticated;

-- PB simplificada (12/12/2026, pedido do dono: "um único local onde coloco o preço, mais prático"): o custo dos vinhos da PB
-- passa a ser o preço da garrafa na nota (já com IPI e ICMS-ST) e a conta usa só imp. federal e margem (ICMS da venda = 0).
-- Os 13 vinhos do orçamento de 08/12/2026 foram atualizados para o preço da nota (com histórico).
update public.precificacao_vinhos_parametros set ipi = 0, icms_compra = 0, icms = 0, mva = null, icms_st = null where regiao = 'pb';

-- 12/12/2026 · Precificação liberada para colaborador (pedido do dono: o Maicon, chefe de bar do Cicchetti Centro).
-- operacao_pessoas.precificacao = abre /precificacao (com o topo simples da equipe) e pode tudo nela, como os admins.
alter table public.operacao_pessoas add column if not exists precificacao boolean not null default false;
comment on column public.operacao_pessoas.precificacao is 'Abre a Precificação (vinhos e doses) mesmo sendo colaborador (12/12/2026, pedido do dono: o Maicon).';

create or replace function public.precificacao_pode(p_user uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $$
  select (public.notas_pode_ver(p_user) and not exists (select 1 from public.usuario_areas where user_id = p_user))
      or exists (select 1 from public.operacao_pessoas where user_id = p_user and ativo and precificacao)
$$;
-- ligado para o Maicon: update operacao_pessoas set precificacao = true where user_id = <id do login maicon>;

-- 12/12/2026 · Doses: preço de venda = custo da dose × multiplicador (um só para todas as doses, editável na tela;
-- pedido do dono). O campo preco_venda de cada dose fica sem uso. Começa em 4×.
create table if not exists public.precificacao_ajustes (
  chave text primary key,
  valor numeric not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.precificacao_ajustes enable row level security;
create policy "precificacao le" on public.precificacao_ajustes for select to authenticated using (public.precificacao_pode(auth.uid()));
insert into public.precificacao_ajustes (chave, valor) values ('doses_multiplicador', 4) on conflict do nothing;

create or replace function public.precificacao_doses_dados()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios veem a precificação.'; end if;
  return jsonb_build_object(
    'doses', coalesce((select jsonb_agg(to_jsonb(d) order by lower(d.nome)) from public.precificacao_doses d), '[]'::jsonb),
    'multiplicador', (select valor from public.precificacao_ajustes where chave = 'doses_multiplicador'));
end $$;

create or replace function public.precificacao_doses_multiplicador_salvar(p_valor numeric)
 returns numeric language plpgsql security definer set search_path to 'public'
as $$
declare v_antes numeric;
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios mudam a precificação.'; end if;
  if p_valor is null or p_valor <= 0 or p_valor > 100 then raise exception 'O multiplicador tem de ser maior que zero.'; end if;
  select valor into v_antes from public.precificacao_ajustes where chave = 'doses_multiplicador';
  insert into public.precificacao_ajustes (chave, valor, atualizado_em, atualizado_por) values ('doses_multiplicador', p_valor, now(), auth.uid())
    on conflict (chave) do update set valor = excluded.valor, atualizado_em = now(), atualizado_por = auth.uid();
  insert into public.precificacao_historico (tabela, registro, antes, depois, por)
    values ('precificacao_ajustes', 'doses_multiplicador', jsonb_build_object('valor', v_antes), jsonb_build_object('valor', p_valor), auth.uid());
  return p_valor;
end $$;
revoke all on function public.precificacao_doses_multiplicador_salvar(numeric) from public, anon;
grant execute on function public.precificacao_doses_multiplicador_salvar(numeric) to authenticated;
