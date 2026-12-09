-- Câmara fria pelo conector (09/12/2026, pedido do dono: a Camila tem a área Câmara fria = editar,
-- mas o site não tem formulário de lançamento e as ferramentas do conector eram só dos sócios).
-- Agora quem tem a Câmara fria (estoque_pode) consulta pelo conector e quem pode editar lança
-- entradas, saídas e contagens (estoque_lancar) e desfaz os próprios lançamentos (estoque_desfazer).
-- A trava continua no banco: acesso_guarda('operacao', 'camara_fria') em estoque_movimentos.

alter table public.estoque_movimentos drop constraint estoque_movimentos_origem_check;
alter table public.estoque_movimentos add constraint estoque_movimentos_origem_check
  check (origem = any (array['tela', 'grupo', 'projeto', 'producao', 'conector']));

-- Quem pode lançar pelo conector: sócio/admin, Câmara fria = editar, ou quem já registrava (operacao_pessoas)
create or replace function public.estoque_pode_lancar(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.notas_pode_ver(p_user)
    or public.acesso_nivel('camara_fria', p_user) = 'editar'
    or exists (select 1 from public.operacao_pessoas
      where user_id = p_user and ativo and (registra_estoque or papel = 'estoque' or operacao_completa))
$$;
revoke execute on function public.estoque_pode_lancar(uuid) from public, anon;
grant execute on function public.estoque_pode_lancar(uuid) to authenticated;

create or replace function public.mcp_estoque_situacao(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from public.mcp_auth(p_token);
  if not public.estoque_pode(a.o_user) then raise exception 'Sem acesso à Câmara fria' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pode_lancar', public.estoque_pode_lancar(a.o_user),
    'itens', (select jsonb_agg(jsonb_build_object('id', s.item_id, 'nome', s.nome, 'unidade', s.unidade, 'pacote', s.pacote_nome,
        'pacote_tamanho', s.pacote_tamanho, 'saldo', s.saldo, 'contada_em', s.contada_em, 'minimo', s.minimo,
        'lotes', (select jsonb_agg(jsonb_build_object('validade', l.validade, 'quantidade', l.quantidade) order by l.validade nulls last)
          from public.estoque_lotes l where l.item_id = s.item_id and l.quantidade <> 0),
        'apelidos', (select apelidos from public.estoque_itens where id = s.item_id)) order by s.ordem, s.nome) from public.estoque_saldo s),
    'ultimos_lancamentos', (select jsonb_agg(jsonb_build_object('id', m.id, 'item', i.nome, 'tipo', m.tipo, 'quantidade', m.quantidade,
        'validade', m.validade, 'destino', m.destino, 'quando', m.quando, 'observacao', m.observacao,
        'meu', m.registrado_por = a.o_user) order by m.quando desc, m.id desc)
      from (select * from public.estoque_movimentos where not removido order by quando desc, id desc limit 40) m
      join public.estoque_itens i on i.id = m.item_id),
    'destinos_usados', (select jsonb_agg(d order by d) from (select distinct destino d from public.estoque_movimentos
      where tipo = 'saida' and not removido and destino is not null) x),
    'como_fazer', 'Lance com estoque_lancar (entrada, saida, contagem), sempre na unidade do item: pacotes × pacote_tamanho, só números inteiros. '
      || 'Entrada pede a validade da etiqueta (se a pessoa não disser, use 3 meses a partir do dia). Saída pede o destino com o nome exato que a pessoa disser (veja destinos_usados; nunca "outro") e sai do lote que vence primeiro se não disser a validade. '
      || 'Contagem substitui o saldo do item: mande um lote por validade (lista vazia = item zerado). Uma saída maior que o saldo é recusada: confira com a pessoa e, se o item acabou, faça uma contagem 0. '
      || 'Item que não existe na lista: avise, não invente. Errou? estoque_desfazer com o id (de ultimos_lancamentos). '
      || 'Não registre saídas lendo o grupo PEDIDOS/PRODUÇÃO por conta própria (fica para o futuro): lance só o que a pessoa pedir no chat.');
end $$;
revoke execute on function public.mcp_estoque_situacao(text) from public, authenticated;
grant execute on function public.mcp_estoque_situacao(text) to anon;

-- p_movimentos: [{item_id, tipo: entrada|saida|contagem, quantidade, validade, destino, observacao, data,
--                 lotes: [{quantidade, validade}] (só na contagem)}]
-- Tudo numa transação: se um falhar (ou deixar saldo negativo), nada entra.
create or replace function public.mcp_estoque_lancar(p_token text, p_movimentos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a record; m jsonb; l jsonb; v_item record; v_tipo text; v_qtd numeric; v_quando timestamptz;
  v_saldo numeric; v_n int; v_feitos jsonb := '[]';
begin
  select * into a from public.mcp_auth(p_token);
  if not public.estoque_pode_lancar(a.o_user) then
    raise exception 'Sem permissão para lançar na Câmara fria (é preciso a área Câmara fria = editar)' using errcode = '42501';
  end if;
  if jsonb_typeof(p_movimentos) <> 'array' or jsonb_array_length(p_movimentos) = 0 then raise exception 'Nada para lançar.'; end if;

  for m in select * from jsonb_array_elements(p_movimentos) loop
    select id, nome, unidade, ativo into v_item from public.estoque_itens where id = (m->>'item_id')::uuid;
    if v_item.id is null then raise exception 'Item não existe: %', m->>'item_id'; end if;
    v_tipo := m->>'tipo';
    -- dia sem hora = meio-dia de Fortaleza (como os lançamentos à mão); sem nada = agora
    v_quando := case when nullif(m->>'data', '') is null then now()
      else ((m->>'data')::date + time '12:00') at time zone 'America/Fortaleza' end;

    if v_tipo in ('entrada', 'saida') then
      v_qtd := (m->>'quantidade')::numeric;
      if v_qtd is null or v_qtd <= 0 then raise exception '%: informe a quantidade.', v_item.nome; end if;
      if v_tipo = 'saida' and coalesce(m->>'destino', '') = '' then raise exception '%: informe o destino da saída.', v_item.nome; end if;
      insert into public.estoque_movimentos (item_id, tipo, quantidade, validade, destino, origem, observacao, quando, registrado_por)
      values (v_item.id, v_tipo, v_qtd,
        case when v_tipo = 'entrada' then coalesce(nullif(m->>'validade', '')::date, (v_quando at time zone 'America/Fortaleza')::date + interval '3 months')::date
             else nullif(m->>'validade', '')::date end,
        case when v_tipo = 'saida' then trim(m->>'destino') end,
        'conector', nullif(trim(coalesce(m->>'observacao', '')), ''), v_quando, a.o_user);
      if v_tipo = 'saida' then
        select saldo into v_saldo from public.estoque_saldo where item_id = v_item.id;
        if coalesce(v_saldo, 0) < 0 then
          raise exception '%: a saída de % deixa o saldo negativo (há só % %). Confira; se acabou, faça uma contagem 0.',
            v_item.nome, v_qtd, v_saldo + v_qtd, v_item.unidade;
        end if;
      end if;
      v_feitos := v_feitos || jsonb_build_object('item', v_item.nome, 'tipo', v_tipo, 'quantidade', v_qtd, 'unidade', v_item.unidade);

    elsif v_tipo = 'contagem' then
      v_n := 0;
      for l in select * from jsonb_array_elements(coalesce(m->'lotes', '[]')) loop
        if coalesce((l->>'quantidade')::numeric, -1) < 0 then raise exception '%: quantidade inválida num lote.', v_item.nome; end if;
        if (l->>'quantidade')::numeric = 0 then continue; end if;
        insert into public.estoque_movimentos (item_id, tipo, quantidade, validade, origem, observacao, quando, registrado_por)
        values (v_item.id, 'contagem', (l->>'quantidade')::numeric, nullif(l->>'validade', '')::date, 'conector',
          nullif(trim(coalesce(m->>'observacao', '')), ''), v_quando, a.o_user);
        v_n := v_n + 1;
      end loop;
      if v_n = 0 then
        insert into public.estoque_movimentos (item_id, tipo, quantidade, origem, observacao, quando, registrado_por)
        values (v_item.id, 'contagem', 0, 'conector', nullif(trim(coalesce(m->>'observacao', '')), ''), v_quando, a.o_user);
      end if;
      v_feitos := v_feitos || jsonb_build_object('item', v_item.nome, 'tipo', 'contagem', 'lotes', v_n,
        'total', (select coalesce(sum((x->>'quantidade')::numeric), 0) from jsonb_array_elements(coalesce(m->'lotes', '[]')) x), 'unidade', v_item.unidade);
    else
      raise exception 'Tipo inválido: % (use entrada, saida ou contagem).', v_tipo;
    end if;
  end loop;

  return jsonb_build_object('lancados', v_feitos,
    'saldos', (select jsonb_agg(jsonb_build_object('item', s.nome, 'saldo', s.saldo, 'unidade', s.unidade))
      from public.estoque_saldo s where s.item_id in (select (x->>'item_id')::uuid from jsonb_array_elements(p_movimentos) x)));
end $$;
revoke execute on function public.mcp_estoque_lancar(text, jsonb) from public, authenticated;
grant execute on function public.mcp_estoque_lancar(text, jsonb) to anon;

-- Desfazer um lançamento (numa contagem, todos os lotes dela). Só o próprio, ou qualquer um para admins
-- (notas_pode_ver não serve aqui: editores como a Camila também passam nela).
create or replace function public.mcp_estoque_desfazer(p_token text, p_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; m record; v_n int;
begin
  select * into a from public.mcp_auth(p_token);
  if not public.estoque_pode_lancar(a.o_user) then raise exception 'Sem permissão para lançar na Câmara fria' using errcode = '42501'; end if;
  select * into m from public.estoque_movimentos where id = p_id and not removido;
  if m.id is null then raise exception 'Lançamento % não existe ou já foi desfeito.', p_id; end if;
  if not (coalesce(public.acesso_tipo(a.o_user), '') = 'admin' or m.registrado_por is not distinct from a.o_user) then
    raise exception 'Só dá para desfazer os próprios lançamentos.' using errcode = '42501';
  end if;
  if m.tipo = 'contagem' then
    update public.estoque_movimentos set removido = true where item_id = m.item_id and tipo = 'contagem' and quando = m.quando and not removido;
  else
    update public.estoque_movimentos set removido = true where id = p_id;
  end if;
  get diagnostics v_n = row_count;
  return jsonb_build_object('desfeitos', v_n,
    'saldo', (select jsonb_build_object('item', s.nome, 'saldo', s.saldo, 'unidade', s.unidade) from public.estoque_saldo s where s.item_id = m.item_id));
end $$;
revoke execute on function public.mcp_estoque_desfazer(text, bigint) from public, authenticated;
grant execute on function public.mcp_estoque_desfazer(text, bigint) to anon;
