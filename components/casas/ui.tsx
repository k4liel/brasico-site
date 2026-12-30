"use client";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Assunto } from "@/lib/casas/assuntos";
import type { Dado, Licenca, SituacaoLinha } from "@/lib/casas/tipos";

// Aonde ir dentro da casa: um assunto, com uma linha para mostrar ou o nome de quem resolve (no Resumo)
export type Ir = { assunto: Assunto; linha?: string; quem?: string };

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

// Ctrl, Shift ou Alt no clique: abrir em outra aba continua funcionando
export const cliqueComum = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

// Numa faixa que rola de lado, traz o item escolhido para o meio
export function aVista(ul: HTMLElement | null) {
  const li = ul?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
  if (!ul || !li || ul.scrollWidth <= ul.clientWidth) return;
  ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
}
