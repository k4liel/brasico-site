"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { comUnidade, dataVal, diaCurto, hojeISO, num, prazo, quando } from "@/lib/estoque/formato";
import { ordenarLotes, porGrupo, type Contagem, type Item, type Linha } from "@/lib/estoque/producao";
import type { ItemAtual } from "./ProducaoEstoque";

// Os painéis laterais da página Produção · Estoque: a ficha do item, as contagens feitas e a lista de itens.
const UNIDADES = ["kg", "L", "porção", "un", "bolinha", "pacote", "caixa"];

function Lateral({ titulo, sobre, onFechar, children }: { titulo: string; sobre?: string; onFechar: () => void; children: React.ReactNode }) {
  const painel = useRef<HTMLElement>(null);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    painel.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") fechar.current(); };
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; antes?.focus?.(); };
  }, []);
  return createPortal(
    <div className="pq pq-fundo" onClick={onFechar}>
      <aside ref={painel} tabIndex={-1} className="pq-painel" role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <header><div>{sobre && <small>{sobre}</small>}<h2>{titulo}</h2></div><button className="pq-x" onClick={onFechar} aria-label="Fechar">×</button></header>
        {children}
      </aside>
    </div>, document.body);
}

type Passado = { contagem_id: string; quando: string; total: number; unidade: string };

