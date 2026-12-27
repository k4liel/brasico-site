"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diaMes, hojeFortaleza, horaDe } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { Estado, Etiqueta, Gaveta, Seletor } from "../../ui";
import { saiu } from "../../equipe/pessoas/comum";
import { dataBr, gravaveis, iguais, lacunasDe, lerModelo, pedePessoa, sabidos, type Campos, type ModeloInteiro, type Parte, type Pessoa } from "./campos";
import { Formulario } from "./Formulario";
import { lerDigitado, porDigitado, tirarDigitado } from "./guardado";
import { Folha, imprimir, Papel, type Empresa } from "./Papel";

export type Situacao = "rascunho" | "revisado" | "assinado" | "substituido";
export type Preenchido = {
  id: number; modelo_codigo: string; colaborador_id: number | null; titulo: string; status: Situacao; versao: number; campos?: Campos; arquivo_ref: string | null;
  revisado_por: string | null; assinado_em: string | null; atualizado_em: string; pessoa?: string | null;
};
export const SITUACAO: Record<Situacao, [string, ("ok" | "atencao")?]> = { rascunho: ["Rascunho", "atencao"], revisado: ["Revisado"], assinado: ["Assinado", "ok"], substituido: ["Substituído"] };
const diaDe = (iso: string) => diaMes(new Date(Date.parse(iso) - 3 * 3600_000).toISOString().slice(0, 10)); // o dia em Fortaleza
export const quando = (d: Preenchido) => (d.assinado_em ? `assinado em ${diaMes(d.assinado_em)}` : `mexido em ${diaDe(d.atualizado_em)}`);
const MINUTAS = ["F06", "F07", "F16", "F33", "F34", "F36", "F37", "F38"]; // a função recusa assinar sem revisar
const RESTRITO = "Modelo restrito: o que você escrever aqui não fica gravado. Preencha, imprima e guarde a via assinada. Aqui ficam só a situação e onde ela está.";

/** Modelo e dados da empresa, que toda tela daqui precisa para montar o papel */
function useModelo(codigo: string | null) {
  const l = useParte<ModeloInteiro>("api_modelo", codigo ? { codigo } : null);
  const partes = useMemo(() => lerModelo(l.dados?.corpo?.blocos ?? []), [l.dados]);
  return { l, partes, empresa: useParte<{ config: { empresa?: { valor?: Empresa } } }>("api_contexto").dados?.config.empresa?.valor };
}
const Acoes = ({ children }: { children: ReactNode }) => <div className="un-botoes un-md-pe">{children}</div>;

export function VerModelo({ codigo, preencher, fechar }: { codigo: string; preencher: () => void; fechar: () => void }) {
  const { l, partes, empresa } = useModelo(codigo);
  return (
    <Gaveta titulo={l.dados?.titulo ?? "Modelo"} sub={l.dados && `${codigo} · ${l.dados.grupo}`} fechar={fechar}>
      <Estado l={l}>{(m) => {
        const papel = <Papel m={m} partes={partes} campos={{}} empresa={empresa} />;
        return <>
          {m.orientacao && <p className="un-aviso">{m.orientacao}</p>}
          <div className="un-md-tela">{papel}</div><Folha>{papel}</Folha>
          <Acoes><button type="button" className="un-bt" onClick={() => imprimir(`${codigo} ${m.titulo} em branco`)}>Imprimir em branco</button><button type="button" className="un-bt p" onClick={preencher}>Preencher</button></Acoes>
        </>;
      }}</Estado>
    </Gaveta>
  );
}

/** Preencher e ver como fica, com o que já se sabe da pessoa. `campos` = o que está na tela agora. */
function Editor({ m, partes, empresa, campos, por, antes }: { m: ModeloInteiro; partes: Parte[]; empresa?: Empresa; campos: Campos; por: (k: string, v: string) => void; antes?: ReactNode }) {
  const [ver, setVer] = useState<"campos" | "papel">("campos");
  const papel = <Papel m={m} partes={partes} campos={campos} empresa={empresa} />;
  return (
    <>
      <div className="un-md-modo"><Seletor rotulo="O que ver" valor={ver} mudar={setVer} opcoes={[{ id: "campos", nome: "Preencher" }, { id: "papel", nome: "Ver como fica" }]} /></div>
      {ver === "campos" ? <>{antes}<Formulario partes={partes} campos={campos} por={por} restrito={m.restrito} /></> : <div className="un-md-tela">{papel}</div>}
      <Folha>{papel}</Folha>
    </>
  );
}
const soMemoria = (m: ModeloInteiro, partes: Parte[]) => m.restrito || new Set(lacunasDe(partes).filter((x) => x.soPapel).map((x) => x.k));
const Voltou = ({ limpar }: { limpar: () => void }) => <p className="un-aviso" role="status">Voltou o que você tinha digitado e ainda não gravou. <button type="button" className="un-liga" onClick={limpar}>Descartar</button></p>;

