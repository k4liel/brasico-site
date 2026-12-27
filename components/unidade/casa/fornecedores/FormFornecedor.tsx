"use client";
import { useState } from "react";
import { useArea } from "../../contexto";
import { useGravarPorCima } from "../../equipe/gravar";
import { Contato } from "./Contato";
import type { Fornecedor } from "./controles";

const CAMPOS = ["nome", "papel", "contato", "contrato_ref", "vencimento", "responsavel_interno", "escopo", "observacao"] as const;

export function FormFornecedor({ x: lido, pronto }: { x?: Fornecedor; pronto: () => void }) {
  const { texto } = useArea();
  const g = useGravarPorCima();
  const [x, setX] = useState(lido);
  const [mudei, setMudei] = useState<Partial<Record<(typeof CAMPOS)[number], string>>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f = { ...Object.fromEntries(CAMPOS.map((c) => [c, x?.[c] ?? ""])), ...mudei } as Record<(typeof CAMPOS)[number], string>;
  const [escolhida, setSituacao] = useState<Fornecedor["situacao"]>();
  const situacao = escolhida ?? x?.situacao ?? "pendente_confirmacao";
  const por = (c: (typeof CAMPOS)[number]) => ({ value: f[c], onChange: (e: { target: { value: string } }) => setMudei({ ...mudei, [c]: e.target.value }) });
  return (
    <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_fornecedor_salvar", x, { situacao, ...Object.fromEntries(CAMPOS.map((c) => [c, f[c].trim() || null])) }, (agora) => agora && setX(agora))) pronto(); }}>
      {x?.situacao === "historico" && <p className="un-aviso">Registro histórico, sem responsabilidades futuras.</p>}
      {x && <Contato x={x} porExtenso />}
      <label>Nome<input {...por("nome")} maxLength={160} autoComplete="off" /></label>
      <label>O que faz para a casa<input {...por("papel")} maxLength={160} placeholder="Contabilidade, manutenção, dedetização…" autoComplete="off" /></label>
      <label>Contato<input {...por("contato")} maxLength={200} placeholder="Telefone com DDD, e-mail" autoComplete="off" /></label>
      {x?.situacao !== "historico" && <div className="un-campo">Situação<div className="un-chips un-quebra" role="group" aria-label="Situação">
        {([["confirmado", "Confirmado"], ["pendente_confirmacao", "Pendente de confirmação"]] as const).map(([id, n]) => <button type="button" key={id} aria-pressed={situacao === id} onClick={() => setSituacao(id)}>{n}</button>)}</div>
        <small>Ter o contato não confirma, sozinho, o que foi contratado.</small></div>}
      <div className="un-dois un-fo-2"><label>Contrato<input {...por("contrato_ref")} placeholder="Número ou onde está" maxLength={300} autoComplete="off" /></label><label>Vencimento do contrato<input type="date" {...por("vencimento")} /></label></div>
      <label>O que está contratado<textarea {...por("escopo")} maxLength={1500} /></label>
      <label>Responsável na casa<input {...por("responsavel_interno")} maxLength={120} autoComplete="off" /></label>
      <label>Observação<textarea {...por("observacao")} maxLength={1500} /></label>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <button className="un-bt p un-largo" disabled={g.indo || !f.nome.trim()}>{g.indo ? "Gravando…" : x ? "Gravar" : "Incluir"}</button>
      {x?.origem && <p className="un-nota">{texto(x.origem)}</p>}
    </form>
  );
}
