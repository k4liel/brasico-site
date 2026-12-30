// A ficha da casa (página Casas) com dados inventados: nenhuma pendência some nem se repete, e as contas batem.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Ficha, Linha, Pendencia } from "../lib/casas/tipos.ts";
import { cnpj, dia, diaCurto, diasEntre, mesNome, pl, quando, reais, reaisCurto, soDia } from "../lib/casas/formato.ts";
import { achou, contar, explicar, jaDito, montarLinhas, nomeDeQuem, nomeProprio, numerosDoMes, prazosDaCasa, quemResolve, termosDe, textoDaLista, veredito } from "../lib/casas/ficha.ts";
import { assuntoDa, ASSUNTOS, curto, frase, mesesDoGrafico, raizDe, repartir } from "../lib/casas/assuntos.ts";

const CNPJ = "00000000000100", RAIZ = "00000000";
const pend = (chave: string, grupo: Pendencia["grupo"], mais: Partial<Pendencia> = {}): Pendencia => ({
  chave, grupo, bloco: "fiscal", tipo: grupo === "acao" ? "vencido" : grupo === "vence" ? "vence_em_breve" : "falta", gravidade: "atencao",
  titulo: `Teste ${chave}`, detalhe: null, quem_resolve: "Contador", data: null, dias: null, ...mais,
});
const dado = (campo: string, nome: string, mais = {}) => ({ campo, nome, valor: "Valor de teste", situacao: "ok" as const, fonte: "Documento de teste", conferido_em: "2030-06-01", quem_resolve: null, interno: false, ...mais });

const PENDENCIAS: Pendencia[] = [
  pend(`certidao:federal:${RAIZ}`, "acao", { gravidade: "urgente", detalhe: "Tirar outra.", empresa_toda: true }),
  pend(`federal:${RAIZ}`, "acao", { tipo: "divida", quem_resolve: "Contador da casa, na Receita", detalhe: "2 débitos em aberto.", empresa_toda: true }),
  pend(`divida:${CNPJ}:Estado`, "acao", { tipo: "divida" }),
  pend(`alerta:${RAIZ}:0`, "falta", { tipo: "alerta", titulo: "Aviso de teste" }),
  pend("licenca:1", "vence", { bloco: "licencas", gravidade: "urgente", dias: 20, data: "2030-07-05", quem_resolve: "Ana Teste leva o papel; o contador confere" }),
  pend("dado:inscricao_municipal", "falta", { bloco: "dados", tipo: "a_confirmar", gravidade: "info", detalhe: "Está no alvará antigo." }),
  pend("dado:inscricao_municipal", "acao", { bloco: "dados", tipo: "vencido", gravidade: "info" }), // duas na mesma linha: vale a pior
  pend("equipe:registro", "falta", { bloco: "equipe" }),
  pend("site:google", "falta", { bloco: "avaliacoes", quem_resolve: "Gerência da casa" }),
  pend("convencao", "falta", { bloco: "convencao", tipo: "a_confirmar" }),
  pend("sistema:caixa", "acao", { bloco: "sistemas", tipo: "parado", quem_resolve: "Administradores" }),
  pend("assunto:novo", "falta", { bloco: "menus", titulo: "Falta: assunto que a tela não conhece · Casa Teste", quem_resolve: null }),
  pend("dado:campo_novo", "falta", { bloco: "dados", titulo: "Falta: Campo novo" }),
];

