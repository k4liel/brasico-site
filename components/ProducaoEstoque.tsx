"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LOGO, comUnidade, dataVal, diaCurto, hojeISO, num, prazo, quando, type Prazo } from "@/lib/estoque/formato";
import { diasAte, maisDias, montarEixo, posicionar, type Eixo } from "@/lib/estoque/linha-tempo";
import { porGrupo, semAcento, type Atual, type Dados, type Item } from "@/lib/estoque/producao";
import Topo from "./Topo";
import { TopoSimples } from "./Compras";
import TelaContagem from "./ProducaoContagem";
import { ContagensFeitas, FichaItem, ListaItens } from "./ProducaoEstoqueGavetas";

// Produção · Estoque (Operação; rota /producao/estoque; 21/12/2026, pedido do dono): a contagem do que está guardado
// na produção do Sempre Vivo. É outro lugar, não a Câmara fria (a da fazenda, /estoque): contar aqui não muda o saldo
// de lá. O estoque mostrado é a última contagem concluída de cada item.
// Visual refeito no mesmo dia (o dono juntou as prévias B e C): linha do tempo das validades com o "Usar primeiro" ao
// lado; contar é um item por vez (ProducaoContagem.tsx) e termina numa tabela para conferir antes × agora.
// Painéis laterais em ProducaoEstoqueGavetas.tsx; contas em lib/estoque; banco em supabase/producao_estoque.sql.
type Filtro = "todos" | "vencido" | "logo" | "zerado" | "falta";
export type ItemAtual = Item & { atual: Atual | null };
const USAR = 14; // dias: até quando um lote entra em "Usar primeiro"

