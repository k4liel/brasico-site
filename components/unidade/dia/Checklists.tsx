"use client";
import { saiu, type Pessoa } from "../equipe/pessoas/comum";
import { useState } from "react";
import { semAcento } from "@/lib/unidade/estoque";
import { diaMes, diaPorExtenso } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../area";
import { useArea } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Gaveta, IC, Icone, Seletor, Vazio } from "../ui";
import { aberto, diaDaCasa, nomeDe, REPETE, useChecklists, type Execucao, type Modelo, type Periodicidade } from "./checklists/dados";
import { FormModelo } from "./checklists/FormModelo";
import { Linhas } from "./checklists/Linhas";
import { Um } from "./checklists/Um";
import "./checklists/checklists.css";

type Visao = "agora" | "anteriores" | "modelos";
type Aberta = { tipo: "um"; id: number; aviso?: string } | { tipo: "modelo"; m?: Modelo } | { tipo: "iniciar" } | { tipo: "dia" } | null;
type Lista = { es: Execucao[]; aprovar: Set<number>; abrir: (id: number) => void };

export default function Checklists() {
  const c = useChecklists();
  const modelos = useParte<Modelo[]>("api_checklist_modelos");
  const [visao, setVisao] = useState<Visao>("agora");
  const [aberta, setAberta] = useState<Aberta>(null);
  const [aviso, setAviso] = useState("");
  const abrir = (id: number, extra?: string) => { setAviso(""); setAberta({ tipo: "um", id, aviso: extra }); };
  const fechar = () => setAberta(null);
  const hoje = c.ctx.dados?.hoje ?? "";
  const comecou = !!c.inicio && c.inicio <= hoje;
  const mudarDia = <button type="button" className="un-liga" onClick={() => setAberta({ tipo: "dia" })}>Mudar o dia</button>;
  return (
    <>
      <Cabecalho titulo="Checklists">
        <Seletor<Visao> rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={[{ id: "agora", nome: "Agora" }, { id: "anteriores", nome: "Anteriores" }, { id: "modelos", nome: "Modelos" }]} />
        {visao === "modelos" ? <button type="button" className="un-bt p" onClick={() => setAberta({ tipo: "modelo" })}>Novo modelo</button>
          : visao === "agora" && <button type="button" className="un-bt" disabled={!modelos.dados} onClick={() => setAberta({ tipo: "iniciar" })}>Iniciar por evento</button>}
      </Cabecalho>
      {aviso && <p className="un-aviso" role="status">{aviso}</p>}
      {visao === "modelos" ? <Estado l={modelos}>{(ms) => <><Modelos ms={ms} abrir={(m) => setAberta({ tipo: "modelo", m })} />{comecou && <p className="un-nota un-pe">Os checklists aparecem sozinhos desde {diaMes(c.inicio!)}. {mudarDia}</p>}</>}</Estado>
        : <Estado l={c.ctx}>{() => <Estado l={c.lista}>{(es) => {
          const dia = diaDaCasa(), deAgora = (e: Execucao) => aberto(e) || (e.periodicidade !== "evento" && (e.prazo ?? "") >= dia);
          if (visao === "anteriores") return <Anteriores es={es.filter((e) => !aberto(e))} aprovar={c.aprovar} abrir={abrir} />;
          const faltaCriar = comecou && !!modelos.dados?.some((m) => m.ativo && m.periodicidade !== "evento" && !es.some((e) => e.modelo_id === m.id && (e.prazo ?? "") >= hoje));
          return (
            <>
              {!c.inicio ? <Bloco titulo="Quando começar?"><p className="un-nota">A partir desse dia, os checklists do dia, da semana e do mês aparecem aqui sozinhos. Nada é criado para trás.</p><Dia hoje={hoje} valor={null} pronto={c.atualizar} /></Bloco>
                : !comecou ? <p className="un-aviso">Os checklists começam a aparecer em {diaPorExtenso(c.inicio).toLowerCase()}. {mudarDia}</p>
                : faltaCriar && !c.lendo && !modelos.lendo && <Criar hoje={hoje} pronto={c.atualizar} />}
              <Agora es={es.filter(deAgora)} dia={dia} comecou={comecou} aprovar={c.aprovar} abrir={abrir} />
            </>
          );
        }}</Estado>}</Estado>}
      {aberta?.tipo === "um" && <Um key={aberta.id} id={aberta.id} eu={c.ctx.dados?.eu.nome ?? ""} aviso={aberta.aviso} fechar={fechar} mudou={c.atualizar} concluido={(n) => { fechar(); setAviso(`Concluído: ${n}.`); }} />}
      {aberta?.tipo === "iniciar" && <Iniciar ms={(modelos.dados ?? []).filter((m) => m.ativo && m.periodicidade === "evento")} fechar={fechar} pronto={(id, extra) => { c.atualizar(); abrir(id, extra); }} />}
      {aberta?.tipo === "modelo" && <Gaveta titulo={aberta.m?.nome ?? "Novo modelo"} fechar={fechar}><FormModelo m={aberta.m} pronto={() => { fechar(); modelos.reler(); c.atualizar(); }} /></Gaveta>}
      {aberta?.tipo === "dia" && <Gaveta titulo="Quando começar" sub="Até lá, nenhum checklist novo aparece" fechar={fechar}><Dia hoje={hoje} valor={c.inicio} pronto={() => { fechar(); c.atualizar(); }} /></Gaveta>}
    </>
  );
}

