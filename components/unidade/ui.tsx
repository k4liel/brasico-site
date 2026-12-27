"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { reais } from "@/lib/unidade/formato";
import type { Leitura } from "./contexto";

export const IC = {
  busca: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4", lua: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  sol: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M4.5 4.5l1.4 1.4M18.1 18.1l1.4 1.4M2.5 12h2M19.5 12h2M4.5 19.5l1.4-1.4M18.1 5.9l1.4-1.4",
  pessoa: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6", x: "M6 6l12 12M18 6L6 18", pontos: "M4 7h16M4 12h16M4 17h16",
  esq: "M14.5 6L8.5 12l6 6", dir: "M9.5 6l6 6-6 6", ok: "M5 12.5l4.5 4.5L19 7.5", papel: "M6 3h8l4 4v14H6zM14 3v4h4",
};
export const Icone = ({ d }: { d: string }) => <svg className="un-ic" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

export const Cabecalho = ({ titulo, texto, children }: { titulo: ReactNode; texto?: ReactNode; children?: ReactNode }) => (
  <div className="un-cab"><div><h2>{titulo}</h2>{texto && <p>{texto}</p>}</div>{children && <div className="un-acoes">{children}</div>}</div>
);
export const Bloco = ({ titulo, lado, children, classe = "" }: { titulo?: ReactNode; lado?: ReactNode; children: ReactNode; classe?: string }) => (
  <section className={`un-bloco ${classe}`}>{(titulo || lado) && <header><h3>{titulo}</h3>{lado}</header>}{children}</section>
);
/** Até 4 números numa faixa só */
export const Faixa = ({ itens }: { itens: { rotulo: string; valor: ReactNode; nota?: ReactNode; link?: { href: string; onClick: (e: React.MouseEvent) => void } }[] }) => (
  <div className="un-faixa" data-n={itens.length}>{itens.map((i) => {
    const c = <><span>{i.rotulo}</span><strong>{i.valor}</strong>{i.nota && <span>{i.nota}</span>}</>;
    return i.link ? <a key={i.rotulo} {...i.link}>{c}</a> : <div key={i.rotulo}>{c}</div>;
  })}</div>
);
/** Situação: bolinha com cor + palavra. Nunca a cor sozinha. */
export const Etiqueta = ({ s, children }: { s?: "ok" | "atencao" | "grave"; children: ReactNode }) => <span className={`un-tag${s ? ` t-${s}` : ""}`}>{children}</span>;
export function Seletor<T extends string>({ opcoes, valor, mudar, rotulo }: { opcoes: { id: T; nome: string }[]; valor: T; mudar: (v: T) => void; rotulo: string }) {
  return <div className="un-seg" role="group" aria-label={rotulo}>{opcoes.map((o) => <button type="button" key={o.id} aria-pressed={valor === o.id} onClick={() => mudar(o.id)}>{o.nome}</button>)}</div>;
}
export const Vazio = ({ titulo, children }: { titulo: string; children?: ReactNode }) => <div className="un-nada"><b>{titulo}</b>{children && <p>{children}</p>}</div>;

/** Enquanto lê: a forma da tela. Se falhar: o que houve, com o botão de tentar. Se há dados, mostra os dados com o aviso em cima. */
export function Estado<T>({ l, children }: { l: Leitura<T>; children: (d: T) => ReactNode }) {
  if (l.dados !== undefined) return <>{l.erro && <p className="un-aviso" role="status">Não deu para atualizar agora. O que está aqui é da última leitura. <button type="button" className="un-liga" onClick={l.reler}>Tentar de novo</button></p>}{children(l.dados)}</>;
  if (l.erro === "acesso") return <Vazio titulo="Seu acesso não inclui esta parte.">Se precisar dela, peça ao responsável pela unidade.</Vazio>;
  if (l.erro) return <Vazio titulo="Não deu para carregar agora."><button type="button" className="un-bt" onClick={l.reler}>Tentar de novo</button></Vazio>;
  return <div className="un-esq" aria-busy="true" aria-label="Carregando"><i /><i /><i /></div>;
}

