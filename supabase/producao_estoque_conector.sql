-- =====================================================================
-- Produção · Estoque pelo chat do Claude (21/12/2026, pedido do dono). Rode depois de producao_estoque.sql.
--  - producao_estoque_situacao: a lista de itens, o estoque de hoje, a contagem em andamento e as últimas feitas.
--  - producao_estoque_lancar: lança uma contagem inteira (já concluída) ou corrige/continua uma, tudo ou nada.
--  - producao_estoque_desfazer: tira uma contagem (fica guardada, como o Tirar da página).
-- Quem pode: a mesma regra da página (producao_estoque_edita), com a pessoa dona do link do conector.
-- =====================================================================

alter table public.producao_contagens add column if not exists origem text not null default 'tela' check (origem in ('tela', 'conector'));

-- As funções da página passam a valer também para a dona do link: acesso_usuario() = o login ou, no conector, quem o mcp_auth conferiu
do $$ declare f record; begin
  for f in select pg_get_functiondef(p.oid) d from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('producao_estoque_historico_gravar', 'producao_estoque_edita', 'producao_estoque_dados', 'producao_contagem_ler', 'producao_contagem_abrir',
      'producao_contagem_item', 'producao_contagem_salvar', 'producao_contagem_remover', 'producao_estoque_item_salvar', 'producao_estoque_itens_ordenar') loop
    execute replace(replace(f.d, 'auth.uid()', 'public.acesso_usuario()'), 'c.concluida_em, c.criada_em,', 'c.concluida_em, c.criada_em, c.origem,');
  end loop;
end $$;

create or replace function public.mcp_producao_estoque_situacao(p_token text, p_contagem uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; d jsonb;
begin
  select * into a from public.mcp_auth(p_token);
  d := public.producao_estoque_dados();
  if d is null then raise exception 'Sem acesso ao estoque da produção' using errcode = '42501'; end if;
  if p_contagem is not null and not exists (select 1 from public.producao_contagens where id = p_contagem and removida_em is null) then
    raise exception 'Contagem não encontrada.';
  end if;
  return jsonb_build_object(
    'lugar', 'Produção do Sempre Vivo (não é a Câmara fria, que é a da fazenda)',
    'hoje', (now() at time zone 'America/Fortaleza')::date,
    'pode_lancar', d->'edita',
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('id', i->>'id', 'nome', i->>'nome', 'grupo', i->>'grupo', 'unidade', i->>'unidade',
        'ultima_contagem', (select jsonb_build_object('total', u->'total', 'unidade', u->>'unidade', 'lotes', u->'lotes', 'quando', u->>'quando')
          from jsonb_array_elements(d->'atual') u where u->>'item_id' = i->>'id')) order by n), '[]')
      from jsonb_array_elements(d->'itens') with ordinality t(i, n) where (i->>'ativo')::boolean),
    'em_andamento', (select k from jsonb_array_elements(d->'contagens') k where k->>'concluida_em' is null limit 1),
    'ultimas_contagens', (select coalesce(jsonb_agg(k order by n), '[]') from jsonb_array_elements(d->'contagens') with ordinality t(k, n)
      where k->>'concluida_em' is not null and n <= 15),
    'contagem_pedida', case when p_contagem is not null then (select jsonb_agg(l || jsonb_build_object('nome', i.nome) order by i.ordem)
      from jsonb_array_elements(public.producao_contagem_ler(p_contagem)) l join public.producao_estoque_itens i on i.id = (l->>'item_id')::uuid) end,
    'como_fazer', 'Lance com producao_estoque_lancar, um lote por validade, sempre na unidade do item (kg e L aceitam número quebrado; o resto, só inteiro). '
      || 'Mande só os itens que a pessoa disse: item que não foi contado fica com o número da contagem anterior e nunca vira zero. "Acabou" ou "não tem" = lotes vazio. '
      || 'Validade não dita fica em branco: não invente. Item que não está na lista, unidade diferente (ex.: a pessoa disse pacotes) ou nome que pode ser mais de um item: pergunte antes. '
      || 'Para corrigir ou completar uma contagem, mande contagem_id: só os itens enviados mudam, e cada item enviado troca inteiro (todos os lotes dele). '
      || 'Item lançado por engano: desmarcar = true. Contagem errada inteira: producao_estoque_desfazer. '
      || 'Se houver contagem em_andamento, pergunte se é para continuar nela (contagem_id) ou lançar outra separada. '
      || 'Depois de lançar, mostre o que entrou e o que ficou sem contar.');
end $$;

