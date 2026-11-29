-- Empréstimo de pessoas entre as casas na escala (29/11/2026, pedido do dono: "locomover pessoas para os
-- diferentes pontos da empresa").
-- Na escala de origem, o dia marcado com o código de outra casa (CC = Cicchetti Centro, FL = Filha da Lua,
-- SV = Sempre Vivo) faz a pessoa aparecer, nesses dias, na escala da casa de destino. Quem lidera um grupo da
-- casa de destino vê a pessoa e põe o horário do dia (entrada, saída e descanso). O código continua o da outra
-- casa: a escala de origem mostra "FL 08:00–16:00", a de destino mostra o horário, e só a origem devolve a
-- pessoa (troca o código). Um registro só por pessoa e dia (escala_planejada), então as horas e as regras da
-- lei continuam certas nas duas escalas.

-- Em qual local (escala_grupos.local) a pessoa trabalha nos dias com o código de outra casa
create or replace function public.escala_local_do_codigo(p_codigo text)
returns text language sql immutable as $$
  select case p_codigo when 'CC' then 'Cicchetti Pipa' when 'FL' then 'Filha da Lua' when 'SV' then 'Sempre Vivo' end
$$;

-- Gravar: além de quem lidera o grupo da pessoa, quem lidera um grupo da casa de destino muda o horário dos dias
-- emprestados (só o horário: o código fica o mesmo). O horário agora também se guarda nos dias de outra casa.
create or replace function public.escala_gravar(p_itens jsonb)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare v jsonb; v_grupos uuid[] := public.escala_grupos_do(auth.uid()); v_antes jsonb; v_n int := 0; v_cod text; v_ant text;
  v_cli bigint; v_pes bigint; v_dia date; v_comp bigint; v_nome text; v_escolhida bigint; v_atual bigint; v_hora boolean;
begin
  for v in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_cli := (v->>'cliente_id')::bigint; v_pes := (v->>'pessoa_id')::bigint; v_dia := (v->>'dia')::date;
    v_cod := coalesce(v->>'codigo', '');
    select to_jsonb(e) - 'atualizado_em' - 'atualizado_por' into v_antes from public.escala_planejada e
    where e.cliente_id = v_cli and e.pessoa_id = v_pes and e.dia = v_dia;
    v_ant := coalesce(v_antes->>'codigo', '');
    if not exists (select 1 from public.escala_membros m where m.cliente_id = v_cli and m.pessoa_id = v_pes and m.grupo_id = any(v_grupos)) then
      -- A casa de destino: só o horário de um dia que a origem já marcou para ela
      if not (v_cod = v_ant and public.escala_local_do_codigo(v_cod) is not null
              and exists (select 1 from public.escala_grupos g where g.id = any(v_grupos) and g.local = public.escala_local_do_codigo(v_cod))) then
        raise exception 'Sem permissão para mudar a escala desta pessoa.' using errcode = '42501';
      end if;
    end if;
    v_escolhida := nullif(v->>'compensa_id', '')::bigint;
    if v_cod = 'DM' and extract(dow from v_dia) <> 0 then
      raise exception 'Domingo do mês só pode ser num domingo (%).', to_char(v_dia, 'DD/MM') using errcode = 'P0001';
    end if;
    v_atual := null;
    if v_ant = 'FC' then
      select id into v_atual from public.escala_compensas
      where cliente_id = v_cli and pessoa_id = v_pes and situacao = 'usada' and usada_dia = v_dia order by id limit 1;
    end if;
    if v_ant = 'FC' and (v_cod <> 'FC' or (v_escolhida is not null and v_escolhida is distinct from v_atual)) then
      update public.escala_compensas set situacao = 'aberta', usada_dia = null, atualizado_em = now(), atualizado_por = auth.uid()
      where cliente_id = v_cli and pessoa_id = v_pes and situacao = 'usada' and usada_dia = v_dia;
    end if;
    if v_cod = 'FC' and (v_ant <> 'FC' or (v_escolhida is not null and v_escolhida is distinct from v_atual)) then
      v_comp := null;
      if v_escolhida is not null then
        select c.id into v_comp from public.escala_compensas c
        where c.id = v_escolhida and c.cliente_id = v_cli and c.pessoa_id = v_pes and c.situacao = 'aberta'
          and (c.feriado is null or c.feriado <= v_dia)
        for update;
        if v_comp is null then
          raise exception 'Essa compensa não está mais em aberto (ou o feriado é depois de %). Abra o bloquinho de novo.', to_char(v_dia, 'DD/MM') using errcode = 'P0001';
        end if;
      else
        select c.id into v_comp from public.escala_compensas c
        where c.cliente_id = v_cli and c.pessoa_id = v_pes and c.situacao = 'aberta' and (c.feriado is null or c.feriado <= v_dia)
        order by coalesce(c.feriado, c.criado_em::date), c.id limit 1 for update;
      end if;
      if v_comp is null then
        select coalesce((select nome from public.rhid_pessoas where cliente_id = v_cli and id = v_pes), (select nome from public.escala_extras where v_cli = 0 and id = v_pes), '') into v_nome;
        raise exception 'Sem compensa em aberto para % em %: marque antes o feriado trabalhado.', initcap(split_part(v_nome, ' ', 1)), to_char(v_dia, 'DD/MM') using errcode = 'P0001';
      end if;
      update public.escala_compensas set situacao = 'usada', usada_dia = v_dia, atualizado_em = now(), atualizado_por = auth.uid() where id = v_comp;
    end if;
    -- Horário: no trabalho (T) e nos dias em outra casa (o horário que a casa de destino põe)
    v_hora := v_cod = 'T' or public.escala_local_do_codigo(v_cod) is not null;
    insert into public.escala_planejada as e (cliente_id, pessoa_id, dia, codigo, entrada, saida, intervalo, obs, posto, origem, atualizado_por)
    values (v_cli, v_pes, v_dia, v_cod,
      case when v_hora then nullif(v->>'entrada', '') end, case when v_hora then nullif(v->>'saida', '') end,
      case when v_hora then nullif(v->>'intervalo', '') end, coalesce(v->>'obs', ''),
      case when v_cod = 'T' then coalesce(v->>'posto', '') else '' end, 'manual', auth.uid())
    on conflict (cliente_id, pessoa_id, dia) do update set
      codigo = excluded.codigo, entrada = excluded.entrada, saida = excluded.saida, intervalo = excluded.intervalo, posto = excluded.posto,
      obs = case when v ? 'obs' then excluded.obs else e.obs end, origem = 'manual', atualizado_em = now(), atualizado_por = auth.uid();
    insert into public.escala_planejada_historico (cliente_id, pessoa_id, dia, antes, depois, por)
    values (v_cli, v_pes, v_dia, v_antes, v, auth.uid());
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;

-- Ler: quem a pessoa lidera + quem vem de outra casa trabalhar nas casas que ela lidera ("emprestados", com a
-- casa e o setor de origem). Dos emprestados vem a escala inteira do período (as regras olham os dias vizinhos);
-- a tela só deixa mudar os dias emprestados.
create or replace function public.escala_dados(p_de date, p_ate date)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_socio boolean := public.rhid_pode_ver(auth.uid()); v_grupos uuid[] := public.escala_grupos_do(auth.uid());
  v_inicio date := '2026-11-01'; v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_locais text[];
begin
  if not v_socio and cardinality(v_grupos) = 0 then raise exception 'Sem acesso à escala' using errcode = '42501'; end if;
  if p_ate < p_de or p_ate - p_de > 75 then raise exception 'Período inválido (até 75 dias).'; end if;
  select coalesce(array_agg(distinct local), '{}') into v_locais from public.escala_grupos where id = any(v_grupos);
  return (
    with proprios as (
      select m.cliente_id, m.pessoa_id, m.grupo_id from public.escala_membros m
      join public.rhid_pessoas p on p.cliente_id = m.cliente_id and p.id = m.pessoa_id and p.situacao = 1 and p.presente
      where m.grupo_id = any(v_grupos)
        and not exists (select 1 from public.rhid_escala_ordem f where f.cliente_id = m.cliente_id and f.pessoa_id = m.pessoa_id and f.fora_da_escala is not null)
      union all
      select m.cliente_id, m.pessoa_id, m.grupo_id from public.escala_membros m
      join public.escala_extras e on m.cliente_id = 0 and e.id = m.pessoa_id and e.situacao = 'na_escala'
      where m.grupo_id = any(v_grupos)
    ),
    emprestados as (
      select distinct e.cliente_id, e.pessoa_id, m.grupo_id, public.escala_local_do_codigo(e.codigo) as destino, g.local as origem_local, g.setor as origem_setor
      from public.escala_planejada e
      join public.escala_membros m on m.cliente_id = e.cliente_id and m.pessoa_id = e.pessoa_id
      join public.escala_grupos g on g.id = m.grupo_id
      where e.dia between p_de and p_ate and e.codigo in ('CC', 'FL', 'SV')
        and public.escala_local_do_codigo(e.codigo) = any(v_locais)
        and public.escala_local_do_codigo(e.codigo) <> g.local
    ),
    membros as (
      select cliente_id, pessoa_id, grupo_id from proprios
      union
      select cliente_id, pessoa_id, grupo_id from emprestados
    )
    select jsonb_build_object(
      'socio', v_socio,
      'grupos', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'nome', g.nome, 'local', g.local, 'setor', g.setor, 'ordem', g.ordem, 'fixo', g.fixo, 'postos', g.postos,
          'lideres', (select coalesce(jsonb_agg(jsonb_build_object('pessoa_id', o.id, 'nome', o.nome, 'usuario', split_part(coalesce(o.email, ''), '@', 1)) order by o.nome), '[]')
                      from public.operacao_pessoas o where o.ativo and (exists (select 1 from public.escala_lideres l where l.pessoa_id = o.id and l.grupo_id = g.id and l.arquivado_em is null)
                        or exists (select 1 from public.escala_lideres_locais ll where ll.pessoa_id = o.id and ll.local = g.local and ll.arquivado_em is null))))
          order by g.local, g.setor), '[]')
        from public.escala_grupos g where g.id = any(v_grupos)),
      'emprestados', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', x.cliente_id, 'pessoa_id', x.pessoa_id, 'destino', x.destino,
          'origem_local', x.origem_local, 'origem_setor', x.origem_setor)), '[]') from emprestados x),
      'pessoas', (select coalesce(jsonb_agg(x.j order by x.nome), '[]') from (
        select p.nome, jsonb_build_object(
          'cliente_id', p.cliente_id, 'id', p.id, 'nome', p.nome, 'grupo_id', m.grupo_id,
          'cargo', coalesce(c.nome, ''), 'apelido', (select nullif(a.apelido, '') from public.escala_apelidos a where a.cliente_id = p.cliente_id and a.pessoa_id = p.id), 'admissao', p.admissao, 'posicao', o.posicao,
          'saldo_banco', case when not v_socio then null else (select d.saldo_banco from public.rhid_dias d where d.cliente_id = p.cliente_id and d.pessoa_id = p.id
                          and d.dia <= v_hoje and d.saldo_banco is not null order by d.dia desc limit 1) end,
          'comp_creditos', (select count(*) from public.rhid_dias d where v_socio and d.cliente_id = p.cliente_id and d.pessoa_id = p.id
                            and d.feriado and d.dia >= v_inicio and jsonb_array_length(d.batidas) > 0),
          'comp_debitos', (select count(*) from public.escala_planejada e where e.cliente_id = p.cliente_id and e.pessoa_id = p.id
                           and e.codigo = 'FC' and e.dia >= v_inicio),
          'comp_ajuste', (select coalesce(sum(a.dias), 0) from public.escala_compensacoes_ajustes a where a.cliente_id = p.cliente_id and a.pessoa_id = p.id),
          'afastado', (select coalesce(jt.nome, j.texto, 'Afastado') from public.rhid_justificativas j
                       left join public.rhid_justificativa_tipos jt on jt.cliente_id = j.cliente_id and jt.id = j.tipo_id
                       where j.cliente_id = p.cliente_id and j.pessoa_id = p.id and coalesce(j.aprovacao, 2) = 2
                         and (j.inicio at time zone 'America/Fortaleza')::date <= v_hoje
                         and (j.fim at time zone 'America/Fortaleza')::date >= v_hoje
                         and public.rhid_tipo_afasta(coalesce(jt.nome, j.texto))
                       order by j.inicio desc limit 1)) j
        from membros m
        join public.rhid_pessoas p on p.cliente_id = m.cliente_id and p.id = m.pessoa_id
        left join public.rhid_cargos c on c.cliente_id = p.cliente_id and c.id = p.cargo_id
        left join public.rhid_escala_ordem o on o.cliente_id = p.cliente_id and o.pessoa_id = p.id
        where m.cliente_id <> 0
        union all
        select e.nome, jsonb_build_object(
          'cliente_id', 0, 'id', e.id, 'nome', e.nome, 'grupo_id', m.grupo_id, 'cargo', e.cargo, 'apelido', (select nullif(a.apelido, '') from public.escala_apelidos a where a.cliente_id = 0 and a.pessoa_id = e.id), 'posicao', e.posicao, 'saldo_banco', null,
          'comp_creditos', 0,
          'comp_debitos', (select count(*) from public.escala_planejada x where x.cliente_id = 0 and x.pessoa_id = e.id and x.codigo = 'FC' and x.dia >= v_inicio),
          'comp_ajuste', (select coalesce(sum(a.dias), 0) from public.escala_compensacoes_ajustes a where a.cliente_id = 0 and a.pessoa_id = e.id),
          'afastado', null, 'fora_do_ponto', true, 'equipe', e.equipe)
        from membros m join public.escala_extras e on m.cliente_id = 0 and e.id = m.pessoa_id
      ) x),
      'real', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', d.cliente_id, 'pessoa_id', d.pessoa_id, 'dia', d.dia,
          'horario', d.horario, 'folga', d.folga, 'feriado', d.feriado, 'falta', d.falta, 'justificado', d.justificado,
          'minutos_trabalhados', d.minutos_trabalhados, 'minutos_atraso', d.minutos_atraso, 'alerta', d.alerta,
          'batidas', (select coalesce(jsonb_agg(b) filter (where coalesce(b->>'classificacao', '') <> 'F'), '[]') from jsonb_array_elements(d.batidas) b))), '[]')
        from public.rhid_dias d join membros m on m.cliente_id = d.cliente_id and m.pessoa_id = d.pessoa_id
        where d.dia between p_de and p_ate),
      'planejada', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', e.cliente_id, 'pessoa_id', e.pessoa_id, 'dia', e.dia,
          'codigo', e.codigo, 'entrada', e.entrada, 'saida', e.saida, 'intervalo', e.intervalo, 'obs', e.obs, 'posto', e.posto, 'origem', e.origem,
          'atualizado_em', e.atualizado_em)), '[]')
        from public.escala_planejada e join membros m on m.cliente_id = e.cliente_id and m.pessoa_id = e.pessoa_id
        where e.dia between p_de and p_ate and e.codigo <> ''),
      'feriados', (select coalesce(jsonb_agg(f order by f), '[]') from public.escala_feriados_de(p_de, p_ate) f)
    )
  );
end $function$;
