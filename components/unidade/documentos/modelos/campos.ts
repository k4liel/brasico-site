// O modelo é texto da Camila com lacunas entre colchetes: "Cargo: [ ]", "função de [cargo]". Aqui o texto vira lacunas com nome,
// para preencher num formulário de celular. A chave de cada uma (c0, c1…) é a posição no modelo, igual à tela dela: o que se
// grava aqui abre lá, e o contrário também.
export type BlocoModelo = { h?: string; p?: string; t?: string[][]; local?: unknown; ass?: string[] };
export type ModeloInteiro = { codigo: string; titulo: string; grupo: string; versao: string; orientacao: string | null; restrito: boolean; corpo: { subtitulo?: string; blocos?: BlocoModelo[] } | null };
export type Pessoa = { id: number; nome: string; cargo: string | null; setor: string | null; gestor: string | null; inicio_real: string | null; situacao_contratual: string; etapa: string };
export type Campos = Record<string, string>;
export type Lacuna = { k: string; rotulo: string; dica: string; /** CPF, banco e salário: só no papel */ soPapel: boolean; data: boolean; opcoes: string[]; antes: string };
export type Trecho = string | Lacuna;
export type Parte = { h: string } | { p: Trecho[] } | { cab: string[]; linhas: Trecho[][][] } | { local: Lacuna } | { ass: string[] };

const maiuscula = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
// "atestado / declaração / outro" é para escolher; "nome / cargo" é para escrever os dois. Só o começo diz qual é qual.
const ESCOLHA = /^(solicito|ciente|autorizo|localizado|advertência|atestado|acidente|continuidade|aberto|liberado|empregado \/|experiência \/|entrega inicial|dispensa|trabalhado|justificada|substituição|aprovados|crédito bancário)/;
const NO_PAPEL = /(CPF|Ag[eê]ncia|Conta|Banco|PIX|Sal[aá]rio)[^.[\]]{0,22}$/i;
const DATA = /^(data|admissão|nascimento|último dia|retorno previsto|início de vigência)\b|\bem( …)?$/i, NAO_DATA = / \/ | e |\(s\)|guardados|arquivados| por … /i;
const CURTAS: Record<string, string> = { a: "Até quando", em: "Em que data" };

export function lerModelo(blocos: BlocoModelo[]): Parte[] {
  let n = 0;
  const lacuna = (dica: string, rotulo: string, antes: string, soPapel = false): Lacuna => ({
    k: `c${n++}`, dica, rotulo: maiuscula(rotulo), antes, soPapel: soPapel || /\bCPF\b/.test(dica),
    data: /^data( real.*)?$/i.test(dica) || (!dica && DATA.test(rotulo) && !NAO_DATA.test(rotulo)), opcoes: ESCOLHA.test(dica) ? dica.split(" / ") : [],
  });
  const partir = (s: string, coluna?: string): Trecho[] => {
    const saida: Trecho[] = [];
    let i = 0;
    for (const m of s.matchAll(/\[([^\]]*)\]/g)) {
      const antes = s.slice(i, m.index), dica = m[1].trim();
      i = m.index + m[0].length;
      const frase = antes.split(/[.;]\s+/).pop()!.replace(/^[\s,.;]+/, "").trim();
      const nome = /^(.*):\s*(R\$)?$/.exec(frase)?.[1];
      const depois = s.slice(i).split(/[.,;:[]/)[0].trim().split(" ").slice(0, 4).join(" ");
      if (antes) saida.push(antes);
      saida.push(lacuna(dica, coluna ?? nome ?? (dica || CURTAS[frase] || `${frase} … ${depois}`.trim()), !coluna && nome === undefined && dica ? frase.split(", ").pop()! : "", NO_PAPEL.test(s.slice(Math.max(0, m.index - 30), m.index))));
    }
    if (i < s.length) saida.push(s.slice(i));
    return saida;
  };
  return blocos.flatMap((b): Parte[] => b.h ? [{ h: b.h }] : b.p ? [{ p: partir(b.p) }] : b.t ? [{ cab: b.t[0] ?? [], linhas: b.t.slice(1).map((l) => l.map((c, j) => partir(c, b.t![0]?.[j]))) }]
    : b.local ? [{ local: lacuna("data", "Data", "") }] : b.ass ? [{ ass: b.ass }] : []);
}

export const lacunasDe = (partes: Parte[]): Lacuna[] => partes.flatMap((p) => ("p" in p ? p.p : "linhas" in p ? p.linhas.flat(2) : "local" in p ? [p.local] : [])).filter((x): x is Lacuna => typeof x !== "string");
const NOME = /^(nome( completo)?( \/ (cpf|matrícula).*)?|colaborador( \/ matrícula)?|empregado\(a\))$/i;
export const pedePessoa = (partes: Parte[]) => partes.some((p) => ("ass" in p ? p.ass.some((a) => /colaborador|empregado|titular da imagem/i.test(a)) : "p" in p && p.p.some((l) => typeof l !== "string" && l.antes.length < 2 && NOME.test(l.rotulo))));

export const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
export const dataIso = (br: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(br) ? br.split("/").reverse().join("-") : "");

/** O que a ficha da pessoa já responde */
export function sabidos(partes: Parte[], p?: Pessoa | null): Campos {
  const c: Campos = {};
  if (p) for (const x of partes) if ("p" in x) for (const l of x.p) {
    if (typeof l === "string" || l.antes.length > 1 && !/função de$/.test(l.antes) && !/início em$/.test(l.antes)) continue;
    const r = l.rotulo.toLowerCase().replace(/ …$/, "");
    const v = NOME.test(r) ? p.nome
      : /^(cargo|função)$/.test(r) ? p.cargo : r === "setor" ? p.setor : /^(cargo|função) \/ setor$/.test(r) ? [p.cargo, p.setor].filter(Boolean).join(" / ")
      : /^gestor( responsável)?$/.test(r) ? p.gestor : /^(admissão( real)?|data real de admissão|admissão em)$/.test(r) ? p.inicio_real && dataBr(p.inicio_real) : null;
    if (v) c[l.k] = v;
  }
  return c;
}
/** O que vai para o banco: sem os vazios e sem o que é só do papel (se a tela dela já tinha guardado algo ali, fica como estava) */
export function gravaveis(partes: Parte[], campos: Campos, antes: Campos = {}): Campos {
  const so = new Set(lacunasDe(partes).filter((l) => l.soPapel).map((l) => l.k));
  return Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, so.has(k) ? antes[k] ?? "" : v.trim()]).filter(([, v]) => v));
}
export const iguais = (a: Campos, b: Campos) => { const t = (c: Campos) => JSON.stringify(Object.entries(c).filter(([, v]) => v).sort()); return t(a) === t(b); };