const COMPLETA: Ficha = {
  unidade: "casa-teste", papel: "administrador", gerada_em: "2030-06-15T23:30:00-03:00", blocos: [], avisos: [], pendencias: PENDENCIAS,
  cadastro: {
    id: "casa-teste", nome: "Casa Teste", nome_curto: "Teste", cidade: "Cidade Teste", uf: "RN", partes: ["hotel", "restaurante"], tipo: "propria", situacao: "aberta", aberta_em: "2030-01-01", encerrada_em: null,
    endereco: { texto: "Rua Teste, 1", situacao: "ok", fonte: null, data: null }, organizacao: { id: "grupo", nome: "Grupo Teste", tipo: "grupo" }, franqueadora: null,
  },
  empresas: [{
    cnpj: CNPJ, nome: "EMPRESA TESTE LTDA.", apelido: "Empresa Teste", fantasia: null, matriz: true, negocio: true, papeis: [{ papel: "vende", texto: "Vende", a_confirmar: false }, { papel: "registra_equipe", texto: "Registra a equipe", a_confirmar: true }],
    cadastro: { data: "2030-06-01", fonte: "Receita", porte: "DEMAIS", socios: 1, capital: 1000, endereco: "RUA TESTE, 1", natureza: null, situacao: "ATIVA", aberta_em: "2020-01-01", atividade: "00.00-0-00 Restaurantes" },
    certificado: { validade: "2030-12-31", dias: 199, vencido: false, proprio: true, so_guardado: false }, compartilhada_com: [{ id: "outra", nome: "Outra Casa", como: "vende por ela" }],
  }],
  fiscal: {
    empresas: [{
      raiz: RAIZ, nome: "EMPRESA TESTE LTDA", apelido: "Empresa Teste", cnpjs_da_casa: [CNPJ], compartilhada_com: [{ id: "outra", nome: "Outra Casa", como: "vende por ela" }], regime: { nome: "Lucro Presumido", desde: "2024", situacao: "ok", fonte: null, data: null },
      federal: { lida: true, total: 1500.5, vencido: 1500.5, a_vencer: 0, debitos: 2, data: "2030-06-10", fonte: "Situação fiscal", desatualizada: false, por_imposto: [{ nome: "IRPJ", total: 1500.5 }], parcelamentos: null, divida_ativa: null, certidao: null },
      dividas: ["Estado", "Prefeitura"].map((orgao) => ({ orgao, cnpj: CNPJ, da_casa: true, total: 100, vencido: 60, parcela_atrasada: 0, a_vencer: 40, parcelado_em_dia: 0, sem_valor: 0, lancamentos: 2, desatualizada: false, fonte: null, data: "2030-06-09" })),
      alertas: [{ orgao: "Estado", nivel: "atencao", titulo: "Aviso de teste", detalhe: "Empresa Teste · motivo um · motivo dois", fonte: null, data: null }],
    }],
    certidoes: [{ nome: "Certidão federal", situacao: "vencido", validade: "2030-05-01", dias: -45, fonte: null, data: null, automatica: true, empresa: "Empresa Teste", raiz: RAIZ }],
    notas_compra: { mes: { notas: 3, valor: 300 }, mes_passado: { notas: 5, valor: 500 }, ultima: "2030-06-14", fonte: "Notas" },
  },
  licencas: {
    onde_se_edita: "ficha", aviso: null, lista: [
      { id: 1, nome: "Alvará", situacao: "em_vigor", validade: "2030-07-05", dias: 20, renovar_ate: "2030-06-20", fonte: "Papel", data: "2030-01-01" },
      { id: 2, nome: "Licença sanitária", situacao: "dispensado", validade: null, dias: null, fonte: null, data: null },
    ],
  },
  dados: [dado("horario_funcionamento", "Horário de funcionamento"), dado("inscricao_municipal", "Inscrição municipal", { valor: null, situacao: "a_confirmar", fonte: "Está no alvará antigo." }), dado("anotacoes_internas", "Anotações internas", { interno: true })],
  convencao: {
    situacao: "a_confirmar", texto: "Há 2 possíveis.", lista: ["XX000001/2030", "XX000002/2030"].map((registro) => ({
      registro, aditivos: [], nome: "Convenção de teste", inicio: "2030-01-01", fim: "2030-12-31", dias: 199, vencida: false, data_base: null, regra_feriado: "Vira folga.", dia_categoria: null, sindicato: null, situacao: "a_confirmar", fonte: null, data: null,
    })),
  },
  feriados: { cidade: "Cidade Teste/RN", ate: "2031-06-15", proximo: { dia: "2030-06-24", dias: 9, nome: "Feriado de teste", esfera: "municipal" }, lista: [{ dia: "2030-06-24", nome: "Feriado de teste", esfera: "municipal", lei: "" }] },
  equipe: {
    total: 2, com_ponto: 1, sem_ponto: 1, registro_lido: true, sem_registro: 1, escala_ate: "2030-06-20", fonte: "Escala", data: "2030-06-15", setores: [{ setor: "Cozinha", pessoas: 2 }], lideres: [],
    pessoas: [{ nome: "ANA TESTE", cargo: "COZINHEIRO III", setor: "Cozinha", bate_ponto: true, registrada: true }, { nome: "BIA TESTE", cargo: "???", setor: "Cozinha", bate_ponto: false, registrada: false }],
  },
  vendas: {
    mes: "2030-06-01", hoje: "2030-06-15",
    restaurante: {
      origem: "caixa", fonte: "Caixa", lida_em: "2030-06-15T23:00:00-03:00", primeira_venda: "2030-01-01", mes: { total: 1500, ate_ontem: 1400, contas: 70, pessoas: 150, dias_com_venda: 15 }, hoje: { total: 100, contas: 5 },
      mes_passado: { total: 2480, contas: 100, pessoas: 200, dias_com_venda: 31 }, ultimo_dia: { dia: "2030-06-15", total: 100, dias_atras: 0 },
    },
    hotel: null,
  },
  avaliacoes: {
    sites: ["hotel", "restaurante"].map((sobre) => ({ site: "tripadvisor", nome: "TripAdvisor", sobre, nota: 4.5, de: 5, avaliacoes: 10, posicao: null, endereco: null, lida_em: "2030-06-10T12:00:00Z", desatualizada: false })), falta: ["Google"],
  },
  menus: { instagram: "casateste", endereco: null, ativos: 1, lista: [{ codigo: "menu", titulo: "Menu", formato: null, paginas: 1, situacao: "ativo", atualizado_em: "2030-06-01T12:00:00Z" }] },
  sistemas: [{ sistema: "caixa", nome: "Caixa", situacao: "parado", texto: "Parado desde ontem", ultima_leitura: null }],
};

