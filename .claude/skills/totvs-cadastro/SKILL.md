---
name: totvs-cadastro
description: Cadastra, muda, confere e inativa produtos na TOTVS Chef Web e decide a tributação de cada item (NCM, CEST, CST, CFOP, ICMS, PIS/Cofins, IBS/CBS), com as regras da Paraíba do Cicchetti João Pessoa (loja 50), a planilha fiscal da contabilidade, os erros da listagem do caixa, a taxa de rolha, a Carga PDV e a abertura de uma loja nova. Use quando o usuário falar em cadastrar ou mudar produto, preço ou menu na TOTVS, NCM, CEST, "listagem de produtos com problemas", planilha fiscal, taxa de rolha, carga do caixa, inativar item ou abrir loja no Chef Web. Para ver quanto vendeu, use vendas-totvs.
---

# Cadastro de produtos e fiscal na TOTVS (Chef Web)

Método testado no Cicchetti João Pessoa (loja 50) em dezembro de 2026.

## Regras que não se quebram

1. **A planilha fiscal da contabilidade manda.** Não mude NCM, CST, alíquota ou qualquer dado fiscal por conta própria. O que ela não traz é sugestão: pesquise, mostre a fonte, peça a aprovação do dono e marque em amarelo e na aba "Para a contabilidade".
2. **Cada estado tem a sua regra.** João Pessoa é Paraíba: nunca use as casas do RN (Pipa, Ponta Negra, Filha da Lua) como exemplo, nem o contrário.
3. **Só grave o que foi pedido.** Mostre a lista do que vai mudar (antes → depois) e espere o sim.
4. **Releia depois de salvar.** Só diga "feito" depois de ler de novo a ficha gravada e comparar campo a campo.
5. **O login é da pessoa.** Nunca peça, digite nem mostre usuário, senha ou número de série. CAPTCHA também é com ela.
6. **Carga PDV só com o sim do dono**, de preferência com o restaurante fechado.
7. **Nada se apaga:** item que sai do menu é inativado.
8. Planilhas, preços em lote e dados de cliente ficam em `privado/`. Este repositório é público.

## Roteiro

1. **Junte as três fontes:** o cardápio em vigor (página Menus do Brasico), a planilha mais nova em `privado/menus/joao-pessoa/` e a TOTVS lida na hora.
2. **Entre na TOTVS:** abra `https://chefwebcloud.chef.totvs.com.br/Login` no navegador do app e peça para a pessoa entrar e escolher a loja. Confira o nome da loja no topo antes de qualquer coisa.
3. **Compare** e separe em quatro listas: preço diferente, falta na TOTVS, sobra na TOTVS (inativar), dado fiscal diferente da planilha. Nome parecido não é prova: na dúvida, pergunte.
4. **Classifique os itens novos** pela tabela de [fiscal-paraiba.md](referencias/fiscal-paraiba.md).
5. **Mostre e peça aprovação.**
6. **Grave** pelas telas ou com [chefweb.js](scripts/chefweb.js). Teste em **um** item, confira e só então faça os outros.
7. **Confira tudo** de novo (ficha gravada × planilha) e conte ativos e inativos.
8. **Atualize a planilha** no mesmo formato da contabilidade, com a coluna Situação (Ativo/Inativo).
9. **Pergunte da Carga PDV.** Depois dela: venda de teste e nova listagem de problemas no caixa.
10. **Registre no CLAUDE.md** o que mudou (sem senha nem dado sigiloso).

## O que ler, conforme a tarefa

- **Que NCM, CST, CEST ou alíquota usar; taxa de rolha, embalagem, gorjeta; o que muda em 2027:** [fiscal-paraiba.md](referencias/fiscal-paraiba.md)
- **Onde clicar, como cadastrar, mudar, inativar, criar NCM ou regra, mandar a carga, abrir loja nova:** [chef-web.md](referencias/chef-web.md)
- **Erro no caixa ou comportamento estranho da tela:** [problemas.md](referencias/problemas.md)
- **Montar ou atualizar a planilha e falar com a contabilidade:** [planilha.md](referencias/planilha.md)
- **Ler e gravar em lote pelo navegador:** [chefweb.js](scripts/chefweb.js), com as instruções no começo do arquivo

A mesma matéria, escrita para as pessoas, está no site em Fiscal e Contábil → Skills contábeis → "TOTVS: cadastro e fiscal do caixa" (tabela `skills_contabeis`, área `totvs-cadastro`). Mudou uma regra aqui, mude lá também.

## Como entregar

Português simples e curto: o que mudou, quantos itens, o que conferiu, o que ficou pendente e de quem depende. Se algo falhou ou não foi conferido, diga.
