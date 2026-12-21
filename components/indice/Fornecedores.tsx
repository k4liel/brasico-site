"use client";

// Índice de preços · Fornecedores: lista (gasto, produtos, casas, comparação com o período anterior) e a ficha de cada
// fornecedor (raiz do CNPJ): gasto mês a mês, casas, categorias, contato do cadastro de compras e cada produto com o
// preço, a variação em um ano e o melhor preço de outro fornecedor. Funções indice_fornecedores e indice_fornecedor.
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Ir } from "./IndiceCompras";
import { Barras, Carregando, Erro, ListaBarra, Variacao, baixarPlanilha, brl, dia, fornecedorNome, legivel, mesCurto, nomeCasa, num, porUn, reais } from "./ui";

type ItemF = { raiz: string; nome: string | null; gasto: number; gasto_ant: number | null; compras: number; produtos: number; notas: number; ultima: string;
  primeira: string; categoria: string; casas: string[]; pct: number };
type FichaF = {
  raiz: string; nome: string | null; cnpjs: string[]; nomes: string[];
  cadastro: { categoria: string | null; contato: string | null; whatsapp: string | null; como_pedir: string | null; entrega: string | null; pagamento: string | null; cidade: string | null } | null;
  gasto: number; compras: number; notas: number; desde: string; ultima: string; gasto_12m: number | null; gasto_12m_ant: number | null;
  meses: { mes: string; gasto: number; notas: number }[];
  casas: { casa: string; gasto: number; ultima: string }[];
  categorias: { categoria: string; gasto: number }[];
  produtos: { id: number; nome: string; unidade: string; compras: number; gasto: number; ultima: string; preco: number | null; var: number | null; melhor: number | null }[];
};

const cnpj = (c: string) => c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : c;

