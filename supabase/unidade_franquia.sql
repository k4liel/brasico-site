-- A área da unidade completa para a franquia (21/12/2026, pedido do dono: "finalizar tudo que precisa dessa área do franqueado").
-- 1) quem é a pessoa na casa · 2) as partes da Camila pela mesma porta · 3) utensílios com foto · 4) arquivos · 5) quem entra (só administrador).
-- A Escala fica em unidade_escala.sql. Pode rodar de novo.
-- Papéis: franqueado e gerente fazem tudo o que é da casa; funcionario só o que `cmv_quem_conta` libera (contagem, perdas, utensílios).

-- 1) QUEM É A PESSOA NESTA CASA
create or replace function public.unidade_quem_sou(p_unidade text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  return jsonb_build_object('papel', public.unidade_papel_de(public.acesso_usuario(), p_unidade),
    'conta', (select coalesce(jsonb_agg(q.area order by q.area), '[]') from public.cmv_quem_conta q where q.unidade_id = p_unidade and q.user_id = public.acesso_usuario() and q.ativo));
end $$;
revoke execute on function public.unidade_quem_sou(text) from public, anon, authenticated;
grant execute on function public.unidade_quem_sou(text) to authenticated;

-- O nome de quem entra pela franquia. raw_app_meta_data só o sistema escreve; raw_user_meta_data a própria pessoa troca, e assinaria como outra
create or replace function public.unidade_login_nome(p_app jsonb, p_email text) returns text language sql immutable set search_path to 'public' as $$
  select coalesce(nullif(p_app->>'nome', ''), nullif(split_part(p_email, '@', 1), ''))
$$;
revoke execute on function public.unidade_login_nome(jsonb, text) from public, anon, authenticated;
-- os logins de franquia criados antes disto (uma vez só: quem já tem não muda)
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || jsonb_build_object('nome', raw_user_meta_data->>'nome')
  where email like '%@unidade.cicchetti' and coalesce(raw_app_meta_data->>'nome', '') = '' and coalesce(raw_user_meta_data->>'nome', '') <> '';

-- 2) AS PARTES DA CAMILA
-- Equipe, RH/DP, checklists, desenvolvimento, fornecedores e documentos moram na área de criação de João Pessoa (op_joao_pessoa). Aqui se usa a
-- MESMA função dela (api_*), pelo motor da área, com o papel da pessoa em `perfil` (fn_perfil lê: supabase/operacao_joao_pessoa_perfil.sql).
-- Lista fechada: função nova dela só passa por aqui se entrar na lista.
create or replace function public.unidade_area(p_unidade text, p_funcao text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'public' set timezone to 'America/Fortaleza' as $$  -- "hoje" das funções dela é o da casa, também depois das 21h
declare v_papel text; v_local text; v_quem jsonb; v_login jsonb; v_r jsonb;
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  v_papel := coalesce(public.unidade_papel_de(auth.uid(), p_unidade), '');
  if v_papel not in ('administrador', 'equipe_central', 'franqueado', 'gerente') then raise exception 'Seu acesso não inclui esta parte.' using errcode = '42501'; end if;
  if not coalesce(p_funcao = any (array[
      'api_contexto', 'api_config_salvar', 'api_equipe', 'api_colaborador', 'api_colaborador_salvar', 'api_colaborador_etapa', 'api_admissoes', 'api_admissao_passo_salvar',
      'api_vagas', 'api_vaga_salvar', 'api_acoes', 'api_acao_salvar', 'api_controles', 'api_controle_salvar',
      'api_checklists', 'api_checklist', 'api_checklist_iniciar', 'api_checklist_item', 'api_checklist_concluir', 'api_checklist_aprovar_na', 'api_checklist_modelos', 'api_checklist_modelo_salvar',
      'api_feedbacks', 'api_feedback', 'api_feedback_salvar', 'api_avaliacoes', 'api_avaliacao', 'api_avaliacao_criar', 'api_avaliacao_salvar', 'api_criterio_salvar', 'api_pdis', 'api_pdi_salvar',
      'api_fornecedores', 'api_fornecedor_salvar', 'api_licencas', 'api_licenca_salvar', 'api_documentos', 'api_documento', 'api_documento_salvar', 'api_modelo', 'api_calendario', 'api_rotina']), false) then
    raise exception 'Esta função não existe aqui.' using errcode = '42501'; end if;
  select e.codigo into v_local from public.unidade_ids_externos e where e.sistema = 'operacao' and e.unidade_id = p_unidade and e.ate is null limit 1;
  if v_local is null or not public.op_local_existe(v_local) then raise exception 'Esta casa ainda não tem esta parte.'; end if;
  v_quem := jsonb_build_object('id', auth.uid(), 'nivel', 'editar', 'root', v_papel = 'administrador',
    'perfil', case when v_papel in ('administrador', 'equipe_central') then 'admin' else 'representante' end,
    'nome', (select coalesce(case when public.acesso_da_equipe(u.id) then p.display_name end, public.unidade_login_nome(u.raw_app_meta_data, u.email::text), 'Sem nome')
             from auth.users u left join public.profiles p on p.id = u.id where u.id = auth.uid()));
  v_login := public.op_login_esconder();   -- o código da área não vê o login de quem abriu a tela
  execute format('select %I.__chamar($1, $2, $3)', 'op_' || replace(v_local, '-', '_') || '_motor') into v_r using p_funcao, coalesce(p_args, '{}'), v_quem;
  perform public.op_login_devolver(v_login);
  -- as descrições das configurações são anotações da implantação (de onde veio cada dado): não vão para a franquia
  if p_funcao = 'api_contexto' and v_papel in ('franqueado', 'gerente') then
    v_r := jsonb_set(v_r, '{config}', (select coalesce(jsonb_object_agg(c.key, c.value - 'descricao'), '{}') from jsonb_each(v_r->'config') c));
  end if;
  return v_r;
end $$;
revoke execute on function public.unidade_area(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.unidade_area(text, text, jsonb) to authenticated;

-- 3) UTENSÍLIOS E EQUIPAMENTOS
create table if not exists public.unidade_utensilios (
  id bigint generated always as identity primary key,
  unidade_id text not null references public.unidades(id),
  nome text not null check (length(btrim(nome)) between 2 and 120),
  descricao text not null default '' check (length(descricao) <= 600),
  categoria text not null check (length(btrim(categoria)) between 2 and 60),
  lugar text not null default 'geral' check (lugar in ('cozinha', 'bar', 'salao', 'geral')),
  quantidade numeric not null default 1 check (quantidade between 0 and 100000),
  situacao text not null default 'em_uso' check (situacao in ('em_uso', 'conserto', 'quebrado', 'guardado')),
  foto text, valor numeric check (valor >= 0), comprado_em date, nota_ref text, nota_item int,
  fora boolean not null default false, -- veio na nota, mas não é utensílio: não oferecer de novo
  criado_em timestamptz not null default now(), criado_por uuid, atualizado_em timestamptz not null default now(), atualizado_por uuid, arquivado_em timestamptz
);
create unique index if not exists unidade_utensilios_nota on public.unidade_utensilios (unidade_id, nota_ref, nota_item) where nota_ref is not null and arquivado_em is null;
create table if not exists public.unidade_utensilios_historico (
  id bigint generated always as identity primary key, utensilio_id bigint not null, antes jsonb, depois jsonb not null, por uuid, em timestamptz not null default now()
);
create or replace function public.unidade_utensilios_registrar() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' or to_jsonb(old) - 'atualizado_em' - 'atualizado_por' is distinct from to_jsonb(new) - 'atualizado_em' - 'atualizado_por' then
    insert into public.unidade_utensilios_historico (utensilio_id, antes, depois, por) values (new.id, case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), public.acesso_usuario());
  end if;
  return null;
