import { test } from "node:test";
import assert from "node:assert/strict";
import { comUnidade, lerContagem, lerQtd, mesmoConteudo, prazo } from "../lib/estoque/formato.ts";

test("lê a quantidade como se escreve em português", () => {
  assert.equal(lerQtd("2,5"), 2.5);
  assert.equal(lerQtd("2.5"), 2.5);
  assert.equal(lerQtd("1.200"), 1200);
  assert.equal(lerQtd("1.200,5"), 1200.5);
  assert.equal(lerQtd(" 0 "), 0);
  assert.equal(lerQtd(""), null);
  assert.ok(Number.isNaN(lerQtd("12kg")));
  assert.ok(Number.isNaN(lerQtd("-3")));
});

test("em branco não é zero", () => {
  assert.deepEqual(lerContagem([{ q: "", v: "" }], "kg"), { tipo: "vazio" });
  assert.deepEqual(lerContagem([{ q: "0", v: "" }], "kg"), { tipo: "ok", lotes: [], total: 0 });
});

test("soma os lotes e guarda a validade de cada um", () => {
  assert.deepEqual(lerContagem([{ q: "0,1", v: "2027-01-10" }, { q: "0,2", v: "" }, { q: "", v: "" }], "kg"),
    { tipo: "ok", lotes: [{ quantidade: 0.1, validade: "2027-01-10" }, { quantidade: 0.2, validade: null }], total: 0.3 });
});

test("não deixa passar o que está pela metade", () => {
  assert.equal(lerContagem([{ q: "", v: "2027-01-10" }], "kg").tipo, "erro");
  assert.equal(lerContagem([{ q: "2,5", v: "" }], "porção").tipo, "erro");
  assert.equal(lerContagem([{ q: "2", v: "0002-01-10" }], "porção").tipo, "erro");
});

test("lote em branco aberto não conta como mudança", () => {
  const linha = { item_id: "a", total: 2.5, lotes: [{ quantidade: 2.5, validade: "2027-01-10" }], unidade: "kg", observacao: null, atualizado_em: "" };
  assert.equal(mesmoConteudo([{ q: "2,5", v: "2027-01-10" }, { q: "", v: "" }], "", linha, "kg"), true);
  assert.equal(mesmoConteudo([{ q: "2,5", v: "" }], "", linha, "kg"), false);
  assert.equal(mesmoConteudo([{ q: "", v: "" }], "", null, "kg"), true);
  assert.equal(mesmoConteudo([{ q: "0", v: "" }], "", { ...linha, total: 0, lotes: [] }, "kg"), true);
});

test("unidade no plural e prazo", () => {
  assert.equal(comUnidade(1, "porção"), "1 porção");
  assert.equal(comUnidade(40, "bolinha"), "40 bolinhas");
  assert.equal(comUnidade(3.5, "kg"), "3,5 kg");
  assert.equal(prazo("2026-12-20", "2026-12-21").cls, "vencido");
  assert.equal(prazo("2026-12-28", "2026-12-21").cls, "logo");
  assert.equal(prazo("2026-12-29", "2026-12-21").cls, "ok");
});
