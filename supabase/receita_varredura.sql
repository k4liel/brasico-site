-- Varredura completa do e-CAC pelo Integra Contador (13/12/2026, pedido do dono: "busque tudo, sem limite de gastos").
-- Uma fila de pedidos por empresa; a cada minuto, a empresa que não tem pedido em andamento manda o próximo
-- (receita_pedir aceita um por vez). Usada à mão: ao terminar, a agenda se desliga sozinha.
create table if not exists public.receita_varredura (
  id bigserial primary key,
  rodada text not null,
  empresa_id text not null,
  ordem int not null default 0,
  tipo text not null,
  parametros jsonb not null default '{}',
  execucao_id uuid,
  enviado_em timestamptz,
  erro text,
  criado_em timestamptz not null default now()
);
alter table public.receita_varredura enable row level security;
create index if not exists receita_varredura_fila on public.receita_varredura (empresa_id, ordem, id) where enviado_em is null;

create or replace function public.receita_varredura_passo()
returns int language plpgsql security definer set search_path = public as $$
declare
  v record;
  n int := 0;
begin
  for v in
    select distinct on (f.empresa_id) f.*
      from public.receita_varredura f
     where f.enviado_em is null
       and not exists (select 1 from public.receita_execucoes x
                        where x.empresa_id = f.empresa_id and x.ambiente = 'producao'
                          and x.status in ('na_fila', 'rodando') and x.created_at > now() - interval '5 minutes')
     order by f.empresa_id, f.ordem, f.id
  loop
    begin
      update public.receita_varredura
         set execucao_id = public.receita_pedir(v.empresa_id, 'producao', v.tipo, v.parametros, 'varredura', null),
             enviado_em = now()
       where id = v.id;
      n := n + 1;
    exception when others then
      update public.receita_varredura set erro = sqlerrm, enviado_em = now() where id = v.id;
    end;
  end loop;
  if not exists (select 1 from public.receita_varredura where enviado_em is null) then
    perform cron.unschedule(jobid) from cron.job where jobname = 'receita-varredura';
  end if;
  return n;
end $$;
revoke all on function public.receita_varredura_passo() from public, anon, authenticated;

-- Como usar: insira os pedidos na fila (rodada, empresa_id, ordem, tipo = caixa_postal | situacao_fiscal | pagamentos |
-- servico, parametros como em receita_pedir), suba o teto com receita_ajustar (ou direto em receita_empresas) e ligue:
--   select cron.schedule('receita-varredura', '30 seconds', $$set statement_timeout = '20s'; select public.receita_varredura_passo();$$);
-- Lote "servico" com até ~15 itens (a rota lê por ~45 s; o que não couber volta "Ficou para o próximo pedido (tempo)").

-- O site grava cada resposta por receita_worker_concluir com o papel anon, que tem só 3 s; respostas com PDFs da DCTFWeb
-- passavam disso e eram pagas sem ficar guardadas. O PostgREST aplica o statement_timeout da própria função na chamada:
alter function public.receita_worker_concluir(text,uuid,text,jsonb,text,jsonb,jsonb,jsonb,jsonb) set statement_timeout = '30s';
notify pgrst, 'reload schema';
