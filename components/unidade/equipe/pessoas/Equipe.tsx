"use client";
import { useState } from "react";
import { diasEntre, hojeFortaleza } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { useParte } from "../../area";
import { Bloco, Estado, Vazio } from "../../ui";
import { ETAPAS, porSetor, Prazo, saiu, type Pessoa } from "./comum";
import { Ficha, NovaPessoa, type Aba } from "./Ficha";

const acabando = (p: Pessoa) => { const n = p.experiencia_fim ? diasEntre(hojeFortaleza(), p.experiencia_fim) : -1; return n >= 0 && n <= 15; };
// "Admissão: Contrato" e "Fulano: documentação" → só o que fazer
const proximo = (p: Pessoa) => { const s = p.proxima!.assunto, i = s.indexOf(": "); const x = i > 0 && ["Admissão", p.nome.split(" ")[0]].includes(s.slice(0, i)) ? s.slice(i + 2) : s; return `Próximo passo: ${x}`; };

export function Equipe() {
  const l = useParte<Pessoa[]>("api_equipe");
  const [filtro, setFiltro] = useState("todos");
  const [busca, setBusca] = useState("");
  const [nova, setNova] = useState(false);
  const [aberta, setAberta] = useState<{ id: number; aba?: Aba } | null>(null);
  return (
    <Estado l={l}>{(todas) => {
      const casa = todas.filter((p) => !saiu(p)), t = semAcento(busca.trim()), gestores = [...new Set(todas.flatMap((p) => p.gestor || []))];
      const filtros: [string, string, Pessoa[]][] = [
        ["todos", "Todos", casa], ["pendencia", "Com pendência", casa.filter((p) => p.pendencias > 0)], ["acabando", "Experiência no fim", casa.filter(acabando)],
        ...Object.entries(ETAPAS).map(([id, n]): [string, string, Pessoa[]] => [id, n, casa.filter((p) => p.etapa === id)]).filter(([, , ps]) => ps.length < casa.length),
        ["saiu", "Saíram", todas.filter(saiu)],
      ];
      const ha = filtros.filter(([id, , ps]) => id === "todos" || ps.length), certo = ha.find(([id]) => id === filtro) ?? ha[0];
      // A busca procura em todo mundo, também em quem saiu
      const vistas = t ? todas.filter((p) => semAcento(`${p.nome} ${p.cargo ?? ""}`).includes(t)) : certo[2];
      return (
        <>
          <div className="un-ferr un-ps-ferr">
            <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar nome ou cargo" aria-label="Procurar nome ou cargo" />
            <button type="button" className="un-bt p" onClick={() => setNova(true)}>Incluir pessoa</button>
          </div>
          {ha.length > 1 && <div className="un-chips" role="group" aria-label="Filtro">{ha.map(([id, n, ps]) => <button type="button" key={id} aria-pressed={!t && certo[0] === id} onClick={() => { setFiltro(id); setBusca(""); }}>{n} <i>{ps.length}</i></button>)}</div>}
          {vistas.length ? <div className="un-colunas">{porSetor(vistas).map(([s, ps]) => (
            <Bloco key={s} titulo={s} lado={<span className="un-nota">{ps.length} {ps.length === 1 ? "pessoa" : "pessoas"}</span>}>
              <ul className="un-linhas">{ps.map((p) => (
                <li key={p.id} className="un-ct-l"><button type="button" onClick={() => setAberta({ id: p.id })}>
                  <span><b>{p.nome}</b><small>{p.cargo || "Cargo a definir"} · {ETAPAS[p.etapa]}</small>{p.proxima && <small className="un-ps-prox">{proximo(p)}</small>}</span>
                  <Prazo dia={p.proxima?.prazo} />
                </button></li>))}</ul>
            </Bloco>))}</div>
            : todas.length ? <Vazio titulo="Ninguém com esse filtro." /> : <Vazio titulo="Ninguém na equipe ainda.">Inclua a primeira pessoa e acompanhe a admissão dela por aqui.</Vazio>}
          {nova && <NovaPessoa gestores={gestores} fechar={() => setNova(false)} pronto={(id) => { setNova(false); l.reler(); setAberta({ id, aba: "admissao" }); }} />}
          {aberta && <Ficha {...aberta} gestores={gestores} fechar={() => setAberta(null)} mudou={l.reler} />}
        </>
      );
    }}</Estado>
  );
}
