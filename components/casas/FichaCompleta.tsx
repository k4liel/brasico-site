"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { achou, contar, hojeDa, prazosDaCasa, quemResolve, termosDe, textoDaLista, veredito } from "@/lib/casas/ficha";
import { dia, numero, pl, quando } from "@/lib/casas/formato";
import { CAPITULOS, NOME_SITUACAO, type Capitulo, type CasaResumo, type Ficha, type Grupo, type Linha, type SituacaoLinha } from "@/lib/casas/tipos";
import Editar, { type Alvo } from "./Editar";
import { Proximos, QuemResolve, somar } from "./ficha/Lado";
import LinhaDaFicha, { idDaLinha, Destino, nomeDaPagina, T, Termos } from "./ficha/Linha";
import { Copiar, Ponto, Seta, useLargura, type Gravar, type Ir } from "./ui";

// Ficha completa: índice e busca | a folha com os capítulos numerados | próximos 12 meses e quem resolve.

const FILTROS: (Grupo | "ok")[] = ["acao", "vence", "falta", "ok"];
const doGrupo = (l: Linha, g: Grupo | "ok") => (g === "ok" ? l.situacao === "ok" : l.pendencias.some((p) => p.grupo === g));
// O capítulo tem a cor do pior item dele
const piorDe = (ls: Linha[]): SituacaoLinha => (["acao", "vence", "falta", "ok"] as const).find((s) => ls.some((l) => l.situacao === s)) ?? "info";
const calmo = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function useTela(consulta: string) {
  return useSyncExternalStore(useCallback((aviso) => { const m = matchMedia(consulta); m.addEventListener("change", aviso); return () => m.removeEventListener("change", aviso); }, [consulta]), () => matchMedia(consulta).matches, () => true);
}

