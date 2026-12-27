"use client";
import { dataBr, dataIso, type Campos, type Lacuna, type Parte } from "./campos";

type Por = (k: string, v: string) => void;
function Campo({ l, v, por }: { l: Lacuna; v: string; por: Por }) {
  const dia = l.data && (!v || dataIso(v)); // data escrita de outro jeito continua como texto
  return (
    <div className="un-campo"><label>{l.rotulo.replace(/ …$/, "")}{l.antes.length > 3 && l.antes.toLowerCase() !== l.rotulo.toLowerCase() && <small>{l.antes} …</small>}
      {dia ? <input type="date" value={dataIso(v)} onChange={(e) => por(l.k, e.target.value && dataBr(e.target.value))} />
        : <textarea rows={1} value={v} onChange={(e) => por(l.k, e.target.value)} placeholder={/^(preencher|data)$/.test(l.dica) || l.dica.toLowerCase() === l.rotulo.toLowerCase() ? undefined : l.dica} autoComplete="off" />}</label>
      {l.opcoes.length > 0 && <span className="un-chips un-quebra">{l.opcoes.map((o) => <button type="button" key={o} aria-pressed={v === o} onClick={() => por(l.k, v === o ? "" : o)}>{o}</button>)}</span>}
      {l.soPapel && <small>Sai só no papel, não fica gravado.</small>}
    </div>
  );
}

/** As lacunas do modelo, uma embaixo da outra, com os títulos do próprio documento */
export function Formulario({ partes, campos, por, restrito }: { partes: Parte[]; campos: Campos; por: Por; restrito: boolean }) {
  const campo = (l: Lacuna) => <Campo key={l.k} l={restrito ? { ...l, soPapel: false } : l} v={campos[l.k] ?? ""} por={por} />;
  const so = (ts: (string | Lacuna)[]) => ts.filter((t): t is Lacuna => typeof t !== "string");
  return (
    <div className="un-form un-md-form">{partes.map((p, i) => {
      if ("h" in p) { const n = partes.slice(i + 1), ate = n.findIndex((x) => "h" in x); return (ate < 0 ? n : n.slice(0, ate)).some((x) => "p" in x && so(x.p).length) ? <h3 key={i}>{p.h}</h3> : null; } // só título com algo a preencher
      if ("p" in p) return so(p.p).map(campo);
      if ("local" in p) return campo({ ...p.local, rotulo: "Data do documento" });
      if (!("cab" in p)) return null;
      return <div key={i}><h3>{p.cab[0]}</h3>{p.linhas.map((l, j) => {
        const ls = l.flatMap(so), cheias = ls.map((x) => campos[x.k]).filter(Boolean), fixo = l[0]?.every((t) => typeof t === "string") ? l[0].join("") : `${p.cab[0]} ${j + 1}`;
        return <details key={j} className="un-det"><summary><span>{fixo}{cheias.length > 0 && <small>{cheias.join(" · ")}</small>}</span></summary><div className="un-form">{ls.map(campo)}</div></details>;
      })}</div>;
    })}</div>
  );
}
