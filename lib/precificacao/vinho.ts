// Precificação de vinhos (Precificação → Vinhos · RN e Vinhos · PB; 12/12/2026).
// RN: a conta é a da planilha "Simulador Preço" do grupo, de propósito igual a ela (pedido do dono: "vamos montar como
// está na planilha pra iniciar"). Conferida com a legislação em 12/12/2026: o ICMS e os federais da venda incidem
// sobre o preço de venda, e o custo net entra duas vezes no preço; a planilha foi mantida assim mesmo.
// PB: a mesma planilha adaptada (pedido do dono: "planilha adaptada, igual à do RN, bem explícita"). Na Paraíba o vinho
// vem com ICMS-ST: o fornecedor cobra o ICMS na nota (base = (custo + IPI) × (1 + MVA), alíquota 25% + 2% FUNCEP,
// menos o ICMS interestadual de 4%) e o restaurante não paga ICMS na venda. A ST entra no custo net e o ICMS da venda é zero.
// Conferido com o orçamento de João Pessoa de 08/12/2026: com MVA 65,17% e 27%, quatro vinhos batem no centavo.
// Testes em tests/precificacao-vinho.test.ts (npm test).

export type Regiao = "rn" | "pb";

export type Parametros = {
  ipi: number; // % sobre o custo
  icms_compra: number; // % sobre o custo (RN: somado ao custo; PB: o crédito interestadual que sai da ST)
  icms: number; // RN: % sobre o custo net (ICMS da venda)
  imp_federal: number; // % sobre o custo
  margem: number; // % sobre o "val"
  mva?: number; // PB: margem de valor agregado da ST (%)
  icms_st?: number; // PB: alíquota interna da ST (%), 25% + 2% FUNCEP
};

export const PADRAO: Parametros = { ipi: 6.5, icms_compra: 4, icms: 34, imp_federal: 6.9, margem: 70 };
export const PADRAO_PB: Parametros = { ipi: 6.5, icms_compra: 4, icms: 0, imp_federal: 6.9, margem: 70, mva: 65.17, icms_st: 27 };

export type Passo = {
  chave: "custo" | "ipi" | "icms_compra" | "base_st" | "st" | "custo_net" | "icms" | "imp_federal" | "val" | "margem" | "preco";
  nome: string;
  pct?: number; // o percentual usado, quando a linha é um percentual
  como: string; // como a planilha calcula
  valor: number;
  total?: boolean; // linha de subtotal ou total
  info?: boolean; // linha que só explica (não entra na soma)
};

export type Conta = {
  custo: number;
  ipi: number;
  icmsCompra: number;
  baseSt: number;
  st: number;
  custoNet: number;
  icms: number;
  impFederal: number;
  val: number;
  margem: number;
  preco: number;
  multiplicador: number; // preço ÷ custo
  passos: Passo[];
};

const positivo = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

// RN: a planilha Simulador Preço, linha por linha
export function calcular(custo: number, p: Parametros): Conta {
  const c = positivo(custo);
  const ipi = (c * p.ipi) / 100; // C2 = C1 × 6,5%
  const icmsCompra = (c * p.icms_compra) / 100; // C3 = C1 × 4%
  const custoNet = c + ipi + icmsCompra; // C5 = C1 + C2 + C3
  const icms = (custoNet * p.icms) / 100; // C7 = C5 × 34%
  const impFederal = (c * p.imp_federal) / 100; // C8 = C1 × 6,9%
  const val = custoNet + icms + impFederal; // C10 = C5 + C7 + C8
  const margem = (val * p.margem) / 100; // C12 = C10 × 70%
  const preco = custoNet + val + margem; // C14 = C5 + C10 + C12 (como na planilha)
  return {
    custo: c, ipi, icmsCompra, baseSt: 0, st: 0, custoNet, icms, impFederal, val, margem, preco,
    multiplicador: c ? preco / c : multiplicador(p, "rn"),
    passos: [
      { chave: "custo", nome: "Custo", como: "valor da garrafa na nota", valor: c },
      { chave: "ipi", nome: "IPI", pct: p.ipi, como: "sobre o custo", valor: ipi },
      { chave: "icms_compra", nome: "ICMS da compra", pct: p.icms_compra, como: "sobre o custo", valor: icmsCompra },
      { chave: "custo_net", nome: "Custo net", como: "custo + IPI + ICMS da compra", valor: custoNet, total: true },
      { chave: "icms", nome: "ICMS", pct: p.icms, como: "sobre o custo net", valor: icms },
      { chave: "imp_federal", nome: "Imp. federal", pct: p.imp_federal, como: "sobre o custo", valor: impFederal },
      { chave: "val", nome: "Val", como: "custo net + ICMS + imp. federal", valor: val, total: true },
      { chave: "margem", nome: "Margem", pct: p.margem, como: "sobre o val", valor: margem },
      { chave: "preco", nome: "Preço de venda", como: "custo net + val + margem", valor: preco, total: true },
    ],
  };
}

