"use client";

// Casas que a pessoa logada não vê (acessos_casas_ocultas, supabase/casas_ocultas.sql). Quem trava é o banco: as linhas da casa
// nem chegam ao site. Isto só tira os nomes que estão escritos no código (abas, filtros, listas). Vazio para quase todo mundo.
import { useEffect, useState } from "react";
import type { createClient } from "@/lib/supabase/client";

// "unidade" = filha-da-lua, sempre-vivo…; "cnpj" = os CNPJs que vendem ou compram só por essas casas
export function useCasasOcultas(supabase: ReturnType<typeof createClient>, sistema: "unidade" | "cnpj" = "unidade"): string[] {
  const [ocultas, setOcultas] = useState<string[]>([]);
  useEffect(() => {
    let vivo = true;
    supabase.rpc("casas_ocultas", { p_sistema: sistema }).then(({ data }) => { if (vivo && Array.isArray(data) && data.length) setOcultas(data as string[]); });
    return () => { vivo = false; };
  }, [supabase, sistema]);
  return ocultas;
}
// filha_da_lua (código usado em várias tabelas) → filha-da-lua (cadastro das casas)
export const casaOculta = (ocultas: string[], codigo: string | null | undefined) => !!codigo && ocultas.includes(codigo.replace(/_/g, "-"));
