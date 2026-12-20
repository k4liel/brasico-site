"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Capitulo, Dado, Grupo, Licenca, SituacaoLinha } from "@/lib/casas/tipos";

// Aonde ir na Ficha completa: um capítulo, uma linha, um grupo da contagem ou quem resolve
export type Ir = { capitulo?: Capitulo; linha?: string; grupo?: Grupo | "ok"; quem?: string };

export type DadoNovo = Pick<Dado, "valor" | "situacao" | "fonte" | "conferido_em" | "quem_resolve" | "interno">;
// Só os campos que unidade_licenca_salvar aceita: qualquer outro o banco recusa. Vazio ("") limpa o campo.
export type LicencaNova = Partial<Pick<Licenca, "nome" | "situacao" | "orgao" | "numero" | "detalhes" | "emitido_em" | "validade" | "renovar_ate"
  | "responsavel" | "proxima_acao" | "observacao" | "arquivo" | "exibir_no_local" | "fonte" | "ordem">> & { tipo?: "licenca" | "certidao" };
// O pedido saiu e a resposta não chegou: pode ter gravado ou não
export class SemResposta extends Error {}
export type Gravar = {
  dado: (campo: string, dado: DadoNovo) => Promise<void>;
  licenca: (dados: LicencaNova, id: number | null) => Promise<void>;
};

// O pontinho da situação. Vai sempre ao lado de um texto que diz a mesma coisa.
export function Ponto({ s }: { s: SituacaoLinha }) {
  return <i className={`cs-ponto cs-s-${s}`} aria-hidden="true" />;
}

export function Etiqueta({ s, children }: { s: SituacaoLinha; children: ReactNode }) {
  return <span className={`cs-etq cs-s-${s}`}>{children}</span>;
}

export function Seta() {
  return <svg className="cs-seta" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>;
}

export function Copiar({ texto, rotulo = "Copiar" }: { texto: string; rotulo?: string }) {
  const [deu, setDeu] = useState<boolean | null>(null); // null = ninguém clicou há pouco
  const relogio = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const copiar = async () => {
    const certo = await navigator.clipboard.writeText(texto).then(() => true, () => false);
    setDeu(certo);
    clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setDeu(null), certo ? 1800 : 4000);
  };
  return <button type="button" className={`cs-copiar${deu ? " feito" : ""}`} onClick={copiar} aria-live="polite">{deu === null ? rotulo : deu ? "Copiado" : "Não copiou"}</button>;
}

// Largura do elemento, acompanhando a tela: os gráficos se desenham no tamanho certo em vez de esticar o texto.
// Medida antes de a tela aparecer: senão o Painel, que espera a largura para repartir os blocos, piscava vazio
export function useLargura<T extends Element>(ref: RefObject<T | null>): number {
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setLargura(Math.round(el.getBoundingClientRect().width));
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref]);
  return largura;
}
