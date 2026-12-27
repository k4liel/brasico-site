"use client";
import { useState } from "react";
import { hojeFortaleza, somarDias } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { Estado, Etiqueta, Gaveta, Seletor } from "../../ui";
import { aberto, Campo, Combinados, dia, Erro, juntar, useRascunho, type Combinado, type Novo } from "./comum";
import { SITUACAO, type FeedbackLinha, type SituacaoFb } from "./Feedbacks";

// Uma conversa: preparar (só quem escreveu vê), registrar, acompanhar as ações combinadas e encerrar.
type Remarcacao = { de?: string; para?: string; motivo: string; cancelado?: boolean };
type Dados = {
  feedback: { id: number; colaborador_id: number; status: SituacaoFb; gestor: string; data_prevista: string; data_realizada: string | null; criado_em: string; atualizado_em: string; proximo_encontro: string | null;
    ciencia_colaborador: string; registro: Record<string, string>; remarcacoes: Remarcacao[]; preparacao_privada: string | null; preparacao_autor_id: string | null };
  colaborador: { nome: string; cargo: string | null }; acoes: Combinado[]; anteriores_abertas: Combinado[];
};
const TEMAS: [string, string][] = [["ultima_quinzena", "Como foi a última quinzena"], ["entregas", "Entregas e pontos positivos"], ["dificuldades", "Dificuldades e condições de trabalho"], ["atendimento", "Atendimento e padrão Cicchetti"],
  ["comunicacao", "Comunicação e trabalho em equipe"], ["higiene_seguranca", "Higiene e segurança da função"], ["apoio_treinamento", "Apoio ou treinamento necessário"], ["compromissos", "Compromissos da liderança e do colaborador"],
  ["combinados_anteriores", "Combinados anteriores"], ["exemplos", "Exemplos concretos"], ["manifestacao", "Manifestação do colaborador"], ["apoio_solicitado", "Apoio solicitado"]];
const CIENCIA: Record<string, string> = { nao_registrada: "Não registrada", ciente: "Ciente", ciente_com_ressalva: "Ciente com ressalva", recusou_assinar: "Recusou assinar" };

type Props = { id: number; pessoa: string; cada: number; todos: FeedbackLinha[]; fechar: () => void; mudou: () => void; criarPlano: (n: Novo) => void };
export function Feedback(p: Props) {
  const l = useParte<Dados>("api_feedback", { id: p.id });
  const f = l.dados?.feedback;
  return (
    <Gaveta titulo={p.pessoa} sub={f && juntar(l.dados!.colaborador.cargo, f.data_realizada ? `realizada em ${dia(f.data_realizada)}` : `prevista para ${dia(f.data_prevista)}`, `gestor ${f.gestor}`)} fechar={p.fechar}>
      <Estado l={l}>{(d) => <Conversa key={d.feedback.status} d={d} p={p} gravou={() => { p.mudou(); return l.reler(); }} />}</Estado>
    </Gaveta>
  );
}