export default function FichaCompleta({ ficha, linhas, casas, ir, aoMudarIr, podeEditar, gravar }: {
  ficha: Ficha; linhas: Linha[]; casas: CasaResumo[]; ir: Ir | null; aoMudarIr: (ir: Ir | null) => void;
  podeEditar: boolean; gravar: Gravar;
}) {
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<Alvo | null>(null);
  const [salvo, setSalvo] = useState<string | null>(null);
  const largo = useTela("(min-width: 1240px)");
  const [querFeriados, setQuerFeriados] = useState<boolean | null>(null); // ninguém mexeu na chave: ligada só onde há espaço
  const folha = useRef<HTMLDivElement>(null), caixa = useRef<HTMLInputElement>(null), topo = useRef<HTMLDivElement>(null);

  const hoje = hojeDa(ficha), nomeCasa = ficha.cadastro?.nome ?? casas.find((c) => c.id === ficha.unidade)?.nome ?? ficha.unidade;
  const n = useMemo(() => contar(ficha, linhas), [ficha, linhas]);
  const gente = useMemo(() => quemResolve(linhas), [linhas]);
  const termos = useMemo(() => termosDe(busca), [busca]);
  const filtrado = !!(ir?.grupo || ir?.quem), filtrando = filtrado || termos.length > 0;

  const vistas = useMemo(() => {
    const daPessoa = ir?.quem ? gente.find((q) => q.nome === ir.quem)?.linhas ?? [] : linhas;
    return daPessoa.filter((l) => (!ir?.grupo || doGrupo(l, ir.grupo)) && (!termos.length || achou(l, termos)));
  }, [linhas, gente, termos, ir?.grupo, ir?.quem]);
  const capitulos = useMemo(() => CAPITULOS.map((c) => ({ ...c, todas: linhas.filter((l) => l.capitulo === c.id) })).filter((c) => c.todas.length)
    .map((c, i) => ({ ...c, numero: i + 1, linhas: vistas.filter((l) => l.capitulo === c.id) })), [linhas, vistas]);

  const { atual, fixar } = useLeitura(folha, vistas);

  // Vindo do Painel, do endereço, do índice ou da linha do tempo: leva até o capítulo ou a linha e a faz piscar.
  // No layout effect para a casca, que roda depois, poder devolver a altura antiga quando a pessoa usa o Voltar.
  const jaAbriu = useRef(false);
  useLayoutEffect(() => {
    const suave = jaAbriu.current && !calmo();
    jaAbriu.current = true;
    // Veio de um botão que sumiu com o Painel: o foco vai para o título do que se abriu, e o teclado continua dali
    const focar = (el?: Element | null) => (el as HTMLElement | null | undefined)?.focus({ preventScroll: true });
    if (ir && !ir.linha && !ir.capitulo && !suave) focar(topo.current?.querySelector("[role=status]:not(:empty)") ?? folha.current?.querySelector("h2"));
    const linha = ir?.linha ? document.getElementById(idDaLinha(ir.linha)) : null;
    const alvo = linha ?? (ir?.capitulo && folha.current?.querySelector(`[data-cap="${ir.capitulo}"]`));
    if (!alvo) return;
    fixar((alvo.closest("[data-cap]") as HTMLElement).dataset.cap as Capitulo);
    alvo.scrollIntoView({ block: "start", behavior: suave ? "smooth" : "instant" });
    focar(linha ?? alvo.querySelector("h2"));
    if (!linha) return;
    return piscar(linha);
  }, [ir, fixar]);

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

  // Quem filtra do meio da folha volta ao começo dela, senão a lista curta fica acima do que se vê
  const aoTopo = () => requestAnimationFrame(() => { if (topo.current && topo.current.getBoundingClientRect().top < 56) topo.current.scrollIntoView({ block: "start", behavior: "instant" }); });
  const filtrar = (novo: Ir | null) => { aoMudarIr(novo); aoTopo(); };
  const inteira = () => { setBusca(""); filtrar(null); };
  const abrirLinha = (linha: string) => { if (!vistas.some((l) => l.id === linha)) setBusca(""); aoMudarIr({ ...(vistas.some((l) => l.id === linha) ? ir : null), capitulo: undefined, linha }); };
  const abrirCapitulo = (c: Cap) => { if (!c.linhas.length) setBusca(""); aoMudarIr({ ...(c.linhas.length ? ir : null), linha: undefined, capitulo: c.id }); };

  // ---------- editar ----------
  const volta = useRef<{ botao: Element | null; linha: string | null }>({ botao: null, linha: null });
  // A gaveta entra no histórico: o Voltar do celular fecha só ela (ver Editar)
  const editar = (alvo: Alvo, linha: string | null) => { history.pushState({ casasLinha: history.state?.casasLinha }, ""); volta.current = { botao: document.activeElement, linha }; setSalvo(null); setEditando(alvo); };
  const alvoDa = (l: Linha): Alvo | null => {
    if (!podeEditar) return null;
    const dado = l.campo && ficha.dados?.find((d) => d.campo === l.campo);
    if (dado) return { dado };
    if (l.licencaId === undefined) return null;
    const licenca = l.id.startsWith("licenca:"), lista = licenca ? ficha.licencas?.onde_se_edita === "ficha" && ficha.licencas.lista : ficha.fiscal?.certidoes;
    const achada = lista && lista.find((x) => x.id === l.licencaId && !x.automatica);
    return achada ? { licenca: achada } : null;
  };
  const fecharEdicao = (nome?: string) => { setEditando(null); if (nome) setSalvo(nome); };
  useEffect(() => {
    if (editando) return;
    const { botao, linha } = volta.current, el = linha && document.getElementById(idDaLinha(linha));
    volta.current = { botao: null, linha: null };
    if (salvo && el) { el.focus({ preventScroll: true }); return piscar(el); }
    if (botao instanceof HTMLElement && botao.isConnected) botao.focus({ preventScroll: true });
  }, [editando, salvo]);
  useEffect(() => {
    if (!salvo) return;
    const t = setTimeout(() => setSalvo(null), 5000);
    return () => clearTimeout(t);
  }, [salvo]);

  // ---------- os prazos ----------
  const soFeriados = useMemo(() => !prazosDaCasa(ficha, false).length, [ficha]);
  const feriados = soFeriados || (querFeriados ?? largo);
  const prazos = useMemo(() => prazosDaCasa(ficha, feriados), [ficha, feriados]);
  const temLado = prazos.length > 0 || gente.length > 0;
  const lado = useAltura();

  const resumo = [ir?.quem, ir?.grupo && NOME_SITUACAO[ir.grupo], termos.length > 0 && `“${busca.trim()}”`].filter(Boolean).join(", ");
  // Uma linha pode ter duas pendências: o número do botão e o de itens ficam explicados juntos
  const pendencias = ir?.grupo && ir.grupo !== "ok" ? vistas.reduce((s, l) => s + l.pendencias.filter((p) => p.grupo === ir.grupo).length, 0) : 0;
  const quantos = vistas.length ? `${pendencias > vistas.length ? `${pl(pendencias, "pendência", "pendências")} em ` : ""}${pl(vistas.length, "item", "itens")} em ${pl(capitulos.filter((c) => c.linhas.length).length, "capítulo", "capítulos")}` : "nada encontrado";

  return (
    <Termos.Provider value={termos}>
      <div className={`fc${temLado ? "" : " fc-sem-lado"}${podeEditar ? " fc-edita" : ""}`}>
        <div className="fc-indice">
          <div className="fc-busca">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="7" cy="7" r="4.3" /><path d="m10.3 10.3 3.2 3.2" /></svg>
            <input ref={caixa} type="search" value={busca} placeholder="Buscar na ficha" aria-label="Buscar na ficha desta casa" aria-keyshortcuts="/" autoComplete="off" spellCheck={false} enterKeyHint="search"
              onChange={(e) => { setBusca(e.target.value); aoTopo(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setBusca(""); } if (e.key === "Enter") e.currentTarget.blur(); }} />
            {busca ? <button type="button" onClick={() => { setBusca(""); caixa.current?.focus(); }} aria-label="Limpar a busca">×</button> : <kbd aria-hidden="true">/</kbd>}
          </div>
          <Indice capitulos={capitulos} comPontos={!!ficha.pendencias} atual={atual} aoAbrir={abrirCapitulo} />
        </div>

        {temLado && (
          <aside className="fc-lado" ref={lado} aria-label="Prazos e quem resolve">
            {prazos.length > 0 && <Proximos prazos={prazos} hoje={hoje} largo={largo} feriados={feriados} aoAbrir={abrirLinha} aoTrocarFeriados={soFeriados || !ficha.feriados?.lista.length ? undefined : () => setQuerFeriados(!feriados)} />}
            {gente.length > 0 && <QuemResolve gente={gente} atual={ir?.quem} largo={largo} casa={nomeCasa} hoje={hoje} aoEscolher={(quem) => filtrar(quem ? { quem } : null)} />}
          </aside>
        )}

        <div className="fc-meio">
          <Papel ficha={ficha} linhas={linhas} filtro={filtrando ? `${resumo}: ${quantos}` : null} />
          <div className="fc-ferramentas" ref={topo}>
            {ficha.pendencias && (
              <div className="fc-filtros" role="group" aria-label="Mostrar na ficha">
                <button type="button" aria-pressed={!filtrado} onClick={() => filtrar(null)}>Tudo <em>{numero(linhas.length)}</em></button>
                {FILTROS.map((g) => (
                  <button key={g} type="button" aria-pressed={ir?.grupo === g} disabled={!n[g] && ir?.grupo !== g} onClick={() => filtrar(ir?.grupo === g ? null : { grupo: g })}>
                    <Ponto s={g} />{NOME_SITUACAO[g]} <em>{n[g]}</em>
                  </button>
                ))}
              </div>
            )}
            <div className="fc-achados">
              <p role="status" tabIndex={-1}>{filtrando && <><b>{resumo}</b>: {quantos}.</>}</p>
              {filtrando && vistas.length > 0 && <Copiar texto={textoDaLista(nomeCasa, hoje, vistas)} rotulo="Copiar a lista" />}
              {filtrando && vistas.length > 0 && <button type="button" className="cs-link" onClick={inteira}>Ver a ficha inteira</button>}
            </div>
          </div>

          <div className="fc-folha" ref={folha}>
            {capitulos.map((c) => c.linhas.length > 0 && (
              <section key={c.id} className="fc-cap" data-cap={c.id} aria-labelledby={`fc-t-${c.id}`}>
                <header>
                  <i aria-hidden="true">{c.numero}</i><h2 id={`fc-t-${c.id}`} tabIndex={-1}>{c.nome}</h2>
                  {c.id === "sistemas" && c.todas[0].link && !filtrando && <Destino para={c.todas[0].link} className="fc-abrir">{nomeDaPagina(c.todas[0].link)}<Seta /></Destino>}
                  {ficha.pendencias && <Situacao todas={c.todas} vistas={filtrando ? c.linhas.length : null} />}
                </header>
                {porSecao(c.linhas).map(([secao, ls], i) => (
                  <div className="fc-secao" key={`${i} ${secao}`}>
                    {secao && <h3><T>{secao}</T></h3>}
                    <dl>{ls.map((l) => { const alvo = alvoDa(l); return <LinhaDaFicha key={l.id} l={l} ficha={ficha} aoEditar={alvo ? () => editar(alvo, l.id) : undefined} />; })}</dl>
                  </div>
                ))}
                {c.id === "licencas" && podeEditar && !filtrando && <NovaLicenca ficha={ficha} aoCriar={(tipos) => editar({ nova: tipos }, null)} />}
              </section>
            ))}
            {!vistas.length && (
              <div className="fc-nada">
                <h2>Nada encontrado</h2>
                <p>{!termos.length ? "Não há nenhum item assim nesta casa." : filtrado ? "A busca está olhando só o filtro escolhido." : "Confira como está escrito ou tente outra palavra."}</p>
                {termos.length > 0 && filtrado && <button type="button" className="cs-botao cs-cheio" onClick={() => filtrar(null)}>Procurar na ficha inteira</button>}
                <button type="button" className="cs-botao" onClick={inteira}>Ver a ficha inteira</button>
              </div>
            )}
          </div>
        </div>
        {salvo && <p className="fc-salvo" role="status">Salvo: {salvo}</p>}
        {editando && <Editar ficha={ficha} nomeCasa={nomeCasa} alvo={editando} nomes={gente.map((q) => q.nome)} gravar={gravar} aoFechar={fecharEdicao} />}
      </div>
    </Termos.Provider>
  );
}

