import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PrecificacaoVinhos from "@/components/PrecificacaoVinhos";

export const dynamic = "force-dynamic";

// Precificação → Vinhos · RN (12/12/2026): a conta da planilha "Simulador Preço"; só os admins.
export default async function PrecificacaoVinhosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return <PrecificacaoVinhos userEmail={user.email ?? ""} />;
}