function Conversa({ d, p, gravou }: { d: Dados; p: Props; gravou: () => void }) {
  const f = d.feedback, g = useGravarParte();
  const marcado = f.status === "agendado", feito = f.status === "realizado" || f.status === "acoes_em_acompanhamento";
  const [parte, setParte] = useState<"preparar" | "registrar">(f.data_prevista > hojeFortaleza() ? "preparar" : "registrar");
  const [preparo, setPreparo] = useState(f.preparacao_privada ?? "");
  const [corrigir, setCorrigir] = useState(false);
  const operar = async (operacao: string, mais = {}) => { if (await g.gravar("api_feedback_salvar", { id: f.id, operacao, ...mais })) gravou(); };
  const abertas = d.acoes.filter(aberto).length, deOutro = !!f.preparacao_autor_id && f.preparacao_privada === null;
  const historia = f.remarcacoes.length > 0 && <details className="un-det" open={f.status === "cancelado"}><summary>{f.status === "cancelado" ? "Por que foi cancelada" : "Remarcações"}</summary><ul className="un-pendc">{f.remarcacoes.map((r, i) => <li key={i}>{r.cancelado ? "Cancelada" : `De ${dia(r.de!)} para ${dia(r.para!)}`}: {r.motivo}</li>)}</ul></details>;

  if (marcado || corrigir) return (
    <div className="un-dv">
      {marcado && <Seletor rotulo="Etapa" valor={parte} mudar={setParte} opcoes={[{ id: "preparar", nome: "Preparar" }, { id: "registrar", nome: "Registrar" }]} />}
      {d.anteriores_abertas.length > 0 && <section><h3>Combinados anteriores em aberto</h3><Combinados lista={d.anteriores_abertas} depois={gravou} /></section>}
      {!marcado || parte === "registrar" ? <>{f.preparacao_privada && <Preparo texto={f.preparacao_privada} />}<Registrar d={d} p={p} gravou={() => { setCorrigir(false); return gravou(); }} voltar={corrigir ? () => setCorrigir(false) : undefined} /></>
        : deOutro ? <p className="un-nota">Outro gestor já tem uma preparação privada nesta conversa.</p>
          : <form className="un-form" onSubmit={(e) => { e.preventDefault(); operar("preparar", { preparacao_privada: preparo }); }}>
            <Campo rotulo="Preparação privada" linhas={7} valor={preparo} mudar={setPreparo} nota="Só você vê. Não entra no registro da conversa." />
            <Erro>{g.erro}</Erro>
            <button className="un-bt p un-largo" disabled={g.indo || preparo === (f.preparacao_privada ?? "")}>{g.indo ? "Gravando…" : preparo && preparo === f.preparacao_privada ? "Gravado" : "Gravar"}</button>
          </form>}
      {marcado && <Desmarcar f={f} p={p} gravou={gravou} />}
      {historia}
    </div>
  );
  return (
    <div className="un-dv">
      <Etiqueta s={f.status === "encerrado" ? "ok" : f.status === "acoes_em_acompanhamento" ? "atencao" : undefined}>{SITUACAO[f.status]}</Etiqueta>
      {d.acoes.length > 0 && <section><h3>Ações combinadas</h3><Combinados lista={d.acoes} depois={gravou} /></section>}
      {f.status !== "cancelado" && <section><h3>A conversa</h3><dl className="un-dv-lido">{TEMAS.filter(([k]) => f.registro[k]?.trim()).map(([k, nome]) => <div key={k}><dt>{nome}</dt><dd>{f.registro[k]}</dd></div>)}
        <div><dt>Ciência do colaborador</dt><dd>{CIENCIA[f.ciencia_colaborador]}</dd></div>{f.proximo_encontro && <div><dt>Próximo encontro</dt><dd>{dia(f.proximo_encontro)}</dd></div>}</dl></section>}
      {f.preparacao_privada && <Preparo texto={f.preparacao_privada} />}
      {historia}
      {feito && <>
        <Erro>{g.erro}</Erro>
        <div className="un-botoes">
          <button type="button" className="un-bt p" disabled={g.indo || abertas > 0} onClick={() => operar("encerrar")}>Encerrar</button>
          <button type="button" className="un-bt" onClick={() => setCorrigir(true)}>Completar o registro</button>
          <button type="button" className="un-bt" onClick={() => p.criarPlano({ colaborador_id: f.colaborador_id, origem_ref: `feedback:${f.id}` })}>Criar plano</button>
        </div>
        {abertas > 0 && <p className="un-nota">Para encerrar, conclua ou cancele {abertas === 1 ? "a ação" : `as ${abertas} ações`} em aberto.</p>}
      </>}
    </div>
  );
}
const Preparo = ({ texto }: { texto: string }) => <details className="un-det"><summary>Sua preparação (só você vê)</summary><p className="un-dv-texto">{texto}</p></details>;

