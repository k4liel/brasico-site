"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { Item, Partes } from "@/lib/casas/assuntos";
import type { Ficha, Linha } from "@/lib/casas/tipos";
import type { Alvo } from "./Editar";
import LinhaDaFicha, { porSecao, T } from "./ficha/Linha";
import { Etiqueta, type Ir } from "./ui";

// O que o Resumo e os assuntos têm em comum: a casa aberta, a lista de pontos, os números grandes e as linhas da ficha.

export type Casa = {
  ficha: Ficha; linhas: Linha[]; partes: Partes; podeEditar: boolean; abrir: (ir: Ir) => void;
  editar: (alvo: Alvo, linha: string | null) => void; editarLinha: (l: Linha) => (() => void) | undefined;
  reler: () => void; avisar: (salvo: string) => void; // depois de gravar por fora do Editar: relê a ficha e mostra "Salvo"
};
export const DaCasa = createContext<Casa | null>(null);
export const useCasa = () => useContext(DaCasa)!;

export function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <section className="ca-bloco"><h2>{titulo}</h2>{children}</section>;
}

// O que não precisa estar à vista: abre com um clique
export function Recolhido({ titulo, aberto, children }: { titulo: string; aberto?: boolean; children: ReactNode }) {
  return <details className="ca-mais" open={aberto}><summary>{titulo}</summary><div>{children}</div></details>;
}

export type Grande = { valor: string; rotulo: string; texto?: string };
export function Numeros({ xs }: { xs: Grande[] }) {
  return <ul className="ca-numeros">{xs.map((x) => <li key={x.rotulo}><b>{x.valor}</b><span>{x.rotulo}</span>{x.texto && <small>{x.texto}</small>}</li>)}</ul>;
}

// Cada ponto leva à linha dele na ficha, onde estão a fonte e o lápis de editar
export function Pontos({ itens }: { itens: Item[] }) {
  const { abrir } = useCasa();
  return (
    <ul className="ca-pontos">
      {itens.map(({ p, l, assunto, titulo, etiqueta, detalhe, quem }) => (
        <li key={`${p.chave} ${p.titulo}`}>
          <Etiqueta s={p.grupo}>{etiqueta}</Etiqueta>
          <div><button type="button" onClick={() => abrir({ assunto, linha: l.id })}>{titulo}</button>{detalhe && <p>{detalhe}</p>}</div>
          {quem && <span className="ca-quem"><span className="cs-oculto">Quem resolve: </span>{quem}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Linhas({ linhas, semSecao }: { linhas: Linha[]; semSecao?: boolean }) {
  const { ficha, podeEditar, editarLinha } = useCasa();
  return (
    <div className={`ca-linhas${podeEditar ? " fc-edita" : ""}`}>
      {(semSecao ? [["", linhas] as [string, Linha[]]] : porSecao(linhas)).map(([secao, ls], i) => (
        <div className="fc-secao" key={`${i} ${secao}`}>{secao && <h3><T>{secao}</T></h3>}<dl>{ls.map((l) => <LinhaDaFicha key={l.id} l={l} ficha={ficha} aoEditar={editarLinha(l)} />)}</dl></div>
      ))}
    </div>
  );
}
