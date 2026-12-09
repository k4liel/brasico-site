-- Pedido de compras sem nome no WhatsApp (09/12/2026): a Patrícia (cozinha do Sempre Vivo) manda de um número que
-- chega sem nome, e as listas dela ficavam em "Mensagens do grupo sem dono" até alguém ligar à mão.
-- Agora, se a mensagem não tem nome nem cita ninguém, mas o mesmo número (autor_jid) já teve mensagens ligadas a
-- UMA só pessoa, ela vai para essa pessoa sozinha. Número ligado a mais de uma pessoa continua esperando alguém escolher.
create or replace function public.compras_mensagem_dono_auto()
 returns trigger language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare v_texto text; v_pessoa uuid; v_n int;
begin
  if new.grupo_id <> '120363040261291910@g.us' or new.de_nos then return new; end if;
  if exists (select 1 from public.operacao_pessoas o where o.ativo and o.papel = 'solicitante'
             and public.compras_nome(o.wa_nome) = public.compras_nome(new.autor_nome)) then return new; end if;
  v_texto := ' ' || regexp_replace(upper(unaccent(coalesce(new.texto, '') || ' ' || coalesce(new.midia_nome, ''))), '[^A-Z]+', ' ', 'g') || ' ';
  select min(o.id::text)::uuid, count(*) into v_pessoa, v_n from public.operacao_pessoas o
  where o.ativo and o.papel = 'solicitante'
    and v_texto like '% ' || regexp_replace(upper(unaccent(split_part(o.nome, ' ', 1))), '[^A-Z]+', '', 'g') || ' %';
  if v_n = 1 then
    insert into public.compras_mensagens_pessoa (mensagem_id, pessoa_id, motivo, criado_por)
    values (new.id, v_pessoa, 'automático: o nome da pessoa está na mensagem ou no arquivo', null)
    on conflict (mensagem_id) do nothing;
    return new;
  end if;
  -- sem nome: o mesmo número já mandou pedidos de uma pessoa só
  if coalesce(new.autor_nome, '') = '' and new.autor_jid is not null then
    select min(x.pessoa_id::text)::uuid, count(distinct x.pessoa_id) into v_pessoa, v_n
    from public.compras_mensagens_pessoa x join public.wa_mensagens w on w.id = x.mensagem_id
    where w.grupo_id = new.grupo_id and w.autor_jid = new.autor_jid and x.removido_em is null and not x.ignorada and x.pessoa_id is not null;
    if v_n = 1 then
      insert into public.compras_mensagens_pessoa (mensagem_id, pessoa_id, motivo, criado_por)
      values (new.id, v_pessoa, 'automático: mensagem sem nome do mesmo número de pedidos anteriores desta pessoa', null)
      on conflict (mensagem_id) do nothing;
    end if;
  end if;
  return new;
exception when others then
  return new;
end $function$;
