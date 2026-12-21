"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LOGO, comUnidade, dataVal, diaCurto, hojeISO, num, prazo, quando, type Prazo } from "@/lib/estoque/formato";
import { ordenarLotes, porGrupo, semAcento, type Atual, type Contagem, type Dados, type Item, type Linha } from "@/lib/estoque/producao";
import Topo from "./Topo";
import { TopoSimples } from "./Compras";
import TelaContagem from "./ProducaoContagem";

// Produção · Estoque (Operação; rota /producao/estoque; 21/12/2026, pedido do dono): a contagem do que está guardado
// na produção do Sempre Vivo, com a lista da folha impressa. É outro lugar, não a Câmara fria (a da fazenda, /estoque):
// contar aqui não muda o saldo de lá. O estoque mostrado é a última contagem concluída de cada item.
// A tela de contar fica em components/ProducaoContagem.tsx. Banco: supabase/producao_estoque.sql.
type Filtro = "todos" | "vencido" | "logo" | "zerado" | "falta";
type ItemAtual = Item & { atual: Atual | null };

const UNIDADES = ["kg", "L", "porção", "un", "bolinha", "pacote", "caixa"];

export default function ProducaoEstoque({ userEmail }: { userEmail: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [dados, setDados] = useState<Dados | null | undefined>(undefined);
  const [eu, setEu] = useState<{ papel: string | null; nome: string }>({ papel: null, nome: "" });
  const [erro, setErro] = useState("");
  const [contando, setContando] = useState<string | null>(null);
  const [lista, setLista] = useState(false);
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busca, setBusca] = useState("");
  const [abrindo, setAbrindo] = useState(false);
  const hoje = hojeISO();

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("producao_estoque_dados");
    if (error) return setErro("Não consegui ler o estoque agora. Atualize a página em instantes.");
    setErro("");
    setDados(data as Dados | null);
  }, [supabase]);
  useEffect(() => {
    supabase.rpc("operacao_eu").then(({ data }) => {
      const r = (data ?? {}) as { papel: string | null; pessoa: { nome: string } | null };
      setEu({ papel: r.papel ?? null, nome: r.pessoa?.nome ?? "" });
    });
    carregar();
  }, [supabase, carregar]);

  // Outra pessoa abriu, concluiu ou corrigiu uma contagem: a página relê (junta os avisos que chegam juntos)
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
      <div className="pagina">
        {topo}
        <main className="miolo"><p className="vazio muted">{erro || (dados === null ? "Você não tem acesso ao estoque da produção." : "Carregando…")}</p></main>
      </div>
    );
  }

  const aberta = dados.contagens.find((c) => !c.concluida_em) ?? null;
  const concluidas = dados.contagens.filter((c) => c.concluida_em);
  const ativos = dados.itens.filter((i) => i.ativo);

  async function abrir() {
    if (abrindo) return;
    setAbrindo(true);
    setErro("");
    let nome = eu.nome;
    try { nome = localStorage.getItem("brasico-contagem-nome") || nome; } catch {}
    const { data, error } = await supabase.rpc("producao_contagem_abrir", { p_contado_por: nome || null });
    if (error) setErro(error.message);
    else { await carregar(); setContando(data as string); window.scrollTo({ top: 0 }); }
    setAbrindo(false);
  }

  const emContagem = contando ? dados.contagens.find((c) => c.id === contando) ?? null : null;
  if (emContagem) {
    return (
      <div className="pagina">
        {topo}
        <TelaContagem key={emContagem.id} contagem={emContagem} itens={dados.itens}
          onSair={async () => { await carregar(); setContando(null); window.scrollTo({ top: 0 }); }} />
      </div>
    );
  }

  const comAtual: ItemAtual[] = ativos.map((i) => ({ ...i, atual: dados.atual.find((a) => a.item_id === i.id) ?? null }));
  const tem = (i: ItemAtual) => (i.atual?.total ?? 0) > 0;
  const temLote = (i: ItemAtual, cls: Prazo["cls"]) => !!i.atual?.lotes.some((l) => prazo(l.validade, hoje).cls === cls);
  const conta: Record<Filtro, ItemAtual[]> = {
    todos: comAtual.filter(tem), vencido: comAtual.filter((i) => temLote(i, "vencido")), logo: comAtual.filter((i) => temLote(i, "logo")),
    zerado: comAtual.filter((i) => i.atual && !tem(i)), falta: comAtual.filter((i) => !i.atual),
  };
  const termo = semAcento(busca);
  const grupos = porGrupo(comAtual).map((g) => {
    const passa = g.itens.filter((i) => !termo || semAcento(i.nome).includes(termo));
    const inteiro = filtro === "todos";
    return { nome: g.nome, cartoes: passa.filter((i) => conta[filtro].includes(i)),
      zerados: inteiro ? passa.filter((i) => i.atual && !tem(i)) : [], falta: inteiro ? passa.filter((i) => !i.atual) : [] };
  }).filter((g) => g.cartoes.length || g.zerados.length || g.falta.length);
  const ultima = concluidas[0] ?? null;
  const itemDetalhe = comAtual.find((i) => i.id === detalhe) ?? null;
  const filtros: [Filtro, string][] = [["todos", "Com estoque"], ["vencido", "Vencidos"], ["logo", `Vencem em ${LOGO} dias`], ["zerado", "Zerados"], ["falta", "Não contados"]];

  return (
    <div className="pagina">
      {topo}
      <main className="miolo tv es nf-larga cm pq">
        <div className="es-topo">
          <div>
            <span className="es-sobre">Operação · Sempre Vivo</span>
            <h1>Produção · Estoque</h1>
            <p>O que está guardado na produção, pela última contagem. A câmara fria da fazenda fica na página <a href="/estoque">Câmara fria</a>.</p>
          </div>
          {dados.edita && (
            <div className="pq-acoes">
              <button className="ghost" onClick={() => setLista(true)}>Lista de itens</button>
              <button onClick={abrir} disabled={abrindo}>{abrindo ? "Abrindo…" : aberta ? "Continuar contagem" : "Fazer contagem"}</button>
            </div>
          )}
        </div>
        {erro && <p className="es-aviso" role="alert">{erro}</p>}

        {aberta && (
          <p className="pq-andamento">
            <i aria-hidden="true" />
            <span><b>Contagem em andamento</b>{aberta.contado_por ? ` por ${aberta.contado_por}` : ""}, começada em {quando(aberta.criada_em)}: {aberta.contados} de {ativos.length} itens. O estoque daqui só muda quando ela for concluída.</span>
          </p>
        )}

        {!ultima ? (
          <section className="pq-vazio">
            <h2>Nenhuma contagem concluída ainda</h2>
            <p>A lista já está pronta, com {ativos.length} itens. {dados.edita ? "Faça a primeira contagem para ver aqui quanto tem de cada coisa e o que está perto de vencer." : "Quando a primeira contagem for concluída, os números aparecem aqui."}</p>
          </section>
        ) : (
          <div className="cm-nums">
            <button className={`cm-num ${filtro === "todos" ? "on" : ""}`} onClick={() => setFiltro("todos")}>
              <small>Itens com estoque</small><b>{conta.todos.length}</b><span>de {ativos.length} da lista</span></button>
            <button className={`cm-num ${conta.vencido.length ? "ruim" : ""} ${filtro === "vencido" ? "on" : ""}`} onClick={() => setFiltro("vencido")}>
              <small>Vencidos</small><b>{conta.vencido.length}</b><span>{conta.vencido.map((s) => s.nome).join(", ") || "nenhum lote vencido"}</span></button>
            <button className={`cm-num ${conta.logo.length ? "atencao" : ""} ${filtro === "logo" ? "on" : ""}`} onClick={() => setFiltro("logo")}>
              <small>Vencem em {LOGO} dias</small><b>{conta.logo.length}</b><span>{conta.logo.map((s) => s.nome).join(", ") || "nada perto de vencer"}</span></button>
            <a className="cm-num" href="#contagens">
              <small>Última contagem</small><b>{diaCurto(ultima.quando)}</b><span>{ultima.contado_por ? `por ${ultima.contado_por} · ` : ""}{ultima.contados} {ultima.contados === 1 ? "item contado" : "itens contados"}</span></a>
          </div>
        )}

        <div className="cm-ferr">
          <input type="search" value={busca} onChange={(v) => setBusca(v.target.value)} placeholder="Procurar item…" aria-label="Procurar item" />
          {ultima && (
            <div className="cm-chips" role="group" aria-label="Filtro">
              {filtros.map(([k, t]) => (
                <button key={k} aria-pressed={filtro === k} className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{t}<span>{conta[k].length}</span></button>
              ))}
            </div>
          )}
        </div>

        {grupos.map((g) => (
          <section key={g.nome} className="cm-grupo2">
            <header><h2>{g.nome}</h2><span>{!ultima ? `${g.falta.length} itens` : filtro === "todos" ? `${g.cartoes.length} com estoque` : `${g.cartoes.length} ${g.cartoes.length === 1 ? "item" : "itens"}`}</span></header>
            {g.cartoes.length > 0 && <div className="cm-cards">{g.cartoes.map((i) => <Cartao key={i.id} i={i} hoje={hoje} ultima={ultima?.id} onAbrir={() => setDetalhe(i.id)} />)}</div>}
            {g.zerados.length > 0 && <p className="cm-zerados">Zerados: {g.zerados.map((z) => z.nome).join(", ")}</p>}
            {g.falta.length > 0 && <p className="cm-zerados">{ultima ? "Ainda não contados: " : ""}{g.falta.map((z) => z.nome).join(", ")}</p>}
          </section>
        ))}
        {!grupos.length && <p className="muted vazio">Nenhum item com esse filtro.</p>}

        {concluidas.length > 0 && (
          <Contagens contagens={concluidas} itens={dados.itens} edita={dados.edita} onCorrigir={(id) => { setContando(id); window.scrollTo({ top: 0 }); }} onPronto={carregar} />
        )}
      </main>
      {itemDetalhe?.atual && <Detalhe i={itemDetalhe} atual={itemDetalhe.atual} hoje={hoje} onFechar={() => setDetalhe(null)} />}
      {lista && <ListaItens itens={dados.itens} onFechar={() => setLista(false)} onPronto={carregar} />}
    </div>
  );
}

