# Planilha fiscal da contabilidade

A planilha vai e volta: a contabilidade preenche, nós cadastramos na TOTVS e devolvemos atualizada para ela analisar.

## Onde está

Em `privado/menus/joao-pessoa/` (só no computador do Kaliel, fora do GitHub):

- **`Tabela_fiscal_..._PB_atualizada_1612.xlsx`:** a tabela limpa, lida da TOTVS, com a coluna Situação. É o ponto de partida.
- **`Tabela_fiscal_..._PB_itens_novos_1612.xlsx`:** a versão para a contabilidade, com amarelo no que não veio dela e a aba "Para a contabilidade".

Procure sempre a mais nova. A original da contabilidade não se altera: trabalhe numa cópia com a data no nome.

## Como montar

1. Mesmo formato e mesma ordem de colunas da original, sem inventar coluna no meio.
2. Uma coluna a mais no fim, **Situação**, com Ativo ou Inativo e filtro.
3. Os dados saem da leitura da TOTVS feita na hora, não da memória nem da planilha antiga.
4. NCM, CEST, CST, CFOP e cClassTrib como **texto**, para não perder o zero da frente (000, 060, 0202300).
5. O que não veio da contabilidade fica em amarelo e na aba "Para a contabilidade", com o motivo e a lei.
6. Compare a nova com a original e liste tudo o que mudou. Mudança que você não sabe explicar é erro.

## O que perguntar à contabilidade

Uma pergunta por assunto, com a sugestão e a fonte:

- O item novo (código, nome, NCM, CEST, CST) está certo?
- A taxa de rolha fica com 20% cheio?
- Os drinks seguem com CST 060 e CEST 0202300?
- O benefício de 2,4% foi prorrogado para 2027? Qual decreto?
- Como ficam PIS, Cofins, CBS e IBS a partir de 01/01/2027?
- O produto 999 SERVICO e a gorjeta: qual tributação?

Mensagem pronta: "Segue a tabela fiscal do Cicchetti João Pessoa atualizada com o que está hoje na TOTVS. O que não veio de vocês está em amarelo e explicado na aba 'Para a contabilidade'. Podem conferir e devolver com as correções?"
