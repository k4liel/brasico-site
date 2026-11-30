import { test } from "node:test";
import assert from "node:assert/strict";
import { setorNoDestino, VINDOS } from "../lib/escala/regras.ts";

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
