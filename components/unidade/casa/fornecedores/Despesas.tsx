"use client";
import { useState } from "react";
import { hojeFortaleza, mesPorExtenso, reais, somarMeses } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { useGravarParte, useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Faixa, Gaveta, IC, Icone, Vazio } from "../../ui";
import { FormControle } from "./FormControle";
import { maisUmMes, maiuscula, mesDe, pendente, STATUS, valorDe, vence, type Controle } from "./controles";

// As contas do mês. O que ficou em aberto de outros meses aparece junto no mês de hoje, para não sumir.
export function Despesas() {
  const hoje = hojeFortaleza();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [aberta, setAberta] = useState<Controle | "nova" | null>(null);
  const [repetir, setRepetir] = useState(false);
  const l = useParte<Controle[]>("api_controles", { modulo: "administracao" });
  const passar = (n: number) => setMes(somarMeses(`${mes}-01`, n).slice(0, 7));
  const nome = mesPorExtenso(`${mes}-01`);
  return (
    <>
      <div className="un-ferr un-fo-mes">
        <div><button type="button" className="un-bt q" onClick={() => passar(-1)} aria-label="Mês anterior"><Icone d={IC.esq} /></button><b aria-live="polite">{maiuscula(nome)}</b><button type="button" className="un-bt q" onClick={() => passar(1)} aria-label="Mês seguinte"><Icone d={IC.dir} /></button></div>
        <button type="button" className="un-bt p" onClick={() => setAberta("nova")}>Novo registro</button>
      </div>
      <Estado l={l}>{(todas) => {
        const doMes = todas.filter((k) => mesDe(k) === mes), antes = mes === hoje.slice(0, 7) ? todas.filter((k) => pendente(k) && mesDe(k) < mes) : [];
        const tem = new Set(doMes.map((k) => semAcento(k.descricao)));
        const passado = somarMeses(`${mes}-01`, -1).slice(0, 7), dePassado = todas.filter((k) => mesDe(k) === passado && k.status !== "cancelado" && !tem.has(semAcento(k.descricao)));
        const abertas = [...antes, ...doMes.filter(pendente)], feitas = doMes.filter((k) => k.status === "concluido"), venceu = abertas.filter((k) => k.prazo && k.prazo < hoje).length;
        const n = (x: Controle[]) => { const sem = x.filter((k) => valorDe(k) === null).length; return `${x.length} ${x.length === 1 ? "registro" : "registros"}${sem ? `, ${sem} sem valor` : ""}`; };
        const soma = (x: Controle[]) => reais(x.reduce((s, k) => s + (valorDe(k) ?? 0), 0));
        const bt = dePassado.length > 0 && <button type="button" className="un-bt" onClick={() => setRepetir(true)}>Repetir contas de {mesPorExtenso(`${passado}-01`).split(" ")[0]}</button>;
        return (
          <>
            {doMes.length + antes.length > 0 && <Faixa itens={[{ rotulo: "Em aberto", valor: soma(abertas), nota: n(abertas) }, { rotulo: "Concluído", valor: soma(feitas), nota: n(feitas) }, ...(venceu ? [{ rotulo: "Vencido", valor: venceu, nota: venceu === 1 ? "pede ação" : "pedem ação" }] : [])]} />}
            {antes.length > 0 && <Bloco titulo="Em aberto de outros meses"><Linhas ks={antes} hoje={hoje} abrir={setAberta} /></Bloco>}
            {doMes.length ? <Bloco titulo={antes.length ? maiuscula(nome) : undefined}><Linhas ks={doMes} hoje={hoje} abrir={setAberta} />{bt && <div className="un-botoes">{bt}</div>}</Bloco>
              : <Vazio titulo={`Nada lançado em ${nome}.`}>{bt || "Lance aluguel, contador, seguro e as outras contas da casa. No mês seguinte dá para repetir."}</Vazio>}
            {repetir && <Repetir ks={dePassado} mes={mes} reler={l.reler} fechar={() => setRepetir(false)} />}
          </>
        );
      }}</Estado>
      {aberta && <Gaveta titulo={aberta === "nova" ? "Novo registro" : aberta.descricao} sub={aberta === "nova" ? maiuscula(nome) : aberta.tipo} fechar={() => setAberta(null)}>
        <FormControle modulo="administracao" k={aberta === "nova" ? undefined : aberta} mes={mes} pronto={() => { setAberta(null); l.reler(); }} /></Gaveta>}
    </>
  );
}

function Linhas({ ks, hoje, abrir }: { ks: Controle[]; hoje: string; abrir: (k: Controle) => void }) {
  return (
    <ul className="un-linhas">{ks.map((k) => {
      const v = valorDe(k), p = pendente(k) && k.prazo ? vence(k.prazo, hoje, 7) : null;
      return (
        <li key={k.id} className="un-ct-l"><button type="button" onClick={() => abrir(k)}>
          <span><b>{k.descricao}</b><small>{[k.tipo, k.dados?.fornecedor, pendente(k) ? k.etapa && `em ${k.etapa}` : k.comprovante_ref && "com comprovante"].filter(Boolean).join(" · ")}</small></span>
          <span className="un-nota-v"><Etiqueta s={p ? p.s : k.status === "concluido" ? "ok" : undefined}>{p ? p.texto : STATUS[k.status]}</Etiqueta><b>{v !== null ? reais(v, true) : k.dados?.valor || "sem valor"}</b></span>
        </button></li>);
    })}</ul>
  );
}

/** Copia as contas do mês passado: mesmo fornecedor e valor, um mês depois, em aberto, sem comprovante e sem quem aprovou. */
function Repetir({ ks, mes, reler, fechar }: { ks: Controle[]; mes: string; reler: () => void; fechar: () => void }) {
  const g = useGravarParte();
  const [fora, setFora] = useState<number[]>([]);
  const vao = ks.filter((k) => !fora.includes(k.id));
  const repetir = async () => {
    for (const k of vao) {
      const ok = await g.gravar("api_controle_salvar", { modulo: "administracao", tipo: k.tipo, colaborador_id: k.colaborador_id, competencia: mes, descricao: k.descricao, prazo: k.prazo && maisUmMes(k.prazo), etapa: "solicitação", status: "aberto", responsavel: k.responsavel, dados: { ...k.dados, validade: null, aprovador: null } });
      if (!ok) return reler(); // as que já foram saem da lista; o erro fica à vista
    }
    reler(); fechar();
  };
  return (
    <Gaveta titulo="Repetir contas" sub={`Entram em ${mesPorExtenso(`${mes}-01`)}, em aberto. Depois é só acertar o valor.`} fechar={fechar}>
      <form className="un-form" onSubmit={(e) => { e.preventDefault(); repetir(); }}>
        <div>{ks.map((k) => <label key={k.id} className="un-opc"><input type="checkbox" checked={!fora.includes(k.id)} onChange={(e) => setFora(e.target.checked ? fora.filter((i) => i !== k.id) : [...fora, k.id])} />
          <span><b>{k.descricao}</b><small>{[k.dados?.fornecedor, valorDe(k) !== null && reais(valorDe(k), true)].filter(Boolean).join(" · ") || k.tipo}</small></span></label>)}</div>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || !vao.length}>{g.indo ? "Gravando…" : vao.length === 1 ? "Repetir 1 conta" : `Repetir ${vao.length} contas`}</button>
      </form>
    </Gaveta>
  );
}
