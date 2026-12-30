"use client";
import { cidadeDa, descrever, vendidoNoMes, type Item } from "@/lib/casas/assuntos";
import { hojeDa, nomeDeQuem, quemResolve, textoDaLista } from "@/lib/casas/ficha";
import { juntar, mesNome, numero, pl, reais } from "@/lib/casas/formato";
import { Numeros, Pontos, Recolhido, useCasa, type Grande } from "./pecas";
import { Copiar } from "./ui";

// Resumo: a casa em três números e o que é preciso resolver nela. O que é da empresa inteira e o que só falta preencher ficam à parte.

const LOGO: Record<string, string> = { "filha-da-lua": "filha-da-lua", "sempre-vivo": "sempre-vivo" };
const CABEM = 5;

export default function Resumo({ quem, aoFiltrar }: { quem: string | null; aoFiltrar: (quem: string | null) => void }) {
  const { ficha, linhas, partes, abrir } = useCasa();
  const gente = quemResolve(linhas), escolhida = gente.find((g) => g.nome === quem);
  const dela = (xs: Item[]) => (escolhida ? xs.filter((x) => nomeDeQuem(x.quem) === escolhida.nome) : xs);
  const casa = dela(partes.casa), empresa = dela(partes.empresa), falta = dela(partes.falta), sistemas = dela(partes.sistemas);
  const empresas = [...new Set((ficha.fiscal?.empresas ?? []).filter((e) => e.compartilhada_com.some((c) => c.vende !== false)).map((e) => e.apelido))];
  const nome = ficha.cadastro?.nome ?? ficha.unidade;
  return (<>
    <header className="ca-casa">
      <div><h1 tabIndex={-1}>{nome}</h1><p>{[descrever(ficha), cidadeDa(ficha)].filter(Boolean).join(", ")}</p></div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/marcas/${LOGO[ficha.unidade] ?? "cicchetti-selo-ouro"}.png`} alt="" />
    </header>
    <Numeros xs={numeros()} />

    {ficha.pendencias && (<>
      {gente.length > 1 && (
        <div className="ca-gente" role="group" aria-label="Ver só o que é de uma pessoa">
          <button type="button" aria-pressed={!escolhida} onClick={() => aoFiltrar(null)}>Todos</button>
          {gente.map((g) => <button key={g.nome} type="button" aria-pressed={g === escolhida} onClick={() => aoFiltrar(g === escolhida ? null : g.nome)}>{g.nome} <em>{g.linhas.reduce((n, l) => n + l.pendencias.length, 0)}</em></button>)}
        </div>
      )}
      <section className="ca-bloco">
        <div className="ca-titulo"><h2>Para resolver nesta casa</h2>{escolhida && <Copiar texto={textoDaLista(nome, hojeDa(ficha), escolhida.linhas)} rotulo={`Copiar a lista de ${escolhida.nome}`} />}</div>
        {casa.length ? <Pontos itens={casa.slice(0, escolhida ? undefined : CABEM)} /> : <p className="ca-nada">{escolhida ? `Nada só desta casa com ${escolhida.nome}.` : "Nada vencido nem em atraso no que já foi lido."}</p>}
        {!escolhida && casa.length > CABEM && <Recolhido titulo={`Mais ${casa.length - CABEM}`}><Pontos itens={casa.slice(CABEM)} /></Recolhido>}
      </section>

      {empresa.length > 0 && (escolhida ? <section className="ca-bloco"><h2>Da empresa inteira</h2><Pontos itens={empresa} /></section> : (
        <aside className="ca-empresa">
          <h2>{empresas.length ? `A empresa ${juntar(empresas)} tem` : "A empresa tem"} {pl(empresa.length, "ponto em aberto", "pontos em aberto")}</h2>
          <p>São da empresa inteira, não só desta casa. <button type="button" className="cs-link" onClick={() => abrir({ assunto: "impostos" })}>Ver em Impostos</button></p>
        </aside>
      ))}
      {falta.length > 0 && <Recolhido key={`falta ${quem}`} aberto={!!escolhida} titulo={pl(falta.length, "informação para completar ou confirmar", "informações para completar ou confirmar")}><Pontos itens={falta} /></Recolhido>}
      {sistemas.length > 0 && <Recolhido key={`sistemas ${quem}`} aberto={!!escolhida} titulo={pl(sistemas.length, "leitura parada no Brasico", "leituras paradas no Brasico")}><Pontos itens={sistemas} /></Recolhido>}
    </>)}
  </>);

  function numeros(): Grande[] {
    const v = ficha.vendas, e = ficha.equipe, a = v?.hotel?.agora, r = v?.restaurante?.mes, xs: Grande[] = [];
    if (v) xs.push({ valor: reais(vendidoNoMes(v)), rotulo: `vendidos em ${mesNome(v.mes)}` });
    if (e) xs.push({ valor: numero(e.total), rotulo: e.total === 1 ? "pessoa na equipe" : "pessoas na equipe" });
    if (a) xs.push({ valor: `${numero(a.ocupados)} de ${numero(a.quartos)}`, rotulo: "quartos ocupados agora" });
    else if (r?.pessoas) xs.push({ valor: numero(r.pessoas), rotulo: "clientes atendidos no mês" });
    return xs;
  }
}
