-- Área "Câmara fria" nos acessos (09/12/2026, pedido do dono: liberar a Camila para alterar a Câmara fria).
-- A Câmara fria (estoque_itens, estoque_movimentos) era travada só pela área "operacao", que também cobre
-- notas, compras, fichas e produção. Agora a área camara_fria = ver/editar só a Câmara fria (/estoque):
-- grava quem tem "editar" em operacao OU em camara_fria.

-- 1. A área nova vale em acessos_areas
alter table public.acessos_areas drop constraint acessos_areas_area_check;
alter table public.acessos_areas add constraint acessos_areas_area_check check (area = any (array[
  'projetos', 'brainstorm', 'whatsapp', 'totvs', 'rh', 'receita', 'certificados', 'integracoes', 'usuarios',
  'conectar', 'hoteis', 'operacao', 'op_filha_da_lua', 'op_sempre_vivo', 'camara_fria']));

-- 2. acesso_guarda aceita várias áreas: basta poder editar uma delas
create or replace function public.acesso_guarda()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare i int;
begin
  for i in 0 .. tg_nargs - 1 loop
    if public.acesso_pode_editar(tg_argv[i]) then return coalesce(new, old); end if;
  end loop;
  raise exception 'Você só tem acesso para ver esta área (%). Peça a um administrador para liberar a edição.', tg_argv[0]
    using errcode = '42501';
end $function$;

drop trigger acesso_guarda on public.estoque_itens;
create trigger acesso_guarda before insert or delete or update on public.estoque_itens
  for each row execute function public.acesso_guarda('operacao', 'camara_fria');
drop trigger acesso_guarda on public.estoque_movimentos;
create trigger acesso_guarda before insert or delete or update on public.estoque_movimentos
  for each row execute function public.acesso_guarda('operacao', 'camara_fria');

-- 3. Quem tem a área camara_fria (ver ou editar) lê e usa a página da Câmara fria
create or replace function public.estoque_pode(p_user uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select public.notas_pode_ver(p_user)
    or public.acesso_nivel('camara_fria', p_user) is not null
    or exists (select 1 from public.operacao_pessoas
      where user_id = p_user and ativo and (registra_estoque or papel = 'estoque' or operacao_completa))
$function$;

-- 4. Camila: Câmara fria = editar (o resto continua igual). Fica no histórico de acessos.
-- (aplicado pelo id do login dela; o id não vai para o GitHub)

-- 5. "Quem registra" da página da Câmara fria (09/12/2026, pedido do dono: Camila e Lukasz fazem tudo na página).
-- O cadastro de pessoas (operacao_pessoas) é da área Usuários; quem edita a Câmara fria pode, pela página,
-- marcar quem registra (registra_estoque) e incluir/mudar só a equipe da câmara (papel estoque).
-- O login dela é criado pela Edge Function operacao-convidar, que aceita o mesmo (só papel estoque).
create or replace function public.operacao_pessoas_guarda()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if public.acesso_pode_editar('usuarios') then return coalesce(new, old); end if;
  if tg_op <> 'DELETE' and public.acesso_pode_editar('camara_fria') and (
       (tg_op = 'INSERT' and new.papel = 'estoque')
    or (tg_op = 'UPDATE' and (
         (to_jsonb(new) - 'registra_estoque') = (to_jsonb(old) - 'registra_estoque')
         or (old.papel = 'estoque' and new.papel = 'estoque')))) then
    return new;
  end if;
  raise exception 'Você só tem acesso para ver esta área (usuarios). Peça a um administrador para liberar a edição.'
    using errcode = '42501';
end $function$;

drop trigger acesso_guarda on public.operacao_pessoas;
create trigger acesso_guarda before insert or delete or update on public.operacao_pessoas
  for each row execute function public.operacao_pessoas_guarda();
