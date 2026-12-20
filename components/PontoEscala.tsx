"use client";

// Grade de escala do RH, na largura toda da página: uma linha por pessoa e uma coluna por dia, no mesmo
// visual das escalas dos projetos (:::escala, lib/markdown.ts). Três modos:
//   real      — o horário vem da apuração do RHiD (escala contratual) e a marca diz o que foi batido;
//   planejada — a escala que a casa monta (escala_planejada): pinta-se arrastando sobre os dias, com os
//               avisos de lei em cada dia e no nome (lib/escala/regras.ts);
//   comparar  — a planejada com a marca do que foi batido (faltou, atrasou, trabalhou na folga).
// Duas visões: semana (células grandes) e mês (a de 2 semanas saiu em 09/11/2026, pedido do dono). O cabeçalho dos dias e a coluna dos nomes ficam
// presos ao rolar. Pessoas agrupadas por local (abre e fecha, com quantos trabalham por dia) e por setor.
// Ao passar o mouse (ou tocar), o balão mostra o previsto, o batido e os avisos do dia.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { tipoPorEntrada, type TipoTurno } from "@/lib/markdown";
import { TEXTOS } from "@/lib/idioma";
import { dataBR, hoje, somarDias } from "@/lib/esocial/rh";
import { nivelOcupacao, type Ocupacao } from "./EscalaOcupacao";
import { BalaoOcupacao } from "./EscalaOcupacaoBalao";
import { CODIGOS, localDoCodigo, minutos, partesSplit, type Aviso, type DiaPlano } from "@/lib/escala/regras";
import { tituloDoDia, type DiasFeriado, type Feriados } from "@/lib/escala/feriados";

export type BatidaEscala = { hora: string; tipo?: string; origem?: string; classificacao?: string; justificada?: boolean };
export type DiaEscala = {
  dia: string; horario: string; folga: boolean; feriado: boolean; falta: boolean; justificado: boolean;
  minutos_trabalhados: number; minutos_atraso: number; minutos_abono?: number; alerta?: string; batidas: BatidaEscala[];
};
export type PessoaEscala = {
  chave: string; nome: string; cargo?: string; local: string; setor: string; dias: Map<string, DiaEscala>;
  // Chave da ficha no RH (quando diferente da chave da linha)
  ficha?: string;
  // Situação de hoje (bolinha ao lado do nome)
  hoje?: { texto: string; classe: string };
  // Observação ao lado do nome, fora das células (ex.: "fora do ponto" = contratado sem relógio)
  obs?: string;
  // Nome completo, quando a linha mostra o apelido (aparece ao passar o mouse)
  completo?: string;
  // De qual equipe vem (Ponta Negra, 23/11/2026: "Illusion" ou "Cicchetti"): marca colorida antes do nome, com legenda
  equipe?: string;
};
const classeEquipe = (e: string) => `e-${e.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()}`;
export type ModoEscala = "real" | "planejada" | "comparar";
export type Celula = { chave: string; dia: string };
export type ColunaExtra = { titulo: string; dica: string; valor: (p: PessoaEscala) => ReactNode; detalhe?: (p: PessoaEscala) => Detalhe[] };
// Linha a mais no balão (ex.: de qual feriado é a compensa)
export type Detalhe = { rotulo: string; texto: string };

// vem: sigla da casa de onde a pessoa veio (dia emprestado nesta casa); codigo "fora" = dia na escala da casa de origem
type Turno = { tipo: TipoTurno; linhas: string[]; horario: string; intervalo: string; trabalha: boolean; codigo?: string; vazio?: boolean; posto?: string; split?: boolean; vem?: string };
type Dica = {
  x: number; y: number; acima: boolean; quem: string; dia: string; previsto: string; intervalo: string; turno: string; rotulo: string;
  batidas: BatidaEscala[]; situacao: string; classe: string; alerta: string; futuro: boolean; avisos: Aviso[]; obs: string;
  detalhes: Detalhe[];
};
export type Visao = "semana" | "quinzena" | "mes";
// Onde soltar uma pessoa arrastada: antes ou depois de outra, ou no começo de um grupo (setor/local)
export type Alvo = { chave: string; lado: "antes" | "depois" } | { local: string; setor: string };
const mesmoAlvo = (a: Alvo | null, b: Alvo | null) => JSON.stringify(a) === JSON.stringify(b);
const VISOES: [Visao, string][] = [["semana", "Semana"], ["mes", "Mês"]];
const dois = (n: number) => String(n).padStart(2, "0");
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ORDEM: TipoTurno[] = ["abertura", "manha", "inter", "tarde", "noite", "dia", "partido", "plantao", "folga", "descanso"];
const NIVEL = { erro: 3, aviso: 2, info: 1 } as const;
// Até onde dá para andar: o RHiD guarda 1 ano para trás e a apuração traz a escala de 5 semanas à frente;
// a planejada pode ir até 3 meses à frente
const VOLTA_DIAS = 370;
const FRENTE_REAL = 34;
const FRENTE_PLANO = 92;

// "07:00-12:00\r\n13:00-15:20" → entrada 07:00, saída 15:20, intervalo 12:00–13:00
function lerHorario(d: DiaEscala | undefined): Turno {
  const vazio = { horario: "", intervalo: "", trabalha: false };
  if (!d) return { tipo: "descanso", linhas: ["·"], ...vazio, horario: "Sem leitura" };
  if (d.folga) return { tipo: "folga", linhas: ["F"], ...vazio, horario: "Folga" };
  const faixas = d.horario.split(/\r?\n|\s*\/\s*/).map((f) => f.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)).filter(Boolean) as RegExpMatchArray[];
  // Dia lido sem horário contratual: é a folga da escala (o RHiD só marca `folga` em casos especiais)
  if (!faixas.length) {
    if (d.feriado) return { tipo: "descanso", linhas: ["Fer"], ...vazio, horario: "Feriado" };
    return { tipo: "folga", linhas: ["F"], ...vazio, horario: "Folga" };
  }
  const h = faixas.map((m) => ({ a: Number(m[1]) + Number(m[2]) / 60, b: Number(m[3]) + Number(m[4]) / 60, ta: `${dois(Number(m[1]))}:${m[2]}`, tb: `${dois(Number(m[3]))}:${m[4]}` }));
  const entrada = h[0];
  const saida = h[h.length - 1];
  const intervalo = h.length > 1 ? `${h[0].tb}–${h[1].ta}` : "";
  return {
    tipo: tipoPorEntrada(Math.floor(entrada.a), Math.floor(saida.b)), trabalha: true, intervalo,
    linhas: [entrada.ta, saida.tb], horario: `${entrada.ta}–${saida.tb}`,
  };
}

// Um dia da escala planejada como turno da grade
function lerPlano(pd: DiaPlano | undefined): Turno {
  const vazio = { horario: "", intervalo: "", trabalha: false };
  // Quem vem de outra casa (29/11/2026): nos dias de lá a linha fica apagada; nos daqui, o horário que esta casa põe
  const emp = pd?.emprestimo;
  if (emp?.tipo === "fora") return { tipo: "descanso", linhas: [emp.sigla], ...vazio, horario: `Na escala de ${emp.casa} (só lá se muda)`, codigo: "fora" };
  if (emp?.tipo === "aqui") {
    // Código da casa (FL…): trabalho aqui, com o horário que esta casa pôs. Outro código (folga, falta, FC…): o que esta casa marcou
    const daCasa = !!localDoCodigo(pd!.codigo);
    if (daCasa && (!pd!.entrada || !pd!.saida)) return { tipo: "descanso", linhas: ["+ horário"], ...vazio, horario: `Vem de ${emp.casa} · falta pôr o horário`, codigo: "vem", vem: emp.sigla };
    const t = lerPlano({ ...pd!, codigo: daCasa ? "T" : pd!.codigo, emprestimo: undefined, emprestado_para: null, posto: null });
    return { ...t, vem: emp.sigla, horario: `${t.horario} · vem de ${emp.casa}` };
  }
  if (!pd || !pd.codigo) return { tipo: "descanso", linhas: ["+"], ...vazio, horario: "Sem escala", vazio: true };
  // Dia em outra casa que a casa de destino já pôs o horário: a sigla e o horário
  if (localDoCodigo(pd.codigo) && pd.entrada && pd.saida) {
    const c = CODIGOS.find((x) => x.codigo === pd.codigo);
    return { tipo: "descanso", linhas: [c?.curto ?? pd.codigo, `${pd.entrada}–${pd.saida}`], ...vazio, horario: `${c?.nome ?? pd.codigo} · ${pd.entrada}–${pd.saida} (horário posto lá)`,
      intervalo: pd.intervalo?.replace("-", "–") ?? "", codigo: pd.codigo };
  }
  const sp = partesSplit(pd);
  if (sp) {
    const a = minutos(pd.entrada) ?? 0, b = minutos(pd.saida) ?? 0;
    return {
      tipo: tipoPorEntrada(Math.floor(a / 60), Math.floor(b / 60)), trabalha: true, codigo: "T", split: true,
      intervalo: `${sp.s1}–${sp.e2}`, linhas: [`${sp.e1}–${sp.s1}`, `${sp.e2}–${sp.s2}`],
      horario: `Split · ${sp.e1}–${sp.s1} e ${sp.e2}–${sp.s2}`, posto: pd.posto || undefined,
    };
  }
  if (pd.codigo === "T") {
    const a = minutos(pd.entrada) ?? 0, b = minutos(pd.saida) ?? 0;
    return {
      tipo: tipoPorEntrada(Math.floor(a / 60), Math.floor(b / 60)), trabalha: true, codigo: "T",
      intervalo: pd.intervalo?.replace("-", "–") ?? "", linhas: [pd.entrada ?? "", pd.saida ?? ""],
      horario: `${pd.entrada}–${pd.saida}${pd.posto ? ` · ${pd.posto}` : ""}`, posto: pd.posto || undefined,
    };
  }
  const lado = pd.emprestado_para ? ` · marcado pela escala de ${pd.emprestado_para}` : "";
  if (pd.codigo === "F") return { tipo: "folga", linhas: ["F"], ...vazio, horario: `Folga${lado}`, codigo: "F" };
  const c = CODIGOS.find((x) => x.codigo === pd.codigo);
  return { tipo: "descanso", linhas: [c?.curto ?? pd.codigo], ...vazio, horario: `${c?.nome ?? pd.codigo}${lado}`, codigo: pd.codigo };
}

