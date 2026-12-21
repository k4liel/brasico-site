"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { aceitaQuebrado, comUnidade, dataVal, diaCurto, hojeISO, lerContagem, lerQtd, mesmoConteudo, num, type LoteDigitado } from "@/lib/estoque/formato";
import { maisMeses } from "@/lib/estoque/linha-tempo";
import { ordenarLotes, porGrupo, type Atual, type Contagem, type Item, type Linha } from "@/lib/estoque/producao";

// Contar o estoque da produção (components/ProducaoEstoque.tsx): um item por vez, com teclado próprio no celular, e no
// fim a tabela para conferir antes × agora e concluir. Cada item grava sozinho: dá para parar e continuar depois, em
// outro aparelho, e duas pessoas podem contar itens diferentes ao mesmo tempo.

const CONFERIR = "conferir";
// data e hora de Fortaleza no formato do campo do navegador, e de volta
const paraCampo = (iso: string) => new Date(Date.parse(iso) - 3 * 36e5).toISOString().slice(0, 16);
const doCampo = (v: string) => new Date(`${v}:00-03:00`).toISOString();
const plural = (q: number, unidade: string) => comUnidade(q, unidade).replace(/^\S+ /, "");
const ate = (v: string) => dataVal(v).slice(0, 5);
const diferenca = (agora: number, antes: number) => Math.round((agora - antes) * 1000) / 1000;
const Feito = () => <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>;

