"use client";
import { useState } from "react";
import { useGravarParte } from "../../area";
import { Bloco, Etiqueta, Gaveta } from "../../ui";
import { Campo, Erro, juntar, Linha } from "./comum";

// O que se avalia em cada função. Só com todos aprovados a avaliação tem nota consolidada.
export type Escala = { min: number; max: number; niveis: Record<string, string> };
export type Criterio = { id: number; grupo_funcao: string; dimensao: string; observado: string | null; exemplos: string | null; escala: Escala; peso: number | null; status: "proposto" | "aprovado" | "inativo" };
const FUNCAO: Record<string, string> = { todas: "Todas as funções", lideranca: "Liderança", salao: "Salão", bar: "Bar", cozinha: "Cozinha", hostess: "Hostess", asg: "ASG", vigia: "Vigia", caixa: "Caixa" };

export function Criterios({ lista, mudou }: { lista: Criterio[]; mudou: () => void }) {
  const g = useGravarParte();
  const [aberto, setAberto] = useState<Criterio | "novo" | null>(null);
  const propostos = lista.filter((c) => c.status === "proposto");
  const aprovar = async () => { for (const c of propostos) if (!(await g.gravar("api_criterio_salvar", { id: c.id, status: "aprovado" }))) break; mudou(); };
  return (
    <>
      <div className="un-dv-aviso un-aviso"><span>{propostos.length ? `${propostos.length} ${propostos.length === 1 ? "critério proposto" : "critérios propostos"}. Sem aprovar, a avaliação fica sem nota consolidada.` : "Todos os critérios estão aprovados."}</span>
        <span className="un-dv-acoes">{propostos.length > 0 && <button type="button" className="un-liga" disabled={g.indo} onClick={aprovar}>{g.indo ? "Aprovando…" : "Aprovar todos"}</button>}<button type="button" className="un-liga" onClick={() => setAberto("novo")}>Novo critério</button></span></div>
      <Erro>{g.erro}</Erro>
      <div className="un-colunas">{Object.entries(FUNCAO).map(([id, nome]) => [nome, lista.filter((c) => c.grupo_funcao === id)] as const).filter(([, cs]) => cs.length).map(([nome, cs]) => (
        <Bloco key={nome} titulo={nome}><ul className="un-linhas">{cs.map((c) => <Linha key={c.id} titulo={c.dimensao} sub={juntar(c.observado, `notas de ${c.escala.min} a ${c.escala.max}`, c.peso != null && `peso ${String(c.peso).replace(".", ",")}`)} abrir={() => setAberto(c)}
          lado={<Etiqueta s={c.status === "aprovado" ? "ok" : "atencao"}>{c.status === "aprovado" ? "Aprovado" : "Proposto"}</Etiqueta>} />)}</ul></Bloco>))}</div>
      {aberto && <Gaveta titulo={aberto === "novo" ? "Novo critério" : aberto.dimensao} sub={aberto !== "novo" && FUNCAO[aberto.grupo_funcao]} fechar={() => setAberto(null)}><Form c={aberto === "novo" ? undefined : aberto} pronto={() => { setAberto(null); mudou(); }} /></Gaveta>}
    </>
  );
}

function Form({ c, pronto }: { c?: Criterio; pronto: () => void }) {
  const g = useGravarParte();
  const [f, setF] = useState({ grupo_funcao: "todas", dimensao: c?.dimensao ?? "", observado: c?.observado ?? "", exemplos: c?.exemplos ?? "", peso: c?.peso != null ? String(c.peso) : "" });
  const [niveis, setNiveis] = useState<Record<string, string>>({ 1: "", 3: "", 5: "" });
  const salvar = async (status?: Criterio["status"]) => { if (await g.gravar("api_criterio_salvar", { ...f, id: c?.id, ...(c ? { status } : { escala: { min: 1, max: 5, niveis } }) })) pronto(); };
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); salvar(c?.status); }}>
      {!c && <label>Função<select value={f.grupo_funcao} onChange={(e) => setF({ ...f, grupo_funcao: e.target.value })}>{Object.entries(FUNCAO).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>}
      <Campo rotulo="Critério" valor={f.dimensao} mudar={(dimensao) => setF({ ...f, dimensao })} />
      <Campo rotulo="O que observar" valor={f.observado} mudar={(observado) => setF({ ...f, observado })} />
      <Campo rotulo="Exemplos (se quiser)" valor={f.exemplos} mudar={(exemplos) => setF({ ...f, exemplos })} />
      {c ? <ul className="un-dv-niveis">{Object.entries(c.escala.niveis).map(([n, t]) => <li key={n}><b>{n}</b>{t}</li>)}</ul>
        : Object.keys(niveis).map((n) => <Campo key={n} rotulo={`Quem recebe nota ${n}`} valor={niveis[n]} mudar={(t) => setNiveis({ ...niveis, [n]: t })} />)}
      <Campo rotulo="Peso na nota" type="number" min="0" step="0.5" valor={f.peso} mudar={(peso) => setF({ ...f, peso })} placeholder="1" />
      <Erro>{g.erro}</Erro>
      <div className="un-botoes">
        {c?.status === "proposto" && <button type="button" className="un-bt p" disabled={g.indo || !f.dimensao.trim()} onClick={() => salvar("aprovado")}>Aprovar</button>}
        <button className={`un-bt${c?.status === "proposto" ? "" : " p"}`} disabled={g.indo || !f.dimensao.trim() || (!c && !Object.values(niveis).every((t) => t.trim()))}>{g.indo ? "Gravando…" : c ? "Gravar" : "Incluir"}</button>
        {c && <button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar("inativo")}>Deixar de usar</button>}
      </div>
      <p className="un-nota">{c ? "O que deixa de ser usado some desta lista e das próximas avaliações." : "Entra como proposto. Depois é só aprovar."}</p>
    </form>
  );
}
