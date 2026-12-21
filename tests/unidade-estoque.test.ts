// Contagem e CMV da unidade (lib/unidade/estoque.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { custoDaArea, escrever, lerConta, lerFator, mesQueFecha, plural, porGrupo, totalDoMes, type AreaMes, type MesCmv } from "../lib/unidade/estoque.ts";

test("o que se digita na contagem", () => {
  assert.deepEqual(lerConta("12"), { valor: 12, conta: "12" });
  assert.deepEqual(lerConta(" 12 + 5,5 "), { valor: 17.5, conta: "12+5,5" });
  assert.deepEqual(lerConta("12+"), { valor: 12, conta: "12" });
  assert.equal(lerConta("0")!.valor, 0);
  assert.equal(lerConta("0,1+0,2")!.valor, 0.3);
  assert.equal(lerConta(",5")!.valor, 0.5);
  assert.equal(lerConta("1.5")!.valor, 1.5);
  assert.equal(lerConta("1.500,5")!.valor, 1500.5);
  for (const t of ["", " ", "+", "abc", "1.500", "-3", "1,2,3", "1/2", "12x3", "1e5", "9999999"]) assert.equal(lerConta(t), null, t);
  assert.equal(escrever(1.5), "1,5");
  assert.equal(escrever(17, "12+5"), "12+5");
  assert.equal(escrever(null, "3"), "");
});

test("a contagem fecha o mês certo, e no meio do mês é só conferência", () => {
  assert.equal(mesQueFecha("2027-01-02"), "2026-12-01");
  assert.equal(mesQueFecha("2027-01-14"), "2026-12-01");
  assert.equal(mesQueFecha("2027-01-31"), "2027-01-01");
  assert.equal(mesQueFecha("2026-12-20"), null);
  assert.equal(mesQueFecha("2026-12-21"), "2026-12-01");
});

const area = (x: Partial<AreaMes>): AreaMes => ({ area: "bar", estado: "pronto", de: null, ate: "2026-11-30", inicial: null, final: null, compras: 0, notas: 0, sem_ligacao: 0, fornecedores: [], grupos: [], virada: null, vendas: 0, dias_com_venda: 0, perdas: 0, equipe: 0, perdas_sem_preco: 0, ...x });
const fim = (valor: number) => ({ id: "x", fecha_em: "2026-11-30", mes: "2026-11-01", contado_por: null, valor, nao_contados: 0, sem_preco: 0 });
test("CMV = tinha + entrou − sobrou; sem a contagem do fim não há número", () => {
  const a = area({ inicial: fim(10_000), compras: 30_000, final: fim(12_000), vendas: 80_000 });
  assert.equal(custoDaArea(a), 28_000);
  assert.equal(custoDaArea(a)! / a.vendas, 0.35);
  assert.equal(custoDaArea(area({ compras: 100, final: fim(40) })), 60); // mês da abertura: começa do zero
  assert.equal(custoDaArea(area({ estado: "aberto", compras: 100 })), null);
  assert.equal(custoDaArea(area({ estado: "falta_inicial", compras: 100, final: fim(1) })), null);
  const m = (b: AreaMes): MesCmv => ({ mes: "2026-11-01", hoje: "2026-12-01", primeira_venda: null, areas: [a, b], fora: [], sem_itens: [] });
  assert.deepEqual(totalDoMes(m(area({ compras: 5000, final: fim(1000), vendas: 20_000 }))), { custo: 32_000, vendas: 100_000 });
  assert.equal(totalDoMes(m(area({ estado: "aberto" }))), null);
});

test("grupos e plural", () => {
  assert.deepEqual(porGrupo([{ grupo: "a", n: 1 }, { grupo: "b", n: 2 }, { grupo: "a", n: 3 }]).map(([g, l]) => [g, l.length]), [["a", 2], ["b", 1]]);
  assert.equal(plural("garrafa", 2), "garrafas");
  assert.equal(plural("porção", 3), "porções");
  assert.equal(plural("pacote de 2 L", 4), "pacotes de 2 L");
  for (const u of ["kg", "L", "un"]) assert.equal(plural(u, 9), u);
  assert.equal(plural("lata", 0.5), "lata");
});

test("quanto vem na embalagem", () => {
  assert.equal(lerFator("24"), 24);
  assert.equal(lerFator("0,0833"), 0.0833);
  assert.equal(lerFator("0.0416666667"), 0.0416666667);
  for (const t of ["", "0", "1.000", "-2", "a", "1+1"]) assert.equal(lerFator(t), null, t);
});
