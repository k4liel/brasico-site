// O que a convenção coletiva de cada cidade pede na escala (30/12/2026). Quem muda de convenção muda só esta tabela: as
// contas ficam em regras.ts. Estudo, cláusulas e o que falta confirmar: privado/multiunidade/etapa2-regras-por-convencao.md.
// Só dados, sem importar nada (os testes rodam este arquivo direto no node).

export type Convencao = {
  cidade: string; registro: string;
  ate: string | null;                 // fim da vigência: não vale sozinha depois disso (CLT, art. 614, § 3º)
  jornada: string;                    // lei citada em "mais de 10 h no dia"
  dia?: { max: number; de: string; lei: string }; // limite do dia menor que as 10 h, a partir de quando
  doze36: { soPortaria: boolean; texto: string; lei: string };
  intervalo: { min: number; minimo: string; faixa: string; max: number | null; longo: string; lei: string; leiLongo: string };
  semana: { extra: string; lei: string };
  domingo: { dobro: string; tres: { nivel: "erro" | "aviso"; texto: string; lei: string }; dois: string; umPorMes: string | null };
  // antes e depois em dias; noMes = do primeiro ao último dia do mês do feriado. O mesmo prazo está no banco, em
  // escala_compensa_prazo: mude os dois juntos. vale e janela são os textos da tela
  feriado: { antes: number; depois: number; noMes: boolean; plantaoJaInclui: boolean; vale: string; janela: string; folga: string; lei: string };
  ferias: string;
};

const PIPA: Convencao = {
  cidade: "Pipa", registro: "RN000194/2026 e aditivo RN000207/2026", ate: "2026-12-31",
  jornada: "CLT, art. 59; CCT 28ª",
  doze36: { soPortaria: false, texto: "Só vale com acordo escrito com a pessoa.", lei: "CLT, art. 59-A; CCT 34ª" },
  intervalo: { min: 30, minimo: "30 min", faixa: "30 min a 2 h", max: null, longo: "Acima de 2 h, a CCT manda pagar 5% do piso por mês.", lei: "CLT, art. 71; CCT 29ª", leiLongo: "CCT 29ª" },
  semana: { extra: "60%", lei: "CCT 27ª e 28ª" },
  domingo: {
    dobro: "CCT 30ª; Lei 605/1949",
    tres: { nivel: "erro", texto: "A folga no domingo tem de vir pelo menos a cada 3 semanas.", lei: "CCT 30ª (aditivo RN000207/2026); CLT, art. 67" },
    dois: "CLT, art. 386; CCT 30ª", umPorMes: null,
  },
  // plantaoJaInclui: a 33ª, § 2º tira o 12x36 da regra; ligar depende do dono, porque muda o aviso de hoje em Pipa
  feriado: { antes: 30, depois: 60, noMes: false, plantaoJaInclui: false, vale: "60 dias", janela: "de até 30 dias antes do feriado a 60 dias depois", folga: "Dê uma folga compensada (FC) em até 60 dias", lei: "Lei 605/1949, art. 9º; Súmula 146 do TST; CCT 33ª" },
  ferias: "CLT, art. 134, § 1º",
};

