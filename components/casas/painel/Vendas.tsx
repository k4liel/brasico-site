"use client";
import { useRef, useState } from "react";
import { mesesComVenda, POUCOS_DIAS, type MesDeVenda } from "@/lib/casas/ficha";
import { mesNome, numero, pl, reais, reaisCurto } from "@/lib/casas/formato";
import type { CasaResumo } from "@/lib/casas/tipos";
import { useLargura } from "../ui";
import { Bloco, Item, Itens, useAltura, useCasa } from "./pecas";

// Vendas: a média por dia de cada mês (mês cheio e mês pela metade ficam comparáveis) ou a média de cada casa neste mês.

const MINIMA = 196, TOPO = 20, PE = 40;
function MesAMes({ meses, comHotel }: { meses: MesDeVenda[]; comHotel: boolean }) {
  const ref = useRef<HTMLDivElement>(null), larg = useLargura(ref), alto = useAltura(ref, MINIMA);
  const series = comHotel ? (["hotel", "restaurante"] as const) : (["restaurante"] as const);
  // Cada número precisa de uns 40 px em cima da barra: na tela estreita ficam os meses mais novos
  const ultimos = meses.slice(-Math.max(2, Math.floor(larg / (series.length * 43 + 8)))), banda = larg / ultimos.length;
  const maior = Math.max(...ultimos.flatMap((m) => series.map((s) => m[s] ?? 0)), 1), chao = alto - PE;
  const barra = Math.min(58, (banda - 12) / series.length - 3), y = (v: number) => chao - (v / maior) * (chao - TOPO);
  const nomes = { hotel: "Hospedagem", restaurante: "Restaurante" };
  const descricao = ultimos.map((m) => `${mesNome(m.mes)}: ${series.filter((s) => m[s]).map((s) => `${nomes[s].toLowerCase()} ${reais(m[s]!)} por dia`).join(" e ")}`).join("; ");
  return (
    <>
      <p className="pc-sub">Média por dia de cada mês, em reais</p>
      <div ref={ref} className="pc-cresce" style={{ flexBasis: MINIMA, maxHeight: 440 }} role="img" aria-label={`Média por dia. ${descricao}.`}>
        {larg > 0 && (
          <svg width={larg} height={alto} className="pc-colunas" aria-hidden="true">
            {ultimos.map((m, i) => {
              const meio = banda * (i + 0.5), tem = series.filter((s) => m[s]), ini = meio - (tem.length * (barra + 3) - 3) / 2;
              return (
                <g key={m.mes} className={i === ultimos.length - 1 ? "pc-agora" : undefined}>
                  {tem.map((s, k) => {
                    const x = ini + k * (barra + 3), topo = Math.min(y(m[s]!), chao - 3);
                    return (
                      <g key={s}>
                        <title>{`${nomes[s]} em ${mesNome(m.mes)}: ${reais(m[s]!)} por dia`}</title>
                        <path className={`pc-c-${s}`} d={`M${x} ${chao}V${topo + 4}q0-4 4-4h${barra - 8}q4 0 4 4V${chao}z`} />
                        <text className="pc-c-valor" x={x + barra / 2} y={topo - 6}>{numero(m[s]!, 0)}</text>
                      </g>
                    );
                  })}
                  <text className="pc-c-mes" x={meio} y={chao + 17}>{m.nome}</text>
                  <text className="pc-c-total" x={meio} y={chao + 33}>{banda > 84 ? "total " : ""}{reaisCurto(m.total).replace(/,\d/, (d) => (m.total >= 1e6 ? d : ""))}</text>
                </g>
              );
            })}
            <line className="pc-t-eixo" x1={0} x2={larg} y1={chao} y2={chao} />
          </svg>
        )}
      </div>
      {comHotel && <p className="pc-leg"><span><i className="pc-q-hotel" />Hospedagem, por dia do mês</span><span><i className="pc-q-restaurante" />Restaurante, por dia com venda</span></p>}
    </>
  );
}

