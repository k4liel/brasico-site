// O mapa da área da unidade (21/12/2026): 6 setores e 20 partes. Os códigos vão no endereço
// (/unidade/joao-pessoa/estoque/contagem) e circulam no WhatsApp: não mude; se juntar partes, ponha o antigo em APELIDOS.
// Parte nova: some aqui e o componente em components/unidade/Unidade.tsx (TELAS).

export type Parte = {
  id: string; nome: string; frase: string;
  // Ainda sem tela: o que vai ter aqui, em frases curtas
  breve?: string[];
  // Enquanto isso, a tela da Camila que cuida disso (/restaurantes/joao-pessoa/<slug>), só na porta da Brasico
  hoje?: { slug: string; nome: string };
};
export type Setor = { id: string; nome: string; curto?: string; icone: string; partes: Parte[] };

export const SETORES: Setor[] = [
  { id: "dia", nome: "Dia a dia", icone: "M3 11l9-7 9 7v9H3zM9 20v-6h6v6", partes: [
    { id: "hoje", nome: "Hoje", frase: "A casa num olhar" },
    { id: "checklists", nome: "Checklists", frase: "Abertura, fechamento, semana e mês",
      breve: ["Os checklists de abertura e de fechamento, para marcar no celular", "Os da semana e do mês, com quem fez e a que horas", "O que ficou por fazer aparece em Hoje"], hoje: { slug: "administrativo", nome: "Rotinas administrativas" } },
    { id: "pendencias", nome: "Pendências", frase: "O que falta resolver na casa" },
  ] },
  { id: "vendas", nome: "Vendas", icone: "M4 19V10M10 19V5M16 19v-7M22 19H2", partes: [
    { id: "resumo", nome: "Resumo", frase: "Quanto vendeu e como pagaram" },
    { id: "garcons", nome: "Garçons", frase: "O ranking de vendas" },
    { id: "produtos", nome: "Mais vendidos", frase: "O que sai da cozinha e do bar" },
  ] },
  { id: "estoque", nome: "Estoque e CMV", curto: "Estoque", icone: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10", partes: [
    { id: "contagem", nome: "Contagem", frase: "Cozinha e bar, pelo celular",
      breve: ["O chefe de cozinha e o chefe de bar contam pelo celular", "Item em branco é item que falta contar; zero é zero", "A primeira contagem é entre 1 e 5 de janeiro"] },
    { id: "itens", nome: "Estoque", frase: "O que a casa tem e a lista de insumos",
      breve: ["O que sobrou na última contagem, por lugar", "A lista de insumos que se conta, com o último preço de compra"] },
    { id: "compras", nome: "Notas de compra", frase: "O que entrou, por fornecedor" },
    { id: "perdas", nome: "Perdas", frase: "O que quebrou, venceu ou voltou",
      breve: ["Lançar na hora o que quebrou, venceu ou voltou da mesa", "Refeição da equipe à parte, para não virar perda"] },
    { id: "cmv", nome: "CMV do mês", frase: "Quanto custou a comida e a bebida vendidas",
      breve: ["A conta aberta: o que tinha, o que entrou e o que sobrou", "Separado em cozinha e bar", "O primeiro CMV fecha com a contagem do começo de fevereiro"] },
  ] },
  { id: "equipe", nome: "Equipe", icone: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16.5 4.5a3.2 3.2 0 0 1 0 6M18.5 14.8c1.7.8 2.7 2.6 3 5.2", partes: [
    { id: "escala", nome: "Escala", frase: "Quem trabalha em cada dia" },
    { id: "pessoas", nome: "Pessoas", frase: "Uma ficha para cada um, da admissão em diante",
      breve: ["Uma ficha só por pessoa: admissão, documentos, férias, uniformes e histórico", "As vagas abertas e em que passo está cada admissão"], hoje: { slug: "rh-dp", nome: "RH e DP" } },
    { id: "rh-dp", nome: "RH e DP", frase: "Jornada, benefícios, folha, férias e segurança",
      breve: ["Faltas e atestados, benefícios, uniformes, folha, férias, desligamentos e segurança do trabalho", "Tudo numa lista, com filtro por assunto"], hoje: { slug: "rh-dp", nome: "RH e DP" } },
    { id: "desenvolvimento", nome: "Desenvolvimento", frase: "Feedbacks, avaliações e treinamentos",
      breve: ["Feedback quinzenal, avaliações, planos e treinamentos de cada pessoa"], hoje: { slug: "pessoas", nome: "Gestão de pessoas" } },
  ] },
  { id: "casa", nome: "A casa", icone: "M4 21V9l8-5 8 5v12M4 21h16M9 21v-5h6v5M9 11h.01M15 11h.01", partes: [
    { id: "ficha", nome: "Ficha e licenças", frase: "Empresa, horário, licenças e certidões" },
    { id: "utensilios", nome: "Utensílios e equipamentos", frase: "O que a casa tem, com foto",
      breve: ["Cada utensílio e equipamento com foto, descrição, categoria e quantidade", "A lista começa com o que já veio nas notas de compra"] },
    { id: "fornecedores", nome: "Fornecedores e contratos", frase: "Prestadores, contas fixas e comprovantes",
      breve: ["Prestadores e contatos da casa", "Contratos e contas fixas, com vencimento e comprovante"], hoje: { slug: "administrativo", nome: "Rotinas administrativas" } },
  ] },
  { id: "documentos", nome: "Documentos", icone: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6", partes: [
    { id: "modelos", nome: "Modelos e assinados", frase: "Os papéis da casa, prontos para preencher",
      breve: ["Os 44 modelos, por assunto", "Os preenchidos e assinados, ligados à ficha da pessoa"], hoje: { slug: "documentos", nome: "Documentos e modelos" } },
    { id: "franquia", nome: "Franquia e guia", frase: "Os padrões da marca e como fazer cada processo",
      breve: ["Os manuais e os padrões da marca", "O passo a passo de cada processo da casa"], hoje: { slug: "guia", nome: "Guia da abertura" } },
  ] },
];

export const CASAS_DA_AREA: Record<string, { nome: string; cidade: string; escala: string }> = {
  "joao-pessoa": { nome: "Cicchetti", cidade: "João Pessoa", escala: "cicchetti-joao-pessoa" }, // escala = código em lib/escala/casas.ts
};

// "setor/parte" antigo → novo
const APELIDOS: Record<string, string> = { "dia/painel": "dia/hoje", "dia/rotina": "dia/hoje", "vendas/pagamentos": "vendas/resumo", "casa/licencas": "casa/ficha", "casa/inventario": "casa/utensilios" };

export type Onde = { casa: string; setor: string; parte: string };

/** Endereço errado ou pela metade vira a primeira parte do setor (ou da área). */
export function acertar(casa: string, setor?: string | null, parte?: string | null): Onde {
  const [s, p] = (APELIDOS[`${setor}/${parte}`] ?? `${setor ?? ""}/${parte ?? ""}`).split("/");
  const st = SETORES.find((x) => x.id === s) ?? SETORES[0];
  const pt = st.partes.find((x) => x.id === p) ?? st.partes[0];
  return { casa, setor: st.id, parte: pt.id };
}
export const endereco = (o: Onde) => `/unidade/${o.casa}/${o.setor}/${o.parte}`;
export const setorDe = (id: string) => SETORES.find((s) => s.id === id)!;
export const parteDe = (o: Onde) => setorDe(o.setor).partes.find((p) => p.id === o.parte)!;
