// O que as funções da área devolvem (supabase/unidade_area.sql). Dia = "AAAA-MM-DD".

export type Periodo = {
  de: string; ate: string; total: number; servico: number; sem_servico: number; comida: number; bebida: number; outros: number;
  contas: number; pessoas: number; por_pessoa: number | null; dias_com_venda: number;
  completo: boolean; // falso = a casa ainda não vendia no começo do período: não compare
};
type NomePeriodo = "dia" | "dia_semana_passada" | "semana" | "semana_passada" | "mes" | "mes_passado";
export type Pendencia = { chave: string; bloco: string; grupo: "acao" | "vence" | "falta"; gravidade: "alta" | "atencao" | "info" | string; titulo: string; data: string | null };
export type PainelUnidade = {
  unidade: string; papel: string; gerada_em: string;
  dia: string; // o dia de venda que ainda corre: vira às 6h, então de madrugada ainda é ontem
  // nulo = quem está vendo não tem acesso às vendas
  vendas: (Record<NomePeriodo, Periodo> & { dia_aberto: boolean; primeira_venda: string | null; lida_em: string | null; dias: { dia: string; total: number; pessoas: number; antes_de_abrir: boolean }[] }) | null;
  escala: { dia: string; trabalham: number; folgam: number; setores: { setor: string; trabalham: number; folgam: number; primeira_entrada: string | null }[] };
  // só na leitura completa (sem p_leve)
  pendencias?: { acao: number; vence: number; falta: number; primeiras: Pendencia[] };
  feriado?: { dia: string; nome: string; esfera: string; dias: number } | null;
};

export type Garcom = { codigo: string; nome: string; valor: number; itens: number; atendimentos: number; por_atendimento: number | null; dias: number };
export type Produto = { codigo: string; nome: string; subgrupo: string | null; categoria: string | null; quantidade: number; valor: number };
export type Pagamento = { grupo: string; valor: number; vezes: number; formas: { forma: string; valor: number; vezes: number }[] };
export type VendasUnidade = {
  unidade: string; sem_caixa?: boolean; de: string; ate: string; dia_aberto: boolean; primeira_venda: string | null; lida_em: string | null;
  totais: { total: number; servico: number; sem_servico: number; comida: number; bebida: number; outros: number; descontos: number; cortesias: number; assinadas: number;
    itens_cancelados: number; contas: number; pessoas: number; dias: number; revisar: number; por_pessoa: number | null; por_conta: number | null };
  anterior: { de: string; ate: string; total: number | null; sem_servico: number | null; pessoas: number | null; dias: number; completo: boolean };
  dias: { dia: string; total: number; sem_servico: number; comida: number; bebida: number; contas: number; pessoas: number }[];
  pagamentos: Pagamento[]; // com os 10%
  produtos: Produto[]; produtos_total: number; // sem os 10%
  garcons: Garcom[]; // sem os 10%
};

export type NotaCompra = { chave: string; dia: string; fornecedor: string; do_grupo: boolean; valor: number; situacao: string | null; itens: number; tipo: string | null; categorias: Record<string, number>; pdf: boolean };
export type ComprasUnidade = { unidade: string; de: string; ate: string; total: number; categorias: { categoria: string; valor: number; notas: number }[]; notas: NotaCompra[] };
export type ItemNota = { item: number; descricao: string; categoria: string; grupo: string; quantidade: number; unidade: string; preco: number; valor: number };
