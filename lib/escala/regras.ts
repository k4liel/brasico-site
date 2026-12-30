// Motor de regras da escala planejada: confere a escala de cada pessoa com a lei e avisa o que sai do padrão.
// Regras do capítulo 16 do projeto RH Inteligente ("as regras que toda escala precisa respeitar") e da
// convenção de Pipa RN000194/2026 com o aditivo RN000207/2026 (projeto Leis, capítulo 03):
//   jornada até 10 h por dia · 11 h entre jornadas · intervalo de 30 min a 2 h acima de 6 h (15 min de 4 a 6 h)
//   · nunca 7 dias seguidos · horas e folgas da semana (44 h e 1 folga; 42 h e 2 folgas a partir de
//   16/12/2026; 40 h a partir de 16/12/2027 — EC 141/2026) · domingo de folga a cada 3 semanas (mulheres,
//   a cada 2) e domingo trabalhado sem folga na semana pago em dobro · feriado trabalhado com folga em até
//   60 dias depois (ou 30 antes) · férias sem período menor que 5 dias e sem começar nos 2 dias antes de
//   feriado ou folga · 12x36 só com acordo escrito.
// Os números acima são os de Pipa; Natal e João Pessoa têm os seus (lib/escala/convencoes.ts, 30/12/2026).
// Tudo é calculado na tela, na hora em que a escala é montada; nada é gravado.

import type { Convencao } from "./convencoes";

export type Codigo = "" | "T" | "F" | "DM" | "FC" | "FE" | "AT" | "BH" | "LIC" | "FA" | "VN" | "HO" | "CC" | "FL" | "SV" | "FX" | "JP" | "TR" | "LP" | "OU";
// posto: onde a pessoa fica no dia, nos grupos que revezam (ex.: Cozinha ou Produção na Cozinha do Sempre Vivo)
// emprestimo: só na tela, na linha de quem vem de outra casa (29/11/2026): "aqui" = dia que a pessoa trabalha nesta
// casa (a casa de destino põe o horário); "fora" = dia na escala da casa de origem (só se vê, não se muda)
// emprestado_para (01/12/2026; supabase/escala_emprestimo_completo.sql): o dia é da escala dessa casa — com o código
// dela (FL, SV, CC) ou com o que a casa de destino marcou (folga, falta, FC…)
export type DiaPlano = { codigo: Codigo; entrada?: string | null; saida?: string | null; intervalo?: string | null; obs?: string; posto?: string | null;
  emprestado_para?: string | null;
  emprestimo?: { tipo: "aqui" | "fora"; sigla: string; casa: string } };

// Trabalha em outra casa (29/11/2026): o código diz o local de destino (escala_grupos.local), onde a pessoa aparece
// nesses dias para o líder de lá pôr o horário (supabase/escala_emprestimo.sql, escala_local_do_codigo)
export const OUTRA_CASA: Record<string, string> = { CC: "Cicchetti Pipa", FL: "Filha da Lua", SV: "Sempre Vivo", JP: "Cicchetti João Pessoa" };
export const localDoCodigo = (c?: string | null) => (c ? OUTRA_CASA[c] : undefined);
// Em qual casa o dia está: a do código (FL…) ou a que a casa de destino marcou (folga dada lá continua lá)
export const casaDoDia = (d?: Pick<DiaPlano, "codigo" | "emprestado_para"> | null) => (d?.codigo ? localDoCodigo(d.codigo) ?? (d.emprestado_para || undefined) : undefined);
// Sigla curta de um local (para marcar de onde a pessoa veio); na franquia o banco só diz "outra casa" (supabase/unidade_escala.sql)
export const siglaDoLocal = (local: string) => local === "outra casa" ? "OU" :
  Object.entries(OUTRA_CASA).find(([, l]) => l === local)?.[0] ?? local.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
