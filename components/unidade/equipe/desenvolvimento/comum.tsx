"use client";
import { useState, type ReactNode } from "react";
import { diaMes, hojeFortaleza } from "@/lib/unidade/formato";
import { quemConta } from "../../estoque/fila";
import { Etiqueta } from "../../ui";
import { useGravarPorCima } from "../gravar";
import { saiu } from "../pessoas/comum";

export type Pessoa = { id: number; nome: string; cargo: string | null; setor: string | null; gestor: string | null; situacao_contratual: string; etapa: string };
/** O que já vem escolhido ao criar algo: a pessoa do filtro, ou a conversa/avaliação de onde o plano nasceu */
export type Novo = { colaborador_id?: number; origem_ref?: string };
export type Visao = { quem: number; pessoas: Pessoa[]; novo: Novo | null; fecharNovo: () => void; criarPlano: (n: Novo) => void };
/** Uma linha de `acoes`: o que ficou combinado numa conversa */
export type Combinado = { id: number; assunto: string; responsavel: string; prazo: string | null; status: string; proxima_acao: string | null; evidencia: string | null };

export const aberto = (c: Combinado) => ["aberta", "em_andamento", "aguardando"].includes(c.status);
/** 22/12, com o ano quando não é o de hoje */
export const dia = (d: string) => (d.slice(0, 4) === hojeFortaleza().slice(0, 4) ? diaMes(d) : `${diaMes(d)}/${d.slice(0, 4)}`);
export const juntar = (...p: (string | null | undefined | false)[]) => p.filter(Boolean).join(" · ");

/** O prazo de algo em aberto: vencido e hoje chamam a atenção; o resto é só a data */
export const Prazo = ({ d }: { d: string | null }) => {
  const hoje = hojeFortaleza();
  return !d ? null : d < hoje ? <Etiqueta s="grave">Venceu {dia(d)}</Etiqueta> : d === hoje ? <Etiqueta s="atencao">Hoje</Etiqueta> : <span className="un-dv-ate">até {dia(d)}</span>;
};
export const Linha = ({ titulo, sub, lado, abrir }: { titulo: string; sub?: ReactNode; lado?: ReactNode; abrir: () => void }) => (
  <li className="un-ct-l"><button type="button" onClick={abrir}><span><b>{titulo}</b>{sub && <small>{sub}</small>}</span><span className="un-nota-v">{lado}</span></button></li>
);
export function Filtro<T extends string>({ opcoes, valor, mudar }: { opcoes: [T, string, number][]; valor: T; mudar: (v: T) => void }) {
  return <div className="un-chips" role="group" aria-label="Situação">{opcoes.map(([id, nome, n]) => <button type="button" key={id} aria-pressed={valor === id} onClick={() => mudar(id)}>{nome} <i>{n}</i></button>)}</div>;
}
/** Quem saiu da casa só aparece se já era a pessoa escolhida */
export const EscolherPessoa = ({ pessoas, valor, mudar, vazio = "Escolha" }: { pessoas: Pessoa[]; valor: number | null | undefined; mudar: (id: number | null) => void; vazio?: string }) => (
  <label>Pessoa<select value={valor ?? ""} onChange={(e) => mudar(+e.target.value || null)}><option value="">{vazio}</option>{pessoas.filter((p) => !saiu(p) || p.id === valor).map((p) => <option key={p.id} value={p.id}>{juntar(p.nome, p.cargo)}</option>)}</select></label>
);
/** Campo de uma linha, ou de várias com `linhas` */
export function Campo({ rotulo, valor, mudar, linhas, nota, ...resto }: { rotulo: string; valor: string | null | undefined; mudar: (v: string) => void; linhas?: number; nota?: ReactNode; type?: string; min?: string; max?: string; step?: string; placeholder?: string; list?: string }) {
  const p = { value: valor ?? "", onChange: (e: { target: { value: string } }) => mudar(e.target.value), ...resto };
  return <label>{rotulo}{linhas ? <textarea {...p} rows={linhas} /> : <input autoComplete="off" {...p} />}{nota && <small>{nota}</small>}</label>;
}
export const Erro = ({ children }: { children: string }) => (children ? <p className="un-erro" role="alert">{children}</p> : null);

