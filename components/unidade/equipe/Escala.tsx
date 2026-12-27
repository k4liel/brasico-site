"use client";
import { useMemo } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import EscalaPlanejada from "@/components/EscalaPlanejada";
import { createClient } from "@/lib/supabase/client";
import { CASAS_DA_AREA } from "@/lib/unidade/mapa";
import { useArea } from "../contexto";
import { Cabecalho } from "../ui";
import "./escala.css";

/** O mesmo cliente, com as funções da escala passando por `unidade_escala`: o banco confere o papel e corta tudo na casa. */
function clienteDaCasa(casa: string): SupabaseClient {
  return new Proxy(createClient() as SupabaseClient, {
    get(cliente, nome) {
      if (nome === "rpc") return (fn: string, args: object = {}) =>
        fn.startsWith("escala_") ? cliente.rpc("unidade_escala", { p_unidade: casa, p_acao: fn, p_args: args }) : cliente.rpc(fn, args);
      const v = Reflect.get(cliente, nome);
      return typeof v === "function" ? v.bind(cliente) : v;
    },
  });
}

// A mesma escala da página Escala (não é cópia): o que muda aqui muda lá, na hora
export default function Escala() {
  const { casa, quem } = useArea();
  const franquia = quem.papel !== "administrador";
  const supabase = useMemo(() => (franquia ? clienteDaCasa(casa) : createClient()), [casa, franquia]);
  return (
    <>
      <Cabecalho titulo="Escala" />
      <div className="un-fora"><EscalaPlanejada supabase={supabase} modo="planejada" casa={CASAS_DA_AREA[casa].escala} franquia={franquia} /></div>
    </>
  );
}
