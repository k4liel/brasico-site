"use client";
import { useState, type ReactNode } from "react";
import { diaMes, hojeFortaleza, somarDias } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { Bloco, Etiqueta, Vazio } from "../../ui";
import { SITUACAO } from "./dados";

/** `fim` = a situação de quem já se encerrou; `em` = a última mudança */
export type Linha = { id: number; assunto: string; titulo: string; detalhe: string; prazo: string | null; fim?: string; em: string };

const GRUPOS = ["Atrasados", "Hoje", "Próximos 7 dias", "Mais para a frente", "Sem prazo"];
const grupoDe = (p: string | null, hoje: string) => (!p ? 4 : p < hoje ? 0 : p === hoje ? 1 : p <= somarDias(hoje, 7) ? 2 : 3);

/** O que está aberto, por prazo, com um filtro por assunto. O que já se encerrou fica atrás do último filtro. */
export function Lista({ linhas, nomes, assunto, mudar, abrir, vazio }: { linhas: Linha[]; nomes: (a: string) => string; assunto: string; mudar: (a: string) => void; abrir: (id: number) => void; vazio: ReactNode }) {
  const [busca, setBusca] = useState("");
  const hoje = hojeFortaleza(), t = semAcento(busca.trim());
  const abertas = linhas.filter((x) => !x.fim), fim = linhas.length - abertas.length;
  const quantas = new Map<string, number>();
  abertas.forEach((x) => quantas.set(x.assunto, (quantas.get(x.assunto) ?? 0) + 1));
  const noFim = assunto === "fim" && fim > 0, um = quantas.has(assunto) ? assunto : ""; // encerrou o último do assunto: volta para tudo
  const vistas = (noFim ? linhas.filter((x) => x.fim).sort((a, b) => b.em.localeCompare(a.em)) : abertas.filter((x) => !um || x.assunto === um))
    .filter((x) => !t || semAcento(`${x.titulo} ${x.detalhe}`).includes(t));
  const linha = (x: Linha) => (
    <li key={x.id} className="un-ct-l"><button type="button" onClick={() => abrir(x.id)}>
      <span><b>{x.titulo}</b><small>{x.detalhe}</small></span>
      {x.fim ? <Etiqueta s={x.fim.startsWith("conclu") ? "ok" : undefined}>{SITUACAO[x.fim]}</Etiqueta>
        : x.prazo && <Etiqueta s={x.prazo < hoje ? "grave" : x.prazo === hoje ? "atencao" : undefined}>{x.prazo < hoje ? `Venceu ${diaMes(x.prazo)}` : x.prazo === hoje ? "Hoje" : diaMes(x.prazo)}</Etiqueta>}
    </button></li>
  );
  if (!linhas.length) return vazio;
  return (
    <>
      <div className="un-chips" role="group" aria-label="Assunto">
        <button type="button" aria-pressed={!noFim && !um} onClick={() => mudar("")}>Tudo <i>{abertas.length}</i></button>
        {[...quantas].sort((a, b) => b[1] - a[1]).map(([a, n]) => <button type="button" key={a} aria-pressed={um === a} onClick={() => mudar(a)}>{nomes(a)} <i>{n}</i></button>)}
        {fim > 0 && <button type="button" aria-pressed={noFim} onClick={() => mudar("fim")}>Encerrados <i>{fim}</i></button>}
      </div>
      {((noFim ? fim : abertas.length) > 12 || t) && <input className="un-busca un-rh-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar" aria-label="Procurar" />}
      {!vistas.length ? (t ? <Vazio titulo="Nada com essa busca." /> : vazio)
        : noFim ? <Bloco><ul className="un-linhas">{vistas.map(linha)}</ul></Bloco>
        : <div className="un-grade">{GRUPOS.map((nome, i) => {
          const g = vistas.filter((x) => grupoDe(x.prazo, hoje) === i);
          return g.length > 0 && <Bloco key={nome} titulo={nome} lado={<span className="un-nota">{g.length}</span>}><ul className="un-linhas">{g.map(linha)}</ul></Bloco>;
        })}</div>}
    </>
  );
}
