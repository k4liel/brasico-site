// Precificação de doses (lib/precificacao/dose.ts). Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularDose } from "../lib/precificacao/dose.ts";

const perto = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 0.005, `${a} ≠ ${b}`);

test("garrafa de R$ 150 com 750 ml em doses de 50 ml", () => {
  const d = calcularDose(150, 750, 50);
  perto(d.custoMl, 0.2);
  perto(d.custoDose, 10);
  assert.equal(d.dosesInteiras, 15);
  perto(d.sobraMl, 0);
  assert.equal(d.preco, null);
  assert.equal(d.cmv, null);
});

test("preço de venda = custo da dose × multiplicador: CMV, lucro e receita da garrafa", () => {
  const d = calcularDose(150, 750, 50, 4);
  perto(d.preco, 40);
  perto(d.cmv, 25);
  perto(d.lucro, 30);
  perto(d.markup, 4);
  perto(d.receitaGarrafa, 600);
});

test("garrafa que não divide certo mostra a sobra", () => {
  const d = calcularDose(120, 1000, 60);
  assert.equal(d.dosesInteiras, 16);
  perto(d.sobraMl, 40);
  perto(d.custoDose, 7.2);
});

test("valores vazios não quebram a conta", () => {
  const d = calcularDose(0, 0, 0);
  assert.equal(d.custoDose, 0);
  assert.equal(d.dosesInteiras, 0);
});