/** O que está sendo escrito fica guardado na aba até gravar: fechar a gaveta sem querer, ou o celular recarregar a página, não perde nada.
    É de quem escreveu: outra pessoa que entre na mesma aba não vê. Guarda só o que foi mudado; o resto é sempre o que está no banco. */
export function useRascunho<T extends object>(chave: string, inicial: T) {
  const eu = quemConta(), k = `un-rascunho:${eu}:${chave}`;
  const [mudou, setMudou] = useState<Partial<T>>(() => { try { return JSON.parse(sessionStorage.getItem(k) ?? "{}"); } catch { return {}; } });
  const mudar = (novo: Partial<T>) => { const x = { ...mudou, ...novo }; setMudou(x); if (eu) try { sessionStorage.setItem(k, JSON.stringify(x)); } catch { /* sem espaço: segue só na tela */ } };
  /** Gravou: o rascunho some, e o formulário só volta ao que está no banco depois da releitura */
  const gravou = async (reler: () => unknown) => { sessionStorage.removeItem(k); await reler(); setMudou({}); };
  return { v: { ...inicial, ...mudou }, mudar, gravou };
}

/** Os combinados de uma conversa. Tocar num que está em aberto abre como resolver. */
export function Combinados({ lista, depois }: { lista: Combinado[]; depois: () => void }) {
  const [qual, setQual] = useState(0);
  return (
    <ul className="un-linhas un-baixas">{lista.map((c) => (aberto(c) ? (
      <li key={c.id} className="un-ct-l un-dv-comb">
        <button type="button" aria-expanded={qual === c.id} onClick={() => setQual(qual === c.id ? 0 : c.id)}><span><b>{c.assunto}</b><small>{c.responsavel}</small></span><Prazo d={c.prazo} /></button>
        {qual === c.id && <Resolver c={c} reler={depois} depois={() => { setQual(0); depois(); }} />}
      </li>
    ) : <li key={c.id} className="un-ct-l"><div><span><b>{c.assunto}</b><small>{juntar(c.responsavel, c.evidencia)}</small></span><Etiqueta s={c.status === "concluida" ? "ok" : undefined}>{c.status === "concluida" ? "Concluída" : "Cancelada"}</Etiqueta></div></li>))}</ul>
  );
}
function Resolver({ c, reler, depois }: { c: Combinado; reler: () => void; depois: () => void }) {
  const g = useGravarPorCima();
  const [m, setM] = useState<{ evidencia?: string; prazo?: string }>({});
  const evidencia = m.evidencia ?? c.evidencia ?? "", prazo = m.prazo ?? c.prazo ?? "";
  const salvar = async (status = c.status) => { if (await g.gravar("api_acao_salvar", c, { evidencia, prazo, status }, reler)) depois(); };
  return (
    <div className="un-form un-dv-resolver">
      {c.proxima_acao && <p className="un-nota">{c.proxima_acao}</p>}
      <Campo rotulo="Evidência ou resultado" linhas={2} valor={evidencia} mudar={(x) => setM({ ...m, evidencia: x })} nota={!evidencia.trim() && "Escreva para poder concluir."} />
      <Campo rotulo="Prazo" type="date" valor={prazo} mudar={(x) => setM({ ...m, prazo: x })} />
      <Erro>{g.erro}</Erro>
      <div className="un-botoes">
        <button type="button" className="un-bt p" disabled={g.indo || !evidencia.trim()} onClick={() => salvar("concluida")}>Concluir</button>
        {prazo !== (c.prazo ?? "") && <button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar()}>Mudar o prazo</button>}
        <button type="button" className="un-bt" disabled={g.indo} onClick={() => salvar("cancelada")}>Cancelar ação</button>
      </div>
    </div>
  );
}
