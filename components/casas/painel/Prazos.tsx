"use client";
import { Fragment, useMemo, useRef } from "react";
import { jaDito, linhaDoPrazo, prazosDaCasa, resumir } from "@/lib/casas/ficha";
import { dia, diaCurto, diasEntre, mesCurto, pl, quando, umAnoDepois } from "@/lib/casas/formato";
import type { Linha, Prazo } from "@/lib/casas/tipos";
import { Ponto, useLargura } from "../ui";
import { Bloco, DaEmpresa, doCapitulo, EtiquetaDa, MaisItens, Meta, quemDeTodos, Resumo, useCasa } from "./pecas";

// Licenças e prazos: a linha do tempo dos próximos 12 meses e, embaixo, as licenças e as certidões.

const somarDias = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

// "Corpo de Bombeiros, Auto de Conformidade (X)" → "Corpo de Bombeiros"; o nome inteiro fica na dica e na ficha
function nomeCurto(nome: string): { curto: string; resto: string } {
  const renovar = /^Renovar: /.test(nome), limpo = nome.replace(/^Renovar: /, "");
  const [, base, resto] = /^(.{4,}?)(?:, | \()(.+?)\)?$/.exec(limpo) ?? [null, limpo, ""];
  return { curto: renovar ? `Renovar: ${base}` : base, resto };
}
type Marca = { p: Prazo; x: number; nome: string; sub: string; larg: number };
type Posta = Marca & { fila: number; vira: boolean };

const FILA = 40, FOLGA = 8;
// Cada nome numa fila e de um lado da haste, sem encostar em outro nome nem ser cortado por uma haste
function arrumar(marcas: Marca[], ini: number, fim: number): Posta[] {
  for (let filas = 1; filas <= marcas.length; filas++) {
    const postas: Posta[] = [];
    let passos = 0;
    const caixa = (m: Posta) => (m.vira ? [m.x - FOLGA - m.larg, m.x - FOLGA] : [m.x + FOLGA, m.x + FOLGA + m.larg]);
    const cabe = (a: Posta) => {
      const [a0, a1] = caixa(a);
      return a0 >= ini && a1 <= fim && postas.every((b) => {
        const [b0, b1] = caixa(b);
        if (a.fila === b.fila) return a1 + 10 <= b0 || b1 + 10 <= a0;
        const [alto, baixo] = a.fila > b.fila ? [a, [b0, b1]] as const : [b, [a0, a1]] as const;
        return alto.x < baixo[0] - 4 || alto.x > baixo[1] + 4;
      });
    };
    const por = (i: number): boolean => {
      if (i === marcas.length) return true;
      if (passos++ > 20_000) return false;
      for (let fila = 0; fila < filas; fila++) for (const vira of [false, true]) {
        const m = { ...marcas[i], fila, vira };
        if (!cabe(m)) continue;
        postas.push(m);
        if (por(i + 1)) return true;
        postas.pop();
      }
      return false;
    };
    if (por(0)) return postas;
  }
  return marcas.map((m, i) => ({ ...m, fila: marcas.length - 1 - i, vira: m.x + FOLGA + m.larg > fim }));
}

let pincel: CanvasRenderingContext2D | null = null;
function medir(texto: string, fonte: string): number {
  pincel ??= document.createElement("canvas").getContext("2d");
  if (!pincel) return texto.length * 7.4;
  pincel.font = fonte;
  return pincel.measureText(texto).width;
}

const descrever = (p: Prazo, hoje: string) => `${p.nome}, ${p.vencido ? "venceu em " : ""}${dia(p.data)}, ${quando(p.data, hoje)}${p.nota ? `. ${p.nota}` : ""}`;

