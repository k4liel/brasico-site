"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CasaResumo, Ficha, Licenca } from "@/lib/casas/tipos";
import { SemResposta, type DadoNovo, type LicencaNova } from "./ui";

// A leitura e a gravação da página Casas: a lista das casas e a ficha de cada uma, guardadas enquanto a página está aberta.

export type Guardada = { ficha?: Ficha; em: number; lendo: boolean; erro?: "acesso" | "leitura"; salvou?: boolean }; // salvou: gravou e ainda não releu
type ListaLida = { casas?: CasaResumo[]; em: number; erro: boolean };
export type Previa = { lista: CasaResumo[]; fichas: Record<string, Ficha> };

class ErroDeLeitura extends Error {
  constructor(texto: string, public acesso = false, public semResposta = false) { super(texto); }
}

export async function pedir<T>(funcao: string, dados: object = {}): Promise<T> {
  const { data, error } = await createClient().rpc(funcao, dados).abortSignal(AbortSignal.timeout(30_000));
  if (!error) return data as T;
  // O banco explica em português o que recusou; o resto (rede, tempo esgotado) vem em inglês
  if (/permission denied|JWT/i.test(error.message)) throw new ErroDeLeitura("O seu acesso expirou. Recarregue a página e entre de novo.");
  if (error.code === "P0001" || error.code === "42501") throw new ErroDeLeitura(error.message, error.code === "42501");
  throw new ErroDeLeitura("Não deu para falar com o Brasico agora. Confira a internet e tente de novo.", false, !/^(PGRST\w+|[0-9A-Z]{5})$/.test(error.code ?? ""));
}
// Gravando, resposta que não chegou não quer dizer que não gravou
export const gravando = (funcao: string, dados: object) => pedir(funcao, dados).then(() => {}, (e) => {
  throw e instanceof ErroDeLeitura && e.semResposta ? new SemResposta("Não deu para confirmar se salvou. Atualize a ficha e confira antes de tentar de novo.") : e;
});

const espera = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

function fonte(previa?: Previa) {
  if (previa) return {
    lista: async () => previa.lista,
    ficha: async (casa: string) => { const f = previa.fichas[casa]; if (!f) throw new ErroDeLeitura("Sem exemplo desta casa", true); return f; },
    dado: () => espera(500),
    licenca: () => espera(500),
  };
  return {
    lista: () => pedir<CasaResumo[]>("unidades_fichas_lista"),
    ficha: (casa: string) => pedir<Ficha>("unidade_ficha", { p_unidade: casa }),
    dado: (casa: string, campo: string, d: DadoNovo) => gravando("unidade_dado_salvar", {
      p_unidade: casa, p_campo: campo, p_valor: d.valor, p_situacao: d.situacao, p_fonte: d.fonte,
      p_conferido_em: d.conferido_em || null, p_quem_resolve: d.quem_resolve, p_interno: d.interno,
    }),
    licenca: (casa: string, dados: object, id: number | null) => gravando("unidade_licenca_salvar", { p_unidade: casa, p_dados: dados, p_id: id }),
  };
}

// O que acabou de ser gravado entra na ficha da tela na hora: se a releitura falhar, ninguém vê nem reedita o texto velho
const semVazio = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" ? null : v])) as T;
export const comDado = (f: Ficha, campo: string, d: DadoNovo): Ficha => ({ ...f, dados: f.dados?.map((x) => (x.campo === campo ? { ...x, ...semVazio(d) } : x)) });
export function comLicenca(f: Ficha, novos: LicencaNova, id: number | null): Ficha {
  const trocar = (ls: Licenca[]) => ls.map((l) => (id !== null && l.id === id && !l.automatica ? { ...l, ...semVazio(novos) } as Licenca : l));
  return { ...f, ...(f.licencas && { licencas: { ...f.licencas, lista: trocar(f.licencas.lista) } }), ...(f.fiscal && { fiscal: { ...f.fiscal, certidoes: trocar(f.fiscal.certidoes) } }) };
}

export function useDados(previa?: Previa) {
  const origem = useMemo(() => fonte(previa), [previa]);
  const [lista, setLista] = useState<ListaLida>({ casas: previa?.lista, em: 0, erro: false });
  const [guardadas, setGuardadas] = useState<Record<string, Guardada>>(() =>
    Object.fromEntries(Object.entries(previa?.fichas ?? {}).map(([id, ficha]) => [id, { ficha, em: Infinity, lendo: false }])));
  const emCurso = useRef<Record<string, Promise<void>>>({});

  const lerLista = useCallback((): Promise<void> => (emCurso.current["*"] ??= origem.lista().then(
    (casas) => setLista({ casas: casas ?? [], em: Date.now(), erro: false }),
    () => setLista((l) => ({ ...l, erro: true })),
  ).finally(() => { delete emCurso.current["*"]; })), [origem]);

  // Cada resposta cai na casa que a pediu, mesmo que a pessoa já esteja em outra. `denovo` (depois de gravar, ou no
  // botão Atualizar) descarta a leitura em andamento, que pode ser de antes da mudança.
  const lerFicha = useCallback((casa: string, denovo = false): Promise<void> => {
    if (casa in emCurso.current && !denovo) return emCurso.current[casa];
    const mudar = (g: Partial<Guardada>) => setGuardadas((t) => ({ ...t, [casa]: { ...(t[casa] ?? { em: 0, lendo: false }), ...g } }));
    const aqui: Promise<void> = origem.ficha(casa).then(
      (ficha): Partial<Guardada> => ({ ficha, em: Date.now(), erro: undefined, salvou: false }),
      (e): Partial<Guardada> => ({ erro: e instanceof ErroDeLeitura && e.acesso ? "acesso" : "leitura" }),
    ).then((g) => {
      if (emCurso.current[casa] !== aqui) return;
      delete emCurso.current[casa];
      mudar({ ...g, lendo: false });
    });
    emCurso.current[casa] = aqui;
    mudar({ lendo: true });
    return aqui;
  }, [origem]);

  const salvar = useCallback(async (casa: string, gravacao: Promise<void>, mudar: (f: Ficha) => Ficha) => {
    await gravacao;
    setGuardadas((t) => (t[casa]?.ficha ? { ...t, [casa]: { ...t[casa], ficha: mudar(t[casa].ficha), salvou: !previa } } : t));
    if (!previa) lerFicha(casa, true);
  }, [previa, lerFicha]);

  return { origem, lista, guardadas, lerLista, lerFicha, salvar };
}
