// Contagem de estoque, perdas e CMV da unidade (supabase/cmv.sql): o que vem do banco e as contas que a tela faz.

export type AreaCmv = "cozinha" | "bar";
export const AREAS: Record<AreaCmv, string> = { cozinha: "Cozinha", bar: "Bar" };
type De = "nota" | "base" | "digitado" | null;
type InfoPreco = { dia: string; fornecedor: string; chave: string } | null;
export type ItemEstoque = {
  id: string; nome: string; area: AreaCmv; grupo: string; lugar: string | null; unidade: string; origem: string; duvida: string | null; ativo: boolean;
  ultima: { quantidade: number | null; unidade: string | null; em: string } | null;
  preco_base?: number | null; preco?: number | null; preco_de?: De; preco_info?: InfoPreco; ligadas?: number; ultimo_preco?: number | null;
};
export type ResumoContagem = {
  id: string; area: AreaCmv; tipo: "mensal" | "conferencia"; mes: string; fecha_em: string; situacao: "aberta" | "fechada"; contado_por: string | null; criada_em: string; fechada_em: string | null;
  contados: number; faltam: number; sem_preco: number | null; valor: number | null;
};
export type Estoque = { gestao: boolean; areas: AreaCmv[]; hoje: string; itens: ItemEstoque[]; contagens: ResumoContagem[]; a_ligar: number | null };
export type LinhaContagem = {
  item: string; nome: string; grupo: string; lugar: string | null; unidade: string; duvida: string | null; quantidade: number | null; conta: string | null; visto: string | null;
  preco?: number | null; preco_de?: De; preco_info?: InfoPreco;
};
export type ContagemAberta = { id: string; area: AreaCmv; tipo: "mensal" | "conferencia"; mes: string; fecha_em: string; situacao: "aberta" | "fechada" | "cancelada"; contado_por: string | null; motivo: string | null; fechada_em: string | null; linhas: LinhaContagem[] };
export type Ligacao = { raiz: string; norm: string; un: string; descricao: string; fornecedor: string; dia: string; quantidade: number; valor: number; brinde: boolean; categoria: string; grupo: string; area: AreaCmv | null; destino: "item" | "cozinha" | "bar" | "fora" | null; item: string | null; fator: number | null };
export type Perda = { id: string; dia: string; area: AreaCmv; motivo: string; item: string | null; descricao: string; quantidade: number; unidade: string; observacao: string | null; pode_tirar: boolean; valor?: number | null };
export const MOTIVOS: [string, string][] = [["quebrou", "Quebrou"], ["venceu", "Venceu"], ["voltou", "Voltou da mesa"], ["erro", "Erro de preparo"], ["equipe", "Refeição da equipe"], ["outro", "Outro"]];

type FimDeMes = { id: string; fecha_em: string; mes: string; contado_por: string | null; valor: number; nao_contados: number; sem_preco: number } | null;
export type AreaMes = {
  area: AreaCmv; estado: "pronto" | "aberto" | "falta_inicial"; de: string | null; ate: string; inicial: FimDeMes; final: FimDeMes; compras: number; notas: number; sem_ligacao: number;
  fornecedores: { fornecedor: string; valor: number; notas: number }[]; grupos: { grupo: string; valor: number }[];
  virada: { chave: string; fornecedor: string; emissao: string; chegou: string; valor: number }[] | null;
  vendas: number; dias_com_venda: number; perdas: number; equipe: number; perdas_sem_preco: number;
};
export type MesCmv = { mes: string; hoje: string; primeira_venda: string | null; areas: AreaMes[]; fora: { categoria: string; valor: number }[]; sem_itens: { fornecedor: string; dia: string; valor: number }[] };

/** O que a pessoa digita ao contar: "12", "1,5", "12+5,5" (dois lugares). `null` = não dá para entender.
    "1.500" fica de fora de propósito: num quilo pode ser um e meio ou mil e quinhentos. */
export function lerConta(t: string): { valor: number; conta: string } | null {
  const s = t.replace(/\s/g, "").replace(/^\++|\++$/g, "");
  if (!s) return null;
  let total = 0;
  const partes = s.split("+").filter(Boolean);
  for (const p of partes) {
    const n = /^\d{1,3}(\.\d{3})+,\d{1,3}$/.test(p) ? p.replace(/\./g, "").replace(",", ".") : /^\d*,\d{1,3}$|^\d*\.\d{1,2}$|^\d+$/.test(p) ? p.replace(",", ".") : null;
    if (n === null) return null;
    total += Math.round(Number(n) * 1000);
  }
  return total <= 999_999_000 ? { valor: total / 1000, conta: partes.join("+") } : null;
}
/** Quanto vem na embalagem, com quantas casas precisar (0,0833). "1.000" continua sem resposta: pode ser mil ou um. */
export const lerFator = (t: string): number | null => { const s = t.replace(/\s/g, ""); return /^\d+$|^\d*,\d+$|^\d*\.(\d{1,2}|\d{4,})$/.test(s) && +s.replace(",", ".") > 0 ? +s.replace(",", ".") : null; };
export const NAO_ENTENDI = "Não entendi esse número. Use vírgula para quebrado (1,5) e escreva mil sem ponto (1000).";
/** O que mostrar no campo: a conta como foi digitada, senão o número com vírgula */
export const escrever = (q: number | null, conta?: string | null) => (q === null ? "" : conta || String(q).replace(".", ","));

/** O mês que uma contagem fecha: fim do próprio mês (dia 21 em diante) ou começo do seguinte (até 14). No meio do mês, nenhum: é só conferência. */
export function mesQueFecha(fechaEm: string): string | null {
  const [a, m, dia] = fechaEm.split("-").map(Number);
  return dia >= 21 ? `${fechaEm.slice(0, 7)}-01` : dia <= 14 ? (m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`) : null;
}

/** Tinha + entrou − sobrou. Sem as duas pontas não há conta: `null`, nunca zero. */
export const custoDaArea = (a: AreaMes): number | null => (a.estado === "pronto" && a.final ? (a.inicial?.valor ?? 0) + a.compras - a.final.valor : null);
export function totalDoMes(m: MesCmv): { custo: number; vendas: number } | null {
  let custo = 0, vendas = 0;
  for (const a of m.areas) { const c = custoDaArea(a); if (c === null) return null; custo += c; vendas += a.vendas; }
  return { custo, vendas };
}

export const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Em grupos, na ordem em que o banco mandou */
export function porGrupo<T extends { grupo: string }>(l: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of l) m.set(x.grupo, [...(m.get(x.grupo) ?? []), x]);
  return [...m];
}
/** "garrafa" → "garrafas"; kg, L e "un" não mudam */
export const plural = (un: string, n: number) => (n > 1 && /^[a-zç]{3,}/i.test(un) ? un.replace(/^(\S+)/, (p) => (/ão$/.test(p) ? p.replace(/ão$/, "ões") : p + "s")) : un);