export default function TelaContagem({ contagem, itens, atual, comecar, onSair }: { contagem: Contagem; itens: Item[]; atual: Atual[]; comecar?: string; onSair: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [linhas, setLinhas] = useState<Record<string, Linha> | null>(null);
  const [foco, setFoco] = useState<string | null>(null); // o item na tela, ou CONFERIR
  const [cab, setCab] = useState({ quando: paraCampo(contagem.quando), por: contagem.contado_por ?? "", obs: contagem.observacao ?? "" });
  const [msg, setMsg] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const trava = useRef(false);
  // o item da tela deixa aqui como gravar o que ainda está pendente
  const pendente = useRef<(() => Promise<boolean>) | null>(null);
  const gravacoes = useRef(0);
  const concluida = !!contagem.concluida_em;

  const ler = useCallback(async () => {
    const antes = gravacoes.current;
    const { data, error } = await supabase.rpc("producao_contagem_ler", { p_contagem: contagem.id });
    if (error) return setMsg("Não consegui abrir a contagem. Atualize a página.");
    // algo foi gravado aqui enquanto lia: esta resposta pode ser velha (a própria gravação avisa e lê de novo)
    if (antes !== gravacoes.current) return;
    setLinhas(Object.fromEntries(((data ?? []) as Linha[]).map((l) => [l.item_id, l])));
  }, [supabase, contagem.id]);
  useEffect(() => { ler(); }, [ler]);

  // o que outra pessoa grava nesta contagem aparece aqui
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const canal = supabase.channel(`producao-contagem-${contagem.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "producao_contagem_itens", filter: `contagem_id=eq.${contagem.id}` }, () => { clearTimeout(t); t = setTimeout(ler, 700); })
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(canal); };
  }, [supabase, contagem.id, ler]);

  // entram os itens da lista e os que já saíram dela mas foram contados aqui, na ordem dos grupos
  const daqui = porGrupo(itens.filter((i) => i.ativo || linhas?.[i.id])).flatMap((g) => g.itens);
  const contados = daqui.filter((i) => linhas?.[i.id]).length;
  // abre no pedido (Corrigir quantidade), na conferência de uma contagem pronta ou no primeiro que falta
  const primeiro = linhas ? comecar ?? (concluida ? CONFERIR : daqui.find((i) => !linhas[i.id])?.id ?? CONFERIR) : null;
  useEffect(() => { if (!foco && primeiro) setFoco(primeiro); }, [foco, primeiro]);
  const n = daqui.findIndex((i) => i.id === foco);
  const item = n >= 0 ? daqui[n] : null;
  const proximo = item && linhas ? daqui.slice(n + 1).find((i) => !linhas[i.id]) ?? null : null;

  // a contagem anterior de cada item, para comparar (não vale a própria contagem que se está corrigindo)
  const anterior = (id: string) => atual.find((a) => a.item_id === id && a.contagem_id !== contagem.id) ?? null;

  async function comTrava(f: () => Promise<void>) {
    if (trava.current) return;
    trava.current = true; setOcupado(true);
    try { await f(); } finally { trava.current = false; setOcupado(false); }
  }
  // sai do item só depois de gravar; se tiver erro, fica nele com o aviso
  const ir = (destino: string) => comTrava(async () => {
    if (pendente.current && !(await pendente.current())) return;
    setMsg(""); setFoco(destino);
    window.scrollTo({ top: 0 });
  });
  async function salvarCab(concluir = false) {
    if (cab.quando.length < 16) { setMsg("Confira a data e a hora da contagem."); return false; }
    const { error } = await supabase.rpc("producao_contagem_salvar", { p_contagem: contagem.id, p_quando: doCampo(cab.quando), p_contado_por: cab.por, p_observacao: cab.obs, p_concluir: concluir });
    if (error) { setMsg(error.message); return false; }
    try { if (cab.por.trim()) localStorage.setItem("brasico-contagem-nome", cab.por.trim()); } catch {}
    setMsg("");
    return true;
  }
  const sair = (concluir = false) => comTrava(async () => {
    if (pendente.current && !(await pendente.current())) return;
    if (foco === CONFERIR && !(await salvarCab(concluir))) return;
    onSair();
  });
  const aoSalvar = useCallback((id: string, l: Linha | null) => {
    gravacoes.current += 1;
    setLinhas((x) => { const novo = { ...x }; if (l) novo[id] = l; else delete novo[id]; return novo; });
  }, []);

  if (!linhas || !foco) return <main className="pq"><p className="pq-aguarde">{msg || "Abrindo a contagem…"}</p></main>;
  const grupos = porGrupo(daqui);
  const feitos = (g: { itens: Item[] }) => g.itens.filter((i) => linhas[i.id]).length;

  return (
    <main className="pq pq-contar">
      <nav className="pq-trilho" aria-label="Itens da contagem">
        <button className="pq-elo" onClick={() => sair()} disabled={ocupado}>← Voltar ao estoque</button>
        {grupos.map((g) => (
          <section key={g.nome}>
            <h2>{g.nome}<small>{feitos(g)}/{g.itens.length}</small></h2>
            {g.itens.map((i) => (
              <button key={i.id} className={i.id === foco ? "on" : ""} aria-current={i.id === foco ? "step" : undefined} onClick={() => ir(i.id)}>
                {linhas[i.id] ? <Feito /> : <i aria-hidden="true" />}<span>{i.nome}</span>{linhas[i.id] && <small>{num(linhas[i.id].total)}</small>}
              </button>
            ))}
          </section>
        ))}
        <button className={`pq-trilho-fim ${foco === CONFERIR ? "on" : ""}`} onClick={() => ir(CONFERIR)}>{concluida ? "Ver tudo" : "Conferir e concluir"}</button>
      </nav>

      <div className="pq-palco">
        <div className="pq-passos">
          <button className="pq-elo" onClick={() => sair()} disabled={ocupado}>← Sair</button>
          <span aria-hidden="true">{grupos.map((g) => <i key={g.nome} style={{ flexGrow: g.itens.length }}><em style={{ width: `${(feitos(g) / g.itens.length) * 100}%` }} /></i>)}</span>
          {item && <button className="pq-elo" onClick={() => ir(CONFERIR)} disabled={ocupado}>Ver lista</button>}
        </div>
        {item ? (
          <UmItem key={item.id} contagem={contagem.id} item={item} linha={linhas[item.id] ?? null} antes={anterior(item.id)} lugar={`${item.grupo}, ${n + 1} de ${daqui.length}`}
            pendente={pendente} aoSalvar={aoSalvar} ocupado={ocupado}
            seguir={concluida ? "Pronto" : proximo ? `Próximo: ${proximo.nome}` : "Conferir"}
            onSeguir={() => (comecar && concluida ? sair() : ir(concluida ? CONFERIR : proximo?.id ?? CONFERIR))}
            onVoltar={n > 0 ? () => ir(daqui[n - 1].id) : undefined} />
        ) : (
          <Conferir concluida={concluida} titulo={concluida ? `Contagem de ${diaCurto(contagem.quando)}` : "Conferir a contagem"} daqui={daqui} linhas={linhas} anterior={anterior} contados={contados}
            cab={cab} setCab={setCab} salvarCab={() => salvarCab()} msg={msg} ocupado={ocupado} onItem={ir} onSair={() => sair()} onConcluir={() => sair(true)} />
        )}
      </div>
    </main>
  );
}

const digitar = (l: Linha | null): LoteDigitado[] => (!l ? [{ q: "", v: "" }]
  : l.lotes.length ? l.lotes.map((x) => ({ q: String(x.quantidade).replace(".", ","), v: x.validade ?? "" })) : [{ q: "0", v: "" }]);
const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "apagar"];

function UmItem({ contagem, item, linha, antes, lugar, pendente, aoSalvar, ocupado, seguir, onSeguir, onVoltar }: { contagem: string; item: Item; linha: Linha | null; antes: Atual | null; lugar: string;
  pendente: React.RefObject<(() => Promise<boolean>) | null>; aoSalvar: (id: string, l: Linha | null) => void; ocupado: boolean; seguir: string; onSeguir: () => void; onVoltar?: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [lotes, setLotes] = useState<LoteDigitado[]>(() => digitar(linha));
  const [vez, setVez] = useState(0);             // qual validade está sendo digitada
  const [obs, setObs] = useState(linha?.observacao ?? "");
  const [verObs, setVerObs] = useState(!!linha?.observacao);
  const [estado, setEstado] = useState<"" | "gravando" | "erro">("");
  const [aviso, setAviso] = useState("");
  const [dedo, setDedo] = useState(false);       // celular: usa o teclado da página, não o do aparelho
  const campo = useRef<HTMLInputElement>(null);
  const intocado = useRef(true);                 // o primeiro número do teclado troca o que estava; os outros completam
  const tela = useRef({ lotes, obs });           // o que está na tela
  const versao = useRef(0);                      // sobe a cada tecla
  const gravada = useRef(0);                     // a versão que o banco já tem
  const fila = useRef<Promise<boolean>>(Promise.resolve(true));
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const temLinha = useRef(!!linha);

  useEffect(() => {
    const m = window.matchMedia("(pointer: coarse) and (max-width: 900px)");
    setDedo(m.matches);
    if (!m.matches) { campo.current?.focus(); campo.current?.select(); }
  }, []);

  // chegou número do banco: só troca a tela se não há nada pendente aqui e se o número é mesmo outro
  // (senão a validade em branco que a pessoa acabou de abrir sumiria)
  useEffect(() => {
    temLinha.current = !!linha;
    if (versao.current !== gravada.current) return;
    if (mesmoConteudo(tela.current.lotes, tela.current.obs, linha, item.unidade)) return;
    const l = digitar(linha);
    tela.current = { lotes: l, obs: linha?.observacao ?? "" };
    setLotes(l); setObs(linha?.observacao ?? ""); setVez(0);
    if (linha?.observacao) setVerObs(true);
  }, [linha, item.unidade]);

  // grava uma de cada vez, na ordem; devolve false se ficou algo sem gravar
  const gravar = useCallback((): Promise<boolean> => {
    clearTimeout(espera.current);
    fila.current = fila.current.then(async () => {
      if (versao.current === gravada.current) return true;
      const v = versao.current;
      const { lotes: l, obs: o } = tela.current;
      const r = lerContagem(l, item.unidade);
      if (r.tipo === "erro") { setEstado("erro"); setAviso(r.texto); return false; }
      if (r.tipo === "vazio" && !temLinha.current) {
        if (o.trim()) { setEstado("erro"); setAviso("Escreva também a quantidade (0 se não tiver)."); return false; }
        gravada.current = v; setEstado(""); setAviso(""); return true;
      }
      setEstado("gravando"); setAviso("");
      const { data, error } = await supabase.rpc("producao_contagem_item", { p_contagem: contagem, p_item: item.id, p_lotes: r.tipo === "ok" ? r.lotes : null, p_observacao: o });
      if (error) { setEstado("erro"); setAviso(error.code === "42501" || error.code === "P0001" ? error.message : "Não gravou. Confira a internet e tente de novo."); return false; }
      gravada.current = v;
      temLinha.current = r.tipo === "ok";
      setEstado("");
      aoSalvar(item.id, r.tipo === "ok" ? (data as Linha) : null);
      return true;
    });
    return fila.current;
  }, [supabase, contagem, item.id, item.unidade, aoSalvar]);
  useEffect(() => {
    pendente.current = gravar;
    return () => { gravar(); if (pendente.current === gravar) pendente.current = null; };
  }, [pendente, gravar]);

  function mudar(l: LoteDigitado[], o = tela.current.obs) {
    tela.current = { lotes: l, obs: o };
    versao.current += 1;
    setLotes(l); setObs(o);
    if (estado === "erro") { setEstado(""); setAviso(""); }
    clearTimeout(espera.current);
    espera.current = setTimeout(gravar, 1500);
  }
  const lote = lotes[vez] ?? lotes[0];
  const trocar = (p: Partial<LoteDigitado>) => mudar(tela.current.lotes.map((x, k) => (k === vez ? { ...x, ...p } : x)));
  const digitou = (q: string) => { intocado.current = false; trocar({ q }); };
  const escolher = (k: number) => { setVez(k); intocado.current = true; if (!dedo) setTimeout(() => { campo.current?.focus(); campo.current?.select(); }, 0); };
  function tecla(t: string) {
    const q = tela.current.lotes[vez]?.q ?? "";
    if (t === "apagar") return digitou(q.slice(0, -1));
    const base = intocado.current || q === "0" ? "" : q;
    if (t === "," && base.includes(",")) return;
    digitou(t === "," ? `${base || "0"},` : base + t);
  }
  const passo = (d: number) => { const q = lerQtd(lote.q); digitou(String(Math.max(0, diferenca(q && !Number.isNaN(q) ? q : 0, -d))).replace(".", ",")); };

  const lido = lerContagem(lotes, item.unidade);
  const zero = lido.tipo === "ok" && lido.total === 0;
  const varios = lotes.length > 1;
  const hoje = hojeISO();
  const prazos: [string, string][] = [["1 mês", maisMeses(hoje, 1)], ["3 meses", maisMeses(hoje, 3)], ["6 meses", maisMeses(hoje, 6)]];
  // as validades da contagem anterior: o mesmo lote costuma continuar guardado
  const antigas = [...new Set((antes ? ordenarLotes(antes.lotes) : []).flatMap((l) => (l.validade ? [l.validade] : [])))].filter((v) => !prazos.some((p) => p[1] === v)).slice(0, 2);
  const dif = lido.tipo === "ok" && antes && antes.unidade === item.unidade ? diferenca(lido.total, antes.total) : 0;
  const datar = (v: string) => trocar({ v: lote.v === v ? "" : v });

  return (
    <section className="pq-item" aria-label={item.nome}>
      <header>
        <p>{lugar}</p>
        <h1>{item.nome}</h1>
        <p>{antes ? <>Antes: {antes.total > 0 ? comUnidade(antes.total, antes.unidade) : "não tinha"}{antes.lotes.length === 1 && antes.lotes[0].validade ? `, até ${ate(antes.lotes[0].validade)}` : ""}
          {dif ? <b> ({num(Math.abs(dif))} a {dif > 0 ? "mais" : "menos"})</b> : null}</> : `Contar em ${plural(2, item.unidade)}`}</p>
      </header>

      {varios && (
        <div className="pq-validades" role="group" aria-label="Validades deste item">
          {lotes.map((l, k) => <button key={k} aria-pressed={k === vez} onClick={() => escolher(k)}><b>{l.q || "?"}</b>{l.v ? `até ${ate(l.v)}` : "sem data"}</button>)}
          <button className="tirar" onClick={() => { mudar(lotes.filter((_, k) => k !== vez)); escolher(0); }}>Tirar esta</button>
          {lido.tipo === "ok" && <span>Total {comUnidade(lido.total, item.unidade)}</span>}
        </div>
      )}

      <div className="pq-numero">
        <button onClick={() => passo(-1)} aria-label="Um a menos">−</button>
        <input ref={campo} value={lote.q} inputMode={dedo ? "none" : "decimal"} autoComplete="off" placeholder="0" aria-label={`Quantidade em ${plural(2, item.unidade)}`} aria-invalid={estado === "erro"}
          style={{ width: `${Math.max(2, lote.q.length) + 0.7}ch` }} onChange={(e) => digitou(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") onSeguir(); }} />
        <button onClick={() => passo(1)} aria-label="Um a mais">+</button>
        <span>{plural(lerQtd(lote.q) === 1 ? 1 : 2, item.unidade)}</span>
      </div>

      {!zero && (
        <div className="pq-quando" role="group" aria-label="Validade">
          <span>Validade</span>
          {antigas.map((v) => <button key={v} aria-pressed={lote.v === v} onClick={() => datar(v)} title="A validade da contagem anterior">{ate(v)}<small>a de antes</small></button>)}
          {prazos.map(([t, v]) => <button key={t} aria-pressed={lote.v === v} onClick={() => datar(v)}>{t}</button>)}
          <input type="date" value={lote.v} onChange={(e) => trocar({ v: e.target.value })} aria-label="Outra data de validade" />
        </div>
      )}
      <div className="pq-extras">
        {!zero && lotes.every((l) => l.q.trim()) && <button className="pq-elo" onClick={() => { mudar([...lotes, { q: "", v: "" }]); escolher(lotes.length); }}>+ Tem outra validade</button>}
        {!verObs && <button className="pq-elo" onClick={() => setVerObs(true)}>+ Observação</button>}
        {linha && <button className="pq-elo" onClick={() => { setVerObs(false); mudar([{ q: "", v: "" }], ""); escolher(0); gravar(); }}>Limpar</button>}
        <small aria-live="polite">{estado === "gravando" ? "Guardando…" : estado === "" && linha ? "Guardado" : ""}</small>
      </div>
      {verObs && <input className="pq-obs" value={obs} onChange={(e) => mudar(lotes, e.target.value)} placeholder="Observação" aria-label={`Observação de ${item.nome}`} />}
      {aviso && <p className="pq-erro" role="alert">{aviso}</p>}

      {dedo && (
        <div className="pq-teclas">
          {TECLAS.map((t) => <button key={t} disabled={t === "," && !aceitaQuebrado(item.unidade)} onClick={() => tecla(t)} aria-label={t === "apagar" ? "Apagar" : t === "," ? "Vírgula" : t}>
            {t === "apagar" ? <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h11v14H9l-6-7zM12 9.5l5 5M17 9.5l-5 5" /></svg> : t}</button>)}
        </div>
      )}

      <footer>
        {onVoltar && <button className="ghost voltar" onClick={onVoltar} disabled={ocupado}>Voltar</button>}
        <button className="ghost" onClick={() => { setVez(0); mudar([{ q: "0", v: "" }]); onSeguir(); }} disabled={ocupado}>Não tem</button>
        <button className="seguir" onClick={onSeguir} disabled={ocupado}>{lido.tipo === "vazio" && seguir.startsWith("Próximo") ? "Pular este" : seguir}</button>
      </footer>
    </section>
  );
}

type Cab = { quando: string; por: string; obs: string };
// A tabela do fim: antes × agora, com o que falta; clicar numa linha volta ao item
function Conferir({ concluida, titulo, daqui, linhas, anterior, contados, cab, setCab, salvarCab, msg, ocupado, onItem, onSair, onConcluir }: { concluida: boolean; titulo: string; daqui: Item[]; linhas: Record<string, Linha>;
  anterior: (id: string) => Atual | null; contados: number; cab: Cab; setCab: (c: Cab) => void; salvarCab: () => void; msg: string; ocupado: boolean; onItem: (id: string) => void; onSair: () => void; onConcluir: () => void }) {
  const faltam = daqui.length - contados;
  const primeiro = daqui.find((i) => !linhas[i.id]);
  const temAntes = daqui.some((i) => anterior(i.id));
  return (
    <section className="pq-conferir">
      <header>
        <div><h1>{titulo}</h1>
          <p>{contados} de {daqui.length} itens contados. {!faltam ? "Clique num item para corrigir." : !temAntes ? "O que falta aparece como sem contagem." : faltam === 1 ? "O que falta fica como estava na contagem anterior." : `Os ${faltam} que faltam ficam como estavam na contagem anterior.`}</p></div>
        <div className="pq-acoes">
          {!concluida && primeiro && <button className="ghost" onClick={() => onItem(primeiro.id)} disabled={ocupado}>Contar os que faltam</button>}
          {concluida ? <button onClick={onSair} disabled={ocupado}>Pronto</button> : <button onClick={onConcluir} disabled={ocupado || !contados}>{ocupado ? "Gravando…" : "Concluir contagem"}</button>}
        </div>
      </header>
      {msg && <p className="pq-erro" role="alert">{msg}</p>}
      <div className="pq-dados">
        <label>Quem contou<input value={cab.por} onChange={(e) => setCab({ ...cab, por: e.target.value })} onBlur={salvarCab} placeholder="Nome" /></label>
        <label>Data e hora<input type="datetime-local" value={cab.quando} onChange={(e) => setCab({ ...cab, quando: e.target.value })} onBlur={salvarCab} /></label>
        <label>Observação<input value={cab.obs} onChange={(e) => setCab({ ...cab, obs: e.target.value })} onBlur={salvarCab} placeholder="Opcional" /></label>
      </div>
      <div className={`pq-conf-tab ${temAntes ? "" : "sem-antes"}`}>
        <div className="pq-c cabeca" aria-hidden="true"><span>Item</span>{temAntes && <span>Antes</span>}<span>Agora</span><span>Validade</span>{temAntes && <span>Diferença</span>}</div>
        {porGrupo(daqui).map((g) => (
          <section key={g.nome}>
            <h2>{g.nome}</h2>
            {g.itens.map((i) => {
              const l = linhas[i.id];
              const a = anterior(i.id);
              const d = l && a && a.unidade === l.unidade ? diferenca(l.total, a.total) : 0;
              return (
                <button key={i.id} className={`pq-c ${l ? "" : "falta"}`} onClick={() => onItem(i.id)}>
                  <span>{i.nome}</span>
                  {temAntes && <span className="antes">{a ? num(a.total) : ""}</span>}
                  <span className="agora">{l ? (l.total > 0 ? <><b>{num(l.total)}</b> {plural(l.total, l.unidade)}</> : "não tem") : "falta contar"}</span>
                  <span className="val">{l ? ordenarLotes(l.lotes).map((x) => (x.validade ? ate(x.validade) : "sem data")).join(", ") : ""}</span>
                  {temAntes && <span className={`dif ${d > 0 ? "mais" : d < 0 ? "menos" : ""}`}>{d > 0 ? `+${num(d)}` : d < 0 ? `−${num(-d)}` : ""}</span>}
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </section>
  );
}
