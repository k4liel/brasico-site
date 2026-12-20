"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { contar, montarLinhas, partesDaConta } from "@/lib/casas/ficha";
import { diaCurto, hora, juntar, maiuscula, soDia } from "@/lib/casas/formato";
import { CAPITULOS, NOME_SITUACAO, type CasaResumo, type Ficha, type Grupo, type Licenca } from "@/lib/casas/tipos";
import FichaCompleta from "./FichaCompleta";
import Painel from "./Painel";
import { SemResposta, type DadoNovo, type Gravar, type Ir, type LicencaNova } from "./ui";

// Página Casas: a faixa das casas, o nome e o seletor Painel | Ficha completa, e a leitura dos dados para as duas visões.

type Ver = "painel" | "ficha";
type Onde = { casa: string | null; ver: Ver; ir: Ir | null };
type Guardada = { ficha?: Ficha; em: number; lendo: boolean; erro?: "acesso" | "leitura"; salvou?: boolean }; // salvou: gravou e ainda não releu
type ListaLida = { casas?: CasaResumo[]; em: number; erro: boolean };
export type Previa = { lista: CasaResumo[]; fichas: Record<string, Ficha> };
export type Inicio = { casa?: string; ver?: string; so?: string; quem?: string };

const MIN = 60_000;
const VELHA = 5 * MIN; // trocar de casa relê a ficha guardada há mais tempo que isto
const DE_VOLTA = 10 * MIN; // e voltar para a aba, há mais tempo que isto (o banco é pequeno: nada de reler a cada minuto)
const MEMORIA = "brasico-casas";

// ---------- leitura e gravação ----------

class ErroDeLeitura extends Error {
  constructor(texto: string, public acesso = false, public semResposta = false) { super(texto); }
}

async function pedir<T>(funcao: string, dados: object = {}): Promise<T> {
  const { data, error } = await createClient().rpc(funcao, dados).abortSignal(AbortSignal.timeout(30_000));
  if (!error) return data as T;
  // O banco explica em português o que recusou; o resto (rede, tempo esgotado) vem em inglês
  if (/permission denied|JWT/i.test(error.message)) throw new ErroDeLeitura("O seu acesso expirou. Recarregue a página e entre de novo.");
  if (error.code === "P0001" || error.code === "42501") throw new ErroDeLeitura(error.message, error.code === "42501");
  throw new ErroDeLeitura("Não deu para falar com o Brasico agora. Confira a internet e tente de novo.", false, !/^(PGRST\w+|[0-9A-Z]{5})$/.test(error.code ?? ""));
}
// Gravando, resposta que não chegou não quer dizer que não gravou
const gravando = (funcao: string, dados: object) => pedir(funcao, dados).then(() => {}, (e) => {
  throw e instanceof ErroDeLeitura && e.semResposta ? new SemResposta("Não deu para confirmar se salvou. Atualize a ficha e confira antes de tentar de novo.") : e;
});

const espera = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

function fonte(previa?: Previa) {
  if (previa) return {
    lista: async () => previa.lista,
    ficha: async (casa: string) => { const f = previa.fichas[casa]; if (!f) throw new ErroDeLeitura("Sem exemplo desta casa", true); return f; },
    dado: () => espera(500),
    licenca: () => espera(500),
  };
  return {
    lista: () => pedir<CasaResumo[]>("unidades_fichas_lista"),
    ficha: (casa: string) => pedir<Ficha>("unidade_ficha", { p_unidade: casa }),
    dado: (casa: string, campo: string, d: DadoNovo) => gravando("unidade_dado_salvar", {
      p_unidade: casa, p_campo: campo, p_valor: d.valor, p_situacao: d.situacao, p_fonte: d.fonte,
      p_conferido_em: d.conferido_em || null, p_quem_resolve: d.quem_resolve, p_interno: d.interno,
    }),
    licenca: (casa: string, dados: object, id: number | null) => gravando("unidade_licenca_salvar", { p_unidade: casa, p_dados: dados, p_id: id }),
  };
}

