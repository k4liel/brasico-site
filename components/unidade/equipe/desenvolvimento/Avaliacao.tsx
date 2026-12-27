"use client";
import { useRef, useState } from "react";
import { hojeFortaleza } from "@/lib/unidade/formato";
import { useGravarParte, useParte } from "../../area";
import { Estado, Etiqueta, Gaveta } from "../../ui";
import { CICLO, SITUACAO_AV, type AvaliacaoLinha } from "./Avaliacoes";
import { Campo, dia, Erro, juntar, useRascunho, type Novo } from "./comum";
import type { Escala } from "./Criterios";

// Dar nota por critério, concluir e registrar a devolutiva. "Não observado" não é zero: fica fora da conta.
type Item = { criterio_id: number; dimensao: string; observado: string | null; exemplos: string | null; escala: Escala; nota: number | null; nao_observado: boolean; nao_aplicavel: boolean; justificativa: string | null; evidencia: string | null };
type Dados = { avaliacao: AvaliacaoLinha; itens: Item[]; consolidado: { percentual: number | null; formula?: string; motivo?: string }; aviso: string };
type Props = { id: number; pessoa: string; fechar: () => void; mudou: () => void; criarPlano: (n: Novo) => void };
const respondido = (i: Item) => i.nota !== null || i.nao_observado || (i.nao_aplicavel && !!i.justificativa?.trim());
/** A escala descreve algumas notas; a do meio do caminho diz entre quais fica */
const nivel = ({ niveis }: Escala, n: number) => niveis[n] ?? (niveis[n - 1] && niveis[n + 1] ? `Entre a ${n - 1} e a ${n + 1}` : "");

export function Avaliacao(p: Props) {
  const l = useParte<Dados>("api_avaliacao", { id: p.id });
  const a = l.dados?.avaliacao;
  const [corrigir, setCorrigir] = useState(false);
  const gravou = () => { setCorrigir(false); p.mudou(); return l.reler(); };
  return (
    <Gaveta titulo={p.pessoa} sub={a && juntar(a.cargo, CICLO[a.ciclo], a.referencia, dia(a.data))} fechar={p.fechar}>
      <Estado l={l}>{(d) => (corrigir || d.avaliacao.status === "rascunho" || d.avaliacao.status === "incompleta"
        ? <Notas key={d.avaliacao.atualizado_em} d={d} gravou={gravou} voltar={corrigir ? () => setCorrigir(false) : undefined} />
        : <Resultado d={d} p={p} gravou={gravou} corrigir={() => setCorrigir(true)} />)}</Estado>
    </Gaveta>
  );
}

