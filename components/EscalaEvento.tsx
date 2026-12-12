"use client";

// Escala de evento (12/12/2026, pedido do dono: Let's Pipa, "A com a B": a linha do tempo do dia e a semana de cada
// pessoa, "dia a dia, hora a hora, tudo organizado"). Banco: supabase/escala_evento.sql (evento → dias → operações →
// horários de serviço → vagas → turnos). Contas: lib/escala/evento.ts. Só sócios (evento_escala_pode).
// - Dia: escolhe o dia; gente por hora (clicar numa hora mostra quem trabalha, chega e sai); cada operação com a faixa do
//   serviço ao público e uma linha por função (ou por pessoa), do começo do dia (06:00) às 10:00 do dia seguinte.
// - Semana: uma linha por pessoa e os dias lado a lado, com as horas e o aviso de descanso curto ou turno que se cruza.
// Tudo se edita nos painéis laterais (vaga, operação, dia, pessoas); nada se apaga (arquivar).
import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Gaveta from "./Gaveta";
import {
  CORES, alertasDaPessoa, cobertura, ddmm, diaSemana, diasDoEvento, duracao, hm, iniciais, lerHora, liquido, naHora,
  nomeCurto, passaMeiaNoite, somarDias, turnosDaPessoa,
  type Alerta, type DadosEvento, type Operacao, type PessoaEvento, type Turno, type Vaga,
} from "@/lib/escala/evento";

type Painel =
  | { tipo: "vaga"; id: number }
  | { tipo: "nova-vaga"; operacao: number; dia: string }
  | { tipo: "operacao"; id: number | null }
  | { tipo: "dia"; dia: string }
  | { tipo: "pessoas" }
  | { tipo: "pessoa"; id: number };
type Equipe = { cliente_id: number; pessoa_id: number; nome: string; local: string; setor: string };

const cor = (c: string) => `var(--ev-${CORES.some((x) => x.id === c) ? c : "pre"})`;
const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };

// Agora no relógio de Fortaleza, já como dia do evento (antes das 06:00 ainda é o dia anterior)
function agoraNoEvento(diaIni: number) {
  const d = new Date(Date.now() - 3 * 3600000);
  let dia = d.toISOString().slice(0, 10), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m < diaIni) { dia = new Date(Date.parse(`${dia}T12:00:00Z`) - 86400000).toISOString().slice(0, 10); m += 1440; }
  return { dia, m };
}

export default function EscalaEvento({ supabase, evento = "lets-pipa-2027" }: { supabase: SupabaseClient; evento?: string }) {
  const [dados, setDados] = useState<DadosEvento | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [dia, setDia] = useState("");
  const [visao, setVisao] = useState<"dia" | "semana">("dia");
  const [detalhe, setDetalhe] = useState<"funcao" | "pessoa">("funcao");
  const [filtroOps, setFiltroOps] = useState<Set<number>>(new Set());
  const [hora, setHora] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const [painel, setPainel] = useState<Painel | null>(null);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("evento_escala_dados", { p_evento: evento });
    if (error) { setErro(error.message); return; }
    setErro("");
    setDados(data as DadosEvento);
  }, [supabase, evento]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const v = ler("brasico-evento-visao"); if (v === "semana" || v === "dia") setVisao(v);
    const d = ler("brasico-evento-detalhe"); if (d === "pessoa" || d === "funcao") setDetalhe(d);
  }, []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 3800); return () => clearTimeout(t); }, [aviso]);

  const dias = useMemo(() => (dados ? diasDoEvento(dados.evento) : []), [dados]);
  // Dia aberto: o guardado no aparelho, senão hoje (se for dia do evento), senão o primeiro
  useEffect(() => {
    if (!dados || dia) return;
    const salvo = ler(`brasico-evento-dia-${evento}`), hoje = agoraNoEvento(dados.evento.dia_ini).dia;
    setDia(salvo && dias.includes(salvo) ? salvo : dias.includes(hoje) ? hoje : dias[0] ?? "");
  }, [dados, dia, dias, evento]);
  const irDia = (d: string) => { setDia(d); setHora(null); guardar(`brasico-evento-dia-${evento}`, d); };
  const mudarVisao = (v: "dia" | "semana") => { setVisao(v); guardar("brasico-evento-visao", v); };
  const mudarDetalhe = (v: "funcao" | "pessoa") => { setDetalhe(v); guardar("brasico-evento-detalhe", v); };

  async function salvar(tipo: string, d: Record<string, unknown>, ok?: string): Promise<Record<string, unknown> | null> {
    const { data, error } = await supabase.rpc("evento_escala_salvar", { p_evento: evento, p_tipo: tipo, p_dados: d });
    if (error) { setAviso({ ok: false, texto: error.message }); return null; }
    if (ok) setAviso({ ok: true, texto: ok });
    await carregar();
    return data as Record<string, unknown>;
  }

  const m = useMemo(() => (dados ? montar(dados) : null), [dados]);

  if (erro) return <section className="es-bloco"><p className="muted">Não deu para abrir a escala do evento: {erro}</p></section>;
  if (!dados || !m || !dia) return <div className="es-esqueleto" aria-hidden="true"><i /><i /><i /></div>;

  const ev = dados.evento;
  const totalPessoas = dados.pessoas.length;
  const totalAlertas = [...m.alertas.values()].reduce((s, a) => s + a.length, 0);

  return (
    <div className="ev">
      <div className="ev-cab">
        <div>
          <span className="es-sobre">Escala de evento · {ev.local}</span>
          <h2>{ev.nome}</h2>
          <p className="muted">{ddmm(ev.inicio)} a {ddmm(ev.fim)} · cada dia vai das {hm(ev.dia_ini)} às {hm(ev.dia_fim)} do dia seguinte, então quem vira a noite fica numa barra só.</p>
        </div>
        <div className="ev-cab-acoes">
          <button className="ep-icone-botao" onClick={() => setPainel({ tipo: "pessoas" })}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2 .6 3.2 2.4 3.6 5.4" /></svg>
            Pessoas <b>{totalPessoas}</b>{totalAlertas > 0 && <i className="ev-ponto-alerta" title={`${totalAlertas} avisos de descanso ou turno cruzado`} />}
          </button>
          <button className="ep-icone-botao" onClick={() => setPainel({ tipo: "operacao", id: null })}>+ Operação</button>
        </div>
      </div>

      <div className="ev-dias" role="tablist" aria-label="Dia do evento">
        {dias.map((d) => {
          const r = m.resumoDia.get(d)!, info = dados.dias.find((x) => x.dia === d), falta = r.pedido - r.escalados;
          return (
            <button key={d} role="tab" aria-selected={visao === "dia" && d === dia} className={`ev-dia${visao === "dia" && d === dia ? " on" : ""}${!r.pedido ? " vazio" : ""}`}
              onClick={() => { irDia(d); mudarVisao("dia"); }}>
              <small>{diaSemana(d)} {ddmm(d)}</small>
              <b>{info?.titulo || "—"}</b>
              <span className="ev-dia-ops">{r.ops.map((o) => <i key={o} style={{ background: cor(m.opPor.get(o)?.cor ?? "") }} title={m.opPor.get(o)?.nome} />)}</span>
              <em>{r.pedido ? <>{r.pessoas} pessoas · <span className={falta > 0 ? "falta" : "ok"}>{falta > 0 ? `${falta} vagas abertas` : "completo"}</span></> : "sem operação"}</em>
            </button>
          );
        })}
        <button role="tab" aria-selected={visao === "semana"} className={`ev-dia ev-dia-semana${visao === "semana" ? " on" : ""}`} onClick={() => mudarVisao("semana")}>
          <small>Semana</small><b>Por pessoa</b>
          <span className="ev-dia-ops" />
          <em>{totalPessoas} pessoas{totalAlertas > 0 && <> · <span className="falta">{totalAlertas} avisos</span></>}</em>
        </button>
      </div>

      {visao === "dia"
        ? <VisaoDia dados={dados} m={m} dia={dia} detalhe={detalhe} onDetalhe={mudarDetalhe} filtroOps={filtroOps} setFiltroOps={setFiltroOps}
            hora={hora} setHora={setHora} busca={busca} setBusca={setBusca} abrir={setPainel} />
        : <VisaoSemana dados={dados} m={m} dias={dias} busca={busca} setBusca={setBusca} abrir={setPainel}
            irDia={(d) => { irDia(d); mudarVisao("dia"); }} />}

      {painel?.tipo === "vaga" && m.vagaPor.get(painel.id) && (
        <PainelVaga key={painel.id} dados={dados} m={m} vaga={m.vagaPor.get(painel.id)!} dias={dias} supabase={supabase} salvar={salvar} fechar={() => setPainel(null)} />
      )}
      {painel?.tipo === "nova-vaga" && (
        <PainelNovaVaga dados={dados} op={m.opPor.get(painel.operacao)!} dia={painel.dia} salvar={salvar}
          fechar={() => setPainel(null)} abrir={(id) => setPainel({ tipo: "vaga", id })} />
      )}
      {painel?.tipo === "operacao" && (
        <PainelOperacao dados={dados} op={painel.id ? m.opPor.get(painel.id) ?? null : null} dias={dias} salvar={salvar} fechar={() => setPainel(null)} />
      )}
      {painel?.tipo === "dia" && <PainelDia dados={dados} dia={painel.dia} salvar={salvar} fechar={() => setPainel(null)} />}
      {painel?.tipo === "pessoas" && (
        <PainelPessoas dados={dados} m={m} supabase={supabase} salvar={salvar} fechar={() => setPainel(null)} abrir={(id) => setPainel({ tipo: "pessoa", id })} />
      )}
      {painel?.tipo === "pessoa" && m.pessoaPor.get(painel.id) && (
        <PainelPessoa dados={dados} m={m} pessoa={m.pessoaPor.get(painel.id)!} salvar={salvar} voltar={() => setPainel({ tipo: "pessoas" })}
          fechar={() => setPainel(null)} abrirVaga={(id) => setPainel({ tipo: "vaga", id })} />
      )}
      {aviso && <div className={`ev-aviso${aviso.ok ? " ok" : ""}`} role="status">{aviso.texto}</div>}
    </div>
  );
}

