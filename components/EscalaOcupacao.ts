"use client";
// Ocupação dos hotéis no cabeçalho dos dias da escala (13/12/2026, pedido do dono: "na escala do Sempre Vivo e do
// Filha da Lua, a quantidade de quartos e a porcentagem da ocupação de cada dia, para ajudar a montar a escala,
// atualizando em tempo real"). Dados de escala_ocupacao (supabase/escala_ocupacao.sql): dias passados = ocupação
// oficial do PMS; hoje e os próximos = as reservas que o robô do PMS lê a cada ~30 min.
// Relê sozinho a cada 2 minutos com a aba visível e ao voltar para a aba, então o que o PMS mudar aparece logo depois
// da rodada do robô.
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

// o = quartos ocupados na noite, t = total de quartos, c = chegadas, s = saídas, h = hóspedes, f = de onde veio.
// Desde 14/12/2026 (balão com mais detalhes, supabase/escala_ocupacao_detalhe.sql): a/k = adultos/crianças,
// cm = café da manhã (hóspedes da noite anterior), p = quartos com reserva pendente, tp = ocupados por tipo,
// aa = quartos no mesmo dia da semana do ano passado, pk = quanto mudou nos últimos 7 dias,
// q = cada quarto com movimento no dia (n noite, e chegada, s saída, p pendente, b bloqueado).
export type OcupDia = {
  o: number; t: number; c: number; s: number; h: number; f: "oficial" | "reservas";
  a?: number; k?: number; cm?: number; p?: number; tp?: Record<string, number>; aa?: number; pk?: number; q?: Record<string, string>;
};
export type Ocupacao = {
  local: string; dias: Record<string, OcupDia>; lidoEm: string | null;
  // Total de quartos e os números dos quartos de cada tipo
  tipos: Record<string, number>; quartos: Record<string, string[]>;
};

// Locais da escala que são hotéis com PMS (o local é o nome da casa na grade do RH)
export const HOTEIS_COM_PMS = ["Filha da Lua", "Sempre Vivo"];
export const ehHotelComPms = (local: string) => HOTEIS_COM_PMS.includes(local);

const RELER_MS = 2 * 60 * 1000;

export function nivelOcupacao(pct: number) {
  return pct >= 70 ? "alta" : pct >= 40 ? "media" : "baixa";
}

export function textoOcupacao(o: OcupDia, lidoEm: string | null) {
  const pct = o.t ? Math.round((o.o / o.t) * 100) : 0;
  const partes = [`${o.o} de ${o.t} quartos ocupados (${pct}%)`];
  if (o.c) partes.push(`${o.c} ${o.c === 1 ? "chegada" : "chegadas"}`);
  if (o.s) partes.push(`${o.s} ${o.s === 1 ? "saída" : "saídas"}`);
  if (o.h) partes.push(`${o.h} ${o.h === 1 ? "hóspede" : "hóspedes"}`);
  const hora = lidoEm ? new Date(lidoEm).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  partes.push(o.f === "oficial" ? "ocupação oficial do PMS" : `reservas do PMS${hora ? ` (lidas em ${hora})` : ""}`);
  return partes.join(" · ");
}

// Ocupação do hotel do local escolhido nos dias da tela; null quando o local não é hotel ou a pessoa não pode ver
export function useOcupacao(supabase: SupabaseClient | undefined, local: string, dias: string[]): Ocupacao | null {
  const [porLocal, setPorLocal] = useState<Record<string, Record<string, OcupDia>>>({});
  const [cadastro, setCadastro] = useState<Record<string, { tipos: Record<string, number>; quartos: Record<string, string[]> }>>({});
  const [lidoEm, setLidoEm] = useState<string | null>(null);
  const de = dias[0] ?? "", ate = dias[dias.length - 1] ?? "";
  const ativo = !!supabase && ehHotelComPms(local) && !!de;
  const faixa = useRef({ de, ate });
  faixa.current = { de, ate };

  const ler = useCallback(async () => {
    const { de: d0, ate: d1 } = faixa.current;
    if (!supabase || !d0) return;
    const { data, error } = await supabase.rpc("escala_ocupacao", { p_de: d0, p_ate: d1 });
    if (error || !data) return;
    const r = data as { hoteis: { local: string; dias: Record<string, OcupDia>; tipos?: Record<string, number>; quartos?: Record<string, string[]> }[]; lido_em: string | null };
    // Junta com o que já foi lido: trocar de semana ou rolar o mês não apaga o cabeçalho enquanto lê
    setPorLocal((v) => {
      const n = { ...v };
      for (const h of r.hoteis) n[h.local] = { ...(n[h.local] ?? {}), ...h.dias };
      return n;
    });
    setCadastro((v) => {
      const n = { ...v };
      for (const h of r.hoteis) n[h.local] = { tipos: h.tipos ?? {}, quartos: h.quartos ?? {} };
      return n;
    });
    setLidoEm(r.lido_em);
  }, [supabase]);

  useEffect(() => {
    if (ativo) ler();
  }, [ativo, de, ate, ler]);

  useEffect(() => {
    if (!ativo) return;
    const t = setInterval(() => { if (!document.hidden) ler(); }, RELER_MS);
    const voltar = () => { if (!document.hidden) ler(); };
    document.addEventListener("visibilitychange", voltar);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", voltar); };
  }, [ativo, ler]);

  if (!ativo || !porLocal[local]) return null;
  return { local, dias: porLocal[local], lidoEm, tipos: cadastro[local]?.tipos ?? {}, quartos: cadastro[local]?.quartos ?? {} };
}
