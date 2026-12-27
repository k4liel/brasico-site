"use client";
import { useState } from "react";
import { hojeFortaleza } from "@/lib/unidade/formato";
import { useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Gaveta, Seletor, Vazio } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { Campo, dia, Erro, EscolherPessoa, Filtro, juntar, Linha, Prazo, useRascunho, type Novo, type Pessoa, type Visao } from "./comum";

// Plano de desenvolvimento (PDI): só se conclui com evidência de evolução; prazo vencido não conclui.
type Situacao = "aberto" | "em_andamento" | "concluido" | "cancelado";
type Campos = { colaborador_id: number | null; objetivo: string; competencia: string | null; situacao_observada: string | null; resultado_esperado: string | null; acao_pratica: string | null; apoio: string | null; responsavel: string; compromisso_lideranca: string | null; prazo: string | null };
type Plano = Campos & { id: number; pessoa: string; status: Situacao; evidencia_evolucao: string | null; reunioes: { data: string; registro: string; por: string }[]; concluido_em: string | null; concluido_por: string | null; atualizado_em: string };
type Grupo = "abertos" | "concluido" | "cancelado";
const grupoDe = (s: Situacao): Grupo => (s === "aberto" || s === "em_andamento" ? "abertos" : s);

export function Planos({ quem, pessoas, novo, fecharNovo }: Visao) {
  const l = useParte<Plano[]>("api_pdis");
  const [grupo, setGrupo] = useState<Grupo>("abertos");
  const [aberto, setAberto] = useState(0);
  return (
    <Estado l={l}>{(todos) => {
      const dela = todos.filter((d) => !quem || d.colaborador_id === quem), vistos = dela.filter((d) => grupoDe(d.status) === grupo);
      const n = (g: Grupo) => dela.filter((d) => grupoDe(d.status) === g).length, atual = todos.find((d) => d.id === aberto);
      return (
        <>
          <Filtro<Grupo> valor={grupo} mudar={setGrupo} opcoes={[["abertos", "Em aberto", n("abertos")], ["concluido", "Concluídos", n("concluido")], ["cancelado", "Cancelados", n("cancelado")]]} />
          {vistos.length ? <Bloco><ul className="un-linhas">{vistos.map((d) => <Linha key={d.id} titulo={d.pessoa} abrir={() => { setAberto(d.id); l.reler(); }}
            sub={juntar(d.objetivo, d.reunioes.length > 0 && `${d.reunioes.length} ${d.reunioes.length === 1 ? "acompanhamento" : "acompanhamentos"}`)} lado={grupo === "abertos" ? <Prazo d={d.prazo} /> : d.concluido_em && <b>{dia(d.concluido_em)}</b>} />)}</ul></Bloco>
            : <Vazio titulo={grupo === "abertos" ? "Nenhum plano em aberto." : "Nada aqui ainda."}>{grupo === "abertos" && "Um plano pode nascer de uma conversa ou de uma avaliação."}</Vazio>}
          {novo && <Gaveta titulo="Novo plano" sub={novo.origem_ref && (novo.origem_ref.startsWith("feedback") ? "A partir da conversa" : "A partir da avaliação")} fechar={fecharNovo}>
            <Form semente={novo} pessoas={pessoas} pronto={() => { fecharNovo(); setGrupo("abertos"); l.reler(); }} reler={l.reler} /></Gaveta>}
          {atual && <Gaveta titulo={atual.pessoa} sub={atual.objetivo} fechar={() => setAberto(0)}><Um d={atual} pessoas={pessoas} gravou={l.reler} /></Gaveta>}
        </>
      );
    }}</Estado>
  );
}

const camposDe = (d: Plano): Campos => ({ colaborador_id: d.colaborador_id, objetivo: d.objetivo, competencia: d.competencia, situacao_observada: d.situacao_observada, resultado_esperado: d.resultado_esperado, acao_pratica: d.acao_pratica, apoio: d.apoio, responsavel: d.responsavel, compromisso_lideranca: d.compromisso_lideranca, prazo: d.prazo });
const LIDOS: [keyof Campos, string][] = [["acao_pratica", "Ação prática"], ["resultado_esperado", "Resultado esperado"], ["situacao_observada", "Situação observada"], ["competencia", "Competência ou comportamento"], ["apoio", "Treinamento ou apoio"], ["compromisso_lideranca", "Compromisso da liderança"], ["responsavel", "Responsável pela ação"]];

