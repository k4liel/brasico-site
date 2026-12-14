-- Índice de preços: embalagem ambígua e produtor que lança a nota pelo total (14/12/2026).
-- Pedido do dono: investigar preços com conversão estranha (ex.: cream cheese a R$ 11,67/kg contra R$ 42,99/kg).
--
-- 1) EMBALAGEM AMBÍGUA. Nota vendida por unidade (UN, PC, PCT…) com "N x tamanho" na descrição: o preço pode ser de uma
--    peça ("LEITE UHT NATVILLE (12X1L)" a R$ 5,10 = 1 litro; "CREAM CHEESE POLENGHI (4X1,5KG)" a R$ 69,99 = 1,5 kg) ou do
--    pacote ("CERV CORONA 6X355ML" a R$ 44,64; "AGUA FRD 12X510ML" a R$ 12). Antes a regra multiplicava sempre (N × tamanho).
--    Agora (precos_embalagem + indice_embalagem_escolha), em ordem:
--      a) pelo preço das outras compras do mesmo produto (a leitura mais perto do normal vence);
--      b) senão, pelo preço da família (ex.: outros refrigerantes);
--      c) senão, a leitura que daria preço impossível sai (menos de R$ 0,80 ou mais de R$ 300 o kg/L);
--      d) senão, o padrão: fardo/pacote (na unidade ou na descrição) ou multipack de varejo (até 6 peças de menos de 1 kg/L)
--         = pacote; o resto = uma peça. "CX" na descrição NÃO decide: distribuidor escreve "FILE TILAPIA CX12X1KG" e cobra 1 kg.
--    Primeira aplicação: 1.376 compras ambíguas, 1.179 mudaram (305 pelo produto, 844 pela família, 40 pelo preço impossível,
--    187 pelo padrão). O cream cheese saiu da lista "Trocar de fornecedor".
--
-- 2) LANÇADO PELO TOTAL. O produtor de hortifrúti Alex Sandro (raiz 17048913) emite a nota como "1 KG"/"1 UN" com o valor da
--    compra inteira (laranja "1 KG" R$ 350): a quantidade real não está na nota. Essas linhas puxavam o preço normal para cima
--    (ovos: normal R$ 150 em vez de R$ 32) e as compras certas caíam "fora da curva". Agora:
--      - o preço normal (indice_curva) ignora as linhas de quantidade 1 quando o produto tem ao menos 4 com quantidade de verdade;
--      - indice_lancado_pelo_total = fornecedores com 30+ linhas de quantidade 1 e metade delas 3× acima do normal; as linhas de
--        quantidade 1 deles ficam fora das comparações de preço (o gasto continua contando). Refeita todo dia (pg_cron
--        indice-curva-diaria, 4h15 de Fortaleza). Primeira: só o Alex Sandro (8.907 linhas, R$ 1,06 mi).

create or replace function public.precos_embalagem(p_desc text, p_un text, out n numeric, out tam numeric, out ub text, out caixa boolean)
returns record language plpgsql immutable parallel safe set search_path to 'public', 'extensions' as $$
declare letras text := regexp_replace(upper(regexp_replace(coalesce(p_un, ''), '[^A-Za-z0-9]', '', 'g')), '[0-9]', '', 'g'); d text; m text[]; t numeric;
begin
  if letras not in ('UN','UND','UNID','UNI','U','PC','PEC','PECA','PCA','GF','GAR','PAC','PCT','PACOTE','') then return; end if;
  d := ' ' || regexp_replace(upper(public.busca_norm(p_desc)), '(\d),(\d)', '\1.\2', 'g') || ' ';
  m := regexp_match(d, '(\d+)\s*X\s*(\d+(?:\.\d+)?)\s*(KG|KGS|KILO|KILOS|G|GR|GRS|GRAMAS|L|LT|LTS|LITRO|LITROS|ML)\M');
  if m is null or m[1]::numeric <= 1 then return; end if;
  t := m[2]::numeric;
  if m[3] in ('KG','KGS','KILO','KILOS') then ub := 'kg'; tam := t;
  elsif m[3] in ('G','GR','GRS','GRAMAS') then ub := 'kg'; tam := t / 1000;
  elsif m[3] = 'ML' then ub := 'L'; tam := t / 1000;
  else ub := 'L'; tam := t; end if;
  if tam <= 0 then tam := null; ub := null; return; end if;
  n := m[1]::numeric;
  -- o preço é do pacote quando a unidade ou a descrição dizem pacote/fardo, ou num multipack de varejo
  -- (até 6 peças pequenas: 6x355ml de cerveja, 3x500ml de detergente); senão é de uma peça (12x1L, 4x1,5kg…)
  caixa := letras in ('PAC','PCT','PACOTE') or d ~ '\m(PCT|PACOTE|PAC|FD|FDO|FRD|FARDO|FAR)\M' or (n <= 6 and tam < 1);
