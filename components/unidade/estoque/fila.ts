"use client";
import { createClient } from "@/lib/supabase/client";
import { erroDoBanco } from "@/lib/erroDoBanco";
import { esquecer } from "../contexto";

// O que foi contado e ainda não chegou ao banco, por pessoa e contagem. Fica no aparelho (sem rede na câmara, login vencido,
// página fechada, outra pessoa no mesmo celular) e nada sai daqui calado: ou o banco gravou, ou alguém escolheu descartar.
export type Contado = { quantidade: number | null; conta: string | null; visto: string | null };
export type NaFila = Contado & {
  enviado?: (number | null)[]; // já foi mandado e a resposta não voltou: se aparecer no banco, é da própria pessoa
  outro?: Contado;             // outra pessoa contou diferente
  motivo?: string;             // o banco recusou este número
  texto?: string;              // digitado, mas não dá para entender
};
export type Fila = Record<string, NaFila>;
/** Não sobe sozinho: espera a pessoa olhar */
export const parado = (x?: NaFila) => !!x && (!!x.outro || x.motivo !== undefined || x.texto !== undefined);
/** vazia = nada mais para subir; rede, login e acesso = parou, tudo continua guardado; fechada = a contagem não aceita mais números */
export type Fim = "vazia" | "rede" | "login" | "acesso" | "fechada";

const PRE = "un-contagem-";
const memoria = new Map<string, string>(); // só quando o aparelho não deixa guardar
let quem = ""; // de quem são os números desta página; se o login vencer, continuam sendo dela
export const quemConta = () => quem;
async function sessao(): Promise<{ id?: string; fim: Fim }> {
  const { data, error } = await createClient().auth.getSession();
  if (data.session) return { id: data.session.user.id, fim: "vazia" };
  return { fim: error?.name === "AuthRetryableFetchError" || !navigator.onLine ? "rede" : "login" };
}
export async function descobrirQuem(): Promise<string> { if (!quem) quem = (await sessao()).id ?? ""; return quem; }

const chave = (id: string) => `${PRE}${quem}:${id}`;
const guardado = (k: string) => { const m = memoria.get(k); if (m !== undefined) return m; try { return localStorage.getItem(k); } catch { return null; } };
const ler = (k: string): Fila => { try { return JSON.parse(guardado(k) ?? "{}"); } catch { return {}; } };
export const lerFila = (id: string): Fila => ler(chave(id));
export function porNaFila(id: string, muda: (f: Fila) => void): Fila {
  const f = lerFila(id), k = chave(id);
  muda(f);
  try { if (Object.keys(f).length) localStorage.setItem(k, JSON.stringify(f)); else localStorage.removeItem(k); memoria.delete(k); } catch { memoria.set(k, JSON.stringify(f)); }
  return f;
}
export const esvaziar = (id: string) => porNaFila(id, (f) => { for (const k of Object.keys(f)) delete f[k]; });
const chaves = () => { let k: string[] = []; try { k = Object.keys(localStorage); } catch {} return [...new Set([...k, ...memoria.keys()])].filter((x) => x.startsWith(PRE) && Object.keys(ler(x)).length > 0); };
const minha = (k: string) => !!quem && k.startsWith(`${PRE}${quem}:`);
const contagem = (k: string) => k.slice(k.lastIndexOf(":") + 1);
export const contagensNaFila = (): string[] => chaves().filter(minha).map(contagem);
/** Contagens com números guardados aqui por outro login */
export const contagensDeOutros = (): string[] => chaves().filter((k) => !minha(k)).map(contagem);

type Ouvinte = (item: string, v: Contado, meu: boolean) => void;
const ouvintes = new Map<string, Set<Ouvinte>>();
/** Avisa a cada número que o banco respondeu, quem quer que tenha começado a subida (`meu` = saiu deste aparelho). Devolve como parar de ouvir. */
export function ouvirFila(id: string, f: Ouvinte): () => void {
  const o = ouvintes.get(id) ?? new Set<Ouvinte>();
  ouvintes.set(id, o.add(f));
  return () => { o.delete(f); };
}

const subindo = new Map<string, Promise<Fim>>();
/** Um número por vez, na ordem, e uma aba por vez. */
export function subirFila(id: string): Promise<Fim> {
  const ja = subindo.get(id);
  if (ja) return ja;
  const p = (navigator.locks ? navigator.locks.request(chave(id), () => subirTudo(id)).then((f) => f) : subirTudo(id)).catch((): Fim => "rede").finally(() => subindo.delete(id));
  subindo.set(id, p);
  return p;
}
async function subirTudo(id: string): Promise<Fim> {
  for (;;) {
    if (!Object.values(lerFila(id)).some((x) => !parado(x))) return "vazia";
    const s = await sessao();
    if (s.id !== quem) return s.id ? "login" : s.fim; // outra pessoa entrou neste aparelho: os números não são dela
    const [item, x] = Object.entries(lerFila(id)).find(([, e]) => !parado(e)) ?? [];
    if (!item || !x) return "vazia";
    porNaFila(id, (f) => { f[item] = { ...x, enviado: [...new Set([...(x.enviado ?? []), x.quantidade])] }; });
    let r: { data: unknown; error: { code?: string; message: string } | null };
    try { r = await createClient().rpc("cmv_contar", { p_contagem: id, p_item: item, p_quantidade: x.quantidade, p_conta: x.conta, p_visto: x.visto }).abortSignal(AbortSignal.timeout(15_000)); } catch { return "rede"; }
    const e = r.error;
    if (e) {
      // sem sessão o banco responde "permission denied"; sem acesso, com as palavras dele. Nenhum dos dois é recusa do número.
      if (e.code === "PGRST301" || e.code === "PGRST303" || (e.code === "42501" && /^permission denied/i.test(e.message))) return "login";
      if (e.code === "42501") return "acesso";
      if (e.code === "P0001" && /já foi concluída/.test(e.message)) return "fechada";
      if (!/^(P0001|22|23)/.test(e.code ?? "")) return "rede";
    }
    const d = r.data as (Contado & { conflito?: boolean }) | null;
    const v: Contado = { quantidade: d?.quantidade ?? null, conta: d?.conta ?? null, visto: d?.visto ?? null };
    // o banco tem um número que saiu daqui e cuja resposta se perdeu
    const eraMeu = !!d?.conflito && !!x.enviado?.includes(v.quantidade);
    porNaFila(id, (f) => {
      const a = f[item];
      if (!a) return;
      const mudou = parado(a) || a.quantidade !== x.quantidade || a.conta !== x.conta; // a pessoa mexeu enquanto este subia
      const limpo: NaFila = { ...a, enviado: undefined };
      if (e) f[item] = mudou ? limpo : { ...limpo, motivo: erroDoBanco(e, "O banco não aceitou este número.") };
      else if (eraMeu) f[item] = { ...limpo, visto: v.visto };
      else if (d?.conflito) f[item] = mudou ? limpo : { ...limpo, outro: v };
      else if (mudou) f[item] = { ...limpo, visto: v.visto };
      else delete f[item];
    });
    esquecer("cmv_");
    if (!e) for (const f of ouvintes.get(id) ?? []) f(item, v, !d?.conflito || eraMeu);
  }
}
