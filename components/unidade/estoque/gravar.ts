"use client";
import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { erroDoBanco } from "@/lib/erroDoBanco";
import { esquecer } from "../contexto";

/** Chama uma função que grava. Devolve o resultado, ou `undefined` com a mensagem em `erro`. Depois de gravar, as leituras (do estoque ou da unidade) são refeitas. */
export function useGravar() {
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const gravar = useCallback(async <T = unknown>(funcao: string, args: Record<string, unknown>): Promise<{ ok: T } | undefined> => {
    setIndo(true); setErro("");
    const { data, error } = await createClient().rpc(funcao, args).abortSignal(AbortSignal.timeout(30_000));
    setIndo(false);
    if (error) { setErro(erroDoBanco(error, "Não deu para gravar agora. Tente de novo em instantes.")); return undefined; }
    esquecer(funcao.startsWith("cmv_") ? "cmv_" : "unidade_");
    return { ok: data as T };
  }, []);
  return { gravar, indo, erro, setErro };
}
