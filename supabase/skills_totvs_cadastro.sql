-- Skills contábeis: área "TOTVS: cadastro e fiscal do caixa" (16/12/2026, pedido do dono: "uma skill completa para nós e
-- para o Brasico"). O texto é um só: os guias de .claude/skills/totvs-cadastro/ no GitHub. Este arquivo lê os guias e
-- monta as 13 skills da página /skills. Mudou um guia? Envie para a main e rode este arquivo de novo (pode repetir:
-- atualiza as mesmas linhas, nada se apaga). Só SQL Editor ou conector do Supabase; nenhuma função fica no banco.

-- Um guia do GitHub (recusa página de erro ou arquivo vazio)
create function pg_temp.guia(arquivo text) returns text language plpgsql as $$
declare r extensions.http_response;
begin
  select * into r from extensions.http_get(
    'https://raw.githubusercontent.com/k4liel/brasico-site/main/.claude/skills/totvs-cadastro/' || arquivo);
  if r.status <> 200 or length(r.content) < 500 then raise exception 'guia % não veio (HTTP %)', arquivo, r.status; end if;
  return replace(r.content, E'\r', '');
end $$;

-- Uma parte do guia (o "## Título" até o próximo)
create function pg_temp.parte(md text, titulo text) returns text language plpgsql as $$
declare i int; resto text; f int;
begin
  i := strpos(md, E'\n## ' || titulo || E'\n');
  if i = 0 then raise exception 'parte "%" não existe no guia', titulo; end if;
  resto := substr(md, i + 1);
  f := strpos(substr(resto, 4), E'\n## ');
  return btrim(case when f = 0 then resto else left(resto, f + 2) end, E'\n ');
end $$;

-- Markdown → texto da página: títulos em maiúsculas, linhas de tabela em lista, sem ** nem links
create function pg_temp.texto(md text) returns text language sql as $$
  select string_agg(case
      when l ~ '^#+ ' then upper(regexp_replace(l, '^#+ ', ''))
      when l ~ '^\|' then '- ' || btrim(split_part(l, '|', 2)) || ': NCM ' || btrim(split_part(l, '|', 3))
        || ' · CEST ' || btrim(split_part(l, '|', 4)) || ' · Perfil ' || btrim(split_part(l, '|', 5))
      else regexp_replace(replace(replace(l, '**', ''), '`', ''), '\[([^\]]+)\]\((referencias|scripts)/[^)]+\)', '\1', 'g') end,
    E'\n' order by n)
  from regexp_split_to_table(md, E'\n') with ordinality as t(l, n)
  where l !~ '^\|-' and l !~ '^\| Item \|'
$$;

with g as materialized (
  select pg_temp.guia('SKILL.md') s, pg_temp.guia('referencias/fiscal-paraiba.md') f, pg_temp.guia('referencias/chef-web.md') c,
         pg_temp.guia('referencias/problemas.md') p, pg_temp.guia('referencias/planilha.md') x
), skills(numero, titulo, descricao, tarefa, quando_usar, dicas, base) as (
  select v.* from g, lateral (values
    (1, 'Por onde começar: cadastro e fiscal na TOTVS',
      'As regras que não se quebram e o roteiro completo, do cardápio novo até o caixa vendendo certo.',
      'me guiar passo a passo numa mudança de cadastro na TOTVS, dizendo o que fazer primeiro e o que precisa de aprovação.',
      E'Chegou um cardápio novo\nVai mexer na TOTVS e não sabe por onde começar\nQuer passar o serviço para outra pessoa',
      'O Claude do projeto já tem este método (skill totvs-cadastro): basta pedir a mudança e entrar na TOTVS quando ele pedir.',
      pg_temp.parte(g.s, 'Regras que não se quebram') || E'\n\n' || pg_temp.parte(g.s, 'Roteiro')),
    (2, 'Classificar um item novo do cardápio (Paraíba)',
      'NCM, CEST, CST, CFOP, ICMS, PIS/Cofins e IBS/CBS de cada tipo de item do Cicchetti João Pessoa, com o motivo.',
      'classificar um item do cardápio do Cicchetti João Pessoa e dizer todos os campos fiscais dele.',
      E'Entrou um prato, drink ou bebida nova\nQuer conferir se um produto está com o imposto certo\nVai responder uma dúvida da contabilidade',
      'Só vale para João Pessoa (Paraíba, Lucro Presumido). Não use nas casas do Rio Grande do Norte.',
      pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.f, 'Tabela por tipo de item') || E'\n\n'
        || pg_temp.parte(g.f, 'Como pensar num item novo') || E'\n\n' || pg_temp.parte(g.f, 'Por que é assim') || E'\n\n' || pg_temp.parte(g.f, 'Fontes')),
    (3, 'Taxa de rolha, embalagem, couvert e gorjeta (Paraíba)',
      'Como cobrar na nota o que não é prato nem bebida: por que a rolha paga 20% cheio e a gorjeta tem regra própria.',
      'dizer como cadastrar e tributar uma taxa ou um serviço cobrado na conta do restaurante.',
      E'Vai criar uma taxa nova\nO cliente ou a contabilidade perguntou sobre a rolha\nVai cobrar couvert, embalagem ou entrega',
      'Não achamos resposta da SEFAZ-PB sobre rolha: a escolha segue o RICMS-PB e decisões de outros estados.',
      pg_temp.parte(g.f, 'Taxa de rolha, embalagem e gorjeta') || E'\n\n' || pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.f, 'Fontes')),
    (4, 'Cadastrar um produto novo no Chef Web',
      'Passo a passo da tela: código, nome aceito, preço, grupo, impressora, NCM, CEST e impostos.',
      'me acompanhar no cadastro de um produto novo, campo por campo, e conferir no fim.',
      E'Vai cadastrar um item\nQuer saber em que impressora o pedido sai\nO Chef Web recusou o nome do produto',
      'A tela troca NCM e CEST sozinha. Abra a ficha de novo depois de salvar e confira os dois.',
      pg_temp.parte(g.c, 'Entrar e escolher a loja') || E'\n\n' || pg_temp.parte(g.c, 'Cadastrar um produto') || E'\n\n'
        || pg_temp.parte(g.c, 'Para onde o pedido imprime (loja 50)') || E'\n\n' || pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.f, 'Tabela por tipo de item')),
    (5, 'Mudar preço, inativar ou reativar um produto',
      'Como mudar só o que foi pedido e como tirar um item do menu sem apagar nada.',
      'me orientar a mudar um preço ou inativar um item sem estragar o resto do cadastro.',
      E'Reajuste de preços\nUm item saiu do menu\nUm item voltou',
      'Ativar/Inativar é liga e desliga: apertar duas vezes desfaz. Confira a coluna Desativado.',
      pg_temp.parte(g.c, 'Entrar e escolher a loja') || E'\n\n' || pg_temp.parte(g.c, 'Mudar preço, nome ou dado fiscal') || E'\n\n'
        || pg_temp.parte(g.c, 'Inativar ou ativar') || E'\n\n' || pg_temp.parte(g.p, 'Na tela do Chef Web')),
    (6, 'Criar NCM, CEST e regra fiscal na loja',
      'O que fazer quando o NCM não aparece na lista e como criar a regra fiscal por estado.',
      'me ajudar a criar um NCM com CEST e a regra fiscal dele na loja certa.',
      E'O NCM não aparece na lista do Chef Web\nEntrou um tipo de produto que a loja nunca vendeu\nVai revisar as regras fiscais',
      'O NCM criado à mão fica só com a loja, e o caixa pode recusar. Veja a skill da listagem de problemas.',
      pg_temp.parte(g.c, 'NCM e CEST que não existem na lista') || E'\n\n' || pg_temp.parte(g.c, 'Regra fiscal do NCM na loja') || E'\n\n'
        || pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.p, 'Na tela do Chef Web')),
    (7, 'Resolver a listagem de problemas do caixa',
      'CST 060 sem CEST, "NCM inválido" e o texto pronto do chamado para a TOTVS.',
      'ler a "Listagem de produtos e tributos com problemas" do caixa que vou colar e dizer como resolver cada linha.',
      E'O caixa imprimiu a listagem de problemas\nUma venda não autoriza por causa de NCM ou CEST\nVai abrir chamado na TOTVS',
      'Cole a listagem inteira. Nunca troque o NCM por um antigo só para o erro sumir: a SEFAZ recusa a nota.',
      pg_temp.parte(g.p, 'No caixa: "Listagem de produtos e tributos com problemas"') || E'\n\n' || pg_temp.parte(g.f, 'Tabela por tipo de item') || E'\n\n'
        || pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.c, 'Mandar para o caixa: Carga PDV')),
    (8, 'Mandar o cadastro para o caixa (Carga PDV) e testar',
      'Quando fazer a carga, onde clicar e o que conferir na venda de teste.',
      'me guiar na Carga PDV e montar a lista do que conferir na venda de teste.',
      E'O cadastro mudou e o caixa ainda mostra o antigo\nAntes de abrir a casa com menu novo',
      'De preferência com o restaurante fechado. O caixa só conhece a mudança depois da carga.',
      pg_temp.parte(g.c, 'Mandar para o caixa: Carga PDV') || E'\n\n' || pg_temp.parte(g.p, 'No caixa: "Listagem de produtos e tributos com problemas"')),
    (9, 'Comparar o cardápio com a TOTVS e a planilha',
      'Como achar o que está com preço diferente, o que falta, o que sobra e o que está com imposto errado.',
      'comparar três listas que vou colar (cardápio, produtos da TOTVS e planilha fiscal) e separar as diferenças.',
      E'Saiu cardápio novo\nQuer ter certeza de que tudo bate\nRevisão do mês',
      'Nome parecido não é prova de que é o mesmo item. Na dúvida, pergunte à cozinha ou ao bar.',
      pg_temp.parte(g.s, 'Roteiro') || E'\n\n' || pg_temp.parte(g.p, 'Na conferência') || E'\n\n' || pg_temp.parte(g.f, 'Tabela por tipo de item')),
    (10, 'Planilha fiscal: montar e mandar para a contabilidade',
      'O formato, o que marcar em amarelo, o que perguntar e a mensagem pronta.',
      'montar a mensagem e a lista de perguntas para a contabilidade a partir do que mudou no cadastro.',
      E'Cadastrou item que não veio da planilha\nVai devolver a planilha para análise\nA contabilidade mandou correções',
      'A planilha da contabilidade manda. O que nós sugerimos vai sempre marcado, com o motivo e a lei.',
      substr(g.x, strpos(g.x, E'\n') + 2)),
    (11, 'Abrir uma loja nova no Chef Web',
      'A ordem que funcionou em João Pessoa, da planilha da contabilidade até a unidade aparecer no Brasico.',
      'montar um checklist para abrir uma loja nova no Chef Web, com responsável e prazo em cada passo.',
      E'Vai abrir uma casa nova\nUma casa vai mudar de CNPJ ou de loja na TOTVS',
      'Cartões, plano de contas e DRE se copiam de outra loja. Produto e imposto de outro estado, nunca.',
      pg_temp.parte(g.c, 'Abrir uma loja nova no Chef Web') || E'\n\n' || pg_temp.parte(g.c, 'Entrar e escolher a loja') || E'\n\n' || pg_temp.parte(g.p, 'Na tela do Chef Web')),
    (12, 'O que muda em 31/12/2026 e em 2027 (Paraíba)',
      'O fim do prazo do benefício de 2,4% e a virada do PIS/Cofins para a CBS: o que conferir e quando.',
      'dizer o que precisa mudar no cadastro por causa dessas datas e montar as perguntas para a contabilidade.',
      E'Perto da virada do ano\nA contabilidade ou a TOTVS avisou de mudança de imposto',
      'A prorrogação do benefício até 31/12/2026 não foi conferida no Diário Oficial da Paraíba. Peça o decreto à contabilidade.',
      pg_temp.parte(g.f, 'Datas que mudam tudo') || E'\n\n' || pg_temp.parte(g.f, 'Os quatro perfis') || E'\n\n' || pg_temp.parte(g.f, 'Fontes')),
    (13, 'Consulta completa: tudo sobre cadastro e fiscal na TOTVS',
      'Todos os guias juntos, para perguntar qualquer coisa de uma vez.',
      'responder qualquer dúvida sobre cadastro de produtos, imposto e caixa na TOTVS.',
      E'Não sabe em qual skill está a resposta\nQuer dar o assunto inteiro para outra inteligência artificial',
      'É a mais longa. Para uma dúvida só, use a skill do assunto: a resposta sai mais direta.',
      pg_temp.parte(g.s, 'Regras que não se quebram') || E'\n\n' || g.f || E'\n\n' || g.c || E'\n\n' || g.p || E'\n\n' || g.x)
  ) v
)
insert into public.skills_contabeis (area_slug, area_nome, numero, titulo, descricao, prompt, quando_usar, dicas)
select 'totvs-cadastro', 'TOTVS: cadastro e fiscal do caixa', numero, titulo, descricao,
  'Você é especialista em cadastro de produtos e fiscal de restaurante e atende o grupo Brasico. Conhece o TOTVS Chef Web e as regras do Cicchetti João Pessoa (loja 50, Paraíba, Lucro Presumido).'
  || E'\n\nTAREFA\nQuero que você me ajude a: ' || tarefa
  || E'\n\nCOMO RESPONDER\n- Use a BASE DE REFERÊNCIA abaixo. Ela foi montada em 16/12/2026 com o que foi feito e conferido na loja.'
  || E'\n- A planilha fiscal da contabilidade manda. O que não está nela é sugestão: diga isso e cite a fonte.'
  || E'\n- A regra fiscal é só da Paraíba. Para outro estado, avise que a base não serve.'
  || E'\n- Se algo não estiver na base ou puder ter mudado, escreva [VERIFICAR] e diga onde conferir. Não invente NCM, CEST, alíquota nem lei.'
  || E'\n- Nunca peça usuário, senha, número de série, agência ou conta.'
  || E'\n- Responda em português simples e termine com "O que fazer agora".'
  || E'\n\nMINHA SITUAÇÃO\n[descreva aqui o que aconteceu, com o nome do produto e a loja]'
  || E'\n\nBASE DE REFERÊNCIA\n' || pg_temp.texto(base),
  quando_usar, dicas
from skills
on conflict (area_slug, numero) do update set area_nome = excluded.area_nome, titulo = excluded.titulo, descricao = excluded.descricao,
  prompt = excluded.prompt, quando_usar = excluded.quando_usar, dicas = excluded.dicas, importado_em = now()
returning numero, titulo, length(prompt) as tamanho;