end $$;
revoke execute on function public.unidade_utensilios_registrar() from public, anon, authenticated;
create or replace trigger unidade_utensilios_historico after insert or update on public.unidade_utensilios for each row execute function public.unidade_utensilios_registrar();
do $$ declare t text; begin
  foreach t in array array['unidade_utensilios', 'unidade_utensilios_historico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);   -- só as funções leem e gravam
    execute format('create or replace trigger %I before delete on public.%I for each row execute function public.bloquear_exclusao()', t || '_sem_exclusao', t);
    execute format('create or replace trigger %I before truncate on public.%I for each statement execute function public.bloquear_exclusao()', t || '_sem_truncate', t);
  end loop; end $$;

-- Mexe quem cuida da casa e quem conta (chefes); dinheiro só para quem vê o dinheiro do estoque (cmv_nivel = gestao)
create or replace function public.unidade_utensilios_lista(p_unidade text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v text := public.cmv_nivel(p_unidade);
begin
  if v is null then raise exception 'Seu acesso não inclui os utensílios desta casa.' using errcode = '42501'; end if;
  return jsonb_build_object('gestao', v = 'gestao', 'itens', (select coalesce(jsonb_agg(
      jsonb_build_object('id', u.id, 'nome', u.nome, 'descricao', u.descricao, 'categoria', u.categoria, 'lugar', u.lugar, 'quantidade', u.quantidade, 'situacao', u.situacao, 'foto', u.foto, 'atualizado_em', u.atualizado_em)
      || case when v = 'gestao' then jsonb_build_object('valor', u.valor, 'comprado_em', u.comprado_em) else '{}'::jsonb end order by lower(u.nome), u.id), '[]')
    from public.unidade_utensilios u where u.unidade_id = p_unidade and u.arquivado_em is null));
end $$;

create or replace function public.unidade_utensilio_salvar(p_unidade text, p_item jsonb) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare v text := public.cmv_nivel(p_unidade); v_id bigint := (p_item->>'id')::bigint; v_foto text := nullif(p_item->>'foto', ''); v_u uuid := public.acesso_usuario();
begin
  if v is null then raise exception 'Seu acesso não inclui os utensílios desta casa.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_item->>'nome', ''))) < 2 then raise exception 'Escreva o nome do item.'; end if;
  if length(btrim(coalesce(p_item->>'categoria', ''))) < 2 then raise exception 'Escolha a categoria.'; end if;
  if v_foto is not null and v_foto !~ ('^' || p_unidade || '/utensilios/[0-9a-f-]{36}\.jpg$') then raise exception 'Foto inválida.'; end if;
  if v_id is null then
    insert into public.unidade_utensilios (unidade_id, nome, descricao, categoria, lugar, quantidade, situacao, foto, valor, comprado_em, nota_ref, nota_item, criado_por, atualizado_por)
    values (p_unidade, btrim(p_item->>'nome'), btrim(coalesce(p_item->>'descricao', '')), btrim(p_item->>'categoria'), coalesce(nullif(p_item->>'lugar', ''), 'geral'),
      coalesce((p_item->>'quantidade')::numeric, 1), coalesce(nullif(p_item->>'situacao', ''), 'em_uso'), v_foto,
      case when v = 'gestao' then (p_item->>'valor')::numeric end, case when v = 'gestao' then nullif(p_item->>'comprado_em', '')::date end,
      case when v = 'gestao' then nullif(p_item->>'nota_ref', '') end, case when v = 'gestao' then (p_item->>'nota_item')::int end, v_u, v_u) returning id into v_id;
  else
    update public.unidade_utensilios set nome = btrim(p_item->>'nome'), descricao = btrim(coalesce(p_item->>'descricao', '')), categoria = btrim(p_item->>'categoria'),
      lugar = coalesce(nullif(p_item->>'lugar', ''), lugar), quantidade = coalesce((p_item->>'quantidade')::numeric, quantidade), situacao = coalesce(nullif(p_item->>'situacao', ''), situacao),
      foto = case when p_item ? 'foto' then v_foto else foto end,
      valor = case when v = 'gestao' and p_item ? 'valor' then (p_item->>'valor')::numeric else valor end,
      comprado_em = case when v = 'gestao' and p_item ? 'comprado_em' then nullif(p_item->>'comprado_em', '')::date else comprado_em end,
      atualizado_em = now(), atualizado_por = v_u
    where id = v_id and unidade_id = p_unidade and arquivado_em is null;
    if not found then raise exception 'Este item não está mais na lista.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.unidade_utensilio_tirar(p_unidade text, p_id bigint, p_voltar boolean default false) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.cmv_nivel(p_unidade) is null then raise exception 'Seu acesso não inclui os utensílios desta casa.' using errcode = '42501'; end if;
  update public.unidade_utensilios set arquivado_em = case when p_voltar then null else now() end, atualizado_em = now(), atualizado_por = public.acesso_usuario() where id = p_id and unidade_id = p_unidade;
  if not found then raise exception 'Item não encontrado.'; end if;
end $$;

-- O que veio nas notas e ainda não está na lista (só quem vê as notas)
create or replace function public.unidade_utensilios_notas(p_unidade text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if coalesce(public.cmv_nivel(p_unidade), '') <> 'gestao' then raise exception 'Seu acesso não inclui as notas desta casa.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('ref', i.ref, 'item', i.item, 'nome', i.descricao, 'data', i.data, 'fornecedor', i.fornecedor_nome, 'quantidade', i.quantidade, 'unidade', i.unidade,
      'valor', i.gasto, 'categoria', case i.grupo when 'Equipamentos' then 'Equipamentos' when 'Enxoval e uniformes' then 'Enxoval' else 'Utensílios' end) order by i.data desc, i.gasto desc), '[]')
    from public.unidade_empresas ue join public.indice_compras i on i.empresa_cnpj = ue.cnpj
    where ue.unidade_id = p_unidade and ue.papel = 'compra' and ue.ate is null and i.ativo and not i.duplicada and i.tipo = 'compra'
      and i.grupo in ('Equipamentos', 'Utensílios de cozinha e mesa', 'Enxoval e uniformes', 'Outros')
      and not exists (select 1 from public.unidade_utensilios u where u.unidade_id = p_unidade and u.nota_ref = i.ref and u.nota_item = i.item and (u.arquivado_em is null or u.fora)));
