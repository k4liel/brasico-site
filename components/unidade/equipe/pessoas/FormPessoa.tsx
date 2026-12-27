"use client";
import { useState } from "react";
import { diasEntre } from "@/lib/unidade/formato";
import { useGravarParte } from "../../area";
import { DADO, GRUPOS, Opcoes, SETORES, SITUACOES, VINCULOS, type Cadastro } from "./comum";

const CAMPOS = ["nome", "cargo", "setor", "grupo_funcao", "vinculo", "gestor", "inicio_real", "experiencia_fim", "experiencia_prorrogacao_fim", "observacoes"] as const;
const SO_AO_EDITAR = ["situacao_contratual", "documentacao_status", "aso_status", "status_dado"] as const; // ao incluir, a função ignora
type Campo = (typeof CAMPOS)[number] | (typeof SO_AO_EDITAR)[number];

/** Incluir (sem `c`) ou editar o cadastro. A gravação troca todos os campos: por isso vão todos. */
export function FormPessoa({ c, gestores = [], lendo = false, pronto, cancelar }: { c?: Cadastro; gestores?: string[]; lendo?: boolean; pronto: (id: number) => void; cancelar?: () => void }) {
  const g = useGravarParte();
  const campos: Campo[] = c ? [...CAMPOS, ...SO_AO_EDITAR] : [...CAMPOS];
  const [f, setF] = useState(() => Object.fromEntries([...CAMPOS, ...SO_AO_EDITAR].map((k) => [k, c?.[k] ?? (k === "vinculo" ? "a definir" : "")])) as Record<Campo, string>);
  const por = (k: Campo) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const fim = f.experiencia_prorrogacao_fim || f.experiencia_fim, dias = f.inicio_real && fim ? diasEntre(f.inicio_real, fim) + 1 : null;
  const salvar = async () => {
    const r = await g.gravar<{ id: number }>("api_colaborador_salvar", { id: c?.id, ...Object.fromEntries(campos.map((k) => [k, f[k].trim() || null])) });
    if (r) pronto(r.ok.id);
  };
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (f.nome.trim()) salvar(); }}>
      <label>Nome completo<input value={f.nome} onChange={por("nome")} maxLength={120} autoComplete="off" /></label>
      <div className="un-dois">
        <label>Cargo<input value={f.cargo} onChange={por("cargo")} maxLength={80} autoComplete="off" /></label>
        <label>Setor<select value={f.setor} onChange={por("setor")}><Opcoes de={SETORES} atual={c?.setor} vazio /></select></label>
      </div>
      <div className="un-dois">
        <label>Vínculo<select value={f.vinculo} onChange={por("vinculo")}><Opcoes de={VINCULOS} atual={c?.vinculo} /></select></label>
        <label>Grupo de avaliação<select value={f.grupo_funcao} onChange={por("grupo_funcao")}><Opcoes de={GRUPOS} atual={c?.grupo_funcao} vazio /></select></label>
      </div>
      <label>Gestor<input value={f.gestor} onChange={por("gestor")} list="un-ps-gestores" maxLength={80} autoComplete="off" />{!c && <small>Em branco, fica com o gerente da casa.</small>}</label>
      <datalist id="un-ps-gestores">{gestores.map((x) => <option key={x} value={x} />)}</datalist>
      {c && <label>Situação contratual<select value={f.situacao_contratual} onChange={por("situacao_contratual")}><Opcoes de={SITUACOES} atual={c.situacao_contratual} /></select>{f.situacao_contratual === "desligado" && <small>A pessoa sai da lista da equipe e fica em Saíram.</small>}</label>}
      <div className="un-dois">
        <label>Início real<input type="date" value={f.inicio_real} onChange={por("inicio_real")} /></label>
        <label>Fim da experiência<input type="date" value={f.experiencia_fim} onChange={por("experiencia_fim")} /></label>
        <label>Fim da prorrogação<input type="date" value={f.experiencia_prorrogacao_fim} onChange={por("experiencia_prorrogacao_fim")} /></label>
      </div>
      {dias !== null && <p className="un-nota">{dias > 90 ? `São ${dias} dias de experiência. O limite da lei é 90, já com a prorrogação.` : dias > 0 ? `${dias} ${dias === 1 ? "dia" : "dias"} de experiência, de no máximo 90.` : "A experiência termina antes do início. Confira as datas."}</p>}
      {c && <div className="un-dois">
        <label>Documentação<input value={f.documentacao_status} onChange={por("documentacao_status")} maxLength={60} autoComplete="off" /></label>
        <label>Exame (ASO)<input value={f.aso_status} onChange={por("aso_status")} maxLength={60} autoComplete="off" /></label>
      </div>}
      {c && <label>Situação do dado<select value={f.status_dado} onChange={por("status_dado")}><Opcoes de={DADO} atual={c.status_dado} /></select><small>Marque Confirmado quando tiver conferido o cadastro.</small></label>}
      <label>Observações<textarea value={f.observacoes} onChange={por("observacoes")} maxLength={1000} /></label>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || lendo || !f.nome.trim()}>{g.indo || lendo ? "Gravando…" : c ? "Gravar" : "Incluir"}</button>{cancelar && <button type="button" className="un-bt" disabled={g.indo} onClick={cancelar}>Voltar</button>}</div>
    </form>
  );
}
