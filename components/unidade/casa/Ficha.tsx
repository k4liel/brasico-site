"use client";
import { useMemo } from "react";
import { montarLinhas } from "@/lib/casas/ficha";
import { CAPITULOS, type Capitulo, type Ficha as Dados, type Linha } from "@/lib/casas/tipos";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta } from "../ui";

// Equipe e vendas têm lugar próprio na área; sistemas e avaliações são só da Brasico. Aqui, a empresa e os papéis dela
const COLUNAS: Capitulo[][] = [["licencas", "identidade", "empresa"], ["funciona", "fiscal", "convencao"]];
const cor = (l: Linha) => (l.situacao === "acao" ? "grave" : l.situacao === "vence" ? "atencao" : l.situacao === "ok" ? "ok" : undefined);

// A mesma ficha da página Casas (lib/casas/ficha.ts), sem edição: quem corrige um dado, por enquanto, é o administrador, lá
export default function Ficha() {
  const { casa, porta, texto } = useArea();
  const l = useLeitura<Dados>("unidade_ficha", useMemo(() => ({ p_unidade: casa }), [casa]));
  return (
    <>
      <Cabecalho titulo="Ficha e licenças" texto="Os papéis da casa, o que vence e o que falta.">
        {porta === "brasico" && l.dados?.papel === "administrador" && <a className="un-bt" href={`/casas/${casa}?assunto=casa`}>Editar em Casas</a>}
      </Cabecalho>
      <Estado l={l}>{(f) => {
        const linhas = montarLinhas(f).filter((x) => (porta === "brasico" || (!x.interno && !/brasico\d/i.test(x.valor ?? ""))) && !/^notas/.test(x.id)); // as notas têm a aba delas
        return (
          <div className="un-grade iguais">{COLUNAS.map((col) => <div key={col[0]} className="un-grade">{col.map((c) => {
            const x = linhas.filter((y) => y.capitulo === c);
            return x.length > 0 && (
              <Bloco key={c} titulo={CAPITULOS.find((y) => y.id === c)!.nome}><ul className="un-linhas">{x.map((y, i) => (
                <li key={y.id} className="un-ficha-l">
                  {y.secao && y.secao !== x[i - 1]?.secao && <h4>{texto(y.secao)}</h4>}
                  <span className="un-nota">{y.rotulo}</span>
                  <span><span className="un-ficha-v">{y.valor ? texto(y.valor) : "Falta informar"}</span>{y.detalhe && <small>{texto(y.detalhe)}</small>}</span>
                  {y.etiqueta && <Etiqueta s={cor(y)}>{y.etiqueta[0].toUpperCase() + y.etiqueta.slice(1)}</Etiqueta>}
                </li>))}</ul></Bloco>
            );
          })}</div>)}</div>
        );
      }}</Estado>
    </>
  );
}
