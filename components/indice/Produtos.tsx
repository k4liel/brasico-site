"use client";

// Índice de preços · Produtos: lista com busca, ficha do produto (preço mês a mês, fornecedores, casas, época do ano,
// nomes que vieram nas notas, compras recentes) e a conferência de produtos parecidos (juntar ou deixar separados).
// Juntar/separar/renomear: indice_produto_juntar, indice_produto_separar, indice_produto_renomear (histórico em
// indice_produtos_historico), só para sócios e o setor de compras (indice_posso_editar).
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Ir } from "./IndiceCompras";
import {
  Carregando, Epoca, Erro, Faisca, LinhaPreco, MESES_LONGOS, Variacao, baixarPlanilha, brl, dia, fornecedorNome, legivel, nomeCasa, num, porUn, reais,
} from "./ui";

type ItemLista = {
  id: number; nome: string; categoria: string; grupo: string; unidade: string; gasto: number; compras: number; fornecedores: number; ultima: string;
  agora: number | null; ano: number | null; ultimo: number | null; var: number | null;
  barato: { raiz: string | null; nome: string | null; preco: number } | null; economia: number | null; faisca: number[] | null;
};
type Ficha = {
  id: number; nome: string; nome_manual: boolean; grupo: string; categoria: string; unidade: string; familia: string; insumo: boolean; ncm: string | null;
  compras: number; gasto: number; desde: string; ultima: string; qtd_12m: number | null; gasto_12m: number | null; agora: number | null; ano: number | null;
  ultimo: { preco: number; data: string; fornecedor: string; casa: string } | null;
  meses: { mes: string; preco: number; menor: number; maior: number; qtd: number; gasto: number }[];
  fornecedores: { raiz: string | null; nome: string | null; compras: number; preco: number; ultimo: number; ultima: string; gasto: number; qtd: number; economia: number }[];
  casas: { casa: string; compras: number; preco: number; qtd: number; gasto: number; ultima: string }[];
  epoca: { mes: number; indice: number; anos: number }[];
  nomes: { descricao: string; origem: string; exemplo: string | null; compras: number; ultima: string | null; fornecedor: string | null }[];
  recentes: { data: string; descricao: string; fornecedor: string; raiz: string | null; casa: string; quantidade: number; unidade: string; preco: number;
    preco_base: number | null; gasto: number; fonte: string; ref: string; fora: boolean }[];
  parecidos: { id: number; nome: string; unidade: string; gasto: number; preco: number | null }[];
};
type Par = { a: { id: number; nome: string; gasto: number; compras: number; preco: number | null }; b: { id: number; nome: string; gasto: number; compras: number; preco: number | null }; unidade: string; semelhanca: number };

const ORDENS: [string, string][] = [["gasto", "Mais gasto"], ["alta", "Mais subiram"], ["baixa", "Mais caíram"], ["recente", "Comprados por último"], ["nome", "Nome"]];
const FONTES: Record<string, string> = { sefaz: "SEFAZ", uvt: "UVT", atf: "ATF-PB", avulsa: "Avulsa", cicchetti: "Cicchetti Mgmt", emitida: "Produção" };

