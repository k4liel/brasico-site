# Chef Web: passo a passo das telas

Endereço: https://chefwebcloud.chef.totvs.com.br. Lojas: 1 Cicchetti Pipa, 20 Midway antigo (encerrado, não mexer), 40 Ponta Negra, 50 João Pessoa, 100 Filha da Lua.

## Entrar e escolher a loja

1. Abra `/Login`. A pessoa digita usuário e senha e escolhe a loja (o "ambiente").
2. Confira o nome da loja no topo, por exemplo "CICCHETTI JOAOPESSOA - 50". Trocar de loja vale para todas as abas abertas.
3. Ande pelos menus. Abrir um endereço interno logo depois do login derruba a sessão.
4. Se tudo leva a `/Warning`, a sessão caiu: a pessoa entra de novo.

## Cadastrar um produto

Menu Cadastros › Produtos › Novo.

1. **Código:** obrigatório, o sistema não numera. Use o próximo número livre da planilha.
2. **Nome, descrição e texto fiscal:** iguais, em maiúsculas e sem acento. Só aceita letras, números, espaço e `. + * % & $ -`. Nada de parênteses, apóstrofo ou barra. Itens do menu executivo começam com "EXE - ".
3. **Preço:** com vírgula (45,00).
4. **Grupo e subgrupo:** se não existir, crie antes em Cadastros › Grupos e Subgrupos.
5. **Local de impressão:** veja a lista abaixo.
6. **NCM e CEST:** preencha os dois e confira de novo no fim. A tela troca um pelo outro sozinha.
7. **Tipo do item:** 00 (mercadoria para revenda), como nos outros.
8. **Impostos:** Tributo, CST, CFOP, ICMS, redução, PIS, Cofins, CST e cClassTrib do IBS/CBS. **Os dados fiscais não vêm da regra do NCM:** preencha à mão pela tabela.
9. **Salvar.** À pergunta "deseja cadastrar outro?", responda Não.
10. **Abra a ficha de novo** e confira tudo.

## Para onde o pedido imprime (loja 50)

- **COPA 3:** aperitivos, carpaccio, tartare e saladas.
- **COPA 2:** sobremesas.
- **COPA:** pizzas.
- **COZINHA:** fritti, risotos, massas, peixes e grelhados, burger, acompanhamentos e embalagem.
- **BAR:** todas as bebidas, cafés, clericot e taxa de rolha.
- **Executivo e kids:** cada item vai para a praça que o prepara.

## Mudar preço, nome ou dado fiscal

1. Na lista, abra o produto, mude só o campo pedido e salve.
2. Confira que nada mais mudou, principalmente NCM, CEST e redução da base (88% na comida).

## Inativar ou ativar

1. Na lista, selecione a linha do produto.
2. Operações › Ativar/Inativar › Sim.
3. É liga e desliga: rodar duas vezes desfaz. Confira a coluna Desativado.
4. Faça numa aba só. Só o botão da tela funciona: chamar o endereço direto responde "ok" e não muda nada.

## NCM e CEST que não existem na lista

Cadastros › Fiscal › NCM. Cada linha é um par NCM + CEST.

1. Novo, digite o NCM e a descrição.
2. Digite o CEST e saia do campo para o nome aparecer.
3. Salve. A linha fica só com a loja, não na tabela geral: o caixa pode recusar (veja os problemas).

## Regra fiscal do NCM na loja

Manutenção › Manutenção em Massa › aba "NCM x Dados fiscais". Uma regra por NCM + CEST, UF (PB), regime (3, Normal) e loja (50). Para conferir todas: Relatórios › Fiscal › Relatório de Regras Fiscais. Em 16/12/2026 a loja 50 tinha 18 regras. Criou NCM novo, crie a regra dele.

## Mandar para o caixa: Carga PDV

O caixa só conhece o cadastro novo depois da carga.

1. **Tenha o sim do dono.** De preferência com o restaurante fechado.
2. Manutenção › Gerenciamento de Carga PDV › Seleciona Loja › marque só a loja certa › confirme.
3. Filtre pela loja e pela data e espere a situação "Finalizado".
4. No caixa, faça uma venda de teste com um prato, um café, um clericot e a taxa de rolha. Confira preço, imposto e impressora.
5. Imprima de novo a "Listagem de produtos e tributos com problemas".

## Abrir uma loja nova no Chef Web

Ordem que funcionou em João Pessoa:

1. **Loja:** regime tributário (Lucro Presumido = "Regime Normal"), UF e CNPJ conferidos em Cadastros › Lojas.
2. **Planilha fiscal da contabilidade** daquele estado, antes de cadastrar qualquer produto.
3. **NCM e CEST** que faltam e depois as **regras fiscais**.
4. **Grupos e subgrupos**, depois os **produtos**.
5. **Cartões:** Cadastros › Cartões de Crédito › Replicar de outra loja. Tire os que a casa não usa.
6. **Plano de contas e DRE:** botão Replicar de cada tela.
7. **Contas financeiras:** banco e caixa. Agência e conta, só a pessoa digita.
8. **Formas de pagamento:** ligue cada uma à conta e à entrada certa. Cheque não se exclui, só se inativa.
9. **Carga PDV** e listagem de problemas no caixa.
10. **NFC-e:** certificado e CSC daquele estado, com a contabilidade e a TOTVS.
11. **Botões do PDV, impressoras e garçons** no caixa.
12. **No Brasico:** a unidade em `totvs_unidades` (veja "Vendas TOTVS" no CLAUDE.md) para as vendas aparecerem.

Copiar de outra loja só serve para o que não é fiscal. Produto e imposto de outro estado não se copiam.