end $$;
-- [{ref, item, nome}]: não é utensílio (ou volta a ser oferecido, com p_voltar)
create or replace function public.unidade_utensilios_notas_fora(p_unidade text, p_itens jsonb, p_voltar boolean default false) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(public.cmv_nivel(p_unidade), '') <> 'gestao' then raise exception 'Seu acesso não inclui as notas desta casa.' using errcode = '42501'; end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 500 then raise exception 'Escolha pelo menos um item.'; end if;
  update public.unidade_utensilios u set fora = not p_voltar, atualizado_em = now(), atualizado_por = public.acesso_usuario() from jsonb_array_elements(p_itens) x
    where u.unidade_id = p_unidade and u.nota_ref = x->>'ref' and u.nota_item = (x->>'item')::int and u.arquivado_em is not null and u.fora = p_voltar;
  if not p_voltar then
    insert into public.unidade_utensilios (unidade_id, nome, categoria, nota_ref, nota_item, fora, arquivado_em, criado_por, atualizado_por)
    select p_unidade, left(btrim(x->>'nome'), 120), 'Fora da lista', x->>'ref', (x->>'item')::int, true, now(), public.acesso_usuario(), public.acesso_usuario() from jsonb_array_elements(p_itens) x
    where length(btrim(x->>'nome')) >= 2 and nullif(x->>'ref', '') is not null
      and not exists (select 1 from public.unidade_utensilios u where u.unidade_id = p_unidade and u.nota_ref = x->>'ref' and u.nota_item = (x->>'item')::int and (u.fora or u.arquivado_em is null));
  end if;
