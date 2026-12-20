// O horário digitado na ficha da casa vira uma semana desenhada; o que não dá para entender volta null e a tela mostra o texto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerSemana } from "../lib/casas/horario.ts";

const DIAS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
// "seg 11-15 18-22.5" por dia, para comparar de uma vez
const curto = (texto: string) => lerSemana(texto)?.map((d) => d.linhas.map((l) => `${l.de}-${l.ate}`).join(" ")) ?? null;

test("a semana sai sempre inteira, de segunda a domingo", () => {
  const s = lerSemana("Segunda: 11h às 15h")!;
  assert.deepEqual(s.map((d) => d.nome), DIAS);
  assert.deepEqual(s[0].linhas.map((l) => [l.de, l.ate]), [[11, 15]]);
  assert.ok(s.slice(1).every((d) => d.linhas.length === 0)); // dia que o texto não cita fica sem horário
});

test("dias em sequência e dois horários no dia", () => {
  assert.deepEqual(curto("Segunda a sexta: 11h às 15h e 18h às 22h30\nSábado e domingo: 11h às 23h"),
    ["11-15 18-22.5", "11-15 18-22.5", "11-15 18-22.5", "11-15 18-22.5", "11-15 18-22.5", "11-23", "11-23"]);
  assert.deepEqual(curto("Todos os dias, 18h às 23h"), Array(7).fill("18-23"));
  assert.deepEqual(curto("Domingo a quinta: 11h às 22h\nSexta e sábado: 11h às 23h"), ["11-22", "11-22", "11-22", "11-22", "11-23", "11-23", "11-22"]); // dá a volta na semana
  assert.deepEqual(curto("seg a sex 11h-15h")?.slice(3, 6), ["11-15", "11-15", ""]);
});

test("cada serviço fica com o nome dele", () => {
  const s = lerSemana("Café da manhã: 7h30 às 10h30\nAlmoço: sexta a domingo, 12h às 16h\nJantar: todos os dias, 18h às 23h")!;
  assert.deepEqual(s[0].linhas.map((l) => [l.servico, l.de, l.ate]), [["Café da manhã", 7.5, 10.5], ["Jantar", 18, 23]]);
  assert.deepEqual(s[4].linhas.map((l) => l.servico), ["Café da manhã", "Almoço", "Jantar"]);
  assert.deepEqual(curto("Sábado e domingo: café da manhã das 8h às 11h e serviço das 11h às 23h")?.slice(5), ["8-11 11-23", "8-11 11-23"]);
});

test("dia fechado fica vazio", () => {
  assert.deepEqual(curto("Terça a domingo: 18h às 23h. Segunda: fechado"), ["", "18-23", "18-23", "18-23", "18-23", "18-23", "18-23"]);
});

test("horário que passa da meia-noite continua no mesmo dia, acima de 24", () => {
  assert.equal(curto("Sábado: 18h às 2h")?.[5], "18-26");
  assert.equal(curto("Sábado: 18h às 0h30")?.[5], "18-24.5");
  assert.equal(curto("Sábado: 18h à meia-noite")?.[5], "18-24");
});

test("texto que não entende volta null, nunca um horário inventado", () => {
  for (const t of ["", "A confirmar com a gerente", "Todos os dias, exceto segunda: 18h às 23h", "Todos os dias a partir das 18h", "Segunda: 25h às 30h", "Segunda: 12h ao meio-dia", "18h às 23h e", "Segunda: 11h às 15h. Segunda: 12h às 16h"]) {
    assert.equal(lerSemana(t), null, t);
  }
});
