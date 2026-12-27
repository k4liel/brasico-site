import { diaMes, diasEntre, hojeFortaleza } from "@/lib/unidade/formato";
import { Etiqueta } from "../../ui";

// Os nomes, as situações e as opções são os das telas da Camila (rh-dp e pessoas): mudou lá, mude aqui.
export const ETAPAS: Record<string, string> = { admissao: "Admissão", integracao: "Integração", experiencia: "Experiência", acompanhamento: "Acompanhamento regular", desenvolvimento: "Desenvolvimento", desligamento: "Desligamento em andamento", encerrado: "Histórico encerrado" };
export const SITUACOES: Record<string, string> = { admissao_em_preparacao: "Admissão em preparação", ativo: "Ativo", afastado: "Afastado", desligamento_em_andamento: "Desligamento em andamento", desligado: "Desligado" };
export const DADO: Record<string, string> = { confirmado: "Confirmado", pendente_confirmacao: "Pendente de confirmação" };
export const GRUPOS: Record<string, string> = { salao: "Salão", bar: "Bar", cozinha: "Cozinha", hostess: "Hostess", asg: "ASG", vigia: "Vigia", caixa: "Caixa", lideranca: "Liderança" };
export const SETORES = ["Gerência", "Salão", "Bar", "Cozinha", "Serviços", "Caixa"];
export const VINCULOS = ["CLT", "PJ", "a definir"];
export const PASSO: Record<string, string> = { pendente: "Pendente", em_andamento: "Em andamento", pendente_confirmacao: "A confirmar", concluida: "Feito", nao_aplicavel: "Não se aplica" };

export type Pessoa = {
  id: number; nome: string; setor: string | null; cargo: string | null; vinculo: string; gestor: string | null; situacao_contratual: string; etapa: string;
  experiencia_fim: string | null; pendencias: number; proxima: { assunto: string; prazo: string | null } | null;
};
export type Passo = { ordem: number; etapa: string; status: string; data: string | null; evidencia: string | null; responsavel: string; observacao: string | null };
export type Cadastro = {
  id: number; nome: string; setor: string | null; cargo: string | null; vinculo: string; situacao_contratual: string; etapa: string; gestor: string | null; inicio_real: string | null; ctps_assinada_em: string | null;
  experiencia_fim: string | null; experiencia_prorrogacao_fim: string | null; documentacao_status: string | null; aso_status: string | null; observacoes: string | null; status_dado: string; grupo_funcao: string | null;
};
export type FichaPessoa = {
  colaborador: Cadastro; passos: Passo[];
  acoes: { id: number; assunto: string; responsavel: string; prazo: string | null; proxima_acao: string | null; status: string }[];
  documentos: { id: number; titulo: string; status: string; versao: number; arquivo_ref: string | null; assinado_em: string | null }[];
  checklists: { id: number; titulo: string; status: string }[];
  linha_do_tempo: { em: string; usuario: string; resumo: string }[];
};

/** Saiu da casa: continua no histórico, mas não se escolhe mais para nada novo */
export const saiu = (p: { situacao_contratual: string; etapa: string }) => p.situacao_contratual === "desligado" || p.etapa === "encerrado";
export const falta = (status: string) => status !== "concluida" && status !== "nao_aplicavel";

/** Em grupos por setor, na ordem da casa; setor de outro nome vai para o fim */
export function porSetor<T extends { setor: string | null }>(xs: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of xs) { const s = x.setor || "Sem setor"; m.set(s, [...(m.get(s) ?? []), x]); }
  const pos = (s: string) => SETORES.indexOf(s) + 1 || 99;
  return [...m].sort((a, b) => pos(a[0]) - pos(b[0]) || a[0].localeCompare(b[0]));
}

export function Prazo({ dia }: { dia: string | null | undefined }) {
  if (!dia) return null;
  const n = diasEntre(hojeFortaleza(), dia);
  return <Etiqueta s={n < 0 ? "grave" : n <= 7 ? "atencao" : undefined}>{n < 0 ? `Venceu ${diaMes(dia)}` : n === 0 ? "Hoje" : `Até ${diaMes(dia)}`}</Etiqueta>;
}

/** Um risco por passo da admissão: cheio = feito, claro = em andamento ou a confirmar, vazio = pendente */
export const Riscos = ({ passos }: { passos: { ordem: number; status: string }[] }) => (
  <span className="un-ps-riscos" role="img" aria-label={`${passos.filter((p) => !falta(p.status)).length} de ${passos.length} passos prontos`}>
    {passos.map((p) => <i key={p.ordem} data-s={!falta(p.status) ? "feito" : p.status === "pendente" ? undefined : "meio"} />)}
  </span>
);

/** Opções de um select; o valor guardado que não está na lista continua aparecendo, para não se perder ao gravar */
export function Opcoes({ de, atual, vazio }: { de: Record<string, string> | string[]; atual?: string | null; vazio?: boolean }) {
  const o = Array.isArray(de) ? de.map((x) => [x, x]) : Object.entries(de);
  return <>{vazio && <option value="">Escolher</option>}{atual && !o.some(([id]) => id === atual) && <option value={atual}>{atual.replaceAll("_", " ")}</option>}{o.map(([id, n]) => <option key={id} value={id}>{n[0].toUpperCase() + n.slice(1)}</option>)}</>;
}
