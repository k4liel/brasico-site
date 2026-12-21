import type { SupabaseClient } from "@supabase/supabase-js";

// Quem abre a Precificação sem ser sócio (operacao_pessoas.precificacao; 12/12/2026, o Maicon) usa o topo simples
// da equipe, com a área de origem dele ao lado. Sócio = null (menu completo).
export type EquipePrecificacao = { nome: string; outra: { href: string; nome: string }[] };

export async function equipePrecificacao(supabase: SupabaseClient, userId: string): Promise<EquipePrecificacao | null> {
  const { data: papel } = await supabase.rpc("operacao_papel", { p_user: userId });
  if (!papel || papel === "socio") return null;
  const { data: eu } = await supabase.rpc("operacao_eu");
  const nome = (eu as { pessoa?: { nome?: string } } | null)?.pessoa?.nome ?? "";
  const casa = papel === "solicitante" || papel === "compras" ? { href: "/compras", nome: "Compras" }
    : papel === "estoque" ? { href: "/estoque", nome: "Produção · Câmara fria" } : null;
  return { nome, outra: casa ? [casa] : [] };
}
