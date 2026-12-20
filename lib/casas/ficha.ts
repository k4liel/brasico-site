// A ficha de uma casa virada em linhas, prazos e números: a mesma conta para o Painel e a Ficha completa.
// O que pede ação, vence ou falta vem só de ficha.pendencias (banco); aqui ninguém cria, reclassifica nem soma de novo.
import type { Capitulo, Convencao, Dado, Divida, Empresa, EmpresaFiscal, Ficha, Grupo, Licenca, Linha, OutraCasa, Pendencia, Prazo } from "./tipos";
// @ts-ignore o node dos testes exige o .ts no import e o tsc deste projeto reclama dele; os tipos valem do mesmo jeito
import { cnpj, dia, diaCurto, diasEntre, hora, juntar, maiuscula, mesNome, numero, pl, mesCurto, quando, reais, reaisCurto, semAcento, soDia } from "./formato.ts";

export type Numero = {
  id: string; rotulo: string; valor: string;
  unidade?: string; // "R$" vai antes do valor; qualquer outra, depois
  texto: string; fonte: string; variacao?: { pct: number; contra: string }; link?: string;
  parte?: number; // de 0 a 1, para uma barrinha
};

const ORDEM: Capitulo[] = ["identidade", "empresa", "fiscal", "licencas", "equipe", "vendas", "funciona", "convencao", "presenca", "sistemas"];
const CAPITULO_DO_CAMPO: Record<string, Capitulo> = {
  endereco_operacao: "identidade", contrato_franquia: "identidade", anotacoes_internas: "identidade",
  inscricao_estadual: "empresa", inscricao_municipal: "empresa", regime_tributario: "empresa", contador: "empresa", socios: "empresa",
  licencas_resumo: "licencas", certidoes_resumo: "licencas", cadastur: "licencas", fnrh_digital: "licencas",
  horario_funcionamento: "funciona", como_funciona: "funciona", whatsapp_grupos: "funciona",
};
const CAPITULO_DO_BLOCO: Record<string, Capitulo> = {
  cadastro: "identidade", empresas: "empresa", fiscal: "fiscal", licencas: "licencas", equipe: "equipe", vendas: "vendas",
  convencao: "convencao", feriados: "convencao", avaliacoes: "presenca", menus: "presenca", sistemas: "sistemas",
};
const capituloDoCampo = (campo: string): Capitulo => CAPITULO_DO_CAMPO[campo] ?? "identidade";
const PESO: Record<Grupo, number> = { acao: 0, vence: 1, falta: 2 };
const GRAVIDADE = { urgente: 0, atencao: 1, info: 2 };

// ---------- textos ----------

// O banco separa com " · "; na tela, vírgula nos nomes e ponto e vírgula nos textos (que já têm vírgulas dentro)
const limpo = (s: string) => s.replace(/\s*·\s*/g, ", ");
const texto = (s: string | null | undefined) => (s?.trim() ? s.trim().replace(/[ \t]*·[ \t]*/g, s.trim().length > 60 && !s.includes("\n") ? "; " : ", ") : null);
const ponto = (s: string) => (/[.!?:]$/.test(s) ? s : `${s}.`);
type Pedaco = string | null | undefined | false;
// Junta pedaços em frases: ["a", null, "b."] → "A. B."
const frases = (...xs: Pedaco[]) => xs.filter((x): x is string => !!x && !!x.trim()).map((x) => ponto(maiuscula(x.trim()))).join(" ") || null;
const lista = (...xs: Pedaco[]) => juntar(xs.filter((x): x is string => !!x));

