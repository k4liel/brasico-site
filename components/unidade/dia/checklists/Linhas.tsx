"use client";
import { useArea } from "../../contexto";
import { Etiqueta } from "../../ui";
import { aberto, diaDaCasa, diaHora, nomeDe, periodoDe, type Execucao } from "./dados";

function Situacao({ e, aprovar }: { e: Execucao; aprovar: boolean }) {
  if (e.status === "cancelada") return <Etiqueta>Cancelado</Etiqueta>;
  if (!aberto(e)) return <Etiqueta s="ok">{e.status === "concluida" ? "Concluído" : "Com exceções"}</Etiqueta>;
  if (aprovar) return <Etiqueta s="atencao">Falta aprovar</Etiqueta>;
  if (e.total && e.respondidos === e.total) return <Etiqueta s="atencao">Falta concluir</Etiqueta>;
  return <Etiqueta s={e.prazo && e.prazo < diaDaCasa() ? "grave" : e.respondidos ? "atencao" : undefined}>{e.respondidos ? `${e.respondidos} de ${e.total}` : "Por fazer"}</Etiqueta>;
}

/** Os checklists, um por linha. Sem `abrir`, a linha leva para a parte. */
export function Linhas({ es, aprovar, abrir }: { es: Execucao[]; aprovar: Set<number>; abrir?: (id: number) => void }) {
  const { texto, link } = useArea();
  return (
    <ul className="un-linhas">{es.map((e) => {
      const p = periodoDe(e), sub = [p !== "hoje" && p, !aberto(e) && e.concluida_em ? `feito ${diaHora(e.concluida_em)} por ${e.concluida_por}` : texto(e.responsavel), e.falhas > 0 && `${e.falhas} ${e.falhas === 1 ? "desvio" : "desvios"}`];
      const c = <><span><b>{texto(nomeDe(e))}</b><small>{sub.filter(Boolean).join(" · ")}</small></span><Situacao e={e} aprovar={aprovar.has(e.id)} /></>;
      return <li key={e.id} className="un-ct-l">{abrir ? <button type="button" onClick={() => abrir(e.id)}>{c}</button> : <a {...link("dia", "checklists")}>{c}</a>}</li>;
    })}</ul>
  );
}
