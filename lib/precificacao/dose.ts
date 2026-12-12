// Precificação → Doses (aba ao lado de Vinhos RN e PB; 12/12/2026, pedido do dono): valor da garrafa, ml da garrafa e
// ml da dose → custo da dose. O preço de venda é opcional: com ele aparecem o CMV da dose, o lucro e o markup.
// Testes em tests/precificacao-dose.test.ts (npm test).

export type Dose = {
  custoMl: number; // R$ por ml
  custoDose: number; // R$ de bebida em uma dose
  dosesInteiras: number; // doses cheias que saem da garrafa
  doses: number; // garrafa ÷ dose (com fração)
  sobraMl: number; // o que sobra na garrafa depois das doses cheias
  preco: number | null; // preço de venda da dose (se informado)
  cmv: number | null; // custo ÷ preço, em %
  lucro: number | null; // preço − custo
  markup: number | null; // preço ÷ custo
  receitaGarrafa: number | null; // preço × doses cheias
};

const ok = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

export function calcularDose(valorGarrafa: number, mlGarrafa: number, mlDose: number, precoVenda?: number | null): Dose {
  const v = ok(valorGarrafa), g = ok(mlGarrafa), d = ok(mlDose);
  const custoMl = g ? v / g : 0;
  const custoDose = custoMl * d;
  const doses = g && d ? g / d : 0;
  const dosesInteiras = Math.floor(doses + 1e-9);
  const sobraMl = g && d ? Math.max(0, g - dosesInteiras * d) : 0;
  const p = ok(precoVenda) || null;
  return {
    custoMl, custoDose, doses, dosesInteiras, sobraMl,
    preco: p,
    cmv: p ? (custoDose / p) * 100 : null,
    lucro: p ? p - custoDose : null,
    markup: p && custoDose ? p / custoDose : null,
    receitaGarrafa: p ? p * dosesInteiras : null,
  };
}
