"use client";
import { useState } from "react";
import { useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Gaveta, Seletor, Vazio } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { Campo, dia, Erro, EscolherPessoa, Filtro, juntar, Linha, Prazo, type Pessoa, type Visao } from "./comum";

// Treinamentos (api_controles, módulo treinamentos): o que foi ensinado, a quem, e se a prática foi vista.
const TIPOS = ["Integração", "Treinamento por setor", "Padrão da marca", "Boas práticas", "SST"];
const ETAPAS = [{ id: "planejado", nome: "Planejado" }, { id: "realizado", nome: "Realizado" }, { id: "prática observada", nome: "Prática observada" }];
type Situacao = "aberto" | "em_andamento" | "concluido" | "cancelado";
type Dados = { instrutor?: string; conteudo?: string; carga_horaria?: string; evidencia_pratica?: string };
type Campos = { descricao: string; tipo: string | null; colaborador_id: number | null; etapa: string | null; data: string | null; prazo: string | null; competencia: string | null; responsavel: string; comprovante_ref: string | null; dados: Dados };
type Treinamento = Campos & { id: number; pessoa: string | null; status: Situacao };
type Grupo = "abertos" | "concluido" | "cancelado";
const grupoDe = (s: Situacao): Grupo => (s === "aberto" || s === "em_andamento" ? "abertos" : s);
const etapaDe = (e: string | null) => ETAPAS.find((x) => x.id === e)?.nome ?? ETAPAS[0].nome;

export function Treinamentos({ quem, pessoas, novo, fecharNovo }: Visao) {
  const l = useParte<Treinamento[]>("api_controles", { modulo: "treinamentos" });
  const [grupo, setGrupo] = useState<Grupo>("abertos");
  const [qual, setQual] = useState(0);
  const fechar = () => { setQual(0); fecharNovo(); };
  return (
    <Estado l={l}>{(todos) => {
      const aberto = todos.find((t) => t.id === qual), dela = todos.filter((t) => !quem || t.colaborador_id === quem), vistos = dela.filter((t) => grupoDe(t.status) === grupo);
      const n = (g: Grupo) => dela.filter((t) => grupoDe(t.status) === g).length;
      return (
        <>
          <Filtro<Grupo> valor={grupo} mudar={setGrupo} opcoes={[["abertos", "A fazer", n("abertos")], ["concluido", "Concluídos", n("concluido")], ["cancelado", "Cancelados", n("cancelado")]]} />
          {vistos.length ? <Bloco><ul className="un-linhas">{vistos.map((t) => <Linha key={t.id} titulo={t.descricao} sub={juntar(t.pessoa ?? "Toda a unidade", t.tipo, t.data && dia(t.data))} abrir={() => { setQual(t.id); l.reler(); }}
            lado={grupo === "abertos" ? <><Prazo d={t.prazo} /><Etiqueta>{etapaDe(t.etapa)}</Etiqueta></> : grupo === "concluido" && <Etiqueta s={t.comprovante_ref ? "ok" : "atencao"}>{t.comprovante_ref ? "Com comprovante" : "Sem comprovante"}</Etiqueta>} />)}</ul></Bloco>
            : <Vazio titulo={grupo === "abertos" ? "Nenhum treinamento a fazer." : "Nada aqui ainda."} />}
          {(aberto || novo) && <Gaveta key={aberto?.id ?? "novo"} titulo={aberto?.descricao ?? "Novo treinamento"} sub={aberto && (aberto.pessoa ?? "Toda a unidade")} fechar={fechar}>
            <Form t={aberto} reler={l.reler} colaborador={novo?.colaborador_id} pessoas={pessoas} pronto={(s) => { fechar(); setGrupo(grupoDe(s)); l.reler(); }} /></Gaveta>}
        </>
      );
    }}</Estado>
  );
}