// O que acabou de ser gravado entra na ficha da tela na hora: se a releitura falhar, ninguém vê nem reedita o texto velho
const semVazio = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" ? null : v])) as T;
const comDado = (f: Ficha, campo: string, d: DadoNovo): Ficha => ({ ...f, dados: f.dados?.map((x) => (x.campo === campo ? { ...x, ...semVazio(d) } : x)) });
function comLicenca(f: Ficha, novos: LicencaNova, id: number | null): Ficha {
  const trocar = (ls: Licenca[]) => ls.map((l) => (id !== null && l.id === id && !l.automatica ? { ...l, ...semVazio(novos) } as Licenca : l));
  return { ...f, ...(f.licencas && { licencas: { ...f.licencas, lista: trocar(f.licencas.lista) } }), ...(f.fiscal && { fiscal: { ...f.fiscal, certidoes: trocar(f.fiscal.certidoes) } }) };
}

function useDados(previa?: Previa) {
  const origem = useMemo(() => fonte(previa), [previa]);
  const [lista, setLista] = useState<ListaLida>({ casas: previa?.lista, em: 0, erro: false });
  const [guardadas, setGuardadas] = useState<Record<string, Guardada>>(() =>
    Object.fromEntries(Object.entries(previa?.fichas ?? {}).map(([id, ficha]) => [id, { ficha, em: Infinity, lendo: false }])));
  const emCurso = useRef<Record<string, Promise<void>>>({});

  const lerLista = useCallback((): Promise<void> => (emCurso.current["*"] ??= origem.lista().then(
    (casas) => setLista({ casas: casas ?? [], em: Date.now(), erro: false }),
    () => setLista((l) => ({ ...l, erro: true })),
  ).finally(() => { delete emCurso.current["*"]; })), [origem]);

  // Cada resposta cai na casa que a pediu, mesmo que a pessoa já esteja em outra. `denovo` (depois de gravar, ou no
  // botão Atualizar) descarta a leitura em andamento, que pode ser de antes da mudança.
  const lerFicha = useCallback((casa: string, denovo = false): Promise<void> => {
    if (casa in emCurso.current && !denovo) return emCurso.current[casa];
    const mudar = (g: Partial<Guardada>) => setGuardadas((t) => ({ ...t, [casa]: { ...(t[casa] ?? { em: 0, lendo: false }), ...g } }));
    const aqui: Promise<void> = origem.ficha(casa).then(
      (ficha): Partial<Guardada> => ({ ficha, em: Date.now(), erro: undefined, salvou: false }),
      (e): Partial<Guardada> => ({ erro: e instanceof ErroDeLeitura && e.acesso ? "acesso" : "leitura" }),
    ).then((g) => {
      if (emCurso.current[casa] !== aqui) return;
      delete emCurso.current[casa];
      mudar({ ...g, lendo: false });
    });
    emCurso.current[casa] = aqui;
    mudar({ lendo: true });
    return aqui;
  }, [origem]);

  const salvar = useCallback(async (casa: string, gravacao: Promise<void>, mudar: (f: Ficha) => Ficha) => {
    await gravacao;
    setGuardadas((t) => (t[casa]?.ficha ? { ...t, [casa]: { ...t[casa], ficha: mudar(t[casa].ficha), salvou: !previa } } : t));
    if (!previa) lerFicha(casa, true);
  }, [previa, lerFicha]);

  return { origem, lista, guardadas, lerLista, lerFicha, salvar };
}

// ---------- endereço: /casas/<casa>?ver=ficha&so=<grupo>&quem=<quem>#<capitulo> ----------

function montarIr(so?: string | null, quem?: string | null, capitulo?: string | null, linha?: string | null): Ir | null {
  const ir: Ir = {};
  const c = CAPITULOS.find((x) => x.id === capitulo);
  if (c) ir.capitulo = c.id;
  if (linha) ir.linha = linha;
  if (so && Object.hasOwn(NOME_SITUACAO, so)) ir.grupo = so as Grupo | "ok";
  if (quem) ir.quem = quem;
  return Object.keys(ir).length ? ir : null;
}

