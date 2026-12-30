// OU = "Em outra casa" (supabase/unidade_escala.sql): na franquia, o dia que é de outra casa. Não se sabe se a pessoa trabalhou ou folgou lá.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convencaoDe } from "../lib/escala/convencoes.ts";
import { CODIGOS, avaliar, casaDoDia, jornada, localDoCodigo, siglaDoLocal, type Codigo, type DiaPlano } from "../lib/escala/regras.ts";

const DIAS = (de: number, n: number) => Array.from({ length: n }, (_, i) => `2027-01-${String(de + i).padStart(2, "0")}`);
const T: DiaPlano = { codigo: "T", entrada: "08:00", saida: "16:20", intervalo: "12:00-13:00" };
const plano = (dias: string[], cods: Codigo[]) => new Map(dias.map((d, i) => [d, cods[i] === "T" ? T : { codigo: cods[i] }] as [string, DiaPlano]));
const regras = (p: Map<string, DiaPlano>) => avaliar("1:1", "Pessoa", p, new Set<string>(), { casa: "Cicchetti João Pessoa" }, convencaoDe).map((a) => a.regra);

test("OU não é casa, não é jornada e ninguém escolhe", () => {
  assert.equal(localDoCodigo("OU"), undefined);
  assert.equal(casaDoDia({ codigo: "OU" }), undefined);
  assert.equal(jornada({ codigo: "OU" }), null);
  const ou = CODIGOS.find((c) => c.codigo === "OU")!;
  assert.ok(ou.soMostra && !ou.trabalha && !ou.descanso);
  assert.equal(CODIGOS.filter((c) => c.soMostra).length, 1);
  assert.equal(siglaDoLocal("outra casa"), "OU");
});

test("semana com dia em outra casa não acusa folga nem horas: falta saber o que houve lá", () => {
  const semana = DIAS(4, 7); // segunda a domingo
  assert.ok(regras(plano(semana, ["T", "T", "T", "T", "T", "T", "F"])).includes("folga-semana"));
  assert.deepEqual(regras(plano(semana, ["T", "T", "T", "T", "T", "T", "OU"])), []);
});

test("7 dias seguidos: o dia em outra casa interrompe a contagem", () => {
  assert.ok(regras(plano(DIAS(5, 7), ["T", "T", "T", "T", "T", "T", "T"])).includes("seguidos"));
  assert.ok(!regras(plano(DIAS(5, 8), ["T", "T", "T", "OU", "T", "T", "T", "T"])).includes("seguidos"));
});
