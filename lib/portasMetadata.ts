import type { Metadata } from "next";
import { headers } from "next/headers";
import { portaDoHost } from "@/lib/portas";

/** Título, ícone e prévia do link conforme a porta: no endereço da franquia só existe o Cicchetti. */
export async function metadadosDaPorta(): Promise<Metadata> {
  const host = (await headers()).get("host") ?? "";
  if (portaDoHost(host) === "brasico") return { title: "João Pessoa | Brasico", description: "Gestão da unidade." };
  const title = "Cicchetti · Gestão da unidade", description = "Área da equipe da casa.";
  return {
    metadataBase: new URL(`${host.includes("localhost") ? "http" : "https"}://${host}`),
    title, description, applicationName: "Cicchetti", robots: { index: false, follow: false },
    icons: {
      icon: [{ url: "/marcas/ccht-icone-32.png", sizes: "32x32", type: "image/png" }, { url: "/marcas/ccht-icone-64.png", sizes: "64x64", type: "image/png" }],
      apple: [{ url: "/marcas/ccht-selo-180.png", sizes: "180x180", type: "image/png" }],
    },
    openGraph: { type: "website", url: "/", title, description, siteName: "Cicchetti", locale: "pt_BR", images: [{ url: "/marcas/ccht-selo.png", width: 1024, height: 1024, alt: "Cicchetti" }] },
    twitter: { card: "summary", title, description, images: ["/marcas/ccht-selo.png"] },
  };
}