const com = (mais: Partial<Ficha>): Ficha => ({ ...COMPLETA, ...mais });
const so = (...blocos: (keyof Ficha)[]): Ficha => Object.fromEntries(Object.entries(COMPLETA).filter(([k]) => ["unidade", "papel", "gerada_em", "blocos", "avisos", ...blocos].includes(k))) as Ficha;
const linha = (f: Ficha, id: string): Linha => montarLinhas(f).find((l) => l.id === id)!;

// Vale para qualquer ficha, com todos os blocos ou quase nenhum
function conferir(f: Ficha) {
  const linhas = montarLinhas(f), ids = linhas.map((l) => l.id), nelas = linhas.flatMap((l) => l.pendencias);
  assert.equal(new Set(ids).size, ids.length, "id repetido");
  assert.equal(nelas.length, f.pendencias?.length ?? 0);
  for (const p of f.pendencias ?? []) assert.equal(nelas.filter((x) => x === p).length, 1, p.chave);
  const n = contar(f, linhas);
  for (const g of ["acao", "vence", "falta"] as const) assert.equal(n[g], (f.pendencias ?? []).filter((p) => p.grupo === g).length);
  assert.equal(n.ok, linhas.filter((l) => l.situacao === "ok").length);
  // Só pendência do banco pinta a linha
  for (const l of linhas) assert.equal(["acao", "vence", "falta"].includes(l.situacao), l.pendencias.length > 0, l.id);
  for (const p of prazosDaCasa(f, true)) assert.ok(ids.includes(p.id.split("#")[0]), p.id);
  for (const t of linhas.flatMap((l) => [l.rotulo, l.valor, l.detalhe, l.mais])) assert.doesNotMatch(t ?? "", / · |undefined|NaN|\bnull\b|—/);
  assert.equal(quemResolve(linhas).reduce((s, q) => s + q.linhas.length, 0), linhas.filter((l) => l.pendencias.length).length);
  assert.ok(numerosDoMes(f).length <= 5);
  for (const x of numerosDoMes(f)) assert.ok(x.valor && x.texto && x.fonte && !/undefined|NaN/.test(x.valor + x.texto), x.id);
  veredito(f, montarLinhas(f)); textoDaLista("Casa Teste", "2030-06-15", linhas);
  return linhas;
}