export function Novo({ codigo, pronto, fechar }: { codigo: string; pronto: (id: number) => void; fechar: () => void }) {
  const { l, partes, empresa } = useModelo(codigo);
  const equipe = useParte<Pessoa[]>("api_equipe");
  return (
    <Gaveta titulo={l.dados?.titulo ?? "Preencher"} sub={codigo} fechar={fechar}>
      <Estado l={l}>{(m) => <Estado l={equipe}>{(todos) => <NovoForm {...{ m, partes, empresa, gente: todos.filter((x) => !saiu(x)), pronto }} />}</Estado>}</Estado>
    </Gaveta>
  );
}
function NovoForm({ m, partes, empresa, gente, pronto }: { m: ModeloInteiro; partes: Parte[]; empresa?: Empresa; gente: Pessoa[]; pronto: (id: number) => void }) {
  const g = useGravarParte();
  // A última pessoa escolhida fica em `chave`; o que se digitou, à parte para cada uma: o CPF de um nunca sai no papel do outro
  const chave = `novo-${m.codigo}`, vazio = { campos: {} as Campos, pessoa: pedePessoa(partes) ? "" : "unidade" };
  const de = (pessoa: string) => `${chave}-${pessoa}`, naMemoria = soMemoria(m, partes);
  const [d, setD] = useState(() => { const pessoa = lerDigitado(chave)?.pessoa ?? vazio.pessoa; return { pessoa, campos: lerDigitado(de(pessoa))?.campos ?? {} }; });
  const [voltou, setVoltou] = useState(() => !!lerDigitado(chave));
  const mudar = (novo: typeof d) => { setD(novo); porDigitado(chave, { campos: {}, pessoa: novo.pessoa }, naMemoria); porDigitado(de(novo.pessoa), { campos: novo.campos }, naMemoria); };
  const trocar = (pessoa: string) => {
    const dela = lerDigitado(de(pessoa))?.campos ?? {}, semDono = !d.pessoa || d.pessoa === "unidade"; // digitado antes de escolher a pessoa: vai com ela
    if (semDono) tirarDigitado(de(d.pessoa));
    setVoltou(Object.values(dela).some(Boolean));
    mudar({ pessoa, campos: semDono ? { ...dela, ...d.campos } : dela });
  };
  const limpar = () => { tirarDigitado(chave); tirarDigitado(de(d.pessoa)); };
  const pessoa = gente.find((p) => String(p.id) === d.pessoa);
  const campos: Campos = { ...sabidos(partes, pessoa), ...d.campos };
  const gravar = async () => {
    const r = await g.gravar<{ id: number }>("api_documento_salvar", { operacao: "criar", modelo_codigo: m.codigo, colaborador_id: pessoa?.id ?? null, campos: m.restrito ? {} : gravaveis(partes, campos) });
    if (!r) return;
    // O que não foi gravado (CPF, salário, modelo restrito) continua na tela para imprimir
    const resto = Object.fromEntries(Object.entries(campos).filter(([k, v]) => v && (naMemoria === true || naMemoria.has(k))));
    if (Object.keys(resto).length) porDigitado(`papel-${r.ok.id}`, { campos: resto }, true);
    limpar();
    pronto(r.ok.id);
  };
  return (
    <>
      {m.restrito && <p className="un-aviso">{RESTRITO}</p>}
      {voltou && <Voltou limpar={() => { limpar(); setD(vazio); setVoltou(false); }} />}
      <Editor m={m} partes={partes} empresa={empresa} campos={campos} por={(k, v) => mudar({ ...d, campos: { ...d.campos, [k]: v } })} antes={
        <div className="un-form un-md-quem"><label>Para quem é?<select value={d.pessoa} onChange={(e) => trocar(e.target.value)}>
          {!d.pessoa && <option value="">Escolha a pessoa</option>}<option value="unidade">Da unidade, sem pessoa</option>
          {gente.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.cargo && ` · ${p.cargo}`}</option>)}
        </select>{pessoa && <small>O que a ficha já responde veio preenchido. Confira.</small>}</label></div>} />
      {g.erro && <p className="un-erro un-pe" role="alert">{g.erro} O que você digitou continua aqui.</p>}
      {!d.pessoa && <p className="un-nota un-pe">Para gravar, diga para quem é.</p>}
      <Acoes><button type="button" className="un-bt" onClick={() => imprimir(`${m.codigo} ${m.titulo} ${pessoa?.nome ?? ""}`)}>Imprimir</button>
        <button type="button" className="un-bt p" disabled={g.indo || !d.pessoa} onClick={gravar}>{g.indo ? "Gravando…" : m.restrito ? "Gravar a situação" : "Gravar rascunho"}</button></Acoes>
    </>
  );
}