type M = ReturnType<typeof montar>;

function montar(dados: DadosEvento) {
  const vagaPor = new Map(dados.vagas.map((v) => [v.id, v]));
  const opPor = new Map(dados.operacoes.map((o) => [o.id, o]));
  const pessoaPor = new Map(dados.pessoas.map((p) => [p.id, p]));
  const turnosVaga = new Map<number, Turno[]>();
  for (const t of dados.turnos) { if (!turnosVaga.has(t.vaga_id)) turnosVaga.set(t.vaga_id, []); turnosVaga.get(t.vaga_id)!.push(t); }
  const alertas = new Map<number, Alerta[]>();
  const horas = new Map<number, number>();
  for (const p of dados.pessoas) {
    const lista = turnosDaPessoa(p.id, dados.turnos, vagaPor, dados.evento.inicio);
    alertas.set(p.id, alertasDaPessoa(lista));
    horas.set(p.id, lista.reduce((s, t) => s + liquido(t.ini, t.fim), 0));
  }
  // por dia: pessoas, pedido, escalado
  const resumoDia = new Map<string, { pessoas: number; pedido: number; escalados: number; ops: number[] }>();
  for (const d of diasDoEvento(dados.evento)) {
    const vs = dados.vagas.filter((v) => v.dia === d);
    const ts = vs.flatMap((v) => turnosVaga.get(v.id) ?? []);
    resumoDia.set(d, {
      pessoas: new Set(ts.map((t) => t.pessoa_id)).size,
      pedido: vs.reduce((s, v) => s + v.quantidade, 0),
      escalados: vs.reduce((s, v) => s + Math.min(v.quantidade, (turnosVaga.get(v.id) ?? []).length), 0),
      ops: [...new Set(vs.map((v) => v.operacao_id))].sort((a, b) => (opPor.get(a)?.ordem ?? 0) - (opPor.get(b)?.ordem ?? 0)),
    });
  }
  return { vagaPor, opPor, pessoaPor, turnosVaga, alertas, horas, resumoDia };
}

