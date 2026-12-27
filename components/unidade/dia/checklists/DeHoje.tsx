"use client";
import { useArea } from "../../contexto";
import { Bloco } from "../../ui";
import { aberto, diaDaCasa, useChecklists } from "./dados";
import { Linhas } from "./Linhas";

/** O bloco da parte Hoje, só para quem cuida da casa. Se a leitura falhar, some sem atrapalhar o resto. */
export function ChecklistsDeHoje() {
  const { quem } = useArea();
  return ["administrador", "equipe_central", "franqueado", "gerente"].includes(quem.papel) ? <Corpo /> : null;
}

function Corpo() {
  const { link } = useArea();
  const { ctx, lista, aprovar, inicio } = useChecklists();
  if (!ctx.dados || !lista.dados) return ctx.erro || lista.erro ? null : <Bloco titulo="Checklists de hoje"><p className="un-nota">Carregando…</p></Bloco>;
  const dia = diaDaCasa(), comecou = !!inicio && inicio <= ctx.dados.hoje;
  const hoje = lista.dados.filter((e) => e.periodicidade === "diaria" && (e.prazo ?? "") >= dia);
  const atrasados = lista.dados.filter((e) => aberto(e) && e.prazo && e.prazo < dia).length;
  return (
    <Bloco titulo="Checklists de hoje" lado={<a className="un-liga" {...link("dia", "checklists")}>{comecou ? "Ver todos" : inicio ? "Abrir" : "Escolher o dia"}</a>}>
      {hoje.length > 0 ? <Linhas es={hoje} aprovar={aprovar} /> : <p className="un-nota">{comecou ? "Nenhum para hoje." : inicio ? "Ainda não começaram." : "Falta escolher o dia de começar."}</p>}
      {atrasados > 0 && <p className="un-nota un-pe">{atrasados === 1 ? "1 atrasado" : `${atrasados} atrasados`} de outros dias.</p>}
    </Bloco>
  );
}
