"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { comUnidade, diaCurto, lerContagem, mesmoConteudo, type LoteDigitado } from "@/lib/estoque/formato";
import { porGrupo, type Contagem, type Item, type Linha } from "@/lib/estoque/producao";

// Tela de contar o estoque da produção (components/ProducaoEstoque.tsx). Cada item grava sozinho ao ser digitado:
// dá para parar e continuar depois, em outro aparelho, e duas pessoas podem contar itens diferentes ao mesmo tempo.

// data e hora de Fortaleza no formato do campo do navegador, e de volta
const paraCampo = (iso: string) => new Date(Date.parse(iso) - 3 * 36e5).toISOString().slice(0, 16);
const doCampo = (v: string) => new Date(`${v}:00-03:00`).toISOString();

export default function TelaContagem({ contagem, itens, onSair }: { contagem: Contagem; itens: Item[]; onSair: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [linhas, setLinhas] = useState<Record<string, Linha> | null>(null);
  const [cab, setCab] = useState({ quando: paraCampo(contagem.quando), por: contagem.contado_por ?? "", obs: contagem.observacao ?? "" });
  const [soFaltam, setSoFaltam] = useState(false);
  const [msg, setMsg] = useState("");
  const [confirma, setConfirma] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // cada linha deixa aqui como gravar o que ainda está pendente (usado antes de concluir ou sair)
  const pendentes = useRef(new Map<string, () => Promise<boolean>>());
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

  // entram os itens da lista e os que já saíram dela mas foram contados aqui
  const daqui = itens.filter((i) => i.ativo || linhas?.[i.id]);
  const contados = daqui.filter((i) => linhas?.[i.id]).length;
  const faltam = daqui.length - contados;
  // o filtro guarda quem estava faltando ao ser ligado: a linha não some enquanto a pessoa digita
  const [faltavam, setFaltavam] = useState<Set<string>>(new Set());
  const mostrar = soFaltam ? daqui.filter((i) => faltavam.has(i.id)) : daqui;

  async function salvarCab(concluir = false) {
    if (cab.quando.length < 16) { setMsg("Confira a data e a hora da contagem."); return false; }
    const { error } = await supabase.rpc("producao_contagem_salvar", { p_contagem: contagem.id, p_quando: doCampo(cab.quando), p_contado_por: cab.por, p_observacao: cab.obs, p_concluir: concluir });
    if (error) { setMsg(error.message); return false; }
    try { if (cab.por.trim()) localStorage.setItem("brasico-contagem-nome", cab.por.trim()); } catch {}
    setMsg("");
    return true;
  }
  async function gravarPendentes() {
    const r = await Promise.all([...pendentes.current.values()].map((f) => f()));
    if (r.every(Boolean)) { setMsg(""); return true; }
    setMsg("Um item está com erro ou não gravou. Ele está marcado em vermelho.");
    setTimeout(() => document.querySelector(".pq-linha.erro")?.scrollIntoView({ block: "center" }), 50);
    return false;
  }
  async function terminar(concluir: boolean) {
    if (ocupado) return;
    setOcupado(true);
    setConfirma(false);
    if (await gravarPendentes() && await salvarCab(concluir)) onSair();
    setOcupado(false);
  }
  const aoSalvar = useCallback((id: string, l: Linha | null) => {
    gravacoes.current += 1;
    setLinhas((x) => { const n = { ...x }; if (l) n[id] = l; else delete n[id]; return n; });
  }, []);

  return (
    <main className="miolo tv es nf-larga cm pq">
      <div className="es-topo">
        <div>
          <button className="pq-voltar" onClick={() => terminar(false)} disabled={ocupado}>← Voltar ao estoque</button>
          <h1>{concluida ? `Corrigir a contagem de ${diaCurto(contagem.quando)}` : "Contagem do estoque"}</h1>
          <p>Cada item fica guardado na hora; dá para parar e continuar depois. Se não tiver o item, toque em “Não tem”.</p>
        </div>
      </div>

      <div className="pq-cab">
        <label>Data e hora<input type="datetime-local" value={cab.quando} onChange={(e) => setCab({ ...cab, quando: e.target.value })} onBlur={() => salvarCab()} /></label>
        <label>Contado por<input value={cab.por} onChange={(e) => setCab({ ...cab, por: e.target.value })} onBlur={() => salvarCab()} placeholder="Nome de quem está contando" /></label>
        <label>Observação da contagem<input value={cab.obs} onChange={(e) => setCab({ ...cab, obs: e.target.value })} onBlur={() => salvarCab()} placeholder="Opcional" /></label>
      </div>

      {!linhas ? <p className="muted vazio">{msg || "Abrindo a contagem…"}</p> : (
        <>
          <div className="cm-chips pq-filtro" role="group" aria-label="Mostrar">
            <button aria-pressed={!soFaltam} className={soFaltam ? "" : "on"} onClick={() => setSoFaltam(false)}>Todos<span>{daqui.length}</span></button>
            <button aria-pressed={soFaltam} className={soFaltam ? "on" : ""} onClick={() => { setFaltavam(new Set(daqui.filter((i) => !linhas[i.id]).map((i) => i.id))); setSoFaltam(true); }}>Só os que faltam<span>{faltam}</span></button>
          </div>
          {porGrupo(mostrar).map((g) => (
            <section key={g.nome} className="pq-grupo">
              <header><h2>{g.nome}</h2><span>{g.itens.filter((i) => linhas[i.id]).length} de {g.itens.length}</span></header>
              <div className="pq-linhas">
                {g.itens.map((i) => <LinhaContagem key={i.id} contagem={contagem.id} item={i} linha={linhas[i.id] ?? null} pendentes={pendentes.current} aoSalvar={aoSalvar} />)}
              </div>
            </section>
          ))}
          {!mostrar.length && <p className="muted vazio">Todos os itens já foram contados.</p>}
        </>
      )}

      <div className="pq-barra">
        <div className="pq-progresso">
          <span><b>{contados}</b> de {daqui.length} contados</span>
          <i aria-hidden="true"><em style={{ width: `${daqui.length ? (contados / daqui.length) * 100 : 0}%` }} /></i>
        </div>
        {msg && linhas && <p className="pq-erro" role="alert">{msg}</p>}
        {confirma ? (
          <div className="pq-confirma">
            <span>{faltam === 1 ? "Falta 1 item, que fica como estava" : `Faltam ${faltam} itens, que ficam como estavam`} antes desta contagem.</span>
            <button className="ghost" onClick={() => setConfirma(false)}>Continuar contando</button>
            <button onClick={() => terminar(true)} disabled={ocupado}>Concluir assim mesmo</button>
          </div>
        ) : concluida ? <button onClick={() => terminar(false)} disabled={ocupado}>{ocupado ? "Gravando…" : "Pronto"}</button>
          : <button onClick={async () => { if (faltam > 0) { if (await gravarPendentes()) setConfirma(true); } else terminar(true); }} disabled={ocupado || !linhas || !contados}>{ocupado ? "Gravando…" : "Concluir contagem"}</button>}
      </div>
    </main>
  );
}

const digitar = (l: Linha | null): LoteDigitado[] => (!l ? [{ q: "", v: "" }]
  : l.lotes.length ? l.lotes.map((x) => ({ q: String(x.quantidade).replace(".", ","), v: x.validade ?? "" })) : [{ q: "0", v: "" }]);

function LinhaContagem({ contagem, item, linha, pendentes, aoSalvar }: { contagem: string; item: Item; linha: Linha | null;
  pendentes: Map<string, () => Promise<boolean>>; aoSalvar: (id: string, l: Linha | null) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [lotes, setLotes] = useState<LoteDigitado[]>(() => digitar(linha));
  const [obs, setObs] = useState(linha?.observacao ?? "");
  const [verObs, setVerObs] = useState(!!linha?.observacao);
  const [estado, setEstado] = useState<"" | "gravando" | "erro">("");
  const [aviso, setAviso] = useState("");
  const tela = useRef({ lotes, obs });           // o que está na tela
  const versao = useRef(0);                      // sobe a cada tecla
  const gravada = useRef(0);                     // a versão que o banco já tem
  const fila = useRef<Promise<boolean>>(Promise.resolve(true));
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const temLinha = useRef(!!linha);

  // chegou número do banco: só troca a tela se não há nada pendente aqui e se o número é mesmo outro
  // (senão o lote em branco que a pessoa acabou de abrir sumiria)
  useEffect(() => {
    temLinha.current = !!linha;
    if (versao.current !== gravada.current) return;
    if (mesmoConteudo(tela.current.lotes, tela.current.obs, linha, item.unidade)) return;
    const l = digitar(linha);
    tela.current = { lotes: l, obs: linha?.observacao ?? "" };
    setLotes(l); setObs(linha?.observacao ?? "");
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
      if (error) { setEstado("erro"); setAviso(error.code === "42501" || error.code === "P0001" ? error.message : "Não gravou. Confira a internet."); return false; }
      gravada.current = v;
      temLinha.current = r.tipo === "ok";
      setEstado("");
      aoSalvar(item.id, r.tipo === "ok" ? (data as Linha) : null);
      return true;
    });
    return fila.current;
  }, [supabase, contagem, item.id, item.unidade, aoSalvar]);

  useEffect(() => {
    pendentes.set(item.id, gravar);
    return () => { gravar(); pendentes.delete(item.id); };
  }, [pendentes, item.id, gravar]);

  function mudar(l: LoteDigitado[], o = tela.current.obs, ja = false) {
    tela.current = { lotes: l, obs: o };
    versao.current += 1;
    setLotes(l); setObs(o);
    if (estado === "erro") { setEstado(""); setAviso(""); }
    clearTimeout(espera.current);
    if (ja) gravar(); else espera.current = setTimeout(gravar, 1500);
  }
  const trocar = (n: number, p: Partial<LoteDigitado>) => mudar(lotes.map((x, k) => (k === n ? { ...x, ...p } : x)));
  // sair da linha inteira grava na hora; passar da quantidade para a validade, não
  const saiu = (e: React.FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) gravar(); };
  const lido = lerContagem(lotes, item.unidade);
  const zero = lido.tipo === "ok" && lido.total === 0;
  const feito = !!linha && estado !== "erro";
  const varios = lotes.length > 1;

  return (
    <div className={`pq-linha ${feito ? "feito" : ""} ${estado}`} onBlur={saiu}>
      <div className="pq-nome">
        <i className="pq-marca" aria-hidden="true">{feito ? "✓" : ""}</i>
        <span><strong>{item.nome}</strong>
          <small aria-live="polite">{estado === "gravando" ? "gravando…" : feito && linha ? (linha.total > 0 ? `total ${comUnidade(linha.total, linha.unidade)}` : "não tem") : `contar em ${item.unidade}`}</small></span>
      </div>
      <div className="pq-lotes">
        {lotes.map((l, n) => (
          <div key={n} className="pq-lote">
            <span className="pq-qtd"><input inputMode="decimal" value={l.q} onChange={(e) => trocar(n, { q: e.target.value })} placeholder="Qtd." aria-label={`${item.nome}: quantidade em ${item.unidade}${varios ? `, lote ${n + 1}` : ""}`} /><em>{item.unidade}</em></span>
            {!zero && <label className="pq-val"><span>Validade</span><input type="date" value={l.v} onChange={(e) => trocar(n, { v: e.target.value })} aria-label={`${item.nome}: validade${varios ? ` do lote ${n + 1}` : ""}`} /></label>}
            {varios && <button className="pq-tirar" onClick={() => mudar(lotes.filter((_, k) => k !== n), obs, true)} aria-label={`Tirar o lote ${n + 1} de ${item.nome}`}>×</button>}
          </div>
        ))}
        {verObs && <input className="pq-obs" value={obs} onChange={(e) => mudar(lotes, e.target.value)} placeholder="Observação" aria-label={`Observação de ${item.nome}`} />}
        {aviso && <p className="pq-erro" role="alert">{aviso} {aviso.startsWith("Não gravou") && <button className="ghost small" onClick={() => gravar()}>Tentar de novo</button>}</p>}
      </div>
      <div className="pq-botoes">
        {!linha && !lotes.some((l) => l.q || l.v) && <button onClick={() => mudar([{ q: "0", v: "" }], obs, true)}>Não tem</button>}
        {!zero && lotes.every((l) => l.q.trim()) && <button onClick={() => mudar([...lotes, { q: "", v: "" }])} title="Outra validade do mesmo item">+ Lote</button>}
        {!verObs && <button onClick={() => setVerObs(true)}>Observação</button>}
        {feito && <button onClick={() => { setVerObs(false); mudar([{ q: "", v: "" }], "", true); }}>Limpar</button>}
      </div>
    </div>
  );
}
