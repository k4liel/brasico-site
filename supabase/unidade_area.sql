-- Área da unidade (/unidade/<casa>; 21/12/2026, pedido do dono): o que a tela lê. Uma casa por vez, para as duas portas
-- (menu da Brasico e o endereço próprio do Cicchetti). Só leitura. Primeira linha de toda função: unidade_pode_ver; e o que é
-- dinheiro ainda confere o bloco do papel (unidade_ficha_blocos), porque unidade_pode_ver também aceita o papel funcionario.
-- Não abra a RLS de totvs_dias, notas ou indice_compras para a franquia: essas tabelas têm todas as casas e nomes de operador.

-- 1) PAINEL
create or replace function public.unidade_painel(p_unidade text, p_leve boolean default false)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_papel text; v_caixa text; v_corre date; v_primeira date; v_vendas jsonb; v_escala jsonb; v_ficha jsonb; v_pend jsonb;
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  v_papel := public.unidade_papel_de(public.acesso_usuario(), p_unidade);

  -- o dia de venda que ainda corre (em João Pessoa vira às 6h)
  select e.codigo, (now() at time zone 'America/Fortaleza' - make_interval(hours => coalesce(t.vira_dia_hora, 0)))::date into v_caixa, v_corre
  from public.unidade_ids_externos e join public.totvs_unidades t on t.id = e.codigo
  where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.ate is null and e.parte is distinct from 'producao' and t.loja is not null limit 1;
  v_corre := coalesce(v_corre, (now() at time zone 'America/Fortaleza')::date);

  if v_caixa is not null and 'vendas' = any(public.unidade_ficha_blocos(v_papel)) then
    select u.dia into v_primeira from public.totvs_dias u where u.unidade_id = v_caixa and u.total > 0 order by u.dia limit 1;
    with x as (select v_caixa caixa, v_corre corre, date_trunc('month', v_corre)::date mes, (date_trunc('month', v_corre) - interval '1 month')::date passado, v_primeira primeira),
    d as materialized (
      select t.dia, t.total, t.vendas, t.pessoas, t.atualizado_em, coalesce((t.resumo->>'servico')::numeric, 0) servico, coalesce((t.resumo->>'comida')::numeric, 0) comida,
             coalesce((t.resumo->>'bebida')::numeric, 0) bebida, coalesce((t.resumo->>'outros')::numeric, 0) outros
      from x join public.totvs_dias t on t.unidade_id = x.caixa and t.dia between least(x.passado, x.corre - 27) and x.corre
      where t.status is distinct from 'sem_movimento' and t.total > 0
    ), per (nome, de, ate) as (
      select v.* from x cross join lateral (values ('dia', corre, corre), ('dia_semana_passada', corre - 7, corre - 7),
        ('semana', date_trunc('week', corre)::date, corre), ('semana_passada', date_trunc('week', corre)::date - 7, corre - 7),
        ('mes', mes, corre), ('mes_passado', passado, least(passado + (corre - mes), mes - 1))) v
    ), som as (
      select p.nome, jsonb_build_object('de', p.de, 'ate', p.ate, 'total', coalesce(sum(d.total), 0), 'servico', coalesce(sum(d.servico), 0),
          'sem_servico', coalesce(sum(d.total - d.servico), 0), 'comida', coalesce(sum(d.comida), 0), 'bebida', coalesce(sum(d.bebida), 0), 'outros', coalesce(sum(d.outros), 0),
          'contas', coalesce(sum(d.vendas), 0), 'pessoas', coalesce(sum(d.pessoas), 0), 'por_pessoa', round(sum(d.total) / nullif(sum(d.pessoas), 0), 2),
          'dias_com_venda', count(d.dia), 'completo', coalesce(p.de >= x.primeira, false)) j
      from per p cross join x left join d on d.dia between p.de and p.ate group by p.nome, p.de, p.ate, x.primeira
    )
    select (select jsonb_object_agg(nome, j) from som) || jsonb_build_object('dia_aberto', true, 'primeira_venda', x.primeira, 'lida_em', (select max(atualizado_em) from d),
      'dias', (select jsonb_agg(jsonb_build_object('dia', g::date, 'total', coalesce(d.total, 0), 'pessoas', coalesce(d.pessoas, 0), 'antes_de_abrir', coalesce(g::date < x.primeira, true)) order by g)
               from generate_series((x.corre - 13)::timestamp, x.corre::timestamp, interval '1 day') g left join d on d.dia = g::date))
      into v_vendas from x;
  end if;

  -- só números por setor, sem nome
  with esc as (
    select case when g.local = l.codigo then g.setor else 'De outras casas' end setor, e.codigo, e.entrada
    from public.unidade_ids_externos l
    join public.escala_planejada e on e.dia = v_corre and e.codigo <> ''
    join public.escala_membros m on m.cliente_id = e.cliente_id and m.pessoa_id = e.pessoa_id
    join public.escala_grupos g on g.id = m.grupo_id
    where l.sistema = 'escala_local' and l.unidade_id = p_unidade and l.ate is null
      and coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo), g.local) = l.codigo
  ), escs as (
    select setor, count(*) filter (where codigo in ('T','TR','FX','VN','HO','CC','FL','SV','JP')) trabalham, count(*) filter (where codigo in ('F','DM','FC','BH')) folgam,
           min(entrada) filter (where codigo = 'T') primeira_entrada from esc group by setor
  )
  select jsonb_build_object('dia', v_corre, 'trabalham', coalesce(sum(s.trabalham), 0), 'folgam', coalesce(sum(s.folgam), 0), 'setores', coalesce(jsonb_agg(to_jsonb(s) order by s.setor), '[]'))
    into v_escala from escs s;

  if not p_leve then
    v_ficha := public.unidade_ficha(p_unidade);   -- uma conta só: as pendências são as da ficha
    select jsonb_build_object('acao', count(*) filter (where y->>'grupo' = 'acao'), 'vence', count(*) filter (where y->>'grupo' = 'vence'), 'falta', count(*) filter (where y->>'grupo' = 'falta'),
        'primeiras', coalesce(jsonb_agg(jsonb_build_object('chave', y->>'chave', 'bloco', y->>'bloco', 'grupo', y->>'grupo', 'gravidade', y->>'gravidade', 'titulo', y->>'titulo', 'data', y->'data') order by o) filter (where o <= 5), '[]'))
      into v_pend from jsonb_array_elements(coalesce(v_ficha->'pendencias', '[]')) with ordinality w(y, o);
  end if;

  return jsonb_build_object('unidade', p_unidade, 'papel', v_papel, 'gerada_em', now(), 'dia', v_corre, 'vendas', v_vendas, 'escala', v_escala)
    || case when p_leve then '{}'::jsonb else jsonb_build_object('pendencias', v_pend, 'feriado', v_ficha#>'{feriados,proximo}') end;
end $$;
revoke execute on function public.unidade_painel(text, boolean) from public, anon, authenticated;
grant execute on function public.unidade_painel(text, boolean) to authenticated;

-- 2) VENDAS
create or replace function public.unidade_vendas(p_unidade text, p_de date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path to 'public' set work_mem to '8MB' as $$
declare v_caixa text; v_corre date; v_primeira date; v_ate date; v_de_ant date; v_ate_ant date; v_fim_mes date; v jsonb;
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  if not coalesce('vendas' = any(public.unidade_ficha_blocos(public.unidade_papel_de(public.acesso_usuario(), p_unidade))), false) then
    raise exception 'Seu acesso não inclui as vendas.' using errcode = '42501'; end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 92 then raise exception 'Escolha um período de até 93 dias.'; end if;

  select e.codigo, (now() at time zone 'America/Fortaleza' - make_interval(hours => coalesce(t.vira_dia_hora, 0)))::date into v_caixa, v_corre
  from public.unidade_ids_externos e join public.totvs_unidades t on t.id = e.codigo
  where e.sistema = 'totvs' and e.unidade_id = p_unidade and e.ate is null and e.parte is distinct from 'producao' and t.loja is not null limit 1;
  if v_caixa is null then return jsonb_build_object('unidade', p_unidade, 'sem_caixa', true); end if;
  if p_de > v_corre then raise exception 'O período ainda não começou.'; end if;
  v_ate := least(p_ate, v_corre);
  select u.dia into v_primeira from public.totvs_dias u where u.unidade_id = v_caixa and u.total > 0 order by u.dia limit 1;

  -- com o que comparar: mês inteiro pedido = mesmo trecho do mês anterior; até 7 dias = os mesmos dias da semana passada; senão, o período colado antes
  v_fim_mes := (date_trunc('month', p_de) + interval '1 month - 1 day')::date;
  if extract(day from p_de) = 1 and p_ate = v_fim_mes then
    v_de_ant := (p_de - interval '1 month')::date;
    v_ate_ant := case when v_ate = v_fim_mes then p_de - 1 else least(v_de_ant + (v_ate - p_de), p_de - 1) end;
  else
    v_de_ant := p_de - case when p_ate - p_de < 7 then 7 else p_ate - p_de + 1 end;
    v_ate_ant := v_de_ant + (v_ate - p_de);
  end if;

  with x as (select v_caixa caixa, p_de de, v_ate ate, v_de_ant de_ant, v_ate_ant ate_ant, v_primeira primeira),
  d as materialized (
    select t.dia, t.total, t.vendas, t.pessoas, t.resumo, t.produtos, t.pagamentos, t.garcons, t.atualizado_em, t.status
    from x join public.totvs_dias t on t.unidade_id = x.caixa and t.dia between x.de and x.ate where t.status is distinct from 'sem_movimento' and t.total > 0
  ), ant as (
    select sum(t.total) total, sum(t.total - coalesce((t.resumo->>'servico')::numeric, 0)) sem_servico, sum(t.pessoas) pessoas, count(*) dias
    from x join public.totvs_dias t on t.unidade_id = x.caixa and t.dia between x.de_ant and x.ate_ant where t.status is distinct from 'sem_movimento' and t.total > 0
  ), tot as (
    select coalesce(sum(total), 0) total, coalesce(sum((resumo->>'servico')::numeric), 0) servico, coalesce(sum((resumo->>'comida')::numeric), 0) comida, coalesce(sum((resumo->>'bebida')::numeric), 0) bebida,
           coalesce(sum((resumo->>'outros')::numeric), 0) outros, coalesce(sum((resumo->>'descontos')::numeric), 0) descontos, coalesce(sum((resumo->>'cortesias')::numeric), 0) cortesias,
           coalesce(sum((resumo->>'assinadas')::numeric), 0) assinadas, coalesce(sum((resumo->>'itens_cancelados')::numeric), 0) itens_cancelados,
           coalesce(sum(vendas), 0) contas, coalesce(sum(pessoas), 0) pessoas, count(*) dias, count(*) filter (where status = 'revisar') revisar, max(atualizado_em) lida_em from d
  ), pag as (
    select case when p->>'tipo' = 'assinada' then 'Assinada' when p->>'tipo' = 'cortesia' then 'Cortesia' when f ~ 'CR[EÉ]DITO' then 'Crédito' when f ~ 'D[EÉ]BITO' then 'Débito'
                when f ~ 'PIX' then 'Pix' when f ~ 'DINHEIRO' then 'Dinheiro' else 'Outras formas' end grupo, f forma, sum((p->>'valor')::numeric) valor, sum((p->>'vezes')::int) vezes
    from d, jsonb_array_elements(d.pagamentos) p, lateral (select upper(p->>'forma') f) z group by 1, 2
  ), pagg as (
    select grupo, sum(valor) valor, sum(vezes) vezes, jsonb_agg(jsonb_build_object('forma', forma, 'valor', valor, 'vezes', vezes) order by valor desc) formas from pag group by grupo
  ), prod as (
    select coalesce(p->>'codigo', p->>'nome') codigo, (array_agg(p->>'nome' order by d.dia desc))[1] nome, (array_agg(p->>'subgrupo' order by d.dia desc))[1] subgrupo, (array_agg(p->>'categoria' order by d.dia desc))[1] categoria,
           sum((p->>'quantidade')::numeric) quantidade, sum((p->>'valor')::numeric) valor from d, jsonb_array_elements(d.produtos) p group by 1
  ), gar as (
    select coalesce(nullif(g->>'codigo', '0'), md5(g->>'nome')) codigo, (array_agg(btrim(g->>'nome') order by d.dia desc))[1] nome,
           sum((g->>'valor')::numeric) valor, sum((g->>'itens')::numeric) itens, sum((g->>'vendas')::int) atendimentos, count(distinct d.dia) dias
    from d, jsonb_array_elements(d.garcons) g group by 1
  ), garc as (   -- só o primeiro nome; repetido no período ganha a inicial do último
    select g.*, case when nome = 'Sem atendente' then nome else initcap(split_part(nome, ' ', 1)) || case when count(*) over (partition by upper(split_part(nome, ' ', 1))) > 1 and nome ~ '\s'
             then ' ' || upper(left(regexp_replace(nome, '^.*\s', ''), 1)) || '.' else '' end end curto from gar g
  )
  select jsonb_build_object('unidade', p_unidade, 'de', x.de, 'ate', x.ate, 'dia_aberto', x.ate = v_corre, 'primeira_venda', x.primeira, 'lida_em', tot.lida_em,
    'totais', to_jsonb(tot) - 'lida_em' || jsonb_build_object('sem_servico', tot.total - tot.servico, 'por_pessoa', round(tot.total / nullif(tot.pessoas, 0), 2), 'por_conta', round(tot.total / nullif(tot.contas, 0), 2)),
    'anterior', jsonb_build_object('de', x.de_ant, 'ate', x.ate_ant, 'total', ant.total, 'sem_servico', ant.sem_servico, 'pessoas', ant.pessoas, 'dias', ant.dias, 'completo', coalesce(x.de_ant >= x.primeira, false)),
    'dias', (select coalesce(jsonb_agg(jsonb_build_object('dia', dia, 'total', total, 'sem_servico', total - coalesce((resumo->>'servico')::numeric, 0), 'comida', (resumo->>'comida')::numeric, 'bebida', (resumo->>'bebida')::numeric, 'contas', vendas, 'pessoas', pessoas) order by dia), '[]') from d),
    'pagamentos', (select coalesce(jsonb_agg(to_jsonb(p) order by valor desc), '[]') from pagg p),
    'produtos', (select coalesce(jsonb_agg(to_jsonb(p) order by valor desc, codigo), '[]') from (select * from prod order by valor desc, codigo limit 80) p),
    'produtos_total', (select count(*) from prod),
    'garcons', (select coalesce(jsonb_agg(jsonb_build_object('codigo', codigo, 'nome', curto, 'valor', valor, 'itens', itens, 'atendimentos', atendimentos, 'por_atendimento', round(valor / nullif(atendimentos, 0), 2), 'dias', dias) order by valor desc), '[]') from garc))
    into v from x, tot, ant;
  return v;
end $$;
revoke execute on function public.unidade_vendas(text, date, date) from public, anon, authenticated;
grant execute on function public.unidade_vendas(text, date, date) to authenticated;

-- 3) NOTAS DE COMPRA da casa, com o que veio em cada uma (até 366 dias)
create or replace function public.unidade_compras(p_unidade text, p_de date, p_ate date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb;
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  if not coalesce('fiscal' = any(public.unidade_ficha_blocos(public.unidade_papel_de(public.acesso_usuario(), p_unidade))), false) then
    raise exception 'Seu acesso não inclui as notas de compra.' using errcode = '42501'; end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 366 then raise exception 'Escolha um período de até um ano.'; end if;

  with n as materialized (
    select t.chave, (t.emissao at time zone 'America/Fortaleza')::date dia, t.emitente_nome, t.emitente_cnpj, t.valor, t.situacao, t.xml is not null tem_pdf
    from public.unidade_empresas e join public.notas t on t.empresa_cnpj = e.cnpj
    where e.unidade_id = p_unidade and e.papel = 'compra' and e.ate is null
      and t.emissao >= p_de::timestamp at time zone 'America/Fortaleza' and t.emissao < (p_ate + 1)::timestamp at time zone 'America/Fortaleza'
  ), i as materialized (
    select c.ref, c.categoria, c.tipo, bool_or(c.fornecedor_grupo) grupo, max(c.fornecedor_nome) fornecedor, count(*) itens, sum(c.gasto) gasto
    from public.indice_compras c where c.ref in (select chave from n) and c.ativo group by 1, 2, 3
  ), g as (
    select ref, sum(itens) itens, bool_or(grupo) grupo, max(fornecedor) fornecedor, (array_agg(tipo order by gasto desc))[1] tipo,
           jsonb_object_agg(categoria, gasto) categorias
    from (select ref, categoria, sum(itens) itens, bool_or(grupo) grupo, max(fornecedor) fornecedor, (array_agg(tipo order by gasto desc))[1] tipo, sum(gasto) gasto from i group by 1, 2) z group by ref
  ), cat as (
    select i.categoria, sum(i.gasto) valor, count(distinct i.ref) notas from i join n on n.chave = i.ref
    where n.situacao is distinct from 'cancelada' and i.tipo in ('compra', 'interna') group by 1
  )
  select jsonb_build_object('unidade', p_unidade, 'de', p_de, 'ate', p_ate,
    'categorias', (select coalesce(jsonb_agg(to_jsonb(cat) order by valor desc), '[]') from cat),
    'total', (select coalesce(sum(valor), 0) from cat),
    'notas', (select coalesce(jsonb_agg(jsonb_build_object('chave', n.chave, 'dia', n.dia, 'fornecedor', case when g.grupo then 'Produção' else coalesce(g.fornecedor, n.emitente_nome) end, 'do_grupo', coalesce(g.grupo, false),
        'valor', n.valor, 'situacao', n.situacao, 'itens', coalesce(g.itens, 0), 'tipo', g.tipo, 'categorias', coalesce(g.categorias, '{}'), 'pdf', n.tem_pdf) order by n.dia desc, n.valor desc), '[]')
      from n left join g on g.ref = n.chave))
    into v;
  return v;
end $$;
revoke execute on function public.unidade_compras(text, date, date) from public, anon, authenticated;
grant execute on function public.unidade_compras(text, date, date) to authenticated;

-- 4) Os itens de uma nota da casa
create or replace function public.unidade_compra_itens(p_unidade text, p_chave text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.unidade_pode_ver(p_unidade) then raise exception 'Você não tem acesso a esta casa.' using errcode = '42501'; end if;
  if not coalesce('fiscal' = any(public.unidade_ficha_blocos(public.unidade_papel_de(public.acesso_usuario(), p_unidade))), false) then
    raise exception 'Seu acesso não inclui as notas de compra.' using errcode = '42501'; end if;
  if not exists (select 1 from public.unidade_empresas e join public.notas t on t.empresa_cnpj = e.cnpj
                 where e.unidade_id = p_unidade and e.papel = 'compra' and e.ate is null and t.chave = p_chave) then
    raise exception 'Esta nota não é desta casa.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('item', c.item, 'descricao', c.descricao, 'categoria', c.categoria, 'grupo', c.grupo, 'quantidade', c.quantidade,
      'unidade', c.unidade, 'preco', c.preco, 'valor', c.gasto) order by c.item), '[]') from public.indice_compras c where c.ref = p_chave and c.ativo);
end $$;
revoke execute on function public.unidade_compra_itens(text, text) from public, anon, authenticated;
grant execute on function public.unidade_compra_itens(text, text) to authenticated;
