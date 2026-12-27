"use client";
import { useState } from "react";
import { diaSemana, hojeFortaleza, somarDias } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Gaveta, Vazio } from "../../ui";
import { Campo, dia, Erro, EscolherPessoa, Filtro, juntar, Linha, type Novo, type Pessoa, type Visao } from "./comum";
import { Feedback } from "./Feedback";

export type SituacaoFb = "agendado" | "realizado" | "acoes_em_acompanhamento" | "encerrado" | "cancelado";
export const SITUACAO: Record<SituacaoFb, string> = { agendado: "Agendado", realizado: "Realizado", acoes_em_acompanhamento: "Ações em acompanhamento", encerrado: "Encerrado", cancelado: "Cancelado" };
export type FeedbackLinha = {
  id: number; colaborador_id: number; pessoa: string; cargo: string | null; gestor: string; status: SituacaoFb;
  data_prevista: string; data_realizada: string | null; tem_preparacao: boolean; acoes_abertas: number; acoes_vencidas: number;
};
type Grupo = "agendados" | "acoes" | "feitos" | "cancelados";
const GRUPO: Record<SituacaoFb, Grupo> = { agendado: "agendados", acoes_em_acompanhamento: "acoes", realizado: "feitos", encerrado: "feitos", cancelado: "cancelados" };
type Contexto = { config: Record<string, { valor: unknown }> };

export function Feedbacks({ quem, pessoas, novo, fecharNovo, criarPlano }: Visao) {
  const l = useParte<FeedbackLinha[]>("api_feedbacks");
  const ctx = useParte<Contexto>("api_contexto");
  const [grupo, setGrupo] = useState<Grupo>("agendados");
  const [aberto, setAberto] = useState<{ id: number; pessoa: string } | null>(null);
  const [comecar, setComecar] = useState(false);
  const cada = Number(ctx.dados?.config.feedback_periodicidade_dias?.valor) || 15;
  const hoje = hojeFortaleza(), semana = somarDias(hoje, 7);
  return (
    <>
      {ctx.dados && !ctx.dados.config.feedback_data_inicial?.valor && <p className="un-aviso un-dv-aviso"><span>As conversas a cada {cada} dias ainda não têm data para começar.</span><button type="button" className="un-liga" onClick={() => setComecar(true)}>Escolher a data</button></p>}
      <Estado l={l}>{(todos) => {
        const dela = todos.filter((f) => !quem || f.colaborador_id === quem);
        const n = (g: Grupo) => dela.filter((f) => GRUPO[f.status] === g).length;
        const vistos = dela.filter((f) => GRUPO[f.status] === grupo), quando = (f: FeedbackLinha) => f.data_realizada ?? f.data_prevista;
        const blocos: [string, FeedbackLinha[]][] = grupo !== "agendados" ? [["", [...vistos].sort((a, b) => b.acoes_vencidas - a.acoes_vencidas || quando(b).localeCompare(quando(a)))]] : [
          ["Atrasados", vistos.filter((f) => f.data_prevista < hoje)], ["Hoje", vistos.filter((f) => f.data_prevista === hoje)],
          ["Próximos 7 dias", vistos.filter((f) => f.data_prevista > hoje && f.data_prevista <= semana)], ["Depois", vistos.filter((f) => f.data_prevista > semana)]];
        return (
          <>
            <Filtro<Grupo> valor={grupo} mudar={setGrupo} opcoes={[["agendados", "Agendados", n("agendados")], ["acoes", "Ações em acompanhamento", n("acoes")], ["feitos", "Realizados e encerrados", n("feitos")], ["cancelados", "Cancelados", n("cancelados")]]} />
            {vistos.length ? <div className="un-dv-g">{blocos.filter(([, fs]) => fs.length).map(([titulo, fs]) => (
              <Bloco key={titulo} titulo={titulo}><ul className="un-linhas">{fs.map((f) => <Linha key={f.id} titulo={f.pessoa} sub={juntar(f.cargo, `gestor ${f.gestor}`, f.tem_preparacao && f.status === "agendado" && "preparado")} lado={<Lado f={f} hoje={hoje} />} abrir={() => setAberto(f)} />)}</ul></Bloco>))}</div>
              : <Vazio titulo={grupo === "agendados" ? "Nenhuma conversa agendada." : grupo === "acoes" ? "Nenhuma ação em aberto." : "Nada aqui ainda."}>{grupo === "agendados" && "Já conversou com alguém? Agende para hoje e registre em seguida."}</Vazio>}
            {novo && <Agendar semente={novo} pessoas={pessoas} marcados={todos} fechar={fecharNovo} abrir={(f) => { fecharNovo(); l.reler(); setGrupo("agendados"); setAberto(f); }} />}
            {aberto && <Feedback key={aberto.id} id={aberto.id} pessoa={aberto.pessoa} cada={cada} todos={todos} fechar={() => setAberto(null)} mudou={l.reler} criarPlano={criarPlano} />}
          </>
        );
      }}</Estado>
      {comecar && <Comecar cada={cada} fechar={() => setComecar(false)} pronto={() => { setComecar(false); ctx.reler(); l.reler(); }} />}
    </>
  );
}