function Form({ t, reler, colaborador, pessoas, pronto }: { t?: Treinamento; reler: () => void; colaborador?: number; pessoas: Pessoa[]; pronto: (s: Situacao) => void }) {
  const g = useGravarPorCima();
  const [m, setM] = useState<Partial<Campos>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f: Campos = { ...(t ?? { descricao: "", tipo: TIPOS[0], colaborador_id: colaborador ?? null, etapa: ETAPAS[0].id, data: "", prazo: "", competencia: "", responsavel: "", comprovante_ref: "", dados: {} }), ...m };
  const por = (k: keyof Campos) => (v: string) => setM({ ...m, [k]: v });
  const dado = (k: keyof Dados) => (v: string) => setM({ ...m, dados: { ...f.dados, [k]: v } });
  const fechado = t?.status === "concluido" || t?.status === "cancelado";
  // Passou de planejado: está em andamento, como no quadro da Camila
  const andando: Situacao = f.etapa === ETAPAS[0].id && t?.status !== "em_andamento" ? "aberto" : "em_andamento";
  const salvar = async (status: Situacao) => { if (await g.gravar("api_controle_salvar", t, { ...f, modulo: "treinamentos", status }, reler)) pronto(status); };
  const falta = g.indo || !f.descricao.trim();
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); salvar(fechado ? t.status : andando); }}>
      <Campo rotulo="Treinamento" valor={f.descricao} mudar={por("descricao")} placeholder="Serviço de vinho, abertura do salão" />
      <EscolherPessoa pessoas={pessoas} valor={f.colaborador_id} mudar={(colaborador_id) => setM({ ...m, colaborador_id })} vazio="Toda a unidade" />
      <div className="un-dois">
        <label>Tipo<select value={f.tipo ?? ""} onChange={(e) => por("tipo")(e.target.value)}>{[...new Set([f.tipo ?? "", ...TIPOS])].filter(Boolean).sort((a, b) => TIPOS.indexOf(a) - TIPOS.indexOf(b)).map((x) => <option key={x}>{x}</option>)}</select></label>
        <Campo rotulo="Instrutor" list="un-dv-nomes" valor={f.dados.instrutor} mudar={dado("instrutor")} />
      </div>
      <div className="un-campo un-dv-etapa">Etapa<Seletor rotulo="Etapa" valor={f.etapa ?? ETAPAS[0].id} mudar={por("etapa")} opcoes={ETAPAS} /></div>
      <div className="un-dois"><Campo rotulo="Data" type="date" valor={f.data} mudar={por("data")} /><Campo rotulo="Prazo" type="date" valor={f.prazo} mudar={por("prazo")} /></div>
      {f.etapa === ETAPAS[2].id && <Campo rotulo="O que foi visto na prática" linhas={2} valor={f.dados.evidencia_pratica} mudar={dado("evidencia_pratica")} />}
      <Campo rotulo="Comprovante" valor={f.comprovante_ref} mudar={por("comprovante_ref")} placeholder="Onde está a lista de presença ou o certificado" nota={/^https?:\/\/\S+$/.test(f.comprovante_ref ?? "") && <a className="un-liga" href={f.comprovante_ref!} target="_blank" rel="noopener noreferrer">Abrir o comprovante</a>} />
      <details className="un-det"><summary>Mais detalhes</summary><div className="un-form">
        <Campo rotulo="Conteúdo" linhas={2} valor={f.dados.conteudo} mudar={dado("conteudo")} />
        <Campo rotulo="Carga horária" valor={f.dados.carga_horaria} mudar={dado("carga_horaria")} placeholder="2 horas" />
        <Campo rotulo="Responsável" list="un-dv-nomes" valor={f.responsavel} mudar={por("responsavel")} />
        <Campo rotulo="Competência" type="month" valor={f.competencia} mudar={por("competencia")} placeholder="AAAA-MM" />
      </div></details>
      <Erro>{g.erro}</Erro>
      <div className="un-botoes">
        <button className="un-bt p" disabled={falta}>{g.indo ? "Gravando…" : "Gravar"}</button>
        {fechado ? <button type="button" className="un-bt" disabled={falta} onClick={() => salvar("em_andamento")}>Reabrir</button> : <>
          {(t || f.etapa !== ETAPAS[0].id) && <button type="button" className="un-bt" disabled={falta || f.etapa === ETAPAS[0].id} onClick={() => salvar("concluido")}>Concluir</button>}
          {t && <button type="button" className="un-bt" disabled={falta} onClick={() => salvar("cancelado")}>Cancelar treinamento</button>}</>}
      </div>
    </form>
  );
}
