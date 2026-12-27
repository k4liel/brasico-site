"use client";
import { useCallback, useMemo } from "react";
import { useArea, useLeitura, type Leitura } from "./contexto";
import { useGravar } from "./estoque/gravar";

// Equipe, checklists, documentos e fornecedores moram na área da Camila (op_joao_pessoa). Aqui se chama a MESMA função dela (api_*),
// pela porta unidade_area (supabase/unidade_franquia.sql): o que muda aqui aparece nas telas dela, e o contrário também.

/** Lê uma função api_* da casa. `args` nulo = não lê. */
export function useParte<T>(funcao: string, args: Record<string, unknown> | null = {}): Leitura<T> {
  const { casa } = useArea();
  const chave = args && JSON.stringify(args);
  return useLeitura<T>("unidade_area", useMemo(() => (chave ? { p_unidade: casa, p_funcao: funcao, p_args: JSON.parse(chave) } : null), [casa, funcao, chave]));
}
/** Grava por uma função api_*. Devolve `{ ok }` ou `undefined`, com a mensagem em `erro`. */
export function useGravarParte() {
  const { casa } = useArea();
  const g = useGravar();
  const { gravar: bruto } = g;
  const gravar = useCallback(<T = unknown>(funcao: string, args: Record<string, unknown>) => bruto<T>("unidade_area", { p_unidade: casa, p_funcao: funcao, p_args: args }), [bruto, casa]);
  return { ...g, gravar };
}
