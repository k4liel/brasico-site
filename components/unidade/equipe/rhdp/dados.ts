import type { Leitura } from "../../contexto";
import { useParte } from "../../area";

// Os assuntos de RH e DP são os da Camila (telas rh-dp e rotinas-dp): mesmos códigos, tipos, etapas e campos.
// Despesas e contratos (administracao), franquia e treinamentos moram em outras partes da área.
export type Controle = {
  id: number; modulo: string; tipo: string | null; colaborador_id: number | null; pessoa: string | null; competencia: string | null; descricao: string; data: string | null; prazo: string | null;
  etapa: string | null; status: "aberto" | "em_andamento" | "concluido" | "cancelado"; responsavel: string; comprovante_ref: string | null; dados: Record<string, unknown> | null; criado_por: string | null; criado_em: string; atualizado_em: string;
};
export type Acao = {
  id: number; tipo: string; modulo: string; assunto: string; descricao: string | null; colaborador_id: number | null; pessoa: string | null; setor: string | null; responsavel: string; prazo: string | null;
  status: "aberta" | "em_andamento" | "aguardando" | "concluida" | "cancelada"; proxima_acao: string | null; evidencia: string | null; origem: string | null; atualizado_em: string; concluida_em: string | null; concluida_por: string | null;
};
export type Pessoa = { id: number; nome: string; situacao_contratual: string; etapa: string };

/** `prova`: o banco só conclui com comprovante */
type Modulo = { nome: string; tipos: string[]; etapas: string[]; dados: string[]; aviso: string; prova?: boolean };
export const MODULOS: Record<string, Modulo> = {
  jornada: { nome: "Jornada", tipos: ["Troca de escala", "Correção de ponto", "Hora extra realizada", "Ausência", "Justificativa", "Encaminhamento de atestado", "Conferência e envio ao DP"], etapas: ["registrado", "conferido", "enviado ao DP", "tratado pelo DP"], dados: ["escala_referencia", "horario_original", "horario_informado"], aviso: "A escala prevista não é o ponto. O registro original fica como está." },
  beneficios: { nome: "Benefícios", tipos: ["Vale-transporte", "Passagem de viagem", "Transporte excepcional", "Refeição no local", "Vale-alimentação", "Vale-refeição", "Plano odontológico"], etapas: ["solicitado", "regra conferida", "fornecido", "comprovado"], dados: ["regra_aplicavel", "quantidade", "valor"], aviso: "Nada é descontado sozinho. Quem calcula a parte do colaborador é o DP.", prova: true },
  folha: { nome: "Folha e pagamentos", tipos: ["Fechamento de competência", "Adiantamento", "Reembolso", "Diária / serviço eventual", "Gorjetas", "Encargos / guias"], etapas: ["solicitação", "conferência", "aprovação", "pagamento", "comprovação", "conciliação"], dados: ["valor", "versao_folha", "divergencias"], aviso: "A folha oficial fica com o DP. Guia emitida não comprova pagamento.", prova: true },
  ferias: { nome: "Férias", tipos: ["Programação de férias"], etapas: ["solicitado", "validado pelo DP", "aprovado", "aviso entregue", "pago", "retorno"], dados: ["periodo_aquisitivo", "inicio", "fim", "cobertura"], aviso: "O aviso e o recibo são do DP. Marcar na escala não basta para as férias começarem." },
  afastamentos: { nome: "Afastamentos", tipos: ["Atestado", "Afastamento", "Retorno"], etapas: ["recebido", "encaminhado ao DP", "analisado"], dados: ["periodo"], aviso: "Só o período e o encaminhamento. O atestado fica na pasta restrita." },
  uniformes: { nome: "Uniformes", tipos: ["Entrega inicial", "Reposição", "Troca", "Devolução"], etapas: ["registrado", "entregue", "conferido"], dados: ["peca", "tamanho", "quantidade", "condicao"], aviso: "Entrega ou devolução de uniforme não autoriza desconto." },
  epi: { nome: "EPI", tipos: ["Fornecimento", "Reposição", "Devolução"], etapas: ["indicado por SST", "entregue com orientação", "reposição prevista"], dados: ["equipamento", "modelo", "ca", "indicacao_tecnica", "orientacao", "reposicao_prevista"], aviso: "EPI é indicado por SST, gratuito e separado do uniforme." },
  sst: { nome: "Saúde e segurança", tipos: ["PGR", "PCMSO", "ASO", "Laudo", "Treinamento de SST", "Medida preventiva", "Ergonomia", "Acidente / incidente", "Protocolo de SST", "Ação corretiva"], etapas: ["solicitado", "emitido pelo responsável técnico", "implementado", "verificado"], dados: ["prestador", "validade", "documento_ref"], aviso: "Quem emite ASO, laudo, PGR e PCMSO é o profissional habilitado. Prontuário não fica com a gerência." },
  desligamentos: { nome: "Desligamentos", tipos: ["Desligamento"], etapas: ["solicitado", "aprovado", "verificações do DP", "comunicado", "documentos oficiais", "pago", "devoluções", "acessos encerrados", "encerrado"], dados: ["motivo_proposto", "ultimo_dia", "bens_pendentes"], aviso: "O pagamento nunca depende da devolução de bens. A situação da pessoa se muda na ficha dela." },
};
const CAMPOS: Record<string, string> = {
  escala_referencia: "Escala de referência", horario_original: "Horário original", horario_informado: "Horário informado", regra_aplicavel: "Regra aplicável", valor: "Valor (R$)", versao_folha: "Versão da folha", divergencias: "Divergências",
  periodo_aquisitivo: "Período aquisitivo", inicio: "Início", cobertura: "Quem cobre", periodo: "Período", peca: "Peça", condicao: "Condição", ca: "CA", indicacao_tecnica: "Indicação técnica", orientacao: "Orientação",
  reposicao_prevista: "Reposição prevista", documento_ref: "Onde está o documento", ultimo_dia: "Último dia",
};
export const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const campo = (c: string) => CAMPOS[c] ?? maiuscula(c.replace(/_/g, " "));

