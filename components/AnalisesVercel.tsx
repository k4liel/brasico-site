"use client";
// Vercel Web Analytics: quantas pessoas abrem cada página (13/12/2026).
// Antes de enviar, tira do endereço o que pode ser privado: tudo depois de ? e # (CNPJ, busca, empresa…)
// e os códigos dos links públicos (/p/<código>, /menus/<código>), que funcionam como senha.
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

function limpar(evento: BeforeSendEvent): BeforeSendEvent | null {
  try {
    const u = new URL(evento.url);
    u.search = "";
    u.hash = "";
    u.pathname = u.pathname
      .replace(/^\/p\/[^/]+/, "/p/[codigo]")
      .replace(/^\/menus\/(?!todas-as-casas(\/|$))[^/]+/, "/menus/[codigo]")
      .replace(/^\/auth\/.*/, "/auth");
    return { ...evento, url: u.toString() };
  } catch {
    return null;
  }
}

export default function AnalisesVercel() {
  return <Analytics beforeSend={limpar} />;
}