const casasNaConta = (casas: CasaResumo[]) => casas.filter((c) => c.situacao !== "encerrada" && c.vendas_mes?.media_dia_restaurante)
  .sort((a, b) => b.vendas_mes!.media_dia_restaurante! - a.vendas_mes!.media_dia_restaurante!);

function EntreAsCasas({ casas, aoTrocarCasa, mes }: { casas: CasaResumo[]; aoTrocarCasa: (id: string) => void; mes: string }) {
  // Um ou dois dias de venda não fazem uma média: a casa aparece com o valor, sem barra para comparar
  const poucos = (c: CasaResumo) => (c.vendas_mes!.dias ?? POUCOS_DIAS) < POUCOS_DIAS;
  const { ficha } = useCasa(), maior = Math.max(1, ...casas.filter((c) => !poucos(c)).map((c) => c.vendas_mes!.media_dia_restaurante!));
  return (
    <>
      <p className="pc-sub">Restaurantes, média por dia em {mesNome(mes)}, até ontem</p>
      <ul className="pc-casas pc-cresce" style={{ maxHeight: casas.length * 68 }}>
        {casas.map((c) => {
          const media = c.vendas_mes!.media_dia_restaurante!, dias = c.vendas_mes!.dias, esta = c.id === ficha.unidade;
          const dentro = (
            <>
              <span>{c.nome}</span><b>{reais(media)}</b>
              {poucos(c) ? <small>Só {pl(dias!, "dia fechado", "dias fechados")}, ainda não dá para comparar</small> : <span className="pc-trilho"><i style={{ width: `${(media / maior) * 100}%` }} /></span>}
            </>
          );
          return <li key={c.id}>{esta ? <div className="pc-casa pc-esta" aria-current="true">{dentro}</div> : <button type="button" className="pc-b pc-casa" title={`Abrir ${c.nome}`} onClick={() => aoTrocarCasa(c.id)}>{dentro}</button>}</li>;
        })}
      </ul>
    </>
  );
}

export default function Vendas({ casas, aoTrocarCasa }: { casas: CasaResumo[]; aoTrocarCasa: (id: string) => void }) {
  const { ficha, porId } = useCasa(), v = ficha.vendas!;
  const meses = mesesComVenda(v), outras = casasNaConta(casas), compara = outras.length > 1 && outras.some((c) => c.id === ficha.unidade), historia = meses.length > 1;
  const [ver, setVer] = useState<"meses" | "casas">(historia ? "meses" : "casas");
  const vendo = historia && (ver === "meses" || !compara) ? "meses" : compara ? "casas" : null;
  // Sem o desenho dos meses, os números do mês vêm por escrito
  const embaixo = ["vendas:mes", "vendas:hoje", "vendas:hotel_agora", "vendas:parado"].flatMap((id) => {
    const l = porId.get(id);
    if (!l || (id === "vendas:mes" && vendo === "meses") || (id === "vendas:parado" && !l.pendencias.length && v.restaurante?.ultimo_dia?.dias_atras === 0)) return [];
    return [l];
  });
  const doMes = porId.get("vendas:hotel_mes") ?? porId.get("vendas:mes");
  return (
    <Bloco capitulo="vendas" frase={doMes && `${doMes.rotulo}: ${doMes.valor}`}>
      {historia && compara && (
        <div className="pc-seletor" role="group" aria-label="O que comparar">
          <button type="button" aria-pressed={vendo === "meses"} onClick={() => setVer("meses")}>Mês a mês</button>
          <button type="button" aria-pressed={vendo === "casas"} onClick={() => setVer("casas")}>Entre as casas</button>
        </div>
      )}
      {vendo === "meses" && <MesAMes meses={meses} comHotel={meses.some((m) => m.hotel)} />}
      {vendo === "casas" && <EntreAsCasas casas={outras} aoTrocarCasa={aoTrocarCasa} mes={v.mes} />}
      {embaixo.length > 0 && <Itens corte={!!vendo}>{embaixo.map((l) => <Item key={l.id} l={l} semFonte={l.id !== embaixo.at(-1)!.id} />)}</Itens>}
    </Bloco>
  );
}
