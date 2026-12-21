"use client";
import { createClient } from "@/lib/supabase/client";
import type { Porta } from "@/lib/portas";
import { Vazio } from "./ui";

// Entrou, mas o banco não liga o login a nenhuma casa da área
export default function SemCasa({ porta }: { porta: Porta }) {
  const sair = async () => { await createClient().auth.signOut({ scope: "local" }); location.href = "/entrar"; };
  return (
    <div className="un" data-porta="franquia"><main>
      <Vazio titulo="Este acesso ainda não está ligado a nenhuma casa.">
        {porta === "franquia" ? <>Fale com o responsável pela sua unidade.<br /><button type="button" className="un-bt" onClick={sair}>Sair</button></> : <a className="un-bt" href="/">Voltar ao início</a>}
      </Vazio>
    </main></div>
  );
}
