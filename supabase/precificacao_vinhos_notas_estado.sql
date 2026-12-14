-- Precificação · vinhos das notas por estado (14/12/2026, pedido do dono: "deixar disponível em Natal os vinhos
-- das notas de Natal e na Paraíba os da Paraíba, para não confundir"). Antes a função juntava as NF-e de todas as
-- empresas; desde que as notas da LN Food Service (Cicchetti João Pessoa, PB) entraram, os vinhos de lá apareciam
-- na aba RN. Agora o estado vem de notas_empresas.uf (24 = RN, 25 = PB) e cada vinho diz qual casa comprou.
drop function if exists public.precificacao_vinhos_notas(int);

create or replace function public.precificacao_vinhos_notas(p_dias int default 365, p_regiao text default 'rn')
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_uf text := case p_regiao when 'rn' then '24' when 'pb' then '25' end;
begin
  if not public.precificacao_pode(auth.uid()) then raise exception 'Só os sócios veem a precificação.'; end if;
  if v_uf is null then raise exception 'Região desconhecida: %', p_regiao; end if;
  return coalesce((
    with itens as (
      select i.descricao, n.emitente_cnpj, n.emitente_nome, n.emissao, i.unidade, i.quantidade,
             round((i.valor_total - coalesce(i.desconto, 0)) / nullif(i.quantidade, 0), 4) as custo,
             f.orig, f.v_ipi, f.v_prod, f.p_icms,
             case e.cnpj when '24021962000195' then 'Filha da Lua' when '24021962000276' then 'Cicchetti Pipa'
                         when '50639716000101' then 'Sempre Vivo'
                         else coalesce(substring(e.nome from '\(([^)]+)\)\s*$'), e.nome) end as empresa_nome
      from public.notas_itens i
      join public.notas n using (chave)
      join public.notas_empresas e on e.cnpj = n.empresa_cnpj and coalesce(e.uf, '24') = v_uf
      left join public.notas_itens_fiscal f on f.chave = i.chave and f.n_item = i.n_item
      where i.ncm like '2204%' and n.situacao is distinct from 'cancelada'
        and n.emissao > now() - make_interval(days => p_dias) and i.quantidade > 0
    ), ult as (
      select distinct on (descricao, emitente_cnpj) descricao, emitente_cnpj, emitente_nome, emissao, unidade, custo, orig,
             round(100 * v_ipi / nullif(v_prod, 0), 2) as ipi_pct, p_icms
      from itens order by descricao, emitente_cnpj, emissao desc
    ), tot as (
      select descricao, emitente_cnpj, sum(quantidade) as quantidade, count(*) as compras,
             array_agg(distinct empresa_nome order by empresa_nome) as casas
      from itens group by 1, 2
    )
    select jsonb_agg(jsonb_build_object(
      'descricao', u.descricao, 'emitente_cnpj', u.emitente_cnpj, 'emitente_nome', u.emitente_nome,
      'ultima', u.emissao, 'unidade', u.unidade, 'custo', u.custo, 'importado', u.orig in ('1', '2', '3', '8'),
      'ipi_pct', u.ipi_pct, 'icms_pct', u.p_icms, 'quantidade', t.quantidade, 'compras', t.compras,
      'casas', to_jsonb(t.casas))
      order by u.emissao desc)
    from ult u join tot t using (descricao, emitente_cnpj)
  ), '[]'::jsonb);
end $$;

revoke execute on function public.precificacao_vinhos_notas(int, text) from public, anon;
grant execute on function public.precificacao_vinhos_notas(int, text) to authenticated;

-- No mesmo dia os 13 vinhos da aba PB (digitados do orçamento de 08/12/2026) foram ligados aos itens da NF-e da LN
-- de 10/12/2026 (nota_descricao/nota_emitente, com o antes → depois em precificacao_historico); o custo não mudou.
