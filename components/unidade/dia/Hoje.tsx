"use client";
import { diaNumero, diaPorExtenso, diaSemana, diasEntre, horaDe, inteiro, reais } from "@/lib/unidade/formato";
import type { PainelUnidade } from "@/lib/unidade/tipos";
import { useArea } from "../contexto";
import { Barras, Bloco, Cabecalho, Estado, Faixa } from "../ui";
import { ChecklistsDeHoje } from "./checklists/DeHoje";
import { LinhaPendencia } from "./pendencia";

export default function Hoje() {
  const { painel } = useArea();
  return <Estado l={painel}>{(p) => <Corpo p={p} />}</Estado>;
}

const faltam = (n: number) => (n === 0 ? "é hoje" : n === 1 ? "é amanhã" : `faltam ${n} dias`);

function Corpo({ p }: { p: PainelUnidade }) {
  const { link } = useArea();
  const v = p.vendas, e = p.escala, pend = p.pendencias;
  const ultimo = v?.dias.filter((d) => d.total > 0 && d.dia !== p.dia).at(-1);
  const abertos = v?.dias.filter((d) => !d.antes_de_abrir) ?? [];
  const resolver = pend ? pend.acao + pend.vence : 0;
  const feriado = p.feriado && { nome: p.feriado.nome, dias: diasEntre(e.dia, p.feriado.dia) }; // de madrugada o dia do título ainda é o de ontem
  const vendas = link("vendas", "resumo");
  return (
    <>
      <Cabecalho titulo={diaPorExtenso(e.dia)} texto={feriado && feriado.dias <= 30 ? `Próximo feriado: ${feriado.nome}, ${faltam(feriado.dias)}.` : undefined} />
      <Faixa itens={[
        ...(v ? [
          v.dia.total > 0 || !ultimo
            ? { rotulo: p.dia === e.dia ? "Vendido hoje" : `Vendido ${diaSemana(p.dia)} ${diaNumero(p.dia)}`, valor: reais(v.dia.total), nota: v.dia.total > 0 ? `${inteiro(v.dia.pessoas)} pessoas${v.lida_em ? ` · às ${horaDe(v.lida_em)}` : ""}` : "nenhuma conta fechada", link: vendas }
            : { rotulo: `Vendido ${diaSemana(ultimo.dia)} ${diaNumero(ultimo.dia)}`, valor: reais(ultimo.total), nota: `${inteiro(ultimo.pessoas)} pessoas`, link: vendas },
          { rotulo: "Vendido no mês", valor: reais(v.mes.total), nota: `${v.mes.dias_com_venda} ${v.mes.dias_com_venda === 1 ? "dia" : "dias"} com venda`, link: vendas },
        ] : []),
        { rotulo: "Trabalham hoje", valor: e.trabalham, nota: `${e.folgam} de folga`, link: link("equipe", "escala") },
        { rotulo: "Para resolver", valor: resolver, nota: pend?.falta ? `e ${pend.falta} para completar` : undefined, link: link("dia", "pendencias") },
      ]} />
      <div className="un-grade duas">
        <div className="un-grade">
          {v && <Bloco titulo="Vendas por dia" lado={<a className="un-liga" {...vendas}>Abrir vendas</a>}>
            <Barras dias={abertos.map((d) => ({ id: d.dia, valor: d.total, rotulo: diaNumero(d.dia), sub: diaSemana(d.dia), titulo: `${diaPorExtenso(d.dia)}: ${reais(d.total)}` }))} destaque={v.dia.total > 0 ? p.dia : ultimo?.dia} />
          </Bloco>}
          <Bloco titulo="Quem trabalha hoje" lado={<a className="un-liga" {...link("equipe", "escala")}>Ver a escala</a>}>
            {e.setores.length ? <ul className="un-linhas un-baixas">{e.setores.map((s) => (
              <li key={s.setor} className="un-l2"><span>{s.setor}{(s.primeira_entrada || s.folgam > 0) && <small>{[s.primeira_entrada && `a partir das ${s.primeira_entrada.slice(0, 5)}`, s.folgam > 0 && `${s.folgam} de folga`].filter(Boolean).join(" · ")}</small>}</span><b>{s.trabalham}</b></li>))}</ul>
              : <p className="un-nota">A escala de hoje ainda não foi montada.</p>}
          </Bloco>
        </div>
        <div className="un-grade">
          <ChecklistsDeHoje />
          <Bloco titulo={resolver ? "O que pede atenção" : "O que falta completar"} lado={<a className="un-liga" {...link("dia", "pendencias")}>Ver tudo</a>}>
            {pend?.primeiras.length ? <ul className="un-linhas">{pend.primeiras.map((x, i) => <LinhaPendencia key={`${x.chave}-${i}`} p={x} />)}</ul> : <p className="un-nota">Nada pendente.</p>}
          </Bloco>
        </div>
      </div>
    </>
  );
}