// Filtro e capítulo só existem na Ficha: endereço com um deles abre a Ficha, mesmo sem ?ver=
const montarOnde = (casa: string | null, ver: string | null | undefined, ir: Ir | null): Onde => ({ casa, ver: ver === "ficha" || ir ? "ficha" : "painel", ir });

function lerEndereco(base: string): Onde {
  const q = new URLSearchParams(location.search);
  const casa = location.pathname.slice(base.length).split("/")[1] || null;
  // a linha vai no histórico do navegador, e não no endereço, porque algumas chaves levam o CNPJ
  return montarOnde(casa, q.get("ver"), montarIr(q.get("so"), q.get("quem"), location.hash.slice(1), history.state?.casasLinha));
}

function endereco(base: string, o: Onde): string {
  const q = new URLSearchParams();
  if (o.ver === "ficha") q.set("ver", "ficha");
  if (o.ver === "ficha" && o.ir?.grupo) q.set("so", o.ir.grupo);
  if (o.ver === "ficha" && o.ir?.quem) q.set("quem", o.ir.quem);
  const busca = q.size ? `?${q}` : "";
  return `${base}${o.casa ? `/${o.casa}` : ""}${busca}${o.ver === "ficha" && o.ir?.capitulo ? `#${o.ir.capitulo}` : ""}`;
}

function lembrar(o: Onde) {
  try { localStorage.setItem(MEMORIA, JSON.stringify({ casa: o.casa, ver: o.ver })); } catch {}
}
function lembrado(): { casa?: string; ver?: string } {
  try { return JSON.parse(localStorage.getItem(MEMORIA) ?? "{}") ?? {}; } catch { return {}; }
}

// Os botões da visão aberta, na ordem da tela
const botoes = () => [...document.querySelectorAll(".cs-corpo :is(button, a)")];

// ---------- a página ----------

