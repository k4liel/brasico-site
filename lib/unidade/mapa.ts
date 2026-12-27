// O mapa da área da unidade (21/12/2026): 6 setores e 21 partes. Os códigos vão no endereço
// (/unidade/joao-pessoa/estoque/contagem) e circulam no WhatsApp: não mude; se juntar partes, ponha o antigo em APELIDOS.
// Parte nova: some aqui e o componente em components/unidade/Unidade.tsx (TELAS).

export type Parte = {
  id: string; nome: string; frase: string;
  // Quem abre, além de administrador, equipe central e dono da franquia (que abrem tudo):
  //   gerente (o normal) · contagem = gerente e quem conta (chefes) · todos = qualquer um da casa · dinheiro = nem o gerente · admin = só administrador, na porta da Brasico
  quem?: "contagem" | "todos" | "dinheiro" | "admin";
};
export type Setor = { id: string; nome: string; curto?: string; icone: string; partes: Parte[] };

export const SETORES: Setor[] = [
  { id: "dia", nome: "Dia a dia", icone: "M3 11l9-7 9 7v9H3zM9 20v-6h6v6", partes: [
    { id: "hoje", nome: "Hoje", frase: "A casa num olhar", quem: "todos" },
    { id: "checklists", nome: "Checklists", frase: "Abertura, fechamento, semana e mês" },
    { id: "pendencias", nome: "Pendências", frase: "O que falta resolver na casa" },
  ] },
  { id: "vendas", nome: "Vendas", icone: "M4 19V10M10 19V5M16 19v-7M22 19H2", partes: [
    { id: "resumo", nome: "Resumo", frase: "Quanto vendeu e como pagaram" },
    { id: "garcons", nome: "Garçons", frase: "O ranking de vendas" },
    { id: "produtos", nome: "Mais vendidos", frase: "O que sai da cozinha e do bar" },
  ] },
  { id: "estoque", nome: "Estoque e CMV", curto: "Estoque", icone: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10", partes: [
    { id: "contagem", nome: "Contagem", frase: "Cozinha e bar, pelo celular", quem: "contagem" },
    { id: "itens", nome: "Estoque", frase: "O que a casa tem e a lista de insumos", quem: "contagem" },
    { id: "compras", nome: "Notas de compra", frase: "O que entrou, por fornecedor", quem: "dinheiro" },
    { id: "perdas", nome: "Perdas", frase: "O que quebrou, venceu ou voltou", quem: "contagem" },
    { id: "cmv", nome: "CMV do mês", frase: "Quanto custou a comida e a bebida vendidas", quem: "dinheiro" },
  ] },
  { id: "equipe", nome: "Equipe", icone: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16.5 4.5a3.2 3.2 0 0 1 0 6M18.5 14.8c1.7.8 2.7 2.6 3 5.2", partes: [
    { id: "escala", nome: "Escala", frase: "Quem trabalha em cada dia" },
    { id: "pessoas", nome: "Pessoas", frase: "Uma ficha para cada um, da admissão em diante" },
    { id: "rh-dp", nome: "RH e DP", frase: "Jornada, benefícios, folha, férias e segurança" },
    { id: "desenvolvimento", nome: "Desenvolvimento", frase: "Feedbacks, avaliações e treinamentos" },
    { id: "acessos", nome: "Acessos", frase: "Quem entra na área da unidade e o que cada um faz", quem: "admin" },
  ] },
  { id: "casa", nome: "A casa", icone: "M4 21V9l8-5 8 5v12M4 21h16M9 21v-5h6v5M9 11h.01M15 11h.01", partes: [
    { id: "ficha", nome: "Ficha e licenças", frase: "Empresa, horário, licenças e certidões" },
    { id: "utensilios", nome: "Utensílios e equipamentos", frase: "O que a casa tem, com foto", quem: "contagem" },
    { id: "fornecedores", nome: "Fornecedores e contratos", frase: "Prestadores, contas fixas e comprovantes" },
  ] },
  { id: "documentos", nome: "Documentos", icone: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", partes: [
    { id: "modelos", nome: "Modelos e assinados", frase: "Os papéis da casa, prontos para preencher" },
    { id: "franquia", nome: "Franquia e guia", frase: "Os padrões da marca e como fazer cada processo" },
  ] },
];

export const CASAS_DA_AREA: Record<string, { nome: string; cidade: string; escala: string }> = {
  "joao-pessoa": { nome: "Cicchetti", cidade: "João Pessoa", escala: "cicchetti-joao-pessoa" }, // escala = código em lib/escala/casas.ts
};

// "setor/parte" antigo → novo
const APELIDOS: Record<string, string> = { "dia/painel": "dia/hoje", "dia/rotina": "dia/hoje", "vendas/pagamentos": "vendas/resumo", "casa/licencas": "casa/ficha", "casa/inventario": "casa/utensilios" };

export type Onde = { casa: string; setor: string; parte: string };

/** Quem está vendo: o papel na casa e as áreas em que conta o estoque (unidade_quem_sou). O banco decide o que cada um lê; aqui só some da tela o que não é da pessoa. */
export type Quem = { papel: string; conta: string[] };
function abre(p: Parte, q: Quem, porta: "brasico" | "franquia") {
  if (p.quem === "admin") return q.papel === "administrador" && porta === "brasico";
  if (["administrador", "equipe_central", "franqueado"].includes(q.papel) || p.quem === "todos") return true;
  return q.papel === "gerente" ? p.quem !== "dinheiro" : q.conta.length > 0 && p.quem === "contagem";
}
export const setoresDe = (q: Quem, porta: "brasico" | "franquia"): Setor[] =>
  SETORES.map((s) => ({ ...s, partes: s.partes.filter((p) => abre(p, q, porta)) })).filter((s) => s.partes.length);

/** Endereço errado, pela metade ou de uma parte que a pessoa não abre vira a primeira parte do setor (ou da área). */
export function acertar(casa: string, setor?: string | null, parte?: string | null, setores: Setor[] = SETORES): Onde {
  const [s, p] = (APELIDOS[`${setor}/${parte}`] ?? `${setor ?? ""}/${parte ?? ""}`).split("/");
  const st = setores.find((x) => x.id === s) ?? setores[0];
  const pt = st.partes.find((x) => x.id === p) ?? st.partes[0];
  return { casa, setor: st.id, parte: pt.id };
}
export const endereco = (o: Onde) => `/unidade/${o.casa}/${o.setor}/${o.parte}`;
export const setorDe = (id: string) => SETORES.find((s) => s.id === id)!;
export const parteDe = (o: Onde) => setorDe(o.setor).partes.find((p) => p.id === o.parte)!;
