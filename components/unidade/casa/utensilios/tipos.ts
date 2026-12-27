// Utensílios e equipamentos da casa (supabase/unidade_franquia.sql, parte 3)
export type Lugar = "cozinha" | "bar" | "salao" | "geral";
export type Situacao = "em_uso" | "conserto" | "quebrado" | "guardado";
export type Utensilio = {
  id: number; nome: string; descricao: string; categoria: string; lugar: Lugar; quantidade: number; situacao: Situacao; foto: string | null; atualizado_em: string;
  valor?: number | null; comprado_em?: string | null; // só vem para quem vê dinheiro
};
export type Lista = { gestao: boolean; itens: Utensilio[] };
/** Uma linha de nota de compra que ainda não está na lista */
export type DaNota = { ref: string; item: number; nome: string; data: string; fornecedor: string | null; quantidade: number; unidade: string | null; valor: number | null; categoria: string };

export const LUGARES: { id: Lugar; nome: string }[] = [{ id: "cozinha", nome: "Cozinha" }, { id: "bar", nome: "Bar" }, { id: "salao", nome: "Salão" }, { id: "geral", nome: "Geral" }];
export const nomeDoLugar = (l: Lugar) => LUGARES.find((x) => x.id === l)!.nome;
export const SITUACOES: Record<Situacao, { nome: string; s?: "ok" | "atencao" | "grave" }> = {
  em_uso: { nome: "Em uso", s: "ok" }, conserto: { nome: "Em conserto", s: "atencao" }, quebrado: { nome: "Quebrado", s: "grave" }, guardado: { nome: "Guardado" },
};
const CATEGORIAS = ["Equipamentos", "Utensílios", "Louças e copos", "Móveis", "Enxoval"];
/** As de sempre e as que a casa criou */
export const categorias = (itens: { categoria: string }[]) => [...new Set([...CATEGORIAS, ...itens.map((i) => i.categoria)])];
export const CAMERA = "M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z";
