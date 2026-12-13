-- Nome dos códigos de receita dos pagamentos (09/12/2026). O serviço de pagamentos da Receita (PAGTOWEB 71) devolve só o
-- código (1124, 4444...); o nome vem da consulta de apoio do Sicalc (SICALC/CONSULTAAPOIORECEITAS52, grátis), guardado em
-- receita_codigos. O gatilho preenche descricao_receita de todo pagamento que chega sem nome.
create table if not exists public.receita_codigos (
  codigo text primary key,
  descricao text not null,
  fonte text not null default 'sicalc',
  atualizado_em timestamptz not null default now()
);
alter table public.receita_codigos enable row level security;
drop policy if exists "ver codigos de receita" on public.receita_codigos;
create policy "ver codigos de receita" on public.receita_codigos for select to authenticated using (public.receita_pode_ver(auth.uid()));

create or replace function public.receita_pagamentos_nome()
returns trigger language plpgsql set search_path = '' as $$
begin
  if coalesce(new.descricao_receita, '') = '' then
    -- select into sem linha deixava nulo e a coluna é not null: os pagamentos de código sem nome não gravavam (13/12/2026)
    new.descricao_receita := coalesce((select c.descricao from public.receita_codigos c
     where c.codigo = ltrim(new.codigo_receita, '0') or c.codigo = new.codigo_receita limit 1), new.descricao_receita, '');
  end if;
  return new;
end $$;
drop trigger if exists receita_pagamentos_nome on public.receita_pagamentos;
create trigger receita_pagamentos_nome before insert or update on public.receita_pagamentos
  for each row execute function public.receita_pagamentos_nome();

-- Quando chega o nome de um código, completa os pagamentos já guardados
create or replace function public.receita_codigos_aplicar()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.receita_pagamentos set descricao_receita = new.descricao
   where coalesce(descricao_receita, '') = '' and (ltrim(codigo_receita, '0') = new.codigo or codigo_receita = new.codigo);
  return new;
end $$;
drop trigger if exists receita_codigos_aplicar on public.receita_codigos;
create trigger receita_codigos_aplicar after insert or update on public.receita_codigos
  for each row execute function public.receita_codigos_aplicar();

-- O Sicalc (SICALC/CONSULTAAPOIORECEITAS52, grátis, versão 2.9, dados {codigoReceita}) só conhece códigos de imposto comum
-- (1410 DCTFWeb, 5952, 473, 4406, 422...). Os códigos de parcelamento e de DAS que aparecem nos pagamentos (1124, 4444,
-- 3333, 1734, 6092, 289) voltam vazios: ficam só com o código até alguém confirmar o nome.
update public.receita_servicos set situacao = 'em_uso', rotina = 'Sob pedido: dá nome aos códigos dos pagamentos (só os de imposto comum)', conferido = true
 where id_sistema = 'SICALC' and id_servico = 'CONSULTAAPOIORECEITAS52';
