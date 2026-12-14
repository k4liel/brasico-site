"use client";
// Balão da ocupação do hotel no cabeçalho de cada dia da escala (14/12/2026, prévia A escolhida pelo dono:
// "esse hover tá horrível ... mais detalhes e bonito"; e "um negocinho que eu abro e fecho dentro da categoria
// para ver o número dos quartos"). Abre ao passar o mouse no dia e fica aberto enquanto o mouse está nele;
// clicar no dia prende o balão (bom no celular), Esc ou o × fecham. Dados de components/EscalaOcupacao.ts.
// CSS no bloco "Escala · balão da ocupação" de globals.css (classes ob-*).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { OcupDia, Ocupacao } from "./EscalaOcupacao";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const LARGURA = 348;

// Situação do quarto no dia, pelas letras que vêm do banco (n noite, e chegada, s saída, p pendente, b bloqueado)
type Estado = "troca" | "chega" | "ocupado" | "sai" | "bloqueado" | "livre";
const ESTADOS: Record<Estado, string> = {
  ocupado: "Ocupado", chega: "Chega", troca: "Sai e chega", sai: "Sai", bloqueado: "Bloqueado", livre: "Livre",
};
function estadoDe(f: string | undefined): Estado {
  if (!f) return "livre";
  const n = f.includes("n"), e = f.includes("e"), s = f.includes("s");
  if (n && e && s) return "troca";
  if (n && e) return "chega";
  if (n) return "ocupado";
  if (f.includes("b")) return "bloqueado";
  if (s) return "sai";
  return "livre";
}
const ocupa = (e: Estado) => e === "ocupado" || e === "chega" || e === "troca";

const nomeTipo = (t: string) => t.replace("Deluxe ", "").replace("Terreo", "Térreo");
const ordemQuarto = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function dataLonga(d: string) {
  const dt = new Date(`${d}T12:00:00Z`);
  return `${DIAS[dt.getUTCDay()]}, ${dt.getUTCDate()} de ${MESES[dt.getUTCMonth()]}`;
}

export type BalaoOcupacaoProps = {
  ocupacao: Ocupacao; dia: string; ancora: DOMRect; fixo: boolean; feriado?: boolean; hoje: string;
  onFechar: () => void; onEntrar: () => void; onSair: () => void;
};

