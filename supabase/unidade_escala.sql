-- A Escala na área da unidade, para o dono e o gerente da franquia (21/12/2026, pedido do dono: "a escala vai ser apenas um espelho da outra").
-- É a mesma escala. As funções da Escala continuam fechadas para quem só tem vínculo: só `unidade_escala` as abre, para UMA casa, dentro da mesma
-- transação (brasico.escala_unidade), e corta da resposta o que é de outra casa. Função nova da Escala não vaza: não está na lista daqui.
-- Pode rodar de novo.

create or replace function public.escala_unidade_aberta() returns text
language sql stable set search_path to 'public' as $$ select nullif(current_setting('brasico.escala_unidade', true), '') $$;
revoke execute on function public.escala_unidade_aberta() from public, anon, authenticated;

create or replace function public.escala_locais_da_unidade(p_unidade text, p_sistema text default 'escala_local') returns text[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(e.codigo order by e.codigo), '{}') from public.unidade_ids_externos e
  where e.sistema = p_sistema and e.unidade_id = p_unidade
    and (now() at time zone 'America/Fortaleza')::date between coalesce(e.desde, '-infinity'::date) and coalesce(e.ate, 'infinity'::date)
$$;
revoke execute on function public.escala_locais_da_unidade(text, text) from public, anon, authenticated;

-- O dia da pessoa é desta casa? (a casa do empréstimo, a do código ou a dela na Escala)
create or replace function public.escala_dia_da_unidade(p_locais text[], p_cliente bigint, p_pessoa bigint, p_dia date) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select p_dia is not null and coalesce(public.escala_local_do_dia(p_cliente, p_pessoa, p_dia) = any(p_locais), false)
$$;
revoke execute on function public.escala_dia_da_unidade(text[], bigint, bigint, date) from public, anon, authenticated;

-- Só o primeiro "when" é novo; o resto é igual ao que estava no ar em 21/12/2026
create or replace function public.escala_grupos_do(p_user uuid) returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select case
    when public.escala_unidade_aberta() is not null and p_user = auth.uid()
      then (select coalesce(array_agg(id), '{}') from public.escala_grupos where arquivado_em is null and local = any (public.escala_locais_da_unidade(public.escala_unidade_aberta())))
    when public.rhid_pode_ver(p_user)
      then (select coalesce(array_agg(id), '{}') from public.escala_grupos where arquivado_em is null and local <> all (public.casas_ocultas_de(p_user, 'escala_local')))
    when public.escala_so_ver(p_user)
      then (select coalesce(array_agg(g.id), '{}') from public.escala_grupos g
            where g.arquivado_em is null
              and not exists (select 1 from public.operacao_pessoas o
                              where o.user_id = p_user and o.ativo and o.escala_so_ver
                                and g.local = any(o.escala_locais_bloqueados)))
    else (select coalesce(array_agg(distinct g.id), '{}') from public.escala_grupos g
          join public.operacao_pessoas o on o.user_id = p_user and o.ativo
          where g.arquivado_em is null
            and (exists (select 1 from public.escala_lideres l where l.pessoa_id = o.id and l.grupo_id = g.id and l.arquivado_em is null)
              or exists (select 1 from public.escala_lideres_locais ll where ll.pessoa_id = o.id and ll.local = g.local and ll.arquivado_em is null)))
  end
$$;

create or replace function public.escala_gerencia_compensas(p_user uuid, p_cliente bigint default null, p_pessoa bigint default null) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select public.rhid_pode_ver(p_user)
      or ((exists (select 1 from public.operacao_pessoas o where o.user_id = p_user and o.ativo and o.gerencia_compensas)
           or (public.escala_unidade_aberta() is not null and p_user = auth.uid()))   -- dono e gerente, dentro de unidade_escala
          and (p_cliente is null or public.escala_pode_pessoa(p_user, p_cliente, p_pessoa)))
$$;

-- A trava de gravar (acesso_guarda) aceita a área 'rh' também dentro de unidade_escala, que já conferiu a casa, o papel e cada dia
create or replace function public.acesso_pode_editar(p_area text) returns boolean
language plpgsql stable security definer set search_path to 'public' as $$
declare v uuid := public.acesso_usuario();
begin
  if v is null then return true; end if;                                          -- rotinas automáticas
  if exists (select 1 from public.acessos where user_id = v) then return public.acesso_nivel(p_area, v) = 'editar'; end if;
  if p_area = 'rh' and public.escala_unidade_aberta() is not null then return true; end if;
  return public.acesso_da_equipe(v);                                              -- equipe das casas: regras antigas
end $$;