// Em que setor da casa de destino a pessoa emprestada aparece (29/11/2026, pedido do dono: "a Alice do bar tem que
// aparecer no bar do Cicchetti"): o de mesmo nome; senão o que tem uma palavra em comum ("Bar" ↔ "Salão/Bar"); no
// empate (Salão/Bar → Salão ou Bar), o que o cargo diz (Bartender → Bar); sem nada em comum, "Vindos de outras casas"
export const VINDOS = "Vindos de outras casas";
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palavras = (s: string) => semAcento(s).split(/[^a-z0-9]+/).filter((p) => p.length > 2);
export function setorNoDestino(origem: string, cargo: string, destino: string[]): string {
  if (!origem) return VINDOS;
  const igual = destino.find((s) => semAcento(s) === semAcento(origem));
  if (igual) return igual;
  const minhas = palavras(origem);
  const candidatos = destino.filter((s) => s !== "Afastados" && palavras(s).some((p) => minhas.includes(p)));
  if (candidatos.length <= 1) return candidatos[0] ?? VINDOS;
  const c = semAcento(cargo);
  // Sem pista no cargo: a primeira palavra do setor de origem ("Salão/Bar" → Salão)
  return candidatos.find((s) => palavras(s).some((p) => c.includes(p)))
    ?? minhas.map((p) => candidatos.find((s) => palavras(s).includes(p))).find(Boolean) ?? candidatos[0];
}
// Dia em outra casa que já tem horário: conta como jornada (horas e regras)
const comHorario = (d: DiaPlano) => d.codigo === "T" || (!!localDoCodigo(d.codigo) && !!d.entrada && !!d.saida);
export type Nivel = "erro" | "aviso" | "info";

// Split (14/11/2026, pedido do dono; só no Cicchetti Centro): duas jornadas no mesmo dia, guardadas como um dia de
// trabalho (T) com um descanso longo — entra na 1ª, sai da 2ª, e o descanso é o tempo entre as duas. Assim as horas
// e as regras continuam contando certo. Padrão: 11:00–15:00 e 17:45–23:20.
export const SPLIT_PADRAO = { e1: "11:00", s1: "15:00", e2: "17:45", s2: "23:20" };
export type Split = typeof SPLIT_PADRAO;
const minDe = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
// Descanso de mais de 2 h = split
export function partesSplit(d: Pick<DiaPlano, "codigo" | "entrada" | "saida" | "intervalo"> | undefined | null): Split | null {
  if (!d || d.codigo !== "T" || !d.entrada || !d.saida) return null;
  const m = d.intervalo?.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (!m) return null;
  const dur = (minDe(m[2]) - minDe(m[1]) + 1440) % 1440;
  return dur > 120 ? { e1: d.entrada, s1: m[1], e2: m[2], s2: d.saida } : null;
}
export const rotuloSplit = (s: Split) => `${s.e1}–${s.s1} · ${s.e2}–${s.s2}`;
export type Aviso = { chave: string; nome: string; nivel: Nivel; titulo: string; texto: string; lei: string; dias: string[]; regra: string };