export function Produtos({ args, ir, busca, setBusca }: { args: Record<string, unknown>; ir: Ir; busca: string; setBusca: (s: string) => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [ordem, setOrdem] = useState("gasto");
  const [limite, setLimite] = useState(100);
  const [d, setD] = useState<{ total: number; itens: ItemLista[] } | null>(null);
  const [erro, setErro] = useState("");
  const [q, setQ] = useState(busca);

  useEffect(() => { const t = setTimeout(() => setQ(busca), 300); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    let vivo = true;
    setErro("");
    supabase.rpc("indice_produtos", { ...args, p_busca: q || null, p_ordem: ordem, p_limite: limite }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setD(data as { total: number; itens: ItemLista[] });
    });
    return () => { vivo = false; };
  }, [supabase, args, q, ordem, limite]);

  const planilha = () => d && baixarPlanilha("produtos-comprados", ["Produto", "Categoria", "Grupo", "Unidade", "Gasto", "Compras", "Fornecedores", "Preço 3 meses", "Preço há 1 ano", "Variação %", "Mais barato", "Preço mais barato", "Economia possível"],
    d.itens.map((i) => [i.nome, i.categoria, i.grupo, i.unidade, i.gasto, i.compras, i.fornecedores, i.agora, i.ano, i.var, i.barato ? fornecedorNome(i.barato.nome) : null, i.barato?.preco, i.economia]));

  return (
    <div className="ix-pilha">
      <div className="ix-cartao">
        <div className="ix-barra-acoes">
          <input className="ix-busca" type="search" placeholder="Procurar produto (nome como vem na nota, ex.: mussarela, limão, saco lixo)…" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
          <select value={ordem} onChange={(e) => setOrdem(e.target.value)} aria-label="Ordem">{ORDENS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <button className="ix-chip" onClick={planilha} disabled={!d}>Baixar planilha</button>
        </div>
        {erro && <Erro texto={erro} />}
        {!d ? <Carregando texto="Lendo os produtos…" /> : (
          <>
            <p className="ix-sub">{num(d.total)} produtos {q ? `com “${q}”` : "comprados no período"}{d.total > d.itens.length ? ` · mostrando ${d.itens.length}` : ""} · preço por kg, litro ou unidade · clique para abrir a ficha</p>
            <div className="ix-tabela-rola">
              <table className="ix-tabela">
                <thead><tr><th>Produto</th><th className="r">Gasto</th><th>Preço em 18 meses</th><th className="r">Agora</th><th className="r">Há 1 ano</th><th className="r">Variação</th><th>Mais barato (6 meses)</th><th className="r">Economia</th></tr></thead>
                <tbody>
                  {d.itens.map((i) => (
                    <tr key={i.id} className="ix-clicavel" onClick={() => ir(`produto-${i.id}`)}>
                      <td><b className="ix-nome">{legivel(i.nome)}</b><small>{i.grupo} · {num(i.compras)} compras · {i.fornecedores} forn.</small></td>
                      <td className="r">{reais(i.gasto)}</td>
                      <td><Faisca pontos={i.faisca} cor={i.var != null && i.var > 10 ? "var(--ix-sobe)" : i.var != null && i.var < -3 ? "var(--ix-desce)" : undefined} /></td>
                      <td className="r">{i.agora != null ? <>{brl(i.agora)}<small>{porUn(i.unidade)}</small></> : i.ultimo != null ? <span className="ix-mudo">{brl(i.ultimo)}{porUn(i.unidade)}</span> : "—"}</td>
                      <td className="r ix-mudo">{brl(i.ano)}</td>
                      <td className="r"><Variacao v={i.var} /></td>
                      <td>{i.barato ? <>{brl(i.barato.preco)}<small>{fornecedorNome(i.barato.nome)}</small></> : <span className="ix-mudo">um fornecedor só</span>}</td>
                      <td className="r">{i.economia ? reais(i.economia) : <span className="ix-mudo">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.total > d.itens.length && <button className="ix-mais" onClick={() => setLimite(limite + 200)}>Mostrar mais {Math.min(200, d.total - d.itens.length)}</button>}
          </>
        )}
      </div>
    </div>
  );
}

export function FichaProduto({ id, ir, podeEditar }: { id: number; ir: Ir; podeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [p, setP] = useState<Ficha | null>(null);
  const [erro, setErro] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState(false);
  const [novoNome, setNovoNome] = useState("");

  useEffect(() => {
    let vivo = true;
    setErro("");
    supabase.rpc("indice_produto", { p_id: id }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else if (!data) setErro("Produto não encontrado."); else { setP(data as Ficha); setNovoNome((data as Ficha).nome); }
    });
    return () => { vivo = false; };
  }, [supabase, id, recarga]);

  const agir = async (fn: string, a: Record<string, unknown>, ok: string, depois?: (r: unknown) => void) => {
    setAviso("Gravando…");
    const { data, error } = await supabase.rpc(fn, a);
    if (error) { setAviso(`Não deu: ${error.message}`); return; }
    setAviso(ok);
    if (depois) depois(data); else setRecarga((x) => x + 1);
  };

  if (erro) return <Erro texto={erro} />;
  if (!p || p.id !== id) return <Carregando texto="Abrindo a ficha…" />;

  const u = p.unidade;
  const maisBarato = [...p.fornecedores].filter((x) => x.preco != null).sort((a, b) => a.preco - b.preco)[0];
  const variacao = p.agora && p.ano ? (100 * (p.agora - p.ano)) / p.ano : null;
  const ep = p.epoca.filter((e) => e.anos >= 2);
  const pico = ep.length >= 9 ? [...ep].sort((a, b) => b.indice - a.indice)[0] : null;
  const vale = ep.length >= 9 ? [...ep].sort((a, b) => a.indice - b.indice)[0] : null;
  const economia = p.fornecedores.reduce((s, x) => s + (x.economia ?? 0), 0);

  return (
    <div className="ix-pilha">
      <div className="ix-ficha-topo">
        <button className="ix-voltar" onClick={() => ir("produtos")}>← Produtos</button>
        {aviso && <span className="ix-aviso">{aviso}</span>}
      </div>
      <div className="ix-ficha-cab">
        <div className="ix-ficha-nome">
          <div className="ix-eyebrow">{p.categoria} · {p.grupo}{p.ncm ? ` · NCM ${p.ncm}` : ""}{p.insumo ? " · ligado a um insumo das fichas" : ""}</div>
          {editando ? (
            <div className="ix-renomear">
              <input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} autoFocus />
              <button className="ix-botao" onClick={() => { setEditando(false); agir("indice_produto_renomear", { p_id: p.id, p_nome: novoNome }, "Nome trocado."); }}>Salvar</button>
              <button className="ix-chip" onClick={() => setEditando(false)}>Cancelar</button>
            </div>
          ) : (
            <h1>{legivel(p.nome)} {podeEditar && <button className="ix-lapis" onClick={() => setEditando(true)} title="Trocar o nome do produto">✎</button>}</h1>
          )}
          <p className="ix-sub">{num(p.compras)} compras desde {dia(p.desde)} · {reais(p.gasto)} no total · {reais(p.gasto_12m)} nos últimos 12 meses{p.qtd_12m ? ` (${num(p.qtd_12m)} ${u})` : ""}</p>
        </div>
        <div className="ix-ficha-nums">
          <div><span className="ix-eyebrow">Último preço</span><b>{p.ultimo ? brl(p.ultimo.preco) : "—"}<small>{porUn(u)}</small></b>
            {p.ultimo && <small>{dia(p.ultimo.data)} · {nomeCasa(p.ultimo.casa)}</small>}</div>
          <div><span className="ix-eyebrow">Mediana 3 meses</span><b>{brl(p.agora)}<small>{porUn(u)}</small></b></div>
          <div><span className="ix-eyebrow">Há um ano</span><b>{brl(p.ano)}<small>{porUn(u)}</small></b></div>
          <div><span className="ix-eyebrow">Variação</span><b><Variacao v={variacao == null ? null : Math.round(variacao * 10) / 10} /></b></div>
          <div><span className="ix-eyebrow">Mais barato (12 meses)</span><b>{maisBarato ? brl(maisBarato.preco) : "—"}<small>{porUn(u)}</small></b>
            {maisBarato && <small>{fornecedorNome(maisBarato.nome)}</small>}</div>
        </div>
      </div>

      <div className="ix-duas larga">
        <div className="ix-cartao">
          <h2>Preço mês a mês</h2>
          <p className="ix-sub">mediana por {u} · últimos 36 meses · compras com preço fora da curva ficam de fora</p>
          <LinhaPreco meses={p.meses} unidade={u} />
          {pico && pico.indice >= 115 && (
            <div className="ix-dica">
              Nos {Math.max(...ep.map((e) => e.anos))} anos com compras, {legivel(p.nome).toLowerCase()} costuma ficar mais caro em <b>{MESES_LONGOS[pico.mes - 1]}</b> ({pico.indice - 100}% acima da mediana do ano)
              {vale && vale.indice < 100 && <> e mais barato em <b>{MESES_LONGOS[vale.mes - 1]}</b> ({100 - vale.indice}% abaixo)</>}.
            </div>
          )}
          {ep.length >= 6 && <><h3 className="ix-h3">Época do ano</h3><Epoca meses={p.epoca} /></>}
        </div>
        <div className="ix-pilha">
          <div className="ix-cartao">
            <h2>Por fornecedor</h2>
            <p className="ix-sub">12 meses · mediana por {u}{economia > 0 ? ` · comprando sempre do mais barato, ${reais(economia)} a menos` : ""}</p>
            <div className="ix-lista">
              {p.fornecedores.length === 0 && <p className="ix-mudo">Sem compras nos últimos 12 meses.</p>}
              {[...p.fornecedores].sort((a, b) => a.preco - b.preco).map((x, k) => (
                <div key={`${x.raiz}-${k}`} className={`ix-linha${x.raiz ? " ix-clicavel" : ""}`} onClick={x.raiz ? () => ir(`fornecedor-${x.raiz}`) : undefined}>
                  <div className="ix-linha-nome"><span>{fornecedorNome(x.nome)}</span><small>{x.compras} compras · última {dia(x.ultima)} a {brl(x.ultimo)}</small></div>
                  <div className="ix-linha-valor"><span className={`ix-tag ${k === 0 && p.fornecedores.length > 1 ? "desce" : ""}`}>{brl(x.preco)}{porUn(u)}</span><small>{reais(x.gasto)}</small></div>
                </div>
              ))}
            </div>
          </div>
          <div className="ix-cartao">
            <h2>Por casa</h2>
            <p className="ix-sub">12 meses · mediana por {u}</p>
            <div className="ix-lista">
              {p.casas.length === 0 && <p className="ix-mudo">Sem compras nos últimos 12 meses.</p>}
              {p.casas.map((c) => (
                <div key={c.casa} className="ix-linha">
                  <div className="ix-linha-nome"><span>{nomeCasa(c.casa)}</span><small>{num(c.qtd, 1)} {u} · {c.compras} compras · última {dia(c.ultima)}</small></div>
                  <div className="ix-linha-valor"><span className="ix-tag">{brl(c.preco)}{porUn(u)}</span><small>{reais(c.gasto)}</small></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="ix-cartao">
        <h2>Compras recentes</h2>
        <div className="ix-tabela-rola">
          <table className="ix-tabela">
            <thead><tr><th>Data</th><th>Como veio na nota</th><th>Fornecedor</th><th>Casa</th><th className="r">Qtd.</th><th className="r">Preço na nota</th><th className="r">Por {u}</th><th className="r">Total</th><th>Fonte</th></tr></thead>
            <tbody>
              {p.recentes.map((c, k) => (
                <tr key={k}>
                  <td>{dia(c.data)}</td>
                  <td>{c.descricao}</td>
                  <td>{c.raiz ? <a href={`#fornecedor-${c.raiz}`} onClick={(e) => { e.preventDefault(); ir(`fornecedor-${c.raiz}`); }}>{fornecedorNome(c.fornecedor)}</a> : fornecedorNome(c.fornecedor)}</td>
                  <td>{nomeCasa(c.casa)}</td>
                  <td className="r">{num(c.quantidade, 3)} {c.unidade.toLowerCase()}</td>
                  <td className="r">{brl(c.preco)}</td>
                  <td className="r">{c.fora ? <span className="ix-tag" title="Preço muito longe do normal deste produto (talvez lançado pelo total): não entra nas comparações">fora da curva</span> : brl(c.preco_base)}</td>
                  <td className="r">{brl(c.gasto)}</td>
                  <td>{c.fonte === "sefaz" ? <a href={`/api/notas/danfe/${c.ref}`} target="_blank" rel="noreferrer">{FONTES[c.fonte]} · PDF</a> : FONTES[c.fonte] ?? c.fonte}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ix-duas">
        <div className="ix-cartao">
          <h2>Nomes que viraram este produto</h2>
          <p className="ix-sub">cada nota escreve de um jeito{podeEditar ? " · separe o que não é a mesma coisa" : ""}</p>
          <div className="ix-lista">
            {p.nomes.map((n) => (
              <div key={n.descricao} className="ix-linha">
                <div className="ix-linha-nome"><span>{n.exemplo ?? n.descricao}</span>
                  <small>{n.compras} compras{n.ultima ? ` · última ${dia(n.ultima)}` : ""}{n.fornecedor ? ` · ${fornecedorNome(n.fornecedor)}` : ""}{n.origem !== "auto" ? ` · ${n.origem === "manual" ? "ajustado à mão" : "pelo insumo"}` : ""}</small></div>
                {podeEditar && p.nomes.length > 1 && (
                  <div className="ix-linha-valor"><button className="ix-chip" onClick={() => agir("indice_produto_separar", { p_descricao_norm: n.descricao, p_para: null }, "Separado: virou um produto próprio.")}>Separar</button></div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="ix-cartao">
          <h2>Parecidos</h2>
          <p className="ix-sub">mesmo tipo de produto ({p.familia?.split("|")[0]?.toLowerCase()}), outros nomes ou marcas · 2 anos{podeEditar ? " · se for a mesma coisa, junte aqui" : ""}</p>
          <div className="ix-lista">
            {p.parecidos.length === 0 && <p className="ix-mudo">Nenhum parecido.</p>}
            {p.parecidos.map((o) => (
              <div key={o.id} className="ix-linha">
                <div className="ix-linha-nome ix-clicavel" onClick={() => ir(`produto-${o.id}`)}><span>{legivel(o.nome)}</span><small>{reais(o.gasto)}{o.preco != null ? ` · ${brl(o.preco)}${porUn(o.unidade)}` : ""}</small></div>
                {podeEditar && o.unidade === u && (
                  <div className="ix-linha-valor"><button className="ix-chip" onClick={() => agir("indice_produto_juntar", { p_de: o.id, p_para: p.id }, "Juntado neste produto.")}>Juntar aqui</button></div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Juntar({ ir, podeEditar }: { ir: Ir; podeEditar: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [busca, setBusca] = useState("");
  const [q, setQ] = useState("");
  const [pares, setPares] = useState<Par[] | null>(null);
  const [erro, setErro] = useState("");
  const [feitos, setFeitos] = useState<Record<string, string>>({});

  useEffect(() => { const t = setTimeout(() => setQ(busca), 400); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    let vivo = true;
    setPares(null); setErro("");
    supabase.rpc("indice_juntar_sugestoes", { p_busca: q || null, p_limite: 80 }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setPares(((data as { itens: Par[] }).itens) ?? []);
    });
    return () => { vivo = false; };
  }, [supabase, q]);

  const agir = async (par: Par, fn: string, a: Record<string, unknown>, ok: string) => {
    const chave = `${par.a.id}-${par.b.id}`;
    setFeitos((x) => ({ ...x, [chave]: "Gravando…" }));
    const { error } = await supabase.rpc(fn, a);
    setFeitos((x) => ({ ...x, [chave]: error ? `Não deu: ${error.message}` : ok }));
  };

  return (
    <div className="ix-pilha">
      <div className="ix-cartao">
        <h2>Juntar produtos</h2>
        <p className="ix-sub">Cada nota escreve o nome de um jeito. O sistema já junta sozinho o que tem as mesmas palavras e o mesmo NCM; aqui ficam os pares parecidos para alguém conferir.
          {podeEditar ? " Juntar soma o histórico dos dois; “São diferentes” tira o par da lista." : " Só sócios e o setor de compras podem juntar."}</p>
        <div className="ix-barra-acoes"><input className="ix-busca" type="search" placeholder="Filtrar por nome…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        {erro && <Erro texto={erro} />}
        {!pares ? <Carregando texto="Procurando parecidos…" /> : pares.length === 0 ? <p className="ix-mudo">Nenhum par para conferir.</p> : (
          <div className="ix-pares">
            {pares.map((par) => {
              const chave = `${par.a.id}-${par.b.id}`;
              const maior = par.a.gasto >= par.b.gasto ? par.a : par.b;
              const menor = maior === par.a ? par.b : par.a;
              return (
                <div key={chave} className={`ix-par${feitos[chave] && feitos[chave] !== "Gravando…" ? " feito" : ""}`}>
                  {[par.a, par.b].map((x) => (
                    <div key={x.id} className="ix-par-lado ix-clicavel" onClick={() => ir(`produto-${x.id}`)}>
                      <b>{legivel(x.nome)}</b>
                      <small>{x.compras} compras · {reais(x.gasto)}{x.preco != null ? ` · ${brl(x.preco)}${porUn(par.unidade)}` : ""}</small>
                    </div>
                  ))}
                  <div className="ix-par-acoes">
                    <span className="ix-mudo">{par.semelhanca}% parecidos</span>
                    {feitos[chave] ? <span className="ix-aviso">{feitos[chave]}</span> : podeEditar && <>
                      <button className="ix-botao" onClick={() => agir(par, "indice_produto_juntar", { p_de: menor.id, p_para: maior.id }, "Juntados.")}>Juntar</button>
                      <button className="ix-chip" onClick={() => agir(par, "indice_produtos_diferentes", { p_a: par.a.id, p_b: par.b.id }, "Ficam separados.")}>São diferentes</button>
                    </>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
