"use client";
import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { jaDito } from "@/lib/casas/ficha";
import { diaCurto, dia, semAcento } from "@/lib/casas/formato";
import type { Ficha, Linha } from "@/lib/casas/tipos";
import { Copiar, Etiqueta, Ponto } from "../ui";

// ---------- texto com as palavras da busca marcadas ----------

export const Termos = createContext<string[]>([]);

export function T({ children: texto }: { children: string }) {
  const termos = useContext(Termos).filter((t) => t.length > 1), plano = semAcento(texto);
  if (!termos.length || plano.length !== texto.length) return texto;
  // Número vale com ou sem os pontos (CNPJ, inscrição), como na busca
  const partes = [...termos].sort((a, b) => b.length - a.length).map((t) => {
    const d = t.replace(/\D/g, "");
    return d.length >= 3 && /^[\d.\-/]+$/.test(t) ? [...d].join("[.\\-/]?") : t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const saida: ReactNode[] = [];
  let fim = 0;
  for (const m of plano.matchAll(new RegExp(partes.join("|"), "g"))) {
    saida.push(texto.slice(fim, m.index), <mark key={m.index}>{texto.slice(m.index, m.index + m[0].length)}</mark>);
    fim = m.index + m[0].length;
  }
  return <>{saida}{texto.slice(fim)}</>;
}

// ---------- uma linha da ficha: campo | valor, detalhe e quem resolve | fonte e data ----------

export const idDaLinha = (id: string) => `fc-linha-${id}`;

const PAGINA: Record<string, string> = {
  "/receita": "Fiscal do grupo", "/notas": "Notas fiscais", "/certificados": "Certificados digitais", "/escala": "Escala", "/esocial": "RH",
  "/vendas": "Vendas", "/cardapios": "Menus", "/integracoes": "Integrações",
};
const nomeDaPagina = (caminho: string) => PAGINA[caminho] ?? "Abrir a página";

function Pessoa() {
  return <svg className="fc-pessoa" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="5.3" r="2.6" /><path d="M3 13.6c.4-2.7 2.4-4.2 5-4.2s4.6 1.5 5 4.2" /></svg>;
}

export function Destino({ para, className, children }: { para: string; className?: string; children: ReactNode }) {
  if (para.startsWith("/")) return <Link href={para} className={className} prefetch={false}>{children}</Link>;
  return <a href={para} className={className} target="_blank" rel="noreferrer">{children}<span className="cs-oculto"> (abre em outra aba)</span></a>;
}

// As linhas seguidas da mesma seção, juntas
export function porSecao(linhas: Linha[]): [string, Linha[]][] {
  const secoes: [string, Linha[]][] = [];
  for (const l of linhas) {
    const s = l.secao ?? "", ultima = secoes.at(-1);
    if (ultima && ultima[0] === s) ultima[1].push(l); else secoes.push([s, [l]]);
  }
  return secoes;
}

export default function LinhaDaFicha({ l, ficha, aoEditar, noPapel }: { l: Linha; ficha: Ficha; aoEditar?: () => void; noPapel?: boolean }) {
  const buscando = useContext(Termos).length > 0, sistema = l.capitulo === "sistemas", aberta = l.pendencias.length > 0;
  return (
    <div className={`fc-linha${sistema ? " fc-sistema" : ""}`} id={noPapel ? undefined : idDaLinha(l.id)} tabIndex={-1}>
      <dt>
        {(aberta || sistema) && <Ponto s={l.situacao} />}
        <T>{l.rotulo}</T>
        {l.interno && <small>só administradores e equipe central veem</small>}
      </dt>
      <dd className="fc-valor">
        <Valor l={l} ficha={ficha} />
        {l.quem && <p className="fc-quem"><Pessoa /><span><span className="cs-oculto">{aberta ? "Quem resolve: " : "Responsável: "}</span><T>{l.quem}</T></span></p>}
        {l.mais && (noPapel || buscando ? <p className="fc-mais"><T>{l.mais}</T></p> : <details className="fc-saber"><summary>Saber mais<span className="cs-oculto"> sobre {l.rotulo}</span></summary><p className="fc-mais">{l.mais}</p></details>)}
      </dd>
      <dd className="fc-fonte"><Fonte l={l} />{aoEditar && !l.valor && <button type="button" className="fc-preencher" onClick={aoEditar}>Preencher<span className="cs-oculto"> {l.rotulo}</span></button>}</dd>
      {aoEditar && l.valor && (
        <dd className="fc-lapis">
          <button type="button" onClick={aoEditar} aria-label={`Editar ${l.rotulo}`} title="Editar">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="m10.7 2.8 2.5 2.5L5.8 12.7l-3.3.8.8-3.3zM9.2 4.3l2.5 2.5" /></svg>
          </button>
        </dd>
      )}
    </div>
  );
}

function Fonte({ l }: { l: Linha }) {
  if (l.capitulo === "sistemas") return null;
  // O link dos menus é o próprio valor; nos outros, a fonte leva para onde aquilo vive
  const para = l.link && !ehEndereco(l) ? l.link : null, nome = l.fonte ?? (para ? nomeDaPagina(para) : null);
  return (<>
    {nome && <span>{para ? <Destino para={para}><T>{nome}</T></Destino> : <T>{nome}</T>}</span>}
    {l.data && !nome?.includes(dia(l.data)) && <time dateTime={l.data}><T>{dia(l.data)}</T></time>}
  </>);
}

const ehEndereco = (l: Linha) => !!l.link?.startsWith("http") && !!l.valor && (l.valor.startsWith("@") || l.link.endsWith(l.valor));

function Valor({ l, ficha }: { l: Linha; ficha: Ficha }) {
  const etiqueta = l.etiqueta && !jaDito(l) && <Etiqueta s={l.situacao}>{l.etiqueta}</Etiqueta>;
  // Sem valor, o que se sabe sobe para o lugar dele
  if (!l.valor) return <p className="fc-v fc-sem"><T>{l.detalhe ?? "Ainda não foi informado."}</T> {etiqueta}</p>;
  const linhas = l.valor.split("\n"), pares = linhas.length > 1 && linhas.map((x) => /^(.{2,40}?): (.+)$/.exec(x));
  // Anotação comprida: um parágrafo por linha, com ou sem assunto na frente
  const corridos = !!pares && linhas.some((x) => x.length > 80);
  const gente = l.id.startsWith("equipe:setor:") && l.detalhe, feriados = l.id === "feriados:lista" && ficha.feriados?.lista;
  return (<>
    {pares && (corridos || pares.every((x) => x)) ? (
      <>{etiqueta && <p className="fc-v">{etiqueta}</p>}<ul className={`fc-pares${corridos ? " fc-corridos" : ""}`}>{pares.map((x, i) => <li key={i}>{x && <b><T>{x[1]}</T>{corridos && ": "}</b>}<span><T>{x ? x[2] : linhas[i]}</T></span></li>)}</ul></>
    ) : (
      <p className={`fc-v${l.valor.length > 110 ? " fc-longo" : ""}`}>
        {ehEndereco(l) ? <Destino para={l.link!}><T>{l.valor}</T></Destino> : <span><T>{l.valor}</T></span>}
        {etiqueta && <> {etiqueta}</>}
        {l.copiar && <> <Copiar texto={l.copiar} /></>}
      </p>
    )}
    {gente ? <Gente texto={gente} /> : feriados ? <Feriados lista={feriados} /> : l.detalhe && <p className={`fc-det${l.pendencias.length ? " fc-fazer" : ""}`}><T>{l.detalhe}</T></p>}
  </>);
}

// "Fulana de Tal (Garçom), Beltrano (Vigia, porta)." em colunas
export function Gente({ texto }: { texto: string }) {
  return (
    <ul className="fc-gente">
      {texto.replace(/\.$/, "").split(/, (?![^(]*\))/).map((p, i) => {
        const [, nome, cargo] = /^(.*?)(?: \((.+)\))?$/.exec(p)!;
        return <li key={`${i} ${nome}`}><T>{nome}</T>{cargo && <small><T>{cargo}</T></small>}</li>;
      })}
    </ul>
  );
}

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const DE_ONDE: Record<string, string> = { estadual: "do estado", municipal: "da cidade", convencao: "da convenção" };
function Feriados({ lista }: { lista: NonNullable<Ficha["feriados"]>["lista"] }) {
  return (
    <ul className="fc-feriados">
      {lista.map((x) => (
        <li key={x.dia}>
          <b><T>{diaCurto(x.dia)}</T></b><em>{SEMANA[new Date(`${x.dia}T12:00:00Z`).getUTCDay()]}</em>
          <span><T>{x.nome}</T>{DE_ONDE[x.esfera] && <small> {DE_ONDE[x.esfera]}</small>}</span>
        </li>
      ))}
    </ul>
  );
}