function Cartao({ i, hoje, ultima, onAbrir }: { i: ItemAtual; hoje: string; ultima?: string; onAbrir: () => void }) {
  const a = i.atual;
  if (!a) return <div className="cm-card zerado pq-parado"><span className="cm-card-topo"><strong>{i.nome}</strong></span><span className="cm-card-total"><small>ainda não contado</small></span></div>;
  const lotes = ordenarLotes(a.lotes);
  const venc = lotes.some((l) => prazo(l.validade, hoje).cls === "vencido");
  const logo = !venc && lotes.some((l) => prazo(l.validade, hoje).cls === "logo");
  return (
    <button className={`cm-card ${venc ? "vencido" : logo ? "logo" : ""} ${a.total <= 0 ? "zerado" : ""}`} onClick={onAbrir}>
      <span className="cm-card-topo">
        <strong>{i.nome}</strong>
        {venc ? <em className="cm-selo vencido">vencido</em> : logo ? <em className="cm-selo logo">vence logo</em> : null}
      </span>
      <span className="cm-card-total">
        <b>{a.total > 0 ? comUnidade(a.total, a.unidade) : "Não tem"}</b>
        {/* só avisa a data quando o número é de uma contagem mais antiga que a última */}
        {a.contagem_id !== ultima && <small>contado em {diaCurto(a.quando)}, não entrou na última contagem</small>}
      </span>
      {lotes.length > 0 && (
        <>
          <span className="cm-card-barra" aria-hidden="true">{lotes.map((l, n) => <i key={n} className={prazo(l.validade, hoje).cls} style={{ flexGrow: l.quantidade / a.total }} />)}</span>
          <span className="cm-card-lotes">
            {lotes.slice(0, 4).map((l, n) => {
              const p = prazo(l.validade, hoje);
              return <span key={n} className={p.cls} title={p.txt}><span><i aria-hidden="true" />{l.validade ? dataVal(l.validade) : "sem validade"}</span><b>{comUnidade(l.quantidade, a.unidade)}</b></span>;
            })}
            {lotes.length > 4 && <span className="mais">+ {lotes.length - 4} lotes</span>}
          </span>
        </>
      )}
    </button>
  );
}

