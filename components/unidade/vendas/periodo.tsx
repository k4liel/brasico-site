"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diaPorExtenso, fimDoMes, inicioDoMes, mesPorExtenso, somarDias, somarMeses } from "@/lib/unidade/formato";
import type { VendasUnidade } from "@/lib/unidade/tipos";
import { useArea, useLeitura } from "../contexto";
import { Estado, IC, Icone, Seletor, Vazio } from "../ui";

export type Modo = "dia" | "mes";
type Escolha = { modo: Modo; ref: string | null };
let lembrado: Escolha = { modo: "mes", ref: null }; // o período é o mesmo nas três abas de Vendas

/** O período escolhido e as vendas dele. `hoje` = o dia de venda que ainda corre (vira às 6h). */
export function useVendas() {
  const { casa, painel } = useArea();
  const v = painel.dados?.vendas;
  const temVendas = !!v;
  const hoje = painel.dados?.dia ?? null;
  const [p, setP] = useState<Escolha>(lembrado);
  const mudar = (n: Partial<Escolha>) => { lembrado = { ...p, ...n }; setP(lembrado); };
  const ref = p.ref ?? hoje;
  const de = ref && (p.modo === "dia" ? ref : inicioDoMes(ref));
  const ate = ref && (p.modo === "dia" ? ref : fimDoMes(ref)); // o mês é pedido inteiro: o banco corta em hoje e compara com o mesmo trecho do mês passado
  const pedido = useMemo(() => (temVendas && de && ate ? { p_unidade: casa, p_de: de, p_ate: ate } : null), [temVendas, casa, de, ate]);
  const l = useLeitura<VendasUnidade>("unidade_vendas", pedido);

  // Chegou venda nova (o painel confere a cada minuto): relê, se o período inclui hoje
  const { reler } = l;
  const novidade = v?.lida_em ?? null, vivo = !!(hoje && de && ate && de <= hoje && hoje <= ate);
  const lida = useRef<string | null>(null);
  useEffect(() => {
    if (lida.current && novidade && novidade !== lida.current && vivo) reler();
    lida.current = novidade;
  }, [novidade, vivo, reler]);

  const titulo = !ref ? "" : p.modo === "dia" ? diaPorExtenso(ref) : mesPorExtenso(ref).replace(/^./, (c) => c.toUpperCase());
  return { l, painel, modo: p.modo, ref, hoje, primeira: v?.primeira_venda ?? hoje, mudar, titulo, emAndamento: vivo };
}
export type Vendas = ReturnType<typeof useVendas>;

export function EscolherPeriodo({ v }: { v: Vendas }) {
  const { ref, hoje, primeira } = v;
  if (!ref || !hoje || !primeira) return null;
  const dia = v.modo === "dia";
  const antes = dia ? somarDias(ref, -1) : somarMeses(ref, -1);
  const depois = dia ? somarDias(ref, 1) : somarMeses(ref, 1);
  const temAntes = dia ? antes >= primeira : fimDoMes(antes) >= primeira;
  const nome = dia ? "Dia" : "Mês";
  // Ao ir do mês para o dia, abre o último dia daquele mês que pode ter venda
  const modo = (m: Modo) => v.mudar({ modo: m, ref: m === "dia" ? [fimDoMes(ref), hoje].sort()[0] : ref });
  return (
    <>
      <Seletor rotulo="Período" opcoes={[{ id: "dia", nome: "Dia" }, { id: "mes", nome: "Mês" }]} valor={v.modo} mudar={(m) => m !== v.modo && modo(m)} />
      <button type="button" className="un-bt q" disabled={!temAntes} onClick={() => v.mudar({ ref: antes })} aria-label={`${nome} anterior`}><Icone d={IC.esq} /></button>
      <button type="button" className="un-bt q" disabled={depois > hoje} onClick={() => v.mudar({ ref: depois })} aria-label={`${nome} seguinte`}><Icone d={IC.dir} /></button>
    </>
  );
}

/** Espera o painel e as vendas; trata casa sem caixa, sem acesso e período sem venda. */
export function ComVendas({ v, children }: { v: Vendas; children: (d: VendasUnidade) => ReactNode }) {
  if (v.painel.dados?.vendas === null) return <Vazio titulo="Seu acesso não inclui as vendas.">Se precisar delas, peça ao responsável pela unidade.</Vazio>;
  if (!v.painel.dados && v.painel.erro) return <Estado l={v.painel}>{() => null}</Estado>;
  const vazio = v.modo === "dia" ? (v.emAndamento ? "O dia ainda não teve venda" : "Sem venda neste dia") : "Sem venda neste mês";
  return (
    <Estado l={v.l}>{(d) =>
      d.sem_caixa ? <Vazio titulo="Esta casa ainda não tem caixa ligado." />
        : !d.totais.total ? <Vazio titulo={vazio}>{v.emAndamento ? "Quando a primeira conta fechar, os números aparecem aqui." : undefined}</Vazio>
        : children(d)}</Estado>
  );
}