function Tempo({ prazos }: { prazos: Prazo[] }) {
  const { hoje, aoAbrir } = useCasa();
  const ref = useRef<HTMLDivElement>(null), larg = useLargura(ref);
  const abrir = (p: Prazo) => () => aoAbrir({ capitulo: p.capitulo, linha: linhaDoPrazo(p) });
  const ate = umAnoDepois(hoje), total = diasEntre(hoje, ate);
  const vencidos = prazos.filter((p) => p.vencido), dentro = prazos.filter((p) => !p.vencido && p.data <= ate), depois = prazos.filter((p) => !p.vencido && p.data > ate);

  const d = useMemo(() => {
    if (!larg) return null;
    const fonte = getComputedStyle(ref.current!).fontFamily, caixa = vencidos.length ? 190 : 0;
    const x0 = caixa ? caixa + 18 : 6, x1 = larg - 8, x = (iso: string) => x0 + (diasEntre(hoje, iso) / total) * (x1 - x0);
    const nomes = dentro.map((p) => nomeCurto(p.nome));
    const marcas = dentro.map((p, i) => {
      const { curto, resto } = nomes[i], repete = resto && nomes.filter((n) => n.curto === curto).length > 1;
      const sub = `${diaCurto(p.data)}, ${repete ? resto : p.dias === 0 ? "hoje" : pl(p.dias, "dia", "dias")}`;
      return { p, x: x(p.data), nome: curto, sub, larg: Math.ceil(Math.max(medir(curto, `600 13px ${fonte}`), medir(sub, `400 12.5px ${fonte}`))) + 4 };
    });
    const postas = arrumar(marcas, x0, larg), filas = Math.max(1, ...postas.map((m) => m.fila + 1));
    // Na caixa do que já venceu, o nome ocupa uma ou duas linhas (o CSS corta na segunda, com o nome inteiro na dica)
    const alturas = vencidos.map((p) => 23 + 17 * Math.min(2, Math.ceil(medir(nomeCurto(p.nome).curto, `600 13px ${fonte}`) / 138)));
    const base = Math.max(26 + filas * FILA, caixa ? 30 + alturas.reduce((a, b) => a + b, 0) : 0);
    const meses: { x: number; meio: number | null; nome: string }[] = [];
    for (let m = `${hoje.slice(0, 7)}-01`; m < ate;) {
      const prox = somarDias(m, 32).slice(0, 7) + "-01", a = Math.max(x0, x(m)), b = Math.min(x1, x(prox));
      meses.push({ x: a, meio: b - a >= 30 ? (a + b) / 2 : null, nome: mesCurto(m) + (m.slice(5, 7) === "01" ? ` ${m.slice(2, 4)}` : "") });
      m = prox;
    }
    // A faixa dos 60 dias só aparece quando algo dentro dela pede atenção: certidão de vida curta avisa mais perto do fim
    const sessenta = dentro.some((p) => p.perto) ? x(somarDias(hoje, 60)) : x0, legenda = "próximos 60 dias", faixa = medir(legenda, `400 12.5px ${fonte}`) + 11 < sessenta - x0 ? legenda : "60 dias";
    return { x0, x1, caixa, postas, base, meses, sessenta, faixa };
  }, [larg, prazos, hoje]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="pc-tempo" ref={ref} style={{ height: d ? d.base + 26 : 128 }}>
        {d && (
          <>
            <svg width={larg} height={d.base + 26} aria-hidden="true">
              {d.sessenta > d.x0 && <><rect className="pc-t-60" x={d.x0} y={0} width={d.sessenta - d.x0} height={d.base} rx={8} /><text className="pc-t-leg" x={d.x0 + 6} y={17}>{d.faixa}</text></>}
              <line className="pc-t-eixo" x1={d.x0} x2={d.x1} y1={d.base} y2={d.base} />
              {d.meses.map((m, i) => <Fragment key={i}>{i > 0 && <line className="pc-t-eixo" x1={m.x} x2={m.x} y1={d.base} y2={d.base + 6} />}{m.meio && <text className="pc-t-mes" x={m.meio} y={d.base + 20}>{m.nome}</text>}</Fragment>)}
              {d.postas.map((m) => (
                <g key={m.p.id} className={m.p.perto ? "pc-t-vence" : "pc-t-ok"}>
                  <line x1={m.x} x2={m.x} y1={d.base - 8 - m.fila * FILA - 34} y2={d.base} />
                  <circle cx={m.x} cy={d.base} r={m.p.tipo === "renovar" ? 4.5 : 5.5} className={m.p.tipo === "renovar" ? "pc-oco" : undefined} />
                </g>
              ))}
            </svg>
            {vencidos.length > 0 && (
              <div className="pc-t-venceu" style={{ width: d.caixa, height: d.base }}>
                <span>já venceu</span>
                {vencidos.map((p) => <button type="button" key={p.id} className="pc-b" title={descrever(p, hoje)} onClick={abrir(p)}><b>{nomeCurto(p.nome).curto}</b><small>em {dia(p.data)}</small></button>)}
              </div>
            )}
            {d.postas.map((m) => (
              <button type="button" key={m.p.id} className={`pc-b pc-t-marca${m.vira ? " pc-vira" : ""}`} title={descrever(m.p, hoje)} aria-label={descrever(m.p, hoje)} onClick={abrir(m.p)}
                style={{ top: d.base - 8 - m.fila * FILA - 36, left: m.vira ? m.x - FOLGA - m.larg : m.x + FOLGA, width: m.larg }}><b>{m.nome}</b><small>{m.sub}</small></button>
            ))}
          </>
        )}
      </div>
      {depois.length > 0 && <Depois prazos={depois} />}
    </>
  );
}

