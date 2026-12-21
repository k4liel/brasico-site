import { test } from "node:test";
import assert from "node:assert/strict";
import { diasAte, maisMeses, montarEixo, posicionar } from "../lib/estoque/linha-tempo.ts";

const hoje = "2026-12-21";
const l = (quantidade: number, validade: string | null) => ({ quantidade, validade });

test("soma meses sem passar do fim do mês", () => {
  assert.equal(maisMeses("2026-12-21", 3), "2027-03-21");
  assert.equal(maisMeses("2027-01-31", 1), "2027-02-28");
  assert.equal(maisMeses("2026-12-31", 6), "2027-06-30");
  assert.equal(diasAte("2026-12-20", hoje), -1);
});

test("o eixo cobre a maior validade e não passa de meio ano", () => {
  assert.equal(montarEixo([], hoje, 900).dias, 28);
  assert.ok(montarEixo([l(1, "2027-03-11")], hoje, 900).dias >= 80);
  assert.equal(montarEixo([l(1, "2029-01-01")], hoje, 900).dias, 182);
  assert.equal(montarEixo([l(1, null)], hoje, 900).semData, true);
});

test("no celular cabem menos datas no cabeçalho", () => {
  const lotes = [l(1, "2027-03-11")];
  assert.ok(montarEixo(lotes, hoje, 340).marcas.length < montarEixo(lotes, hoje, 1000).marcas.length);
});

test("vencidos juntos, mesma data somada e pílulas sem se encostar", () => {
  const lotes = [l(2, "2026-12-01"), l(1.5, "2026-12-19"), l(4, "2026-12-22"), l(3, "2026-12-22"), l(5, "2026-12-23"), l(6, "2027-03-10"), l(7, "2027-03-11"), l(8, null)];
  for (const largura of [340, 700, 1200]) {
    const e = montarEixo(lotes, hoje, largura);
    const p = posicionar(lotes, e, hoje);
    assert.deepEqual(p.map((x) => x.quantidade), [3.5, 7, 5, 6, 7, 8]);
    assert.deepEqual(p.map((x) => x.tipo), ["vencido", "data", "data", "data", "data", "sem"]);
    for (let n = 1; n < p.length; n++) assert.ok(((p[n].pos - p[n - 1].pos) / 100) * largura >= 40, `${largura}: ${n}`);
    assert.ok(p.every((x) => x.pos >= 0 && x.pos <= 100));
  }
});

test("validade além do eixo fica na ponta, marcada", () => {
  const e = montarEixo([l(1, "2028-01-01")], hoje, 900);
  const [p] = posicionar([l(1, "2028-01-01")], e, hoje);
  assert.equal(p.alem, true);
  assert.equal(Math.round(p.pos), Math.round(e.fim));
});
