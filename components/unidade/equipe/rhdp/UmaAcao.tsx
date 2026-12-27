"use client";
import { useState } from "react";
import { diaMes } from "@/lib/unidade/formato";
import { useParte } from "../../area";
import { useArea } from "../../contexto";
import { Gaveta } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { ASSUNTOS, encerrado, nulo, responsavel, SITUACAO, type Acao, type Pessoa } from "./dados";
import { Detalhe, Quem, type Gravador } from "./Detalhe";

/** Uma ação da casa (a "pendência" das telas da Camila): o que, quem, até quando. Sem `a`, uma nova. */
export function UmaAcao({ a, assunto, reler, fechar, pronto }: { a?: Acao; assunto: string; reler: () => void; fechar: () => void; pronto: (fechou: boolean) => void }) {
  const { texto } = useArea();
  const g = useGravarPorCima();
  const [editando, setEditando] = useState(!a);
  const gravar = async (x: Partial<Acao>, fechou = true) => { if (await g.gravar("api_acao_salvar", a, x, reler)) pronto(fechou); };
  return (
    <Gaveta titulo={a ? texto(a.assunto) : "Nova ação"} sub={a && (ASSUNTOS[a.modulo] ?? a.modulo)} fechar={fechar}>
      {!editando && a ? (
        <Detalhe status={a.status} g={g} editar={() => setEditando(true)} concluir={(evidencia) => gravar({ status: "concluida", evidencia })} reabrir={() => gravar({ status: "aberta" }, false)}
          passo={{ nome: "Situação", opcoes: ["aberta", "em_andamento", "aguardando"].map((s) => [s, SITUACAO[s]]), valor: a.status, mudar: (s) => gravar({ status: s as Acao["status"] }, false) }}
          prova={{ rotulo: "O que ficou resolvido?", dica: "O resultado, ou onde está o papel que comprova.", exige: true, inicial: a.evidencia }}
          linhas={[["Próxima ação", a.proxima_acao], ["Descrição", a.descricao], ["Responsável", responsavel(a.responsavel) || "A definir"], ["Prazo", a.prazo ? diaMes(a.prazo) : "Sem prazo"], ["Pessoa", a.pessoa], ["Setor", a.setor], ["Resultado", a.evidencia],
            ["Concluída por", a.concluida_em && `${a.concluida_por}, ${diaMes(a.concluida_em.slice(0, 10))}`], ["Origem", a.origem]]} />
      ) : <Form a={a} assunto={assunto} g={g} gravar={gravar} voltar={() => { g.setErro(""); setEditando(false); }} />}
    </Gaveta>
  );
}

function Form({ a, assunto, g, gravar, voltar }: { a?: Acao; assunto: string; g: Gravador; gravar: (x: Partial<Acao>) => void; voltar: () => void }) {
  const pessoas = useParte<Pessoa[]>("api_equipe").dados ?? [];
  const lido = { assunto: a?.assunto ?? "", modulo: a?.modulo ?? (ASSUNTOS[assunto] ? assunto : "geral"), descricao: a?.descricao ?? "", pessoa: String(a?.colaborador_id ?? ""), setor: a?.setor ?? "", resp: responsavel(a?.responsavel), prazo: a?.prazo ?? "", proxima: a?.proxima_acao ?? "", evidencia: a?.evidencia ?? "" };
  const [mudei, setMudei] = useState<Partial<typeof lido>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f = { ...lido, ...mudei };
  const por = (c: keyof typeof f) => (e: { target: { value: string } }) => setMudei({ ...mudei, [c]: e.target.value });
  const falta = !f.assunto.trim() || (a?.status === "concluida" && !f.evidencia.trim());
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); gravar({ assunto: f.assunto, modulo: f.modulo, descricao: nulo(f.descricao), colaborador_id: f.pessoa ? +f.pessoa : null, setor: nulo(f.setor), responsavel: f.resp, prazo: nulo(f.prazo), proxima_acao: nulo(f.proxima), evidencia: nulo(f.evidencia) }); }}>
      <label>O que precisa ser feito?<input value={f.assunto} onChange={por("assunto")} maxLength={200} autoComplete="off" /></label>
      <label>Assunto<select value={f.modulo} onChange={por("modulo")}>{!ASSUNTOS[f.modulo] && <option>{f.modulo}</option>}{Object.entries(ASSUNTOS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
      <Quem pessoas={pessoas} atual={a} pessoa={f.pessoa} mudarPessoa={(pessoa) => setMudei({ ...mudei, pessoa })} resp={f.resp} mudarResp={(resp) => setMudei({ ...mudei, resp })}><label>Até quando<input type="date" value={f.prazo} onChange={por("prazo")} /></label></Quem>
      <label>Próxima ação (se quiser)<input value={f.proxima} onChange={por("proxima")} maxLength={300} autoComplete="off" /></label>
      <label>Descrição (se quiser)<textarea value={f.descricao} onChange={por("descricao")} maxLength={2000} /></label>
      <label>Setor (se quiser)<input value={f.setor} onChange={por("setor")} maxLength={60} autoComplete="off" /></label>
      {a?.evidencia && <label>Resultado<textarea value={f.evidencia} onChange={por("evidencia")} maxLength={600} /></label>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || falta}>{g.indo ? "Gravando…" : a ? "Gravar" : "Criar"}</button>
        {a && <button type="button" className="un-bt" disabled={g.indo} onClick={voltar}>Voltar</button>}
        {a && !encerrado(a.status) && <button type="button" className="un-bt" disabled={g.indo} onClick={() => gravar({ status: "cancelada" })}>Cancelar ação</button>}</div>
    </form>
  );
}
