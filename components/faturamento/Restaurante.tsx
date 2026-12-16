"use client";

import { useMemo } from "react";
import {
  type Dia, type Ponto, MESES, SEMANA, agruparGarcons, agruparProdutos, comMovimento, dataBr, diaSemana, diasNoMes, horaBr,
  inteiro, maiuscula, nomeMes, pct, plural, reais, somar, titulo,
} from "@/lib/totvs-painel";
import Calendario from "./Calendario";
import { Barras, Faixa, ListaBarra, Var, milCurto, reaisInt } from "./ui";

// Tela do restaurante na página de faturamento (mistura das prévias A e B, 13/12/2026):
// em cima o dia escolhido (setas para trocar), com o faturamento de cada dia do mês (clicar na barra escolhe o dia); embaixo o mês,
// com os números, o calendário (clicar escolhe o dia) e o dia da semana que mais vende.

const SEM_CURTO = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const nomeDia = (d: string) => `${SEMANA[diaSemana(d)]}, ${+d.slice(8, 10)} de ${MESES[+d.slice(5, 7) - 1]}`;
const menosDias = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
const SITUACAO: Record<string, string> = { revisar: "para revisar", sem_movimento: "sem movimento" };

export type ResumoMes = {
  total: number; projecao: number | null; limiteDia: number;
  varMes: number | null; totalMesAnt: number;
  varAno: number | null; totalAno: number;
};

