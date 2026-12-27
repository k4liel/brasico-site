-- Criar a senha de um login da franquia (21/12/2026, pedido do dono: um acesso para ver como o franqueado vê).
-- Login da franquia é conta comum + linha em `vinculos` (nunca operacao_pessoas nem a página Usuários, que são da equipe do grupo).
-- Quem escolhe a senha é a própria pessoa: o administrador gera um código aleatório (só o hash fica aqui, vale poucas horas e uma vez só)
-- e entrega a página com ele. Ninguém mais vê a senha. Os usuários terminam em @unidade.cicchetti (não é um e-mail de verdade).
-- Gerar: insert into public.franquia_senha_codigos (codigo_hash, user_id, expira_em) values (encode(extensions.digest('<código>','sha256'),'hex'), '<user_id>', now() + interval '24 hours');

create table if not exists public.franquia_senha_codigos (
  codigo_hash text primary key check (codigo_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id),
  expira_em timestamptz not null, usado_em timestamptz, criado_em timestamptz not null default now()
);
alter table public.franquia_senha_codigos enable row level security;
revoke all on public.franquia_senha_codigos from public, anon, authenticated;
create or replace trigger franquia_senha_codigos_sem_exclusao before delete on public.franquia_senha_codigos for each row execute function public.bloquear_exclusao();
create or replace trigger franquia_senha_codigos_sem_truncate before truncate on public.franquia_senha_codigos for each statement execute function public.bloquear_exclusao();

create or replace function public.franquia_senha_criar(p_codigo text, p_senha text) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare c public.franquia_senha_codigos; v_email text;
begin
  select * into c from public.franquia_senha_codigos
  where codigo_hash = encode(digest(coalesce(p_codigo, ''), 'sha256'), 'hex') and usado_em is null and expira_em > now() for update;
  if c.user_id is null then raise exception 'Este código já foi usado ou venceu. Peça outro.' using errcode = '42501'; end if;
  if length(coalesce(p_senha, '')) < 10 or length(p_senha) > 72 then raise exception 'A senha precisa ter de 10 a 72 caracteres.'; end if;
  -- só login que é da franquia hoje; conta da equipe do grupo nunca muda por aqui
  select u.email into v_email from auth.users u where u.id = c.user_id and u.email like '%@unidade.cicchetti'
    and exists (select 1 from public.vinculos v where v.user_id = u.id and v.papel in ('franqueado', 'gerente', 'funcionario')) and not public.acesso_da_equipe(u.id);
  if v_email is null then raise exception 'Este login não é da franquia.' using errcode = '42501'; end if;
  update auth.users set encrypted_password = crypt(p_senha, gen_salt('bf', 10)), updated_at = now() where id = c.user_id;
  delete from auth.sessions where user_id = c.user_id; -- quem estava dentro com a senha antiga sai
  update public.franquia_senha_codigos set usado_em = now() where codigo_hash = c.codigo_hash;
  return jsonb_build_object('usuario', v_email);
end $$;
revoke execute on function public.franquia_senha_criar(text, text) from public, authenticated;
grant execute on function public.franquia_senha_criar(text, text) to anon;
insert into provas.abertas_sem_login (funcao, motivo) values ('public.franquia_senha_criar(text, text)', 'a pessoa cria a própria senha: confere o código de uso único na primeira linha') on conflict (funcao) do nothing;
