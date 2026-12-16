-- Área do Cicchetti João Pessoa (16/12/2026, pedido do dono: "uma área chamada de João Pessoa dentro de Hotels &
-- Restaurants, onde vamos criar tudo sobre o restaurante", com a Camila criando as páginas). É o mesmo motor da
-- Operação dos hotéis (operacao_hoteis.sql e operacao_hoteis_trava.sql): banco próprio op_joao_pessoa, telas em
-- op_paginas (hotel = 'joao-pessoa') e as mesmas travas e históricos. Diferenças: mora em /restaurantes/joao-pessoa,
-- e os dados só de leitura (op_joao_pessoa_dados) são os do restaurante, não os do PMS.

-- ---------- 1. lugares com área de criação e o endereço de cada um no site ----------
create or replace function public.op_local_existe(p_hotel text)
returns boolean language sql immutable set search_path to 'pg_catalog' as $$
  select coalesce(p_hotel in ('filha-da-lua', 'sempre-vivo', 'joao-pessoa'), false) $$;
create or replace function public.op_caminho(p_hotel text)
returns text language sql immutable set search_path to 'pg_catalog' as $$
  select case when p_hotel = 'joao-pessoa' then '/restaurantes/joao-pessoa' else '/hoteis/' || p_hotel || '/operacao' end $$;

alter table public.op_paginas drop constraint op_paginas_hotel_check;
alter table public.op_paginas add constraint op_paginas_hotel_check check (hotel in ('filha-da-lua', 'sempre-vivo', 'joao-pessoa'));
alter table public.op_paginas_pessoas drop constraint op_paginas_pessoas_hotel_check;
alter table public.op_paginas_pessoas add constraint op_paginas_pessoas_hotel_check check (hotel in ('filha-da-lua', 'sempre-vivo', 'joao-pessoa'));
alter table public.acessos_areas drop constraint acessos_areas_area_check;
alter table public.acessos_areas add constraint acessos_areas_area_check check (area = any (array[
  'projetos', 'brainstorm', 'whatsapp', 'totvs', 'rh', 'receita', 'certificados', 'integracoes', 'usuarios',
  'conectar', 'hoteis', 'operacao', 'op_filha_da_lua', 'op_sempre_vivo', 'op_joao_pessoa', 'camara_fria']));

-- ---------- 2. o banco da área ----------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'op_joao_pessoa') then
    create role op_joao_pessoa nologin noinherit;
  end if;
end $$;
grant op_joao_pessoa to postgres;
create schema if not exists op_joao_pessoa authorization op_joao_pessoa;
create schema if not exists op_joao_pessoa_dados;
grant usage on schema op_joao_pessoa_dados to op_joao_pessoa;
alter role op_joao_pessoa set statement_timeout = '20s';

create or replace function op_joao_pessoa.eu() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('op.usuario', true), ''), '{}')::jsonb
$$;
alter function op_joao_pessoa.eu() owner to op_joao_pessoa;
select public.op_preparar_motor('joao-pessoa');

-- dados do restaurante, só leitura e só de João Pessoa (as visões rodam com o dono: o filtro é que isola).
-- Sem nome de cliente, hóspede nem foto/XML de nota.
create or replace view op_joao_pessoa_dados.vendas_dias as
  select dia, status, vendas, pessoas, total, resumo, produtos, pagamentos, garcons, cancelados, atualizado_em
  from public.totvs_dias where unidade_id = 'joao_pessoa';
create or replace view op_joao_pessoa_dados.vendas as
  select chave_venda, dia, emissao, situacao, caixa, pessoas, valor, subtotal, servico, desconto, itens, pagamentos, operador, atendentes
  from public.nfce_notas where unidade_id = 'joao_pessoa';
create or replace view op_joao_pessoa_dados.notas_compra as
  select chave, emitente_cnpj, emitente_nome, emissao, valor, situacao, completa, origem
  from public.notas where empresa_cnpj = '61677089000110';
create or replace view op_joao_pessoa_dados.notas_compra_itens as
  select i.chave, n.emitente_nome, n.emissao, i.n_item, i.codigo, i.descricao, i.ncm, i.unidade, i.quantidade,
         i.valor_unitario, i.valor_total, i.desconto, i.frete, i.preco_efetivo
  from public.notas_itens i join public.notas n on n.chave = i.chave where n.empresa_cnpj = '61677089000110';
