-- Gestão de um hotel (página /hoteis/<hotel>, dados do PMS) para quem não é sócio, só daquele hotel.
-- 02/12/2026, pedido do dono: "libere o acesso de gestão do Sempre Vivo para o usuário da Carol, somente do Sempre Vivo".
-- Antes as tabelas pms_* abriam só para os sócios (notas_pode_ver). Agora abrem também para quem está em
-- pms_gestao_acesso, só nas linhas do hotel liberado. As visões são security_invoker: seguem as mesmas regras.
-- Só leitura: nenhuma política de gravação foi criada.

create table if not exists public.pms_gestao_acesso (
  user_id uuid not null references auth.users(id),
  hotel_id text not null,
  liberado_em timestamptz not null default now(),
  liberado_por uuid,
  primary key (user_id, hotel_id)
);
alter table public.pms_gestao_acesso enable row level security;
drop policy if exists "socios veem" on public.pms_gestao_acesso;
create policy "socios veem" on public.pms_gestao_acesso for select using (notas_pode_ver(auth.uid()) or user_id = auth.uid());
-- quem libera é um admin pelo SQL; nada se apaga
drop trigger if exists acesso_guarda on public.pms_gestao_acesso;
create trigger acesso_guarda before insert or update or delete on public.pms_gestao_acesso for each row execute function acesso_guarda('usuarios');
drop trigger if exists pms_gestao_acesso_sem_exclusao on public.pms_gestao_acesso;
create trigger pms_gestao_acesso_sem_exclusao before delete on public.pms_gestao_acesso for each row execute function bloquear_exclusao();

-- pode ver a Gestão deste hotel?
create or replace function public.pms_pode_ver_hotel(p_hotel text)
returns boolean language sql stable security definer set search_path = public as $$
  select notas_pode_ver(auth.uid())
      or exists (select 1 from pms_gestao_acesso g where g.user_id = auth.uid() and g.hotel_id = p_hotel);
$$;

-- tem a Gestão de algum hotel? (tabelas sem hotel_id, como a lista de relatórios)
create or replace function public.pms_pode_ver_algum()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pms_gestao_acesso g where g.user_id = auth.uid());
$$;

-- os hotéis liberados para a pessoa (array; nas políticas vira InitPlan, calculado uma vez por consulta:
-- chamar uma função por linha deixava a leitura das transações em 0,8 s)
create or replace function public.pms_hoteis_liberados()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(g.hotel_id), '{}') from pms_gestao_acesso g where g.user_id = auth.uid();
$$;

-- os hotéis cuja Gestão a pessoa abre sem ser sócia (menu do topo simples e middleware)
create or replace function public.pms_minha_gestao()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('hotel', g.hotel_id, 'nome', coalesce(h.nome, g.hotel_id)) order by g.hotel_id), '[]'::jsonb)
  from pms_gestao_acesso g left join pms_hoteis h on h.id = g.hotel_id
  where g.user_id = auth.uid();
$$;

revoke all on function public.pms_pode_ver_hotel(text), public.pms_pode_ver_algum(), public.pms_minha_gestao(), public.pms_hoteis_liberados() from public, anon;
grant execute on function public.pms_pode_ver_hotel(text), public.pms_pode_ver_algum(), public.pms_minha_gestao(), public.pms_hoteis_liberados() to authenticated;

-- política extra de leitura por hotel nas tabelas do PMS que têm hotel_id
do $$
declare t text;
begin
  foreach t in array array[
    'pms_bloqueios','pms_categoria_uhs','pms_dias','pms_estadias','pms_hist_meses','pms_horas','pms_hospedes',
    'pms_kpi_dia','pms_previsao','pms_recebimentos','pms_relatorio_dados','pms_relatorios_menu','pms_reserva_detalhes',
    'pms_reserva_historico','pms_reserva_hospedes','pms_reservas','pms_transacoes','pms_uhs'
  ] loop
    execute format('drop policy if exists "gestao do hotel ve" on public.%I', t);
    execute format('create policy "gestao do hotel ve" on public.%I for select to authenticated using (hotel_id = any ((select public.pms_hoteis_liberados())::text[]))', t);
  end loop;
end $$;

-- a lista de relatórios (sem hotel_id) e o nome do hotel
drop policy if exists "gestao do hotel ve" on public.pms_relatorios_config;
create policy "gestao do hotel ve" on public.pms_relatorios_config for select to authenticated using ((select public.pms_pode_ver_algum()));
drop policy if exists "gestao do hotel ve" on public.pms_hoteis;
create policy "gestao do hotel ve" on public.pms_hoteis for select to authenticated using (id = any ((select public.pms_hoteis_liberados())::text[]));

-- Carol (líder do Sempre Vivo): só o Sempre Vivo
insert into public.pms_gestao_acesso (user_id, hotel_id)
select p.user_id, 'sempre-vivo' from public.operacao_pessoas p
where p.nome = 'Carol' and p.unidade = 'sempre_vivo' and p.papel = 'lider' and p.user_id is not null
on conflict do nothing;
