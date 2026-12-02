-- Compras: só entra na lista o que a pessoa pediu (02/12/2026, regra do dono: "não pode colocar na lista o que
-- não foi solicitado pelo responsável"). A média de 4 semanas nunca vira quantidade: item sem quantidade no pedido
-- fica com a quantidade que já tem (em branco para quem pediu dizer) e o % da semana só multiplica o que foi pedido.
create or replace function public.compras_recalcular_semana(p_semana uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_pct numeric; v_fator numeric; v_n int; v_listas int; v_antes numeric; v_depois numeric;
begin
  select coalesce(aumento_pct, 0) into v_pct from public.compras_semanas where id = p_semana and status = 'aberta';
  if v_pct is null then raise exception 'A semana já foi fechada.'; end if;
  v_fator := 1 + v_pct / 100;
  update public.compras_itens i set base_tipo = 'pedido'
  from public.compras_listas l
  where l.id = i.lista_id and l.semana_id = p_semana and i.base_tipo is null;

  drop table if exists _rec;
  create temp table _rec on commit drop as
  select i.id, i.lista_id, i.qtd, i.preco, i.qtd_sugerida antiga, i.projecao proj_antiga,
         public.compras_arred(i.media_4s * v_fator, i.unidade) nova_proj,
         case when i.qtd_pedida is null then i.qtd_sugerida
              when v_pct = 0 then i.qtd_pedida
              else public.compras_arred(i.qtd_pedida * v_fator, i.unidade, false) end sug
  from public.compras_itens i
  join public.compras_listas l on l.id = i.lista_id
  where l.semana_id = p_semana and public.compras_lista_ativa(l.status) and not i.removido
    and l.id not in (select public.compras_listas_com_pedido(p_semana));

  select coalesce(sum(coalesce(qtd, 0) * coalesce(preco, 0)), 0) into v_antes from _rec;
  with up as (
    update public.compras_itens i set
      projecao = coalesce(r.nova_proj, i.projecao),
      qtd_sugerida = r.sug,
      qtd = case when i.qtd is not distinct from r.antiga then r.sug else i.qtd end,
      atualizado_em = now()
    from _rec r
    where i.id = r.id and (r.proj_antiga is distinct from coalesce(r.nova_proj, r.proj_antiga) or r.antiga is distinct from r.sug)
    returning i.lista_id
  )
  select count(*), count(distinct lista_id) into v_n, v_listas from up;
  select coalesce(sum(coalesce(i.qtd, 0) * coalesce(i.preco, 0)), 0) into v_depois
  from public.compras_itens i where i.id in (select id from _rec);
  return jsonb_build_object('pct', v_pct, 'itens', v_n, 'listas', v_listas, 'total_antes', round(v_antes, 2), 'total_depois', round(v_depois, 2));
end $function$;
