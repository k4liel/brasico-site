"use client";

// Índice de preços · Altas e baixas (últimos N meses × os mesmos meses do ano anterior, indice_altas_baixas) e os
// cruzamentos (indice_cruzamento): entre as casas, trocar de fornecedor, época do ano e produção → casas.
import { Fragment, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Ir } from "./IndiceCompras";
import { Barras, Carregando, Epoca, Erro, MESES_LONGOS, Variacao, baixarPlanilha, brl, dia, fornecedorNome, legivel, mesCurto, nomeCasa, num, pct, porUn, reais, type Filtros } from "./ui";

type Mov = { id: number; nome: string; categoria: string; unidade: string; antes: number; agora: number; var: number; gasto: number; compras: number; impacto: number; fornecedor: string | null };
type AB = { dias: number; comparados: number; inflacao: number | null; impacto: number | null; categorias: { categoria: string; inflacao: number; produtos: number; gasto: number }[];
  altas: Mov[]; baixas: Mov[]; impacto_maior: Mov[] };

export function AltasBaixas({ f, ir }: { f: Filtros; ir: Ir }) {
  const supabase = useMemo(() => createClient(), []);
  const [meses, setMeses] = useState(3);
  const [minimo, setMinimo] = useState(1000);
  const [d, setD] = useState<AB | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    setD(null); setErro("");
    supabase.rpc("indice_altas_baixas", { p_meses: meses, p_casa: f.casa || null, p_categoria: f.categoria || null, p_insumos: f.insumos, p_minimo: minimo }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setD(data as AB);
    });
    return () => { vivo = false; };
  }, [supabase, f.casa, f.categoria, f.insumos, meses, minimo]);

  const lista = (itens: Mov[], titulo: string, sub: string) => (
    <div className="ix-cartao">
      <h2>{titulo}</h2>
      <p className="ix-sub">{sub}</p>
      <div className="ix-lista">
        {itens.length === 0 && <p className="ix-mudo">Nenhum produto.</p>}
        {itens.map((m) => (
          <div key={m.id} className="ix-linha ix-clicavel" onClick={() => ir(`produto-${m.id}`)}>
            <div className="ix-linha-nome"><span>{legivel(m.nome)}</span>
              <small>{brl(m.antes)} → {brl(m.agora)}{porUn(m.unidade)} · gasto {reais(m.gasto)}{m.fornecedor ? ` · ${fornecedorNome(m.fornecedor)}` : ""}</small></div>
            <div className="ix-linha-valor"><Variacao v={m.var} /><small>{m.impacto > 0 ? "+" : ""}{reais(m.impacto)}</small></div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="ix-pilha">
      <div className="ix-cartao ix-cartao-faixa">
        <div>
          <h2>Altas e baixas de preço</h2>
          <p className="ix-sub">Mediana do preço por kg, litro ou unidade nos últimos {meses === 1 ? "30 dias" : `${meses} meses`} contra os mesmos meses de um ano antes · produtos com ao menos 2 compras nos dois períodos</p>
        </div>
        <div className="ix-filtros">
          <div className="ix-seg">{[1, 3, 6, 12].map((m) => <button key={m} className={meses === m ? "on" : ""} onClick={() => setMeses(m)}>{m === 1 ? "1 mês" : `${m} meses`}</button>)}</div>
          <select value={minimo} onChange={(e) => setMinimo(Number(e.target.value))} aria-label="Gasto mínimo">
            {[0, 500, 1000, 3000, 10000].map((v) => <option key={v} value={v}>{v === 0 ? "Qualquer gasto" : `Gasto acima de ${reais(v)}`}</option>)}
          </select>
          {d && <button className="ix-chip" onClick={() => baixarPlanilha("altas-e-baixas", ["Produto", "Categoria", "Unidade", "Antes", "Agora", "Variação %", "Gasto", "Quanto pagou a mais", "Fornecedor principal"],
            [...d.altas, ...d.baixas].map((m) => [m.nome, m.categoria, m.unidade, m.antes, m.agora, m.var, m.gasto, m.impacto, m.fornecedor]))}>Baixar planilha</button>}
        </div>
      </div>
      {erro && <Erro texto={erro} />}
      {!d ? <Carregando texto="Comparando os preços…" /> : (
        <>
          <div className="ix-kpis pequenos">
            <div className="ix-kpi"><span className="ix-eyebrow">Inflação da cesta</span><b>{pct(d.inflacao)}</b><small>média pesada pelo gasto</small></div>
            <div className="ix-kpi"><span className="ix-eyebrow">Quanto custou a mais</span><b>{reais(d.impacto)}</b><small>gasto do período × variação de cada produto</small></div>
            <div className="ix-kpi"><span className="ix-eyebrow">Produtos comparados</span><b>{num(d.comparados)}</b><small>{num(d.altas.length)} altas e {num(d.baixas.length)} baixas na lista</small></div>
          </div>
          <div className="ix-cartao">
            <h2>Por categoria</h2>
            <div className="ix-cats">
              {d.categorias.map((c) => (
                <div key={c.categoria} className="ix-cat"><span>{c.categoria}</span><Variacao v={c.inflacao} /><small>{c.produtos} produtos · {reais(c.gasto)}</small></div>
              ))}
            </div>
          </div>
          <div className="ix-tres">
            {lista(d.altas, "Mais subiram", "maior variação primeiro · embaixo, quanto pagou a mais no período")}
            {lista(d.baixas, "Mais caíram", "maior queda primeiro · embaixo, quanto economizou")}
            {lista(d.impacto_maior, "Mais pesaram no bolso", "a variação vezes o quanto se compra")}
          </div>
        </>
      )}
    </div>
  );
}

type Tipo = "casas" | "trocar" | "epoca" | "producao";
const TEXTOS: Record<Tipo, [string, string]> = {
  casas: ["Entre as casas", "O mesmo produto comprado por mais de uma casa nos últimos 6 meses: quanto cada uma paga (mediana por kg, litro ou unidade) e quanto saiu a mais em relação à casa que paga menos."],
  trocar: ["Trocar de fornecedor", "O mesmo produto comprado de mais de um fornecedor nos últimos 6 meses: quanto teria saído a menos comprando tudo do mais barato."],
  epoca: ["Época do ano", "Em que meses cada produto costuma ficar mais caro ou mais barato: o preço de cada mês comparado com a mediana daquele ano, na média dos últimos 4 anos. Ajuda a decidir quando estocar ou fechar preço."],
  producao: ["Produção → casas", "O que a produção do Cicchetti Pipa vendeu às outras casas pelas NF-e emitidas (Emissor do Sebrae). Venda que a casa já tem como nota recebida conta uma vez só."],
};

type XCasas = { extra: number | null; itens: { id: number; nome: string; unidade: string; menor: number; maior: number; dif: number; gasto: number; extra: number;
  casas: { casa: string; preco: number; compras: number; fornecedor: string | null }[] }[] };
type XForn = { economia: number | null; itens: { id: number; nome: string; unidade: string; gasto: number; economia: number;
  fornecedores: { raiz: string | null; nome: string | null; preco: number; compras: number; gasto: number; ultima: string }[] }[] };
type XEpoca = { itens: { id: number; nome: string; unidade: string; gasto: number; amplitude: number; pico: number; vale: number; meses: Record<string, number> }[] };
type XProd = { total: number | null; notas: number; desde: string | null; ultima: string | null; casas: { casa: string; gasto: number; notas: number; ultima: string }[];
  meses: { mes: string; gasto: number }[]; produtos: { id: number | null; nome: string; unidade: string; qtd: number; gasto: number; preco: number; primeiro: number; ultimo: number }[] };

export function Cruzamento({ tipo, f, ir }: { tipo: Tipo; f: Filtros; ir: Ir }) {
  const supabase = useMemo(() => createClient(), []);
  const [d, setD] = useState<unknown>(null);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState<number | null>(null);
  useEffect(() => {
    let vivo = true;
    setD(null); setErro(""); setAberto(null);
    supabase.rpc("indice_cruzamento", { p_tipo: tipo === "trocar" ? "fornecedor" : tipo, p_casa: f.casa || null, p_categoria: f.categoria || null, p_insumos: f.insumos })
      .then(({ data, error }) => { if (!vivo) return; if (error) setErro(error.message); else setD(data); });
    return () => { vivo = false; };
  }, [supabase, tipo, f.casa, f.categoria, f.insumos]);

  const [titulo, explica] = TEXTOS[tipo];
  return (
    <div className="ix-pilha">
      <div className="ix-cartao">
        <h2>{titulo}</h2>
        <p className="ix-sub">{explica}{f.casa && tipo !== "casas" ? ` · só ${nomeCasa(f.casa)}` : ""}{f.categoria ? ` · só ${f.categoria}` : ""}</p>
      </div>
      {erro && <Erro texto={erro} />}
      {!d ? <Carregando texto="Cruzando os dados…" /> : (
        tipo === "casas" ? <Casas d={d as XCasas} ir={ir} aberto={aberto} setAberto={setAberto} /> :
        tipo === "trocar" ? <Trocar d={d as XForn} ir={ir} aberto={aberto} setAberto={setAberto} /> :
        tipo === "epoca" ? <EpocaLista d={d as XEpoca} ir={ir} /> :
        <Producao d={d as XProd} ir={ir} />
      )}
    </div>
  );
}

function Casas({ d, ir, aberto, setAberto }: { d: XCasas; ir: Ir; aberto: number | null; setAberto: (n: number | null) => void }) {
  return (
    <div className="ix-cartao">
      <div className="ix-barra-acoes">
        <p className="ix-destaque" style={{ marginRight: "auto" }}>Comprando tudo ao preço da casa que paga menos, as casas teriam gasto <b>{reais(d.extra)}</b> a menos em 6 meses.</p>
        <button className="ix-chip" onClick={() => baixarPlanilha("mesmo-produto-entre-casas", ["Produto", "Unidade", "Casa", "Preço", "Compras", "Fornecedor"],
          d.itens.flatMap((i) => i.casas.map((c) => [i.nome, i.unidade, nomeCasa(c.casa), c.preco, c.compras, c.fornecedor])))}>Baixar planilha</button>
      </div>
      <div className="ix-tabela-rola">
        <table className="ix-tabela">
          <thead><tr><th>Produto</th><th className="r">Menor</th><th className="r">Maior</th><th className="r">Diferença</th><th className="r">Saiu a mais</th><th>Casas</th></tr></thead>
          <tbody>
            {d.itens.map((i) => (
              <Fragment key={i.id}>
                <tr className="ix-clicavel" onClick={() => setAberto(aberto === i.id ? null : i.id)}>
                  <td><b className="ix-nome">{legivel(i.nome)}</b><small>{reais(i.gasto)} no período · clique para ver cada casa</small></td>
                  <td className="r">{brl(i.menor)}<small>{porUn(i.unidade)}</small><small>{nomeCasa(i.casas[0]?.casa)}</small></td>
                  <td className="r">{brl(i.maior)}<small>{porUn(i.unidade)}</small><small>{nomeCasa(i.casas[i.casas.length - 1]?.casa)}</small></td>
                  <td className="r"><span className="ix-tag sobe">+{i.dif}%</span></td>
                  <td className="r">{reais(i.extra)}</td>
                  <td><div className="ix-pontos">{i.casas.map((c) => <span key={c.casa} title={`${nomeCasa(c.casa)}: ${brl(c.preco)}`} style={{ left: `${i.maior > i.menor ? (100 * (c.preco - i.menor)) / (i.maior - i.menor) : 0}%` }} />)}</div></td>
                </tr>
                {aberto === i.id && (
                  <tr className="ix-aberto"><td colSpan={6}>
                    <div className="ix-abre">
                      {i.casas.map((c) => <div key={c.casa}><b>{nomeCasa(c.casa)}</b><span>{brl(c.preco)}{porUn(i.unidade)}</span><small>{c.compras} compras · {fornecedorNome(c.fornecedor)}</small></div>)}
                      <button className="ix-chip" onClick={() => ir(`produto-${i.id}`)}>Abrir a ficha</button>
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Trocar({ d, ir, aberto, setAberto }: { d: XForn; ir: Ir; aberto: number | null; setAberto: (n: number | null) => void }) {
  return (
    <div className="ix-cartao">
      <div className="ix-barra-acoes">
        <p className="ix-destaque" style={{ marginRight: "auto" }}>Comprando cada produto do fornecedor mais barato, o grupo teria gasto <b>{reais(d.economia)}</b> a menos em 6 meses.</p>
        <button className="ix-chip" onClick={() => baixarPlanilha("trocar-de-fornecedor", ["Produto", "Unidade", "Fornecedor", "Preço", "Compras", "Gasto", "Última"],
          d.itens.flatMap((i) => i.fornecedores.map((x) => [i.nome, i.unidade, fornecedorNome(x.nome), x.preco, x.compras, x.gasto, x.ultima])))}>Baixar planilha</button>
      </div>
      <div className="ix-tabela-rola">
        <table className="ix-tabela">
          <thead><tr><th>Produto</th><th>Mais barato</th><th>Quem mais vende</th><th className="r">Economia</th></tr></thead>
          <tbody>
            {d.itens.map((i) => {
              const barato = i.fornecedores[0];
              const principal = [...i.fornecedores].sort((a, b) => b.gasto - a.gasto)[0];
              return (
                <Fragment key={i.id}>
                  <tr className="ix-clicavel" onClick={() => setAberto(aberto === i.id ? null : i.id)}>
                    <td><b className="ix-nome">{legivel(i.nome)}</b><small>{reais(i.gasto)} · {i.fornecedores.length} fornecedores · clique para ver todos</small></td>
                    <td><span className="ix-tag desce">{brl(barato.preco)}{porUn(i.unidade)}</span><small>{fornecedorNome(barato.nome)}</small></td>
                    <td>{brl(principal.preco)}{porUn(i.unidade)}<small>{fornecedorNome(principal.nome)} · {reais(principal.gasto)}</small></td>
                    <td className="r"><b>{reais(i.economia)}</b></td>
                  </tr>
                  {aberto === i.id && (
                    <tr className="ix-aberto"><td colSpan={4}>
                      <div className="ix-abre">
                        {i.fornecedores.map((x, k) => (
                          <div key={k} className={x.raiz ? "ix-clicavel" : ""} onClick={x.raiz ? () => ir(`fornecedor-${x.raiz}`) : undefined}>
                            <b>{fornecedorNome(x.nome)}</b><span>{brl(x.preco)}{porUn(i.unidade)}</span><small>{x.compras} compras · {reais(x.gasto)} · última {dia(x.ultima)}</small>
                          </div>
                        ))}
                        <button className="ix-chip" onClick={() => ir(`produto-${i.id}`)}>Abrir a ficha</button>
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EpocaLista({ d, ir }: { d: XEpoca; ir: Ir }) {
  return (
    <div className="ix-cartao">
      <div className="ix-legenda-ep"><span className="ix-ep b2" />mais barato que a mediana do ano<span className="ix-ep n" />perto da mediana<span className="ix-ep a3" />mais caro</div>
      <div className="ix-epocas">
        {d.itens.length === 0 && <p className="ix-mudo">Poucos dados para ver a época de cada produto.</p>}
        {d.itens.map((i) => (
          <div key={i.id} className="ix-epoca-linha ix-clicavel" onClick={() => ir(`produto-${i.id}`)}>
            <div className="ix-epoca-nome"><b>{legivel(i.nome)}</b>
              <small>mais caro em {MESES_LONGOS[i.pico - 1]}, mais barato em {MESES_LONGOS[i.vale - 1]} · {reais(i.gasto)} em 12 meses</small></div>
            <Epoca meses={i.meses} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Producao({ d, ir }: { d: XProd; ir: Ir }) {
  if (!d.total) return <div className="ix-cartao"><p className="ix-mudo">Nenhuma venda da produção às casas.</p></div>;
  return (
    <div className="ix-pilha">
      <div className="ix-kpis pequenos">
        <div className="ix-kpi"><span className="ix-eyebrow">Vendido às casas</span><b>{reais(d.total)}</b><small>{num(d.notas)} notas · {dia(d.desde)} a {dia(d.ultima)}</small></div>
        {d.casas.map((c) => <div key={c.casa} className="ix-kpi"><span className="ix-eyebrow">{nomeCasa(c.casa)}</span><b>{reais(c.gasto)}</b><small>{c.notas} notas · última {dia(c.ultima)}</small></div>)}
      </div>
      <div className="ix-cartao"><h2>Mês a mês</h2><Barras dados={d.meses.map((m) => ({ x: mesCurto(m.mes), y: m.gasto }))} rotulo={(v) => reais(v).replace("R$ ", "")} altura={190} /></div>
      <div className="ix-cartao">
        <h2>Produtos</h2>
        <p className="ix-sub">preço por unidade da nota · primeiro e último preço cobrado</p>
        <div className="ix-tabela-rola">
          <table className="ix-tabela">
            <thead><tr><th>Produto</th><th className="r">Quantidade</th><th className="r">Total</th><th className="r">Preço médio</th><th className="r">Primeiro</th><th className="r">Último</th><th className="r">Variação</th></tr></thead>
            <tbody>
              {d.produtos.map((p, k) => (
                <tr key={k} className={p.id ? "ix-clicavel" : ""} onClick={p.id ? () => ir(`produto-${p.id}`) : undefined}>
                  <td><b className="ix-nome">{legivel(p.nome)}</b></td>
                  <td className="r">{num(p.qtd, 1)} {p.unidade.toLowerCase()}</td>
                  <td className="r">{reais(p.gasto)}</td>
                  <td className="r">{brl(p.preco)}</td>
                  <td className="r ix-mudo">{brl(p.primeiro)}</td>
                  <td className="r">{brl(p.ultimo)}</td>
                  <td className="r"><Variacao v={p.primeiro ? Math.round((1000 * (p.ultimo - p.primeiro)) / p.primeiro) / 10 : null} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