create or replace function public.unidade_escala(p_unidade text, p_acao text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'public' set work_mem to '16MB' as $$
declare v_loc text[]; v_casa text[]; r jsonb; i jsonb; v_gr text[]; v_meus text[]; v_fora text[]; v_antes text; v_novo text; v_de date; v_ate date;
begin
  if not public.unidade_pode_ver(p_unidade)
     or coalesce(public.unidade_papel_de(auth.uid(), p_unidade), '') not in ('administrador', 'equipe_central', 'franqueado', 'gerente') then
    raise exception 'Seu acesso não inclui a escala desta casa.' using errcode = '42501'; end if;
  v_loc := public.escala_locais_da_unidade(p_unidade); v_casa := public.escala_locais_da_unidade(p_unidade, 'escala_casa');
  if cardinality(v_loc) = 0 then raise exception 'Esta casa ainda não tem escala.'; end if;
  p_args := coalesce(p_args, '{}');
  perform set_config('brasico.escala_unidade', p_unidade, true);

  if p_acao = 'escala_dados' then
    v_de := (p_args->>'p_de')::date; v_ate := (p_args->>'p_ate')::date;
    r := public.escala_dados(v_de, v_ate);
    select coalesce(array_agg(g->>'id'), '{}') into v_gr from jsonb_array_elements(r->'grupos') g;
    select coalesce(array_agg((p->>'cliente_id') || ':' || (p->>'id')), '{}') into v_meus from jsonb_array_elements(r->'pessoas') p where p->>'grupo_id' = any(v_gr);
    select coalesce(array_agg(concat_ws(':', d->>'cliente_id', d->>'pessoa_id', d->>'dia')), '{}') into v_fora from jsonb_array_elements(r->'planejada') d
      where coalesce(nullif(d->>'emprestado_para', ''), public.escala_local_do_codigo(d->>'codigo')) <> all (v_loc);
    r := jsonb_build_object('socio', false,
      'grupos', (select coalesce(jsonb_agg(g || '{"lideres": []}'), '[]') from jsonb_array_elements(r->'grupos') g),
      -- quem vem de outra casa: só o nome, o cargo e os dias daqui
      'emprestados', (select coalesce(jsonb_agg(jsonb_build_object('cliente_id', e->'cliente_id', 'pessoa_id', e->'pessoa_id', 'destino', e->'destino', 'origem_local', 'outra casa', 'origem_setor', e->'origem_setor')), '[]')
                      from jsonb_array_elements(r->'emprestados') e),
      'pessoas', (select coalesce(jsonb_agg(case when p->>'grupo_id' = any(v_gr) then p || '{"saldo_banco": null}'
          else jsonb_build_object('cliente_id', p->'cliente_id', 'id', p->'id', 'nome', p->'nome', 'apelido', p->'apelido', 'cargo', p->'cargo', 'grupo_id', null,
               'afastado', null, 'saldo_banco', null, 'comp_creditos', 0, 'comp_debitos', 0, 'comp_ajuste', 0) end), '[]') from jsonb_array_elements(r->'pessoas') p),
      -- o ponto do dia em que a pessoa daqui trabalhou em outra casa é de lá
      'real', (select coalesce(jsonb_agg(d), '[]') from jsonb_array_elements(r->'real') d where (d->>'cliente_id') || ':' || (d->>'pessoa_id') = any(v_meus)
                 and concat_ws(':', d->>'cliente_id', d->>'pessoa_id', d->>'dia') <> all (v_fora)),
      -- OU = em outra casa: só para mostrar
      'planejada', (select coalesce(jsonb_agg(case when z.casa is null or z.casa = any(v_loc) then case when (d->>'cliente_id') || ':' || (d->>'pessoa_id') = any(v_meus) then d else d || '{"obs": ""}' end
            else d || '{"codigo": "OU", "emprestado_para": null, "entrada": null, "saida": null, "intervalo": null, "obs": "", "posto": ""}' end), '[]')
          from jsonb_array_elements(r->'planejada') d, lateral (select coalesce(nullif(d->>'emprestado_para', ''), public.escala_local_do_codigo(d->>'codigo')) casa) z
          where (d->>'cliente_id') || ':' || (d->>'pessoa_id') = any(v_meus) or z.casa = any(v_loc)),
      'feriados', (select coalesce(jsonb_agg(f.dia order by f.dia), '[]') from public.feriados_do_local(v_de, v_ate, v_loc[1]) f),
      'feriados_por_local', public.feriados_por_local(v_de, v_ate, v_loc));

  elsif p_acao = 'escala_compensas_dados' then
    r := public.escala_compensas_dados();
    v_de := (r->>'hoje')::date - 120; v_ate := (r->>'hoje')::date + 400;
    r := jsonb_build_object('hoje', r->'hoje', 'socio', false, 'gerencia', true,
      'feriados', (select coalesce(jsonb_agg(jsonb_build_object('dia', f.dia, 'nome', f.nome, 'origem', case f.esfera when 'federal' then 'nacional' else f.esfera end) order by f.dia), '[]')
                   from public.feriados_do_local(v_de, v_ate, v_loc[1]) f),
      'feriados_por_local', public.feriados_por_local(v_de, v_ate, v_loc),
      'pessoas', (select coalesce(jsonb_agg(jsonb_build_object('a_confirmar', (select coalesce(jsonb_agg(a), '[]') from jsonb_array_elements(p->'a_confirmar') a
            where public.escala_dia_da_unidade(v_loc, (p->>'cliente_id')::bigint, (p->>'id')::bigint, (a->>'dia')::date))) || case when p->>'local' = any(v_loc) then (p - 'a_confirmar') || '{"tambem": []}'
          else jsonb_build_object('cliente_id', p->'cliente_id', 'id', p->'id', 'nome', p->'nome', 'local', 'outra casa', 'setor', '', 'tambem', to_jsonb(v_loc),
               -- de quem vem de fora: o que dá para usar aqui, a folga que foi dada aqui e o feriado que caiu num dia daqui
               'compensas', (select coalesce(jsonb_agg(c || '{"motivo": ""}' || case when u.aqui then '{}' else '{"usada_dia": null}'::jsonb end), '[]')
                 from jsonb_array_elements(p->'compensas') c, lateral (select
                   public.escala_dia_da_unidade(v_loc, (p->>'cliente_id')::bigint, (p->>'id')::bigint, (c->>'usada_dia')::date) aqui,
                   c->>'origem' = 'feriado' and public.escala_dia_da_unidade(v_loc, (p->>'cliente_id')::bigint, (p->>'id')::bigint, (c->>'feriado')::date) feriado) u
                 where c->>'situacao' = 'aberta' or u.aqui or u.feriado)) end), '[]')
        from jsonb_array_elements(r->'pessoas') p));

  elsif p_acao = 'escala_horarios_prontos_lista' then
    select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'casa', h.casa, 'entrada', h.entrada, 'saida', h.saida, 'intervalo', h.intervalo) order by h.entrada, h.saida), '[]') into r
      from public.escala_horarios_prontos h where h.arquivado_em is null and h.casa = any(v_casa);

  elsif p_acao = 'escala_gravar' then
    if jsonb_typeof(p_args->'p_itens') is distinct from 'array' or jsonb_array_length(p_args->'p_itens') > 2000 then raise exception 'Pedido inválido.'; end if;
    for i in select * from jsonb_array_elements(p_args->'p_itens') loop
      if i->>'codigo' = 'OU' then raise exception 'Escolha o que a pessoa faz neste dia.' using errcode = 'P0001'; end if;
      v_antes := null;
      select coalesce(nullif(e.emprestado_para, ''), public.escala_local_do_codigo(e.codigo)) into v_antes from public.escala_planejada e
        where e.cliente_id = (i->>'cliente_id')::bigint and e.pessoa_id = (i->>'pessoa_id')::bigint and e.dia = (i->>'dia')::date and e.codigo <> '';
      if not (public.escala_pode_pessoa(auth.uid(), (i->>'cliente_id')::bigint, (i->>'pessoa_id')::bigint) or coalesce(v_antes = any(v_loc), false)) then
        raise exception 'Neste dia a pessoa não está nesta unidade.' using errcode = '42501'; end if;
      v_novo := coalesce(public.escala_local_do_codigo(i->>'codigo'), nullif(i->>'emprestado_para', ''));
      if v_antes <> all(v_loc) then raise exception 'No dia % a pessoa está em outra casa: quem muda é a central.', to_char((i->>'dia')::date, 'DD/MM') using errcode = 'P0001'; end if;
      if v_novo <> all(v_loc) then raise exception 'Só a central manda alguém para outra casa.' using errcode = 'P0001'; end if;
    end loop;
    r := to_jsonb(public.escala_gravar(p_args->'p_itens'));

  elsif p_acao = 'escala_compensa_feriado' then
    if not public.escala_dia_da_unidade(v_loc, (p_args->>'p_cliente')::bigint, (p_args->>'p_pessoa')::bigint, (p_args->>'p_feriado')::date) then
      raise exception 'Neste dia a pessoa não estava nesta unidade.' using errcode = '42501'; end if;
    perform public.escala_compensa_feriado((p_args->>'p_cliente')::bigint, (p_args->>'p_pessoa')::bigint, (p_args->>'p_feriado')::date, (p_args->>'p_trabalhou')::boolean);
  elsif p_acao = 'escala_compensa_adicionar' then
    r := to_jsonb(public.escala_compensa_adicionar((p_args->>'p_cliente')::bigint, (p_args->>'p_pessoa')::bigint, (p_args->>'p_dia')::date, p_args->>'p_motivo'));
  elsif p_acao = 'escala_compensa_cancelar' then
    perform public.escala_compensa_cancelar((p_args->>'p_id')::bigint);
  elsif p_acao = 'escala_apelido_definir' then
    perform public.escala_apelido_definir((p_args->>'p_cliente')::bigint, (p_args->>'p_pessoa')::bigint, p_args->>'p_apelido');
  elsif p_acao = 'escala_horario_pronto_criar' then
    r := to_jsonb(public.escala_horario_pronto_criar(p_args->>'p_casa', p_args->>'p_entrada', p_args->>'p_saida', p_args->>'p_intervalo'));
  elsif p_acao = 'escala_horario_pronto_arquivar' then
    perform public.escala_horario_pronto_arquivar((p_args->>'p_id')::bigint);
  else
    raise exception 'Esta ação da escala não existe aqui.' using errcode = '42501';
  end if;
  perform set_config('brasico.escala_unidade', '', true);
  return r;
end $$;
revoke execute on function public.unidade_escala(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.unidade_escala(text, text, jsonb) to authenticated;
