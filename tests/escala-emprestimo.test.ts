import { test } from "node:test";
import assert from "node:assert/strict";
import { CODIGOS, localDoCodigo, setorNoDestino, VINDOS } from "../lib/escala/regras.ts";

const cicchetti = ["Bar", "Cozinha", "Gerência", "Hostess", "Limpeza", "Salão", "Vigias"];
const sempreVivo = ["Afastados", "Cozinha", "Financeiro", "Governança", "Manutenção/Jardim", "Portaria", "Recepção", "Reservas", "Salão/Bar"];

test("Bar do Cicchetti cai no Salão/Bar do Sempre Vivo", () => {
  assert.equal(setorNoDestino("Bar", "Barman", sempreVivo), "Salão/Bar");
});
test("Salão/Bar do Sempre Vivo: bartender cai no Bar do Cicchetti, garçom no Salão", () => {
  assert.equal(setorNoDestino("Salão/Bar", "Bartender", cicchetti), "Bar");
  assert.equal(setorNoDestino("Salão/Bar", "Garçom I", cicchetti), "Salão");
});
test("mesmo nome vale, sem acento e maiúscula", () => {
  assert.equal(setorNoDestino("cozinha", "", sempreVivo), "Cozinha");
  assert.equal(setorNoDestino("Salao", "", cicchetti), "Salão");
});
test("sem nada em comum vai para Vindos de outras casas", () => {
  assert.equal(setorNoDestino("Hostess", "Hostess", sempreVivo), VINDOS);
  assert.equal(setorNoDestino("", "", sempreVivo), VINDOS);
});

test("LP (Let's Pipa) conta como trabalho, mas não é uma casa: a pessoa não vai para outra escala", () => {
  const lp = CODIGOS.find((c) => c.codigo === "LP");
  assert.equal(lp?.trabalha, true);
  assert.equal(lp?.descanso, false);
  assert.equal(localDoCodigo("LP"), undefined);
});