function Depois({ prazos }: { prazos: Prazo[] }) {
  const { aoAbrir, hoje } = useCasa();
  return (
    <p className="pc-t-depois">Depois disso:{prazos.map((p) => (
      <button type="button" key={p.id} className="pc-b" title={descrever(p, hoje)} onClick={() => aoAbrir({ capitulo: p.capitulo, linha: linhaDoPrazo(p) })}><b>{nomeCurto(p.nome).curto}</b>, {dia(p.data)}</button>
    ))}</p>
  );
}

// No celular, a mesma linha do tempo em lista: o dia numa caixinha, o nome e quanto falta
function ListaDePrazos({ prazos }: { prazos: Prazo[] }) {
  const { aoAbrir, hoje } = useCasa();
  return (
    <ul className="pc-prazos">
      {prazos.map((p) => (
        <li key={p.id}>
          <button type="button" className="pc-b" onClick={() => aoAbrir({ capitulo: p.capitulo, linha: linhaDoPrazo(p) })}>
            <span className={`pc-folhinha ${p.vencido ? "pc-acao" : p.perto ? "pc-vence" : ""}`}><b>{+p.data.slice(8, 10)}</b><small>{mesCurto(p.data)}{p.data.slice(0, 4) !== hoje.slice(0, 4) ? ` ${p.data.slice(2, 4)}` : ""}</small></span>
            <strong>{p.nome}{p.nota && <small>{p.nota}</small>}</strong>
            <em>{p.vencido ? <>venceu <span>{quando(p.data, hoje)}</span></> : p.dias === 0 ? "hoje" : pl(p.dias, "dia", "dias")}</em>
          </button>
        </li>
      ))}
    </ul>
  );
}

const CABEM = 6;
type Grupo = { titulo: string; linhas: Linha[] };
function Papeis({ titulo, linhas, sozinho }: Grupo & { sozinho: boolean }) {
  const { aoAbrir } = useCasa(), cabem = sozinho ? CABEM * 2 : CABEM, quem = quemDeTodos(linhas);
  return (
    <div className={sozinho && linhas.length > 1 ? "pc-sozinho" : undefined}>
      <h3>{titulo}{quem && <span>Quem resolve: {quem}</span>}</h3>
      <ul>
        {linhas.slice(0, cabem).map((l) => (
          <li key={l.id}>
            <button type="button" className="pc-b pc-papel" onClick={() => aoAbrir({ capitulo: l.capitulo, linha: l.id })}>
              <span className="pc-nome"><strong>{l.rotulo}</strong>{l.empresaToda && <DaEmpresa />}</span>
              <EtiquetaDa l={l} />
              {l.valor ? <span className="pc-det">{l.pendencias.length > 0 && jaDito(l) && <Ponto s={l.situacao} />}{l.valor}</span> : l.detalhe && <Resumo>{l.detalhe}</Resumo>}
              <Meta l={l} semFonte={l.pendencias.length > 0 || !l.data} jaDisse={quem} />
            </button>
          </li>
        ))}
      </ul>
      <MaisItens n={linhas.length - cabem} capitulo="licencas" />
    </div>
  );
}

export function usePrazos(): Prazo[] {
  const { ficha } = useCasa();
  return useMemo(() => prazosDaCasa(ficha, false), [ficha]);
}

export default function Prazos() {
  const { linhas, celular } = useCasa(), prazos = usePrazos(), todas = doCapitulo(linhas, "licencas");
  // Licenças de um lado, certidões do outro; os certificados vão para o lado mais curto
  const daSecao = (secao: string, titulo: string): Grupo[] => { const ls = todas.filter((l) => l.secao === secao); return ls.length ? [{ titulo, linhas: ls }] : []; };
  const casa = daSecao("Licenças da casa", "Licenças da casa"), certidoes = daSecao("Certidões", "Certidões"), certificados = daSecao("Certificado digital", "Certificados digitais");
  // A altura de cada lado, pela conta do texto que ele mostra
  const alto = (g?: Grupo) => (g?.linhas.slice(0, CABEM) ?? []).reduce((n, l) => n + 2 + Math.ceil((l.valor ?? resumir(l.detalhe ?? "").texto).length / 55), 0);
  const naCasa = alto(casa[0]) < alto(certidoes[0]);
  const lados = [[...casa, ...(naCasa ? certificados : [])], [...certidoes, ...(naCasa ? [] : certificados)]].filter((g) => g.length);
  return (
    <Bloco capitulo="licencas" aberto largo>
      {prazos.length > 0 && (celular ? <ListaDePrazos prazos={prazos} /> : <Tempo prazos={prazos} />)}
      {lados.length > 0 && <div className="pc-papeis">{lados.map((gs) => <div className="pc-lado" key={gs[0].titulo}>{gs.map((g) => <Papeis key={g.titulo} {...g} sozinho={lados.length === 1} />)}</div>)}</div>}
    </Bloco>
  );
}
