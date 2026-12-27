"use client";
import { useState, type ReactNode } from "react";
import { diaMes, horaDe } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { useArea } from "../../contexto";
import { Estado, Etiqueta, Gaveta, Seletor, Vazio } from "../../ui";
import { DADO, ETAPAS, falta, GRUPOS, Opcoes, PASSO, Prazo, SITUACOES, type FichaPessoa } from "./comum";
import { FormPessoa } from "./FormPessoa";
import { Passos } from "./Passos";

export type Aba = "dados" | "admissao" | "documentos" | "historico";
const data = (d: string | null) => d && `${diaMes(d.slice(0, 10))}/${d.slice(0, 4)}`;

// A planilha de onde veio o cadastro traz a situação em maiúsculas (PENDENTE, N/A)
const emPalavras = (s: string | null) => (s && /^n\/?a$/i.test(s.trim()) ? "Não se aplica" : s && s.length > 2 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s);

/** A ficha inteira de uma pessoa. `mudou` relê a lista que está atrás. */
export function Ficha({ id, aba: inicio = "dados", gestores, fechar, mudou }: { id: number; aba?: Aba; gestores?: string[]; fechar: () => void; mudou: () => void }) {
  const l = useParte<FichaPessoa>("api_colaborador", { id });
  const [aba, setAba] = useState<Aba>(inicio);
  const [editar, setEditar] = useState(false);
  const c = l.dados?.colaborador, feito = () => { mudou(); return l.reler(); }; // quem gravou só fecha com o dado novo na tela
  const faltam = l.dados?.passos.filter((p) => falta(p.status)).length;
  return (
    <Gaveta titulo={c?.nome ?? "Ficha"} sub={c && [c.cargo, c.setor, c.vinculo === "a definir" ? "vínculo a definir" : c.vinculo].filter(Boolean).join(" · ")} fechar={fechar}>
      <Estado l={l}>{(d) => editar ? <FormPessoa c={d.colaborador} gestores={gestores} lendo={l.lendo} cancelar={() => setEditar(false)} pronto={async () => { await feito(); setEditar(false); }} /> : (
        <>
          <div className="un-ps-abas"><Seletor<Aba> rotulo="Parte da ficha" valor={aba} mudar={setAba} opcoes={[{ id: "dados", nome: "Dados" }, { id: "admissao", nome: faltam ? `Admissão ${faltam}` : "Admissão" }, { id: "documentos", nome: "Documentos" }, { id: "historico", nome: "Histórico" }]} /></div>
          {aba === "dados" ? <Dados d={d} editar={() => setEditar(true)} mudou={feito} /> : aba === "admissao" ? <Passos d={d} lendo={l.lendo} mudou={feito} /> : aba === "documentos" ? <Documentos d={d} /> : <Historico d={d} />}
        </>)}</Estado>
    </Gaveta>
  );
}

export const NovaPessoa = ({ gestores, fechar, pronto }: { gestores: string[]; fechar: () => void; pronto: (id: number) => void }) => (
  <Gaveta titulo="Incluir pessoa" sub="Depois de incluir, a admissão abre com os 11 passos." fechar={fechar}><FormPessoa gestores={gestores} pronto={pronto} /></Gaveta>
);

function Dados({ d, editar, mudou }: { d: FichaPessoa; editar: () => void; mudou: () => void }) {
  const { texto, link } = useArea();
  const c = d.colaborador, abertas = d.acoes.filter((a) => a.status !== "concluida" && a.status !== "cancelada");
  const linhas: [string, ReactNode][] = [
    ["Situação contratual", SITUACOES[c.situacao_contratual]], ["Gestor", c.gestor || "A definir"], ["Início real", data(c.inicio_real)], ["Fim da experiência", data(c.experiencia_prorrogacao_fim || c.experiencia_fim)],
    ["Documentação", emPalavras(c.documentacao_status)], ["Exame (ASO)", emPalavras(c.aso_status)], ["Carteira assinada", data(c.ctps_assinada_em)], ["Grupo de avaliação", c.grupo_funcao && (GRUPOS[c.grupo_funcao] ?? c.grupo_funcao)],
  ];
  return (
    <>
      <Etapa key={c.etapa} id={c.id} etapa={c.etapa} mudou={mudou} />
      <dl className="un-ps-dados">{linhas.map(([r, v]) => <div key={r}><dt>{r}</dt><dd data-sem={!v || undefined}>{v || "Não informado"}</dd></div>)}</dl>
      {c.observacoes && <p className="un-aviso">{texto(c.observacoes)}</p>}
      {abertas.length > 0 && <><h3 className="un-ps-h">Pendências abertas</h3><ul className="un-linhas un-baixas">{abertas.map((a) => <li key={a.id} className="un-pend"><span><b>{a.assunto}</b><small>{[a.responsavel, a.proxima_acao].filter(Boolean).join(" · ")}</small></span><Prazo dia={a.prazo} /></li>)}</ul></>}
      <div className="un-botoes"><button type="button" className="un-bt p" onClick={editar}>Editar cadastro</button><a className="un-bt" {...link("equipe", "rh-dp")}>Abrir RH e DP</a></div>
      <p className="un-nota un-pe">Dado {(DADO[c.status_dado] ?? c.status_dado).toLowerCase()}. CPF, conta e salário ficam com o DP.</p>
    </>
  );
}