export default function ProducaoEstoque({ userEmail }: { userEmail: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [eu, setEu] = useState<{ papel: string | null; nome: string }>({ papel: null, nome: "" });
  const [erro, setErro] = useState("");
  const [contando, setContando] = useState<{ id: string; item?: string } | null>(null);
  const [gaveta, setGaveta] = useState<"lista" | "contagens" | null>(null);
  const [ficha, setFicha] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("producao_estoque_dados");
    if (error) return setErro("Não consegui carregar o estoque. Atualize a página.");
    setDados((data as Dados | null) ?? null);
  }, [supabase]);
  useEffect(() => {
    supabase.rpc("operacao_eu").then(({ data }) => {
      const r = (data ?? {}) as { papel: string | null; pessoa: { nome: string } | null };
      setEu({ papel: r.papel ?? null, nome: r.pessoa?.nome ?? "" });
    });
    carregar();
  }, [supabase, carregar]);

  // Outra pessoa (ou o Claude) abriu, concluiu ou corrigiu uma contagem: a página relê, juntando os avisos que chegam juntos
  const temAcesso = !!dados;
  useEffect(() => {
    if (!temAcesso) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const canal = supabase.channel("producao-estoque")
      .on("postgres_changes", { event: "*", schema: "public", table: "producao_contagens" }, () => { clearTimeout(t); t = setTimeout(carregar, 800); })
      .subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(canal); };
  }, [supabase, temAcesso, carregar]);

  // quem é da equipe das casas (Compras, câmara fria) usa o topo simples; os outros, o menu do Brasico
  const compras = eu.papel === "compras" || eu.papel === "solicitante";
  const topo = compras || eu.papel === "estoque" || eu.papel === "lider"
    ? <TopoSimples email={userEmail} nome={eu.nome} area="Produção · Estoque" outra={[{ href: "/estoque", nome: "Produção · Câmara fria" }, ...(compras ? [{ href: "/compras", nome: "Compras" }] : [])]} />
    : <Topo email={userEmail} ativo="producao-estoque" />;

  if (!dados) {
    return (
      <div className="pagina">{topo}
        <main className="pq"><p className="pq-aguarde">{erro || (dados === null ? "Você não tem acesso ao estoque da produção." : "Carregando…")}</p></main>
      </div>
    );
  }

  const aberta = dados.contagens.find((c) => !c.concluida_em) ?? null;
  const ultima = dados.contagens.find((c) => c.concluida_em) ?? null;
  const itens: ItemAtual[] = dados.itens.filter((i) => i.ativo).map((i) => ({ ...i, atual: dados.atual.find((a) => a.item_id === i.id) ?? null }));

  async function abrir() {
    if (abrindo) return;
    setAbrindo(true);
    setErro("");
    let nome = eu.nome;
    try { nome = localStorage.getItem("brasico-contagem-nome") || nome; } catch {}
    const { data, error } = await supabase.rpc("producao_contagem_abrir", { p_contado_por: nome || null });
    if (error) setErro(error.message);
    else { await carregar(); setContando({ id: data as string }); }
    setAbrindo(false);
  }
  const corrigir = (id: string, item?: string) => { setGaveta(null); setFicha(null); setContando({ id, item }); };

  const emContagem = contando ? dados.contagens.find((c) => c.id === contando.id) ?? null : null;
  if (emContagem) {
    return (
      <div className="pagina">{topo}
        <TelaContagem key={emContagem.id} contagem={emContagem} itens={dados.itens} atual={dados.atual} comecar={contando?.item}
          onSair={async () => { await carregar(); setContando(null); window.scrollTo({ top: 0 }); }} />
      </div>
    );
  }
  const daFicha = itens.find((i) => i.id === ficha) ?? null;

  return (
    <div className="pagina">{topo}
      <main className="pq">
        <header className="pq-topo">
          <div>
            <h1>Produção · Estoque</h1>
            <p>{ultima ? <>Contado em {quando(ultima.quando)}{ultima.contado_por ? ` por ${ultima.contado_por}` : ""}, {ultima.contados} de {itens.length} itens</> : "O que está guardado na produção do Sempre Vivo"}</p>
          </div>
          <div className="pq-acoes">
            {ultima && <button className="ghost" onClick={() => setGaveta("contagens")}>Contagens feitas</button>}
            {dados.edita && <button className="ghost" onClick={() => setGaveta("lista")}>Lista de itens</button>}
            {dados.edita && (ultima || aberta) && <button onClick={abrir} disabled={abrindo}>{abrindo ? "Abrindo…" : aberta ? "Continuar contagem" : "Fazer contagem"}</button>}
          </div>
        </header>
        {erro && <p className="pq-erro" role="alert">{erro}</p>}
        {aberta && ultima && (
          <p className="pq-aberta">Contagem em andamento{aberta.contado_por ? ` por ${aberta.contado_por}` : ""}: {aberta.contados} de {itens.length} itens. Os números abaixo mudam quando ela for concluída.</p>
        )}
        {ultima ? <Quadro itens={itens} ultima={ultima.id} onFicha={setFicha} />
          : <Comeco itens={itens} edita={dados.edita} aberta={aberta?.contados ?? null} abrindo={abrindo} onAbrir={abrir} />}
      </main>
      {daFicha && <FichaItem item={daFicha} edita={dados.edita} onCorrigir={corrigir} onFechar={() => setFicha(null)} />}
      {gaveta === "lista" && <ListaItens itens={dados.itens} onFechar={() => setGaveta(null)} onPronto={carregar} />}
      {gaveta === "contagens" && <ContagensFeitas contagens={dados.contagens.filter((c) => c.concluida_em)} itens={dados.itens} edita={dados.edita} onCorrigir={corrigir} onPronto={carregar} onFechar={() => setGaveta(null)} />}
    </div>
  );
}

// Antes da primeira contagem: o que vai ser contado e o botão de começar
function Comeco({ itens, edita, aberta, abrindo, onAbrir }: { itens: ItemAtual[]; edita: boolean; aberta: number | null; abrindo: boolean; onAbrir: () => void }) {
  return (
    <section className="pq-comeco">
      <div>
        <h2>{aberta ? "A primeira contagem está em andamento" : "Falta a primeira contagem"}</h2>
        <p>{aberta ? `Já foram ${aberta} de ${itens.length} itens. Quando ela for concluída, aparece aqui quanto tem de cada coisa e até quando dura.`
          : edita ? `São ${itens.length} itens, um de cada vez: digite a quantidade, escolha a validade e siga para o próximo. Dá para parar e continuar depois.` : "Quando a primeira contagem for concluída, os números aparecem aqui."}</p>
        {edita && <button onClick={onAbrir} disabled={abrindo}>{abrindo ? "Abrindo…" : aberta ? "Continuar contagem" : "Começar a contar"}</button>}
      </div>
      <div className="pq-folha">
        {porGrupo(itens).map((g) => <section key={g.nome}><h3>{g.nome}</h3><ul>{g.itens.map((i) => <li key={i.id}>{i.nome}<small>{i.unidade}</small></li>)}</ul></section>)}
      </div>
    </section>
  );
}

