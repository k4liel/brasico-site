-- =====================================================================
-- Índice de preços · base única de compras (14/12/2026, pedido do dono: "pegar tudo, todo o histórico,
-- cruzamento de dados, fornecedores, alta e baixa de preços"; e "deixa preparado, vai chegar muito item ainda").
--
-- indice_compras = uma linha por item comprado, de todas as fontes, guardada (não é visão calculada na hora):
--   sefaz / uvt / atf / avulsa  -> notas + notas_itens (NF-e da SEFAZ, das UVT e do ATF da PB, nota avulsa)
--   cicchetti                   -> precos_historico (Cicchetti Management, parado em 31/10/2026); a compra do Pipa
--                                  que também está numa nota fica marcada duplicada (vale a nota, que tem NCM e CNPJ)
--   emitida                     -> nfe_emitidas (vendas da produção do Pipa às outras casas) que a casa compradora
--                                  ainda não tem como nota recebida
-- Cada linha leva a casa (indice_casas), o fornecedor (raiz do CNPJ), a categoria pelo NCM (indice_categorias_ncm,
-- o prefixo mais longo vale), o tipo (compra · bonificacao · interna · transferencia · remessa · devolucao · servico,
-- pelo CFOP e por quem emitiu) e a unidade padronizada (precos_unidade: kg, L, un ou a da nota quando não dá para
-- converter; preco_base = preço por kg/L/un).
--
-- Produtos: indice_produtos + indice_produto_nomes. Cada descrição de nota (normalizada) aponta para um produto.
-- Automático: mesmo "nome base" (sem números, medidas e palavras de embalagem) e mesmo NCM de 4 dígitos = mesmo
-- produto; o nome confirmado de um insumo (insumos_apelidos, origem nota) junta tudo no produto do insumo.
-- Mudança manual (origem 'manual') nunca é trocada pelo automático.
--
-- Sempre em dia: gatilhos por comando (não por linha) em notas_itens, notas e nfe_emitidas_itens chamam
-- indice_compras_atualizar(chaves) com todas as notas do lote de uma vez (importação grande da UVT/ATF inclusive).
-- Nada se apaga: item que saiu fica ativo = false.
-- Quem lê: precos_pode.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Casas: quem comprou (CNPJ da nota recebida ou código da unidade no Cicchetti Management)
-- ---------------------------------------------------------------------
create table if not exists public.indice_casas (
  codigo text primary key,
  casa   text not null,
  ordem  int not null default 50
);
insert into public.indice_casas (codigo, casa, ordem) values
  ('24021962000276', 'Cicchetti Pipa', 1),
  ('pipa_centro', 'Cicchetti Pipa', 1),
  ('pipa_producao', 'Cicchetti Pipa', 1),
  ('45535181000199', 'Cicchetti Ponta Negra', 2),
  ('61677089000110', 'Cicchetti João Pessoa', 3),
  ('24021962000195', 'Filha da Lua', 4),
  ('50639716000101', 'Sempre Vivo', 5),
  ('24021962000357', 'Sempre Vivo (antigo, 0003)', 6),
  ('36528542000189', 'Genesis (instrutores)', 7),
  ('58076145000156', 'Cicchetti Midway (encerrado)', 9),
  ('midway', 'Cicchetti Midway (encerrado)', 9)
on conflict (codigo) do update set casa = excluded.casa, ordem = excluded.ordem;

-- ---------------------------------------------------------------------
-- Categorias pelo NCM (prefixo mais longo vale)
-- ---------------------------------------------------------------------
create table if not exists public.indice_categorias_ncm (
  prefixo   text primary key,
  grupo     text not null,
  categoria text not null
);
insert into public.indice_categorias_ncm (prefixo, grupo, categoria) values
  ('01','Carnes','Comida'), ('0105','Aves','Comida'),
  ('0201','Carnes','Comida'), ('0202','Carnes','Comida'), ('0203','Carnes','Comida'), ('0204','Carnes','Comida'),
  ('0205','Carnes','Comida'), ('0206','Carnes','Comida'), ('0207','Aves','Comida'), ('0208','Carnes','Comida'),
  ('0209','Carnes','Comida'), ('0210','Carnes','Comida'),
  ('03','Peixes e frutos do mar','Comida'),
  ('04','Laticínios e ovos','Comida'), ('0409','Açúcar e doces','Comida'), ('0410','Outros alimentos','Comida'),
  ('06','Flores e plantas','Outros'),
  ('07','Hortifrúti','Comida'), ('08','Hortifrúti','Comida'),
  ('09','Temperos, café e chá','Comida'),
  ('10','Grãos e farinhas','Comida'), ('11','Grãos e farinhas','Comida'), ('12','Grãos e farinhas','Comida'),
  ('13','Outros alimentos','Comida'),
  ('15','Óleos e gorduras','Comida'),
  ('16','Carnes','Comida'), ('1603','Conservas e molhos','Comida'), ('1604','Peixes e frutos do mar','Comida'),
  ('1605','Peixes e frutos do mar','Comida'),
  ('17','Açúcar e doces','Comida'), ('18','Açúcar e doces','Comida'),
  ('19','Grãos e farinhas','Comida'), ('1902','Massas e padaria','Comida'), ('1905','Massas e padaria','Comida'),
  ('20','Conservas e molhos','Comida'), ('2009','Águas, sucos e refrigerantes','Bebida'),
  ('21','Outros alimentos','Comida'), ('2101','Temperos, café e chá','Comida'), ('2103','Conservas e molhos','Comida'),
  ('2104','Conservas e molhos','Comida'), ('2105','Açúcar e doces','Comida'),
  ('2201','Águas, sucos e refrigerantes','Bebida'), ('2202','Águas, sucos e refrigerantes','Bebida'),
  ('2203','Cervejas','Bebida'), ('2204','Vinhos e espumantes','Bebida'), ('2205','Vinhos e espumantes','Bebida'),
  ('2206','Vinhos e espumantes','Bebida'), ('2207','Destilados','Bebida'), ('2208','Destilados','Bebida'),
  ('2209','Conservas e molhos','Comida'),
  ('23','Outros','Outros'), ('24','Outros','Outros'),
  ('2501','Temperos, café e chá','Comida'),
  ('25','Manutenção e obras','Equipamentos e manutenção'), ('26','Manutenção e obras','Equipamentos e manutenção'),
  ('27','Manutenção e obras','Equipamentos e manutenção'),
  ('2710','Gás e combustível','Gás'), ('2711','Gás e combustível','Gás'),
  ('4401','Gás e combustível','Gás'), ('4402','Gás e combustível','Gás'),
  ('28','Limpeza e higiene','Limpeza'), ('3401','Limpeza e higiene','Limpeza'), ('3402','Limpeza e higiene','Limpeza'),
  ('3405','Limpeza e higiene','Limpeza'), ('33','Limpeza e higiene','Limpeza'), ('3808','Limpeza e higiene','Limpeza'),
  ('4818','Limpeza e higiene','Limpeza'), ('9603','Limpeza e higiene','Limpeza'), ('6307','Limpeza e higiene','Limpeza'),
  ('5603','Limpeza e higiene','Limpeza'),
  ('30','Farmácia','Outros'),
  ('31','Manutenção e obras','Equipamentos e manutenção'), ('32','Manutenção e obras','Equipamentos e manutenção'),
  ('34','Limpeza e higiene','Limpeza'), ('38','Manutenção e obras','Equipamentos e manutenção'),
  ('39','Manutenção e obras','Equipamentos e manutenção'),
  ('3920','Descartáveis e embalagens','Descartáveis'), ('3921','Descartáveis e embalagens','Descartáveis'),
  ('3923','Descartáveis e embalagens','Descartáveis'), ('3924','Descartáveis e embalagens','Descartáveis'),
  ('3926','Descartáveis e embalagens','Descartáveis'), ('4015','Descartáveis e embalagens','Descartáveis'),
  ('4808','Descartáveis e embalagens','Descartáveis'), ('4811','Descartáveis e embalagens','Descartáveis'),
  ('4819','Descartáveis e embalagens','Descartáveis'), ('4823','Descartáveis e embalagens','Descartáveis'),
  ('7607','Descartáveis e embalagens','Descartáveis'),
  ('40','Manutenção e obras','Equipamentos e manutenção'), ('44','Manutenção e obras','Equipamentos e manutenção'),
  ('4419','Utensílios de cozinha e mesa','Utensílios'),
  ('48','Escritório e gráfica','Escritório'), ('49','Escritório e gráfica','Escritório'),
  ('9608','Escritório e gráfica','Escritório'), ('9609','Escritório e gráfica','Escritório'),
  ('9610','Escritório e gráfica','Escritório'), ('9611','Escritório e gráfica','Escritório'),
  ('9612','Escritório e gráfica','Escritório'),
  ('61','Enxoval e uniformes','Enxoval'), ('62','Enxoval e uniformes','Enxoval'), ('63','Enxoval e uniformes','Enxoval'),
  ('64','Enxoval e uniformes','Enxoval'),
  ('68','Manutenção e obras','Equipamentos e manutenção'), ('69','Manutenção e obras','Equipamentos e manutenção'),
  ('70','Manutenção e obras','Equipamentos e manutenção'), ('72','Manutenção e obras','Equipamentos e manutenção'),
  ('73','Manutenção e obras','Equipamentos e manutenção'), ('74','Manutenção e obras','Equipamentos e manutenção'),
  ('76','Manutenção e obras','Equipamentos e manutenção'), ('83','Manutenção e obras','Equipamentos e manutenção'),
  ('87','Manutenção e obras','Equipamentos e manutenção'),
  ('6911','Utensílios de cozinha e mesa','Utensílios'), ('6912','Utensílios de cozinha e mesa','Utensílios'),
  ('6913','Utensílios de cozinha e mesa','Utensílios'), ('7013','Utensílios de cozinha e mesa','Utensílios'),
  ('7323','Utensílios de cozinha e mesa','Utensílios'), ('7615','Utensílios de cozinha e mesa','Utensílios'),
  ('8205','Utensílios de cozinha e mesa','Utensílios'), ('8210','Utensílios de cozinha e mesa','Utensílios'),
  ('8211','Utensílios de cozinha e mesa','Utensílios'), ('8215','Utensílios de cozinha e mesa','Utensílios'),
  ('84','Equipamentos','Equipamentos e manutenção'), ('85','Equipamentos','Equipamentos e manutenção'),
  ('90','Equipamentos','Equipamentos e manutenção'), ('91','Equipamentos','Equipamentos e manutenção'),
  ('94','Equipamentos','Equipamentos e manutenção'),
  ('95','Outros','Outros'),
  ('00','Serviços','Serviços'), ('99','Serviços','Serviços')
on conflict (prefixo) do update set grupo = excluded.grupo, categoria = excluded.categoria;


-- abreviações das notas (ACUC = AÇÚCAR, QJO = QUEIJO, MUSS = MUSSARELA...): usadas no nome base e na família
create table if not exists public.indice_sinonimos (
  de   text primary key,
  para text not null
);
insert into public.indice_sinonimos (de, para) values
 ('ACUC','ACUCAR'),('ACUCA','ACUCAR'),('ACU','ACUCAR'),('CHOC','CHOCOLATE'),('CHOCOL','CHOCOLATE'),('BISC','BISCOITO'),
 ('QJO','QUEIJO'),('QJ','QUEIJO'),('QUEIJ','QUEIJO'),('QUE','QUEIJO'),
 ('MUSS','MUSSARELA'),('MUCARELA','MUSSARELA'),('MOZARELA','MUSSARELA'),('MOZZARELLA','MUSSARELA'),('MUZZARELA','MUSSARELA'),
 ('MUZARELA','MUSSARELA'),('MOZZARELA','MUSSARELA'),('MUSSA','MUSSARELA'),('MUSSAR','MUSSARELA'),
 ('REFRIG','REFRIGERANTE'),('REFRI','REFRIGERANTE'),('CERV','CERVEJA'),('FGO','FRANGO'),('FRGO','FRANGO'),('FRANG','FRANGO'),
 ('BOV','BOVINA'),('BOVINO','BOVINA'),('SUIN','SUINA'),('SUINO','SUINA'),('CONG','CONGELADO'),('CONGEL','CONGELADO'),
 ('CONGELADA','CONGELADO'),('DET','DETERGENTE'),('DETERG','DETERGENTE'),('DESINF','DESINFETANTE'),('TRIG','TRIGO'),
 ('LTE','LEITE'),('PARM','PARMESAO'),('PARMES','PARMESAO'),('EXT','EXTRA'),('VIRG','VIRGEM'),('MOL','MOLHO'),
 ('AMAC','AMACIANTE'),('REQ','REQUEIJAO'),('REQUEIJ','REQUEIJAO'),('MARG','MARGARINA'),('MANT','MANTEIGA'),
 ('IOG','IOGURTE'),('PRES','PRESUNTO'),('PRESUN','PRESUNTO'),('CALAB','CALABRESA'),('LING','LINGUICA'),('LINGUIC','LINGUICA'),
 ('FIL','FILE'),('FILET','FILE'),('FILEZINHO','FILE'),('PEIT','PEITO'),('HAMB','HAMBURGUER'),('SALS','SALSICHA'),
 ('ORIG','ORIGINAL'),('TRAD','TRADICIONAL'),('DESC','DESCARTAVEL'),('DESCART','DESCARTAVEL'),('GUARD','GUARDANAPO'),
 ('COP','COPO'),('SACOL','SACOLA'),('ALUM','ALUMINIO'),('PLAST','PLASTICO'),('AZEIT','AZEITE'),('AZTE','AZEITE'),
 ('OL','OLEO'),('FARIN','FARINHA'),('FARINH','FARINHA'),('MACARR','MACARRAO'),('ESPAG','ESPAGUETE'),('SPAGHETTI','ESPAGUETE'),
 ('REFRIGER','REFRIGERANTE'),('AGUA','AGUA'),('MIN','MINERAL'),('MINER','MINERAL'),('PAP','PAPEL'),('HIG','HIGIENICO'),
 ('TOAL','TOALHA'),('SAB','SABAO'),('SABON','SABONETE'),('ALC','ALCOOL'),('VINH','VINHO'),('ESPUM','ESPUMANTE'),
 ('WHISK','WHISKY'),('WHISKEY','WHISKY'),('UISQUE','WHISKY'),('VODCA','VODKA'),('CACH','CACHACA'),('REFINAD','REFINADO'),
 ('REF','REFINADO'),('CRISTAL','CRISTAL'),('LIMP','LIMPEZA'),('CR','CREME'),('TOM','TOMATE'),('TOMAT','TOMATE'),
 ('BAT','BATATA'),('CEB','CEBOLA'),('PIM','PIMENTA'),('PIMEN','PIMENTA'),('PIMENT','PIMENTAO'),('MANJ','MANJERICAO'),
 ('CAM','CAMARAO'),('CAMAR','CAMARAO'),('SALM','SALMAO'),('POLV','POLVO'),('LUL','LULA'),('ARR','ARROZ'),('FEIJ','FEIJAO'),
 ('LEIT','LEITE'),('INTEG','INTEGRAL'),('DESN','DESNATADO'),('SEMIDESN','SEMIDESNATADO'),('FERM','FERMENTO'),
 ('MAIO','MAIONESE'),('MAION','MAIONESE'),('KETCH','KETCHUP'),('CATCHUP','KETCHUP'),('MOST','MOSTARDA'),
 ('BACON','BACON'),('PRESUNT','PRESUNTO'),('ESP','ESPECIAL'),('NAT','NATURAL'),('PREM','PREMIUM'),('GDE','GRANDE'),('PEQ','PEQUENO')
on conflict (de) do update set para = excluded.para;

-- ---------------------------------------------------------------------
-- Produtos
-- ---------------------------------------------------------------------
create table if not exists public.indice_produtos (
  id            bigint generated always as identity primary key,
  chave         text not null unique,          -- nome base|NCM4, insumo:<id> ou manual:<...>
  nome          text not null,                 -- a descrição mais comprada (ou a do insumo, ou a escolhida à mão)
  nome_manual   boolean not null default false,
  grupo         text,
  categoria     text,
  unidade_base  text,
  familia       text,                          -- palavra principal|NCM4: para comparar fornecedores do mesmo tipo
  insumo_id     uuid references public.insumos(id),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists indice_produtos_familia on public.indice_produtos (familia);

create table if not exists public.indice_produto_nomes (
  descricao_norm text primary key,
  produto_id     bigint not null references public.indice_produtos(id),
  origem         text not null default 'auto' check (origem in ('auto', 'insumo', 'manual')),
  chave_auto     text,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);
create index if not exists indice_produto_nomes_chave on public.indice_produto_nomes (chave_auto);
create index if not exists indice_produto_nomes_produto on public.indice_produto_nomes (produto_id);

create table if not exists public.indice_produtos_historico (
  id           bigint generated always as identity primary key,
  acao         text not null,                  -- juntar · separar · renomear
  descricao_norm text,
  produto_de   bigint,
  produto_para bigint,
  antes        text,
  depois       text,
  por          uuid,
  em           timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- A base
-- ---------------------------------------------------------------------
create table if not exists public.indice_compras (
  id               bigint generated always as identity primary key,
  fonte            text not null,               -- sefaz · uvt · atf · avulsa · cicchetti · emitida
  ref              text not null,               -- chave da nota, cic:<nota>, emi:<id>
  item             int not null,
  data             date not null,
  empresa_cnpj     text,
  casa             text,
  fornecedor_doc   text,
  fornecedor_raiz  text,
  fornecedor_nome  text,
  fornecedor_grupo boolean not null default false,
  descricao        text,
  descricao_norm   text,
  produto_id       bigint references public.indice_produtos(id),
  ncm              text,
  cfop             text,
  grupo            text,
  categoria        text,
  tipo             text not null default 'compra', -- compra · bonificacao · interna · transferencia · remessa · devolucao · servico
  unidade          text,
  quantidade       numeric not null,
  preco            numeric not null,
  gasto            numeric not null,
  unidade_base     text,
  fator            numeric not null default 1,
  conv             text,                        -- peso · volume · contagem · descricao · sem
  qtd_base         numeric generated always as (quantidade * fator) stored,
  preco_base       numeric generated always as (case when fator > 0 then preco / fator end) stored,
  duplicada        boolean not null default false, -- Cicchetti Management que também está numa nota
  fora_da_curva    boolean not null default false, -- preço 5× acima/abaixo da mediana do produto: o gasto conta, o preço não
  ativo            boolean not null default true,
  atualizado_em    timestamptz not null default now(),
  unique (ref, item)
);
create index if not exists indice_compras_produto on public.indice_compras (produto_id, data);
create index if not exists indice_compras_fornecedor on public.indice_compras (fornecedor_raiz, data);
create index if not exists indice_compras_data on public.indice_compras (data);
create index if not exists indice_compras_casa on public.indice_compras (casa, data);
create index if not exists indice_compras_norm on public.indice_compras (descricao_norm);
create index if not exists indice_compras_sem_produto on public.indice_compras (descricao_norm) where produto_id is null;
create index if not exists indice_compras_cic on public.indice_compras (data) where fonte = 'cicchetti';

-- falhas da atualização automática (refeitas pela rotina indice-compras)
create table if not exists public.indice_pendentes (
  ref        text primary key,                 -- chave da nota (ou 'emitidas')
  erro       text,
  tentativas int not null default 0,
  criado_em  timestamptz not null default now()
);

-- leitura: quem vê o índice de preços; gravação só pelas funções; nada se apaga
do $$
declare t text;
begin
  foreach t in array array['indice_casas', 'indice_categorias_ncm', 'indice_sinonimos', 'indice_produtos', 'indice_produto_nomes',
                           'indice_produtos_historico', 'indice_compras', 'indice_pendentes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "precos le" on public.%I', t);
    execute format('create policy "precos le" on public.%I for select to authenticated using (public.precos_pode((select auth.uid())))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['indice_casas', 'indice_categorias_ncm', 'indice_sinonimos', 'indice_produtos', 'indice_produto_nomes', 'indice_compras'] loop
    execute format('drop trigger if exists acesso_guarda on public.%I', t);
    execute format('create trigger acesso_guarda before insert or update or delete on public.%I for each row execute function public.acesso_guarda(%L)', t, 'operacao');
  end loop;
  foreach t in array array['indice_casas', 'indice_categorias_ncm', 'indice_produtos', 'indice_produto_nomes', 'indice_compras'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_sem_exclusao', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('drop trigger if exists %I on public.%I', t || '_sem_truncate', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Regras: categoria, nome, família, unidade, tipo
-- ---------------------------------------------------------------------
create or replace function public.precos_classe_ncm(p_ncm text, out grupo text, out categoria text)
language sql stable set search_path = public as $$
  select coalesce(c.grupo, 'Outros'), coalesce(c.categoria, 'Outros')
  from (select 1) x
  left join lateral (select grupo, categoria from public.indice_categorias_ncm
                     where coalesce(nullif(regexp_replace(p_ncm, '\D', '', 'g'), ''), '-') like prefixo || '%'
                     order by length(prefixo) desc limit 1) c on true
$$;

-- categorias que entram no "só insumos"
create or replace function public.precos_e_insumo(p_categoria text) returns boolean language sql immutable as $$
  select coalesce(p_categoria, '') in ('Comida', 'Bebida', 'Limpeza', 'Descartáveis', 'Gás')
$$;

-- maiúsculas, sem acento, S/ = SEM e C/ = COM (senão "S/SAL" e "C/SAL" viram a mesma coisa)
create or replace function public.precos_normalizar(p text) returns text
language sql immutable parallel safe set search_path = public, extensions as $$
  select trim(regexp_replace(
           regexp_replace(regexp_replace(upper(public.busca_norm(p)), '(^|[^A-Z])S\s*/\s*', '\1 SEM ', 'g'),
                          '(^|[^A-Z])C\s*/\s*', '\1 COM ', 'g'),
           '[^A-Z0-9]+', ' ', 'g'))
$$;

-- palavras do nome, sem números, medidas e embalagem, com as abreviações trocadas
create or replace function public.precos_palavras(p_norm text) returns text[]
language sql stable set search_path = public as $$
  select coalesce(array_agg(w order by o), '{}')
  from (
    select coalesce(s.para, t) w, o
    from regexp_split_to_table(coalesce(p_norm, ''), ' ') with ordinality x(t, o)
    left join public.indice_sinonimos s on s.de = t
    where t !~ '\d' and length(t) > 1
      and t not in ('KG','KGS','KILO','KILOS','GR','GRS','GRAMAS','ML','LT','LTS','LITRO','LITROS','UN','UND','UNID',
                    'UNIDADE','UNIDADES','CX','CAIXA','PCT','PCTE','PACOTE','PC','FD','FARDO','PT','SC','SACO','BD','BDJ',
                    'BANDEJA','TP','GF','PET','LATA','LN','VD','EMB','TIPO','DE','DA','DO','DAS','DOS','COM','EM','PARA',
                    'NA','NO','POR','PCS','UNI','KIT','COD','REF.')
  ) y
$$;

create or replace function public.precos_nome_base(p_norm text) returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(array_to_string(public.precos_palavras(p_norm), ' '), ''), coalesce(p_norm, ''))
$$;

-- família: primeira palavra que não é genérica (QUEIJO, CARNE, FILE...) + NCM de 4 dígitos (MUSSARELA|0406)
create or replace function public.precos_familia(p_norm text, p_ncm text) returns text
language sql stable set search_path = public as $$
  select coalesce(
           (select w from unnest(public.precos_palavras(p_norm)) with ordinality x(w, o)
            where w not in ('QUEIJO','CARNE','BOVINA','SUINA','FILE','MOLHO','SUCO','OLEO','FARINHA','AGUA','CREME','PAPEL',
                            'SACO','SACOS','PEIXE','POLPA','TEMPERO','CHA','MASSA','PAO','DOCE','PRODUTO','CORTE','BIFE',
                            'CONGELADO','RESFRIADO','FRESCO','PREMIUM','ESPECIAL','EXTRA','TRADICIONAL','ORIGINAL','NATURAL')
              and length(w) > 2
            order by o limit 1),
           (public.precos_palavras(p_norm))[1], '')
         || '|' || left(coalesce(p_ncm, ''), 4)
$$;

-- unidade padronizada: kg, L ou un; senão a unidade da nota em minúsculas (não compara com as outras)
--   fator = quantos kg/L/un vêm em 1 unidade da nota; conv = peso · volume · contagem · descricao · sem
create or replace function public.precos_unidade(p_desc text, p_un text, out unidade_base text, out fator numeric, out conv text)
language plpgsql immutable parallel safe set search_path = public, extensions as $$
declare
  u text := upper(regexp_replace(coalesce(p_un, ''), '[^A-Za-z0-9]', '', 'g'));
  letras text;
  num numeric;
  d text;
  m text[];
  n numeric;
  tam numeric;      -- tamanho já em kg ou L
  ub text;          -- 'kg' ou 'L'
  t numeric;
  medida constant text := '(KG|KGS|KILO|KILOS|G|GR|GRS|GRAMAS|L|LT|LTS|LITRO|LITROS|ML)';  -- "K" sozinho só com decimal (1.033K), abaixo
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

  -- N x tamanho (12X1L, 6 X 500G): vale o primeiro
  m := regexp_match(d, '(\d+)\s*X\s*(\d+(?:\.\d+)?)\s*' || medida || '\M');
  if m is not null then
    n := m[1]::numeric; t := m[2]::numeric;
    if m[3] in ('KG','KGS','KILO','KILOS') then ub := 'kg'; tam := t;
    elsif m[3] in ('G','GR','GRS','GRAMAS') then ub := 'kg'; tam := t / 1000;
    elsif m[3] = 'ML' then ub := 'L'; tam := t / 1000;
    else ub := 'L'; tam := t; end if;
    if n > 0 and tam > 0 then unidade_base := ub; fator := n * tam; conv := 'descricao'; return; end if;
  end if;

  -- tamanho solto: vale o maior que aparece (BURRATINHA 50GR BD 1,5KG = 1,5 kg)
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
  -- "1.033K" = 1,033 kg; "1500K" sem decimal é código de modelo, não peso
  for m in select regexp_matches(d, '\m(\d+\.\d+)\s*K\M', 'g') loop
    t := m[1]::numeric;
    if t > 0 and (tam is null or t > tam) then tam := t; ub := 'kg'; end if;
  end loop;

  if letras = any(multi) then
    -- caixa/fardo: precisa saber quantas unidades vêm (CX24, C/12, 12 UN)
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

-- tipo da compra pelo CFOP do item e por quem emitiu (5929/6929 = nota no lugar do cupom; 5949/6949 = na prática venda)
create or replace function public.precos_tipo(p_cfop text, p_interna boolean) returns text language sql immutable as $$
  select case
    when coalesce(p_cfop, '') ~ '^[56](20[1-9]|210|41[0-3]|553|556|66[0-2]|918|919)$' then 'devolucao'
    when coalesce(p_cfop, '') ~ '^[56](910|911)$' then 'bonificacao'
    when coalesce(p_cfop, '') ~ '^[56](151|152|155|156|408|409)$' then 'transferencia'
    when coalesce(p_cfop, '') ~ '^[56]933$' then 'servico'
    when p_interna then 'interna'
    when coalesce(p_cfop, '') ~ '^[56](929|949)$' then 'compra'
    when coalesce(p_cfop, '') ~ '^[56]9\d\d$' then 'remessa'
    else 'compra' end
$$;

-- raízes de CNPJ das casas (nota emitida por uma delas = compra entre as casas)
create or replace function public.precos_raiz_casa(p_raiz text) returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.indice_casas where length(codigo) = 14 and left(codigo, 8) = p_raiz)
$$;
create or replace function public.precos_raiz_grupo(p_raiz text) returns boolean language sql stable set search_path = public as $$
  select public.precos_raiz_casa(p_raiz) or exists (select 1 from public.fiscal_empresas where raiz = p_raiz)
$$;

-- categoria do Cicchetti Management (linhas sem NCM)
create or replace function public.precos_cicchetti_classe(p_cat text, out grupo text, out categoria text)
language sql immutable as $$
  select case p_cat
      when 'Comida' then 'Comida (sem NCM)' when 'Comida de funcionários' then 'Comida (sem NCM)'
      when 'Bebida' then 'Bebida (sem NCM)' when 'Limpeza' then 'Limpeza e higiene'
      when 'Descartáveis' then 'Descartáveis e embalagens' when 'Escritório' then 'Escritório e gráfica'
      when 'Manutenção' then 'Manutenção e obras' when 'Upgrade' then 'Equipamentos' when 'Servico' then 'Serviços'
      else 'Outros' end,
    case p_cat
      when 'Comida' then 'Comida' when 'Comida de funcionários' then 'Comida' when 'Bebida' then 'Bebida'
      when 'Limpeza' then 'Limpeza' when 'Descartáveis' then 'Descartáveis' when 'Escritório' then 'Escritório'
      when 'Manutenção' then 'Equipamentos e manutenção' when 'Upgrade' then 'Equipamentos e manutenção'
      when 'Servico' then 'Serviços' else 'Outros' end
$$;

-- ---------------------------------------------------------------------
-- Produtos: liga descrição nova a um produto; nome/categoria/família; insumos; arrumação à mão
-- ---------------------------------------------------------------------
create or replace function public.indice_produtos_resolver() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  drop table if exists _ind_novos;
  create temp table _ind_novos as
    select c.descricao_norm d,
           mode() within group (order by left(coalesce(c.ncm, ''), 4)) n4
    from public.indice_compras c
    where c.produto_id is null and c.descricao_norm is not null
      and not exists (select 1 from public.indice_produto_nomes pn where pn.descricao_norm = c.descricao_norm)
    group by 1;
  alter table _ind_novos add column chave text;
  update _ind_novos set chave = public.precos_nome_base(d) || '|' || coalesce(n4, '') where true;  -- chamadas da API exigem where (safeupdate)

  insert into public.indice_produtos (chave, nome)
  select distinct on (n.chave) n.chave, n.d from _ind_novos n
  where not exists (select 1 from public.indice_produto_nomes pn where pn.chave_auto = n.chave and pn.origem <> 'auto')
  order by n.chave, n.d
  on conflict (chave) do nothing;

  insert into public.indice_produto_nomes (descricao_norm, produto_id, origem, chave_auto)
  select n.d,
         coalesce((select pn.produto_id from public.indice_produto_nomes pn
                   where pn.chave_auto = n.chave and pn.origem <> 'auto' order by pn.origem limit 1), p.id),
         'auto', n.chave
  from _ind_novos n left join public.indice_produtos p on p.chave = n.chave
  on conflict (descricao_norm) do nothing;
  drop table if exists _ind_novos;

  update public.indice_compras c set produto_id = pn.produto_id
  from public.indice_produto_nomes pn
  where c.produto_id is null and pn.descricao_norm = c.descricao_norm;
  get diagnostics v = row_count;
  return v;
end $$;

create or replace function public.indice_produtos_info(p_ids bigint[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  update public.indice_produtos p set
    nome = case when p.nome_manual or p.insumo_id is not null then p.nome else coalesce(s.nome, p.nome) end,
    grupo = s.grupo, categoria = s.categoria, unidade_base = s.ub,
    familia = public.precos_familia(s.norm, s.ncm),
    atualizado_em = now()
  from (
    select c.produto_id,
      (array_agg(c.descricao order by c.gasto desc))[1] nome,
      (array_agg(c.descricao_norm order by c.gasto desc))[1] norm,
      coalesce(mode() within group (order by c.grupo) filter (where c.fonte <> 'cicchetti'), mode() within group (order by c.grupo)) grupo,
      coalesce(mode() within group (order by c.categoria) filter (where c.fonte <> 'cicchetti'), mode() within group (order by c.categoria)) categoria,
      mode() within group (order by c.unidade_base) ub,
      mode() within group (order by c.ncm) filter (where c.ncm is not null) ncm
    from public.indice_compras c
    where c.produto_id is not null and (p_ids is null or c.produto_id = any(p_ids))
    group by c.produto_id
  ) s
  where p.id = s.produto_id;
  get diagnostics v = row_count;
  update public.indice_produtos p set nome = i.nome from public.insumos i
  where p.insumo_id = i.id and not p.nome_manual and p.nome is distinct from i.nome and (p_ids is null or p.id = any(p_ids));
  return v;
end $$;

-- nomes de nota já confirmados num insumo (insumos_apelidos, origem nota): o produto vira o do insumo
create or replace function public.indice_insumos_ligar() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.indice_produtos (chave, nome, insumo_id)
  select distinct 'insumo:' || i.id, i.nome, i.id
  from public.insumos_apelidos a join public.insumos i on i.id = a.insumo_id
  where a.origem = 'nota' and a.confirmado
  on conflict (chave) do nothing;

  with alvo as (
    select distinct on (pn.chave_auto) pn.chave_auto, p.id produto_id
    from public.insumos_apelidos a
    join public.indice_produto_nomes pn on pn.descricao_norm = public.precos_normalizar(a.apelido)
    join public.indice_produtos p on p.chave = 'insumo:' || a.insumo_id
    where a.origem = 'nota' and a.confirmado
    order by pn.chave_auto, a.semelhanca desc nulls last
  )
  update public.indice_produto_nomes pn set produto_id = alvo.produto_id, origem = 'insumo', atualizado_em = now()
  from alvo
  where pn.chave_auto = alvo.chave_auto and pn.origem = 'auto' and pn.produto_id <> alvo.produto_id;
  get diagnostics v = row_count;
  return v;
end $$;

-- mudança de produto num nome passa para as compras
create or replace function public.indice_nome_mudou() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.indice_compras set produto_id = new.produto_id
  where descricao_norm = new.descricao_norm and produto_id is distinct from new.produto_id;
  return null;
end $$;
drop trigger if exists indice_nome_mudou on public.indice_produto_nomes;
create trigger indice_nome_mudou after update of produto_id on public.indice_produto_nomes
  for each row execute function public.indice_nome_mudou();

-- quem pode arrumar os produtos: sócios e o setor de compras
create or replace function public.indice_pode_editar(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.notas_pode_ver(p_user) or coalesce(public.operacao_papel(p_user), '') = 'compras'
$$;

-- junta: todos os nomes do produto p_de passam para p_para (origem manual, o automático não desfaz)
create or replace function public.indice_produto_juntar(p_de bigint, p_para bigint) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not public.indice_pode_editar(auth.uid()) then raise exception 'Sem acesso para arrumar produtos' using errcode = '42501'; end if;
  if p_de = p_para then return 0; end if;
  if not exists (select 1 from public.indice_produtos where id = p_para) then raise exception 'Produto de destino não existe'; end if;
  insert into public.indice_produtos_historico (acao, descricao_norm, produto_de, produto_para, por)
  select 'juntar', descricao_norm, p_de, p_para, auth.uid() from public.indice_produto_nomes where produto_id = p_de;
  update public.indice_produto_nomes set produto_id = p_para, origem = 'manual', atualizado_em = now(), atualizado_por = auth.uid()
  where produto_id = p_de;
  get diagnostics v = row_count;
  perform public.indice_produtos_info(array[p_de, p_para]);
  perform public.indice_curva(array[p_para]);
  return v;
end $$;

-- separa: uma descrição sai do produto e vira um produto próprio (ou vai para p_para)
create or replace function public.indice_produto_separar(p_descricao_norm text, p_para bigint default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_de bigint; v_novo bigint;
begin
  if not public.indice_pode_editar(auth.uid()) then raise exception 'Sem acesso para arrumar produtos' using errcode = '42501'; end if;
  select produto_id into v_de from public.indice_produto_nomes where descricao_norm = p_descricao_norm;
  if v_de is null then raise exception 'Descrição não encontrada'; end if;
  v_novo := p_para;
  if v_novo is null then
    insert into public.indice_produtos (chave, nome) values ('manual:' || md5(p_descricao_norm || now()::text), p_descricao_norm)
    returning id into v_novo;
  end if;
  insert into public.indice_produtos_historico (acao, descricao_norm, produto_de, produto_para, por)
  values ('separar', p_descricao_norm, v_de, v_novo, auth.uid());
  update public.indice_produto_nomes set produto_id = v_novo, origem = 'manual', atualizado_em = now(), atualizado_por = auth.uid()
  where descricao_norm = p_descricao_norm;
  perform public.indice_produtos_info(array[v_de, v_novo]);
  perform public.indice_curva(array[v_de, v_novo]);
  return v_novo;
end $$;

-- renomeia o produto (o nome automático é a descrição mais comprada)
create or replace function public.indice_produto_renomear(p_id bigint, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.indice_pode_editar(auth.uid()) then raise exception 'Sem acesso para arrumar produtos' using errcode = '42501'; end if;
  insert into public.indice_produtos_historico (acao, produto_de, antes, depois, por)
  select 'renomear', id, nome, trim(p_nome), auth.uid() from public.indice_produtos where id = p_id;
  update public.indice_produtos set nome = trim(p_nome), nome_manual = true, atualizado_em = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Marcas: duplicada (Cicchetti Management × nota) e fora da curva
-- ---------------------------------------------------------------------
create or replace function public.indice_cicchetti_dedup(p_datas date[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  update public.indice_compras c set duplicada = d.dup, atualizado_em = now()
  from (
    select c2.id, exists (
      select 1 from public.indice_compras s
      where s.casa = c2.casa and s.data = c2.data and s.fonte <> 'cicchetti'
        and round(s.preco, 2) = round(c2.preco, 2) and round(s.quantidade, 3) = round(c2.quantidade, 3)) dup
    from public.indice_compras c2
    where c2.fonte = 'cicchetti' and c2.casa = 'Cicchetti Pipa' and (p_datas is null or c2.data = any(p_datas))
  ) d
  where c.id = d.id and c.duplicada is distinct from d.dup;
  get diagnostics v = row_count;
  return v;
end $$;

-- preço por kg/L/un 5× acima ou abaixo da mediana do produto (com ao menos 4 compras). Ex.: produtor que lança
-- "1 KG de cebola R$ 200" (o total da compra numa linha só): o gasto conta, o preço não entra nas comparações
create or replace function public.indice_curva(p_ids bigint[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  update public.indice_compras c set fora_da_curva = x.fora, atualizado_em = now()
  from (
    select c2.id, coalesce(m.med > 0 and (c2.preco_base / m.med > 5 or c2.preco_base / m.med < 0.2), false) fora
    from public.indice_compras c2
    left join (
      select produto_id, unidade_base, percentile_cont(0.5) within group (order by preco_base) med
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

-- ---------------------------------------------------------------------
-- Carga das notas (sefaz, uvt, atf, avulsa)
-- ---------------------------------------------------------------------
create or replace function public.indice_compras_atualizar(p_chaves text[]) returns int
language plpgsql security definer set search_path = public as $$
declare v int; v_prod bigint[]; v_datas date[];
begin
  if p_chaves is null or cardinality(p_chaves) = 0 then return 0; end if;

  insert into public.indice_compras as c (fonte, ref, item, data, empresa_cnpj, casa, fornecedor_doc, fornecedor_raiz,
    fornecedor_nome, fornecedor_grupo, descricao, descricao_norm, ncm, cfop, grupo, categoria, tipo, unidade, quantidade,
    preco, gasto, unidade_base, fator, conv, ativo, atualizado_em)
  select
    case when n.origem = 'uvt' and coalesce(n.resumo->>'fonte', n.resumo->>'itens_fonte', '') ilike '%ATF%' then 'atf' else n.origem end,
    n.chave, i.n_item, (n.emissao at time zone 'America/Fortaleza')::date, n.empresa_cnpj, coalesce(ca.casa, n.empresa_cnpj),
    n.emitente_cnpj, r.raiz, upper(trim(n.emitente_nome)), public.precos_raiz_grupo(r.raiz),
    i.descricao, public.precos_normalizar(i.descricao), nullif(regexp_replace(coalesce(i.ncm, ''), '\D', '', 'g'), ''), i.cfop,
    k.grupo, k.categoria, public.precos_tipo(i.cfop, public.precos_raiz_casa(r.raiz)),
    upper(trim(coalesce(i.unidade, ''))), coalesce(i.quantidade, 0), coalesce(p.preco, 0), coalesce(i.quantidade, 0) * coalesce(p.preco, 0),
    u.unidade_base, u.fator, u.conv,
    n.situacao is distinct from 'cancelada' and coalesce(i.quantidade, 0) > 0 and coalesce(p.preco, 0) > 0, now()
  from public.notas n
  join public.notas_itens i on i.chave = n.chave
  left join public.indice_casas ca on ca.codigo = n.empresa_cnpj
  cross join lateral (select case when length(coalesce(n.emitente_cnpj, '')) = 14 then left(n.emitente_cnpj, 8) else n.emitente_cnpj end raiz) r
  cross join lateral (select coalesce(i.preco_efetivo,
                        (coalesce(i.valor_total, 0) - coalesce(i.desconto, 0) + coalesce(i.frete, 0)) / nullif(i.quantidade, 0)) preco) p
  cross join lateral public.precos_classe_ncm(i.ncm) k
  cross join lateral public.precos_unidade(i.descricao, i.unidade) u
  where n.chave = any(p_chaves) and n.emissao is not null
  on conflict (ref, item) do update set
    fonte = excluded.fonte, data = excluded.data, empresa_cnpj = excluded.empresa_cnpj, casa = excluded.casa,
    fornecedor_doc = excluded.fornecedor_doc, fornecedor_raiz = excluded.fornecedor_raiz, fornecedor_nome = excluded.fornecedor_nome,
    fornecedor_grupo = excluded.fornecedor_grupo, descricao = excluded.descricao, descricao_norm = excluded.descricao_norm,
    produto_id = case when c.descricao_norm is not distinct from excluded.descricao_norm then c.produto_id end,
    ncm = excluded.ncm, cfop = excluded.cfop, grupo = excluded.grupo, categoria = excluded.categoria, tipo = excluded.tipo,
    unidade = excluded.unidade, quantidade = excluded.quantidade, preco = excluded.preco, gasto = excluded.gasto,
    unidade_base = excluded.unidade_base, fator = excluded.fator, conv = excluded.conv, ativo = excluded.ativo, atualizado_em = now()
  where (c.fonte, c.data, c.empresa_cnpj, c.casa, c.fornecedor_doc, c.fornecedor_nome, c.fornecedor_grupo, c.descricao, c.ncm, c.cfop,
         c.grupo, c.categoria, c.tipo, c.unidade, c.quantidade, c.preco, c.unidade_base, c.fator, c.conv, c.ativo)
    is distinct from
        (excluded.fonte, excluded.data, excluded.empresa_cnpj, excluded.casa, excluded.fornecedor_doc, excluded.fornecedor_nome,
         excluded.fornecedor_grupo, excluded.descricao, excluded.ncm, excluded.cfop, excluded.grupo, excluded.categoria, excluded.tipo,
         excluded.unidade, excluded.quantidade, excluded.preco, excluded.unidade_base, excluded.fator, excluded.conv, excluded.ativo);
  get diagnostics v = row_count;
  if v = 0 then return 0; end if;

  -- a venda da produção que a casa compradora já tem como nota recebida deixa de contar duas vezes
  update public.indice_compras set ativo = false, atualizado_em = now()
  where fonte = 'emitida' and ativo
    and ref in (select 'emi:' || e.id from public.nfe_emitidas e where e.chave = any(p_chaves));

  perform public.indice_produtos_resolver();
  select array_agg(distinct produto_id), array_agg(distinct data) filter (where casa = 'Cicchetti Pipa')
    into v_prod, v_datas
  from public.indice_compras where ref = any(p_chaves);
  perform public.indice_produtos_info(v_prod);
  if v_datas is not null then perform public.indice_cicchetti_dedup(v_datas); end if;
  perform public.indice_curva(v_prod);
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Carga do Cicchetti Management (histórico parado em 31/10/2026) e das NF-e emitidas pela produção às casas
-- ---------------------------------------------------------------------
create or replace function public.indice_cicchetti_carregar() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.indice_compras as c (fonte, ref, item, data, empresa_cnpj, casa, fornecedor_doc, fornecedor_raiz,
    fornecedor_nome, fornecedor_grupo, descricao, descricao_norm, ncm, cfop, grupo, categoria, tipo, unidade, quantidade,
    preco, gasto, unidade_base, fator, conv, ativo, atualizado_em)
  with forn as (
    select upper(trim(emitente_nome)) nome, mode() within group (order by left(emitente_cnpj, 8)) raiz
    from public.notas where emitente_cnpj is not null group by 1
  ), h as (
    select h.*, 'cic:' || coalesce(h.nota_id::text, md5(coalesce(h.fornecedor, '') || coalesce(h.nota_numero, '') || h.data_emissao::text)) ref,
      row_number() over (partition by coalesce(h.nota_id::text, md5(coalesce(h.fornecedor, '') || coalesce(h.nota_numero, '') || h.data_emissao::text))
                         order by h.produto, h.descricao, h.quantidade, h.valor_total) item
    from public.precos_historico h
  )
  select 'cicchetti', h.ref, h.item, h.data_emissao, null, coalesce(ca.casa, h.unidade), null, f.raiz,
    upper(trim(h.fornecedor)), coalesce(public.precos_raiz_grupo(f.raiz), false),
    coalesce(nullif(h.descricao, ''), h.produto), public.precos_normalizar(coalesce(nullif(h.descricao, ''), h.produto)), null, null,
    k.grupo, k.categoria,
    case h.categoria when 'Bonificação' then 'bonificacao' when 'Devolução' then 'devolucao' else 'compra' end,
    upper(trim(coalesce(h.unidade_compra, ''))), coalesce(h.quantidade, 0), coalesce(h.preco_efetivo, 0),
    coalesce(h.quantidade, 0) * coalesce(h.preco_efetivo, 0), u.unidade_base, u.fator, u.conv,
    coalesce(h.quantidade, 0) > 0 and coalesce(h.preco_efetivo, 0) > 0, now()
  from h
  left join public.indice_casas ca on ca.codigo = h.unidade
  left join forn f on f.nome = upper(trim(h.fornecedor))
  cross join lateral public.precos_cicchetti_classe(h.categoria) k
  cross join lateral public.precos_unidade(coalesce(nullif(h.descricao, ''), h.produto), h.unidade_compra) u
  where h.data_emissao is not null
  on conflict (ref, item) do nothing;
  get diagnostics v = row_count;
  return v;
end $$;

-- só as vendas da produção às casas do grupo (cliente de fora não é compra nossa); a que a casa já tem como nota recebida
-- (mesma chave em notas) fica guardada sem contar
create or replace function public.indice_emitidas_carregar() returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.indice_compras as c (fonte, ref, item, data, empresa_cnpj, casa, fornecedor_doc, fornecedor_raiz,
    fornecedor_nome, fornecedor_grupo, descricao, descricao_norm, ncm, cfop, grupo, categoria, tipo, unidade, quantidade,
    preco, gasto, unidade_base, fator, conv, ativo, atualizado_em)
  select 'emitida', 'emi:' || e.id, it.seq, (e.emitida_em)::date, e.cliente_cnpj, ca.casa,
    e.emitente_cnpj, left(e.emitente_cnpj, 8), coalesce(ce.casa, 'Cicchetti Pipa') || ' (produção)', true,
    it.nome, public.precos_normalizar(it.nome), nullif(regexp_replace(coalesce(it.ncm, ''), '\D', '', 'g'), ''), it.cfop,
    k.grupo, k.categoria, 'interna', upper(trim(coalesce(it.unidade, ''))), it.quantidade,
    coalesce(it.total / nullif(it.quantidade, 0), it.valor_unitario, 0), coalesce(it.total, it.quantidade * it.valor_unitario, 0),
    u.unidade_base, u.fator, u.conv,
    e.situacao = 'autorizada' and not coalesce(it.removido, false) and it.quantidade > 0
      and not exists (select 1 from public.notas n where n.chave = e.chave), now()
  from public.nfe_emitidas e
  join public.nfe_emitidas_itens it on it.nota_id = e.id
  join public.indice_casas ca on ca.codigo = e.cliente_cnpj
  left join public.indice_casas ce on ce.codigo = e.emitente_cnpj
  cross join lateral public.precos_classe_ncm(it.ncm) k
  cross join lateral public.precos_unidade(it.nome, it.unidade) u
  where e.emitida_em is not null and coalesce(it.quantidade, 0) > 0
  on conflict (ref, item) do update set
    data = excluded.data, casa = excluded.casa, descricao = excluded.descricao, descricao_norm = excluded.descricao_norm,
    produto_id = case when c.descricao_norm is not distinct from excluded.descricao_norm then c.produto_id end,
    ncm = excluded.ncm, cfop = excluded.cfop, grupo = excluded.grupo, categoria = excluded.categoria,
    unidade = excluded.unidade, quantidade = excluded.quantidade, preco = excluded.preco, gasto = excluded.gasto,
    unidade_base = excluded.unidade_base, fator = excluded.fator, conv = excluded.conv, ativo = excluded.ativo, atualizado_em = now()
  where (c.data, c.casa, c.descricao, c.ncm, c.quantidade, c.preco, c.ativo)
    is distinct from (excluded.data, excluded.casa, excluded.descricao, excluded.ncm, excluded.quantidade, excluded.preco, excluded.ativo);
  get diagnostics v = row_count;
  update public.indice_compras c set ativo = false, atualizado_em = now()
  from public.nfe_emitidas e
  where c.fonte = 'emitida' and c.ativo and c.ref = 'emi:' || e.id
    and not exists (select 1 from public.indice_casas ca where ca.codigo = e.cliente_cnpj);
  return v;
end $$;

-- ---------------------------------------------------------------------
-- Gatilhos: um por comando, com todas as notas do lote; erro não derruba a importação (vai para indice_pendentes)
-- ---------------------------------------------------------------------
create or replace function public.indice_compras_lote(p_chaves text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_chaves is null or cardinality(p_chaves) = 0 then return; end if;
  begin
    perform public.indice_compras_atualizar(p_chaves);
  exception when others then
    insert into public.indice_pendentes (ref, erro)
    select k, sqlerrm from unnest(p_chaves) k
    on conflict (ref) do update set erro = excluded.erro;
  end;
end $$;

create or replace function public.indice_gatilho_itens() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.indice_compras_lote(array(select distinct chave from novos));
  return null;
end $$;

create or replace function public.indice_gatilho_notas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.indice_compras_lote(array(
    select n.chave from novos n join velhos o on o.chave = n.chave
    where (n.situacao, n.emitente_cnpj, n.emitente_nome, n.emissao, n.empresa_cnpj, n.origem, n.resumo->>'fonte', n.resumo->>'itens_fonte')
      is distinct from (o.situacao, o.emitente_cnpj, o.emitente_nome, o.emissao, o.empresa_cnpj, o.origem, o.resumo->>'fonte', o.resumo->>'itens_fonte')));
  return null;
end $$;

create or replace function public.indice_gatilho_emitidas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.indice_emitidas_carregar();
    perform public.indice_produtos_resolver();
  exception when others then
    insert into public.indice_pendentes (ref, erro) values ('emitidas', sqlerrm)
    on conflict (ref) do update set erro = excluded.erro;
  end;
  return null;
end $$;

drop trigger if exists indice_itens_novos on public.notas_itens;
create trigger indice_itens_novos after insert on public.notas_itens
  referencing new table as novos for each statement execute function public.indice_gatilho_itens();
drop trigger if exists indice_itens_mudados on public.notas_itens;
create trigger indice_itens_mudados after update on public.notas_itens
  referencing new table as novos for each statement execute function public.indice_gatilho_itens();
drop trigger if exists indice_notas_mudadas on public.notas;
create trigger indice_notas_mudadas after update on public.notas
  referencing old table as velhos new table as novos for each statement execute function public.indice_gatilho_notas();
drop trigger if exists indice_emitidas_itens on public.nfe_emitidas_itens;
create trigger indice_emitidas_itens after insert or update on public.nfe_emitidas_itens
  for each statement execute function public.indice_gatilho_emitidas();
drop trigger if exists indice_emitidas on public.nfe_emitidas;
create trigger indice_emitidas after update on public.nfe_emitidas
  for each statement execute function public.indice_gatilho_emitidas();

-- rotina (pg_cron indice-compras, a cada 10 min): refaz o que falhou e liga o que ficou sem produto
create or replace function public.indice_compras_rotina() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_chaves text[]; v_n int := 0; v_emit boolean; v_ligados int;
begin
  select array_agg(ref) filter (where ref <> 'emitidas'), coalesce(bool_or(ref = 'emitidas'), false) into v_chaves, v_emit
  from (select ref from public.indice_pendentes where tentativas < 20 order by criado_em limit 300) x;
  if v_chaves is not null then
    begin
      v_n := public.indice_compras_atualizar(v_chaves);
      set local brasico.permitir_exclusao = 'sim';
      delete from public.indice_pendentes where ref = any(v_chaves);
    exception when others then
      update public.indice_pendentes set tentativas = tentativas + 1, erro = sqlerrm where ref = any(v_chaves);
    end;
  end if;
  if v_emit then
    begin
      perform public.indice_emitidas_carregar();
      set local brasico.permitir_exclusao = 'sim';
      delete from public.indice_pendentes where ref = 'emitidas';
    exception when others then
      update public.indice_pendentes set tentativas = tentativas + 1, erro = sqlerrm where ref = 'emitidas';
    end;
  end if;
  v_ligados := public.indice_produtos_resolver();
  return jsonb_build_object('refeitas', coalesce(cardinality(v_chaves), 0), 'linhas', v_n, 'ligadas', v_ligados);
end $$;

revoke all on function public.indice_produtos_resolver(), public.indice_produtos_info(bigint[]), public.indice_insumos_ligar(),
  public.indice_cicchetti_dedup(date[]), public.indice_curva(bigint[]), public.indice_compras_atualizar(text[]),
  public.indice_cicchetti_carregar(), public.indice_emitidas_carregar(), public.indice_compras_lote(text[]),
  public.indice_compras_rotina() from public, anon, authenticated;
revoke all on function public.indice_produto_juntar(bigint, bigint), public.indice_produto_separar(text, bigint),
  public.indice_produto_renomear(bigint, text), public.indice_pode_editar(uuid) from public, anon;
grant execute on function public.indice_produto_juntar(bigint, bigint), public.indice_produto_separar(text, bigint),
  public.indice_produto_renomear(bigint, text) to authenticated;

-- rotina a cada 10 min (com tempo máximo próprio, como as outras de pg_cron)
select cron.unschedule('indice-compras') where exists (select 1 from cron.job where jobname = 'indice-compras');
select cron.schedule('indice-compras', '*/10 * * * *', $$set statement_timeout = '120s'; select public.indice_compras_rotina();$$);

-- ---------------------------------------------------------------------
-- Primeira carga (14/12/2026; ~173 mil linhas, 23 mil produtos, 7 mil famílias). Para refazer do zero, rode na ordem:
--   select public.indice_compras_atualizar(array(select chave from public.notas where emissao >= '2026-01-01'));  -- e os anos antes
--   select public.indice_cicchetti_carregar(); select public.indice_emitidas_carregar();
--   select public.indice_produtos_resolver(); select public.indice_insumos_ligar();
--   select public.indice_produtos_info(null); select public.indice_cicchetti_dedup(null); select public.indice_curva(null);
-- ---------------------------------------------------------------------
