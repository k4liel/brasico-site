"use client";
import { useState } from "react";
import { useGravarParte, useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Gaveta, Vazio } from "../../ui";
import { Avaliacao } from "./Avaliacao";
import { Campo, dia, Erro, EscolherPessoa, Filtro, juntar, Linha, type Novo, type Pessoa, type Visao } from "./comum";
import { Criterios, type Criterio } from "./Criterios";

export type SituacaoAv = "rascunho" | "incompleta" | "concluida" | "devolutiva_realizada";
export type AvaliacaoLinha = { id: number; colaborador_id: number; pessoa: string; cargo: string | null; ciclo: string; referencia: string | null; data: string; avaliador: string; status: SituacaoAv; atualizado_em: string; comentario: string | null; devolutiva_em: string | null };
export const SITUACAO_AV: Record<SituacaoAv, string> = { rascunho: "Rascunho", incompleta: "Incompleta", concluida: "Concluída", devolutiva_realizada: "Devolutiva realizada" };
export const CICLO: Record<string, string> = { experiencia: "Avaliação de experiência", periodica: "Avaliação periódica", autoavaliacao: "Autoavaliação", lideranca: "Avaliação pela liderança" };
type Grupo = "fazer" | "concluida" | "devolutiva_realizada" | "criterios";
const grupoDe = (s: SituacaoAv): Grupo => (s === "rascunho" || s === "incompleta" ? "fazer" : s);

export function Avaliacoes({ quem, pessoas, novo, fecharNovo, criarPlano }: Visao) {
  const l = useParte<{ avaliacoes: AvaliacaoLinha[]; criterios: Criterio[] }>("api_avaliacoes");
  const [grupo, setGrupo] = useState<Grupo>("fazer");
  const [aberta, setAberta] = useState<{ id: number; pessoa: string } | null>(null);
  return (
    <Estado l={l}>{(d) => {
      const dela = d.avaliacoes.filter((a) => !quem || a.colaborador_id === quem), vistas = dela.filter((a) => grupoDe(a.status) === grupo);
      const n = (g: Grupo) => dela.filter((a) => grupoDe(a.status) === g).length;
      return (
        <>
          <Filtro<Grupo> valor={grupo} mudar={setGrupo} opcoes={[["fazer", "Em andamento", n("fazer")], ["concluida", "Concluídas", n("concluida")], ["devolutiva_realizada", "Devolutiva realizada", n("devolutiva_realizada")], ["criterios", "Critérios", d.criterios.length]]} />
          {grupo === "criterios" ? <Criterios lista={d.criterios} mudou={l.reler} />
            : vistas.length ? <Bloco><ul className="un-linhas">{vistas.map((a) => <Linha key={a.id} titulo={a.pessoa} sub={juntar(CICLO[a.ciclo], a.referencia, a.avaliador)} abrir={() => setAberta(a)}
              lado={<>{a.status === "concluida" ? <Etiqueta s="atencao">Falta a devolutiva</Etiqueta> : <Etiqueta s={a.status === "incompleta" ? "atencao" : a.status === "rascunho" ? undefined : "ok"}>{SITUACAO_AV[a.status]}</Etiqueta>}<b>{dia(a.data)}</b></>} />)}</ul></Bloco>
              : <Vazio titulo={grupo === "fazer" ? "Nenhuma avaliação em andamento." : "Nada aqui ainda."} />}
          {novo && <Nova semente={novo} pessoas={pessoas} fechar={fecharNovo} pronto={(a) => { fecharNovo(); l.reler(); setGrupo("fazer"); setAberta(a); }} />}
          {aberta && <Avaliacao key={aberta.id} id={aberta.id} pessoa={aberta.pessoa} fechar={() => setAberta(null)} mudou={l.reler} criarPlano={criarPlano} />}
        </>
      );
    }}</Estado>
  );
}

function Nova({ semente, pessoas, fechar, pronto }: { semente: Novo; pessoas: Pessoa[]; fechar: () => void; pronto: (a: { id: number; pessoa: string }) => void }) {
  const g = useGravarParte();
  const [f, setF] = useState({ colaborador_id: semente.colaborador_id ?? null, ciclo: "experiencia", referencia: "", avaliador: "" });
  return (
    <Gaveta titulo="Nova avaliação" fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); const r = await g.gravar<{ id: number }>("api_avaliacao_criar", f); if (r) pronto({ id: r.ok.id, pessoa: pessoas.find((p) => p.id === f.colaborador_id)!.nome }); }}>
        <EscolherPessoa pessoas={pessoas} valor={f.colaborador_id} mudar={(colaborador_id) => setF({ ...f, colaborador_id })} />
        <label>Ciclo<select value={f.ciclo} onChange={(e) => setF({ ...f, ciclo: e.target.value })}>{Object.entries(CICLO).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>
        <Campo rotulo="Referência (se quiser)" valor={f.referencia} mudar={(referencia) => setF({ ...f, referencia })} placeholder="30 dias, 1º semestre" />
        <Campo rotulo="Avaliador" list="un-dv-nomes" valor={f.avaliador} mudar={(avaliador) => setF({ ...f, avaliador })} placeholder="Você" />
        <Erro>{g.erro}</Erro>
        <button className="un-bt p un-largo" disabled={g.indo || !f.colaborador_id}>{g.indo ? "Gravando…" : "Criar e avaliar"}</button>
      </form>
    </Gaveta>
  );
}