const temClasse = (i: ItemAtual, cls: Prazo["cls"], hoje: string) => !!i.atual?.lotes.some((l) => prazo(l.validade, hoje).cls === cls);

function Quadro({ itens, ultima, onFicha }: { itens: ItemAtual[]; ultima: string; onFicha: (id: string) => void }) {
  const hoje = hojeISO();
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busca, setBusca] = useState("");
  const [fechados, setFechados] = useState<string[]>([]);
  const [largura, setLargura] = useState(0);
  const regua = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!regua.current) return;
    const o = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    o.observe(regua.current);
    return () => o.disconnect();
  }, []);

  const passa: Record<Filtro, (i: ItemAtual) => boolean> = {
    todos: () => true, vencido: (i) => temClasse(i, "vencido", hoje), logo: (i) => temClasse(i, "logo", hoje),
    zerado: (i) => !!i.atual && i.atual.total <= 0, falta: (i) => !i.atual,
  };
  const filtros = ([["todos", "Tudo"], ["vencido", "Vencidos"], ["logo", `Vencem em ${LOGO} dias`], ["zerado", "Acabaram"], ["falta", "Sem contagem"]] as [Filtro, string][])
    .map(([k, t]) => ({ k, t, n: itens.filter(passa[k]).length })).filter((f) => f.k === "todos" || f.k === filtro || f.n > 0);
  const termo = semAcento(busca);
  const grupos = porGrupo(itens.filter((i) => passa[filtro](i) && (!termo || semAcento(i.nome).includes(termo) || semAcento(i.grupo).includes(termo))));
  const eixo = montarEixo(itens.flatMap((i) => i.atual?.lotes ?? []), hoje, largura);

  // os lotes que vencem antes, de todos os itens
  const usar = itens.flatMap((i) => (i.atual?.lotes ?? []).filter((l) => l.validade && diasAte(l.validade, hoje) <= USAR).map((l) => ({ i, l, dias: diasAte(l.validade!, hoje) })))
    .sort((a, b) => a.dias - b.dias);
  const [todosUsar, setTodosUsar] = useState(false);

  return (
    <div className="pq-corpo">
      <aside className="pq-usar" aria-label="Usar primeiro">
        <h2>Usar primeiro</h2>
        {!usar.length && <p className="pq-suave">Nada vence nos próximos {USAR} dias.</p>}
        <ul className={todosUsar ? "tudo" : ""}>
          {(todosUsar ? usar : usar.slice(0, 8)).map(({ i, l, dias }, n) => (
            <li key={`${i.id}-${n}`}>
              <button onClick={() => onFicha(i.id)}>
                <span className={`pq-dias ${prazo(l.validade, hoje).cls}`}>{dias < 0 ? <b>{dataVal(l.validade!).slice(0, 5)}</b> : <b>{dias === 0 ? "hoje" : dias}</b>}<small>{dias < 0 ? "venceu" : dias === 0 ? "vence" : dias === 1 ? "dia" : "dias"}</small></span>
                <strong>{i.nome}</strong>
                <em>{comUnidade(l.quantidade, i.atual!.unidade)}</em>
              </button>
            </li>
          ))}
        </ul>
        {/* no celular aparecem 4 antes de abrir (estoque.css) */}
        {usar.length > 4 && <button className={`pq-elo ${usar.length > 8 ? "" : "so-celular"}`} onClick={() => setTodosUsar((v) => !v)}>{todosUsar ? "Mostrar menos" : `Ver os ${usar.length}`}</button>}
      </aside>

      <section className="pq-linha-tempo" aria-label="Estoque e validades">
        <div className="pq-ferr">
          <div className="pq-filtros" role="group" aria-label="Filtro">
            {filtros.map(({ k, t, n }) => <button key={k} className={k} aria-pressed={filtro === k} onClick={() => setFiltro(filtro === k ? "todos" : k)}>{t}<b>{n}</b></button>)}
          </div>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar item" aria-label="Procurar item" />
        </div>

        <div className="pq-tab">
          <div className="pq-r cabeca" aria-hidden="true">
            <span>Item</span><span>Tem agora</span>
            <div className="pq-eixo" ref={regua}>
              {largura > 0 && <>
                <i className="hoje" style={{ left: `${eixo.ini}%` }}>hoje</i>
                {eixo.marcas.filter((m) => !eixo.semData || ((eixo.fim - m.pos) / 100) * eixo.largura > 12).map((m) => <i key={m.dias} style={{ left: `${m.pos}%` }}>{dataVal(maisDias(hoje, m.dias)).slice(0, 5)}</i>)}
                {eixo.semData && <i style={{ left: `${(eixo.fim + 100) / 2}%` }}>sem data</i>}
              </>}
            </div>
          </div>
          {grupos.map((g) => {
            const fechado = fechados.includes(g.nome) && filtro === "todos" && !termo;
            return (
              <section key={g.nome}>
                <button className="pq-grupo" aria-expanded={!fechado} onClick={() => setFechados((f) => (f.includes(g.nome) ? f.filter((x) => x !== g.nome) : [...f, g.nome]))}>
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg>{g.nome}<small>{g.itens.length}</small>
                </button>
                {!fechado && g.itens.map((i) => <Linha key={i.id} i={i} hoje={hoje} eixo={eixo} pronta={largura > 0} ultima={ultima} onAbrir={() => onFicha(i.id)} />)}
              </section>
            );
          })}
          {!grupos.length && <p className="pq-aguarde">Nenhum item {termo ? "com esse nome" : "com esse filtro"}.</p>}
        </div>
      </section>
    </div>
  );
}

