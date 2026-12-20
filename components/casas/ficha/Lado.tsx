"use client";
import type { ReactNode } from "react";
import { linhaDoPrazo, textoDaLista } from "@/lib/casas/ficha";
import { dia, mesCurto, mesNome, pl, quando, umAnoDepois } from "@/lib/casas/formato";
import type { Linha, Prazo } from "@/lib/casas/tipos";
import { Copiar } from "../ui";

// Ao lado da folha: os próximos 12 meses e quem resolve o que está em aberto. Em tela menor viram duas faixas que abrem.

export type Gente = { nome: string; linhas: Linha[] }[];
export const somar = (linhas: Linha[]) => linhas.reduce((n, l) => n + l.pendencias.length, 0);

function Faixa({ largo, titulo, resumo, ao, children }: { largo: boolean; titulo: string; resumo: string; ao?: ReactNode; children: ReactNode }) {
  if (largo) return <section className="fc-bloco"><header><h2>{titulo}</h2>{ao}</header>{children}</section>;
  return (
    <details className="fc-bloco">
      <summary><h2>{titulo}</h2><span>{resumo}</span><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" /></svg></summary>
      {ao}{children}
    </details>
  );
}

const textoDo = (p: Prazo, hoje: string) => {
  const q = quando(p.data, hoje);
  return p.tipo === "feriado" ? q : p.vencido ? `venceu ${q}` : p.tipo === "renovar" ? `pedir a renovação ${q}` : `vence ${q}`;
};

export function Proximos({ prazos, hoje, largo, feriados, aoTrocarFeriados, aoAbrir }: {
  prazos: Prazo[]; hoje: string; largo: boolean; feriados: boolean; aoTrocarFeriados?: () => void; aoAbrir: (linha: string) => void;
}) {
  const ate = umAnoDepois(hoje), vencidos = prazos.filter((p) => p.vencido), ano = prazos.filter((p) => !p.vencido && p.data <= ate), depois = prazos.filter((p) => p.data > ate);
  const meses = new Map<string, Prazo[]>();
  for (const p of ano) meses.set(p.data.slice(0, 7), [...(meses.get(p.data.slice(0, 7)) ?? []), p]);
  const primeiro = prazos.find((p) => p.tipo !== "feriado") ?? prazos[0];
  const prazo = (p: Prazo, conteudo: ReactNode) => (
    <button type="button" key={p.id} className={`fc-ev fc-prazo${p.vencido ? " fc-vencido" : p.perto ? " fc-perto" : ""}`} onClick={() => aoAbrir(linhaDoPrazo(p))}>{conteudo}</button>
  );
  return (
    <Faixa largo={largo} titulo="Próximos 12 meses" resumo={primeiro ? `${primeiro.nome}, ${textoDo(primeiro, hoje)}` : "Nenhum prazo guardado"}
      ao={aoTrocarFeriados && <button type="button" className="fc-liga" role="switch" aria-checked={feriados} onClick={aoTrocarFeriados}>Feriados<i aria-hidden="true" /></button>}>
      <div className="fc-tempo">
        {vencidos.map((p) => <div className="fc-mes" key={p.id}><span className="fc-quando">venceu</span><div>{prazo(p, <span><strong>{p.nome}</strong><small>{dia(p.data)}, {quando(p.data, hoje)}</small></span>)}</div></div>)}
        <p className="fc-hoje">hoje, {+hoje.slice(8)} de {mesNome(hoje)}</p>
        {[...meses].map(([mes, ps], i) => (
          <div className="fc-mes" key={mes}>
            <span className="fc-quando"><b>{mesCurto(`${mes}-01`)}</b>{(i === 0 || mes.endsWith("-01")) && mes.slice(0, 4)}</span>
            <div>
              {ps.map((p) => p.tipo === "feriado"
                ? <p className="fc-ev" key={p.id}><b>{p.data.slice(8)}</b><span>{p.nome}</span></p>
                : prazo(p, <><b>{p.data.slice(8)}</b><span><strong>{p.nome.replace(/^Renovar: /, "")}</strong><small>{textoDo(p, hoje)}{p.nota && <span>{p.nota}</span>}</small></span></>))}
            </div>
          </div>
        ))}
      </div>
      {!ano.length && <p className="fc-nota">Nenhum prazo guardado para os próximos 12 meses.</p>}
      {depois.length > 0 && <p className="fc-nota">Depois disso: {depois.map((p, i) => <span key={p.id}>{i > 0 && ", "}<button type="button" onClick={() => aoAbrir(linhaDoPrazo(p))}>{p.nome}</button> em {dia(p.data)}</span>)}.</p>}
    </Faixa>
  );
}

export function QuemResolve({ gente, atual, largo, casa, hoje, aoEscolher }: { gente: Gente; atual?: string; largo: boolean; casa: string; hoje: string; aoEscolher: (nome: string | null) => void }) {
  return (
    <Faixa largo={largo} titulo="Quem resolve" resumo={gente.slice(0, 2).map((q) => `${q.nome} ${somar(q.linhas)}`).join(", ") + (gente.length > 2 ? ` e mais ${gente.length - 2}` : "")}>
      <p className="fc-nota">Clique num nome para ver só o que é dele e copiar a lista.</p>
      <ul className="fc-gentes">
        {gente.map((q) => {
          const campos = [...new Set(q.linhas.map((l) => l.rotulo.replace(/, (.+)$/, " ($1)")))], resto = campos.length - 4, on = atual === q.nome;
          return (
            <li key={q.nome} className={on ? "on" : undefined}>
              <button type="button" aria-pressed={on} onClick={() => aoEscolher(on ? null : q.nome)}>
                <strong>{q.nome}</strong><em aria-label={pl(somar(q.linhas), "item", "itens")}>{somar(q.linhas)}</em>
                <span>{(resto > 1 ? campos.slice(0, 4) : campos).join(", ")}{resto > 1 && ` e mais ${resto}`}</span>
              </button>
              {on && <Copiar texto={textoDaLista(casa, hoje, q.linhas)} rotulo="Copiar a lista" />}
            </li>
          );
        })}
      </ul>
    </Faixa>
  );
}
