import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Topo from "@/components/Topo";

export const dynamic = "force-dynamic";

// Precificação (menu; 12/12/2026, pedido do dono): uma página por precificação. Hoje só os vinhos do RN;
// João Pessoa (PB) vem depois. Só os admins (precificacao_pode no banco).
const PRECIFICACOES = [
  { href: "/precificacao/vinhos", nome: "Vinhos · RN", texto: "Natal e Tibau do Sul. A conta da planilha Simulador Preço, vinho a vinho, com o custo das notas de compra.", pronto: true },
  { href: null, nome: "Vinhos · PB", texto: "Cicchetti João Pessoa. Outro estado, outra conta.", pronto: false },
];

export default async function PrecificacaoPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return (
    <div className="pagina">
      <Topo email={user.email ?? ""} ativo="precificacao" />
      <main className="miolo pv-pagina">
        <header className="pv-cabeca">
          <div>
            <span className="pv-sobre">Precificação</span>
            <h1>Precificação</h1>
            <p className="muted">Como chegamos aos preços de venda: a conta de cada tipo de produto, com os percentuais e o custo de cada um.</p>
          </div>
        </header>
        <div className="pv-indice">
          {PRECIFICACOES.map((p) => p.pronto && p.href ? (
            <a key={p.nome} className="pv-indice-cartao" href={p.href}>
              <b>{p.nome}</b><span>{p.texto}</span><small>Abrir →</small>
            </a>
          ) : (
            <div key={p.nome} className="pv-indice-cartao em-breve">
              <b>{p.nome}</b><span>{p.texto}</span><small>Em breve</small>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
