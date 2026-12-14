-- Consulta por chave com chaves escolhidas à mão (diagnóstico), 14/12/2026.
-- notas_execucoes.parametros = {"chaves": ["<44 dígitos>", ...]} (até 5) num pedido tipo 'chave' faz a rota
-- /api/notas perguntar à SEFAZ (consChNFe) só por essas notas e guardar a resposta em resultado.respostas.
-- Usado para ver por que o Ambiente Nacional respondia 137 ao J B Gaspar e à LN Food Service para NF-e
-- que os CT-e mostram destinadas a elas (o controle com a Brasico77 0002 deu 138).
-- Pedido (no SQL Editor): insert em notas_execucoes (empresa_cnpj, tipo 'chave', origem 'diagnostico', parametros)
-- e net.http_post para /api/notas com o segredo notas_segredo, como em notas_pedir.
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
  elsif x.tipo = 'chave' and jsonb_typeof(x.parametros->'chaves') = 'array' then
    select coalesce(jsonb_agg(k), '[]') into v_chaves
    from (select k from jsonb_array_elements_text(x.parametros->'chaves') k where k ~ '^[0-9]{44}$' limit 5) s;
  elsif x.tipo = 'chave' then
    select coalesce(jsonb_agg(p.chave), '[]') into v_chaves from public.notas_pendentes_chave(e.cnpj) p;
  end if;
  return jsonb_build_object('execucao', to_jsonb(x),
    'empresa', jsonb_build_object('cnpj', e.cnpj, 'nome', e.nome, 'ult_nsu', e.ult_nsu, 'uf', e.uf, 'lacunas', e.lacunas),
    'chaves', coalesce(v_chaves, '[]'),
    'certificado', (select decrypted_secret from vault.decrypted_secrets where name = c.cofre));
end $function$;