test("toda pendência cai em exatamente uma linha e a contagem bate", () => {
  const linhas = conferir(COMPLETA);
  for (const p of PENDENCIAS) assert.ok(linhas.find((l) => l.id === p.chave)?.pendencias.includes(p), p.chave);
});

test("chave que a tela não conhece ganha a própria linha, no capítulo do bloco", () => {
  const nova = linha(COMPLETA, "assunto:novo");
  assert.deepEqual([nova.capitulo, nova.rotulo, nova.situacao], ["presenca", "Assunto que a tela não conhece, Casa Teste", "falta"]);
  assert.equal(linha(COMPLETA, "dado:campo_novo").rotulo, "Campo novo");
  conferir(com({ pendencias: [pend("", "acao", { bloco: "bloco_novo" }), pend("", "falta", { bloco: "bloco_novo", titulo: "Outra" })] }));
});

test("a linha fica com a pior situação e guarda todas as pendências dela", () => {
  const l = linha(COMPLETA, "dado:inscricao_municipal");
  assert.deepEqual([l.situacao, l.etiqueta, l.pendencias.length], ["acao", "vencida", 2]);
  assert.equal(l.detalhe, "Está no alvará antigo."); // a pista não se repete quando a pendência diz o mesmo
  assert.equal(linha(COMPLETA, "licenca:1").etiqueta, "vence em 20 dias");
  assert.equal(linha(COMPLETA, "sistema:caixa").etiqueta, "parado");
});

test("franqueado, gerente e funcionário recebem blocos a menos e nada quebra", () => {
  conferir(com({ papel: "franqueado", dados: COMPLETA.dados!.filter((d) => !d.interno), equipe: { ...COMPLETA.equipe!, pessoas: undefined }, pendencias: PENDENCIAS.filter((p) => !p.chave.startsWith("alerta")), fiscal: { ...COMPLETA.fiscal!, empresas: COMPLETA.fiscal!.empresas.map(({ alertas, ...e }) => e as typeof e & { alertas: typeof alertas }) } }));
  conferir({ ...so("cadastro", "licencas", "dados", "convencao", "feriados", "equipe", "vendas", "avaliacoes", "menus", "pendencias"), papel: "gerente" });
  const f = { ...so("cadastro", "dados", "menus", "feriados"), papel: "funcionario" as const };
  assert.ok(conferir(f).some((l) => l.id === "dado:horario_funcionamento"));
  assert.deepEqual(veredito(f, montarLinhas(f)), { frase: "", apoio: "" });
  // Página do Brasico que só o administrador abre não vira link para os outros
  assert.ok(montarLinhas(COMPLETA).some((l) => l.link === "/receita"));
  assert.ok(!conferir(com({ papel: "equipe_central" })).some((l) => l.link?.startsWith("/")));
});

test("casa nova, sem nada lido, não quebra", () => {
  conferir(so());
  const f: Ficha = {
    ...so("cadastro"), pendencias: [], empresas: [], dados: [], feriados: { cidade: "Cidade Teste/RN", proximo: null, lista: [], ate: "2031-06-15" }, licencas: { lista: [], onde_se_edita: "ficha", aviso: null },
    fiscal: { empresas: [{ ...COMPLETA.fiscal!.empresas[0], regime: null, dividas: [], alertas: [], compartilhada_com: [], federal: { lida: false, motivo: "Não é lida" } }], certidoes: [], notas_compra: null }, convencao: { situacao: "falta", texto: null, lista: [] },
    equipe: { total: 0, com_ponto: 0, sem_ponto: 0, registro_lido: false, sem_registro: null, escala_ate: null, fonte: "Escala", data: "2030-06-15", setores: [], lideres: [] }, avaliacoes: { sites: [], falta: [] }, menus: { instagram: null, endereco: null, ativos: 0, lista: [] }, sistemas: [],
    vendas: { mes: "2030-06-01", hoje: "2030-06-15", hotel: { fonte: "Hotel", mes: null, mes_passado: null, agora: null }, restaurante: { origem: "caixa", fonte: "Caixa", lida_em: null, primeira_venda: null, mes: { total: 0, ate_ontem: 0, contas: null, pessoas: null, dias_com_venda: 0 }, hoje: null, mes_passado: null, ultimo_dia: null } },
  };
  conferir(f);
  assert.equal(veredito(f, montarLinhas(f)).frase, "Tudo em dia nesta casa.");
  assert.equal(numerosDoMes(f).find((n) => n.id === "restaurante")?.texto, "Nenhuma venda lida ainda.");
});