export function Fornecedores({ args, ir }: { args: Record<string, unknown>; ir: Ir }) {
  const supabase = useMemo(() => createClient(), []);
  const [busca, setBusca] = useState("");
  const [q, setQ] = useState("");
  const [d, setD] = useState<{ total: number; itens: ItemF[] } | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(busca), 300); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    let vivo = true;
    setErro("");
    supabase.rpc("indice_fornecedores", { ...args, p_busca: q || null, p_limite: 400 }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setD(data as { total: number; itens: ItemF[] });
    });
    return () => { vivo = false; };
  }, [supabase, args, q]);

  const planilha = () => d && baixarPlanilha("fornecedores", ["Fornecedor", "Raiz do CNPJ", "Gasto", "Período anterior", "% do gasto", "Compras", "Notas", "Produtos", "Categoria principal", "Casas", "Primeira", "Última"],
    d.itens.map((i) => [fornecedorNome(i.nome), i.raiz, i.gasto, i.gasto_ant, i.pct, i.compras, i.notas, i.produtos, i.categoria, i.casas.map(nomeCasa).join(", "), i.primeira, i.ultima]));

  return (
    <div className="ix-cartao">
      <div className="ix-barra-acoes">
        <input className="ix-busca" type="search" placeholder="Procurar fornecedor pelo nome ou CNPJ…" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus />
        <button className="ix-chip" onClick={planilha} disabled={!d}>Baixar planilha</button>
      </div>
      {erro && <Erro texto={erro} />}
      {!d ? <Carregando texto="Lendo os fornecedores…" /> : (
        <>
          <p className="ix-sub">{num(d.total)} fornecedores no período · cada empresa uma vez (todas as filiais juntas) · clique para abrir</p>
          <div className="ix-tabela-rola">
            <table className="ix-tabela">
              <thead><tr><th>Fornecedor</th><th className="r">Gasto</th><th className="r">% do total</th><th className="r">× período anterior</th><th className="r">Produtos</th><th className="r">Notas</th><th>Casas</th><th className="r">Última</th></tr></thead>
              <tbody>
                {d.itens.map((i) => {
                  const v = i.gasto_ant ? Math.round((100 * (i.gasto - i.gasto_ant)) / i.gasto_ant) : null;
                  return (
                    <tr key={i.raiz} className="ix-clicavel" onClick={() => ir(`fornecedor-${i.raiz}`)}>
                      <td><b className="ix-nome">{fornecedorNome(i.nome)}</b><small>{i.categoria} · desde {dia(i.primeira)}</small></td>
                      <td className="r">{reais(i.gasto)}</td>
                      <td className="r"><div className="ix-pct"><i style={{ width: `${Math.min(100, i.pct * 4)}%` }} />{num(i.pct, 1)}%</div></td>
                      <td className="r">{i.gasto_ant ? <Variacao v={v} /> : <span className="ix-tag">novo</span>}</td>
                      <td className="r">{num(i.produtos)}</td>
                      <td className="r">{num(i.notas)}</td>
                      <td><small className="ix-casas">{i.casas.map(nomeCasa).join(" · ")}</small></td>
                      <td className="r">{dia(i.ultima)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function FichaFornecedor({ raiz, casa, ir }: { raiz: string; casa: string; ir: Ir }) {
  const supabase = useMemo(() => createClient(), []);
  const [f, setF] = useState<FichaF | null>(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  useEffect(() => {
    let vivo = true;
    setErro(""); setF(null);
    supabase.rpc("indice_fornecedor", { p_raiz: raiz, p_casa: casa || null }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setF(data as FichaF);
    });
    return () => { vivo = false; };
  }, [supabase, raiz, casa]);

  if (erro) return <Erro texto={erro} />;
  if (!f) return <Carregando texto="Abrindo o fornecedor…" />;
  const v12 = f.gasto_12m && f.gasto_12m_ant ? Math.round((100 * (f.gasto_12m - f.gasto_12m_ant)) / f.gasto_12m_ant) : null;
  const caros = f.produtos.filter((p) => p.preco != null && p.melhor != null && p.melhor < p.preco * 0.97);
  const prods = f.produtos.filter((p) => !busca || p.nome.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").includes(busca.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")));
  const zap = f.cadastro?.whatsapp?.replace(/\D/g, "");

  return (
    <div className="ix-pilha">
      <div className="ix-ficha-topo"><button className="ix-voltar" onClick={() => ir("fornecedores")}>← Fornecedores</button></div>
      <div className="ix-ficha-cab">
        <div className="ix-ficha-nome">
          <div className="ix-eyebrow">Fornecedor · {f.cnpjs.length > 1 ? `${f.cnpjs.length} CNPJs` : f.cnpjs[0] ? cnpj(f.cnpjs[0]) : `raiz ${raiz}`}{f.cadastro?.cidade ? ` · ${f.cadastro.cidade}` : ""}{casa ? ` · só ${casa}` : ""}</div>
          <h1>{fornecedorNome(f.nome)}</h1>
          <p className="ix-sub">{num(f.compras)} itens em {num(f.notas)} notas desde {dia(f.desde)} · última em {dia(f.ultima)}
            {f.nomes.length > 1 && <> · também aparece como {f.nomes.filter((n) => n.toUpperCase() !== (f.nome ?? "").toUpperCase()).slice(0, 2).map(legivel).join(", ")}</>}</p>
          {f.cadastro && (
            <p className="ix-contato">
              {f.cadastro.contato && <span>{f.cadastro.contato}</span>}
              {f.cadastro.whatsapp && <span>{zap && zap.length >= 10 ? <a href={`https://wa.me/55${zap.replace(/^55/, "")}`} target="_blank" rel="noreferrer">{f.cadastro.whatsapp}</a> : f.cadastro.whatsapp}</span>}
              {f.cadastro.como_pedir && <span>Pedido: {f.cadastro.como_pedir}</span>}
              {f.cadastro.entrega && <span>Entrega: {f.cadastro.entrega}</span>}
              {f.cadastro.pagamento && <span>Pagamento: {f.cadastro.pagamento}</span>}
            </p>
          )}
        </div>
        <div className="ix-ficha-nums">
          <div><span className="ix-eyebrow">Gasto total</span><b>{reais(f.gasto)}</b></div>
          <div><span className="ix-eyebrow">12 meses</span><b>{reais(f.gasto_12m)}</b>{v12 != null && <small><Variacao v={v12} /> sobre os 12 anteriores</small>}</div>
          <div><span className="ix-eyebrow">Produtos (2 anos)</span><b>{num(f.produtos.length)}</b></div>
          <div><span className="ix-eyebrow">Mais caro que outro</span><b>{num(caros.length)}</b><small>produtos com preço menor em outro fornecedor</small></div>
        </div>
      </div>
      <div className="ix-duas larga">
        <div className="ix-cartao">
          <h2>Gasto mês a mês</h2>
          <p className="ix-sub">últimos 24 meses</p>
          <Barras dados={f.meses.map((m) => ({ x: mesCurto(m.mes), y: m.gasto, dica: `${mesCurto(m.mes)}: ${reais(m.gasto)} em ${m.notas} notas` }))} rotulo={(v) => reais(v).replace("R$ ", "")} altura={200} />
        </div>
        <div className="ix-pilha">
          <div className="ix-cartao"><h2>Por casa</h2><p className="ix-sub">12 meses</p>
            <ListaBarra itens={f.casas.map((c) => ({ nome: nomeCasa(c.casa), valor: c.gasto, detalhe: `última ${dia(c.ultima)}` }))} /></div>
          <div className="ix-cartao"><h2>Por categoria</h2><p className="ix-sub">12 meses</p>
            <ListaBarra itens={f.categorias.map((c) => ({ nome: c.categoria, valor: c.gasto }))} /></div>
        </div>
      </div>
      <div className="ix-cartao">
        <div className="ix-barra-acoes">
          <h2 style={{ marginRight: "auto" }}>Produtos deste fornecedor</h2>
          <input className="ix-busca curta" type="search" placeholder="Filtrar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <p className="ix-sub">2 anos · preço = mediana de 6 meses · “outro fornecedor” = menor mediana de outro fornecedor no mesmo período</p>
        <div className="ix-tabela-rola">
          <table className="ix-tabela">
            <thead><tr><th>Produto</th><th className="r">Gasto</th><th className="r">Compras</th><th className="r">Preço</th><th className="r">Em 1 ano</th><th className="r">Outro fornecedor</th><th className="r">Última</th></tr></thead>
            <tbody>
              {prods.map((p) => {
                const caro = p.preco != null && p.melhor != null && p.melhor < p.preco * 0.97;
                return (
                  <tr key={p.id} className="ix-clicavel" onClick={() => ir(`produto-${p.id}`)}>
                    <td><b className="ix-nome">{legivel(p.nome)}</b></td>
                    <td className="r">{reais(p.gasto)}</td>
                    <td className="r">{num(p.compras)}</td>
                    <td className="r">{p.preco != null ? <>{brl(p.preco)}<small>{porUn(p.unidade)}</small></> : "—"}</td>
                    <td className="r"><Variacao v={p.var} /></td>
                    <td className="r">{p.melhor != null ? <span className={`ix-tag ${caro ? "desce" : ""}`}>{brl(p.melhor)}{porUn(p.unidade)}</span> : <span className="ix-mudo">—</span>}</td>
                    <td className="r">{dia(p.ultima)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
