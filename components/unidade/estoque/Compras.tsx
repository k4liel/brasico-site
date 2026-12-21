"use client";
import { useMemo, useState } from "react";
import { diaMes, diaPorExtenso, fimDoMes, hojeFortaleza, inicioDoMes, inteiro, mesPorExtenso, nomeBonito, quantidade, reais, somarMeses } from "@/lib/unidade/formato";
import type { ComprasUnidade, ItemNota, NotaCompra } from "@/lib/unidade/tipos";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Faixa, Gaveta, IC, Icone, Vazio } from "../ui";

// O total do mês soma só compra de verdade; o resto da lista vai marcado
const TIPOS: Record<string, string> = { remessa: "Remessa", bonificacao: "Bonificação", devolucao: "Devolução", transferencia: "Transferência", servico: "Serviço" };
const marca = (n: NotaCompra) => (n.situacao === "cancelada" ? "Cancelada" : TIPOS[n.tipo ?? ""] ?? null);
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Compras() {
  const { casa } = useArea();
  const hoje = hojeFortaleza();
  const [mes, setMes] = useState(inicioDoMes(hoje));
  const [cat, setCat] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<NotaCompra | null>(null);
  const l = useLeitura<ComprasUnidade>("unidade_compras", useMemo(() => ({ p_unidade: casa, p_de: mes, p_ate: fimDoMes(mes) }), [casa, mes]));
  const trocar = (n: number) => { setCat(null); setMes(somarMeses(mes, n)); };
  return (
    <>
      <Cabecalho titulo="Notas de compra" texto={`${mesPorExtenso(mes).replace(/^./, (c) => c.toUpperCase())}. As notas fiscais emitidas para a casa.`}>
        <button type="button" className="un-bt q" onClick={() => trocar(-1)} aria-label="Mês anterior"><Icone d={IC.esq} /></button>
        <button type="button" className="un-bt q" onClick={() => trocar(1)} disabled={mes >= inicioDoMes(hoje)} aria-label="Mês seguinte"><Icone d={IC.dir} /></button>
      </Cabecalho>
      <Estado l={l}>{(d) => {
        if (!d.notas.length) return <Vazio titulo="Nenhuma nota neste mês." />;
        const t = semAcento(busca.trim());
        const vistas = d.notas.filter((n) => (!cat || cat in n.categorias) && (!t || semAcento(n.fornecedor).includes(t)));
        const compras = d.notas.filter((n) => !marca(n));
        const producao = compras.filter((n) => n.do_grupo).reduce((s, n) => s + n.valor, 0);
        return (
          <>
            <Faixa itens={[
              { rotulo: "Comprado no mês", valor: reais(compras.reduce((s, n) => s + n.valor, 0)), nota: `${inteiro(compras.length)} ${compras.length === 1 ? "nota" : "notas"}${d.notas.length > compras.length ? `, fora ${d.notas.length - compras.length} que não ${d.notas.length - compras.length === 1 ? "é" : "são"} compra` : ""}` },
              { rotulo: "Fornecedores", valor: new Set(compras.map((n) => n.fornecedor)).size },
              { rotulo: "Da Produção", valor: reais(producao), nota: "o que já vem pronto" },
            ]} />
            <div className="un-chips" role="group" aria-label="Categoria">
              <button type="button" aria-pressed={!cat} onClick={() => setCat(null)}>Tudo</button>
              {d.categorias.map((c) => <button type="button" key={c.categoria} aria-pressed={cat === c.categoria} onClick={() => setCat(cat === c.categoria ? null : c.categoria)}>{c.categoria} <i>{reais(c.valor)}</i></button>)}
            </div>
            <p className="un-nota un-antes">As categorias somam os itens. Imposto e frete cobrados à parte na nota entram só no total.</p>
            <Bloco>
              <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar fornecedor" aria-label="Procurar fornecedor" />
              {vistas.length ? <ul className="un-linhas">{vistas.map((n) => {
                const cats = Object.keys(n.categorias);
                return (
                  <li key={n.chave} className="un-nota-l"><button type="button" onClick={() => setAberta(n)}>
                    <span className="un-nota">{diaMes(n.dia)}</span>
                    <span><b>{nomeBonito(n.fornecedor)}</b><small>{n.itens ? `${n.itens} ${n.itens === 1 ? "item" : "itens"}` : "itens ainda não lidos"}{cats.length ? ` · ${cats.slice(0, 3).join(", ")}` : ""}</small></span>
                    <span className="un-nota-v">{marca(n) && <Etiqueta>{marca(n)}</Etiqueta>}<b>{reais(cat ? n.categorias[cat] : n.valor, true)}</b></span>
                  </button></li>
                );
              })}</ul> : <p className="un-nota">Nenhuma nota com esse filtro.</p>}
            </Bloco>
          </>
        );
      }}</Estado>
      {aberta && <Nota n={aberta} fechar={() => setAberta(null)} />}
    </>
  );
}

function Nota({ n, fechar }: { n: NotaCompra; fechar: () => void }) {
  const { casa, porta } = useArea();
  const l = useLeitura<ItemNota[]>("unidade_compra_itens", useMemo(() => ({ p_unidade: casa, p_chave: n.chave }), [casa, n.chave]));
  return (
    <Gaveta titulo={nomeBonito(n.fornecedor)} sub={`${diaPorExtenso(n.dia)} · ${reais(n.valor, true)}`} fechar={fechar}>
      {n.situacao === "cancelada" && <p className="un-abaixo"><Etiqueta s="atencao">Cancelada pelo fornecedor</Etiqueta></p>}
      <Estado l={l}>{(itens) => itens.length ? <ul className="un-linhas">{itens.map((i) => (
        <li key={i.item} className="un-l2"><span><b>{nomeBonito(i.descricao)}</b><small>{quantidade(i.quantidade)} {i.unidade.toLowerCase()} × {i.preco.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · {i.categoria}</small></span><b>{reais(i.valor, true)}</b></li>))}</ul>
        : <Vazio titulo="Os itens desta nota ainda não chegaram." />}</Estado>
      {/* O PDF abre pela Brasico; no endereço da franquia as rotas de arquivo ainda estão fechadas (lib/portas.ts) */}
      {n.pdf && porta === "brasico" && <p className="un-pe"><a className="un-bt" href={`/api/notas/danfe/${n.chave}`} target="_blank" rel="noreferrer"><Icone d={IC.papel} />Ver o PDF da nota</a></p>}
    </Gaveta>
  );
}