type NovaAcao = { assunto: string; responsavel: string; prazo: string; evidencia_esperada: string };
function Registrar({ d, p, gravou, voltar }: { d: Dados; p: Props; gravou: () => void; voltar?: () => void }) {
  const f = d.feedback, g = useGravarParte(), hoje = hojeFortaleza();
  const outras = p.todos.filter((x) => x.colaborador_id === f.colaborador_id && x.id !== f.id), marcada = outras.find((x) => x.status === "agendado");
  const r = useRascunho(`feedback:${f.id}`, { data_realizada: f.data_realizada ?? hoje, gestor: f.gestor, registro: {} as Record<string, string>, ciencia_colaborador: f.ciencia_colaborador, novas_acoes: [] as NovaAcao[], proximo_encontro: marcada ? "" : somarDias(hoje, p.cada) });
  const v = r.v;
  const acao = (i: number, m: Partial<NovaAcao>) => r.mudar({ novas_acoes: v.novas_acoes.map((a, k) => (k === i ? { ...a, ...m } : a)) });
  const registro = { ...f.registro, ...v.registro }; // no rascunho, só os temas em que se escreveu
  const escreveu = Object.values(registro).some((x) => x?.trim());
  // O banco guarda uma conversa por pessoa e dia: num dia que já teve outra (mesmo cancelada), a próxima não entraria na agenda
  const ocupado = !voltar && p.todos.some((x) => x.colaborador_id === f.colaborador_id && x.data_prevista === v.proximo_encontro && (x.status !== "agendado" || x.id === f.id));
  const salvar = async () => {
    // Completando: a próxima conversa já foi marcada. Mandar de novo uma data que foi remarcada criaria outra.
    const proximo_encontro = voltar ? (outras.some((x) => x.data_prevista === f.proximo_encontro) ? f.proximo_encontro : "") : v.proximo_encontro;
    if (await g.gravar("api_feedback_salvar", { id: f.id, operacao: "registrar", ...v, registro, proximo_encontro })) r.gravou(gravou);
  };
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
      <div>{TEMAS.map(([k, nome], i) => {
        const t = registro[k] ?? "";
        return <details key={k} className="un-det un-dv-tema" open={i === 0 || undefined}><summary data-feito={!!t.trim() || undefined}><span>{nome}{t.trim() && <small>{t}</small>}</span></summary>
          <textarea aria-label={nome} rows={3} value={t} onChange={(e) => r.mudar({ registro: { ...v.registro, [k]: e.target.value } })} /></details>;
      })}</div>
      <p className="un-nota">Relato confidencial ou informação de saúde não entra aqui.</p>
      <fieldset><legend>Novas ações combinadas</legend>
        {v.novas_acoes.map((a, i) => <div key={i} className="un-form un-dv-acao">
          <Campo rotulo="O que ficou combinado" valor={a.assunto} mudar={(assunto) => acao(i, { assunto })} />
          <div className="un-dois"><Campo rotulo="Quem faz" list="un-dv-nomes" valor={a.responsavel} mudar={(responsavel) => acao(i, { responsavel })} /><Campo rotulo="Até quando" type="date" valor={a.prazo} mudar={(prazo) => acao(i, { prazo })} /></div>
          <Campo rotulo="Evidência esperada" valor={a.evidencia_esperada} mudar={(evidencia_esperada) => acao(i, { evidencia_esperada })} placeholder="Como saber que foi feito" />
          <button type="button" className="un-liga" onClick={() => r.mudar({ novas_acoes: v.novas_acoes.filter((_, k) => k !== i) })}>Tirar esta ação</button></div>)}
        <button type="button" className="un-bt" onClick={() => r.mudar({ novas_acoes: [...v.novas_acoes, { assunto: "", responsavel: d.colaborador.nome, prazo: "", evidencia_esperada: "" }] })}>+ Ação</button>
      </fieldset>
      <div className="un-dois">
        <Campo rotulo="Data em que aconteceu" type="date" min={f.criado_em.slice(0, 10)} max={hoje} valor={v.data_realizada} mudar={(data_realizada) => r.mudar({ data_realizada })} />
        <Campo rotulo="Gestor" list="un-dv-nomes" valor={v.gestor} mudar={(gestor) => r.mudar({ gestor })} />
        <label>Ciência do colaborador<select value={v.ciencia_colaborador} onChange={(e) => r.mudar({ ciencia_colaborador: e.target.value })}>{Object.entries(CIENCIA).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>
        {!voltar && <Campo rotulo="Próximo encontro" type="date" min={hoje} valor={v.proximo_encontro} mudar={(proximo_encontro) => r.mudar({ proximo_encontro })} nota={ocupado ? "Já houve uma conversa marcada com esta pessoa neste dia. Escolha outro." : marcada ? `Já há uma conversa em ${dia(marcada.data_prevista)}.` : v.proximo_encontro ? "Já fica agendado." : undefined} />}
      </div>
      <Erro>{g.erro}</Erro>
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || !escreveu || !v.data_realizada || ocupado}>{g.indo ? "Gravando…" : voltar ? "Gravar" : "Registrar conversa"}</button>{voltar && <button type="button" className="un-bt" onClick={voltar}>Voltar</button>}</div>
      {!escreveu && <p className="un-nota">Para registrar, escreva em pelo menos um tema.</p>}
    </form>
  );
}

/** Remarcar ou cancelar uma conversa agendada: os dois pedem o motivo */
function Desmarcar({ f, p, gravou }: { f: Dados["feedback"]; p: Props; gravou: () => void }) {
  const g = useGravarParte();
  const [qual, setQual] = useState<"" | "remarcar" | "cancelar">("");
  const [data, setData] = useState("");
  const [motivo, setMotivo] = useState("");
  const ocupado = p.todos.some((x) => x.colaborador_id === f.colaborador_id && x.data_prevista === data);
  if (!qual) return <div className="un-botoes un-dv-fim"><button type="button" className="un-bt" onClick={() => setQual("remarcar")}>Remarcar</button><button type="button" className="un-bt" onClick={() => setQual("cancelar")}>Cancelar conversa</button></div>;
  return (
    <form className="un-form un-dv-fim" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_feedback_salvar", { id: f.id, operacao: qual, nova_data: data, motivo })) { setQual(""); gravou(); } }}>
      {qual === "remarcar" && <Campo rotulo="Nova data" type="date" min={hojeFortaleza()} valor={data} mudar={setData} nota={ocupado && "Já existe uma conversa com esta pessoa neste dia."} />}
      <Campo rotulo={qual === "remarcar" ? "Motivo da remarcação" : "Motivo do cancelamento"} valor={motivo} mudar={setMotivo} />
      <Erro>{g.erro}</Erro>
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || !motivo.trim() || (qual === "remarcar" && (!data || ocupado))}>{qual === "remarcar" ? "Remarcar" : "Cancelar conversa"}</button><button type="button" className="un-bt" onClick={() => setQual("")}>Voltar</button></div>
    </form>
  );
}
