// Precificação de vinhos (lib/precificacao/vinho.ts). Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular, calcularPB, custoDoOrcamento, fatorNota, lerNumero, multiplicador, PADRAO, PADRAO_PB } from "../lib/precificacao/vinho.ts";

const perto = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

test("custo de R$ 100 dá o mesmo que a planilha Simulador Preço", () => {
  const c = calcular(100, PADRAO);
  perto(c.ipi, 6.5);
  perto(c.icmsCompra, 4);
  perto(c.custoNet, 110.5);
  perto(c.icms, 37.57);
  perto(c.impFederal, 6.9);
  perto(c.val, 154.97);
  perto(c.margem, 108.479);
  perto(c.preco, 373.949);
});

test("o preço é sempre custo × multiplicador", () => {
  const m = multiplicador(PADRAO);
  perto(m, 3.73949);
  perto(calcular(45.09, PADRAO).preco, 45.09 * m);
  perto(calcular(0, PADRAO).preco, 0);
  perto(calcular(-5, PADRAO).preco, 0);
});

test("percentuais diferentes mudam a conta", () => {
  const c = calcular(100, { ipi: 0, icms_compra: 0, icms: 0, imp_federal: 0, margem: 0 });
  perto(c.preco, 200); // custo net + val (= custo net)
});

test("lê números com vírgula ou ponto", () => {
  assert.equal(lerNumero("45,90"), 45.9);
  assert.equal(lerNumero("R$ 1.234,56"), 1234.56);
  assert.equal(lerNumero("6.5"), 6.5);
  assert.equal(lerNumero("34%"), 34);
  assert.equal(lerNumero(""), null);
  assert.equal(lerNumero("abc"), null);
});

test("PB: a ST da conta bate com o orçamento de João Pessoa (08/12/2026)", () => {
  // Agustinos Chardonnay: R$ 40,35 sem impostos em Natal → R$ 60,42 em João Pessoa (com IPI e ST)
  const a = calcularPB(40.35, PADRAO_PB);
  perto(a.ipi, 2.6228);
  perto(a.custoNet, 60.5206);
  assert.ok(Math.abs(a.custoNet - 60.42) < 0.15); // o orçamento arredonda o preço sem impostos
  // Vinha do Conde: o orçamento cobra R$ 79,66 por garrafa
  const custo = custoDoOrcamento(79.66, PADRAO_PB, "pb");
  perto(custo, 53.1103);
  const v = calcularPB(custo, PADRAO_PB);
  perto(v.custoNet, 79.66);
  perto(v.st, 23.10);
  perto(v.icms, 0);
  perto(v.preco, 221.31);
});

test("PB: o preço é sempre custo × multiplicador, e a nota é custo × fator", () => {
  perto(calcularPB(50, PADRAO_PB).preco, 50 * multiplicador(PADRAO_PB, "pb"));
  perto(fatorNota(PADRAO_PB, "pb"), 1.49989);
  perto(fatorNota(PADRAO, "rn"), 1.065);
  perto(custoDoOrcamento(48.02, PADRAO, "rn"), 45.0892);
});
