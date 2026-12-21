"use client";
import { diaMes, diaNumero, diaPorExtenso, diaSemana, horaDe, inteiro, nomeBonito, parte, reais } from "@/lib/unidade/formato";
import type { VendasUnidade } from "@/lib/unidade/tipos";
import { useArea } from "../contexto";
import { Barras, Bloco, Cabecalho, Faixa } from "../ui";
import { ComVendas, EscolherPeriodo, useVendas, type Vendas } from "./periodo";

const variacao = (a: number, b: number) => { const p = Math.round((a / b - 1) * 100); return p === 0 ? "igual a" : `${p > 0 ? "+" : "−"}${Math.abs(p)}% sobre`; };

export default function Resumo() {
  const v = useVendas();
  return (
    <>
      <Cabecalho titulo={v.titulo || "Vendas"} texto={v.emAndamento && v.l.dados?.lida_em ? `Atualizado às ${horaDe(v.l.dados.lida_em)}` : undefined}><EscolherPeriodo v={v} /></Cabecalho>
      <ComVendas v={v}>{(d) => <Corpo d={d} v={v} />}</ComVendas>
    </>
  );
}

function Lista({ itens, vazio }: { itens: { nome: string; valor: number }[]; vazio: string }) {
  if (!itens.length) return <p className="un-nota">{vazio}</p>;
  return <ul className="un-linhas un-baixas">{itens.map((x) => <li key={x.nome} className="un-l2"><span>{x.nome}</span><b>{reais(x.valor)}</b></li>)}</ul>;
}

function Corpo({ d, v }: { d: VendasUnidade; v: Vendas }) {
  const { link } = useArea();
  const t = d.totais, mes = v.modo === "mes";
  // O dia que ainda corre não entra na média: puxaria o número para baixo durante o serviço
  const cheios = d.dias.filter((x) => x.total > 0 && !(d.dia_aberto && x.dia === v.hoje));
  const media = cheios.length ? cheios.reduce((s, x) => s + x.total, 0) / cheios.length : null;
  const a = d.anterior; // o banco traz o mesmo pedaço do período anterior; incompleto = a casa ainda não vendia: não compara
  const antes = mes ? `${diaMes(a.de)} a ${diaMes(a.ate)}` : `${diaSemana(a.de)} ${diaMes(a.de)}`;
  // Com o dia ainda aberto, porcentagem contra um dia inteiro mostraria uma queda que não existe: diz só quanto foi
  const compara = !a.completo || !a.total ? "com os 10% do serviço" : d.dia_aberto && v.emAndamento ? `${antes}${mes ? ":" : " fechou em"} ${reais(a.total)}` : `${variacao(t.total, a.total)} ${antes}`;
  const partes = ([["Comida", t.comida, "var(--comida)"], ["Bebida", t.bebida, "var(--bebida)"], ["Outros", t.outros, "var(--gold)"], ["Serviço", t.servico, "var(--muted)"]] as [string, number, string][]).filter((p) => p[1] > 0);
  const soma = partes.reduce((s, p) => s + p[1], 0);
  const pagamentos = d.pagamentos.map((p) => ({ nome: nomeBonito(p.grupo), valor: p.valor }));
  return (
    <>
      <Faixa itens={[
        { rotulo: "Vendido", valor: reais(t.total), nota: compara },
        mes ? { rotulo: "Média por dia aberto", valor: reais(media), nota: media === null ? "nenhum dia fechado ainda" : `${cheios.length} ${cheios.length === 1 ? "dia" : "dias"} de venda` }
          : { rotulo: "Contas", valor: inteiro(t.contas), nota: t.por_conta ? `${reais(t.por_conta)} cada` : undefined },
        { rotulo: "Pessoas", valor: inteiro(t.pessoas), nota: mes ? `${inteiro(t.contas)} contas` : undefined },
        { rotulo: "Por pessoa", valor: reais(t.por_pessoa) },
      ]} />
      <div className={mes ? "un-grade duas" : "un-grade iguais"}>
        {mes && <Bloco titulo="Cada dia" lado={<span className="un-nota">Toque num dia para abrir</span>}>
          <Barras dias={d.dias.filter((x) => !v.primeira || x.dia >= v.primeira).map((x) => ({ id: x.dia, valor: x.total, rotulo: diaNumero(x.dia), sub: diaSemana(x.dia), titulo: `${diaPorExtenso(x.dia)}: ${reais(x.total)}, ${x.pessoas} pessoas` }))}
            destaque={d.dia_aberto && v.hoje ? v.hoje : undefined} escolher={(dia) => v.mudar({ modo: "dia", ref: dia })} />
        </Bloco>}
        <Bloco titulo="Do que é feito">
          <div className="un-comp" aria-hidden="true">{partes.map(([n, x, c]) => <i key={n} style={{ flexGrow: x, background: c }} />)}</div>
          <ul className="un-linhas un-baixas">{partes.map(([n, x, c]) => <li key={n} className="un-l3"><span><i className="un-quad" style={{ background: c }} />{n}</span><b>{reais(x)}</b><span className="un-nota">{parte(x, soma)}</span></li>)}</ul>
        </Bloco>
        {!mes && <Bloco titulo="Como pagaram"><Lista itens={pagamentos} vazio="Sem pagamento registrado." /></Bloco>}
      </div>
      <div className={`un-grade ${mes ? "tres" : "iguais"}`}>
        <Bloco titulo="Garçons" lado={<a className="un-liga" {...link("vendas", "garcons")}>Ver o ranking</a>}><Lista itens={d.garcons.slice(0, 5).map((g) => ({ nome: nomeBonito(g.nome), valor: g.valor }))} vazio="Sem garçom registrado." /></Bloco>
        <Bloco titulo="Mais vendidos" lado={<a className="un-liga" {...link("vendas", "produtos")}>Ver todos</a>}><Lista itens={d.produtos.slice(0, 5).map((p) => ({ nome: nomeBonito(p.nome), valor: p.valor }))} vazio="Sem item registrado." /></Bloco>
        {mes && <Bloco titulo="Como pagaram"><Lista itens={pagamentos} vazio="Sem pagamento registrado." /></Bloco>}
      </div>
      <p className="un-nota un-pe">O vendido e os pagamentos incluem os 10%, as contas assinadas ({reais(t.assinadas)}) e as cortesias ({reais(t.cortesias)}). Garçons e produtos são sem os 10%.{t.itens_cancelados ? ` ${t.itens_cancelados} ${t.itens_cancelados === 1 ? "item cancelado" : "itens cancelados"} no período.` : ""}</p>
    </>
  );
}
