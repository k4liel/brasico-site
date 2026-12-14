-- Escala: trava do empréstimo entre as casas (14/12/2026, pedido do dono)
-- Caso: em 13/12, ao montar a semana do Cicchetti Centro, o líder de lá marcou "SV" sem horário nos dias do
-- Victor (emprestado ao Sempre Vivo) e apagou os horários e as folgas que o Sempre Vivo tinha montado.
-- Regra: quem NÃO lidera a casa onde a pessoa está emprestada no dia não pode trocar o que essa casa montou
-- (horário ou folga) por um dia da mesma casa sem horário. O dia fica como está e não entra na contagem
-- devolvida (a tela compara e avisa). Continua livre: devolver o dia (T, F… na origem tira o empréstimo),
-- mandar para outra casa, ou marcar a casa com horário. Sócios (veem todos os grupos) não são travados.

create or replace function public.escala_gravar(p_itens jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v jsonb; v_grupos uuid[] := public.escala_grupos_do(auth.uid()); v_antes jsonb; v_n int := 0; v_cod text; v_ant text;
  v_cli bigint; v_pes bigint; v_dia date; v_comp bigint; v_nome text; v_escolhida bigint; v_atual bigint; v_hora boolean;
  v_emp text; v_emp_antes text;
begin
  for v in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_cli := (v->>'cliente_id')::bigint; v_pes := (v->>'pessoa_id')::bigint; v_dia := (v->>'dia')::date;
    v_cod := coalesce(v->>'codigo', '');
    select to_jsonb(e) - 'atualizado_em' - 'atualizado_por' into v_antes from public.escala_planejada e
    where e.cliente_id = v_cli and e.pessoa_id = v_pes and e.dia = v_dia;
    v_ant := coalesce(v_antes->>'codigo', '');
    v_emp_antes := coalesce(nullif(v_antes->>'emprestado_para', ''), public.escala_local_do_codigo(v_ant));
    v_emp := nullif(v->>'emprestado_para', '');
    if v_emp is not null and public.escala_codigo_do_local(v_emp) is null then
      raise exception 'Casa desconhecida: %.', v_emp using errcode = 'P0001';
    end if;
    if v_emp is not null and v_cod = 'T' then v_cod := public.escala_codigo_do_local(v_emp); end if;
    if v_cod = '' then v_emp := null; end if;
    v_emp := coalesce(public.escala_local_do_codigo(v_cod), v_emp);
    if not exists (select 1 from public.escala_membros m where m.cliente_id = v_cli and m.pessoa_id = v_pes and m.grupo_id = any(v_grupos)) then
      if not (v_emp_antes is not null and v_emp is not distinct from v_emp_antes
              and exists (select 1 from public.escala_grupos g where g.id = any(v_grupos) and g.local = v_emp_antes)) then
        raise exception 'Sem permissão para mudar a escala desta pessoa.' using errcode = '42501';
      end if;
    end if;
    -- Trava do empréstimo: a casa de origem não apaga o horário ou a folga que a casa de destino montou
    if v_emp_antes is not null and v_emp is not distinct from v_emp_antes
       and v_cod = public.escala_codigo_do_local(v_emp_antes)
       and nullif(v->>'entrada', '') is null
       and (nullif(v_antes->>'entrada', '') is not null or (v_ant <> '' and public.escala_local_do_codigo(v_ant) is null))
       and not exists (select 1 from public.escala_grupos g where g.id = any(v_grupos) and g.local = v_emp_antes) then
      continue;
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
          and (c.feriado is null or c.feriado <= v_dia + 30)
        for update;
        if v_comp is null then
          raise exception 'Essa compensa não está mais em aberto (ou o feriado é mais de 30 dias depois de %). Abra o bloquinho de novo.', to_char(v_dia, 'DD/MM') using errcode = 'P0001';
        end if;
      else
        select c.id into v_comp from public.escala_compensas c
        where c.cliente_id = v_cli and c.pessoa_id = v_pes and c.situacao = 'aberta' and (c.feriado is null or c.feriado <= v_dia + 30)
        order by coalesce(c.feriado, c.criado_em::date), c.id limit 1 for update;
      end if;
      if v_comp is null then
        select coalesce((select nome from public.rhid_pessoas where cliente_id = v_cli and id = v_pes), (select nome from public.escala_extras where v_cli = 0 and id = v_pes), '') into v_nome;
        raise exception 'Sem compensa em aberto para % em %: marque antes o feriado trabalhado.', initcap(split_part(v_nome, ' ', 1)), to_char(v_dia, 'DD/MM') using errcode = 'P0001';
      end if;
      update public.escala_compensas set situacao = 'usada', usada_dia = v_dia, atualizado_em = now(), atualizado_por = auth.uid() where id = v_comp;
    end if;
    v_hora := v_cod = 'T' or public.escala_local_do_codigo(v_cod) is not null;
    insert into public.escala_planejada as e (cliente_id, pessoa_id, dia, codigo, entrada, saida, intervalo, obs, posto, origem, atualizado_por, emprestado_para)
    values (v_cli, v_pes, v_dia, v_cod,
      case when v_hora then nullif(v->>'entrada', '') end, case when v_hora then nullif(v->>'saida', '') end,
      case when v_hora then nullif(v->>'intervalo', '') end, coalesce(v->>'obs', ''),
      case when v_cod = 'T' then coalesce(v->>'posto', '') else '' end, 'manual', auth.uid(), v_emp)
    on conflict (cliente_id, pessoa_id, dia) do update set
      codigo = excluded.codigo, entrada = excluded.entrada, saida = excluded.saida, intervalo = excluded.intervalo, posto = excluded.posto,
      obs = case when v ? 'obs' then excluded.obs else e.obs end, origem = 'manual', atualizado_em = now(), atualizado_por = auth.uid(),
      emprestado_para = excluded.emprestado_para;
    insert into public.escala_planejada_historico (cliente_id, pessoa_id, dia, antes, depois, por)
    values (v_cli, v_pes, v_dia, v_antes, v, auth.uid());
    v_n := v_n + 1;
  end loop;
  return v_n;
end $function$;
