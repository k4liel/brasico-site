"use client";

// Peças do Índice de preços (página /precos): formatos, gráficos em SVG próprio e pedaços de tela.
// CSS em app/precos/indice.css (classes ix-*).
import { useEffect, useRef, useState } from "react";

export type Filtros = { dias: number | null; casa: string; categoria: string; insumos: boolean };

export const brl = (v: number | null | undefined, casas = 2) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: casas, maximumFractionDigits: casas });
export const reais = (v: number | null | undefined) => {
  if (v == null) return "—";
  const a = Math.abs(v);
  if (a >= 1e6) return `R$ ${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} mi`;
  if (a >= 1e4) return `R$ ${Math.round(v / 1e3).toLocaleString("pt-BR")} mil`;
  return brl(v, a >= 1000 ? 0 : 2);
};
export const num = (v: number | null | undefined, casas = 0) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: casas }));
export const pct = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
export const dia = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR") : "—");
export const mesCurto = (m: string) =>
  new Date(`${m.slice(0, 7)}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(". de ", "/").replace(".", "");
export const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const porUn = (u: string | null | undefined) => (u ? `/${u}` : "");
// nome da nota em maiúsculas fica mais legível com só a primeira letra grande
export const legivel = (s: string | null | undefined) => {
  if (!s) return "—";
  if (s !== s.toUpperCase()) return s;
  const t = s.toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const fornecedorNome = (n: string | null | undefined) => (n ? legivel(n) : "Sem CNPJ (Cicchetti Management)");

// Casa encerrada (Midway): as compras continuam no histórico e nas contas, mas o nome não aparece; no filtro de casa é a
// opção "Arquivo", a última, que mostra só as compras dela (21/12/2026, pedido do dono)
export const nomeCasa = (c: string | null | undefined) => (c && /midway/i.test(c) ? "Arquivo" : c ?? "");

export function Variacao({ v, inverso = false }: { v: number | null | undefined; inverso?: boolean }) {
  if (v == null) return <span className="ix-tag">—</span>;
  const sobe = inverso ? v < 0 : v > 0;
  const cls = Math.abs(v) < 2 ? "" : sobe ? "sobe" : "desce";
  return <span className={`ix-tag ${cls}`}>{pct(v)}</span>;
}

// mede a largura do cartão para o gráfico ocupar a largura certa sem encolher o texto
export function useLargura<T extends HTMLElement>(inicial = 640) {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Faisca({ pontos, cor, w = 110, h = 28 }: { pontos: (number | null)[] | null | undefined; cor?: string; w?: number; h?: number }) {
  const v = (pontos ?? []).filter((x): x is number => x != null);
  if (v.length < 2) return <span className="ix-mudo">—</span>;
  const mx = Math.max(...v), mn = Math.min(...v);
  const pts = v.map((y, i) => `${((i * (w - 4)) / (v.length - 1) + 2).toFixed(1)},${(h - 3 - ((h - 6) * (y - mn)) / (mx - mn || 1)).toFixed(1)}`).join(" ");
  const ult = pts.split(" ").pop()!.split(",");
  return (
    <svg className="ix-faisca" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <polyline points={pts} fill="none" stroke={cor ?? "var(--primary)"} strokeWidth="1.7" strokeLinejoin="round" />
      <circle cx={ult[0]} cy={ult[1]} r="2.4" fill={cor ?? "var(--primary)"} />
    </svg>
  );
}

// barras verticais com rótulo em cima; a última pode ficar destacada
export function Barras({ dados, altura = 220, rotulo, destaqueUltima = true, aoClicar }:
  { dados: { x: string; y: number; dica?: string }[]; altura?: number; rotulo?: (v: number) => string; destaqueUltima?: boolean; aoClicar?: (i: number) => void }) {
  const [ref, w] = useLargura<HTMLDivElement>();
  const mx = Math.max(1, ...dados.map((d) => d.y));
  const bw = (w - 8) / Math.max(1, dados.length);
  const lw = Math.max(1, ...dados.map((d) => d.x.length)) * 6.6 + 8; // largura do rótulo do eixo
  const passo = bw < lw ? Math.ceil(lw / bw) : 1;
  return (
    <div ref={ref} className="ix-grafico">
      <svg width={w} height={altura} viewBox={`0 0 ${w} ${altura}`}>
        {dados.map((d, i) => {
          const bh = Math.max(1, ((altura - 44) * d.y) / mx);
          const x = 4 + i * bw + bw * 0.16;
          const ult = destaqueUltima && i === dados.length - 1;
          return (
            <g key={i} className={aoClicar ? "ix-clicavel" : undefined} onClick={aoClicar ? () => aoClicar(i) : undefined}>
              <title>{d.dica ?? `${d.x}: ${rotulo ? rotulo(d.y) : d.y}`}</title>
              <rect x={x} y={altura - 22 - bh} width={bw * 0.68} height={bh} rx={Math.min(5, bw * 0.2)} className={ult ? "ix-barra ult" : "ix-barra"} />
              {rotulo && (() => {
                // o valor só aparece se couber em cima da barra (no celular as barras são estreitas) e nunca sai do gráfico
                const t = rotulo(d.y), tw = t.length * 6.1;
                if (tw > bw + 4) return null;
                const cx = Math.min(Math.max(x + bw * 0.34, tw / 2 + 2), w - tw / 2 - 2);
                return <text x={cx} y={altura - 28 - bh} textAnchor="middle" className="ix-rot">{t}</text>;
              })()}
              {i % passo === 0 && <text x={x + bw * 0.34} y={altura - 6} textAnchor="middle" className="ix-eixo">{d.x}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// preço mês a mês (linha) com a quantidade comprada (barras) e a faixa menor–maior
export function LinhaPreco({ meses, unidade, altura = 260 }:
  { meses: { mes: string; preco: number | null; menor?: number | null; maior?: number | null; qtd?: number | null }[]; unidade: string; altura?: number }) {
  const [ref, w] = useLargura<HTMLDivElement>();
  const [sel, setSel] = useState<number | null>(null);
  if (meses.length === 0) return <p className="ix-mudo">Sem preço comparável neste período.</p>;
  const L = 52, B = 26, T = 14;
  const vals = meses.flatMap((m) => [m.preco, m.maior ?? null, m.menor ?? null]).filter((x): x is number => x != null);
  // o eixo começa perto do menor preço (começar no zero achatava a linha e escondia as altas e baixas)
  const mx = Math.max(...vals) * 1.06, mn = Math.max(0, Math.min(...vals) * 0.85);
  const qmx = Math.max(1, ...meses.map((m) => m.qtd ?? 0));
  const bw = (w - L - 8) / meses.length;
  const y = (v: number) => altura - B - ((altura - B - T) * (v - mn)) / (mx - mn || 1);
  const xs = meses.map((_, i) => L + i * bw + bw / 2);
  const linhas = 4;
  const lw = Math.max(1, ...meses.map((m) => mesCurto(m.mes).length)) * 6.6 + 8;
  const passo = bw < lw ? Math.ceil(lw / bw) : 1;
  const pts = meses.map((m, i) => (m.preco == null ? null : `${xs[i].toFixed(1)},${y(m.preco).toFixed(1)}`)).filter(Boolean).join(" ");
  const faixa = meses.map((m, i) => (m.maior == null ? null : `${xs[i]},${y(m.maior)}`)).filter(Boolean).join(" ") + " " +
    [...meses].map((m, i) => ({ m, i })).reverse().map(({ m, i }) => (m.menor == null ? null : `${xs[i]},${y(m.menor)}`)).filter(Boolean).join(" ");
  const s = sel != null ? meses[sel] : null;
  return (
    <div ref={ref} className="ix-grafico" onMouseLeave={() => setSel(null)}>
      <svg width={w} height={altura} viewBox={`0 0 ${w} ${altura}`}>
        {Array.from({ length: linhas + 1 }, (_, k) => mn + ((mx - mn) * k) / linhas).map((v, k) => (
          <g key={k}><line x1={L} x2={w - 4} y1={y(v)} y2={y(v)} className="ix-grade" /><text x={L - 8} y={y(v) + 4} textAnchor="end" className="ix-eixo">{brl(v, v >= 100 ? 0 : 2)}</text></g>
        ))}
        {meses.map((m, i) => {
          const bh = (42 * (m.qtd ?? 0)) / qmx;
          return <rect key={`q${i}`} x={xs[i] - bw * 0.28} y={altura - B - bh} width={bw * 0.56} height={bh} rx={3} className="ix-qtd" />;
        })}
        {meses.some((m) => m.maior != null) && <polygon points={faixa} className="ix-faixa" />}
        <polyline points={pts} fill="none" className="ix-linha" />
        {meses.map((m, i) => m.preco != null && (
          <circle key={`c${i}`} cx={xs[i]} cy={y(m.preco)} r={sel === i ? 5 : i === meses.length - 1 ? 4 : 2.6} className="ix-ponto" />
        ))}
        {meses.map((m, i) => i % passo === 0 && <text key={`t${i}`} x={xs[i]} y={altura - 7} textAnchor="middle" className="ix-eixo">{mesCurto(m.mes)}</text>)}
        {meses.map((_, i) => <rect key={`h${i}`} x={xs[i] - bw / 2} y={0} width={bw} height={altura} fill="transparent" onMouseEnter={() => setSel(i)} onClick={() => setSel(i)} />)}
        {sel != null && <line x1={xs[sel]} x2={xs[sel]} y1={T} y2={altura - B} className="ix-mira" />}
      </svg>
      <div className="ix-grafico-info">
        {s ? <>
          <b>{mesCurto(s.mes)}</b> · mediana {brl(s.preco)}{porUn(unidade)}
          {s.menor != null && s.maior != null && s.menor !== s.maior && <> · de {brl(s.menor)} a {brl(s.maior)}</>}
          {s.qtd != null && <> · {num(s.qtd, 1)} {unidade} comprados</>}
        </> : <span className="ix-mudo">Passe o mouse ou toque num mês para ver o detalhe · faixa = menor e maior preço do mês · barras = quantidade comprada</span>}
      </div>
    </div>
  );
}

// lista com barra proporcional (categorias, casas, fornecedores)
export function ListaBarra({ itens, aoClicar }: { itens: { nome: string; valor: number; detalhe?: string; chave?: string }[]; aoClicar?: (chave: string) => void }) {
  const mx = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <div className="ix-lista">
      {itens.map((i, k) => (
        <div key={i.chave ?? k} className={`ix-linha${aoClicar && i.chave ? " ix-clicavel" : ""}`} onClick={aoClicar && i.chave ? () => aoClicar(i.chave!) : undefined}>
          <div className="ix-linha-nome"><span>{i.nome}</span><div className="ix-barrinha"><i style={{ width: `${(100 * i.valor) / mx}%` }} /></div></div>
          <div className="ix-linha-valor">{reais(i.valor)}{i.detalhe && <small>{i.detalhe}</small>}</div>
        </div>
      ))}
    </div>
  );
}

// 12 quadradinhos do ano: quanto o preço fica acima (escuro) ou abaixo (claro) da mediana do ano
export function Epoca({ meses }: { meses: Record<string, number> | { mes: number; indice: number }[] }) {
  const m: Record<number, number> = Array.isArray(meses)
    ? Object.fromEntries(meses.map((x) => [x.mes, x.indice]))
    : Object.fromEntries(Object.entries(meses).map(([k, v]) => [Number(k), v]));
  return (
    <div className="ix-epoca">
      {MESES.map((nome, i) => {
        const v = m[i + 1];
        const d = v == null ? null : v - 100;
        const cls = d == null ? "sem" : d >= 25 ? "a3" : d >= 10 ? "a2" : d >= 3 ? "a1" : d <= -10 ? "b2" : d <= -3 ? "b1" : "n";
        return (
          <div key={nome} className={`ix-ep ${cls}`} title={v == null ? `${nome}: sem compras` : `${nome}: ${v}% da mediana do ano`}>
            <span>{nome}</span><b>{v == null ? "—" : `${d! > 0 ? "+" : ""}${d}%`}</b>
          </div>
        );
      })}
    </div>
  );
}

export function Carregando({ texto = "Lendo…" }: { texto?: string }) {
  return <div className="ix-carregando"><span className="ix-giro" />{texto}</div>;
}

export function Erro({ texto }: { texto: string }) {
  return <div className="ix-erro">{texto}</div>;
}

export function baixarPlanilha(nome: string, cabecalho: string[], linhas: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [cabecalho, ...linhas].map((l) => l.map(esc).join(";")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${nome}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