// trabalha: dia de trabalho fora do lugar de sempre, sem horário (viagem, home office, outra casa); conta como dia trabalhado nas regras
// flexivel: trabalha no lugar de sempre, mas sem horário certo (fica na aba "Trabalha" da janelinha)
export const CODIGOS: { codigo: Exclude<Codigo, "" | "T">; nome: string; curto: string; descanso: boolean; trabalha?: boolean; flexivel?: boolean; soMostra?: boolean }[] = [
  { codigo: "F", nome: "Folga", curto: "F", descanso: true },
  // O domingo de folga do mês (diferente da folga normal; só em domingo)
  { codigo: "DM", nome: "Domingo do mês", curto: "DM", descanso: true },
  { codigo: "FC", nome: "Folga compensada (feriado)", curto: "FC", descanso: true },
  { codigo: "BH", nome: "Folga do banco de horas", curto: "BH", descanso: true },
  { codigo: "FE", nome: "Férias", curto: "FE", descanso: false },
  { codigo: "AT", nome: "Atestado", curto: "AT", descanso: false },
  { codigo: "LIC", nome: "Licença", curto: "LI", descanso: false },
  // 11/11/2026, pedido do dono
  { codigo: "FA", nome: "Falta", curto: "FA", descanso: false },
  { codigo: "VN", nome: "Viagem de negócios", curto: "VN", descanso: false, trabalha: true },
  { codigo: "HO", nome: "Home office", curto: "HO", descanso: false, trabalha: true },
  { codigo: "CC", nome: "Cicchetti Centro", curto: "CC", descanso: false, trabalha: true },
  { codigo: "FL", nome: "Filha da Lua", curto: "FL", descanso: false, trabalha: true },
  // Trabalha no Sempre Vivo (14/11/2026, pedido do dono)
  { codigo: "SV", nome: "Sempre Vivo", curto: "SV", descanso: false, trabalha: true },
  // Trabalha no Cicchetti João Pessoa (12/12/2026, pedido do dono; supabase/escala_codigo_jp.sql)
  { codigo: "JP", nome: "Cicchetti João Pessoa", curto: "JP", descanso: false, trabalha: true },
  // Trabalha no Let's Pipa, o evento (27/12/2026, pedido do dono; supabase/escala_codigo_lp.sql); não é uma casa
  { codigo: "LP", nome: "Let's Pipa", curto: "LP", descanso: false, trabalha: true },
  // Flexível: trabalha, mas sem horário certo (23/11/2026, pedido do dono)
  { codigo: "FX", nome: "Flexível", curto: "FX", descanso: false, trabalha: true, flexivel: true },
  // Treinamento: trabalha, sem horário (12/12/2026, pedido do dono; na tela só em João Pessoa)
  { codigo: "TR", nome: "Treinamento", curto: "TR", descanso: false, trabalha: true, flexivel: true },
  // Só na área da unidade (21/12/2026; supabase/unidade_escala.sql): o dia é de outra casa e a franquia não vê o que ela faz lá.
  // Nunca é gravado nem escolhido, e não conta como trabalho nem como folga
  { codigo: "OU", nome: "Em outra casa", curto: "OU", descanso: false, soMostra: true },
];

const TRABALHA_FORA = new Set<string>(CODIGOS.filter((c) => c.trabalha).map((c) => c.codigo));

const DIA = 86400000;
const somar = (d: string, n: number) => new Date(Date.parse(d) + n * DIA).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const minutos = (hm?: string | null) => {
  const m = hm?.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const horasTxt = (min: number) => `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, "0")}`;
const relogio = (min: number) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// Entrada e saída em minutos desde o começo do dia (saída depois da meia-noite passa de 1440), intervalo e jornada
export function jornada(d: DiaPlano | undefined) {
  if (!d || !comHorario(d)) return null;
  const a = minutos(d.entrada), b0 = minutos(d.saida);
  if (a == null || b0 == null) return null;
  const b = b0 <= a ? b0 + 1440 : b0;
  let intervalo: number | null = null;
  const iv = d.intervalo?.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (iv) {
    const i1 = minutos(iv[1])!, i2 = minutos(iv[2])!;
    intervalo = i2 >= i1 ? i2 - i1 : i2 + 1440 - i1;
  }
  const bruto = b - a;
  // Sem intervalo informado: acima de 6 h conta 1 h (o que a CLT pede), para a soma da semana
  const liquido = bruto - (intervalo ?? (bruto > 360 ? 60 : bruto > 240 ? 15 : 0));
  return { inicio: a, fim: b, bruto, intervalo, liquido };
}

// Limites da semana pela data da segunda-feira (EC 141/2026, art. 6º)
export function limitesDaSemana(segunda: string) {
  if (segunda >= "2027-12-13") return { horas: 40 * 60, folgas: 2, base: "EC 141/2026, art. 6º, II (40 h e 2 folgas desde 16/12/2027)" };
  if (segunda >= "2026-12-14") return { horas: 42 * 60, folgas: 2, base: "EC 141/2026, art. 6º, I (42 h e 2 folgas desde 16/12/2026)" };
  return { horas: 44 * 60, folgas: 1, base: "CF, art. 7º, XIII e XV" };
}

const segundaDe = (d: string) => somar(d, -((dow(d) + 6) % 7));

// Os dias em que a folga compensada de um feriado vale, pela convenção da cidade onde a pessoa trabalhou nele
export function prazoDoFeriado(d: string, f: Convencao["feriado"]) {
  if (!f.noMes) return { de: somar(d, -f.antes), ate: somar(d, f.depois) };
  const [a, m] = d.split("-").map(Number);
  return { de: `${d.slice(0, 8)}01`, ate: new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) };
}