type Resposta = { documento: Preenchido; colaborador: Omit<Pessoa, "gestor"> | null; versoes: { id: number; versao: number; status: Situacao; criado_em: string }[] };
export function Aberto({ id, abrir, mudou, fechar }: { id: number; abrir: (id: number) => void; mudou: () => void; fechar: () => void }) {
  const l = useParte<Resposta>("api_documento", { id });
  const d = l.dados?.documento;
  const { l: lm, partes, empresa } = useModelo(d?.modelo_codigo ?? null);
  return (
    <Gaveta titulo={lm.dados?.titulo ?? "Documento"} sub={d && [d.modelo_codigo, l.dados?.colaborador?.nome ?? "Da unidade", d.versao > 1 && `versão ${d.versao}`].filter(Boolean).join(" · ")} fechar={fechar}>
      <Estado l={l}>{(r) => <Estado l={lm}>{(m) => <Doc key={r.documento.id} {...{ r, m, partes, empresa, abrir }} reler={() => { l.reler(); mudou(); }} />}</Estado>}</Estado>
    </Gaveta>
  );
}

function Doc({ r, m, partes, empresa, abrir, reler }: { r: Resposta; m: ModeloInteiro; partes: Parte[]; empresa?: Empresa; abrir: (id: number) => void; reler: () => void }) {
  const g = useGravarParte();
  const d = r.documento, chave = `${d.id}`, salvos = d.campos ?? {};
  const pessoa = r.colaborador && { ...r.colaborador, gestor: null };
  const mexe = d.status === "rascunho" || d.status === "revisado";
  const [voltou, setVoltou] = useState(() => mexe && !!lerDigitado(chave));
  const [digitado, setDigitado] = useState<Campos>(() => ({ ...lerDigitado(`papel-${chave}`)?.campos, ...(mexe && lerDigitado(chave)?.campos) }));
  const [mudando, setMudando] = useState(d.status === "revisado" && voltou); // revisado reaberto para mudar
  const [passo, setPasso] = useState<"" | "assinar" | "versao">("");
  // A ficha responde o documento ainda em branco e, sempre, o que não se grava
  const naoGrava = soMemoria(m, partes), soNoPapel = (k: string) => naoGrava === true || naoGrava.has(k);
  const ficha = sabidos(partes, pessoa), virgem = d.status === "rascunho" && !Object.keys(salvos).length;
  const campos: Campos = { ...(virgem ? ficha : Object.fromEntries(Object.entries(ficha).filter(([k]) => soNoPapel(k)))), ...salvos, ...digitado };
  const aberto = mexe && (d.status === "rascunho" || mudando || m.restrito);
  const sujo = !m.restrito && aberto && !iguais(gravaveis(partes, campos, salvos), gravaveis(partes, salvos, salvos));
  const por = (k: string, v: string) => {
    const n = { ...digitado, [k]: v }, papel = soNoPapel(k);
    setDigitado(n);
    porDigitado(papel ? `papel-${chave}` : chave, { campos: Object.fromEntries(Object.entries(n).filter(([c]) => soNoPapel(c) === papel)) }, papel || new Set());
  };
  const operar = async (operacao: string, mais: Record<string, unknown> = {}) => {
    const ok = await g.gravar<{ id: number }>("api_documento_salvar", { id: d.id, operacao, ...mais });
    if (ok) setPasso("");
    return ok;
  };
  const salvar = async () => { if (await operar("salvar", { campos: gravaveis(partes, campos, salvos) })) { tirarDigitado(chave); setVoltou(false); setMudando(false); reler(); } };
  const fazer = async (operacao: string, mais?: Record<string, unknown>) => { if (await operar(operacao, mais)) reler(); };
  const papel = <Papel m={m} partes={partes} campos={campos} empresa={empresa} />;
  const minuta = MINUTAS.includes(m.codigo) && d.status === "rascunho";
  const [nome, cor] = SITUACAO[d.status];
  const outras = r.versoes.filter((v) => v.id !== d.id).sort((a, b) => b.criado_em.localeCompare(a.criado_em)); // a mais nova primeiro
  return (
    <>
      <div className="un-md-sit"><Etiqueta s={cor}>{nome}</Etiqueta>
        <span>{[d.status === "revisado" && d.revisado_por && `por ${d.revisado_por}`, d.assinado_em && `em ${dataBr(d.assinado_em)}`, d.arquivo_ref && `Guardado em ${d.arquivo_ref}`].filter(Boolean).join(" · ")}</span></div>
      {outras.length > 0 && r.versoes.some((v) => v.versao > 1) && <details className="un-det un-md-versoes"><summary>Outras versões ({outras.length})</summary><ul className="un-linhas un-baixas">{outras.map((v) => (
        <li key={v.id} className="un-ct-l"><button type="button" onClick={() => abrir(v.id)}><span><b>Versão {v.versao}</b><small>criada em {diaDe(v.criado_em)}, às {horaDe(v.criado_em)}</small></span><Etiqueta s={SITUACAO[v.status][1]}>{SITUACAO[v.status][0]}</Etiqueta></button></li>))}</ul></details>}
      {m.restrito && aberto && <p className="un-aviso">{RESTRITO}</p>}
      {minuta && <p className="un-aviso">É uma minuta: o DP ou o jurídico revisa antes da assinatura.</p>}
      {voltou && sujo && <Voltou limpar={() => { tirarDigitado(chave); setDigitado({}); setVoltou(false); }} />}
      {mudando && <p className="un-aviso">Ao gravar, volta a ser rascunho e precisa ser revisado de novo.</p>}
      {aberto ? <Editor m={m} partes={partes} empresa={empresa} campos={campos} por={por} /> : <><div className="un-md-tela">{papel}</div><Folha>{papel}</Folha></>}
      {passo === "assinar" && <Passo><Assinar ref0={d.arquivo_ref} indo={g.indo} assinar={(assinado_em, arquivo_ref) => fazer("assinar", { assinado_em, arquivo_ref })} soLugar={(arquivo_ref) => fazer("anexar_referencia", { arquivo_ref })} desistir={() => setPasso("")} /></Passo>}
      {passo === "versao" && <Passo><p>Abre um rascunho com os mesmos dados. A versão assinada fica guardada como substituída.</p>
        <div className="un-botoes"><button type="button" className="un-bt" onClick={() => setPasso("")}>Voltar</button><button type="button" className="un-bt p" disabled={g.indo} onClick={async () => { const n = await operar("nova_versao"); if (n) { reler(); abrir(n.ok.id); } }}>Criar nova versão</button></div></Passo>}
      {g.erro && <p className="un-erro un-pe" role="alert">{g.erro}{sujo && " O que você digitou continua aqui."}</p>}
      {!passo && <Acoes>
        <button type="button" className="un-bt" onClick={() => imprimir(d.titulo)}>Imprimir</button>
        {sujo ? <button type="button" className="un-bt p" disabled={g.indo} onClick={salvar}>{g.indo ? "Gravando…" : "Gravar"}</button> : <>
          {d.status === "revisado" && !m.restrito && !mudando && <button type="button" className="un-bt" onClick={() => setMudando(true)}>Editar</button>}
          {d.status === "rascunho" && <button type="button" className={`un-bt${minuta ? " p" : ""}`} disabled={g.indo} onClick={() => fazer("revisar")}>Marcar revisado</button>}
          {mexe && !minuta && <button type="button" className="un-bt p" onClick={() => setPasso("assinar")}>Marcar assinado</button>}
          {d.status === "assinado" && <button type="button" className="un-bt" onClick={() => setPasso("versao")}>Nova versão</button>}
        </>}
      </Acoes>}
    </>
  );
}

