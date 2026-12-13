"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Hotel from "./faturamento/Hotel";
import {
  MESES, SEMANA, dataBr, diaSemana, diasNoMes, inteiro, maiuscula, mesAnterior, nomeMes, pct, reais, somarMeses, titulo,
} from "@/lib/totvs-painel";

// Faturamento dos hotéis na página de vendas, a partir dos lançamentos do PMS (função vendas_hoteis_dia,
// supabase/vendas_hoteis.sql). Duas partes, pedido do dono (12/11/2026): Hospedagem (diárias, taxas de serviço
// e ISS, spa e serviços) e Restaurante. Restaurante do hotel com caixa na TOTVS (Filha da Lua): vale o total
// do caixa, que já inclui o que foi para a conta do quarto; o mesmo valor que o PMS recebe da TOTVS não é somado de novo.
// O detalhe do hotel (13/11/2026, "preciso dos dados detalhados do Sempre Vivo") junta ocupação e diárias
// (pms_mes_hotel), a composição do faturamento, formas de pagamento (pms_transacoes), canais (pms_estadias_canal)
// e o consumo do restaurante nas contas.

export type HotelDia = {
  hotel_id: string; dia: string; hospedagem: number; restaurante_pms: number; restaurante_totvs: number;
  restaurante_migrado: number; spa: number; outros: number; taxas: number; iss: number; frigobar: number;
  restaurante_lancamentos: number; restaurante_contas: number; restaurante_pdv: boolean;
};
export type HotelInfo = { id: string; nome: string; totvs_unidade: string | null };
type MesHotel = { mes: string; dias: number; uh_disponiveis: number; uh_total: number; diarias_vendidas: number; receita: number; ocupacao: number; diaria_media: number; revpar: number };
type Canal = { canal: string; reservas: number; noites: number; valor: number };

const NOME: Record<string, string> = { "filha-da-lua": "Hotel Filha da Lua", "sempre-vivo": "Hotel Sempre Vivo" };
export const nomeHotel = (h: HotelInfo) => NOME[h.id] ?? h.nome;

