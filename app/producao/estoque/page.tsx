import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ProducaoEstoque from "@/components/ProducaoEstoque";
import "./estoque.css";

export const dynamic = "force-dynamic";

export default async function ProducaoEstoquePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/colaboradores");

  return <ProducaoEstoque userEmail={user.email ?? ""} />;
}
