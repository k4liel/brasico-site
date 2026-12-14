-- Certificados "só guardar" (13/12/2026, pedido do dono): o Cicchetti Ponta Negra (J B Gaspar Restaurante)
-- e o Cicchetti João Pessoa (LN Food Service) guardam o e-CNPJ só para consulta e análise à mão.
-- Raiz em certificados_so_guardar: o certificado vai para o cofre como cert_<cnpj> (nome que nenhuma rotina procura),
-- certificados.so_guardar = true e a empresa NÃO entra em esocial_empresas (nem RH, nem Receita, nem notas).
create table if not exists public.certificados_so_guardar (
  raiz text primary key check (raiz ~ '^[A-Z0-9]{8}$'),
  nome text not null,
  motivo text,
  criado_em timestamptz not null default now()
);
alter table public.certificados_so_guardar enable row level security;
drop policy if exists "socios leem" on public.certificados_so_guardar;
create policy "socios leem" on public.certificados_so_guardar for select to authenticated using (public.esocial_pode_ver((select auth.uid())));
create trigger certificados_so_guardar_sem_exclusao before delete on public.certificados_so_guardar for each row execute function public.bloquear_exclusao();
create trigger acesso_guarda before insert or update or delete on public.certificados_so_guardar for each row execute function public.acesso_guarda('certificados');

alter table public.certificados add column if not exists so_guardar boolean not null default false;

insert into public.certificados_so_guardar (raiz, nome, motivo) values
  ('45535181', 'J B Gaspar Restaurante (Cicchetti Ponta Negra)', 'Só guardar e analisar; fora das rotinas (pedido do dono, 13/12/2026)'),
  ('61677089', 'LN Food Service (Cicchetti João Pessoa)', 'Só guardar e analisar; fora das rotinas (pedido do dono, 13/12/2026)')
on conflict (raiz) do nothing;

-- esocial_guardar_certificado: igual à de supabase/certificados.sql, mais o desvio "só guardar".
create or replace function public.esocial_guardar_certificado(p_raiz text, p_nome text, p_cnpj text, p_titular text, p_emissor text, p_validade timestamp with time zone, p_pem text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'vault'
as $function$
declare v_matriz boolean; v_nome text; v_id uuid; v_so_guardar boolean;
begin
  if not public.acesso_pode_editar('certificados') then
    raise exception 'Você só tem acesso para ver esta área (certificados). Peça a um administrador para liberar a edição.' using errcode = '42501';
  end if;
  if not public.esocial_pode_ver(auth.uid()) then raise exception 'Sem acesso ao eSocial' using errcode = '42501'; end if;
  if p_raiz !~ '^[A-Z0-9]{8}$' or p_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' or left(p_cnpj, 8) <> p_raiz then
    raise exception 'O certificado não traz um CNPJ válido.';
  end if;
  if p_validade <= now() then raise exception 'Este certificado já venceu.'; end if;
  if coalesce(p_pem, '') not like '%BEGIN CERTIFICATE%' or p_pem not like '%PRIVATE KEY%' then
    raise exception 'Certificado incompleto (falta o certificado ou a chave).';
  end if;
  v_matriz := substr(p_cnpj, 9, 4) = '0001';
  v_so_guardar := exists (select 1 from public.certificados_so_guardar where raiz = p_raiz);
  v_nome := case when v_matriz and not v_so_guardar then 'esocial_cert_' || p_raiz else 'cert_' || p_cnpj end;
  select id into v_id from vault.secrets where name = v_nome;
  if v_id is null then perform vault.create_secret(p_pem, v_nome);
  else perform vault.update_secret(v_id, p_pem); end if;
  insert into public.certificados (cnpj, nome, titular, emissor, validade, cofre, atualizado_em, atualizado_por, so_guardar)
  values (p_cnpj, p_nome, p_titular, p_emissor, p_validade, v_nome, now(), auth.uid(), v_so_guardar)
  on conflict (cnpj) do update set nome = excluded.nome, titular = excluded.titular, emissor = excluded.emissor,
    validade = excluded.validade, cofre = excluded.cofre, atualizado_em = now(), atualizado_por = auth.uid(),
    so_guardar = excluded.so_guardar;
  if v_matriz and not v_so_guardar then
    insert into public.esocial_empresas (id, nome, cnpj, cert_titular, cert_cnpj, cert_emissor, cert_validade, cert_atualizado_em, cert_atualizado_por)
    values (p_raiz, p_nome, p_cnpj, p_titular, p_cnpj, p_emissor, p_validade, now(), auth.uid())
    on conflict (id) do update set cnpj = coalesce(public.esocial_empresas.cnpj, excluded.cnpj),
      cert_titular = excluded.cert_titular, cert_cnpj = excluded.cert_cnpj, cert_emissor = excluded.cert_emissor,
      cert_validade = excluded.cert_validade, cert_atualizado_em = now(), cert_atualizado_por = auth.uid();
  end if;
  return jsonb_build_object('empresa', p_raiz, 'nome', p_nome, 'cnpj', p_cnpj, 'matriz', v_matriz, 'validade', p_validade, 'so_guardar', v_so_guardar);
end $function$;
notify pgrst, 'reload schema';
