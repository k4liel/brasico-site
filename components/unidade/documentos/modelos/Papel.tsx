"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CASAS_DA_AREA } from "@/lib/unidade/mapa";
import { useArea } from "../../contexto";
import type { Campos, Lacuna, ModeloInteiro, Parte, Trecho } from "./campos";

export type Empresa = { razao_social?: string; cnpj?: string; endereco?: string; cep?: string };

/** O documento como sai no papel. O texto do modelo e o que foi digitado entram como texto: nada do banco vira HTML. */
export function Papel({ m, partes, campos, empresa }: { m: ModeloInteiro; partes: Parte[]; campos: Campos; empresa?: Empresa }) {
  const casa = CASAS_DA_AREA[useArea().casa];
  const lacuna = (l: Lacuna) => campos[l.k]?.trim() ? <b key={l.k}>{campos[l.k].trim()}</b> : <span key={l.k} className="un-md-v"><i />{l.dica && l.dica !== "preencher" && !l.data && <small> ({l.dica})</small>}</span>;
  const texto = (ts: Trecho[]): ReactNode => ts.map((t) => (typeof t === "string" ? t : lacuna(t)));
  return (
    <article className="un-md-doc">
      <header><strong>{casa.nome} · {casa.cidade}</strong>{empresa && <address>{empresa.razao_social} · CNPJ {empresa.cnpj}<br />{empresa.endereco} · CEP {empresa.cep}</address>}</header>
      <p className="un-md-cod">{m.codigo} · RH, Departamento Pessoal e Administração · modelo {m.versao}</p>
      <h3>{m.titulo}</h3>
      {m.corpo?.subtitulo && <p className="un-md-cod">{m.corpo.subtitulo}</p>}
      {partes.map((p, i) => "h" in p ? <h4 key={i}>{p.h}</h4> : "p" in p ? <p key={i}>{texto(p.p)}</p>
        : "cab" in p ? <table key={i}><thead><tr>{p.cab.map((c, j) => <th key={j}>{c}</th>)}</tr></thead><tbody>{p.linhas.map((l, j) => <tr key={j}>{l.map((c, n) => <td key={n}>{texto(c)}</td>)}</tr>)}</tbody></table>
        : "local" in p ? <p key={i} className="un-md-local">João Pessoa/PB, {lacuna(p.local)}</p>
        : <div key={i} className="un-md-ass">{p.ass.map((a) => <div key={a}>{a}<small>Nome / cargo / data</small></div>)}</div>)}
    </article>
  );
}

/** A folha A4: some na tela e é a única coisa que imprime. A tabela em volta repete a margem no alto e no pé de cada folha;
    com a margem da página em zero, o navegador não escreve o endereço nem o nome do site no papel. */
export function Folha({ children }: { children: ReactNode }) {
  const [pronto, setPronto] = useState(false);
  useEffect(() => setPronto(true), []);
  return pronto ? createPortal(<table className="un-papel"><thead><tr><td /></tr></thead><tbody><tr><td>{children}</td></tr></tbody><tfoot><tr><td /></tr></tfoot></table>, document.body) : null;
}
/** O título vira o nome do PDF. A moldura (Unidade.tsx) põe o dela de volta logo depois. */
export function imprimir(titulo: string) { document.title = titulo.replace(/[^\p{L}\p{N}\s.-]+/gu, " ").replace(/\s+/g, " "); window.print(); }