function Lateral({ sobre, titulo, onFechar, children }: { sobre: string; titulo: string; onFechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onFechar]);
  return (
    <div className="cm-fundo cm pq" onClick={onFechar}>
      <aside className="cm-painel" role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <header className="cm-painel-topo">
          <div><span className="es-sobre">{sobre}</span><h2>{titulo}</h2></div>
          <button className="ghost small" onClick={onFechar} aria-label="Fechar">✕</button>
        </header>
        {children}
      </aside>
    </div>
  );
}

function Detalhe({ i, atual, hoje, onFechar }: { i: Item; atual: Atual; hoje: string; onFechar: () => void }) {
  return (
    <Lateral sobre={i.grupo} titulo={i.nome} onFechar={onFechar}>
      <div className="cm-painel-total"><b>{atual.total > 0 ? comUnidade(atual.total, atual.unidade) : "Não tem"}</b><small>contado em {quando(atual.quando)}</small></div>
      {atual.lotes.length > 0 && (
        <table className="cm-tabela">
          <thead><tr><th>Validade</th><th>Situação</th><th className="num">Quantidade</th></tr></thead>
          <tbody>
            {ordenarLotes(atual.lotes).map((l, n) => {
              const p = prazo(l.validade, hoje);
              return (
                <tr key={n}><td>{l.validade ? dataVal(l.validade) : "—"}</td>
                  <td><span className={`cm-situacao ${p.cls}`}>{p.cls === "ok" ? `faltam ${p.dias} dias` : p.txt.replace(/ \(.*\)$/, "")}</span></td>
                  <td className="num"><b>{comUnidade(l.quantidade, atual.unidade)}</b></td></tr>
              );
            })}
          </tbody>
        </table>
      )}
      {atual.observacao && <><h3>Observação</h3><p>{atual.observacao}</p></>}
    </Lateral>
  );
}

