import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PrecificacaoVinhos from "@/components/PrecificacaoVinhos";
import { equipePrecificacao } from "@/lib/precificacao/equipe";

export const dynamic = "force-dynamic";

// Precificação → Vinhos e doses (12/12/2026); só os admins e quem tem operacao_pessoas.precificacao (topo simples).
export default async function PrecificacaoVinhosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <PrecificacaoVinhos userEmail={user.email ?? ""} equipe={await equipePrecificacao(supabase, user.id)} />;
}
