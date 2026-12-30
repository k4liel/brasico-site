"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ASSUNTOS, assuntoDa, curto, repartir, type Assunto } from "@/lib/casas/assuntos";
import { achou, quemResolve, termosDe } from "@/lib/casas/ficha";
import { pl } from "@/lib/casas/formato";
import type { Ficha, Linha } from "@/lib/casas/tipos";
import { Corpo } from "./Assuntos";
import Editar, { type Alvo } from "./Editar";
import { idDaLinha, Termos } from "./ficha/Linha";
import { DaCasa, Linhas, type Casa } from "./pecas";
import Resumo from "./Resumo";
import { abrirNoHistorico } from "./saida";
import { aVista, cliqueComum, type Gravar, type Ir } from "./ui";

// Dentro da casa: a busca e os assuntos à esquerda, e o assunto aberto (ou o que a busca achou) à direita.

export default function Conteudo({ ficha, linhas, ir, link, aoAbrir, aoFiltrar, podeEditar, gravar, reler, children }: {
  ficha: Ficha; linhas: Linha[]; ir: Ir; link: (a: Assunto) => string; aoAbrir: (ir: Ir) => void; aoFiltrar: (quem: string | null) => void;
  podeEditar: boolean; gravar: Gravar; reler: () => void; children: ReactNode;
}) {
  const [busca, setBusca] = useState(""), [editando, setEditando] = useState<Alvo | null>(null), [salvo, setSalvo] = useState<string | null>(null);
  const folha = useRef<HTMLElement>(null), caixa = useRef<HTMLInputElement>(null), menu = useRef<HTMLUListElement>(null);
  const partes = useMemo(() => repartir(ficha, linhas), [ficha, linhas]);
  const termos = useMemo(() => termosDe(busca), [busca]);
  const nomes = useMemo(() => quemResolve(linhas).map((q) => q.nome), [linhas]);
  const { assunto } = ir;

  useEffect(() => { aVista(menu.current); }, [assunto]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("[role=dialog]") || (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      caixa.current?.focus();
      caixa.current?.select();
    };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, []);

  // Clicou num ponto do Resumo: abre o assunto já na linha dele, mesmo que ela esteja numa parte recolhida
  useLayoutEffect(() => {
    const el = ir.linha ? mostrar(ir.linha) : null;
    return el ? piscar(el) : undefined;
  }, [ir]);
  const jaAbriu = useRef(false);
  useEffect(() => {
    // Trocou de assunto: quem usa o teclado ou leitor de tela continua a partir do título novo
    if (jaAbriu.current && !ir.linha && !folha.current?.contains(document.activeElement)) folha.current?.querySelector("h1")?.focus({ preventScroll: true });
    jaAbriu.current = true;
  }, [assunto, ir.linha]);
  const abrir = useCallback((para: Ir) => { setBusca(""); aoAbrir(para); }, [aoAbrir]);

  // ---------- editar ----------
  const volta = useRef<{ botao: Element | null; linha: string | null }>({ botao: null, linha: null });
  // A gaveta entra no histórico: o Voltar do celular fecha só ela (ver Editar)
  const editar = useCallback((alvo: Alvo, linha: string | null) => {
    abrirNoHistorico();
    volta.current = { botao: document.activeElement, linha };
    setSalvo(null);
    setEditando(alvo);
  }, []);
  useEffect(() => {
    if (editando) return;
    const { botao, linha } = volta.current;
    volta.current = { botao: null, linha: null };
    const el = salvo && linha ? document.getElementById(idDaLinha(linha)) : null;
    if (el) { el.focus({ preventScroll: true }); return piscar(el); }
    if (botao instanceof HTMLElement && botao.isConnected) botao.focus({ preventScroll: true });
  }, [editando, salvo]);
  useEffect(() => {
    if (!salvo) return;
    const t = setTimeout(() => setSalvo(null), 5000);
    return () => clearTimeout(t);
  }, [salvo]);

  const casa = useMemo<Casa>(() => ({
    ficha, linhas, partes, podeEditar, abrir, editar, reler, avisar: setSalvo,
    editarLinha: (l) => {
      const alvo = podeEditar ? alvoDa(ficha, l) : null;
      return alvo ? () => editar(alvo, l.id) : undefined;
    },
  }), [ficha, linhas, partes, podeEditar, abrir, editar, reler]);

  const temAssunto = (a: Assunto) => a === "resumo" || linhas.some((l) => assuntoDa(l) === a);
  const achadas = termos.length ? linhas.filter((l) => achou(l, termos)) : [];

  return (
    <DaCasa.Provider value={casa}>
      <div className="ca-grade fc">
        <div className="ca-lado">
          <div className="ca-busca">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="7" cy="7" r="4.3" /><path d="m10.3 10.3 3.2 3.2" /></svg>
            <input ref={caixa} type="search" value={busca} placeholder="Buscar nesta casa" aria-label="Buscar nesta casa" aria-keyshortcuts="/" autoComplete="off" spellCheck={false} enterKeyHint="search"
              onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setBusca(""); } if (e.key === "Enter") e.currentTarget.blur(); }} />
            {busca && <button type="button" onClick={() => { setBusca(""); caixa.current?.focus(); }} aria-label="Limpar a busca">×</button>}
          </div>
          <nav aria-label="Assuntos da casa">
            <ul className="ca-menu" ref={menu}>
              {ASSUNTOS.filter((a) => temAssunto(a.id)).map((a) => (
                <li key={a.id}>
                  <a href={link(a.id)} aria-current={a.id === assunto ? "page" : undefined} onClick={(e) => { if (cliqueComum(e)) { e.preventDefault(); abrir({ assunto: a.id }); } }}>
                    <b>{a.nome}</b><span>{curto(a.id, ficha, linhas, partes)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="ca-coluna">
          <section className="ca-folha cs-corpo" ref={folha} key={termos.length ? "busca" : assunto}>
            {termos.length ? (
              <Termos.Provider value={termos}><Achadas linhas={achadas} busca={busca.trim()} limpar={() => setBusca("")} /></Termos.Provider>
            ) : assunto === "resumo" || !temAssunto(assunto) ? <Resumo quem={ir.quem ?? null} aoFiltrar={aoFiltrar} /> : <Corpo assunto={assunto} />}
          </section>
          <footer className="ca-pe">{children}</footer>
        </div>
        {salvo && <p className="fc-salvo" role="status">Salvo: {salvo}</p>}
        {editando && <Editar ficha={ficha} nomeCasa={ficha.cadastro?.nome ?? ficha.unidade} alvo={editando} nomes={nomes} gravar={gravar} aoFechar={(nome) => { setEditando(null); if (nome) setSalvo(nome); }} />}
      </div>
    </DaCasa.Provider>
  );
}

function Achadas({ linhas, busca, limpar }: { linhas: Linha[]; busca: string; limpar: () => void }) {
  return (<>
    <h1>Busca</h1>
    <p className="ca-frase" role="status">{linhas.length ? `${pl(linhas.length, "resultado", "resultados")} para “${busca}”.` : `Nada encontrado para “${busca}”. Confira como está escrito ou tente outra palavra.`}</p>
    <button type="button" className="cs-botao" onClick={limpar}>Limpar a busca</button>
    {ASSUNTOS.map((a) => {
      const daqui = linhas.filter((l) => assuntoDa(l) === a.id);
      return daqui.length > 0 && <section className="ca-bloco" key={a.id}><h2>{a.nome}</h2><Linhas linhas={daqui} semSecao /></section>;
    })}
  </>);
}

// O que a gaveta edita: o dado digitado, a licença ou a certidão daquela linha
function alvoDa(f: Ficha, l: Linha): Alvo | null {
  const dado = l.campo && f.dados?.find((d) => d.campo === l.campo);
  if (dado) return { dado };
  if (l.licencaId === undefined) return null;
  const lista = l.id.startsWith("licenca:") ? f.licencas?.onde_se_edita === "ficha" && f.licencas.lista : f.fiscal?.certidoes;
  const achada = lista && lista.find((x) => x.id === l.licencaId && !x.automatica);
  return achada ? { licenca: achada } : null;
}

function mostrar(linha: string): HTMLElement | null {
  const el = document.getElementById(idDaLinha(linha));
  if (!el) return null;
  for (let d = el.closest("details"); d; d = d.parentElement!.closest("details")) d.open = true;
  el.scrollIntoView({ block: "center", behavior: "instant" });
  el.focus({ preventScroll: true });
  return el;
}

function piscar(el: HTMLElement) {
  el.classList.remove("fc-pisca");
  void el.offsetWidth; // recomeça a animação quando é a mesma linha
  el.classList.add("fc-pisca");
  const t = setTimeout(() => el.classList.remove("fc-pisca"), 1800);
  return () => { clearTimeout(t); el.classList.remove("fc-pisca"); };
}
