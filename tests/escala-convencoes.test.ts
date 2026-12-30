// A convenção de cada cidade nos avisos da escala (lib/escala/convencoes.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { convencaoDe, convencoesDe, rotuloConvencao } from "../lib/escala/convencoes.ts";
import { avaliar, prazoDoFeriado, type Codigo, type DiaPlano } from "../lib/escala/regras.ts";

const PIPA = "Cicchetti Pipa", NATAL = "Cicchetti Ponta Negra", JP = "Cicchetti João Pessoa";
const T = (entrada: string, saida: string, intervalo: string | null = null, codigo: Codigo = "T"): DiaPlano => ({ codigo, entrada, saida, intervalo });
const dia8 = T("08:00", "16:20", "12:00-13:00");
const F: DiaPlano = { codigo: "F" }, FC: DiaPlano = { codigo: "FC" }, FE: DiaPlano = { codigo: "FE" };
const somar = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const ver = (casa: string, dias: Record<string, DiaPlano>, feriados: string[] = [], cargo = "") =>
  avaliar("1:1", "Ana", new Map(Object.entries(dias)), new Set(feriados), { casa, cargo }, convencaoDe);
const so = (casa: string, regra: string, dias: Record<string, DiaPlano>, feriados: string[] = [], cargo = "") => ver(casa, dias, feriados, cargo).filter((a) => a.regra === regra);
const niveis = (regra: string, dias: Record<string, DiaPlano>, feriados: string[] = [], cargo = "") =>
  [PIPA, NATAL, JP].map((c) => so(c, regra, dias, feriados, cargo).map((a) => a.nivel).join() || "-");

test("intervalo: 30 min só em Pipa; em Natal e João Pessoa, 1 h", () => {
  const com = (iv: string | null, sai = "16:20") => niveis("intervalo", { "2026-12-21": T("08:00", sai, iv) });
  assert.deepEqual(com("12:00-12:20"), ["erro", "erro", "erro"]);
  assert.deepEqual(com("12:00-12:30"), ["-", "erro", "erro"]);
  assert.deepEqual(com("12:00-12:45"), ["-", "erro", "erro"]);
  assert.deepEqual(com("12:00-13:00"), ["-", "-", "-"]);
  assert.deepEqual(com("12:00-14:00"), ["-", "-", "-"]);
  assert.deepEqual(com("12:00-15:00", "18:20"), ["aviso", "aviso", "aviso"]);
  assert.deepEqual(com("12:00-16:30", "20:20"), ["aviso", "erro", "erro"]);
  assert.deepEqual(com(null), ["aviso", "aviso", "aviso"]);
  assert.match(so(NATAL, "intervalo", { "2026-12-21": T("08:00", "18:20", "12:00-15:00") })[0].texto, /5% do piso/);
  assert.doesNotMatch(so(JP, "intervalo", { "2026-12-21": T("08:00", "18:20", "12:00-15:00") })[0].texto, /piso/);
});

test("12x36: em Natal só porteiro ou vigia; nas outras, informação", () => {
  const p = { "2026-12-21": F, "2026-12-22": T("07:00", "19:00", "12:00-13:00"), "2026-12-23": F };
  assert.deepEqual(niveis("12x36", p, [], "Cozinheiro"), ["info", "erro", "info"]);
  assert.deepEqual(niveis("12x36", p, [], "Porteiro"), ["info", "info", "info"]);
  assert.deepEqual(niveis("12x36", p, [], "Vigia (Porta)"), ["info", "info", "info"]);
  // Sem folga dos dois lados não é 12x36: mais de 10 h nas três
  assert.deepEqual(niveis("jornada", { ...p, "2026-12-23": dia8 }), ["erro", "erro", "erro"]);
});

test("feriado: prazo da folga de cada cidade", () => {
  const f = (casa: string) => prazoDoFeriado("2026-12-25", convencaoDe(casa).feriado);
  assert.deepEqual(f(PIPA), { de: "2026-11-25", ate: "2027-02-23" });
  assert.deepEqual(f(JP), { de: "2026-12-01", ate: "2026-12-31" });
  assert.equal(prazoDoFeriado("2028-02-10", convencaoDe(JP).feriado).ate, "2028-02-29");
  const n = (folga: string) => niveis("feriado", { "2026-12-25": dia8, [folga]: FC }, ["2026-12-25"]);
  assert.deepEqual(n("2026-12-30"), ["-", "-", "-"]);
  assert.deepEqual(n("2026-12-10"), ["-", "-", "-"]);
  assert.deepEqual(n("2027-01-05"), ["-", "-", "aviso"]);
  assert.deepEqual(n("2026-11-28"), ["-", "-", "aviso"]);
  assert.deepEqual(n("2027-02-24"), ["aviso", "aviso", "aviso"]);
  assert.match(so(JP, "feriado", { "2026-12-25": dia8 }, ["2026-12-25"])[0].texto, /até 31\/12/);
});

