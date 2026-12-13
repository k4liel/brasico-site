-- Instagram de cada casa no link com todas as casas (13/12/2026, pedido do dono: "coloque o link para acessar o
-- Instagram de cada uma dessas unidades ... caso só queira conhecer o local"). `cardapios_casas.instagram` = o
-- nome do perfil, sem @ e sem endereço; vazio = a página pública não mostra o botão. Editável na página Menus
-- (painel "O que aparece no link"), por quem gerencia o link geral (`cardapios_geral_pode`).
-- Perfis conferidos no Instagram em 13/12/2026; o do Ponta Negra foi passado pelo dono (cicchettinatal era o do Midway).

alter table public.cardapios_casas add column if not exists instagram text
  check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$');

update public.cardapios_casas set instagram = 'cicchettipipa' where chave = 'pipa';
update public.cardapios_casas set instagram = 'cicchetti.joaopessoa' where chave = 'jp';
update public.cardapios_casas set instagram = 'semprevivo_pipa' where chave = 'sv';
update public.cardapios_casas set instagram = 'filhadalua_pipa' where chave = 'fl';
update public.cardapios_casas set instagram = 'cicchetti.pontanegra' where chave = 'pn';  -- passado pelo dono no mesmo dia

create or replace function public.cardapios_geral_dados()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.cardapios_geral_pode() then jsonb_build_object(
    'link', (select jsonb_build_object('slug', g.slug, 'nome', g.nome, 'ativo', g.ativo, 'criado_em', g.criado_em)
             from public.cardapios_link_geral g order by g.ativo desc, g.criado_em desc limit 1),
    'casas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspace_id', c.workspace_id, 'chave', c.chave, 'nome', c.nome, 'ordem', c.ordem, 'no_link', c.no_link, 'instagram', c.instagram,
        'menus', coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'codigo', i.codigo, 'titulo', i.titulo, 'situacao', i.situacao)
                           order by i.ordem, i.titulo)
          from public.cardapios_impressos i
          where i.workspace_id = c.workspace_id and i.arquivado_em is null), '[]'::jsonb))
        order by c.ordem, c.nome)
      from public.cardapios_casas c), '[]'::jsonb))
  end;
$$;
revoke execute on function public.cardapios_geral_dados() from public, anon;
grant execute on function public.cardapios_geral_dados() to authenticated;

create or replace function public.cardapios_geral_instagram(p_ws uuid, p_instagram text)
returns void language plpgsql security definer set search_path = public as $$
declare v text := nullif(regexp_replace(lower(trim(coalesce(p_instagram, ''))),
  '^(https?://)?(www\.)?(instagram\.com/)?@?([^/?#]*).*$', '\4'), '');
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  if v is not null and v !~ '^[a-z0-9._]{1,30}$' then
    raise exception 'Instagram inválido: use só o nome do perfil (ex.: cicchettipipa).' using errcode = '22023';
  end if;
  update public.cardapios_casas set instagram = v where workspace_id = p_ws;
  insert into public.cardapios_link_geral_historico (acao, detalhe)
  values ('instagram', jsonb_build_object('workspace_id', p_ws, 'instagram', v));
end $$;
revoke execute on function public.cardapios_geral_instagram(uuid, text) from public, anon;
grant execute on function public.cardapios_geral_instagram(uuid, text) to authenticated;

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
          'codigo', c.chave || '--' || i.codigo, 'titulo', i.titulo, 'casa', c.nome, 'grupo', c.grupo, 'instagram', c.instagram,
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

