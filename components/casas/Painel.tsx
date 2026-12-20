"use client";
import { useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { contar, explicar, hojeDa, nomeDeQuem, numerosDoMes, primeiros, resumir, semPrefixo, veredito, type Numero } from "@/lib/casas/ficha";
import { CAPITULOS, NOME_SITUACAO, type CasaResumo, type Ficha, type Grupo, type Linha, type Pendencia } from "@/lib/casas/tipos";
import { Convencao, Empresa, Equipe, Fiscal, Funciona, Presenca, Sistemas } from "./painel/blocos";
import { contarPendencias, DadosDaCasa, DaEmpresa, doCapitulo, porUrgencia, useCasa, useColunas } from "./painel/pecas";
import Prazos, { usePrazos } from "./painel/Prazos";
import Vendas from "./painel/Vendas";
import { Etiqueta, Ponto, Seta, useLargura, type Ir } from "./ui";

// Painel: está em ordem? o que resolver primeiro? Todo clique leva à linha, ao grupo ou ao capítulo na Ficha completa.

type Props = { ficha: Ficha; linhas: Linha[]; casas: CasaResumo[]; aoAbrir: (ir: Ir) => void; aoTrocarCasa: (id: string) => void };

export default function Painel({ ficha, linhas, casas, aoAbrir, aoTrocarCasa }: Props) {
  const colunas = useColunas(), porId = useMemo(() => new Map(linhas.map((l) => [l.id, l])), [linhas]);
  return (
    <DadosDaCasa.Provider value={{ ficha, linhas, porId, hoje: hojeDa(ficha), celular: colunas === 1, aoAbrir }}>
      <div className="pc-painel">
        <Situacao />
        <Numeros />
        <Blocos key={ficha.unidade} colunas={colunas} casas={casas} aoTrocarCasa={aoTrocarCasa} />
      </div>
    </DadosDaCasa.Provider>
  );
}

// ---------- situação ----------

const GRUPOS: (Grupo | "ok")[] = ["acao", "vence", "falta", "ok"];

function Situacao() {
  const { ficha, linhas, porId, aoAbrir } = useCasa();
  const v = useMemo(() => veredito(ficha, linhas), [ficha, linhas]), n = useMemo(() => contar(ficha, linhas), [ficha, linhas]), fazer = useMemo(() => primeiros(ficha, linhas), [ficha, linhas]);
  const assuntos = CAPITULOS.map((c) => { const ls = doCapitulo(linhas, c.id); return { ...c, n: contarPendencias(ls), s: porUrgencia(ls)[0]?.situacao }; }).filter((c) => c.n > 0);
  if (!v.frase) return null;
  const total = n.acao + n.vence + n.falta + n.ok;
  const abrir = (p: Pendencia) => aoAbrir({ capitulo: porId.get(p.chave)?.capitulo, linha: p.chave });
  return (
    <section className={`pc-cartao pc-situacao${fazer.length ? "" : " pc-so"}`} aria-label="Situação da casa">
      <div className="pc-sit">
        <p className="pc-veredito">{v.frase.replace(/(\d) /g, "$1\u00a0")}</p>
        {v.apoio && <p className="pc-apoio">{v.apoio}</p>}
        {total > 0 && ficha.pendencias && (
          <>
            {/* A barra repete a legenda para o mouse; o teclado usa a legenda */}
            <div className="pc-barra" aria-hidden="true">{GRUPOS.map((g) => n[g] > 0 && <button type="button" key={g} tabIndex={-1} className={`pc-b pc-f-${g}`} style={{ flexGrow: n[g] }} title={`${n[g]}: ${NOME_SITUACAO[g].toLowerCase()}`} onClick={() => aoAbrir({ grupo: g })} />)}</div>
            <div className="pc-legenda">{GRUPOS.map((g) => (
              <button type="button" key={g} className="pc-b" disabled={!n[g]} onClick={() => aoAbrir({ grupo: g })}><b>{n[g]}</b><span><i className={`pc-f-${g}`} aria-hidden="true" />{NOME_SITUACAO[g]}</span></button>
            ))}</div>
            {assuntos.length > 1 && (
              <div className="pc-assuntos">
                <h3 aria-level={2}>Em que assunto está</h3>
                <ul>{assuntos.map((c) => <li key={c.id}><button type="button" className="pc-b" onClick={() => aoAbrir({ capitulo: c.id })}><Ponto s={c.s} /><span>{c.nome}</span><b>{c.n}</b></button></li>)}</ul>
              </div>
            )}
          </>
        )}
      </div>
      {fazer.length > 0 && (
        <div className="pc-fazer">
          <div className="pc-tit"><h2>O que resolver primeiro</h2><button type="button" className="pc-mais" onClick={() => aoAbrir({})} aria-label="Ver tudo na ficha completa">Ver tudo</button></div>
          <ol>
            {fazer.map((p) => {
              const l = porId.get(p.chave), [titulo, oQue] = explicar<string | null>(l?.campo ? l.rotulo : semPrefixo(p.titulo), p.detalhe && resumir(p.detalhe.replace(/\s*·\s*/g, "; ")).texto);
              return (
                <li key={`${p.chave} ${p.titulo}`}>
                  <button type="button" className="pc-b" onClick={() => abrir(p)}>
                    <strong>{titulo}</strong>
                    {oQue && <span className="pc-oque">{oQue}</span>}
                    <span className="pc-quem">{l?.etiqueta && <Etiqueta s={p.grupo}>{l.etiqueta}</Etiqueta>}{l?.empresaToda && <DaEmpresa />}<span>{nomeDeQuem(p.quem_resolve)}</span></span>
                    <Seta />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

// ---------- números do mês ----------

const LINHA_DO_NUMERO: Record<string, string> = {
  hospedagem: "vendas:hotel_mes", restaurante: "vendas:mes", por_pessoa: "vendas:mes", ocupacao: "vendas:hotel_mes", diaria: "vendas:hotel_mes",
  equipe: "equipe:total", compras: "notas_compra", feriado: "feriados:proximo",
};
function Numeros() {
  const { ficha, porId, aoAbrir } = useCasa(), numeros = useMemo(() => numerosDoMes(ficha), [ficha]);
  // Um número só (o próximo feriado de quem vê pouco) já está no bloco dele
  if (numeros.length < 2) return null;
  const abrir = (x: Numero) => { const l = porId.get(LINHA_DO_NUMERO[x.id] ?? ""); aoAbrir(l ? { capitulo: l.capitulo, linha: l.id } : {}); };
  return (
    <ul className="pc-numeros" data-n={numeros.length} aria-label="Números do mês">
      {numeros.map((x) => (
        <li key={x.id}>
          <button type="button" className="pc-b pc-numero" onClick={() => abrir(x)}>
            <span className="pc-rot">{x.rotulo}</span>
            <span className="pc-valor">{x.unidade === "R$" && <small>R$</small>}{x.valor}{x.unidade && x.unidade !== "R$" && <small className="pc-depois">{x.unidade}</small>}</span>
            {x.parte !== undefined && <span className="pc-trilho"><i style={{ width: `${x.parte * 100}%` }} /></span>}
            <span className="pc-frase">{x.texto}</span>
            <span className="pc-meta">{x.fonte}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------- a grade dos blocos ----------

// Na ordem em que se lê de cima para baixo em cada coluna, e a coluna de costume de cada um com 2, 3 e 4 colunas
const COLUNA = { fiscal: [1, 2, 2], vendas: [0, 0, 0], equipe: [1, 1, 1], funciona: [0, 2, 3], convencao: [0, 0, 2], presenca: [1, 1, 1], empresa: [1, 2, 3] };
type Bloco = keyof typeof COLUNA;
const deCostume = (b: Bloco, n: number) => (n < 2 ? 0 : COLUNA[b][n - 2]);

function Blocos({ colunas, casas, aoTrocarCasa }: { colunas: number; casas: CasaResumo[]; aoTrocarCasa: (id: string) => void }) {
  const { ficha, linhas } = useCasa(), prazos = usePrazos();
  const tem = (...cs: string[]) => linhas.some((l) => cs.includes(l.capitulo));
  // Só o que a pessoa recebeu vira bloco
  const blocos: Partial<Record<Bloco, ReactElement>> = {
    ...(ficha.fiscal && tem("fiscal") && { fiscal: <Fiscal /> }),
    ...((ficha.vendas?.restaurante || ficha.vendas?.hotel) && { vendas: <Vendas casas={casas} aoTrocarCasa={aoTrocarCasa} /> }),
    ...(ficha.equipe && { equipe: <Equipe /> }),
    ...(tem("funciona") && { funciona: <Funciona /> }),
    ...(tem("convencao") && { convencao: <Convencao /> }),
    ...(tem("presenca") && { presenca: <Presenca /> }),
    ...(tem("empresa", "identidade") && { empresa: <Empresa /> }),
  };
  const licencas = tem("licencas") || prazos.length > 0 ? <Prazos /> : null, ids = (Object.keys(COLUNA) as Bloco[]).filter((b) => blocos[b]);
  // Poucos blocos: uma coluna a menos, para dois curtos se juntarem ao lado de um comprido
  const n = Math.min(colunas, licencas ? Math.max(2, ids.length) : Math.max(1, ids.length < 5 ? ids.length - 1 : ids.length));
  return (
    <>
      {colunas === 1 ? <div className="pc-col">{licencas}{ids.map((b) => <div key={b}>{blocos[b]}</div>)}</div>
        : <Grade key={`${n} ${ids.join()} ${!!licencas}`} n={n} ids={ids} blocos={blocos} licencas={licencas} />}
      {!!ficha.sistemas?.length && <Sistemas />}
    </>
  );
}

// A divisão com a tela mais curta e menos vazio no pé das colunas; nos empates, cada bloco fica na coluna de costume
function repartir(ids: Bloco[], n: number, alturas: number[], folgas: number[], emCima: number): number[] {
  let melhor = ids.map((b) => Math.min(n - 1, deCostume(b, n))), nota = Infinity;
  const tentar = (onde: number[], cols: number[], troca: number) => {
    const i = onde.length;
    if (i === ids.length) {
      const alto = Math.max(...cols), folga = (c: number) => onde.reduce((s, d, k) => s + (d === c ? folgas[k] : 0), 0);
      const total = alto + troca * 45 + cols.reduce((s, a, c) => s + Math.max(0, alto - a - folga(c)) ** 2 / 60, 0);
      if (total < nota) { nota = total; melhor = onde; }
      return;
    }
    for (let c = 0; c < n; c++) tentar([...onde, c], cols.map((a, k) => (k === c ? a + alturas[i] + 14 : a)), troca + (c === deCostume(ids[i], n) ? 0 : ids[i] === "fiscal" ? 3 : 1));
  };
  tentar([], Array.from({ length: n }, (_, k) => (k < 2 ? emCima : 0)), 0);
  return melhor;
}

function Grade({ n, ids, blocos, licencas }: { n: number; ids: Bloco[]; blocos: Partial<Record<Bloco, ReactElement>>; licencas: ReactElement | null }) {
  const ref = useRef<HTMLDivElement>(null), larg = useLargura(ref);
  const [onde, setOnde] = useState<number[] | null>(null);
  // Mede cada bloco uma vez, já com os gráficos desenhados, e só então reparte; depois disso nada troca de lugar
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !larg || onde) return;
    el.classList.add("pc-medindo");
    const caixa = (b: string) => el.querySelector<HTMLElement>(`[data-onde="${b}"]`), alto = (b: string) => caixa(b)?.offsetHeight ?? 0;
    // Gráfico, barras e calendário (pc-cresce) esticam sem ficar feio; texto, quase nada
    const novo = repartir(ids, n, ids.map(alto), ids.map((b) => (caixa(b)?.querySelector(".pc-cresce") ? 100 : 30)), licencas ? alto("licencas") + 14 : 0);
    el.classList.remove("pc-medindo");
    setOnde(novo);
  }, [larg, onde, ids, n, licencas]);

  const lugar = onde ?? ids.map((b) => Math.min(n - 1, deCostume(b, n))), colunas = Array.from({ length: n }, (_, c) => c);
  const coluna = (c: number) => <div className="pc-col" key={c}>{ids.map((b, i) => lugar[i] === c && <div key={b} data-onde={b}>{blocos[b]}</div>)}</div>;
  return (
    <div className={`pc-grade${onde ? "" : " pc-arrumando"}`} ref={ref} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {licencas ? <div className="pc-esq"><div data-onde="licencas">{licencas}</div><div className="pc-par">{colunas.slice(0, 2).map(coluna)}</div></div> : colunas.slice(0, 2).map(coluna)}
      {colunas.slice(2).map(coluna)}
    </div>
  );
}
