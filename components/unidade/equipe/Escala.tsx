"use client";
import { useMemo } from "react";
import EscalaPlanejada from "@/components/EscalaPlanejada";
import { createClient } from "@/lib/supabase/client";
import { CASAS_DA_AREA } from "@/lib/unidade/mapa";
import { useArea } from "../contexto";
import { Cabecalho, Estado, Vazio } from "../ui";

// A mesma escala da página Escala (não é cópia): o que muda aqui muda lá, na hora
export default function Escala() {
  const { casa, painel } = useArea();
  const supabase = useMemo(() => createClient(), []);
  return (
    <>
      <Cabecalho titulo="Escala" />
      {/* As funções da escala ainda não conhecem os vínculos: antes do primeiro login da franquia, elas passam a cortar por casa e isto sai */}
      <Estado l={painel}>{(p) => p.papel === "administrador"
        ? <div className="un-fora"><EscalaPlanejada supabase={supabase} modo="planejada" casa={CASAS_DA_AREA[casa].escala} /></div>
        : <Vazio titulo="A escala abre aqui em breve." />}</Estado>
    </>
  );
}
