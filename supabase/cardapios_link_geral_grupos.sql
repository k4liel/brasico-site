-- Link geral agrupado em Restaurantes Cicchetti e Hotéis (13/12/2026, pedido do dono: "restaurantes Cicchetti:
-- Pipa, João Pessoa e Ponta Negra; do outro lado, hotéis: Sempre Vivo e Filha da Lua ... só no título, porque tá
-- tudo solto"). `cardapios_casas.grupo` = o título do grupo na barra de abas da página pública
-- (menus.brasico.com.br); casa sem grupo fica solta. A ordem segue `ordem`.

alter table public.cardapios_casas add column if not exists grupo text;

update public.cardapios_casas set grupo = 'Restaurantes Cicchetti', ordem = 1 where chave = 'pipa';
update public.cardapios_casas set grupo = 'Restaurantes Cicchetti', ordem = 2 where chave = 'jp';
update public.cardapios_casas set grupo = 'Restaurantes Cicchetti', ordem = 3 where chave = 'pn';
update public.cardapios_casas set grupo = 'Hotéis', ordem = 4 where chave = 'sv';
update public.cardapios_casas set grupo = 'Hotéis', ordem = 5 where chave = 'fl';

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
          'codigo', c.chave || '--' || i.codigo, 'titulo', i.titulo, 'casa', c.nome, 'grupo', c.grupo,
          'descricao', coalesce(i.publico_descricao, i.descricao),
          'formato', coalesce(i.publico_formato, i.formato),
          'paginas', coalesce(i.publico_paginas, i.paginas),
          'atualizado_em', i.atualizado_em) order by c.ordem, i.ordem, i.titulo)
        from public.cardapios_casas c
        join public.cardapios_impressos i on i.workspace_id = c.workspace_id
        where c.no_link and i.situacao = 'ativo' and i.arquivado_em is null), '[]'::jsonb))
     from public.cardapios_link_geral g
     where g.slug = p_slug and g.ativo));
$function$;

