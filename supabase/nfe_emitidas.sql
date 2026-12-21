-- NF-e emitidas pelas empresas do grupo (12/12/2026, pedido do dono: "puxar os produtos que vendemos em outras empresas").
-- Primeira fonte: o Emissor NF-e do Sebrae (emissornfe.sebrae.com.br), onde a Brasico77 filial 0002 (Cicchetti Pipa) emite as notas
-- de venda da produção para as outras casas (V6/Midway, J B Gaspar/Ponta Negra, LN Food Service/João Pessoa...).
-- A leitura da SEFAZ (notas) só traz as notas recebidas; as emitidas vêm daqui.
-- Carga feita do navegador do sócio logado no emissor (API interna api-erp.emissornfe.sebrae.com.br, a mesma da tela):
-- a página manda os dados por nfe_emitidas_importar com uma chave temporária (só o hash fica no banco; vale 3 horas). Criar:
--   with c as (select encode(extensions.gen_random_bytes(24), 'hex') chave)
--   insert into public.nfe_emitidas_chaves (chave_hash, expira_em)
--   select encode(extensions.digest(chave, 'sha256'), 'hex'), now() + interval '3 hours' from c returning (select chave from c);
-- Vencer no fim: update public.nfe_emitidas_chaves set expira_em = now() where expira_em > now();
-- Reler atualiza (rascunho que virou nota autorizada muda de situação); nada se apaga: item que saiu da nota fica removido = true.

create table if not exists public.nfe_emitidas_chaves (
  chave_hash text primary key,
  expira_em timestamptz not null,
  criada_em timestamptz not null default now()
);
alter table public.nfe_emitidas_chaves enable row level security;
revoke all on public.nfe_emitidas_chaves from public, anon, authenticated;

create table if not exists public.nfe_emitidas (
  id bigserial primary key,
  fonte text not null default 'sebrae_emissor',
  emitente_cnpj text not null,
  externo_id bigint not null,               -- InvoiceID do emissor
  modelo int not null default 55,
  numero int,                               -- 0/nulo = rascunho, sem número
  serie text,
  situacao text not null,                   -- autorizada · cancelada · rascunho
  status_codigo int,                        -- SendStatusID do emissor (61 e 161 = autorizada)
  emitida_em timestamp,                     -- horário de Fortaleza, como o emissor mostra
  saida_em timestamp,
  cliente_nome text,
  cliente_cnpj text,
  cliente_ie text,
  cliente_cidade text,
  cliente_uf text,
  total numeric(14,2),
  total_produtos numeric(14,2),
  desconto numeric(14,2),
  frete numeric(14,2),
  chave text,
  protocolo text,
  xml_url text,
  cancelada_em timestamp,
  cancelamento_motivo text,
  dados jsonb not null default '{}',        -- cabeçalho da nota como o emissor devolve (sem campos vazios)
  lido_em timestamptz not null default now(),
  unique (fonte, emitente_cnpj, externo_id)
);
create index if not exists nfe_emitidas_cliente on public.nfe_emitidas (cliente_cnpj, emitida_em);

create table if not exists public.nfe_emitidas_itens (
  id bigserial primary key,
  nota_id bigint not null references public.nfe_emitidas(id),
  seq int not null,
  produto_externo_id bigint,
  nome text,
  unidade text,
  quantidade numeric(14,4),
  valor_unitario numeric(14,4),
  total numeric(14,2),
  ncm text,
  cfop text,
  tipo text,
  gtin text,
  icms_cst text,
  pis_cst text,
  cofins_cst text,
  impostos jsonb not null default '[]',
  removido boolean not null default false,
  unique (nota_id, seq)
);

create table if not exists public.nfe_emitidas_produtos (
  id bigserial primary key,
  fonte text not null default 'sebrae_emissor',
  emitente_cnpj text not null,
  externo_id bigint not null,
  nome text,
  preco numeric(14,4),
  custo numeric(14,4),
  ativo boolean,
  ncm text,
  codigo_barras text,
  dados jsonb not null default '{}',
  lido_em timestamptz not null default now(),
  unique (fonte, emitente_cnpj, externo_id)
);

alter table public.nfe_emitidas enable row level security;
alter table public.nfe_emitidas_itens enable row level security;
alter table public.nfe_emitidas_produtos enable row level security;
drop policy if exists "socios veem" on public.nfe_emitidas;
create policy "socios veem" on public.nfe_emitidas for select using (public.notas_pode_ver(auth.uid()));
drop policy if exists "socios veem" on public.nfe_emitidas_itens;
create policy "socios veem" on public.nfe_emitidas_itens for select using (public.notas_pode_ver(auth.uid()));
drop policy if exists "socios veem" on public.nfe_emitidas_produtos;
create policy "socios veem" on public.nfe_emitidas_produtos for select using (public.notas_pode_ver(auth.uid()));
revoke insert, update, delete on public.nfe_emitidas, public.nfe_emitidas_itens, public.nfe_emitidas_produtos from anon, authenticated;

