"use client";

// Índice de preços (página /precos). Versão de 14/12/2026, prévia "B com o topo da A" escolhida pelo dono:
// números no topo (gasto, inflação da cesta, produtos, fornecedores, quanto dá para economizar), menu lateral
// (Visão geral, Produtos, Fornecedores, Altas e baixas, Cruzamentos, Juntar produtos) e a ficha de cada produto e
// fornecedor. Tudo vem da base única de compras (indice_compras) pelas funções indice_* (supabase/indice_leitura.sql).
// A seção fica no endereço (#produtos, #produto-362, #fornecedor-35659234, #casas…); os filtros ficam no aparelho.
import "@/app/precos/indice.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Barras, Carregando, Erro, Faisca, ListaBarra, type Filtros, num, pct, reais, mesCurto, dia, fornecedorNome, legivel, nomeCasa } from "./ui";
import { Produtos, FichaProduto, Juntar } from "./Produtos";
import { Fornecedores, FichaFornecedor } from "./Fornecedores";
import { AltasBaixas, Cruzamento } from "./Analises";

type Topo = {
  gasto: number; gasto_ant: number | null; itens: number; produtos: number; fornecedores: number; top10_pct: number | null;
  inflacao: number | null; inflacao_itens: number; economia: number; meses: { mes: string; gasto: number }[];
  desde: string; linhas: number; atualizado_em: string; casas: string[]; categorias: string[];
};
type Geral = {
  anos: { ano: number; gasto: number; itens: number; fornecedores: number }[];
  meses: { mes: string; gasto: number }[];
  categorias: { categoria: string; gasto: number; produtos: number; pct: number }[];
  grupos: { grupo: string; categoria: string; gasto: number }[];
  fornecedores: { raiz: string; nome: string; gasto: number; produtos: number; pct: number }[];
  casas: { casa: string; gasto: number; pct: number }[];
  produtos: { id: number; nome: string; gasto: number }[];
};

export type Ir = (secao: string) => void;

const PERIODOS: [number | null, string][] = [[90, "3 meses"], [180, "6 meses"], [365, "12 meses"], [730, "2 anos"], [null, "Tudo"]];
const CHAVE = "brasico-indice-filtros";
const SECOES: { id: string; nome: string; grupo?: string }[] = [
  { id: "geral", nome: "Visão geral" },
  { id: "produtos", nome: "Produtos" },
  { id: "fornecedores", nome: "Fornecedores" },
  { id: "altas", nome: "Altas e baixas" },
  { id: "casas", nome: "Entre as casas", grupo: "Cruzamentos" },
  { id: "trocar", nome: "Trocar de fornecedor", grupo: "Cruzamentos" },
  { id: "epoca", nome: "Época do ano", grupo: "Cruzamentos" },
  { id: "producao", nome: "Produção → casas", grupo: "Cruzamentos" },
  { id: "juntar", nome: "Juntar produtos", grupo: "Arrumar" },
];

