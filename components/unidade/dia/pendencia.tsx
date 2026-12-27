"use client";
import { diaMes, diaPorExtenso } from "@/lib/unidade/formato";
import { useArea } from "../contexto";
import { Etiqueta } from "../ui";

export const GRUPOS = { acao: "Pede ação", vence: "Vence em breve", falta: "Falta ou confirmar" } as const;
type P = { grupo: keyof typeof GRUPOS; titulo: string; data: string | null; detalhe?: string | null; quem_resolve?: string | null };

// "Confirmar: Licença Sanitária" vira o nome e a etiqueta, sem dizer duas coisas
const COMO = /^(Falta|Confirmar|Atualizar|Conferir|Em andamento): (.+)$/;
// O banco escreve para quem cuida do sistema. Na porta da franquia, o mesmo aviso para quem cuida da casa
const NA_FRANQUIA: [RegExp, string][] = [
  [/tela Avaliações/, "Se a casa já tem essa página, passe o endereço à franqueadora. Se não tem, falta criar."],
  [/não lê o eSocial/, "Ainda não dá para ver aqui quem está registrado. Por enquanto, confira com o contador."],
  [/fora do eSocial/, "Estão na escala, mas o registro não aparece aqui. Confira com o contador."],
  [/não está ligada à Receita/, "Os impostos federais ainda não aparecem aqui. Por enquanto, veja com o contador. Quem liga essa leitura é a franqueadora."],
  [/rotina que lê o cadastro/, "O cadastro desta empresa na Receita ainda não aparece aqui."],
];

export function LinhaPendencia({ p, completa }: { p: P; completa?: boolean }) {
  const { texto, porta } = useArea();
  const [, como, nome] = (p.grupo === "falta" && p.titulo.match(COMO)) || [null, "Conferir", p.titulo];
  const daqui = (s: string) => texto((porta === "franquia" && NA_FRANQUIA.find(([r]) => r.test(s))?.[1]) || s);
  const quem = porta === "franquia" && p.quem_resolve === "Administradores" ? "Franqueadora" : p.quem_resolve;
  return (
    <li className="un-pend">
      <span><b>{texto(nome[0].toUpperCase() + nome.slice(1))}</b>{completa && p.detalhe && <small>{daqui(p.detalhe)}</small>}{completa && quem && <small>Com {texto(quem)}</small>}</span>
      <Etiqueta s={p.grupo === "acao" ? "grave" : p.grupo === "vence" ? "atencao" : undefined}>
        {p.data && p.grupo === "vence" ? <span title={diaPorExtenso(p.data)}>Vence {diaMes(p.data)}/{p.data.slice(0, 4)}</span> : p.grupo === "falta" ? como : GRUPOS[p.grupo]}
      </Etiqueta>
    </li>
  );
}