// "CASA TESTE LTDA" → "Casa Teste Ltda"; as palavras de `modelo` mantêm a grafia dele (acentos, siglas)
const MIUDAS = new Set(["de", "da", "do", "das", "dos", "e", "em"]);
const SIGLA = /^(\p{L}{1,2}|[IVX]+|CEP|ASG)$/u;
export function nomeProprio(s: string, modelo = ""): string {
  const certas = new Map(modelo.split(/[\s,·]+/).map((p) => [semAcento(p), p]));
  return s.trim().split(/\s+/).map((inteira, i) => {
    const uf = /\/[A-Z]{2},?$/.exec(inteira)?.[0] ?? "", p = inteira.slice(0, inteira.length - uf.length), m = p.toLowerCase();
    const certa = certas.get(semAcento(p));
    if (certa) return certa + uf;
    if (p !== p.toUpperCase()) return inteira; // já veio escrito direito
    if (MIUDAS.has(m)) return i ? m : maiuscula(m);
    return (SIGLA.test(p) ? p : m.replace(/(^|[-'’(/])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())) + uf;
  }).join(" ");
}

// As siglas dos sites do governo não dizem nada a quem não é do fiscal
const SITES: [RegExp, string][] = [[/\bUVT (da )?SEFAZ-RN\b/g, "site da Secretaria da Fazenda do RN"], [/\bSIAT\b/g, "site da prefeitura de"], [/\bIntegra Contador \(SERPRO\)/g, "Receita Federal"], [/ \(PMS\)/g, ""]];
const comNome = (s: string) => maiuscula(SITES.reduce((t, [sigla, nome]) => t.replace(sigla, nome), s));

// A fonte digitada às vezes traz a explicação junto ("Página da casa. Falta o documento."): a fonte é o começo, curto
function separarFonte(f: string | null): { fonte: string | null; resto: string | null } {
  const t = texto(f);
  if (!t) return { fonte: null, resto: null };
  const corte = /^(.*?[\p{L}\d)]{3,})[.:;]\s+(.+)$/su.exec(t);
  const fonte = comNome(corte ? corte[1] : t.replace(/\.$/, ""));
  return fonte.length <= 70 ? { fonte, resto: corte ? frases(corte[2]) : null } : { fonte: null, resto: ponto(t) };
}
// Onde a fonte é só a fonte: inteira, sem separar
const soFonte = (f: string | null) => { const t = texto(f); return t && comNome(t.replace(/\.$/, "")); };

// "Empresa Teste · dois motivos: …" numa linha que já diz o nome da empresa: ele não precisa repetir
const semEmpresa = (s: string | null, linha = "") => texto(s?.replace(/^([^·]{2,40}?)\s*·\s*/, (tudo, nome: string) => (semAcento(linha).includes(semAcento(nome)) ? "" : tudo)));

// Sigla do fiscal leva a tradução na primeira vez que aparece; onde o texto já explica ("… (SPED)"), fica como está
const SIGLAS: Record<string, string> = {
  "PGDAS-D": "declaração do Simples", DCTFWeb: "declaração dos impostos da folha", "GFIP/DCTF": "declarações antigas", "NFC-e": "notas do caixa", SPED: "arquivo mensal do ICMS", "EFD ICMS/IPI": "arquivo mensal do ICMS",
  DTE: "caixa postal da Secretaria da Fazenda", AVCB: "certificado dos bombeiros", GLP: "gás de botijão", Regularize: "site da dívida ativa", PGE: "procuradoria do Estado",
};
export function explicar<T extends string | null>(...textos: T[]): T[] {
  const junto = textos.join(" ");
  for (const [sigla, nome] of Object.entries(SIGLAS)) {
    if (!junto.includes(sigla) || junto.includes(`(${sigla})`)) continue;
    const i = textos.findIndex((t) => t?.includes(sigla));
    const [antes, depois] = textos[i]!.split(sigla), dentro = antes.lastIndexOf("(") > antes.lastIndexOf(")"); // parêntese dentro de parêntese não se lê
    textos = textos.map((t, k) => (k === i ? t!.replace(sigla, dentro ? `${sigla}, ${nome}${/^ /.test(depois) ? "," : ""}` : `${sigla} (${nome})`) : t) as T);
  }
  return textos;
}

const casas = (xs: OutraCasa[]) => juntar(xs.map((x) => x.nome));
// Como no banco (empresa_toda): a dívida só aparece também nas casas que vendem pela mesma empresa, não nas que só registram a equipe nela
export const queVendem = (xs: OutraCasa[]) => xs.filter((x) => x.vende !== false);
export const daEmpresaToda = (xs: OutraCasa[]) => (xs.length ? `É da empresa inteira, a mesma de ${casas(xs)}: conta uma vez só` : null);
const feminina = (nome: string) => /^(certid|licen|conven|inscri|ficha|autoriza|outorga)/.test(semAcento(nome));
const soLetras = (s: string) => semAcento(s).replace(/[^a-z0-9]/g, "");
// Uma frase por pedaço; parêntese fechado antes de "O …" também termina uma
const emFrases = (s: string) => s.split(/(?<=[.!?])\s+(?=[\p{Lu}"“])|(?<=\))\s+(?=(?:O|A|Os|As)\s)/u);
// Só as frases que a linha ainda não diz (o banco repete a próxima ação da licença na pendência); pedaço curto, como "Av.", fica
const oQueFalta = (novo: string | null, ja: string) => {
  const dito = soLetras(ja);
  return novo && !dito.includes(soLetras(novo)) ? emFrases(novo).filter((x) => soLetras(x).length < 12 || !dito.includes(soLetras(x))).join(" ") : null;
};

// O texto até onde cabe, sempre terminando numa frase inteira; o resto se lê na Ficha
export function resumir(s: string, cabe = 150): { texto: string; tem_mais: boolean } {
  if (s.length <= cabe) return { texto: s, tem_mais: false };
  const cortes = [...s.matchAll(/(?<=[.!?])\s+(?=[\p{Lu}\d"“])|;\s+/gu)].map((m) => m.index).concat(s.length);
  let n = Math.max(0, cortes.findLastIndex((i) => i <= cabe));
  if (cortes[n] < 60 && cortes[n + 1] <= cabe * 1.8) n++; // "Só o cadastro está guardado." sozinho não diz nada: leva a frase seguinte
  const corte = cortes[n];
  return corte < s.length ? { texto: ponto(s.slice(0, corte)), tem_mais: true } : { texto: s, tem_mais: false };
}

function etiquetaDe(p: Pendencia, rotulo: string): string {
  const a = feminina(rotulo) ? "a" : "o";
  if (p.tipo === "renovar") return "renovar";
  if (/^rescindido:/.test(p.chave)) return "rescindido";
  if (p.grupo === "vence") return p.dias === null ? "vence logo" : p.dias <= 0 ? "vence hoje" : p.dias === 1 ? "vence amanhã" : `vence em ${p.dias} dias`;
  if (/^conferir:/i.test(p.titulo)) return "conferir";
  const nomes: Record<string, string> = {
    vencido: `vencid${a}`, negado: `negad${a}`, falta: "falta", a_confirmar: "confirmar", velho: "atualizar", em_andamento: "em andamento", parado: "parado",
    divida: "em atraso", parcela_atrasada: "parcela atrasada", divida_ativa: "sem negociação",
  };
  return nomes[p.tipo] ?? (p.grupo === "acao" ? "pede ação" : "conferir");
}

// "Vencido: Certidão federal · Empresa" → "Certidão federal, Empresa" (a etiqueta já diz o resto)
export const semPrefixo = (titulo: string) =>
  maiuscula(limpo(titulo.replace(/^(vencid[oa]|falta|confirmar|conferir|atualizar|parad[oa]|em andamento|pedido negado|hora de renovar|vence (hoje|amanhã|em \d+ dias?))\s*:\s*/i, "")));

// "17 inscrições sem negociação" já diz "sem negociação", e "Vale até 01/02/2030, daqui a 30 dias" já diz quando vence: a etiqueta só repetiria
export const jaDito = (l: Linha) => {
  const raiz = (s: string) => semAcento(s).replace(/(as|os|a|o|s|r)\b/g, "");
  if (!l.etiqueta || !l.valor) return false;
  return raiz(l.valor).includes(raiz(l.etiqueta)) || (/^venc/.test(l.etiqueta) && /^(vale|venceu)\b.*\d{4}, /i.test(l.valor));
};

// ---------- a ficha em linhas ----------

// `fim`: a última frase do detalhe, depois do que é preciso fazer
type Nova = Partial<Linha> & Pick<Linha, "id" | "capitulo" | "rotulo" | "valor"> & { fim?: string | null };
type Por = (n: Nova) => void;
type Pagina = (caminho: string) => string | undefined;

// O dia em que a ficha foi montada, em Fortaleza
export const hojeDa = (f: Ficha) => soDia(f.gerada_em);

export function montarLinhas(f: Ficha): Linha[] {
  const hoje = hojeDa(f);
  const linhas = new Map<string, Linha>(), fins = new Map<Linha, string>();
  const por: Por = ({ fim, ...n }) => {
    // Dois sites ou duas licenças com a mesma chave não podem virar a mesma linha
    let id = n.id;
    for (let i = 2; linhas.has(id); i++) id = `${n.id}:${i}`;
    const l: Linha = { detalhe: null, situacao: "info", etiqueta: null, quem: null, fonte: null, data: null, ate: null, ...n, pendencias: [], id };
    linhas.set(id, l);
    if (fim) fins.set(l, fim);
  };
  // As páginas do Brasico só abrem para os administradores
  const pagina: Pagina = (p) => (f.papel === "administrador" ? p : undefined);

  identidade(f, por);
  empresas(f, por);
  fiscal(f, por, pagina);
  licencas(f, hoje, por, pagina);
  equipe(f, hoje, por, pagina);
  vendas(f, por, pagina);
  for (const d of f.dados ?? []) if (capituloDoCampo(d.campo) === "funciona") por(linhaDoDado(d));
  convencao(f, hoje, por);
  presenca(f, por, pagina);
  sistemas(f, por, pagina);

  // Cada pendência na sua linha, pela chave; chave que a tela não conhece ganha a própria linha e nunca some
  for (const p of f.pendencias ?? []) {
    const chave = p.chave || `${p.bloco}:${p.titulo}`;
    if (!linhas.has(chave)) {
      const campo = /^dado:(.+)$/.exec(chave)?.[1], rotulo = semPrefixo(p.titulo);
      // Mensagem da Receita, parcelamento rescindido: ficam com as outras linhas da mesma empresa, que já diz o nome dela
      const empresa = p.bloco === "fiscal" ? f.fiscal?.empresas.find((e) => e.raiz === chave.split(":")[1]) : undefined, nome = empresa && limpo(empresa.apelido);
      por({
        id: chave, capitulo: campo ? capituloDoCampo(campo) : CAPITULO_DO_BLOCO[p.bloco] ?? "identidade", rotulo: nome && rotulo.endsWith(`, ${nome}`) ? rotulo.slice(0, -nome.length - 2) : rotulo, valor: null, ate: p.data,
        ...(nome ? { secao: nome, link: pagina("/receita") } : {}),
      });
    }
    linhas.get(chave)!.pendencias.push(p);
  }
  for (const l of linhas.values()) {
    if (l.pendencias.length) aplicar(l);
    if (fins.has(l)) l[l.mais ? "mais" : "detalhe"] = frases(l.mais ?? l.detalhe, fins.get(l));
    [l.valor, l.detalhe, l.mais] = explicar(l.valor, l.detalhe, l.mais ?? null);
  }

  // Na ordem dos capítulos, com as linhas de cada seção juntas
  const todas = [...linhas.values()];
  return ORDEM.flatMap((c) => {
    const secoes = new Map<string | undefined, Linha[]>();
    for (const l of todas) if (l.capitulo === c) secoes.set(l.secao, [...(secoes.get(l.secao) ?? []), l]);
    return [...secoes.values()].flat();
  });
}

// A linha fica com a situação da pior pendência e com o que é preciso fazer
function aplicar(l: Linha) {
  l.pendencias.sort((a, b) => PESO[a.grupo] - PESO[b.grupo] || GRAVIDADE[a.gravidade] - GRAVIDADE[b.gravidade]);
  l.situacao = l.pendencias[0].grupo;
  l.etiqueta = etiquetaDe(l.pendencias[0], l.rotulo);
  l.quem = texto(l.pendencias.find((p) => p.quem_resolve)?.quem_resolve) ?? l.quem;
  for (const p of l.pendencias) {
    const linha = [l.valor, l.fonte, l.detalhe, l.mais].join(" "), novo = oQueFalta(semEmpresa(p.detalhe, `${l.secao} ${linha}`), linha);
    if (novo) l.detalhe = frases(l.detalhe, novo);
    // Os motivos contados pela pendência são os mesmos da observação, com mais detalhe
    if (novo && /motivos:/i.test(novo)) l.mais = frases(...emFrases(l.mais ?? "").filter((x) => !/motivos:/i.test(x)));
    if (p.empresa_toda) l.empresaToda = true;
  }
}

// O resumo do que falta não pode ter o mesmo nome da lista em que aparece
const DO_RESUMO: Record<string, string> = { licencas_resumo: "Licenças", certidoes_resumo: "Certidões" };
const rotuloDoDado = (d: Dado) => (DO_RESUMO[d.campo] && d.situacao !== "ok" ? `${DO_RESUMO[d.campo]} ${d.situacao === "falta" ? "que faltam" : "a conferir"}` : d.nome);

function linhaDoDado(d: Dado, extra: Partial<Linha> = {}): Nova {
  const valor = texto(d.valor);
  // Sem valor, a "fonte" é a pista do que já se procurou
  const { fonte, resto } = valor ? separarFonte(d.fonte) : { fonte: null, resto: frases(texto(d.fonte)) };
  return {
    id: `dado:${d.campo}`, capitulo: capituloDoCampo(d.campo), rotulo: rotuloDoDado(d), valor, detalhe: resto,
    situacao: d.situacao === "ok" ? "ok" : "info", etiqueta: d.interno ? null : ({ ok: null, velho: "atualizar", falta: "falta", a_confirmar: "confirmar" } as const)[d.situacao],
    quem: texto(d.quem_resolve), fonte, data: d.conferido_em, campo: d.campo, ...(d.interno ? { interno: true } : {}),
    ...(valor && d.campo.startsWith("inscricao_") ? { copiar: valor } : {}), ...extra,
  };
}

function identidade(f: Ficha, por: Por) {
  const c = f.cadastro, capitulo = "identidade" as const;
  const dado = (campo: string) => f.dados?.find((d) => d.campo === campo);
  const endereco = dado("endereco_operacao");
  if (endereco) por(linhaDoDado(endereco));
  else if (c?.endereco) {
    const { fonte, resto } = separarFonte(c.endereco.fonte);
    por({
      id: "dado:endereco_operacao", capitulo, rotulo: "Endereço da casa", valor: texto(c.endereco.texto), detalhe: resto, fonte, data: c.endereco.data,
      situacao: c.endereco.texto && c.endereco.situacao === "ok" ? "ok" : "info",
    });
  }
  if (c?.aberta_em) por({ id: "casa:aberta", capitulo, rotulo: c.situacao === "abrindo" ? "Abre em" : "Aberta desde", valor: dia(c.aberta_em) });
  if (c?.encerrada_em) por({ id: "casa:encerrada", capitulo, rotulo: "Encerrada em", valor: dia(c.encerrada_em), detalhe: "A ficha fica só para consulta." });
  if (c?.organizacao) por({ id: "casa:opera", capitulo, rotulo: "Quem opera", valor: limpo(c.organizacao.nome), detalhe: c.organizacao.tipo === "franqueado" ? "Franqueado." : null });
  if (c?.franqueadora) por({ id: "casa:franqueadora", capitulo, rotulo: "Franqueadora", valor: limpo(c.franqueadora.nome) });
  for (const campo of ["contrato_franquia", "anotacoes_internas"]) {
    const d = dado(campo);
    if (d) por(linhaDoDado(d));
  }
  if (c?.anotacao) por({ id: "casa:anotacao", capitulo, rotulo: "Anotação do cadastro", valor: texto(c.anotacao), interno: true });
  // Campo novo, que esta tela ainda não conhece
  for (const d of f.dados ?? []) if (!(d.campo in CAPITULO_DO_CAMPO)) por(linhaDoDado(d));
}

const FAZ: Record<string, [faz: string, quem: string]> = {
  vende: ["vende", "Quem vende"], compra: ["compra", "Quem compra"], registra_equipe: ["registra a equipe", "Quem registra a equipe"],
};
const PORTE: Record<string, string> = { demais: "porte médio ou grande", "empresa de pequeno porte": "pequeno porte", "micro empresa": "microempresa" };

function empresas(f: Ficha, por: Por) {
  const todas = f.empresas ?? [], principal = todas.find((e) => e.negocio) ?? todas[0];
  // Uma inscrição, um contador e um quadro de sócios por casa: ficam junto da empresa que vende
  if (!principal) return digitadosDaEmpresa(f, por);
  for (const e of [principal, ...todas.filter((x) => x !== principal)]) {
    const c = e.cadastro, comum = { capitulo: "empresa" as const, secao: limpo(e.apelido) };
    const daReceita = { fonte: c ? "Cadastro da Receita" : null, data: c?.data ?? null };
    por({
      ...comum, id: `empresa:${e.cnpj}`, rotulo: "Nome oficial", valor: nomeProprio(e.nome.replace(/\.$/, ""), e.apelido),
      detalhe: e.fantasia ? `Nome fantasia: ${nomeProprio(e.fantasia, `${f.cadastro?.nome ?? ""} ${e.apelido}`)}.` : null, ...daReceita,
    });
    por({ ...comum, id: `cnpj:${e.cnpj}`, rotulo: "CNPJ", valor: cnpj(e.cnpj), detalhe: e.matriz ? "Matriz." : "Filial.", copiar: cnpj(e.cnpj) });
    const certos = e.papeis.filter((p) => !p.a_confirmar).map((p) => FAZ[p.papel]?.[0] ?? p.texto.toLowerCase());
    if (certos.length) por({ ...comum, id: `papeis:${e.cnpj}`, rotulo: "O que faz na casa", valor: maiuscula(juntar(certos)) });
    for (const p of e.papeis) if (p.a_confirmar) por({ ...comum, id: `papel:${e.cnpj}:${p.papel}`, rotulo: FAZ[p.papel]?.[1] ?? p.texto, valor: limpo(e.apelido) });
    por({
      ...comum, id: `cadastro:${e.cnpj}`, rotulo: "Cadastro na Receita", situacao: semAcento(c?.situacao ?? "") === "ativa" ? "ok" : "info", ...daReceita,
      valor: c && ([c.situacao && maiuscula(c.situacao.toLowerCase()), c.aberta_em && `aberta em ${dia(c.aberta_em)}`].filter(Boolean).join(", ") || "Lido"),
      detalhe: c && frases(c.atividade?.replace(/^[\d./-]+\s+/, ""), [c.natureza, c.porte && (PORTE[semAcento(c.porte)] ?? c.porte.toLowerCase())].filter(Boolean).join(", "), !!c.capital && `Capital de ${reais(c.capital)}`),
    });
    if (e.negocio && c?.endereco) por({ ...comum, id: `endereco_receita:${e.cnpj}`, rotulo: "Endereço na Receita", valor: nomeProprio(c.endereco, f.cadastro?.cidade), ...daReceita });
    if (e === principal) digitadosDaEmpresa(f, por, comum.secao);
    if (e.compartilhada_com.length) {
      por({ ...comum, id: `compartilhada:${e.cnpj}`, rotulo: "Outras casas na mesma empresa", valor: casas(e.compartilhada_com), detalhe: frases(...e.compartilhada_com.map((o) => `${o.nome}: ${o.como}`)) });
    }
  }
}

function digitadosDaEmpresa(f: Ficha, por: Por, secao?: string) {
  const campos = (f.dados ?? []).filter((d) => capituloDoCampo(d.campo) === "empresa");
  for (const d of campos) por(linhaDoDado(d, { secao }));
  // O regime do cadastro da Receita aparece quando ninguém digitou, ou quando é diferente do digitado
  const digitado = campos.find((d) => d.campo === "regime_tributario");
  for (const e of f.fiscal?.empresas ?? []) {
    const r = e.regime;
    if (!r?.nome || soLetras(r.nome) === soLetras(digitado?.valor ?? "")) continue;
    por({
      id: `regime:${e.raiz}`, capitulo: "empresa", secao, rotulo: digitado ? "Regime no cadastro da Receita" : "Regime tributário", valor: r.nome,
      detalhe: frases((f.fiscal?.empresas.length ?? 0) > 1 && limpo(e.apelido), r.desde && `Desde ${r.desde.length > 4 ? dia(r.desde) : r.desde}`), situacao: r.situacao === "ok" ? "ok" : "info", fonte: soFonte(r.fonte), data: r.data,
    });
  }
}

function fiscal(f: Ficha, por: Por, pagina: Pagina) {
  if (!f.fiscal) return;
  for (const e of f.fiscal.empresas) {
    const comum = { capitulo: "fiscal" as const, secao: limpo(e.apelido), link: pagina("/receita") };
    daUniao(f, e, comum, por);
    for (const d of e.dividas) por(linhaDaDivida(f, d, e, comum));
    e.alertas?.forEach((a, i) => por({
      ...comum, id: `alerta:${e.raiz}:${i}`, rotulo: `Aviso ${/^(Estado|FGTS)/.test(a.orgao) ? "do" : "da"} ${limpo(a.orgao)}`, valor: maiuscula(limpo(a.titulo.replace(/^(SEFAZ-\w+|Prefeitura|Receita|FGTS|PGFN): /, ""))),
      detalhe: frases(semEmpresa(a.detalhe, comum.secao)), fonte: soFonte(a.fonte), data: a.data, interno: true,
    }));
  }
  const n = f.fiscal.notas_compra;
  if (!n) return;
  const soma = (x: { notas: number; valor: number }) => `${pl(x.notas, "nota", "notas")}, ${reais(x.valor, true)}`;
  por({
    id: "notas_compra", capitulo: "fiscal", secao: "Compras", rotulo: "Notas de compra no mês", valor: n.mes.notas ? soma(n.mes) : "Nenhuma nota neste mês",
    detalhe: frases(n.ultima && `A última é de ${dia(n.ultima)}`, n.mes_passado.notas > 0 && `No mês passado: ${soma(n.mes_passado)}`), fonte: n.fonte, link: pagina("/notas"),
  });
}

const temPendencia = (f: Ficha, chave: string) => !!f.pendencias?.some((p) => p.chave === chave);

// Receita e PGFN: a dívida é da empresa inteira, não da casa. Com pendência, o texto dela já conta parte do que está aqui
function daUniao(f: Ficha, e: EmpresaFiscal, comum: Pick<Nova, "capitulo" | "secao" | "link">, por: Por) {
  const r = e.federal, toda = daEmpresaToda(queVendem(e.compartilhada_com)), solta = (tipo: string) => !temPendencia(f, `${tipo}:${e.raiz}`);
  const base = { ...comum, fim: toda, ...(toda ? { empresaToda: true } : {}) };
  if (!r.lida) return por({ ...base, id: `federal:${e.raiz}`, rotulo: "Receita Federal", valor: null, detalhe: ponto(r.motivo) });
  const lido = { ...base, fonte: r.fonte, data: r.data };
  const maiores = [...r.por_imposto].sort((a, b) => b.total - a.total).slice(0, 3).map((i) => `${i.nome} ${reaisCurto(i.total)}`);
  por({
    ...lido, id: `federal:${e.raiz}`, rotulo: "Receita Federal", valor: r.total > 0 ? `${reais(r.total, true)} em aberto` : "Nenhum débito em aberto", situacao: r.total > 0 ? "info" : "ok",
    detalhe: frases(
      r.total > 0 && (solta("federal") ? `${pl(r.debitos, "débito", "débitos")}, ` : "") + (r.a_vencer > 0 ? `${reais(r.vencido)} já vencidos e ${reais(r.a_vencer)} a vencer` : "tudo já vencido"),
      r.total > 0 && maiores.length > 0 && `${maiores.length > 1 ? "Os maiores" : "O maior"}: ${juntar(maiores)}`, !!r.em_discussao && `Mais ${reais(r.em_discussao)} em discussão`,
      solta("federal") && !!r.divergencia_inss && `Inclui ${reais(r.divergencia_inss)} de INSS declarado e não pago`, r.desatualizada && "A leitura tem mais de 30 dias"),
  });
  const p = r.parcelamentos;
  if (p) {
    por({
      ...lido, id: `parcelamento:${e.raiz}`, rotulo: "Parcelamentos na Receita", situacao: p.com_atraso ? "info" : "ok",
      valor: p.com_atraso ? lista(pl(p.com_atraso, "acordo com parcela atrasada", "acordos com parcela atrasada"), p.em_dia > 0 && `${numero(p.em_dia)} em dia`) : pl(p.em_dia, "acordo em dia", "acordos em dia"),
      detalhe: frases(p.com_atraso > 0 && solta("parcelamento") && `${pl(p.parcelas_atrasadas, "parcela atrasada", "parcelas atrasadas")}, ${reais(p.valor_atrasado, true)}`, p.valor_em_dia > 0 && `Em dia: ${reais(p.valor_em_dia, true)} parcelados`),
    });
  }
  const a = r.divida_ativa;
  if (a) {
    por({
      ...lido, id: `divida_ativa:${e.raiz}`, rotulo: "Dívida ativa da União", situacao: a.inscricoes ? "info" : "ok",
      valor: a.inscricoes ? `${pl(a.inscricoes, "inscrição", "inscrições")}${a.negociacoes ? "" : " sem negociação"}` : "Nenhuma inscrição",
      detalhe: frases(a.negociacoes > 0 && pl(a.negociacoes, "negociação em andamento", "negociações em andamento"), a.na_justica > 0 && solta("divida_ativa") && `${pl(a.na_justica, "já está", "já estão")} na Justiça`),
    });
  }
}

// Estado, prefeitura e FGTS são por CNPJ
function linhaDaDivida(f: Ficha, d: Divida, e: EmpresaFiscal, comum: Pick<Nova, "capitulo" | "secao" | "link">): Nova {
  const id = `divida:${d.cnpj}:${d.orgao}`, filial = d.cnpj.slice(8, 12), repete = e.dividas.filter((x) => x.orgao === d.orgao).length > 1;
  const partes = ([[d.vencido, "já vencidos", "Tudo já vencido"], [d.parcela_atrasada, "de parcelas atrasadas", "Tudo de parcelas atrasadas"], [d.a_vencer, "a vencer", "Nada vencido ainda"], [d.parcelado_em_dia, "parcelados em dia", "Tudo parcelado e em dia"]] as const).filter(([n]) => n > 0);
  return {
    ...comum, id, rotulo: repete || !d.da_casa ? `${d.orgao}, ${filial === "0001" ? "matriz" : `filial ${filial}`}` : d.orgao,
    valor: d.total > 0 ? `${reais(d.total, true)} em aberto` : d.sem_valor ? "Há pendência, sem o valor" : "Nada em aberto", situacao: d.total > 0 || d.sem_valor ? "info" : "ok",
    detalhe: frases(
      partes.length === 1 ? partes[0][2] : juntar(partes.map(([n, como]) => `${reais(n)} ${como}`)),
      d.total > 0 && d.sem_valor > 0 && !temPendencia(f, id) && `Há mais ${pl(d.sem_valor, "pendência", "pendências")} sem o valor`,
      !d.da_casa && `É do CNPJ ${cnpj(d.cnpj)}, da mesma empresa, que hoje não tem casa`, d.desatualizada && "A leitura tem mais de 30 dias"),
    fonte: soFonte(d.fonte), data: d.data, ...(!d.da_casa && queVendem(e.compartilhada_com).length ? { empresaToda: true, fim: `Aparece também em ${casas(queVendem(e.compartilhada_com))}: conta uma vez só` } : {}),
  };
}

function licencas(f: Ficha, hoje: string, por: Por, pagina: Pagina) {
  const DA_CASA = "Licenças da casa", CERTIDOES = "Certidões";
  const dados = (secao: string, ...campos: string[]) => { for (const d of f.dados ?? []) if (campos.includes(d.campo)) por(linhaDoDado(d, { secao })); };
  for (const l of f.licencas?.lista ?? []) por(linhaDaLicenca(l, `licenca:${l.id ?? l.nome}`, DA_CASA, hoje));
  if (f.licencas?.aviso) por({ id: "licencas:aviso", capitulo: "licencas", secao: DA_CASA, rotulo: "Lista de licenças", valor: null, detalhe: ponto(f.licencas.aviso) });
  dados(DA_CASA, "licencas_resumo", "cadastur", "fnrh_digital");
  for (const { l, id, empresa } of certidoes(f)) {
    const linha = linhaDaLicenca(l, id, CERTIDOES, hoje), toda = daEmpresaToda(queVendem(empresa?.compartilhada_com ?? []));
    // A federal, lida da Receita, é sempre da empresa: só conta como dividida se outra casa vender por ela
    por({ ...linha, ...(toda || (l.empresa_toda && !l.automatica) ? { empresaToda: true, fim: toda } : {}), ...(l.automatica ? { link: pagina("/receita") } : {}) });
  }
  dados(CERTIDOES, "certidoes_resumo");
  for (const e of f.empresas ?? []) {
    const c = e.certificado;
    por({
      id: `certificado:${e.cnpj}`, capitulo: "licencas", secao: "Certificado digital", rotulo: `Certificado digital${f.empresas!.length > 1 ? ` (${limpo(e.apelido)})` : ""}`, situacao: c && !c.vencido ? "ok" : "info",
      valor: c && `${c.vencido ? "Venceu em" : "Vale até"} ${dia(c.validade)}, ${quando(c.validade, hoje)}`, ate: c?.validade ?? null, fonte: c ? "Certificados digitais" : null, link: pagina("/certificados"),
      detalhe: c && frases(!c.proprio && "É o da matriz, que serve também para esta empresa", c.so_guardado && "Fica guardado e serve para buscar as notas; o Brasico não lê a Receita nem o eSocial com ele"),
    });
  }
}

// As certidões com a chave de cada uma. A federal é lida sozinha e é da empresa inteira; as outras são digitadas
function certidoes(f: Ficha): { l: Licenca; id: string; empresa: EmpresaFiscal | null }[] {
  const todas = f.fiscal?.empresas ?? [];
  return (f.fiscal?.certidoes ?? []).map((l) => {
    const empresa = (l.automatica && todas.find((e) => (l.raiz ? e.raiz === l.raiz : e.apelido === l.empresa))) || null;
    return { l, id: l.automatica && l.raiz ? `certidao:federal:${l.raiz}` : empresa ? `certidao:federal:${empresa.raiz}` : `certidao:${l.id ?? l.nome}`, empresa };
  });
}

function linhaDaLicenca(l: Licenca, id: string, secao: string, hoje: string): Nova {
  const a = feminina(l.nome) ? "a" : "o", ate = l.validade;
  // "Vale até 01/02/2030, daqui a 90 dias"
  const prazo = ate && `${dia(ate)}, ${quando(ate, hoje)}`, semNada = /^nada consta/i.test(l.detalhes ?? "");
  const valores: Record<string, string> = {
    em_vigor: prazo ? `Vale até ${prazo}` : semNada ? "Nada consta" : "Em vigor, sem a validade", provisorio: prazo ? `Provisóri${a}, vale até ${prazo}` : `Provisóri${a}`,
    em_andamento: prazo ? `Em andamento, até ${prazo}` : "Em andamento", a_confirmar: ate ? `A confirmar, vale até ${dia(ate)}` : "Situação a confirmar", vencido: prazo ? `Venceu em ${prazo}` : `Vencid${a}`, dispensado: `Dispensad${a}`, negado: "Pedido negado",
  };
  const valor = valores[l.situacao] ?? maiuscula(l.situacao.replace(/_/g, " ")), acao = texto(l.proxima_acao), renovar = l.renovar_ate && dia(l.renovar_ate);
  // Primeiro o que fazer; o que a licença é vem depois, sem repetir o que já foi dito
  const detalhe = frases(acao, renovar && !acao?.includes(renovar) && (l.renovar_ate! < hoje ? `O prazo para pedir a renovação acabou em ${renovar}` : `Pedir a renovação até ${renovar}`));
  return {
    id, capitulo: "licencas", secao, rotulo: limpo(l.nome) + (l.empresa ? ` (${limpo(l.empresa)})` : ""), valor, detalhe,
    situacao: ["em_vigor", "provisorio", "dispensado"].includes(l.situacao) ? "ok" : "info",
    mais: frases(
      oQueFalta(texto(l.detalhes), `${valor} ${detalhe}`), texto(l.orgao), l.numero && (/^[\d.\-/]+/.test(l.numero) ? `Número ${texto(l.numero)}` : texto(l.numero)), l.emitido_em && `Emitid${a} em ${dia(l.emitido_em)}`,
      l.exibir_no_local && "Tem de ficar à vista na casa", oQueFalta(texto(l.observacao), `${valor} ${detalhe} ${l.detalhes}`)),
    quem: texto(l.responsavel), fonte: soFonte(l.fonte), data: l.data, ate, ...(l.id !== undefined && !l.automatica ? { licencaId: l.id } : {}),
  };
}

function equipe(f: Ficha, hoje: string, por: Por, pagina: Pagina) {
  const e = f.equipe;
  if (!e) return;
  const comum = { capitulo: "equipe" as const, fonte: e.fonte, data: e.data, link: pagina("/escala") };
  const ponteiam = !e.sem_ponto ? "Todas batem ponto." : !e.com_ponto ? "Nenhuma bate ponto." : `${numero(e.com_ponto)} ${e.com_ponto === 1 ? "bate" : "batem"} ponto e ${numero(e.sem_ponto)} não.`;
  por({ ...comum, id: "equipe:total", rotulo: "Pessoas na escala", valor: e.total ? pl(e.total, "pessoa", "pessoas") : "Ninguém na escala ainda", detalhe: e.total ? ponteiam : null });
  if (e.total) {
    const sem = (e.pessoas ?? []).filter((p) => p.registrada === false).map((p) => nomeProprio(p.nome));
    por({
      ...comum, id: "equipe:registro", rotulo: "Registro no eSocial", link: pagina("/esocial"), fonte: "Escala e eSocial", situacao: e.registro_lido && e.sem_registro === 0 ? "ok" : "info",
      valor: !e.registro_lido || e.sem_registro === null ? null : e.sem_registro ? `${pl(e.sem_registro, "pessoa", "pessoas")} da escala sem registro` : "Todos registrados", detalhe: sem.length ? `Sem registro: ${juntar(sem)}.` : null,
    });
    por({ ...comum, id: "equipe:escala_ate", rotulo: "Escala pronta até", valor: e.escala_ate ? dia(e.escala_ate) : "Nenhum dia montado", detalhe: e.escala_ate && frases(quando(e.escala_ate, hoje)) });
  }
  por({ ...comum, id: "equipe:lideres", rotulo: "Quem lidera", valor: e.lideres.length ? e.lideres.map((l) => `${l.nome} (${l.onde.toLowerCase()})`).join(", ") : "Ninguém marcado como líder na Escala" });
  if (!e.pessoas) {
    if (e.setores.length) por({ ...comum, id: "equipe:setores", rotulo: "Setores", valor: e.setores.map((s) => `${s.setor} ${s.pessoas}`).join(", ") });
    return;
  }
  for (const s of e.setores) {
    const gente = e.pessoas.filter((p) => p.setor === s.setor).map((p) => nomeProprio(p.nome) + cargo(p.cargo));
    por({ ...comum, id: `equipe:setor:${s.setor}`, secao: "Quem trabalha em cada setor", rotulo: s.setor, valor: pl(s.pessoas, "pessoa", "pessoas"), detalhe: gente.length ? `${gente.join(", ")}.` : null });
  }
}

// "Vigia (Porta)" → " (Vigia, porta)"; cargo que veio só com "???" não aparece
const cargo = (c: string | null) => (c && /\p{L}/u.test(c) ? ` (${nomeProprio(c).replace(/\s+\((.+)\)$/, (_, x: string) => `, ${x.toLowerCase()}`)})` : "");

// ---------- vendas: sempre por dia fechado, nunca mês pela metade contra mês cheio ----------

export const POUCOS_DIAS = 7;
type Vendas = NonNullable<Ficha["vendas"]>;
type Ritmo = { dias: number; media: number; aviso: string | null; variacao?: { pct: number; contra: string } };

const mesPassado = (mes: string) => { const d = new Date(`${mes.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); };
const fraseDaVariacao = (v: { pct: number; contra: string }) => (v.pct === 0 ? `Por dia, igual a ${v.contra}` : `Por dia, ${numero(Math.abs(v.pct))}% ${v.pct > 0 ? "acima" : "abaixo"} de ${v.contra}`);

function ritmo(v: Vendas, total: number, dias: number, passado: { total: number; dias: number } | null, novaCasa: boolean): Ritmo {
  const media = dias > 0 ? total / dias : 0;
  if (dias < POUCOS_DIAS) return { dias, media, aviso: novaCasa ? "Primeiros dias de venda, ainda sem comparação" : "Primeiros dias do mês, ainda sem comparação" };
  if (!passado || passado.dias < POUCOS_DIAS || passado.total <= 0) return { dias, media, aviso: null };
  return { dias, media, aviso: null, variacao: { pct: Math.round((media / (passado.total / passado.dias) - 1) * 100), contra: mesNome(mesPassado(v.mes)) } };
}

function ritmoDoRestaurante(v: Vendas, r: NonNullable<Vendas["restaurante"]>): Ritmo {
  // O dia de hoje ainda não fechou: sai da conta
  const fechados = r.mes.dias_fechados ?? r.mes.dias_com_venda - ((r.hoje?.total ?? 0) > 0 ? 1 : 0), p = r.mes_passado;
  return ritmo(v, r.mes.ate_ontem, fechados, p && { total: p.total, dias: p.dias_com_venda }, fechados + (p?.dias_com_venda ?? 0) < POUCOS_DIAS);
}

function ritmoDoHotel(v: Vendas, h: NonNullable<Vendas["hotel"]>): Ritmo | null {
  const p = h.mes_passado;
  return h.mes && ritmo(v, h.mes.receita, +h.mes.ate.slice(8, 10), p && { total: p.receita, dias: +p.ate.slice(8, 10) }, !p || p.receita <= 0);
}

function vendas(f: Ficha, por: Por, pagina: Pagina) {
  const v = f.vendas;
  if (!v) return;
  const mes = mesNome(v.mes), anterior = mesNome(mesPassado(v.mes)), link = pagina("/vendas"), capitulo = "vendas" as const;
  const r = v.restaurante, h = v.hotel;
  if (r) {
    const comum = { capitulo, secao: "Restaurante", fonte: limpo(r.fonte), data: r.lida_em && soDia(r.lida_em), link };
    const t = ritmoDoRestaurante(v, r);
    const movimento = (m: { dias_com_venda: number; contas: number | null; pessoas: number | null }) =>
      lista(pl(m.dias_com_venda, "dia com venda", "dias com venda"), !!m.contas && pl(m.contas, "conta", "contas"), !!m.pessoas && m.pessoas !== m.contas && pl(m.pessoas, "pessoa", "pessoas"));
    por({
      ...comum, id: "vendas:mes", rotulo: `Vendas em ${mes}`, valor: r.mes.total > 0 ? reais(r.mes.total, true) : "Nenhuma venda neste mês",
      detalhe: r.mes.total > 0 ? frases(movimento(r.mes), t.dias > 0 && `Média de ${reais(t.media)} por dia até ontem`, t.variacao ? fraseDaVariacao(t.variacao) : t.aviso, !!r.com_nota_fiscal?.mes && `${reais(r.com_nota_fiscal.mes, true)} com nota fiscal`) : null,
    });
    if (r.hoje && r.hoje.total > 0) por({ ...comum, id: "vendas:hoje", rotulo: "Hoje, até agora", valor: reais(r.hoje.total, true), detalhe: r.hoje.contas ? `${pl(r.hoje.contas, "conta", "contas")}.` : null });
    const p = r.mes_passado;
    if (p && p.total > 0) por({ ...comum, id: "vendas:mes_passado", rotulo: `Vendas em ${anterior}`, valor: reais(p.total, true), detalhe: frases(movimento(p), p.dias_com_venda > 0 && `Média de ${reais(p.total / p.dias_com_venda)} por dia`, !!r.com_nota_fiscal?.mes_passado && `${reais(r.com_nota_fiscal.mes_passado, true)} com nota fiscal`) });
    const u = r.ultimo_dia;
    por({ ...comum, id: "vendas:parado", rotulo: "Último dia com venda", valor: u ? `${dia(u.dia)}, ${reais(u.total, true)}` : "Nenhuma venda lida ainda", detalhe: u && frases(quando(u.dia, v.hoje)) });
    if (r.primeira_venda) por({ ...comum, id: "vendas:primeira", rotulo: "Primeira venda no caixa", valor: dia(r.primeira_venda) });
  }
  if (h) {
    const comum = { capitulo, secao: "Hospedagem", fonte: limpo(h.fonte), link }, t = ritmoDoHotel(v, h);
    const contas = (m: NonNullable<typeof h.mes>) => `${pl(m.diarias, "diária", "diárias")}, ocupação de ${numero(m.ocupacao, 1)}% e diária média de ${reais(m.diaria_media, true)}`;
    if (h.mes) por({ ...comum, id: "vendas:hotel_mes", rotulo: `Hospedagem em ${mes}`, valor: reais(h.mes.receita, true), detalhe: frases(contas(h.mes), t?.variacao ? fraseDaVariacao(t.variacao) : t?.aviso), data: h.mes.ate });
    if (h.mes_passado) por({ ...comum, id: "vendas:hotel_passado", rotulo: `Hospedagem em ${anterior}`, valor: reais(h.mes_passado.receita, true), detalhe: frases(contas(h.mes_passado)), data: h.mes_passado.ate });
    const a = h.agora;
    if (a) por({ ...comum, id: "vendas:hotel_agora", rotulo: "No hotel agora", valor: `${numero(a.ocupados)} de ${pl(a.quartos, "quarto ocupado", "quartos ocupados")}`, detalhe: frases(`${pl(a.chegadas, "chegada", "chegadas")} e ${pl(a.saidas, "saída", "saídas")} no dia`, a.bloqueados > 0 && pl(a.bloqueados, "quarto bloqueado", "quartos bloqueados")), data: soDia(a.lida_em) });
  }
  // Os meses de antes do passado, que não têm linha própria
  const antigos = (v.meses ?? []).filter((m) => m.mes.slice(0, 7) < mesPassado(v.mes).slice(0, 7) && (m.restaurante || m.hotel)).sort((a, b) => b.mes.localeCompare(a.mes));
  if (!antigos.length) return;
  por({
    id: "vendas:meses", capitulo, secao: "Meses anteriores", rotulo: "Mês a mês", link,
    valor: antigos.map((m) => `${maiuscula(mesNome(m.mes))} de ${m.mes.slice(0, 4)}: ${lista(!!m.hotel && `hospedagem ${reais(m.hotel)}`, !!m.restaurante && `${h ? "restaurante " : ""}${reais(m.restaurante)}`)}${m.parcial ? " (mês incompleto)" : ""}`).join("\n"),
  });
}

// ---------- convenção, avaliações, menus e sistemas ----------

function convencao(f: Ficha, hoje: string, por: Por) {
  const c = f.convencao, capitulo = "convencao" as const, secao = "Convenção coletiva";
  if (c) {
    const so = c.lista.length === 1;
    if (c.situacao !== "confirmado") por({ id: "convencao", capitulo, secao, rotulo: "Convenção coletiva", valor: c.lista.map((x) => x.registro).join(" ou ") || null, detalhe: frases(texto(c.texto)) });
    for (const x of c.lista) linhasDaConvencao(x, so, hoje).forEach((l) => por({ ...l, capitulo, secao, fonte: separarFonte(x.fonte).fonte, data: x.data }));
  }
  const x = f.feriados;
  if (!x) return;
  const comum = { capitulo, secao: "Feriados", fonte: "Leis federais, do estado e da cidade" };
  if (x.proximo) por({ ...comum, id: "feriados:proximo", rotulo: "Próximo feriado", valor: `${x.proximo.nome}, ${dia(x.proximo.dia)}`, detalhe: frases(quando(x.proximo.dia, hoje)) });
  if (!x.lista.length) return;
  const nomes = (ys: typeof x.lista) => ys.map((y) => `${diaCurto(y.dia)} ${y.nome}`).join(", ");
  const nacionais = x.lista.filter((y) => y.esfera === "federal"), daqui = x.lista.filter((y) => y.esfera !== "federal");
  por({ ...comum, id: "feriados:lista", rotulo: "Próximos 12 meses", valor: `${pl(x.lista.length, "feriado", "feriados")} em ${x.cidade.replace("/", ", ")}`, detalhe: frases(nacionais.length > 0 && `Nacionais: ${nomes(nacionais)}`, daqui.length > 0 && `Do estado ou da cidade: ${nomes(daqui)}`) });
}

function linhasDaConvencao(x: Convencao, so: boolean, hoje: string): Omit<Nova, "capitulo">[] {
  const certa = x.situacao === "confirmado", aditivos = x.aditivos.length ? `, com ${x.aditivos.length === 1 ? "o aditivo" : "os aditivos"} ${juntar(x.aditivos)}` : "";
  const qual = so ? null : `Pela convenção ${x.registro}.`;
  const linhas: Omit<Nova, "capitulo">[] = [{
    id: `convencao:${x.registro}`, rotulo: certa ? "Convenção coletiva" : so ? "A convenção encontrada" : "Convenção possível", valor: x.registro + aditivos, ate: certa ? x.fim : null, situacao: certa && !x.vencida ? "ok" : "info",
    detalhe: frases(limpo(x.nome), `Vale de ${dia(x.inicio)} a ${dia(x.fim)}${certa ? `, ${x.vencida ? "venceu" : "acaba"} ${quando(x.fim, hoje)}` : ""}`, x.data_base && `Data-base em ${x.data_base}`, x.sindicato && `Sindicatos: ${limpo(x.sindicato)}`, separarFonte(x.fonte).resto),
  }];
  if (x.regra_feriado) linhas.push({ id: `regra_feriado:${x.registro}`, rotulo: "Trabalhar no feriado", valor: limpo(x.regra_feriado), detalhe: qual });
  if (x.dia_categoria) linhas.push({ id: `dia_categoria:${x.registro}`, rotulo: "Dia da categoria", valor: [x.dia_categoria.dia, x.dia_categoria.nome].filter(Boolean).join(", "), detalhe: frases("Vale como feriado pela convenção", qual) });
  return linhas;
}

function presenca(f: Ficha, por: Por, pagina: Pagina) {
  const sites = f.avaliacoes?.sites ?? [], capitulo = "presenca" as const;
  for (const s of sites) {
    const repete = sites.filter((x) => x.site === s.site).length > 1;
    por({
      id: `site:${s.site}`, capitulo, secao: "Avaliações", rotulo: s.nome + (s.sobre && repete ? `, ${s.sobre}` : ""), valor: s.nota === null ? "Ainda sem nota lida" : `${numero(s.nota, 1)} de ${s.de}`,
      situacao: s.nota !== null && !s.desatualizada ? "ok" : "info", etiqueta: s.desatualizada ? "leitura antiga" : null, detalhe: frases(s.avaliacoes !== null && pl(s.avaliacoes, "avaliação", "avaliações"), texto(s.posicao)),
      fonte: s.nome, data: s.lida_em && soDia(s.lida_em), link: s.endereco ?? undefined,
    });
  }
  for (const nome of f.avaliacoes?.falta ?? []) por({ id: `site:${semAcento(nome)}`, capitulo, secao: "Avaliações", rotulo: nome, valor: null });
  const m = f.menus;
  if (!m) return;
  const ativos = m.lista.filter((x) => x.situacao === "ativo"), pausados = m.lista.length - ativos.length, comum = { capitulo, secao: "Menus", fonte: "Página Menus" };
  por({
    ...comum, id: "menus:ativos", rotulo: "Menus no ar", valor: ativos.length ? ativos.map((x) => limpo(x.titulo)).join(", ") : "Nenhum menu no ar", detalhe: pausados ? `${pl(pausados, "menu pausado", "menus pausados")}.` : null,
    data: ativos.map((x) => soDia(x.atualizado_em)).sort().at(-1) ?? null, link: pagina("/cardapios") ?? m.endereco ?? undefined,
  });
  if (m.endereco) por({ ...comum, id: "menus:endereco", rotulo: "Endereço dos menus", valor: m.endereco.replace(/^https?:\/\//, ""), copiar: m.endereco, link: m.endereco });
  const perfil = m.instagram?.replace(/^@/, "");
  if (perfil) por({ ...comum, id: "menus:instagram", rotulo: "Instagram", valor: `@${perfil}`, link: `https://www.instagram.com/${perfil}/` });
}

function sistemas(f: Ficha, por: Por, pagina: Pagina) {
  for (const s of f.sistemas ?? []) {
    por({
      id: `sistema:${s.sistema}`, capitulo: "sistemas", rotulo: limpo(s.nome), valor: s.texto, situacao: s.situacao === "funcionando" ? "ok" : "info",
      etiqueta: { funcionando: null, manual: "à mão", parado: "parado", nao_tem: "não ligado" }[s.situacao], data: s.ultima_leitura && soDia(s.ultima_leitura), link: pagina("/integracoes"),
      detalhe: s.situacao === "funcionando" && s.ultima_leitura ? `Última leitura em ${dia(s.ultima_leitura)}, às ${hora(s.ultima_leitura)}.` : null,
    });
  }
}

// ---------- contas das duas visões ----------

export function contar(f: Ficha, linhas: Linha[]): Record<Grupo | "ok", number> {
  const n = { acao: 0, vence: 0, falta: 0, ok: linhas.filter((l) => l.situacao === "ok").length };
  for (const p of f.pendencias ?? []) n[p.grupo]++;
  return n;
}

// "2 pedem ação, 1 vence, 5 a completar": a mesma frase na faixa das casas e nos blocos
export const partesDaConta = (n: Record<Grupo, number>): string[] =>
  [n.acao > 0 && pl(n.acao, "pede ação", "pedem ação"), n.vence > 0 && pl(n.vence, "vence", "vencem"), n.falta > 0 && `${n.falta} a completar`].filter((x): x is string => !!x);

// O id de um prazo é o da linha na ficha; "renovar" e feriado levam um # a mais para não se repetirem
export const linhaDoPrazo = (p: Pick<Prazo, "id">) => p.id.split("#")[0];

export function prazosDaCasa(f: Ficha, comFeriados: boolean): Prazo[] {
  const hoje = hojeDa(f), prazos: Prazo[] = [];
  const por = (id: string, capitulo: Capitulo, nome: string, data: string, tipo: Prazo["tipo"], responsavel: string | null = null, nota?: string | false | null) => {
    const dias = diasEntre(hoje, data), chave = id.split("#")[0];
    const quem = tipo === "feriado" ? null : texto(f.pendencias?.find((p) => p.chave === chave)?.quem_resolve) ?? texto(responsavel);
    // Quem diz que o prazo está perto é o banco (certidão de vida curta avisa 15 dias antes, não 60); sem pendências, vale a conta de 60 dias
    const perto = tipo !== "feriado" && dias >= 0 && dias <= 60 && (!f.pendencias || f.pendencias.some((p) => p.chave === chave && p.grupo !== "falta"));
    prazos.push({ id, capitulo, nome, data, dias, tipo, vencido: tipo !== "feriado" && dias < 0, perto, quem, ...(nota ? { nota } : {}) });
  };

  // Matriz e filial usam o mesmo certificado: um prazo só, no CNPJ dono dele
  const certificados = new Map<string, Empresa>();
  for (const e of f.empresas ?? []) {
    const chave = `${e.cnpj.slice(0, 8)} ${e.certificado?.validade}`;
    if (e.certificado && (e.certificado.proprio || !certificados.has(chave))) certificados.set(chave, e);
  }
  for (const e of certificados.values()) por(`certificado:${e.cnpj}`, "licencas", `Certificado digital${certificados.size > 1 ? ` (${limpo(e.apelido)})` : ""}`, e.certificado!.validade, "validade");

  for (const { l, id } of [...(f.licencas?.lista ?? []).map((x) => ({ l: x, id: `licenca:${x.id ?? x.nome}` })), ...certidoes(f)]) {
    if (l.situacao === "dispensado") continue;
    // O dia de pedir a renovação que já passou não é um documento vencido: vira um aviso na própria licença
    const passou = !!l.renovar_ate && l.renovar_ate < hoje;
    if (l.validade) por(id, "licencas", limpo(l.nome), l.validade, "validade", l.responsavel, passou && l.validade >= hoje && `O prazo para pedir a renovação acabou em ${dia(l.renovar_ate!)}`);
    if (l.renovar_ate && !passou && (!l.validade || l.validade >= hoje)) por(`${id}#renovar`, "licencas", `Renovar: ${limpo(l.nome)}`, l.renovar_ate, "renovar", l.responsavel);
  }
  for (const c of f.convencao?.lista ?? []) if (c.situacao === "confirmado") por(`convencao:${c.registro}`, "convencao", "Convenção coletiva", c.fim, "validade");
  if (comFeriados) for (const x of f.feriados?.lista ?? []) por(`feriados:lista#${x.dia}`, "convencao", x.nome, x.dia, "feriado");
  return prazos.sort((a, b) => +b.vencido - +a.vencido || a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome, "pt-BR"));
}

// Textos vazios quando a pessoa não recebe as pendências
export function veredito(f: Ficha, linhas: Linha[]): { frase: string; apoio: string } {
  if (f.cadastro?.encerrada_em && !f.pendencias?.length) return { frase: `Casa encerrada em ${dia(f.cadastro.encerrada_em)}.`, apoio: "A ficha fica só para consulta." };
  if (!f.pendencias) return { frase: "", apoio: "" };
  const n = contar(f, linhas);
  const dias = n.vence === 1 ? f.pendencias.find((p) => p.grupo === "vence")!.dias : null;
  const partes = [
    n.acao > 0 && pl(n.acao, "ponto pede ação", "pontos pedem ação"),
    n.vence > 0 && (dias !== null && dias >= 0 ? `1 prazo acaba ${dias === 0 ? "hoje" : dias === 1 ? "amanhã" : `em ${dias} dias`}` : pl(n.vence, "prazo acaba em menos de 60 dias", "prazos acabam em menos de 60 dias")),
    n.falta > 0 && pl(n.falta, "informação falta ou precisa de confirmação", "informações faltam ou precisam de confirmação"),
  ].filter((x): x is string => !!x);
  if (!partes.length && f.avisos.length) return { frase: "Nada pendente no que foi lido.", apoio: "Uma parte da ficha não pôde ser lida agora." };
  if (!partes.length) return { frase: "Tudo em dia nesta casa.", apoio: n.ok ? `${pl(n.ok, "item conferido", "itens conferidos")} e nada pendente.` : "Nada pendente." };
  // Três partes numa frase só cansam: a última vai sozinha
  const frase = partes.length < 3 ? `${juntar(partes)}.` : `${juntar(partes.slice(0, 2))}. ${partes[2]}.`;
  const nomes = quemResolve(linhas).map((q) => q.nome).filter((x) => x !== SEM_DONO);
  return { frase, apoio: nomes.length ? `Quem ${nomes.length > 1 ? "mais " : ""}resolve: ${juntar(nomes.slice(0, 2).map(noMeio))}.` : "Ninguém está marcado para resolver." };
}

export function primeiros(f: Ficha, linhas: Linha[], n = 4): Pendencia[] {
  const assunto = new Map(linhas.flatMap((l) => l.pendencias.map((p) => [p, l.capitulo] as const)));
  // Nos empates vale a ordem do banco (data, depois título)
  const ordem = (a: Pendencia, b: Pendencia) => GRAVIDADE[a.gravidade] - GRAVIDADE[b.gravidade] || PESO[a.grupo] - PESO[b.grupo];
  const fila = [...(f.pendencias ?? [])].sort(ordem), escolhidas: Pendencia[] = [];
  const repetido = (p: Pendencia) => escolhidas.some((x) => assunto.get(x) === assunto.get(p));
  // Um de cada assunto primeiro, mas sem deixar um urgente de fora para mostrar algo mais leve
  for (const g of ["urgente", "atencao", "info"]) {
    for (const aceitaRepetido of [false, true]) {
      for (const p of fila) if (p.gravidade === g && escolhidas.length < n && !escolhidas.includes(p) && (aceitaRepetido || !repetido(p))) escolhidas.push(p);
    }
  }
  return escolhidas.sort(ordem);
}

export const SEM_DONO = "Responsável a definir";
// "Contador da casa, na Prefeitura" → "Contador"; "Fulano fotografa o que está na parede; …" → "Fulano"
export function nomeDeQuem(quem: string | null): string {
  const t = (quem ?? "").split(/[,;(:]/)[0].trim(), s = semAcento(t);
  if (!t || /^responsave(l|is)\b/.test(s)) return SEM_DONO;
  if (/^(o )?contador/.test(s)) return "Contador";
  if (/^(o |a )?geren(te|cia)\b/.test(s)) return "Gerente da casa";
  if (/^(o |a |os )?(franquead|administrador|socio|sindicato|equipe|setor|rh\b|prefeitura)/.test(s)) return maiuscula(t.replace(/^(os|o|a) /i, ""));
  // Nome de gente: vai até a primeira palavra minúscula que não ligue dois nomes
  return /^\p{Lu}\S*(?:\s+(?:(?:e|ou|de|da|do|dos)\s+)?\p{Lu}\S*)*/u.exec(t)?.[0] ?? maiuscula(t);
}
// Cargo vai em minúscula no meio da frase; nome de gente, não
const noMeio = (nome: string) => (/^(contador|gerente|franquead|administrador|sócio|sindicato|equipe|setor)/i.test(nome) ? nome.charAt(0).toLowerCase() + nome.slice(1) : nome);

export function quemResolve(linhas: Linha[]): { nome: string; linhas: Linha[] }[] {
  const grupos = new Map<string, Linha[]>();
  for (const l of linhas) {
    if (!l.pendencias.length) continue;
    const nome = nomeDeQuem(l.quem);
    grupos.set(nome, [...(grupos.get(nome) ?? []), l]);
  }
  return [...grupos].map(([nome, ls]) => ({ nome, linhas: ls })).sort((a, b) => b.linhas.length - a.linhas.length || a.nome.localeCompare(b.nome, "pt-BR"));
}

// Para copiar e mandar no WhatsApp (os asteriscos viram negrito lá)
export function textoDaLista(nomeCasa: string, dataDaLista: string, linhas: Linha[]): string {
  const abertas = linhas.filter((l) => l.pendencias.length), mostrar = abertas.length ? abertas : linhas;
  const itens = mostrar.map((l, i) => {
    const acoes = l.pendencias.map((p) => texto(p.detalhe));
    const texto2 = abertas.length ? frases(l.valor && l.valor.length <= 80 ? l.valor : null, ...acoes) : l.valor;
    return `${i + 1}. *${l.rotulo}*${l.etiqueta ? ` (${l.etiqueta})` : ""}${texto2 ? `\n${texto2}` : ""}`;
  });
  return `*${nomeCasa}*\n${pl(mostrar.length, "item", "itens")}${abertas.length ? " para resolver" : ""}, ${dia(dataDaLista)}\n\n${itens.join("\n\n")}`.trim();
}

// ---------- busca ----------

export const termosDe = (busca: string) => semAcento(busca).split(" ").filter(Boolean);
// Todos os termos têm de aparecer; com 3 algarismos ou mais, vale também sem os pontos (CNPJ, inscrição)
export function achou(l: Linha, termos: string[]): boolean {
  const campos = [l.rotulo, l.secao, l.valor, l.detalhe, l.mais, l.etiqueta, l.quem, l.fonte, l.copiar, l.ate && dia(l.ate), l.data && dia(l.data), ...l.pendencias.flatMap((p) => [p.titulo, p.detalhe])];
  const plano = semAcento(campos.filter(Boolean).join(" ")), digitos = plano.replace(/(?<=\d)[.\-/](?=\d)/g, "");
  return termos.every((termo) => {
    const t = semAcento(termo).trim(), d = t.replace(/\D/g, "");
    return plano.includes(t) || (d.length >= 3 && /^[\d.\-/]+$/.test(t) && digitos.includes(d));
  });
}

// ---------- os números do Painel ----------

// A média por dia de cada mês, para o gráfico das vendas: mês cheio e mês pela metade ficam comparáveis
export type MesDeVenda = { mes: string; nome: string; hotel: number | null; restaurante: number | null; total: number };
const diasDoMes = (iso: string) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).getUTCDate();
export function mesesComVenda(v: Vendas): MesDeVenda[] {
  return (v.meses ?? []).flatMap((m) => {
    if (!m.hotel && !m.restaurante) return [];
    const atual = m.mes.slice(0, 7) === v.mes.slice(0, 7), ate = atual && v.hotel?.mes ? +v.hotel.mes.ate.slice(8, 10) : diasDoMes(m.mes);
    // O restaurante conta os dias com venda; o hotel, todos os dias
    const restaurante = (atual ? v.restaurante?.mes.media_dia : null) ?? (m.restaurante && m.dias ? m.restaurante / m.dias : null);
    return [{ mes: m.mes, nome: mesCurto(m.mes), hotel: m.hotel ? m.hotel / ate : null, restaurante, total: (m.hotel ?? 0) + (m.restaurante ?? 0) }];
  });
}

export function numerosDoMes(f: Ficha): Numero[] {
  const v = f.vendas, hoje = hojeDa(f), numeros: Numero[] = [];
  const pagina = (p: string) => (f.papel === "administrador" ? { link: p } : {});
  const r = v?.restaurante, h = v?.hotel, e = f.equipe, c = f.fiscal?.notas_compra, x = f.feriados?.proximo;
  const mes = mesNome(v?.mes ?? hoje), anterior = mesNome(mesPassado(v?.mes ?? hoje));
  if (v && h?.mes) {
    const t = ritmoDoHotel(v, h)!, ate = diaCurto(h.mes.ate);
    numeros.push({
      id: "hospedagem", rotulo: `Hospedagem em ${mes}`, unidade: "R$", valor: numero(h.mes.receita, 0), texto: frases(`Só as diárias, até ${ate}`, t.variacao ? fraseDaVariacao(t.variacao) : t.aviso ?? `Média de ${reais(t.media)} por dia`)!,
      fonte: `Sistema do hotel, ${ate}`, ...(t.variacao ? { variacao: t.variacao } : {}), ...pagina("/vendas"),
    });
  }
  if (v && r) {
    const t = ritmoDoRestaurante(v, r), fonte = `${r.origem === "caixa" ? "Caixa TOTVS" : "Caixa no sistema do hotel"}, ${diaCurto(r.lida_em ?? v.hoje)}`;
    numeros.push({
      id: "restaurante", rotulo: `${h ? "Restaurante" : "Vendas"} em ${mes}`, unidade: "R$", valor: numero(r.mes.total, 0), fonte, ...(t.variacao ? { variacao: t.variacao } : {}), ...pagina("/vendas"),
      texto: r.mes.total > 0 ? frases(pl(r.mes.dias_com_venda, "dia com venda", "dias com venda"), t.variacao ? fraseDaVariacao(t.variacao) : t.aviso)! : r.primeira_venda || r.ultimo_dia ? "Nenhuma venda neste mês." : "Nenhuma venda lida ainda.",
    });
    const [n, um, varios] = r.mes.pessoas ? [r.mes.pessoas, "pessoa atendida", "pessoas atendidas"] : [r.mes.contas ?? 0, "conta", "contas"];
    if (!h && n > 0) numeros.push({ id: "por_pessoa", rotulo: r.mes.pessoas ? "Por pessoa" : "Por conta", unidade: "R$", valor: numero(r.mes.total / n, 2, 2), texto: `${pl(n, um, varios)} em ${mes}.`, fonte });
  }
  if (h?.mes) {
    const ate = diaCurto(h.mes.ate), fonte = `Sistema do hotel, ${ate}`, p = h.mes_passado;
    numeros.push({
      id: "ocupacao", rotulo: `Ocupação em ${mes}`, valor: numero(h.mes.ocupacao, 1), unidade: "%", parte: Math.min(1, h.mes.ocupacao / 100), fonte,
      texto: frases(h.agora && `Agora, ${numero(h.agora.ocupados)} de ${pl(h.agora.quartos, "quarto", "quartos")}`, p && `${maiuscula(anterior)} fechou em ${numero(p.ocupacao, 1)}%`) ?? `Até ${ate}.`,
    });
    numeros.push({ id: "diaria", rotulo: "Diária média", unidade: "R$", valor: numero(h.mes.diaria_media, 2, 2), fonte, texto: frases(`${pl(h.mes.diarias, "diária vendida", "diárias vendidas")} até ${ate}`, p && `Em ${anterior}, ${reais(p.diaria_media, true)}`)! });
  }
  if (e) {
    numeros.push({
      id: "equipe", rotulo: "Equipe na escala", valor: numero(e.total), unidade: e.total === 1 ? "pessoa" : "pessoas", fonte: `Escala, ${diaCurto(e.data)}`, ...pagina("/escala"),
      texto: !e.total ? "Ninguém na escala ainda." : e.escala_ate ? `Escala pronta até ${diaCurto(e.escala_ate)}, ${quando(e.escala_ate, hoje)}.` : "Nenhum dia de escala montado.",
    });
  }
  if (c && (c.mes.notas || c.mes_passado.notas)) {
    numeros.push({ id: "compras", rotulo: `Notas de compra em ${mes}`, unidade: "R$", valor: numero(c.mes.valor, 0), texto: frases(`${pl(c.mes.notas, "nota recebida", "notas recebidas")}${c.ultima ? `, a última em ${diaCurto(c.ultima)}` : ""}`)!, fonte: `Notas fiscais, ${diaCurto(hoje)}`, ...pagina("/notas") });
  }
  if (x) numeros.push({ id: "feriado", rotulo: "Próximo feriado", valor: diaCurto(x.dia), texto: `${x.nome}, ${quando(x.dia, hoje)}.`, fonte: "Leis federais, do estado e da cidade" });
  return numeros.slice(0, 5);
}
