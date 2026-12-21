"use client";
import { inteiro, nomeBonito, parte, reais } from "@/lib/unidade/formato";
import { Bloco, Cabecalho } from "../ui";
import { ComVendas, EscolherPeriodo, useVendas } from "./periodo";

export default function Garcons() {
  const v = useVendas();
  return (
    <>
      <Cabecalho titulo="Ranking dos garçons" texto={`${v.titulo ? `${v.titulo}. ` : ""}Sem os 10% do serviço.`}><EscolherPeriodo v={v} /></Cabecalho>
      <ComVendas v={v}>{(d) => {
        const max = Math.max(...d.garcons.map((g) => g.valor), 1), total = d.garcons.reduce((s, g) => s + g.valor, 0);
        return (
          <Bloco>{d.garcons.length ? <ol className="un-linhas un-rank">{d.garcons.map((g, i) => (
            <li key={g.codigo}>
              <span className="un-pos">{i + 1}</span>
              <span className="un-quem-r"><b>{nomeBonito(g.nome)}</b><small>{inteiro(g.atendimentos)} {g.atendimentos === 1 ? "atendimento" : "atendimentos"}{g.por_atendimento ? ` · ${reais(g.por_atendimento)} cada` : ""}{v.modo === "mes" ? ` · ${g.dias} ${g.dias === 1 ? "dia" : "dias"}` : ""}</small></span>
              <span className="un-trilha" aria-hidden="true"><i style={{ width: `${Math.max(g.valor / max, 0) * 100}%` }} /></span>
              <span className="un-val"><b>{reais(g.valor)}</b><small>{parte(g.valor, total)}</small></span>
            </li>))}</ol> : <p className="un-nota">Sem garçom registrado neste período.</p>}</Bloco>
        );
      }}</ComVendas>
    </>
  );
}
