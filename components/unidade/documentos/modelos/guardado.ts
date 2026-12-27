import { descobrirQuem, quemConta } from "../../estoque/fila";
import { type Campos } from "./campos";

// O que foi digitado e ainda não foi gravado: sobrevive a fechar a gaveta, a um erro ao gravar e ao celular que recarrega a página.
// Fica na aba, por pessoa. CPF, banco, salário e os modelos restritos só na memória: somem ao recarregar.
export type Digitado = { campos: Campos; pessoa?: string };
const memoria = new Map<string, Digitado>();
const chave = (k: string) => `un-documento-${quemConta()}:${k}`;
export { descobrirQuem };
export function lerDigitado(k: string): Digitado | undefined {
  const m = memoria.get(chave(k));
  if (m) return m;
  try { return JSON.parse(sessionStorage.getItem(chave(k)) ?? "null") ?? undefined; } catch { return undefined; }
}
export function porDigitado(k: string, d: Digitado, soMemoria: Set<string> | true) {
  memoria.set(chave(k), d);
  if (soMemoria === true || !quemConta()) return;
  try { sessionStorage.setItem(chave(k), JSON.stringify({ ...d, campos: Object.fromEntries(Object.entries(d.campos).filter(([c]) => !soMemoria.has(c))) })); } catch {}
}
export function tirarDigitado(k: string) { memoria.delete(chave(k)); try { sessionStorage.removeItem(chave(k)); } catch {} }
