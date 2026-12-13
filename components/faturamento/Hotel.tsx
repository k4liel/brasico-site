"use client";

import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MESES, SEMANA, dataBr, diaSemana, diasNoMes, horaBr, inteiro, maiuscula, nomeMes, pct, reais } from "@/lib/totvs-painel";
import Calendario from "./Calendario";
import { Anel, Barras, Faixa, ListaBarra, Var, milCurto, reaisInt } from "./ui";

// Tela do hotel na página de faturamento (mistura das prévias A e B, 13/12/2026): em cima o dia
// (hoje, por padrão), com a ocupação e o faturamento do dia, e o gráfico das noites do mês
// (passadas cheias, reservadas tracejadas); embaixo os números do mês e o calendário de ocupação.

const SEM_CURTO = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const nomeDia = (d: string) => `${SEMANA[diaSemana(d)]}, ${+d.slice(8, 10)} de ${MESES[+d.slice(5, 7) - 1]}`;
const n = (v: unknown) => Number(v ?? 0);

export type DiaFat = { dia: string; hosp: number; rest: number };
export type MesHotelResumo = { ocupacao: number; diaria_media: number; revpar: number; diarias_vendidas: number; uh_total: number } | null;
type DiaOcup = { dia: string; ocupacao: number | null; ocupadas: number; total: number; diaria_media: number | null; revpar: number | null };
type Prev = { dia: string; uhs: number; ocupadas: number; bloqueadas: number; lido_em: string; por_tipo: { tipo: string; total: number; ocupadas: number; bloqueadas: number }[] | null };
type Tipo = { categoria: string; total: number; ocupadas: number; bloqueadas: number };

