// A página Casas por assunto: o que é de cada um, o resumo em uma frase e as pendências repartidas.
// Aqui ninguém cria nem reclassifica pendência (isso é do banco): cada uma cai em exatamente uma das quatro partes.
import type { Capitulo, Ficha, Linha, Pendencia } from "./tipos";
// @ts-ignore o node dos testes exige o .ts no import (ver ficha.ts)
import { etiquetaDe, explicar, hojeDa, semEmpresa, semPrefixo } from "./ficha.ts";
// @ts-ignore idem
import { dia, diaCurto, juntar, maiuscula, mesNome, pl, reais, reaisCurto, semAcento, soDia } from "./formato.ts";

export type Assunto = "resumo" | "vendas" | "equipe" | "documentos" | "impostos" | "casa";
export const ASSUNTOS: { id: Assunto; nome: string }[] = [
  { id: "resumo", nome: "Resumo" }, { id: "vendas", nome: "Vendas" }, { id: "equipe", nome: "Equipe" },
  { id: "documentos", nome: "Documentos" }, { id: "impostos", nome: "Impostos" }, { id: "casa", nome: "Dados da casa" },
];
export const nomeDoAssunto = (a: Assunto) => ASSUNTOS.find((x) => x.id === a)!.nome;

export const ASSUNTO_DO_CAPITULO: Record<Capitulo, Assunto> = {
  vendas: "vendas", equipe: "equipe", convencao: "equipe", licencas: "documentos", fiscal: "impostos",
  identidade: "casa", empresa: "casa", funciona: "casa", presenca: "casa", sistemas: "casa",
};
// Ficam no capítulo da empresa, mas quem procura por eles está cuidando dos impostos
const DOS_IMPOSTOS = /^(dado:(regime_tributario|inscricao_estadual|inscricao_municipal|contador)|regime:)/;
export const assuntoDa = (l: Pick<Linha, "id" | "capitulo">): Assunto => (DOS_IMPOSTOS.test(l.id) ? "impostos" : ASSUNTO_DO_CAPITULO[l.capitulo]);

// ---------- pendências ----------

export type Item = { p: Pendencia; l: Linha; assunto: Assunto; titulo: string; etiqueta: string; detalhe: string | null; quem: string | null };
export type Partes = Record<"casa" | "empresa" | "falta" | "sistemas", Item[]>;

function itemDe(p: Pendencia, l: Linha): Item {
  let titulo = semPrefixo(p.titulo);
  if (l.secao && titulo.endsWith(`, ${l.secao}`)) titulo = titulo.slice(0, -l.secao.length - 2);
  const e = etiquetaDe(p, l.rotulo), repete = e === "pede ação" || ["divida", "parcela_atrasada", "divida_ativa"].includes(p.tipo) || semAcento(titulo).includes(semAcento(e));
  const [t, detalhe] = explicar<string | null>(titulo, semEmpresa(p.detalhe, `${l.secao} ${titulo}`));
  return { p, l, assunto: assuntoDa(l), titulo: t!, etiqueta: repete ? (p.grupo === "falta" ? "conferir" : "resolver") : e, detalhe, quem: l.quem };
}

const URGENCIA = { urgente: 0, atencao: 1, info: 2 }, PESO = { acao: 0, vence: 1, falta: 2 };
export function repartir(f: Ficha, linhas: Linha[]): Partes {
  const dona = new Map(linhas.flatMap((l) => l.pendencias.map((p) => [p, l] as const)));
  const partes: Partes = { casa: [], empresa: [], falta: [], sistemas: [] };
  for (const p of f.pendencias ?? []) {
    const l = dona.get(p);
    if (l) partes[p.empresa_toda ? "empresa" : p.grupo === "falta" ? "falta" : p.bloco === "sistemas" ? "sistemas" : "casa"].push(itemDe(p, l));
  }
  // Nos empates vale a ordem do banco (data, depois título)
  for (const xs of Object.values(partes)) xs.sort((a, b) => URGENCIA[a.p.gravidade] - URGENCIA[b.p.gravidade] || PESO[a.p.grupo] - PESO[b.p.grupo]);
  return partes;
}

// A empresa (raiz do CNPJ) de uma pendência do fiscal; certidão digitada não diz de qual é
export const raizDe = (p: Pendencia): string | null => /:(\d{8})(?:\d{6})?(?::|$)/.exec(p.chave)?.[1] ?? null;

// ---------- vendas ----------

// "697 mil", "1,68 mi": para ler de relance, sem a casa decimal dos milhares
export const redondo = (n: number) => reaisCurto(n >= 1000 && n < 999_500 ? Math.round(n / 1000) * 1000 : n);

// Restaurante e hospedagem juntos, como na lista das casas
export const vendidoNoMes = (v: NonNullable<Ficha["vendas"]>) => (v.restaurante?.mes.total ?? 0) + (v.hotel?.mes?.receita ?? 0);
export type MesDoGrafico = { mes: string; nome: string; restaurante: number; hotel: number; total: number; incompleto: boolean };
export const mesesDoGrafico = (v: NonNullable<Ficha["vendas"]>): MesDoGrafico[] => (v.meses ?? []).flatMap((m) => {
  const restaurante = Math.max(0, m.restaurante ?? 0), hotel = Math.max(0, m.hotel ?? 0);
  return restaurante + hotel > 0 ? [{ mes: m.mes, nome: mesNome(m.mes), restaurante, hotel, total: restaurante + hotel, incompleto: m.parcial || m.mes.slice(0, 7) === v.mes.slice(0, 7) }] : [];
});

