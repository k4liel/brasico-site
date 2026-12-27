"use client";
import { useState } from "react";
import { diaMes } from "@/lib/unidade/formato";
import { useParte } from "../../area";
import { useArea } from "../../contexto";
import { Gaveta } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { campo, encerrado, maiuscula, MODULOS, nulo, responsavel, type Controle, type Pessoa } from "./dados";
import { Detalhe, Quem, type Gravador } from "./Detalhe";

const str = (v: unknown) => (v == null ? "" : String(v));
const ANO_MES = /^\d{4}-\d{2}$/;
const comAtual = (opcoes: string[], atual?: string | null) => (atual && !opcoes.includes(atual) ? [atual, ...opcoes] : opcoes);
// Afastamento é dado de saúde. O banco recusa a descrição com "cid" ou "diagn"; aqui vale para todos os campos, antes de sair do aparelho
const SEM_CID = "Escreva sem CID nem diagnóstico.";
const temCid = (s: string) => /\bcid\b|diagn/i.test(s);

/** Um registro de RH ou DP: `k` = o que está aberto; sem ele, um novo. */
export function Registro({ k, assunto, reler, fechar, pronto }: { k?: Controle; assunto: string; reler: () => void; fechar: () => void; pronto: (modulo: string, fechou: boolean) => void }) {
  const { texto } = useArea();
  const g = useGravarPorCima();
  const [editando, setEditando] = useState(!k);
  const [modulo, setModulo] = useState(k?.modulo ?? (MODULOS[assunto] ? assunto : ""));
  const m = MODULOS[modulo];
  const gravar = async (x: Partial<Controle>, fechou = true) => { if (await g.gravar("api_controle_salvar", k, { modulo, ...x }, reler)) pronto(modulo, fechou); };
  const saude = modulo === "afastamentos";
  return (
    <Gaveta titulo={k ? texto(k.descricao) : "Novo registro"} sub={k && [m.nome, k.tipo !== k.descricao && k.tipo].filter(Boolean).join(" · ")} fechar={fechar}>
      {!editando && k ? (
        <Detalhe status={k.status} g={g} editar={() => setEditando(true)} reabrir={() => gravar({ status: "em_andamento" }, false)}
          concluir={(p) => (saude && temCid(p) ? g.setErro(SEM_CID) : gravar({ status: "concluido", comprovante_ref: nulo(p) }))}
          passo={{ nome: "Etapa", opcoes: comAtual(m.etapas, k.etapa).map((e) => [e, maiuscula(e)]), valor: k.etapa ?? m.etapas[0], mudar: (etapa) => gravar({ etapa, status: "em_andamento" }, false) }}
          prova={{ rotulo: "Comprovante", dica: `Onde o papel está guardado.${saude ? ` ${SEM_CID}` : m.prova ? " Guia emitida não comprova pagamento." : ""}`, exige: !!m.prova, inicial: k.comprovante_ref }}
          linhas={[["Pessoa", k.pessoa ?? "A casa toda"], ["Responsável", responsavel(k.responsavel) || "A definir"], ["Prazo", k.prazo ? diaMes(k.prazo) : "Sem prazo"], ["Data", k.data && diaMes(k.data)],
            ["Competência", k.competencia?.replace(/^(\d{4})-(\d{2})$/, "$2/$1")], ...Object.entries(k.dados ?? {}).map(([c, v]): [string, string] => [campo(c), str(v)]),
            ["Etapa", encerrado(k.status) && k.etapa && maiuscula(k.etapa)], ["Comprovante", k.comprovante_ref], ["Registrado por", k.criado_por && `${k.criado_por}, ${diaMes(k.criado_em.slice(0, 10))}`]]} />
      ) : !m ? (
        <fieldset className="un-rh-passo"><legend>Sobre o quê?</legend><div className="un-chips un-quebra">{Object.entries(MODULOS).map(([id, x]) => <button type="button" key={id} onClick={() => setModulo(id)}>{x.nome}</button>)}</div></fieldset>
      ) : <Form key={modulo} k={k} modulo={modulo} g={g} gravar={gravar} trocar={() => { g.setErro(""); setModulo(""); }} voltar={() => { g.setErro(""); setEditando(false); }} />}
    </Gaveta>
  );
}

