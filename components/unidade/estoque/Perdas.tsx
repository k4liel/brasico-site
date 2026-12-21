"use client";
import { useMemo, useState } from "react";
import { diaMes, hojeFortaleza, inicioDoMes, mesPorExtenso, quantidade, reais, somarDias, somarMeses } from "@/lib/unidade/formato";
import { AREAS, lerConta, MOTIVOS, NAO_ENTENDI, plural, semAcento, type AreaCmv, type Estoque, type Perda } from "@/lib/unidade/estoque";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Faixa, Gaveta, IC, Icone, Seletor, Vazio } from "../ui";
import { useGravar } from "./gravar";

// Perdas: lançar na hora, em poucos toques. Refeição da equipe fica à parte, para não virar perda.
const NOME = Object.fromEntries(MOTIVOS);
const maiuscula = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export default function Perdas() {
  const { casa } = useArea();
  const hoje = hojeFortaleza();
  const [mes, setMes] = useState(inicioDoMes(hoje));
  const [lancar, setLancar] = useState(false);
  const [aberta, setAberta] = useState<Perda | null>(null);
  const e = useLeitura<Estoque>("cmv_estoque", useMemo(() => ({ p_unidade: casa }), [casa]));
  const l = useLeitura<Perda[]>("cmv_perdas_ver", useMemo(() => ({ p_unidade: casa, p_mes: mes }), [casa, mes]));
  const gestao = !!e.dados?.gestao;
  return (
    <>
      <Cabecalho titulo="Perdas" texto={`${maiuscula(mesPorExtenso(mes))}. O que quebrou, venceu ou voltou, e a refeição da equipe.`}>
        <button type="button" className="un-bt q" onClick={() => setMes(somarMeses(mes, -1))} aria-label="Mês anterior"><Icone d={IC.esq} /></button>
        <button type="button" className="un-bt q" onClick={() => setMes(somarMeses(mes, 1))} disabled={mes >= inicioDoMes(hoje)} aria-label="Mês seguinte"><Icone d={IC.dir} /></button>
        <button type="button" className="un-bt p" onClick={() => setLancar(true)} disabled={!e.dados}>Lançar</button>
      </Cabecalho>
      <Estado l={l}>{(ps) => {
        if (!ps.length) return <Vazio titulo="Nada lançado neste mês.">Quebrou uma garrafa ou venceu um molho? Lance na hora: leva 10 segundos.</Vazio>;
        const perdas = ps.filter((p) => p.motivo !== "equipe"), equipe = ps.filter((p) => p.motivo === "equipe");
        const soma = (x: Perda[]) => reais(x.reduce((s, p) => s + (p.valor ?? 0), 0));
        const sem = ps.filter((p) => p.valor == null).length;
        const n = (x: Perda[]) => `${x.length} ${x.length === 1 ? "lançamento" : "lançamentos"}`;
        return (
          <>
            <Faixa itens={gestao ? [{ rotulo: "Perdas", valor: soma(perdas), nota: n(perdas) }, { rotulo: "Refeição da equipe", valor: soma(equipe), nota: n(equipe) }, ...(sem ? [{ rotulo: "Sem preço", valor: sem, nota: "não entram nas somas" }] : [])]
              : [{ rotulo: "Perdas", valor: perdas.length }, { rotulo: "Refeições da equipe", valor: equipe.length }]} />
            <Bloco><ul className="un-linhas">{ps.map((p) => (
              <li key={p.id} className="un-ct-l"><button type="button" onClick={() => setAberta(p)}>
                <span><b>{quantidade(p.quantidade)} {plural(p.unidade, p.quantidade)} · {p.descricao}</b><small>{diaMes(p.dia)} · {AREAS[p.area]}{p.observacao && ` · ${p.observacao}`}</small></span>
                <span className="un-nota-v"><Etiqueta>{NOME[p.motivo]}</Etiqueta>{gestao && <b>{p.valor != null ? reais(p.valor, true) : "sem preço"}</b>}</span>
              </button></li>))}</ul></Bloco>
          </>
        );
      }}</Estado>
      {lancar && e.dados && <Lancar d={e.dados} hoje={hoje} fechar={() => setLancar(false)} pronto={(dia) => { setLancar(false); const m = inicioDoMes(dia); if (m !== mes) setMes(m); else l.reler(); }} />}
      {aberta && <Uma p={aberta} fechar={() => setAberta(null)} pronto={() => { setAberta(null); l.reler(); }} />}
    </>
  );
}

