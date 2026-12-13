"use client";

import { MESES, dataBr, maiuscula, nomeMes, pct, plural, reais, somarMeses } from "@/lib/totvs-painel";

// Topo da página de faturamento: título com o período, o total do mês e um cartão por operação
// (restaurantes da TOTVS e hotéis inteiros do PMS). Recebe tudo pronto do Totvs.tsx.

export type CartaoOperacao = {
  id: string;
  tipo: "restaurante" | "hotel";
  nome: string;
  total: number;
  ativo: boolean;
  carregando: boolean;
  // Restaurante que ainda não teve nenhuma venda na TOTVS (casa nova, ex.: João Pessoa)
  emBreve?: boolean;
  encerradaEm?: string | null;
  aoVivo?: boolean;
  ate?: string | null;
  dias?: { com: number; esperados: number };
  revisar?: number;
  partes?: { hospedagem: number; restaurante: number };
};

export default function FaturamentoTopo({
  mes, meses, anos, mesBloqueado, onMes, cartoes, total, carregando, onEscolher,
}: {
  mes: string;
  meses: string[];
  anos: string[];
  mesBloqueado: (m: string) => boolean;
  onMes: (m: string) => void;
  cartoes: CartaoOperacao[];
  total: number;
  carregando: boolean;
  onEscolher: (c: CartaoOperacao) => void;
}) {
  const restaurantes = cartoes.filter((c) => c.tipo === "restaurante").reduce((a, c) => a + c.total, 0);
  const hoteis = cartoes.filter((c) => c.tipo === "hotel").reduce((a, c) => a + c.total, 0);
  const emBreve = cartoes.filter((c) => c.emBreve).length;
  const operando = cartoes.length - emBreve;
  const aoVivo = cartoes.some((c) => c.aoVivo);
  const anterior = somarMeses(mes, -1);
  const seguinte = somarMeses(mes, 1);
  const podeAnterior = meses.includes(anterior) && !mesBloqueado(anterior);
  const podeSeguinte = meses.includes(seguinte) && !mesBloqueado(seguinte);

  return (
    <>
      <header className="tp-cabeca">
        <div className="tp-cabeca-texto">
          <span className="tp-sobre">Restaurantes e hotéis</span>
          <h1>Faturamento das operações</h1>
          <p className="tp-cabeca-sub">
            {maiuscula(nomeMes(mes))} · {plural(operando, "operação", "operações")}
            {emBreve > 0 && ` · ${emBreve === 1 ? "1 começa" : `${emBreve} começam`} em breve`}
            {aoVivo && <span className="tp-vivo"><i aria-hidden="true" />ao vivo</span>}
          </p>
        </div>

        {/* Período: setas para o mês ao lado e as duas caixas; meses sem dados ficam desativados */}
        <nav className="tp-periodo" aria-label="Escolher período">
          <button type="button" className="tp-periodo-seta" onClick={() => onMes(anterior)} disabled={!podeAnterior} aria-label="Mês anterior">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <select aria-label="Mês" value={mes.slice(5)} onChange={(e) => onMes(`${mes.slice(0, 4)}-${e.target.value}`)}>
            {MESES.map((nome, i) => {
              const mm = String(i + 1).padStart(2, "0");
              const m = `${mes.slice(0, 4)}-${mm}`;
              return <option key={mm} value={mm} disabled={!meses.includes(m) || mesBloqueado(m)}>{maiuscula(nome)}</option>;
            })}
          </select>
          <select aria-label="Ano" value={mes.slice(0, 4)}
            onChange={(e) => { const a = e.target.value; onMes(meses.find((m) => m.startsWith(a) && m.slice(5) === mes.slice(5)) ?? meses.filter((m) => m.startsWith(a)).pop() ?? mes); }}>
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <button type="button" className="tp-periodo-seta" onClick={() => onMes(seguinte)} disabled={!podeSeguinte} aria-label="Próximo mês">
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </nav>
      </header>

      <section className="tp-geral" aria-label="Faturamento das operações">
        <div className="tp-geral-total">
          <span className="tp-rotulo">Faturamento no mês</span>
          <b className="tp-numero tp-numero-xl">{carregando ? "—" : reais(total)}</b>
          {!carregando && total > 0 && (
            <>
              <span className="tp-geral-barra" aria-hidden="true">
                <i className="tp-cor-comida" style={{ width: `${(restaurantes / total) * 100}%` }} />
                <i className="tp-cor-hosp" style={{ width: `${(hoteis / total) * 100}%` }} />
              </span>
              <ul className="tp-geral-divisao">
                <li><i className="tp-cor-comida" aria-hidden="true" /><span>Restaurantes</span><b>{reais(restaurantes)}</b><em>{pct(restaurantes / total)}</em></li>
                {hoteis > 0 && <li><i className="tp-cor-hosp" aria-hidden="true" /><span>Hotéis</span><b>{reais(hoteis)}</b><em>{pct(hoteis / total)}</em></li>}
              </ul>
            </>
          )}
        </div>

        <div className="tp-geral-unidades">
          {cartoes.map((c) => {
            const parte = total && !c.carregando ? c.total / total : 0;
            return (
              <button key={c.id} type="button" className={`tp-unidade${c.ativo ? " on" : ""}${c.emBreve ? " breve" : ""}`}
                onClick={() => onEscolher(c)} aria-pressed={c.ativo}>
                <span className="tp-unidade-topo">
                  <span className="tp-unidade-tipo">{c.tipo === "hotel" ? "Hotel" : "Restaurante"}</span>
                  {c.emBreve ? <span className="tp-etiqueta">Em breve</span>
                    : c.encerradaEm ? <span className="tp-etiqueta">Encerrada</span>
                    : c.aoVivo ? <span className="tp-vivo"><i aria-hidden="true" />hoje</span> : null}
                </span>
                <span className="tp-unidade-nome" title={c.nome}>{c.nome}</span>
                {c.emBreve ? (
                  <>
                    <b className="tp-numero tp-numero-vazio">—</b>
                    <span className="tp-nota">Ainda sem vendas na TOTVS. Entra aqui sozinho na primeira venda.</span>
                  </>
                ) : (
                  <>
                    <b className="tp-numero">{c.carregando ? "—" : reais(c.total)}</b>
                    <span className="tp-participa" aria-hidden="true"><i style={{ width: `${parte * 100}%` }} /></span>
                    {c.partes && (
                      <ul className="tp-unidade-partes">
                        <li><i className="tp-cor-hosp" aria-hidden="true" /><span>Hospedagem</span><b>{c.carregando ? "—" : reais(c.partes.hospedagem)}</b></li>
                        <li><i className="tp-cor-comida" aria-hidden="true" /><span>Restaurante</span><b>{c.carregando ? "—" : reais(c.partes.restaurante)}</b></li>
                      </ul>
                    )}
                    <span className="tp-unidade-rodape">
                      <span>{parte ? `${pct(parte)} do total` : ""}</span>
                      <span>{c.ate ? `até ${dataBr(c.ate)}` : ""}</span>
                    </span>
                    {c.dias && c.dias.esperados > c.dias.com && (
                      <span className="tp-selo">{plural(c.dias.esperados - c.dias.com, "dia faltando", "dias faltando")}</span>
                    )}
                    {!!c.revisar && <span className="tp-selo">{c.revisar} para revisar</span>}
                    {c.encerradaEm && <span className="tp-encerrada">Encerrada em {dataBr(c.encerradaEm)}</span>}
                  </>
                )}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