function Notas({ d, gravou, voltar }: { d: Dados; gravou: () => void; voltar?: () => void }) {
  const a = d.avaliacao, g = useGravarParte();
  const r = useRascunho(`avaliacao:${a.id}:${a.atualizado_em}`, { itens: d.itens, comentario: a.comentario ?? "" });
  const [cobrar, setCobrar] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const { itens, comentario } = r.v, feitos = itens.filter(respondido).length, falta = itens.length - feitos;
  const por = (id: number, m: Partial<Item>) => r.mudar({ itens: itens.map((i) => (i.criterio_id === id ? { ...i, ...m } : i)) });
  const salvar = async (finalizar: boolean) => {
    if (finalizar && falta) { setCobrar(true); lista.current?.children[itens.findIndex((i) => !respondido(i))]?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    const enviar = itens.map(({ criterio_id, nota, nao_observado, nao_aplicavel, justificativa, evidencia }) => ({ criterio_id, nota, nao_observado, nao_aplicavel, justificativa, evidencia }));
    if (await g.gravar("api_avaliacao_salvar", { id: a.id, itens: enviar, comentario, finalizar })) r.gravou(gravou);
  };
  return (
    <form className="un-form un-dv" onSubmit={(e) => { e.preventDefault(); salvar(true); }}>
      <div><div className="un-trilha"><i style={{ width: `${(feitos / Math.max(itens.length, 1)) * 100}%` }} /></div><p className="un-nota un-dv-conta">{feitos} de {itens.length} critérios</p></div>
      <div ref={lista}>{itens.map((i) => {
        const notas = Array.from({ length: i.escala.max - i.escala.min + 1 }, (_, k) => k + i.escala.min);
        const limpo = { nota: null, nao_observado: false, nao_aplicavel: false };
        return (
          <fieldset key={i.criterio_id} className="un-dv-crit" data-falta={(cobrar && !respondido(i)) || undefined}>
            <legend>{i.dimensao}</legend>
            {(i.observado || i.exemplos) && <p className="un-nota">{juntar(i.observado, i.exemplos)}</p>}
            <div className="un-dv-notas">{notas.map((n) => <button type="button" key={n} aria-pressed={i.nota === n} aria-label={juntar(`Nota ${n}`, nivel(i.escala, n))} onClick={() => por(i.criterio_id, { ...limpo, nota: i.nota === n ? null : n })}>{n}</button>)}</div>
            {i.nota !== null ? <p className="un-dv-nivel">{nivel(i.escala, i.nota)}</p>
              : !i.nao_observado && !i.nao_aplicavel && <ul className="un-dv-niveis">{Object.entries(i.escala.niveis).map(([n, t]) => <li key={n}><b>{n}</b>{t}</li>)}</ul>}
            <div className="un-chips un-quebra">
              <button type="button" aria-pressed={i.nao_observado} onClick={() => por(i.criterio_id, { ...limpo, nao_observado: !i.nao_observado })}>Não observado</button>
              <button type="button" aria-pressed={i.nao_aplicavel} onClick={() => por(i.criterio_id, { ...limpo, nao_aplicavel: !i.nao_aplicavel })}>Não se aplica</button>
            </div>
            {i.nao_aplicavel && <Campo rotulo="Por que não se aplica?" valor={i.justificativa} mudar={(justificativa) => por(i.criterio_id, { justificativa })} />}
            {i.nota !== null && <Campo rotulo="Evidência ou exemplo (se quiser)" valor={i.evidencia} mudar={(evidencia) => por(i.criterio_id, { evidencia })} />}
          </fieldset>
        );
      })}</div>
      <Campo rotulo="Comentário geral (se quiser)" linhas={3} valor={comentario} mudar={(c) => r.mudar({ comentario: c })} />
      <Erro>{g.erro}</Erro>
      {cobrar && falta > 0 && <p className="un-aviso" role="status">{falta === 1 ? "Falta 1 critério." : `Faltam ${falta} critérios.`} Sem ter visto, marque “Não observado”: não conta como zero.</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo}>{g.indo ? "Gravando…" : "Concluir"}</button>
        {voltar ? <button type="button" className="un-bt" onClick={voltar}>Voltar</button> : <button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar(false)}>Gravar rascunho</button>}</div>
    </form>
  );
}

function Resultado({ d, p, gravou, corrigir }: { d: Dados; p: Props; gravou: () => void; corrigir: () => void }) {
  const a = d.avaliacao, g = useGravarParte(), hoje = hojeFortaleza();
  const [em, setEm] = useState(hoje);
  const encerrada = a.status === "devolutiva_realizada";
  return (
    <div className="un-dv">
      <Etiqueta s={encerrada ? "ok" : "atencao"}>{encerrada ? `Devolutiva em ${dia(a.devolutiva_em!)}` : SITUACAO_AV[a.status]}</Etiqueta>
      {d.consolidado.percentual !== null ? <div className="un-dv-total"><b>{d.consolidado.percentual}%</b><p className="un-nota">{d.consolidado.formula}</p></div> : <p className="un-nota">Sem nota consolidada. {d.consolidado.motivo}</p>}
      <dl className="un-dv-lido">{d.itens.map((i) => <div key={i.criterio_id}><dt>{i.dimensao}</dt>
        <dd>{i.nota !== null ? <><b>{i.nota} de {i.escala.max}</b> {nivel(i.escala, i.nota)}</> : i.nao_observado ? "Não observado" : `Não se aplica. ${i.justificativa}`}{i.evidencia && <small>{i.evidencia}</small>}</dd></div>)}
        {a.comentario && <div><dt>Comentário geral</dt><dd>{a.comentario}</dd></div>}<div><dt>Avaliador</dt><dd>{a.avaliador}</dd></div></dl>
      <p className="un-nota">{d.aviso}</p>
      {!encerrada && <form className="un-form un-dv-fim" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("api_avaliacao_salvar", { id: a.id, devolutiva_em: em })) gravou(); }}>
        <Campo rotulo="Devolutiva realizada em" type="date" min={a.data} max={hoje} valor={em} mudar={setEm} nota="Depois da devolutiva, as notas não mudam mais." />
        <Erro>{g.erro}</Erro>
        <button className="un-bt p un-largo" disabled={g.indo || !em}>{g.indo ? "Gravando…" : "Registrar devolutiva"}</button>
      </form>}
      <div className="un-botoes">
        <button type="button" className="un-bt" onClick={() => p.criarPlano({ colaborador_id: a.colaborador_id, origem_ref: `avaliacao:${a.id}` })}>Criar plano</button>
        {!encerrada && <button type="button" className="un-bt" onClick={corrigir}>Corrigir notas</button>}
      </div>
    </div>
  );
}
