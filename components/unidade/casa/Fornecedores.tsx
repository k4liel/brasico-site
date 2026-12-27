"use client";
import { useState } from "react";
import { hojeFortaleza } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { useParte } from "../area";
import { Bloco, Cabecalho, Estado, Etiqueta, Gaveta, Seletor, Vazio } from "../ui";
import { Contato } from "./fornecedores/Contato";
import { Despesas } from "./fornecedores/Despesas";
import { FormFornecedor } from "./fornecedores/FormFornecedor";
import { vence, type Fornecedor } from "./fornecedores/controles";
import "./fornecedores/fornecedores.css";

// Fornecedores e contratos: quem atende a casa (tocar liga) e as contas do mês, com comprovante.
const AVISO = 60; // dias antes do fim do contrato, como nas licenças

export default function Fornecedores() {
  const [visao, setVisao] = useState<"fornecedores" | "despesas">("fornecedores");
  return (
    <>
      <Cabecalho titulo="Fornecedores e contratos" texto={visao === "fornecedores" ? "Quem atende a casa, com contato e contrato." : "As contas de cada mês, com a situação e o comprovante."}>
        <Seletor rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={[{ id: "fornecedores", nome: "Fornecedores" }, { id: "despesas", nome: "Despesas" }]} />
      </Cabecalho>
      {visao === "fornecedores" ? <Lista /> : <Despesas />}
    </>
  );
}

const FILTROS = { todos: "Todos", vencendo: "Contrato vencendo", pendentes: "Pendentes de confirmação", historico: "Histórico" };
function Lista() {
  const l = useParte<Fornecedor[]>("api_fornecedores");
  const [filtro, setFiltro] = useState<keyof typeof FILTROS>("todos");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<Fornecedor | "novo" | null>(null);
  const hoje = hojeFortaleza();
  return (
    <>
      <Estado l={l}>{(todos) => {
        const venc = (x: Fornecedor) => (x.ativo && x.vencimento ? vence(x.vencimento, hoje, AVISO) : null);
        const cabe = (x: Fornecedor, f: keyof typeof FILTROS) => (f === "historico" ? !x.ativo : x.ativo && (f === "todos" || (f === "vencendo" ? !!venc(x)?.s : x.situacao === "pendente_confirmacao")));
        const t = semAcento(busca.trim());
        const vistos = todos.filter((x) => (t ? semAcento(`${x.nome} ${x.papel ?? ""} ${x.contato ?? ""} ${x.escopo ?? ""}`).includes(t) : cabe(x, filtro)))
          .sort((a, b) => Number(!venc(a)?.s) - Number(!venc(b)?.s)); // contrato vencendo primeiro; o resto na ordem do banco
        return (
          <>
            <div className="un-ferr"><input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar fornecedor" aria-label="Procurar fornecedor" />
              <button type="button" className="un-bt p" onClick={() => setAberto("novo")}>Novo fornecedor</button></div>
            <div className="un-chips" role="group" aria-label="Filtro">{(Object.keys(FILTROS) as (keyof typeof FILTROS)[]).map((f) => {
              const n = todos.filter((x) => cabe(x, f)).length;
              return (f === "todos" || n > 0) && <button type="button" key={f} aria-pressed={!t && filtro === f} onClick={() => { setFiltro(f); setBusca(""); }}>{FILTROS[f]} <i>{n}</i></button>;
            })}</div>
            {vistos.length ? <Bloco><ul className="un-linhas">{vistos.map((x) => {
              const v = venc(x);
              return (
                <li key={x.id} className="un-fo-l">
                  <button type="button" onClick={() => setAberto(x)}>
                    <span><b>{x.nome}</b><small>{x.papel ?? "O que faz a confirmar"}</small><small>{x.contato ?? "Contato a localizar"}</small></span>
                    {v ? <Etiqueta s={v.s}>{v.texto}</Etiqueta> : x.situacao === "confirmado" ? <Etiqueta s="ok">Confirmado</Etiqueta> : x.situacao === "historico" ? <Etiqueta>Histórico</Etiqueta> : <Etiqueta s="atencao">Pendente</Etiqueta>}
                  </button>
                  <Contato x={x} />
                </li>);
            })}</ul></Bloco> : <Vazio titulo={todos.length ? "Nenhum fornecedor aqui." : "Nenhum fornecedor ainda."} />}
          </>
        );
      }}</Estado>
      {aberto && <Gaveta titulo={aberto === "novo" ? "Novo fornecedor" : aberto.nome} sub={aberto !== "novo" && aberto.papel} fechar={() => setAberto(null)}>
        <FormFornecedor x={aberto === "novo" ? undefined : aberto} pronto={() => { setAberto(null); l.reler(); }} /></Gaveta>}
    </>
  );
}
