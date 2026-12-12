// Precificação de vinhos (Precificação → Vinhos · RN; 12/12/2026).
// A conta é a da planilha "Simulador Preço" do grupo, de propósito igual a ela (pedido do dono: "vamos montar como
// está na planilha pra iniciar"). Conferida com a legislação em 12/12/2026: o ICMS e os federais da venda
// incidem sobre o preço de venda, e o custo net entra duas vezes no preço; a planilha foi mantida assim mesmo.
// Testes em tests/precificacao-vinho.test.ts (npm test).

export type Parametros = {
  ipi: number; // % sobre o custo
  icms_compra: number; // % sobre o custo
  icms: number; // % sobre o custo net
  imp_federal: number; // % sobre o custo
  margem: number; // % sobre o "val"
};

export const PADRAO: Parametros = { ipi: 6.5, icms_compra: 4, icms: 34, imp_federal: 6.9, margem: 70 };

export type Passo = {
  chave: "custo" | "ipi" | "icms_compra" | "custo_net" | "icms" | "imp_federal" | "val" | "margem" | "preco";
  nome: string;
  pct?: number; // o percentual usado, quando a linha é um percentual
  como: string; // como a planilha calcula
  valor: number;
  total?: boolean; // linha de subtotal ou total
};

export type Conta = {
  custo: number;
  ipi: number;
  icmsCompra: number;
  custoNet: number;
  icms: number;
  impFederal: number;
  val: number;
  margem: number;
  preco: number;
  multiplicador: number; // preço ÷ custo
  passos: Passo[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function calcular(custo: number, p: Parametros): Conta {
  const c = Number.isFinite(custo) && custo > 0 ? custo : 0;
  const ipi = (c * p.ipi) / 100; // C2 = C1 × 6,5%
  const icmsCompra = (c * p.icms_compra) / 100; // C3 = C1 × 4%
  const custoNet = c + ipi + icmsCompra; // C5 = C1 + C2 + C3
  const icms = (custoNet * p.icms) / 100; // C7 = C5 × 34%
  const impFederal = (c * p.imp_federal) / 100; // C8 = C1 × 6,9%
  const val = custoNet + icms + impFederal; // C10 = C5 + C7 + C8
  const margem = (val * p.margem) / 100; // C12 = C10 × 70%
  const preco = custoNet + val + margem; // C14 = C5 + C10 + C12 (como na planilha)
  return {
    custo: c, ipi, icmsCompra, custoNet, icms, impFederal, val, margem, preco,
    multiplicador: multiplicador(p),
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

// A conta é toda proporcional ao custo: o preço é sempre custo × este número.
export function multiplicador(p: Parametros): number {
  const net = 1 + p.ipi / 100 + p.icms_compra / 100;
  const val = net + (net * p.icms) / 100 + p.imp_federal / 100;
  return net + val * (1 + p.margem / 100);
}

export function arredondar(n: number) {
  return r2(n);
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