-- p_itens: [{item_id, lotes: [{quantidade, validade}], observacao, desmarcar}]. Se um item falhar, nada entra.
create or replace function public.mcp_producao_estoque_lancar(p_token text, p_itens jsonb, p_contagem uuid default null, p_data date default null,
  p_contado_por text default null, p_observacao text default null, p_concluir boolean default true, p_separada boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record; m jsonb; v uuid := p_contagem; c public.producao_contagens; v_nome text; v_quando timestamptz; v_hoje date := (now() at time zone 'America/Fortaleza')::date;
begin
  select * into a from public.mcp_auth(p_token);
  if not public.producao_estoque_edita() then
    raise exception 'Sem permissão para lançar no estoque da produção (é preciso a área Câmara fria = editar)' using errcode = '42501';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then raise exception 'Nada para lançar.'; end if;
  if exists (select 1 from jsonb_array_elements(p_itens) x group by x->>'item_id' having count(*) > 1) then
    raise exception 'O mesmo item veio duas vezes: junte as quantidades em lotes de um item só.';
  end if;
  if p_data > v_hoje then raise exception 'A data da contagem está no futuro.'; end if;
  -- dia sem hora = meio-dia de Fortaleza; hoje (ou sem nada) = agora
  v_quando := case when p_data is null or p_data = v_hoje then now() else (p_data + time '12:00') at time zone 'America/Fortaleza' end;

  if v is null then
    select * into c from public.producao_contagens where unidade_id = 'sempre-vivo' and concluida_em is null and removida_em is null;
    if c.id is not null and (not p_separada or not p_concluir) then
      raise exception 'Já existe uma contagem em andamento%, começada em % (id %). Pergunte à pessoa: continuar nela (contagem_id) ou lançar outra separada (separada = true)?',
        coalesce(' por ' || c.contado_por, ''), to_char(c.criada_em at time zone 'America/Fortaleza', 'DD/MM HH24:MI'), c.id;
    end if;
    insert into public.producao_contagens (unidade_id, quando, contado_por, observacao, origem, concluida_em, criada_por, atualizada_por)
    values ('sempre-vivo', v_quando, coalesce(nullif(trim(p_contado_por), ''), (select display_name from public.profiles where id = a.o_user)),
      nullif(trim(p_observacao), ''), 'conector', case when p_concluir then now() end, a.o_user, a.o_user)
    returning * into c;
    v := c.id;
  else
    select * into c from public.producao_contagens where id = v and removida_em is null for update;
    if c.id is null then raise exception 'Contagem não encontrada.'; end if;
  end if;

  for m in select * from jsonb_array_elements(p_itens) loop
    select nome into v_nome from public.producao_estoque_itens where id = (m->>'item_id')::uuid and ativo;
    if v_nome is null then raise exception 'Item não existe na lista: %', m->>'item_id'; end if;
    if not coalesce((m->>'desmarcar')::boolean, false) and coalesce(jsonb_typeof(m->'lotes'), '') <> 'array' then
      raise exception '%: mande os lotes (lista vazia = não tem).', v_nome;
    end if;
    begin
      perform public.producao_contagem_item(v, (m->>'item_id')::uuid, case when coalesce((m->>'desmarcar')::boolean, false) then null else m->'lotes' end, m->>'observacao');
    exception when raise_exception then raise exception '%: %', v_nome, sqlerrm;
    end;
  end loop;

  if p_contagem is not null or p_concluir then
    perform public.producao_contagem_salvar(v, case when p_contagem is not null and p_data is null then c.quando else v_quando end,
      coalesce(p_contado_por, c.contado_por), coalesce(p_observacao, c.observacao), p_concluir);
  end if;

  return jsonb_build_object('contagem_id', v,
    'situacao', (select case when concluida_em is null then 'em andamento (o estoque só muda quando for concluída)' else 'concluída' end from public.producao_contagens where id = v),
    'quando', (select quando from public.producao_contagens where id = v),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('item', i.nome, 'total', l.total, 'unidade', l.unidade, 'lotes', l.lotes) order by i.ordem), '[]')
      from public.producao_contagem_itens l join public.producao_estoque_itens i on i.id = l.item_id where l.contagem_id = v and l.contado),
    'nao_contados', (select coalesce(jsonb_agg(i.nome order by i.ordem), '[]') from public.producao_estoque_itens i where i.unidade_id = c.unidade_id and i.ativo
      and not exists (select 1 from public.producao_contagem_itens l where l.contagem_id = v and l.item_id = i.id and l.contado)),
    -- contagem com data antiga não muda o estoque de quem já foi contado depois
    'ja_contados_depois', (select coalesce(jsonb_agg(i.nome order by i.ordem), '[]') from public.producao_contagem_itens l join public.producao_estoque_itens i on i.id = l.item_id
      where l.contagem_id = v and l.contado and exists (select 1 from public.producao_contagem_itens l2 join public.producao_contagens c2 on c2.id = l2.contagem_id
        where l2.item_id = l.item_id and l2.contado and c2.id <> v and c2.concluida_em is not null and c2.removida_em is null
          and c2.quando > (select quando from public.producao_contagens where id = v))));
end $$;

create or replace function public.mcp_producao_estoque_desfazer(p_token text, p_contagem uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from public.mcp_auth(p_token);
  if not public.producao_estoque_edita() then
    raise exception 'Sem permissão para lançar no estoque da produção (é preciso a área Câmara fria = editar)' using errcode = '42501';
  end if;
  if not exists (select 1 from public.producao_contagens where id = p_contagem and removida_em is null) then
    raise exception 'Contagem não encontrada ou já tirada.';
  end if;
  perform public.producao_contagem_remover(p_contagem);
  return jsonb_build_object('tirada', p_contagem, 'observacao', 'O estoque volta a mostrar a contagem anterior de cada item. A contagem tirada continua guardada no banco.');
end $$;

-- Só o conector (anon) chama; cada uma confere o link na primeira linha
do $$ declare f text; begin
  foreach f in array array['mcp_producao_estoque_situacao(text, uuid)', 'mcp_producao_estoque_lancar(text, jsonb, uuid, date, text, text, boolean, boolean)', 'mcp_producao_estoque_desfazer(text, uuid)'] loop
    execute format('revoke execute on function public.%s from public, authenticated', f);
    execute format('grant execute on function public.%s to anon', f);
    insert into provas.abertas_sem_login (funcao, motivo) values ('public.' || f, 'conector: confere o link da pessoa') on conflict (funcao) do nothing;
  end loop;
end $$;

-- meus_acessos diz que a área Câmara fria inclui o estoque da produção (senão o Claude de quem só tem essa área acharia que não pode)
do $$ declare d text := pg_get_functiondef('public.mcp_meus_acessos(text)'::regprocedure); begin
  execute replace(d, '"camara_fria":"Câmara fria"', '"camara_fria":"Câmara fria e contagem do estoque da produção"');
end $$;
