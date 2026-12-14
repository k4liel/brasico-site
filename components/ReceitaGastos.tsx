"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { createClient } from "@/lib/supabase/client";
import Topo from "./Topo";
import "@/app/receita/gastos.css";

// Gastos com o SERPRO (Integra Contador): quanto já foi gasto e quanto está sendo gasto, ao vivo.
// 13/12/2026, pedido do dono ("essa parte financeira é muito importante"): prévia A "Extrato" com o medidor do ciclo
// da prévia B. Dados de receita_gastos() (supabase/receita_gastos.sql), relidos a cada chamada nova (Realtime em
// receita_chamadas). Cada empresa paga no próprio contrato, num ciclo do dia 21 ao dia 20. CSS em app/receita/gastos.css.

type Empresa = { id: string; nome: string; teto: number; limite_dia: number; no_ciclo: number };
type Ultima = { em: string; empresa: string; s: string; custo: number; cobrada: boolean; http: number; origem: string; estimado: boolean };
type Rotina = { id: string; nome: string; quando: string; ligada: boolean; ultima_vez: string | null };
type Dados = {
  agora: string; hoje: string; ciclo_inicio: string; empresas: Empresa[];
  pagas: [string, string, string, string, number, number][]; gratis: [string, string, number][];
  ultimas: Ultima[]; rodando: number; fila: number; rotinas: Rotina[];
};
type Periodo = "ciclo" | "3m" | "tudo";

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const diaAno = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const somaDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const entre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

// Cor fixa de cada empresa (a mesma em todos os gráficos)
const COR: Record<string, string> = { "24021962": "var(--rg-b77)", "50639716": "var(--rg-laif)", "36528542": "var(--rg-gen)" };
const corDe = (id: string) => COR[id] ?? "var(--rg-outra)";

const ORIGEM: Record<string, { nome: string; cor: string }> = {
  rotina: { nome: "Rotina automática", cor: "var(--rg-gen)" },
  claude: { nome: "Claude, sob pedido", cor: "var(--rg-b77)" },
  varredura: { nome: "Varredura completa", cor: "var(--rg-laif)" },
  site: { nome: "Pelo site", cor: "var(--rg-lilas)" },
};
const origemDe = (o: string) => ORIGEM[o] ?? { nome: o, cor: "var(--rg-outra)" };

// Nome de cada serviço em português simples
const SERVICO: Record<string, string> = {
  "DCTFWEB/CONSRECIBO32": "Recibo da DCTFWeb",
  "DCTFWEB/CONSDECCOMPLETA33": "DCTFWeb completa",
  "DCTFWEB/GERARGUIA31": "Guia da DCTFWeb",
  "CAIXAPOSTAL/MSGDETALHAMENTO62": "Texto das mensagens da caixa postal",
  "CAIXAPOSTAL/MSGCONTRIBUINTE61": "Lista da caixa postal",
  "PAGTOWEB/PAGAMENTOS71": "Pagamentos",
  "PAGTOWEB/COMPARRECADACAO72": "Comprovante de pagamento",
  "SITFIS/RELATORIOSITFIS92": "Situação fiscal (relatório)",
  "PGDASD/CONSEXTRATO16": "Extrato do DAS",
  "PGDASD/CONSDECLARACAO13": "Declarações do Simples (PGDAS-D)",
  "PGDASD/CONSULTIMADECREC14": "Última declaração do Simples",
  "PGDASD/CONSDECREC15": "Declaração do Simples com recibo",
  "PGDASD/GERARDAS12": "DAS do mês",
  "MIT/CONSAPURACAO316": "Apuração do MIT",
  "MIT/LISTAAPURACOES317": "Lista de apurações do MIT",
  "PARCSN/GERARDAS161": "DAS de parcela",
  "DTE/CONSULTASITUACAODTE111": "Situação no DTE",
};
const servicoDe = (s: string) => {
  if (SERVICO[s]) return SERVICO[s];
  const sis = s.split("/")[0];
  return ({ PARCSN: "Parcelamento do Simples", "PARCSN-ESP": "Parcelamento especial do Simples", RELPSN: "Relp do Simples", PERTSN: "Pert do Simples",
    DEFIS: "DEFIS", REGIMEAPURACAO: "Regime de apuração", SICALC: "Sicalc" } as Record<string, string>)[sis] ?? s;
};
// Faixa de preço da consulta no contrato (quantas no ciclo → preço da próxima)
const precoConsulta = (n: number) => (n < 300 ? 0.24 : n < 1000 ? 0.21 : n < 3000 ? 0.18 : 0.16);