function lerHash() {
  if (typeof window === "undefined") return "geral";
  return decodeURIComponent(window.location.hash.replace(/^#/, "")) || "geral";
}

export default function IndiceCompras() {
  const supabase = useMemo(() => createClient(), []);
  const [f, setF] = useState<Filtros>({ dias: 365, casa: "", categoria: "", insumos: false });
  const [pronto, setPronto] = useState(false);
  const [secao, setSecao] = useState("geral");
  const [topo, setTopo] = useState<Topo | null>(null);
  const [erroTopo, setErroTopo] = useState("");
  const [podeEditar, setPodeEditar] = useState(false);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    try { const s = localStorage.getItem(CHAVE); if (s) setF((x) => ({ ...x, ...JSON.parse(s) })); } catch { /* sem filtros guardados */ }
    setSecao(lerHash());
    setPronto(true);
    const h = () => setSecao(lerHash());
    window.addEventListener("hashchange", h);
    supabase.rpc("indice_posso_editar").then(({ data }) => setPodeEditar(!!data));
    return () => window.removeEventListener("hashchange", h);
  }, [supabase]);

  useEffect(() => { if (pronto) localStorage.setItem(CHAVE, JSON.stringify(f)); }, [f, pronto]);

  const args = useMemo(() => ({ p_dias: f.dias, p_casa: f.casa || null, p_categoria: f.categoria || null, p_insumos: f.insumos }), [f]);

  useEffect(() => {
    if (!pronto) return;
    let vivo = true;
    setErroTopo("");
    supabase.rpc("indice_topo", args).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErroTopo(error.message); else setTopo(data as Topo);
    });
    return () => { vivo = false; };
  }, [supabase, args, pronto]);

  const ir: Ir = useCallback((s: string) => {
    window.location.hash = s;
    setSecao(s);
  }, []);

  // no celular as tabelas viram cartões: cada célula ganha o nome da coluna (data-rotulo) tirado do cabeçalho
  useEffect(() => {
    const raiz = document.querySelector(".ix");
    if (!raiz) return;
    const rotular = () => {
      raiz.querySelectorAll<HTMLTableElement>("table.ix-tabela").forEach((t) => {
        const nomes: string[] = [];
        t.querySelectorAll("thead th").forEach((th) => {
          const n = (th as HTMLTableCellElement).colSpan || 1;
          for (let k = 0; k < n; k++) nomes.push((th.textContent ?? "").trim());
        });
        t.querySelectorAll("tbody tr").forEach((tr) => {
          let c = 0;
          tr.querySelectorAll(":scope > td").forEach((td) => {
            const cel = td as HTMLTableCellElement;
            if (cel.colSpan <= 1 && cel.dataset.rotulo !== nomes[c]) cel.dataset.rotulo = nomes[c] ?? "";
            const vazio = !cel.querySelector("svg") && ["", "—", "um fornecedor só"].includes((cel.textContent ?? "").trim()) ? "1" : "";
            if ((cel.dataset.vazio ?? "") !== vazio) { if (vazio) cel.dataset.vazio = vazio; else delete cel.dataset.vazio; }
            c += cel.colSpan || 1;
          });
        });
      });
    };
    rotular();
    const obs = new MutationObserver(rotular);
    obs.observe(raiz, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);

  // ao trocar de seção ou abrir uma ficha, volta ao começo do conteúdo (depois que a tela nova aparece)
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current) { primeira.current = false; return; }
    const id = requestAnimationFrame(() => {
      const el = document.querySelector(".ix-conteudo");
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(id);
  }, [secao]);

  // atalho "/" para a busca
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        (document.getElementById("ix-busca") as HTMLInputElement | null)?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const base = secao.split("-")[0];
  const ativo = base === "produto" ? "produtos" : base === "fornecedor" ? "fornecedores" : base;
  const variacaoGasto = topo?.gasto_ant ? (100 * (topo.gasto - topo.gasto_ant)) / topo.gasto_ant : null;
  const periodo = PERIODOS.find((p) => p[0] === f.dias)?.[1] ?? "12 meses";

  return (
    <div className="ix">
      <header className="ix-cabeca">
        <div>
          <div className="ix-eyebrow">Operação</div>
          <h1>Índice de preços</h1>
          <p className="ix-sub">
            Tudo o que o grupo comprou, de todas as notas{topo ? ` desde ${new Date(`${topo.desde}T12:00:00`).getFullYear()}` : ""} · atualiza sozinho quando chega nota
            {topo && <> · {num(topo.linhas)} compras guardadas</>}
          </p>
        </div>
        <div className="ix-filtros">
          <div className="ix-seg">
            {PERIODOS.map(([d, n]) => <button key={n} className={f.dias === d ? "on" : ""} onClick={() => setF({ ...f, dias: d })}>{n}</button>)}
          </div>
          <select value={f.casa} onChange={(e) => setF({ ...f, casa: e.target.value })} aria-label="Casa">
            <option value="">Todas as casas</option>
            {(topo?.casas ?? []).map((c) => <option key={c} value={c}>{nomeCasa(c)}</option>)}
          </select>
          <select value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value })} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {(topo?.categorias ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className={`ix-chip${f.insumos ? " on" : ""}`} onClick={() => setF({ ...f, insumos: !f.insumos })} title="Comida, bebida, limpeza, descartáveis e gás">Só insumos</button>
        </div>
      </header>

      {erroTopo && <Erro texto={`Não consegui ler os números: ${erroTopo}`} />}
      <section className="ix-kpis">
        <div className="ix-kpi grande">
          <span className="ix-eyebrow">Gasto · {periodo}</span>
          <b>{topo ? reais(topo.gasto) : "…"}</b>
          <small>{variacaoGasto != null ? <>{pct(Math.round(variacaoGasto))} sobre o período anterior ({reais(topo!.gasto_ant)})</> : topo ? `${num(topo.itens)} itens comprados` : ""}</small>
          {topo && <Faisca pontos={topo.meses.map((m) => m.gasto)} w={260} h={36} />}
        </div>
        <button className="ix-kpi" onClick={() => ir("altas")}>
          <span className="ix-eyebrow">Inflação da cesta</span>
          <b>{topo ? pct(topo.inflacao) : "…"}</b>
          <small>{topo ? `${num(topo.inflacao_itens)} produtos · 3 meses × mesmos meses de 1 ano antes` : ""}</small>
        </button>
        <button className="ix-kpi" onClick={() => ir("produtos")}>
          <span className="ix-eyebrow">Produtos comprados</span>
          <b>{topo ? num(topo.produtos) : "…"}</b>
          <small>{topo ? `${num(topo.itens)} itens no período` : ""}</small>
        </button>
        <button className="ix-kpi" onClick={() => ir("fornecedores")}>
          <span className="ix-eyebrow">Fornecedores</span>
          <b>{topo ? num(topo.fornecedores) : "…"}</b>
          <small>{topo?.top10_pct != null ? `os 10 maiores = ${topo.top10_pct}% do gasto` : ""}</small>
        </button>
        <button className="ix-kpi" onClick={() => ir("trocar")}>
          <span className="ix-eyebrow">Dá para economizar</span>
          <b>{topo ? reais(topo.economia) : "…"}</b>
          <small>em 6 meses, comprando cada produto do fornecedor mais barato</small>
        </button>
      </section>

      <div className="ix-corpo">
        <nav className="ix-menu">
          <div className="ix-busca-menu">
            <input id="ix-busca" type="search" placeholder="Procurar produto…  ( / )" value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") ir(`produtos`); }} />
          </div>
          {SECOES.map((s, i) => (
            <div key={s.id}>
              {s.grupo && s.grupo !== SECOES[i - 1]?.grupo && <div className="ix-menu-grupo">{s.grupo}</div>}
              <a href={`#${s.id}`} className={ativo === s.id ? "on" : ""} onClick={(e) => { e.preventDefault(); ir(s.id); }}>
                {s.nome}
                {s.id === "produtos" && topo && <span>{num(topo.produtos)}</span>}
                {s.id === "fornecedores" && topo && <span>{num(topo.fornecedores)}</span>}
                {s.id === "altas" && topo && <span>{pct(topo.inflacao)}</span>}
                {s.id === "trocar" && topo && <span>{reais(topo.economia)}</span>}
              </a>
            </div>
          ))}
          {topo && <p className="ix-menu-pe">Atualizado {new Date(topo.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>}
        </nav>

        {/* key: cada seção e cada ficha começa do zero (sem key, o cruzamento novo era desenhado com os dados do anterior e a página caía) */}
        <main className="ix-conteudo">
          {!pronto ? <Carregando /> :
            base === "geral" ? <VisaoGeral args={args} ir={ir} periodo={periodo} /> :
            base === "produtos" ? <Produtos args={args} ir={ir} busca={busca} setBusca={setBusca} /> :
            base === "produto" ? <FichaProduto key={secao} id={Number(secao.split("-")[1])} ir={ir} podeEditar={podeEditar} /> :
            base === "fornecedores" ? <Fornecedores args={args} ir={ir} /> :
            base === "fornecedor" ? <FichaFornecedor key={secao} raiz={secao.split("-")[1]} casa={f.casa} ir={ir} /> :
            base === "altas" ? <AltasBaixas f={f} ir={ir} /> :
            ["casas", "trocar", "epoca", "producao"].includes(base) ? <Cruzamento key={base} tipo={base as "casas" | "trocar" | "epoca" | "producao"} f={f} ir={ir} /> :
            base === "juntar" ? <Juntar ir={ir} podeEditar={podeEditar} /> :
            <VisaoGeral args={args} ir={ir} periodo={periodo} />}
        </main>
      </div>
    </div>
  );
}

function VisaoGeral({ args, ir, periodo }: { args: Record<string, unknown>; ir: Ir; periodo: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [g, setG] = useState<Geral | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    setG(null); setErro("");
    supabase.rpc("indice_geral", args).then(({ data, error }) => { if (vivo) { if (error) setErro(error.message); else setG(data as Geral); } });
    return () => { vivo = false; };
  }, [supabase, args]);
  if (erro) return <Erro texto={erro} />;
  if (!g) return <Carregando texto="Montando a visão geral…" />;
  const anoAtual = new Date().getFullYear();
  return (
    <div className="ix-pilha">
      <div className="ix-duas larga">
        <div className="ix-cartao">
          <h2>Gasto por ano</h2>
          <p className="ix-sub">compras de fora do grupo, todas as casas do filtro · {anoAtual} até hoje</p>
          <Barras dados={g.anos.filter((a) => a.ano >= 2016).map((a) => ({ x: String(a.ano), y: a.gasto, dica: `${a.ano}: ${reais(a.gasto)} · ${num(a.itens)} itens · ${a.fornecedores} fornecedores` }))}
            rotulo={(v) => reais(v).replace("R$ ", "")} />
        </div>
        <div className="ix-cartao">
          <h2>Para onde vai o dinheiro</h2>
          <p className="ix-sub">{periodo}, por categoria</p>
          <ListaBarra itens={g.categorias.map((c) => ({ nome: c.categoria, valor: c.gasto, detalhe: `${num(c.pct, 1)}% · ${num(c.produtos)} produtos` }))} />
        </div>
      </div>
      <div className="ix-cartao">
        <h2>Gasto mês a mês</h2>
        <p className="ix-sub">últimos 24 meses dentro do período escolhido</p>
        <Barras dados={g.meses.map((m) => ({ x: mesCurto(m.mes), y: m.gasto }))} rotulo={(v) => reais(v).replace("R$ ", "")} altura={200} />
      </div>
      <div className="ix-tres">
        <div className="ix-cartao">
          <h2>Maiores fornecedores</h2>
          <p className="ix-sub">{periodo} · clique para abrir</p>
          <ListaBarra itens={g.fornecedores.map((x) => ({ nome: fornecedorNome(x.nome), valor: x.gasto, detalhe: `${num(x.pct, 1)}% · ${x.produtos} produtos`, chave: x.raiz }))}
            aoClicar={(r) => ir(`fornecedor-${r}`)} />
        </div>
        <div className="ix-cartao">
          <h2>Produtos que mais pesam</h2>
          <p className="ix-sub">{periodo} · clique para abrir a ficha</p>
          <ListaBarra itens={g.produtos.map((p) => ({ nome: legivel(p.nome), valor: p.gasto, chave: String(p.id) }))} aoClicar={(id) => ir(`produto-${id}`)} />
        </div>
        <div className="ix-cartao">
          <h2>Por casa</h2>
          <p className="ix-sub">{periodo}</p>
          <ListaBarra itens={g.casas.map((c) => ({ nome: nomeCasa(c.casa), valor: c.gasto, detalhe: `${num(c.pct, 1)}%` }))} />
          <h3 className="ix-h3">Grupos que mais pesam</h3>
          <ListaBarra itens={g.grupos.slice(0, 8).map((x) => ({ nome: x.grupo, valor: x.gasto, detalhe: x.categoria }))} />
        </div>
      </div>
      <p className="ix-nota">Contam só as compras de fornecedores de fora do grupo (sem transferências, remessas, devoluções e vendas da produção às casas, que ficam em Cruzamentos). O Cicchetti Management entra até 31/10/2026; o que também está numa nota conta uma vez só. Notas antes de {dia("2026-07-28")} vieram da UVT/ATF.</p>
    </div>
  );
}