test("vendas se comparam por dia fechado", () => {
  // Maio: 2.480 em 31 dias = 80 por dia. Junho até ontem: 1.400 em 14 dias = 100 por dia. Hoje não entra
  const n = numerosDoMes(COMPLETA).find((x) => x.id === "restaurante")!;
  assert.deepEqual(n.variacao, { pct: 25, contra: "maio" });
  assert.match(n.texto, /25% acima de maio/);
  const r = COMPLETA.vendas!.restaurante!;
  const nova = com({ vendas: { ...COMPLETA.vendas!, restaurante: { ...r, mes_passado: null, mes: { ...r.mes, dias_com_venda: 4 } } } });
  const casaNova = numerosDoMes(nova).find((x) => x.id === "restaurante")!;
  assert.equal(casaNova.variacao, undefined);
  assert.match(casaNova.texto, /primeiros dias/i);
  assert.match(linha(nova, "vendas:mes").detalhe!, /primeiros dias/i);
  const hotel = { ate: "2030-06-14", receita: 1400, diarias: 14, ocupacao: 50, diaria_media: 100 };
  const h = numerosDoMes(com({ vendas: { ...COMPLETA.vendas!, hotel: { fonte: "Hotel", mes: hotel, mes_passado: { ...hotel, ate: "2030-05-31", receita: 6200 }, agora: null } } }));
  assert.deepEqual(h.map((x) => x.id), ["hospedagem", "restaurante", "ocupacao", "diaria", "equipe"]);
  assert.equal(h[0].variacao?.pct, -50); // 100 por dia contra 200 por dia
  assert.equal(h[2].parte, 0.5);
});

test("prazos: vencidos primeiro, depois por data, com o dia de renovar", () => {
  const p = prazosDaCasa(COMPLETA, false);
  assert.deepEqual(p.map((x) => [x.id, x.tipo, x.dias, x.vencido]), [
    [`certidao:federal:${RAIZ}`, "validade", -45, true], ["licenca:1#renovar", "renovar", 5, false], ["licenca:1", "validade", 20, false], [`certificado:${CNPJ}`, "validade", 199, false],
  ]); // convenção a confirmar e licença dispensada ficam de fora
  assert.equal(prazosDaCasa(COMPLETA, true).filter((x) => x.tipo === "feriado").length, 1);
  const certa = com({ convencao: { situacao: "confirmado", texto: null, lista: [{ ...COMPLETA.convencao!.lista[0], situacao: "confirmado" }] } });
  assert.ok(prazosDaCasa(certa, false).some((x) => x.id === "convencao:XX000001/2030"));
  // Vencida, o dia de renovar some; e matriz e filial com o mesmo certificado contam um prazo só
  const licenca = { ...COMPLETA.licencas!.lista[0], validade: "2030-06-01" }, e = COMPLETA.empresas![0];
  const f = com({ licencas: { ...COMPLETA.licencas!, lista: [licenca] }, empresas: [{ ...e, cnpj: "00000000000200", certificado: { ...e.certificado!, proprio: false } }, e] });
  assert.deepEqual(prazosDaCasa(f, false).filter((x) => x.id.startsWith("licenca")).map((x) => x.id), ["licenca:1"]);
  assert.deepEqual(prazosDaCasa(f, false).filter((x) => x.id.startsWith("certificado")).map((x) => x.id), [`certificado:${CNPJ}`]);
});

