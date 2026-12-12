// Precificação de vinhos (lib/precificacao/vinho.ts). Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular, lerNumero, multiplicador, PADRAO } from "../lib/precificacao/vinho.ts";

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
