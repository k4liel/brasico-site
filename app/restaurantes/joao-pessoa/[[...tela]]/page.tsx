import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Operacao from "@/components/hotel/Operacao";

export const dynamic = "force-dynamic";

// Hotels & Restaurants → João Pessoa (16/12/2026): a área de criação do Cicchetti João Pessoa. Cada página criada
// pelo Claude (conector: operacao_*, hotel "joao-pessoa") é uma subpágina daqui. O acesso é conferido no banco (op_nivel).
export default async function JoaoPessoaPage({ params, searchParams }: {
  params: Promise<{ tela?: string[] }>; searchParams: Promise<{ rascunho?: string }>;
}) {
  const { tela } = await params;
  const { rascunho } = await searchParams;
  if (tela && tela.length > 1) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  // Administrador (sem linha em usuario_areas): a casa mora na área da unidade; as telas da Camila seguem abrindo pelo endereço de cada uma
  if (!tela?.length) { const { data: areas, error } = await supabase.rpc("minhas_areas"); if (!error && areas === null) redirect("/unidade/joao-pessoa"); }
  return <Operacao hotel="joao-pessoa" nome="Cicchetti João Pessoa" slug={tela?.[0] ?? null} userEmail={user.email ?? ""} verRascunho={rascunho === "1"} />;
}
