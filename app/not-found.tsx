import type { Metadata } from "next";

export const metadata: Metadata = { title: "Página não encontrada", description: "Este endereço não existe." };

// Sem marca: serve às duas portas (lib/portas.ts)
export default function NaoEncontrada() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", justifyItems: "center", gap: 12, padding: 24, textAlign: "center" }}>
      <h1>Página não encontrada</h1>
      <p>Este endereço não existe ou mudou.</p>
      <a href="/">Voltar ao início</a>
    </main>
  );
}
