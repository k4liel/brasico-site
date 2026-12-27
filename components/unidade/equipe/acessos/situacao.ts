import type { Acesso } from "@/lib/unidade/acessos";
import { diaMes, hojeFortaleza, horaDe, somarDias } from "@/lib/unidade/formato";

const noDia = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 10); // o dia em Fortaleza
/** 20/12, ou 20/12/2025 quando é de outro ano. Aceita dia ou momento. */
export const diaDe = (d: string) => { const dia = d.length > 10 ? noDia(d) : d, ano = dia.slice(0, 4); return ano === hojeFortaleza().slice(0, 4) ? diaMes(dia) : `${diaMes(dia)}/${ano}`; };

export function situacao(a: Acesso): { texto: string; cor?: "ok" | "atencao" } {
  if (a.tipo === "cortado") return { texto: "Sem acesso" };
  if (a.entrou_em) {
    const dia = noDia(a.entrou_em), hoje = hojeFortaleza();
    return { cor: "ok", texto: dia === hoje ? `Entrou hoje, ${horaDe(a.entrou_em)}` : dia === somarDias(hoje, -1) ? "Entrou ontem" : `Entrou em ${diaDe(dia)}` };
  }
  if (a.senha) return { cor: "atencao", texto: "Nunca entrou" };
  return { cor: "atencao", texto: a.link_ate ? "Aguardando criar a senha" : "O link venceu" };
}