// Segunda-feira da semana de um dia (YYYY-MM-DD)
function segunda(d: string) {
  const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
  return somarDias(d, -((dow + 6) % 7));
}
const diaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const somarMeses = (d: string, n: number) => {
  const [a, m] = d.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 10);
};
// Os dias que a visão mostra a partir de um dia de referência
export function diasDoPeriodo(visao: Visao, ref: string) {
  if (visao === "mes") {
    const ini = `${ref.slice(0, 7)}-01`;
    const n = new Date(Date.UTC(Number(ref.slice(0, 4)), Number(ref.slice(5, 7)), 0)).getUTCDate();
    return Array.from({ length: n }, (_, i) => somarDias(ini, i));
  }
  const ini = segunda(ref);
  return Array.from({ length: visao === "semana" ? 7 : 14 }, (_, i) => somarDias(ini, i));
}
// Visão Mês: os meses ficam um ao lado do outro numa faixa que rola de lado (pedido do dono, 02/12/2026).
// A faixa começa com o mês anterior, o do dia e o seguinte e emenda mais um quando a rolagem chega perto da borda.
const mesDe = (d: string) => `${d.slice(0, 7)}-01`;
const MESES_NA_FAIXA = 6;
type Faixa = { ini: string; n: number };
const mesesDa = (f: Faixa) => Array.from({ length: f.n }, (_, i) => somarMeses(f.ini, i));
const passo = (visao: Visao, ref: string, n: number) => (visao === "mes" ? somarMeses(ref, n) : somarDias(ref, 7 * n));
function tituloPeriodo(visao: Visao, dias: string[]) {
  const [a, b] = [dias[0], dias[dias.length - 1]];
  if (visao === "mes") return `${MESES[Number(a.slice(5, 7)) - 1]} de ${a.slice(0, 4)}`;
  const d = (x: string) => `${Number(x.slice(8, 10))} de ${MESES_CURTOS[Number(x.slice(5, 7)) - 1]}`;
  return `${d(a)} a ${d(b)}${a.slice(0, 4) !== hoje().slice(0, 4) || b.slice(0, 4) !== a.slice(0, 4) ? ` de ${b.slice(0, 4)}` : ""}`;
}
// Nome que cabe na coluna: "Maria Eduarda Trajano do Nascimento" → "Maria E. T. Nascimento"; se ainda
// for longo, "Maria Nascimento". O nome completo aparece ao passar o mouse.
const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);
export function nomeCurto(nome: string, max = 22) {
  const partes = nome.trim().split(/\s+/).filter((p) => !LIGACOES.has(p.toLowerCase()));
  if (nome.length <= max || partes.length <= 2) return nome;
  const [primeiro, ...resto] = partes;
  const ultimo = resto.pop()!;
  const meio = `${primeiro} ${resto.map((p) => `${p[0].toUpperCase()}.`).join(" ")} ${ultimo}`;
  return meio.length <= max ? meio : `${primeiro} ${ultimo}`;
}
// Ordem da grade: locais em ordem alfabética ("Sem local" por último), setores em ordem alfabética
// ("Sem setor" por último) e, dentro do setor, as pessoas na ordem em que chegam (a ordem escolhida à mão).
// O modo Organizar usa a mesma ordem para saber quem está acima e abaixo de cada pessoa.
const SEM_LOCAL = "Sem local";
const localDe = (p: PessoaEscala) => p.local || SEM_LOCAL;
const locaisDe = (ps: PessoaEscala[]) => [...new Set(ps.map(localDe))].sort((a, b) => (a === SEM_LOCAL ? 1 : b === SEM_LOCAL ? -1 : a.localeCompare(b)));
// Área "Afastados" no fim de cada local (férias, atestado, licença hoje): quem monta a lista põe esse setor
export const AFASTADOS = "Afastados";
const pesoSetor = (s: string) => (s === AFASTADOS ? 2 : s === "" ? 1 : 0);
// Ordem dos setores escolhida à mão (escala_setores_ordem, chave "casa|setor"); sem ela, ordem alfabética
export type OrdemSetores = Map<string, number>;
const setoresDe = (ps: PessoaEscala[], ordem?: OrdemSetores) => {
  const local = ps[0]?.local ?? "";
  const pos = (x: string) => ordem?.get(`${local}|${x}`) ?? 1e6;
  return [...new Set(ps.map((p) => p.setor))].sort((a, b) => pesoSetor(a) - pesoSetor(b) || pos(a) - pos(b) || a.localeCompare(b));
};
// Os setores de uma casa na ordem da grade (sem a área Afastados), para subir e descer
export const setoresDaCasa = (ps: PessoaEscala[], local: string, ordem?: OrdemSetores) =>
  setoresDe(ps.filter((p) => localDe(p) === (local || SEM_LOCAL)), ordem).filter((x) => x !== AFASTADOS);
export function ordemDaGrade(ps: PessoaEscala[], ordem?: OrdemSetores) {
  return locaisDe(ps).flatMap((l) => {
    const doLocal = ps.filter((p) => localDe(p) === l);
    return setoresDe(doLocal, ordem).flatMap((s) => doLocal.filter((p) => p.setor === s));
  });
}
// Origem "O" = batida original do relógio; "I" = incluída/alterada no RHiD (justificativa, ajuste do gestor)
const ajustada = (b: BatidaEscala) => !!b.justificada || b.classificacao === "J" || b.origem === "I";

// O que aconteceu num dia já passado (ou em andamento), conforme o RHiD
function situacaoDo(d: DiaEscala | undefined, t: Turno, dia: string, agora: string) {
  if (!d || !t.trabalha) return { classe: "", texto: "" };
  if (dia > agora) return { classe: "", texto: "" };
  const bateu = d.batidas.length > 0 || d.minutos_trabalhados > 0;
  if (dia === agora) return bateu ? { classe: "m-ok", texto: d.batidas.length % 2 ? "Trabalhando agora" : "Já saiu" } : { classe: "", texto: "Ainda sem batida" };
  if (d.falta && !d.justificado) return { classe: "m-falta", texto: "Falta" };
  if (d.falta && d.justificado) return { classe: "m-just", texto: "Falta justificada" };
  if (d.minutos_atraso >= 10) return { classe: "m-atraso", texto: `Atraso de ${d.minutos_atraso} min` };
  if (bateu) return { classe: "m-ok", texto: d.batidas.some(ajustada) ? "Trabalhou · com ajuste" : "Trabalhou" };
  return { classe: "m-sem", texto: "Sem batida" };
}

// Comparar: o que foi batido × a escala planejada
function situacaoComparada(d: DiaEscala | undefined, t: Turno, dia: string, agora: string) {
  if (dia > agora) return { classe: "", texto: "" };
  const bateu = !!d && (d.batidas.length > 0 || d.minutos_trabalhados > 0);
  if (t.trabalha) {
    if (dia === agora) return bateu ? { classe: "m-ok", texto: d!.batidas.length % 2 ? "Trabalhando agora" : "Já saiu" } : { classe: "", texto: "Ainda sem batida" };
    if (!bateu) return d?.justificado ? { classe: "m-just", texto: "Falta justificada" } : { classe: "m-falta", texto: "Não veio (estava na escala)" };
    const ent = d!.batidas[0]?.hora, plan = t.linhas[0];
    let dif = (minutos(ent) ?? 0) - (minutos(plan) ?? 0);
    if (dif < -720) dif += 1440;
    if (ent && dif > 10) return { classe: "m-atraso", texto: `Chegou ${ent} (escala ${plan})` };
    return { classe: "m-ok", texto: "Trabalhou como na escala" };
  }
  if (!bateu) return { classe: "", texto: "" };
  if (t.vazio) return { classe: "m-extra", texto: "Trabalhou sem estar na escala" };
  return { classe: "m-extra", texto: `Trabalhou em dia de ${t.horario.toLowerCase()}` };
}

