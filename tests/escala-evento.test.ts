// Escala de evento (lib/escala/evento.ts). Rodar: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { alertasDaPessoa, cobertura, duracao, hm, lerHora, liquido, naHora, turnosDaPessoa, type Turno, type Vaga } from "../lib/escala/evento.ts";

test("horas que viram a noite ficam no mesmo dia do evento", () => {
  assert.equal(lerHora("22:00"), 1320);
  assert.equal(lerHora("02:00"), 1560); // madrugada: depois da meia-noite
  assert.equal(lerHora("07:30", 360, 1320), 1890); // fim depois das 22:00
  assert.equal(lerHora("14:00", 360, 450), 840);
  assert.equal(hm(1890), "07:30");
  assert.equal(duracao(570), "9h30");
  assert.equal(lerHora("25:00"), null);
});

test("horas trabalhadas descontam o intervalo", () => {
  assert.equal(liquido(1320, 1890), 510); // 9h30 − 1h
  assert.equal(liquido(450, 840), 330); // 6h30 − 1h
  assert.equal(liquido(540, 810), 255); // 4h30 − 15 min
});

const vaga = (id: number, dia: string, ini: number, fim: number, q = 1): Vaga => ({ id, operacao_id: 1, dia, funcao: "Chefs", ini, fim, quantidade: q, ordem: 1, obs: "" });
const turno = (id: number, vaga_id: number, pessoa_id: number, ini: number, fim: number): Turno => ({ id, vaga_id, pessoa_id, ini, fim, obs: "" });

test("cobertura conta o pedido e o escalado de cada hora", () => {
  const vs = [vaga(1, "2026-12-31", 1080, 1620, 3)];
  const ts = [turno(1, 1, 10, 1080, 1620), turno(2, 1, 11, 1080, 1620)];
  const h = cobertura("2026-12-31", vs, ts, 1020, 1680);
  assert.deepEqual(h[0], { ini: 1020, precisa: 0, escalados: 0 }); // 17h
  assert.deepEqual(h[1], { ini: 1080, precisa: 3, escalados: 2 }); // 18h
  assert.deepEqual(h[h.length - 1], { ini: 1620, precisa: 0, escalados: 0 }); // 03h
});

test("na hora: quem trabalha, chega e sai", () => {
  const ts = [turno(1, 1, 1, 960, 1620), turno(2, 1, 2, 1080, 1620), turno(3, 1, 3, 450, 1080)];
  const r = naHora(ts, 1080);
  assert.deepEqual(r.trabalhando.map((t) => t.id), [1, 2]);
  assert.deepEqual(r.chegam.map((t) => t.id), [2]);
  assert.deepEqual(naHora(ts, 1020).saem.map((t) => t.id), [3]);
});

test("descanso curto entre a Colors e a Tropí e turnos que se cruzam", () => {
  const vs = new Map<number, Vaga>([[1, vaga(1, "2026-12-29", 1320, 1830)], [2, vaga(2, "2026-12-30", 1020, 1530)], [3, vaga(3, "2026-12-30", 1080, 1500)]]);
  const lista = turnosDaPessoa(7, [turno(1, 1, 7, 1320, 1830), turno(2, 2, 7, 1020, 1530)], vs, "2026-12-27");
  const al = alertasDaPessoa(lista);
  assert.equal(al.length, 1);
  assert.equal(al[0].tipo, "descanso");
  assert.equal(al[0].minutos, 630); // 06:30 → 17:00 = 10h30
  const cruz = alertasDaPessoa(turnosDaPessoa(8, [turno(4, 2, 8, 1020, 1530), turno(5, 3, 8, 1080, 1500)], vs, "2026-12-27"));
  assert.equal(cruz[0].tipo, "cruza");
});