/** O segundo passo abre embaixo de tudo: rola até ele */
function Passo({ children }: { children: ReactNode }) {
  const eu = useRef<HTMLDivElement>(null);
  useEffect(() => { eu.current?.scrollIntoView({ block: "nearest" }); }, []); // com chaves: no Chrome novo o rolar devolve uma promessa
  return <div className="un-md-passo" ref={eu}>{children}</div>;
}
function Assinar({ ref0, indo, assinar, soLugar, desistir }: { ref0: string | null; indo: boolean; assinar: (dia: string, onde: string) => void; soLugar: (onde: string) => void; desistir: () => void }) {
  const [dia, setDia] = useState("");
  const [onde, setOnde] = useState(ref0 ?? "");
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (dia && onde.trim()) assinar(dia, onde.trim()); }}>
      <label>Dia da assinatura<input type="date" value={dia} max={hojeFortaleza()} onChange={(e) => setDia(e.target.value)} /></label>
      <label>Onde está a via assinada<input value={onde} onChange={(e) => setOnde(e.target.value)} placeholder="Pasta e nome do arquivo" maxLength={300} autoComplete="off" /></label>
      <div className="un-botoes"><button type="button" className="un-bt" onClick={desistir}>Voltar</button>
        {onde.trim() && !dia && onde.trim() !== ref0 && <button type="button" className="un-bt" disabled={indo} onClick={() => soLugar(onde.trim())}>Gravar só o lugar</button>}
        <button className="un-bt p" disabled={indo || !dia || !onde.trim()}>{indo ? "Gravando…" : "Marcar assinado"}</button></div>
    </form>
  );
}
