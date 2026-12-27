"use client";
import { useMemo, useState } from "react";
import { diaMes, hojeFortaleza, inicioDoMes, mesPorExtenso, nomeBonito, parte, reais, somarDias, somarMeses } from "@/lib/unidade/formato";
import { AREAS, custoDaArea, totalDoMes, type AreaMes, type MesCmv } from "@/lib/unidade/estoque";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Faixa, Gaveta, IC, Icone, Seletor, Vazio } from "../ui";
import { useGravar } from "./gravar";

// CMV do mês: a conta aberta. Sem as duas contagens não há CMV: a tela diz o que falta, nunca mostra zero no lugar.
const so = (d: string) => mesPorExtenso(d).split(" de ")[0];
const maiuscula = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

const quantos = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const Espera = () => <em className="un-espera">Aguardando</em>;

export default function Cmv() {
  const { casa } = useArea();
  const hoje = hojeFortaleza();
  const [mes, setMes] = useState(inicioDoMes(hoje));
  const l = useLeitura<MesCmv>("cmv_mes", useMemo(() => ({ p_unidade: casa, p_mes: mes }), [casa, mes]));
  return (
    <>
      <Cabecalho titulo="CMV do mês" texto={`${maiuscula(mesPorExtenso(mes))}. Quanto custou a comida e a bebida vendidas: o que tinha, mais o que entrou, menos o que sobrou.`}>
        <button type="button" className="un-bt q" onClick={() => setMes(somarMeses(mes, -1))} aria-label="Mês anterior"><Icone d={IC.esq} /></button>
        <button type="button" className="un-bt q" onClick={() => setMes(somarMeses(mes, 1))} disabled={mes >= inicioDoMes(hoje)} aria-label="Mês seguinte"><Icone d={IC.dir} /></button>
      </Cabecalho>
      <Estado l={l}>{(m) => {
        if (!m.primeira_venda || m.mes < inicioDoMes(m.primeira_venda)) return <Vazio titulo="A casa ainda não vendia neste mês.">As compras de antes da abertura entram na conta do primeiro mês.</Vazio>;
        const t = totalDoMes(m);
        const perdas = m.areas.reduce((s, a) => s + a.perdas, 0), equipe = m.areas.reduce((s, a) => s + a.equipe, 0);
        return (
          <>
            <Faixa itens={[
              { rotulo: "CMV da casa", valor: t ? parte(t.custo, t.vendas) : <Espera />, nota: t ? `${reais(t.custo)} de ${reais(t.vendas)} vendidos` : "faltam as contagens" },
              ...m.areas.map((a) => { const c = custoDaArea(a); return { rotulo: a.area === "bar" ? "Bebida" : "Comida", valor: c === null ? <Espera /> : parte(c, a.vendas), nota: c === null ? `${reais(a.compras)} já comprados` : `${reais(c)} de ${reais(a.vendas)}` }; }),
              { rotulo: "Perdas lançadas", valor: reais(perdas), nota: equipe ? `mais ${reais(equipe)} da equipe` : "já estão dentro do CMV" },
            ]} />
            <div className="un-grade iguais">{m.areas.map((a) => <Conta key={a.area} a={a} m={m} reler={l.reler} />)}</div>
            {m.sem_itens.length > 0 && <Bloco titulo="Notas sem os itens ainda" lado={<Etiqueta s="atencao">{reais(m.sem_itens.reduce((s, n) => s + n.valor, 0))}</Etiqueta>}><p className="un-nota">Estas notas chegaram só com o valor total. Enquanto os itens não vêm, elas não estão na conta: se houver comida ou bebida nelas, o CMV real é maior.</p><details className="un-det un-pe"><summary>{m.sem_itens.length === 1 ? "Ver a nota" : `Ver as ${m.sem_itens.length} notas`}</summary><ul className="un-linhas un-baixas">{m.sem_itens.map((n, i) => <li key={i} className="un-l2"><span>{nomeBonito(n.fornecedor)} · {diaMes(n.dia)}</span><b>{reais(n.valor)}</b></li>)}</ul></details></Bloco>}
            {m.fora.length > 0 && <Bloco titulo="Comprado no mês, fora do CMV"><p className="un-nota">Não é comida nem bebida. Se algo estiver no lugar errado, corrija em Estoque › Notas.</p><ul className="un-linhas un-baixas">{m.fora.map((f) => <li key={f.categoria} className="un-l2"><span>{f.categoria}</span><b>{reais(f.valor)}</b></li>)}</ul></Bloco>}
          </>
        );
      }}</Estado>
    </>
  );
}

