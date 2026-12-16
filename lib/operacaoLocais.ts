// Lugares com área de criação (o motor da Operação; supabase/operacao_hoteis.sql e operacao_joao_pessoa.sql) e o
// endereço de cada um: os hotéis em /hoteis/<hotel>/operacao e o restaurante de João Pessoa em
// /restaurantes/joao-pessoa (o mesmo que op_caminho no banco). Lugar novo: aqui, no banco, no menu (Topo.tsx),
// no middleware e em AREAS (AcessosSite.tsx).
export const LOCAIS_OPERACAO = ["filha-da-lua", "sempre-vivo", "joao-pessoa"] as const;

export const RESTAURANTES_OPERACAO = ["joao-pessoa"];
export const ehRestaurante = (local: string) => RESTAURANTES_OPERACAO.includes(local);
export const caminhoOperacao = (local: string, tela?: string) =>
  (ehRestaurante(local) ? `/restaurantes/${local}` : `/hoteis/${local}/operacao`) + (tela ? `/${tela}` : "");
