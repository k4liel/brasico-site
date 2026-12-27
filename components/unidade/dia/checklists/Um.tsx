"use client";
import { useEffect, useRef, useState } from "react";
import { diaMes, hojeFortaleza } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { useArea } from "../../contexto";
import { Estado, Etiqueta, Gaveta } from "../../ui";
import { aberto, diaHora, nomeDe, periodoDe, type Detalhe, type Item, type Resultado } from "./dados";

const RESPOSTAS = [["ok", "Verificado"], ["falha", "Desvio"], ["nao_aplicavel", "Não se aplica"]] as const;
const ACAO: Record<string, string> = { aberta: "Ação aberta", em_andamento: "Ação em andamento", aguardando: "Ação aguardando", concluida: "Ação concluída", cancelada: "Ação cancelada" };

/** Um checklist aberto: cada toque grava na hora. `mudou` avisa a lista. */
export function Um({ id, eu, aviso, fechar, mudou, concluido }: { id: number; eu: string; aviso?: string; fechar: () => void; mudou: () => void; concluido: (nome: string) => void }) {
  const { texto } = useArea();
  const l = useParte<Detalhe>("api_checklist", { id });
  const g = useGravarParte();
  const [feito, setFeito] = useState<Record<number, Partial<Item>>>({}); // o que se gravou aqui vale por cima do que foi lido
  const [indo, setIndo] = useState(0);
  const saiu = useRef(false), mexeu = useRef(false);
  useEffect(() => { saiu.current = false; return () => { saiu.current = true; }; }, []);
  const ocupado = (n: 1 | -1) => { mexeu.current = true; setIndo((x) => x + n); if (n < 0 && saiu.current) mudou(); }; // acabou de gravar depois de fechar a gaveta
  const e = l.dados?.execucao;
  return (
    <Gaveta titulo={e ? texto(nomeDe(e)) : "Checklist"} sub={e && [periodoDe(e), texto(e.responsavel)].filter(Boolean).join(" · ")} fechar={() => { if (mexeu.current) mudou(); fechar(); }}>
      <Estado l={l}>{({ execucao, itens: lidos }) => {
        const itens = lidos.map((i) => ({ ...i, ...feito[i.id] })), pode = aberto(execucao);
        const feitos = itens.filter((i) => i.resultado !== "pendente").length;
        const faltam = itens.filter((i) => i.obrigatorio && i.resultado === "pendente").length;
        const aprovar = itens.filter((i) => i.obrigatorio && i.resultado === "nao_aplicavel" && !i.na_aprovado_por);
        const opcionais = itens.length - feitos - faltam;
        const concluir = async () => {
          if (await g.gravar("api_checklist_concluir", { id })) { mudou(); concluido(texto(nomeDe(execucao))); }
          else { setFeito({}); l.reler(); } // outra pessoa pode ter mudado ou concluído: vale o que está no banco
        };
        return (
          <>
            {aviso && <p className="un-aviso" role="status">{aviso}</p>}
            {execucao.concluida_em && <p className="un-aviso">Concluído em {diaHora(execucao.concluida_em)} por {execucao.concluida_por}.</p>}
            <ol className="un-ck">{itens.map((i) => <Linha key={i.id} i={i} pode={pode} eu={eu} responsavel={execucao.responsavel} ocupado={ocupado} aplicar={(x) => setFeito((f) => ({ ...f, [i.id]: { ...f[i.id], ...x } }))} />)}</ol>
            {pode && <div className="un-ck-pe">
              <div className="un-trilha" role="progressbar" aria-label="Itens respondidos" aria-valuenow={feitos} aria-valuemax={itens.length}><i style={{ width: `${(feitos / (itens.length || 1)) * 100}%` }} /></div>
              {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
              <div><span><b>{feitos} de {itens.length}</b><small>{faltam ? (faltam === 1 ? "Falta 1 item" : `Faltam ${faltam} itens`) : aprovar.length ? (aprovar.some((i) => i.respondido_por !== eu) ? "Falta a sua aprovação" : "Falta outra pessoa aprovar") : opcionais ? `${opcionais} ${opcionais === 1 ? "opcional" : "opcionais"} em branco` : "Depois de concluir, não muda mais"}</small></span>
                <button type="button" className="un-bt p" disabled={!!faltam || aprovar.length > 0 || indo > 0 || g.indo} onClick={concluir}>{g.indo ? "Concluindo…" : "Concluir"}</button></div>
            </div>}
          </>
        );
      }}</Estado>
    </Gaveta>
  );
}

function Linha({ i, pode, eu, responsavel, ocupado, aplicar }: { i: Item; pode: boolean; eu: string; responsavel: string; ocupado: (n: 1 | -1) => void; aplicar: (x: Partial<Item>) => void }) {
  const { texto } = useArea();
  const g = useGravarParte();
  const [form, setForm] = useState<Resultado | null>(null);
  const [f, setF] = useState({ justificativa: "", evidencia: "", responsavel, prazo: "" });
  const por = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  const gravar = async (funcao: string, args: Record<string, unknown>) => { ocupado(1); const r = await g.gravar(funcao, { item_id: i.id, ...args }); ocupado(-1); return r; };

  const tocar = async (r: Resultado) => {
    if (g.indo) return;
    g.setErro("");
    if (r !== "ok" || i.exige_evidencia) {
      if (form === r) return setForm(null);
      setF({ ...f, justificativa: f.justificativa || (i.resultado === r && i.justificativa) || "", evidencia: f.evidencia || i.evidencia || "" });
      return setForm(r);
    }
    // Verificado é um toque só: marca na hora e volta atrás se não gravar. Tocar de novo desmarca.
    const novo = i.resultado === "ok" ? "pendente" : "ok", { resultado, justificativa } = i;
    setForm(null); aplicar({ resultado: novo, justificativa: null });
    aplicar(await gravar("api_checklist_item", { resultado: novo, evidencia: i.evidencia }) ? { respondido_por: eu, na_aprovado_por: null } : { resultado, justificativa });
  };
  const enviar = async () => {
    const x = { resultado: form!, justificativa: form === "ok" ? null : f.justificativa.trim(), evidencia: f.evidencia.trim() || null };
    if (!(await gravar("api_checklist_item", { ...x, acao_responsavel: f.responsavel, acao_prazo: f.prazo }))) return;
    aplicar({ ...x, respondido_por: eu, na_aprovado_por: form === "nao_aplicavel" ? i.na_aprovado_por : null, ...(form === "falha" && !i.acao && { acao: { status: "aberta", responsavel: f.responsavel.trim() || responsavel, prazo: f.prazo || null } }) });
    setForm(null); setF({ justificativa: "", evidencia: "", responsavel, prazo: "" });
  };
  const falta = form === "ok" ? !f.evidencia.trim() : !f.justificativa.trim();
  return (
    <li>
      <p><b>{texto(i.texto)}</b>{(i.orientacao || !i.obrigatorio) && <small>{[!i.obrigatorio && "Opcional.", i.orientacao && texto(i.orientacao)].filter(Boolean).join(" ")}</small>}</p>
      {pode ? <div className="un-ck-r" role="group" aria-label={i.texto}>{RESPOSTAS.map(([r, nome]) => <button type="button" key={r} data-r={r} data-abrindo={form === r || undefined} aria-pressed={i.resultado === r} onClick={() => tocar(r)}>{nome}</button>)}</div>
        : <Etiqueta s={i.resultado === "ok" ? "ok" : i.resultado === "falha" ? "grave" : undefined}>{RESPOSTAS.find(([r]) => r === i.resultado)?.[1] ?? "Em branco"}</Etiqueta>}
      {form ? <form className="un-form" onSubmit={(ev) => { ev.preventDefault(); if (!falta && !g.indo) enviar(); }}>
        {form !== "ok" && <label>{form === "falha" ? "Desvio encontrado" : "Por que não se aplica"}<textarea value={f.justificativa} onChange={por("justificativa")} autoFocus maxLength={600} />{form === "nao_aplicavel" && i.obrigatorio && <small>Outra pessoa precisa aprovar antes de concluir.</small>}</label>}
        {(i.exige_evidencia || i.evidencia) && <label>Documento, protocolo ou onde está guardado<input value={f.evidencia} onChange={por("evidencia")} autoFocus={form === "ok"} maxLength={300} autoComplete="off" /></label>}
        {form === "falha" && !i.acao && <div className="un-dois"><label>Quem corrige<input value={f.responsavel} onChange={por("responsavel")} maxLength={120} autoComplete="off" /></label><label>Até quando (se quiser)<input type="date" value={f.prazo} min={hojeFortaleza()} onChange={por("prazo")} /></label></div>}
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <div className="un-botoes"><button className="un-bt p" disabled={g.indo || falta}>{g.indo ? "Gravando…" : "Gravar"}</button><button type="button" className="un-bt" onClick={() => setForm(null)}>Voltar</button></div>
      </form> : <>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        {i.resultado !== "pendente" && (i.justificativa || i.evidencia) && <p className="un-ck-d">{[i.justificativa, i.evidencia].filter(Boolean).join(" · ")}</p>}
        {i.acao && <p className="un-ck-d">{ACAO[i.acao.status] ?? "Ação"} com {texto(i.acao.responsavel)}{i.acao.prazo && `, até ${diaMes(i.acao.prazo)}`}</p>}
        {i.resultado === "nao_aplicavel" && (i.na_aprovado_por ? pode && <p className="un-ck-d">Aprovado por {i.na_aprovado_por}</p> : pode && (i.respondido_por === eu ? <p className="un-ck-d">Outra pessoa {i.obrigatorio ? "precisa" : "pode"} aprovar</p>
          : <div className="un-botoes"><button type="button" className="un-bt" disabled={g.indo} onClick={async () => { if (await gravar("api_checklist_aprovar_na", {})) aplicar({ na_aprovado_por: eu }); }}>Aprovar que não se aplica</button></div>))}
        {!pode && i.respondido_por && i.respondido_em && <p className="un-ck-d">{i.respondido_por}, {diaHora(i.respondido_em)}{i.na_aprovado_por && `. Aprovado por ${i.na_aprovado_por}`}</p>}
      </>}
    </li>
  );
}