test("quem resolve: o contador é um só, e cargo não se mistura com nome", () => {
  for (const t of ["Contador", "Contador da casa, na Prefeitura de Cidade Teste", "Contador ou sindicato"]) assert.equal(nomeDeQuem(t), "Contador");
  assert.equal(nomeDeQuem("Gerência do hotel, no portal"), "Gerente da casa");
  assert.equal(nomeDeQuem("Ana Teste fotografa o que está na parede; o contador completa"), "Ana Teste");
  assert.equal(nomeDeQuem("Ana ou Bia"), "Ana ou Bia");
  assert.equal(nomeDeQuem(null), "Responsável a definir");
  assert.equal(nomeDeQuem("Responsável pelas licenças (nome a confirmar)"), "Responsável a definir");
  const q = quemResolve(montarLinhas(COMPLETA));
  assert.deepEqual([q[0].nome, q[0].linhas.length], ["Contador", 8]); // a linha com duas pendências conta uma vez
});

test("veredito", () => {
  assert.equal(veredito(COMPLETA, montarLinhas(COMPLETA)).frase, "5 pontos pedem ação e 1 prazo acaba em 20 dias. 7 informações faltam ou precisam de confirmação.");
  const uma = com({ pendencias: PENDENCIAS.filter((p) => p.grupo === "falta").slice(0, 1) });
  assert.equal(veredito(uma, montarLinhas(uma)).frase, "1 informação falta ou precisa de confirmação.");
  assert.match(veredito(COMPLETA, montarLinhas(COMPLETA)).apoio, /^Quem mais resolve: contador e /);
});

test("a dívida da empresa inteira diz com quem é dividida", () => {
  const l = linha(COMPLETA, `federal:${RAIZ}`);
  assert.ok(l.empresaToda);
  assert.match(l.detalhe!, /da empresa inteira, a mesma de Outra Casa: conta uma vez só\.$/);
  assert.equal(linha(COMPLETA, `alerta:${RAIZ}:0`).detalhe, "Motivo um, motivo dois.");
  // A outra casa só registra a equipe nesta empresa: a dívida não aparece lá
  const empresa = COMPLETA.fiscal!.empresas[0], f: Ficha = { ...COMPLETA, fiscal: { ...COMPLETA.fiscal!, empresas: [{ ...empresa, compartilhada_com: [{ id: "outra", nome: "Outra Casa", como: "registra a equipe nela", vende: false }] }] } };
  assert.doesNotMatch(linha(f, `federal:${RAIZ}`).detalhe!, /empresa inteira/);
});

test("mensagem da Receita e parcelamento rescindido ficam com as outras linhas da empresa", () => {
  const f: Ficha = { ...COMPLETA, pendencias: [...COMPLETA.pendencias!, pend(`mensagem:${RAIZ}:1`, "acao", { bloco: "fiscal", titulo: "Mensagem da Receita sem ler · Empresa Teste" })] };
  const fiscal = montarLinhas(f).filter((l) => l.capitulo === "fiscal"), l = linha(f, `mensagem:${RAIZ}:1`);
  assert.deepEqual([l.rotulo, l.secao, l.situacao], ["Mensagem da Receita sem ler", "Empresa Teste", "acao"]);
  const secoes = fiscal.map((x) => x.secao), trocas = secoes.filter((x, i) => x !== secoes[i - 1]);
  assert.equal(trocas.length, new Set(secoes).size); // nenhuma seção aparece duas vezes
});

test("prazo só fica amarelo quando o banco diz que vence", () => {
  const perto = (f: Ficha) => prazosDaCasa(f, true).filter((p) => p.perto).map((p) => p.id);
  assert.deepEqual(perto(COMPLETA), ["licenca:1#renovar", "licenca:1"]);
  assert.deepEqual(perto({ ...COMPLETA, pendencias: COMPLETA.pendencias!.filter((p) => p.chave !== "licenca:1") }), []);
  assert.deepEqual(perto({ ...COMPLETA, pendencias: undefined }), ["licenca:1#renovar", "licenca:1"]); // quem não recebe as pendências
});

