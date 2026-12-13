"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Busca geral nas notas (13/12/2026, pedido do dono: "pesquise nome ou qualquer coisa em todas as notas existentes, não
// apenas de um mês"). Barra grande no topo da página Notas + filtros avançados. Procura no banco inteiro, de uma vez:
// NF-e recebidas (fornecedor, itens, número, CNPJ, chave), NF-e emitidas, NFS-e e CT-e, pela função notas_busca_geral
// (supabase/notas_busca_geral.sql). Com a busca ativa, os resultados ocupam o lugar das abas.

export type Filtros = {
  tipos: string[]; onde: string; empresa: string; de: string; ate: string; min: string; max: string; situacao: string; ordem: string;
};
export const FILTROS_VAZIOS: Filtros = { tipos: [], onde: "tudo", empresa: "", de: "", ate: "", min: "", max: "", situacao: "", ordem: "recentes" };

type ItemAchado = { descricao: string; quantidade: number | null; unidade: string | null; valor_unitario: number | null; valor_total: number | null };
export type Achado = {
  tipo: "nfe" | "emitida" | "nfse" | "cte"; id: string; chave: string | null; empresa_cnpj: string; contraparte: string | null;
  contraparte_doc: string | null; papel: string; numero: string | null; serie: string | null; emissao: string | null; valor: number | null;
  situacao: string | null; completa: boolean; origem: string; por_nome: boolean; por_numero: boolean; por_item: boolean;
  itens: ItemAchado[] | null; itens_qtd: number;
};
type Resposta = {
  palavras: string[]; tipos: string[]; total: number; valor: number; primeira: string | null; ultima: string | null;
  por_tipo: Record<string, { notas: number; valor: number }>;
  contrapartes: { nome: string | null; doc: string; notas: number; valor: number; ultima: string | null }[];
  itens: { linhas: number; valor: number; preco_min: number | null; preco_max: number | null;
    ultimo: { descricao: string; valor_unitario: number; unidade: string | null; emissao: string; fornecedor: string | null } | null } | null;
  resultados: Achado[];
};

const TIPOS: { id: Achado["tipo"]; nome: string; curto: string; socio?: boolean }[] = [
  { id: "nfe", nome: "NF-e recebidas", curto: "NF-e" },
  { id: "emitida", nome: "NF-e emitidas", curto: "Emitida", socio: true },
  { id: "nfse", nome: "NFS-e (serviços)", curto: "NFS-e", socio: true },
  { id: "cte", nome: "CT-e (fretes)", curto: "CT-e", socio: true },
];
const ONDE = [
  { id: "tudo", nome: "Tudo" }, { id: "nome", nome: "Fornecedor ou cliente" }, { id: "item", nome: "Itens das notas" }, { id: "numero", nome: "Número, CNPJ ou chave" },
];
const SITUACOES = [
  { id: "", nome: "Todas" }, { id: "validas", nome: "Sem as canceladas" }, { id: "canceladas", nome: "Só canceladas" },
  { id: "completas", nome: "Completas (com itens)" }, { id: "resumo", nome: "Só em resumo" },
];
const ORDENS = [{ id: "recentes", nome: "Mais recentes" }, { id: "antigas", nome: "Mais antigas" }, { id: "valor", nome: "Maior valor" }];
const POR_VEZ = 40;

