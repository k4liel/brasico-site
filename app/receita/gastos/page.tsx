import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ReceitaGastos from "@/components/ReceitaGastos";

export const dynamic = "force-dynamic";

export default async function GastosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return <ReceitaGastos userEmail={user.email ?? ""} />;
}
