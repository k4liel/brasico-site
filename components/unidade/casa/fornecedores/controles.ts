import { diaMes, somarDias } from "@/lib/unidade/formato";
import { lerDinheiro } from "../../estoque/ContagemFechada";

// Fornecedores, despesas e padrões da franquia: os mesmos campos, tipos, etapas e situações das telas de João Pessoa (api_fornecedores, api_controles).
export type Fornecedor = {
  id: number; nome: string; papel: string | null; contato: string | null; escopo: string | null; contrato_ref: string | null; vencimento: string | null;
  responsavel_interno: string | null; situacao: "confirmado" | "pendente_confirmacao" | "historico"; observacao: string | null; origem: string | null; ativo: boolean;
};
export type Status = "aberto" | "em_andamento" | "concluido" | "cancelado";
export type Controle = {
  id: number; modulo: Modulo; tipo: string | null; colaborador_id: number | null; competencia: string | null; descricao: string; data: string | null; prazo: string | null;
  etapa: string | null; status: Status; responsavel: string; comprovante_ref: string | null; dados: Record<string, string | null>; pessoa: string | null; criado_em: string;
};
export type Modulo = keyof typeof MODULOS;
export const MODULOS = {
  administracao: { tipos: ["Despesa", "Reembolso", "Adiantamento", "Nota / recibo", "Pagamento", "Licença", "Seguro", "Renovação"], etapas: ["solicitação", "aprovação", "pagamento", "comprovação", "conciliação"] },
  franquia: { tipos: ["Manual / padrão", "Versão recebida", "Treinamento de padrão", "Auditoria", "Desvio", "Ação corretiva"], etapas: ["recebido", "treinado", "auditado", "corrigido"] },
};
export const STATUS: Record<Status, string> = { aberto: "Aberto", em_andamento: "Em andamento", concluido: "Concluído", cancelado: "Cancelado" };
export const SEM_DONO = "Responsável a definir pela unidade"; // o que o banco escreve quando ninguém foi escolhido

export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const pendente = (k: Controle) => k.status === "aberto" || k.status === "em_andamento";
export const valorDe = (k: Controle) => (k.dados?.valor ? lerDinheiro(String(k.dados.valor)) : null);
/** O mês da conta: a competência; sem ela, o do prazo, o da data ou o de quando foi lançada */
export function mesDe(k: Controle): string {
  const c = k.competencia?.trim() ?? "", br = c.match(/^(\d{1,2})\/(\d{4})$/);
  return /^\d{4}-\d{2}/.test(c) ? c.slice(0, 7) : br ? `${br[2]}-${br[1].padStart(2, "0")}` : (k.prazo ?? k.data ?? k.criado_em).slice(0, 7);
}
/** 05/01 depois de 05/12; 31/01 vira 28/02 */
export function maisUmMes(d: string): string {
  const [a, m, dia] = d.split("-").map(Number), ultimo = new Date(Date.UTC(a, m + 1, 0));
  return `${ultimo.toISOString().slice(0, 8)}${String(Math.min(dia, ultimo.getUTCDate())).padStart(2, "0")}`;
}
/** A etiqueta de um vencimento. `antes` = quantos dias antes começa a avisar. */
export function vence(d: string, hoje: string, antes: number): { s?: "atencao" | "grave"; texto: string } {
  const dia = `${diaMes(d)}${d.slice(0, 4) === hoje.slice(0, 4) ? "" : `/${d.slice(0, 4)}`}`;
  return d < hoje ? { s: "grave", texto: `Venceu ${dia}` } : { s: d <= somarDias(hoje, antes) ? "atencao" : undefined, texto: d === hoje ? "Vence hoje" : `Vence ${dia}` };
}
/** Os telefones escritos num texto livre, com DDD. Celular copiado do WhatsApp sem o 9 ganha o 9, senão a ligação não completa. */
export const telefones = (t: string | null) => [...(t ?? "").matchAll(/(?:\+?55[\s.-]*)?\(?\d{2}\)?[\s.-]*(?:9[\s.-]*)?\d{4}[\s.-]*\d{4}(?!\d)/g)].map(([x]) => {
  const n = x.replace(/\D/g, "").replace(/^55(?=\d{10})/, "");
  return /^\d{2}[6-9]\d{7}$/.test(n) ? `${n.slice(0, 2)}9${n.slice(2)}` : n;
});
