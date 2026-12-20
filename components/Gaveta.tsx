"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ---------------------------------------------------------------------
// Gaveta lateral (painel por cima da página)
// ---------------------------------------------------------------------
export default function Gaveta({ titulo, sub, fechar, children, topo }: { titulo: string; sub?: string; fechar: () => void; children: React.ReactNode; topo?: React.ReactNode }) {
  // Esc fecha; a página por trás não rola enquanto o painel está aberto
  const fecharRef = useRef(fechar);
  fecharRef.current = fechar;
  useEffect(() => {
    const f = (ev: KeyboardEvent) => ev.key === "Escape" && fecharRef.current();
    window.addEventListener("keydown", f);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", f); document.body.style.overflow = ""; };
  }, []);
  // Vai direto no <body>: dentro da escala (cabeçalhos presos, rolagem) o painel ficava cortado por baixo
  const [pronto, setPronto] = useState(false);
  useEffect(() => setPronto(true), []);
  // Só fecha quando o clique começou no fundo: selecionar um texto e soltar o mouse do lado de fora não é um clique para sair
  const noFundo = useRef(false);
  if (!pronto) return null;
  return createPortal(
    <div className="fx-fundo" onPointerDown={(ev) => { noFundo.current = ev.target === ev.currentTarget; }} onClick={() => noFundo.current && fechar()}>
      <aside className="fx-gaveta" role="dialog" aria-label={titulo} onClick={(ev) => ev.stopPropagation()}>
        <header className="fx-gaveta-topo">
          <div><h2>{titulo}</h2>{sub && <p>{sub}</p>}</div>
          <button className="fx-fechar" onClick={fechar} aria-label="Fechar">×</button>
        </header>
        {topo}
        <div className="fx-gaveta-corpo">{children}</div>
      </aside>
    </div>,
    document.body
  );
}

