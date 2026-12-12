"use client";

// Abas das casas da página Escala (09/12/2026, pedido do dono: "o cabeçalho das unidades muda quando mudo para o
// ponto, deve ficar num padrão só"). A escala editável (EscalaPlanejada) e o ponto oficial (EscalaSecao, do sócio)
// usam estas mesmas abas, na mesma ordem e com a mesma escolha guardada no aparelho (brasico-escala-aba): trocar de
// modo mantém a casa aberta.
import { createContext, useContext } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { casaDoLocal } from "@/lib/escala/casas";

// Aba do evento (12/12/2026, pedido do dono: "a escala é pra ficar nos cabeçalhos das escalas, não separado"): só
// para os sócios, a escala de evento (Let's Pipa, components/EscalaEvento.tsx) é mais uma aba ao lado das casas.
// Quem tem o evento põe este contexto em volta da escala; sem ele a aba não aparece.
export type AbaEvento = { nome: string; ativo: boolean; abrir: () => void; fechar: () => void; supabase: SupabaseClient };
export const AbaEventoContexto = createContext<AbaEvento | null>(null);

export type AbaCasa = { local: string; pessoas: number; dica?: string };
export const TODAS = "";
const CHAVE = "brasico-escala-aba";

// Ordem das abas (14/11/2026, pedido do dono): Cicchetti Centro, Ponta Negra, João Pessoa (12/12/2026), Filha da Lua,
// Sempre Vivo e as outras
const PRIORIDADE = ["cicchetti-centro", "cicchetti-ponta-negra", "cicchetti-joao-pessoa", "filha-da-lua", "sempre-vivo"];
const prioridade = (local: string) => { const i = PRIORIDADE.indexOf(casaDoLocal(local)); return i < 0 ? 9 : i; };
export const ordenarCasas = <T extends { local: string }>(lista: T[]) =>
  lista.slice().sort((a, b) => prioridade(a.local) - prioridade(b.local) || a.local.localeCompare(b.local, "pt-BR"));

// Nome curto na aba (12/12/2026, pedido do dono): os três Cicchetti viram PC (Pipa Centro), PN (Ponta Negra) e
// JP (João Pessoa). Só a aba muda: o nome completo fica ao passar o mouse e no resto da escala (PDF, grade).
const CURTO: Record<string, string> = {
  "cicchetti-centro": "Cicchetti PC",
  "cicchetti-ponta-negra": "Cicchetti PN",
  "cicchetti-joao-pessoa": "Cicchetti JP",
};
const nomeDaAba = (local: string) => CURTO[casaDoLocal(local)] ?? local;

export function casaGuardada(locais: string[]): string {
  let salva: string | null = null;
  try { salva = localStorage.getItem(CHAVE); } catch {}
  if (salva === "*") return TODAS;
  return salva && locais.includes(salva) ? salva : locais[0] ?? TODAS;
}
export function guardarCasa(local: string) {
  try { localStorage.setItem(CHAVE, local || "*"); } catch {}
}

export default function AbasCasas({ casas, valor, onMudar, total }: {
  casas: AbaCasa[]; valor: string; onMudar: (local: string) => void; total: number;
}) {
  const ev = useContext(AbaEventoContexto);
  if (casas.length < 2 && !ev) return null;
  const naCasa = !ev?.ativo;
  return (
    <div className="ep-abas-locais" role="tablist" aria-label="Casa">
      {casas.map((c) => (
        <button key={c.local} role="tab" aria-selected={naCasa && valor === c.local} className={naCasa && valor === c.local ? "on" : ""}
          onClick={() => { ev?.fechar(); guardarCasa(c.local); onMudar(c.local); }}
          title={[nomeDaAba(c.local) !== c.local ? c.local : "", c.dica ?? ""].filter(Boolean).join(" · ") || undefined}>
          {nomeDaAba(c.local)} <span>{c.pessoas}</span>
        </button>
      ))}
      {ev && (
        <button role="tab" aria-selected={ev.ativo} className={`ep-aba-evento${ev.ativo ? " on" : ""}`} onClick={ev.abrir}
          title="Escala de evento: dias, operações e horários">
          {ev.nome} <span>evento</span>
        </button>
      )}
      <button role="tab" aria-selected={naCasa && valor === TODAS} className={`ep-aba-todas${naCasa && valor === TODAS ? " on" : ""}`}
        onClick={() => { ev?.fechar(); guardarCasa(TODAS); onMudar(TODAS); }}>
        Todas <span>{total}</span>
      </button>
    </div>
  );
}