end $$;
revoke execute on function public.unidade_utensilios_lista(text), public.unidade_utensilio_salvar(text, jsonb), public.unidade_utensilio_tirar(text, bigint, boolean), public.unidade_utensilios_notas(text), public.unidade_utensilios_notas_fora(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.unidade_utensilios_lista(text), public.unidade_utensilio_salvar(text, jsonb), public.unidade_utensilio_tirar(text, bigint, boolean), public.unidade_utensilios_notas(text), public.unidade_utensilios_notas_fora(text, jsonb, boolean) to authenticated;

-- 4) ARQUIVOS: as fotos da casa e os PDFs da franquia
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('unidade-fotos', 'unidade-fotos', false, 3145728, '{image/jpeg}') on conflict (id) do nothing;
-- <casa>/utensilios/<uuid>.jpg: vê e envia quem cuida ou conta na casa. Ninguém troca nem apaga arquivo.
create or replace function public.unidade_foto_pode(p_nome text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_nome ~ '^[a-z0-9-]+/utensilios/[0-9a-f-]{36}\.jpg$' and public.cmv_nivel(split_part(p_nome, '/', 1)) is not null, false)
$$;
-- Manuais e padrões da marca: ficam no projeto Cicchetti João Pessoa; a franquia lê só esta pasta e nunca grava
create or replace function public.unidade_doc_franquia_pode(p_nome text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(p_nome ~ '^0cbba287-27e2-401c-a555-3845a95202ae/documentos-franquia/(capas/)?[a-z0-9_]+\.(pdf|jpg)$'
    and public.unidade_pode_ver('joao-pessoa') and public.unidade_papel_de(auth.uid(), 'joao-pessoa') in ('administrador', 'equipe_central', 'franqueado', 'gerente'), false)
$$;
revoke execute on function public.unidade_foto_pode(text), public.unidade_doc_franquia_pode(text) from public, anon, authenticated;
grant execute on function public.unidade_foto_pode(text), public.unidade_doc_franquia_pode(text) to authenticated;
drop policy if exists "unidade fotos ver" on storage.objects;
create policy "unidade fotos ver" on storage.objects for select to authenticated using (bucket_id = 'unidade-fotos' and public.unidade_foto_pode(name));
drop policy if exists "unidade fotos enviar" on storage.objects;
create policy "unidade fotos enviar" on storage.objects for insert to authenticated with check (bucket_id = 'unidade-fotos' and public.unidade_foto_pode(name));
drop policy if exists "franquia le os manuais" on storage.objects;
create policy "franquia le os manuais" on storage.objects for select to authenticated using (bucket_id = 'workspace-files' and public.unidade_doc_franquia_pode(name));

-- 5) QUEM ENTRA (só administrador)
-- O administrador cria o login e recebe um link de uso único; a senha é a própria pessoa que escolhe (franquia_senha_criar, supabase/franquia_senha.sql).
create or replace function public.unidade_acessos_exigir(p_unidade text, p_user uuid default null) returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not coalesce(public.acesso_eh_admin(auth.uid()), false) then raise exception 'Só um administrador cuida dos acessos.' using errcode = '42501'; end if;
  if not exists (select 1 from public.unidades where id = p_unidade and encerrada_em is null and franqueadora_id is not null) then raise exception 'Esta casa não é uma franquia.'; end if;
  -- login da equipe do grupo nunca muda por aqui
  if p_user is not null and (public.acesso_da_equipe(p_user) or not exists (select 1 from auth.users u join public.vinculos v on v.user_id = u.id
      where u.id = p_user and u.email like '%@unidade.cicchetti' and (v.unidade_id = p_unidade or v.organizacao_id = (select organizacao_id from public.unidades where id = p_unidade)))) then raise exception 'Este login não é desta casa.' using errcode = '42501'; end if;