export default function Restaurante({ mes, hoje, dias, serie, escolhido, onEscolher, resumo, encerrada }: {
  mes: string;
  hoje: string;
  dias: Dia[];               // todos os dias carregados desta unidade (mês escolhido e o anterior)
  serie: Ponto[] | null;     // totais de 24 meses (média do dia da semana)
  escolhido: string | null;
  onEscolher: (dia: string) => void;
  resumo: ResumoMes;
  encerrada?: string | null;
}) {
  const doMes = useMemo(() => dias.filter((d) => d.dia.startsWith(mes)).sort((a, b) => a.dia.localeCompare(b.dia)), [dias, mes]);
  const d = doMes.find((x) => x.dia === escolhido);
  const i = d ? doMes.indexOf(d) : -1;
  const anterior = i > 0 ? doMes[i - 1].dia : null;
  const proximo = i >= 0 && i < doMes.length - 1 ? doMes[i + 1].dia : null;

  // Comparações do dia: mesmo dia da semana anterior e a média das últimas 8 semanas
  const totalDe = (dia: string) => {
    const a = dias.find((x) => x.dia === dia);
    if (a) return comMovimento(a) ? Number(a.total) : null;
    const p = serie?.find((x) => x.dia === dia);
    return p && comMovimento(p) ? Number(p.total) : null;
  };
  const semanaAntes = escolhido ? totalDe(menosDias(escolhido, 7)) : null;
  const mesmos = escolhido ? Array.from({ length: 8 }, (_, k) => totalDe(menosDias(escolhido, 7 * (k + 1)))).filter((v): v is number => v != null) : [];
  const mediaSemana = mesmos.length >= 3 ? mesmos.reduce((a, v) => a + v, 0) / mesmos.length : null;

  const s = d ? somar([d]) : null;
  const ehHoje = escolhido === hoje;
  const produtosDia = d ? agruparProdutos([d]).slice(0, 7) : [];
  const garconsDia = d ? agruparGarcons([d]).slice(0, 7) : [];
  const pagamentos = d ? [...(d.pagamentos ?? [])].sort((a, b) => Number(b.valor) - Number(a.valor)) : [];
  const pagos = pagamentos.slice(0, 6);
  const outrosPag = pagamentos.slice(6).reduce((a, p) => a + Number(p.valor), 0);
  const canc = d ? (d.cancelados ?? []).filter((c) => c.tipo === "item").length : 0;
  const prodDia = s ? s.comida + s.bebida + s.outros : 0;

  // Mês
  const sm = somar(doMes);
  const ativos = doMes.filter(comMovimento);
  const nDias = ativos.length;
  const maxDia = Math.max(...ativos.map((x) => Number(x.total)), 1);
  const melhor = ativos.reduce<Dia | undefined>((m, x) => (!m || Number(x.total) > Number(m.total) ? x : m), undefined);
  // A média do gráfico usa só os dias fechados: o de hoje ainda está em andamento
  const fechados = ativos.filter((x) => x.dia !== hoje);
  const mediaDia = fechados.length ? fechados.reduce((a, x) => a + Number(x.total), 0) / fechados.length : 0;
  const barrasMes = Array.from({ length: diasNoMes(mes) }, (_, k) => {
    const dia = `${mes}-${String(k + 1).padStart(2, "0")}`;
    const a = doMes.find((x) => x.dia === dia);
    const valor = a && comMovimento(a) ? Number(a.total) : 0;
    return {
      chave: `d${dia}`, rotulo: String(k + 1), valor, forte: [5, 6, 0].includes(diaSemana(dia)),
      titulo: `${nomeDia(dia)}: ${valor ? reais(valor) : dia > hoje ? "ainda não chegou" : "sem vendas"}${dia === hoje ? " (em andamento)" : ""}`,
    };
  });
  const prodMes = sm.comida + sm.bebida + sm.outros;

  // Dia da semana: média dos últimos 56 dias com venda (série de 24 meses), até o fim do mês escolhido
  const porSemana = useMemo(() => {
    const fonte = (serie ?? []).filter(comMovimento);
    const ult = fonte.length ? fonte[fonte.length - 1].dia : null;
    if (!ult) return null;
    const ini = menosDias(ult, 55);
    const soma = Array(7).fill(0), qtd = Array(7).fill(0);
    for (const p of fonte) if (p.dia >= ini) { const w = diaSemana(p.dia); soma[w] += Number(p.total); qtd[w]++; }
    const ordem = [1, 2, 3, 4, 5, 6, 0];
    const lista = ordem.map((w) => ({ w, media: qtd[w] ? soma[w] / qtd[w] : 0 }));
    const total = soma.reduce((a, v) => a + v, 0);
    const fds = soma[5] + soma[6] + soma[0];
    return { lista, fds: total ? fds / total : 0 };
  }, [serie]);

  const subir = () => requestAnimationFrame(() => document.getElementById("fa-dia")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));

  return (
    <>
      {/* O dia */}
      <section className="fa-hero" id="fa-dia" aria-label="Faturamento do dia">
        <div className="fa-hero-esq">
          <div className="fa-dianav">
            <button type="button" className="fa-seta" onClick={() => anterior && onEscolher(anterior)} disabled={!anterior} aria-label="Dia anterior">‹</button>
            <div>
              <b>{escolhido ? nomeDia(escolhido) : "—"}</b>
              <span>
                {ehHoje ? <span className="fa-vivo"><i aria-hidden="true" />hoje ao vivo{d?.atualizado_em ? ` · ${horaBr(d.atualizado_em)}` : ""}</span>
                  : d && SITUACAO[d.status] ? SITUACAO[d.status] : d ? "dia fechado" : "sem dados"}
              </span>
            </div>
            <button type="button" className="fa-seta" onClick={() => proximo && onEscolher(proximo)} disabled={!proximo} aria-label="Próximo dia">›</button>
          </div>

          <div>
            <span className="fa-rot">Faturamento do dia</span>
            <div className="fa-grande">{s ? reais(s.total) : "—"}</div>
            <p className="fa-comp">
              {semanaAntes != null && s ? <><Var v={s.total / semanaAntes - 1} /> contra {SEM_CURTO[diaSemana(escolhido!)]} {dataBr(menosDias(escolhido!, 7))} ({reaisInt(semanaAntes)})</> : null}
              {mediaSemana != null && s ? <>{semanaAntes != null ? " · " : ""}<Var v={s.total / mediaSemana - 1} /> contra a média de {SEMANA[diaSemana(escolhido!)].toLowerCase()}</> : null}
              {ehHoje && <> · o dia ainda está em andamento</>}
            </p>
          </div>

          <div className="fa-mini">
            <div><span className="fa-rot">Pessoas</span><b>{s ? inteiro(s.pessoas) : "—"}</b></div>
            <div><span className="fa-rot">Por pessoa</span><b>{s && s.pessoas ? reaisInt(s.total / s.pessoas) : "—"}</b></div>
            <div><span className="fa-rot">Contas</span><b>{s ? inteiro(s.vendas) : "—"}</b></div>
          </div>
          {s && (
            <p className="fa-nota">
              Taxa de serviço {reaisInt(s.servico)}
              {s.descontos > 0 && ` · descontos ${reaisInt(s.descontos)}`}
              {s.cortesias > 0 && ` · cortesias ${reaisInt(s.cortesias)}`}
              {canc > 0 && ` · ${plural(canc, "item cancelado", "itens cancelados")}`}
            </p>
          )}
        </div>

        <div className="fa-hero-dir">
          <div className="fa-topo">
            <h3>Faturamento por dia · {nomeMes(mes)}</h3>
            {nDias > 0 && <span className="fa-nota">total <b>{reaisInt(resumo.total)}</b>{melhor && <> · melhor dia <b>{dataBr(melhor.dia)}</b>, {reaisInt(Number(melhor.total))}</>}</span>}
          </div>
          {nDias > 0 ? (
            <Barras altura={250} largura={900} rotuloMin={0.01} destaque={escolhido ? `d${escolhido}` : null}
              formato={(v) => (v >= 10000 ? `${Math.round(v / 1000)}k` : milCurto(v))}
              linha={mediaDia ? { valor: mediaDia, rotulo: `média ${reaisInt(mediaDia)}` } : null}
              onClique={(k) => { const x = k.slice(1); if (doMes.some((y) => y.dia === x)) onEscolher(x); }}
              dados={barrasMes} />
          ) : <p className="fa-vazio">Sem vendas neste mês.</p>}
          {s && prodDia > 0 && (
            <div className="fa-mix">
              <span className="fa-mix-barra" aria-hidden="true">
                <i className="c-comida" style={{ flexGrow: s.comida }} /><i className="c-bebida" style={{ flexGrow: s.bebida }} />{s.outros > 0 && <i className="c-outros" style={{ flexGrow: s.outros }} />}
              </span>
              <span>No dia {dataBr(escolhido!)}:</span>
              <span><i className="c-comida" />comida <b>{pct(s.comida / prodDia)}</b> {reaisInt(s.comida)}</span>
              <span><i className="c-bebida" />bebida <b>{pct(s.bebida / prodDia)}</b> {reaisInt(s.bebida)}</span>
              {s.outros > 0 && <span><i className="c-outros" />outros <b>{pct(s.outros / prodDia)}</b></span>}
            </div>
          )}
        </div>
      </section>

      <div className="fa-tres">
        <section className="fa-card">
          <div className="fa-topo"><h3>Mais vendidos</h3><span className="fa-nota">do dia</span></div>
          <ListaBarra itens={produtosDia.map((p) => ({ nome: titulo(p.nome), valor: p.valor, nota: `${inteiro(p.quantidade)} un` }))} />
        </section>
        <section className="fa-card">
          <div className="fa-topo"><h3>Garçons</h3><span className="fa-nota">vendas · atendimentos</span></div>
          <ListaBarra itens={garconsDia.map((g) => ({ nome: titulo(g.nome), valor: g.valor, nota: `${inteiro(g.vendas)} atend.` }))} />
        </section>
        <section className="fa-card">
          <div className="fa-topo"><h3>Como pagaram</h3><span className="fa-nota">{s ? reaisInt(pagamentos.reduce((a, p) => a + Number(p.valor), 0)) : ""}</span></div>
          <ListaBarra itens={[...pagos.map((p) => ({ nome: titulo(p.forma), valor: Number(p.valor), nota: `${inteiro(p.vezes)}×` })), ...(outrosPag > 0 ? [{ nome: "Outras formas", valor: outrosPag }] : [])]} />
        </section>
      </div>

      {/* O mês */}
      <div className="fa-secao">
        <h2>{maiuscula(nomeMes(mes))}</h2>
        <span className="fa-nota">{nDias ? `${plural(nDias, "dia", "dias")} com venda${resumo.limiteDia ? ` · até o dia ${resumo.limiteDia}` : ""}` : "sem vendas no mês"}</span>
      </div>
      <Faixa itens={[
        { rotulo: "Faturamento no mês", valor: reaisInt(resumo.total), nota: nDias ? `média ${reaisInt(resumo.total / nDias)} por dia` : undefined },
        resumo.projecao && !encerrada
          ? { rotulo: "Projeção do mês", valor: reaisInt(resumo.projecao), nota: "pelo ritmo dos dias fechados" }
          : { rotulo: "Melhor dia", valor: melhor ? reaisInt(Number(melhor.total)) : "—", nota: melhor ? `${SEM_CURTO[diaSemana(melhor.dia)]} ${dataBr(melhor.dia)}` : undefined },
        { rotulo: `Contra ${MESES[(+mes.slice(5, 7) + 10) % 12]}`, valor: <Var v={resumo.varMes} />, nota: resumo.varMes != null ? `${reaisInt(resumo.totalMesAnt)} até o dia ${resumo.limiteDia}` : "mês anterior incompleto" },
        { rotulo: `Contra ${MESES[+mes.slice(5, 7) - 1].slice(0, 3)}/${String(+mes.slice(2, 4) - 1).padStart(2, "0")}`, valor: <Var v={resumo.varAno} />, nota: resumo.varAno != null ? `${reaisInt(resumo.totalAno)} até o dia ${resumo.limiteDia}` : "sem vendas para comparar" },
        { rotulo: "Pessoas", valor: inteiro(sm.pessoas), nota: sm.pessoas ? `${reaisInt(sm.total / sm.pessoas)} por pessoa · ${inteiro(sm.vendas)} contas` : undefined },
      ]} />

      <div className="fa-duas">
        <section className="fa-card">
          <div className="fa-topo">
            <h3>Dia a dia</h3>
            <span className="fa-escala" aria-hidden="true">menos <i className="n1" /><i className="n2" /><i className="n3" /><i className="n4" /><i className="n5" /> mais</span>
          </div>
          <Calendario mes={mes} hoje={hoje} escolhido={escolhido} onEscolher={(x) => { onEscolher(x); subir(); }}
            dia={(x) => {
              const a = doMes.find((y) => y.dia === x);
              if (!a) return null;
              const v = Number(a.total);
              return {
                intensidade: comMovimento(a) ? v / maxDia : 0,
                topo: comMovimento(a) ? <><i className="fa-rs">R$ </i>{milCurto(v)}</> : "—",
                base: comMovimento(a) ? `${inteiro(a.pessoas)} pessoas` : x === hoje ? "aberto" : "fechado",
                titulo: `${nomeDia(x)}: ${reais(v)}${a.status === "revisar" ? " (para revisar)" : ""}`,
              };
            }} />
        </section>

        <div className="fa-coluna">
          {porSemana && (
            <section className="fa-card">
              <div className="fa-topo"><h3>Qual dia da semana vende mais</h3><span className="fa-nota">média das últimas 8 semanas</span></div>
              <Barras altura={190} largura={480} rotuloMin={0} formato={milCurto}
                destaque={escolhido ? `w${diaSemana(escolhido)}` : null}
                dados={porSemana.lista.map((x) => ({ chave: `w${x.w}`, rotulo: SEM_CURTO[x.w], valor: x.media, forte: [5, 6, 0].includes(x.w) }))} />
              <p className="fa-nota">Sexta, sábado e domingo fazem {pct(porSemana.fds)} do faturamento.</p>
            </section>
          )}
          {prodMes > 0 && (
            <section className="fa-card">
              <div className="fa-topo"><h3>Comida e bebida no mês</h3><span className="fa-nota">taxa de serviço {reaisInt(sm.servico)}</span></div>
              <div className="fa-mix fa-mix-grande">
                <span className="fa-mix-barra" aria-hidden="true">
                  <i className="c-comida" style={{ flexGrow: sm.comida }} /><i className="c-bebida" style={{ flexGrow: sm.bebida }} />{sm.outros > 0 && <i className="c-outros" style={{ flexGrow: sm.outros }} />}
                </span>
                <span><i className="c-comida" />comida <b>{pct(sm.comida / prodMes)}</b> {reaisInt(sm.comida)}</span>
                <span><i className="c-bebida" />bebida <b>{pct(sm.bebida / prodMes)}</b> {reaisInt(sm.bebida)}</span>
                {sm.outros > 0 && <span><i className="c-outros" />outros <b>{pct(sm.outros / prodMes)}</b> {reaisInt(sm.outros)}</span>}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
