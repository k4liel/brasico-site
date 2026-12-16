# Problemas que já apareceram e como resolver

## No caixa: "Listagem de produtos e tributos com problemas"

- **CST 060 sem CEST:** o caixa exige CEST quando o CST é 060. Preencha o CEST do item. Nos drinks foi o 0202300 (37 itens, corrigidos em 05/12/2026).
- **"NCM inválido ou não preenchido" em 22029100 e 22029900** (cerveja sem álcool, energético, drinks sem álcool):
  - O NCM está certo. A tabela padrão da TOTVS é antiga: tem o 22029000, que não existe mais, e não tem esses dois.
  - A linha criada à mão fica só com a loja, e o caixa pode não aceitar.
  - Faça a Carga PDV e imprima a listagem de novo. Se continuar, abra chamado na TOTVS pedindo os NCMs 2202.91.00 e 2202.99.00 na tabela padrão, com os CEST 03.022.01 e 03.013.00.
  - Não troque pelo 22029000: a SEFAZ recusa (rejeição 778).

Texto pronto para o chamado: "A tabela padrão de NCM do Chef Web está desatualizada. Faltam os NCMs vigentes 2202.91.00 (CEST 03.022.01) e 2202.99.00 (CEST 03.013.00). Eles foram criados só na loja e o PDV acusa NCM inválido. Peço a inclusão na tabela padrão e uma nova carga para a loja."

## Na tela do Chef Web

- **NCM e CEST se trocam sozinhos:** ao mudar um, a tela consulta o cadastro e muda o outro. Já aconteceu: CEST 0301300 virou o NCM 22029000, e o vinho 22042100 virou 22041010. Confira os dois antes e depois de salvar.
- **Redução de 88% zerada nas fichas:** em 16/12/2026 os 116 itens de comida estavam com redução zero, embora a regra do NCM continuasse com 88%. A causa não foi descoberta. Foi corrigido. Toda vez que mexer na loja 50, confira esse campo, porque sem ele o ICMS sai de 2,4% para 20%.
- **Inativar não aplica:** use o botão da tela, não o endereço direto.
- **Dados fiscais em branco no produto novo:** normal, a regra do NCM não preenche a ficha.
- **Nome recusado:** tire parênteses, apóstrofo, barra e acentos.
- **Sessão caiu (`/Warning`):** volte a `/Login` e a pessoa entra de novo.
- **Tela lenta em aba escondida:** o navegador segura o `setTimeout`. O script usa um Worker para isso.
- **Duas abas gravando ao mesmo tempo:** divida os códigos entre as abas e nunca use mais de uma para inativar.

## Na conferência

- **"Bateu tudo" só vale com prova:** compare todos os campos e diga o que ficou diferente. Já dissemos que tudo batia quando o CEST dos drinks estava em branco na planilha.
- **Contagem:** o produto 999 SERVICO não é da planilha. Conte separado. Em 16/12/2026: 198 itens (168 ativos e 30 inativos) e mais o 999.
- **Leis fora do ar:** o site do Planalto às vezes não responde. Use o texto da Câmara ou a biblioteca fiscal do Brasico.

## O que ainda está em aberto (16/12/2026)

- Carga PDV da loja 50 depois das mudanças de 16/12.
- Venda de teste: a rolha sai com 20% cheio?
- Os quatro itens do "NCM inválido" somem depois da carga?
- Contabilidade: validar rolha, cafés, clericot, lobster salad, CEST dos drinks e o produto 999.
- Benefício de 2,4% para 2027 e a virada do IBS/CBS.

Antes de confiar nesta lista, veja no CLAUDE.md se algo já foi resolvido.
