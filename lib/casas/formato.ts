// Como a página Casas escreve dinheiro, números e datas. Só contas, sem importar nada (os testes rodam direto no node).
// Data "AAAA-MM-DD" é lida como está, sem fuso (não cai um dia); momento com hora é levado para o horário de Fortaleza.

const ESPACO = "\u00a0"; // não deixa o R$ sozinho no fim da linha
const ZONA = "America/Fortaleza";
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// Sem centavos por padrão; reais(n, true) para o valor exato
export const reais = (n: number, centavos = false) => `${n < 0 ? "-" : ""}R$${ESPACO}${numero(Math.abs(n), centavos ? 2 : 0, centavos ? 2 : 0)}`;

// 1654645 → "1,65 mi"; 399944 → "399,9 mil"; 950 → "950". Sem o R$, para quem já o mostra ao lado
export function reaisCurto(n: number): string {
  const v = Math.abs(n), sinal = n < 0 ? "-" : "";
  if (v >= 999_950) return `${sinal}${numero(v / 1e6, v < 1e7 ? 2 : 1)}${ESPACO}mi`;
  if (v >= 1000) return `${sinal}${numero(v / 1000, 1)}${ESPACO}mil`;
  return sinal + numero(v, 0);
}

// Criar o formatador é caro e uma ficha usa centenas: cada um é criado uma vez só
const formatos = new Map<string, Intl.NumberFormat>();
export function numero(n: number, casas = 2, minimo = 0): string {
  const chave = `${casas} ${minimo}`, f = formatos.get(chave) ?? new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: minimo });
  formatos.set(chave, f);
  return f.format(n);
}
const DIA_LOCAL = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONA });
const HORA_LOCAL = new Intl.DateTimeFormat("pt-BR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit" });

// O dia (AAAA-MM-DD) de uma data ou de um momento, no horário de Fortaleza
export const soDia = (iso: string) => (iso.length <= 10 ? iso : DIA_LOCAL.format(new Date(iso)));
export const hora = (iso: string) => HORA_LOCAL.format(new Date(iso));

export const dia = (iso: string) => soDia(iso).split("-").reverse().join("/");
export const diaCurto = (iso: string) => dia(iso).slice(0, 5);
export const mesNome = (iso: string) => MESES[+soDia(iso).slice(5, 7) - 1] ?? "";
export const mesCurto = (iso: string) => mesNome(iso).slice(0, 3);

export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(soDia(ate)) - Date.parse(soDia(de))) / 86_400_000);
// 12 meses adiante, contados do mesmo jeito nas duas visões
export const umAnoDepois = (iso: string) => { const d = new Date(`${soDia(iso)}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); };
export function quando(iso: string, hoje: string): string {
  const n = diasEntre(hoje, iso);
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  if (n === -1) return "ontem";
  return n > 0 ? `daqui a ${numero(n)} dias` : `há ${numero(-n)} dias`;
}

export const cnpj = (s: string) => (/^\d{14}$/.test(s) ? s.replace(/(..)(...)(...)(....)(..)/, "$1.$2.$3/$4-$5") : s);

// pl(1, "casa", "casas") → "1 casa"; pl(3, …) → "3 casas"
export const pl = (n: number, um: string, varios: string) => `${numero(n)} ${n === 1 ? um : varios}`;

// ["a", "b", "c"] → "a, b e c"
export const juntar = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// Para comparar e buscar: sem acento, minúsculas, espaços comuns
export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s/g, " ").toLowerCase();
