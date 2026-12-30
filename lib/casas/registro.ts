// Registro da equipe (página Casas → Equipe): o que veio do banco (unidade_registro_lista) e o que falta em cada pessoa.
export type Vinculo = "CLT" | "PJ" | "a definir";
export type Registrada = {
  id: string; nome: string; cargo: string; setor: string; saiu: boolean;
  muda: boolean; // nome, cargo, setor e saída se mudam aqui (quem bate ponto ou está no eSocial muda lá)
  origem: "esocial" | "digitado"; vinculo: Vinculo; empresa_cnpj: string | null; empresa: string | null; carteira_em: string | null; carteira_da_ficha: boolean;
};
export type Registro = { ficha: boolean; setores: string[]; empresas: { cnpj: string; nome: string }[]; pessoas: Registrada[] };

/** O que falta para o registro estar completo, em palavras; nulo = completo. A ficha da casa conta do mesmo jeito (unidade_registro.sql). */
export function falta(p: Pick<Registrada, "origem" | "vinculo" | "empresa_cnpj" | "carteira_em">): string | null {
  if (p.origem === "esocial") return null;
  if (p.vinculo === "a definir") return "falta o vínculo";
  const xs = [!p.empresa_cnpj && "a empresa", p.vinculo === "CLT" && !p.carteira_em && "a carteira"].filter(Boolean);
  return xs.length ? `falta ${xs.join(" e ")}` : null;
}

export const limparCnpj = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "");
/** Confere os dois últimos números. Desde 07/2026 o CNPJ pode ter letras: cada uma vale o código dela menos 48. */
export function cnpjCerto(s: string): boolean {
  const c = limparCnpj(s);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(.)\1*$/.test(c)) return false;
  const digito = (n: number) => {
    let soma = 0;
    for (let i = n - 1, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += (c.charCodeAt(i) - 48) * peso;
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  return digito(12) === +c[12] && digito(13) === +c[13];
}
export const mostrarCnpj = (s: string) => limparCnpj(s).replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, "$1.$2.$3/$4-$5");
