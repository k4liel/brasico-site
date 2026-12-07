-- Versão do cardápio só para o link público (07/12/2026, pedido do dono: o "Feito na hora" do Ponta Negra
-- tem 4 menus por folha, que é o modelo de impressão; o link público vai para os clientes e deve mostrar
-- um menu só). Quando `publico_arquivo` está preenchido, o link público (/menus/<slug>) entrega esse
-- arquivo e mostra formato, páginas e descrição "publico_*"; a página interna (/cardapios) continua com
-- `arquivo` (o de impressão). Sem `publico_arquivo`, os dois mostram o mesmo PDF.

alter table public.cardapios_impressos
  add column if not exists publico_arquivo text,
  add column if not exists publico_formato text,
  add column if not exists publico_paginas int,
  add column if not exists publico_descricao text;

create or replace function public.cardapios_publicos(p_slug text)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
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
  where l.slug = p_slug and l.ativo;
$function$;

create or replace function public.cardapio_publico_arquivo(p_slug text, p_codigo text, p_capa boolean default false)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
    'caminho', case when p_capa
      then i.workspace_id || '/' || coalesce(nullif(regexp_replace(a.arq, '/?[^/]+$', ''), '') || '/', '') || 'capas/' || regexp_replace(a.arq, '^.*/', '') || '.jpg'
      else i.workspace_id || '/' || a.arq || '.pdf' end,
    'nome', l.nome || ' - ' || i.titulo,
    'atualizado_em', i.atualizado_em)
  from public.cardapios_links l
  join public.workspaces w on w.id = l.workspace_id and w.removido_em is null
  join public.cardapios_impressos i on i.workspace_id = l.workspace_id
  cross join lateral (select coalesce(i.publico_arquivo, i.arquivo) as arq) a
  where l.slug = p_slug and l.ativo and i.codigo = p_codigo and i.situacao = 'ativo' and i.arquivado_em is null;
$function$;

create or replace function public.cardapio_arquivo_e_publico(p_nome text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists (
    select 1 from public.cardapios_impressos i
    join public.cardapios_links l on l.workspace_id = i.workspace_id and l.ativo
    cross join lateral (select coalesce(i.publico_arquivo, i.arquivo) as arq) a
    where i.situacao = 'ativo' and i.arquivado_em is null
      and p_nome in (
        i.workspace_id || '/' || a.arq || '.pdf',
        i.workspace_id || '/' || coalesce(nullif(regexp_replace(a.arq, '/?[^/]+$', ''), '') || '/', '') || 'capas/' || regexp_replace(a.arq, '^.*/', '') || '.jpg'));
$function$;