test("licença: primeiro o que fazer, e nada dito duas vezes", () => {
  const licenca = {
    id: 7, nome: "Licença de teste", situacao: "negado", validade: null, dias: null, orgao: "Órgão Teste", numero: "123/2030", detalhes: "Negada em 01/06/2030.", fonte: null, data: null,
    proxima_acao: "O contador corrige o arquivo do mês. A empresa paga o que deve.", observacao: "Motivos: arquivo errado e dívida antiga.",
  };
  const f = com({ licencas: { ...COMPLETA.licencas!, lista: [licenca] }, pendencias: [pend("licenca:7", "acao", { bloco: "licencas", tipo: "negado", detalhe: "Motivos: arquivo errado e dívida antiga de R$ 10,50. A empresa paga o que deve. O contador corrige o arquivo do mês." })] });
  const l = linha(f, "licenca:7");
  assert.equal(l.detalhe, "O contador corrige o arquivo do mês. A empresa paga o que deve. Motivos: arquivo errado e dívida antiga de R$ 10,50.");
  assert.equal(l.mais, "Negada em 01/06/2030. Órgão Teste. Número 123/2030.");
  assert.ok(jaDito(l)); // "Pedido negado" dispensa a etiqueta "negada"
  assert.equal(linha(COMPLETA, "licenca:1").valor, "Vale até 05/07/2030, daqui a 20 dias");
});

test("dia de renovar que já passou não é documento vencido", () => {
  const f = com({ licencas: { ...COMPLETA.licencas!, lista: [{ ...COMPLETA.licencas!.lista[0], renovar_ate: "2030-06-01" }] } });
  const p = prazosDaCasa(f, false).filter((x) => x.id.startsWith("licenca"));
  assert.deepEqual(p.map((x) => [x.id, x.vencido, x.nota]), [["licenca:1", false, "O prazo para pedir a renovação acabou em 01/06/2030"]]);
  assert.match(linha(f, "licenca:1").detalhe!, /acabou em 01\/06\/2030/);
});

test("com uma parte sem ler, ninguém diz que está tudo em dia", () => {
  const f = com({ pendencias: [], avisos: [{ bloco: "fiscal", texto: "Não foi lida." }] });
  assert.equal(veredito(f, montarLinhas(f)).frase, "Nada pendente no que foi lido.");
});

test("a sigla se explica uma vez", () => {
  assert.deepEqual(explicar("Fora do SPED", "O SPED de maio", null), ["Fora do SPED (arquivo mensal do ICMS)", "O SPED de maio", null]);
  assert.deepEqual(explicar("Dois motivos (NFC-e fora do SPED)"), ["Dois motivos (NFC-e, notas do caixa, fora do SPED, arquivo mensal do ICMS)"]);
  assert.deepEqual(explicar("Arquivo mensal do ICMS (SPED)"), ["Arquivo mensal do ICMS (SPED)"]);
});

test("busca por CNPJ com e sem pontos, sem acento e com mais de uma palavra", () => {
  const l = linha(COMPLETA, `cnpj:${CNPJ}`), busca = (x: Linha, t: string) => achou(x, termosDe(t));
  for (const t of ["00.000.000/0001-00", "00000000000100", "0000/0001", "cnpj 0001-00", ""]) assert.ok(busca(l, t), t);
  for (const t of ["99.999", "00.000.000/0002-00", "cnpj prefeitura"]) assert.ok(!busca(l, t), t);
  const h = linha(COMPLETA, "dado:horario_funcionamento");
  assert.ok(busca(h, "HORARIO func"));
  assert.ok(busca(h, "horário 01/06/2030"));
});

test("texto para o WhatsApp leva só o que está em aberto", () => {
  const t = textoDaLista("Casa Teste", "2030-06-15", montarLinhas(COMPLETA).filter((l) => l.capitulo === "licencas"));
  assert.match(t, /^\*Casa Teste\*\n2 itens para resolver, 15\/06\/2030\n\n1\. \*Alvará\* \(vence em 20 dias\)/);
  assert.doesNotMatch(t, /Certificado/);
});

test("datas não caem um dia e momentos viram o dia de Fortaleza", () => {
  assert.deepEqual([dia("2030-06-01"), diaCurto("2030-01-01"), mesNome("2030-03-01")], ["01/06/2030", "01/01", "março"]);
  assert.equal(soDia("2030-06-16T02:30:00+00:00"), "2030-06-15"); // 23h30 em Fortaleza
  assert.equal(diasEntre("2030-02-28", "2030-03-01"), 1);
  assert.deepEqual(["2030-06-15", "2030-06-16", "2030-06-14", "2030-07-05", "2030-06-05"].map((d) => quando(d, "2030-06-15")), ["hoje", "amanhã", "ontem", "daqui a 20 dias", "há 10 dias"]);
});

