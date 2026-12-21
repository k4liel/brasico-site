// Dados da página Produção · Estoque (components/ProducaoEstoque.tsx e ProducaoContagem.tsx; supabase/producao_estoque.sql).
import type { LoteContado } from "./formato";

export type Item = { id: string; nome: string; grupo: string; unidade: string; ordem: number; ativo: boolean };
export type Linha = { item_id: string; total: number; lotes: LoteContado[]; unidade: string; observacao: string | null; atualizado_em: string };
export type Atual = Omit<Linha, "atualizado_em"> & { contagem_id: string; quando: string };
export type Contagem = { id: string; quando: string; contado_por: string | null; observacao: string | null; concluida_em: string | null; criada_em: string; contados: number; origem?: "tela" | "conector" };
export type Dados = { edita: boolean; itens: Item[]; atual: Atual[]; contagens: Contagem[] };

export const semAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Junta por grupo, na ordem em que os grupos aparecem */
export function porGrupo<T extends { grupo: string }>(itens: T[]) {
  const g = new Map<string, T[]>();
  for (const i of itens) g.set(i.grupo, [...(g.get(i.grupo) ?? []), i]);
  return [...g.entries()].map(([nome, lista]) => ({ nome, itens: lista }));
}

/** O que vence primeiro na frente; sem validade por último */
export const ordenarLotes = (l: LoteContado[]) => [...l].sort((a, b) => (a.validade ?? "9999").localeCompare(b.validade ?? "9999"));
