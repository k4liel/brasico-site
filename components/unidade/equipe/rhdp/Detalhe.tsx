"use client";
import { useState, type ReactNode } from "react";
import { useArea } from "../../contexto";
import { Etiqueta } from "../../ui";
import type { useGravarPorCima } from "../gravar";
import { saiu } from "../pessoas/comum";
import { encerrado, SITUACAO, type Pessoa } from "./dados";

export type Gravador = Pick<ReturnType<typeof useGravarPorCima>, "indo" | "erro" | "setErro">;
/** O registro ou a ação aberta: em que passo está (tocar em outro já grava), o que é e o que se faz com ela. */
export function Detalhe({ status, g, passo, linhas, prova, concluir, reabrir, editar }: {
  status: string; g: Gravador;
  passo: { nome: string; opcoes: [string, string][]; valor: string; mudar: (v: string) => void };
  linhas: [string, string | null | undefined | false][];
  prova: { rotulo: string; dica: string; exige: boolean; inicial: string | null };
  concluir: (prova: string) => void; reabrir: () => void; editar: () => void;
}) {
  const { texto } = useArea();
  const [fechando, setFechando] = useState(false);
  const [escrito, setRef] = useState<string>(), ref = escrito ?? prova.inicial ?? "";
  const fim = encerrado(status);
  if (fechando) return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); concluir(ref); }}>
      <label>{prova.rotulo}{!prova.exige && " (se houver)"}<textarea value={ref} onChange={(e) => setRef(e.target.value)} maxLength={600} autoFocus /><small>{prova.dica}</small></label>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || (prova.exige && !ref.trim())}>{g.indo ? "Gravando…" : "Concluir"}</button>
        <button type="button" className="un-bt" disabled={g.indo} onClick={() => { g.setErro(""); setFechando(false); }}>Voltar</button></div>
    </form>
  );
  return (
    <>
      {fim ? <Etiqueta s={status.startsWith("conclu") ? "ok" : undefined}>{SITUACAO[status]}</Etiqueta>
        : <fieldset className="un-rh-passo" disabled={g.indo}><legend>{passo.nome}</legend><div className="un-chips un-quebra">{passo.opcoes.map(([id, nome]) => (
          <button type="button" key={id} aria-pressed={passo.valor === id} onClick={() => passo.valor !== id && passo.mudar(id)}>{nome}</button>))}</div></fieldset>}
      <ul className="un-linhas un-baixas un-rh-det">{linhas.map(([r, v]) => v && <li key={r}><span className="un-nota">{r}</span><span>{texto(v)}</span></li>)}</ul>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes">
        {fim ? <button type="button" className="un-bt" disabled={g.indo} onClick={reabrir}>Reabrir</button> : <button type="button" className="un-bt p" disabled={g.indo} onClick={() => setFechando(true)}>Concluir</button>}
        <button type="button" className="un-bt" disabled={g.indo} onClick={editar}>Editar</button>
      </div>
    </>
  );
}

/** Pessoa (ou a casa toda), responsável e prazo, iguais nos dois formulários */
export function Quem({ pessoas: equipe, atual, pessoa, mudarPessoa, resp, mudarResp, children }: { pessoas: Pessoa[]; atual?: { colaborador_id: number | null; pessoa: string | null }; pessoa: string; mudarPessoa: (v: string) => void; resp: string; mudarResp: (v: string) => void; children: ReactNode }) {
  // Quem saiu da casa não se escolhe mais; se o registro já é da pessoa, ela continua aqui para não se perder ao gravar
  const id = atual?.colaborador_id, pessoas = equipe.filter((p) => !saiu(p));
  const todas = id && !pessoas.some((p) => p.id === id) ? [{ id, nome: atual.pessoa ?? "Fora da lista" }, ...pessoas] : pessoas;
  return (
    <>
      <label>Pessoa<select value={pessoa} onChange={(e) => mudarPessoa(e.target.value)}><option value="">A casa toda</option>{todas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
      <div className="un-dois">{children}<label>Responsável<input value={resp} onChange={(e) => mudarResp(e.target.value)} list="un-rh-quem" maxLength={120} placeholder="A definir" autoComplete="off" /></label></div>
      <datalist id="un-rh-quem">{pessoas.map((p) => <option key={p.id} value={p.nome} />)}</datalist>
    </>
  );
}
