-- Estado (código IBGE) de cada empresa nas distribuições de NF-e e CT-e (cUFAutor), 14/12/2026.
-- Antes todas iam como RN (24). A LN Food Service (Cicchetti João Pessoa) é da Paraíba (25).
-- O site lê `uf` em notas_worker_pegar/cte_worker_pegar (lib/notas/servicos.ts, lib/cte/distribuicao.ts); sem uf, 24.
alter table public.notas_empresas add column if not exists uf text not null default '24' check (uf ~ '^[0-9]{2}$');
alter table public.cte_empresas add column if not exists uf text not null default '24' check (uf ~ '^[0-9]{2}$');
update public.notas_empresas set uf = '25' where cnpj = '61677089000110';
update public.cte_empresas set uf = '25' where cnpj = '61677089000110';

-- Empresa nova nas notas entra no CT-e com o mesmo estado
create or replace function public.cte_empresa_nova()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  insert into public.cte_empresas (cnpj, nome, uf) values (new.cnpj, new.nome, new.uf) on conflict (cnpj) do nothing;
  return new;
end $function$;

create or replace function public.notas_worker_pegar(p_segredo text, p_execucao uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'vault'
as $function$
declare x public.notas_execucoes; e public.notas_empresas; c public.certificados; v_chaves jsonb;
begin
  perform public.notas_conferir_segredo(p_segredo);
  update public.notas_execucoes set status = 'rodando', inicio = now() where id = p_execucao and status = 'na_fila' returning * into x;
  if x.id is null then return null; end if;
  select * into e from public.notas_empresas where cnpj = x.empresa_cnpj;
  select * into c from public.certificados where cnpj = x.empresa_cnpj;
  if x.tipo = 'ciencia' then
    select coalesce(jsonb_agg(p.chave), '[]') into v_chaves from (select chave from public.notas_pendentes_ciencia(e.cnpj) limit 20) p;
  elsif x.tipo = 'confirmacao' then
    select coalesce(jsonb_agg(p.chave), '[]') into v_chaves from public.notas_pendentes_confirmacao(e.cnpj) p;
  elsif x.tipo = 'chave' then
    select coalesce(jsonb_agg(p.chave), '[]') into v_chaves from public.notas_pendentes_chave(e.cnpj) p;
  end if;
  return jsonb_build_object('execucao', to_jsonb(x),
    'empresa', jsonb_build_object('cnpj', e.cnpj, 'nome', e.nome, 'ult_nsu', e.ult_nsu, 'uf', e.uf, 'lacunas', e.lacunas),
    'chaves', coalesce(v_chaves, '[]'),
    'certificado', (select decrypted_secret from vault.decrypted_secrets where name = c.cofre));
end $function$;

create or replace function public.cte_worker_pegar(p_segredo text, p_execucao uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'vault'
as $function$
declare x public.cte_execucoes; e public.cte_empresas; c public.certificados;
begin
  perform public.notas_conferir_segredo(p_segredo);
  update public.cte_execucoes set status = 'rodando', inicio = now()
  where id = p_execucao and status = 'na_fila' returning * into x;
  if x.id is null then return null; end if;
  select * into e from public.cte_empresas where cnpj = x.empresa_cnpj;
  c := public.nfse_certificado(e.cnpj);
  return jsonb_build_object(
    'execucao', jsonb_build_object('id', x.id, 'origem', x.origem),
    'empresa', jsonb_build_object('cnpj', e.cnpj, 'nome', e.nome, 'ult_nsu', e.ult_nsu, 'uf', e.uf, 'lacunas', e.lacunas),
    'cert_cnpj', c.cnpj,
    'certificado', (select decrypted_secret from vault.decrypted_secrets where name = c.cofre));
end $function$;
