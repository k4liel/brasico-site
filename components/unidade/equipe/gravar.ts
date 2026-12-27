"use client";
import { diaMes } from "@/lib/unidade/formato";
import { useGravarParte } from "../area";

// As funções da Camila trocam o registro inteiro. Mandar de volta tudo o que a tela leu ao abrir desfaria, calado, o que outra pessoa
// mudou no meio tempo (nas telas dela também). Aqui se lê o registro de novo e vai só o que esta tela mudou por cima dele.
const LISTA = { api_controle_salvar: "api_controles", api_acao_salvar: "api_acoes", api_pdi_salvar: "api_pdis", api_vaga_salvar: "api_vagas", api_fornecedor_salvar: "api_fornecedores" };

/** Nulo, vazio e o que o banco escreve no lugar do vazio são a mesma coisa; 2 e "2" também */
const limpo = (v: unknown): string => {
  if (v && typeof v === "object") { const cs = Object.entries(v).map(([c, x]) => [c, limpo(x)]).filter(([, x]) => x).sort(); return cs.length ? JSON.stringify(cs) : ""; }
  return v == null || v === "Responsável a definir pela unidade" ? "" : String(v).trim();
};

/** O que a outra pessoa escreveu, quando dá para ler (data ou texto; código e número de cadastro, não) */
const legivel = (v: unknown) => (typeof v !== "string" ? "" : /^\d{4}-\d{2}-\d{2}$/.test(v) ? diaMes(v) : /[A-ZÀ-Ý ]/.test(v) ? v : "");

/** `base` = o registro como está na tela (sem ele, é um novo); `novo` = os campos do formulário. Se outra pessoa mudou os mesmos campos, não grava: relê e avisa. */
export function useGravarPorCima() {
  const g = useGravarParte();
  const gravar = async <B extends { id: number }>(funcao: keyof typeof LISTA, base: B | undefined, novo: Record<string, unknown>, reler: (agora?: B) => void) => {
    if (!base) return g.gravar(funcao, novo);
    const antes = base as Record<string, unknown>;
    const l = await g.gravar<Record<string, unknown>[]>(LISTA[funcao], funcao === "api_controle_salvar" ? { modulo: antes.modulo } : {});
    if (!l) return undefined;
    const agora = l.ok.find((x) => x.id === base.id);
    const mudou = Object.entries(novo).filter(([c, v]) => limpo(v) !== limpo(antes[c]));
    const choque = agora && mudou.filter(([c, v]) => ![limpo(antes[c]), limpo(v)].includes(limpo(agora[c]))).map(([c]) => legivel(agora[c]));
    if (!agora || choque?.length) {
      reler(agora as B | undefined);
      const dela = choque?.filter(Boolean).map((x) => `“${x}”`).join(", ");
      g.setErro(`Outra pessoa acabou de mudar este registro${dela ? ` e pôs ${dela}` : ""}. Não gravou. Para ficar com o seu, grave de novo.`);
      return undefined;
    }
    return g.gravar(funcao, { ...agora, ...Object.fromEntries(mudou) });
  };
  return { ...g, gravar };
}
