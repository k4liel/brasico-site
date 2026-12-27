"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { endereco, type Onde, type Quem } from "@/lib/unidade/mapa";
import type { Porta } from "@/lib/portas";
import type { PainelUnidade } from "@/lib/unidade/tipos";

// O que toda parte da área recebe: a casa, a porta por onde se entrou e o painel (lido uma vez só, na moldura)
export type Area = {
  casa: string; porta: Porta;
  /** Papel na casa e as áreas em que conta */
  quem: Quem;
  painel: Leitura<PainelUnidade>;
  /** Texto que vem pronto do banco: na franquia, sem o nome do sistema */
  texto: (s: string) => string;
  link: (setor: string, parte: string) => { href: string; onClick: (e: MouseEvent) => void };
};
export const AreaContexto = createContext<Area | null>(null);
export const useArea = () => useContext(AreaContexto)!;

export const montarLink = (casa: string, ir: (o: Onde) => void) => (setor: string, parte: string) => {
  const o = { casa, setor, parte };
  return {
    href: endereco(o),
    // link de verdade: com ctrl, cmd, shift ou o botão do meio, o navegador faz o de sempre
    onClick: (e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); ir(o); },
  };
};

export type Leitura<T> = { dados?: T; erro?: "acesso" | "leitura"; lendo: boolean; reler: () => void };

// Sem sessão o banco também responde "sem acesso": aí recarrega, e a porteira do site leva ao login certo e traz de volta
async function porque(e: { code?: string }): Promise<"acesso" | "leitura"> {
  if (e.code !== "42501" && e.code !== "PGRST301" && e.code !== "PGRST303") return "leitura";
  const { data } = await createClient().auth.getSession();
  if (!data.session) { location.reload(); return "leitura"; }
  return e.code === "42501" ? "acesso" : "leitura";
}

const guardado = new Map<string, { dados: unknown; em: number }>(); // trocar de aba e voltar mostra na hora o que já veio
const ultima = new Map<string, number>(); // a leitura mais nova de cada pedido: resposta atrasada não passa por cima dela
let conta = 0;
const VELHO = 60_000;
/** Depois de gravar: o que foi lido por estas funções não vale mais, nem o que ainda está a caminho. */
export const esquecer = (comeco: string) => { for (const m of [guardado, ultima]) for (const k of m.keys()) if (k.startsWith(comeco)) m.delete(k); };

/** Lê uma função do banco. `pedido` nulo = não lê. O texto de erro do banco nunca vai para a tela: ela diz com as palavras dela. */
export function useLeitura<T>(funcao: string, pedido: Record<string, unknown> | null): Leitura<T> {
  const chave = pedido ? `${funcao}:${JSON.stringify(pedido)}` : "";
  const [estado, setEstado] = useState<{ chave: string; dados?: T; erro?: "acesso" | "leitura"; lendo: boolean }>(
    () => ({ chave, dados: guardado.get(chave)?.dados as T | undefined, lendo: !!chave && !guardado.has(chave) }));
  const atual = useRef(chave);
  atual.current = chave;
  const vez = useRef(0);

  const ler = useCallback(async () => {
    if (!chave) return;
    const args = JSON.parse(chave.slice(funcao.length + 1)), n = ++conta;
    ultima.set(chave, n);
    vez.current = n;
    setEstado((e) => ({ chave, dados: e.chave === chave ? e.dados : (guardado.get(chave)?.dados as T | undefined), lendo: true }));
    const { data, error } = await createClient().rpc(funcao, args).abortSignal(AbortSignal.timeout(30_000));
    if (!error && ultima.get(chave) === n) guardado.set(chave, { dados: data, em: Date.now() });
    const erro = error ? await porque(error) : undefined;
    if (atual.current !== chave || vez.current !== n) return; // a pessoa já pediu outro período, ou releu depois de gravar de novo
    // Falhou com algo na tela: fica o último que veio, com o aviso
    setEstado((e) => (error ? { ...e, chave, lendo: false, erro } : { chave, dados: data as T, lendo: false }));
  }, [chave, funcao]);

  useEffect(() => {
    const g = guardado.get(chave);
    if (g && Date.now() - g.em < VELHO) setEstado({ chave, dados: g.dados as T, lendo: false });
    else ler();
  }, [chave, ler]);

  // Na troca de período, o primeiro desenho ainda tem o estado do anterior
  const certo = estado.chave === chave ? estado : { chave, dados: guardado.get(chave)?.dados as T | undefined, lendo: !!chave };
  return { dados: certo.dados, erro: "erro" in certo ? certo.erro : undefined, lendo: certo.lendo, reler: ler };
}

const COMPLETO = 10 * 60_000;
/** O painel da casa: completo ao abrir e a cada 10 min; a cada minuto, com a aba à vista, só as vendas e a escala (1 ms no banco). */
export function usePainel(casa: string): Leitura<PainelUnidade> {
  const [e, setE] = useState<{ dados?: PainelUnidade; erro?: "acesso" | "leitura"; lendo: boolean }>({ lendo: true });
  const cheio = useRef(0);
  const ocupado = useRef(false);
  const ler = useCallback(async (leve: boolean) => {
    if (ocupado.current) return;
    ocupado.current = true;
    setE((v) => ({ ...v, lendo: true }));
    const { data, error } = await createClient().rpc("unidade_painel", { p_unidade: casa, p_leve: leve }).abortSignal(AbortSignal.timeout(30_000));
    ocupado.current = false;
    if (error) { const erro = await porque(error); return setE((v) => ({ ...v, lendo: false, erro })); }
    if (!leve) cheio.current = Date.now();
    setE((v) => ({ dados: { ...v.dados, ...(data as PainelUnidade) }, lendo: false }));
  }, [casa]);
  useEffect(() => {
    ler(false);
    const f = () => { if (document.visibilityState === "visible") ler(Date.now() - cheio.current < COMPLETO); };
    const t = setInterval(f, 60_000);
    document.addEventListener("visibilitychange", f);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", f); };
  }, [ler]);
  return { ...e, reler: useCallback(() => { ler(false); }, [ler]) };
}
