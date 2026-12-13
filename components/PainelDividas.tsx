"use client";

import { type ReactNode, useMemo, useState } from "react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Gaveta from "./Gaveta";

// Painel central de dívidas e impostos (Prévia A "Painel de comando", escolhida pelo dono em 13/12/2026, feita com a
// skill UI/UX Pro Max): uma faixa de números no topo (o total com a barra da situação e os números que a página manda em
// `kpis`), embaixo três cartões — por órgão (rosca), onde está a dívida (os maiores tributos) e `atencao` (o que pede
// atenção, montado em components/Receita.tsx) —, depois `pagos` (o pago à Receita mês a mês) ao lado da idade da dívida
// e, no fim, quem deve a quem (uma barra por empresa, dividida por órgão). Tudo abre o detalhe de cada lançamento.
// Junta o levantamento guardado em fiscal_dividas com o relatório de situação fiscal de hoje. Na aba de um CNPJ
// (umCnpj, 13/12/2026: "tem que seguir o mesmo estilo") é o mesmo painel, sem "quem deve a quem"; `meio` entra entre
// os três cartões e os gráficos (a situação em cada órgão e os próximos vencimentos). CSS em app/receita/fiscal.css (dv2-*).

export type Divida = {
  id: string; cnpj: string; orgao: string; categoria: string; detalhe: string; competencia: string | null; vencimento: string | null;
  principal: number | null; multa: number | null; juros: number | null; total: number | null;
  situacao: "vencido" | "a_vencer" | "parcela_atraso" | "parcelado"; sensivel: boolean; fonte: string; dataBase: string; aoVivo: boolean;
};
type Empresa = { cnpj: string; apelido: string; papel?: string };
type Filtro = { orgao?: string; cnpj?: string; categoria?: string; situacao?: string; ano?: string; sensivel?: boolean };
type Dica = { x: number; y: number; titulo: string; linhas: string[] } | null;

export const ORGAOS = ["Receita Federal", "PGFN", "Estado", "Prefeitura", "FGTS"] as const;
export const COR_ORGAO: Record<string, string> = { "Receita Federal": "var(--dv-1)", Prefeitura: "var(--dv-2)", FGTS: "var(--dv-3)", PGFN: "var(--dv-4)", Estado: "var(--dv-5)" };
export const SITUACOES: { id: Divida["situacao"]; nome: string; explica: string }[] = [
  { id: "vencido", nome: "Vencido", explica: "Débito em aberto, já vencido" },
  { id: "parcela_atraso", nome: "Parcelas em atraso", explica: "Parcelamento com parcelas vencidas: risco de rescisão" },
  { id: "a_vencer", nome: "A vencer", explica: "Guia do mês ainda dentro do prazo" },
  { id: "parcelado", nome: "Parcelado em dia", explica: "Saldo de parcelamentos sem atraso" },
];

