"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ASSUNTO_DO_CAPITULO, ASSUNTOS, type Assunto } from "@/lib/casas/assuntos";
import { montarLinhas } from "@/lib/casas/ficha";
import { diaCurto, hora, juntar, maiuscula, soDia } from "@/lib/casas/formato";
import type { Capitulo, CasaResumo, Ficha } from "@/lib/casas/tipos";
import Conteudo from "./Conteudo";
import { comDado, comLicenca, useDados, type Previa } from "./dados";
import NoPapel from "./NoPapel";
import { aVista, cliqueComum, type Gravar, type Ir } from "./ui";

// Página Casas: as casas em abas no alto e, dentro da casa, um assunto de cada vez (Conteudo).

type Onde = Ir & { casa: string | null };
export type Inicio = { casa?: string; assunto?: string; quem?: string };

const MIN = 60_000;
const VELHA = 5 * MIN; // trocar de casa relê a ficha guardada há mais tempo que isto
const DE_VOLTA = 10 * MIN; // e voltar para a aba, há mais tempo que isto (o banco é pequeno: nada de reler a cada minuto)
const MEMORIA = "brasico-casas";

// ---------- endereço: /casas/<casa>?assunto=<assunto>&quem=<quem> ----------

const lerAssunto = (a?: string | null): Assunto => ASSUNTOS.find((x) => x.id === a)?.id ?? "resumo";
// Quem resolve só existe no Resumo
const montarOnde = (casa: string | null, assunto: Assunto, quem?: string | null, linha?: string | null): Onde =>
  ({ casa, assunto, ...(quem && assunto === "resumo" ? { quem } : {}), ...(linha ? { linha } : {}) });

function lerEndereco(base: string): Onde {
  const q = new URLSearchParams(location.search), casa = location.pathname.slice(base.length).split("/")[1] || null;
  // Endereço guardado da página antiga: /casas/<casa>?ver=ficha#<capitulo>
  const antigo = ASSUNTO_DO_CAPITULO[location.hash.slice(1) as Capitulo];
  // a linha vai no histórico do navegador, e não no endereço, porque algumas chaves levam o CNPJ
  return montarOnde(casa, q.has("assunto") ? lerAssunto(q.get("assunto")) : antigo ?? "resumo", q.get("quem"), history.state?.casasLinha);
}

function endereco(base: string, o: Onde): string {
  const q = new URLSearchParams();
  if (o.assunto !== "resumo") q.set("assunto", o.assunto);
  if (o.quem) q.set("quem", o.quem);
  return `${base}${o.casa ? `/${o.casa}` : ""}${q.size ? `?${q}` : ""}`;
}

function lembrar(casa: string) {
  try { localStorage.setItem(MEMORIA, JSON.stringify({ casa })); } catch {}
}
function lembrada(): string | null {
  try { return JSON.parse(localStorage.getItem(MEMORIA) ?? "{}")?.casa ?? null; } catch { return null; }
}

// Os botões do assunto aberto, na ordem da tela
const botoes = () => [...document.querySelectorAll(".cs-corpo :is(button, a, summary)")];
// ---------- a página ----------