end $$;

-- precos_unidade: no trecho "N x tamanho" o fator passa a seguir o padrão acima (as notas novas já entram assim)
create or replace function public.precos_unidade(p_desc text, p_un text, out unidade_base text, out fator numeric, out conv text)
returns record language plpgsql immutable parallel safe set search_path to 'public', 'extensions' as $$
declare
  u text := upper(regexp_replace(coalesce(p_un, ''), '[^A-Za-z0-9]', '', 'g'));
  letras text;
  num numeric;
  d text;
  m text[];
  n numeric;
  tam numeric;
  ub text;
  t numeric;
  medida constant text := '(KG|KGS|KILO|KILOS|G|GR|GRS|GRAMAS|L|LT|LTS|LITRO|LITROS|ML)';
  multi constant text[] := array['CX','FD','FAR','FARDO','CT','CJ','JG','DP','KIT'];
begin
  letras := regexp_replace(u, '[0-9]', '', 'g');
  num := nullif(regexp_replace(u, '[^0-9]', '', 'g'), '')::numeric;
  if letras in ('KG','KGS','KILO','KILOS','QUILO','QUILOS','KL') then unidade_base := 'kg'; fator := 1; conv := 'peso'; return; end if;
  if letras in ('G','GR','GRS','GRAMA','GRAMAS') then unidade_base := 'kg'; fator := 0.001; conv := 'peso'; return; end if;
  if letras in ('TON','TONELADA') then unidade_base := 'kg'; fator := 1000; conv := 'peso'; return; end if;
  if letras = 'ML' then unidade_base := 'L'; fator := 0.001; conv := 'volume'; return; end if;
  if letras in ('L','LITRO','LITROS','LTR','LTS') then unidade_base := 'L'; fator := 1; conv := 'volume'; return; end if;
  if letras in ('DZ','DUZIA') then unidade_base := 'un'; fator := 12; conv := 'contagem'; return; end if;

  d := ' ' || regexp_replace(upper(public.busca_norm(p_desc)), '(\d),(\d)', '\1.\2', 'g') || ' ';

  m := regexp_match(d, '(\d+)\s*X\s*(\d+(?:\.\d+)?)\s*' || medida || '\M');
  if m is not null then
    n := m[1]::numeric; t := m[2]::numeric;
    if m[3] in ('KG','KGS','KILO','KILOS') then ub := 'kg'; tam := t;
    elsif m[3] in ('G','GR','GRS','GRAMAS') then ub := 'kg'; tam := t / 1000;
    elsif m[3] = 'ML' then ub := 'L'; tam := t / 1000;
    else ub := 'L'; tam := t; end if;
    if n > 0 and tam > 0 then unidade_base := ub; fator := case when (public.precos_embalagem(p_desc, p_un)).caixa = false then tam else n * tam end; conv := 'descricao'; return; end if;
  end if;

  for m in select regexp_matches(d, '\m(\d+(?:\.\d+)?)\s*' || medida || '\M', 'g') loop
    t := m[1]::numeric;
    if m[2] in ('KG','KGS','KILO','KILOS') then null;
    elsif m[2] in ('G','GR','GRS','GRAMAS') then t := t / 1000;
    elsif m[2] = 'ML' then t := t / 1000;
    end if;
    if t > 0 and (tam is null or t > tam) then
      tam := t; ub := case when m[2] in ('ML','L','LT','LTS','LITRO','LITROS') then 'L' else 'kg' end;
    end if;
  end loop;
  for m in select regexp_matches(d, '\m(\d+\.\d+)\s*K\M', 'g') loop
    t := m[1]::numeric;
    if t > 0 and (tam is null or t > tam) then tam := t; ub := 'kg'; end if;
  end loop;

  if letras = any(multi) then
    n := num;
    if n is null then
      m := regexp_match(d, 'C/\s*(\d+)');
      if m is null then m := regexp_match(d, '\m(\d+)\s*(UN|UND|UNID|UNIDADES|UNDS|UNI)\M'); end if;
      if m is not null then n := m[1]::numeric; end if;
    end if;
    if n is null or n <= 0 then unidade_base := lower(letras); fator := 1; conv := 'sem'; return; end if;
    if tam is null then unidade_base := 'un'; fator := n; conv := 'contagem'; return; end if;
    unidade_base := ub; fator := n * tam; conv := 'descricao'; return;
  end if;

  if tam is not null then unidade_base := ub; fator := tam; conv := 'descricao'; return; end if;
  if letras in ('LT') then unidade_base := 'L'; fator := 1; conv := 'volume'; return; end if;
  if letras in ('UN','UND','UNID','UNI','U','PC','PEC','PECA','') then unidade_base := 'un'; fator := 1; conv := 'contagem'; return; end if;
  unidade_base := lower(letras); fator := 1; conv := 'sem';
