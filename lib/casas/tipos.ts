// O que a página Casas (/casas) recebe do banco e como as duas visões, Painel e Ficha completa, enxergam a casa.
// Os dados vêm prontos e já cortados pelo papel de quem pede: unidade_ficha('<casa>') e unidades_fichas_lista()
// (supabase/unidades_ficha.sql). Bloco que a pessoa não pode ver nem chega: por isso quase tudo aqui é opcional.

export type Grupo = "acao" | "vence" | "falta";

export type Pendencia = {
  chave: string; // a linha da ficha a que pertence (ver ficha.ts)
  grupo: Grupo;
  bloco: string;
  tipo: string;
  gravidade: "urgente" | "atencao" | "info";
  titulo: string;
  detalhe: string | null;
  quem_resolve: string | null;
  data: string | null;
  dias: number | null;
  empresa_toda?: boolean; // é da empresa inteira e aparece em mais de uma casa: não somar
};

export type OutraCasa = { id: string | null; nome: string; como: string; vende?: boolean; mesmo_cnpj?: boolean };

export type Dado = {
  campo: string; nome: string; valor: string | null;
  situacao: "ok" | "velho" | "falta" | "a_confirmar";
  fonte: string | null; conferido_em: string | null; quem_resolve: string | null; interno: boolean;
};

export type Licenca = {
  id?: number; nome: string; orgao?: string | null; situacao: string; validade: string | null; dias: number | null;
  numero?: string | null; detalhes?: string | null; emitido_em?: string | null; renovar_ate?: string | null; responsavel?: string | null;
  proxima_acao?: string | null; observacao?: string | null; arquivo?: string | null; exibir_no_local?: boolean; fonte: string | null; data: string | null;
  automatica?: boolean; empresa?: string | null; ordem?: number; empresa_toda?: boolean; raiz?: string;
};

export type Empresa = {
  cnpj: string; nome: string; apelido: string; fantasia: string | null; matriz: boolean; negocio: boolean;
  papeis: { papel: string; texto: string; a_confirmar: boolean }[];
  cadastro: { data: string; fonte: string; porte: string | null; socios: number | null; capital: number | null; endereco: string | null; natureza: string | null; situacao: string | null; aberta_em: string | null; atividade: string | null } | null;
  certificado: { validade: string; dias: number; vencido: boolean; proprio: boolean; so_guardado: boolean } | null;
  compartilhada_com: OutraCasa[];
};

export type Divida = {
  orgao: string; cnpj: string; da_casa: boolean; total: number; vencido: number; parcela_atrasada: number; a_vencer: number;
  parcelado_em_dia: number; sem_valor: number; lancamentos: number; desatualizada: boolean; fonte: string | null; data: string | null;
};

export type Federal =
  | { lida: false; motivo: string }
  | {
      lida: true; total: number; vencido: number; a_vencer: number; em_discussao?: number; debitos: number; data: string; fonte: string; desatualizada: boolean; emitido_em?: string | null;
      simples_recente?: { meses: number; valor: number } | null; // meses do Simples em aberto (risco de sair do regime)
      por_imposto: { nome: string; total: number }[];
      parcelamentos: { em_dia: number; com_atraso: number; parcelas_atrasadas: number; valor_atrasado: number; valor_em_dia: number; maior_atraso?: number } | null;
      divida_ativa: { inscricoes: number; na_justica: number; negociacoes: number } | null;
      rescindidos?: string[]; // dia em que a Receita rescindiu um parcelamento do Simples (últimos 120 dias)
      mensagens?: { id: string | number; assunto: string; enviada: string | null; ciencia: string | null }[]; // caixa postal, sem ler e que pedem ação
      certidao: { tipo: string; validade: string | null; vencida: boolean } | null;
      divergencia_inss?: number | null;
    };

