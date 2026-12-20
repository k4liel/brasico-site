import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Topo from "@/components/Topo";
import Casas from "@/components/casas/Casas";
import "../casas.css";
import "../painel.css";
import "../ficha.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Casas | Brasico" };

// Casas (20/12/2026): tudo de cada casa num lugar só, em duas visões, Painel e Ficha completa. Quem vê o quê é
// cortado no banco (supabase/unidades_ficha.sql): a tela só mostra o que veio.
export default async function CasasPage({ params, searchParams }: {
  params: Promise<{ casa?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ casa }, q] = await Promise.all([params, searchParams]);
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return (
    <div className="pagina">
      <Topo email={user.email ?? ""} ativo="casas" />
      <Casas inicio={{ casa: casa?.[0], ver: um(q.ver), so: um(q.so), quem: um(q.quem) }} />
    </div>
  );
}
