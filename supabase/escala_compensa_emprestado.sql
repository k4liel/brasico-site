-- Compensas de quem está emprestado a outra casa (01/12/2026, pedido do dono: "se a pessoa foi para outro local, tem
-- que ter disponível a folga compensada e aparecer o feriado que trabalhou; a pessoa que for tirar a compensa, mesmo
-- em outra unidade, tem que conseguir tirar"). A compensa é da pessoa e vai com ela: quem lidera a casa que recebe a
-- pessoa (dias com o código da casa ou emprestado_para; supabase/escala_emprestimo_completo.sql) vê as compensas dela,
-- dá a FC nos dias que são dela e marca os feriados que a pessoa trabalhou.

-- A pessoa está (ou esteve, ou vai estar) emprestada a uma casa que o usuário lidera: 120 dias para trás e para a frente
create or replace function public.escala_recebe_pessoa(p_user uuid, p_cliente bigint, p_pessoa bigint)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.escala_planejada e
    where e.cliente_id = p_cliente and e.pessoa_id = p_pessoa and e.codigo <> ''
      and e.dia between (now() at time zone 'America/Fortaleza')::date - 120 and (now() at time zone 'America/Fortaleza')::date + 120
      and coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo)) in
          (select g.local from public.escala_grupos g where g.id = any(public.escala_grupos_do(p_user))))
$$;

-- Feriado trabalhado: o líder da origem ou o da casa que recebe a pessoa
create or replace function public.escala_compensa_feriado(p_cliente bigint, p_pessoa bigint, p_feriado date, p_trabalhou boolean)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_usada date;
begin
  if not (public.escala_pode_pessoa(auth.uid(), p_cliente, p_pessoa) or public.escala_recebe_pessoa(auth.uid(), p_cliente, p_pessoa)) then
    raise exception 'Sem permissão para esta pessoa.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.escala_feriados_de(p_feriado, p_feriado)) then raise exception '% não é feriado.', to_char(p_feriado, 'DD/MM'); end if;
  if p_feriado > (now() at time zone 'America/Fortaleza')::date then raise exception 'O feriado ainda não chegou.'; end if;
  select usada_dia into v_usada from public.escala_compensas
  where cliente_id = p_cliente and pessoa_id = p_pessoa and origem = 'feriado' and feriado = p_feriado and situacao = 'usada';
  if not p_trabalhou and v_usada is not null then
    raise exception 'Essa compensa já foi dada (folga em %): tire a FC antes.', to_char(v_usada, 'DD/MM');
  end if;
  insert into public.escala_compensas as c (cliente_id, pessoa_id, origem, feriado, vence_em, situacao, motivo, criado_por, atualizado_por)
  values (p_cliente, p_pessoa, 'feriado', p_feriado, p_feriado + 60, case when p_trabalhou then 'aberta' else 'cancelada' end,
          case when p_trabalhou then '' else 'não trabalhou' end, auth.uid(), auth.uid())
  on conflict (cliente_id, pessoa_id, feriado) where origem = 'feriado' do update set
    situacao = case when c.situacao = 'usada' then 'usada' when p_trabalhou then 'aberta' else 'cancelada' end,
    motivo = case when p_trabalhou then '' else 'não trabalhou' end, atualizado_em = now(), atualizado_por = auth.uid();
end $function$;

-- Dados do banco de compensas: também quem a casa recebe; "tambem" = as casas onde a pessoa está emprestada
-- (o painel de compensas de cada casa mostra a pessoa lá também)
create or replace function public.escala_compensas_dados()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_grupos uuid[] := public.escala_grupos_do(auth.uid()); v_hoje date := (now() at time zone 'America/Fortaleza')::date;
  v_locais text[];
begin
  if not public.rhid_pode_ver(auth.uid()) and cardinality(v_grupos) = 0 then raise exception 'Sem acesso à escala' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct local), '{}') into v_locais from public.escala_grupos where id = any(v_grupos);
  return (
    with emprestados as (
      select e.cliente_id, e.pessoa_id, array_agg(distinct coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo))) locais
      from public.escala_planejada e
      where e.codigo <> '' and e.dia between v_hoje - 120 and v_hoje + 120
        and coalesce(e.emprestado_para, public.escala_local_do_codigo(e.codigo)) = any(v_locais)
      group by e.cliente_id, e.pessoa_id
    ), base as (
      select m.cliente_id, m.pessoa_id, g.local, g.setor, coalesce(p.nome, x.nome) nome,
        (m.grupo_id = any(v_grupos)) as proprio
      from public.escala_membros m join public.escala_grupos g on g.id = m.grupo_id
      left join public.rhid_pessoas p on m.cliente_id <> 0 and p.cliente_id = m.cliente_id and p.id = m.pessoa_id and p.situacao = 1 and p.presente
      left join public.escala_extras x on m.cliente_id = 0 and x.id = m.pessoa_id and x.situacao = 'na_escala'
      where coalesce(p.nome, x.nome) is not null
        and (m.grupo_id = any(v_grupos) or exists (select 1 from emprestados em where em.cliente_id = m.cliente_id and em.pessoa_id = m.pessoa_id))
    ), membros as (
      select distinct on (b.cliente_id, b.pessoa_id) b.cliente_id, b.pessoa_id, b.local, b.setor, b.nome,
        coalesce((select array_remove(em.locais, b.local) from emprestados em where em.cliente_id = b.cliente_id and em.pessoa_id = b.pessoa_id), '{}') tambem
      from base b order by b.cliente_id, b.pessoa_id, b.proprio desc
    ), feriados as (select f dia from public.escala_feriados_de(v_hoje - 120, v_hoje) f)
    select jsonb_build_object(
      'hoje', v_hoje,
      'socio', public.rhid_pode_ver(auth.uid()), 'gerencia', public.escala_gerencia_compensas(auth.uid()),
      'feriados', (select coalesce(jsonb_agg(jsonb_build_object('dia', ef.dia, 'nome', ef.nome, 'origem', ef.origem) order by ef.dia), '[]')
                   from public.escala_feriados ef where ef.dia between v_hoje - 120 and v_hoje + 400),
      'pessoas', (select coalesce(jsonb_agg(jsonb_build_object(
          'cliente_id', mb.cliente_id, 'id', mb.pessoa_id, 'nome', mb.nome, 'local', mb.local, 'setor', mb.setor, 'tambem', to_jsonb(mb.tambem),
          'compensas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'origem', c.origem, 'feriado', c.feriado, 'motivo', c.motivo,
                          'vence_em', c.vence_em, 'situacao', c.situacao, 'usada_dia', c.usada_dia, 'criado_em', c.criado_em) order by coalesce(c.feriado, c.criado_em::date), c.id), '[]')
                        from public.escala_compensas c where c.cliente_id = mb.cliente_id and c.pessoa_id = mb.pessoa_id),
          'a_confirmar', (select coalesce(jsonb_agg(jsonb_build_object('dia', e.dia, 'entrada', e.entrada, 'saida', e.saida) order by e.dia), '[]')
                          from public.escala_planejada e join feriados f on f.dia = e.dia
                          where e.cliente_id = mb.cliente_id and e.pessoa_id = mb.pessoa_id and e.codigo in ('T', 'VN', 'HO', 'CC', 'FL', 'SV', 'FX') and e.dia <= v_hoje
                            and not exists (select 1 from public.escala_compensas c where c.cliente_id = mb.cliente_id and c.pessoa_id = mb.pessoa_id
                                            and c.origem = 'feriado' and c.feriado = e.dia))
        ) order by mb.local, mb.setor, mb.nome), '[]') from membros mb)
    )
  );
end $function$;