export type EmpresaFiscal = {
  raiz: string; nome: string; apelido: string; cnpjs_da_casa: string[]; compartilhada_com: OutraCasa[];
  regime: { nome: string | null; desde: string | null; situacao: string; fonte: string | null; data: string | null } | null;
  federal: Federal; dividas: Divida[];
  alertas: { orgao: string; nivel: string; titulo: string; detalhe: string | null; fonte: string | null; data: string | null }[];
};

export type Convencao = {
  registro: string; aditivos: string[]; nome: string; inicio: string; fim: string; dias: number; vencida: boolean; data_base: string | null;
  regra_feriado: string | null; dia_categoria: { dia: string; nome: string } | null; sindicato: string | null; situacao: string; fonte: string | null; data: string | null;
};

export type Feriado = { dia: string; nome: string; esfera: string; lei: string };

export type Ficha = {
  unidade: string;
  papel: "administrador" | "equipe_central" | "franqueado" | "gerente" | "funcionario";
  gerada_em: string;
  blocos: string[];
  avisos: { bloco: string; texto: string; detalhe?: string }[];
  cadastro?: {
    id: string; nome: string; nome_curto: string; cidade: string; uf: string; partes: string[]; tipo: "propria" | "franqueada";
    situacao: "aberta" | "abrindo" | "encerrada"; aberta_em: string | null; encerrada_em: string | null; anotacao?: string | null;
    endereco: { texto: string | null; situacao: string; fonte: string | null; data: string | null } | null;
    organizacao: { id: string; nome: string; tipo: string } | null; franqueadora: { id: string; nome: string } | null;
  };
  empresas?: Empresa[];
  fiscal?: {
    empresas: EmpresaFiscal[];
    certidoes: Licenca[];
    notas_compra: { mes: { notas: number; valor: number }; mes_passado: { notas: number; valor: number }; ultima: string | null; fonte: string } | null;
  };
  licencas?: { lista: Licenca[]; onde_se_edita: "ficha" | "pagina_da_unidade"; aviso: string | null };
  dados?: Dado[];
  convencao?: { situacao: "confirmado" | "a_confirmar" | "falta"; texto: string | null; lista: Convencao[] };
  feriados?: { cidade: string; proximo: { dia: string; dias: number; nome: string; esfera: string } | null; lista: Feriado[]; ate: string };
  equipe?: {
    total: number; com_ponto: number; sem_ponto: number; registro_lido: boolean; sem_registro: number | null; escala_ate: string | null; fonte: string; data: string;
    setores: { setor: string; pessoas: number }[]; lideres: { nome: string; onde: string }[];
    pessoas?: { nome: string; cargo: string | null; setor: string; bate_ponto: boolean; registrada: boolean | string | null }[];
  };
  vendas?: {
    mes: string; hoje: string;
    meses?: { mes: string; restaurante: number | null; hotel: number | null; dias: number | null; parcial: boolean }[];
    restaurante: {
      origem: "caixa" | "caixa_do_hotel"; fonte: string; lida_em: string | null; primeira_venda: string | null;
      mes: { total: number; ate_ontem: number; contas: number | null; pessoas: number | null; dias_com_venda: number; dias_fechados?: number; media_dia?: number | null };
      hoje: { total: number; contas: number | null } | null;
      mes_passado: { total: number; contas: number | null; pessoas: number | null; dias_com_venda: number; media_dia?: number | null } | null;
      com_nota_fiscal?: { mes: number | null; mes_passado: number | null } | null; // só o caixa do hotel (Sempre Vivo)
      ultimo_dia: { dia: string; total: number; dias_atras: number } | null;
    } | null;
    hotel: {
      fonte: string;
      mes: { ate: string; receita: number; diarias: number; ocupacao: number; diaria_media: number } | null;
      mes_passado: { ate: string; receita: number; diarias: number; ocupacao: number; diaria_media: number } | null;
      agora: { quartos: number; ocupados: number; livres: number; bloqueados: number; chegadas: number; saidas: number; ocupacao: number; lida_em: string } | null;
    } | null;
  };
  avaliacoes?: {
    sites: { site: string; nome: string; sobre: string | null; nota: number | null; de: number; avaliacoes: number | null; posicao: string | null; endereco: string | null; lida_em: string | null; desatualizada: boolean }[];
    falta: string[];
  };
  menus?: { instagram: string | null; endereco: string | null; ativos: number; lista: { codigo: string; titulo: string; formato: string | null; paginas: number | null; situacao: string; atualizado_em: string }[] };
  sistemas?: { sistema: string; nome: string; situacao: "funcionando" | "parado" | "manual" | "nao_tem"; texto: string; ultima_leitura: string | null }[];
  pendencias?: Pendencia[];
};