export default function Casas({ inicio, base = "/casas", previa }: { inicio?: Inicio; base?: string; previa?: Previa }) {
  const { origem, lista, guardadas, lerLista, lerFicha, salvar } = useDados(previa);
  const [onde, setOnde] = useState<Onde>(() => montarOnde(inicio?.casa ?? null, lerAssunto(inicio?.assunto), inicio?.quem));
  const [leuEndereco, setLeuEndereco] = useState(false); // a casa lembrada só existe no navegador
  const daMemoria = useRef(false); // a casa veio do aparelho, não do endereço: se não existir mais, abre outra sem reclamar
  const rolar = useRef<number | null>(null), focar = useRef(-1); // o Voltar devolve a altura e o botão de onde a pessoa saiu

  const abertas = useMemo(() => lista.casas?.filter((c) => c.situacao !== "encerrada"), [lista.casas]);
  const { casa } = onde;
  const resumo = lista.casas?.find((c) => c.id === casa);
  const guardada = casa ? guardadas[casa] : undefined;
  const ficha = guardada?.ficha;
  const naoExiste = !!casa && !ficha && (lista.casas ? !resumo : guardada?.erro === "acesso");

  const mudar = useCallback((novo: Onde, modo: "push" | "replace") => {
    // Só dados nossos: o Next completa com os dele e fica sabendo do endereço novo
    if (modo === "push") history.replaceState({ casasLinha: history.state?.casasLinha, casasRola: scrollY, casasFoco: botoes().indexOf(document.activeElement!) }, "");
    history[modo === "push" ? "pushState" : "replaceState"]({ casasLinha: novo.linha }, "", endereco(base, novo));
    setOnde(novo);
  }, [base]);

  useEffect(() => {
    const o = lerEndereco(base), casaLembrada = o.casa ? null : lembrada();
    if (casaLembrada) { daMemoria.current = true; mudar({ ...o, casa: casaLembrada }, "replace"); } else setOnde(o);
    setLeuEndereco(true);
    lerLista();
    const voltar = () => { rolar.current = history.state?.casasRola ?? null; focar.current = history.state?.casasFoco ?? -1; setOnde(lerEndereco(base)); };
    addEventListener("popstate", voltar);
    return () => removeEventListener("popstate", voltar);
  }, [base, mudar, lerLista]);

  // Sem casa no endereço nem no aparelho: a primeira aberta
  useEffect(() => {
    if (!leuEndereco || !abertas?.length || (casa && !(daMemoria.current && naoExiste))) return;
    daMemoria.current = false;
    mudar({ ...onde, casa: abertas[0].id }, "replace");
  }, [leuEndereco, abertas, casa, naoExiste, onde, mudar]);

  const agora = useRef({ casa, guardadas, lista });
  agora.current = { casa, guardadas, lista };
  useEffect(() => {
    if (!casa || previa) return;
    const { guardadas: g, lista: l } = agora.current;
    if (l.casas && !l.casas.some((c) => c.id === casa)) return;
    if (Date.now() - (g[casa]?.em ?? 0) > VELHA) lerFicha(casa);
  }, [casa, previa, lerFicha]);

  useEffect(() => {
    if (previa) return;
    const f = () => {
      const { casa: c, guardadas: g, lista: l } = agora.current;
      if (document.visibilityState !== "visible") return;
      if (c && g[c]?.ficha && Date.now() - g[c].em > DE_VOLTA) lerFicha(c);
      if (l.casas && Date.now() - l.em > DE_VOLTA) lerLista();
    };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [previa, lerFicha, lerLista]);

  const nome = ficha?.cadastro?.nome ?? resumo?.nome;
  useEffect(() => { if (nome && casa) lembrar(casa); }, [nome, casa]);
  // O nome da casa na aba do navegador. Ao abrir a página, o Next escreve o título geral depois do nosso: aí vale o da casa
  useLayoutEffect(() => {
    const certo = nome ? `${nome} | Brasico` : "Casas | Brasico";
    const por = () => { if (document.title !== certo) document.title = certo; };
    por();
    const obs = new MutationObserver(por);
    obs.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, [nome]);

  // Voltar do navegador devolve a altura da página em que a pessoa estava; trocar de casa ou de assunto começa do alto
  useLayoutEffect(() => {
    if (rolar.current === null) return;
    scrollTo({ top: rolar.current, behavior: "instant" });
    rolar.current = null;
    if (focar.current >= 0) (botoes()[focar.current] as HTMLElement | undefined)?.focus({ preventScroll: true });
    focar.current = -1;
  }, [onde]);

  // Quem manda imprimir, de qualquer assunto, recebe a ficha inteira, que é feita para o papel
  const [noPapel, setNoPapel] = useState(false);
  useEffect(() => {
    const antes = () => flushSync(() => setNoPapel(true)), depois = () => setNoPapel(false);
    addEventListener("beforeprint", antes);
    addEventListener("afterprint", depois);
    return () => { removeEventListener("beforeprint", antes); removeEventListener("afterprint", depois); };
  }, []);

  // O assunto aberto continua valendo na outra casa: dá para comparar as vendas de uma com as da outra
  const naCasa = (id: string): Onde => montarOnde(id, onde.assunto);
  const trocarCasa = (id: string) => { if (id === casa) return; rolar.current = 0; mudar(naCasa(id), "push"); };
  const abrir = useCallback((ir: Ir) => { if (!ir.linha) rolar.current = 0; mudar(montarOnde(onde.casa, ir.assunto, ir.quem, ir.linha), "push"); }, [onde.casa, mudar]);
  const filtrar = useCallback((quem: string | null) => mudar(montarOnde(onde.casa, "resumo", quem), "replace"), [onde.casa, mudar]);

  const linhas = useMemo(() => (ficha ? montarLinhas(ficha) : []), [ficha]);
  const gravar = useMemo<Gravar>(() => ({
    dado: (campo, d) => salvar(casa!, origem.dado(casa!, campo, d), (f) => comDado(f, campo, d)),
    licenca: (dados, id) => salvar(casa!, origem.licenca(casa!, dados, id), (f) => comLicenca(f, dados, id)),
  }), [origem, casa, salvar]);
  const reler = useCallback(() => { if (casa && !previa) lerFicha(casa, true); }, [casa, previa, lerFicha]);
  const atualizar = () => { if (casa && !previa) { lerFicha(casa, true); lerLista(); } };

  if (lista.casas && !lista.casas.length && !ficha) return (
    <main className="casas">
      <Recado titulo="Nenhuma casa para mostrar" texto="O seu login ainda não está ligado a nenhuma casa. Peça a um administrador do Brasico para liberar." />
    </main>
  );
  if (lista.erro && !lista.casas && !ficha && !guardada?.lendo) return (
    <main className="casas">
      <Recado titulo="Não deu para ler as casas agora" texto="Pode ser a internet ou o Brasico ocupado. Nada foi perdido.">
        <button type="button" className="cs-botao cs-cheio" onClick={() => { lerLista(); if (casa) lerFicha(casa); }}>Tentar de novo</button>
      </Recado>
    </main>
  );

  return (
    <main className="casas">
      {(!abertas || abertas.length > 1) && !(lista.erro && !lista.casas) && <Abas casas={abertas ?? null} atual={casa} link={(id) => endereco(base, naCasa(id))} trocar={trocarCasa} />}
      {lista.erro && <p className="cs-aviso" role="status">Não deu para ler a lista das casas agora. <button type="button" className="cs-link" onClick={lerLista}>Tentar de novo</button></p>}

      {naoExiste ? (
        <Recado titulo="Esta casa não está na sua lista" texto="O endereço pode estar errado, ou o seu login não enxerga esta casa.">
          {abertas?.[0] && <button type="button" className="cs-botao cs-cheio" onClick={() => trocarCasa(abertas[0].id)}>Abrir {abertas[0].nome}</button>}
        </Recado>
      ) : (<>
        {ficha && guardada?.erro && !guardada.lendo && (
          <p className="cs-aviso" role="status">{guardada.salvou ? "O que você salvou está guardado, mas não deu para atualizar o resto agora. O resto é" : "Não deu para atualizar agora. Estes são os dados"} de {diaCurto(ficha.gerada_em)} às {hora(ficha.gerada_em)}. <button type="button" className="cs-link" onClick={atualizar}>Tentar de novo</button></p>
        )}
        {!!ficha?.avisos.length && <NaoLidas avisos={ficha.avisos} />}

        {ficha ? (<>
          <Conteudo key={ficha.unidade} ficha={ficha} linhas={linhas} ir={onde} link={(assunto) => endereco(base, montarOnde(casa, assunto))} aoAbrir={abrir} aoFiltrar={filtrar} podeEditar={ficha.papel === "administrador"} gravar={gravar} reler={reler}>
            <span>{guardada?.lendo ? "Atualizando…" : textoLida(ficha.gerada_em)}</span>
            <button type="button" className="cs-link" onClick={atualizar} disabled={guardada?.lendo}>Atualizar</button>
            <button type="button" className="cs-link" onClick={() => print()}>Imprimir a ficha inteira</button>
          </Conteudo>
          {noPapel && <NoPapel ficha={ficha} linhas={linhas} />}
        </>) : guardada?.erro && !guardada.lendo ? (
          <Recado titulo="Não deu para ler esta casa agora" texto="Pode ser a internet ou o Brasico ocupado. Nada foi perdido.">
            <button type="button" className="cs-botao cs-cheio" onClick={() => lerFicha(casa!)}>Tentar de novo</button>
          </Recado>
        ) : <Esqueleto nome={nome} />}
      </>)}
    </main>
  );
}

// ---------- peças ----------

function Abas({ casas, atual, link, trocar }: { casas: CasaResumo[] | null; atual: string | null; link: (id: string) => string; trocar: (id: string) => void }) {
  const lista = useRef<HTMLUListElement>(null);
  // No celular as abas rolam de lado: a casa aberta fica sempre à vista (sem mexer na altura da página)
  useEffect(() => { aVista(lista.current); }, [atual, casas?.length]);
  return (
    <nav className="cs-abas" aria-label="Escolher a casa" aria-busy={!casas}>
      <ul ref={lista}>
        {!casas ? [0, 1, 2, 3, 4].map((i) => <li key={i} className="cs-osso" />) : casas.map((c) => (
          <li key={c.id}><a href={link(c.id)} aria-current={c.id === atual ? "page" : undefined} onClick={(e) => { if (cliqueComum(e)) { e.preventDefault(); trocar(c.id); } }}>{c.nome}</a></li>
        ))}
      </ul>
    </nav>
  );
}

function textoLida(iso: string): string {
  return soDia(iso) === soDia(new Date().toISOString()) ? `Atualizado às ${hora(iso)}` : `Atualizado em ${diaCurto(iso)} às ${hora(iso)}`;
}

const BLOCO: Record<string, string> = {
  cadastro: "Identidade", empresas: "Empresa e sócios", fiscal: "Situação fiscal", licencas: "Licenças", dados: "Dados da casa", convencao: "Convenção coletiva",
  feriados: "Feriados", equipe: "Equipe", vendas: "Vendas", avaliacoes: "Avaliações", menus: "Menus", sistemas: "Sistemas ligados", pendencias: "Pendências",
};

function NaoLidas({ avisos }: { avisos: Ficha["avisos"] }) {
  const nomes = juntar(avisos.map((a) => BLOCO[a.bloco] ?? maiuscula(a.bloco)));
  const detalhes = avisos.filter((a) => a.detalhe);
  return (
    <div className="cs-aviso" role="status">
      <p>{avisos.length === 1 ? "Esta parte não pôde ser lida agora" : "Estas partes não puderam ser lidas agora"}: <b>{nomes}</b>. O resto foi lido normalmente.</p>
      {detalhes.length > 0 && (
        <details><summary>Detalhe técnico</summary>{detalhes.map((a) => <p key={a.bloco}><b>{BLOCO[a.bloco] ?? a.bloco}</b>: {a.detalhe}</p>)}</details>
      )}
    </div>
  );
}

function Recado({ titulo, texto, children }: { titulo: string; texto: string; children?: ReactNode }) {
  return <section className="cs-recado" role="status"><h1>{titulo}</h1><p>{texto}</p>{children}</section>;
}

// No formato da página, para nada pular quando os dados chegam
function Esqueleto({ nome }: { nome?: string }) {
  return (
    <div className="ca-grade">
      <span className="cs-oculto" role="status">{nome ? `Lendo ${nome}` : "Lendo as casas"}</span>
      <div className="cs-esq-menu">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="cs-osso" />)}</div>
      <span className="cs-osso cs-esq-folha" />
    </div>
  );
}
