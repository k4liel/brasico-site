"use client";
import { useState } from "react";
import { useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Gaveta, Vazio } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { Opcoes, porSetor, saiu, SETORES, type Pessoa } from "./comum";

type Vaga = { id: number; setor: string | null; cargo: string; turno: string | null; horario: string | null; contratacao: string | null; candidato: string | null; etapa: string; status: string; colaborador_id: number | null; observacao: string | null };
const STATUS: Record<string, string> = { aberta: "Aberta", em_selecao: "Em seleção", preenchida: "Preenchida", cancelada: "Cancelada" };
const ETAPA: Record<string, string> = { aprovacao_vaga: "Aprovação da vaga", condicoes_dp: "Condições conferidas pelo DP", selecao: "Seleção", cadastro_documentos: "Cadastro e documentos", aso: "Clínica e ASO", protocolo: "Protocolo de admissão", contrato: "Contrato e termos", integracao: "Integração", conferencia_final: "Conferência final" };
const aberta = (v: Vaga) => v.status === "aberta" || v.status === "em_selecao";

export function Vagas() {
  const l = useParte<Vaga[]>("api_vagas");
  const [filtro, setFiltro] = useState("abertas");
  const [vaga, setVaga] = useState<number | "nova" | null>(null);
  return (
    <Estado l={l}>{(todas) => {
      const filtros: [string, string, Vaga[]][] = [["abertas", "Em aberto", todas.filter(aberta)], ["preenchida", "Preenchidas", todas.filter((v) => v.status === "preenchida")], ["cancelada", "Canceladas", todas.filter((v) => v.status === "cancelada")]];
      const ha = filtros.filter(([id, , vs]) => id === "abertas" || vs.length), certo = ha.find(([id]) => id === filtro) ?? ha[0];
      return (
        <>
          <div className="un-ferr un-ps-ferr">
            <div className="un-chips" role="group" aria-label="Filtro">{ha.map(([id, n, vs]) => <button type="button" key={id} aria-pressed={certo[0] === id} onClick={() => setFiltro(id)}>{n} <i>{vs.length}</i></button>)}</div>
            <button type="button" className="un-bt p" onClick={() => setVaga("nova")}>Abrir vaga</button>
          </div>
          {certo[2].length ? <div className="un-colunas">{porSetor(certo[2]).map(([s, vs]) => (
            <Bloco key={s} titulo={s} lado={<span className="un-nota">{vs.length} {vs.length === 1 ? "vaga" : "vagas"}</span>}><ul className="un-linhas">{vs.map((v) => (
              <li key={v.id} className="un-ct-l"><button type="button" onClick={() => { setVaga(v.id); l.reler(); }}>
                <span><b>{v.cargo}</b><small>{[v.turno, v.horario].filter(Boolean).join(" · ") || "Horário a definir"}</small>{aberta(v) && (v.candidato || v.etapa !== "aprovacao_vaga") && <small className="un-ps-prox">{[v.candidato, ETAPA[v.etapa]].filter(Boolean).join(" · ")}</small>}</span>
                {v.status === "em_selecao" && <Etiqueta s="atencao">Em seleção</Etiqueta>}
              </button></li>))}</ul></Bloco>))}</div>
            : <Vazio titulo="Nenhuma vaga em aberto.">Precisa de alguém? Abra a vaga e acompanhe até a contratação.</Vazio>}
          {vaga && <FormVaga v={todas.find((v) => v.id === vaga)} reler={l.reler} fechar={() => setVaga(null)} pronto={async () => { await l.reler(); setVaga(null); }} />}
        </>
      );
    }}</Estado>
  );
}

function FormVaga({ v, reler, fechar, pronto }: { v?: Vaga; reler: () => void; fechar: () => void; pronto: () => void }) {
  const g = useGravarPorCima();
  const [gravou, setGravou] = useState(false), indo = g.indo || gravou; // só fecha com o dado novo na lista
  const equipe = useParte<Pessoa[]>("api_equipe").dados;
  const vaga = { cargo: v?.cargo ?? "", setor: v?.setor ?? "", turno: v?.turno ?? "", horario: v?.horario ?? "", contratacao: v?.contratacao ?? "", candidato: v?.candidato ?? "", etapa: v?.etapa ?? "aprovacao_vaga", status: v?.status ?? "aberta", colaborador_id: v?.colaborador_id ? String(v.colaborador_id) : "", observacao: v?.observacao ?? "" };
  const [m, setM] = useState<Partial<typeof vaga>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f = { ...vaga, ...m };
  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setM({ ...m, [k]: e.target.value });
  const salvar = async () => {
    // Vazio vai como nulo, igual às telas da Camila
    if (await g.gravar("api_vaga_salvar", v, Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.trim() || null])), reler)) { setGravou(true); pronto(); }
  };
  return (
    <Gaveta titulo={v ? v.cargo : "Abrir vaga"} sub={v?.setor} fechar={fechar}>
      <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (f.cargo.trim()) salvar(); }}>
        {v && <fieldset><legend>Situação</legend><div className="un-chips un-quebra">{Object.entries(STATUS).map(([id, n]) => <button type="button" key={id} aria-pressed={f.status === id} onClick={() => setM({ ...m, status: id })}>{n}</button>)}</div></fieldset>}
        {v && f.status === "preenchida" && <label>Quem foi contratado<select value={f.colaborador_id} onChange={por("colaborador_id")}><option value="">Escolher</option>{!equipe && f.colaborador_id && <option value={f.colaborador_id}>Carregando…</option>}{equipe?.filter((p) => !saiu(p) || String(p.id) === f.colaborador_id).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select><small>Não achou? Inclua a pessoa em Equipe e volte aqui.</small></label>}
        <label>Cargo<input value={f.cargo} onChange={por("cargo")} maxLength={80} autoComplete="off" /></label>
        <div className="un-dois">
          <label>Setor<select value={f.setor} onChange={por("setor")}><Opcoes de={SETORES} atual={v?.setor} vazio /></select></label>
          <label>Turno<input value={f.turno} onChange={por("turno")} list="un-ps-turnos" maxLength={40} autoComplete="off" /></label>
        </div>
        <label>Horário<input value={f.horario} onChange={por("horario")} maxLength={120} autoComplete="off" /></label>
        <datalist id="un-ps-turnos"><option value="Abertura" /><option value="Intermediário" /><option value="Fechamento" /></datalist>
        <label>Contratação (a validar com o DP)<input value={f.contratacao} onChange={por("contratacao")} maxLength={120} autoComplete="off" /><small>Salário e benefício só se prometem depois da aprovação.</small></label>
        <label>Candidato<input value={f.candidato} onChange={por("candidato")} maxLength={120} autoComplete="off" /></label>
        <label>Etapa<select value={f.etapa} onChange={por("etapa")}><Opcoes de={ETAPA} atual={v?.etapa} /></select></label>
        <label>Observação<textarea value={f.observacao} onChange={por("observacao")} maxLength={1000} /></label>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={indo || !f.cargo.trim()}>{indo ? "Gravando…" : v ? "Gravar" : "Abrir vaga"}</button>
      </form>
    </Gaveta>
  );
}