export default function Hotel({ supabase, hotelId, nome, mes, hoje, fat, mh, mhAnt }: {
  supabase: SupabaseClient;
  hotelId: string;
  nome: string;
  mes: string;
  hoje: string;
  fat: DiaFat[];                 // faturamento por dia (hospedagem e restaurante)
  mh: MesHotelResumo;            // indicadores do mês (pms_mes_hotel)
  mhAnt: MesHotelResumo;         // do mês anterior, para comparar
}) {
  const fim = `${mes}-${String(diasNoMes(mes)).padStart(2, "0")}`;
  const [ocup, setOcup] = useState<DiaOcup[] | null>(null);
  const [prev, setPrev] = useState<Prev[]>([]);
  const [tipos, setTipos] = useState<Tipo[] | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [o, p] = await Promise.all([
        supabase.from("pms_dia_hotel").select("dia,ocupacao,ocupadas,total,diaria_media,revpar").eq("hotel_id", hotelId).gte("dia", `${mes}-01`).lte("dia", fim).order("dia"),
        fim >= hoje
          ? supabase.from("pms_previsao_atual").select("dia,uhs,ocupadas,bloqueadas,lido_em,por_tipo").eq("hotel_id", hotelId).gte("dia", hoje > `${mes}-01` ? hoje : `${mes}-01`).lte("dia", fim).order("dia")
          : Promise.resolve({ data: [] }),
      ]);
      if (!vivo) return;
      setOcup((o.data ?? []) as DiaOcup[]);
      setPrev((p.data ?? []) as Prev[]);
    })();
    return () => { vivo = false; };
  }, [supabase, hotelId, mes, fim, hoje]);

  // Noites do mês: até ontem vale o realizado (pms_dia_hotel); de hoje em diante, as reservas (previsão do PMS)
  const noites = useMemo(() => Array.from({ length: diasNoMes(mes) }, (_, i) => {
    const dia = `${mes}-${String(i + 1).padStart(2, "0")}`;
    const o = (ocup ?? []).find((x) => x.dia === dia);
    const p = prev.find((x) => x.dia === dia);
    const f = fat.find((x) => x.dia === dia);
    const futuro = dia >= hoje;
    const real = !futuro && o && o.total > 0 ? o : null;
    const ocupadas = real ? n(real.ocupadas) : p ? n(p.ocupadas) : 0;
    const total = real ? n(real.total) : p ? n(p.uhs) : 0;
    return { dia, futuro, real, p, ocupadas, total, bloqueadas: p ? n(p.bloqueadas) : 0, hosp: f?.hosp ?? 0, rest: f?.rest ?? 0, tem: !!real || !!p || (f && f.hosp + f.rest !== 0) };
  }), [mes, ocup, prev, fat, hoje]);
  const uhs = Math.max(0, ...noites.map((x) => x.total)) || 0;

  // Dia escolhido: hoje (no mês atual) ou o último com dados
  const padrao = useMemo(() => {
    const comDado = noites.filter((x) => x.tem);
    if (!comDado.length) return null;
    return comDado.find((x) => x.dia === hoje)?.dia ?? comDado.filter((x) => !x.futuro).pop()?.dia ?? comDado[0].dia;
  }, [noites, hoje]);
  const dia = escolhido && noites.some((x) => x.dia === escolhido && x.tem) ? escolhido : padrao;
  const nd = noites.find((x) => x.dia === dia);
  const lista = noites.filter((x) => x.tem);
  const idx = nd ? lista.indexOf(nd) : -1;
  const anterior = idx > 0 ? lista[idx - 1].dia : null;
  const proximo = idx >= 0 && idx < lista.length - 1 ? lista[idx + 1].dia : null;

  // Ocupação por tipo de UH do dia escolhido: realizado (pms_kpi_dia_ajustado) ou reservas (previsão)
  useEffect(() => {
    if (!dia) return;
    let vivo = true;
    if (dia >= hoje) {
      const p = prev.find((x) => x.dia === dia);
      setTipos(p?.por_tipo ? p.por_tipo.map((t) => ({ categoria: t.tipo, total: n(t.total), ocupadas: n(t.ocupadas), bloqueadas: n(t.bloqueadas) })) : []);
      return;
    }
    setTipos(null);
    supabase.from("pms_kpi_dia_ajustado").select("categoria,total,ocupadas,bloqueadas").eq("hotel_id", hotelId).eq("dia", dia)
      .then(({ data }) => { if (vivo) setTipos((data ?? []) as Tipo[]); });
    return () => { vivo = false; };
  }, [supabase, hotelId, dia, hoje, prev]);

  const leitura = prev[0]?.lido_em ?? null;
  const fatDia = nd ? nd.hosp + nd.rest : 0;
  const totHosp = fat.reduce((a, x) => a + x.hosp, 0), totRest = fat.reduce((a, x) => a + x.rest, 0), tot = totHosp + totRest;
  const futuras = noites.filter((x) => x.futuro && x.p);
  const reservadas = futuras.reduce((a, x) => a + x.ocupadas, 0);
  const capFutura = futuras.reduce((a, x) => a + x.total, 0);
  const pico = futuras.reduce<typeof futuras[number] | null>((a, x) => (!a || x.ocupadas > a.ocupadas ? x : a), null);
  const tiposOrd = (tipos ?? []).filter((t) => t.total > 0).sort((a, b) => b.total - a.total);
  const subir = () => requestAnimationFrame(() => document.getElementById("fa-dia")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));

  return (
    <>
      <section className="fa-hero" id="fa-dia" aria-label="O dia no hotel">
        <div className="fa-hero-esq">
          <div className="fa-dianav">
            <button type="button" className="fa-seta" onClick={() => anterior && setEscolhido(anterior)} disabled={!anterior} aria-label="Dia anterior">‹</button>
            <div>
              <b>{dia ? (dia === hoje ? `Hoje, ${nomeDia(dia).toLowerCase()}` : nomeDia(dia)) : "—"}</b>
              <span>{nd?.futuro ? (leitura ? `reservas lidas do PMS em ${dataBr(new Date(Date.parse(leitura) - 3 * 3600e3).toISOString().slice(0, 10))} às ${horaBr(leitura)}` : "reservas do PMS") : "noite fechada"}</span>
            </div>
            <button type="button" className="fa-seta" onClick={() => proximo && setEscolhido(proximo)} disabled={!proximo} aria-label="Próximo dia">›</button>
          </div>

          <div className="fa-anel-linha">
            <Anel parte={nd?.ocupadas ?? 0} total={nd?.total ?? 0} />
            <div>
              <span className="fa-rot">{nd?.futuro ? "Reservado para a noite" : "Ocupação da noite"}</span>
              <div className="fa-grande">{nd && nd.total ? `${nd.ocupadas} de ${nd.total}` : "—"}</div>
              <span className="fa-nota">UHs ocupadas{nd && nd.bloqueadas ? ` · ${nd.bloqueadas} bloqueada${nd.bloqueadas > 1 ? "s" : ""}` : ""}{nd && nd.total ? ` · ${nd.total - nd.ocupadas - nd.bloqueadas} livres` : ""}</span>
            </div>
          </div>

          <div className="fa-mini">
            <div><span className="fa-rot">Faturamento</span><b>{fatDia ? reaisInt(fatDia) : "—"}</b></div>
            <div><span className="fa-rot">Diária média</span><b>{nd?.real?.diaria_media ? reaisInt(n(nd.real.diaria_media)) : "—"}</b></div>
            <div><span className="fa-rot">RevPAR</span><b>{nd?.real?.revpar ? reaisInt(n(nd.real.revpar)) : "—"}</b></div>
          </div>
          {fatDia !== 0 && (
            <div className="fa-mix">
              <span className="fa-mix-barra" aria-hidden="true">
                {nd!.hosp > 0 && <i className="c-hosp" style={{ flexGrow: nd!.hosp }} />}{nd!.rest > 0 && <i className="c-comida" style={{ flexGrow: nd!.rest }} />}
              </span>
              <span><i className="c-hosp" />hospedagem <b>{reaisInt(nd!.hosp)}</b></span>
              <span><i className="c-comida" />restaurante <b>{reaisInt(nd!.rest)}</b></span>
            </div>
          )}
        </div>

        <div className="fa-hero-dir">
          <div className="fa-topo">
            <h3>Noites de {MESES[+mes.slice(5, 7) - 1]}</h3>
            <span className="fa-legenda"><i className="c-hosp" />ocupadas <i className="c-prev" />reservadas</span>
          </div>
          {ocup === null ? <div className="fa-carregando" /> : (
            <Barras altura={240} tom="azul" destaque={dia ? `d${dia}` : null} formato={(v) => `${Math.round(v)}`}
              linha={uhs ? { valor: uhs, rotulo: `${uhs} UHs` } : null} rotuloMin={uhs ? uhs * 0.8 : undefined}
              onClique={(k) => { const d = k.slice(1); if (noites.some((x) => x.dia === d && x.tem)) setEscolhido(d); }}
              dados={noites.map((x) => ({
                chave: `d${x.dia}`, rotulo: String(+x.dia.slice(8, 10)), valor: x.ocupadas, previsto: x.futuro,
                forte: [0, 6].includes(diaSemana(x.dia)),
                titulo: `${nomeDia(x.dia)}: ${x.ocupadas} de ${x.total} UHs${x.futuro ? " reservadas" : ""}${x.hosp + x.rest ? ` · ${reais(x.hosp + x.rest)}` : ""}`,
              }))} />
          )}
          {pico && pico.ocupadas > 0 && (
            <p className="fa-nota">Noite mais cheia pela frente: {SEM_CURTO[diaSemana(pico.dia)]} {dataBr(pico.dia)}, com {pico.ocupadas} de {pico.total} UHs.</p>
          )}
        </div>
      </section>

      <div className="fa-secao">
        <h2>{maiuscula(nomeMes(mes))}</h2>
        <span className="fa-nota">{nome}</span>
      </div>
      <Faixa itens={[
        { rotulo: "Faturamento no mês", valor: reaisInt(tot), nota: tot ? `hospedagem ${pct(totHosp / tot)} · restaurante ${pct(totRest / tot)}` : undefined },
        { rotulo: "Ocupação", valor: mh ? `${n(mh.ocupacao).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—", nota: mh ? <><Var v={mhAnt ? n(mh.ocupacao) - n(mhAnt.ocupacao) : null} pp /> · {inteiro(mh.diarias_vendidas)} de {inteiro(mh.uh_total)} noites</> : undefined },
        { rotulo: "Diária média", valor: mh && mh.diarias_vendidas ? reaisInt(n(mh.diaria_media)) : "—", nota: <><Var v={mh && mhAnt && n(mhAnt.diaria_media) ? n(mh.diaria_media) / n(mhAnt.diaria_media) - 1 : null} /> contra {MESES[(+mes.slice(5, 7) + 10) % 12]}</> },
        { rotulo: "RevPAR", valor: mh ? reaisInt(n(mh.revpar)) : "—", nota: <><Var v={mh && mhAnt && n(mhAnt.revpar) ? n(mh.revpar) / n(mhAnt.revpar) - 1 : null} /> · diárias ÷ UHs</> },
        capFutura
          ? { rotulo: "Já reservado até o fim do mês", valor: `${inteiro(reservadas)} noites`, nota: `${pct(reservadas / capFutura)} das UHs das noites que faltam` }
          : { rotulo: "Restaurante por diária", valor: mh && mh.diarias_vendidas ? reaisInt(totRest / mh.diarias_vendidas) : "—", nota: "restaurante ÷ diárias vendidas" },
      ]} />

      <div className="fa-duas">
        <section className="fa-card">
          <div className="fa-topo">
            <h3>Ocupação noite a noite</h3>
            <span className="fa-legenda"><i className="c-hosp" />realizado <i className="c-prev" />reservado</span>
          </div>
          <Calendario mes={mes} hoje={hoje} escolhido={dia} tom="azul" onEscolher={(x) => { setEscolhido(x); subir(); }}
            dia={(x) => {
              const a = noites.find((y) => y.dia === x);
              if (!a || !a.tem || !a.total) return a && a.tem ? { intensidade: 0, topo: "—", base: a.hosp + a.rest ? `R$ ${milCurto(a.hosp + a.rest)}` : undefined } : null;
              const fatX = a.hosp + a.rest;
              return {
                intensidade: a.ocupadas / a.total, previsto: a.futuro,
                topo: `${a.ocupadas}/${a.total}`,
                base: `${Math.round((a.ocupadas / a.total) * 100)}%${!a.futuro && fatX ? ` · R$ ${milCurto(fatX)}` : ""}`,
                titulo: `${nomeDia(x)}: ${a.ocupadas} de ${a.total} UHs${fatX ? ` · ${reais(fatX)}` : ""}`,
              };
            }} />
        </section>
        <div className="fa-coluna">
          <section className="fa-card">
            <div className="fa-topo"><h3>Por tipo de UH</h3><span className="fa-nota">{dia ? `${SEM_CURTO[diaSemana(dia)]} ${dataBr(dia)}${nd?.futuro ? " · reservado" : ""}` : ""}</span></div>
            {tipos === null ? <div className="fa-carregando fa-carregando-baixo" /> : (
              <ListaBarra vazio="Sem a divisão por tipo neste dia." max={1}
                itens={tiposOrd.map((t) => ({ nome: t.categoria, valor: t.total ? t.ocupadas / t.total : 0, texto: `${t.ocupadas} de ${t.total}`, nota: t.bloqueadas ? `${t.bloqueadas} bloq.` : undefined }))} />
            )}
          </section>
          <section className="fa-card">
            <div className="fa-topo"><h3>Hospedagem e restaurante no mês</h3><span className="fa-nota">{reaisInt(tot)}</span></div>
            {tot ? (
              <div className="fa-mix fa-mix-grande">
                <span className="fa-mix-barra" aria-hidden="true"><i className="c-hosp" style={{ flexGrow: Math.max(0, totHosp) }} /><i className="c-comida" style={{ flexGrow: Math.max(0, totRest) }} /></span>
                <span><i className="c-hosp" />hospedagem <b>{pct(totHosp / tot)}</b> {reaisInt(totHosp)}</span>
                <span><i className="c-comida" />restaurante <b>{pct(totRest / tot)}</b> {reaisInt(totRest)}</span>
              </div>
            ) : <p className="fa-vazio">Sem lançamentos no mês.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
