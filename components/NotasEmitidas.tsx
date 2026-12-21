"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BotaoArquivo, VoltarDoArquivo } from "./Arquivo";

// Aba "NF-e emitidas" da página Notas (12/12/2026, pedido do dono): as notas de venda que as empresas do grupo emitem
// para outras empresas (hoje a produção do Cicchetti Pipa, Brasico77 filial 0002, pelo Emissor NF-e do Sebrae).
// A SEFAZ não traz as notas que nós emitimos: elas são lidas do emissor pelo navegador do sócio (supabase/nfe_emitidas.sql).
// Três visões: Notas (por mês, cada nota abre com os itens), Vendas por produto (o que foi vendido, por cliente) e
// Produtos e preços (todo o cadastro do emissor, com o preço de cadastro e o último preço vendido em nota autorizada).
// Rascunho = nota salva no emissor que nunca foi transmitida à SEFAZ (não vale como venda; aparece à parte).
type Nota = {
  id: number; emitente_cnpj: string; numero: number | null; serie: string | null; situacao: string; emitida_em: string | null;
  saida_em: string | null; cliente_nome: string | null; cliente_cnpj: string | null; cliente_cidade: string | null; cliente_uf: string | null;
  total: number | null; chave: string | null; protocolo: string | null; lido_em: string;
};
type Item = {
  nota_id: number; seq: number; nome: string | null; unidade: string | null; quantidade: number | null; valor_unitario: number | null;
  total: number | null; ncm: string | null; cfop: string | null; icms_cst: string | null; pis_cst: string | null; cofins_cst: string | null;
};

// Nome das casas pelo CNPJ do cliente (o emissor guarda a razão social)
const CASAS: Record<string, string> = {
  "45535181000199": "Cicchetti Ponta Negra",
  "58076145000156": "Cicchetti Midway",
  "61677089000110": "Cicchetti João Pessoa",
};
const EMITENTES: Record<string, string> = { "24021962000276": "Brasico77 · filial 0002 (Cicchetti Pipa)" };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;
// emitida_em vem no horário de Fortaleza, sem fuso: lê direto do texto
const dia = (s: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "—");
const brl = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const brlCurto = (v: number) => (Math.abs(v) >= 10000 ? Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : brl(v));
const qtd = (v: number | null) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 }));
const doc = (c: string | null) => (c && c.length === 14 ? `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}` : c ?? "");
const chaveFmt = (c: string) => (c.match(/.{1,4}/g) ?? []).join(" ");
const casa = (n: Nota) => (n.cliente_cnpj && CASAS[n.cliente_cnpj]) || n.cliente_nome || "Sem cliente";
// Casa encerrada: as notas dela só aparecem na visão do arquivo (botão pequeno no fim da lista)
const ENCERRADAS = new Set(["58076145000156"]);
const doArquivo = (n: Nota) => ENCERRADAS.has(n.cliente_cnpj ?? "");
const chaveCliente = (n: Nota) => n.cliente_cnpj || n.cliente_nome || "?";
const nomeProduto = (s: string | null) => (s ?? "").trim().toUpperCase();
type Produto = { emitente_cnpj: string; externo_id: number; nome: string | null; preco: number | null; custo: number | null; ativo: boolean | null; ncm: string | null; codigo_barras: string | null };
const POR_PAGINA = 50;

