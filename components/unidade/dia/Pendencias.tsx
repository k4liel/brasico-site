"use client";
import { useMemo, useState } from "react";
import type { Ficha, Grupo } from "@/lib/casas/tipos";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Vazio } from "../ui";
import { GRUPOS, LinhaPendencia } from "./pendencia";

const ordem: Grupo[] = ["acao", "vence", "falta"];

// Tudo o que o sistema já sabe que falta na casa: licenças, certidões, cadastro, equipe (unidade_ficha, a mesma conta da página Casas)
export default function Pendencias() {
  const { casa } = useArea();
  const l = useLeitura<Ficha>("unidade_ficha", useMemo(() => ({ p_unidade: casa }), [casa]));
  const [so, setSo] = useState<Grupo | null>(null);
  return (
    <>
      <Cabecalho titulo="Pendências" texto="O que o sistema já sabe que falta: licenças, cadastro, equipe e notas." />
      <Estado l={l}>{(f) => {
        const todas = f.pendencias ?? [];
        const do_ = (g: Grupo) => todas.filter((p) => p.grupo === g);
        if (!todas.length) return <Vazio titulo="Nada pendente.">Quando algo vencer ou faltar, aparece aqui.</Vazio>;
        const grupos = ordem.filter((g) => do_(g).length);
        return (
          <>
            {grupos.length > 1 && <div className="un-chips" role="group" aria-label="Mostrar">
              <button type="button" aria-pressed={!so} onClick={() => setSo(null)}>Todas <i>{todas.length}</i></button>
              {grupos.map((g) => <button type="button" key={g} aria-pressed={so === g} onClick={() => setSo(so === g ? null : g)}>{GRUPOS[g]} <i>{do_(g).length}</i></button>)}
            </div>}
            <div className="un-grade">{grupos.filter((g) => !so || so === g).map((g) => (
              <Bloco key={g} titulo={GRUPOS[g]} lado={<span className="un-nota">{do_(g).length}</span>}><ul className="un-linhas">{do_(g).map((p, i) => <LinhaPendencia key={`${p.chave}-${i}`} p={p} completa />)}</ul></Bloco>
            ))}</div>
          </>
        );
      }}</Estado>
    </>
  );
}
