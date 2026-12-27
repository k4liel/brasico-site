"use client";
import { useEffect, useState } from "react";
import { diaMes, diaSemana, hojeFortaleza, somarDias } from "@/lib/unidade/formato";
import { useParte } from "../../area";
import { useArea } from "../../contexto";
import { Bloco, Estado, Vazio } from "../../ui";
import { MODULOS } from "./dados";

type Item = { data: string; tipo: string; titulo: string; pessoa: string | null; tela: string; ref: number; modulo?: string };
// O que não é daqui abre na parte onde mora
const ONDE: Record<string, [string, string]> = { checklist: ["dia", "checklists"], feedback: ["equipe", "desenvolvimento"], pdi: ["equipe", "desenvolvimento"], treinamentos: ["equipe", "desenvolvimento"], colaborador: ["equipe", "pessoas"], fornecedores: ["casa", "fornecedores"], administracao: ["casa", "fornecedores"], franquia: ["documentos", "franquia"] };

// O título de um checklist termina com o código do período ("… · 2026-12-27", "… · 2026-S52"): o dia já está ao lado
const semPeriodo = (t: string) => t.replace(/ · Q?\d{4}(-S?\d{2}){0,2}$/, "");

/** Tudo o que tem data na casa, dia a dia: ações, registros, checklists, feedbacks, experiências, metas e contratos. `versao` muda quando algo é gravado. */
export function Calendario({ versao, abrir }: { versao: number; abrir: (tipo: "acao" | "controle", id: number) => void }) {
  const { texto, link } = useArea();
  const hoje = hojeFortaleza();
  const [dias, setDias] = useState(45);
  const l = useParte<Item[]>("api_calendario", { de: somarDias(hoje, -7), ate: somarDias(hoje, dias) });
  const { reler } = l;
  useEffect(() => { if (versao) reler(); }, [versao, reler]);
  return (
    <Estado l={l}>{(is) => (
      <>
        {!is.length ? <Vazio titulo={`Nada marcado até ${diaMes(somarDias(hoje, dias))}.`} /> : <Bloco><ol className="un-rh-cal">{[...new Set(is.map((i) => i.data))].map((d) => (
          <li key={d}><div><b>{diaMes(d)}</b><small>{d === hoje ? "hoje" : d < hoje ? "venceu" : diaSemana(d)}</small></div>
            <ul className="un-linhas un-baixas">{is.filter((i) => i.data === d).map((i) => {
              const daqui = i.tela === "acao" || (i.tela === "controle" && !!MODULOS[i.modulo!]), onde = ONDE[i.tela === "controle" ? i.modulo! : i.tela];
              const tipo = i.tela === "acao" ? "Ação" : MODULOS[i.modulo ?? ""]?.nome ?? (i.modulo === "administracao" ? "Conta" : i.tipo);
              const c = <span><b>{texto(i.tela === "checklist" ? semPeriodo(i.titulo) : i.titulo)}</b><small>{i.pessoa ? `${tipo} · ${i.pessoa}` : tipo}</small></span>;
              return <li key={`${i.tela}${i.ref}`} className="un-ct-l">{daqui ? <button type="button" onClick={() => abrir(i.tela as "acao" | "controle", i.ref)}>{c}</button> : onde ? <a {...link(...onde)}>{c}</a> : <div>{c}</div>}</li>;
            })}</ul></li>))}</ol></Bloco>}
        <button type="button" className="un-bt un-rh-mais" onClick={() => setDias(dias + 45)}>Ver mais 45 dias</button>
      </>
    )}</Estado>
  );
}