/** Assuntos das ações, também os da Camila (nem todos são assuntos de registro) */
export const ASSUNTOS: Record<string, string> = { admissao: "Admissões", sst: "SST e exames", beneficios: "Benefícios", folha: "Folha e pagamentos", jornada: "Jornada", documentos: "Documentos", administracao: "Administração", franquia: "Franquia", checklists: "Checklists", desenvolvimento: "Desenvolvimento", geral: "Geral" };
export const SITUACAO: Record<string, string> = { aberta: "Aberta", em_andamento: "Em andamento", aguardando: "Aguardando terceiros", concluido: "Concluído", concluida: "Concluída", cancelado: "Cancelado", cancelada: "Cancelada" };

/** O que o banco grava quando o responsável fica em branco vira branco de novo na tela */
export const responsavel = (r = "") => (r === "Responsável a definir pela unidade" ? "" : r);
export const encerrado = (s: string) => /^(conclu|cancel)/.test(s);
export const nulo = (s: string) => s.trim() || null;

/** Os registros de todos os assuntos numa leitura só. O banco lê um assunto por vez; a lista é fixa, então o número de hooks também. */
export function useControles(): Leitura<Controle[]> & { relerUm: (modulo: string) => void } {
  const ids = Object.keys(MODULOS);
  const ls = ids.map((modulo) => useParte<Controle[]>("api_controles", { modulo }));
  return {
    dados: ls.every((l) => l.dados) ? ls.flatMap((l) => l.dados!) : undefined, erro: ls.find((l) => l.erro)?.erro, lendo: ls.some((l) => l.lendo),
    reler: () => ls.forEach((l) => l.reler()), relerUm: (m) => ls[ids.indexOf(m)]?.reler(),
  };
}