// Confere a escala de uma pessoa nos dias carregados e devolve os avisos (feriados: os dela, lib/escala/feriados.ts).
// Vale a convenção da casa dela (quem.casa); só o feriado segue a cidade onde ela trabalhou no dia
export function avaliar(chave: string, nome: string, plano: Map<string, DiaPlano>, feriados: { has: (dia: string) => boolean },
  quem: { casa: string; cargo?: string }, convencaoDe: (local: string) => Convencao): Aviso[] {
  const cct = convencaoDe(quem.casa);
  const portaria = /porteir|vigi/i.test(quem.cargo ?? "");
  const avisos: Aviso[] = [];
  const add = (nivel: Nivel, regra: string, titulo: string, texto: string, lei: string, dias: string[]) =>
    avisos.push({ chave, nome, nivel, regra, titulo, texto, lei, dias });
  const dias = [...plano.keys()].filter((d) => plano.get(d)!.codigo !== "").sort();
  if (!dias.length) return avisos;
  const trab = (d: string) => { const c = plano.get(d)?.codigo; return c === "T" || TRABALHA_FORA.has(c ?? ""); };
  // Dia em outra casa que a franquia não vê (OU): não se sabe se trabalhou ou folgou, então a semana fica sem conferir
  const temPlano = (d: string) => !["", "OU"].includes(plano.get(d)?.codigo ?? "");

  for (const d of dias) {
    const j = jornada(plano.get(d));
    if (!j) continue;
    // Jornada do dia (12x36: plantão de até 12 h com o dia antes e o depois livres)
    const livre = (x: string) => ["F", "DM", "FC", "BH"].includes(plano.get(x)?.codigo ?? "");
    const plantao = j.liquido > 600 && j.liquido <= 720 && livre(somar(d, -1)) && livre(somar(d, 1));
    if (plantao) add(cct.doze36.soPortaria && !portaria ? "erro" : "info", "12x36", "Plantão 12x36", `${br(d)}: ${horasTxt(j.liquido)} de trabalho com folga antes e depois. ${cct.doze36.texto}`, cct.doze36.lei, [d]);
    else if (j.liquido > 600) add("erro", "jornada", "Mais de 10 h no dia", `${br(d)}: ${horasTxt(j.liquido)} de trabalho. O máximo é 8 h mais 2 extras.`, cct.jornada, [d]);
    else if (cct.dia && d >= cct.dia.de && j.liquido > cct.dia.max) add("aviso", "jornada", `Mais de ${horasTxt(cct.dia.max)} no dia`, `${br(d)}: ${horasTxt(j.liquido)} de trabalho. A convenção de ${cct.cidade} limita o dia a ${horasTxt(cct.dia.max)}.`, cct.dia.lei, [d]);
    // Intervalo
    const iv = cct.intervalo;
    if (j.bruto > 360) {
      if (j.intervalo == null) add("aviso", "intervalo", "Sem intervalo", `${br(d)}: jornada de ${horasTxt(j.bruto)} sem intervalo marcado. Acima de 6 h, o intervalo é de ${iv.faixa}.`, iv.lei, [d]);
      else if (j.intervalo < iv.min) add("erro", "intervalo", "Intervalo curto", `${br(d)}: intervalo de ${j.intervalo} min. Acima de 6 h de jornada, o mínimo é ${iv.minimo}.`, iv.lei, [d]);
      else if (iv.max && j.intervalo > iv.max) add("erro", "intervalo", "Intervalo longo demais", `${br(d)}: intervalo de ${horasTxt(j.intervalo)}. O máximo é ${iv.max / 60} h.`, iv.leiLongo, [d]);
      else if (j.intervalo > 120) add("aviso", "intervalo", "Intervalo longo", `${br(d)}: intervalo de ${horasTxt(j.intervalo)}. ${iv.longo}`, iv.leiLongo, [d]);
    } else if (j.bruto > 240 && (j.intervalo ?? 0) < 15) {
      add("aviso", "intervalo", "Intervalo de 15 min", `${br(d)}: jornada de ${horasTxt(j.bruto)} pede 15 min de intervalo.`, `CLT, art. 71, § 1º${iv.lei.replace("CLT, art. 71", "")}`, [d]);
    }
    // 11 h entre jornadas
    const prox = jornada(plano.get(somar(d, 1)));
    if (prox) {
      const descanso = 1440 + prox.inicio - j.fim;
      if (descanso < 660) add("erro", "interjornada", "Menos de 11 h de descanso", `Sai ${br(d)} às ${relogio(j.fim)} e volta ${br(somar(d, 1))} às ${plano.get(somar(d, 1))!.entrada}: só ${horasTxt(Math.max(0, descanso))} de descanso. O mínimo é 11 h.`, "CLT, art. 66", [d, somar(d, 1)]);
    }
    // Feriado trabalhado: folga compensada no prazo da cidade onde trabalhou
    const fer = convencaoDe(casaDoDia(plano.get(d)) ?? quem.casa).feriado;
    if (feriados.has(d) && !(plantao && fer.plantaoJaInclui)) {
      const { de, ate } = prazoDoFeriado(d, fer);
      const compensa = dias.some((x) => x >= de && x <= ate && plano.get(x)?.codigo === "FC");
      if (!compensa) add("aviso", "feriado", "Feriado trabalhado", `${br(d)} é feriado e está na escala. ${fer.folga}${fer.noMes ? ` (até ${br(ate)})` : ""}, ou ele é pago em dobro.`, fer.lei, [d]);
    }
  }

  // Nunca 7 dias seguidos
  let seguidos: string[] = [];
  for (let d = dias[0]; d <= dias[dias.length - 1]; d = somar(d, 1)) {
    if (trab(d)) {
      seguidos.push(d);
      if (seguidos.length === 7) add("erro", "seguidos", "7 dias seguidos", `De ${br(seguidos[0])} a ${br(d)} sem folga. A folga tem de vir até o 7º dia, senão o dia é pago em dobro.`, "OJ 410 da SDI-1 do TST; CLT, art. 67", [...seguidos]);
    } else seguidos = [];
  }

  // Semanas completas (segunda a domingo): horas e folgas
  const semanas = [...new Set(dias.map(segundaDe))];
  for (const seg of semanas) {
    const ds = Array.from({ length: 7 }, (_, i) => somar(seg, i));
    if (!ds.every(temPlano)) continue;
    const lim = limitesDaSemana(seg);
    const horas = ds.reduce((t, d) => t + (jornada(plano.get(d))?.liquido ?? 0), 0);
    const folgas = ds.filter((d) => !trab(d)).length;
    if (folgas < lim.folgas) add("erro", "folga-semana", folgas ? "Falta folga na semana" : "Semana sem folga", `Semana de ${br(seg)}: ${folgas} folga${folgas === 1 ? "" : "s"}. O mínimo é ${lim.folgas}.`, `CLT, art. 67; ${lim.base}`, ds.filter(trab));
    if (horas > lim.horas) add("aviso", "horas-semana", "Horas da semana", `Semana de ${br(seg)}: ${horasTxt(horas)} planejadas, acima de ${horasTxt(lim.horas)}. O que passar vira hora extra (${cct.semana.extra}) ou banco de horas.`, `${lim.base}; ${cct.semana.lei}`, ds.filter(trab));
    // Domingo trabalhado sem outra folga na mesma semana: pago em dobro
    const dom = ds[6];
    if (trab(dom) && folgas === 0) add("aviso", "domingo-dobro", "Domingo em dobro", `Domingo ${br(dom)} trabalhado sem folga na semana: é pago em dobro.`, cct.domingo.dobro, [dom]);
  }

  // Domingos de folga: homens, 1 a cada 3 semanas; mulheres, 1 a cada 2 (o RHiD não diz o sexo: avisa os dois)
  const domingos = dias.filter((d) => dow(d) === 0).sort();
  let corrida: string[] = [];
  for (const d of domingos) {
    if (corrida.length && somar(corrida[corrida.length - 1], 7) !== d) corrida = [];
    if (trab(d)) {
      corrida.push(d);
      const tres = cct.domingo.tres;
      if (corrida.length === 3) add(tres.nivel, "domingo", "3 domingos seguidos", `Domingos ${corrida.map(br).join(", ")} trabalhados. ${tres.texto}`, tres.lei, [...corrida]);
      else if (corrida.length === 2) add("aviso", "domingo", "2 domingos seguidos", `Domingos ${corrida.map(br).join(" e ")} trabalhados. Se for mulher, a folga no domingo é a cada 2 semanas.`, cct.domingo.dois, [...corrida]);
    } else corrida = [];
  }
  // Um domingo de folga por mês (João Pessoa): só com todos os domingos do mês na escala; plantão 12x36 fica fora
  if (cct.domingo.umPorMes) for (const mes of new Set(domingos.map((d) => d.slice(0, 7)))) {
    const doMes = Array.from({ length: 31 }, (_, i) => somar(`${mes}-01`, i)).filter((d) => d.startsWith(mes) && dow(d) === 0);
    const de12h = doMes.some((d) => (jornada(plano.get(d))?.liquido ?? 0) > 600);
    if (!de12h && doMes.every(trab)) add("erro", "domingo-mes", "Mês sem domingo de folga", `Todos os domingos de ${mes.slice(5)}/${mes.slice(0, 4)} trabalhados. A convenção pede ao menos 1 domingo de folga por mês.`, cct.domingo.umPorMes, doMes);
  }

  // Férias: nenhum período menor que 5 dias; não começar nos 2 dias antes de feriado ou folga
  for (let i = 0; i < dias.length; i++) {
    const d = dias[i];
    if (plano.get(d)?.codigo !== "FE" || plano.get(somar(d, -1))?.codigo === "FE") continue;
    const bloco = [d];
    while (plano.get(somar(bloco[bloco.length - 1], 1))?.codigo === "FE") bloco.push(somar(bloco[bloco.length - 1], 1));
    const fim = somar(bloco[bloco.length - 1], 1);
    if (bloco.length < 5 && plano.get(fim) !== undefined) add("aviso", "ferias", "Férias curtas", `Férias de ${bloco.length} dia${bloco.length === 1 ? "" : "s"} (${br(d)}). Nenhum período pode ter menos de 5 dias.`, cct.ferias, bloco);
    const perto = [somar(d, 1), somar(d, 2)].find((x) => feriados.has(x) || ["F", "DM", "FC", "BH"].includes(plano.get(x)?.codigo ?? ""));
    if (perto) add("erro", "ferias-inicio", "Início das férias", `Férias começam em ${br(d)}, nos 2 dias antes de ${feriados.has(perto) ? "um feriado" : "uma folga"} (${br(perto)}).`, "CLT, art. 134, § 3º", [d]);
  }
  return avisos;
}

// Mudança na escala com menos de 7 dias: a regra da casa pede aceite registrado da pessoa
export const ANTECEDENCIA = { dias: 7, lei: "CLT, art. 468; regra da casa (RH Inteligente, cap. 16)" };