export default function ReceitaGastos({ userEmail }: { userEmail: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [periodo, setPeriodo] = useState<Periodo>("tudo");
  const [agora, setAgora] = useState(() => Date.now());
  const [novo, setNovo] = useState(false);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ler = useCallback(async () => {
    const { data, error } = await supabase.rpc("receita_gastos");
    if (error) return setErro(error.message);
    setErro("");
    setDados(data as Dados);
  }, [supabase]);

  useEffect(() => {
    ler();
    const salvo = typeof window !== "undefined" ? window.localStorage.getItem("brasico-gastos-periodo") : null;
    if (salvo === "ciclo" || salvo === "3m" || salvo === "tudo") setPeriodo(salvo);
    // Ao vivo: chamadas novas ao SERPRO releem os números no máximo a cada 30 s, só com a aba à vista
    // (numa varredura chega uma chamada a cada poucos segundos; reler a cada uma pesou no banco em 13/12/2026).
    let ultima = Date.now();
    let pendente = false;
    const canal = supabase.channel("receita-gastos")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "receita_chamadas" }, () => {
        if (document.visibilityState !== "visible") { pendente = true; return; }
        setNovo(true);
        if (espera.current) return;
        const falta = Math.max(1500, 30_000 - (Date.now() - ultima));
        espera.current = setTimeout(() => {
          espera.current = null;
          ultima = Date.now();
          ler();
          setTimeout(() => setNovo(false), 1200);
        }, falta);
      })
      .subscribe();
    const relogio = setInterval(() => setAgora(Date.now()), 1000);
    const volta = () => {
      if (document.visibilityState !== "visible" || espera.current) return;
      if (pendente || Date.now() - ultima > 30_000) { pendente = false; ultima = Date.now(); ler(); }
    };
    document.addEventListener("visibilitychange", volta);
    return () => {
      supabase.removeChannel(canal); clearInterval(relogio); document.removeEventListener("visibilitychange", volta);
      if (espera.current) { clearTimeout(espera.current); espera.current = null; }
    };
  }, [supabase, ler]);

  function escolher(p: Periodo) {
    setPeriodo(p);
    window.localStorage.setItem("brasico-gastos-periodo", p);
  }

  async function alternarRotina(id: string, ligada: boolean) {
    const { error } = await supabase.rpc("receita_rotina_ligar", { p_id: id, p_ligada: ligada });
    if (error) return setErro(error.message);
    setDados((d) => (d ? { ...d, rotinas: d.rotinas.map((r) => (r.id === id ? { ...r, ligada } : r)) } : d));
  }

  const c = useMemo(() => (dados ? contas(dados, periodo) : null), [dados, periodo]);

  return (
    <>
      <Topo email={userEmail} ativo="gastos" />
      <main className="miolo rg">
        <header className="rg-topo">
          <div>
            <span className="rg-eyebrow"><Link href="/receita">Fiscal e Contábil</Link> · Custos</span>
            <h1>Gastos com a Receita (SERPRO)</h1>
            <p className="rg-sub">Integra Contador · cada empresa paga no próprio contrato · ciclo do dia 21 ao dia 20</p>
          </div>
          <div className="rg-topo-dir">
            {dados && <AoVivo dados={dados} agora={agora} novo={novo} />}
            <div className="rg-seg" role="group" aria-label="Período">
              {([["ciclo", "Ciclo atual"], ["3m", "3 meses"], ["tudo", "Tudo"]] as [Periodo, string][]).map(([p, t]) => (
                <button key={p} className={periodo === p ? "on" : ""} onClick={() => escolher(p)}>{t}</button>
              ))}
            </div>
          </div>
        </header>

        {erro && <p className="es-aviso" role="alert">{erro}</p>}
        {!dados || !c ? <Carregando /> : (
          <>
            <section className="rg-kpis">
              <div className="rg-card rg-heroi">
                <span className="rg-eyebrow">{periodo === "tudo" ? `Gasto total desde ${diaAno(c.primeiro)}` : periodo === "3m" ? "Gasto nos últimos 3 meses" : `Gasto no ciclo · ${dia(c.cicloIni)}–${dia(c.cicloFim)}`}</span>
                <Valor v={c.totalPeriodo} grande />
                <span className="rg-d">{plural(c.pagasPeriodo, "consulta paga", "consultas pagas")} · {plural(c.gratisPeriodo, "grátis", "grátis")}</span>
              </div>
              <div className="rg-card">
                <span className="rg-eyebrow">Ciclo atual · {dia(c.cicloIni)}–{dia(c.cicloFim)}</span>
                <Valor v={c.gastoCiclo} />
                <span className="rg-d">previsão até {dia(c.cicloFim)}: <b>{reais(c.previsao)}</b></span>
              </div>
              <div className="rg-card">
                <span className="rg-eyebrow">Hoje</span>
                <Valor v={c.hoje} />
                <span className="rg-d">{dados.fila > 0 ? `varredura em andamento · ${plural(dados.fila, "pedido", "pedidos")} na fila` : plural(c.hojeN, "consulta paga", "consultas pagas")}</span>
              </div>
              <div className="rg-card">
                <span className="rg-eyebrow">Média por dia</span>
                <Valor v={c.mediaDia} />
                <span className="rg-d">só a rotina automática: {reais(c.mediaRotina)}/dia</span>
              </div>
              <div className="rg-card">
                <span className="rg-eyebrow">Preço da próxima consulta</span>
                <Valor v={c.precoAgora} />
                <span className="rg-d">{c.maiorNoCiclo} no ciclo na empresa que mais usou · R$ 0,24 até 300, R$ 0,21 de 301 a 1.000</span>
              </div>
            </section>

            <section className="rg-linha rg-2-1">
              <div className="rg-card">
                <div className="rg-card-topo">
                  <h2>Gasto acumulado</h2>
                  <Legenda itens={dados.empresas.map((e) => ({ nome: e.nome, cor: corDe(e.id) }))} />
                </div>
                <Acumulado serie={c.serie} empresas={dados.empresas} />
              </div>
              <div className="rg-card">
                <div className="rg-card-topo">
                  <h2>Ciclo atual</h2>
                  <span className="rg-chip">{c.faltam === 0 ? "último dia" : `faltam ${plural(c.faltam, "dia", "dias")}`}</span>
                </div>
                <Medidor gasto={c.gastoCiclo} previsao={c.previsao} anterior={c.anterior} teto={c.tetoTotal} />
                <div className="rg-tres">
                  <div><span className="rg-d">Já gasto</span><b className="rg-num">{reais(c.gastoCiclo)}</b></div>
                  <div><span className="rg-d">Previsão</span><b className="rg-num">{reais(c.previsao)}</b></div>
                  <div><span className="rg-d">Ciclo anterior</span><b className="rg-num">{reais(c.anterior)}</b></div>
                </div>
              </div>
            </section>

            <section className="rg-linha rg-3">
              <div className="rg-card">
                <h2>Por empresa</h2>
                <p className="rg-d rg-explica">no período escolhido e o ciclo atual contra o teto de cada contrato</p>
                {c.porEmpresa.map((e) => (
                  <div className="rg-emp" key={e.id}>
                    <div className="rg-emp-l"><span><i className="rg-ponto" style={{ background: corDe(e.id) }} /><b>{e.nome}</b></span><b className="rg-num">{reais(e.periodo)}</b></div>
                    <div className="rg-barra"><i style={{ width: `${c.maiorEmpresa ? (e.periodo / c.maiorEmpresa) * 100 : 0}%`, background: corDe(e.id) }} /></div>
                    <div className="rg-emp-l rg-d"><span>ciclo atual {reais(e.ciclo)} · hoje {reais(e.hoje)}</span><span>teto {reais(e.teto)}</span></div>
                  </div>
                ))}
              </div>
              <div className="rg-card">
                <h2>No que foi gasto</h2>
                <p className="rg-d rg-explica">serviços que mais custaram no período</p>
                {c.servicos.length === 0 && <p className="rg-d">Nada pago no período.</p>}
                {c.servicos.map((s) => (
                  <div className="rg-serv" key={s.nome}>
                    <div className="rg-emp-l"><span>{s.nome}</span><b className="rg-num">{reais(s.v)}</b></div>
                    <div className="rg-barra fina"><i style={{ width: `${(s.v / c.servicos[0].v) * 100}%` }} /></div>
                    <span className="rg-d">{plural(s.n, "consulta", "consultas")}</span>
                  </div>
                ))}
              </div>
              <div className="rg-card">
                <h2>Quem pediu</h2>
                <p className="rg-d rg-explica">rotina automática, Claude, varredura e site</p>
                <Rosca fatias={c.origens} total={c.totalPeriodo} />
              </div>
            </section>

            <section className="rg-linha rg-2-1">
              <div className="rg-card">
                <div className="rg-card-topo"><h2>Últimas chamadas</h2><span className="rg-d">pagas e grátis, ao vivo</span></div>
                <ul className="rg-feed">
                  {dados.ultimas.slice(0, 14).map((u, i) => (
                    <li key={`${u.em}-${i}`} className={i === 0 && novo ? "chegou" : ""}>
                      <span className="rg-feed-h rg-num">{hora(u.em)}</span>
                      <span className="rg-feed-o"><i className="rg-ponto" style={{ background: corDe(u.empresa) }} /><b>{dados.empresas.find((e) => e.id === u.empresa)?.nome ?? u.empresa}</b> · {servicoDe(u.s)}<small>{origemDe(u.origem).nome}{u.http >= 400 ? ` · recusada (${u.http})` : ""}{u.estimado ? " · valor estimado" : ""}</small></span>
                      <b className={u.cobrada ? "rg-num" : "rg-num rg-gratis"}>{u.cobrada ? reais(u.custo) : "grátis"}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rg-card">
                <h2>Rotina automática</h2>
                <p className="rg-d rg-explica">toda manhã; só paga quando a Receita avisa novidade</p>
                <ul className="rg-rotinas">
                  {dados.rotinas.map((r) => (
                    <li key={r.id}>
                      <span><b>{r.nome}</b><small>{r.quando}{r.ultima_vez ? ` · última ${new Date(r.ultima_vez).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : ""}</small></span>
                      <label className="rf-chave"><input type="checkbox" checked={r.ligada} onChange={(ev) => alternarRotina(r.id, ev.target.checked)} /><span>{r.ligada ? "ligada" : "desligada"}</span></label>
                    </li>
                  ))}
                </ul>
                <p className="rg-d rg-nota">Os valores são os do contrato, por faixa e por empresa no ciclo: consulta R$ 0,24 até 300 e R$ 0,21 de 301 a 1.000; emissão R$ 0,32 até 500. A fatura do SERPRO de cada empresa chega depois do dia 20.</p>
              </div>
            </section>
          </>
        )}
      </main>
    </>
  );
}

// ---------------------------------------------------------------------
// Contas da tela (tudo a partir das chamadas agrupadas por dia)
// ---------------------------------------------------------------------
function contas(d: Dados, periodo: Periodo) {
  const hoje = d.hoje;
  const cicloIni = d.ciclo_inicio;
  // O ciclo começa no dia 21 e termina no dia 20 do mês seguinte
  const cicloFim = (() => { const [a, m] = cicloIni.split("-").map(Number); return new Date(Date.UTC(a, m, 20)).toISOString().slice(0, 10); })();
  const antIni = (() => { const [a, m] = cicloIni.split("-").map(Number); return new Date(Date.UTC(a, m - 2, 21)).toISOString().slice(0, 10); })();
  const primeiro = d.pagas[0]?.[0] ?? d.gratis[0]?.[0] ?? hoje;
  const desde = periodo === "tudo" ? primeiro : periodo === "3m" ? somaDias(hoje, -90) : cicloIni;

  const pagas = d.pagas.map(([dia, e, s, o, n, v]) => ({ dia, e, s, o, n: Number(n), v: Number(v) }));
  const noPeriodo = pagas.filter((p) => p.dia >= desde);
  const soma = (l: { v: number }[]) => l.reduce((a, b) => a + b.v, 0);
  const totalPeriodo = soma(noPeriodo);
  const pagasPeriodo = noPeriodo.reduce((a, b) => a + b.n, 0);
  const gratisPeriodo = d.gratis.filter(([dia]) => dia >= desde).reduce((a, [, , n]) => a + Number(n), 0);

  const doCiclo = pagas.filter((p) => p.dia >= cicloIni);
  const gastoCiclo = soma(doCiclo);
  const anterior = soma(pagas.filter((p) => p.dia >= antIni && p.dia < cicloIni));
  const hojeL = pagas.filter((p) => p.dia === hoje);
  const faltam = Math.max(0, entre(hoje, cicloFim));
  // Previsão: o que já foi gasto + o ritmo da rotina automática (média dos últimos 14 dias) até o dia 20
  const rotina14 = soma(pagas.filter((p) => p.o === "rotina" && p.dia > somaDias(hoje, -14)));
  const mediaRotina = rotina14 / 14;
  const previsao = gastoCiclo + mediaRotina * faltam;
  const diasPeriodo = Math.max(1, entre(desde, hoje) + 1);

  // Série acumulada por empresa, dia a dia, do começo do período até hoje
  const serie: Record<string, number | string>[] = [];
  const acum: Record<string, number> = Object.fromEntries(d.empresas.map((e) => [e.id, 0]));
  const porDia = new Map<string, Record<string, number>>();
  for (const p of noPeriodo) {
    const m = porDia.get(p.dia) ?? {};
    m[p.e] = (m[p.e] ?? 0) + p.v;
    porDia.set(p.dia, m);
  }
  for (let x = desde; x <= hoje; x = somaDias(x, 1)) {
    const m = porDia.get(x) ?? {};
    for (const e of d.empresas) acum[e.id] += m[e.id] ?? 0;
    serie.push({ dia: x, ...Object.fromEntries(d.empresas.map((e) => [e.id, Math.round(acum[e.id] * 100) / 100])) });
  }

  const porEmpresa = d.empresas.map((e) => ({
    id: e.id, nome: e.nome, teto: Number(e.teto),
    periodo: soma(noPeriodo.filter((p) => p.e === e.id)), ciclo: soma(doCiclo.filter((p) => p.e === e.id)), hoje: soma(hojeL.filter((p) => p.e === e.id)),
  })).sort((a, b) => b.periodo - a.periodo);

  const servMap = new Map<string, { nome: string; n: number; v: number }>();
  for (const p of noPeriodo) {
    const nome = servicoDe(p.s);
    const it = servMap.get(nome) ?? { nome, n: 0, v: 0 };
    it.n += p.n; it.v += p.v;
    servMap.set(nome, it);
  }
  const todos = [...servMap.values()].sort((a, b) => b.v - a.v);
  const servicos = todos.length > 8 ? [...todos.slice(0, 7), { nome: "Outros", n: todos.slice(7).reduce((a, b) => a + b.n, 0), v: todos.slice(7).reduce((a, b) => a + b.v, 0) }] : todos;

  const oriMap = new Map<string, number>();
  for (const p of noPeriodo) oriMap.set(p.o, (oriMap.get(p.o) ?? 0) + p.v);
  const origens = [...oriMap.entries()].sort((a, b) => b[1] - a[1]).map(([o, v]) => ({ ...origemDe(o), v }));

  return {
    primeiro, cicloIni, cicloFim, totalPeriodo, pagasPeriodo, gratisPeriodo, gastoCiclo, anterior, previsao, faltam,
    hoje: soma(hojeL), hojeN: hojeL.reduce((a, b) => a + b.n, 0), mediaDia: totalPeriodo / diasPeriodo, mediaRotina,
    precoAgora: precoConsulta(Math.max(0, ...d.empresas.map((e) => Number(e.no_ciclo)))),
    maiorNoCiclo: Math.max(0, ...d.empresas.map((e) => Number(e.no_ciclo))),
    tetoTotal: d.empresas.reduce((a, e) => a + Number(e.teto), 0),
    serie, porEmpresa, maiorEmpresa: Math.max(0, ...porEmpresa.map((e) => e.periodo)), servicos, origens,
  };
}

// ---------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------
// Valor que conta até o número (movimento curto, só quando muda)
function Valor({ v, grande }: { v: number; grande?: boolean }) {
  const [mostra, setMostra] = useState(v);
  const de = useRef(v);
  useEffect(() => {
    const ini = de.current;
    if (ini === v) return;
    const t0 = performance.now();
    let id = 0;
    const passo = (t: number) => {
      const f = Math.min(1, (t - t0) / 600);
      setMostra(ini + (v - ini) * (1 - Math.pow(1 - f, 3)));
      if (f < 1) id = requestAnimationFrame(passo);
      else de.current = v;
    };
    id = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(id);
  }, [v]);
  return <span className={grande ? "rg-v rg-v-grande rg-num" : "rg-v rg-num"}>{reais(mostra)}</span>;
}

function AoVivo({ dados, agora, novo }: { dados: Dados; agora: number; novo: boolean }) {
  const ultima = dados.ultimas[0]?.em;
  const seg = ultima ? Math.max(0, Math.round((agora - Date.parse(ultima)) / 1000)) : null;
  const ha = seg == null ? "sem chamadas" : seg < 60 ? `há ${seg} s` : seg < 3600 ? `há ${Math.floor(seg / 60)} min` : seg < 86400 ? `há ${Math.floor(seg / 3600)} h` : `há ${Math.floor(seg / 86400)} dias`;
  const ativo = dados.rodando > 0 || (seg != null && seg < 120);
  return (
    <span className={`rg-vivo${ativo ? " ativo" : ""}${novo ? " pisca" : ""}`} title="Atualiza sozinho a cada consulta ao SERPRO">
      <i aria-hidden="true" />Ao vivo · última chamada {ha}
    </span>
  );
}

function Legenda({ itens }: { itens: { nome: string; cor: string }[] }) {
  return <div className="rg-legenda">{itens.map((i) => <span key={i.nome}><i style={{ background: i.cor }} />{i.nome}</span>)}</div>;
}

function Acumulado({ serie, empresas }: { serie: Record<string, number | string>[]; empresas: Empresa[] }) {
  // Empilha da maior para a menor (a maior fica embaixo)
  const ordem = [...empresas].sort((a, b) => Number(serie.at(-1)?.[b.id] ?? 0) - Number(serie.at(-1)?.[a.id] ?? 0));
  const total = serie.length ? ordem.reduce((a, e) => a + Number(serie.at(-1)?.[e.id] ?? 0), 0) : 0;
  return (
    <div className="rg-grafico">
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart data={serie} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--rg-grade)" vertical={false} />
          <XAxis dataKey="dia" tickFormatter={(v: string) => dia(v)} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={36} />
          <YAxis tickFormatter={(v: number) => `R$ ${v}`} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} width={58} />
          <Tooltip
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const t = payload.reduce((a, p) => a + Number(p.value ?? 0), 0);
              return (
                <div className="rg-dica">
                  <b>{diaAno(String(label))}</b>
                  {[...payload].reverse().map((p) => (
                    <span key={String(p.dataKey)}><i style={{ background: corDe(String(p.dataKey)) }} />{empresas.find((e) => e.id === p.dataKey)?.nome}<em>{reais(Number(p.value))}</em></span>
                  ))}
                  <span className="rg-dica-t">Acumulado<em>{reais(t)}</em></span>
                </div>
              );
            }}
          />
          {ordem.map((e) => (
            <Area key={e.id} type="stepAfter" dataKey={e.id} stackId="1" stroke={corDe(e.id)} fill={corDe(e.id)} fillOpacity={0.78} strokeWidth={1} isAnimationActive animationDuration={700} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
      <span className="rg-grafico-total rg-num">{reais(total)}</span>
    </div>
  );
}

// Medidor do ciclo (da prévia B): arco do já gasto, arco claro até a previsão, marca do ciclo anterior
function Medidor({ gasto, previsao, anterior, teto }: { gasto: number; previsao: number; anterior: number; teto: number }) {
  const escala = Math.max(50, Math.ceil((Math.max(gasto, previsao, anterior) * 1.25) / 50) * 50);
  const cx = 150, cy = 150, r = 112;
  const ponto = (f: number) => {
    const a = Math.PI + Math.min(1, Math.max(0, f)) * Math.PI;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  const arco = (f: number) => {
    const [x0, y0] = ponto(0);
    const [x1, y1] = ponto(f);
    return `M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`;
  };
  const [ax, ay] = ponto(anterior / escala);
  const [ix, iy] = [cx + (r - 22) * Math.cos(Math.PI + Math.min(1, anterior / escala) * Math.PI), cy + (r - 22) * Math.sin(Math.PI + Math.min(1, anterior / escala) * Math.PI)];
  return (
    <div className="rg-medidor">
      <svg viewBox="0 0 300 178" role="img" aria-label={`Gasto no ciclo ${reais(gasto)} de ${reais(previsao)} previstos`}>
        <path d={arco(1)} className="rg-arco-fundo" />
        <path d={arco(previsao / escala)} className="rg-arco-prev" />
        <path d={arco(gasto / escala)} className="rg-arco-gasto" pathLength={1} />
        {anterior > 0 && <line x1={ix} y1={iy} x2={ax + (ax - cx) * 0.12} y2={ay + (ay - cy) * 0.12} className="rg-arco-marca" />}
        <text x={cx} y={cy - 38} className="rg-med-valor">{reais(gasto)}</text>
        <text x={cx} y={cy - 16} className="rg-med-sub">de {reais(previsao)} previstos</text>
        <text x={cx - r} y={cy + 22} className="rg-med-eixo">R$ 0</text>
        <text x={cx + r} y={cy + 22} className="rg-med-eixo">{reais(escala).replace(",00", "")}</text>
      </svg>
      <p className="rg-d rg-med-legenda"><i className="g" />gasto <i className="p" />previsão <i className="m" />ciclo anterior · teto dos contratos {reais(teto).replace(",00", "")}</p>
    </div>
  );
}

function Rosca({ fatias, total }: { fatias: { nome: string; cor: string; v: number }[]; total: number }) {
  const cx = 80, cy = 80, r = 60;
  let a = -Math.PI / 2;
  if (!total) return <p className="rg-d">Nada pago no período.</p>;
  return (
    <div className="rg-rosca">
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <circle cx={cx} cy={cy} r={r} className="rg-rosca-fundo" />
        {fatias.map((f) => {
          const ang = (f.v / total) * Math.PI * 2;
          const b = a + ang;
          const d = ang >= Math.PI * 2 - 0.001
            ? `M${cx},${cy - r} A${r},${r} 0 1 1 ${cx - 0.01},${cy - r}`
            : `M${cx + r * Math.cos(a)},${cy + r * Math.sin(a)} A${r},${r} 0 ${ang > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(b - 0.02)},${cy + r * Math.sin(b - 0.02)}`;
          a = b;
          return <path key={f.nome} d={d} stroke={f.cor} strokeWidth={20} fill="none" />;
        })}
        <text x={cx} y={cy - 2} className="rg-rosca-v">{reais(total).replace(",00", "")}</text>
        <text x={cx} y={cy + 15} className="rg-rosca-s">no período</text>
      </svg>
      <ul>
        {fatias.map((f) => (
          <li key={f.nome}><i style={{ background: f.cor }} /><span><b>{f.nome}</b><small>{reais(f.v)} · {Math.round((f.v / total) * 100)}%</small></span></li>
        ))}
      </ul>
    </div>
  );
}

function Carregando() {
  return (
    <div className="rg-carregando" aria-busy="true">
      <div className="rg-kpis">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="rg-card rg-esqueleto" />)}</div>
      <div className="rg-linha rg-2-1"><div className="rg-card rg-esqueleto alto" /><div className="rg-card rg-esqueleto alto" /></div>
    </div>
  );
}