// ---------------------------------------------------------------------------------------------------------------
// Visão do dia: gente por hora, a hora escolhida e a linha do tempo das operações
// ---------------------------------------------------------------------------------------------------------------
function VisaoDia({ dados, m, dia, detalhe, onDetalhe, filtroOps, setFiltroOps, hora, setHora, busca, setBusca, abrir }: {
  dados: DadosEvento; m: M; dia: string; detalhe: "funcao" | "pessoa"; onDetalhe: (v: "funcao" | "pessoa") => void;
  filtroOps: Set<number>; setFiltroOps: (s: Set<number>) => void; hora: number | null; setHora: (h: number | null) => void;
  busca: string; setBusca: (s: string) => void; abrir: (p: Painel) => void;
}) {
  const ev = dados.evento, I = ev.dia_ini, F = ev.dia_fim, W = F - I;
  const p = (x: number) => `${((Math.min(Math.max(x, I), F) - I) / W) * 100}%`;
  const larg = (a: number, b: number) => `${((Math.min(b, F) - Math.max(a, I)) / W) * 100}%`;
  const info = dados.dias.find((d) => d.dia === dia);
  const vagasDia = dados.vagas.filter((v) => v.dia === dia);
  const opsDia = [...new Set(vagasDia.map((v) => v.operacao_id))].map((id) => m.opPor.get(id)!).filter(Boolean).sort((a, b) => a.ordem - b.ordem);
  const opsVisiveis = filtroOps.size ? opsDia.filter((o) => filtroOps.has(o.id)) : opsDia;
  const opsFora = dados.operacoes.filter((o) => !opsDia.some((x) => x.id === o.id));
  const turnosDia = vagasDia.flatMap((v) => m.turnosVaga.get(v.id) ?? []);
  const termo = busca.trim().toLowerCase();
  const casa = (t: Turno) => !termo || (m.pessoaPor.get(t.pessoa_id)?.nome ?? "").toLowerCase().includes(termo) || (m.pessoaPor.get(t.pessoa_id)?.apelido ?? "").toLowerCase().includes(termo);

  const cob = cobertura(dia, dados.vagas, dados.turnos, I, F, filtroOps.size ? filtroOps : undefined);
  const max = Math.max(1, ...cob.map((h) => Math.max(h.precisa, h.escalados)));
  const pico = cob.reduce((a, h) => (h.escalados > a.escalados ? h : a), cob[0] ?? { ini: I, precisa: 0, escalados: 0 });
  const pedido = vagasDia.reduce((s, v) => s + v.quantidade, 0);
  const escalados = vagasDia.reduce((s, v) => s + Math.min(v.quantidade, (m.turnosVaga.get(v.id) ?? []).length), 0);
  const horasDia = turnosDia.reduce((s, t) => s + liquido(t.ini, t.fim), 0);
  const agora = agoraNoEvento(I);
  const agoraAqui = agora.dia === dia && agora.m >= I && agora.m <= F ? agora.m : null;
  const alertaDoTurno = (t: Turno) => (m.alertas.get(t.pessoa_id) ?? []).find((a) => a.antes.id === t.id || a.depois.id === t.id);
  const conflitosCasa = (pessoa: number) => dados.casas.filter((c) => c.pessoa === pessoa && c.dia === dia && c.codigo === "T");

  const linhasGrade = Array.from({ length: Math.floor(W / 60) + 1 }, (_, i) => I + i * 60);
  const Grade = () => (
    <div className="ev-grade" aria-hidden="true">
      {linhasGrade.map((h) => <i key={h} className={h === 1440 ? "meia" : ""} style={{ left: p(h) }} />)}
      {hora != null && <b className="ev-hora-sel" style={{ left: p(hora), width: larg(hora, hora + 60) }} />}
      {agoraAqui != null && <u className="ev-agora" style={{ left: p(agoraAqui) }} />}
    </div>
  );

  return (
    <>
      <div className="ev-titulo-dia">
        <div>
          <h3>{diaSemana(dia)} {ddmm(dia)} · {info?.titulo || "Dia do evento"}</h3>
          <p className="muted">
            {info?.festa_ini != null && info.festa_fim != null ? <>Festa das {hm(info.festa_ini)} às {hm(info.festa_fim)}{passaMeiaNoite(info.festa_fim) ? " do dia seguinte" : ""}. </> : null}
            {info?.obs}
          </p>
        </div>
        <button className="ev-link" onClick={() => abrir({ tipo: "dia", dia })}>Editar o dia</button>
      </div>

      <div className="ev-numeros">
        <div><span>Pessoas no dia</span><b>{new Set(turnosDia.map((t) => t.pessoa_id)).size}</b><em>{opsDia.length} {opsDia.length === 1 ? "operação" : "operações"}</em></div>
        <div><span>Pico de gente trabalhando</span><b>{pico.escalados ? `${pico.escalados} às ${hm(pico.ini)}` : "—"}</b><em>pedido nessa hora: {pico.precisa}</em></div>
        <div className={pedido - escalados > 0 ? "alerta" : ""}><span>Vagas abertas</span><b>{pedido - escalados}</b><em>{escalados} de {pedido} escalados</em></div>
        <div><span>Horas escaladas</span><b>{duracao(horasDia)}</b><em>já sem o intervalo</em></div>
      </div>

      <div className="ev-barra">
        <div className="ev-chips" role="group" aria-label="Operações">
          {opsDia.map((o) => {
            const vs = vagasDia.filter((v) => v.operacao_id === o.id), q = vs.reduce((s, v) => s + v.quantidade, 0);
            const f = vs.reduce((s, v) => s + Math.min(v.quantidade, (m.turnosVaga.get(v.id) ?? []).length), 0);
            const on = filtroOps.has(o.id);
            return (
              <button key={o.id} className={`ev-chip${on ? " on" : ""}`} aria-pressed={on}
                onClick={() => { const n = new Set(filtroOps); if (on) n.delete(o.id); else n.add(o.id); setFiltroOps(n); }}>
                <i style={{ background: cor(o.cor) }} />{o.nome} <span className={f < q ? "falta" : ""}>{f}/{q}</span>
              </button>
            );
          })}
          {filtroOps.size > 0 && <button className="ev-link" onClick={() => setFiltroOps(new Set())}>Mostrar todas</button>}
        </div>
        <div className="ev-barra-dir">
          <input className="ev-busca" type="search" placeholder="Procurar pessoa" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div className="ev-seg" role="radiogroup" aria-label="Detalhe">
            <button role="radio" aria-checked={detalhe === "funcao"} className={detalhe === "funcao" ? "on" : ""} onClick={() => onDetalhe("funcao")}>Por função</button>
            <button role="radio" aria-checked={detalhe === "pessoa"} className={detalhe === "pessoa" ? "on" : ""} onClick={() => onDetalhe("pessoa")}>Por pessoa</button>
          </div>
        </div>
      </div>

      {hora != null && <HoraAHora dados={dados} m={m} dia={dia} hora={hora} setHora={setHora} turnosDia={turnosDia.filter((t) => !filtroOps.size || filtroOps.has(m.vagaPor.get(t.vaga_id)!.operacao_id))} />}

      <div className="ev-tl">
        <div className="ev-tl-dentro">
          <div className="ev-linha ev-eixo">
            <div className="ev-nome"><span className="ev-rot">Operação e função</span></div>
            <div className="ev-faixa">
              <Grade />
              <span className="ev-dia-txt" style={{ left: p(I + 10) }}>{diaSemana(dia).toUpperCase()} {ddmm(dia)}</span>
              {F > 1440 && <span className="ev-dia-txt seg" style={{ left: `calc(${p(1440)} + 6px)` }}>VIRADA · {diaSemana(somarDias(dia, 1))} {ddmm(somarDias(dia, 1))}</span>}
              {info?.festa_ini != null && info.festa_fim != null && (
                <span className="ev-festa" style={{ left: p(info.festa_ini), width: larg(info.festa_ini, info.festa_fim) }}>{info.titulo} · {hm(info.festa_ini)}–{hm(info.festa_fim)}</span>
              )}
              {linhasGrade.filter((h) => (h - I) % 120 === 0 && h < F).map((h) => <span key={h} className={`ev-h${h === 1440 ? " meia" : ""}${h === I ? " primeira" : ""}`} style={{ left: p(h) }}>{hm(h)}</span>)}
              {agoraAqui != null && <span className="ev-agora-txt" style={{ left: p(agoraAqui) }}>agora {hm(agoraAqui)}</span>}
            </div>
          </div>

          <div className="ev-linha ev-cob">
            <div className="ev-nome"><b>Gente por hora</b><small>clique numa hora para ver quem está lá</small></div>
            <div className="ev-faixa">
              <Grade />
              {cob.map((h) => {
                const falta = h.precisa > h.escalados;
                return (
                  <button key={h.ini} className={`ev-cob-h${hora === h.ini ? " on" : ""}`} style={{ left: p(h.ini), width: larg(h.ini, h.ini + 60) }}
                    onClick={() => setHora(hora === h.ini ? null : h.ini)}
                    title={`${hm(h.ini)}–${hm(h.ini + 60)}: ${h.escalados} escalados de ${h.precisa}`}>
                    {h.precisa > 0 && <i className="pede" style={{ height: `${(h.precisa / max) * 100}%` }} />}
                    {h.escalados > 0 && <i className={`tem${falta ? " falta" : ""}`} style={{ height: `${(h.escalados / max) * 100}%` }} />}
                    {(h.escalados > 0 || h.precisa > 0) && <span>{h.escalados}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {opsVisiveis.length === 0 && <div className="ev-vazio">Nenhuma operação neste dia. Use “Adicionar a este dia” abaixo.</div>}
          {opsVisiveis.map((o) => {
            const vs = vagasDia.filter((v) => v.operacao_id === o.id).sort((a, b) => a.ordem - b.ordem || a.ini - b.ini);
            const servs = dados.servicos.filter((s) => s.operacao_id === o.id && s.dia === dia);
            const q = vs.reduce((s, v) => s + v.quantidade, 0), f = vs.reduce((s, v) => s + Math.min(v.quantidade, (m.turnosVaga.get(v.id) ?? []).length), 0);
            const c = cor(o.cor);
            return (
              <div key={o.id} className="ev-op" style={{ ["--c" as string]: c }}>
                <div className="ev-linha ev-op-cab">
                  <div className="ev-nome">
                    <button className="ev-op-nome" onClick={() => abrir({ tipo: "operacao", id: o.id })} title="Editar a operação e os horários de serviço">
                      <i /><span><b>{o.nome}</b><small>{[o.local, o.publico].filter(Boolean).join(" · ")}</small></span>
                    </button>
                    <span className={`ev-q${f < q ? " falta" : ""}`}>{f}/{q}</span>
                  </div>
                  <div className="ev-faixa">
                    <Grade />
                    {servs.map((s) => <span key={s.id} className="ev-serv" style={{ left: p(s.ini), width: larg(s.ini, s.fim) }}>Serviço {hm(s.ini)}–{hm(s.fim)}</span>)}
                    <button className="ev-mais" onClick={() => abrir({ tipo: "nova-vaga", operacao: o.id, dia })}>+ vaga</button>
                  </div>
                </div>
                {vs.map((v) => {
                  const ts = (m.turnosVaga.get(v.id) ?? []).slice().sort((a, b) => a.ini - b.ini);
                  const abertas = Math.max(0, v.quantidade - ts.length);
                  if (detalhe === "funcao") {
                    const mostra = ts.filter(casa);
                    if (termo && !mostra.length) return null;
                    return (
                      <div key={v.id} className="ev-linha ev-vaga" onClick={() => abrir({ tipo: "vaga", id: v.id })}>
                        <div className="ev-nome"><span className="ev-funcao">{v.funcao}</span><span className={`ev-q${ts.length < v.quantidade ? " falta" : ""}`}>{ts.length}/{v.quantidade}</span></div>
                        <div className="ev-faixa">
                          <Grade />
                          <button className="ev-bar" style={{ left: p(v.ini), width: larg(v.ini, v.fim) }} aria-label={`${v.funcao}, ${hm(v.ini)} às ${hm(v.fim)}`}>
                            <span className="ev-bar-h">{hm(v.ini)}–{hm(v.fim)}</span>
                            {mostra.slice(0, 14).map((t) => {
                              const pe = m.pessoaPor.get(t.pessoa_id); if (!pe) return null;
                              const al = alertaDoTurno(t), dif = t.ini !== v.ini || t.fim !== v.fim;
                              return <span key={t.id} className={`ev-av${al ? ` al-${al.tipo}` : ""}${dif ? " dif" : ""}`} title={`${nomeCurto(pe)} · ${hm(t.ini)}–${hm(t.fim)}${al ? (al.tipo === "cruza" ? " · turno cruzado" : ` · descanso de ${duracao(al.minutos)}`) : ""}`}>{iniciais(pe)}</span>;
                            })}
                            {mostra.length > 14 && <span className="ev-av mais">+{mostra.length - 14}</span>}
                            {!termo && Array.from({ length: Math.min(abertas, 10) }, (_, i) => <span key={`a${i}`} className="ev-av vaga" />)}
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={v.id} className="ev-grupo-vaga">
                      <div className="ev-linha ev-vaga ev-vaga-sub" onClick={() => abrir({ tipo: "vaga", id: v.id })}>
                        <div className="ev-nome"><span className="ev-funcao">{v.funcao}</span><span className={`ev-q${ts.length < v.quantidade ? " falta" : ""}`}>{ts.length}/{v.quantidade}</span></div>
                        <div className="ev-faixa"><Grade /><span className="ev-janela" style={{ left: p(v.ini), width: larg(v.ini, v.fim) }} /></div>
                      </div>
                      {ts.filter(casa).map((t) => {
                        const pe = m.pessoaPor.get(t.pessoa_id); if (!pe) return null;
                        const al = alertaDoTurno(t), cc = conflitosCasa(pe.id);
                        return (
                          <div key={t.id} className="ev-linha ev-pessoa" onClick={() => abrir({ tipo: "vaga", id: v.id })}>
                            <div className="ev-nome"><span className="ev-pnome"><span className="ev-av">{iniciais(pe)}</span>{nomeCurto(pe)}</span>
                              {al && <span className={`ev-tag al-${al.tipo}`}>{al.tipo === "cruza" ? "cruza" : duracao(al.minutos)}</span>}
                              {cc.length > 0 && <span className="ev-tag al-casa" title="Também na escala da casa neste dia">casa</span>}
                            </div>
                            <div className="ev-faixa"><Grade />
                              <span className="ev-bar so" style={{ left: p(t.ini), width: larg(t.ini, t.fim) }}><span className="ev-bar-h">{hm(t.ini)}–{hm(t.fim)} · {duracao(t.fim - t.ini)}</span></span>
                            </div>
                          </div>
                        );
                      })}
                      {!termo && abertas > 0 && (
                        <div className="ev-linha ev-pessoa aberta" onClick={() => abrir({ tipo: "vaga", id: v.id })}>
                          <div className="ev-nome"><span className="ev-pnome muted">{abertas} {abertas === 1 ? "vaga aberta" : "vagas abertas"}</span></div>
                          <div className="ev-faixa"><Grade /><span className="ev-bar aberta" style={{ left: p(v.ini), width: larg(v.ini, v.fim) }}><span className="ev-bar-h">+ escalar</span></span></div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="ev-rodape">
        <div className="ev-leg">
          <span><i className="serv" />Faixa clara: serviço ao público</span><span><i className="bar" />Barra: turno da equipe</span>
          <span><i className="vaga" />Vaga aberta</span><span><i className="al" />Descanso curto ou turno cruzado</span>
        </div>
        {opsFora.length > 0 && (
          <div className="ev-adicionar"><span className="muted">Adicionar a este dia:</span>
            {opsFora.map((o) => <button key={o.id} className="ev-chip" onClick={() => abrir({ tipo: "nova-vaga", operacao: o.id, dia })}><i style={{ background: cor(o.cor) }} />{o.nome} +</button>)}
          </div>
        )}
      </div>
    </>
  );
}

// A hora escolhida: quem está trabalhando, por operação, e quem chega e sai nela
function HoraAHora({ dados, m, dia, hora, setHora, turnosDia }: { dados: DadosEvento; m: M; dia: string; hora: number; setHora: (h: number | null) => void; turnosDia: Turno[] }) {
  const ev = dados.evento;
  const r = naHora(turnosDia, hora);
  const porOp = new Map<number, Turno[]>();
  for (const t of r.trabalhando) { const o = m.vagaPor.get(t.vaga_id)!.operacao_id; if (!porOp.has(o)) porOp.set(o, []); porOp.get(o)!.push(t); }
  const ops = [...porOp.keys()].map((id) => m.opPor.get(id)!).sort((a, b) => a.ordem - b.ordem);
  const nome = (t: Turno) => { const p = m.pessoaPor.get(t.pessoa_id); return p ? nomeCurto(p) : "?"; };
  return (
    <div className="ev-hora">
      <div className="ev-hora-cab">
        <button className="ev-seta" onClick={() => setHora(Math.max(ev.dia_ini, hora - 60))} disabled={hora <= ev.dia_ini} aria-label="Hora anterior">‹</button>
        <div><b>{hm(hora)} às {hm(hora + 60)}</b><span>{diaSemana(dia)} {ddmm(dia)}{hora >= 1440 ? " · madrugada do dia seguinte" : ""}</span></div>
        <button className="ev-seta" onClick={() => setHora(Math.min(ev.dia_fim - 60, hora + 60))} disabled={hora >= ev.dia_fim - 60} aria-label="Próxima hora">›</button>
        <div className="ev-hora-num"><span><b>{r.trabalhando.length}</b> trabalhando</span><span><b>{r.chegam.length}</b> chegam</span><span><b>{r.saem.length}</b> saem</span></div>
        <button className="fx-fechar" onClick={() => setHora(null)} aria-label="Fechar">×</button>
      </div>
      <div className="ev-hora-ops">
        {ops.length === 0 && <p className="muted">Ninguém escalado nessa hora.</p>}
        {ops.map((o) => (
          <div key={o.id} className="ev-hora-op" style={{ ["--c" as string]: cor(o.cor) }}>
            <b><i />{o.nome} <span>{porOp.get(o.id)!.length}</span></b>
            <ul>{porOp.get(o.id)!.sort((a, b) => nome(a).localeCompare(nome(b))).map((t) => (
              <li key={t.id}><span>{nome(t)}</span><small>{m.vagaPor.get(t.vaga_id)!.funcao} · até {hm(t.fim)}</small></li>
            ))}</ul>
          </div>
        ))}
        {(r.chegam.length > 0 || r.saem.length > 0) && (
          <div className="ev-hora-op ev-hora-mov">
            {r.chegam.length > 0 && <><b>Chegam</b><ul>{r.chegam.map((t) => <li key={t.id}><span>{nome(t)}</span><small>{hm(t.ini)} · {m.opPor.get(m.vagaPor.get(t.vaga_id)!.operacao_id)?.nome}</small></li>)}</ul></>}
            {r.saem.length > 0 && <><b>Saem</b><ul>{r.saem.map((t) => <li key={t.id}><span>{nome(t)}</span><small>{hm(t.fim)} · {m.opPor.get(m.vagaPor.get(t.vaga_id)!.operacao_id)?.nome}</small></li>)}</ul></>}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Semana por pessoa
// ---------------------------------------------------------------------------------------------------------------
function VisaoSemana({ dados, m, dias, busca, setBusca, abrir, irDia }: {
  dados: DadosEvento; m: M; dias: string[]; busca: string; setBusca: (s: string) => void; abrir: (p: Painel) => void; irDia: (d: string) => void;
}) {
  const ev = dados.evento, I = ev.dia_ini, F = ev.dia_fim, W = F - I;
  const termo = busca.trim().toLowerCase();
  const lista = dados.pessoas.filter((p) => !termo || p.nome.toLowerCase().includes(termo) || p.apelido.toLowerCase().includes(termo) || p.funcao.toLowerCase().includes(termo));
  // Grupo de cada pessoa: a operação em que mais trabalha
  const grupoDe = (p: PessoaEvento) => {
    const conta = new Map<number, number>();
    for (const t of dados.turnos) if (t.pessoa_id === p.id) { const o = m.vagaPor.get(t.vaga_id)?.operacao_id; if (o) conta.set(o, (conta.get(o) ?? 0) + 1); }
    return [...conta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  };
  const grupos = new Map<number, PessoaEvento[]>();
  for (const p of lista) { const g = grupoDe(p); if (!grupos.has(g)) grupos.set(g, []); grupos.get(g)!.push(p); }
  const ordem = [...grupos.keys()].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : (m.opPor.get(a)?.ordem ?? 0) - (m.opPor.get(b)?.ordem ?? 0)));
  const totalHoras = dados.pessoas.reduce((s, p) => s + (m.horas.get(p.id) ?? 0), 0);
  const alertas = [...m.alertas.values()].flat();
  const pos = (x: number) => ((Math.min(Math.max(x, I), F) - I) / W) * 100;

  return (
    <>
      <div className="ev-numeros">
        <div><span>Pessoas no evento</span><b>{dados.pessoas.length}</b><em>{dados.turnos.length} turnos</em></div>
        <div><span>Horas na semana</span><b>{duracao(totalHoras)}</b><em>{dados.pessoas.length ? `média de ${duracao(totalHoras / dados.pessoas.length)} por pessoa` : "ninguém escalado ainda"}</em></div>
        <div className={alertas.some((a) => a.tipo === "descanso") ? "alerta" : ""}><span>Descanso curto</span><b>{alertas.filter((a) => a.tipo === "descanso").length}</b><em>menos de 11 h entre dois turnos</em></div>
        <div className={alertas.some((a) => a.tipo === "cruza") ? "alerta" : ""}><span>Turnos cruzados</span><b>{alertas.filter((a) => a.tipo === "cruza").length}</b><em>a mesma pessoa em dois lugares</em></div>
      </div>
      <div className="ev-barra">
        <p className="muted small">Cada dia vai das {hm(I)} às {hm(F)} do dia seguinte; a linha dourada é a meia-noite. Clique num dia para abrir a linha do tempo.</p>
        <div className="ev-barra-dir">
          <input className="ev-busca" type="search" placeholder="Procurar pessoa ou função" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <button className="ep-icone-botao" onClick={() => abrir({ tipo: "pessoas" })}>+ Pessoa</button>
        </div>
      </div>
      {!dados.pessoas.length ? (
        <div className="ev-vazio grande">Ninguém escalado ainda. Abra um dia, clique numa função e escale as pessoas, ou cadastre a equipe em <b>Pessoas</b>.</div>
      ) : (
        <div className="ev-sem">
          <table>
            <thead><tr>
              <th className="ev-sem-p">Pessoa</th>
              {dias.map((d) => {
                const info = dados.dias.find((x) => x.dia === d), r = m.resumoDia.get(d)!;
                return (
                  <th key={d}><button onClick={() => irDia(d)}>
                    <small>{diaSemana(d)} {ddmm(d)}</small><b>{info?.titulo || "—"}</b>
                    <span className={r.pedido - r.escalados > 0 ? "falta" : ""}>{r.pedido ? `${r.escalados}/${r.pedido}` : "—"}</span>
                    <em className="ev-sem-eixo"><i style={{ left: "0%" }}>{hm(I)}</i><i style={{ left: `${pos(1440)}%` }} className="meia">00</i></em>
                  </button></th>
                );
              })}
              <th className="ev-sem-t">Semana</th>
            </tr></thead>
            <tbody>
              {ordem.map((g) => {
                const op = m.opPor.get(g);
                return [
                  <tr key={`g${g}`} className="ev-sem-g"><td colSpan={dias.length + 2}><i style={{ background: op ? cor(op.cor) : "var(--muted)" }} />{op?.nome ?? "Sem turno ainda"} <span>{grupos.get(g)!.length}</span></td></tr>,
                  ...grupos.get(g)!.map((pe) => {
                    const ts = turnosDaPessoa(pe.id, dados.turnos, m.vagaPor, ev.inicio), al = m.alertas.get(pe.id) ?? [];
                    return (
                      <tr key={pe.id}>
                        <td className="ev-sem-p"><button onClick={() => abrir({ tipo: "pessoa", id: pe.id })}>
                          <span className="ev-av" style={{ background: op ? `color-mix(in srgb, ${cor(op.cor)} 70%, white)` : undefined }}>{iniciais(pe)}</span>
                          <span><b>{nomeCurto(pe)}</b><small>{pe.funcao || (pe.cliente_id != null ? "equipe das casas" : "")}</small></span>
                        </button></td>
                        {dias.map((d) => {
                          const doDia = ts.filter((t) => t.dia === d), aqui = al.filter((a) => a.depois.dia === d);
                          const casa = dados.casas.filter((c) => c.pessoa === pe.id && c.dia === d && c.codigo === "T");
                          return (
                            <td key={d} className={doDia.length ? "" : "folga"} onClick={() => irDia(d)}>
                              {aqui.length > 0 && <span className={`ev-sem-al al-${aqui[0].tipo}`} title={aqui[0].tipo === "cruza" ? "Turnos que se cruzam" : `Descanso de ${duracao(aqui[0].minutos)} antes deste turno`}>{aqui[0].tipo === "cruza" ? "cruza" : duracao(aqui[0].minutos)}</span>}
                              <div className="ev-trilho"><u style={{ left: `${pos(1440)}%` }} />
                                {doDia.map((t) => { const o = m.opPor.get(m.vagaPor.get(t.vaga_id)!.operacao_id); return <i key={t.id} style={{ left: `${pos(t.ini)}%`, width: `${pos(t.fim) - pos(t.ini)}%`, background: cor(o?.cor ?? "") }} title={`${o?.nome} · ${m.vagaPor.get(t.vaga_id)!.funcao}`} />; })}
                              </div>
                              <div className="ev-sem-txt">{doDia.length ? <><span>{doDia.map((t) => `${hm(t.ini)}–${hm(t.fim)}`).join(" + ")}</span><em>{duracao(doDia.reduce((s, t) => s + (t.fim - t.ini), 0))}</em></> : <span className="muted">{casa.length ? "na casa" : "folga"}</span>}</div>
                            </td>
                          );
                        })}
                        <td className="ev-sem-t"><b>{duracao(m.horas.get(pe.id) ?? 0)}</b><small>{ts.length} {ts.length === 1 ? "turno" : "turnos"}</small></td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Painéis
// ---------------------------------------------------------------------------------------------------------------
type Salvar = (tipo: string, d: Record<string, unknown>, ok?: string) => Promise<Record<string, unknown> | null>;

function CamposHora({ ini, fim, setIni, setFim, diaIni }: { ini: string; fim: string; setIni: (v: string) => void; setFim: (v: string) => void; diaIni: number }) {
  const a = lerHora(ini, diaIni), b = a != null ? lerHora(fim, diaIni, a) : null;
  return (
    <div className="ev-horas">
      <label>Começa<input type="time" value={ini} onChange={(e) => setIni(e.target.value)} /></label>
      <label>Termina<input type="time" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
      <span className="ev-horas-info">{a != null && b != null ? <>{duracao(b - a)}{a >= 1440 ? " · começa na madrugada" : b > 1440 ? " · termina no dia seguinte" : ""}</> : "—"}</span>
    </div>
  );
}

function PainelVaga({ dados, m, vaga, dias, supabase, salvar, fechar }: { dados: DadosEvento; m: M; vaga: Vaga; dias: string[]; supabase: SupabaseClient; salvar: Salvar; fechar: () => void }) {
  const op = m.opPor.get(vaga.operacao_id)!, I = dados.evento.dia_ini;
  const ts = (m.turnosVaga.get(vaga.id) ?? []).slice().sort((a, b) => a.ini - b.ini);
  const [funcao, setFuncao] = useState(vaga.funcao);
  const [ini, setIni] = useState(hm(vaga.ini));
  const [fim, setFim] = useState(hm(vaga.fim));
  const [qtd, setQtd] = useState(String(vaga.quantidade));
  const [obs, setObs] = useState(vaga.obs);
  const [copiar, setCopiar] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [aba, setAba] = useState<"evento" | "casas" | "nova">("evento");
  const [editT, setEditT] = useState<number | null>(null);
  const [tIni, setTIni] = useState(""); const [tFim, setTFim] = useState("");
  const mudou = funcao !== vaga.funcao || ini !== hm(vaga.ini) || fim !== hm(vaga.fim) || qtd !== String(vaga.quantidade) || obs !== vaga.obs;

  async function gravar() {
    const a = lerHora(ini, I), b = a != null ? lerHora(fim, I, a) : null;
    if (a == null || b == null) return;
    await salvar("vaga", { id: vaga.id, funcao, ini: a, fim: b, quantidade: Number(qtd) || 0, obs }, "Vaga salva");
  }
  async function copiarDias() {
    for (const d of copiar) await salvar("vaga", { operacao_id: vaga.operacao_id, dia: d, funcao: vaga.funcao, ini: vaga.ini, fim: vaga.fim, quantidade: vaga.quantidade, obs: vaga.obs });
    setCopiar(new Set());
  }
  async function escalar(pessoa: number) { await salvar("turno", { vaga_id: vaga.id, pessoa_id: pessoa }, "Escalado"); }

  // Quem pode entrar: o que já faz no dia aparece ao lado (para não pôr alguém em dois lugares)
  const noDia = new Map<number, Turno[]>();
  for (const v of dados.vagas.filter((x) => x.dia === vaga.dia)) for (const t of m.turnosVaga.get(v.id) ?? []) { if (!noDia.has(t.pessoa_id)) noDia.set(t.pessoa_id, []); noDia.get(t.pessoa_id)!.push(t); }
  const termo = busca.trim().toLowerCase();
  const candidatos = dados.pessoas.filter((p) => !ts.some((t) => t.pessoa_id === p.id))
    .filter((p) => !termo || p.nome.toLowerCase().includes(termo) || p.apelido.toLowerCase().includes(termo) || p.funcao.toLowerCase().includes(termo))
    .sort((a, b) => {
      const ca = noDia.has(a.id) ? 1 : 0, cb = noDia.has(b.id) ? 1 : 0;
      const fa = a.funcao && vaga.funcao.toLowerCase().includes(a.funcao.toLowerCase().slice(0, 4)) ? 0 : 1, fb = b.funcao && vaga.funcao.toLowerCase().includes(b.funcao.toLowerCase().slice(0, 4)) ? 0 : 1;
      return ca - cb || fa - fb || nomeCurto(a).localeCompare(nomeCurto(b));
    });

  return (
    <Gaveta titulo={`${vaga.funcao} · ${op.nome}`} sub={`${diaSemana(vaga.dia)} ${ddmm(vaga.dia)} · ${hm(vaga.ini)}–${hm(vaga.fim)} · ${ts.length} de ${vaga.quantidade} escalados`} fechar={fechar}>
      <section className="ev-p-bloco">
        <h4>Quem está escalado</h4>
        {ts.length === 0 && <p className="muted">Ninguém ainda. Escolha abaixo.</p>}
        <ul className="ev-p-lista">
          {ts.map((t) => {
            const pe = m.pessoaPor.get(t.pessoa_id); if (!pe) return null;
            const al = (m.alertas.get(pe.id) ?? []).filter((a) => a.antes.id === t.id || a.depois.id === t.id);
            const casa = dados.casas.filter((c) => c.pessoa === pe.id && c.dia === vaga.dia && c.codigo === "T");
            return (
              <li key={t.id}>
                <span className="ev-av">{iniciais(pe)}</span>
                <div className="ev-p-quem"><b>{nomeCurto(pe)}</b>
                  <small>{hm(t.ini)}–{hm(t.fim)} · {duracao(t.fim - t.ini)}{t.ini !== vaga.ini || t.fim !== vaga.fim ? " · horário próprio" : ""}</small>
                  {al.map((a, i) => <small key={i} className="ev-p-al">{a.tipo === "cruza" ? `Cruza com outro turno em ${ddmm(a.antes.id === t.id ? a.depois.dia : a.antes.dia)}` : `Descanso de só ${duracao(a.minutos)} ${a.depois.id === t.id ? "antes" : "depois"} deste turno`}</small>)}
                  {casa.map((c, i) => <small key={`c${i}`} className="ev-p-al casa">Na escala da casa neste dia: {c.entrada}–{c.saida}</small>)}
                  {editT === t.id && (
                    <div className="ev-p-edit">
                      <CamposHora ini={tIni} fim={tFim} setIni={setTIni} setFim={setTFim} diaIni={I} />
                      <button className="ev-ok" onClick={async () => {
                        const a = lerHora(tIni, I), b = a != null ? lerHora(tFim, I, a) : null; if (a == null || b == null) return;
                        if (await salvar("turno", { id: t.id, ini: a, fim: b }, "Horário mudado")) setEditT(null);
                      }}>Salvar</button>
                    </div>
                  )}
                </div>
                <div className="ev-p-acoes">
                  <button className="ev-link" onClick={() => { setEditT(editT === t.id ? null : t.id); setTIni(hm(t.ini)); setTFim(hm(t.fim)); }}>Horário</button>
                  <button className="ev-link perigo" onClick={() => salvar("turno", { id: t.id, arquivar: true }, "Tirado da vaga")}>Tirar</button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="ev-p-bloco">
        <h4>Escalar</h4>
        <div className="ev-seg" role="tablist">
          <button role="tab" aria-selected={aba === "evento"} className={aba === "evento" ? "on" : ""} onClick={() => setAba("evento")}>Equipe do evento</button>
          <button role="tab" aria-selected={aba === "casas"} className={aba === "casas" ? "on" : ""} onClick={() => setAba("casas")}>Equipe das casas</button>
          <button role="tab" aria-selected={aba === "nova"} className={aba === "nova" ? "on" : ""} onClick={() => setAba("nova")}>Pessoa nova</button>
        </div>
        {aba === "evento" && (
          <>
            <input className="ev-busca largo" type="search" placeholder="Procurar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            {!dados.pessoas.length && <p className="muted">Ainda não há ninguém na equipe do evento: use “Equipe das casas” ou “Pessoa nova”.</p>}
            <ul className="ev-p-cand">
              {candidatos.slice(0, 60).map((p) => {
                const ja = noDia.get(p.id) ?? [];
                return (
                  <li key={p.id}><button onClick={() => escalar(p.id)}>
                    <span className="ev-av">{iniciais(p)}</span>
                    <span><b>{nomeCurto(p)}</b><small>{p.funcao}{ja.length ? ` · já neste dia: ${ja.map((t) => `${m.opPor.get(m.vagaPor.get(t.vaga_id)!.operacao_id)?.nome} ${hm(t.ini)}–${hm(t.fim)}`).join(", ")}` : ""}</small></span>
                    <em>+ escalar</em>
                  </button></li>
                );
              })}
            </ul>
          </>
        )}
        {aba === "casas" && <EquipeCasas supabase={supabase} dados={dados} onEscolher={async (e) => {
          const p = await salvar("pessoa", { nome: e.nome, funcao: vaga.funcao, cliente_id: e.cliente_id, pessoa_id: e.pessoa_id, obs: `${e.local} · ${e.setor}` });
          if (p?.id) await escalar(Number(p.id));
        }} />}
        {aba === "nova" && <PessoaNova funcaoPadrao={vaga.funcao} onCriar={async (d) => {
          const p = await salvar("pessoa", d);
          if (p?.id) await escalar(Number(p.id));
        }} />}
      </section>

      <section className="ev-p-bloco">
        <h4>A vaga</h4>
        <div className="ev-form">
          <label>Função<input value={funcao} onChange={(e) => setFuncao(e.target.value)} /></label>
          <label className="curto">Quantas pessoas<input type="number" min={0} max={200} value={qtd} onChange={(e) => setQtd(e.target.value)} /></label>
        </div>
        <CamposHora ini={ini} fim={fim} setIni={setIni} setFim={setFim} diaIni={I} />
        <label className="ev-form-l">Observação<input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="ex.: 2 por praça" /></label>
        <p className="muted small">Mudar o horário leva junto quem está no horário da vaga; quem tem horário próprio continua como está.</p>
        <div className="ev-p-botoes">
          <button className="ev-ok" disabled={!mudou} onClick={gravar}>Salvar a vaga</button>
          <button className="ev-link perigo" onClick={async () => { if (confirm(`Tirar a vaga ${vaga.funcao} deste dia${ts.length ? ` (e os ${ts.length} escalados)` : ""}?`)) { await salvar("vaga", { id: vaga.id, arquivar: true }, "Vaga tirada"); fechar(); } }}>Tirar a vaga</button>
        </div>
      </section>

      <section className="ev-p-bloco">
        <h4>Repetir esta vaga em outros dias</h4>
        <div className="ev-p-dias">
          {dias.filter((d) => d !== vaga.dia).map((d) => {
            const ja = dados.vagas.some((v) => v.dia === d && v.operacao_id === vaga.operacao_id && v.funcao === vaga.funcao);
            const on = copiar.has(d);
            return <button key={d} disabled={ja} className={`ev-chip${on ? " on" : ""}`} title={ja ? "Esse dia já tem esta função" : ""}
              onClick={() => { const n = new Set(copiar); if (on) n.delete(d); else n.add(d); setCopiar(n); }}>{diaSemana(d)} {ddmm(d)}{ja ? " ✓" : ""}</button>;
          })}
        </div>
        <button className="ghost" disabled={!copiar.size} onClick={copiarDias}>Repetir em {copiar.size || ""} {copiar.size === 1 ? "dia" : "dias"}</button>
        <p className="muted small">Copia a função, o horário e a quantidade; as pessoas se escalam em cada dia.</p>
      </section>
    </Gaveta>
  );
}

function EquipeCasas({ supabase, dados, onEscolher }: { supabase: SupabaseClient; dados: DadosEvento; onEscolher: (e: Equipe) => void }) {
  const [lista, setLista] = useState<Equipe[] | null>(null);
  const [busca, setBusca] = useState("");
  useEffect(() => { supabase.rpc("evento_escala_equipe_casas").then(({ data }) => setLista((data ?? []) as Equipe[])); }, [supabase]);
  if (!lista) return <p className="muted">Carregando a equipe das casas…</p>;
  const termo = busca.trim().toLowerCase();
  const ja = new Set(dados.pessoas.filter((p) => p.pessoa_id != null).map((p) => `${p.cliente_id}:${p.pessoa_id}`));
  const fil = lista.filter((e) => !termo || e.nome.toLowerCase().includes(termo) || e.local.toLowerCase().includes(termo) || e.setor.toLowerCase().includes(termo));
  return (
    <>
      <input className="ev-busca largo" type="search" placeholder="Procurar por nome, casa ou setor" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <ul className="ev-p-cand">
        {fil.slice(0, 80).map((e) => (
          <li key={`${e.cliente_id}:${e.pessoa_id}`}><button onClick={() => onEscolher(e)}>
            <span className="ev-av">{iniciais({ nome: e.nome, apelido: "" })}</span>
            <span><b>{nomeCurto({ nome: e.nome, apelido: "" })}</b><small>{e.local} · {e.setor}{ja.has(`${e.cliente_id}:${e.pessoa_id}`) ? " · já na equipe do evento" : ""}</small></span>
            <em>+ escalar</em>
          </button></li>
        ))}
      </ul>
    </>
  );
}

function PessoaNova({ funcaoPadrao = "", onCriar }: { funcaoPadrao?: string; onCriar: (d: Record<string, unknown>) => void | Promise<void> }) {
  const [nome, setNome] = useState(""); const [funcao, setFuncao] = useState(funcaoPadrao); const [contato, setContato] = useState("");
  return (
    <div className="ev-form col">
      <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome e sobrenome" /></label>
      <label>Função<input value={funcao} onChange={(e) => setFuncao(e.target.value)} /></label>
      <label>Contato (opcional)<input value={contato} onChange={(e) => setContato(e.target.value)} placeholder="telefone" /></label>
      <button className="ev-ok" disabled={!nome.trim()} onClick={async () => { await onCriar({ nome, funcao, contato }); setNome(""); setContato(""); }}>Cadastrar{funcaoPadrao ? " e escalar" : ""}</button>
    </div>
  );
}

function PainelNovaVaga({ dados, op, dia, salvar, fechar, abrir }: { dados: DadosEvento; op: Operacao; dia: string; salvar: Salvar; fechar: () => void; abrir: (id: number) => void }) {
  const I = dados.evento.dia_ini;
  const serv = dados.servicos.find((s) => s.operacao_id === op.id && s.dia === dia);
  const [funcao, setFuncao] = useState("");
  const [ini, setIni] = useState(hm(serv ? serv.ini - 60 : 1080));
  const [fim, setFim] = useState(hm(serv ? serv.fim + 30 : 1620));
  const [qtd, setQtd] = useState("1");
  const sugestoes = [...new Set(dados.vagas.filter((v) => v.operacao_id === op.id).map((v) => v.funcao))].filter((f) => !dados.vagas.some((v) => v.operacao_id === op.id && v.dia === dia && v.funcao === f));
  return (
    <Gaveta titulo={`Nova vaga · ${op.nome}`} sub={`${diaSemana(dia)} ${ddmm(dia)}`} fechar={fechar}>
      <section className="ev-p-bloco">
        {sugestoes.length > 0 && <div className="ev-p-dias"><span className="muted small">Já usadas nesta operação:</span>{sugestoes.map((f) => <button key={f} className="ev-chip" onClick={() => {
          const base = dados.vagas.find((v) => v.operacao_id === op.id && v.funcao === f)!; setFuncao(f); setIni(hm(base.ini)); setFim(hm(base.fim)); setQtd(String(base.quantidade));
        }}>{f}</button>)}</div>}
        <div className="ev-form">
          <label>Função<input value={funcao} onChange={(e) => setFuncao(e.target.value)} placeholder="ex.: Garçons" autoFocus /></label>
          <label className="curto">Quantas pessoas<input type="number" min={1} max={200} value={qtd} onChange={(e) => setQtd(e.target.value)} /></label>
        </div>
        <CamposHora ini={ini} fim={fim} setIni={setIni} setFim={setFim} diaIni={I} />
        {serv && <p className="muted small">Serviço ao público neste dia: {hm(serv.ini)}–{hm(serv.fim)}. A equipe costuma chegar antes e sair depois.</p>}
        <button className="ev-ok" disabled={!funcao.trim()} onClick={async () => {
          const a = lerHora(ini, I), b = a != null ? lerHora(fim, I, a) : null; if (a == null || b == null) return;
          const v = await salvar("vaga", { operacao_id: op.id, dia, funcao, ini: a, fim: b, quantidade: Number(qtd) || 1 }, "Vaga criada");
          if (v?.id) abrir(Number(v.id));
        }}>Criar a vaga</button>
      </section>
    </Gaveta>
  );
}

function PainelOperacao({ dados, op, dias, salvar, fechar }: { dados: DadosEvento; op: Operacao | null; dias: string[]; salvar: Salvar; fechar: () => void }) {
  const I = dados.evento.dia_ini;
  const [nome, setNome] = useState(op?.nome ?? ""); const [corSel, setCor] = useState(op?.cor ?? "ros");
  const [local, setLocal] = useState(op?.local ?? ""); const [publico, setPublico] = useState(op?.publico ?? "");
  const servs = op ? dados.servicos.filter((s) => s.operacao_id === op.id) : [];
  const [horarios, setHorarios] = useState<Record<string, { on: boolean; ini: string; fim: string }>>(() =>
    Object.fromEntries(dias.map((d) => { const s = servs.find((x) => x.dia === d); return [d, { on: !!s, ini: s ? hm(s.ini) : "12:00", fim: s ? hm(s.fim) : "17:00" }]; })));
  async function gravar() {
    const r = await salvar("operacao", { id: op?.id ?? "", nome, cor: corSel, local, publico });
    const id = Number(r?.id ?? op?.id); if (!id) return;
    for (const d of dias) {
      const h = horarios[d], s = servs.find((x) => x.dia === d);
      const a = lerHora(h.ini, I), b = a != null ? lerHora(h.fim, I, a) : null;
      if (h.on && a != null && b != null) {
        if (!s) await salvar("servico", { operacao_id: id, dia: d, ini: a, fim: b });
        else if (s.ini !== a || s.fim !== b) await salvar("servico", { id: s.id, ini: a, fim: b });
      } else if (!h.on && s) await salvar("servico", { id: s.id, arquivar: true });
    }
    fechar();
  }
  return (
    <Gaveta titulo={op ? op.nome : "Nova operação"} sub="Nome, cor e o horário de serviço ao público em cada dia" fechar={fechar}>
      <section className="ev-p-bloco">
        <div className="ev-form col">
          <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="ex.: Beach Club" /></label>
          <label>Local<input value={local} onChange={(e) => setLocal(e.target.value)} /></label>
          <label>Público / observação<input value={publico} onChange={(e) => setPublico(e.target.value)} placeholder="ex.: 150 a 300 pessoas" /></label>
        </div>
        <div className="ev-cores">{CORES.map((c) => <button key={c.id} className={corSel === c.id ? "on" : ""} style={{ background: cor(c.id) }} title={c.nome} aria-label={c.nome} onClick={() => setCor(c.id)} />)}</div>
      </section>
      <section className="ev-p-bloco">
        <h4>Serviço ao público</h4>
        <ul className="ev-p-serv">
          {dias.map((d) => {
            const h = horarios[d];
            return (
              <li key={d} className={h.on ? "" : "off"}>
                <label className="ev-check"><input type="checkbox" checked={h.on} onChange={(e) => setHorarios({ ...horarios, [d]: { ...h, on: e.target.checked } })} />{diaSemana(d)} {ddmm(d)}</label>
                {h.on && <CamposHora ini={h.ini} fim={h.fim} setIni={(v) => setHorarios({ ...horarios, [d]: { ...h, ini: v } })} setFim={(v) => setHorarios({ ...horarios, [d]: { ...h, fim: v } })} diaIni={I} />}
              </li>
            );
          })}
        </ul>
        <div className="ev-p-botoes">
          <button className="ev-ok" disabled={!nome.trim()} onClick={gravar}>{op ? "Salvar" : "Criar a operação"}</button>
          {op && <button className="ev-link perigo" onClick={async () => { if (confirm(`Tirar a operação ${op.nome} do evento (com as vagas e os turnos)?`)) { await salvar("operacao", { id: op.id, arquivar: true }, "Operação tirada"); fechar(); } }}>Tirar a operação</button>}
        </div>
      </section>
    </Gaveta>
  );
}

function PainelDia({ dados, dia, salvar, fechar }: { dados: DadosEvento; dia: string; salvar: Salvar; fechar: () => void }) {
  const info = dados.dias.find((d) => d.dia === dia), I = dados.evento.dia_ini;
  const [titulo, setTitulo] = useState(info?.titulo ?? ""); const [obs, setObs] = useState(info?.obs ?? "");
  const [temFesta, setTemFesta] = useState(info?.festa_ini != null);
  const [ini, setIni] = useState(info?.festa_ini != null ? hm(info.festa_ini) : "23:00");
  const [fim, setFim] = useState(info?.festa_fim != null ? hm(info.festa_fim) : "06:00");
  return (
    <Gaveta titulo={`${diaSemana(dia)} ${ddmm(dia)}`} sub="O nome do dia e o horário da festa (faixa no topo da linha do tempo)" fechar={fechar}>
      <section className="ev-p-bloco">
        <div className="ev-form col">
          <label>Nome do dia<input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="ex.: Salt" /></label>
          <label className="ev-check"><input type="checkbox" checked={temFesta} onChange={(e) => setTemFesta(e.target.checked)} />Tem festa neste dia</label>
        </div>
        {temFesta && <CamposHora ini={ini} fim={fim} setIni={setIni} setFim={setFim} diaIni={I} />}
        <label className="ev-form-l">Observação<input value={obs} onChange={(e) => setObs(e.target.value)} /></label>
        <button className="ev-ok" onClick={async () => {
          const a = temFesta ? lerHora(ini, I) : null, b = temFesta && a != null ? lerHora(fim, I, a) : null;
          if (await salvar("dia", { dia, titulo, festa_ini: a ?? "", festa_fim: b ?? "", obs }, "Dia salvo")) fechar();
        }}>Salvar</button>
      </section>
    </Gaveta>
  );
}

function PainelPessoas({ dados, m, supabase, salvar, fechar, abrir }: { dados: DadosEvento; m: M; supabase: SupabaseClient; salvar: Salvar; fechar: () => void; abrir: (id: number) => void }) {
  const [busca, setBusca] = useState(""); const [aba, setAba] = useState<"lista" | "casas" | "nova">("lista");
  const termo = busca.trim().toLowerCase();
  const lista = dados.pessoas.filter((p) => !termo || p.nome.toLowerCase().includes(termo) || p.funcao.toLowerCase().includes(termo) || p.apelido.toLowerCase().includes(termo));
  return (
    <Gaveta titulo="Equipe do evento" sub={`${dados.pessoas.length} pessoas · clique numa pessoa para ver os turnos dela`} fechar={fechar}>
      <section className="ev-p-bloco">
        <div className="ev-seg" role="tablist">
          <button role="tab" aria-selected={aba === "lista"} className={aba === "lista" ? "on" : ""} onClick={() => setAba("lista")}>Equipe ({dados.pessoas.length})</button>
          <button role="tab" aria-selected={aba === "casas"} className={aba === "casas" ? "on" : ""} onClick={() => setAba("casas")}>Trazer das casas</button>
          <button role="tab" aria-selected={aba === "nova"} className={aba === "nova" ? "on" : ""} onClick={() => setAba("nova")}>Pessoa nova</button>
        </div>
        {aba === "lista" && (
          <>
            <input className="ev-busca largo" type="search" placeholder="Procurar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            {!lista.length && <p className="muted">Ninguém ainda.</p>}
            <ul className="ev-p-cand">
              {lista.map((p) => {
                const al = m.alertas.get(p.id) ?? [], n = dados.turnos.filter((t) => t.pessoa_id === p.id).length;
                return (
                  <li key={p.id}><button onClick={() => abrir(p.id)}>
                    <span className="ev-av">{iniciais(p)}</span>
                    <span><b>{nomeCurto(p)}</b><small>{[p.funcao, p.cliente_id != null ? p.obs : p.contato].filter(Boolean).join(" · ")}</small></span>
                    <em className={al.length ? "falta" : ""}>{n} {n === 1 ? "turno" : "turnos"} · {duracao(m.horas.get(p.id) ?? 0)}{al.length ? ` · ${al.length} ${al.length === 1 ? "aviso" : "avisos"}` : ""}</em>
                  </button></li>
                );
              })}
            </ul>
          </>
        )}
        {aba === "casas" && <EquipeCasas supabase={supabase} dados={dados} onEscolher={(e) => salvar("pessoa", { nome: e.nome, cliente_id: e.cliente_id, pessoa_id: e.pessoa_id, obs: `${e.local} · ${e.setor}` }, `${nomeCurto({ nome: e.nome, apelido: "" })} entrou na equipe`)} />}
        {aba === "nova" && <PessoaNova onCriar={async (d) => { await salvar("pessoa", d, "Pessoa cadastrada"); }} />}
      </section>
    </Gaveta>
  );
}

function PainelPessoa({ dados, m, pessoa, salvar, voltar, fechar, abrirVaga }: { dados: DadosEvento; m: M; pessoa: PessoaEvento; salvar: Salvar; voltar: () => void; fechar: () => void; abrirVaga: (id: number) => void }) {
  const [nome, setNome] = useState(pessoa.nome); const [apelido, setApelido] = useState(pessoa.apelido);
  const [funcao, setFuncao] = useState(pessoa.funcao); const [contato, setContato] = useState(pessoa.contato);
  const ts = turnosDaPessoa(pessoa.id, dados.turnos, m.vagaPor, dados.evento.inicio);
  const al = m.alertas.get(pessoa.id) ?? [];
  return (
    <Gaveta titulo={nomeCurto(pessoa)} sub={`${ts.length} turnos · ${duracao(m.horas.get(pessoa.id) ?? 0)} na semana${pessoa.cliente_id != null ? ` · ${pessoa.obs}` : ""}`} fechar={fechar}
      topo={<div className="ev-p-voltar"><button className="ev-link" onClick={voltar}>‹ Equipe do evento</button></div>}>
      <section className="ev-p-bloco">
        <h4>Turnos</h4>
        {!ts.length && <p className="muted">Ainda sem turno.</p>}
        <ul className="ev-p-lista">
          {ts.map((t) => {
            const v = m.vagaPor.get(t.vaga_id)!, o = m.opPor.get(v.operacao_id)!;
            const a = al.find((x) => x.depois.id === t.id);
            return (
              <li key={t.id} className="clicavel" onClick={() => abrirVaga(v.id)}>
                <span className="ev-av" style={{ background: `color-mix(in srgb, ${cor(o.cor)} 70%, white)` }}>{diaSemana(t.dia).slice(0, 3)}</span>
                <div className="ev-p-quem"><b>{ddmm(t.dia)} · {o.nome}</b><small>{v.funcao} · {hm(t.ini)}–{hm(t.fim)} · {duracao(t.fim - t.ini)}</small>
                  {a && <small className="ev-p-al">{a.tipo === "cruza" ? "Cruza com o turno anterior" : `Só ${duracao(a.minutos)} de descanso antes`}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="ev-p-bloco">
        <h4>Cadastro</h4>
        <div className="ev-form col">
          <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} /></label>
          <label>Apelido (aparece na escala)<input value={apelido} onChange={(e) => setApelido(e.target.value)} /></label>
          <label>Função<input value={funcao} onChange={(e) => setFuncao(e.target.value)} /></label>
          <label>Contato<input value={contato} onChange={(e) => setContato(e.target.value)} /></label>
        </div>
        <div className="ev-p-botoes">
          <button className="ev-ok" onClick={() => salvar("pessoa", { id: pessoa.id, nome, apelido, funcao, contato }, "Cadastro salvo")}>Salvar</button>
          <button className="ev-link perigo" onClick={async () => { if (confirm(`Tirar ${nomeCurto(pessoa)} do evento${ts.length ? ` (e os ${ts.length} turnos)` : ""}?`)) { await salvar("pessoa", { id: pessoa.id, arquivar: true }, "Tirado do evento"); voltar(); } }}>Tirar do evento</button>
        </div>
      </section>
    </Gaveta>
  );
}
