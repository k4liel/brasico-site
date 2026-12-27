"use client";
import { diaMes, diaSemana, diasEntre, horaDe, mesPorExtenso } from "@/lib/unidade/formato";
import { useParte } from "../../area";

// Checklists: as mesmas funções api_* das telas da Camila. Um checklist é uma execução: guarda os itens que o modelo tinha quando foi criado.
export type Periodicidade = "diaria" | "semanal" | "quinzenal" | "mensal" | "evento";
export type Execucao = {
  id: number; modelo_id: number; titulo: string; periodo_ref: string; periodicidade: Periodicidade; pessoa: string | null; responsavel: string; prazo: string | null;
  status: "aberta" | "em_andamento" | "concluida" | "concluida_com_excecoes" | "cancelada"; concluida_em: string | null; concluida_por: string | null; total: number; respondidos: number; falhas: number;
};
export type Resultado = "pendente" | "ok" | "falha" | "nao_aplicavel";
export type Item = {
  id: number; texto: string; orientacao: string | null; obrigatorio: boolean; exige_evidencia: boolean; resultado: Resultado; justificativa: string | null; evidencia: string | null;
  na_aprovado_por: string | null; respondido_por: string | null; respondido_em: string | null; acao: { status: string; responsavel: string; prazo: string | null } | null;
};
/** `api_checklist` não manda a periodicidade (só `api_checklists`): o período vem do título */
export type Detalhe = { execucao: Omit<Execucao, "periodicidade" | "total" | "respondidos" | "falhas">; itens: Item[] };
export type ItemModelo = { id: number | null; texto: string; orientacao: string | null; obrigatorio: boolean; exige_evidencia: boolean };
export type Modelo = {
  id: number; nome: string; finalidade: string | null; setor: string | null; responsavel: string; conferente: string; periodicidade: Periodicidade; modelo_doc: string | null; ativo: boolean; itens: ItemModelo[];
};
type Contexto = { eu: { nome: string }; hoje: string; config: { rotina_inicio?: { valor: string | null } } };
type Rotina = { itens: { tela: string; categoria: string; ref: string }[] };

export const REPETE: Record<Periodicidade, string> = { diaria: "Todo dia", semanal: "Toda semana", quinzenal: "A cada quinzena", mensal: "Todo mês", evento: "Por evento" };
export const aberto = (e: { status: Execucao["status"] }) => e.status === "aberta" || e.status === "em_andamento";
/** O dia da casa vira às 6h: o fechamento feito depois da meia-noite ainda é o de hoje. */
export const diaDaCasa = () => new Date(Date.now() - 9 * 3600_000).toISOString().slice(0, 10);
/** "Nome · 2026-12-21" → "Nome" (o período aparece ao lado, por extenso) */
export const nomeDe = (e: { titulo: string; periodo_ref: string }) => (e.titulo.endsWith(` · ${e.periodo_ref}`) ? e.titulo.slice(0, -e.periodo_ref.length - 3) : e.titulo);
export const diaHora = (iso: string) => `${new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Fortaleza" })} às ${horaDe(iso)}`;
/** O jeito do período diz de quanto em quanto tempo é: 2026-12-21 · 2026-S52 · Q2026-12-14 · 2026-12 · evento:… */
export function periodoDe({ prazo, periodo_ref: p }: { prazo: string | null; periodo_ref: string }): string {
  if (!prazo) return "";
  const n = diasEntre(diaDaCasa(), prazo), dia = `${diaSemana(prazo)} ${diaMes(prazo)}`;
  if (/^\d{4}-\d\d-\d\d$/.test(p)) return n === 0 ? "hoje" : n === 1 ? "amanhã" : n === -1 ? "ontem" : dia;
  if (/^\d{4}-\d\d$/.test(p)) return mesPorExtenso(prazo);
  return `${/^\d{4}-S/.test(p) ? "semana " : p.startsWith("Q") ? "quinzena " : ""}até ${dia}`;
}

/** Tudo o que a parte e o Hoje leem. `api_rotina` cria os checklists do período e diz o que espera aprovação; por isso a lista vem depois dela. */
export function useChecklists() {
  const ctx = useParte<Contexto>("api_contexto");
  const rotina = useParte<Rotina>("api_rotina");
  const lista = useParte<Execucao[]>("api_checklists", rotina.dados || rotina.erro ? {} : null);
  const aprovar = new Set(rotina.dados?.itens.filter((i) => i.tela === "checklist" && i.categoria === "aprovacoes").map((i) => +i.ref));
  const atualizar = async () => { ctx.reler(); await rotina.reler(); lista.reler(); };
  return { ctx, lista, aprovar, atualizar, lendo: rotina.lendo || lista.lendo, inicio: ctx.dados?.config.rotina_inicio?.valor ?? null };
}