export function BalaoOcupacao({ ocupacao, dia, ancora, fixo, feriado, hoje, onFechar, onEntrar, onSair }: BalaoOcupacaoProps) {
  const oc: OcupDia | undefined = ocupacao.dias[dia];
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; seta: number; acima: boolean; max?: number } | null>(null);
  const [abertos, setAbertos] = useState<Set<string>>(new Set());

  // Trocou de dia: fecha os tipos abertos
  useEffect(() => setAbertos(new Set()), [dia]);

  // Posição: embaixo do dia (ou em cima, se não couber), sem sair da tela; refaz se a janela mudar de tamanho
  const [tamanho, setTamanho] = useState(0);
  useEffect(() => {
    const mudou = () => setTamanho((n) => n + 1);
    window.addEventListener("resize", mudou);
    return () => window.removeEventListener("resize", mudou);
  }, []);
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const h = el.scrollHeight;
    const centro = ancora.left + ancora.width / 2;
    const left = Math.min(Math.max(centro - LARGURA * 0.32, 8), window.innerWidth - LARGURA - 8);
    const baixo = ancora.bottom + 10;
    const cabeEmbaixo = baixo + h <= window.innerHeight - 8;
    const cabeEmCima = ancora.top - 10 - h >= 8;
    const acima = !cabeEmbaixo && cabeEmCima;
    const top = acima ? ancora.top - 10 - h : baixo;
    setPos({ left, top, seta: Math.min(Math.max(centro - left, 18), LARGURA - 18), acima, max: acima ? undefined : window.innerHeight - baixo - 8 });
  }, [ancora, dia, abertos, tamanho]);

  // Esc fecha; com o balão preso, clicar fora também
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    const fora = (e: MouseEvent) => {
      if (!fixo) return;
      const alvo = e.target as Node;
      if (caixa.current?.contains(alvo)) return;
      if ((alvo as HTMLElement).closest?.("th.pe-dia")) return;
      onFechar();
    };
    document.addEventListener("keydown", tecla);
    document.addEventListener("mousedown", fora);
    return () => { document.removeEventListener("keydown", tecla); document.removeEventListener("mousedown", fora); };
  }, [fixo, onFechar]);

  if (!oc) return null;
  const pct = oc.t ? Math.round((oc.o / oc.t) * 100) : 0;
  const q = oc.q ?? {};

  // Tipos de quarto: os do cadastro, do maior para o menor; tipos que só aparecem nas reservas entram no fim
  const tipos = Object.keys(ocupacao.tipos).sort((a, b) => (ocupacao.tipos[b] - ocupacao.tipos[a]) || a.localeCompare(b));
  for (const t of Object.keys(oc.tp ?? {})) if (!tipos.includes(t)) tipos.push(t);
  const quartosDo = (t: string) => [...(ocupacao.quartos[t] ?? [])].sort(ordemQuarto);
  const todosQuartos = tipos.flatMap(quartosDo);
  const conhecidos = new Set(todosQuartos);
  const extras = Object.keys(q).filter((n) => !conhecidos.has(n)).sort(ordemQuarto);
  const bloqueados = todosQuartos.filter((n) => estadoDe(q[n]) === "bloqueado").length;
  const livres = Math.max(oc.t - oc.o, 0);
  const temQuartos = todosQuartos.length > 0;
  const tudoAberto = tipos.length > 0 && tipos.every((t) => abertos.has(t));

  const alternar = (t: string) => setAbertos((v) => { const n = new Set(v); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const hora = ocupacao.lidoEm
    ? new Date(ocupacao.lidoEm).toLocaleTimeString("pt-BR", { timeZone: "America/Fortaleza", hour: "2-digit", minute: "2-digit" }).replace(":", "h")
    : "";
  const passado = dia < hoje;
  const nivel = pct >= 70 ? "alta" : pct >= 40 ? "media" : "baixa";

  const anoPct = oc.aa != null && oc.t ? Math.round((oc.aa / oc.t) * 100) : null;
  const seta = (a: number, b: number) => (a > b ? <b className="ob-sobe">↑</b> : a < b ? <b className="ob-desce">↓</b> : null);

  return createPortal(
    <div ref={caixa} className={`ob${fixo ? " fixo" : ""}${pos?.acima ? " acima" : ""}`} role="dialog" aria-label={`Ocupação do ${ocupacao.local} em ${dataLonga(dia)}`}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, maxHeight: pos?.max, "--seta": `${pos?.seta ?? 40}px` } as React.CSSProperties}
      onMouseEnter={onEntrar} onMouseLeave={onSair}>
      <div className="ob-topo">
        <div className="ob-eyebrow">{ocupacao.local}{feriado ? " · feriado" : ""}{dia === hoje ? " · hoje" : ""}</div>
        <span className={`ob-fonte ${oc.f}`} title={oc.f === "oficial" ? "Dia que já passou: ocupação oficial do PMS (igual ao painel do PMS)" : "Reservas do PMS, lidas pelo robô a cada ~30 min"}>
          <i aria-hidden="true" />{oc.f === "oficial" ? "Oficial do PMS" : `Reservas${hora ? ` · ${hora}` : ""}`}
        </span>
        {fixo && <button type="button" className="ob-fechar" onClick={onFechar} aria-label="Fechar">×</button>}
      </div>
      <div className="ob-dia">{dataLonga(dia)}</div>

      <div className="ob-hero">
        <div className={`ob-anel ${nivel}`} style={{ "--p": `${Math.min(pct, 100)}%` } as React.CSSProperties}><span>{pct}%</span></div>
        <div className="ob-hero-txt">
          <h4>{oc.o} de {oc.t} quartos ocupados</h4>
          <p>{plural(livres, "livre", "livres")} na noite{bloqueados ? ` · ${plural(bloqueados, "bloqueado", "bloqueados")}` : ""}{oc.p ? ` · ${oc.p} a confirmar` : ""}</p>
          {temQuartos && (
            <div className="ob-mapa" aria-hidden="true">
              {todosQuartos.map((n) => <b key={n} className={estadoDe(q[n])} title={`${n} · ${ESTADOS[estadoDe(q[n])]}`} />)}
            </div>
          )}
        </div>
      </div>

      <div className="ob-stats">
        <div><small>Chegadas</small><b>{oc.c}</b></div>
        <div><small>Saídas</small><b>{oc.s}</b></div>
        <div><small>Hóspedes</small><b>{oc.h}</b>
          {(oc.a != null || oc.k != null) && <small>{plural(oc.a ?? 0, "adulto", "adultos")}{oc.k ? ` · ${plural(oc.k, "criança", "crianças")}` : ""}</small>}
        </div>
      </div>

      {tipos.length > 0 && (
        <div className="ob-tipos">
          <div className="ob-tipos-cab">
            <span className="ob-eyebrow">Por tipo</span>
            {temQuartos && (
              <button type="button" onClick={() => setAbertos(tudoAberto ? new Set() : new Set(tipos))}>
                {tudoAberto ? "Fechar quartos" : "Ver todos os quartos"}
              </button>
            )}
          </div>
          {tipos.map((t) => {
            const total = ocupacao.tipos[t] ?? 0;
            const n = oc.tp?.[t] ?? 0;
            const qs = quartosDo(t);
            const aberto = abertos.has(t);
            return (
              <div key={t} className={`ob-tipo${aberto ? " aberto" : ""}`}>
                <button type="button" className="ob-tipo-linha" onClick={() => qs.length && alternar(t)} aria-expanded={qs.length ? aberto : undefined} disabled={!qs.length}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                  <span className="ob-tipo-nome">{nomeTipo(t)}</span>
                  <span className="ob-barra" style={{ "--p": `${total ? Math.min((n / total) * 100, 100) : 0}%` } as React.CSSProperties} />
                  <em>{n}/{total || "–"}</em>
                </button>
                {aberto && (
                  <div className="ob-quartos">
                    {qs.map((num) => {
                      const e = estadoDe(q[num]);
                      return (
                        <span key={num} className={`ob-quarto ${e}${q[num]?.includes("p") && ocupa(e) ? " pendente" : ""}`} title={`${num} · ${ESTADOS[e]}${q[num]?.includes("p") ? " (reserva a confirmar)" : ""}`}>
                          <b>{num}</b><small>{ESTADOS[e]}</small>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {extras.length > 0 && (
            <p className="ob-nota">Fora do cadastro de quartos: {extras.map((n) => `${n} (${ESTADOS[estadoDe(q[n])].toLowerCase()})`).join(", ")}</p>
          )}
          {abertos.size > 0 && (
            <div className="ob-legenda" aria-hidden="true">
              {(["ocupado", "chega", "troca", "sai", "livre", "bloqueado"] as Estado[]).map((e) => <span key={e}><i className={e} />{ESTADOS[e]}</span>)}
            </div>
          )}
        </div>
      )}

      <div className="ob-comp">
        {oc.cm != null && <span>☕ Café da manhã: <b>{plural(oc.cm, "pessoa", "pessoas")}</b></span>}
        {anoPct != null && oc.aa != null && (
          <span title={`Mesmo dia da semana do ano passado: ${oc.aa} de ${oc.t} quartos`}>Ano passado: <b>{anoPct}%</b> {seta(oc.o, oc.aa)}</span>
        )}
        {oc.pk != null && !passado && (
          <span title="Quantos quartos a noite ganhou ou perdeu nas reservas dos últimos 7 dias">
            Na semana: <b className={oc.pk > 0 ? "ob-sobe" : oc.pk < 0 ? "ob-desce" : ""}>{oc.pk > 0 ? `+${oc.pk}` : oc.pk === 0 ? "sem mudança" : oc.pk}{oc.pk ? (Math.abs(oc.pk) === 1 ? " quarto" : " quartos") : ""}</b>
          </span>
        )}
      </div>

      <div className="ob-rodape">
        {oc.f === "oficial"
          ? "Dia que já passou: ocupação oficial do PMS. Os quartos vêm das reservas."
          : "Hoje e os próximos dias vêm das reservas do PMS, lidas a cada ~30 min."}
        {!fixo && <span> Clique no dia para fixar.</span>}
      </div>
    </div>,
    document.body,
  );
}