function Linha({ i, hoje, eixo, pronta, ultima, onAbrir }: { i: ItemAtual; hoje: string; eixo: Eixo; pronta: boolean; ultima: string; onAbrir: () => void }) {
  const a = i.atual;
  const pilulas = a && pronta ? posicionar(a.lotes, eixo, hoje) : [];
  const fim = Math.max(eixo.ini, ...pilulas.filter((p) => p.tipo === "data").map((p) => p.pos));
  const fala = a ? `${i.nome}: ${a.total > 0 ? comUnidade(a.total, a.unidade) : "acabou"}${a.lotes.map((l) => `, ${num(l.quantidade)} ${prazo(l.validade, hoje).txt}`).join("")}` : `${i.nome}: sem contagem`;
  return (
    <button className={`pq-r ${!a ? "falta" : a.total <= 0 ? "zero" : ""}`} onClick={onAbrir} aria-label={fala}>
      <span className="pq-nome">{i.nome}{a && a.contagem_id !== ultima && <small>de {diaCurto(a.quando)}</small>}</span>
      <span className="pq-tem">{!a ? <small>sem contagem</small> : a.total > 0 ? <><b>{num(a.total)}</b> <small>{comUnidade(a.total, a.unidade).replace(/^\S+ /, "")}</small></> : <small>acabou</small>}</span>
      <span className="pq-eixo">
        <i className="zona" style={{ width: `${eixo.ini}%` }} />
        {eixo.marcas.map((m) => <i key={m.dias} className="risco" style={{ left: `${m.pos}%` }} />)}
        <i className="agora" style={{ left: `${eixo.ini}%` }} />
        {fim > eixo.ini && <i className="fio" style={{ left: `${eixo.ini}%`, width: `${fim - eixo.ini}%` }} />}
        {pilulas.map((p, n) => (
          <i key={n} className={`pilula ${p.tipo === "data" ? prazo(p.validade, hoje).cls : p.tipo}`} style={{ left: `${p.pos}%` }} title={prazo(p.validade, hoje).txt}>{num(p.quantidade)}{p.alem ? " ›" : ""}</i>
        ))}
      </span>
    </button>
  );
}
