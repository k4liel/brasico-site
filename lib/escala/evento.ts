// Escala de evento (12/12/2026, Let's Pipa; supabase/escala_evento.sql): as contas, sem tela (testes em
// tests/escala-evento.test.ts). Horas em minutos desde a 00:00 do dia do evento: o dia vai das 06:00 (dia_ini) até
// as 10:00 do dia seguinte (dia_fim = 2040), então um turno que vira a noite é um número só (22:00–07:30 = 1320–1890).

export type Evento = { id: string; nome: string; local: string; inicio: string; fim: string; dia_ini: number; dia_fim: number };
export type DiaEvento = { dia: string; titulo: string; festa_ini: number | null; festa_fim: number | null; obs: string };
export type Operacao = { id: number; nome: string; cor: string; local: string; publico: string; ordem: number };
export type Servico = { id: number; operacao_id: number; dia: string; ini: number; fim: number };
export type Vaga = { id: number; operacao_id: number; dia: string; funcao: string; ini: number; fim: number; quantidade: number; ordem: number; obs: string };
export type PessoaEvento = { id: number; nome: string; apelido: string; funcao: string; contato: string; cliente_id: number | null; pessoa_id: number | null; obs: string };
export type Turno = { id: number; vaga_id: number; pessoa_id: number; ini: number; fim: number; obs: string };
export type CasaDia = { pessoa: number; dia: string; codigo: string; entrada: string | null; saida: string | null };
export type DadosEvento = {
  evento: Evento; dias: DiaEvento[]; operacoes: Operacao[]; servicos: Servico[]; vagas: Vaga[];
  pessoas: PessoaEvento[]; turnos: Turno[]; casas: CasaDia[];
};

export const DESCANSO_MINIMO = 11 * 60; // interjornada (CLT, art. 66)

// Cores das operações (a mesma família de tons nos dois temas; CSS --ev-<cor>)
export const CORES: { id: string; nome: string }[] = [
  { id: "wel", nome: "Verde-água" }, { id: "bea", nome: "Azul" }, { id: "res", nome: "Laranja" }, { id: "rev", nome: "Dourado" },
  { id: "piz", nome: "Vermelho" }, { id: "cafe", nome: "Lilás" }, { id: "pre", nome: "Cinza" }, { id: "ros", nome: "Rosa" },
];

const DIA = 86400000;
export const somarDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DIA);
export function diasDoEvento(e: Pick<Evento, "inicio" | "fim">): string[] {
  const n = diasEntre(e.inicio, e.fim);
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => somarDias(e.inicio, i));
}
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const diaSemana = (d: string) => SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()];
export const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// 1890 → "07:30"
export function hm(min: number): string {
  const x = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
}
// 510 → "8h30"; 480 → "8h"
export function duracao(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}
// Horas trabalhadas: acima de 6 h desconta 1 h de intervalo; de 4 a 6 h, 15 min (CLT, art. 71)
export function liquido(ini: number, fim: number): number {
  const d = fim - ini;
  return d - (d > 360 ? 60 : d > 240 ? 15 : 0);
}
// "HH:MM" do campo de hora → minutos do dia do evento. Antes do começo do dia (06:00) é a madrugada seguinte; o fim
// que não passa do começo também (22:00 → 07:30 = 1320 → 1890).
export function lerHora(txt: string, diaIni = 360, depoisDe?: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(txt.trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  let v = h * 60 + mi;
  if (depoisDe != null) { while (v <= depoisDe) v += 1440; return v; }
  if (v < diaIni) v += 1440;
  return v;
}
export const passaMeiaNoite = (fim: number) => fim > 1440;

// Gente por hora num dia: o que as vagas pedem e quantos estão escalados, em cada hora cheia do dia do evento
export type Hora = { ini: number; precisa: number; escalados: number };
export function cobertura(dia: string, vagas: Vaga[], turnos: Turno[], ini: number, fim: number, ops?: Set<number>): Hora[] {
  const doDia = vagas.filter((v) => v.dia === dia && (!ops || ops.has(v.operacao_id)));
  const ids = new Set(doDia.map((v) => v.id));
  const ts = turnos.filter((t) => ids.has(t.vaga_id));
  const horas: Hora[] = [];
  for (let h = ini; h < fim; h += 60) {
    const cobre = (a: number, b: number) => a < h + 60 && b > h;
    horas.push({
      ini: h,
      precisa: doDia.reduce((s, v) => s + (cobre(v.ini, v.fim) ? v.quantidade : 0), 0),
      escalados: ts.filter((t) => cobre(t.ini, t.fim)).length,
    });
  }
  return horas;
}

// Quem está trabalhando num minuto do dia, quem chega e quem sai na hora que começa nele
export function naHora<T extends Turno>(turnosDoDia: T[], minuto: number) {
  return {
    trabalhando: turnosDoDia.filter((t) => t.ini <= minuto && t.fim > minuto),
    chegam: turnosDoDia.filter((t) => t.ini >= minuto && t.ini < minuto + 60),
    saem: turnosDoDia.filter((t) => t.fim > minuto && t.fim <= minuto + 60),
  };
}

// Turnos de uma pessoa na semana, em ordem, com o minuto absoluto (desde a 00:00 do 1º dia do evento)
export type TurnoAbs = Turno & { dia: string; a: number; b: number };
export function turnosDaPessoa(pessoa: number, turnos: Turno[], vagaPor: Map<number, Vaga>, inicio: string): TurnoAbs[] {
  return turnos.filter((t) => t.pessoa_id === pessoa && vagaPor.has(t.vaga_id)).map((t) => {
    const dia = vagaPor.get(t.vaga_id)!.dia, base = diasEntre(inicio, dia) * 1440;
    return { ...t, dia, a: base + t.ini, b: base + t.fim };
  }).sort((x, y) => x.a - y.a);
}

// Entre um turno e o seguinte: descanso curto (< 11 h) ou turnos que se cruzam (a pessoa em dois lugares)
export type Alerta = { tipo: "cruza" | "descanso"; antes: TurnoAbs; depois: TurnoAbs; minutos: number };
export function alertasDaPessoa(lista: TurnoAbs[]): Alerta[] {
  const out: Alerta[] = [];
  for (let i = 1; i < lista.length; i++) {
    const antes = lista[i - 1], depois = lista[i], gap = depois.a - antes.b;
    if (gap < 0) out.push({ tipo: "cruza", antes, depois, minutos: -gap });
    else if (gap > 0 && gap < DESCANSO_MINIMO) out.push({ tipo: "descanso", antes, depois, minutos: gap });
  }
  return out;
}

export const nomeCurto = (p: Pick<PessoaEvento, "nome" | "apelido">) => {
  if (p.apelido) return p.apelido;
  const partes = p.nome.trim().split(/\s+/);
  const t = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  return partes.length > 1 ? `${t(partes[0])} ${t(partes[partes.length - 1])}` : t(partes[0] ?? "");
};
export const iniciais = (p: Pick<PessoaEvento, "nome" | "apelido">) =>
  nomeCurto(p).split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