const NATAL: Convencao = {
  cidade: "Natal", registro: "RN000184/2025, aditivos RN000155/2026 e RN000463/2026", ate: "2027-02-28",
  jornada: "CLT, art. 59; CCT Natal 33ª",
  dia: { max: 504, de: "2026-12-16", lei: "CCT Natal, aditivo RN000463/2026, 4ª" }, // registrado em 17/12/2026: transição para as 42 h
  doze36: { soPortaria: true, texto: "Em Natal o 12x36 é só para porteiro; outra função precisa de acordo coletivo com os dois sindicatos.", lei: "CCT Natal 37ª" },
  intervalo: { min: 60, minimo: "1 h (30 min só com acordo coletivo)", faixa: "1 h a 4 h", max: 240, longo: "Acima de 2 h, a CCT manda pagar 5% do piso por mês.", lei: "CLT, art. 71; CCT Natal 35ª", leiLongo: "CCT Natal 35ª" },
  semana: { extra: "60%", lei: "CCT Natal 33ª e aditivo RN000463/2026, 3ª" },
  domingo: {
    dobro: "CCT Natal 13ª; Lei 605/1949",
    tres: { nivel: "erro", texto: "A convenção pede 1 domingo de folga a cada 3 trabalhados; o próximo tem de ser de folga.", lei: "CCT Natal 38ª; CLT, art. 67" },
    dois: "CLT, art. 386; CCT Natal 38ª", umPorMes: null,
  },
  // A convenção não dá prazo para depois do feriado: 60 dias é prazo da casa, a confirmar com a contabilidade
  feriado: { antes: 30, depois: 60, noMes: false, plantaoJaInclui: true, vale: "60 dias (prazo da casa)", janela: "de até 30 dias antes do feriado, se a pessoa concordar, a 60 dias depois (prazo da casa)", folga: "Dê outro dia de folga (FC); a convenção não marca prazo e a casa usa 60 dias. Folga antes do feriado, até 30 dias, só se a pessoa concordar", lei: "Lei 605/1949, art. 9º; Súmula 146 do TST; CCT Natal 13ª" },
  ferias: "CLT, art. 134, § 1º; CCT Natal 12ª",
};

const JOAO_PESSOA: Convencao = {
  cidade: "João Pessoa", registro: "PB000208/2026", ate: "2027-12-31",
  jornada: "CLT, art. 59",
  doze36: { soPortaria: false, texto: "A convenção permite; já inclui a folga da semana e os feriados.", lei: "CLT, art. 59-A; CCT João Pessoa 24ª" },
  intervalo: { min: 60, minimo: "1 h", faixa: "1 h a 2 h", max: 240, longo: "Acima de 2 h (até 4 h), só com acordo escrito com a pessoa.", lei: "CLT, art. 71; CCT João Pessoa 25ª", leiLongo: "CCT João Pessoa 25ª" },
  semana: { extra: "50%", lei: "CLT, art. 59; CCT João Pessoa 22ª" },
  domingo: {
    dobro: "CCT João Pessoa 26ª; Lei 605/1949",
    tres: { nivel: "aviso", texto: "É regra da casa folgar no domingo pelo menos a cada 3 semanas; a convenção pede 1 por mês.", lei: "regra da casa; CCT João Pessoa 26ª" },
    dois: "CLT, art. 386", umPorMes: "CCT João Pessoa 26ª",
  },
  feriado: { antes: 0, depois: 0, noMes: true, plantaoJaInclui: true, vale: "até o fim do mês", janela: "dentro do mês do feriado", folga: "Dê uma folga compensada (FC) dentro do mesmo mês", lei: "Lei 605/1949, art. 9º; Súmula 146 do TST; CCT João Pessoa 26ª" },
  ferias: "CLT, art. 134, § 1º; CCT João Pessoa 28ª",
};

// Local da escala → convenção. As casas de Tibau do Sul (Cicchetti Pipa, Filha da Lua, Sempre Vivo, Fazenda, Hello) são
// o padrão de hoje. Casa nova em outra cidade: acrescente aqui, senão ela é conferida com a regra de Pipa
const DE_OUTRA_CIDADE: Record<string, Convencao> = { "Cicchetti Ponta Negra": NATAL, "Cicchetti João Pessoa": JOAO_PESSOA };
export const convencaoDe = (local: string): Convencao => DE_OUTRA_CIDADE[local] ?? PIPA;

// As convenções das casas que estão na tela, sem repetir
export const convencoesDe = (locais: string[]) => [...new Set(locais.map(convencaoDe))];
// "Pipa (RN000194/2026 e aditivo RN000207/2026)" e, depois da vigência, o aviso de que venceu
export const rotuloConvencao = (c: Convencao, hoje: string) =>
  `${c.cidade} (${c.registro})${c.ate && hoje > c.ate ? `, vencida em ${c.ate.split("-").reverse().join("/")}: confira a nova` : ""}`;