function Um({ d, pessoas, gravou }: { d: Plano; pessoas: Pessoa[]; gravou: () => void }) {
  const g = useGravarPorCima(), hoje = hojeFortaleza(), emAberto = grupoDe(d.status) === "abertos";
  const [parte, setParte] = useState<"acompanhar" | "plano">("acompanhar");
  const r = useRascunho(`plano-acompanhar:${d.id}`, { data: hoje, registro: "", evidencia: d.evidencia_evolucao ?? "" });
  const { data, registro, evidencia } = r.v;
  // O acompanhamento escrito vai junto também ao concluir ou cancelar
  const salvar = async (status: Situacao) => { if (await g.gravar("api_pdi_salvar", d, emAberto ? { status, evidencia_evolucao: evidencia, nova_reuniao: registro.trim(), nova_reuniao_data: data || hoje } : { status }, gravou)) r.gravou(gravou); };
  const reunioes = d.reunioes.length > 0 && <section><h3>Acompanhamentos</h3><dl className="un-dv-lido">{[...d.reunioes].reverse().map((r, i) => <div key={i}><dt>{juntar(r.data && dia(r.data), r.por)}</dt><dd>{r.registro}</dd></div>)}</dl></section>;
  const lido = <dl className="un-dv-lido">{LIDOS.filter(([k]) => d[k]).map(([k, nome]) => <div key={k}><dt>{nome}</dt><dd>{d[k]}</dd></div>)}</dl>;
  if (!emAberto) return (
    <div className="un-dv">
      <Etiqueta s={d.status === "concluido" ? "ok" : undefined}>{d.status === "concluido" ? `Concluído${d.concluido_em ? ` em ${dia(d.concluido_em)}` : ""}` : "Cancelado"}</Etiqueta>
      {d.evidencia_evolucao && <section><h3>Evidência de evolução</h3><p className="un-dv-texto">{d.evidencia_evolucao}</p></section>}
      {lido}{reunioes}<Erro>{g.erro}</Erro>
      <div className="un-botoes"><button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar("em_andamento")}>Reabrir</button></div>
    </div>
  );
  return (
    <div className="un-dv">
      <Seletor rotulo="O que fazer" valor={parte} mudar={setParte} opcoes={[{ id: "acompanhar", nome: "Acompanhar" }, { id: "plano", nome: "Mudar o plano" }]} />
      {parte === "plano" ? <Form d={d} semente={{}} pessoas={pessoas} pronto={async () => { await gravou(); setParte("acompanhar"); }} reler={gravou} /> : <>
        {d.prazo && <p><Prazo d={d.prazo} /></p>}{lido}
        <form className="un-form un-dv-fim" onSubmit={(e) => { e.preventDefault(); salvar("em_andamento"); }}>
          <Campo rotulo="Novo acompanhamento" linhas={3} valor={registro} mudar={(x) => r.mudar({ registro: x })} placeholder="O que evoluiu e o que falta" />
          <Campo rotulo="Data" type="date" max={hoje} valor={data} mudar={(x) => r.mudar({ data: x })} />
          <button className="un-bt p" disabled={g.indo || !registro.trim() || !data}>{g.indo ? "Gravando…" : "Gravar acompanhamento"}</button>
        </form>
        {reunioes}
        <form className="un-form un-dv-fim" onSubmit={(e) => { e.preventDefault(); salvar("concluido"); }}>
          <Campo rotulo="Evidência de evolução" linhas={2} valor={evidencia} mudar={(x) => r.mudar({ evidencia: x })} nota={!evidencia.trim() && "Escreva para poder concluir o plano."} />
          <Erro>{g.erro}</Erro>
          <div className="un-botoes"><button className="un-bt p" disabled={g.indo || !evidencia.trim()}>Concluir plano</button><button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar("cancelado")}>Cancelar plano</button></div>
        </form>
      </>}
    </div>
  );
}

function Form({ d, semente, pessoas, pronto, reler }: { d?: Plano; semente: Novo; pessoas: Pessoa[]; pronto: () => void; reler: () => void }) {
  const g = useGravarPorCima();
  const vazio: Campos = { colaborador_id: semente.colaborador_id ?? null, objetivo: "", competencia: "", situacao_observada: "", resultado_esperado: "", acao_pratica: "", apoio: "", responsavel: "", compromisso_lideranca: "", prazo: "" };
  const r = useRascunho<Campos>(d ? `plano:${d.id}` : `plano:novo:${semente.colaborador_id ?? ""}:${semente.origem_ref ?? ""}`, d ? camposDe(d) : vazio);
  const f = r.v, por = (k: keyof Campos) => (v: string) => r.mudar({ [k]: v });
  return (
    <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_pdi_salvar", d, d ? { ...f } : { ...f, origem_ref: semente.origem_ref }, reler)) r.gravou(pronto); }}>
      {!d && <EscolherPessoa pessoas={pessoas} valor={f.colaborador_id} mudar={(colaborador_id) => r.mudar({ colaborador_id })} />}
      <Campo rotulo="Objetivo" valor={f.objetivo} mudar={por("objetivo")} />
      <Campo rotulo="Ação prática" linhas={2} valor={f.acao_pratica} mudar={por("acao_pratica")} placeholder="O que a pessoa vai fazer" />
      <div className="un-dois"><Campo rotulo="Responsável pela ação" list="un-dv-nomes" valor={f.responsavel} mudar={por("responsavel")} /><Campo rotulo="Prazo" type="date" valor={f.prazo} mudar={por("prazo")} /></div>
      <details className="un-det" open={!!d || undefined}><summary>Mais detalhes</summary><div className="un-form">
        <Campo rotulo="Resultado esperado" valor={f.resultado_esperado} mudar={por("resultado_esperado")} />
        <Campo rotulo="Situação observada" linhas={2} valor={f.situacao_observada} mudar={por("situacao_observada")} />
        <Campo rotulo="Competência ou comportamento" valor={f.competencia} mudar={por("competencia")} />
        <Campo rotulo="Treinamento ou apoio" valor={f.apoio} mudar={por("apoio")} />
        <Campo rotulo="Compromisso da liderança" valor={f.compromisso_lideranca} mudar={por("compromisso_lideranca")} />
      </div></details>
      <Erro>{g.erro}</Erro>
      <button className="un-bt p un-largo" disabled={g.indo || !f.objetivo.trim() || !f.colaborador_id}>{g.indo ? "Gravando…" : d ? "Gravar" : "Criar plano"}</button>
    </form>
  );
}