const brl = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const brlCurto = (v: number) => (Math.abs(v) >= 10000 ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : brl(v));
const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" }) : "—");
const qtd = (v: number | null) => (v == null ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 3 }));
const doc = (c: string | null) => {
  if (!c) return "";
  if (c.length === 14) return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
  if (c.length === 11) return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
  return c;
};
const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
const diasAtras = (n: number) => new Date(Date.now() - n * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Marca no texto as palavras buscadas (sem ligar para acento e maiúscula)
function Marcado({ texto, palavras }: { texto: string; palavras: string[] }) {
  if (!palavras.length || !texto) return <>{texto}</>;
  const base = semAcento(texto);
  const marcas: [number, number][] = [];
  for (const p of palavras) {
    if (!p) continue;
    let i = base.indexOf(p);
    while (i >= 0) { marcas.push([i, i + p.length]); i = base.indexOf(p, i + p.length); }
  }
  if (!marcas.length) return <>{texto}</>;
  marcas.sort((a, b) => a[0] - b[0]);
  const juntas: [number, number][] = [];
  for (const m of marcas) {
    const u = juntas[juntas.length - 1];
    if (u && m[0] <= u[1]) u[1] = Math.max(u[1], m[1]); else juntas.push([...m]);
  }
  const partes: React.ReactNode[] = [];
  let pos = 0;
  juntas.forEach(([a, b], k) => {
    if (a > pos) partes.push(texto.slice(pos, a));
    partes.push(<mark key={k}>{texto.slice(a, b)}</mark>);
    pos = b;
  });
  if (pos < texto.length) partes.push(texto.slice(pos));
  return <>{partes}</>;
}

export function contarFiltros(f: Filtros) {
  return (f.tipos.length ? 1 : 0) + (f.onde !== "tudo" ? 1 : 0) + (f.empresa ? 1 : 0) + (f.de || f.ate ? 1 : 0) + (f.min || f.max ? 1 : 0)
    + (f.situacao ? 1 : 0) + (f.ordem !== "recentes" ? 1 : 0);
}
// Filtros que, sozinhos, já disparam a busca (sem precisar digitar)
const filtraSozinho = (f: Filtros) => !!(f.empresa || f.de || f.ate || f.min || f.max || f.situacao || f.tipos.length || f.onde !== "tudo");

// ---------------------------------------------------------------------
// A barra de busca (fica no cabeçalho da página)
// ---------------------------------------------------------------------
export function BarraBusca({ texto, setTexto, filtros, setFiltros, empresas, socio, abertos, setAbertos }: {
  texto: string; setTexto: (s: string) => void; filtros: Filtros; setFiltros: (f: Filtros) => void;
  empresas: { cnpj: string; nome: string }[]; socio: boolean; abertos: boolean; setAbertos: (b: boolean) => void;
}) {
  const campo = useRef<HTMLInputElement>(null);
  const n = contarFiltros(filtros);
  const set = <K extends keyof Filtros>(k: K, v: Filtros[K]) => setFiltros({ ...filtros, [k]: v });
  const tipos = TIPOS.filter((t) => socio || !t.socio);
  const periodo = (de: string, ate = "") => setFiltros({ ...filtros, de, ate });
  const periodoAtivo = (de: string) => filtros.de === de && !filtros.ate;

  // Atalho "/" foca a busca (fora de campos de texto)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName) && !alvo.isContentEditable) { e.preventDefault(); campo.current?.focus(); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  return (
    <div className={abertos ? "bn-barra aberta" : "bn-barra"}>
      <div className="bn-campo">
        <svg className="bn-lupa" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></svg>
        <input ref={campo} type="search" value={texto} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { setTexto(""); campo.current?.blur(); } }}
          placeholder={socio ? "Pesquisar em todas as notas: fornecedor, produto, número, CNPJ ou chave" : "Pesquisar em todas as notas: fornecedor, produto, número ou CNPJ"}
          aria-label="Pesquisar em todas as notas" autoComplete="off" spellCheck={false} />
        {texto ? <button className="bn-limpar" onClick={() => { setTexto(""); campo.current?.focus(); }} aria-label="Limpar a busca">×</button>
          : <kbd className="bn-atalho" title="Aperte / para pesquisar">/</kbd>}
        <button className={n ? "bn-filtros-botao on" : "bn-filtros-botao"} onClick={() => setAbertos(!abertos)} aria-expanded={abertos}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
          Filtros{n > 0 && <span>{n}</span>}
        </button>
      </div>

      {abertos && (
        <div className="bn-filtros">
          <fieldset className="bn-grupo bn-largo">
            <legend>Tipo de nota</legend>
            <div className="bn-chips">
              <button className={!filtros.tipos.length ? "on" : ""} onClick={() => set("tipos", [])}>Todas</button>
              {tipos.map((t) => {
                const on = filtros.tipos.includes(t.id);
                return <button key={t.id} className={on ? "on" : ""} aria-pressed={on}
                  onClick={() => set("tipos", on ? filtros.tipos.filter((x) => x !== t.id) : [...filtros.tipos, t.id])}>{t.nome}</button>;
              })}
            </div>
          </fieldset>
          <fieldset className="bn-grupo bn-largo">
            <legend>Procurar em</legend>
            <div className="bn-chips">
              {ONDE.map((o) => <button key={o.id} className={filtros.onde === o.id ? "on" : ""} onClick={() => set("onde", o.id)}>{o.nome}</button>)}
            </div>
          </fieldset>
          <fieldset className="bn-grupo bn-largo">
            <legend>Período da emissão</legend>
            <div className="bn-chips">
              <button className={!filtros.de && !filtros.ate ? "on" : ""} onClick={() => periodo("")}>Desde o início</button>
              <button className={periodoAtivo(diasAtras(30)) ? "on" : ""} onClick={() => periodo(diasAtras(30))}>30 dias</button>
              <button className={periodoAtivo(diasAtras(90)) ? "on" : ""} onClick={() => periodo(diasAtras(90))}>3 meses</button>
              <button className={periodoAtivo(diasAtras(365)) ? "on" : ""} onClick={() => periodo(diasAtras(365))}>12 meses</button>
              <button className={periodoAtivo(`${hoje().slice(0, 4)}-01-01`) ? "on" : ""} onClick={() => periodo(`${hoje().slice(0, 4)}-01-01`)}>Este ano</button>
              <span className="bn-datas">
                <input type="date" value={filtros.de} max={filtros.ate || undefined} onChange={(e) => set("de", e.target.value)} aria-label="De" />
                <span>até</span>
                <input type="date" value={filtros.ate} min={filtros.de || undefined} onChange={(e) => set("ate", e.target.value)} aria-label="Até" />
              </span>
            </div>
          </fieldset>
          <label className="bn-grupo">
            <span>Empresa do grupo</span>
            <select value={filtros.empresa} onChange={(e) => set("empresa", e.target.value)}>
              <option value="">Todas as empresas</option>
              {empresas.map((e) => <option key={e.cnpj} value={e.cnpj}>{e.nome} · {e.cnpj.slice(8, 12)}</option>)}
            </select>
          </label>
          <div className="bn-grupo">
            <span>Valor da nota (R$)</span>
            <span className="bn-valores">
              <input type="number" inputMode="decimal" min={0} placeholder="mínimo" value={filtros.min} onChange={(e) => set("min", e.target.value)} aria-label="Valor mínimo" />
              <span>a</span>
              <input type="number" inputMode="decimal" min={0} placeholder="máximo" value={filtros.max} onChange={(e) => set("max", e.target.value)} aria-label="Valor máximo" />
            </span>
          </div>
          <label className="bn-grupo">
            <span>Situação</span>
            <select value={filtros.situacao} onChange={(e) => set("situacao", e.target.value)}>
              {SITUACOES.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
          <label className="bn-grupo">
            <span>Ordem</span>
            <select value={filtros.ordem} onChange={(e) => set("ordem", e.target.value)}>
              {ORDENS.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select>
          </label>
          <div className="bn-filtros-pe">
            <span className="muted">A busca olha todas as notas guardadas, de todos os meses{socio ? " e de todos os tipos" : ""}. Cada palavra precisa aparecer no nome ou num mesmo item.</span>
            {n > 0 && <button className="ghost small" onClick={() => setFiltros(FILTROS_VAZIOS)}>Limpar filtros</button>}
            <button className="small" onClick={() => setAbertos(false)}>Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}

export const buscaAtiva = (texto: string, f: Filtros) => texto.trim().length >= 2 || filtraSozinho(f);

// ---------------------------------------------------------------------
// Os resultados (ocupam o lugar das abas enquanto a busca está ativa)
// ---------------------------------------------------------------------
export function ResultadosBusca({ texto, filtros, setFiltros, setTexto, nomeEmpresa, renderNfe, onSair }: {
  texto: string; filtros: Filtros; setFiltros: (f: Filtros) => void; setTexto: (s: string) => void;
  nomeEmpresa: (cnpj: string) => string; renderNfe: (chave: string, fechar: () => void) => React.ReactNode; onSair: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [termo, setTermo] = useState(texto.trim());
  const [res, setRes] = useState<Resposta | null>(null);
  const [lista, setLista] = useState<Achado[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [maisCarregando, setMaisCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const pedido = useRef(0);

  // Espera a pessoa parar de digitar
  useEffect(() => { const t = setTimeout(() => setTermo(texto.trim()), 300); return () => clearTimeout(t); }, [texto]);

  const params = useCallback((inicio: number) => ({
    p_termo: termo.length >= 2 ? termo : "",
    p_tipos: filtros.tipos.length ? filtros.tipos : null,
    p_empresa: filtros.empresa || null,
    p_de: filtros.de || null,
    p_ate: filtros.ate || null,
    p_valor_min: filtros.min ? Number(filtros.min) : null,
    p_valor_max: filtros.max ? Number(filtros.max) : null,
    p_onde: filtros.onde,
    p_situacao: filtros.situacao || null,
    p_ordem: filtros.ordem,
    p_limite: POR_VEZ,
    p_inicio: inicio,
  }), [termo, filtros]);

  useEffect(() => {
    const n = ++pedido.current;
    setCarregando(true); setErro(""); setAberta(null);
    supabase.rpc("notas_busca_geral", params(0)).then(({ data, error }) => {
      if (n !== pedido.current) return;
      setCarregando(false);
      if (error) { setErro(error.message); setRes(null); setLista([]); return; }
      const r = data as Resposta;
      setRes(r); setLista(r.resultados ?? []);
    });
  }, [supabase, params]);

  async function maisResultados() {
    setMaisCarregando(true);
    const { data } = await supabase.rpc("notas_busca_geral", params(lista.length));
    setMaisCarregando(false);
    const r = data as Resposta | null;
    if (r) setLista((l) => [...l, ...(r.resultados ?? [])]);
  }

  const palavras = res?.palavras ?? [];
  const tiposComNota = TIPOS.filter((t) => res?.por_tipo?.[t.id]?.notas);
  const soTipo = (id: string) => setFiltros({ ...filtros, tipos: filtros.tipos.length === 1 && filtros.tipos[0] === id ? [] : [id] });
  const fornecedor = (d: string) => { setTexto(d); setFiltros({ ...filtros, onde: "numero" }); };
  const itens = res?.itens && res.itens.linhas > 0 ? res.itens : null;

  return (
    <section className="bn-res" aria-live="polite">
      <header className="bn-res-cabeca">
        <div>
          <span className="es-sobre">Busca em todas as notas</span>
          <h2>{termo.length >= 2 ? <>Resultados para “{termo}”</> : "Notas com os filtros escolhidos"}</h2>
        </div>
        <button className="ghost small" onClick={onSair}>← Voltar para as abas</button>
      </header>

      {erro ? <p className="es-aviso">Não deu para pesquisar: {erro}</p> : (
        <>
          <div className="bn-resumo">
            <div><small>Notas encontradas</small><b>{carregando && !res ? "…" : (res?.total ?? 0).toLocaleString("pt-BR")}</b><span>{res?.primeira ? `${dia(res.primeira)} a ${dia(res.ultima)}` : "—"}</span></div>
            <div><small>Valor somado</small><b>{res ? brlCurto(Number(res.valor)) : "…"}</b><span>sem as canceladas</span></div>
            {itens ? (
              <div className="bn-resumo-item">
                <small>Itens encontrados</small>
                <b>{itens.linhas.toLocaleString("pt-BR")} {itens.linhas === 1 ? "linha" : "linhas"} · {brlCurto(Number(itens.valor))}</b>
                <span>preço de {brl(itens.preco_min)} a {brl(itens.preco_max)}{itens.ultimo ? ` · último ${brl(itens.ultimo.valor_unitario)}${itens.ultimo.unidade ? `/${itens.ultimo.unidade.toLowerCase()}` : ""} em ${dia(itens.ultimo.emissao)}` : ""}</span>
              </div>
            ) : (
              <div><small>Fornecedores e clientes</small><b>{res ? res.contrapartes.length >= 6 ? "6+" : res.contrapartes.length : "…"}</b><span>com notas nesta busca</span></div>
            )}
          </div>

          {tiposComNota.length > 0 && (
            <div className="bn-tipos" role="group" aria-label="Filtrar pelo tipo de nota">
              {tiposComNota.map((t) => {
                const on = filtros.tipos.length === 1 && filtros.tipos[0] === t.id;
                return (
                  <button key={t.id} className={on ? "on" : ""} aria-pressed={on} onClick={() => soTipo(t.id)}>
                    <i className={`bn-tag ${t.id}`} />{t.nome}<b>{res!.por_tipo[t.id].notas.toLocaleString("pt-BR")}</b>
                  </button>
                );
              })}
            </div>
          )}

          <div className="bn-corpo">
            <div className="bn-lista">
              {carregando && !lista.length ? <div className="bn-esqueleto">{[0, 1, 2, 3].map((k) => <span key={k} />)}</div>
                : !lista.length ? (
                  <div className="bn-vazio">
                    <b>Nenhuma nota encontrada.</b>
                    <span>Tente outra palavra, menos palavras, ou tire algum filtro.</span>
                    {contarFiltros(filtros) > 0 && <button className="ghost small" onClick={() => setFiltros(FILTROS_VAZIOS)}>Tirar os filtros</button>}
                  </div>
                ) : (
                  <ul className={carregando ? "bn-cards recarregando" : "bn-cards"}>
                    {lista.map((a) => {
                      const k = `${a.tipo}:${a.id}`;
                      const esta = aberta === k;
                      const tipo = TIPOS.find((t) => t.id === a.tipo)!;
                      const cancelada = a.situacao === "cancelada";
                      const pdf = a.tipo === "nfse" ? `/api/nfse/danfse/${a.empresa_cnpj}/${a.chave}` : a.tipo === "cte" ? `/api/cte/dacte/${a.empresa_cnpj}/${a.chave}` : null;
                      return (
                        <li key={k} className={`bn-card${esta ? " aberto" : ""}${cancelada ? " cancelada" : ""}`}>
                          <button className="bn-card-linha" onClick={() => setAberta(esta ? null : k)} aria-expanded={esta}>
                            <span className={`bn-tag ${a.tipo}`}>{tipo.curto}</span>
                            <span className="bn-card-quem">
                              <strong><Marcado texto={a.contraparte ?? (a.origem === "avulsa" ? "Nota avulsa" : "—")} palavras={palavras} /></strong>
                              <small>{a.contraparte_doc ? doc(a.contraparte_doc) : a.papel} · para {nomeEmpresa(a.empresa_cnpj)}</small>
                            </span>
                            <span className="bn-card-num"><b>{a.numero ? `Nº ${Number(a.numero).toLocaleString("pt-BR")}` : a.origem === "avulsa" ? "Avulsa" : "—"}</b><small>{a.serie ? `série ${a.serie}` : tipo.nome}</small></span>
                            <span className="bn-card-data"><b>{dia(a.emissao)}</b><small>emissão</small></span>
                            <span className="bn-card-valor">{brl(a.valor)}{cancelada && <small>cancelada</small>}{a.situacao === "rascunho" && <small>rascunho</small>}{a.tipo === "nfe" && !a.completa && !cancelada && a.origem !== "avulsa" && <small>só resumo</small>}</span>
                            <span className="ip-seta" aria-hidden="true" />
                          </button>
                          {a.itens && a.itens.length > 0 && !esta && (
                            <ul className="bn-itens">
                              {a.itens.map((i, n) => (
                                <li key={n}><span><Marcado texto={i.descricao} palavras={palavras} /></span><small>{qtd(i.quantidade)} {i.unidade?.toLowerCase()} × {brl(i.valor_unitario)} = <b>{brl(i.valor_total)}</b></small></li>
                              ))}
                              {a.itens_qtd > a.itens.length && <li className="muted">e mais {a.itens_qtd - a.itens.length} {a.itens_qtd - a.itens.length === 1 ? "item" : "itens"} com essa palavra</li>}
                            </ul>
                          )}
                          {esta && (a.tipo === "nfe" ? renderNfe(a.chave!, () => setAberta(null)) : (
                            <div className="bn-detalhe">
                              <dl className="nf-dados">
                                <div><dt>{a.papel === "cliente" ? "Cliente" : a.papel === "tomador" ? "Tomador" : a.papel === "transportadora" ? "Transportadora" : "Prestador"}</dt><dd>{a.contraparte ?? "—"}</dd></div>
                                <div><dt>Documento</dt><dd>{doc(a.contraparte_doc) || "—"}</dd></div>
                                <div><dt>Empresa do grupo</dt><dd>{nomeEmpresa(a.empresa_cnpj)}</dd></div>
                                <div><dt>Situação</dt><dd>{a.situacao ?? "—"}</dd></div>
                                {a.chave && <div className="nf-dados-largo"><dt>Chave</dt><dd className="nf-chave">{(a.chave.match(/.{1,4}/g) ?? []).join(" ")}</dd></div>}
                              </dl>
                              {a.itens && a.itens.length > 0 && (
                                <ul className="bn-itens">
                                  {a.itens.map((i, n) => <li key={n}><span><Marcado texto={i.descricao} palavras={palavras} /></span><small>{qtd(i.quantidade)} {i.unidade?.toLowerCase()} × {brl(i.valor_unitario)} = <b>{brl(i.valor_total)}</b></small></li>)}
                                </ul>
                              )}
                              <div className="bn-detalhe-acoes">
                                {pdf && <a className="botao small" href={pdf} target="_blank" rel="noreferrer">Ver PDF</a>}
                                {a.tipo === "emitida" && <a className="botao small ghost" href="#nfe-emitidas" onClick={onSair}>Abrir em NF-e emitidas</a>}
                                <button className="ghost small" onClick={() => setAberta(null)}>Fechar</button>
                              </div>
                            </div>
                          ))}
                        </li>
                      );
                    })}
                  </ul>
                )}
              {lista.length > 0 && res && lista.length < res.total && (
                <div className="bn-mais">
                  <span className="muted">Mostrando {lista.length.toLocaleString("pt-BR")} de {res.total.toLocaleString("pt-BR")}</span>
                  <button className="ghost small" disabled={maisCarregando} onClick={maisResultados}>{maisCarregando ? "Carregando…" : `Mostrar mais ${Math.min(POR_VEZ, res.total - lista.length)}`}</button>
                </div>
              )}
            </div>

            {res && res.contrapartes.length > 1 && (
              <aside className="bn-lado" aria-label="Quem mais aparece">
                <h3>Quem mais aparece</h3>
                <ul>
                  {res.contrapartes.map((c) => {
                    const max = Math.max(...res.contrapartes.map((x) => Number(x.valor)), 1);
                    return (
                      <li key={c.doc}>
                        <button onClick={() => fornecedor(c.doc)} title="Ver só as notas deste CNPJ">
                          <span className="bn-lado-nome"><strong>{c.nome ?? doc(c.doc)}</strong><small>{c.notas.toLocaleString("pt-BR")} {c.notas === 1 ? "nota" : "notas"} · última {dia(c.ultima)}</small></span>
                          <b>{brlCurto(Number(c.valor))}</b>
                          <i style={{ width: `${Math.max(4, (Number(c.valor) / max) * 100)}%` }} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            )}
          </div>
        </>
      )}
    </section>
  );
}
