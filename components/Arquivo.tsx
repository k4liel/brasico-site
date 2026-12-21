"use client";

// Casa encerrada (hoje só o Cicchetti Midway) não aparece em tela nenhuma (21/12/2026, pedido do dono: "mais discreta,
// sem aparecer nada"): fica um "Arquivo" pequeno no fim da página, que abre uma visão só dela.

export function BotaoArquivo({ onClick, nota }: { onClick: () => void; nota?: string }) {
  return (
    <p className="arq-pe">
      <button type="button" className="arq-botao" onClick={onClick}>
        <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12v3H2zM3 6v7h10V6M6.5 9h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Arquivo
      </button>
      {nota && <span>{nota}</span>}
    </p>
  );
}

export function VoltarDoArquivo({ onClick }: { onClick: () => void }) {
  return <button type="button" className="ghost small arq-voltar" onClick={onClick}>← Sair do arquivo</button>;
}
