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

test("PB: parte do preço da nota (com IPI e ST) e não soma ICMS", () => {
  // Vinha do Conde: R$ 79,66 por garrafa no orçamento de João Pessoa
  const v = calcularPB(79.66, PADRAO_PB);
  perto(v.custoNet, 79.66);
  perto(v.icms, 0);
  perto(v.impFederal, 5.4965);
  perto(v.val, 85.1565);
  perto(v.margem, 59.6096);
  perto(v.preco, 224.4261);
  perto(multiplicador(PADRAO_PB, "pb"), 2.8173);
});

test("o preço do orçamento volta ao custo", () => {
  perto(fatorNota(PADRAO_PB, "pb"), 1);
  perto(custoDoOrcamento(79.66, PADRAO_PB, "pb"), 79.66);
  perto(fatorNota(PADRAO, "rn"), 1.065);
  perto(custoDoOrcamento(48.02, PADRAO, "rn"), 45.0892);
});