// ---------- peças ----------

function piscar(el: HTMLElement) {
  el.classList.remove("fc-pisca");
  void el.offsetWidth; // recomeça a animação quando é a mesma linha
  el.classList.add("fc-pisca");
  const t = setTimeout(() => el.classList.remove("fc-pisca"), 1800);
  return () => { clearTimeout(t); el.classList.remove("fc-pisca"); };
}

function porSecao(linhas: Linha[]): [string, Linha[]][] {
  const secoes: [string, Linha[]][] = [];
  for (const l of linhas) {
    const s = l.secao ?? "", ultima = secoes.at(-1);
    if (ultima && ultima[0] === s) ultima[1].push(l); else secoes.push([s, [l]]);
  }
  return secoes;
}

function Situacao({ todas, vistas }: { todas: Linha[]; vistas: number | null }) {
  if (vistas !== null) return <span className="fc-sit">{vistas} de {pl(todas.length, "item", "itens")}</span>;
  const abertos = somar(todas), s = piorDe(todas);
  if (!abertos && s !== "ok") return null;
  return <span className="fc-sit"><Ponto s={s} />{abertos ? `${abertos} em aberto` : "em dia"}</span>;
}

function NovaLicenca({ ficha, aoCriar }: { ficha: Ficha; aoCriar: (tipos: ("licenca" | "certidao")[]) => void }) {
  if (!ficha.licencas) return null;
  const aqui = ficha.licencas.onde_se_edita === "ficha";
  return (
    <div className="fc-nova">
      {!aqui && <p>Estas licenças ficam na página da unidade: mude por lá. <Link href={`/restaurantes/${ficha.unidade}`} className="fc-abrir">Abrir a página da unidade<Seta /></Link></p>}
      <button type="button" className="cs-botao" onClick={() => aoCriar(aqui ? ["licenca", "certidao"] : ["certidao"])}>+ {aqui ? "Licença ou certidão" : "Certidão"}</button>
    </div>
  );
}