test("feriado em plantão 12x36: já incluído em Natal e João Pessoa; Pipa como hoje", () => {
  const p = { "2026-12-24": F, "2026-12-25": T("07:00", "19:00", "12:00-13:00"), "2026-12-26": F };
  assert.deepEqual(niveis("feriado", p, ["2026-12-25"], "Vigia"), ["aviso", "-", "-"]);
});

test("pessoa emprestada: o feriado segue a cidade do dia, o resto a casa dela", () => {
  const d = { "2026-12-25": T("08:00", "16:20", "12:00-12:30", "JP"), "2027-01-05": FC };
  assert.match(so(PIPA, "feriado", d, ["2026-12-25"])[0].lei, /João Pessoa 26ª/);
  assert.deepEqual(so(PIPA, "intervalo", d), []);
});

test("domingos: 3 seguidos e o mês inteiro", () => {
  const doms = ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24", "2027-01-31"];
  const p = (trab: number) => Object.fromEntries(doms.map((d, i) => [d, i < trab ? dia8 : F]));
  assert.deepEqual(niveis("domingo", p(2)), ["aviso", "aviso", "aviso"]);
  assert.deepEqual(niveis("domingo", p(3)), ["aviso,erro", "aviso,erro", "aviso,aviso"]);
  assert.deepEqual(niveis("domingo-mes", p(4)), ["-", "-", "-"]);
  assert.deepEqual(niveis("domingo-mes", p(5)), ["-", "-", "erro"]);
  // Mês só em parte na escala: ainda não dá para dizer
  assert.deepEqual(niveis("domingo-mes", { "2027-01-03": dia8, "2027-01-10": dia8 }), ["-", "-", "-"]);
});

test("hora extra: 60% em Pipa e em Natal (aditivo de 17/12/2026), 50% em João Pessoa", () => {
  const semana = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [somar("2026-12-21", i), i < 5 ? T("08:00", "18:00", "12:00-13:00") : F]));
  const pct = [PIPA, NATAL, JP].map((c) => so(c, "horas-semana", semana)[0].texto.match(/\d+%/)![0]);
  assert.deepEqual(pct, ["60%", "60%", "50%"]);
});

test("iguais nas três: 11 h, 7 dias seguidos, 2 folgas na semana, férias", () => {
  const sete = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [somar("2026-12-21", i), dia8]));
  assert.deepEqual(niveis("seguidos", sete), ["erro", "erro", "erro"]);
  assert.deepEqual(niveis("folga-semana", { ...sete, "2026-12-27": F }), ["erro", "erro", "erro"]);
  assert.deepEqual(niveis("interjornada", { "2026-12-21": T("16:00", "00:20", "19:00-20:00"), "2026-12-22": dia8 }), ["erro", "erro", "erro"]);
  assert.deepEqual(niveis("ferias", { ...Object.fromEntries(["21", "22", "23", "24"].map((d) => [`2026-12-${d}`, FE])), "2026-12-25": dia8 }), ["aviso", "aviso", "aviso"]);
  assert.deepEqual(niveis("ferias-inicio", { "2026-12-24": FE }, ["2026-12-25"]), ["erro", "erro", "erro"]);
});

test("nenhuma cláusula de Pipa aparece em Natal e João Pessoa", () => {
  const p: Record<string, DiaPlano> = {};
  for (let i = 0; i < 35; i++) p[somar("2026-12-28", i)] = i % 9 === 8 ? F : i % 4 === 0 ? T("06:00", "20:00", "12:00-12:20") : i % 4 === 1 ? T("08:00", "20:00", "12:00-15:00") : T("08:00", "18:00", null);
  for (const casa of [NATAL, JP]) {
    const leis = ver(casa, p, ["2027-01-01"]).map((a) => a.lei);
    assert.ok(leis.length > 10);
    for (const l of leis) assert.doesNotMatch(l, /CCT \d|RN000194|RN000207/);
  }
});

test("rodapé: só as convenções das casas na tela, e a vencida avisa", () => {
  assert.equal(convencoesDe([PIPA, "Filha da Lua", "Sempre Vivo"]).length, 1);
  assert.deepEqual(convencoesDe([PIPA, NATAL, JP]).map((c) => c.cidade), ["Pipa", "Natal", "João Pessoa"]);
  assert.equal(rotuloConvencao(convencaoDe(PIPA), "2026-12-31"), "Pipa (RN000194/2026 e aditivo RN000207/2026)");
  assert.match(rotuloConvencao(convencaoDe(PIPA), "2027-01-01"), /vencida em 31\/12\/2026/);
});

test("Natal: mais de 8h24 no dia é atenção desde 16/12/2026; nas outras, só acima de 10 h", () => {
  const nove = T("08:00", "18:00", "12:00-13:00");
  assert.deepEqual(niveis("jornada", { "2026-12-22": nove }), ["-", "aviso", "-"]);
  assert.deepEqual(niveis("jornada", { "2026-12-15": nove }), ["-", "-", "-"]);
  assert.deepEqual(niveis("jornada", { "2026-12-22": T("08:00", "17:24", "12:00-13:00") }), ["-", "-", "-"]);
});
