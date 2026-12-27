"use client";
import { useState, type ReactNode } from "react";
import { useParte } from "../../area";
import { useGravarPorCima } from "../../equipe/gravar";
import { saiu, type Pessoa } from "../../equipe/pessoas/comum";
import { lerDinheiro } from "../../estoque/ContagemFechada";
import { maiuscula, MODULOS, SEM_DONO, STATUS, type Controle, type Fornecedor, type Modulo, type Status } from "./controles";

const DADOS = { administracao: ["valor", "fornecedor", "aprovador", "validade"], franquia: ["versao", "evidencia"] };

/** Criar ou mudar um registro de despesas (administracao) ou dos padrões da marca (franquia). `arquivo` = o comprovante é o próprio PDF do manual: não se edita aqui. */
export function FormControle({ modulo, k: lido, mes, arquivo, pronto }: { modulo: Modulo; k?: Controle; mes?: string; arquivo?: boolean; pronto: () => void }) {
  const adm = modulo === "administracao", m = MODULOS[modulo];
  const g = useGravarPorCima();
  const [k, setK] = useState(lido);
  const equipe = useParte<Pessoa[]>("api_equipe");
  const fornecedores = useParte<Fornecedor[]>("api_fornecedores", adm ? {} : null);
  const [mudei, setMudei] = useState<Record<string, string>>({}); // só o que se mudou aqui: o resto acompanha o banco
  const f: Record<string, string> = {
    descricao: k?.descricao ?? "", tipo: k?.tipo ?? m.tipos[0], etapa: k?.etapa ?? m.etapas[0], status: k?.status ?? "aberto", competencia: k ? k.competencia ?? "" : mes ?? "",
    data: k?.data ?? "", prazo: k?.prazo ?? "", responsavel: k && k.responsavel !== SEM_DONO ? k.responsavel : "", colaborador_id: String(k?.colaborador_id ?? ""), comprovante_ref: k?.comprovante_ref ?? "",
    ...Object.fromEntries(DADOS[modulo].map((d) => [d, String(k?.dados?.[d] ?? "")])),
    ...mudei,
  };
  const por = (c: string) => ({ value: f[c], onChange: (e: { target: { value: string } }) => setMudei((v) => ({ ...v, [c]: e.target.value })) });
  // valor antigo fora da lista continua na lista, para não ser trocado sem querer
  const lista = (c: string, opcoes: string[]) => <select {...por(c)}>{[...new Set([...opcoes, f[c]])].filter(Boolean).map((o) => <option key={o} value={o}>{maiuscula(o)}</option>)}</select>;
  const texto = (c: string, rotulo: ReactNode, dica?: string) => <label>{rotulo}<input {...por(c)} placeholder={dica} maxLength={300} autoComplete="off" /></label>;
  const semComprovante = adm && f.status === "concluido" && !f.comprovante_ref.trim();
  const salvar = async () => {
    const { status, colaborador_id, ...resto } = f, limpo = (c: string) => resto[c].trim() || null;
    const ok = await g.gravar("api_controle_salvar", k, {
      modulo, status, colaborador_id: colaborador_id || null, dados: { ...k?.dados, ...Object.fromEntries(DADOS[modulo].map((d) => [d, limpo(d)])) },
      ...Object.fromEntries(["descricao", "tipo", "etapa", "competencia", "data", "prazo", "responsavel", "comprovante_ref"].map((c) => [c, limpo(c)])),
    }, (agora) => agora && setK(agora));
    if (ok) pronto();
  };
  const pessoa = <label>Pessoa<select {...por("colaborador_id")}><option value="">Unidade</option>{equipe.dados?.filter((p) => !saiu(p)).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}{k?.colaborador_id && !equipe.dados?.some((p) => p.id === k.colaborador_id && !saiu(p)) && <option value={k.colaborador_id}>{k.pessoa}</option>}</select></label>;
  const mesCampo = <label>Mês da conta<input type={!k?.competencia || /^\d{4}-\d{2}$/.test(k.competencia) ? "month" : "text"} {...por("competencia")} placeholder="AAAA-MM" /></label>;
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (f.descricao.trim() && !semComprovante) salvar(); }}>
      {texto("descricao", "Descrição", adm ? "Aluguel, contador, seguro…" : undefined)}
      <div className="un-dois un-fo-2"><label>Tipo{lista("tipo", m.tipos)}</label><label>Etapa{lista("etapa", m.etapas)}</label></div>
      {adm && <>
        <div className="un-dois">
          <label>Valor (R$)<input {...por("valor")} inputMode="decimal" maxLength={60} autoComplete="off" />{f.valor.trim() && lerDinheiro(f.valor) === null && <small>Assim não entra na soma. Escreva só o número, como 1250,00.</small>}</label>
          <label>Vence em<input type="date" {...por("prazo")} /></label>
        </div>
        <label>Fornecedor<input {...por("fornecedor")} list="un-fo-nomes" maxLength={160} autoComplete="off" /></label>
        <datalist id="un-fo-nomes">{fornecedores.dados?.filter((x) => x.ativo).map((x) => <option key={x.id} value={x.nome} />)}</datalist>
        {mesCampo}
      </>}
      <div className="un-campo">Situação<div className="un-chips un-quebra" role="group" aria-label="Situação">{(Object.keys(STATUS) as Status[]).map((s) => <button type="button" key={s} aria-pressed={f.status === s} onClick={() => setMudei({ ...mudei, status: s })}>{STATUS[s]}</button>)}</div></div>
      {!arquivo && <label>{adm ? "Comprovante (onde está guardado)" : "Comprovante ou evidência (onde está)"}<input {...por("comprovante_ref")} maxLength={500} autoComplete="off" />
        {semComprovante && <small role="status">Para concluir, diga onde está o comprovante. Guia emitida não comprova pagamento.</small>}</label>}
      {!adm && <><div className="un-dois">{texto("versao", "Versão")}<label>Prazo<input type="date" {...por("prazo")} /></label></div>{texto("evidencia", "O que comprova")}</>}
      <details className="un-det"><summary>Mais detalhes</summary><div className="un-form">
        {texto("responsavel", "Responsável", SEM_DONO)}
        {adm ? <div className="un-dois">{texto("aprovador", "Quem aprovou")}{texto("validade", "Validade", "31/01/2027")}</div> : mesCampo}
        <div className="un-dois">{pessoa}<label>Data<input type="date" {...por("data")} /></label></div>
      </div></details>
      {adm && <p className="un-nota">Sem aprovador ou limite definido, nenhuma despesa está autorizada (modelo F31).</p>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <button className="un-bt p un-largo" disabled={g.indo || !f.descricao.trim() || semComprovante}>{g.indo ? "Gravando…" : k ? "Gravar" : "Incluir"}</button>
    </form>
  );
}
