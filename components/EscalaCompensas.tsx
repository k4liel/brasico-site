"use client";

// Banco de compensas (09/11/2026; supabase/escala_compensas.sql). Uma compensa nasce quando se marca que a pessoa
// trabalhou num feriado (o prazo é o da convenção da cidade, lib/escala/convencoes.ts); a folga compensada (FC) da escala usa a mais antiga e só grava se houver
// compensa em aberto. Na escala fica só um botão com o número (no canto da barra); ele abre um painel lateral com
// os números, o saldo de cada pessoa (Em aberto), as já dadas e o "+ Adicionar compensa" (quem gerencia). Os feriados
// a confirmar saíram do painel em 09/12/2026 (pedido do dono): marca-se no bloquinho do feriado.
import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Gaveta from "./Gaveta";
import { erroDoBanco } from "@/lib/erroDoBanco";
import { montarFeriados, type FeriadosPorLocal } from "@/lib/escala/feriados";
import { convencaoDe, convencoesDe } from "@/lib/escala/convencoes";

export type Compensa = { id: number; origem: "feriado" | "ajuste"; feriado: string | null; motivo: string; vale_de?: string | null; vence_em: string | null; situacao: "aberta" | "usada" | "cancelada"; usada_dia: string | null; criado_em?: string };
// tambem: casas para onde a pessoa está emprestada (01/12/2026): o painel dessas casas mostra a pessoa também
export type PessoaComp = { cliente_id: number; id: number; nome: string; local: string; setor: string; tambem?: string[]; compensas: Compensa[]; a_confirmar: { dia: string; entrada: string | null; saida: string | null }[] };
export type CompDados = { hoje: string; socio: boolean; gerencia?: boolean; feriados: { dia: string; nome: string; origem: string }[];
  // Feriados pela cidade de cada casa (19/12/2026); sem a chave (banco antigo), vale a lista `feriados` em todas
  feriados_por_local?: FeriadosPorLocal; pessoas: PessoaComp[] };

const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const diasAte = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86400000);
const iniciais = (s: string) => s.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");

// Situação de uma compensa em aberto pelo prazo
export function prazo(c: Compensa, hoje: string): "vencida" | "vencendo" | "ok" {
  if (!c.vence_em) return "ok";
  const n = diasAte(hoje, c.vence_em);
  return n < 0 ? "vencida" : n <= 10 ? "vencendo" : "ok";
}
function textoPrazo(c: Compensa, hoje: string) {
  if (!c.vence_em) return "sem prazo";
  const n = diasAte(hoje, c.vence_em);
  return n < 0 ? `venceu há ${-n} ${-n === 1 ? "dia" : "dias"}` : n === 0 ? "vence hoje" : `${n} ${n === 1 ? "dia" : "dias"} · até ${br(c.vence_em)}`;
}