function Form({ k, modulo, g, gravar, trocar, voltar }: { k?: Controle; modulo: string; g: Gravador; gravar: (x: Partial<Controle>) => void; trocar: () => void; voltar: () => void }) {
  const m = MODULOS[modulo];
  const pessoas = useParte<Pessoa[]>("api_equipe").dados ?? [];
  const lido = { tipo: k?.tipo ?? m.tipos[0], descricao: k?.descricao ?? "", pessoa: str(k?.colaborador_id), resp: responsavel(k?.responsavel), prazo: k?.prazo ?? "", data: k?.data ?? "", competencia: k?.competencia ?? "", etapa: k?.etapa ?? m.etapas[0], prova: k?.comprovante_ref ?? "" };
  const [mudei, setMudei] = useState<Partial<typeof lido>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f = { ...lido, ...mudei };
  const [outros, setOutros] = useState<Record<string, string>>({});
  const dados: Record<string, string> = Object.fromEntries([...new Set([...m.dados, ...Object.keys(k?.dados ?? {})])].map((c) => [c, outros[c] ?? str(k?.dados?.[c])]));
  const [feito, setFeito] = useState(false);
  const [porMes] = useState(!f.competencia || ANO_MES.test(f.competencia)); // o que já veio escrito de outro jeito continua texto
  const por = (c: keyof typeof f) => (e: { target: { value: string } }) => setMudei({ ...mudei, [c]: e.target.value });
  const descricao = f.descricao.trim() || f.tipo; // em branco, fica o tipo
  const saude = modulo === "afastamentos" && (/cid|diagn/i.test(descricao) || temCid([...Object.values(dados), f.prova].join(" ")));
  const exige = !!m.prova && (feito || k?.status === "concluido");
  const competencia = <label>Competência<input type={porMes ? "month" : "text"} value={f.competencia} onChange={por("competencia")} placeholder="AAAA-MM" /></label>; // à vista só onde há dinheiro
  return (
    <form className="un-form" onSubmit={(e) => {
      e.preventDefault();
      gravar({ tipo: f.tipo, descricao, colaborador_id: f.pessoa ? +f.pessoa : null, responsavel: f.resp, prazo: nulo(f.prazo), data: nulo(f.data), competencia: nulo(f.competencia), etapa: f.etapa, comprovante_ref: nulo(f.prova), dados, status: feito ? "concluido" : k?.status ?? "aberto" });
    }}>
      {!k && <div className="un-escolhido"><b>{m.nome}</b><button type="button" className="un-liga" onClick={trocar}>Trocar</button></div>}
      <p className="un-nota">{m.aviso}</p>
      <label>Tipo<select value={f.tipo} onChange={por("tipo")}>{comAtual(m.tipos, k?.tipo).map((t) => <option key={t}>{t}</option>)}</select></label>
      <Quem pessoas={pessoas} atual={k} pessoa={f.pessoa} mudarPessoa={(pessoa) => setMudei({ ...mudei, pessoa })} resp={f.resp} mudarResp={(resp) => setMudei({ ...mudei, resp })}><label>Prazo<input type="date" value={f.prazo} onChange={por("prazo")} /></label></Quem>
      <label>Descrição<input value={f.descricao} onChange={por("descricao")} maxLength={300} placeholder={f.tipo} autoComplete="off" /></label>
      <div className="un-dois un-rh-2">
        {Object.keys(dados).map((c) => <label key={c}>{campo(c)}<input value={dados[c]} onChange={(e) => setOutros({ ...outros, [c]: e.target.value })} inputMode={c === "valor" ? "decimal" : undefined} maxLength={300} autoComplete="off" /></label>)}
        {m.prova && competencia}
      </div>
      {saude && <p className="un-aviso" role="alert">{SEM_CID} Na descrição, palavras com “cid” (acidente, cidade) também não passam.</p>}
      <details className="un-det"><summary>Mais detalhes</summary><div className="un-dois un-rh-2">
        <label>Etapa<select value={f.etapa} onChange={por("etapa")}>{comAtual(m.etapas, k?.etapa).map((t) => <option key={t} value={t}>{maiuscula(t)}</option>)}</select></label>
        <label>Data<input type="date" value={f.data} onChange={por("data")} /></label>{!m.prova && competencia}
      </div></details>
      {!k && <label className="un-opc"><input type="checkbox" checked={feito} onChange={(e) => setFeito(e.target.checked)} /><span><b>Já está concluído</b><small>Vai direto para os encerrados</small></span></label>}
      {(k || feito) && <label>Comprovante{!exige && " (se houver)"}<input value={f.prova} onChange={por("prova")} maxLength={600} placeholder="Onde o papel está guardado" autoComplete="off" /></label>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || saude || (exige && !f.prova.trim())}>{g.indo ? "Gravando…" : k ? "Gravar" : "Registrar"}</button>
        {k && <button type="button" className="un-bt" disabled={g.indo} onClick={voltar}>Voltar</button>}
        {k && !encerrado(k.status) && <button type="button" className="un-bt" disabled={g.indo} onClick={() => gravar({ status: "cancelado" })}>Cancelar registro</button>}</div>
    </form>
  );
}