end $$;

-- a escolha de cada compra ambígua: pelo preço do mesmo produto, senão da família, senão o preço impossível sai, senão o padrão
create or replace function public.indice_embalagem_escolha(p_ids bigint[] default null)
returns table (id bigint, fator_atual numeric, fator_novo numeric, como text)
language sql stable security definer set search_path to 'public' as $$
  with amb as (
    select c.id, c.produto_id, c.unidade_base, c.preco, c.fator, e.n, e.tam, e.caixa, p.familia
    from public.indice_compras c
    cross join lateral public.precos_embalagem(c.descricao, c.unidade) e
    join public.indice_produtos p on p.id = c.produto_id
    where c.conv = 'descricao' and c.preco > 0 and (p_ids is null or c.produto_id = any(p_ids))
      and e.n is not null and e.ub = c.unidade_base),
  limpas as (  -- compras que não são ambíguas: servem de referência
    select c.produto_id, c.unidade_base, c.preco_base, p.familia
    from public.indice_compras c join public.indice_produtos p on p.id = c.produto_id
    where c.ativo and not c.duplicada and c.conv <> 'sem' and c.preco_base > 0
      and p.familia in (select familia from amb)
      and not exists (select 1 from amb a where a.id = c.id)),
  rp as (select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) md from limpas group by 1, 2 having count(*) >= 2),
  rf as (select familia, unidade_base, percentile_cont(0.5) within group (order by preco_base) md from limpas group by 1, 2 having count(*) >= 3),
  x as (
    select a.*, a.preco / a.tam pp, a.preco / (a.n * a.tam) pc, coalesce(rp.md, rf.md) md,
      case when rp.md is not null then 'produto' when rf.md is not null then 'familia' end ref
    from amb a
    left join rp on rp.produto_id = a.produto_id and rp.unidade_base = a.unidade_base
    left join rf on rf.familia = a.familia and rf.unidade_base = a.unidade_base)
  select x.id, x.fator,
    case
      when x.md > 0 then case when abs(ln(x.pp / x.md)) <= abs(ln(x.pc / x.md)) then x.tam else x.n * x.tam end
      when x.pc < 0.8 and x.pp >= 0.8 then x.tam          -- por pacote daria menos de R$ 0,80 o kg/L
      when x.pp > 300 and x.pc <= 300 then x.n * x.tam    -- por peça daria mais de R$ 300 o kg/L
      when x.caixa then x.n * x.tam else x.tam end,
    coalesce(x.ref, case when (x.pc < 0.8 and x.pp >= 0.8) or (x.pp > 300 and x.pc <= 300) then 'preco_impossivel' else 'padrao' end)
  from x
$$;
revoke all on function public.indice_embalagem_escolha(bigint[]) from public, anon, authenticated;

