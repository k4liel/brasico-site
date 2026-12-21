"use client";
import { diaMes, diaPorExtenso } from "@/lib/unidade/formato";
import { useArea } from "../contexto";
import { Etiqueta } from "../ui";

export const GRUPOS = { acao: "Pede ação", vence: "Vence em breve", falta: "Falta ou confirmar" } as const;
type P = { grupo: keyof typeof GRUPOS; titulo: string; data: string | null; detalhe?: string | null; quem_resolve?: string | null };

export function LinhaPendencia({ p, completa }: { p: P; completa?: boolean }) {
  const { texto } = useArea();
  return (
    <li className="un-pend">
      <span><b>{texto(p.titulo)}</b>{completa && p.detalhe && <small>{texto(p.detalhe)}</small>}{completa && p.quem_resolve && <small>Com {texto(p.quem_resolve)}</small>}</span>
      <Etiqueta s={p.grupo === "acao" ? "grave" : p.grupo === "vence" ? "atencao" : undefined}>
        {p.data && p.grupo === "vence" ? <span title={diaPorExtenso(p.data)}>vence {diaMes(p.data)}/{p.data.slice(0, 4)}</span> : p.grupo === "falta" ? "Falta" : GRUPOS[p.grupo]}
      </Etiqueta>
    </li>
  );
}