function Etapa({ id, etapa, mudou }: { id: number; etapa: string; mudou: () => void }) {
  const g = useGravarParte();
  const [nova, setNova] = useState(etapa);
  return (
    <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_colaborador_etapa", { id, etapa: nova })) mudou(); }}>
      <label>Etapa<select value={nova} onChange={(e) => setNova(e.target.value)}><Opcoes de={ETAPAS} /></select>{nova !== etapa && <small>Muda só o acompanhamento. Contrato, salário e datas ficam como estão.</small>}</label>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      {nova !== etapa && <div className="un-botoes"><button className="un-bt p" disabled={g.indo}>{g.indo ? "Gravando…" : "Mudar a etapa"}</button><button type="button" className="un-bt" disabled={g.indo} onClick={() => setNova(etapa)}>Voltar</button></div>}
    </form>
  );
}

const DOC: Record<string, string> = { rascunho: "Rascunho", revisado: "Revisado", assinado: "Assinado", substituido: "Substituído" };
function Documentos({ d }: { d: FichaPessoa }) {
  const { link, texto } = useArea();
  return (
    <>
      {d.documentos.length ? <ul className="un-linhas">{d.documentos.map((x) => <li key={x.id} className="un-pend"><span><b>{x.titulo}</b><small>{[`versão ${x.versao}`, x.assinado_em && `assinado em ${data(x.assinado_em)}`, x.arquivo_ref && `guardado em ${texto(x.arquivo_ref)}`].filter(Boolean).join(" · ")}</small></span><Etiqueta s={x.status === "assinado" ? "ok" : x.status === "substituido" ? undefined : "atencao"}>{DOC[x.status]}</Etiqueta></li>)}</ul>
        : <Vazio titulo="Nenhum documento desta pessoa ainda.">Contrato, termos e recibos aparecem aqui quando forem preenchidos em Documentos.</Vazio>}
      <div className="un-botoes"><a className="un-bt" {...link("documentos", "modelos")}>Abrir documentos e modelos</a></div>
      <p className="un-nota un-pe">CPF, conta e salário não ficam aqui. Preencha na via impressa e guarde na pasta restrita.</p>
    </>
  );
}

// O histórico traz a situação em código ("em_andamento"): aqui vira palavra
const legivel = (s: string) => s.replace(/\b[a-z]+(?:_[a-z]+)*\b/g, (p) => PASSO[p]?.toLowerCase() ?? p.replaceAll("_", " "));
const POUCOS = 12;
function Historico({ d }: { d: FichaPessoa }) {
  const { texto } = useArea();
  const [tudo, setTudo] = useState(false);
  const h = d.linha_do_tempo;
  if (!h.length) return <Vazio titulo="Nada registrado ainda." />;
  return (
    <>
      <ul className="un-linhas un-baixas">{(tudo ? h : h.slice(0, POUCOS)).map((x, i) => <li key={i}><span><b>{texto(legivel(x.resumo))}</b><small>{new Date(x.em).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" })} às {horaDe(x.em)} · {/carga inicial/.test(x.usuario) ? "carga inicial" : texto(x.usuario)}</small></span></li>)}</ul>
      {h.length > POUCOS && !tudo && <button type="button" className="un-bt un-largo" onClick={() => setTudo(true)}>Ver tudo ({h.length})</button>}
    </>
  );
}
