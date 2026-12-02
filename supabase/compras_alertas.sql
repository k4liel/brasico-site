-- Alertas do pedido de compras (02/12/2026, pedido do dono: "quando acontecer esse tipo de situação tem que gerar um
-- alerta para a gente arrumar, senão a gente faz a compra errada"). Situações:
--   arquivo_nao_lido   a análise não conseguiu ler a planilha/PDF/foto do pedido (a lista NÃO é montada até resolver)
--   arquivo_nao_chegou o pedido tem um arquivo que não chegou ao Brasico (sem mídia)
--   fora_do_pedido     item da lista que não aparece no pedido da pessoa (regra: só entra o que foi pedido)
--   planilha_faltando  linhas da planilha com quantidade que não viraram item da lista
--   sem_lista          a pessoa pediu no grupo e a análise falhou: não há lista
-- Os três do meio são gravados pela Edge Function compras-analise; arquivo_nao_chegou e sem_lista são calculados na hora.
-- Resolver = marcar resolvido (fica no histórico; nada se apaga).
create table if not exists public.compras_alertas (
  id bigint generated always as identity primary key,
  semana_id uuid not null references public.compras_semanas(id),
  pessoa_id uuid references public.operacao_pessoas(id),
  tipo text not null check (tipo in ('arquivo_nao_lido','arquivo_nao_chegou','fora_do_pedido','planilha_faltando','sem_lista')),
  chave text not null,
  titulo text not null default '',
  detalhe text,
  mensagem_id text,
  criado_em timestamptz not null default now(),
  resolvido_em timestamptz,
  resolvido_por uuid,
  resolvido_nota text,
  unique (semana_id, tipo, chave)
);
alter table public.compras_alertas enable row level security;
revoke all on public.compras_alertas from anon, authenticated;
drop trigger if exists acesso_guarda on public.compras_alertas;
create trigger acesso_guarda before insert or update or delete on public.compras_alertas for each row execute function public.acesso_guarda('operacao');
drop trigger if exists compras_alertas_sem_exclusao on public.compras_alertas;
create trigger compras_alertas_sem_exclusao before delete on public.compras_alertas for each row execute function public.bloquear_exclusao();

-- Alertas em aberto da semana (sócio e setor de compras veem todos; quem pede, só os seus)
create or replace function public.compras_alertas_semana(p_semana uuid)
 returns table(tipo text, chave text, pessoa_id uuid, pessoa text, titulo text, detalhe text, mensagem_id text, arquivo text, criado_em timestamptz)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_papel text := coalesce(public.operacao_papel(auth.uid()), ''); v_eu uuid; v_de timestamptz; v_ate timestamptz;
begin
  if v_papel not in ('socio', 'compras', 'solicitante') then raise exception 'Sem acesso.' using errcode = '42501'; end if;
  if v_papel = 'solicitante' then select o.id into v_eu from public.operacao_pessoas o where o.user_id = auth.uid(); end if;
  select j.de, j.ate into v_de, v_ate from public.compras_semanas s, public.compras_janela(s.inicio) j where s.id = p_semana;
  return query
  with msgs as (  -- mensagens do grupo COMPRAS da semana com o dono (quem mandou ou a quem foi atribuída)
    select m.id, m.tipo, m.texto, m.midia, m.midia_nome, m.enviada_em,
           coalesce(x.pessoa_id, o.id) pessoa_id
    from public.wa_mensagens m
    left join public.compras_mensagens_pessoa x on x.mensagem_id = m.id and x.removido_em is null
    left join public.operacao_pessoas o on x.pessoa_id is null and o.ativo and o.papel = 'solicitante'
         and public.compras_nome(o.wa_nome) = public.compras_nome(m.autor_nome)
    where m.grupo_id = '120363040261291910@g.us' and not m.de_nos and m.enviada_em >= v_de and m.enviada_em < v_ate
  ), calc as (
    select 'arquivo_nao_chegou'::text tipo, m.id chave, m.pessoa_id,
           'O arquivo do pedido não chegou ao Brasico'::text titulo,
           'Mensagem de ' || to_char(m.enviada_em at time zone 'America/Fortaleza', 'DD/MM HH24:MI') ||
           ': o arquivo não veio no backup do iPhone. Peça para mandar de novo no grupo ou confira o pedido à mão.' detalhe,
           m.id mensagem_id, nullif(m.midia_nome, '') arquivo, m.enviada_em criado_em
    from msgs m where m.pessoa_id is not null and m.tipo in ('documento', 'imagem') and m.midia is null
    union all
    select 'sem_lista', p.id::text, p.id, 'Pediu no grupo e a lista não foi montada',
           'Última análise: ' || coalesce(a.erro, 'falhou') || '. Confira o pedido no grupo.', null, null, a.fim
    from public.operacao_pessoas p
    join lateral (select ca.status, ca.erro, ca.fim from public.compras_analises ca
                  where ca.pessoa_id = p.id and ca.semana_id = p_semana order by ca.inicio desc limit 1) a on a.status = 'falha'
    where exists (select 1 from msgs m where m.pessoa_id = p.id)
      and not exists (select 1 from public.compras_listas l where l.pessoa_id = p.id and l.semana_id = p_semana and public.compras_lista_ativa(l.status))
  )
  select c.tipo, c.chave, c.pessoa_id, o.nome, c.titulo, c.detalhe, c.mensagem_id, c.arquivo, c.criado_em
  from calc c left join public.operacao_pessoas o on o.id = c.pessoa_id
  where not exists (select 1 from public.compras_alertas r where r.semana_id = p_semana and r.tipo = c.tipo and r.chave = c.chave and r.resolvido_em is not null)
    and (v_eu is null or c.pessoa_id = v_eu)
  union all
  select r.tipo, r.chave, r.pessoa_id, o.nome, r.titulo, r.detalhe, r.mensagem_id, m.midia_nome, r.criado_em
  from public.compras_alertas r
  left join public.operacao_pessoas o on o.id = r.pessoa_id
  left join public.wa_mensagens m on m.grupo_id = '120363040261291910@g.us' and m.id = r.mensagem_id
  where r.semana_id = p_semana and r.resolvido_em is null and r.titulo <> ''
    and (v_eu is null or r.pessoa_id = v_eu)
  order by criado_em desc;
end $function$;

-- Marcar um alerta como resolvido (sócio e setor de compras). Alerta calculado ganha uma linha já resolvida.
create or replace function public.compras_alerta_resolver(p_semana uuid, p_tipo text, p_chave text, p_nota text default null)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
begin
  if coalesce(public.operacao_papel(auth.uid()), '') not in ('socio', 'compras') then
    raise exception 'Só o setor de compras ou um sócio resolve o alerta.' using errcode = '42501';
  end if;
  insert into public.compras_alertas (semana_id, tipo, chave, resolvido_em, resolvido_por, resolvido_nota)
  values (p_semana, p_tipo, p_chave, now(), auth.uid(), nullif(trim(coalesce(p_nota, '')), ''))
  on conflict (semana_id, tipo, chave) do update set resolvido_em = now(), resolvido_por = auth.uid(),
    resolvido_nota = coalesce(excluded.resolvido_nota, public.compras_alertas.resolvido_nota);
end $function$;

revoke all on function public.compras_alertas_semana(uuid) from public, anon;
revoke all on function public.compras_alerta_resolver(uuid, text, text, text) from public, anon;
grant execute on function public.compras_alertas_semana(uuid) to authenticated;
grant execute on function public.compras_alerta_resolver(uuid, text, text, text) to authenticated;
