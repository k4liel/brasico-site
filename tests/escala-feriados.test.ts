// Feriados pela cidade de cada casa na escala (lib/escala/feriados.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { feriadosDaPessoa, juntarPorLocal, montarFeriados, tituloDoDia, type FeriadosPorLocal } from "../lib/escala/feriados.ts";
import { convencaoDe } from "../lib/escala/convencoes.ts";
import { avaliar, casaDoDia, type DiaPlano } from "../lib/escala/regras.ts";

const PIPA = "Cicchetti Pipa", NATAL = "Cicchetti Ponta Negra", JP = "Cicchetti João Pessoa", LUA = "Filha da Lua";
const ano = { dia: "2027-01-01", nome: "Confraternização Universal", esfera: "federal" };
const reis = { dia: "2027-01-06", nome: "Santos Reis", esfera: "municipal" };
const emancipacao = { dia: "2027-04-04", nome: "Emancipação Política de Tibau do Sul", esfera: "municipal" };
const joao = { dia: "2027-06-24", nome: "São João", esfera: "municipal" };
const porLocal: FeriadosPorLocal = { [PIPA]: [ano, emancipacao], [LUA]: [ano, emancipacao], [NATAL]: [ano, reis], [JP]: [ano, joao] };
const lista = [ano, emancipacao];
const cal = montarFeriados(lista, porLocal);
const plano = (dias: Record<string, DiaPlano>) => new Map(Object.entries(dias));
const T: DiaPlano = { codigo: "T", entrada: "08:00", saida: "16:20", intervalo: "12:00-13:00" };

test("cada casa com os feriados da cidade dela", () => {
  assert.deepEqual([...cal.doLocal(PIPA).keys()], ["2027-01-01", "2027-04-04"]);
  assert.deepEqual([...cal.doLocal(NATAL).keys()], ["2027-01-01", "2027-01-06"]);
  assert.deepEqual([...cal.doLocal(JP).keys()], ["2027-01-01", "2027-06-24"]);
  assert.equal(cal.doLocal(NATAL).get("2027-01-06"), "Santos Reis");
});

test("pessoa emprestada: vale a cidade onde trabalha no dia", () => {
  const daPipa = (p: Map<string, DiaPlano>) => feriadosDaPessoa(cal, PIPA, p, casaDoDia);
  // Em Pipa, 24/06 é dia comum; com JP, é São João
  assert.equal(daPipa(plano({ "2027-06-24": T })).has("2027-06-24"), false);
  assert.equal(daPipa(plano({ "2027-06-24": { ...T, codigo: "JP" } })).get("2027-06-24"), "São João");
  // Folga marcada pela casa de destino continua sendo dia de lá
  assert.equal(daPipa(plano({ "2027-06-24": { codigo: "F", emprestado_para: JP } })).get("2027-06-24"), "São João");
  // Em João Pessoa no feriado de Pipa: dia comum, e os outros feriados da casa dela ficam
  const m = daPipa(plano({ "2027-04-04": { ...T, codigo: "JP" } }));
  assert.deepEqual([...m.keys()], ["2027-01-01"]);
  // A lista da casa não muda
  assert.equal(cal.doLocal(PIPA).has("2027-04-04"), true);
});

test("sem empréstimo, ou emprestada na mesma cidade, usa a própria lista da casa", () => {
  assert.equal(feriadosDaPessoa(cal, PIPA, plano({ "2027-04-04": T }), casaDoDia), cal.doLocal(PIPA));
  assert.equal(feriadosDaPessoa(cal, PIPA, plano({ "2027-04-04": { ...T, codigo: "FL" } }), casaDoDia), cal.doLocal(PIPA));
});

test("aviso de feriado trabalhado segue a cidade do dia", () => {
  const avisa = (casa: string, p: Map<string, DiaPlano>) => avaliar("1:1", "Ana", p, feriadosDaPessoa(cal, casa, p, casaDoDia), { casa }, convencaoDe).some((a) => a.regra === "feriado");
  assert.equal(avisa(PIPA, plano({ "2027-04-04": T })), true);
  assert.equal(avisa(JP, plano({ "2027-04-04": T })), false);
  assert.equal(avisa(PIPA, plano({ "2027-06-24": T })), false);
  assert.equal(avisa(PIPA, plano({ "2027-06-24": { ...T, codigo: "JP" } })), true);
});

test("banco antigo, sem a chave nova: a lista única em todas as casas", () => {
  const antigo = montarFeriados([{ dia: "2027-04-04" }]);
  for (const l of [PIPA, NATAL, JP]) assert.equal(antigo.doLocal(l).get("2027-04-04"), "Feriado");
  assert.equal(feriadosDaPessoa(antigo, PIPA, plano({ "2027-04-04": { ...T, codigo: "JP" } }), casaDoDia).has("2027-04-04"), true);
  assert.equal(tituloDoDia(antigo, [PIPA, JP], "2027-04-04"), "Feriado");
  // Casa que não veio na chave também fica com a lista única
  assert.equal(cal.doLocal("Filho do Vento").has("2027-04-04"), true);
});

test("nome do feriado de uma compensa: na casa da pessoa, depois em qualquer casa", () => {
  assert.equal(cal.nome("2027-04-04", PIPA), "Emancipação Política de Tibau do Sul");
  assert.equal(cal.nome("2027-06-24", PIPA), "São João");
  assert.equal(cal.nome("2027-06-25", PIPA), undefined);
  const mesmoDia = montarFeriados([], { [PIPA]: [{ dia: "2027-08-05", nome: "De Pipa" }], [JP]: [{ dia: "2027-08-05", nome: "De João Pessoa" }] });
  assert.equal(mesmoDia.nome("2027-08-05", JP), "De João Pessoa");
  assert.equal(cal.ehNome("São João"), true);
  assert.equal(cal.ehNome("Domingo trabalhado"), false);
});

test("junção de trechos: fora fica o que havia, dentro vale o novo", () => {
  const velho: FeriadosPorLocal = { [PIPA]: [ano, emancipacao], [NATAL]: [ano, reis] };
  const novo: FeriadosPorLocal = { [PIPA]: [emancipacao], [NATAL]: [], [JP]: [joao] };
  const j = juntarPorLocal(velho, novo, "2027-01-05", "2027-06-30")!;
  assert.deepEqual(j[PIPA], [ano, emancipacao]);
  assert.deepEqual(j[NATAL], [ano]);
  assert.deepEqual(j[JP], [joao]);
  // Uma das leituras sem a chave: volta à lista única
  assert.equal(juntarPorLocal(undefined, novo, "2027-01-05", "2027-06-30"), undefined);
  assert.equal(juntarPorLocal(velho, undefined, "2027-01-05", "2027-06-30"), undefined);
});

test("título do cabeçalho: uma casa, várias e todas", () => {
  assert.equal(tituloDoDia(cal, [NATAL], "2027-01-06"), "Santos Reis");
  assert.equal(tituloDoDia(cal, [PIPA], "2027-01-06"), undefined);
  assert.equal(tituloDoDia(cal, [PIPA, NATAL, JP], "2027-01-06"), "Santos Reis: só Cicchetti Ponta Negra");
  assert.equal(tituloDoDia(cal, [PIPA, LUA, JP], "2027-04-04"), "Emancipação Política de Tibau do Sul: só Cicchetti Pipa e Filha da Lua");
  assert.equal(tituloDoDia(cal, [PIPA, NATAL, JP], "2027-01-01"), "Confraternização Universal");
});
