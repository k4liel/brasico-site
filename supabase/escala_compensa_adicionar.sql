-- Adicionar compensa (09/12/2026, pedido do dono: "uma compensa por vez; escolhe a pessoa, a data da compensa e
-- escreve o motivo, que seria o nome do feriado"). Substitui, na tela, o "Lançar saldo" (escala_compensa_lancar,
-- que continua no banco). A data vai em `feriado` (origem 'ajuste': o índice único é só das de origem 'feriado'),
-- então vale a mesma regra da FC (até 30 dias antes da data) e o prazo de 60 dias a partir da data.
create or replace function public.escala_compensa_adicionar(p_cliente bigint, p_pessoa bigint, p_dia date, p_motivo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public.escala_gerencia_compensas(auth.uid(), p_cliente, p_pessoa) then
    raise exception 'Sem permissão para adicionar compensa desta pessoa.' using errcode = '42501';
  end if;
  if p_dia is null then raise exception 'Escolha a data da compensa.'; end if;
  if p_dia > (now() at time zone 'America/Fortaleza')::date + 60 then raise exception 'A data está longe demais no futuro.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escreva o motivo (ex.: o nome do feriado).'; end if;
  insert into public.escala_compensas (cliente_id, pessoa_id, origem, feriado, vence_em, situacao, motivo, criado_por, atualizado_por)
  values (p_cliente, p_pessoa, 'ajuste', p_dia, p_dia + 60, 'aberta', trim(p_motivo), auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.escala_compensa_adicionar(bigint, bigint, date, text) from public, anon;
grant execute on function public.escala_compensa_adicionar(bigint, bigint, date, text) to authenticated;
