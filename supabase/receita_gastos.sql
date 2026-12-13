-- Gastos com o SERPRO (Integra Contador) para a página /receita/gastos (13/12/2026, pedido do dono: "um local pra ver
-- tudo que já gastei e quanto está sendo gasto, profissional, com gráficos"; prévia A com o medidor da prévia B).
-- Uma leitura só, leve: as chamadas pagas agrupadas por dia × empresa × serviço × origem (a tela filtra o período),
-- as grátis por dia, as últimas chamadas, o teto de cada empresa e a média diária da rotina automática.
create or replace function public.receita_gastos()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ini date := public.receita_ciclo_inicio();
begin
  if not public.receita_pode_ver(auth.uid()) then raise exception 'Sem acesso à Receita' using errcode = '42501'; end if;
  return jsonb_build_object(
    'agora', now(),
    'hoje', (now() at time zone 'America/Sao_Paulo')::date,
    'ciclo_inicio', v_ini,
    'empresas', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', r.id,
        'nome', coalesce((select f.apelido from public.fiscal_empresas f where f.raiz = r.id and substr(f.cnpj, 9, 4) = '0001' limit 1), r.id),
        'teto', r.orcamento_ciclo, 'limite_dia', r.limite_diario_cobradas,
        'no_ciclo', (select count(*) from public.receita_chamadas k where k.empresa_id = r.id and k.ambiente = 'producao' and k.cobrada
                       and k.categoria = 'consulta' and k.created_at >= v_ini::timestamp at time zone 'America/Sao_Paulo')
      ) order by r.id), '[]') from public.receita_empresas r where r.producao_ligada),
    -- pagas: [dia, empresa, sistema/serviço, origem, quantidade, valor]
    'pagas', (select coalesce(jsonb_agg(jsonb_build_array(d, e, s, o, n, v) order by d), '[]') from (
        select (k.created_at at time zone 'America/Sao_Paulo')::date d, k.empresa_id e, k.id_sistema || '/' || k.id_servico s,
               coalesce(x.origem, 'site') o, count(*) n, sum(k.custo) v
          from public.receita_chamadas k left join public.receita_execucoes x on x.id = k.execucao_id
         where k.ambiente = 'producao' and k.cobrada
         group by 1, 2, 3, 4) a),
    -- grátis: [dia, empresa, quantidade]
    'gratis', (select coalesce(jsonb_agg(jsonb_build_array(d, e, n) order by d), '[]') from (
        select (created_at at time zone 'America/Sao_Paulo')::date d, empresa_id e, count(*) n
          from public.receita_chamadas where ambiente = 'producao' and not cobrada group by 1, 2) b),
    'ultimas', (select coalesce(jsonb_agg(jsonb_build_object('em', k.created_at, 'empresa', k.empresa_id,
        's', k.id_sistema || '/' || k.id_servico, 'custo', k.custo, 'cobrada', k.cobrada, 'http', k.http_status,
        'origem', coalesce(x.origem, 'site'), 'estimado', k.codigo like 'estimado%') order by k.id desc), '[]')
        from (select * from public.receita_chamadas where ambiente = 'producao' order by id desc limit 40) k
        left join public.receita_execucoes x on x.id = k.execucao_id),
    'rodando', (select count(*) from public.receita_execucoes where ambiente = 'producao' and status in ('na_fila', 'rodando')
                  and created_at > now() - interval '5 minutes'),
    'fila', (select count(*) from public.receita_varredura where enviado_em is null),
    'rotinas', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'quando', quando, 'ligada', ligada,
        'ultima_vez', ultima_vez) order by ordem), '[]') from public.receita_rotinas)
  );
end $$;
revoke all on function public.receita_gastos() from public, anon;
grant execute on function public.receita_gastos() to authenticated;
