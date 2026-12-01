-- Avisos fiscais lidos à mão nos portais sem API (UVT da SEFAZ-RN, prefeitura, FGTS Digital, Regularize da PGFN), 01/12/2026.
-- O que não é dívida (críticas da SEFAZ, certidão negada, declaração zerada, acordo em atraso) entra aqui e aparece em
-- "O que pede atenção" da página Fiscal (components/Receita.tsx), junto com os avisos calculados da Receita.
-- Ao ler o portal de novo: arquive os avisos antigos daquela fonte (arquivado_em) e cadastre os novos. Nada se apaga.
create table if not exists public.fiscal_alertas (
  id bigint generated always as identity primary key,
  cnpj text not null references public.fiscal_empresas(cnpj),
  orgao text not null check (orgao in ('Receita Federal', 'PGFN', 'Estado', 'Prefeitura', 'FGTS')),
  nivel text not null check (nivel in ('erro', 'atencao', 'info')),
  titulo text not null,
  detalhe text not null,
  data date,                 -- data do fato (crítica, vencimento, prazo), se houver
  fonte text not null,       -- ex.: 'UVT SEFAZ-RN · 01/12/2026'
  data_base date not null,   -- dia da leitura
  criado_em timestamptz not null default now(),
  arquivado_em timestamptz
);
alter table public.fiscal_alertas enable row level security;
drop policy if exists "ver alertas fiscais" on public.fiscal_alertas;
create policy "ver alertas fiscais" on public.fiscal_alertas for select to authenticated using (public.receita_pode_ver(auth.uid()));
drop trigger if exists fiscal_alertas_sem_exclusao on public.fiscal_alertas;
create trigger fiscal_alertas_sem_exclusao before delete on public.fiscal_alertas for each row execute function public.bloquear_exclusao();