end $$;

create or replace function public.unidade_acesso_codigo(p_unidade text, p_user uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_cod text := encode(gen_random_bytes(24), 'hex');
begin
  perform public.unidade_acessos_exigir(p_unidade, p_user);
  if public.unidade_papel_de(p_user, p_unidade) is null then raise exception 'Este acesso está cortado. Devolva o acesso antes de gerar o link.'; end if;
  update public.franquia_senha_codigos set expira_em = now() where user_id = p_user and usado_em is null and expira_em > now();   -- link novo derruba o anterior
  insert into public.franquia_senha_codigos (codigo_hash, user_id, expira_em) values (encode(digest(v_cod, 'sha256'), 'hex'), p_user, now() + interval '3 days');
  return jsonb_build_object('user_id', p_user, 'codigo', v_cod);
end $$;

-- dono · gerente · chefe_cozinha · chefe_bar (chefe = funcionario + a área em que conta) · cortado. Nada se apaga: o vínculo antigo é encerrado.
create or replace function public.unidade_acesso_papel(p_unidade text, p_user uuid, p_tipo text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_hoje date := (now() at time zone 'America/Fortaleza')::date; v_papel text := case p_tipo when 'dono' then 'franqueado' when 'gerente' then 'gerente' when 'chefe_cozinha' then 'funcionario' when 'chefe_bar' then 'funcionario' end;
  v_area text := case p_tipo when 'chefe_cozinha' then 'cozinha' when 'chefe_bar' then 'bar' end;
  v_org text := (select organizacao_id from public.unidades where id = p_unidade); v_fim date;
begin
  perform public.unidade_acessos_exigir(p_unidade, p_user);
  if v_papel is null and p_tipo is distinct from 'cortado' then raise exception 'Escolha o que a pessoa faz na casa.'; end if;
  -- quem é dono pela empresa (vínculo com a organização) só muda aqui se ela tiver só esta casa: senão perderia as outras sem ninguém pedir
  if v_papel is distinct from 'franqueado' and exists (select 1 from public.vinculos where user_id = p_user and organizacao_id = v_org and coalesce(fim, 'infinity') >= v_hoje)
     and exists (select 1 from public.unidades where organizacao_id = v_org and id <> p_unidade and encerrada_em is null) then
    raise exception 'Esta pessoa é dona de outras casas da mesma empresa. Fale com quem cuida do sistema para mudar o acesso dela.'; end if;
  -- acesso com prazo continua com o mesmo prazo quando muda o que a pessoa faz
  select w.fim into v_fim from public.vinculos w join public.papeis p on p.id = w.papel
    where w.user_id = p_user and (w.unidade_id = p_unidade or w.organizacao_id = v_org) and v_hoje between w.inicio and coalesce(w.fim, 'infinity') order by p.ordem limit 1;
  -- fim = ontem corta na hora (o banco confere a cada pedido); vale também para vínculo que ainda ia começar
  update public.vinculos set inicio = least(inicio, v_hoje - 1), fim = v_hoje - 1 where user_id = p_user and (unidade_id = p_unidade or organizacao_id = v_org) and coalesce(fim, 'infinity') >= v_hoje and (v_papel is null or papel <> v_papel);
  if v_papel is not null and not exists (select 1 from public.vinculos where user_id = p_user and (unidade_id = p_unidade or organizacao_id = v_org) and papel = v_papel and v_hoje between inicio and coalesce(fim, 'infinity')) then
    insert into public.vinculos (user_id, papel, unidade_id, inicio, fim, criado_por) values (p_user, v_papel, p_unidade, v_hoje, v_fim, auth.uid());
  end if;
  update public.cmv_quem_conta set ativo = false, atualizado_em = now(), atualizado_por = auth.uid() where unidade_id = p_unidade and user_id = p_user and ativo and area is distinct from v_area;
  if v_area is not null then
    insert into public.cmv_quem_conta (unidade_id, user_id, area, ativo, atualizado_em, atualizado_por) values (p_unidade, p_user, v_area, true, now(), auth.uid())
    on conflict (unidade_id, user_id, area) do update set ativo = true, atualizado_em = now(), atualizado_por = auth.uid();
  end if;
  if v_papel is null then update public.franquia_senha_codigos set expira_em = now() where user_id = p_user and usado_em is null and expira_em > now(); end if;
end $$;

create or replace function public.unidade_acesso_criar(p_unidade text, p_nome text, p_usuario text, p_tipo text) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_usuario text := lower(btrim(coalesce(p_usuario, ''))); v_nome text := btrim(coalesce(p_nome, '')); v_email text; v_user uuid := gen_random_uuid();
begin
  perform public.unidade_acessos_exigir(p_unidade);
  if length(v_nome) not between 2 and 60 then raise exception 'Escreva o nome da pessoa.'; end if;
  if v_usuario !~ '^[a-z0-9][a-z0-9._-]{1,39}$' then raise exception 'Usuário: só letras sem acento, números, ponto ou traço.'; end if;
  if coalesce(p_tipo, '') not in ('dono', 'gerente', 'chefe_cozinha', 'chefe_bar') then raise exception 'Escolha o que a pessoa faz na casa.'; end if;
  v_email := v_usuario || '@unidade.cicchetti';
  if exists (select 1 from auth.users where lower(email) = v_email) then raise exception 'Já existe o usuário %. Escolha outro.', v_usuario; end if;
  -- quem fez o quê sai pelo nome: dois iguais na mesma casa se confundiriam (e um não aprovaria o que o outro respondeu)
  if exists (select 1 from auth.users u join public.vinculos v on v.user_id = u.id where v.unidade_id = p_unidade or v.organizacao_id = (select organizacao_id from public.unidades where id = p_unidade)
      group by u.id having lower(public.unidade_login_nome(u.raw_app_meta_data, u.email::text)) = lower(v_nome)) then raise exception 'Já existe alguém com esse nome nesta casa. Escreva também o sobrenome.'; end if;
  -- nasce com uma senha que ninguém sabe; vale a que a pessoa criar pelo link
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, reauthentication_token, is_sso_user, is_anonymous)
  values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email, crypt(encode(gen_random_bytes(32), 'hex'), gen_salt('bf', 10)), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'nome', v_nome), jsonb_build_object('nome', v_nome), now(), now(), '', '', '', '', '', '', false, false);
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_user, v_user::text, 'email', jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true, 'phone_verified', false), null, now(), now());
  insert into public.vinculos (user_id, papel, unidade_id, inicio, criado_por) values (v_user, case p_tipo when 'dono' then 'franqueado' when 'gerente' then 'gerente' else 'funcionario' end,
    p_unidade, (now() at time zone 'America/Fortaleza')::date, auth.uid());
  perform public.unidade_acesso_papel(p_unidade, v_user, p_tipo);   -- põe a área do chefe
  return public.unidade_acesso_codigo(p_unidade, v_user) || jsonb_build_object('usuario', v_usuario);
