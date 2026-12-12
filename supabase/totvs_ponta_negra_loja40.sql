-- Cicchetti Ponta Negra passa da loja 20 ("Midway antigo") para a loja 40 da TOTVS (12/12/2026, pedido do dono).
-- A migração no Chef Web foi feita em 11/12/2026: até 10/12 as vendas estão na loja 20 (já guardadas em totvs_dias),
-- de 11/12 em diante na loja 40. Para o grupo é a mesma casa e o mesmo faturamento: a unidade continua 'ponta_negra'.
-- O token da API vale para todas as lojas do usuário: o serial já guardado (totvs_serial_ponta_negra) abre a loja 40.
-- Releitura de um dia antigo (até 10/12) agora pergunta à loja 40 e volta vazia; o gatilho totvs_dias_sem_apagar
-- impede que isso apague o dia guardado.

update public.totvs_unidades set loja = 40 where id = 'ponta_negra';

-- Conferido em 12/12/2026: 11/12 = 37 vendas, R$ 4.754,04 (NFC-e autorizadas); hoje entrando pela leitura ao vivo.