// Só no papel: a situação em uma frase e os prazos, que na tela ficam ao lado
function Papel({ ficha, linhas, filtro }: { ficha: Ficha; linhas: Linha[]; filtro: string | null }) {
  const { frase, apoio } = veredito(ficha, linhas), hoje = hojeDa(ficha), prazos = prazosDaCasa(ficha, false);
  return (
    <div className="fc-papel">
      {filtro ? <p><b>Só uma parte da ficha.</b> {filtro}.</p> : frase && <p><b>{frase}</b> {apoio}</p>}
      {!filtro && prazos.length > 0 && <ul>{prazos.map((p) => <li key={p.id}><b>{dia(p.data)}</b> {p.nome}<small>{p.vencido ? "venceu " : ""}{quando(p.data, hoje)}{p.nota && `. ${p.nota}`}</small></li>)}</ul>}
    </div>
  );
}

type Cap = { id: Capitulo; nome: string; todas: Linha[]; linhas: Linha[] };
function Indice({ capitulos, comPontos, atual, aoAbrir }: { capitulos: Cap[]; comPontos: boolean; atual: Capitulo | null; aoAbrir: (c: Cap) => void }) {
  const nav = useRef<HTMLElement>(null), largura = useLargura(nav);
  // O traço dourado desliza até o capítulo que está sendo lido; no celular a faixa rola junto
  useLayoutEffect(() => {
    const el = nav.current, a = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !a) return;
    for (const [k, v] of Object.entries({ x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight })) el.style.setProperty(`--${k}`, `${v}px`);
    if (el.scrollWidth > el.clientWidth) el.scrollTo({ left: a.offsetLeft - (el.clientWidth - a.offsetWidth) / 2, behavior: calmo() ? "instant" : "smooth" });
  }, [atual, largura, capitulos]);
  return (
    <nav ref={nav} className="fc-capitulos" aria-label="Capítulos da ficha">
      <ol>
        {capitulos.map((c) => {
          const abertos = somar(c.todas);
          return (
            <li key={c.id}>
              <a href={`#${c.id}`} aria-current={c.id === atual ? "true" : undefined} className={c.linhas.length ? undefined : "fora"}
                onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); aoAbrir(c); }}>
                {comPontos && <Ponto s={piorDe(c.todas)} />}<span>{c.nome}</span>{abertos > 0 && <em>{abertos}<span className="cs-oculto"> em aberto</span></em>}
              </a>
            </li>
          );
        })}
      </ol>
      <i className="fc-traco" aria-hidden="true" />
    </nav>
  );
}