function Uma({ p, fechar, pronto }: { p: Perda; fechar: () => void; pronto: () => void }) {
  const g = useGravar();
  return (
    <Gaveta titulo={p.descricao} sub={`${NOME[p.motivo]} · ${diaMes(p.dia)} · ${AREAS[p.area]}`} fechar={fechar}>
      <p>{quantidade(p.quantidade)} {plural(p.unidade, p.quantidade)}{p.valor != null && ` · ${reais(p.valor, true)}`}</p>
      {p.observacao && <p className="un-pe">{p.observacao}</p>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      {!p.pode_tirar ? <p className="un-nota un-pe">Lançou errado? Quem lançou tira no mesmo dia. Depois, só quem cuida da casa.</p> : <div className="un-botoes"><button type="button" className="un-bt" disabled={g.indo} onClick={async () => { if (await g.gravar("cmv_perda_tirar", { p_id: p.id })) pronto(); }}>Lancei errado: tirar</button></div>}
    </Gaveta>
  );
}

function Lancar({ d, hoje, fechar, pronto }: { d: Estoque; hoje: string; fechar: () => void; pronto: (dia: string) => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [area, setArea] = useState<AreaCmv>(d.areas[0]);
  const [motivo, setMotivo] = useState("");
  const [item, setItem] = useState("");
  const [busca, setBusca] = useState("");
  const [q, setQ] = useState("");
  const [un, setUn] = useState("");
  const [obs, setObs] = useState("");
  const [dia, setDia] = useState(hoje);
  const i = d.itens.find((x) => x.id === item);
  const n = lerConta(q)?.valor ?? 0, t = semAcento(busca.trim());
  const achados = t && !i ? d.itens.filter((x) => x.area === area && x.ativo && semAcento(x.nome).includes(t)).slice(0, 6) : [];
  const falta = !motivo || !(n > 0) || (!i && !busca.trim());
  return (
    <Gaveta titulo="Lançar" fechar={fechar}>
      <form className="un-form" onSubmit={async (ev) => { ev.preventDefault(); if (falta) return; if (await g.gravar("cmv_perda_lancar", { p_unidade: casa, p_dia: dia, p_area: area, p_motivo: motivo, p_item: i?.id ?? null, p_descricao: busca, p_quantidade: n, p_unidade_medida: un, p_observacao: obs })) pronto(dia); }}>
        {d.areas.length > 1 && <Seletor<AreaCmv> rotulo="Área" valor={area} mudar={(a) => { setArea(a); setItem(""); }} opcoes={d.areas.map((id) => ({ id, nome: AREAS[id] }))} />}
        <fieldset><legend>O que houve?</legend><div className="un-chips un-quebra">{MOTIVOS.map(([id, nome]) => <button type="button" key={id} aria-pressed={motivo === id} onClick={() => setMotivo(id)}>{nome}</button>)}</div></fieldset>
        {i ? <div className="un-escolhido"><span><b>{i.nome}</b><small>em {plural(i.unidade, 2)}</small></span><button type="button" className="un-liga" onClick={() => setItem("")}>Trocar</button></div> : <>
          <label>O que foi?<input value={busca} onChange={(e) => setBusca(e.target.value)} maxLength={160} placeholder="Escreva e escolha na lista" autoComplete="off" /></label>
          {achados.length > 0 && <ul className="un-linhas un-baixas">{achados.map((x) => <li key={x.id} className="un-ct-l"><button type="button" onClick={() => setItem(x.id)}><span><b>{x.nome}</b><small>{x.grupo}</small></span><Icone d={IC.dir} /></button></li>)}</ul>}
          {t && !achados.length && <p className="un-nota">Não está na lista. Dá para lançar assim mesmo, mas sem valor em dinheiro.</p>}
        </>}
        <div className="un-dois"><label>Quantidade{i && ` (${plural(i.unidade, 2)})`}<input value={q} onChange={(e) => setQ(e.target.value)} inputMode="decimal" autoComplete="off" />{q.trim() && !n && <small>{NAO_ENTENDI}</small>}</label>
          {!i && <label>Em quê?<input value={un} onChange={(e) => setUn(e.target.value)} placeholder="un, kg, prato…" maxLength={30} autoCapitalize="none" autoComplete="off" /></label>}
          <label>Dia<input type="date" value={dia} min={somarDias(hoje, -45)} max={hoje} onChange={(e) => e.target.value && setDia(e.target.value)} /></label></div>
        <label>Observação (se quiser)<input value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} autoComplete="off" /></label>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || falta}>{g.indo ? "Gravando…" : "Lançar"}</button>
      </form>
    </Gaveta>
  );
}