function Conta({ a, m, reler }: { a: AreaMes; m: MesCmv; reler: () => void }) {
  const { link } = useArea();
  const [por, setPor] = useState<"grupos" | "fornecedores">("grupos");
  const [nota, setNota] = useState<NonNullable<AreaMes["virada"]>[number] | null>(null);
  const custo = custoDaArea(a);
  const nome = a.area === "bar" ? "do bar" : "da cozinha";
  const espera = a.estado === "falta_inicial" ? `Falta a contagem ${nome} que fecha o mês anterior.` : `A conta fecha com a contagem ${nome} do começo de ${so(somarMeses(m.mes, 1))}.`;
  const pend: string[] = [];
  if (a.sem_ligacao) pend.push(`${quantos(a.sem_ligacao, "produto novo", "produtos novos")} nas notas, já no custo mas sem ligação com a lista`);
  if (a.final?.nao_contados) pend.push(`${quantos(a.final.nao_contados, "item", "itens")} em branco na contagem do fim: o CMV real é menor`);
  if (a.final?.sem_preco) pend.push(`${quantos(a.final.sem_preco, "item", "itens")} sem preço na contagem do fim: o CMV real é menor`);
  if (a.inicial && a.inicial.nao_contados + a.inicial.sem_preco) pend.push(`${quantos(a.inicial.nao_contados + a.inicial.sem_preco, "item", "itens")} em branco ou sem preço na contagem do começo: o CMV real é maior`);
  if (m.sem_itens.length) pend.push(`${quantos(m.sem_itens.length, "nota", "notas")} sem os itens ainda, fora da conta`);
  if (a.perdas_sem_preco) pend.push(`${quantos(a.perdas_sem_preco, "perda", "perdas")} sem preço`);
  const lista = por === "grupos" ? a.grupos.map((g) => ({ n: g.grupo, v: g.valor })) : a.fornecedores.map((f) => ({ n: nomeBonito(f.fornecedor), v: f.valor }));
  return (
    <Bloco titulo={`${AREAS[a.area]} · ${a.area === "bar" ? "bebida" : "comida"}`} lado={custo === null ? <Etiqueta>Em aberto</Etiqueta> : pend.length ? <Etiqueta s="atencao">Com pendência</Etiqueta> : <Etiqueta s="ok">Fechado</Etiqueta>}>
      <dl className="un-conta">
        <div><dt>Tinha<small>{a.inicial ? `contagem de ${diaMes(a.inicial.fecha_em)}` : a.estado === "falta_inicial" ? "falta a contagem" : "a casa abriu do zero"}</small></dt><dd>{a.estado === "falta_inicial" ? "–" : reais(a.inicial?.valor ?? 0)}</dd></div>
        <div><dt><i>+</i>Entrou<small>{a.notas} {a.notas === 1 ? "nota" : "notas"}{a.de ? `, de ${diaMes(a.de)} a ${diaMes(a.ate)}` : `, até ${diaMes(a.ate)}`}</small></dt><dd>{reais(a.compras)}</dd></div>
        <div><dt><i>−</i>Sobrou<small>{a.final ? `contagem de ${diaMes(a.final.fecha_em)}` : "falta contar"}</small></dt><dd>{a.final ? reais(a.final.valor) : "–"}</dd></div>
        <div className="un-conta-f"><dt><i>=</i>Custou<small>{custo === null ? "" : `${parte(custo, a.vendas)} de ${reais(a.vendas)} vendidos`}</small></dt><dd>{custo === null ? <Espera /> : reais(custo)}</dd></div>
      </dl>
      {custo === null && <p className="un-aviso">{espera} Até agora: {reais(a.vendas)} vendidos em {a.dias_com_venda} {a.dias_com_venda === 1 ? "dia" : "dias"}, sem os 10%. <a className="un-liga" {...link("estoque", "contagem")}>Ver a contagem</a></p>}
      {pend.length > 0 && <ul className="un-pendc">{pend.map((p) => <li key={p}>{p}.</li>)}</ul>}
      {a.sem_ligacao > 0 && <p><a className="un-liga" {...link("estoque", "itens")}>Ligar os produtos</a></p>}
      {lista.length > 0 && <details className="un-det"><summary>O que entrou</summary>
        <Seletor rotulo="Separar por" valor={por} mudar={setPor} opcoes={[{ id: "grupos", nome: "Por grupo" }, { id: "fornecedores", nome: "Por fornecedor" }]} />
        <ul className="un-linhas un-baixas">{lista.map((x) => <li key={x.n} className="un-l3"><span>{x.n}</span><b>{reais(x.v)}</b><span className="un-nota">{parte(x.v, a.compras)}</span></li>)}</ul></details>}
      {!!a.virada?.length && <details className="un-det"><summary>Notas perto da contagem</summary>
        <p className="un-nota">Chegou depois de contar? Diga o dia, e a compra passa para o mês seguinte. A nota é do dia seguinte, mas a mercadoria já estava na casa? Ponha o dia da contagem.</p>
        <ul className="un-linhas un-baixas">{a.virada.map((v) => <li key={v.chave} className="un-ct-l"><button type="button" onClick={() => setNota(v)}><span><b>{nomeBonito(v.fornecedor)}</b><small>nota de {diaMes(v.emissao)}{v.chegou !== v.emissao && ` · chegou ${diaMes(v.chegou)}`}</small></span><b>{reais(v.valor, true)}</b></button></li>)}</ul></details>}
      {nota && <Chegou v={nota} hoje={m.hoje} fechar={() => setNota(null)} pronto={() => { setNota(null); reler(); }} />}
    </Bloco>
  );
}

function Chegou({ v, hoje, fechar, pronto }: { v: { chave: string; fornecedor: string; emissao: string; chegou: string }; hoje: string; fechar: () => void; pronto: () => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [dia, setDia] = useState(v.chegou);
  return (
    <Gaveta titulo={nomeBonito(v.fornecedor)} sub={`Nota de ${diaMes(v.emissao)}`} fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("cmv_nota_chegou", { p_unidade: casa, p_chave: v.chave, p_dia: dia })) pronto(); }}>
        <label>Que dia a mercadoria chegou?<input type="date" value={dia} min={somarDias(v.emissao, -1)} max={hoje} onChange={(e) => e.target.value && setDia(e.target.value)} /></label>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo}>Gravar</button>
      </form>
    </Gaveta>
  );
}
