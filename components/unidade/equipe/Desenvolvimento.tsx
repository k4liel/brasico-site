"use client";
import { useEffect, useMemo, useState } from "react";
import { useParte } from "../area";
import { descobrirQuem } from "../estoque/fila";
import { Cabecalho, Seletor } from "../ui";
import { Avaliacoes } from "./desenvolvimento/Avaliacoes";
import type { Novo, Pessoa } from "./desenvolvimento/comum";
import { Feedbacks } from "./desenvolvimento/Feedbacks";
import { Planos } from "./desenvolvimento/Planos";
import { Treinamentos } from "./desenvolvimento/Treinamentos";
import { saiu } from "./pessoas/comum";
import "./desenvolvimento/desenvolvimento.css";

// Desenvolvimento da equipe: as mesmas funções e situações da tela Pessoas da Camila (op_joao_pessoa)
const VISOES = {
  feedbacks: { nome: "Feedbacks", botao: "Agendar conversa", Tela: Feedbacks },
  avaliacoes: { nome: "Avaliações", botao: "Nova avaliação", Tela: Avaliacoes },
  planos: { nome: "Planos", botao: "Novo plano", Tela: Planos },
  treinamentos: { nome: "Treinamentos", botao: "Novo treinamento", Tela: Treinamentos },
};
type Id = keyof typeof VISOES;

export default function Desenvolvimento() {
  const equipe = useParte<Pessoa[]>("api_equipe");
  const pessoas = useMemo(() => [...(equipe.dados ?? [])].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), [equipe.dados]);
  const [visao, setVisao] = useState<Id>("feedbacks");
  const [quem, setQuem] = useState(0);
  const [novo, setNovo] = useState<Novo | null>(null);
  const { botao, Tela } = VISOES[visao];
  useEffect(() => { descobrirQuem(); }, []); // de quem é o rascunho
  const naCasa = pessoas.filter((p) => !saiu(p));
  return (
    <>
      <Cabecalho titulo="Desenvolvimento">
        <button type="button" className="un-bt p un-dv-novo" disabled={!pessoas.length} onClick={() => setNovo({ colaborador_id: naCasa.find((p) => p.id === quem)?.id })}>{botao}</button>
      </Cabecalho>
      <div className="un-ferr un-dv-topo">
        <Seletor<Id> rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={(Object.keys(VISOES) as Id[]).map((id) => ({ id, nome: VISOES[id].nome }))} />
        <select value={quem} onChange={(e) => setQuem(+e.target.value)} aria-label="Pessoa">
          <option value={0}>Toda a equipe</option>{pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
      </div>
      <Tela quem={quem} pessoas={pessoas} novo={novo} fecharNovo={() => setNovo(null)} criarPlano={(n) => { setVisao("planos"); setNovo(n); }} />
      <datalist id="un-dv-nomes">{naCasa.map((p) => <option key={p.id} value={p.nome} />)}</datalist>
    </>
  );
}
