-- Gerenciar o link geral (todas as casas) pela página Menus (13/12/2026, pedido do dono: "eu deveria conseguir
-- gerenciar essa parte, onde aparece todos os menus, essa área pública, lá na área de menus").
-- Na página: ver e copiar o link, abrir, desligar/ligar, gerar um novo (derruba o anterior), escolher quais casas
-- entram (e a ordem das abas) e pausar/ativar cada menu (pausado sai do link da casa e do link geral).
-- Quem gerencia o link geral: quem está em `acessos` com Projetos = editar (admins sempre).
-- Pausar/ativar um menu: membro do projeto da casa com Projetos = editar, ou quem gerencia o link geral.
-- Nada se apaga; cada mudança do link geral fica em cardapios_link_geral_historico.

alter table public.cardapios_casas add column if not exists no_link boolean not null default true;

create table if not exists public.cardapios_link_geral_historico (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe jsonb not null default '{}'::jsonb,
  por uuid default auth.uid(),
  em timestamptz not null default now()
);
alter table public.cardapios_link_geral_historico enable row level security;

create or replace function public.cardapios_geral_pode()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (select 1 from public.acessos where user_id = auth.uid())
    and public.acesso_nivel('projetos', auth.uid()) = 'editar';
$$;
revoke execute on function public.cardapios_geral_pode() from public, anon;
grant execute on function public.cardapios_geral_pode() to authenticated;

-- tudo o que a página precisa (null para quem não gerencia)
create or replace function public.cardapios_geral_dados()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.cardapios_geral_pode() then jsonb_build_object(
    'link', (select jsonb_build_object('slug', g.slug, 'nome', g.nome, 'ativo', g.ativo, 'criado_em', g.criado_em)
             from public.cardapios_link_geral g order by g.ativo desc, g.criado_em desc limit 1),
    'casas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'workspace_id', c.workspace_id, 'chave', c.chave, 'nome', c.nome, 'ordem', c.ordem, 'no_link', c.no_link,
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

create or replace function public.cardapios_geral_gerar(p_nome text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_slug text; v_nome text;
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  v_nome := coalesce(nullif(trim(p_nome), ''),
    (select nome from public.cardapios_link_geral order by ativo desc, criado_em desc limit 1), 'Todas as casas');
  update public.cardapios_link_geral set ativo = false where ativo;
  v_slug := 'menus-todas-as-casas-' || substr(md5(gen_random_uuid()::text), 1, 10);
  insert into public.cardapios_link_geral (slug, nome, ativo) values (v_slug, v_nome, true);
  insert into public.cardapios_link_geral_historico (acao, detalhe) values ('gerar', jsonb_build_object('nome', v_nome));
  return v_slug;
end $$;
revoke execute on function public.cardapios_geral_gerar(text) from public, anon;
grant execute on function public.cardapios_geral_gerar(text) to authenticated;

create or replace function public.cardapios_geral_ligar(p_ligado boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  update public.cardapios_link_geral set ativo = p_ligado
  where slug = (select slug from public.cardapios_link_geral order by ativo desc, criado_em desc limit 1);
  insert into public.cardapios_link_geral_historico (acao, detalhe)
  values (case when p_ligado then 'ligar' else 'desligar' end, '{}'::jsonb);
end $$;
revoke execute on function public.cardapios_geral_ligar(boolean) from public, anon;
grant execute on function public.cardapios_geral_ligar(boolean) to authenticated;

-- casa dentro ou fora do link geral
create or replace function public.cardapios_geral_casa(p_ws uuid, p_no_link boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  update public.cardapios_casas set no_link = p_no_link where workspace_id = p_ws;
  insert into public.cardapios_link_geral_historico (acao, detalhe)
  values (case when p_no_link then 'casa_entra' else 'casa_sai' end, jsonb_build_object('workspace_id', p_ws));
end $$;
revoke execute on function public.cardapios_geral_casa(uuid, boolean) from public, anon;
grant execute on function public.cardapios_geral_casa(uuid, boolean) to authenticated;

-- sobe (-1) ou desce (+1) a casa nas abas do link geral
create or replace function public.cardapios_geral_mover(p_ws uuid, p_direcao int)
returns void language plpgsql security definer set search_path = public as $$
declare v_lista uuid[]; v_i int; v_j int; v_tmp uuid;
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  select array_agg(workspace_id order by ordem, nome) into v_lista from public.cardapios_casas;
  v_i := array_position(v_lista, p_ws);
  if v_i is null then return; end if;
  v_j := v_i + sign(p_direcao)::int;
  if v_j < 1 or v_j > array_length(v_lista, 1) then return; end if;
  v_tmp := v_lista[v_i]; v_lista[v_i] := v_lista[v_j]; v_lista[v_j] := v_tmp;
  update public.cardapios_casas c set ordem = x.n
  from unnest(v_lista) with ordinality as x(ws, n) where c.workspace_id = x.ws;
  insert into public.cardapios_link_geral_historico (acao, detalhe)
  values ('ordem', jsonb_build_object('workspace_id', p_ws, 'direcao', p_direcao));
end $$;
revoke execute on function public.cardapios_geral_mover(uuid, int) from public, anon;
grant execute on function public.cardapios_geral_mover(uuid, int) to authenticated;

-- pausar / ativar um menu (o histórico fica em cardapios_impressos_historico, pelo gatilho)
create or replace function public.cardapios_impresso_situacao(p_id uuid, p_situacao text)
returns void language plpgsql security definer set search_path = public as $$
declare v_ws uuid;
begin
  if p_situacao not in ('ativo', 'pausado') then
    raise exception 'Situação inválida.';
  end if;
  select workspace_id into v_ws from public.cardapios_impressos where id = p_id and arquivado_em is null;
  if v_ws is null then raise exception 'Menu não encontrado.'; end if;
  if not ((public.is_member(v_ws) and public.acesso_pode_editar('projetos')) or public.cardapios_geral_pode()) then
    raise exception 'Sem permissão para pausar menus desta casa.' using errcode = '42501';
  end if;
  update public.cardapios_impressos set situacao = p_situacao where id = p_id;
end $$;
revoke execute on function public.cardapios_impresso_situacao(uuid, text) from public, anon;
grant execute on function public.cardapios_impresso_situacao(uuid, text) to authenticated;

-- as três funções do link público passam a respeitar `no_link`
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
        where c.no_link and i.situacao = 'ativo' and i.arquivado_em is null), '[]'::jsonb))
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
    join public.cardapios_casas c on c.no_link
    join public.cardapios_impressos i on i.workspace_id = c.workspace_id
    where g.slug = p_slug and g.ativo and c.chave || '--' || i.codigo = p_codigo and i.situacao = 'ativo' and i.arquivado_em is null
  ) x
  limit 1;
$function$;

create or replace function public.cardapio_arquivo_e_publico(p_nome text)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select exists (
    select 1 from public.cardapios_impressos i
    cross join lateral (select coalesce(i.publico_arquivo, i.arquivo) as arq) a
    where i.situacao = 'ativo' and i.arquivado_em is null
      and (exists (select 1 from public.cardapios_links l where l.workspace_id = i.workspace_id and l.ativo)
        or (exists (select 1 from public.cardapios_link_geral g where g.ativo)
            and exists (select 1 from public.cardapios_casas c where c.workspace_id = i.workspace_id and c.no_link)))
      and p_nome in (
        i.workspace_id || '/' || a.arq || '.pdf',
        i.workspace_id || '/' || coalesce(nullif(regexp_replace(a.arq, '/?[^/]+$', ''), '') || '/', '') || 'capas/' || regexp_replace(a.arq, '^.*/', '') || '.jpg'));
$function$;
