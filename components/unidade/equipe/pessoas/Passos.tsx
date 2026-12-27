"use client";
import { useEffect, useRef, useState } from "react";
import { diaMes, hojeFortaleza } from "@/lib/unidade/formato";
import { useGravarParte } from "../../area";
import { useArea } from "../../contexto";
import { Etiqueta } from "../../ui";
import { falta, PASSO, Riscos, type FichaPessoa, type Passo } from "./comum";

// O que é cada passo e os modelos que ele usa (como na ficha da Camila)
const GUIA: Record<number, [string, string?]> = {
  1: ["Vaga e condições aprovadas antes de prometer salário, benefício ou data.", "F03"], 2: ["O DP confere função, jornada, salário e enquadramento.", "F02 e F03"],
  3: ["Ficha cadastral e documentos pessoais. Peça só o necessário.", "F04 e F05"], 4: ["Exame admissional feito na clínica, antes do primeiro dia."],
  5: ["Protocolo enviado pelo DP e aceito antes do início."], 6: ["Minuta revisada pelo DP antes de assinar.", "F06, F07, F33 e F38"],
  7: ["Declaração de vale-transporte e comprovantes de benefícios.", "F08, F09 e F10"], 8: ["Uniforme com recibo. EPI com registro de entrega e orientação.", "F17 e F18"],
  9: ["Boas-vindas, regras e confidencialidade. O uso de imagem é facultativo.", "F14, F15, F16 e F35"], 10: ["Cadastro no ponto e os acessos que a função precisa."],
  11: ["Conferir os 10 passos anteriores e liberar para começar.", "F05"],
};
const CHECK: Record<string, string> = { aberta: "Aberto", em_andamento: "Em andamento", concluida: "Concluído", concluida_com_excecoes: "Concluído com exceções", cancelada: "Cancelado" };

export function Passos({ d, lendo, mudou }: { d: FichaPessoa; lendo: boolean; mudou: () => void }) {
  const { link } = useArea();
  const [aberto, setAberto] = useState<number | null>(null);
  const n = d.passos.filter((p) => falta(p.status)).length;
  return (
    <>
      <div className="un-ps-topo"><b>{n ? `${n === 1 ? "Falta" : "Faltam"} ${n} de ${d.passos.length} passos` : "Tudo pronto para trabalhar"}</b><Riscos passos={d.passos} /></div>
      <ol className="un-linhas">{d.passos.map((p) => (
        <li key={p.ordem} className="un-ct-l un-ps-passo">
          <button type="button" aria-expanded={aberto === p.ordem} onClick={() => setAberto(aberto === p.ordem ? null : p.ordem)}>
            <span><b>{p.ordem}. {p.etapa}</b><small>{[p.data && diaMes(p.data), p.evidencia, p.observacao].filter(Boolean).join(" · ") || p.responsavel}</small></span>
            <Etiqueta s={p.status === "concluida" ? "ok" : !falta(p.status) ? undefined : p.status === "pendente" && (p.ordem === 4 || p.ordem === 5) ? "grave" : "atencao"}>{PASSO[p.status]}</Etiqueta>
          </button>
          {aberto === p.ordem && <FormPasso id={d.colaborador.id} p={p} lendo={lendo} pronto={async () => { await mudou(); setAberto(null); }} />}
        </li>))}</ol>
      {d.checklists.length > 0 && <>
        <h3 className="un-ps-h">Checklists desta pessoa</h3>
        <ul className="un-linhas un-baixas">{d.checklists.map((c) => <li key={c.id} className="un-pend"><b>{c.titulo}</b><Etiqueta s={c.status.startsWith("concluida") ? "ok" : undefined}>{CHECK[c.status]}</Etiqueta></li>)}</ul>
        <div className="un-botoes"><a className="un-bt" {...link("dia", "checklists")}>Abrir os checklists</a></div></>}
    </>
  );
}

function FormPasso({ id, p, lendo, pronto }: { id: number; p: Passo; lendo: boolean; pronto: () => void }) {
  const g = useGravarParte();
  const { link } = useArea();
  const [f, setF] = useState({ status: p.status, data: p.data ?? "", evidencia: p.evidencia ?? "", responsavel: p.responsavel, observacao: p.observacao ?? "" });
  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const hoje = hojeFortaleza(), ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.parentElement?.scrollIntoView({ block: "start", behavior: "smooth" }); }, []); // o passo aberto sobe, com os campos à vista
  // Marcar como feito agora sugere o dia de hoje; desistir tira a sugestão
  const situar = (s: string) => setF({ ...f, status: s, data: s === "concluida" && p.status !== s ? f.data || hoje : !p.data && f.data === hoje ? "" : f.data });
  const semProva = f.status === "concluida" && !f.evidencia.trim() && !f.observacao.trim();
  const [texto, modelos] = GUIA[p.ordem] ?? [""];
  return (
    <form ref={ref} className="un-form" onSubmit={async (e) => { e.preventDefault(); if (!semProva && (await g.gravar("api_admissao_passo_salvar", { colaborador_id: id, ordem: p.ordem, ...f }))) pronto(); }}>
      <p className="un-nota">{texto}</p>
      {modelos && <a className="un-liga" {...link("documentos", "modelos")}>{modelos.includes(" ") ? "Modelos" : "Modelo"} {modelos}</a>}
      <div className="un-chips un-quebra" role="group" aria-label="Situação do passo">{Object.entries(PASSO).map(([s, n]) => <button type="button" key={s} aria-pressed={f.status === s} onClick={() => situar(s)}>{n}</button>)}</div>
      <label>Onde está o documento<input value={f.evidencia} onChange={por("evidencia")} maxLength={300} placeholder="Pasta, e-mail, protocolo…" autoComplete="off" />{semProva && <small>Para marcar como feito, diga onde está o documento ou escreva uma observação.</small>}</label>
      <div className="un-dois">
        <label>Data real<input type="date" value={f.data} onChange={por("data")} /></label>
        <label>Responsável<input value={f.responsavel} onChange={por("responsavel")} maxLength={120} autoComplete="off" /></label>
      </div>
      <label>Observação<input value={f.observacao} onChange={por("observacao")} maxLength={500} autoComplete="off" /></label>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <button className="un-bt p un-largo" disabled={g.indo || lendo || semProva}>{g.indo || lendo ? "Gravando…" : "Gravar"}</button>
    </form>
  );
}
