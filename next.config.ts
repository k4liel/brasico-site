import type { NextConfig } from "next";

// Avisos de segurança que o site manda ao navegador em toda página (13/12/2026).
// Só o próprio Brasico pode abrir as páginas dentro de um quadro (os PDFs e as telas da Operação abrem
// num quadro do próprio site); nenhum outro site consegue embutir o Brasico.
const seguranca = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  // pdfjs-dist lê o texto do relatório de situação fiscal da Receita (lib/receita/pdf.ts); fica fora do bundle
  serverExternalPackages: ["pdfjs-dist"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: seguranca }];
  },
};

export default nextConfig;
