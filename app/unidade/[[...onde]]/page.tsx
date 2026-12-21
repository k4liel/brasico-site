import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { portaDoHost } from "@/lib/portas";
import { acertar, CASAS_DA_AREA } from "@/lib/unidade/mapa";
import Topo from "@/components/Topo";
import Unidade from "@/components/unidade/Unidade";
import SemCasa from "@/components/unidade/SemCasa";

export const dynamic = "force-dynamic";

// Área da unidade: /unidade/<casa>/<setor>/<parte>, a mesma nas duas portas (lib/portas.ts). A porta vem do endereço do
// site, nunca de um parâmetro. Quem abre: quem o banco diz que enxerga a casa (unidades_minhas).
export default async function UnidadePage({ params }: { params: Promise<{ onde?: string[] }> }) {
  const porta = portaDoHost((await headers()).get("host"));
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(porta === "franquia" ? "/entrar" : "/login");
  const [{ onde = [] }, { data, error }] = await Promise.all([params, supabase.rpc("unidades_minhas")]);
  if (error) throw new Error("Não deu para ler as casas."); // error.tsx
  const minhas = ((data ?? []) as string[]).filter((c) => Object.hasOwn(CASAS_DA_AREA, c));
  if (!minhas.length) return <SemCasa porta={porta} />;
  if (!minhas.includes(onde[0] ?? "")) redirect(`/unidade/${minhas[0]}`);
  const nome = typeof user.user_metadata?.nome === "string" ? user.user_metadata.nome.split(" ")[0] : "";
  return (
    <>
      {porta === "brasico" && <Topo email={user.email ?? ""} ativo={`unidade:${onde[0]}`} />}
      <Unidade porta={porta} inicio={acertar(onde[0], onde[1], onde[2])} nome={nome} />
    </>
  );
}
