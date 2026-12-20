-- Link do Claude desconectado não volta (20/12/2026, autorizado pelo dono; achado da revisão da blindagem)
-- Antes: a pessoa podia mudar qualquer coluna da própria linha em mcp_tokens. Quem deixasse de ser administrador ou editor
-- religava sozinho um link antigo, e o conector não conferia o tipo da pessoa. Agora são quatro travas:
--   1. pela API, o login só pode marcar o próprio link como desconectado (revoked_at); as outras colunas ficam fechadas;
--   2. link desconectado nunca volta, e o código e o dono de um link nunca mudam, venha a mudança de onde vier;
--   3. o conector só aceita link de quem é administrador ou editor hoje (mcp_auth e mcp_dono_do_link);
--   4. quem deixa de ser administrador ou editor tem os links desconectados na hora (para voltar a usar, gera outro).
-- A tela "Seu Claude" (gerar e desconectar) continua igual. Pode rodar de novo.
begin;
set local lock_timeout = '3s';

-- 1. só a coluna revoked_at, e só a própria linha (a regra "revogar token" continua)
revoke update on public.mcp_tokens from anon, authenticated;
grant update (revoked_at) on public.mcp_tokens to authenticated;

-- 2. desconectado é para sempre
create or replace function public.mcp_tokens_guarda() returns trigger
language plpgsql set search_path to 'public' as $function$
begin
  if new.id is distinct from old.id or new.token_hash is distinct from old.token_hash or new.user_id is distinct from old.user_id then
    raise exception 'O código e o dono de um link do Claude não mudam: gere outro link.' using errcode = '42501';
  end if;
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'Este link do Claude já foi desconectado e não volta: gere outro link na página Usuários.' using errcode = '42501';
  end if;
  return new;
end $function$;
revoke execute on function public.mcp_tokens_guarda() from public, anon, authenticated;
drop trigger if exists mcp_tokens_guarda on public.mcp_tokens;
create trigger mcp_tokens_guarda before update on public.mcp_tokens for each row execute function public.mcp_tokens_guarda();

-- 3. o conector confere o tipo da pessoa a cada chamada
do $$
declare v text; v_novo text;
begin
  v := pg_get_functiondef('public.mcp_auth(text)'::regprocedure);
  if v !~ 'acesso_tipo' then
    v_novo := replace(v, $a$    raise exception 'Token inválido ou revogado' using errcode = '28000';
  end if;
$a$, $b$    raise exception 'Token inválido ou revogado' using errcode = '28000';
  end if;
  if coalesce(public.acesso_tipo(o_user), '') not in ('admin', 'editor') then
    raise exception 'Seu acesso ao Brasico não permite mais usar o Claude. Fale com um administrador.' using errcode = '28000';
  end if;
$b$);
    if v_novo = v then raise exception 'mcp_auth mudou: confira à mão'; end if;
    execute v_novo;
  end if;

  v := pg_get_functiondef('public.mcp_dono_do_link(text)'::regprocedure);
  if v !~ 'acesso_tipo' then
    v_novo := replace(v, 'where t.revoked_at is null', 'where t.revoked_at is null
    and coalesce(public.acesso_tipo(t.user_id), '''') in (''admin'', ''editor'')');
    if v_novo = v then raise exception 'mcp_dono_do_link mudou: confira à mão'; end if;
    execute v_novo;
  end if;
end $$;

-- 4. perdeu o tipo (ou saiu de acessos) = links desconectados na mesma hora
create or replace function public.acessos_desliga_links() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if tg_op = 'DELETE' or new.tipo not in ('admin', 'editor') then
    update public.mcp_tokens set revoked_at = now()
     where user_id = case when tg_op = 'DELETE' then old.user_id else new.user_id end and revoked_at is null;
  end if;
  return null;
end $function$;
revoke execute on function public.acessos_desliga_links() from public, anon, authenticated;
drop trigger if exists acessos_desliga_links on public.acessos;
create trigger acessos_desliga_links after insert or delete or update of tipo on public.acessos for each row execute function public.acessos_desliga_links();

-- nenhum link ativo pode cair com a mudança: todo dono de link ativo tem de ser administrador ou editor
do $$ begin
  if exists (select 1 from public.mcp_tokens t where t.revoked_at is null and coalesce(public.acesso_tipo(t.user_id), '') not in ('admin', 'editor')) then
    raise exception 'há link ativo de quem não é administrador nem editor: confira antes'; end if;
end $$;

commit;