// PB: a mesma planilha, com a ST no lugar do ICMS (o ICMS da venda já está pago)
export function calcularPB(custo: number, p: Parametros): Conta {
  const c = positivo(custo);
  const mva = p.mva ?? 0;
  const aliq = p.icms_st ?? 0;
  const ipi = (c * p.ipi) / 100; // IPI sobre o custo
  const baseSt = (c + ipi) * (1 + mva / 100); // base da ST = (custo + IPI) × (1 + MVA)
  const icmsCompra = (c * p.icms_compra) / 100; // ICMS interestadual da nota (sai da ST)
  const st = Math.max(0, (baseSt * aliq) / 100 - icmsCompra); // ST = base × 27% − ICMS interestadual
  const custoNet = c + ipi + st; // custo + IPI + ST (o que se paga ao fornecedor)
  const icms = 0; // ICMS da venda: já pago pela ST
  const impFederal = (c * p.imp_federal) / 100; // sobre o custo, como no RN
  const val = custoNet + icms + impFederal;
  const margem = (val * p.margem) / 100;
  const preco = custoNet + val + margem; // como na planilha do RN
  return {
    custo: c, ipi, icmsCompra, baseSt, st, custoNet, icms, impFederal, val, margem, preco,
    multiplicador: c ? preco / c : multiplicador(p, "pb"),
    passos: [
      { chave: "custo", nome: "Custo", como: "valor do vinho na nota, sem IPI e sem ST", valor: c },
      { chave: "ipi", nome: "IPI", pct: p.ipi, como: "sobre o custo", valor: ipi },
      { chave: "base_st", nome: "Base da ST", pct: mva, como: "(custo + IPI) × (1 + MVA)", valor: baseSt, info: true },
      { chave: "icms_compra", nome: "ICMS interestadual", pct: p.icms_compra, como: "sobre o custo; já vem na nota e sai da ST", valor: icmsCompra, info: true },
      { chave: "st", nome: "ICMS-ST", pct: aliq, como: "base da ST × alíquota − ICMS interestadual", valor: st },
      { chave: "custo_net", nome: "Custo net", como: "custo + IPI + ST (o total da nota)", valor: custoNet, total: true },
      { chave: "icms", nome: "ICMS da venda", como: "zero: já pago pela ST", valor: icms },
      { chave: "imp_federal", nome: "Imp. federal", pct: p.imp_federal, como: "sobre o custo", valor: impFederal },
      { chave: "val", nome: "Val", como: "custo net + ICMS da venda + imp. federal", valor: val, total: true },
      { chave: "margem", nome: "Margem", pct: p.margem, como: "sobre o val", valor: margem },
      { chave: "preco", nome: "Preço de venda", como: "custo net + val + margem", valor: preco, total: true },
    ],
  };
}

export function conta(regiao: Regiao, custo: number, p: Parametros): Conta {
  return regiao === "pb" ? calcularPB(custo, p) : calcular(custo, p);
}

// A conta é toda proporcional ao custo: o preço é sempre custo × este número.
export function multiplicador(p: Parametros, regiao: Regiao = "rn"): number {
  if (regiao === "pb") return calcularPB(1, p).preco;
  const net = 1 + p.ipi / 100 + p.icms_compra / 100;
  const val = net + (net * p.icms) / 100 + p.imp_federal / 100;
  return net + val * (1 + p.margem / 100);
}

// Quanto a nota cobra por garrafa para cada R$ 1 de custo (o preço que vem no orçamento do fornecedor):
// RN = custo + IPI (o ICMS de 4% já está dentro do preço); PB = custo + IPI + ST.
export function fatorNota(p: Parametros, regiao: Regiao): number {
  if (regiao === "pb") return calcularPB(1, p).custoNet;
  return 1 + p.ipi / 100;
}

// Do preço do orçamento (com os impostos da nota) volta ao custo da garrafa
export function custoDoOrcamento(precoNota: number, p: Parametros, regiao: Regiao): number {
  const f = fatorNota(p, regiao);
  return f > 0 ? positivo(precoNota) / f : 0;
}

export function reais(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function pct(n: number) {
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

// "45,90" / "45.90" / "R$ 1.234,56" → número
export function lerNumero(t: string): number | null {
  const s = t.replace(/[R$\s%]/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
}
