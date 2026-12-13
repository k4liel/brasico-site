import type { Metadata } from "next";
import { notFound } from "next/navigation";
import MenusPublicos, { type MenuPublico } from "@/components/MenusPublicos";
import { createClient } from "@supabase/supabase-js";
import { MENUS_GERAL_SLUG, MENUS_URL } from "@/lib/menusLink";

// Página pública dos cardápios de uma casa (22/11/2026, pedido do dono: "uma página que fique aberta para
// qualquer um que tiver o link baixar ... sempre atualizado", para o grupo da casa e o marketing).
// Sem login; mostra só os PDFs ativos (cardapios_publicos). O link e cada PDF têm endereço fixo.
// Link geral (07/12/2026, pedido do dono, para o marketing): o mesmo endereço /menus/<código> com os menus
// de todas as casas (cardapios_link_geral + cardapios_casas), separados por casa (`geral` = true).

// A página fica guardada pronta na Vercel e é relida do banco no máximo a cada minuto (25/11/2026: o banco
// fica sobrecarregado algumas manhãs e a página caía junto). Se a releitura falhar, a Vercel continua
// mostrando a última versão boa; por isso um erro do banco lança (não vira "não encontrado").
export const revalidate = 60;
export async function generateStaticParams() {
  return [];
}

type Dados = { nome: string; geral?: boolean; menus: MenuPublico[] };

const BASE = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "brasico.vercel.app"}`;

async function ler(slug: string): Promise<Dados | null> {
  if (!/^[a-z0-9][a-z0-9-]{11,79}$/.test(slug)) return null;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(12000) }) },
  });
  const { data, error } = await supabase.rpc("cardapios_publicos", { p_slug: slug });
  if (error) throw new Error(`cardapios_publicos: ${error.message}`);
  return (data as Dados | null) ?? null;
}

// Prévia do link (WhatsApp etc.) e ícone da aba com o selo CCHT, não a marca do Brasico (22/11/2026, pedido
// do dono: "lá é só de menu ... é legal não misturar"). Arquivos em public/marcas/ccht-*.png.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const d = await ler(slug);
  const base = BASE;
  const titulo = d?.geral ? "Menus · todas as casas" : d ? `Cardápios · ${d.nome}` : "Cardápios";
  const descricao = d?.geral ? "Os menus de todas as casas em PDF, sempre na versão atual." : d ? `Baixe os cardápios do ${d.nome} em PDF, sempre na versão atual.` : "Cardápios em PDF.";
  // o link geral junta casas de marcas diferentes: sem o selo CCHT (fica o ícone padrão do site)
  if (d?.geral) {
    return {
      metadataBase: new URL(base), title: titulo, description: descricao, robots: { index: false, follow: false }, referrer: "no-referrer",
      openGraph: { type: "website", url: slug === MENUS_GERAL_SLUG ? `${MENUS_URL}/` : `${base}/menus/${slug}`, title: titulo, description: descricao, locale: "pt_BR" },
    };
  }
  const selo = { url: `${base}/marcas/ccht-selo.png`, width: 1024, height: 1024, alt: "CCHT", type: "image/png" };
  return {
    metadataBase: new URL(base),
    title: titulo,
    description: descricao,
    applicationName: d?.nome ?? "Cardápios",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    icons: {
      icon: [
        { url: "/marcas/ccht-icone-32.png", sizes: "32x32", type: "image/png" },
        { url: "/marcas/ccht-icone-64.png", sizes: "64x64", type: "image/png" },
      ],
      apple: [{ url: "/marcas/ccht-selo-180.png", sizes: "180x180", type: "image/png" }],
    },
    openGraph: { type: "website", url: `${base}/menus/${slug}`, title: titulo, description: descricao, siteName: d?.nome ?? "Cardápios", locale: "pt_BR", images: [selo] },
    twitter: { card: "summary", title: titulo, description: descricao, images: [selo.url] },
  };
}

const data = (s: string) => new Date(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Fortaleza" });

export default async function MenusPublicosPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await ler(slug);
  if (!d) notFound();
  const recente = d.menus.reduce((m, x) => (x.atualizado_em > m ? x.atualizado_em : m), "");
  const cicchetti = !d.geral && /cicchetti/i.test(d.nome);

  return (
    <div className="mp">
      <header className="mp-cab">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cicchetti && <img className="mp-logo" src="/marcas/cicchetti.png" alt="Cicchetti" width={147} height={130} />}
        <span className="mp-olho">{d.nome}</span>
        <h1>{d.geral ? "Menus" : "Cardápios"}</h1>
        <p>{d.geral ? "Os menus de todas as casas num lugar só. " : ""}Veja, baixe ou compartilhe cada cardápio. Este endereço é sempre o mesmo: quando um cardápio muda, o arquivo daqui já é o novo.</p>
        {recente && <span className="mp-atual">Atualizado em {data(recente)}</span>}
      </header>

      <MenusPublicos slug={slug} nome={d.nome} menus={d.menus} />

      <footer className="mp-rodape">{d.nome}</footer>
    </div>
  );
}
