"use client";
import { useState } from "react";
import { Cabecalho, Seletor } from "../ui";
import { LeitorGuia } from "./franquia/LeitorGuia";
import { Manuais } from "./franquia/Manuais";
import "./franquia/franquia.css";

export default function Franquia() {
  const [visao, setVisao] = useState<"manuais" | "guia">("manuais");
  return (
    <>
      <Cabecalho titulo={visao === "manuais" ? "Manuais da franquia" : "Guia"} texto={visao === "manuais" ? "Os padrões da marca. Toque na capa para abrir." : "Como fazer cada processo da casa, passo a passo."}>
        <Seletor rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={[{ id: "manuais", nome: "Manuais" }, { id: "guia", nome: "Guia" }]} />
      </Cabecalho>
      {visao === "manuais" ? <Manuais /> : <LeitorGuia manuais={() => setVisao("manuais")} />}
    </>
  );
}
