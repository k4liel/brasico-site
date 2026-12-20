// Lê o horário escrito na ficha ("Segunda a quinta: 18h às 23h") para desenhar a semana. Na dúvida devolve null: a tela
// mostra o texto, nunca um desenho errado.
// @ts-ignore o node dos testes exige o .ts no import e o tsc deste projeto reclama dele; os tipos valem do mesmo jeito
import { maiuscula, semAcento } from "./formato.ts";

export type Faixa = { de: number; ate: number; servico: string | null }; // horas decimais; depois da meia-noite passa de 24
export type DiaSemana = { nome: string; linhas: Faixa[] };

const NOMES = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
const DIA = "(?:(?:segunda|terca|quarta|quinta|sexta)s?(?:[- ]feiras?)?|sabados?|domingos?|(?:seg|ter|qua|qui|sex|sab|dom)(?![a-z]))";
const PARTE = `(?:aos? |as |de |da |do |nos? |nas? )?(?:${DIA}(?: ?(?:a|ate|-|–) ?(?:a )?${DIA})?|fi(?:m|ns) de semana|dias uteis)`;
const DIAS = new RegExp(`^(?:todos os dias|diariamente|todo dia|${PARTE}(?:(?:, ?| e )${PARTE})*)`);
const HORA = "(?:meia[- ]noite|meio[- ]dia|\\d{1,2}(?: ?(?:horas?|hs?)(?![a-z])| ?h ?\\d{2}(?: ?min)?|:\\d{2}(?: ?h)?)?)";
const FAIXA = new RegExp(`^(.*?)(?:(?:^|(?<= ))(?:das?|de|do) )?(${HORA}) ?(?:as|a|ate(?: as?| o)?|ao|-|–) ?(${HORA})(?=$|[ ,;/])(?: ?\\(([^)\\d]+)\\))?`);
// Palavras que mudam o sentido da frase: com elas não dá para desenhar
const DUVIDA = new RegExp(`\\b(?:exceto|menos|salvo|so|apenas|somente|feriados?|nao|fecha\\w*|abre|ultim\\w+|partir|antes|depois|reservas?|verao|inverno|temporada|${DIA})\\b`);

const indice = (d: string) => ["seg", "ter", "qua", "qui", "sex", "sab", "dom"].indexOf(d.slice(0, 3));

function lerDias(texto: string): number[] {
  if (/^(todos|diaria|todo)/.test(texto)) return [0, 1, 2, 3, 4, 5, 6];
  const dias = new Set<number>();
  for (const [parte, de, ate] of texto.matchAll(new RegExp(`fi(?:m|ns) de semana|dias uteis|(${DIA})(?: ?(?:a|ate|-|–) ?(?:a )?(${DIA}))?`, "g"))) {
    if (!de) { (parte.startsWith("fi") ? [5, 6] : [0, 1, 2, 3, 4]).forEach((d) => dias.add(d)); continue; }
    const fim = indice(ate ?? de);
    // "sexta a segunda" dá a volta na semana
    for (let d = indice(de); ; d = (d + 1) % 7) { dias.add(d); if (d === fim) break; }
  }
  return [...dias];
}

function lerHora(t: string): number | null {
  if (t.startsWith("meia")) return 0;
  if (t.startsWith("meio")) return 12;
  const [h, m = 0] = (t.match(/\d+/g) ?? []).map(Number);
  return h <= 24 && m < 60 ? h + m / 60 : null;
}

// "café da manhã das 7h às 10h30 e serviço das 11h às 22h". `original` tem o mesmo tamanho, com os acentos
function lerFaixas(texto: string, original: string, padrao: string | null): Faixa[] | null {
  const faixas: Faixa[] = [];
  let i = 0;
  while (i < texto.length) {
    const m = FAIXA.exec(texto.slice(i));
    if (!m) return null;
    const de = lerHora(m[2]), ate = lerHora(m[3]);
    if (de === null || ate === null || de === 24 || de === ate) return null;
    const antes = m[1].replace(/^\s+|[\s:,]+$/g, ""), depois = m[4]?.trim();
    const onde = texto.indexOf(antes, i), nome = antes || depois || "";
    if (/\d/.test(nome) || nome.length > 40 || DUVIDA.test(nome)) return null;
    const servico = antes ? original.slice(onde, onde + antes.length) : depois ? original.slice(texto.indexOf(m[4], i)).slice(0, m[4].length).trim() : null;
    faixas.push({ de, ate: ate > de ? ate : ate + 24, servico: servico ? maiuscula(servico) : padrao });
    i += m[0].length;
    const ligacao = /^ ?(?:, ?e |[,;/] ?|e )/.exec(texto.slice(i));
    if (i < texto.length && !ligacao) return null;
    i += ligacao?.[0].length ?? 0;
    if (ligacao && i >= texto.length) return null;
  }
  return faixas.length ? faixas : null;
}

export function lerSemana(texto: string | null): DiaSemana[] | null {
  const linhas = (texto ?? "").split(/\n|;\s*|\.\s+(?=\p{Lu})/u).map((l) => l.normalize("NFC").replace(/\s+/g, " ").trim().replace(/\.$/, "")).filter(Boolean);
  if (!linhas.length) return null;
  const semana: DiaSemana[] = NOMES.map((nome) => ({ nome, linhas: [] }));
  for (let original of linhas) {
    let plano = semAcento(original), servico: string | null = null;
    if (plano.length !== original.length) return null;
    // "Jantar: todos os dias, 18h às 23h": o serviço vem antes dos dias
    const antes = /^([^:\d]+): ?/.exec(plano);
    if (antes && !DIAS.test(plano)) {
      if (DUVIDA.test(antes[1]) || antes[1].length > 40) return null;
      servico = maiuscula(original.slice(0, antes[1].length).trim());
      plano = plano.slice(antes[0].length); original = original.slice(antes[0].length);
    }
    const d = DIAS.exec(plano);
    // Só o horário, sem dizer os dias nem o serviço, não basta
    if (!d && !servico) return null;
    const dias = d ? lerDias(d[0]) : [0, 1, 2, 3, 4, 5, 6];
    const pulo = d ? d[0].length + /^ ?[:,\-–]? ?/.exec(plano.slice(d[0].length))![0].length : 0;
    const corpo = plano.slice(pulo);
    if (/^(?:fechad[oa]|nao abre|folga)$/.test(corpo)) { if (servico) return null; continue; }
    const faixas = lerFaixas(corpo, original.slice(pulo), servico);
    if (!faixas) return null;
    for (const x of dias) semana[x].linhas.push(...faixas.map((f) => ({ ...f })));
  }
  for (const x of semana) {
    x.linhas.sort((a, b) => a.de - b.de);
    // A mesma hora duas vezes no mesmo dia, sem dizer que são serviços diferentes: o texto se contradiz
    if (x.linhas.some((f, i) => i > 0 && f.de < x.linhas[i - 1].ate && f.servico === x.linhas[i - 1].servico)) return null;
  }
  return semana.some((x) => x.linhas.length) ? semana : null;
}
