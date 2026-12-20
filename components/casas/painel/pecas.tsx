"use client";
import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { jaDito, nomeDeQuem, partesDaConta, resumir } from "@/lib/casas/ficha";
import { dia, diaCurto, pl } from "@/lib/casas/formato";
import { CAPITULOS, type Capitulo, type Ficha, type Grupo, type Linha } from "@/lib/casas/tipos";
import { Copiar, Etiqueta, Ponto, Seta, type Ir } from "../ui";

// O que os blocos do Painel têm em comum: os dados da casa, a moldura que no celular abre e fecha e a linha que leva à Ficha.

export type Dados = { ficha: Ficha; linhas: Linha[]; porId: Map<string, Linha>; hoje: string; celular: boolean; aoAbrir: (ir: Ir) => void };
const Contexto = createContext<Dados | null>(null);
export const DadosDaCasa = Contexto;
export function useCasa(): Dados {
  const d = useContext(Contexto);
  if (!d) throw new Error("Bloco fora do Painel");
  return d;
}

// Uma coluna no celular, duas na tela média, três no computador e quatro na tela bem larga
const FAIXAS: [string, number][] = [["(max-width: 760px)", 1], ["(max-width: 1239px)", 2], ["(max-width: 1799px)", 3]];
const assinar = (avisa: () => void) => {
  const ms = FAIXAS.map(([q]) => matchMedia(q));
  ms.forEach((m) => m.addEventListener("change", avisa));
  return () => ms.forEach((m) => m.removeEventListener("change", avisa));
};
export const useColunas = () => useSyncExternalStore(assinar, () => FAIXAS.find(([q]) => matchMedia(q).matches)?.[1] ?? 4, () => 3);

// Altura que sobrou para o desenho: a coluna vizinha pode ser mais comprida, e o gráfico cresce em vez de deixar um vazio
export function useAltura(ref: RefObject<HTMLElement | null>, minima: number): number {
  const [altura, setAltura] = useState(minima);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setAltura(Math.max(minima, Math.round(el.getBoundingClientRect().height))));
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, minima]);
  return altura;
}

export const nomeDo = (c: Capitulo) => CAPITULOS.find((x) => x.id === c)!.nome;
export const doCapitulo = (linhas: Linha[], ...cs: Capitulo[]) => linhas.filter((l) => cs.includes(l.capitulo));
const PESO = { acao: 0, vence: 1, falta: 2, ok: 3, info: 3 };
// O que pede algo primeiro; no mais, a ordem da ficha
export const porUrgencia = (ls: Linha[]) => [...ls].sort((a, b) => PESO[a.situacao] - PESO[b.situacao]);

export const contarPendencias = (ls: Linha[]) => ls.reduce((n, l) => n + l.pendencias.length, 0);
function resumo(linhas: Linha[]): { s: Grupo | "ok"; texto: string } | null {
  const n = { acao: 0, vence: 0, falta: 0 };
  for (const l of linhas) for (const p of l.pendencias) n[p.grupo]++;
  const partes = partesDaConta(n);
  if (partes.length) return { s: n.acao ? "acao" : n.vence ? "vence" : "falta", texto: partes.join(", ") };
  return linhas.some((l) => l.situacao === "ok") ? { s: "ok", texto: "Em dia" } : null;
}

// No celular, o bloco que a pessoa abriu continua aberto quando ela volta da Ficha
const lembrados = new Map<string, boolean>();

// Quem vê poucos blocos já os encontra abertos no celular. `frase` é o que a faixa do celular diz quando nada está pendente
type DoBloco = { capitulo: Capitulo; titulo?: string; frase?: string; linhas?: Linha[]; aberto?: boolean; largo?: boolean; children: ReactNode };
export function Bloco({ capitulo, titulo = nomeDo(capitulo), frase, linhas, aberto: comeca = false, largo, children }: DoBloco) {
  const casa = useCasa(), corpo = useId(), chave = `${casa.ficha.unidade} ${capitulo}`;
  const [aberto, setAberto] = useState(lembrados.get(chave) ?? (comeca || casa.ficha.blocos.length < 5));
  const abrirOuFechar = () => { lembrados.set(chave, !aberto); setAberto(!aberto); };
  const tudo = () => casa.aoAbrir({ capitulo });
  const classe = `pc-cartao pc-bloco pc-b-${capitulo}${largo ? " pc-largo" : ""}`;
  if (!casa.celular) return (
    <section className={classe} data-bloco={capitulo}>
      <div className="pc-tit"><h2>{titulo}</h2><button type="button" className="pc-mais" onClick={tudo} aria-label={`Ver tudo de ${titulo}`}>Ver tudo</button></div>
      {children}
    </section>
  );
  const r = resumo(linhas ?? doCapitulo(casa.linhas, capitulo));
  return (
    <section className={classe} data-bloco={capitulo}>
      <h2><button type="button" className="pc-b pc-dobra" aria-expanded={aberto} aria-controls={corpo} onClick={abrirOuFechar}>
        <span>{titulo}{r ? <small><Ponto s={r.s} />{r.texto}</small> : frase && <small>{frase}</small>}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 6 4.5 4.5L12.5 6" /></svg>
      </button></h2>
      <div id={corpo} className="pc-corpo" hidden={!aberto}>
        {aberto && <>{children}<button type="button" className="pc-tudo" onClick={tudo}>Ver tudo de {titulo}</button></>}
      </div>
    </section>
  );
}