const n = (v: unknown) => Number(v ?? 0);
// Na tabela do dia a dia, sem centavos (cabe no cartão)
const r0 = (v: number) => Math.round(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const hospDia = (d: HotelDia) => n(d.hospedagem) + n(d.spa) + n(d.outros) + n(d.taxas);
const restDia = (d: HotelDia) => n(d.restaurante_pms) + n(d.restaurante_totvs);
const fimDoMes = (m: string) => `${m}-${String(diasNoMes(m)).padStart(2, "0")}`;
const NOME_CANAL: Record<string, string> = { booking: "Booking", expedia: "Expedia", "SITE HOTEL": "Site do hotel", PADRAO: "Padrão (balcão)" };

export function somarHotel(ds: HotelDia[]) {
  const s = { hospedagem: 0, restaurante: 0, restauranteTotvs: 0, migrado: 0, total: 0,
    diarias: 0, taxaServico: 0, iss: 0, spa: 0, outros: 0, restauranteContas: 0, frigobar: 0, lancamentos: 0, diasRestaurante: 0,
    diasPdv: 0, restaurantePdv: 0 };
  for (const d of ds) {
    s.hospedagem += hospDia(d);
    s.restaurante += restDia(d);
    s.restauranteTotvs += n(d.restaurante_totvs);
    s.migrado += n(d.restaurante_migrado);
    s.diarias += n(d.hospedagem);
    s.iss += n(d.iss);
    s.taxaServico += n(d.taxas) - n(d.iss);
    s.spa += n(d.spa);
    s.outros += n(d.outros);
    s.frigobar += n(d.frigobar);
    s.restauranteContas += n(d.restaurante_contas);
    s.lancamentos += n(d.restaurante_lancamentos);
    if (n(d.restaurante_pms) - n(d.frigobar) > 0) s.diasRestaurante++;
    if (d.restaurante_pdv) { s.diasPdv++; s.restaurantePdv += n(d.restaurante_pms); }
  }
  s.total = s.hospedagem + s.restaurante;
  return s;
}
// Último dia com lançamento no mês
export const ultimoDiaHotel = (ds: HotelDia[]) => ds.filter((d) => hospDia(d) + restDia(d) !== 0).pop()?.dia;

function ListaBarras({ itens, total }: { itens: { nome: string; valor: number; nota?: string }[]; total: number }) {
  const max = Math.max(...itens.map((i) => i.valor), 1);
  return (
    <ul className="tp-lista">
      {itens.map((i) => (
        <li key={i.nome}>
          <span title={i.nome}>{i.nome}{i.nota && <small>{i.nota}</small>}</span>
          <span className="tp-linha" aria-hidden="true"><i style={{ width: `${Math.max(0, (i.valor / max) * 100)}%` }} /></span>
          <b>{reais(i.valor)}{total ? <small>{pct(i.valor / total)}</small> : null}</b>
        </li>
      ))}
    </ul>
  );
}

export function DetalheHotel({ supabase, h, mes, ds, anterior, hoje }: {
  supabase: SupabaseClient; h: HotelInfo; mes: string; ds: HotelDia[]; anterior: HotelDia[]; hoje: string;
}) {
  const [verDias, setVerDias] = useState(false);
  const [mesesHotel, setMesesHotel] = useState<MesHotel[] | null>(null);
  const [anoAntes, setAnoAntes] = useState<HotelDia[] | null>(null);
  const [pagamentos, setPagamentos] = useState<{ forma: string; valor: number; vezes: number }[] | null>(null);
  const [canais, setCanais] = useState<Canal[] | null>(null);
  const [produtos, setProdutos] = useState<{ item: string; valor: number; fonte: string }[] | null>(null);
  const [pensao, setPensao] = useState<{ dia: string; pensao: string; pagantes: number; gratuidades: number; total: number }[] | null>(null);
  const [todosProdutos, setTodosProdutos] = useState(false);
  const mesAno = somarMeses(mes, -12);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const [m, a, p, c, pr, pe] = await Promise.all([
        supabase.from("pms_mes_hotel").select("mes,dias,uh_disponiveis,uh_total,diarias_vendidas,receita,ocupacao,diaria_media,revpar")
          .eq("hotel_id", h.id).in("mes", [`${mes}-01`, `${mesAnterior(mes)}-01`, `${mesAno}-01`]),
        supabase.rpc("vendas_hoteis_dia", { p_de: `${mesAno}-01`, p_ate: fimDoMes(mesAno) }),
        supabase.from("pms_transacoes").select("descricao,valor").eq("hotel_id", h.id).eq("grupo", "Pagamento")
          .gte("dia", `${mes}-01`).lte("dia", fimDoMes(mes)).limit(5000),
        supabase.from("pms_estadias_canal").select("canal,noites,valor_diarias,status_id").eq("hotel_id", h.id)
          .gte("checkin", `${mes}-01`).lte("checkin", fimDoMes(mes)).limit(5000),
        supabase.rpc("vendas_hoteis_produtos", { p_hotel: h.id, p_de: `${mes}-01`, p_ate: fimDoMes(mes) }),
        supabase.rpc("vendas_hoteis_pensao", { p_hotel: h.id, p_de: `${mes}-01`, p_ate: fimDoMes(mes) }),
      ]);
      if (!vivo) return;
      setMesesHotel((m.data ?? []) as MesHotel[]);
      setAnoAntes(((a.data ?? []) as HotelDia[]).filter((d) => d.hotel_id === h.id));
      const pg = new Map<string, { forma: string; valor: number; vezes: number }>();
      for (const x of (p.data ?? []) as { descricao: string | null; valor: number }[]) {
        const forma = x.descricao?.trim() || "Sem forma";
        const atual = pg.get(forma) ?? { forma, valor: 0, vezes: 0 };
        atual.valor += n(x.valor); atual.vezes++;
        pg.set(forma, atual);
      }
      setPagamentos([...pg.values()].filter((x) => Math.abs(x.valor) >= 0.01).sort((x, y) => y.valor - x.valor));
      const cs = new Map<string, Canal>();
      for (const x of (c.data ?? []) as { canal: string | null; noites: number; valor_diarias: number | null; status_id: number }[]) {
        if (x.status_id === 5 || x.status_id === 6) continue;
        const nome = x.canal ? NOME_CANAL[x.canal] ?? x.canal : "Direto / sem canal";
        const atual = cs.get(nome) ?? { canal: nome, reservas: 0, noites: 0, valor: 0 };
        atual.reservas++; atual.noites += n(x.noites); atual.valor += n(x.valor_diarias);
        cs.set(nome, atual);
      }
      setCanais([...cs.values()].sort((x, y) => y.noites - x.noites));
      setProdutos(((pr.data ?? []) as { item: string; valor: number; fonte: string }[]).filter((x) => n(x.valor) !== 0));
      setPensao((pe.data ?? []) as { dia: string; pensao: string; pagantes: number; gratuidades: number; total: number }[]);
    })();
    return () => { vivo = false; };
  }, [supabase, h.id, mes, mesAno]);

  const s = somarHotel(ds);
  const comValor = ds.filter((d) => hospDia(d) + restDia(d) !== 0);
  const ultimo = comValor[comValor.length - 1]?.dia;
  const limite = ultimo ? +ultimo.slice(8, 10) : 0;
  const ano = anoAntes ? somarHotel(anoAntes.filter((d) => +d.dia.slice(8, 10) <= limite)) : null;
  const mh = mesesHotel?.find((x) => x.mes.startsWith(mes));
  const temTotvs = !!h.totvs_unidade && s.restauranteTotvs > 0;
  const composicao = [
    { nome: "Diárias", valor: s.diarias, nota: "com diferença de diária, early e late" },
    { nome: "Taxa de serviço", valor: s.taxaServico },
    { nome: "ISS", valor: s.iss },
    { nome: "Spa", valor: s.spa },
    { nome: "Outros serviços", valor: s.outros, nota: "lavanderia, terceirizados…" },
    { nome: "Restaurante e bar", valor: s.restaurante - s.frigobar, nota: temTotvs ? "caixa da TOTVS" : s.diasPdv ? "PDV do hotel" : "consumo nas contas" },
    { nome: "Frigobar", valor: s.frigobar },
  ].filter((x) => Math.abs(x.valor) >= 0.5);
  const recebido = (pagamentos ?? []).reduce((a, x) => a + x.valor, 0);
  const totalProdutos = (produtos ?? []).reduce((a, x) => a + n(x.valor), 0);
  const cafes = pensao && pensao.length
    ? pensao.filter((x) => /caf/i.test(x.pensao)).reduce((a, x) => ({ total: a.total + n(x.total), gratuidades: a.gratuidades + n(x.gratuidades) }), { total: 0, gratuidades: 0 })
    : null;


  return (
    <>
      <div className="tp-titulo" id="tp-unidade">
        <div>
          <h2>{nomeHotel(h)}</h2>
          <span className="tp-nota">{maiuscula(nomeMes(mes))}{ultimo ? ` · lançamentos do PMS até ${dataBr(ultimo)}` : ""}</span>
        </div>
      </div>
      {comValor.length === 0 ? (
        <p className="tp-vazio">Ainda não há lançamentos deste mês no PMS para {nomeHotel(h)}.</p>
      ) : (
        <>
          <Hotel supabase={supabase} hotelId={h.id} nome={nomeHotel(h)} mes={mes} hoje={hoje}
            fat={ds.map((d) => ({ dia: d.dia, hosp: hospDia(d), rest: restDia(d) }))}
            mh={mh ?? null} mhAnt={mesesHotel?.find((x) => x.mes.startsWith(mesAnterior(mes))) ?? null} />

          <div className="fa-secao"><h2>Detalhe do mês</h2><span className="fa-nota">de onde vem o faturamento, pagamentos, canais e restaurante{ano && ano.total > 0 ? ` · ${maiuscula(MESES[+mesAno.slice(5, 7) - 1])} de ${mesAno.slice(0, 4)} no mesmo período: ${reais(ano.total)}` : ""}</span></div>

          <div className="tp-duas">
            <section className="tp-painel">
              <div className="tp-painel-topo"><h3>De onde vem o faturamento</h3><span className="tp-nota">{reais(s.total)}</span></div>
              <ListaBarras itens={composicao} total={s.total} />
            </section>
            <section className="tp-painel">
              <div className="tp-painel-topo"><h3>Como foi pago</h3><span className="tp-nota">{pagamentos === null ? "Carregando…" : `${reais(recebido)} recebidos no mês`}</span></div>
              {pagamentos && pagamentos.length > 0
                ? <ListaBarras itens={pagamentos.map((x) => ({ nome: x.forma, valor: x.valor, nota: `${inteiro(x.vezes)}×` }))} total={recebido} />
                : pagamentos && <p className="tp-nota">Nenhum pagamento lançado neste mês.</p>}
              <p className="tp-nota tp-obs">O que entrou no caixa no mês, de qualquer estadia (inclui adiantamentos de reservas futuras).</p>
            </section>
          </div>

          <div className="tp-duas">
            <section className="tp-painel">
              <div className="tp-painel-topo"><h3>Canais das reservas</h3><span className="tp-nota">chegadas no mês, sem canceladas e no-show</span></div>
              {canais === null ? <p className="tp-nota">Carregando…</p> : canais.length === 0 ? <p className="tp-nota">Nenhuma chegada neste mês.</p> : (
                <ul className="tp-lista">
                  {canais.map((c) => (
                    <li key={c.canal}>
                      <span>{c.canal}<small>{inteiro(c.reservas)} {c.reservas === 1 ? "reserva" : "reservas"}</small></span>
                      <span className="tp-linha" aria-hidden="true"><i style={{ width: `${(c.noites / Math.max(...canais.map((x) => x.noites), 1)) * 100}%` }} /></span>
                      <b>{inteiro(c.noites)} {c.noites === 1 ? "noite" : "noites"}{c.valor > 0 && <small>{reais(c.valor)}</small>}</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="tp-painel">
              <div className="tp-painel-topo"><h3>Restaurante</h3><span className="tp-nota">{reais(s.restaurante)}</span></div>
              {temTotvs ? (
                <p className="tp-nota">O restaurante do {nomeHotel(h)} vende pelo caixa da TOTVS ({reais(s.restauranteTotvs)}); produtos, garçons e pagamentos estão logo abaixo.
                  {s.migrado > 0 ? ` Desse valor, ${reais(s.migrado)} foram para a conta do quarto e não foram somados de novo.` : ""}</p>
              ) : (
                <ul className="tp-lista tp-lista-dados">
                  <li><span>Vendido no PDV do hotel</span><b>{s.diasPdv > 0 ? reais(s.restaurante - s.frigobar) : produtos?.[0]?.fonte === "mes" ? reais(totalProdutos) : "—"}{s.diasPdv === 0 && produtos?.[0]?.fonte === "mes" && <small>leitura do mês</small>}</b></li>
                  <li><span>Foi para a conta dos quartos</span><b>{reais(s.restauranteContas)}<small>{inteiro(s.lancamentos)} lançamentos</small></b></li>
                  {s.frigobar > 0 && <li><span>Frigobar</span><b>{reais(s.frigobar)}</b></li>}
                  {cafes && <li><span>Cafés da manhã servidos</span><b>{inteiro(cafes.total)}<small>{cafes.gratuidades ? `${inteiro(cafes.gratuidades)} cortesias` : "incluídos na diária"}</small></b></li>}
                </ul>
              )}
              {temTotvs && cafes && (
                <ul className="tp-lista tp-lista-dados tp-obs">
                  <li><span>Cafés da manhã servidos</span><b>{inteiro(cafes.total)}<small>{cafes.gratuidades ? `${inteiro(cafes.gratuidades)} cortesias` : "incluídos na diária"}</small></b></li>
                </ul>
              )}
              {!temTotvs && (
                <p className="tp-nota tp-obs">
                  {s.diasPdv >= comValor.length
                    ? "Tudo pelo PDV do hotel: inclui quem comeu e pagou direto no restaurante, não só os hóspedes."
                    : s.diasPdv > 0
                      ? `PDV dia a dia em ${s.diasPdv} de ${comValor.length} dias; nos outros, só o que foi para a conta dos quartos (o robô está completando a leitura).`
                      : "Ainda sem a leitura do PDV dia a dia: por enquanto, só o que foi para a conta dos quartos (o robô está completando a leitura)."}
                </p>
              )}
            </section>
          </div>

          {!temTotvs && produtos && produtos.length > 0 && (
            <section className="tp-painel">
              <div className="tp-painel-topo">
                <h3>Produtos vendidos no PDV</h3>
                <span className="tp-nota">{inteiro(produtos.length)} produtos · {reais(totalProdutos)} · com os 10%{produtos[0]?.fonte === "mes" ? " · leitura do mês" : ""}</span>
              </div>
              <ListaBarras itens={(todosProdutos ? produtos : produtos.slice(0, 15)).map((x) => ({ nome: titulo(x.item), valor: n(x.valor) }))} total={totalProdutos} />
              {produtos.length > 15 && (
                <button type="button" className="ghost small tp-obs" onClick={() => setTodosProdutos((v) => !v)}>
                  {todosProdutos ? "Mostrar só os 15 primeiros" : `Ver todos os ${produtos.length}`}
                </button>
              )}
            </section>
          )}

          <section className="tp-painel">
            <div className="tp-painel-topo">
              <h3>Dia a dia</h3>
              <button type="button" className="ghost small" onClick={() => setVerDias((v) => !v)} aria-expanded={verDias}>
                {verDias ? "Esconder" : "Ver a tabela"}
              </button>
            </div>
            {verDias && (
              <div className="tp-hotel-tabela-caixa">
                <table className="tp-hotel-tabela">
                  <thead><tr><th>Dia</th><th>Hospedagem</th><th>Restaurante</th><th>Total</th></tr></thead>
                  <tbody>
                    {comValor.map((d) => (
                      <tr key={d.dia}>
                        <td>{dataBr(d.dia)} <small>{SEMANA[diaSemana(d.dia)].slice(0, 3)}</small></td>
                        <td>{r0(hospDia(d))}</td>
                        <td>{r0(restDia(d))}</td>
                        <td>{r0(hospDia(d) + restDia(d))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
