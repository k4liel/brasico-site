-- Filial 0003 da Brasico77 (antigo hotel Sempre Vivo, inscrição baixada) com cadastro próprio na página Fiscal
-- (08/12/2026, pedido do dono: "separar por CNPJ, pra vermos o que cada um deve separadamente").
-- Até aqui as dívidas dela (prefeitura e PGE estadual) estavam guardadas na matriz, com uma nota no detalhe.
update public.fiscal_empresas set ordem = ordem + 1 where ordem >= 3 and cnpj <> '24021962000357';

insert into public.fiscal_empresas (cnpj, ordem, apelido, papel, grupo, unidades, observacao, situacao, municipio, uf)
values ('24021962000357', 3, 'Brasico77 · filial 0003', 'Antigo hotel Sempre Vivo (filial 0003, baixada)', 'operacao',
        'Sempre Vivo Hotel (antigo, parado em 05/2024)',
        'Inscrição baixada. Ainda deve taxas e ISS retido na prefeitura de Tibau do Sul e ICMS na dívida ativa da PGE do RN, que travam a certidão estadual da matriz.',
        'BAIXADA', 'TIBAU DO SUL', 'RN')
on conflict (cnpj) do nothing;

update public.fiscal_empresas set apelido = 'Brasico77 · filial 0002' where cnpj = '24021962000276' and apelido = 'Brasico77 · filial';

-- As dívidas e o aviso da 0003 passam para o CNPJ dela
update public.fiscal_dividas set cnpj = '24021962000357'
 where cnpj = '24021962000195' and arquivado_em is null and (detalhe ilike 'Filial 0003%' or detalhe ilike 'Da filial 0003%');
update public.fiscal_alertas set cnpj = '24021962000357'
 where cnpj = '24021962000195' and arquivado_em is null and titulo ilike 'Filial 0003%';

-- A inscrição está baixada: não precisa ler NFS-e dela (a linha entra sozinha em nfse_empresas)
update public.nfse_empresas set ativa = false where cnpj = '24021962000357';
