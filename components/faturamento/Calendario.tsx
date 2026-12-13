"use client";

import type { ReactNode } from "react";
import { diasNoMes, diaSemana } from "@/lib/totvs-painel";

// Calendário do mês (prévia B escolhida pelo dono em 13/12/2026): cada dia é um quadradinho
// com a cor proporcional ao valor (intensidade 0 a 1) e clicar escolhe o dia.

const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export type DiaCal = {
  intensidade: number;   // 0 a 1; 0 = sem valor
  topo?: ReactNode;      // linha principal (valor)
  base?: ReactNode;      // linha de baixo (pessoas, %)
  previsto?: boolean;    // dia futuro com reservas (tracejado)
  titulo?: string;       // texto ao passar o mouse
  clicavel?: boolean;
};

export default function Calendario({ mes, hoje, escolhido, onEscolher, dia, tom = "ouro" }: {
  mes: string;
  hoje: string;
  escolhido: string | null;
  onEscolher: (dia: string) => void;
  dia: (dia: string) => DiaCal | null;
  tom?: "ouro" | "azul";
}) {
  const n = diasNoMes(mes);
  const vazios = diaSemana(`${mes}-01`);
  return (
    <div className={`fa-cal fa-cal-${tom}`} role="grid" aria-label="Calendário do mês">
      {SEM.map((s) => <span key={s} className="fa-cal-sem" role="columnheader">{s}</span>)}
      {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} aria-hidden="true" />)}
      {Array.from({ length: n }, (_, i) => {
        const d = `${mes}-${String(i + 1).padStart(2, "0")}`;
        const info = dia(d);
        const nivel = info && info.intensidade > 0 ? Math.min(5, Math.max(1, Math.ceil(info.intensidade * 5))) : 0;
        const clicavel = !!info && info.clicavel !== false;
        const classes = ["fa-cal-dia", `n${nivel}`, info?.previsto ? "previsto" : "", d === escolhido ? "on" : "", d === hoje ? "hoje" : "", clicavel ? "" : "parado"]
          .filter(Boolean).join(" ");
        return (
          <button key={d} type="button" role="gridcell" className={classes} disabled={!clicavel} title={info?.titulo}
            onClick={() => clicavel && onEscolher(d)} aria-pressed={d === escolhido}>
            <span className="fa-cal-n">{i + 1}{d === hoje && <em>hoje</em>}</span>
            {info?.topo != null && <b>{info.topo}</b>}
            {info?.base != null && <small>{info.base}</small>}
          </button>
        );
      })}
    </div>
  );
}
