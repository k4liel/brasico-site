// Feriados da escala pela cidade de cada casa (19/12/2026; supabase/feriados.sql). Antes era uma lista só, a de Tibau
// do Sul, para todas. O feriado que vale para uma pessoa num dia é o da cidade onde ela trabalha NAQUELE dia: a casa do
// empréstimo (CC, FL, SV, JP ou emprestado_para), senão a casa dela. Sem `feriados_por_local` (banco antigo), vale a
// lista única em todas as casas. Só contas, sem importar nada (os testes rodam este arquivo direto no node).

export type Feriado = { dia: string; nome?: string; esfera?: string };
// Chave = local do grupo da escala ("Cicchetti Pipa", "Cicchetti João Pessoa"…)
export type FeriadosPorLocal = Record<string, Feriado[]>;
// Dia → nome do feriado
export type DiasFeriado = Map<string, string>;
export type Feriados = {
  // Os feriados de uma casa (montados uma vez e guardados)
  doLocal: (local: string) => DiasFeriado;
  // Nome do feriado de um dia: procura na casa, depois em qualquer casa (a pessoa pode ter trabalhado em outra cidade)
  nome: (dia: string, local: string) => string | undefined;
  // É o nome de algum feriado, de qualquer casa?
  ehNome: (texto: string) => boolean;
};

const mapa = (lista: Feriado[]): DiasFeriado => new Map(lista.map((f) => [f.dia, f.nome || "Feriado"]));

export function montarFeriados(lista: Feriado[], porLocal?: FeriadosPorLocal | null): Feriados {
  const unica = mapa(lista);
  const guardados = new Map<string, DiasFeriado>();
  const doLocal = (local: string) => {
    const deLa = porLocal?.[local];
    if (!deLa) return unica;
    let m = guardados.get(local);
    if (!m) guardados.set(local, (m = mapa(deLa)));
    return m;
  };
  const todas = () => [...Object.keys(porLocal ?? {}).map(doLocal), unica];
  return {
    doLocal,
    nome: (dia, local) => doLocal(local).get(dia) ?? todas().find((m) => m.has(dia))?.get(dia),
    ehNome: (texto) => todas().some((m) => [...m.values()].includes(texto)),
  };
}

// A escala é lida em trechos de datas: fora do trecho fica o que havia, dentro vale o novo. Se uma das leituras veio sem
// a chave (o banco mudou com a página aberta), fica a lista única até recarregar a página, para não sumir feriado
export function juntarPorLocal(velho: FeriadosPorLocal | undefined, novo: FeriadosPorLocal | undefined, de: string, ate: string): FeriadosPorLocal | undefined {
  if (!velho || !novo) return undefined;
  const locais = [...new Set([...Object.keys(velho), ...Object.keys(novo)])];
  return Object.fromEntries(locais.map((l) => [l, [...(velho[l] ?? []).filter((f) => f.dia < de || f.dia > ate), ...(novo[l] ?? [])]]));
}

// Os feriados de uma pessoa: os da casa dela e, nos dias emprestados, os da cidade onde trabalha. Sem diferença, devolve
// a própria lista da casa (nada se monta de novo). casaDoDia é a de lib/escala/regras.ts
export function feriadosDaPessoa<D>(feriados: Feriados, casa: string, plano: Map<string, D>, casaDoDia: (d: D) => string | undefined): DiasFeriado {
  const daCasa = feriados.doLocal(casa);
  let dela: DiasFeriado | null = null;
  for (const [dia, d] of plano) {
    const onde = casaDoDia(d);
    if (!onde || onde === casa) continue;
    const nome = feriados.doLocal(onde).get(dia);
    if (nome === daCasa.get(dia)) continue;
    dela ??= new Map(daCasa);
    if (nome) dela.set(dia, nome);
    else dela.delete(dia);
  }
  return dela ?? daCasa;
}

const listar = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);
// Cabeçalho de um dia com as casas da tela: só o nome se vale em todas, senão o nome e onde vale; undefined = não é feriado
export function tituloDoDia(feriados: Feriados, locais: string[], dia: string): string | undefined {
  const onde = new Map<string, string[]>();
  for (const l of locais) {
    const nome = feriados.doLocal(l).get(dia);
    if (nome) onde.set(nome, [...(onde.get(nome) ?? []), l]);
  }
  if (!onde.size) return undefined;
  return [...onde].map(([nome, ls]) => (ls.length === locais.length ? nome : `${nome}: só ${listar(ls)}`)).join(" · ");
}
