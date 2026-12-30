"use client";
import { useEffect, useRef, useState } from "react";

// Fechar uma gaveta de editar sem perder o digitado. Quem abre põe uma entrada no histórico (abrirNoHistorico): toda saída passa
// por ela, e o botão da tela faz o mesmo caminho do Voltar do navegador.
export const abrirNoHistorico = () => history.pushState({ casasLinha: history.state?.casasLinha }, "");

export function useSaida(mudou: boolean, salvando: boolean, aoFechar: (salvo?: string) => void) {
  const [saindo, setSaindo] = useState(false); // mudou e quis sair: a gaveta pergunta
  const saida = useRef<{ nome?: string } | null>(null);
  const sair = (nome?: string) => { saida.current = { nome }; history.back(); };
  const fechar = () => { if (salvando) return; if (mudou) setSaindo(!saindo); else sair(); };
  const aoVoltar = useRef(() => {});
  aoVoltar.current = () => {
    if (saida.current || !(mudou || salvando)) return aoFechar(saida.current?.nome);
    abrirNoHistorico(); // ainda há o que salvar: fica e pergunta
    if (!salvando) setSaindo(true);
  };
  useEffect(() => {
    // Antes de todos os outros: a página embaixo não mudou de lugar e não precisa reagir
    const f = (e: PopStateEvent) => { e.stopImmediatePropagation(); aoVoltar.current(); };
    addEventListener("popstate", f, true);
    return () => removeEventListener("popstate", f, true);
  }, []);
  useEffect(() => {
    if (!mudou) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", f);
    return () => removeEventListener("beforeunload", f);
  }, [mudou]);
  return { saindo, setSaindo, sair, fechar };
}
