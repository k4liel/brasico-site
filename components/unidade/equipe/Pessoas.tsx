"use client";
import { useState } from "react";
import { Cabecalho, Seletor } from "../ui";
import { Admissoes } from "./pessoas/Admissoes";
import { Equipe } from "./pessoas/Equipe";
import { Vagas } from "./pessoas/Vagas";
import "./pessoas/pessoas.css";

// Pessoas: a equipe, as admissões e as vagas. São as mesmas pessoas e os mesmos passos das telas da Camila (RH e DP, Gestão de pessoas).
const VISOES = {
  equipe: { nome: "Equipe", texto: "Toque em alguém para ver a ficha.", Tela: Equipe },
  admissoes: { nome: "Admissões", texto: "Ninguém começa sem o exame admissional e sem o registro no eSocial.", Tela: Admissoes },
  vagas: { nome: "Vagas", texto: "O que falta contratar, por setor.", Tela: Vagas },
};
type Visao = keyof typeof VISOES;

export default function Pessoas() {
  const [visao, setVisao] = useState<Visao>("equipe");
  const { texto, Tela } = VISOES[visao];
  return (
    <>
      <Cabecalho titulo="Pessoas" texto={texto}>
        <Seletor<Visao> rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={(Object.keys(VISOES) as Visao[]).map((id) => ({ id, nome: VISOES[id].nome }))} />
      </Cabecalho>
      <Tela />
    </>
  );
}