// Contagens feitas: cada uma abre com os itens; dá para corrigir ou tirar
function Contagens({ contagens, itens, edita, onCorrigir, onPronto }: { contagens: Contagem[]; itens: Item[]; edita: boolean; onCorrigir: (id: string) => void; onPronto: () => void }) {
  const supabase = useMemo(() => createClient(), []);
  const [aberta, setAberta] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [certeza, setCerteza] = useState(false);
  const [msg, setMsg] = useState("");
  const [mostrar, setMostrar] = useState(10);
  const ordem = new Map(itens.map((i, n) => [i.id, n]));
  const nomes = new Map(itens.map((i) => [i.id, i.nome]));

  async function alternar(id: string) {
    setCerteza(false); setMsg("");
    if (aberta === id) return setAberta(null);
    setAberta(id); setLinhas(null);
    const { data, error } = await supabase.rpc("producao_contagem_ler", { p_contagem: id });
    if (error) return setMsg("Não consegui abrir esta contagem.");
    setLinhas((data ?? []) as Linha[]);
  }
  async function retirar(id: string) {
    const { error } = await supabase.rpc("producao_contagem_remover", { p_contagem: id });
    if (error) return setMsg(error.message);
    setAberta(null); setCerteza(false);
    onPronto();
  }
  return (
    <section className="cm-peds" id="contagens">
      <header className="cm-peds-topo"><div><h2>Contagens feitas</h2><span>clique numa contagem para abrir ou fechar</span></div></header>
      <div className="cm-peds-lista">
        {contagens.slice(0, mostrar).map((c) => {
          const on = aberta === c.id;
          return (
            <article key={c.id} className={`cm-ped contagem ${on ? "aberto" : ""}`}>
              <button className="cm-ped-cabeca" aria-expanded={on} onClick={() => alternar(c.id)}>
                <span className="cm-ped-sinal" aria-hidden="true">=</span>
                <span className="cm-ped-titulo"><strong>{quando(c.quando)}</strong>
                  <small>{c.contados} {c.contados === 1 ? "item contado" : "itens contados"}{c.contado_por ? ` · por ${c.contado_por}` : ""}{c.origem === "conector" ? " · pelo Claude" : ""}{c.observacao ? ` · ${c.observacao}` : ""}</small></span>
                <span className="cm-ped-seta" aria-hidden="true" />
              </button>
              {on && (
                <div className="cm-ped-corpo">
                  {msg && <p className="pq-erro" role="alert">{msg}</p>}
                  {!linhas ? !msg && <p className="muted">Abrindo…</p> : (
                    <ul>
                      {[...linhas].sort((a, b) => (ordem.get(a.item_id) ?? 0) - (ordem.get(b.item_id) ?? 0)).map((l) => (
                        <li key={l.item_id}>
                          <span className="cm-ped-item">{nomes.get(l.item_id) ?? "—"}{l.observacao && <small className="pq-nota"> · {l.observacao}</small>}</span>
                          <span className="cm-ped-val">{ordenarLotes(l.lotes).filter((x) => x.validade).map((x) => (l.lotes.length > 1 ? `${num(x.quantidade)} até ${dataVal(x.validade!)}` : `val. ${dataVal(x.validade!)}`)).join(" · ")}</span>
                          <b className="cm-ped-qtd">{l.total > 0 ? comUnidade(l.total, l.unidade) : "não tem"}</b>
                        </li>
                      ))}
                    </ul>
                  )}
                  {edita && (
                    <div className="pq-ped-acoes">
                      {certeza ? (<><span>Tirar esta contagem? Os itens dela voltam para o número da contagem anterior.</span>
                        <button className="ghost small" onClick={() => setCerteza(false)}>Não</button><button className="ghost small danger" onClick={() => retirar(c.id)}>Tirar</button></>)
                        : (<><button className="ghost small" onClick={() => onCorrigir(c.id)}>Corrigir</button><button className="ghost small" onClick={() => setCerteza(true)}>Tirar contagem</button></>)}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {contagens.length > mostrar && <button className="ghost cm-peds-mais" onClick={() => setMostrar((n) => n + 10)}>Mostrar mais ({contagens.length - mostrar})</button>}
    </section>
  );
}

// O que entra na contagem: incluir, mudar nome e unidade, ordem e tirar da lista
function ListaItens({ itens, onFechar, onPronto }: { itens: Item[]; onFechar: () => void; onPronto: () => Promise<void> }) {
  const supabase = useMemo(() => createClient(), []);
  const [msg, setMsg] = useState("");
  const fora = itens.filter((i) => !i.ativo);
  const grupos = porGrupo(itens.filter((i) => i.ativo));
  const [novo, setNovo] = useState({ nome: "", grupo: grupos[0]?.nome ?? "", unidade: "kg" });

  async function salvar(i: Partial<Item> & { nome: string; grupo: string; unidade: string }) {
    setMsg("");
    if (!i.nome.trim() || !i.grupo.trim()) { setMsg("Escreva o nome e o grupo do item."); return false; }
    const { error } = await supabase.rpc("producao_estoque_item_salvar", { p_id: i.id ?? null, p_nome: i.nome, p_grupo: i.grupo, p_unidade: i.unidade, p_ativo: i.ativo ?? true });
    if (error) { setMsg(error.message); return false; }
    await onPronto();
    return true;
  }
  // sobe ou desce dentro do grupo; a ordem dos grupos é a do primeiro item de cada um
  async function mover(g: Item[], n: number, passo: number) {
    const nova = [...g];
    [nova[n], nova[n + passo]] = [nova[n + passo], nova[n]];
    const { error } = await supabase.rpc("producao_estoque_itens_ordenar", { p_ids: grupos.flatMap((x) => (x.itens === g ? nova : x.itens)).map((i) => i.id) });
    if (error) return setMsg(error.message);
    onPronto();
  }
  return (
    <Lateral sobre="Produção · Estoque" titulo="Lista de itens" onFechar={onFechar}>
      <p className="muted">O que entra na contagem. Tirar um item da lista não apaga as contagens antigas dele.</p>
      {msg && <p className="pq-erro" role="alert">{msg}</p>}
      <form className="pq-novo" onSubmit={async (e) => { e.preventDefault(); if (await salvar(novo)) setNovo({ ...novo, nome: "" }); }}>
        <h3>Incluir item</h3>
        <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome do item" aria-label="Nome do item novo" />
        <input list="pq-grupos" value={novo.grupo} onChange={(e) => setNovo({ ...novo, grupo: e.target.value })} placeholder="Grupo" aria-label="Grupo do item novo" />
        <SeletorUnidade valor={novo.unidade} onMudar={(unidade) => setNovo({ ...novo, unidade })} rotulo="Unidade do item novo" />
        <button disabled={!novo.nome.trim()}>Incluir</button>
        <datalist id="pq-grupos">{grupos.map((g) => <option key={g.nome} value={g.nome} />)}</datalist>
      </form>
      {grupos.map((g) => (
        <section key={g.nome}>
          <h3>{g.nome}</h3>
          <ul className="pq-lista">
            {g.itens.map((i, n) => (
              <li key={i.id}>
                <span className="pq-ordem">
                  <button disabled={n === 0} onClick={() => mover(g.itens, n, -1)} aria-label={`Subir ${i.nome}`}>▲</button>
                  <button disabled={n === g.itens.length - 1} onClick={() => mover(g.itens, n, 1)} aria-label={`Descer ${i.nome}`}>▼</button>
                </span>
                <input key={i.nome} defaultValue={i.nome} aria-label={`Nome de ${i.nome}`}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={async (e) => { const campo = e.currentTarget; const nome = campo.value.trim(); if (nome !== i.nome && !(await salvar({ ...i, nome }))) campo.value = i.nome; }} />
                <SeletorUnidade valor={i.unidade} onMudar={(unidade) => salvar({ ...i, unidade })} rotulo={`Unidade de ${i.nome}`} />
                <button className="pq-tirar" onClick={() => salvar({ ...i, ativo: false })} aria-label={`Tirar ${i.nome} da lista`} title="Tirar da lista">×</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {fora.length > 0 && (
        <section><h3>Fora da lista</h3>
          <ul className="pq-lista fora">{fora.map((i) => <li key={i.id}><span>{i.nome}</span><button className="ghost small" onClick={() => salvar({ ...i, ativo: true })}>Voltar</button></li>)}</ul>
        </section>
      )}
    </Lateral>
  );
}

function SeletorUnidade({ valor, onMudar, rotulo }: { valor: string; onMudar: (v: string) => void; rotulo: string }) {
  return (
    <select value={valor} onChange={(e) => onMudar(e.target.value)} aria-label={rotulo}>
      {(UNIDADES.includes(valor) ? UNIDADES : [valor, ...UNIDADES]).map((u) => <option key={u}>{u}</option>)}
    </select>
  );
}