const reais = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
export const compacto = (v: number) =>
  v >= 1e6 ? `R$ ${(v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`
    : v >= 1e3 ? `R$ ${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : reais(v);
const semRs = (v: number) => compacto(v).replace(/^R\$\s/, "");
const pct = (v: number, t: number) => (!t ? "0%" : v > 0 && v / t < 0.001 ? "< 0,1%" : `${((v / t) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const dia = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const comp = (c: string | null) => {
  if (!c) return "—";
  const m = c.match(/^(\d{4})-(\d{2})$/);
  if (m && m[2] === "13") return `13º/${m[1]}`;
  if (m) return `${MESES[Number(m[2]) - 1]}/${m[1]}`;
  const t = c.match(/^(\d{4})-T(\d)$/);
  if (t) return `${t[2]}º tri/${t[1]}`;
  return c;
};
const anoDe = (d: Divida) => (d.competencia?.match(/^\d{4}/)?.[0] ?? d.vencimento?.slice(0, 4) ?? "sem data");
const soma = (l: Divida[]) => l.reduce((s, d) => s + (d.total ?? 0), 0);
const casa = (d: Divida, f: Filtro) =>
  (!f.orgao || d.orgao === f.orgao) && (!f.cnpj || d.cnpj === f.cnpj) && (!f.categoria || d.categoria === f.categoria) &&
  (!f.situacao || d.situacao === f.situacao) && (!f.ano || anoDe(d) === f.ano) && (!f.sensivel || d.sensivel);

// Caixinha do tooltip dos gráficos (Recharts), no mesmo desenho da página
export function DicaGrafico({ active, payload, label, titulo }: { active?: boolean; payload?: { name?: string; value?: number; color?: string; payload?: Record<string, unknown> }[]; label?: string; titulo?: (label: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="dv2-dica">
      {label != null && <b>{titulo ? titulo(String(label)) : label}</b>}
      {payload.filter((p) => p.value).map((p, i) => (
        <span key={i}><i style={{ background: p.color }} />{p.name}<em>{reais(Number(p.value))}</em></span>
      ))}
    </div>
  );
}

// rotulo: "Total devido pelo grupo" (aba Grupo) ou "Total devido por este CNPJ" (aba de uma empresa, umCnpj).
// irPara: clicar no nome da empresa em "Quem deve a quem" leva à aba daquele CNPJ.
// kpis, atencao e pagos: cartões que a página monta com o que só ela sabe (Receita, certidões, pagamentos).
export default function PainelDividas({ dividas, empresas, rotulo = "Total devido pelo grupo", umCnpj = false, irPara, kpis, atencao, pagos, meio }: {
  dividas: Divida[]; empresas: Empresa[]; rotulo?: string; umCnpj?: boolean; irPara?: (cnpj: string) => void;
  kpis?: ReactNode; atencao?: ReactNode; pagos?: ReactNode; meio?: ReactNode;
}) {
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const [dica, setDica] = useState<Dica>(null);
  const [orgaoLuz, setOrgaoLuz] = useState<string | null>(null);
  const nome = (cnpj: string) => empresas.find((e) => e.cnpj === cnpj)?.apelido ?? cnpj;
  const papel = (cnpj: string) => empresas.find((e) => e.cnpj === cnpj)?.papel ?? "";
  const abrir = (f: Filtro) => { setDica(null); setFiltro(f); };
  const mostrar = (ev: React.MouseEvent, titulo: string, linhas: string[]) => {
    const caixa = (ev.currentTarget as HTMLElement).closest(".dv")!.getBoundingClientRect();
    setDica({ x: ev.clientX - caixa.left, y: ev.clientY - caixa.top, titulo, linhas });
  };

  const total = soma(dividas);
  const porSituacao = SITUACOES.map((s) => ({ ...s, v: soma(dividas.filter((d) => d.situacao === s.id)) }));
  const emAtraso = porSituacao.filter((s) => s.id === "vencido" || s.id === "parcela_atraso").reduce((x, s) => x + s.v, 0);
  const sensiveis = dividas.filter((d) => d.sensivel);
  const semValor = dividas.filter((d) => d.total == null);
  const vivos = [...new Set(dividas.filter((d) => d.aoVivo).map((d) => nome(d.cnpj)))];
  // Data da leitura de cada órgão que vem do levantamento (lido à mão nos portais)
  const levantamento: { orgao: string; base: string }[] = [];
  for (const o of ORGAOS) {
    const ds = dividas.filter((d) => !d.aoVivo && d.orgao === o).map((d) => d.dataBase).sort();
    if (ds.length) levantamento.push({ orgao: o, base: ds[ds.length - 1] });
  }

  // Onde está a dívida: tributo por tributo (cor do órgão), do maior para o menor; os menores ficam recolhidos
  const ranking = useMemo(() => {
    const m = new Map<string, { orgao: string; categoria: string; v: number; n: number }>();
    for (const d of dividas) {
      if (!d.total) continue;
      const k = d.orgao + "|" + d.categoria;
      const x = m.get(k) ?? { orgao: d.orgao, categoria: d.categoria, v: 0, n: 0 };
      x.v += d.total; x.n++;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.v - a.v);
  }, [dividas]);
  const [verTodos, setVerTodos] = useState(false);
  const VISIVEIS = 7;
  const principais = verTodos ? ranking : ranking.slice(0, VISIVEIS);
  const outros = ranking.slice(VISIVEIS);
  const maxRanking = Math.max(1, ...ranking.map((x) => x.v));

  const cnpjs = [...new Set(dividas.map((d) => d.cnpj))].sort((a, b) => soma(dividas.filter((d) => d.cnpj === b)) - soma(dividas.filter((d) => d.cnpj === a)));
  const maxEmpresa = Math.max(1, ...cnpjs.map((c) => soma(dividas.filter((d) => d.cnpj === c))));
  const porOrgao = ORGAOS.map((o) => ({ o, v: soma(dividas.filter((d) => d.orgao === o)), n: dividas.filter((d) => d.orgao === o).length }))
    .sort((a, b) => b.v - a.v || b.n - a.n);

  const anos = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of dividas) if (d.total) m.set(anoDe(d), (m.get(anoDe(d)) ?? 0) + d.total);
    return [...m.entries()].filter(([a]) => /^\d{4}$/.test(a)).sort((a, b) => a[0].localeCompare(b[0])).map(([ano, v]) => ({ ano, v }));
  }, [dividas]);
  const anoRecente = anos.length ? Number(anos[anos.length - 1].ano) - 1 : 0;

  const sensPorTipo = ["INSS descontado dos funcionários", "IRRF retido", "CSRF retida", "FGTS"].map((c) => ({ c, v: soma(sensiveis.filter((d) => d.categoria === c)) })).filter((x) => x.v);

  // ---------- cartões ----------
  const heroi = (
    <div className="dv2-card dv2-heroi">
      <p className="dv2-rotulo">{rotulo}</p>
      <button className="dv2-heroi-valor" onClick={() => abrir({})} aria-label={`Total devido: ${reais(total)}. Ver todos os lançamentos`}>
        <small>R$</small>{total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </button>
      <div className="dv2-situacao" role="img" aria-label="Divisão por situação">
        {porSituacao.filter((s) => s.v > 0).map((s) => (
          <button key={s.id} className={`s-${s.id}`} style={{ flexGrow: s.v }} onClick={() => abrir({ situacao: s.id })}
            onMouseMove={(ev) => mostrar(ev, s.nome, [reais(s.v), `${pct(s.v, total)} do total`, s.explica])} onMouseLeave={() => setDica(null)} aria-label={`${s.nome}: ${reais(s.v)}`} />
        ))}
      </div>
      <p className="dv2-pe">{total ? <><b className="dv2-ruim">{compacto(emAtraso)}</b> já em atraso · {pct(emAtraso, total)} do total</> : "nada devido nos órgãos lidos"}</p>
      <div className="dv2-situacoes">
        {porSituacao.map((s) => (
          <button key={s.id} onClick={() => abrir({ situacao: s.id })} disabled={!s.v} title={s.explica}>
            <i className={`s-${s.id}`} aria-hidden="true" />{s.nome}<b>{s.v ? semRs(s.v) : "—"}</b>
          </button>
        ))}
      </div>
    </div>
  );

  const terceiros = sensiveis.length > 0 && (
    <button className="dv2-card dv2-kpi" onClick={() => abrir({ sensivel: true })} title="Descontado dos funcionários ou retido de terceiros e não repassado ao governo">
      <span className="dv2-kpi-rotulo">Dinheiro de terceiros</span>
      <span className="dv2-kpi-valor"><small>R$</small>{semRs(soma(sensiveis))}</span>
      <span className="dv2-kpi-pe">{sensPorTipo.map((x) => x.c.replace(" descontado dos funcionários", "").replace(" retido", "").replace(" retida", "")).join(", ")} retidos e não repassados · vem antes de tudo</span>
    </button>
  );

  const cartaoOrgaos = (
    <div className="dv2-card">
      <div className="dv2-card-topo"><h3>Por órgão</h3><span>clique para ver os lançamentos</span></div>
      {total === 0 && dividas.length === 0 ? <p className="dv2-vazio">✓ Nenhuma dívida registrada{umCnpj ? " neste CNPJ" : ""}.</p> : <div className="dv2-orgaos">
        <div className="dv2-rosca">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={porOrgao.filter((x) => x.v > 0)} dataKey="v" nameKey="o" innerRadius="70%" outerRadius="100%" paddingAngle={1.5} stroke="none"
                startAngle={90} endAngle={-270} onClick={(d) => abrir({ orgao: (d as unknown as { o: string }).o })}
                onMouseEnter={(d) => setOrgaoLuz((d as unknown as { o: string }).o)} onMouseLeave={() => setOrgaoLuz(null)}>
                {porOrgao.filter((x) => x.v > 0).map((x) => (
                  <Cell key={x.o} fill={COR_ORGAO[x.o]} opacity={orgaoLuz && orgaoLuz !== x.o ? 0.35 : 1} style={{ cursor: "pointer", transition: "opacity .2s" }} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="dv2-rosca-meio" aria-hidden="true">
            {(() => { const x = orgaoLuz ? porOrgao.find((y) => y.o === orgaoLuz) : null; return x
              ? <><b>{compacto(x.v)}</b><span>{x.o} · {pct(x.v, total)}</span></>
              : <><b>{compacto(total)}</b><span>{porOrgao.filter((y) => y.n).length} órgãos</span></>; })()}
          </div>
        </div>
        <ul className="dv2-legenda">
          {porOrgao.filter((x) => x.n).map((x) => (
            <li key={x.o} className={orgaoLuz === x.o ? "luz" : ""}>
              <button onClick={() => abrir({ orgao: x.o })} onMouseEnter={() => setOrgaoLuz(x.o)} onMouseLeave={() => setOrgaoLuz(null)}>
                <span className="dv2-legenda-nome"><i style={{ background: COR_ORGAO[x.o] }} aria-hidden="true" />{x.o}</span>
                <b>{x.v ? semRs(x.v) : "negociado"}</b>
                <em>{x.v ? pct(x.v, total) : ""}</em>
              </button>
            </li>
          ))}
        </ul>
      </div>}
    </div>
  );

  const cartaoRanking = (
    <div className="dv2-card">
      <div className="dv2-card-topo"><h3>Onde está a dívida</h3><span>os maiores tributos</span></div>
      {ranking.length === 0 && <p className="dv2-vazio">{dividas.length ? "Os lançamentos não têm valor no relatório (negociados ou sem valor informado)." : "✓ Nada a pagar."}</p>}
      <ol className="dv2-ranking">
        {principais.map((x) => (
          <li key={x.orgao + x.categoria}>
            <button onClick={() => abrir({ orgao: x.orgao, categoria: x.categoria })} title={`${x.categoria} · ${x.orgao} · ${x.n} lançamento${x.n > 1 ? "s" : ""}`}>
              <span className="dv2-rk-nome">{x.categoria}{x.categoria !== x.orgao && <small>{x.orgao}</small>}</span>
              <b>{semRs(x.v)}</b>
              <span className="dv2-trilho"><i style={{ width: `${Math.max(1.5, (x.v / maxRanking) * 100)}%`, background: COR_ORGAO[x.orgao] }} /></span>
            </button>
          </li>
        ))}
      </ol>
      {outros.length > 0 && (
        <button className="dv2-mais" onClick={() => setVerTodos(!verTodos)}>
          {verTodos ? "Mostrar só os maiores" : `+ ${outros.length} tributos menores · ${compacto(outros.reduce((s, x) => s + x.v, 0))}`}
        </button>
      )}
    </div>
  );

  const cartaoIdade = (
    <div className="dv2-card">
      <div className="dv2-card-topo"><h3>Idade da dívida</h3><span>por ano da competência · quanto mais antiga, mais multa e juros</span></div>
      {anos.length === 0 ? <p className="dv2-vazio">✓ Nenhuma dívida com valor.</p> : <div className="dv2-grafico">
        <ResponsiveContainer width="100%" height={230}>
          <BarChart data={anos} margin={{ top: 22, right: 4, left: 0, bottom: 0 }}>
            <XAxis dataKey="ano" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11.5 }} />
            <YAxis hide />
            <Tooltip cursor={{ fill: "var(--hover-bg)" }} content={<DicaGrafico titulo={(a) => `Competência ${a}`} />} />
            <Bar dataKey="v" name="Devido" radius={[5, 5, 0, 0]} maxBarSize={46} onClick={(d) => abrir({ ano: (d as unknown as { ano: string }).ano })}
              label={(p: { x?: number | string; y?: number | string; width?: number | string; value?: unknown }) => Number(p.value) >= 1000
                ? <text x={Number(p.x) + Number(p.width) / 2} y={Number(p.y) - 7} textAnchor="middle" fill="var(--text)" fontSize={11.5} fontWeight={600}>{semRs(Number(p.value))}</text>
                : <g />}>
              {anos.map((a) => <Cell key={a.ano} fill={Number(a.ano) >= anoRecente ? "var(--dv-1)" : "var(--dv2-cinza)"} style={{ cursor: "pointer" }} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>}
      {semValor.length > 0 && <p className="dv2-nota">{semValor.length === 1 ? "1 lançamento não tem" : `${semValor.length} lançamentos não têm`} valor no relatório (dívida ativa negociada na PGFN, parcelas do Simples sem valor) e aparece{semValor.length === 1 ? "" : "m"} só no detalhe.</p>}
    </div>
  );

  const cartaoQuem = !umCnpj && cnpjs.length > 0 && (
    <div className="dv2-card">
      <div className="dv2-card-topo"><h3>Quem deve a quem</h3><span>cada empresa dividida por órgão · clique no nome para abrir a aba do CNPJ</span></div>
      <ul className="dv2-quem">
        {cnpjs.map((c) => {
          const da = dividas.filter((d) => d.cnpj === c);
          const t = soma(da);
          return (
            <li key={c}>
              <button className="dv2-quem-nome" onClick={() => (irPara ? irPara(c) : abrir({ cnpj: c }))}>
                <b>{nome(c)}</b>{papel(c) && <small>{papel(c)}</small>}
              </button>
              <span className="dv2-quem-barra" style={{ width: `${Math.max(3, (t / maxEmpresa) * 100)}%` }}>
                {ORGAOS.map((o) => {
                  const l = da.filter((d) => d.orgao === o);
                  const v = soma(l);
                  return v ? (
                    <button key={o} style={{ flexGrow: v, background: COR_ORGAO[o] }} onClick={() => abrir({ cnpj: c, orgao: o })}
                      onMouseMove={(ev) => mostrar(ev, `${nome(c)} · ${o}`, [reais(v), `${l.length} lançamento${l.length > 1 ? "s" : ""}`])} onMouseLeave={() => setDica(null)}
                      aria-label={`${nome(c)}, ${o}: ${reais(v)}`} />
                  ) : null;
                })}
              </span>
              <button className="dv2-quem-total" onClick={() => abrir({ cnpj: c })}>{t ? compacto(t) : "negociado"}</button>
            </li>
          );
        })}
      </ul>
      <p className="dv2-legenda-linha">{ORGAOS.filter((o) => dividas.some((d) => d.orgao === o)).map((o) => <span key={o}><i style={{ background: COR_ORGAO[o] }} />{o}</span>)}</p>
    </div>
  );

  return (
    <section className={`dv dv2${umCnpj ? " um" : ""}`} aria-label="Dívidas e impostos" onMouseLeave={() => setDica(null)}>
      <div className="dv2-kpis">{heroi}{terceiros}{kpis}</div>

      <div className="dv2-tres">{cartaoOrgaos}{cartaoRanking}{atencao}</div>
      {meio}
      <div className={pagos ? "dv2-duas larga" : "dv2-duas"}>{pagos}{cartaoIdade}</div>
      {cartaoQuem}

      <p className="dv2-origem">
        {vivos.length > 0 && <>Receita lida hoje para {vivos.join(" e ")}. </>}
        {levantamento.length > 0 && <>Lidos à mão nos portais: {levantamento.map((l) => `${l.orgao === "Estado" ? "Estado (SEFAZ-RN)" : l.orgao} em ${dia(l.base)}`).join(" · ")}.</>}
      </p>

      {dica && (
        <div className="dv2-dica flutua" style={{ left: dica.x, top: dica.y }} role="tooltip">
          <b>{dica.titulo}</b>
          {dica.linhas.map((l, i) => <span key={i}>{l}</span>)}
        </div>
      )}

      {filtro && (
        <Detalhe filtro={filtro} itens={dividas.filter((d) => casa(d, filtro))} nome={nome} fechar={() => setFiltro(null)} limpar={(k) => setFiltro({ ...filtro, [k]: undefined })} />
      )}
    </section>
  );
}

// ---------------------------------------------------------------------
// Detalhe: a lista de lançamentos de um recorte, agrupada por empresa e órgão
// ---------------------------------------------------------------------
function Detalhe({ filtro, itens, nome, fechar, limpar }: { filtro: Filtro; itens: Divida[]; nome: (c: string) => string; fechar: () => void; limpar: (k: keyof Filtro) => void }) {
  const [ordem, setOrdem] = useState<"valor" | "data">("valor");
  const chips: [keyof Filtro, string][] = [];
  if (filtro.cnpj) chips.push(["cnpj", nome(filtro.cnpj)]);
  if (filtro.orgao) chips.push(["orgao", filtro.orgao]);
  if (filtro.categoria) chips.push(["categoria", filtro.categoria]);
  if (filtro.situacao) chips.push(["situacao", SITUACOES.find((s) => s.id === filtro.situacao)?.nome ?? filtro.situacao]);
  if (filtro.ano) chips.push(["ano", `ano ${filtro.ano}`]);
  if (filtro.sensivel) chips.push(["sensivel", "dinheiro de terceiros"]);
  const grupos = new Map<string, Divida[]>();
  for (const d of itens) {
    const k = `${nome(d.cnpj)} · ${d.orgao}`;
    grupos.set(k, [...(grupos.get(k) ?? []), d]);
  }
  const ordenar = (l: Divida[]) => [...l].sort((a, b) => ordem === "valor" ? (b.total ?? 0) - (a.total ?? 0) : (b.competencia ?? b.vencimento ?? "").localeCompare(a.competencia ?? a.vencimento ?? ""));
  const totalGeral = soma(itens);

  function baixar() {
    const linhas = [["Empresa", "Órgão", "Tributo", "Detalhe", "Competência", "Vencimento", "Principal", "Multa", "Juros", "Total", "Situação", "Fonte"]];
    for (const d of itens) linhas.push([nome(d.cnpj), d.orgao, d.categoria, d.detalhe, comp(d.competencia), dia(d.vencimento),
      ...[d.principal, d.multa, d.juros, d.total].map((v) => (v == null ? "" : v.toFixed(2).replace(".", ","))),
      SITUACOES.find((s) => s.id === d.situacao)?.nome ?? d.situacao, d.fonte]);
    const csv = "﻿" + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "dividas-do-grupo.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return (
    <Gaveta titulo={chips.length ? chips.map(([, t]) => t).join(" · ") : "Todas as dívidas do grupo"} sub={`${itens.length} ${itens.length === 1 ? "lançamento" : "lançamentos"}, ${reais(totalGeral)}`} fechar={fechar}>
      <div className="dv-detalhe-barra">
        <div className="dv-chips">
          {chips.map(([k, t]) => <button key={k} className="dv-chip" onClick={() => limpar(k)} title="Tirar este filtro">{t} ×</button>)}
        </div>
        <div className="dv-chips">
          <button className={ordem === "valor" ? "dv-chip on" : "dv-chip"} onClick={() => setOrdem("valor")}>maior valor</button>
          <button className={ordem === "data" ? "dv-chip on" : "dv-chip"} onClick={() => setOrdem("data")}>mais recente</button>
          <button className="dv-chip" onClick={baixar}>Baixar planilha</button>
        </div>
      </div>
      {[...grupos.entries()].sort((a, b) => soma(b[1]) - soma(a[1])).map(([g, l]) => (
        <section key={g} className="dv-grupo">
          <div className="dv-grupo-topo"><strong>{g}</strong><span>{reais(soma(l))}</span></div>
          <table className="dv-tabela">
            <thead><tr><th>Tributo</th><th>Competência</th><th>Situação</th><th>Valor</th></tr></thead>
            <tbody>
              {ordenar(l).map((d) => (
                <tr key={d.id}>
                  <td><b>{d.categoria}</b>{d.sensivel && <span className="dv-marca-sensivel" title="Dinheiro de terceiros">retido</span>}<div className="muted small">{d.detalhe}</div></td>
                  <td>{comp(d.competencia)}{d.vencimento && <div className="muted small">venc. {dia(d.vencimento)}</div>}</td>
                  <td><span className={`dv-status s-${d.situacao}`}>{SITUACOES.find((s) => s.id === d.situacao)?.nome}</span><div className="muted small">{d.aoVivo ? "Receita, ao vivo" : `levantamento ${dia(d.dataBase)}`}</div></td>
                  <td className="dv-valor">{reais(d.total)}{d.multa || d.juros ? <div className="muted small">{reais(d.principal)} + {reais((d.multa ?? 0) + (d.juros ?? 0))} de encargos</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {itens.length === 0 && <p className="muted">Nada neste recorte.</p>}
    </Gaveta>
  );
}