function lerLocal(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function gravarLocal(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}

export default function PontoEscala({
  pessoas, onAbrir, garantir, extra, organizar = false, onMover, onSoltar,
  modo = "real", plano, avisos, pintar, colunasExtras = [], feriados, feriadosPessoa, onPeriodo, onFoco, gruposVazios = [], extraLocal, extraSetor, ordemSetores, onMoverSetor,
  detalheDia, ocupacao,
}: {
  // Ocupação do hotel (Filha da Lua, Sempre Vivo) embaixo de cada dia do cabeçalho: quartos e %
  ocupacao?: Ocupacao | null;
  // Linhas a mais no balão de um dia (compensa usada, feriado trabalhado…)
  detalheDia?: (chave: string, dia: string) => Detalhe[];
  // Ordem dos setores de cada casa e, no Organizar, subir/descer um setor
  ordemSetores?: OrdemSetores; onMoverSetor?: (local: string, setor: string, direcao: -1 | 1) => void;
  // Algo a mais no cabeçalho da casa e do setor (ex.: os líderes que montam a escala)
  extraLocal?: (local: string) => ReactNode; extraSetor?: (local: string, setor: string) => ReactNode;
  // Grupos criados à mão (escala_grupos.fixo) ainda sem ninguém: aparecem vazios para receber gente no Organizar
  gruposVazios?: { local: string; setor: string }[];
  pessoas: PessoaEscala[]; onAbrir?: (chave: string) => void; garantir?: (de: string, ate: string) => void;
  // Modo Organizar: segura o nome e arrasta (ou usa as setas do teclado na alça)
  organizar?: boolean; onMover?: (chave: string, direcao: -1 | 1) => void; onSoltar?: (chave: string, alvo: Alvo) => void;
  // Botões a mais na barra da escala (ex.: Atualizar)
  extra?: ReactNode;
  // Escala planejada: o dia de cada pessoa, os avisos de lei e a função de pintar (quando há um código escolhido)
  modo?: ModoEscala; plano?: Map<string, Map<string, DiaPlano>>; avisos?: Map<string, Aviso[]>;
  pintar?: (celulas: Celula[]) => void; colunasExtras?: ColunaExtra[];
  // Feriados pela cidade de cada casa (cabeçalho dos dias) e os de cada pessoa (a cidade onde trabalha no dia)
  feriados?: Feriados; feriadosPessoa?: Map<string, DiasFeriado>;
  // Avisa o período que está na tela (para copiar do RHiD só ele)
  onPeriodo?: (dias: string[]) => void;
  // Os dias que os totais contam: na visão Mês, o mês do meio da tela; nas outras, o período inteiro
  onFoco?: (dias: string[]) => void;
}) {
  const agora = hoje();
  const [visao, setVisao] = useState<Visao>("semana");
  const [ref, setRef] = useState(agora);
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  // Setores fechados (como as casas): chave "casa|setor"
  const [setoresFechados, setSetoresFechados] = useState<Set<string>>(new Set());
  const alternarSetor = (k: string) => setSetoresFechados((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });
  const [dica, setDica] = useState<Dica | null>(null);
  // Balão da ocupação do hotel no cabeçalho do dia (components/EscalaOcupacaoBalao.tsx): abre com o mouse,
  // fica enquanto o mouse está no dia ou no balão; clicar no dia prende (fixo)
  const [balaoOc, setBalaoOc] = useState<{ dia: string; rect: DOMRect; fixo: boolean } | null>(null);
  const balaoTempo = useRef<ReturnType<typeof setTimeout> | null>(null);
  const balaoFixo = useRef(false);
  balaoFixo.current = !!balaoOc?.fixo;
  const pararBalao = () => { if (balaoTempo.current) clearTimeout(balaoTempo.current); balaoTempo.current = null; };
  const abrirBalao = (th: HTMLElement, dia: string) => {
    pararBalao();
    if (balaoFixo.current) return;
    balaoTempo.current = setTimeout(() => setBalaoOc({ dia, rect: th.getBoundingClientRect(), fixo: false }), 90);
  };
  const sairBalao = () => {
    pararBalao();
    if (balaoFixo.current) return;
    balaoTempo.current = setTimeout(() => setBalaoOc(null), 220);
  };
  const fixarBalao = (th: HTMLElement, dia: string) => {
    pararBalao();
    setBalaoOc((b) => (b?.fixo && b.dia === dia ? null : { dia, rect: th.getBoundingClientRect(), fixo: true }));
  };
  const fecharBalao = useRef(() => { pararBalao(); setBalaoOc(null); }).current;
  // Rolou a grade ou a página: o balão solto some (o dia saiu do lugar)
  useEffect(() => {
    if (!balaoOc) return;
    const rolou = (e: Event) => {
      if ((e.target as HTMLElement)?.closest?.(".ob")) return;
      if (balaoFixo.current) {
        const th = quadro.current?.querySelector<HTMLElement>(`th.pe-dia[data-dia="${balaoOc.dia}"]`);
        if (th) setBalaoOc((b) => (b ? { ...b, rect: th.getBoundingClientRect() } : b));
        return;
      }
      setBalaoOc(null);
    };
    window.addEventListener("scroll", rolou, true);
    return () => window.removeEventListener("scroll", rolou, true);
  }, [balaoOc?.dia]); // eslint-disable-line react-hooks/exhaustive-deps
  const ativo = useRef<HTMLElement | null>(null);
  const quadro = useRef<HTMLDivElement | null>(null);
  // Arrastar: quem está sendo levado, o "fantasma" que segue o dedo/mouse e onde vai cair
  const arrasto = useRef<{ chave: string; x0: number; y0: number; ativo: boolean } | null>(null);
  const ponteiro = useRef({ x: 0, y: 0 });
  const quadroRolagem = useRef(0);
  const soltarRef = useRef<Alvo | null>(null);
  const [fantasma, setFantasma] = useState<{ chave: string; nome: string; cargo?: string; x: number; y: number } | null>(null);
  const [soltarEm, setSoltarEm] = useState<Alvo | null>(null);
  // Pintar: o retângulo de dias × pessoas que está sendo marcado
  const [selecao, setSelecao] = useState<{ r0: number; d0: number; r1: number; d1: number } | null>(null);
  const selRef = useRef<{ r0: number; d0: number; r1: number; d1: number } | null>(null);
  const plan = modo !== "real";
  // Visão Mês: faixa de meses lado a lado e o mês em foco (o do meio da tela: título e totais)
  const mesMin = mesDe(somarDias(agora, -VOLTA_DIAS));
  const mesMax = mesDe(somarDias(agora, plan ? FRENTE_PLANO : FRENTE_REAL));
  const prenderFaixa = (f: Faixa): Faixa => {
    let ini = f.ini < mesMin ? mesMin : f.ini;
    let fim = somarMeses(f.ini, f.n - 1);
    if (fim > mesMax) fim = mesMax;
    if (ini > fim) ini = fim;
    let n = 1;
    while (somarMeses(ini, n) <= fim) n++;
    return { ini, n };
  };
  const faixaEm = (m: string) => prenderFaixa({ ini: somarMeses(m, -1), n: 3 });
  const [faixa, setFaixa] = useState<Faixa>(() => faixaEm(mesDe(agora)));
  const [foco, setFoco] = useState(() => mesDe(agora));
  const dias = visao === "mes" ? mesesDa(faixa).flatMap((m) => diasDoPeriodo("mes", m)) : diasDoPeriodo(visao, ref);
  const diasFoco = visao === "mes" ? diasDoPeriodo("mes", foco) : dias;
  const focoIni = Math.max(0, dias.indexOf(diasFoco[0]));
  const focoFim = focoIni + diasFoco.length - 1;
  const podeVoltar = visao === "mes" ? foco > mesMin : dias[0] > somarDias(agora, -VOLTA_DIAS);
  const podeAvancar = visao === "mes" ? foco < mesMax : diasDoPeriodo(visao, passo(visao, ref, 1))[0] <= somarDias(agora, plan ? FRENTE_PLANO : FRENTE_REAL);
  const T = TEXTOS.pt;

  useEffect(() => {
    const v = lerLocal(plan ? "brasico-escala-visao-plano" : "brasico-escala-visao");
    if (v === "semana" || v === "mes") setVisao(v);
    else if (plan) setVisao("semana");
  }, [plan]);
  function escolherVisao(v: Visao) {
    if (v === "mes" && visao !== "mes") {
      const m = mesDe(ref);
      setFoco(m);
      setFaixa(faixaEm(m));
    } else if (v !== "mes" && visao === "mes") setRef(foco === mesDe(agora) ? agora : foco);
    setVisao(v);
    gravarLocal(plan ? "brasico-escala-visao-plano" : "brasico-escala-visao", v);
  }
  // Dias fora do que já foi lido do banco: pede o trecho
  const de = dias[0], ate = dias[dias.length - 1];
  useEffect(() => {
    garantir?.(de, ate);
  }, [garantir, de, ate]);
  const diasChave = dias.join(",");
  useEffect(() => {
    onPeriodo?.(diasChave.split(","));
  }, [onPeriodo, diasChave]);
  const focoChave = diasFoco.join(",");
  useEffect(() => {
    onFoco?.(focoChave.split(","));
  }, [onFoco, focoChave]);

  // ---------- Visão Mês: rolagem de lado, um mês emendado no outro ----------
  // Depois de mudar a faixa: "manter" deixa o mesmo dia no mesmo lugar da tela (emendar à esquerda não pula);
  // "ir" leva o começo de um dia para logo depois da coluna dos nomes (setas, Hoje, ao abrir a visão).
  const pendente = useRef<{ manter?: { dia: string; x: number }; ir?: { dia: string; suave: boolean } } | null>(null);
  const focoRef = useRef(foco);
  focoRef.current = foco;
  const quadroRaf = useRef(0);
  // Rolagem suave das setas em andamento: não emenda mês nem muda o foco até chegar (emendar no meio parava o movimento)
  const indo = useRef<{ alvo: number; ate: number } | null>(null);
  const rolarAte = (left: number, suave: boolean) => {
    const q = quadro.current;
    if (!q) return;
    const alvo = Math.max(0, Math.min(left, q.scrollWidth - q.clientWidth));
    indo.current = suave ? { alvo, ate: performance.now() + 1500 } : null;
    q.scrollTo({ left: alvo, behavior: suave ? "smooth" : "auto" });
  };
  // Onde a coluna começa dentro da área que rola (offsetLeft não serve: o cabeçalho é "sticky" e mede a partir da página)
  const posDe = (el: HTMLElement) => {
    const q = quadro.current!;
    return el.getBoundingClientRect().left - q.getBoundingClientRect().left - q.clientLeft + q.scrollLeft;
  };
  const colunaDo = (dia: string) => quadro.current?.querySelector<HTMLElement>(`thead th[data-dia="${dia}"]`) ?? null;
  const larguraNome = () => quadro.current?.querySelector<HTMLElement>("thead th.pe-nome")?.offsetWidth ?? 0;
  const larguraTotais = () => [...(quadro.current?.querySelectorAll<HTMLElement>("thead th.pe-tot") ?? [])].reduce((t, th) => t + th.offsetWidth, 0);
  // O primeiro dia que aparece depois dos nomes e onde ele está (para a tela não pular ao emendar um mês)
  function ancora() {
    const q = quadro.current;
    if (!q) return undefined;
    const borda = q.scrollLeft + larguraNome();
    const ths = [...q.querySelectorAll<HTMLElement>("thead th[data-dia]")];
    const th = ths.find((t) => posDe(t) + t.offsetWidth > borda) ?? ths[0];
    return th ? { dia: th.dataset.dia!, x: posDe(th) - q.scrollLeft } : undefined;
  }
  useLayoutEffect(() => {
    if (visao === "mes") pendente.current = { ir: { dia: focoRef.current, suave: false } };
  }, [visao]);
  useLayoutEffect(() => {
    const q = quadro.current, p = pendente.current;
    if (visao !== "mes" || !q || !p) return;
    pendente.current = null;
    if (p.manter) {
      const th = colunaDo(p.manter.dia);
      if (th) q.scrollLeft = posDe(th) - p.manter.x;
    }
    if (p.ir) {
      const th = colunaDo(p.ir.dia);
      if (th) rolarAte(posDe(th) - larguraNome(), p.ir.suave);
    }
  }, [visao, faixa.ini, faixa.n]); // eslint-disable-line react-hooks/exhaustive-deps
  function aoRolar() {
    if (visao !== "mes" || quadroRaf.current) return;
    quadroRaf.current = requestAnimationFrame(() => {
      quadroRaf.current = 0;
      const q = quadro.current;
      if (!q || pendente.current) return;
      if (indo.current) {
        if (Math.abs(q.scrollLeft - indo.current.alvo) > 2 && performance.now() < indo.current.ate) return;
        indo.current = null;
      }
      const nome = larguraNome();
      // Mês em foco: o que está no meio da área dos dias
      const meio = q.scrollLeft + nome + (q.clientWidth - nome - larguraTotais()) / 2;
      const inicios = [...q.querySelectorAll<HTMLElement>("thead th[data-mes1]")];
      let f = inicios[0]?.dataset.dia;
      for (const th of inicios) if (posDe(th) <= meio) f = th.dataset.dia;
      if (f && f !== focoRef.current) setFoco(f);
      // Perto da borda: emenda mais um mês (e tira o da outra ponta, se a faixa está cheia e ele já saiu da tela)
      const margem = 700;
      const fim = somarMeses(faixa.ini, faixa.n - 1);
      if (q.scrollLeft < margem && faixa.ini > mesMin) {
        const ult = colunaDo(fim);
        const tirar = faixa.n >= MESES_NA_FAIXA && !!ult && posDe(ult) > q.scrollLeft + q.clientWidth;
        pendente.current = { manter: ancora() };
        setFaixa({ ini: somarMeses(faixa.ini, -1), n: tirar ? faixa.n : faixa.n + 1 });
      } else if (q.scrollLeft + q.clientWidth > q.scrollWidth - margem && fim < mesMax) {
        const seg = colunaDo(somarMeses(faixa.ini, 1));
        const tirar = faixa.n >= MESES_NA_FAIXA && !!seg && posDe(seg) < q.scrollLeft + nome;
        pendente.current = { manter: ancora() };
        setFaixa({ ini: tirar ? somarMeses(faixa.ini, 1) : faixa.ini, n: tirar ? faixa.n : faixa.n + 1 });
      }
    });
  }
  useEffect(() => () => cancelAnimationFrame(quadroRaf.current), []);
  // Setas e Hoje na visão Mês: rola com suavidade até o mês (emenda a faixa se ele ainda não está nela)
  function irAoMes(alvo: string) {
    const m = alvo < mesMin ? mesMin : alvo > mesMax ? mesMax : alvo;
    setFoco(m);
    const meses = mesesDa(faixa);
    const th = meses.includes(m) ? colunaDo(m) : null;
    if (th) return rolarAte(posDe(th) - larguraNome(), true);
    const fim = meses[meses.length - 1];
    const ini = m < faixa.ini ? m : faixa.ini;
    let n = 1;
    while (somarMeses(ini, n) <= (m > fim ? m : fim)) n++;
    if (n > MESES_NA_FAIXA + 2) {
      // Longe demais: recomeça a faixa em volta do mês
      pendente.current = { ir: { dia: m, suave: false } };
      setFaixa(faixaEm(m));
      return;
    }
    const nova = prenderFaixa({ ini, n });
    if (nova.ini === faixa.ini && nova.n === faixa.n) return;
    pendente.current = { manter: ancora(), ir: { dia: m, suave: true } };
    setFaixa(nova);
  }

  // Balão: fecha ao rolar ou redimensionar
  useEffect(() => {
    const limpar = () => {
      ativo.current?.classList.remove("esc-ativo");
      ativo.current = null;
      setDica(null);
    };
    window.addEventListener("scroll", limpar, true);
    window.addEventListener("resize", limpar);
    return () => {
      window.removeEventListener("scroll", limpar, true);
      window.removeEventListener("resize", limpar);
    };
  }, []);

  const usados = new Map<TipoTurno, Set<number>>();
  const turnosDe = new Map<string, Turno[]>();
  for (const p of pessoas) {
    turnosDe.set(p.chave, dias.map((d) => {
      const t = plan ? lerPlano(plano?.get(p.chave)?.get(d)) : lerHorario(p.dias.get(d));
      if ((!t.vazio && !t.codigo) || t.codigo === "T" || t.codigo === "F") {
        if (!usados.has(t.tipo)) usados.set(t.tipo, new Set());
        if (t.trabalha) usados.get(t.tipo)!.add(parseInt(t.linhas[0], 10));
      }
      return t;
    }));
  }
  const codigosUsados = new Set(plan ? [...turnosDe.values()].flat().map((t) => t.codigo).filter((c): c is string => !!c && c !== "T" && c !== "F") : []);
  const contar = (ps: PessoaEscala[]) => dias.map((_, i) => ps.filter((p) => turnosDe.get(p.chave)![i].trabalha).length);
  const trabalhando = contar(pessoas);
  const min = Math.min(...trabalhando, Infinity);
  const max = Math.max(...trabalhando, -Infinity);
  const corte = min + (max - min) * 0.25;
  const locais = locaisDe(pessoas);

  // Avisos por pessoa e dia (o pior nível do dia) e os de cada pessoa (no nome)
  const avisoDia = new Map<string, { nivel: keyof typeof NIVEL; lista: Aviso[] }>();
  if (plan) for (const [k, lista] of avisos ?? []) for (const a of lista) for (const d of a.dias) {
    const c = `${k}|${d}`, atual = avisoDia.get(c);
    if (!atual) avisoDia.set(c, { nivel: a.nivel, lista: [a] });
    else {
      atual.lista.push(a);
      if (NIVEL[a.nivel] > NIVEL[atual.nivel]) atual.nivel = a.nivel;
    }
  }

  // Linhas visíveis, na ordem da tela (para o retângulo de pintar)
  const visiveis = ordemDaGrade(pessoas, ordemSetores).filter((p) => organizar || (!fechados.has(localDe(p)) && !setoresFechados.has(`${p.local}|${p.setor}`))).map((p) => p.chave);
  const linhaDe = new Map(visiveis.map((k, i) => [k, i]));
  const selecionada = (k: string, i: number) => {
    if (!selecao) return false;
    const r = linhaDe.get(k);
    if (r == null) return false;
    return r >= Math.min(selecao.r0, selecao.r1) && r <= Math.max(selecao.r0, selecao.r1)
      && i >= Math.min(selecao.d0, selecao.d1) && i <= Math.max(selecao.d0, selecao.d1);
  };
  function celulaEm(x: number, y: number) {
    const td = document.elementFromPoint(x, y)?.closest("td[data-i]") as HTMLElement | null;
    if (!td || !quadro.current?.contains(td)) return null;
    const k = (td.closest("tr") as HTMLElement | null)?.dataset.chave;
    const r = k != null ? linhaDe.get(k) : undefined;
    return r == null ? null : { r, d: Number(td.dataset.i) };
  }
  function comecarPintura(e: React.PointerEvent, k: string, i: number) {
    if (!pintar || e.button !== 0) return;
    const r = linhaDe.get(k);
    if (r == null) return;
    e.preventDefault();
    esconder();
    const s = { r0: r, d0: i, r1: r, d1: i };
    selRef.current = s;
    setSelecao(s);
    const mexer = (ev: PointerEvent) => {
      const c = celulaEm(ev.clientX, ev.clientY);
      if (!c || !selRef.current) return;
      if (c.r === selRef.current.r1 && c.d === selRef.current.d1) return;
      selRef.current = { ...selRef.current, r1: c.r, d1: c.d };
      setSelecao(selRef.current);
    };
    const largar = () => {
      window.removeEventListener("pointermove", mexer);
      window.removeEventListener("pointerup", largar);
      window.removeEventListener("pointercancel", largar);
      const sel = selRef.current;
      selRef.current = null;
      setSelecao(null);
      if (!sel) return;
      const celulas: Celula[] = [];
      for (let rr = Math.min(sel.r0, sel.r1); rr <= Math.max(sel.r0, sel.r1); rr++)
        for (let dd = Math.min(sel.d0, sel.d1); dd <= Math.max(sel.d0, sel.d1); dd++) celulas.push({ chave: visiveis[rr], dia: dias[dd] });
      pintar(celulas);
    };
    window.addEventListener("pointermove", mexer);
    window.addEventListener("pointerup", largar);
    window.addEventListener("pointercancel", largar);
  }

  // A linha embaixo do ponteiro: outra pessoa (cai antes ou depois, pela metade da linha) ou o título de um grupo
  function alvoEm(x: number, y: number, eu: string): Alvo | null {
    const tr = document.elementFromPoint(x, y)?.closest("tr") as HTMLTableRowElement | null;
    if (!tr || !quadro.current?.contains(tr)) return soltarRef.current;
    const k = tr.dataset.chave;
    if (k) {
      if (k === eu) return null;
      const r = tr.getBoundingClientRect();
      return { chave: k, lado: y < r.top + r.height / 2 ? "antes" : "depois" };
    }
    if (tr.dataset.grupo != null) return { local: tr.dataset.local ?? "", setor: tr.dataset.setor ?? "" };
    return soltarRef.current;
  }
  function marcar(a: Alvo | null) {
    if (mesmoAlvo(a, soltarRef.current)) return;
    soltarRef.current = a;
    setSoltarEm(a);
  }
  function pegar(e: React.PointerEvent, p: PessoaEscala) {
    if (!organizar || !onSoltar || e.button !== 0) return;
    e.preventDefault();
    esconder();
    arrasto.current = { chave: p.chave, x0: e.clientX, y0: e.clientY, ativo: false };
    ponteiro.current = { x: e.clientX, y: e.clientY };
    const mexer = (ev: PointerEvent) => {
      const a = arrasto.current;
      if (!a) return;
      ponteiro.current = { x: ev.clientX, y: ev.clientY };
      // Só começa a arrastar depois de mexer um pouco (um clique simples não move ninguém)
      if (!a.ativo) {
        if (Math.abs(ev.clientX - a.x0) + Math.abs(ev.clientY - a.y0) < 6) return;
        a.ativo = true;
        document.body.classList.add("pe-arrastando");
      }
      setFantasma({ chave: p.chave, nome: p.nome, cargo: p.cargo, x: ev.clientX, y: ev.clientY });
      marcar(alvoEm(ev.clientX, ev.clientY, a.chave));
    };
    const largar = () => {
      window.removeEventListener("pointermove", mexer);
      window.removeEventListener("pointerup", largar);
      window.removeEventListener("pointercancel", largar);
      clearInterval(quadroRolagem.current);
      document.body.classList.remove("pe-arrastando");
      const a = arrasto.current;
      const alvo = soltarRef.current;
      arrasto.current = null;
      soltarRef.current = null;
      setFantasma(null);
      setSoltarEm(null);
      if (a?.ativo && alvo) onSoltar(a.chave, alvo);
    };
    window.addEventListener("pointermove", mexer);
    window.addEventListener("pointerup", largar);
    window.addEventListener("pointercancel", largar);
    // Perto da borda de cima ou de baixo do que se vê da grade, ela rola sozinha; quando a grade chega
    // ao fim (ou ao começo), rola a página
    const rolar = () => {
      const q = quadro.current, a = arrasto.current;
      if (!q || !a?.ativo) return;
      const r = q.getBoundingClientRect();
      const cima = Math.max(r.top, 56) + 64, baixo = Math.min(r.bottom, window.innerHeight) - 40;
      const y = ponteiro.current.y;
      const passo = y < cima ? -Math.min(24, Math.ceil((cima - y) / 4)) : y > baixo ? Math.min(24, Math.ceil((y - baixo) / 4)) : 0;
      if (!passo) return;
      const antes = q.scrollTop;
      q.scrollTop += passo;
      if (q.scrollTop === antes) window.scrollBy(0, passo);
      marcar(alvoEm(ponteiro.current.x, y, a.chave));
    };
    quadroRolagem.current = window.setInterval(rolar, 16);
  }
  const alternar = (local: string) => setFechados((s) => {
    const n = new Set(s);
    if (n.has(local)) n.delete(local);
    else n.add(local);
    return n;
  });

  function mostrar(td: HTMLElement, p: PessoaEscala, dia: string, t: Turno) {
    if (selRef.current) return;
    const d = p.dias.get(dia);
    ativo.current?.classList.remove("esc-ativo");
    ativo.current = td;
    td.classList.add("esc-ativo");
    const r = td.getBoundingClientRect();
    const acima = r.top > 260;
    const sit = modo === "comparar" ? situacaoComparada(d, t, dia, agora) : modo === "planejada" ? { classe: "", texto: "" } : situacaoDo(d, t, dia, agora);
    setDica({
      x: Math.min(Math.max(r.left + r.width / 2, 180), window.innerWidth - 180), y: acima ? r.top - 10 : r.bottom + 10, acima,
      quem: p.nome, dia: `${DIAS_SEMANA[diaSemana(dia)]} ${dataBR(dia)}${feriadosPessoa?.get(p.chave)?.has(dia) || d?.feriado ? " · feriado" : ""}`,
      rotulo: plan ? "Escala" : "Previsto",
      previsto: t.horario, intervalo: t.intervalo, turno: t.trabalha ? T.turnos[t.tipo] : "",
      // Hoje o RHiD ainda marca "Falta" enquanto o dia não fecha: com batida, o alerta do dia não vale
      batidas: d?.batidas ?? [], situacao: sit.texto, classe: sit.classe,
      alerta: modo !== "real" || (dia === agora && d?.batidas.length) ? "" : d?.alerta ?? "", futuro: dia > agora || modo === "planejada",
      avisos: avisoDia.get(`${p.chave}|${dia}`)?.lista ?? [], obs: plano?.get(p.chave)?.get(dia)?.obs ?? "",
      detalhes: detalheDia?.(p.chave, dia) ?? [],
    });
  }
  // Balão de uma coluna extra (ex.: Comp. = as compensas em aberto da pessoa)
  function mostrarColuna(td: HTMLElement, p: PessoaEscala, c: ColunaExtra) {
    if (selRef.current || !c.detalhe) return;
    const detalhes = c.detalhe(p);
    if (!detalhes.length) return esconder();
    ativo.current?.classList.remove("esc-ativo");
    ativo.current = td;
    const r = td.getBoundingClientRect();
    const acima = r.top > 260;
    setDica({
      x: Math.min(Math.max(r.left + r.width / 2, 180), window.innerWidth - 180), y: acima ? r.top - 10 : r.bottom + 10, acima,
      quem: p.nome, dia: c.dica.split(":")[0].toLowerCase(), rotulo: "", previsto: "", intervalo: "", turno: "", batidas: [], situacao: "", classe: "", alerta: "",
      futuro: true, avisos: [], obs: "", detalhes,
    });
  }
  // Tirou o mouse do quadradinho: o balão some na hora (antes só sumia ao sair da grade inteira)
  function sair(td: HTMLElement) {
    if (ativo.current === td) esconder();
  }
  function esconder() {
    ativo.current?.classList.remove("esc-ativo");
    ativo.current = null;
    setDica(null);
  }

  const colunas = dias.length + 3 + colunasExtras.length;
  const contem = visao === "mes" ? foco === mesDe(agora) : dias.includes(agora);
  const nomeFoco = MESES[Number(foco.slice(5, 7)) - 1].toLowerCase();
  return (
    <div className={`pt-escala${pintar ? " pintando" : ""}`} data-visao={visao} data-modo={modo} onMouseLeave={esconder}>
      <div className="pe-barra">
        <div className="pe-periodo">
          <button className="pe-seta" onClick={() => (visao === "mes" ? irAoMes(somarMeses(foco, -1)) : setRef(passo(visao, ref, -1)))} disabled={!podeVoltar} aria-label="Período anterior">‹</button>
          <h3>{tituloPeriodo(visao, diasFoco)}</h3>
          <button className="pe-seta" onClick={() => (visao === "mes" ? irAoMes(somarMeses(foco, 1)) : setRef(passo(visao, ref, 1)))} disabled={!podeAvancar} aria-label="Próximo período">›</button>
          {!contem && <button className="ghost small" onClick={() => (visao === "mes" ? irAoMes(mesDe(agora)) : setRef(agora))}>Hoje</button>}
        </div>
        <div className="pe-barra-dir">
          <div className="pe-visoes" role="tablist" aria-label="Visão da escala">
            {VISOES.map(([v, r]) => (
              <button key={v} role="tab" aria-selected={visao === v} className={visao === v ? "on" : ""} onClick={() => escolherVisao(v)}>{r}</button>
            ))}
          </div>
          {extra}
        </div>
      </div>

      <div className="pe-quadro" ref={quadro} onScroll={visao === "mes" ? aoRolar : undefined} style={{ "--dias": dias.length, "--extras": colunasExtras.length } as React.CSSProperties}>
        <table className="pe-grade">
          <colgroup>
            <col className="pe-col-nome" />
            {dias.map((d) => <col key={d} />)}
            <col className="pe-col-tot" /><col className="pe-col-tot" />
            {colunasExtras.map((c) => <col key={c.titulo} className="pe-col-tot" />)}
          </colgroup>
          <thead>
            <tr>
              <th className="pe-nome">{pessoas.length} {pessoas.length === 1 ? "pessoa" : "pessoas"}
                {ocupacao && <small className="pe-ocup-legenda" title={`Quartos ocupados na noite de cada dia no PMS: os dias que passaram pela ocupação oficial, hoje e os próximos pelas reservas (atualiza sozinho). Passe o mouse num dia para ver os detalhes e os quartos.`}>
                  Ocupação · {ocupacao.local}</small>}
              </th>
              {dias.map((d) => {
                const dow = diaSemana(d);
                // Feriado em alguma casa da tela: o nome e, se não vale em todas, em quais
                const fer = feriados && tituloDoDia(feriados, locais, d);
                const mes1 = visao === "mes" && d.endsWith("-01");
                const oc = ocupacao?.dias[d];
                const pct = oc && oc.t ? Math.round((oc.o / oc.t) * 100) : 0;
                // Com a ocupação do hotel, o detalhe vai no balão (sem o aviso de texto do navegador por cima)
                const titulo = oc ? "" : fer ? fer : mes1 ? `${MESES[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}` : "";
                return (
                  <th key={d} data-dia={d} data-mes1={mes1 ? "" : undefined}
                    className={`pe-dia${dow === 0 ? " dom" : ""}${dow === 1 ? " seg" : ""}${d === agora ? " hoje" : ""}${d < agora ? " passado" : ""}${fer ? " feriado" : ""}${mes1 ? " mes1" : ""}${oc ? " com-ocup" : ""}${balaoOc?.dia === d ? " ocup-on" : ""}`}
                    title={titulo || undefined}
                    {...(oc ? {
                      tabIndex: 0,
                      "aria-haspopup": "dialog" as const,
                      onMouseEnter: (e: React.MouseEvent<HTMLElement>) => abrirBalao(e.currentTarget, d),
                      onMouseLeave: sairBalao,
                      onClick: (e: React.MouseEvent<HTMLElement>) => fixarBalao(e.currentTarget, d),
                      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fixarBalao(e.currentTarget, d); } },
                    } : {})}>
                    <span>{mes1 ? MESES_CURTOS[Number(d.slice(5, 7)) - 1] : visao === "mes" ? DIAS_SEMANA[dow].slice(0, 1) : DIAS_SEMANA[dow]}</span><b>{Number(d.slice(8, 10))}</b>
                    {ocupacao && (oc ? (
                      <span className={`pe-ocup ${nivelOcupacao(pct)}`} aria-label={`${oc.o} de ${oc.t} quartos, ${pct}%`}>
                        {visao === "mes" ? <strong>{pct}<em>%</em></strong> : <><small>{oc.o}/{oc.t}</small><strong>{pct}%</strong></>}
                        <i style={{ "--p": `${Math.min(pct, 100)}%` } as React.CSSProperties} aria-hidden="true" />
                      </span>
                    ) : <span className="pe-ocup vazio" aria-hidden="true" />)}
                  </th>
                );
              })}
              <th className="pe-tot" title={visao === "mes" ? `Dias de trabalho em ${nomeFoco}` : "Dias de trabalho no período"}>Dias</th><th className="pe-tot" title={visao === "mes" ? `Folgas em ${nomeFoco}` : "Folgas no período"}>Folgas</th>
              {colunasExtras.map((c) => <th key={c.titulo} className="pe-tot" title={c.dica}>{c.titulo}</th>)}
            </tr>
          </thead>
          {locais.map((local) => {
            const doLocal = pessoas.filter((p) => (p.local || "Sem local") === local);
            const fechado = !organizar && fechados.has(local);
            const porDia = contar(doLocal);
            return (
              <tbody key={local} className={fechado ? "fechado" : ""}>
                <tr className={`pe-local${soltarEm && !("chave" in soltarEm) && soltarEm.local === doLocal[0].local && soltarEm.setor === setoresDe(doLocal, ordemSetores)[0] ? " soltar-grupo" : ""}`}
                  data-grupo="" data-local={doLocal[0].local} data-setor={setoresDe(doLocal, ordemSetores)[0]}>
                  <th className="pe-nome" scope="rowgroup">
                    <button onClick={() => alternar(local)} aria-expanded={!fechado}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={fechado ? "M9 6l6 6-6 6" : "M6 9l6 6 6-6"} /></svg>
                      {local} <span>{doLocal.length}</span>
                    </button>
                    {extraLocal?.(doLocal[0].local)}
                  </th>
                  {porDia.map((v, i) => (
                    <td key={dias[i]} className={`pe-conta${diaSemana(dias[i]) === 0 ? " dom" : ""}${dias[i] === agora ? " hoje" : ""}${visao === "mes" && dias[i].endsWith("-01") ? " mes1" : ""}`} title={`${v} trabalhando em ${dataBR(dias[i])}`}>{v || ""}</td>
                  ))}
                  <td className="pe-tot" /><td className="pe-tot" />
                  {colunasExtras.map((c) => <td key={c.titulo} className="pe-tot" />)}
                </tr>
                {!fechado && setoresDe(doLocal, ordemSetores).map((setor) => {
                  const ps = doLocal.filter((p) => p.setor === setor);
                  return (
                    <SetorLinhas key={setor || "_"} setor={setor || "Sem setor"} mostrarSetor={setoresDe(doLocal, ordemSetores).length > 1 || !!setor}
                      fechado={!organizar && setoresFechados.has(`${doLocal[0].local}|${setor}`)} onAlternar={() => alternarSetor(`${doLocal[0].local}|${setor}`)}
                      onMoverSetor={organizar && onMoverSetor && setor !== AFASTADOS ? (d) => onMoverSetor(doLocal[0].local, setor, d) : undefined}
                      pessoas={ps} dias={dias} foco={[focoIni, focoFim]} agora={agora} visao={visao} turnosDe={turnosDe} onAbrir={onAbrir} colunas={colunas} mostrar={mostrar} sair={sair} mostrarColuna={mostrarColuna}
                      organizar={organizar} onMover={onMover} pegar={pegar} soltarEm={soltarEm} levando={fantasma?.chave}
                      modo={modo} avisoDia={avisoDia} avisos={avisos} pintando={!!pintar} comecarPintura={comecarPintura}
                      selecionada={selecionada} colunasExtras={colunasExtras} feriadosPessoa={feriadosPessoa}
                      extra={extraSetor && setor !== AFASTADOS && setor ? extraSetor(doLocal[0].local, setor) : null} />
                  );
                })}
                {!fechado && gruposVazios.filter((g) => (g.local || "Sem local") === local && !setoresDe(doLocal, ordemSetores).includes(g.setor)).map((g) => {
                  const alvo = !!soltarEm && !("chave" in soltarEm) && soltarEm.local === g.local && soltarEm.setor === g.setor;
                  return (
                    <tr key={`vazio-${g.setor}`} className={`pe-grupo pe-vazio${alvo ? " soltar-grupo" : ""}`} data-grupo="" data-local={g.local} data-setor={g.setor}>
                      <th className="pe-nome">{g.setor} <span>0</span>{organizar && <em> · solte alguém aqui</em>}</th><td colSpan={colunas - 1} />
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
          {pessoas.length > 1 && (
            <tfoot>
              <tr>
                <th className="pe-nome">Trabalhando</th>
                {trabalhando.map((v, i) => (
                  <td key={dias[i]} className={`esc-c${max > min && v <= corte ? " baixo" : ""}${diaSemana(dias[i]) === 0 ? " dom" : ""}${dias[i] === agora ? " hoje" : ""}${visao === "mes" && dias[i].endsWith("-01") ? " mes1" : ""}`}>{v}</td>
                ))}
                <td className="pe-tot" /><td className="pe-tot" />
                {colunasExtras.map((c) => <td key={c.titulo} className="pe-tot" />)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="pe-legenda">
        {ORDEM.filter((t) => usados.has(t) && t !== "descanso").map((t) => {
          const hs = [...(usados.get(t) ?? [])].sort((x, y) => x - y);
          return (
            <span key={t}><i className={`pe-chip t-${t}`} /><b>{T.turnos[t]}</b>
              {hs.length > 0 && t !== "partido" && t !== "dia" && <em>entra {hs.map((h) => `${dois(h)}h`).join(hs.length > 2 ? ", " : " ou ")}</em>}
            </span>
          );
        })}
        {CODIGOS.filter((c) => codigosUsados.has(c.codigo)).map((c) => (
          <span key={c.codigo}><i className={`pe-chip c-${c.codigo}`} /><b>{c.nome}</b></span>
        ))}
        {[...new Set([...turnosDe.values()].flat().map((t) => t.vem).filter((x): x is string => !!x))].sort().map((x) => (
          <span key={`vem-${x}`}><i className="pe-vem pe-vem-legenda">{x}</i><b>Vem de outra casa ({x})</b></span>
        ))}
        {codigosUsados.has("fora") && <span><i className="pe-chip c-fora" /><b>Dia na escala da outra casa</b></span>}
        <span className="pe-legenda-sep" aria-hidden="true" />
        {modo === "real" && <>
          <span><i className="pe-marca m-ok" /><b>Trabalhou</b></span>
          <span><i className="pe-marca m-atraso" /><b>Atraso</b></span>
          <span><i className="pe-marca m-falta" /><b>Falta</b></span>
          <span><i className="pe-marca m-just" /><b>Falta justificada</b></span>
          <span><b className="pe-ajuste-ex">•</b><b>com batida ajustada</b></span>
        </>}
        {modo === "comparar" && <>
          <span><i className="pe-marca m-ok" /><b>Como na escala</b></span>
          <span><i className="pe-marca m-atraso" /><b>Chegou depois</b></span>
          <span><i className="pe-marca m-falta" /><b>Não veio</b></span>
          <span><i className="pe-marca m-extra" /><b>Trabalhou fora da escala</b></span>
        </>}
        {[...new Set([...turnosDe.values()].flat().map((t) => t.posto).filter((x): x is string => !!x))].sort().map((x) => (
          <span key={x}><i className="pe-posto pe-posto-legenda">{x[0]}</i><b>{x}</b></span>
        ))}
        {[...new Set(pessoas.map((p) => p.equipe).filter((x): x is string => !!x))].sort().map((x) => (
          <span key={`eq-${x}`}><i className={`pe-equipe ${classeEquipe(x)}`}>{x[0]}</i><b>Equipe {x}</b></span>
        ))}
        {plan && <>
          <span><i className="pe-alerta erro" /><b>Fora da lei</b></span>
          <span><i className="pe-alerta aviso" /><b>Atenção</b></span>
        </>}
        <span className="muted">{pintar ? "Clique num dia para escolher o que ele vira; arraste para mudar vários." : "Passe o mouse (ou toque) num dia para ver os detalhes."}</span>
      </div>

      {fantasma && (
        <div className="pe-fantasma" style={{ left: fantasma.x, top: fantasma.y }} aria-hidden="true">
          <b>{fantasma.nome}</b>{fantasma.cargo ? <small>{fantasma.cargo}</small> : null}
        </div>
      )}

      {balaoOc && ocupacao?.dias[balaoOc.dia] && (
        <BalaoOcupacao ocupacao={ocupacao} dia={balaoOc.dia} ancora={balaoOc.rect} fixo={balaoOc.fixo} hoje={agora}
          feriado={!!feriados && !!tituloDoDia(feriados, locais, balaoOc.dia)} onFechar={fecharBalao} onEntrar={pararBalao} onSair={sairBalao} />
      )}
      {dica && (
        <div className="esc-dica pt-dica on" role="tooltip" style={{ left: dica.x, top: dica.y, transform: `translate(-50%, ${dica.acima ? "-100%" : "0"})` }}>
          <div className="esc-dica-top">{dica.quem} · {dica.dia}</div>
          {dica.rotulo && <div className="pt-dica-linha">
            <span>{dica.rotulo}</span>
            <b>{dica.previsto}{dica.turno ? <small> · {dica.turno}</small> : null}{dica.intervalo ? <small> · intervalo {dica.intervalo}</small> : null}</b>
          </div>}
          {dica.detalhes.map((x, i) => <div key={`d${i}`} className="pt-dica-linha"><span>{x.rotulo}</span><b><small className="pt-dica-detalhe">{x.texto}</small></b></div>)}
          {!dica.futuro && (
            <div className="pt-dica-linha">
              <span>Batido</span>
              <b>{dica.batidas.length ? dica.batidas.map((b, i) => (
                <em key={i} className={ajustada(b) ? "ajustada" : ""}>{b.hora}{ajustada(b) ? "*" : ""}</em>
              )) : <small>nenhuma batida</small>}</b>
            </div>
          )}
          {dica.obs && <div className="pt-dica-linha"><span>Obs.</span><b><small>{dica.obs}</small></b></div>}
          {(dica.situacao || dica.alerta) && (
            <div className={`pt-dica-sit ${dica.classe}`}>
              {dica.situacao}{dica.alerta && dica.alerta !== dica.situacao ? ` · ${dica.alerta}` : ""}
            </div>
          )}
          {dica.avisos.map((a, i) => (
            <div key={i} className={`pt-dica-aviso ${a.nivel}`}><b>{a.titulo}</b> {a.texto}<small>{a.lei}</small></div>
          ))}
          {dica.batidas.some(ajustada) && <div className="pt-dica-nota">* batida incluída ou alterada por justificativa no RHiD</div>}
        </div>
      )}
    </div>
  );
}

function SetorLinhas({ setor, mostrarSetor, pessoas, dias, foco, agora, visao, turnosDe, onAbrir, colunas, mostrar, organizar, onMover, pegar, soltarEm, levando,
  modo, avisoDia, avisos, pintando, comecarPintura, selecionada, colunasExtras, feriadosPessoa, extra, fechado = false, onAlternar, onMoverSetor, sair, mostrarColuna }: {
  extra?: ReactNode; fechado?: boolean; onAlternar?: () => void; onMoverSetor?: (direcao: -1 | 1) => void;
  setor: string; mostrarSetor: boolean; pessoas: PessoaEscala[]; dias: string[]; foco: [number, number]; agora: string; visao: Visao; turnosDe: Map<string, Turno[]>;
  onAbrir?: (chave: string) => void; colunas: number; mostrar: (td: HTMLElement, p: PessoaEscala, dia: string, t: Turno) => void;
  sair: (td: HTMLElement) => void; mostrarColuna: (td: HTMLElement, p: PessoaEscala, c: ColunaExtra) => void;
  organizar: boolean; onMover?: (chave: string, direcao: -1 | 1) => void; pegar: (e: React.PointerEvent, p: PessoaEscala) => void;
  soltarEm: Alvo | null; levando?: string;
  modo: ModoEscala; avisoDia: Map<string, { nivel: keyof typeof NIVEL; lista: Aviso[] }>; avisos?: Map<string, Aviso[]>;
  pintando: boolean; comecarPintura: (e: React.PointerEvent, k: string, i: number) => void; selecionada: (k: string, i: number) => boolean;
  colunasExtras: ColunaExtra[]; feriadosPessoa?: Map<string, DiasFeriado>;
}) {
  const grupoAlvo = !!soltarEm && !("chave" in soltarEm) && soltarEm.local === pessoas[0]?.local && soltarEm.setor === pessoas[0]?.setor;
  return (
    <>
      {mostrarSetor && (
        <tr className={`pe-grupo${grupoAlvo ? " soltar-grupo" : ""}${setor === AFASTADOS ? " pe-afastados" : ""}`} data-grupo="" data-local={pessoas[0]?.local} data-setor={pessoas[0]?.setor}>
          <th className="pe-nome" colSpan={1}>
            <button type="button" className="pe-setor-botao" onClick={onAlternar} aria-expanded={!fechado} title={fechado ? "Abrir o setor" : "Fechar o setor"}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={fechado ? "M9 6l6 6-6 6" : "M6 9l6 6 6-6"} /></svg>
              {setor} <span>{pessoas.length}</span>
            </button>
            {extra}
            {onMoverSetor && (
              <span className="pe-setor-mover">
                <button type="button" onClick={() => onMoverSetor(-1)} aria-label={`Subir o setor ${setor}`} title="Subir o setor">▲</button>
                <button type="button" onClick={() => onMoverSetor(1)} aria-label={`Descer o setor ${setor}`} title="Descer o setor">▼</button>
              </span>
            )}
          </th><td colSpan={colunas - 1} />
        </tr>
      )}
      {!fechado && pessoas.map((p) => {
        const ts = turnosDe.get(p.chave)!;
        const feriados = feriadosPessoa?.get(p.chave);
        // Totais e avisos: só os dias em foco (na visão Mês, o mês do meio da tela)
        const tsFoco = ts.slice(foco[0], foco[1] + 1);
        const diasFoco = dias.slice(foco[0], foco[1] + 1);
        const trab = tsFoco.filter((t) => t.trabalha).length;
        const folgas = tsFoco.filter((t) => t.tipo === "folga" || t.codigo === "DM" || t.codigo === "FC" || t.codigo === "BH").length;
        const meusTodos = (avisos?.get(p.chave) ?? []).filter((a) => a.nivel !== "info" && a.dias.some((d) => diasFoco.includes(d)));
        // Um número por tipo de aviso (o mesmo aviso em vários dias conta uma vez)
        const meus = [...new Map(meusTodos.map((a) => [`${a.regra}|${a.titulo}`, a])).values()];
        const erros = meus.filter((a) => meusTodos.some((x) => x.regra === a.regra && x.titulo === a.titulo && x.nivel === "erro")).length;
        return (
          <tr key={p.chave} data-chave={p.chave}
            className={`pe-pessoa${organizar ? " organizando" : ""}${levando === p.chave ? " levando" : ""}${soltarEm && "chave" in soltarEm && soltarEm.chave === p.chave ? ` soltar-${soltarEm.lado}` : ""}`}>
            <th className="pe-nome" scope="row" onPointerDown={organizar ? (e) => pegar(e, p) : undefined}
              title={organizar ? "Segure e arraste para mudar de lugar"
                : [p.completo && p.completo !== p.nome ? `${p.nome} · ${p.completo}` : p.nome, p.equipe ? `Equipe ${p.equipe}` : "", p.cargo, p.obs ? `Observação: ${p.obs}` : "", p.hoje && dias.includes(agora) ? `Hoje: ${p.hoje.texto}` : "", ...meus.map((a) => `⚠ ${a.titulo}: ${a.texto}`)].filter(Boolean).join("\n")}>
              {organizar ? (
                <button className="pe-pega" aria-label={`Mover ${p.nome}: use as setas para cima e para baixo`}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                      e.preventDefault();
                      onMover?.(p.chave, e.key === "ArrowUp" ? -1 : 1);
                    }
                  }}>
                  <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" /><circle cx="3" cy="8" r="1.5" /><circle cx="9" cy="8" r="1.5" /><circle cx="3" cy="13" r="1.5" /><circle cx="9" cy="13" r="1.5" /></g></svg>
                </button>
              ) : p.hoje && dias.includes(agora) && <i className={`pe-agora ${p.hoje.classe}`} aria-label={`Hoje: ${p.hoje.texto}`} />}
              {p.equipe && <i className={`pe-equipe ${classeEquipe(p.equipe)}`} aria-label={`Equipe ${p.equipe}`}>{p.equipe[0]}</i>}
              {onAbrir && !organizar
                ? <button className="esc-pessoa pe-pessoa-botao" onClick={() => onAbrir(p.ficha ?? p.chave)} aria-label={p.nome}>{nomeCurto(p.nome, visao === "mes" ? 19 : 22)}</button>
                : <span className="esc-pessoa">{nomeCurto(p.nome, visao === "mes" ? 19 : 22)}</span>}
              {meus.length > 0 && <b className={`pe-avisos-n${erros ? " erro" : ""}`} aria-label={`${meus.length} avisos`}>{meus.length}</b>}
              {(p.cargo || p.obs) && <small className="pe-cargo">{p.obs && <em className="pe-obs">{p.obs}</em>}{p.cargo}</small>}
            </th>
            {dias.map((d, i) => {
              const t = ts[i];
              const dd = p.dias.get(d);
              const m = modo === "comparar" ? situacaoComparada(dd, t, d, agora) : modo === "planejada" ? { classe: "", texto: "" } : situacaoDo(dd, t, d, agora);
              const dow = diaSemana(d);
              const mes1 = visao === "mes" && d.endsWith("-01");
              const temAjuste = modo === "real" && !!dd?.batidas.some(ajustada);
              const av = avisoDia.get(`${p.chave}|${d}`);
              const avNivel = av && av.nivel !== "info" ? av.nivel : "";
              // Semana: horário numa linha e, embaixo, o que foi batido (ou o nome do turno, se ainda não chegou)
              const linhas = !t.trabalha ? (visao === "mes" ? t.linhas.slice(0, 1) : t.linhas)
                : t.split ? (visao === "mes" ? ["Split"] : t.linhas)
                : visao === "mes" ? [t.linhas[0].replace(/^0?(\d{1,2}):00$/, "$1h").replace(/^0?(\d{1,2}):(\d{2})$/, "$1h$2")]
                : visao === "semana" ? [t.posto ? `${t.linhas[0]}–${t.linhas[1]}` : t.horario, modo !== "planejada" && d <= agora && dd?.batidas.length ? dd.batidas.map((b) => b.hora).join(" · ")
                  : modo === "planejada" && t.intervalo ? `desc. ${t.intervalo}` : TEXTOS.pt.turnos[t.tipo]]
                : t.linhas;
              return (
                <td key={d} data-i={i}
                  className={`esc-c t-${t.tipo}${t.codigo && t.codigo !== "T" && t.codigo !== "F" ? ` c-${t.codigo}` : ""}${t.vazio ? " vazio" : ""}${dow === 0 ? " dom" : ""}${dow === 1 ? " seg" : ""}${mes1 ? " mes1" : ""}${d === agora ? " hoje" : ""}${d < agora ? " passado" : ""}${feriados?.has(d) ? " feriado" : ""}${m.classe ? ` ${m.classe}` : ""}${temAjuste ? " ajuste" : ""}${pintando && selecionada(p.chave, i) ? " selecionada" : ""}`}
                  onMouseEnter={(e) => mostrar(e.currentTarget, p, d, t)} onMouseLeave={(e) => sair(e.currentTarget)}
                  onClick={pintando ? undefined : (e) => mostrar(e.currentTarget, p, d, t)}
                  onPointerDown={pintando ? (e) => comecarPintura(e, p.chave, i) : undefined}
                  aria-label={`${dataBR(d)}: ${t.horario}${t.intervalo ? `, intervalo ${t.intervalo}` : ""}${m.texto ? `, ${m.texto}` : ""}${av ? `, ${av.lista.map((a) => a.titulo).join(", ")}` : ""}`}>
                  {linhas.map((x, k) => <span key={k} className={k ? "pe-sub" : ""}>{x}</span>)}
                  {t.posto && <i className="pe-posto" aria-hidden="true">{t.posto[0]}</i>}
                  {t.split && visao !== "mes" && <i className="pe-split" aria-hidden="true">S</i>}
                  {t.vem && t.trabalha && <i className="pe-vem" aria-hidden="true">{t.vem}</i>}
                  {m.classe && <i className={`pe-marca ${m.classe}`} aria-hidden="true" />}
                  {avNivel && <i className={`pe-alerta ${avNivel}`} aria-hidden="true" />}
                </td>
              );
            })}
            <td className="pe-tot">{trab}</td><td className="pe-tot">{folgas}</td>
            {colunasExtras.map((c) => (
              <td key={c.titulo} className={`pe-tot${c.detalhe ? " pe-tot-dica" : ""}`}
                onMouseEnter={c.detalhe ? (e) => mostrarColuna(e.currentTarget, p, c) : undefined}
                onMouseLeave={c.detalhe ? (e) => sair(e.currentTarget) : undefined}>{c.valor(p)}</td>
            ))}
          </tr>
        );
      })}
    </>
  );
}