export function FichaItem({ item, edita, onCorrigir, onFechar }: { item: ItemAtual; edita: boolean; onCorrigir: (contagem: string, item: string) => void; onFechar: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [passado, setPassado] = useState<Passado[]>([]);
  const a = item.atual;
  const hoje = hojeISO();
  useEffect(() => {
    let vivo = true;
    supabase.rpc("producao_estoque_item_historico", { p_item: item.id }).then(({ data }) => { if (vivo) setPassado((data ?? []) as Passado[]); });
    return () => { vivo = false; };
  }, [supabase, item.id]);
  // só dá para comparar contagens feitas na mesma unidade
  const barras = passado.filter((p) => p.unidade === a?.unidade);
  const maior = Math.max(1, ...barras.map((b) => b.total));
  return (
    <Lateral sobre={item.grupo} titulo={item.nome} onFechar={onFechar}>
      {!a ? <p className="pq-suave">Este item ainda não entrou em nenhuma contagem concluída.</p> : (<>
        <p className="pq-total">{a.total > 0 ? <><b>{num(a.total)}</b> {comUnidade(a.total, a.unidade).replace(/^\S+ /, "")}</> : <b className="acabou">Acabou</b>}<small>contado em {quando(a.quando)}</small></p>
        {a.lotes.length > 0 && (
          <section><h3>Por validade</h3>
            <ul className="pq-lotes-ficha">
              {ordenarLotes(a.lotes).map((l, n) => {
                const p = prazo(l.validade, hoje);
                return <li key={n}><span>{l.validade ? dataVal(l.validade) : "Sem validade"}</span><small className={p.cls}>{p.cls === "ok" ? `faltam ${p.dias} dias` : p.cls === "sem" ? "" : p.txt.replace(/ \(.*\)$/, "")}</small><b>{comUnidade(l.quantidade, a.unidade)}</b></li>;
              })}
            </ul>
          </section>
        )}
        {a.observacao && <section><h3>Observação</h3><p>{a.observacao}</p></section>}
        {barras.length > 1 && (
          <section><h3>Últimas contagens</h3>
            <ol className="pq-barras">
              {barras.map((b, n) => <li key={b.contagem_id} className={n === barras.length - 1 ? "ultima" : ""}><b>{num(b.total)}</b><i style={{ height: `${Math.max(3, (b.total / maior) * 96)}px` }} /><small>{diaCurto(b.quando)}</small></li>)}
            </ol>
          </section>
        )}
        {edita && <button className="ghost pq-inteiro" onClick={() => onCorrigir(a.contagem_id, item.id)}>Corrigir quantidade</button>}
      </>)}
    </Lateral>
  );
}

// Cada contagem abre com os itens; dá para corrigir ou tirar
export function ContagensFeitas({ contagens, itens, edita, onCorrigir, onPronto, onFechar }: { contagens: Contagem[]; itens: Item[]; edita: boolean; onCorrigir: (id: string) => void; onPronto: () => void; onFechar: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [aberta, setAberta] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [certeza, setCerteza] = useState(false);
  const [msg, setMsg] = useState("");
  const pedida = useRef<string | null>(null);
  const ordem = new Map(itens.map((i, n) => [i.id, n]));
  const nomes = new Map(itens.map((i) => [i.id, i.nome]));

  async function alternar(id: string) {
    setCerteza(false); setMsg("");
    if (aberta === id) { pedida.current = null; return setAberta(null); }
    pedida.current = id;
    setAberta(id); setLinhas(null);
    const { data, error } = await supabase.rpc("producao_contagem_ler", { p_contagem: id });
    if (pedida.current !== id) return; // já abriu outra
    if (error) return setMsg("Não consegui abrir esta contagem.");
    setLinhas((data ?? []) as Linha[]);
  }
  async function tirar(id: string) {
    const { error } = await supabase.rpc("producao_contagem_remover", { p_contagem: id });
    if (error) return setMsg(error.message);
    setAberta(null); setCerteza(false);
    onPronto();
  }
  return (
    <Lateral titulo="Contagens feitas" onFechar={onFechar}>
      {!contagens.length && <p className="pq-suave">Nenhuma contagem concluída.</p>}
      <ul className="pq-feitas">
        {contagens.map((c) => (
          <li key={c.id}>
            <button className="pq-feita" aria-expanded={aberta === c.id} onClick={() => alternar(c.id)}>
              <strong>{quando(c.quando)}</strong><b>{c.contados} {c.contados === 1 ? "item" : "itens"}</b>
              <small>{[c.contado_por, c.origem === "conector" ? "pelo Claude" : "", c.observacao].filter(Boolean).join(", ") || "sem nome"}</small>
            </button>
            {aberta === c.id && (
              <div className="pq-feita-corpo">
                {msg && <p className="pq-erro" role="alert">{msg}</p>}
                {!linhas ? !msg && <p className="pq-suave">Abrindo…</p> : (
                  <ul className="pq-lotes-ficha">
                    {[...linhas].sort((a, b) => (ordem.get(a.item_id) ?? 0) - (ordem.get(b.item_id) ?? 0)).map((l) => (
                      <li key={l.item_id}><span>{nomes.get(l.item_id) ?? "—"}{l.observacao && <em>{l.observacao}</em>}</span>
                        <small>{ordenarLotes(l.lotes).filter((x) => x.validade).map((x) => (l.lotes.length > 1 ? `${num(x.quantidade)} até ${dataVal(x.validade!).slice(0, 5)}` : `até ${dataVal(x.validade!)}`)).join(", ")}</small>
                        <b>{l.total > 0 ? comUnidade(l.total, l.unidade) : "não tem"}</b></li>
                    ))}
                  </ul>
                )}
                {edita && linhas && (certeza ? (
                  <div className="pq-certeza"><p>Tirar esta contagem? Os itens dela voltam para o número da contagem anterior.</p>
                    <button className="ghost" onClick={() => setCerteza(false)}>Não tirar</button><button className="ghost danger" onClick={() => tirar(c.id)}>Tirar contagem</button></div>
                ) : <div className="pq-certeza"><button className="ghost" onClick={() => onCorrigir(c.id)}>Corrigir</button><button className="ghost" onClick={() => setCerteza(true)}>Tirar contagem</button></div>)}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Lateral>
  );
}

// O que entra na contagem: incluir, mudar nome e unidade, ordem e tirar da lista
export function ListaItens({ itens, onFechar, onPronto }: { itens: Item[]; onFechar: () => void; onPronto: () => Promise<void> }) {
  const supabase = useMemo(() => createClient(), []);
  const [msg, setMsg] = useState("");
  const fora = itens.filter((i) => !i.ativo);
  const grupos = porGrupo(itens.filter((i) => i.ativo));
  const [novo, setNovo] = useState({ nome: "", grupo: grupos[0]?.nome ?? "", unidade: "kg" });

  async function salvar(i: Partial<Item> & { nome: string; grupo: string; unidade: string }) {
    setMsg("");
    if (!i.nome.trim() || !i.grupo.trim()) { setMsg("Escreva o nome e o grupo do item."); return false; }
    const { error } = await supabase.rpc("producao_estoque_item_salvar", { p_id: i.id ?? null, p_nome: i.nome, p_grupo: i.grupo, p_unidade: i.unidade, p_ativo: i.ativo ?? true });
    if (error) { setMsg(error.message); return false; }
    await onPronto();
    return true;
  }
  // sobe ou desce dentro do grupo; a ordem dos grupos é a do primeiro item de cada um
  async function mover(g: Item[], n: number, passo: number) {
    const nova = [...g];
    [nova[n], nova[n + passo]] = [nova[n + passo], nova[n]];
    const { error } = await supabase.rpc("producao_estoque_itens_ordenar", { p_ids: grupos.flatMap((x) => (x.itens === g ? nova : x.itens)).map((i) => i.id) });
    if (error) return setMsg(error.message);
    onPronto();
  }
  return (
    <Lateral titulo="Lista de itens" onFechar={onFechar}>
      <p className="pq-suave">O que entra na contagem. Tirar um item da lista não apaga as contagens antigas dele.</p>
      <form className="pq-novo" onSubmit={async (e) => { e.preventDefault(); if (await salvar(novo)) setNovo({ ...novo, nome: "" }); }}>
        <label className="nome">Item novo<input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome do item" /></label>
        <label>Grupo<input list="pq-grupos" value={novo.grupo} onChange={(e) => setNovo({ ...novo, grupo: e.target.value })} /></label>
        <label>Unidade<Unidade valor={novo.unidade} onMudar={(unidade) => setNovo({ ...novo, unidade })} /></label>
        <button disabled={!novo.nome.trim()}>Incluir</button>
        <datalist id="pq-grupos">{grupos.map((g) => <option key={g.nome} value={g.nome} />)}</datalist>
      </form>
      {msg && <p className="pq-erro" role="alert">{msg}</p>}
      {grupos.map((g) => (
        <section key={g.nome}><h3>{g.nome}</h3>
          <ul className="pq-lista">
            {g.itens.map((i, n) => (
              <li key={i.id}>
                <span className="pq-ordem">
                  <button disabled={n === 0} onClick={() => mover(g.itens, n, -1)} aria-label={`Subir ${i.nome}`}><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 7.5 6 4.5 9 7.5" /></svg></button>
                  <button disabled={n === g.itens.length - 1} onClick={() => mover(g.itens, n, 1)} aria-label={`Descer ${i.nome}`}><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg></button>
                </span>
                <input key={i.nome} defaultValue={i.nome} aria-label={`Nome de ${i.nome}`}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={async (e) => { const campo = e.currentTarget; const nome = campo.value.trim(); if (nome !== i.nome && !(await salvar({ ...i, nome }))) campo.value = i.nome; }} />
                <Unidade valor={i.unidade} onMudar={(unidade) => salvar({ ...i, unidade })} rotulo={`Unidade de ${i.nome}`} />
                <button className="pq-x" onClick={() => salvar({ ...i, ativo: false })} aria-label={`Tirar ${i.nome} da lista`} title="Tirar da lista">×</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {fora.length > 0 && (
        <section><h3>Fora da lista</h3>
          <ul className="pq-lista fora">{fora.map((i) => <li key={i.id}><span>{i.nome}</span><button className="ghost small" onClick={() => salvar({ ...i, ativo: true })}>Voltar</button></li>)}</ul>
        </section>
      )}
    </Lateral>
  );
}

function Unidade({ valor, onMudar, rotulo }: { valor: string; onMudar: (u: string) => void; rotulo?: string }) {
  return <select value={valor} onChange={(e) => onMudar(e.target.value)} aria-label={rotulo}>{[...new Set([...UNIDADES, valor])].map((u) => <option key={u}>{u}</option>)}</select>;
}