function Agora({ es, dia, comecou, ...resto }: Lista & { dia: string; comecou: boolean }) {
  const [tudo, setTudo] = useState(false);
  const atrasados = es.filter((e) => aberto(e) && e.prazo && e.prazo < dia).sort((a, b) => b.prazo!.localeCompare(a.prazo!));
  const de = (...p: Periodicidade[]) => p.flatMap((x) => es.filter((e) => e.periodicidade === x && !atrasados.includes(e)));
  const hoje = de("diaria"), periodo = de("semanal", "quinzenal", "mensal"), eventos = de("evento");
  const bloco = (titulo: string, xs: Execucao[]) => xs.length > 0 && <Bloco titulo={titulo}><Linhas es={xs} {...resto} /></Bloco>;
  if (!comecou && !es.length) return null;
  return (
    <div className="un-grade iguais un-pe">
      <div className="un-grade">
        {comecou && <Bloco titulo="Hoje">{hoje.length ? <Linhas es={hoje} {...resto} /> : <p className="un-nota">Nenhum checklist de todo dia. Dá para criar em Modelos.</p>}</Bloco>}
        {atrasados.length > 0 && <Bloco titulo={`Atrasados (${atrasados.length})`}><Linhas es={tudo ? atrasados : atrasados.slice(0, 4)} {...resto} />
          {!tudo && atrasados.length > 4 && <button type="button" className="un-bt un-largo" onClick={() => setTudo(true)}>Ver todos</button>}</Bloco>}
        {bloco("Por evento", eventos)}
      </div>
      {bloco("Semana e mês", periodo)}
    </div>
  );
}

function Anteriores({ es, ...resto }: Lista) {
  const [busca, setBusca] = useState("");
  const [n, setN] = useState(20);
  const t = semAcento(busca.trim()), quando = (e: Execucao) => e.concluida_em ?? e.prazo ?? "";
  const vistos = es.filter((e) => !t || semAcento(nomeDe(e)).includes(t)).sort((a, b) => quando(b).localeCompare(quando(a)));
  if (!es.length) return <Vazio titulo="Nada por aqui ainda.">Os checklists concluídos ficam aqui por 120 dias.</Vazio>;
  return (
    <>
      <div className="un-ferr"><input className="un-busca" type="search" value={busca} onChange={(e) => { setBusca(e.target.value); setN(20); }} placeholder="Procurar checklist" aria-label="Procurar checklist" /></div>
      {vistos.length ? <Bloco><Linhas es={vistos.slice(0, n)} {...resto} />{vistos.length > n && <button type="button" className="un-bt un-largo" onClick={() => setN(n + 20)}>Mostrar mais</button>}</Bloco> : <Vazio titulo="Nenhum checklist com esse nome." />}
    </>
  );
}