test("números e nomes em português", () => {
  assert.equal(reais(1234.5, true).replace(/\s/g, " "), "R$ 1.234,50");
  assert.deepEqual([1650000, 399944].map((n) => reaisCurto(n).replace(/\s/g, " ")), ["1,65 mi", "399,9 mil"]);
  assert.deepEqual([pl(1, "casa", "casas"), pl(3, "casa", "casas")], ["1 casa", "3 casas"]);
  assert.equal(cnpj(CNPJ), "00.000.000/0001-00");
  assert.equal(nomeProprio("JOAO TESTE DA SILVA", "João"), "João Teste da Silva");
  assert.equal(linha(COMPLETA, "equipe:setor:Cozinha").detalhe, "Ana Teste (Cozinheiro III), Bia Teste.");
});

test("por assunto: cada pendência cai em uma parte só, e o que é da empresa não se mistura com o da casa", () => {
  const linhas = montarLinhas(COMPLETA), partes = repartir(COMPLETA, linhas), todas = Object.values(partes).flat();
  assert.equal(todas.length, PENDENCIAS.length);
  assert.equal(new Set(todas.map((x) => x.p)).size, PENDENCIAS.length);
  assert.deepEqual(partes.empresa.map((x) => x.p.chave), [`certidao:federal:${RAIZ}`, `federal:${RAIZ}`]);
  assert.deepEqual(partes.sistemas.map((x) => x.p.chave), ["sistema:caixa"]);
  assert.deepEqual(partes.casa.map((x) => x.p.chave), ["licenca:1", `divida:${CNPJ}:Estado`, "dado:inscricao_municipal"]);
  assert.ok(partes.falta.every((x) => x.p.grupo === "falta"));
  assert.ok(todas.every((x) => x.titulo && x.etiqueta && x.assunto !== "resumo"));
  assert.equal(partes.casa[0].etiqueta, "vence em 20 dias");
});

test("toda linha tem um assunto, e menu e frase saem para qualquer papel", () => {
  const ids = new Set(ASSUNTOS.map((a) => a.id));
  for (const f of [COMPLETA, { unidade: "nova", papel: "gerente", gerada_em: COMPLETA.gerada_em, blocos: [], avisos: [] } as Ficha, com({ vendas: undefined, fiscal: undefined, equipe: undefined, pendencias: undefined })]) {
    const linhas = montarLinhas(f), partes = repartir(f, linhas);
    assert.ok(linhas.every((l) => ids.has(assuntoDa(l)) && assuntoDa(l) !== "resumo"));
    for (const a of ids) for (const t of [curto(a, f, linhas, partes), frase(a, f, linhas)]) assert.ok(t && !/undefined|NaN|null/.test(t), `${a}: ${t}`);
  }
  assert.equal(assuntoDa(linha(COMPLETA, "dado:inscricao_municipal")), "impostos");
});

test("a empresa da pendência sai da chave, e o mês que corre fica marcado como incompleto", () => {
  assert.deepEqual([`federal:${RAIZ}`, `certidao:federal:${RAIZ}`, `divida:${CNPJ}:Estado`, `mensagem:${RAIZ}:12345678`, "certidao:2", "licenca:1"].map((chave) => raizDe(pend(chave, "acao"))), [RAIZ, RAIZ, RAIZ, RAIZ, null, null]);
  const meses = mesesDoGrafico({ ...COMPLETA.vendas!, mes: "2030-06-01", meses: [{ mes: "2030-05-01", restaurante: 100, hotel: 50, dias: 30, parcial: false }, { mes: "2030-06-01", restaurante: 40, hotel: null, dias: 14, parcial: false }, { mes: "2030-04-01", restaurante: null, hotel: null, dias: null, parcial: false }] });
  assert.deepEqual(meses.map((m) => [m.total, m.incompleto]), [[150, false], [40, true]]);
});
