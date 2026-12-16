"use client";

import { MESES, SEMANA, dataBr, diaSemana, diasNoMes, nomeMes, reais } from "@/lib/totvs-painel";
import { Barras, milCurto, reaisInt } from "./ui";

// Gráfico "Faturamento por dia" do mês, o mesmo nos restaurantes e nos hotéis (16/12/2026, pedido do dono):
// uma barra por dia do mês, linha da média dos dias fechados; clicar na barra escolhe o dia.

const nomeDia = (d: string) => `${SEMANA[diaSemana(d)]}, ${+d.slice(8, 10)} de ${MESES[+d.slice(5, 7) - 1]}`;

export default function FaturamentoPorDia({ mes, hoje, total, valores, escolhido, onEscolher, detalhe }: {
  mes: string;
  hoje: string;
  total: number;                             // total do mês (o mesmo dos números do mês)
  valores: { dia: string; valor: number }[]; // só os dias com movimento
  escolhido: string | null;
  onEscolher: (dia: string) => void;         // quem chama ignora os dias que não abrem
  detalhe?: (dia: string) => string;         // texto a mais ao passar o mouse
}) {
  const porDia = new Map(valores.map((x) => [x.dia, x.valor]));
  const melhor = valores.reduce<{ dia: string; valor: number } | null>((m, x) => (!m || x.valor > m.valor ? x : m), null);
  // A média usa só os dias fechados: o de hoje ainda está em andamento
  const fechados = valores.filter((x) => x.dia < hoje);
  const media = fechados.length ? fechados.reduce((a, x) => a + x.valor, 0) / fechados.length : 0;
  return (
    <>
      <div className="fa-topo">
        <h3>Faturamento por dia · {nomeMes(mes)}</h3>
        {melhor && <span className="fa-nota">total <b>{reaisInt(total)}</b> · melhor dia <b>{dataBr(melhor.dia)}</b>, {reaisInt(melhor.valor)}</span>}
      </div>
      {valores.length > 0 ? (
        <Barras altura={250} largura={900} rotuloMin={0.01} destaque={escolhido ? `d${escolhido}` : null}
          formato={(v) => (v >= 10000 ? `${Math.round(v / 1000)}k` : milCurto(v))}
          linha={media > 0 ? { valor: media, rotulo: `média ${reaisInt(media)}` } : null}
          onClique={(k) => onEscolher(k.slice(1))}
          dados={Array.from({ length: diasNoMes(mes) }, (_, i) => {
            const dia = `${mes}-${String(i + 1).padStart(2, "0")}`;
            const valor = porDia.get(dia) ?? 0;
            return {
              chave: `d${dia}`, rotulo: String(i + 1), valor, forte: [5, 6, 0].includes(diaSemana(dia)),
              titulo: `${nomeDia(dia)}: ${valor ? reais(valor) : dia > hoje ? "ainda não chegou" : "sem vendas"}${dia === hoje ? " (em andamento)" : ""}${valor && detalhe ? ` · ${detalhe(dia)}` : ""}`,
            };
          })} />
      ) : <p className="fa-vazio">Sem vendas neste mês.</p>}
    </>
  );
}