function Modelos({ ms, abrir }: { ms: Modelo[]; abrir: (m: Modelo) => void }) {
  const { texto } = useArea();
  return (
    <div className="un-colunas">{(Object.keys(REPETE) as Periodicidade[]).map((p) => [p, ms.filter((m) => m.periodicidade === p)] as const).filter(([, xs]) => xs.length).map(([p, xs]) => (
      <Bloco key={p} titulo={REPETE[p]}><ul className="un-linhas">{xs.map((m) => (
        <li key={m.id} className="un-ct-l"><button type="button" onClick={() => abrir(m)}><span><b>{texto(m.nome)}</b><small>{m.itens.length} {m.itens.length === 1 ? "item" : "itens"} · {texto(m.responsavel)}</small></span>{m.ativo ? <Icone d={IC.dir} /> : <Etiqueta>Fora de uso</Etiqueta>}</button></li>))}</ul></Bloco>))}</div>
  );
}

/** O primeiro dia dos checklists que se repetem */
function Dia({ hoje, valor, pronto }: { hoje: string; valor: string | null; pronto: () => void }) {
  const g = useGravarParte();
  const [dia, setDia] = useState(valor && valor > hoje ? valor : hoje);
  return (
    <div className="un-ck-ini"><form onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_config_salvar", { chave: "rotina_inicio", valor: dia })) pronto(); }}>
      <label>Primeiro dia<input type="date" value={dia} min={hoje} onChange={(e) => setDia(e.target.value)} required /></label>
      <button className="un-bt p" disabled={g.indo || !dia}>{g.indo ? "Gravando…" : dia && dia !== hoje ? `Começar em ${diaMes(dia)}` : "Começar hoje"}</button>
    </form>{g.erro && <p className="un-erro" role="alert">{g.erro}</p>}</div>
  );
}
/** Rede de segurança: a rotina já começou e os checklists do período não nasceram sozinhos. Gravar o começo de novo cria os que faltam. */
function Criar({ hoje, pronto }: { hoje: string; pronto: () => void }) {
  const g = useGravarParte();
  return <p className="un-aviso" role="status">{g.erro || "Ainda faltam checklists deste período."} <button type="button" className="un-liga" disabled={g.indo} onClick={async () => { if (await g.gravar("api_config_salvar", { chave: "rotina_inicio", valor: hoje })) pronto(); }}>{g.indo ? "Criando…" : "Criar agora"}</button></p>;
}

function Iniciar({ ms, fechar, pronto }: { ms: Modelo[]; fechar: () => void; pronto: (id: number, aviso?: string) => void }) {
  const { texto } = useArea();
  const g = useGravarParte();
  const equipe = useParte<Pessoa[]>("api_equipe");
  const [f, setF] = useState({ modelo_id: "", colaborador_id: "", prazo: "" });
  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const m = ms.find((x) => x.id === +f.modelo_id);
  return (
    <Gaveta titulo="Iniciar por evento" sub="O que se confere só quando acontece" fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (g.indo) return; const r = await g.gravar<{ id: number; aviso?: string }>("api_checklist_iniciar", f); if (r) pronto(r.ok.id, r.ok.aviso && "Este checklist já estava aberto. Continue de onde parou."); }}>
        <fieldset><legend>Qual?</legend>{ms.map((x) => <label key={x.id} className="un-opc"><input type="radio" name="modelo" value={x.id} checked={f.modelo_id === String(x.id)} onChange={por("modelo_id")} /><span><b>{texto(x.nome)}</b><small>{x.itens.length} {x.itens.length === 1 ? "item" : "itens"}</small></span></label>)}{!ms.length && <p className="un-nota">Nenhum modelo por evento em uso.</p>}</fieldset>
        <div className="un-dois"><label>De quem?<select value={f.colaborador_id} onChange={por("colaborador_id")}><option value="">Da unidade</option>{equipe.dados?.filter((x) => !saiu(x)).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>{m?.setor === "Por colaborador" && !f.colaborador_id && <small>Este costuma ser de uma pessoa.</small>}</label>
          <label>Até quando (se quiser)<input type="date" value={f.prazo} onChange={por("prazo")} /></label></div>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || !m}>{g.indo ? "Iniciando…" : "Iniciar"}</button>
      </form>
    </Gaveta>
  );
}