// Uma casa na faixa do topo (unidades_fichas_lista)
export type CasaResumo = {
  id: string; nome: string; nome_curto: string; cidade: string; uf: string; partes: string[]; situacao: string; papel: string;
  equipe?: number; pendencias?: number; urgentes?: number; contagem?: Record<Grupo, number>;
  vendas_mes?: { restaurante: number | null; hotel: number | null; total: number; dias?: number | null; media_dia_restaurante?: number | null };
  proxima_validade?: { nome: string; data: string; dias: number } | null;
};

// ---------- o que as telas usam ----------

// Os mesmos capítulos nas duas visões: clicar num bloco do Painel abre o capítulo de mesmo nome na Ficha completa
export type Capitulo = "identidade" | "empresa" | "fiscal" | "licencas" | "equipe" | "vendas" | "funciona" | "convencao" | "presenca" | "sistemas";
export const CAPITULOS: { id: Capitulo; nome: string }[] = [
  { id: "identidade", nome: "Identidade" },
  { id: "empresa", nome: "Empresa e sócios" },
  { id: "fiscal", nome: "Situação fiscal" },
  { id: "licencas", nome: "Licenças e prazos" },
  { id: "equipe", nome: "Equipe" },
  { id: "vendas", nome: "Vendas" },
  { id: "funciona", nome: "Como funciona" },
  { id: "convencao", nome: "Convenção e feriados" },
  { id: "presenca", nome: "Avaliações e menus" },
  { id: "sistemas", nome: "Sistemas ligados" },
];

// acao, vence e falta vêm sempre de uma pendência do banco; ok = conferido; info = só consulta (não entra na conta)
export type SituacaoLinha = Grupo | "ok" | "info";
export const NOME_SITUACAO: Record<Grupo | "ok", string> = { acao: "Pede ação", vence: "Vence em breve", falta: "Falta ou confirmar", ok: "Em dia" };

export type Linha = {
  id: string; // a chave das pendências; linha sem pendência usa o mesmo formato
  capitulo: Capitulo;
  secao?: string; // título pequeno dentro do capítulo (ex.: o nome da empresa, "Licenças da casa")
  rotulo: string;
  valor: string | null;
  detalhe: string | null; // o que fazer e o que é preciso saber
  mais?: string | null; // o resto, em letra menor: órgão, número, observações
  situacao: SituacaoLinha;
  etiqueta: string | null; // palavra curta da situação: "vencido", "falta", "confirmar", "atualizar", "em andamento", "parado"…
  quem: string | null;
  fonte: string | null;
  data: string | null; // quando foi conferido ou lido (AAAA-MM-DD)
  ate: string | null; // validade (AAAA-MM-DD)
  copiar?: string; // o que o botão de copiar leva (CNPJ, inscrição)
  link?: string; // página do Brasico ou site onde aquilo vive
  campo?: string; // dado digitado: administrador edita aqui
  licencaId?: number; // licença ou certidão digitada: administrador edita aqui
  interno?: boolean; // só administrador e equipe central veem
  empresaToda?: boolean;
  pendencias: Pendencia[];
};

export type Prazo = { id: string; capitulo: Capitulo; nome: string; data: string; dias: number; tipo: "validade" | "renovar" | "feriado"; vencido: boolean; perto: boolean; quem: string | null; nota?: string };