// ---------- o menu e a frase de cada assunto ----------

const vencidos = (ls: Linha[]) => ls.filter((l) => l.capitulo === "licencas" && /^vencid/.test(l.etiqueta ?? "")).length;

export function curto(a: Assunto, f: Ficha, linhas: Linha[], partes: Partes): string {
  if (a === "resumo") return !f.pendencias ? "Como está a casa" : partes.casa.length ? pl(partes.casa.length, "ponto para resolver", "pontos para resolver") : "Nada para resolver";
  if (a === "vendas") return f.vendas ? `R$ ${redondo(vendidoNoMes(f.vendas))} em ${mesNome(f.vendas.mes)}` : "Sem leitura";
  if (a === "equipe") return f.equipe ? pl(f.equipe.total, "pessoa", "pessoas") : "Convenção e feriados";
  if (a === "documentos") {
    const v = vencidos(linhas), ok = linhas.filter((l) => l.capitulo === "licencas" && l.situacao === "ok").length;
    return v ? pl(v, "vencido", "vencidos") : ok ? `${ok} em dia` : "Nenhum em dia ainda";
  }
  if (a === "impostos") {
    const lidas = (f.fiscal?.empresas ?? []).flatMap((e) => (e.federal.lida ? [e.federal.vencido] : [])), soma = lidas.reduce((s, n) => s + n, 0);
    return !f.fiscal ? "Cadastro fiscal" : !lidas.length ? "Receita não lida" : soma > 0 ? `R$ ${redondo(soma)} vencidos` : "Nada vencido na Receita";
  }
  return f.cadastro?.cidade ?? "Endereço e horário";
}

export function frase(a: Assunto, f: Ficha, linhas: Linha[]): string {
  if (a === "vendas" && f.vendas) {
    const v = f.vendas, mes = mesNome(v.mes), total = vendidoNoMes(v), passado = (v.restaurante?.mes_passado?.total ?? 0) + (v.hotel?.mes_passado?.receita ?? 0), abriu = v.restaurante?.primeira_venda;
    if (total <= 0) return `Nenhuma venda lida em ${mes}.`;
    const antes = new Date(`${soDia(v.mes).slice(0, 7)}-01T00:00:00Z`);
    antes.setUTCMonth(antes.getUTCMonth() - 1);
    if (passado > 0) return `${maiuscula(mes)} já tem ${reais(total)}. O mês de ${mesNome(antes.toISOString().slice(0, 10))} inteiro fechou com ${reais(passado)}.`;
    return abriu ? `A primeira venda foi em ${diaCurto(abriu)}. Em ${mes}, já são ${reais(total)}.` : `Em ${mes}, já são ${reais(total)}.`;
  }
  if (a === "equipe") {
    const e = f.equipe;
    if (!e) return "Convenção coletiva e feriados da casa.";
    if (!e.total) return "Ninguém na escala ainda.";
    const [maior, outro] = [...e.setores].sort((x, y) => y.pessoas - x.pessoas);
    return `${pl(e.total, "pessoa", "pessoas")}${maior && outro && maior.pessoas > outro.pessoas ? `, a maior turma em ${maior.setor} (${maior.pessoas})` : ""}. ${e.escala_ate ? `Escala montada até ${diaCurto(e.escala_ate)}.` : "Nenhum dia de escala montado."}`;
  }
  if (a === "documentos") {
    const hoje = hojeDa(f), v = vencidos(linhas), prox = linhas.filter((l) => l.capitulo === "licencas" && l.ate && l.ate >= hoje).sort((x, y) => x.ate!.localeCompare(y.ate!))[0];
    return `${v ? `${pl(v, "documento está vencido", "documentos estão vencidos")}. ` : ""}${prox ? `O próximo prazo é de ${prox.rotulo}, em ${dia(prox.ate!)}.` : "Nenhum documento com prazo guardado."}`;
  }
  if (a === "impostos") {
    if (!f.fiscal) return "Regime e inscrições da casa.";
    const lidas = f.fiscal.empresas.filter((e) => e.federal.lida);
    if (!lidas.length) return "A situação desta empresa na Receita ainda não é lida.";
    return lidas.map((e) => (e.federal.lida && e.federal.vencido > 0 ? `${e.apelido.replace(/\s*·\s*/g, ", ")} deve ${reais(e.federal.vencido)} já vencidos na Receita.` : `${e.apelido.replace(/\s*·\s*/g, ", ")} não tem nada vencido na Receita.`)).join(" ");
  }
  return "Endereço, funcionamento, empresa e onde a casa aparece.";
}

// ---------- a casa em uma linha ----------

const PARTE: Record<string, string> = { hotel: "hotel", restaurante: "restaurante", producao: "cozinha de produção" };
// "Restaurante franqueado"
export function descrever(f: Ficha): string {
  const c = f.cadastro;
  if (!c) return "";
  const tipo = c.tipo !== "franqueada" ? "" : c.partes.length > 1 ? " franqueados" : c.partes[0] === "producao" ? " franqueada" : " franqueado";
  const fim = c.encerrada_em ? `, encerrada em ${dia(c.encerrada_em)}` : c.situacao === "encerrada" ? ", encerrada" : c.situacao === "abrindo" ? ", abrindo" : "";
  return maiuscula(juntar(c.partes.map((p) => PARTE[p] ?? p))) + tipo + fim;
}
export const cidadeDa = (f: Ficha) => (f.cadastro ? `${f.cadastro.cidade}, ${f.cadastro.uf}` : "");