drop trigger if exists acesso_guarda on public.nfe_emitidas;
create trigger acesso_guarda before insert or update or delete on public.nfe_emitidas for each row execute function public.acesso_guarda('operacao');
drop trigger if exists acesso_guarda on public.nfe_emitidas_itens;
create trigger acesso_guarda before insert or update or delete on public.nfe_emitidas_itens for each row execute function public.acesso_guarda('operacao');
drop trigger if exists acesso_guarda on public.nfe_emitidas_produtos;
create trigger acesso_guarda before insert or update or delete on public.nfe_emitidas_produtos for each row execute function public.acesso_guarda('operacao');
drop trigger if exists sem_exclusao on public.nfe_emitidas;
create trigger sem_exclusao before delete on public.nfe_emitidas for each row execute function public.bloquear_exclusao();
drop trigger if exists sem_exclusao on public.nfe_emitidas_itens;
create trigger sem_exclusao before delete on public.nfe_emitidas_itens for each row execute function public.bloquear_exclusao();
drop trigger if exists sem_exclusao on public.nfe_emitidas_produtos;
create trigger sem_exclusao before delete on public.nfe_emitidas_produtos for each row execute function public.bloquear_exclusao();
drop trigger if exists sem_truncate on public.nfe_emitidas;
create trigger sem_truncate before truncate on public.nfe_emitidas for each statement execute function public.bloquear_exclusao();
drop trigger if exists sem_truncate on public.nfe_emitidas_itens;
create trigger sem_truncate before truncate on public.nfe_emitidas_itens for each statement execute function public.bloquear_exclusao();
drop trigger if exists sem_truncate on public.nfe_emitidas_produtos;
create trigger sem_truncate before truncate on public.nfe_emitidas_produtos for each statement execute function public.bloquear_exclusao();

