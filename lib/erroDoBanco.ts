/** O texto de um erro do banco que pode ir para a tela: só o que nós escrevemos (raise das funções). O resto traz nome de tabela e de sistema. */
export const erroDoBanco = (e: { code?: string; message: string }, padrao = "não deu agora. Tente de novo em instantes."): string =>
  e.code === "P0001" || (e.code === "42501" && !/^permission denied/i.test(e.message)) ? e.message : padrao;
