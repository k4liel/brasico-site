import assert from "node:assert/strict";
import test from "node:test";
// @ts-ignore o node dos testes exige o .ts no import
import { cnpjCerto, falta, mostrarCnpj } from "../lib/casas/registro.ts";

test("CNPJ: confere os dígitos, com e sem pontuação, e o novo com letras", () => {
  assert.ok(cnpjCerto("11.222.333/0001-81") && cnpjCerto("11222333000181"));
  assert.ok(cnpjCerto("12.ABC.345/01DE-35")); // exemplo da Receita Federal
  for (const x of ["11222333000182", "1122233300018", "00000000000000", ""]) assert.equal(cnpjCerto(x), false, x);
  assert.equal(mostrarCnpj("11222333000181"), "11.222.333/0001-81");
});

test("o que falta no registro", () => {
  const p = { origem: "digitado" as const, vinculo: "CLT" as const, empresa_cnpj: null, carteira_em: null };
  assert.equal(falta(p), "falta a empresa e a carteira");
  assert.equal(falta({ ...p, empresa_cnpj: "1" }), "falta a carteira");
  assert.equal(falta({ ...p, empresa_cnpj: "1", carteira_em: "2026-12-01" }), null);
  assert.equal(falta({ ...p, vinculo: "PJ" }), "falta a empresa");
  assert.equal(falta({ ...p, vinculo: "PJ", empresa_cnpj: "1" }), null); // PJ não tem carteira
  assert.equal(falta({ ...p, vinculo: "a definir", empresa_cnpj: "1" }), "falta o vínculo");
  assert.equal(falta({ ...p, origem: "esocial" }), null);
});