end $$;

create or replace function public.unidade_acessos_lista(p_unidade text) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_hoje date := (now() at time zone 'America/Fortaleza')::date; v_org text := (select organizacao_id from public.unidades where id = p_unidade);
begin
  perform public.unidade_acessos_exigir(p_unidade);
  -- também quem é dono pela empresa que opera a casa
  return (select coalesce(jsonb_agg(x.j order by x.ativo desc, x.nome), '[]') from (
    select public.unidade_login_nome(u.raw_app_meta_data, u.email::text) nome, v.papel is not null ativo, jsonb_build_object('user_id', u.id,
      'nome', public.unidade_login_nome(u.raw_app_meta_data, u.email::text), 'usuario', split_part(u.email, '@', 1), 'ate', v.fim, 'criado_em', u.created_at, 'entrou_em', u.last_sign_in_at,
      'tipo', case v.papel when 'franqueado' then 'dono' when 'gerente' then 'gerente'
        when 'funcionario' then coalesce((select 'chefe_' || q.area from public.cmv_quem_conta q where q.unidade_id = p_unidade and q.user_id = u.id and q.ativo limit 1), 'equipe') else 'cortado' end,
      'senha', exists (select 1 from public.franquia_senha_codigos c where c.user_id = u.id and c.usado_em is not null),
      'link_ate', (select max(c.expira_em) from public.franquia_senha_codigos c where c.user_id = u.id and c.usado_em is null and c.expira_em > now())) j
    from auth.users u
    left join lateral (select w.papel, w.fim from public.vinculos w join public.papeis p on p.id = w.papel
      where w.user_id = u.id and (w.unidade_id = p_unidade or w.organizacao_id = v_org) and v_hoje between w.inicio and coalesce(w.fim, 'infinity') order by p.ordem limit 1) v on true
    where u.email like '%@unidade.cicchetti' and exists (select 1 from public.vinculos w where w.user_id = u.id and (w.unidade_id = p_unidade or w.organizacao_id = v_org))) x);
end $$;
revoke execute on function public.unidade_acessos_exigir(text, uuid), public.unidade_acesso_codigo(text, uuid), public.unidade_acesso_papel(text, uuid, text), public.unidade_acesso_criar(text, text, text, text), public.unidade_acessos_lista(text) from public, anon, authenticated;
grant execute on function public.unidade_acesso_codigo(text, uuid), public.unidade_acesso_papel(text, uuid, text), public.unidade_acesso_criar(text, text, text, text), public.unidade_acessos_lista(text) to authenticated;