grant select on all tables in schema op_joao_pessoa_dados to op_joao_pessoa;

-- ---------- 3. funções que tinham a lista dos dois hotéis ----------
create or replace function public.op_nivel(p_hotel text, p_user uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select case
    when p_user is null or not public.op_local_existe(p_hotel) then null
    when exists (select 1 from public.acessos where user_id = p_user) then public.acesso_nivel(public.op_area(p_hotel), p_user)
    when public.notas_pode_ver(p_user) then 'ver'
    else null end
$$;

create or replace function public.op_mcp_editor(p_token text, p_hotel text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_user uuid; v_ws uuid;
begin
  select o_user, o_ws into v_user, v_ws from public.mcp_auth(p_token);
  if not public.op_local_existe(p_hotel) then
    raise exception 'Lugar desconhecido: use filha-da-lua, sempre-vivo ou joao-pessoa.';
  end if;
  if public.op_nivel(p_hotel, v_user) is distinct from 'editar' then
    raise exception 'Seu acesso não permite editar esta área (%).', p_hotel using errcode = '42501';
  end if;
  return v_user;
end $$;

create or replace function public.operacao_menu()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_object_agg(h.hotel, h.telas), '{}'::jsonb) from (
    select x.hotel, coalesce((select jsonb_agg(jsonb_build_object('slug', p.slug, 'titulo', p.titulo, 'rascunho', p.html is null) order by p.ordem, p.titulo)
      from public.op_paginas p where p.hotel = x.hotel and p.arquivado_em is null
        and (p.html is not null or public.op_nivel(x.hotel, auth.uid()) = 'editar')), '[]'::jsonb) telas
    from (values ('filha-da-lua'), ('sempre-vivo'), ('joao-pessoa')) x(hotel)
    where public.op_nivel(x.hotel, auth.uid()) is not null) h
$$;

-- trocas pontuais nas funções grandes (o resto do corpo fica como está); se o trecho não existir, dá erro
do $$
declare t record; v_def text;
begin
  for t in select * from (values
    ('public.op_sql_seguro(text,text)', $a$p_hotel not in ('filha-da-lua', 'sempre-vivo')$a$, $b$not public.op_local_existe(p_hotel)$b$),
    ('public.mcp_operacao_salvar_pagina(text,text,text,text,text,text,text,integer)', $a$'/hoteis/' || p_hotel || '/operacao/' || p_slug$a$, $b$public.op_caminho(p_hotel) || '/' || p_slug$b$),
    ('public.mcp_operacao_publicar(text,text,text)', $a$'/hoteis/' || p_hotel || '/operacao/' || p_slug$a$, $b$public.op_caminho(p_hotel) || '/' || p_slug$b$),
    ('public.mcp_operacao_dados(text,text)', $a$'dados_do_pms_so_leitura'$a$, $b$'dados_so_leitura'$b$),
    ('public.mcp_meus_acessos(text)', $a$"op_sempre_vivo":"Operação · Sempre Vivo",$a$, $b$"op_sempre_vivo":"Operação · Sempre Vivo","op_joao_pessoa":"Cicchetti João Pessoa (área de criação do restaurante)","camara_fria":"Câmara fria",$b$),
    ('public.mcp_meus_acessos(text)', $a$Tudo o que você criar na Operação fica dentro da Operação do hotel: tabelas no banco do hotel e telas (cada tela nova é uma subpágina da Operação).$a$, $b$Tudo o que você criar com as ferramentas operacao_* fica dentro da área escolhida (Operação do hotel ou João Pessoa): tabelas no banco dela e telas (cada tela nova é uma subpágina).$b$)
  ) as x(f, de, para) loop
    v_def := pg_get_functiondef(t.f::regprocedure);
    if strpos(v_def, t.de) = 0 then raise exception 'trecho não encontrado em %', t.f; end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end $$;

-- ---------- 4. Camila: João Pessoa = editar ----------
-- (aplicado pelo id do login dela, com histórico em acessos_historico e acessos_aplicar; o id não vai para o GitHub)
