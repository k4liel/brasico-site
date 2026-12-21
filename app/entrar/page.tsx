import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { portaDoHost, voltaSegura } from "@/lib/portas";
import Entrar from "@/components/unidade/Entrar";

export const dynamic = "force-dynamic";

// Entrada da franquia. No endereço da Brasico ela não existe: lá se entra por /login.
export default async function EntrarPage({ searchParams }: { searchParams: Promise<{ volta?: string | string[] }> }) {
  if (portaDoHost((await headers()).get("host")) === "brasico") redirect("/login");
  const { volta } = await searchParams;
  return <Entrar volta={voltaSegura(typeof volta === "string" ? volta : null)} />;
}