type Aba = "aberto" | "historico" | "adicionar";
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function EscalaCompensas({ supabase, dados, local, nomeDe, onMudou, franquia = false }: {
  supabase: SupabaseClient; dados: CompDados; local: string;
  nomeDe: (cliente: number, id: number, nome: string) => string; onMudou: () => void;
  // Franquia: a compensa de quem vem de outra casa só se dá (na escala); adicionar e cancelar é com a casa dela
  franquia?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<Aba>("aberto");
  const [erro, setErro] = useState("");
  const [feito, setFeito] = useState("");
  const [ocupado, setOcupado] = useState("");
  // Adicionar compensa (uma por vez): quem (cliente:id), a data e o motivo
  const [novo, setNovo] = useState({ chave: "", busca: "", dia: "", motivo: "" });
  const gerencia = dados.gerencia ?? dados.socio;
  const feriados = montarFeriados(dados.feriados, dados.feriados_por_local);
  const pessoas = dados.pessoas.filter((p) => !local || p.local === local || !!p.tambem?.includes(local));
  const ccts = convencoesDe(local ? [local] : pessoas.map((p) => p.local));
  const compensaTxt = ccts.length === 1 ? `uma compensa ${ccts[0].feriado.noMes ? "que vale" : "de"} ${ccts[0].feriado.vale}` : `uma compensa (${ccts.map((c) => `${c.cidade}: ${c.feriado.vale}`).join("; ")})`;
  const cuida = (p: PessoaComp) => gerencia && (!franquia || p.local === local);
  const nome = (p: PessoaComp) => nomeDe(p.cliente_id, p.id, p.nome);
  const chaveP = (p: PessoaComp) => `${p.cliente_id}:${p.id}`;
  const saldoDe = (p: PessoaComp) => p.compensas.filter((c) => c.situacao === "aberta").length;
  const abertas = pessoas.flatMap((p) => p.compensas.filter((c) => c.situacao === "aberta").map((c) => ({ p, c })));
  const vencidas = abertas.filter((x) => prazo(x.c, dados.hoje) === "vencida");
  const vencendo = abertas.filter((x) => prazo(x.c, dados.hoje) === "vencendo");
  const dadas = pessoas.flatMap((p) => p.compensas.filter((c) => c.situacao === "usada").map((c) => ({ p, c })))
    .sort((a, b) => (b.c.usada_dia ?? "").localeCompare(a.c.usada_dia ?? ""));
  // Saldo de cada pessoa com compensa em aberto (as vencidas primeiro)
  const comSaldo = pessoas.map((p) => ({ p, ab: p.compensas.filter((c) => c.situacao === "aberta") })).filter((x) => x.ab.length)
    .sort((a, b) => Number(b.ab.some((c) => prazo(c, dados.hoje) === "vencida")) - Number(a.ab.some((c) => prazo(c, dados.hoje) === "vencida"))
      || (a.ab[0].vence_em ?? "9").localeCompare(b.ab[0].vence_em ?? "9"));
  const alerta = vencidas.length ? "erro" : vencendo.length ? "aviso" : "";
  const escolhida = pessoas.find((p) => chaveP(p) === novo.chave);
  const ferReg = convencaoDe(escolhida?.local ?? local).feriado;
  // Feriado de um dia na casa da pessoa escolhida (ainda sem pessoa: na casa da aba)
  const feriadoNa = (dia: string, chave: string) => feriados.doLocal(pessoas.find((p) => chaveP(p) === chave)?.local ?? local).get(dia);
  const ferNovo = feriadoNa(novo.dia, novo.chave);
  const achadas = pessoas.filter(cuida).filter((p) => !novo.busca.trim() || semAcento(`${nome(p)} ${p.nome} ${p.setor} ${p.local}`).includes(semAcento(novo.busca.trim())))
    .sort((a, b) => (a.setor || a.local).localeCompare(b.setor || b.local) || nome(a).localeCompare(nome(b)));

  async function rpc(chave: string, fn: string, args: Record<string, unknown>) {
    setOcupado(chave);
    setErro("");
    const { error } = await supabase.rpc(fn, args);
    setOcupado("");
    if (error) { setErro(erroDoBanco(error, "Não deu para salvar agora. Tente de novo.")); return false; }
    onMudou();
    return true;
  }
  function abrir() {
    setAba("aberto");
    setErro("");
    setFeito("");
    setAberto(true);
  }
  function adicionarPara(p?: PessoaComp) {
    setNovo({ chave: p ? chaveP(p) : "", busca: "", dia: dados.hoje, motivo: feriadoNa(dados.hoje, p ? chaveP(p) : "") ?? "" });
    setErro("");
    setFeito("");
    setAba("adicionar");
  }
  // Troca a pessoa; o motivo que veio sozinho do feriado acompanha a cidade dela (o escrito à mão fica)
  function escolher(chave: string) {
    setNovo({ ...novo, chave, busca: "", motivo: novo.motivo === (ferNovo ?? "") ? feriadoNa(novo.dia, chave) ?? "" : novo.motivo });
  }
  async function salvarNova() {
    if (!escolhida || !novo.dia || !novo.motivo.trim()) return;
    if (await rpc("adicionar", "escala_compensa_adicionar", { p_cliente: escolhida.cliente_id, p_pessoa: escolhida.id, p_dia: novo.dia, p_motivo: novo.motivo.trim() })) {
      setFeito(`✓ Compensa adicionada para ${nome(escolhida)}: ${novo.motivo.trim()} (${br(novo.dia)}).`);
      setNovo({ chave: "", busca: "", dia: "", motivo: "" });
      setAba("aberto");
    }
  }

  return (
    <>
      <button className={`ep-icone-botao${alerta ? ` ${alerta}` : ""}`} onClick={abrir} title="Banco de compensas: feriados trabalhados e folgas compensadas">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /><path d="m9 15 2 2 4-4" /></svg>
        Compensas
        <b>{abertas.length}</b>
      </button>

      {aberto && (
        <Gaveta titulo="Banco de compensas" sub={`Feriado trabalhado vira ${compensaTxt}; a folga compensada (FC) só sai com compensa em aberto.`} fechar={() => setAberto(false)}
          topo={
            <>
              <div className="cmp-numeros">
                <div><span>Em aberto</span><b>{abertas.length}</b></div>
                <div className={vencendo.length ? "aviso" : ""}><span>Vencendo</span><b>{vencendo.length}</b><small>em até 10 dias</small></div>
                <div className={vencidas.length ? "erro" : ""}><span>Vencidas</span><b>{vencidas.length}</b></div>
              </div>
              <div className="cmp-barra">
                <nav className="fx-abas" role="tablist">
                  {([["aberto", "Em aberto"], ["historico", "Já dadas"]] as [Aba, string][]).map(([v, t]) => (
                    <button key={v} role="tab" aria-selected={aba === v} className={aba === v ? "on" : ""} onClick={() => { setAba(v); setErro(""); }}>{t}</button>
                  ))}
                </nav>
                {gerencia && aba !== "adicionar" && <button className="small cmp-novo" onClick={() => adicionarPara()}>+ Adicionar compensa</button>}
              </div>
            </>
          }>
          {erro && <p className="tv-alerta">{erro}</p>}
          {feito && aba === "aberto" && <p className="cmp-feito">{feito}</p>}

          {aba === "aberto" && (comSaldo.length === 0
            ? <p className="cmp-vazio">Ninguém com compensa em aberto. A compensa nasce quando você marca, no bloquinho de um feriado, que a pessoa trabalhou{gerencia ? ", ou pelo botão “+ Adicionar compensa”" : ""}.</p>
            : (
              <ul className="cmp-pessoas">
                {comSaldo.map(({ p, ab }) => (
                  <li key={chaveP(p)} className="cmp-pessoa">
                    <i className="cmp-avatar">{iniciais(nome(p))}</i>
                    <span className="cmp-quem"><b>{nome(p)}</b><small>{p.setor || p.local}</small></span>
                    <span className="cmp-direita">
                      {cuida(p) && <button className="cmp-mais" onClick={() => adicionarPara(p)} title={`Adicionar compensa para ${nome(p)}`} aria-label={`Adicionar compensa para ${nome(p)}`}>+</button>}
                      <span className="cmp-saldo" title="Compensas em aberto">{ab.length}</span>
                    </span>
                    <ul className="cmp-itens">
                      {ab.map((c) => (
                        <li key={c.id} className={`cmp-item p-${prazo(c, dados.hoje)}`}>
                          <span>{c.origem === "feriado" && c.feriado ? <>{feriados.nome(c.feriado, p.local) ?? "Feriado"} <small>{br(c.feriado)}</small></> : <>{c.motivo || "Compensa"}{c.feriado && <small>{br(c.feriado)}</small>}</>}</span>
                          <em>{textoPrazo(c, dados.hoje)}</em>
                          {cuida(p) && (
                            <button onClick={() => { if (confirm("Cancelar esta compensa? Ela sai do saldo da pessoa.")) rpc(`c${c.id}`, "escala_compensa_cancelar", { p_id: c.id }); }} disabled={ocupado === `c${c.id}`} title="Cancelar esta compensa" aria-label="Cancelar compensa">×</button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ))}

          {aba === "historico" && (dadas.length === 0
            ? <p className="cmp-vazio">Nenhuma folga compensada dada ainda.</p>
            : (
              <ul className="cmp-historico">
                {dadas.map(({ p, c }) => (
                  <li key={c.id}>
                    <span className="cmp-data">{c.usada_dia ? br(c.usada_dia) : "—"}</span>
                    <span className="cmp-quem"><b>{nome(p)}</b><small>{p.setor || p.local}</small></span>
                    <span className="muted small">folga do {c.feriado ? `${feriados.nome(c.feriado, p.local) ?? "feriado"} (${br(c.feriado)})` : `${c.motivo}${c.feriado ? ` (${br(c.feriado)})` : ""}`}</span>
                  </li>
                ))}
              </ul>
            ))}

          {/* Adicionar compensa (09/12/2026, pedido do dono: "bem intuitivo: adicionar compensa, escolhe a pessoa e lança") */}
          {aba === "adicionar" && gerencia && (
            <section className="cmp-add">
              <header className="cmp-add-topo">
                <b>Adicionar compensa</b>
                <button className="ghost small" onClick={() => setAba("aberto")}>Cancelar</button>
              </header>

              <div className="cmp-passo">
                <span className="cmp-passo-n">1</span>
                <div className="cmp-passo-corpo">
                  <b>Para quem?</b>
                  {escolhida ? (
                    <div className="cmp-escolhida">
                      <i className="cmp-avatar">{iniciais(nome(escolhida))}</i>
                      <span className="cmp-quem"><b>{nome(escolhida)}</b><small>{escolhida.setor || escolhida.local} · tem {saldoDe(escolhida)} em aberto</small></span>
                      <button className="ghost small" onClick={() => escolher("")}>Trocar</button>
                    </div>
                  ) : (
                    <>
                      <input className="cmp-busca" autoFocus value={novo.busca} onChange={(e) => setNovo({ ...novo, busca: e.target.value })} placeholder="Procure pelo nome ou setor…" />
                      <ul className="cmp-escolher">
                        {achadas.length === 0 && <li className="muted small">Ninguém com esse nome.</li>}
                        {achadas.map((p) => (
                          <li key={chaveP(p)}>
                            <button onClick={() => escolher(chaveP(p))}>
                              <i className="cmp-avatar">{iniciais(nome(p))}</i>
                              <span className="cmp-quem"><b>{nome(p)}</b><small>{p.setor || p.local}</small></span>
                              {saldoDe(p) > 0 && <span className="cmp-saldo" title="Compensas em aberto">{saldoDe(p)}</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </div>

              <div className={`cmp-passo${escolhida ? "" : " off"}`}>
                <span className="cmp-passo-n">2</span>
                <div className="cmp-passo-corpo">
                  <b>Qual a data?</b>
                  <input type="date" className="cmp-data-campo" disabled={!escolhida} value={novo.dia} max={dados.hoje}
                    onChange={(e) => { const dia = e.target.value; const fer = feriadoNa(dia, novo.chave);
                      setNovo({ ...novo, dia, motivo: fer && (!novo.motivo.trim() || feriados.ehNome(novo.motivo)) ? fer : novo.motivo }); }} />
                  {novo.dia && ferNovo && <small className="muted">É feriado: {ferNovo}.</small>}
                </div>
              </div>

              <div className={`cmp-passo${escolhida ? "" : " off"}`}>
                <span className="cmp-passo-n">3</span>
                <div className="cmp-passo-corpo">
                  <b>Motivo</b>
                  <input disabled={!escolhida} value={novo.motivo} onChange={(e) => setNovo({ ...novo, motivo: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") salvarNova(); }} placeholder="Ex.: Proclamação da República, domingo trabalhado…" />
                </div>
              </div>

              <footer className="cmp-add-fim">
                <small className="muted">Vale {ferReg.vale} {ferReg.noMes ? "da data" : "a partir da data"}, como a do feriado.</small>
                <button disabled={!escolhida || !novo.dia || !novo.motivo.trim() || ocupado === "adicionar"} onClick={salvarNova}>
                  {ocupado === "adicionar" ? "Adicionando…" : !escolhida ? "Escolha a pessoa" : !novo.dia ? "Escolha a data" : !novo.motivo.trim() ? "Escreva o motivo" : `Adicionar compensa para ${nome(escolhida).split(" ")[0]}`}
                </button>
              </footer>
            </section>
          )}
        </Gaveta>
      )}
    </>
  );
}