export default function Casas({ inicio, base = "/casas", previa }: { inicio?: Inicio; base?: string; previa?: Previa }) {
  const { origem, lista, guardadas, lerLista, lerFicha, salvar } = useDados(previa);
  const [onde, setOnde] = useState<Onde>(() => montarOnde(inicio?.casa ?? null, inicio?.ver, montarIr(inicio?.so, inicio?.quem)));
  const [leuEndereco, setLeuEndereco] = useState(false); // o capítulo e a casa lembrada só existem no navegador
  const daMemoria = useRef(false); // a casa veio do aparelho, não do endereço: se não existir mais, abre outra sem reclamar
  const rolar = useRef<number | null>(null), focar = useRef(-1); // o Voltar devolve a altura e o botão de onde a pessoa saiu

  const abertas = useMemo(() => lista.casas?.filter((c) => c.situacao !== "encerrada"), [lista.casas]);
  const { casa, ver, ir } = onde;
  const resumo = lista.casas?.find((c) => c.id === casa);
  const guardada = casa ? guardadas[casa] : undefined;
  const ficha = guardada?.ficha;
  const naoExiste = !!casa && !ficha && (lista.casas ? !resumo : guardada?.erro === "acesso");

  const mudar = useCallback((novo: Onde, modo: "push" | "replace") => {
    // Só dados nossos: o Next completa com os dele e fica sabendo do endereço novo
    if (modo === "push") history.replaceState({ casasLinha: history.state?.casasLinha, casasRola: scrollY, casasFoco: botoes().indexOf(document.activeElement!) }, "");
    history[modo === "push" ? "pushState" : "replaceState"]({ casasLinha: novo.ir?.linha }, "", endereco(base, novo));
    setOnde(novo);
  }, [base]);

  useEffect(() => {
    const o = lerEndereco(base);
    if (!o.casa) {
      const m = lembrado();
      if (m.casa) { daMemoria.current = true; mudar(montarOnde(m.casa, o.ver === "ficha" ? "ficha" : m.ver, o.ir), "replace"); }
    } else setOnde(o);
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
  useEffect(() => { if (nome) lembrar({ casa, ver, ir: null }); }, [nome, casa, ver]);
  // O nome da casa na aba do navegador. Ao abrir a página, o Next escreve o título geral depois do nosso: aí vale o da casa
  useLayoutEffect(() => {
    const certo = nome ? `${nome} | Brasico` : "Casas | Brasico";
    const por = () => { if (document.title !== certo) document.title = certo; };
    por();
    const obs = new MutationObserver(por);
    obs.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, [nome]);

  // Voltar do navegador devolve a altura da página em que a pessoa estava; abrir outra casa começa do alto
  useLayoutEffect(() => {
    if (rolar.current === null) return;
    scrollTo({ top: rolar.current, behavior: "instant" });
    rolar.current = null;
    if (focar.current < 0) return;
    // Só depois que o Painel reparte os blocos nas colunas
    const n = focar.current, quadro = requestAnimationFrame(() => (botoes()[n] as HTMLElement | undefined)?.focus({ preventScroll: true }));
    focar.current = -1;
    return () => cancelAnimationFrame(quadro);
  }, [onde]);

  // Quem manda imprimir no Painel recebe a ficha, que é feita para o papel
  const [noPapel, setNoPapel] = useState(false);
  useEffect(() => {
    const antes = () => flushSync(() => setNoPapel(true)), depois = () => setNoPapel(false);
    addEventListener("beforeprint", antes);
    addEventListener("afterprint", depois);
    return () => { removeEventListener("beforeprint", antes); removeEventListener("afterprint", depois); };
  }, []);

  const trocarCasa = useCallback((id: string) => {
    if (id === onde.casa) return;
    rolar.current = 0;
    // o filtro de situação continua valendo na outra casa; quem resolve e a linha são só desta
    mudar({ casa: id, ver: onde.ver, ir: onde.ir?.grupo ? { grupo: onde.ir.grupo } : null }, "push");
  }, [onde, mudar]);
  const trocarVer = (v: Ver) => v !== ver && mudar({ casa, ver: v, ir: null }, "push");
  const aoAbrir = useCallback((para: Ir) => {
    if (!para.capitulo && !para.linha) rolar.current = 0;
    mudar({ casa: onde.casa, ver: "ficha", ir: para }, "push");
  }, [onde.casa, mudar]);
  const aoMudarIr = useCallback((para: Ir | null) => mudar({ casa: onde.casa, ver: "ficha", ir: para }, "replace"), [onde.casa, mudar]);

  const linhas = useMemo(() => (ficha ? montarLinhas(ficha) : []), [ficha]);
  // Na faixa, o número da casa aberta (e o de toda ficha lida depois da lista) sai da própria ficha: nunca diverge do que está embaixo
  const casas = useMemo(() => (abertas ?? []).map((c) => {
    const g = guardadas[c.id];
    if (!g?.ficha?.pendencias || (c.id !== casa && g.em < lista.em)) return c;
    const { acao, vence, falta } = contar(g.ficha, []);
    return { ...c, contagem: { acao, vence, falta } };
  }), [abertas, guardadas, casa, lista.em]);

  const gravar = useMemo<Gravar>(() => ({
    dado: (campo, d) => salvar(casa!, origem.dado(casa!, campo, d), (f) => comDado(f, campo, d)),
    licenca: (dados, id) => salvar(casa!, origem.licenca(casa!, dados, id), (f) => comLicenca(f, dados, id)),
  }), [origem, casa, salvar]);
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
      {(!lista.casas || casas.length > 1) && !(lista.erro && !lista.casas) && (
        <Faixa casas={lista.casas ? casas : null} atual={casa} comAviso={(id) => !!guardadas[id]?.ficha?.avisos.length}
          link={(id) => endereco(base, { casa: id, ver, ir: ver === "ficha" && ir?.grupo ? { grupo: ir.grupo } : null })} trocar={trocarCasa} />
      )}
      {lista.erro && <p className="cs-aviso" role="status">Não deu para ler a lista das casas agora. <button type="button" className="cs-link" onClick={lerLista}>Tentar de novo</button></p>}

      {naoExiste ? (
        <Recado titulo="Esta casa não está na sua lista" texto="O endereço pode estar errado, ou o seu login não enxerga esta casa.">
          {abertas?.[0] && <button type="button" className="cs-botao cs-cheio" onClick={() => trocarCasa(abertas[0].id)}>Abrir {abertas[0].nome}</button>}
        </Recado>
      ) : (<>
        <header className="cs-casa">
          <div className="cs-nome">
            {nome ? <h1>{nome}</h1> : <span className="cs-osso" style={{ width: 300, height: 34 }} />}
            {resumo || ficha?.cadastro ? <p>{descrever(resumo, ficha)}</p> : <span className="cs-osso" style={{ width: 220, height: 15, marginTop: 10 }} />}
          </div>
          {ficha && <span className="cs-lida">{guardada?.lendo ? "Atualizando…" : textoLida(ficha.gerada_em)}</span>}
          {ficha && (
            <button type="button" className="cs-botao cs-atualizar" onClick={atualizar} disabled={guardada?.lendo} aria-label="Atualizar os dados desta casa">
              <svg className={guardada?.lendo ? "cs-gira" : undefined} viewBox="0 0 16 16" aria-hidden="true"><path d="M13.4 8a5.4 5.4 0 1 1-1.7-3.9M13.6 1.9v3h-3" /></svg><span>Atualizar</span>
            </button>
          )}
          {ficha && ver === "ficha" && (
            <button type="button" className="cs-botao cs-imprimir" onClick={() => print()} aria-label="Imprimir a ficha desta casa">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6V2h7v4M4.5 11.5H3A1.5 1.5 0 0 1 1.5 10V7.5A1.5 1.5 0 0 1 3 6h10a1.5 1.5 0 0 1 1.5 1.5V10a1.5 1.5 0 0 1-1.5 1.5h-1.5M4.5 9.5h7V14h-7z" /></svg><span>Imprimir</span>
            </button>
          )}
          <div className="cs-ver" role="group" aria-label="O que mostrar desta casa">
            <button type="button" aria-pressed={ver === "painel"} onClick={() => trocarVer("painel")}>Painel</button>
            <button type="button" aria-pressed={ver === "ficha"} onClick={() => trocarVer("ficha")}>Ficha completa</button>
          </div>
        </header>

        {ficha && guardada?.erro && !guardada.lendo && (
          <p className="cs-aviso" role="status">{guardada.salvou ? "O que você salvou está guardado, mas não deu para atualizar o resto da ficha agora. O resto é" : "Não deu para atualizar agora. Estes são os dados"} de {diaCurto(ficha.gerada_em)} às {hora(ficha.gerada_em)}. <button type="button" className="cs-link" onClick={atualizar}>Tentar de novo</button></p>
        )}
        {!!ficha?.avisos.length && <NaoLidas avisos={ficha.avisos} />}

        {ficha ? (
          <div className="cs-corpo" key={`${casa} ${ver}`}>
            {ver === "painel"
              ? <Painel ficha={ficha} linhas={linhas} casas={casas} aoAbrir={aoAbrir} aoTrocarCasa={trocarCasa} />
              : <FichaCompleta ficha={ficha} linhas={linhas} casas={casas} ir={ir} aoMudarIr={aoMudarIr} podeEditar={ficha.papel === "administrador"} gravar={gravar} />}
            {ver === "painel" && noPapel && <div className="cs-so-papel"><FichaCompleta ficha={ficha} linhas={linhas} casas={casas} ir={null} aoMudarIr={aoMudarIr} podeEditar={false} gravar={gravar} /></div>}
          </div>
        ) : guardada?.erro && !guardada.lendo ? (
          <Recado titulo="Não deu para ler esta casa agora" texto="Pode ser a internet ou o Brasico ocupado. Nada foi perdido.">
            <button type="button" className="cs-botao cs-cheio" onClick={() => lerFicha(casa!)}>Tentar de novo</button>
          </Recado>
        ) : <Esqueleto ver={ver} nome={nome} />}
      </>)}
    </main>
  );
}

// ---------- peças ----------

function Faixa({ casas, atual, comAviso, link, trocar }: {
  casas: CasaResumo[] | null; atual: string | null; comAviso: (id: string) => boolean; link: (id: string) => string; trocar: (id: string) => void;
}) {
  const lista = useRef<HTMLUListElement>(null);
  // No celular a faixa rola de lado: a casa aberta fica sempre à vista (sem mexer na altura da página)
  useEffect(() => {
    const ul = lista.current, li = ul?.querySelector<HTMLElement>("[aria-current]")?.parentElement;
    if (!ul || !li) return;
    ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [atual, casas?.length]);
  const clicar = (e: MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // abrir em outra aba continua funcionando
    e.preventDefault();
    trocar(id);
  };
  return (
    <nav className="cs-faixa" aria-label="Escolher a casa" aria-busy={!casas}>
      <ul ref={lista} style={{ "--n": casas?.length ?? 5 } as CSSProperties}>
        {!casas ? [0, 1, 2, 3, 4].map((i) => <li key={i} className="cs-osso" />) : casas.map((c) => {
          const n = c.contagem, partes = n ? partesDaConta(n) : [];
          const texto = partes.length ? partes : n && !comAviso(c.id) ? ["tudo em dia"] : [];
          return (
            <li key={c.id}>
              <a href={link(c.id)} aria-current={c.id === atual ? "page" : undefined} onClick={(e) => clicar(e, c.id)}>
                <strong><span className="cs-longo">{c.nome}</span><span className="cs-curto" aria-hidden="true">{c.nome_curto}</span></strong>
                <small>{c.cidade}, {c.uf}</small>
                {n && (
                  <span className="cs-barra" aria-hidden="true">
                    {(["acao", "vence", "falta"] as const).map((g) => n[g] > 0 && <i key={g} className={`cs-s-${g}`} style={{ flexGrow: n[g] }} />)}
                  </span>
                )}
                {texto.length > 0 && <span className="cs-conta">{texto.map((t, i) => <Fragment key={t}><span className={i ? "cs-inteira" : undefined}>{t}{i < texto.length - 1 && <span className="cs-inteira">,</span>}</span> </Fragment>)}{n && texto.length > 1 && <span className="cs-resumida" aria-hidden="true">mais {n.acao ? n.vence + n.falta : n.falta} em aberto</span>}</span>}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const PARTE: Record<string, string> = { hotel: "hotel", restaurante: "restaurante", producao: "cozinha de produção" };

// "Restaurante franqueado, João Pessoa, PB"
function descrever(c?: CasaResumo, f?: Ficha): string {
  const d = f?.cadastro ?? c;
  if (!d) return "";
  const tipo = f?.cadastro?.tipo === "franqueada" ? ` ${d.partes.length > 1 ? "franqueados" : d.partes[0] === "producao" ? "franqueada" : "franqueado"}` : "";
  const fim = f?.cadastro?.encerrada_em;
  return [
    maiuscula(juntar(d.partes.map((p) => PARTE[p] ?? p))) + tipo, d.cidade, d.uf,
    fim ? `encerrada em ${soDia(fim).split("-").reverse().join("/")}` : d.situacao === "encerrada" ? "encerrada" : d.situacao === "abrindo" ? "abrindo" : "",
  ].filter(Boolean).join(", ");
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

// No formato da visão que vai abrir, para nada pular quando os dados chegam
function Esqueleto({ ver, nome }: { ver: Ver; nome?: string }) {
  const ossos = (n: number, altura: number) => Array.from({ length: n }, (_, i) => <span key={i} className="cs-osso" style={{ height: altura }} />);
  return (
    <div className={`cs-esqueleto cs-esq-${ver}`}>
      <span className="cs-oculto" role="status">{nome ? `Lendo ${nome}` : "Lendo as casas"}</span>
      {ver === "painel" ? (<>
        <span className="cs-osso" style={{ height: 300 }} />
        <div className="cs-esq-numeros">{ossos(5, 128)}</div>
        <div className="cs-esq-grade"><span className="cs-osso" style={{ height: 440 }} /><span className="cs-osso" style={{ height: 440 }} /></div>
      </>) : (<>
        <div>{ossos(10, 22)}</div>
        <div><span className="cs-osso" style={{ height: 38, maxWidth: 560 }} /><span className="cs-osso" style={{ height: 620 }} /></div>
        <div>{ossos(8, 28)}</div>
      </>)}
    </div>
  );
}
