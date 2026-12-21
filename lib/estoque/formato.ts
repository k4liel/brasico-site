// Contas e textos comuns às páginas de estoque: Câmara fria (components/Estoque.tsx) e
// Produção · Estoque (components/ProducaoEstoque.tsx). Testes em tests/estoque-formato.test.ts.
export const LOGO = 7; // dias: "vence logo"

export const num = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }));
export const quando = (v: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" }) : "—");
export const diaCurto = (v: string | null) => (v ? new Date(v).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" }) : "—");
export const dataVal = (v: string) => { const [a, m, d] = v.split("-"); return `${d}/${m}/${a.slice(2)}`; };
export const hojeISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());

export type Prazo = { cls: "vencido" | "logo" | "ok" | "sem"; dias: number | null; txt: string; curto: string };
export function prazo(v: string | null, hoje: string): Prazo {
  if (!v) return { cls: "sem", dias: null, txt: "sem validade", curto: "sem validade" };
  const dias = Math.round((Date.parse(v) - Date.parse(hoje)) / 864e5);
  const data = dataVal(v);
  if (dias < 0) return { cls: "vencido", dias, txt: `venceu há ${-dias} ${dias === -1 ? "dia" : "dias"} (${data})`, curto: `venceu ${data.slice(0, 5)}` };
  if (dias === 0) return { cls: "logo", dias, txt: `vence hoje (${data})`, curto: "vence hoje" };
  if (dias <= LOGO) return { cls: "logo", dias, txt: `vence em ${dias} ${dias === 1 ? "dia" : "dias"} (${data})`, curto: `vence ${data.slice(0, 5)}` };
  return { cls: "ok", dias, txt: `vence em ${data}`, curto: data.slice(0, 5) + (v.slice(0, 4) !== hoje.slice(0, 4) ? `/${v.slice(2, 4)}` : "") };
}

// ---- Contagem da produção ----

const PLURAL: Record<string, string> = { "porção": "porções", bolinha: "bolinhas", pacote: "pacotes", caixa: "caixas" };
/** "12 porções", "1 bolinha", "3,5 kg" */
export const comUnidade = (q: number, unidade: string) => `${num(q)} ${q === 1 ? unidade : PLURAL[unidade] ?? unidade}`;
/** kg e L aceitam quebrado; o resto se conta em número inteiro (a mesma regra do banco, producao_contagem_item) */
export const aceitaQuebrado = (unidade: string) => unidade === "kg" || unidade === "L";

/** Lê a quantidade digitada ("2,5", "1.200", "0"). Vazio = null; o que não dá para entender = NaN. */
export function lerQtd(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  // com vírgula, ela é a casa decimal; sem vírgula, "1.200" é mil e duzentos e "2.5" é dois e meio
  const limpo = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  return /^\d+(\.\d+)?$/.test(limpo) ? Number(limpo) : NaN;
}

export type LoteDigitado = { q: string; v: string };
export type LoteContado = { quantidade: number; validade: string | null };
export type Leitura = { tipo: "vazio" } | { tipo: "erro"; texto: string } | { tipo: "ok"; lotes: LoteContado[]; total: number };

/** Confere o que foi digitado num item. Tudo em branco = "vazio" (não contado); 0 = contado, não tem. */
export function lerContagem(digitados: LoteDigitado[], unidade: string): Leitura {
  const lotes: LoteContado[] = [];
  let algum = false;
  for (const { q, v } of digitados) {
    const n = lerQtd(q);
    if (n === null) {
      if (v) return { tipo: "erro", texto: "Falta a quantidade desta validade." };
      continue;
    }
    if (Number.isNaN(n)) return { tipo: "erro", texto: "Digite só o número." };
    if (!aceitaQuebrado(unidade) && !Number.isInteger(n)) return { tipo: "erro", texto: `Este item se conta em número inteiro (${unidade}).` };
    if (v && (v < "2020-01-01" || v > "2100-01-01")) return { tipo: "erro", texto: "Confira o ano da validade." };
    algum = true;
    if (n > 0) lotes.push({ quantidade: n, validade: v || null });
  }
  if (!algum) return { tipo: "vazio" };
  return { tipo: "ok", lotes, total: Math.round(lotes.reduce((t, l) => t + l.quantidade, 0) * 1000) / 1000 };
}

/** O que está digitado na tela é o mesmo que o banco tem? (lote em branco não conta) */
export function mesmoConteudo(digitados: LoteDigitado[], obs: string, linha: { lotes: LoteContado[]; observacao: string | null } | null, unidade: string) {
  const r = lerContagem(digitados, unidade);
  if (r.tipo === "erro" || (linha?.observacao ?? "") !== obs.trim()) return false;
  if (r.tipo === "vazio") return !linha;
  return !!linha && r.lotes.length === linha.lotes.length
    && r.lotes.every((l, n) => l.quantidade === linha.lotes[n].quantidade && l.validade === linha.lotes[n].validade);
}