-- aplica a escolha (só muda o fator; preco_base e qtd_base são colunas calculadas)
create or replace function public.indice_embalagem(p_ids bigint[] default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  update public.indice_compras c set fator = e.fator_novo, atualizado_em = now()
  from public.indice_embalagem_escolha(p_ids) e
  where c.id = e.id and c.fator is distinct from e.fator_novo;
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.indice_embalagem(bigint[]) from public, anon, authenticated;

-- fornecedores que lançam a nota pelo total
create table if not exists public.indice_lancado_pelo_total (
  raiz text primary key,
  nome text,
  linhas_qtd1 integer not null,
  pct_acima numeric not null,
  atualizado_em timestamptz not null default now()
);
alter table public.indice_lancado_pelo_total enable row level security;
create policy "socios leem" on public.indice_lancado_pelo_total for select to authenticated using (public.precos_pode((select auth.uid())));

create or replace function public.indice_pelo_total_atualizar()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  set local work_mem = '64MB';
  create temp table if not exists _ipt (raiz text, nome text, n int, pct numeric) on commit drop;
  truncate _ipt;
  insert into _ipt
  with ref as (
    select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) md
    from public.indice_compras where ativo and not duplicada and produto_id is not null and quantidade <> 1 and preco_base > 0
    group by 1, 2 having count(*) >= 4)
  select c.fornecedor_raiz, max(c.fornecedor_nome), count(*), round(100.0 * count(*) filter (where c.preco_base > 3 * r.md) / count(*), 1)
  from public.indice_compras c join ref r on r.produto_id = c.produto_id and r.unidade_base = c.unidade_base
  where c.ativo and not c.duplicada and c.quantidade = 1 and c.fornecedor_raiz is not null
  group by 1 having count(*) >= 30 and count(*) filter (where c.preco_base > 3 * r.md) >= 0.5 * count(*);

  insert into public.indice_lancado_pelo_total (raiz, nome, linhas_qtd1, pct_acima, atualizado_em)
  select raiz, nome, n, pct, now() from _ipt
  on conflict (raiz) do update set nome = excluded.nome, linhas_qtd1 = excluded.linhas_qtd1, pct_acima = excluded.pct_acima, atualizado_em = now();
  set local brasico.permitir_exclusao = 'sim';  -- a lista é calculada: quem deixou de lançar pelo total sai dela
  delete from public.indice_lancado_pelo_total where raiz not in (select raiz from _ipt);
  select count(*) into v from public.indice_lancado_pelo_total;
  return v;
end $$;
revoke all on function public.indice_pelo_total_atualizar() from public, anon, authenticated;

-- fora da curva: embalagem decidida antes; preço normal sem as linhas de quantidade 1 (quando há 4+ com quantidade de verdade);
-- linhas de quantidade 1 de quem lança pelo total ficam fora
create or replace function public.indice_curva(p_ids bigint[] default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  if p_ids is null then perform public.indice_pelo_total_atualizar(); end if;
  perform public.indice_embalagem(p_ids);  -- embalagem ambígua decidida pelo preço antes de marcar fora da curva
  update public.indice_compras c set fora_da_curva = x.fora, atualizado_em = now()
  from (
    select c2.id, coalesce(m.med > 0 and (c2.preco_base / m.med > 5 or c2.preco_base / m.med < 0.2), false)
      or coalesce(c2.quantidade = 1 and c2.fornecedor_raiz in (select raiz from public.indice_lancado_pelo_total), false) fora
    from public.indice_compras c2
    left join (
      select produto_id, unidade_base, case when count(*) filter (where quantidade <> 1) >= 4
               then percentile_cont(0.5) within group (order by preco_base) filter (where quantidade <> 1)
               else percentile_cont(0.5) within group (order by preco_base) end med
      from public.indice_compras
      where ativo and not duplicada and produto_id is not null and (p_ids is null or produto_id = any(p_ids))
      group by 1, 2 having count(*) >= 4
    ) m on m.produto_id = c2.produto_id and m.unidade_base = c2.unidade_base
    where c2.produto_id is not null and (p_ids is null or c2.produto_id = any(p_ids))
  ) x
  where c.id = x.id and c.fora_da_curva is distinct from x.fora;
  get diagnostics v = row_count;
  return v;
end $$;

-- uma vez por dia (4h15 de Fortaleza) refaz a lista de quem lança pelo total e o "fora da curva" de tudo
select cron.schedule('indice-curva-diaria', '15 7 * * *', $c$set statement_timeout = '10min'; select public.indice_curva(null);$c$);