// Qual capítulo está sendo lido. `fixar` segura o escolhido enquanto a página rola até ele.
function useLeitura(folha: React.RefObject<HTMLDivElement | null>, vistas: Linha[]) {
  const [atual, setAtual] = useState<Capitulo | null>(null);
  const preso = useRef(0);
  const ler = useCallback(() => {
    if (Date.now() < preso.current || !folha.current) return;
    const caps = [...folha.current.querySelectorAll<HTMLElement>("[data-cap]")], limite = innerWidth < 860 ? 170 : 150;
    const noFim = innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && scrollY > 60;
    const alvo = noFim ? caps.at(-1) : caps.findLast((c) => c.getBoundingClientRect().top <= limite) ?? caps[0];
    setAtual((alvo?.dataset.cap as Capitulo) ?? null);
  }, [folha]);
  const fixar = useCallback((c: Capitulo) => { preso.current = Date.now() + 900; setAtual(c); }, []);
  useEffect(() => {
    let quadro = 0;
    const f = () => { quadro ||= requestAnimationFrame(() => { quadro = 0; ler(); }); };
    addEventListener("scroll", f, { passive: true });
    addEventListener("resize", f);
    return () => { cancelAnimationFrame(quadro); removeEventListener("scroll", f); removeEventListener("resize", f); };
  }, [ler]);
  useEffect(ler, [ler, vistas]);
  return { atual, fixar };
}

// A coluna do lado fica presa na tela; mais alta que ela, prende pelo fim (a altura vai para o CSS)
function useAltura() {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const obs = new ResizeObserver(() => el.style.setProperty("--alto", `${el.offsetHeight}px`));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
}
