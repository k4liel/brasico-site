"use client";
import { useRef, useState } from "react";
import { semAcento } from "@/lib/unidade/estoque";
import { useArea } from "../../contexto";
import { useParte } from "../../area";
import { Gaveta, IC, Icone, Vazio } from "../../ui";
import { GUIA, type Assunto } from "./assuntos";

const GRUPOS = [...new Set(GUIA.map((a) => a.grupo))];
type Titulos = Record<string, string>;

// No computador, os assuntos à esquerda e o texto ao lado; no celular, a lista e o texto na gaveta.
export function LeitorGuia({ manuais }: { manuais: () => void }) {
  const modelos = useParte<{ modelos: { codigo: string; titulo: string }[] }>("api_documentos");
  const titulos: Titulos = Object.fromEntries(modelos.dados?.modelos.map((m) => [m.codigo, m.titulo]) ?? []);
  const [qual, setQual] = useState(GUIA[0].id);
  const [gaveta, setGaveta] = useState(false);
  const [busca, setBusca] = useState("");
  const texto = useRef<HTMLElement>(null);
  const t = semAcento(busca.trim());
  // onde a palavra aparece: o título, um passo ou um modelo de documento
  const achou = (a: Assunto): string | null => {
    const tem = (...s: (string | undefined)[]) => semAcento(s.join(" ")).includes(t);
    const docs = (d?: string) => (d ? d.split(" ").map((c) => `${c} ${titulos[c] ?? ""}`).join(" ") : "");
    if (!t || tem(a.titulo, a.resumo)) return a.quando ?? a.resumo;
    const p = a.passos?.find((x) => tem(x[0], x[1], docs(x[2]), x[3])), b = a.blocos?.find((x) => tem(x.titulo, x.texto, x.nota, docs(x.docs), ...(x.itens ?? [])));
    return p ? `Passo: ${p[0]}` : b ? b.titulo : a.aviso && tem(a.aviso) ? a.aviso : null;
  };
  const vistos = GUIA.map((a) => ({ a, onde: achou(a) })).filter((x) => x.onde !== null);
  const a = GUIA.find((x) => x.id === qual)!;
  const abrir = (id: string) => {
    setQual(id);
    if (matchMedia("(max-width: 1000px)").matches) setGaveta(true);
    else if (texto.current && texto.current.getBoundingClientRect().top < 0) texto.current.scrollIntoView({ block: "start" });
  };
  const corpo = <Corpo a={a} titulos={titulos} manuais={() => { setGaveta(false); manuais(); }} />;
  return (
    <div className="un-gu">
      <div className="un-bloco un-gu-l">
        <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar no guia" aria-label="Procurar no guia" />
        <nav aria-label="Assuntos do guia">{GRUPOS.map((g) => {
          const daqui = vistos.filter((x) => x.a.grupo === g);
          return daqui.length > 0 && <div key={g}><h3>{g}</h3><ul>{daqui.map(({ a: x, onde }) => (
            <li key={x.id}><button type="button" onClick={() => abrir(x.id)} aria-current={x.id === qual || undefined}><span><b>{x.titulo}</b><small>{onde}</small></span><Icone d={IC.dir} /></button></li>))}</ul></div>;
        })}</nav>
        {!vistos.length && <Vazio titulo="Nada no guia com essa palavra." />}
      </div>
      <article className="un-bloco un-gu-t" ref={texto} aria-live="polite"><h2>{a.titulo}</h2>{corpo}</article>
      {gaveta && <Gaveta titulo={a.titulo} fechar={() => setGaveta(false)}>{corpo}</Gaveta>}
    </div>
  );
}

const Modelos = ({ docs, titulos }: { docs: string; titulos: Titulos }) => (
  <ul className="un-gu-d">{docs.split(" ").map((c) => <li key={c}><b>{c}</b>{titulos[c] ?? "Modelo"}</li>)}</ul>
);

function Corpo({ a, titulos, manuais }: { a: Assunto; titulos: Titulos; manuais: () => void }) {
  const { link } = useArea();
  const [setor, parte, rotulo] = a.abrir ?? [];
  return (
    <>
      <p className="un-nota">{a.resumo}{a.quando && ` ${a.quando}.`}</p>
      {a.passos && <ol className="un-gu-p">{a.passos.map(([nome, texto, docs, quem]) => (
        <li key={nome}><b>{nome}</b><p>{texto}</p>{docs && <Modelos docs={docs} titulos={titulos} />}<small>Quem faz: {quem}</small></li>))}</ol>}
      {a.blocos && <div className="un-gu-b">{a.blocos.map((b) => (
        <section key={b.titulo}><h4>{b.titulo}</h4>{b.texto && <p>{b.texto}</p>}
          {b.itens && <ul className="un-gu-i">{b.itens.map((i) => <li key={i}>{i}</li>)}</ul>}{b.docs && <Modelos docs={b.docs} titulos={titulos} />}{b.nota && <small>{b.nota}</small>}</section>))}</div>}
      {a.aviso && <p className="un-aviso">{a.aviso}</p>}
      {setor && (`${setor}/${parte}` === "documentos/franquia" ? <button type="button" className="un-bt p" onClick={manuais}>{rotulo}</button> : <a className="un-bt p" {...link(setor, parte!)}>{rotulo}</a>)}
    </>
  );
}
