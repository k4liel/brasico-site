-- CSC das NFC-e (13/12/2026, pedido do dono): guardado na página Certificados digitais (bloco "CSC das NFC-e").
-- O código fica só no cofre (vault, csc_<cnpj>); certificados_csc guarda o ID do token, quando e quem guardou.
-- Nenhuma rotina usa: é só para guardar e analisar (Cicchetti Ponta Negra e Cicchetti João Pessoa).
create table if not exists public.certificados_csc (
  cnpj text primary key check (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  id_token text not null,
  cofre text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.certificados_csc enable row level security;
drop policy if exists "socios leem" on public.certificados_csc;
create policy "socios leem" on public.certificados_csc for select to authenticated using (public.esocial_pode_ver((select auth.uid())));
create trigger certificados_csc_sem_exclusao before delete on public.certificados_csc for each row execute function public.bloquear_exclusao();
create trigger acesso_guarda before insert or update or delete on public.certificados_csc for each row execute function public.acesso_guarda('certificados');

create table if not exists public.certificados_csc_historico (
  id bigint generated always as identity primary key,
  cnpj text not null,
  id_token_antes text,
  id_token_depois text not null,
  feito_em timestamptz not null default now(),
  feito_por uuid
);
alter table public.certificados_csc_historico enable row level security;
drop policy if exists "socios leem" on public.certificados_csc_historico;
create policy "socios leem" on public.certificados_csc_historico for select to authenticated using (public.esocial_pode_ver((select auth.uid())));
create trigger certificados_csc_historico_sem_exclusao before delete on public.certificados_csc_historico for each row execute function public.bloquear_exclusao();

create or replace function public.csc_guardar(p_cnpj text, p_id_token text, p_csc text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'vault'
as $function$
declare v_cnpj text := upper(regexp_replace(coalesce(p_cnpj, ''), '[^A-Za-z0-9]', '', 'g'));
        v_id_token text := btrim(coalesce(p_id_token, ''));
        v_csc text := btrim(coalesce(p_csc, ''));
        v_nome text; v_id uuid; v_antes text;
begin
  if not public.acesso_pode_editar('certificados') then
    raise exception 'Você só tem acesso para ver esta área (certificados). Peça a um administrador para liberar a edição.' using errcode = '42501';
  end if;
  if not public.esocial_pode_ver(auth.uid()) then raise exception 'Sem acesso aos certificados' using errcode = '42501'; end if;
  if v_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' then raise exception 'CNPJ inválido.'; end if;
  if v_id_token !~ '^[0-9]{1,6}$' then raise exception 'O ID do CSC são só números (até 6, ex.: 000001).'; end if;
  if length(v_csc) < 16 or length(v_csc) > 36 or v_csc ~ '\s' then
    raise exception 'O CSC tem de 16 a 36 letras e números, sem espaços.';
  end if;
  v_id_token := lpad(v_id_token, 6, '0');
  v_nome := 'csc_' || v_cnpj;
  select id into v_id from vault.secrets where name = v_nome;
  if v_id is null then perform vault.create_secret(v_csc, v_nome);
  else perform vault.update_secret(v_id, v_csc); end if;
  select id_token into v_antes from public.certificados_csc where cnpj = v_cnpj;
  insert into public.certificados_csc (cnpj, id_token, cofre, atualizado_em, atualizado_por)
  values (v_cnpj, v_id_token, v_nome, now(), auth.uid())
  on conflict (cnpj) do update set id_token = excluded.id_token, cofre = excluded.cofre,
    atualizado_em = now(), atualizado_por = auth.uid();
  insert into public.certificados_csc_historico (cnpj, id_token_antes, id_token_depois, feito_por)
  values (v_cnpj, v_antes, v_id_token, auth.uid());
  return jsonb_build_object('cnpj', v_cnpj, 'id_token', v_id_token);
end $function$;
revoke all on function public.csc_guardar(text, text, text) from public, anon;
grant execute on function public.csc_guardar(text, text, text) to authenticated;
notify pgrst, 'reload schema';
