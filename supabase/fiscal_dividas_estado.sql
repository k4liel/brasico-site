-- =====================================================================
-- Painel de dívidas: órgão "Estado" (SEFAZ-RN) (01/12/2026)
--  - Lido na UVT da SEFAZ-RN (extrato fiscal de cada inscrição, com o e-CNPJ do sócio no Chrome):
--    parcelas dos parcelamentos do ICMS e a dívida ativa estadual (PGE). Lançamento à mão, como
--    Prefeitura e FGTS (origem 'levantamento'); ao ler de novo, arquive os antigos e cadastre os novos.
-- =====================================================================
alter table public.fiscal_dividas drop constraint if exists fiscal_dividas_orgao_check;
alter table public.fiscal_dividas add constraint fiscal_dividas_orgao_check
  check (orgao in ('Receita Federal', 'PGFN', 'Estado', 'Prefeitura', 'FGTS'));