export default function NotasEmitidas() {
  const supabase = useMemo(() => createClient(), []);
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [itens, setItens] = useState<Item[]>([]);
  const [cadastro, setCadastro] = useState<Produto[]>([]);
  const [visao, setVisao] = useState<"notas" | "produtos" | "precos">("notas");
  const [situacao, setSituacao] = useState<"autorizada" | "rascunho" | "">("autorizada");
  const [mes, setMes] = useState("");
  const [cliente, setCliente] = useState("");
  const [arquivo, setArquivo] = useState(false);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<number | null>(null);
  const [pagina, setPagina] = useState(0);

  useEffect(() => {
    (async () => {
      const [n, i, p] = await Promise.all([
        supabase.from("nfe_emitidas")
          .select("id,emitente_cnpj,numero,serie,situacao,emitida_em,saida_em,cliente_nome,cliente_cnpj,cliente_cidade,cliente_uf,total,chave,protocolo,lido_em")
          .order("emitida_em", { ascending: false }).limit(5000),
        supabase.from("nfe_emitidas_itens")
          .select("nota_id,seq,nome,unidade,quantidade,valor_unitario,total,ncm,cfop,icms_cst,pis_cst,cofins_cst")
          .eq("removido", false).order("nota_id").order("seq").limit(20000),
        supabase.from("nfe_emitidas_produtos").select("emitente_cnpj,externo_id,nome,preco,custo,ativo,ncm,codigo_barras").order("nome").limit(5000),
      ]);
      setNotas((n.data ?? []) as Nota[]);
      setItens((i.data ?? []) as Item[]);
      setCadastro((p.data ?? []) as Produto[]);
    })();
  }, [supabase]);
  useEffect(() => { setPagina(0); setAberta(null); }, [situacao, mes, cliente, busca, visao]);

  const todas = useMemo(() => (notas ?? []).filter((n) => doArquivo(n) === arquivo), [notas, arquivo]);
  const itensDa = useMemo(() => {
    const m = new Map<number, Item[]>();
    for (const i of itens) { const l = m.get(i.nota_id); if (l) l.push(i); else m.set(i.nota_id, [i]); }
    return m;
  }, [itens]);
  const meses = [...new Set(todas.map((n) => (n.emitida_em ?? "").slice(0, 7)).filter(Boolean))];
  const clientes = useMemo(() => {
    const m = new Map<string, { nome: string; razao: string | null; n: number }>();
    for (const n of todas) {
      const k = chaveCliente(n);
      const c = m.get(k) ?? { nome: casa(n), razao: n.cliente_nome, n: 0 };
      if (!situacao || n.situacao === situacao) c.n++;
      m.set(k, c);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [todas, situacao]);

  const t = busca.trim().toLowerCase();
  const doPeriodo = todas.filter((n) => (!mes || (n.emitida_em ?? "").startsWith(mes)) && (!cliente || chaveCliente(n) === cliente));
  const filtradas = doPeriodo.filter((n) => (!situacao || n.situacao === situacao) &&
    (!t || [n.cliente_nome, casa(n), String(n.numero ?? ""), n.chave].some((v) => v?.toLowerCase().includes(t)) ||
      (itensDa.get(n.id) ?? []).some((i) => i.nome?.toLowerCase().includes(t))));

  const aut = doPeriodo.filter((n) => n.situacao === "autorizada");
  const rasc = doPeriodo.filter((n) => n.situacao === "rascunho");
  const soma = (l: Nota[]) => l.reduce((s, n) => s + Number(n.total ?? 0), 0);
  const produtosAut = new Set(aut.flatMap((n) => (itensDa.get(n.id) ?? []).map((i) => nomeProduto(i.nome))));
  const ultimaLeitura = (notas ?? []).reduce((m, n) => (n.lido_em > m ? n.lido_em : m), "");

  const trocarArquivo = (v: boolean) => { setArquivo(v); setCliente(""); setMes(""); if (v) setSituacao("autorizada"); };

  if (notas === null) return <p className="muted">Carregando as notas emitidas…</p>;
  if (!notas.length) return <p className="muted vazio">Nenhuma NF-e emitida lida ainda. Elas vêm do Emissor NF-e do Sebrae: entre no emissor e peça ao Claude para ler.</p>;

  return (
    <>
      {arquivo && <VoltarDoArquivo onClick={() => trocarArquivo(false)} />}
      <div className="es-numeros">
        <div className="es-numero"><span className="tv-cartao-rotulo">Vendido com NF-e</span><span className="es-numero-valor">{brlCurto(soma(aut))}</span><span className="tv-cartao-detalhe">{aut.length} notas autorizadas{mes ? ` em ${nomeMes(mes)}` : ""}</span></div>
        <div className="es-numero"><span className="tv-cartao-rotulo">Produtos vendidos</span><span className="es-numero-valor">{produtosAut.size}</span><span className="tv-cartao-detalhe">diferentes, nas notas autorizadas</span></div>
        <div className="es-numero"><span className="tv-cartao-rotulo">Rascunhos no emissor</span><span className="es-numero-valor">{rasc.length}</span><span className="tv-cartao-detalhe">{brl(soma(rasc))} salvos e nunca enviados à SEFAZ</span></div>
      </div>

      <div className="ft-barra nf-barra">
        <div className="nf-escolha">
          <div className="es-segmentos" role="tablist" aria-label="Visão">
            <button role="tab" aria-selected={visao === "notas"} className={visao === "notas" ? "on" : ""} onClick={() => setVisao("notas")}>Notas</button>
            <button role="tab" aria-selected={visao === "produtos"} className={visao === "produtos" ? "on" : ""} onClick={() => setVisao("produtos")}>Vendas por produto</button>
            <button role="tab" aria-selected={visao === "precos"} className={visao === "precos" ? "on" : ""} onClick={() => setVisao("precos")}>Produtos e preços</button>
          </div>
          {visao !== "precos" && <><select value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)} aria-label="Situação">
            <option value="autorizada">Autorizadas</option>
            <option value="rascunho">Rascunhos (não enviados)</option>
            <option value="">Todas</option>
          </select>
          <select value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mês">
            <option value="">Todo o período</option>
            {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
          </select></>}
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={visao === "precos" ? "Produto, NCM ou código" : "Cliente, número, chave ou produto"} aria-label="Buscar nota" />
        </div>
      </div>
      {visao !== "precos" && <div className="ft-chips nf-empresas" role="tablist" aria-label="Cliente">
        <button role="tab" aria-selected={!cliente} className={!cliente ? "on" : ""} onClick={() => setCliente("")}>Todos os clientes</button>
        {clientes.map(([k, c]) => (
          <button key={k} role="tab" aria-selected={cliente === k} className={cliente === k ? "on" : ""} onClick={() => setCliente(k)} title={c.razao ?? undefined}>
            {c.nome}<span>{c.n}</span>
          </button>
        ))}
      </div>}

      {visao === "precos" ? <Precos arquivo={arquivo} cadastro={cadastro} notas={notas} itensDa={itensDa} busca={t} />
        : visao === "produtos" ? <Produtos notas={filtradas} itensDa={itensDa} busca={t} /> : (
        <ListaNotas notas={filtradas} itensDa={itensDa} aberta={aberta} setAberta={setAberta} pagina={pagina} setPagina={setPagina} />
      )}

      {ultimaLeitura && (
        <p className="muted nfx-rodape">
          Lido do Emissor NF-e do Sebrae em {new Date(ultimaLeitura).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", dateStyle: "short", timeStyle: "short" })}.
          Para atualizar, entre no emissor no Chrome e peça ao Claude para ler de novo.
        </p>
      )}
      {!arquivo && visao !== "precos" && notas.some(doArquivo) && <BotaoArquivo onClick={() => trocarArquivo(true)} nota="Os números acima não incluem o que está no arquivo." />}
    </>
  );
}

function ListaNotas({ notas, itensDa, aberta, setAberta, pagina, setPagina }: {
  notas: Nota[]; itensDa: Map<number, Item[]>; aberta: number | null; setAberta: (v: number | null) => void;
  pagina: number; setPagina: (f: (p: number) => number) => void;
}) {
  if (!notas.length) return <p className="muted vazio">Nenhuma nota com esses filtros.</p>;
  const paginas = Math.max(1, Math.ceil(notas.length / POR_PAGINA));
  const daPagina = notas.slice(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA);
  const grupos: { mes: string; notas: Nota[] }[] = [];
  for (const n of daPagina) {
    const m = (n.emitida_em ?? "").slice(0, 7);
    let g = grupos.find((x) => x.mes === m);
    if (!g) grupos.push((g = { mes: m, notas: [] }));
    g.notas.push(n);
  }
  return (
    <>
      {grupos.map((g) => {
        const doMes = notas.filter((n) => (n.emitida_em ?? "").startsWith(g.mes));
        return (
          <section key={g.mes} className="nf-mes">
            <header className="nf-mes-cabeca">
              <h2>{g.mes ? nomeMes(g.mes) : "Sem data"}</h2>
              <span className="muted">{doMes.length} {doMes.length === 1 ? "nota" : "notas"} · {brl(doMes.reduce((s, n) => s + Number(n.total ?? 0), 0))}</span>
            </header>
            <ul className="nf-cards">
              {g.notas.map((n) => {
                const esta = aberta === n.id;
                const its = itensDa.get(n.id) ?? [];
                return (
                  <li key={n.id} className={esta ? "nf-card aberto" : "nf-card"}>
                    <button className="nf-card-linha" onClick={() => setAberta(esta ? null : n.id)} aria-expanded={esta}>
                      <span className={`nf-card-marca ${n.situacao === "autorizada" ? "completa" : n.situacao === "cancelada" ? "cancelada" : "resumo"}`} aria-hidden="true" />
                      <span className="nf-card-forn"><strong>{casa(n)}</strong><small>{n.cliente_nome}{n.cliente_cidade ? ` · ${n.cliente_cidade}/${n.cliente_uf ?? ""}` : ""} · {its.length} {its.length === 1 ? "item" : "itens"}</small></span>
                      <span className="nf-card-num"><b>{n.numero ? `Nº ${n.numero}` : "Sem número"}</b><small>série {n.serie ?? "—"}</small></span>
                      <span className="nf-card-data"><b>{dia(n.emitida_em)}</b><small>emissão</small></span>
                      <span className="nf-card-valor">{brl(n.total)}</span>
                      <span className="nf-card-selo">
                        {n.situacao === "autorizada" ? <span className="estado tv-ok">autorizada</span>
                          : n.situacao === "cancelada" ? <span className="estado tv-falha">cancelada</span>
                            : <span className="estado tv-revisar">rascunho</span>}
                      </span>
                      <span className="ip-seta" aria-hidden="true" />
                    </button>
                    {esta && <NotaAberta n={n} itens={its} onFechar={() => setAberta(null)} />}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <nav className="nf-paginas" aria-label="Páginas">
        <button className="ghost small" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)}>← Anterior</button>
        <span className="muted">Página {pagina + 1} de {paginas} · {notas.length.toLocaleString("pt-BR")} notas</span>
        <button className="ghost small" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)}>Próxima →</button>
      </nav>
    </>
  );
}

function NotaAberta({ n, itens, onFechar }: { n: Nota; itens: Item[]; onFechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onFechar]);
  return (
    <div className="nf-aberta" onClick={(e) => e.stopPropagation()}>
      <header className="nf-aberta-cabeca">
        <div className="ft-painel-titulo">
          <span className="es-sobre">NF-e {n.numero ? `nº ${n.numero}` : "sem número"} · série {n.serie ?? "—"} · {n.situacao}</span>
          <h2 className="nf-painel-nome">{casa(n)}</h2>
          <p className="muted nf-painel-sub">{n.cliente_nome} · CNPJ {doc(n.cliente_cnpj)}{n.cliente_cidade ? ` · ${n.cliente_cidade}/${n.cliente_uf ?? ""}` : ""}</p>
          <div className="ft-indicadores">
            <span><small>Emissão</small><b>{dia(n.emitida_em)}</b></span>
            <span><small>Saída</small><b>{dia(n.saida_em)}</b></span>
            <span><small>Valor da nota</small><b>{brl(n.total)}</b></span>
            <span><small>Emitente</small><b>{EMITENTES[n.emitente_cnpj] ?? doc(n.emitente_cnpj)}</b></span>
          </div>
        </div>
        <div className="ft-painel-acoes">
          <button className="ghost small" onClick={onFechar}>Fechar</button>
        </div>
      </header>
      <div className="nf-painel-corpo">
        {n.situacao === "rascunho" && <p className="es-aviso">Esta nota está salva como rascunho no emissor e nunca foi enviada à SEFAZ: não vale como nota fiscal.</p>}
        {n.chave && (
          <dl className="nf-dados">
            <div><dt>Protocolo de autorização</dt><dd>{n.protocolo ?? "—"}</dd></div>
            <div className="nf-dados-largo"><dt>Chave de acesso</dt><dd className="nf-chave">{chaveFmt(n.chave)}</dd></div>
          </dl>
        )}
        <section className="nf-bloco">
          <h3>Itens <span className="muted">· {itens.length}</span></h3>
          <div className="nf-tabela-wrap">
            <table className="nf-tabela">
              <thead><tr><th>#</th><th>Produto</th><th className="n">Qtd.</th><th className="n">Unitário</th><th className="n">Total</th><th>NCM · CFOP</th><th>CST ICMS · PIS · Cofins</th></tr></thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.seq}>
                    <td>{i.seq}</td>
                    <td><strong>{i.nome}</strong></td>
                    <td className="n">{qtd(i.quantidade)} {i.unidade}</td>
                    <td className="n">{brl(i.valor_unitario)}</td>
                    <td className="n">{brl(i.total)}</td>
                    <td>{i.ncm ?? "—"} · {i.cfop ?? "—"}</td>
                    <td>{[i.icms_cst, i.pis_cst, i.cofins_cst].map((c) => c ?? "—").join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4}>Total dos itens</td><td className="n">{brl(itens.reduce((s, i) => s + Number(i.total ?? 0), 0))}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

// Produtos: soma por produto e unidade (o mesmo produto em UN e KG fica em linhas separadas), com o que cada cliente levou
function Produtos({ notas, itensDa, busca }: { notas: Nota[]; itensDa: Map<number, Item[]>; busca: string }) {
  const [aberto, setAberto] = useState<string | null>(null);
  const linhas = useMemo(() => {
    const m = new Map<string, { nome: string; unidade: string; qtd: number; valor: number; notas: Set<number>; ultima: string; ncm: Set<string>; clientes: Map<string, { qtd: number; valor: number }> }>();
    for (const n of notas) {
      for (const i of itensDa.get(n.id) ?? []) {
        const nome = nomeProduto(i.nome);
        if (busca && !nome.toLowerCase().includes(busca) && !casa(n).toLowerCase().includes(busca) && !(n.cliente_nome ?? "").toLowerCase().includes(busca)) continue;
        const k = `${nome}|${i.unidade ?? ""}`;
        const l = m.get(k) ?? { nome, unidade: i.unidade ?? "", qtd: 0, valor: 0, notas: new Set<number>(), ultima: "", ncm: new Set<string>(), clientes: new Map() };
        l.qtd += Number(i.quantidade ?? 0);
        l.valor += Number(i.total ?? 0);
        l.notas.add(n.id);
        if ((n.emitida_em ?? "") > l.ultima) l.ultima = n.emitida_em ?? "";
        if (i.ncm) l.ncm.add(i.ncm);
        const c = l.clientes.get(casa(n)) ?? { qtd: 0, valor: 0 };
        c.qtd += Number(i.quantidade ?? 0);
        c.valor += Number(i.total ?? 0);
        l.clientes.set(casa(n), c);
        m.set(k, l);
      }
    }
    return [...m.entries()].sort((a, b) => b[1].valor - a[1].valor);
  }, [notas, itensDa, busca]);
  const total = linhas.reduce((s, [, l]) => s + l.valor, 0);
  if (!linhas.length) return <p className="muted vazio">Nenhum produto com esses filtros.</p>;
  return (
    <section className="nf-bloco">
      <h3>{linhas.length} produtos <span className="muted">· {brl(total)} em {notas.length} notas</span></h3>
      <div className="nf-tabela-wrap">
        <table className="nf-tabela nfx-produtos">
          <thead><tr><th>Produto</th><th className="n">Quantidade</th><th className="n">Valor</th><th className="n">Preço médio</th><th className="n">% do total</th><th className="n">Notas</th><th>Última venda</th><th>NCM</th></tr></thead>
          <tbody>
            {linhas.map(([k, l]) => (
              <FragmentoProduto key={k} l={l} total={total} aberto={aberto === k} alternar={() => setAberto(aberto === k ? null : k)} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FragmentoProduto({ l, total, aberto, alternar }: {
  l: { nome: string; unidade: string; qtd: number; valor: number; notas: Set<number>; ultima: string; ncm: Set<string>; clientes: Map<string, { qtd: number; valor: number }> };
  total: number; aberto: boolean; alternar: () => void;
}) {
  const clientes = [...l.clientes.entries()].sort((a, b) => b[1].valor - a[1].valor);
  return (
    <>
      <tr className={aberto ? "nfx-linha aberta" : "nfx-linha"} onClick={alternar} aria-expanded={aberto}>
        <td><strong>{l.nome}</strong><small>{clientes.length === 1 ? clientes[0][0] : `${clientes.length} clientes`}</small></td>
        <td className="n">{qtd(l.qtd)} {l.unidade}</td>
        <td className="n">{brl(l.valor)}</td>
        <td className="n">{brl(l.qtd ? l.valor / l.qtd : null)}</td>
        <td className="n">{total ? `${((l.valor / total) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—"}</td>
        <td className="n">{l.notas.size}</td>
        <td>{dia(l.ultima)}</td>
        <td>{[...l.ncm].join(", ") || "—"}</td>
      </tr>
      {aberto && clientes.map(([c, v]) => (
        <tr key={c} className="nfx-sub">
          <td>↳ {c}</td>
          <td className="n">{qtd(v.qtd)} {l.unidade}</td>
          <td className="n">{brl(v.valor)}</td>
          <td className="n">{brl(v.qtd ? v.valor / v.qtd : null)}</td>
          <td colSpan={4} />
        </tr>
      ))}
    </>
  );
}

// Produtos e preços: todo o cadastro do emissor (ativos e inativos) com o preço de cadastro e, das notas autorizadas,
// o último preço vendido (data e cliente), o menor e o maior, e se o último preço difere do cadastro.
function Precos({ arquivo, cadastro, notas, itensDa, busca }: { arquivo: boolean; cadastro: Produto[]; notas: Nota[]; itensDa: Map<number, Item[]>; busca: string }) {
  const [inativos, setInativos] = useState(false);
  const vendas = useMemo(() => {
    const m = new Map<string, { ultimo: number; quando: string; cliente: string; min: number; max: number; unidade: string; vezes: number; ncm: string | null }>();
    const aut = notas.filter((n) => n.situacao === "autorizada").sort((a, b) => (a.emitida_em ?? "").localeCompare(b.emitida_em ?? ""));
    for (const n of aut) {
      for (const i of itensDa.get(n.id) ?? []) {
        if (i.valor_unitario == null) continue;
        const k = nomeProduto(i.nome);
        const v = Number(i.valor_unitario);
        const l = m.get(k);
        const cliente = doArquivo(n) && !arquivo ? "arquivo" : casa(n); // o preço conta; o nome da casa encerrada não aparece
        if (!l) m.set(k, { ultimo: v, quando: n.emitida_em ?? "", cliente, min: v, max: v, unidade: i.unidade ?? "", vezes: 1, ncm: i.ncm });
        else { l.ultimo = v; l.quando = n.emitida_em ?? ""; l.cliente = cliente; l.min = Math.min(l.min, v); l.max = Math.max(l.max, v); l.unidade = i.unidade ?? l.unidade; l.vezes++; l.ncm = i.ncm ?? l.ncm; }
      }
    }
    return m;
  }, [notas, itensDa, arquivo]);
  const lista = cadastro.filter((p) => (inativos || p.ativo !== false) &&
    (!busca || [p.nome, p.ncm, p.codigo_barras, String(p.externo_id)].some((v) => v?.toLowerCase().includes(busca))));
  const inativosN = cadastro.filter((p) => p.ativo === false).length;
  const semVenda = lista.filter((p) => !vendas.has(nomeProduto(p.nome))).length;
  return (
    <section className="nf-bloco">
      <h3>{lista.length} produtos no cadastro do emissor <span className="muted">· {semVenda} sem venda em nota autorizada</span></h3>
      {inativosN > 0 && (
        <label className="nfx-check"><input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar os {inativosN} inativos</label>
      )}
      {!lista.length ? <p className="muted vazio">Nenhum produto com essa busca.</p> : (
        <div className="nf-tabela-wrap">
          <table className="nf-tabela nfx-produtos">
            <thead><tr><th>Produto</th><th className="n">Preço de cadastro</th><th className="n">Custo</th><th className="n">Último preço vendido</th><th>Quando · para quem</th><th className="n">Menor · maior</th><th>NCM</th></tr></thead>
            <tbody>
              {lista.map((p) => {
                const v = vendas.get(nomeProduto(p.nome));
                const difere = v && p.preco != null && Math.abs(v.ultimo - Number(p.preco)) >= 0.01;
                return (
                  <tr key={`${p.emitente_cnpj}|${p.externo_id}`}>
                    <td><strong>{nomeProduto(p.nome)}</strong><small>código {p.externo_id}{p.ativo === false ? " · inativo" : ""}</small></td>
                    <td className="n">{brl(p.preco)}</td>
                    <td className="n">{p.custo ? brl(p.custo) : "—"}</td>
                    <td className="n">{v ? <>{brl(v.ultimo)}{v.unidade ? <small>por {v.unidade}</small> : null}{difere && <small className="nfx-difere">diferente do cadastro</small>}</> : <span className="muted">sem venda</span>}</td>
                    <td>{v ? <>{dia(v.quando)}<small>{v.cliente} · {v.vezes} {v.vezes === 1 ? "venda" : "vendas"}</small></> : "—"}</td>
                    <td className="n">{v ? (v.min === v.max ? brl(v.min) : `${brl(v.min)} · ${brl(v.max)}`) : "—"}</td>
                    <td>{p.ncm ?? v?.ncm ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