// "Cadastro da Receita, 02/12"; o ano só quando não é o de agora, e nada se a fonte já diz a data
export function ondeLido(l: Pick<Linha, "fonte" | "data">, hoje: string): string {
  const d = l.data && !/\d\d\/\d\d/.test(l.fonte ?? "") && (l.data.slice(0, 4) === hoje.slice(0, 4) ? diaCurto(l.data) : dia(l.data));
  return [l.fonte, d].filter(Boolean).join(", ");
}
// Quando o contador resolve o bloco quase todo, isso se diz uma vez em cima e só a exceção leva o nome
export function quemDeTodos(linhas: Linha[]): string | null {
  const nomes = linhas.filter((l) => l.pendencias.length).map((l) => nomeDeQuem(l.quem)), n = (x: string) => nomes.filter((y) => y === x).length;
  const mais = [...new Set(nomes)].sort((a, b) => n(b) - n(a))[0];
  return mais && n(mais) > 1 && n(mais) > nomes.length / 2 ? mais : null;
}
export function Meta({ l, semFonte, jaDisse }: { l: Linha; semFonte?: boolean; jaDisse?: string | null }) {
  const { hoje } = useCasa(), onde = semFonte ? "" : ondeLido(l, hoje), lido = onde && !l.fonte ? `conferido em ${onde}` : onde;
  const quem = l.pendencias.length > 0 && nomeDeQuem(l.quem) !== jaDisse;
  if (!quem && !lido) return null;
  return <span className="pc-meta">{quem && <span>Quem resolve: {nomeDeQuem(l.quem)}</span>}{lido && <span>{lido}</span>}</span>;
}
export const DaEmpresa = () => <span className="pc-emp">da empresa inteira</span>;

// A situação de uma linha: a etiqueta, ou só o pontinho quando o valor já diz a mesma palavra
export const EtiquetaDa = ({ l }: { l: Linha }) => l.etiqueta && !jaDito(l) && <Etiqueta s={l.situacao}>{l.etiqueta}</Etiqueta>;

// Texto comprido: frases inteiras até onde cabe, e o aviso de que há mais na ficha
export function Resumo({ children }: { children: string }) {
  const { texto, tem_mais } = resumir(children);
  return <span className="pc-det">{texto}{tem_mais && <i> Mais na ficha.</i>}</span>;
}

type DoItem = { l: Linha; valor?: ReactNode; detalhe?: string | null; semFonte?: boolean; jaDisse?: string | null; semEmpresa?: boolean };
// Uma linha da ficha: o nome à esquerda, o essencial à direita. Clicar abre a mesma linha na Ficha completa
export function Item({ l, valor = l.valor, detalhe = l.valor ? null : l.detalhe ?? "Ainda não foi informado.", semFonte, jaDisse, semEmpresa }: DoItem) {
  const etiqueta = EtiquetaDa({ l }), daEmpresa = l.empresaToda && !semEmpresa;
  const { aoAbrir } = useCasa(), abrir = () => aoAbrir({ capitulo: l.capitulo, linha: l.id });
  const dentro = (
    <>
      {l.copiar ? <button type="button" className="pc-b pc-rot" onClick={abrir}>{l.rotulo}</button> : <span className="pc-rot">{l.rotulo}</span>}
      <span className="pc-val">
        {(etiqueta || daEmpresa) && <span className="pc-etqs">{etiqueta}{daEmpresa && <DaEmpresa />}</span>}
        {valor && <span className="pc-txt">{!etiqueta && l.pendencias.length > 0 && <Ponto s={l.situacao} />}{valor}{l.copiar && <Copiar texto={l.copiar} rotulo="Copiar" />}</span>}
        {detalhe && <Resumo>{detalhe}</Resumo>}
        <Meta l={l} semFonte={semFonte} jaDisse={jaDisse} />
      </span>
    </>
  );
  // Botão dentro de botão não pode: na linha que se copia, o botão é o nome, e o clique dele cobre a linha toda
  return <li>{l.copiar ? <div className="pc-item pc-copia">{dentro}</div> : <button type="button" className="pc-b pc-item" onClick={abrir}>{dentro}</button>}</li>;
}
export const Itens = ({ children, corte }: { children: ReactNode; corte?: boolean }) => <ul className={`pc-itens${corte ? " pc-corte" : ""}`}>{children}</ul>;

export function MaisItens({ n, capitulo }: { n: number; capitulo: Capitulo }) {
  const { aoAbrir, celular } = useCasa();
  // No celular o botão do pé do bloco já leva para o mesmo lugar
  return n > 0 && !celular ? <button type="button" className="pc-mais pc-resto" onClick={() => aoAbrir({ capitulo })}>Mais {pl(n, "item", "itens")} na ficha<Seta /></button> : null;
}
