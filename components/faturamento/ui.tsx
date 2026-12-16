"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { pct } from "@/lib/totvs-painel";

// Peças visuais do painel de faturamento (CSS no bloco "Faturamento · painel", classes fa-*)

export const reaisInt = (v: number) => Math.round(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const milCurto = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(v) >= 100000 ? 0 : 1 })}k` : `${Math.round(v)}`);

// Variação com seta e cor; "sem base" quando não dá para comparar
export function Var({ v, pp }: { v: number | null | undefined; pp?: boolean }) {
  if (v == null || !isFinite(v)) return <span className="fa-var">—</span>;
  const txt = pp ? `${Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} pp` : pct(Math.abs(v));
  return <span className={`fa-var ${v >= 0 ? "sobe" : "desce"}`}>{v >= 0 ? "▲" : "▼"} {txt}</span>;
}

// Faixa de números do mês (até 5), separados por linhas
export function Faixa({ itens }: { itens: { rotulo: string; valor: ReactNode; nota?: ReactNode }[] }) {
  return (
    <div className="fa-faixa">
      {itens.map((x) => (
        <div key={x.rotulo}>
          <span className="fa-rot">{x.rotulo}</span>
          <b>{x.valor}</b>
          {x.nota != null && <small>{x.nota}</small>}
        </div>
      ))}
    </div>
  );
}

// Lista com barra fina (mais vendidos, garçons, pagamentos)
export function ListaBarra({ itens, vazio, max: maxFixo }: { itens: { nome: string; valor: number; nota?: string; texto?: string }[]; vazio?: string; max?: number }) {
  if (!itens.length) return <p className="fa-vazio">{vazio ?? "Nada neste dia."}</p>;
  const max = maxFixo ?? Math.max(...itens.map((x) => x.valor), 1);
  return (
    <ul className="fa-lista">
      {itens.map((x) => (
        <li key={x.nome}>
          <span title={x.nome}>{x.nome}{x.nota && <small>{x.nota}</small>}</span>
          <b>{x.texto ?? reaisInt(x.valor)}</b>
          <i aria-hidden="true"><em style={{ width: `${Math.max(0, (x.valor / max) * 100)}%` }} /></i>
        </li>
      ))}
    </ul>
  );
}

// Gráfico de barras simples em SVG (uma série, com destaque, rótulos e grade)
export function Barras({ dados, altura = 180, largura = 1000, destaque, formato = milCurto, rotuloMin, onClique, tom = "ouro", linha }: {
  dados: { chave: string; rotulo: string; valor: number; previsto?: boolean; fraco?: boolean; titulo?: string; forte?: boolean }[];
  altura?: number;
  largura?: number;           // largura do desenho: use menor em cartões estreitos para o texto não encolher
  destaque?: string | null;
  formato?: (v: number) => string;
  rotuloMin?: number;          // mostra o valor em cima das barras acima disso
  onClique?: (chave: string) => void;
  tom?: "ouro" | "azul";
  linha?: { valor: number; rotulo: string } | null;
}) {
  // O desenho acompanha a largura real do cartão: texto sempre no tamanho certo, no celular também
  const caixa = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState<number | null>(null);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setMedida(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = Math.max(260, medida ?? largura), H = medida && medida < 520 ? Math.round(altura * 0.85) : altura, pl = 44, pb = 22, pt = 14;
  const max = Math.max(...dados.map((d) => d.valor), linha?.valor ?? 0, 1);
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * 10 ** Math.floor(Math.log10(max / 3))).find((p) => max / p <= 4) ?? max / 3;
  const topo = Math.ceil(max / passo) * passo;
  const y = (v: number) => pt + (1 - v / topo) * (H - pt - pb);
  const bw = (W - pl) / Math.max(1, dados.length);
  // Barras finas: um rótulo a cada "pulo", e nenhum encostado no do dia escolhido
  const pulo = Math.ceil(18 / bw), iOn = dados.findIndex((d) => d.chave === destaque);
  const grade = Array.from({ length: Math.round(topo / passo) + 1 }, (_, i) => i * passo);
  return (
    <div ref={caixa} className="fa-barras-caixa">
    <svg className={`fa-barras fa-barras-${tom}`} viewBox={`0 0 ${W} ${H}`} role="img">
      {grade.map((g) => (
        <g key={g}>
          <line x1={pl} x2={W} y1={y(g)} y2={y(g)} className="fa-grade" />
          <text x={pl - 8} y={y(g) + 4} className="fa-eixo" textAnchor="end">{g ? formato(g) : "0"}</text>
        </g>
      ))}
      {linha && linha.valor > 0 && (
        <g>
          <line x1={pl} x2={W} y1={y(linha.valor)} y2={y(linha.valor)} className="fa-media" />
          <text x={W - 4} y={y(linha.valor) - 5} className="fa-eixo fa-media-txt" textAnchor="end">{linha.rotulo}</text>
        </g>
      )}
      {dados.map((d, i) => {
        const x = pl + i * bw;
        const h = d.valor > 0 ? Math.max(2, y(0) - y(d.valor)) : 0;
        const cls = ["fa-barra", d.previsto ? "previsto" : "", d.fraco ? "fraco" : "", d.forte ? "forte" : "", destaque === d.chave ? "on" : "", onClique ? "clicavel" : ""].filter(Boolean).join(" ");
        return (
          <g key={d.chave} className={cls} onClick={onClique ? () => onClique(d.chave) : undefined}>
            <title>{d.titulo ?? `${d.rotulo}: ${formato(d.valor)}`}</title>
            <rect x={x} y={pt} width={bw} height={H - pt - pb} className="fa-alvo" />
            {h > 0 ? <rect x={x + bw * 0.18} y={y(0) - h} width={bw * 0.64} height={h} rx={2} className="fa-col" />
              : <rect x={x + bw * 0.18} y={y(0) - 1.5} width={bw * 0.64} height={1.5} className="fa-col-zero" />}
            {rotuloMin != null && d.valor >= rotuloMin && bw >= 22 && (
              <text x={x + bw / 2} y={y(0) - h - 5} className="fa-valor" textAnchor="middle">{formato(d.valor)}</text>
            )}
            {(bw >= 18 || destaque === d.chave || (i % pulo === 0 && (iOn < 0 || Math.abs(i - iOn) >= pulo))) && <text x={x + bw / 2} y={H - 6} className={`fa-eixo${d.forte ? " forte" : ""}${destaque === d.chave ? " on" : ""}`} textAnchor="middle">{d.rotulo}</text>}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

// Anel de ocupação
export function Anel({ parte, total, rotulo }: { parte: number; total: number; rotulo?: string }) {
  const r = 44, c = 2 * Math.PI * r, p = total ? Math.min(1, parte / total) : 0;
  return (
    <svg className="fa-anel" viewBox="0 0 110 110" role="img" aria-label={rotulo ?? `${Math.round(p * 100)}%`}>
      <circle cx="55" cy="55" r={r} className="fa-anel-trilho" />
      <circle cx="55" cy="55" r={r} className="fa-anel-valor" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 55 55)" />
      <text x="55" y="61" textAnchor="middle">{Math.round(p * 100)}%</text>
    </svg>
  );
}