-- nfe_emitidas_importar(chave, emitente, notas, produtos) → {notas, itens, produtos}
-- notas: [{externo_id, numero, serie, situacao, status_codigo, emitida_em, saida_em, cliente_*, total, ..., dados, itens: [{seq, ...}]}]
-- Em lote desde 21/12/2026: o índice de compras (14/12) é refeito a cada comando em nfe_emitidas e nfe_emitidas_itens; gravando
-- item por item, 10 notas passavam dos 3 s do papel anon e a carga era desfeita. Agora: um comando para as notas, um para os itens.
create or replace function public.nfe_emitidas_importar(p_chave text, p_emitente text, p_notas jsonb, p_produtos jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = public, extensions set statement_timeout = '30s' as $$
declare p jsonb; nn int := 0; ni int := 0; np int := 0; v_sobra bigint[];
begin
  if not exists (select 1 from public.nfe_emitidas_chaves where chave_hash = encode(digest(p_chave, 'sha256'), 'hex') and expira_em > now()) then
    raise exception 'chave inválida ou vencida' using errcode = '42501';
  end if;
  if p_emitente !~ '^[0-9]{14}$' then raise exception 'emitente inválido'; end if;

  if jsonb_array_length(coalesce(p_notas, '[]')) > 0 then
    insert into public.nfe_emitidas as t (emitente_cnpj, externo_id, modelo, numero, serie, situacao, status_codigo, emitida_em, saida_em,
      cliente_nome, cliente_cnpj, cliente_ie, cliente_cidade, cliente_uf, total, total_produtos, desconto, frete, chave, protocolo, xml_url,
      cancelada_em, cancelamento_motivo, dados, lido_em)
    select distinct on ((n->>'externo_id')::bigint) p_emitente, (n->>'externo_id')::bigint, coalesce((n->>'modelo')::int, 55),
      nullif((n->>'numero')::int, 0), n->>'serie',
      n->>'situacao', (n->>'status_codigo')::int, (n->>'emitida_em')::timestamp, (n->>'saida_em')::timestamp,
      n->>'cliente_nome', nullif(n->>'cliente_cnpj', ''), nullif(n->>'cliente_ie', ''), n->>'cliente_cidade', n->>'cliente_uf',
      (n->>'total')::numeric, (n->>'total_produtos')::numeric, (n->>'desconto')::numeric, (n->>'frete')::numeric,
      nullif(n->>'chave', ''), nullif(n->>'protocolo', ''), nullif(n->>'xml_url', ''), (n->>'cancelada_em')::timestamp,
      nullif(n->>'cancelamento_motivo', ''), coalesce(n->'dados', '{}'), now()
    from jsonb_array_elements(p_notas) with ordinality x(n, o)
    order by (n->>'externo_id')::bigint, o desc
    on conflict (fonte, emitente_cnpj, externo_id) do update set modelo = excluded.modelo, numero = excluded.numero, serie = excluded.serie,
      situacao = excluded.situacao, status_codigo = excluded.status_codigo, emitida_em = excluded.emitida_em, saida_em = excluded.saida_em,
      cliente_nome = excluded.cliente_nome, cliente_cnpj = excluded.cliente_cnpj, cliente_ie = excluded.cliente_ie,
      cliente_cidade = excluded.cliente_cidade, cliente_uf = excluded.cliente_uf, total = excluded.total, total_produtos = excluded.total_produtos,
      desconto = excluded.desconto, frete = excluded.frete, chave = excluded.chave, protocolo = excluded.protocolo, xml_url = excluded.xml_url,
      cancelada_em = excluded.cancelada_em, cancelamento_motivo = excluded.cancelamento_motivo, dados = excluded.dados, lido_em = now();
    get diagnostics nn = row_count;

    insert into public.nfe_emitidas_itens as t (nota_id, seq, produto_externo_id, nome, unidade, quantidade, valor_unitario, total, ncm, cfop,
      tipo, gtin, icms_cst, pis_cst, cofins_cst, impostos, removido)
    select distinct on (e.id, (i->>'seq')::int) e.id, (i->>'seq')::int, (i->>'produto_externo_id')::bigint, i->>'nome', i->>'unidade',
      (i->>'quantidade')::numeric, (i->>'valor_unitario')::numeric, (i->>'total')::numeric, i->>'ncm', i->>'cfop', i->>'tipo', i->>'gtin',
      i->>'icms_cst', i->>'pis_cst', i->>'cofins_cst', coalesce(i->'impostos', '[]'), false
    from jsonb_array_elements(p_notas) with ordinality x(n, o)
    join public.nfe_emitidas e on e.fonte = 'sebrae_emissor' and e.emitente_cnpj = p_emitente and e.externo_id = (n->>'externo_id')::bigint
    cross join lateral jsonb_array_elements(coalesce(n->'itens', '[]')) with ordinality y(i, oi)
    order by e.id, (i->>'seq')::int, o desc, oi desc
    on conflict (nota_id, seq) do update set produto_externo_id = excluded.produto_externo_id, nome = excluded.nome, unidade = excluded.unidade,
      quantidade = excluded.quantidade, valor_unitario = excluded.valor_unitario, total = excluded.total, ncm = excluded.ncm, cfop = excluded.cfop,
      tipo = excluded.tipo, gtin = excluded.gtin, icms_cst = excluded.icms_cst, pis_cst = excluded.pis_cst, cofins_cst = excluded.cofins_cst,
      impostos = excluded.impostos, removido = false;
    get diagnostics ni = row_count;

    -- Item que saiu da nota fica removido; o update só roda se houver algum (até o vazio refaria o índice)
    select array_agg(it.id) into v_sobra
    from public.nfe_emitidas_itens it
    join public.nfe_emitidas e on e.id = it.nota_id and e.fonte = 'sebrae_emissor' and e.emitente_cnpj = p_emitente
    join (select (n->>'externo_id')::bigint as externo_id,
            (select coalesce(max((i->>'seq')::int), 0) from jsonb_array_elements(coalesce(n->'itens', '[]')) y(i)) as v_max
          from jsonb_array_elements(p_notas) x(n)) m on m.externo_id = e.externo_id
    where it.seq > m.v_max and not it.removido;
    if v_sobra is not null then
      update public.nfe_emitidas_itens set removido = true where id = any(v_sobra);
    end if;
  end if;

  for p in select * from jsonb_array_elements(coalesce(p_produtos, '[]')) loop
    insert into public.nfe_emitidas_produtos as t (emitente_cnpj, externo_id, nome, preco, custo, ativo, ncm, codigo_barras, dados, lido_em)
    values (p_emitente, (p->>'externo_id')::bigint, p->>'nome', (p->>'preco')::numeric, (p->>'custo')::numeric, (p->>'ativo')::boolean,
      nullif(p->>'ncm', ''), nullif(p->>'codigo_barras', ''), coalesce(p->'dados', '{}'), now())
    on conflict (fonte, emitente_cnpj, externo_id) do update set nome = excluded.nome, preco = excluded.preco, custo = excluded.custo,
      ativo = excluded.ativo, ncm = excluded.ncm, codigo_barras = excluded.codigo_barras, dados = excluded.dados, lido_em = now();
    np := np + 1;
  end loop;
  return jsonb_build_object('notas', nn, 'itens', ni, 'produtos', np);
end $$;
revoke all on function public.nfe_emitidas_importar(text, text, jsonb, jsonb) from public, authenticated;
grant execute on function public.nfe_emitidas_importar(text, text, jsonb, jsonb) to anon;
