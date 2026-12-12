import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import Topo from "@/components/Topo";
import { TopoSimples } from "@/components/Compras";
import { equipePrecificacao } from "@/lib/precificacao/equipe";

export const dynamic = "force-dynamic";

// Precificação (menu; 12/12/2026, pedido do dono): uma página por precificação. Vinhos: RN e PB na mesma página,
// em abas, com uma aba de doses (pedido do dono). Só os admins e quem tem operacao_pessoas.precificacao (precificacao_pode no banco).
const PRECIFICACOES: { href: string | null; nome: string; texto: string; pronto: boolean }[] = [
  { href: "/precificacao/vinhos#rn", nome: "Vinhos · RN", texto: "Natal e Tibau do Sul. A conta da planilha Simulador Preço, vinho a vinho, com o custo das notas de compra.", pronto: true },
  { href: "/precificacao/vinhos#pb", nome: "Vinhos · PB", texto: "Cicchetti João Pessoa. A mesma planilha adaptada: o vinho vem com ICMS-ST e não paga ICMS na venda.", pronto: true },
  { href: "/precificacao/vinhos#doses", nome: "Doses", texto: "Valor da garrafa, ml da garrafa e ml da dose: o custo de cada dose, com o CMV quando há preço de venda.", pronto: true },
];

export default async function PrecificacaoPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const equipe = await equipePrecificacao(supabase, user.id);
  return (
    <div className="pagina">
      {equipe ? <TopoSimples email={user.email ?? ""} nome={equipe.nome} area="Precificação" outra={equipe.outra} /> : <Topo email={user.email ?? ""} ativo="precificacao" />}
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
