// Números e datas da área da unidade. Datas são texto "AAAA-MM-DD": as contas usam UTC para não pular dia.
const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { ...o, timeZone: "UTC" });
const semPonto = (s: string) => s.replace(/\./g, "");

/** R$ sem centavos; com `centavos`, até R$ 10 mil mostra os centavos. */
export const reais = (v: number | null | undefined, centavos = false) =>
  v == null ? "–" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: centavos && Math.abs(v) < 10_000 ? 2 : 0, minimumFractionDigits: centavos && Math.abs(v) < 10_000 ? 2 : 0 });
export const inteiro = (v: number) => Math.round(v).toLocaleString("pt-BR");
export const quantidade = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
export const parte = (v: number, total: number) => (total > 0 ? `${((v / total) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "–");

/** sáb 19 */
export const diaSemana = (d: string) => semPonto(f({ weekday: "short" }).format(utc(d)));
export const diaNumero = (d: string) => String(utc(d).getUTCDate());
/** 19/12 */
export const diaMes = (d: string) => f({ day: "2-digit", month: "2-digit" }).format(utc(d));
/** Domingo, 20 de dezembro */
export const diaPorExtenso = (d: string) => { const s = f({ weekday: "long", day: "numeric", month: "long" }).format(utc(d)); return s[0].toUpperCase() + s.slice(1); };
/** dezembro de 2026 */
export const mesPorExtenso = (d: string) => f({ month: "long", year: "numeric" }).format(utc(d));

export const somarDias = (d: string, n: number) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const diasEntre = (de: string, ate: string) => Math.round((utc(ate).getTime() - utc(de).getTime()) / 86400_000);
export const inicioDoMes = (d: string) => `${d.slice(0, 7)}-01`;
export const fimDoMes = (d: string) => { const x = utc(inicioDoMes(d)); x.setUTCMonth(x.getUTCMonth() + 1, 0); return x.toISOString().slice(0, 10); };
export const somarMeses = (d: string, n: number) => { const x = utc(inicioDoMes(d)); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
export const hojeFortaleza = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
/** 21:30, no relógio de Fortaleza */
export const horaDe = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e", "com", "ao", "na", "no", "a", "o", "em", "para"]);
/** O caixa e as notas escrevem em MAIÚSCULAS: "RAVIOLI PECORINO" → "Ravioli Pecorino" */
export const nomeBonito = (s: string) => s.trim().toLowerCase().split(/\s+/).map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");

/** No endereço da franquia o sistema não tem nome: os textos que o banco escreve para os administradores dizem "o Brasico". Nome de empresa (Brasico1010) fica. */
export const semNomeDoSistema = (s: string) => s.replace(/\bBrasico\b(?!\d)/g, "sistema");