/** Barras de um valor por dia. `destaque` = dia em dourado; clicar escolhe, se houver `escolher`. */
export function Barras({ dias, destaque, escolher }: { dias: { id: string; valor: number; rotulo: string; sub?: string; apagado?: boolean; titulo?: string }[]; destaque?: string; escolher?: (id: string) => void }) {
  const max = Math.max(...dias.map((d) => d.valor), 1);
  const muitas = dias.length > 8, cheio = dias.length > 14; // cheio: só o maior dia e o destacado levam o valor escrito
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => { if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth; }, [dias.length]); // no celular rola de lado, começando no último dia
  return (
    <ol ref={ref} className="un-barras" data-muitas={muitas || undefined} data-cheio={cheio || undefined}>{dias.map((d) => {
      const c = <><span className="v">{d.valor > 0 && (!cheio || d.valor === max || d.id === destaque) ? (muitas ? reais(d.valor).replace(/^R\$\s?/, "") : reais(d.valor)) : ""}</span><i style={{ height: `calc(var(--livre) * ${d.valor > 0 ? Math.max(d.valor / max, 0.03).toFixed(3) : 0})` }} /><span className="d"><b>{d.rotulo}</b>{d.sub && !cheio && <small>{d.sub}</small>}</span></>;
      const t = d.titulo ?? `${d.rotulo}: ${d.valor > 0 ? reais(d.valor) : "sem venda"}`;
      return <li key={d.id} className={`${d.id === destaque ? "on" : ""}${d.apagado ? " fora" : ""}`}>{escolher && d.valor > 0 ? <button type="button" onClick={() => escolher(d.id)} aria-pressed={d.id === destaque} aria-label={t} title={t}>{c}</button> : <div title={t}>{c}</div>}</li>;
    })}</ol>
  );
}

let voltando = false; // o passo da gaveta está sendo tirado do histórico por nós, não pela pessoa
const abertas = () => [...document.querySelectorAll<HTMLDialogElement>(".un-gaveta[open]")];

/** Painel lateral (no celular, sobe de baixo). <dialog>: Esc fecha, o foco fica dentro e volta para o botão.
 *  Tem um passo no histórico: o Voltar do celular fecha a gaveta, não a parte. Com algo escrito, tocar fora, Esc e Voltar perguntam antes. */
export function Gaveta({ titulo, sub, fechar, children }: { titulo: string; sub?: ReactNode; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const noFundo = useRef(false);
  const mexido = useRef<Element | null>(null), enviado = useRef(false); // o último campo mexido, e se já foi gravado
  const [sair, setSair] = useState(false);
  const pode = () => { // gravou e saiu da tela, ou gravou sem erro: não há o que perder
    if (!mexido.current?.isConnected || (enviado.current && !ref.current?.querySelector(".un-erro"))) return true;
    setSair(true);
    return false;
  };
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    document.body.style.overflow = "hidden";
    const passo = () => { if (!history.state?.unGaveta) { history.replaceState({ unRola: scrollY }, ""); history.pushState({ unGaveta: true }, ""); } };
    passo();
    const voltar = () => {
      if (history.state?.unGaveta || abertas().at(-1) !== d) return;
      if (voltando) { voltando = false; return passo(); } // abriu enquanto a anterior saía
      if (!pode()) return passo();
      d.close();
      if (abertas().length) passo();
    };
    addEventListener("popstate", voltar);
    return () => {
      document.body.style.overflow = "";
      removeEventListener("popstate", voltar);
      setTimeout(() => { // fechou sem o Voltar: tira o passo, se nenhuma outra abriu no lugar
        if (!history.state?.unGaveta || abertas().length) return;
        voltando = true;
        addEventListener("popstate", () => setTimeout(() => { voltando = false; }), { once: true });
        history.back();
      });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <dialog ref={ref} className="un-gaveta" aria-label={titulo} onClose={(e) => { if (e.target === e.currentTarget) fechar(); }} onCancel={(e) => { if (e.target === e.currentTarget && !pode()) e.preventDefault(); }}
      onPointerDown={(e) => { noFundo.current = e.target === e.currentTarget; }} onClick={(e) => { if (noFundo.current && e.target === e.currentTarget && pode()) ref.current?.close(); }}>
      <div className="un-gaveta-in">
        <header><div><h2>{titulo}</h2>{sub && <p>{sub}</p>}</div><button type="button" className="un-bt q" onClick={() => ref.current?.close()} aria-label="Fechar"><Icone d={IC.x} /></button></header>
        {sair && <div className="un-gaveta-sair" role="alert"><p>Fechar sem gravar? O que você escreveu pode se perder.</p><button type="button" className="un-bt" onClick={() => ref.current?.close()}>Fechar</button><button type="button" className="un-bt p" onClick={() => setSair(false)}>Continuar</button></div>}
        <div className="un-gaveta-corpo" onInput={(e) => { const t = e.target as HTMLInputElement; if (t.type !== "search") { mexido.current = t; enviado.current = false; } }} onSubmit={() => { enviado.current = true; setSair(false); }}>{children}</div>
      </div>
    </dialog>
  );
}