function Lado({ f, hoje }: { f: FeedbackLinha; hoje: string }) {
  if (f.status === "agendado") return f.data_prevista < hoje ? <Etiqueta s="grave">Venceu {dia(f.data_prevista)}</Etiqueta> : f.data_prevista > hoje ? <b>{diaSemana(f.data_prevista)} {dia(f.data_prevista)}</b> : null;
  return <>
    {f.status === "acoes_em_acompanhamento" ? <Etiqueta s={f.acoes_vencidas ? "grave" : "atencao"}>{f.acoes_vencidas ? `${f.acoes_vencidas} de ${f.acoes_abertas} vencidas` : `${f.acoes_abertas} em aberto`}</Etiqueta>
      : f.status !== "cancelado" && <Etiqueta s={f.status === "encerrado" ? "ok" : undefined}>{SITUACAO[f.status]}</Etiqueta>}
    <b>{dia(f.data_realizada ?? f.data_prevista)}</b></>;
}

function Agendar({ semente, pessoas, marcados, fechar, abrir }: { semente: Novo; pessoas: Pessoa[]; marcados: FeedbackLinha[]; fechar: () => void; abrir: (f: { id: number; pessoa: string }) => void }) {
  const g = useGravarParte();
  const hoje = hojeFortaleza();
  const gestorDe = (id?: number | null) => pessoas.find((p) => p.id === id)?.gestor ?? "";
  const [f, setF] = useState({ colaborador_id: semente.colaborador_id ?? null, data_prevista: hoje, gestor: gestorDe(semente.colaborador_id) });
  const dela = marcados.filter((m) => m.colaborador_id === f.colaborador_id);
  const mesmoDia = dela.find((m) => m.data_prevista === f.data_prevista), ja = mesmoDia ?? dela.find((m) => m.status === "agendado"); // o banco aceita uma conversa por pessoa e dia
  return (
    <Gaveta titulo="Agendar conversa" fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); const r = await g.gravar<{ id: number }>("api_feedback_salvar", { operacao: "agendar", ...f }); if (r) abrir({ id: r.ok.id, pessoa: pessoas.find((p) => p.id === f.colaborador_id)!.nome }); }}>
        <EscolherPessoa pessoas={pessoas} valor={f.colaborador_id} mudar={(id) => setF({ ...f, colaborador_id: id, gestor: gestorDe(id) })} />
        <Campo rotulo="Data" type="date" min={hoje} valor={f.data_prevista} mudar={(data_prevista) => setF({ ...f, data_prevista })} nota="A conversa já aconteceu? Agende para hoje e registre em seguida." />
        <Campo rotulo="Gestor responsável" list="un-dv-nomes" valor={f.gestor} mudar={(gestor) => setF({ ...f, gestor })} />
        {ja && <p className="un-aviso un-dv-aviso"><span>{mesmoDia ? `Já existe uma conversa neste dia (${SITUACAO[mesmoDia.status].toLowerCase()}).` : `Já há uma conversa agendada para ${dia(ja.data_prevista)}.`}</span><button type="button" className="un-liga" onClick={() => abrir(ja)}>Abrir</button></p>}
        <Erro>{g.erro}</Erro>
        <button className="un-bt p un-largo" disabled={g.indo || !f.colaborador_id || !f.data_prevista || !!mesmoDia}>{g.indo ? "Gravando…" : "Agendar"}</button>
      </form>
    </Gaveta>
  );
}

function Comecar({ cada, fechar, pronto }: { cada: number; fechar: () => void; pronto: () => void }) {
  const g = useGravarParte();
  const hoje = hojeFortaleza();
  const [valor, setValor] = useState(hoje);
  return (
    <Gaveta titulo={`Conversas a cada ${cada} dias`} fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_config_salvar", { chave: "feedback_data_inicial", valor })) pronto(); }}>
        <p>Cada pessoa ativa que ainda não tem conversa marcada ganha uma neste dia. Depois é só remarcar as que precisar.</p>
        <Campo rotulo="Primeiro dia" type="date" min={hoje} valor={valor} mudar={setValor} />
        <Erro>{g.erro}</Erro>
        <button className="un-bt p un-largo" disabled={g.indo || !valor}>{g.indo ? "Gravando…" : "Começar"}</button>
      </form>
    </Gaveta>
  );
}
