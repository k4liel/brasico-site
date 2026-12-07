-- Link público com os menus de TODAS as casas (07/12/2026, pedido do dono: "um link público de todos os menus
-- para mandar pro responsável do marketing ... um lugar para ver todos os menus juntos", sem login).
-- Mesmo endereço das casas (/menus/<slug>) e mesmas regras: só os PDFs ativos, a versão pública
-- (publico_arquivo) quando existe, e o arquivo sempre o atual.
--   cardapios_casas      = as casas que entram no link geral, com o nome mostrado, a ordem e uma chave curta
--   cardapios_link_geral = o(s) link(s) geral(is); `ativo = false` derruba
-- No link geral o código de cada cardápio é "<chave da casa>--<código>" (os códigos só são únicos por casa).
-- A lista de casas é explícita: vale mesmo com o projeto da casa na Lixeira (os projetos "Sempre Vivo · Menus" e
-- "Filha da Lua · Menus" foram para a Lixeira em 28/11/2026, mas os menus deles seguem ativos na página Menus).
-- Casa nova: uma linha em cardapios_casas. O endereço do link fica só no banco (não vai para o GitHub).

create table if not exists public.cardapios_casas (
  workspace_id uuid primary key references public.workspaces(id),
  chave text not null unique check (chave ~ '^[a-z0-9]{1,12}$'),
  nome text not null,
  ordem int not null default 0
);
alter table public.cardapios_casas enable row level security;

create table if not exists public.cardapios_link_geral (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{11,79}$'),
  nome text not null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.cardapios_link_geral enable row level security;

drop trigger if exists acesso_guarda on public.cardapios_casas;
create trigger acesso_guarda before insert or delete or update on public.cardapios_casas
  for each row execute function public.acesso_guarda('projetos');
drop trigger if exists acesso_guarda on public.cardapios_link_geral;
create trigger acesso_guarda before insert or delete or update on public.cardapios_link_geral
  for each row execute function public.acesso_guarda('projetos');
drop trigger if exists cardapios_link_geral_sem_apagar on public.cardapios_link_geral;
create trigger cardapios_link_geral_sem_apagar before delete on public.cardapios_link_geral
  for each row execute function public.cardapios_sem_apagar();

insert into public.cardapios_casas (workspace_id, chave, nome, ordem) values
  ('8836722a-c390-4ad0-9ede-fd39e5b59d6a', 'pipa', 'Cicchetti Pipa', 1),
  ('b648cc8b-8f21-4d52-84ab-3c664e7cae04', 'pn', 'Cicchetti Ponta Negra', 2),
  ('a8733766-e638-41a2-924e-3a425852704f', 'sv', 'Sempre Vivo', 3),
  ('daf62794-a1e8-4683-a305-13ef4b4aeac7', 'fl', 'Filha da Lua', 4),
  ('bf73672e-2b1e-46d3-a060-2d46dece3de0', 'jp', 'Cicchetti João Pessoa', 5)
on conflict (workspace_id) do update set chave = excluded.chave, nome = excluded.nome, ordem = excluded.ordem;

-- o link de uma casa (como antes) ou, se o endereço for do link geral, todas as casas (cada menu com `casa`)
create or replace function public.cardapios_publicos(p_slug text)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(
    (select jsonb_build_object(
      'nome', l.nome,
      'menus', coalesce((
        select jsonb_agg(jsonb_build_object(
          'codigo', i.codigo, 'titulo', i.titulo,
          'descricao', coalesce(i.publico_descricao, i.descricao),
          'formato', coalesce(i.publico_formato, i.formato),
          'paginas', coalesce(i.publico_paginas, i.paginas),
          'atualizado_em', i.atualizado_em) order by i.ordem, i.titulo)
        from public.cardapios_impressos i
        where i.workspace_id = l.workspace_id and i.situacao = 'ativo' and i.arquivado_em is null), '[]'::jsonb))
     from public.cardapios_links l
     join public.workspaces w on w.id = l.workspace_id and w.removido_em is null
     where l.slug = p_slug and l.ativo),
    (select jsonb_build_object(
      'nome', g.nome,
      'geral', true,
      'menus', coalesce((
        select jsonb_agg(jsonb_build_object(
          'codigo', c.chave || '--' || i.codigo, 'titulo', i.titulo, 'casa', c.nome,
          'descricao', coalesce(i.publico_descricao, i.descricao),
          'formato', coalesce(i.publico_formato, i.formato),
          'paginas', coalesce(i.publico_paginas, i.paginas),
          'atualizado_em', i.atualizado_em) order by c.ordem, i.ordem, i.titulo)
        from public.cardapios_casas c
        join public.cardapios_impressos i on i.workspace_id = c.workspace_id
        where i.situacao = 'ativo' and i.arquivado_em is null), '[]'::jsonb))
     from public.cardapios_link_geral g
     where g.slug = p_slug and g.ativo));
$function$;

create or replace function public.cardapio_publico_arquivo(p_slug text, p_codigo text, p_capa boolean default false)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
    'caminho', case when p_capa
      then x.ws || '/' || coalesce(nullif(regexp_replace(x.arq, '/?[^/]+$', ''), '') || '/', '') || 'capas/' || regexp_replace(x.arq, '^.*/', '') || '.jpg'
      else x.ws || '/' || x.arq || '.pdf' end,
    'nome', x.nome,
    'atualizado_em', x.atualizado_em)
  from (
    select i.workspace_id ws, coalesce(i.publico_arquivo, i.arquivo) arq, l.nome || ' - ' || i.titulo nome, i.atualizado_em
    from public.cardapios_links l
    join public.workspaces w on w.id = l.workspace_id and w.removido_em is null
    join public.cardapios_impressos i on i.workspace_id = l.workspace_id
    where l.slug = p_slug and l.ativo and i.codigo = p_codigo and i.situacao = 'ativo' and i.arquivado_em is null
    union all
    select i.workspace_id, coalesce(i.publico_arquivo, i.arquivo), c.nome || ' - ' || i.titulo, i.atualizado_em
    from public.cardapios_link_geral g
    join public.cardapios_casas c on true
    join public.cardapios_impressos i on i.workspace_id = c.workspace_id
    where g.slug = p_slug and g.ativo and c.chave || '--' || i.codigo = p_codigo and i.situacao = 'ativo' and i.arquivado_em is null
  ) x
  limit 1;
$function$;

-- política de storage "link publico le cardapios": também os PDFs/capas das casas do link geral ligado
create or replace function public.cardapio_arquivo_e_publico(p_nome text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists (
    select 1 from public.cardapios_impressos i
    cross join lateral (select coalesce(i.publico_arquivo, i.arquivo) as arq) a
    where i.situacao = 'ativo' and i.arquivado_em is null
      and (exists (select 1 from public.cardapios_links l where l.workspace_id = i.workspace_id and l.ativo)
        or (exists (select 1 from public.cardapios_link_geral g where g.ativo)
            and exists (select 1 from public.cardapios_casas c where c.workspace_id = i.workspace_id)))
      and p_nome in (
        i.workspace_id || '/' || a.arq || '.pdf',
        i.workspace_id || '/' || coalesce(nullif(regexp_replace(a.arq, '/?[^/]+$', ''), '') || '/', '') || 'capas/' || regexp_replace(a.arq, '^.*/', '') || '.jpg'));
$function$;

-- o link em si (o endereço não fica no GitHub):
-- insert into public.cardapios_link_geral (slug, nome) values ('menus-todas-as-casas-<10 letras aleatórias>', 'Todas as casas');
