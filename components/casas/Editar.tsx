"use client";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Gaveta from "@/components/Gaveta";
import { hojeDa } from "@/lib/casas/ficha";
import type { Dado, Ficha, Licenca } from "@/lib/casas/tipos";
import { SemResposta, type Gravar, type LicencaNova } from "./ui";

// A gaveta de editar um dado ou uma licença. Quem confere é o banco: a mensagem dele aparece aqui, sem perder o digitado.

type Tipo = "licenca" | "certidao";
export type Alvo = { dado: Dado } | { licenca: Licenca } | { nova: Tipo[] };

const SITUACAO_DADO: [Dado["situacao"], string, string][] = [
  ["ok", "Conferido", "está certo"], ["a_confirmar", "A confirmar", "alguém precisa conferir"], ["velho", "Desatualizado", "já mudou ou é antigo"], ["falta", "Falta", "ninguém informou ainda"],
];
const SITUACAO_LICENCA: [string, string][] = [
  ["em_vigor", "Em vigor"], ["provisorio", "Provisória"], ["em_andamento", "Em andamento"], ["a_confirmar", "A confirmar"], ["vencido", "Vencida"], ["negado", "Pedido negado"], ["dispensado", "Dispensada"],
];
const DICA: Record<string, string> = {
  horario_funcionamento: "Uma linha para cada grupo de dias. Exemplo: Segunda a quinta: 18h às 23h",
  socios: "Uma linha para cada sócio. Exemplo: Nome do sócio: 50%",
  whatsapp_grupos: "Uma linha para cada grupo.",
};
const CAMPOS = ["nome", "orgao", "situacao", "numero", "emitido_em", "validade", "renovar_ate", "responsavel", "proxima_acao", "detalhes", "observacao"] as const;
type Valores = Record<string, string>;

function inicial(alvo: Alvo): Valores {
  if ("dado" in alvo) {
    const d = alvo.dado;
    return { valor: d.valor ?? "", situacao: d.situacao, fonte: d.fonte ?? "", conferido_em: d.conferido_em ?? "", quem_resolve: d.quem_resolve ?? "", interno: d.interno ? "sim" : "" };
  }
  const l = "licenca" in alvo ? alvo.licenca : null;
  return { tipo: l ? "" : "nova" in alvo ? alvo.nova[0] : "", ...Object.fromEntries(CAMPOS.map((c) => [c, l?.[c] ?? (c === "situacao" ? "em_vigor" : "")])) };
}

export default function Editar({ ficha, nomeCasa, alvo, nomes, gravar, aoFechar }: {
  ficha: Ficha; nomeCasa: string; alvo: Alvo; nomes: string[]; gravar: Gravar; aoFechar: (salvo?: string) => void;
}) {
  const [antes] = useState(() => inicial(alvo));
  const [v, setV] = useState(antes);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<{ texto: string; naoSalvou: boolean } | null>(null);
  const [saindo, setSaindo] = useState(false);
  const dataMexida = useRef(false);
  const hoje = hojeDa(ficha), dado = "dado" in alvo ? alvo.dado : null, licenca = "licenca" in alvo ? alvo.licenca : null;
  const mudou = Object.keys(antes).some((k) => antes[k] !== v[k]);

  const mudar = (k: string, valor: string) => {
    setErro(null);
    setSaindo(false);
    if (k === "conferido_em") dataMexida.current = true;
    setV((a) => {
      const b = { ...a, [k]: valor };
      if (!dado) return b;
      // Quem preenche o que faltava acabou de conferir. A fonte antiga dizia por que faltava: não serve mais.
      if (k === "valor" && a.situacao === "falta" && valor.trim()) b.situacao = "ok";
      if (antes.situacao === "falta" && b.situacao !== a.situacao) {
        if (b.situacao === "falta") b.fonte ||= antes.fonte; else if (a.fonte === antes.fonte) b.fonte = "";
      }
      if ((k === "valor" || k === "situacao") && b.situacao === "ok" && !dataMexida.current) b.conferido_em = hoje;
      return b;
    });
  };

  // Toda saída passa pelo histórico: o botão da tela faz o mesmo caminho do Voltar do navegador
  const saida = useRef<{ nome?: string } | null>(null);
  const sair = (nome?: string) => { saida.current = { nome }; history.back(); };
  const fechar = () => { if (salvando) return; if (mudou) setSaindo(!saindo); else sair(); };
  const aoVoltar = useRef(() => {});
  aoVoltar.current = () => {
    if (saida.current || !(mudou || salvando)) return aoFechar(saida.current?.nome);
    history.pushState({ casasLinha: history.state?.casasLinha }, ""); // ainda há o que salvar: fica e pergunta
    if (!salvando) setSaindo(true);
  };
  useEffect(() => {
    // Antes de todos os outros: a página embaixo não mudou de lugar e não precisa reagir
    const f = (e: PopStateEvent) => { e.stopImmediatePropagation(); aoVoltar.current(); };
    addEventListener("popstate", f, true);
    return () => removeEventListener("popstate", f, true);
  }, []);
  useEffect(() => {
    if (!mudou) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", f);
    return () => removeEventListener("beforeunload", f);
  }, [mudou]);

  const salvar = async () => {
    if (salvando) return;
    setErro(null); setSaindo(false); setSalvando(true);
    try {
      if (dado) {
        await gravar.dado(dado.campo, {
          valor: v.situacao === "falta" ? null : v.valor.trim() || null, situacao: v.situacao as Dado["situacao"], fonte: v.fonte.trim(),
          conferido_em: v.conferido_em || null, quem_resolve: v.quem_resolve.trim(), interno: !!v.interno,
        });
      } else {
        const novos: Valores = {};
        for (const c of CAMPOS) if (licenca ? v[c] !== antes[c] : v[c].trim() || c === "nome") novos[c] = v[c].trim();
        await gravar.licenca({ ...(novos as LicencaNova), ...(licenca ? {} : { tipo: v.tipo as Tipo }) }, licenca?.id ?? null);
      }
    } catch (e) {
      setErro({ texto: e instanceof Error && e.message ? e.message : "Tente de novo.", naoSalvou: !(e instanceof SemResposta) });
      setSalvando(false);
      return;
    }
    sair(dado?.nome ?? v.nome.trim());
  };

  const nova = "nova" in alvo ? alvo.nova : null;
  const titulo = dado?.nome ?? licenca?.nome ?? (nova!.length > 1 ? "Nova licença ou certidão" : "Nova certidão");
  const texto = (k: string, rotulo: string, mais: { dica?: string; linhas?: number; lista?: boolean; inativo?: boolean } = {}) => (
    <Campo rotulo={rotulo} dica={mais.dica} id={k}>
      {mais.linhas
        ? <textarea id={`fc-e-${k}`} rows={Math.max(mais.linhas, v[k].split("\n").length)} value={v[k]} disabled={mais.inativo} aria-describedby={mais.dica && `fc-d-${k}`} onChange={(e) => mudar(k, e.target.value)} />
        : <input id={`fc-e-${k}`} value={v[k]} list={mais.lista ? "fc-nomes" : undefined} autoComplete="off" aria-describedby={mais.dica && `fc-d-${k}`} onChange={(e) => mudar(k, e.target.value)} />}
    </Campo>
  );
  const data = (k: string, rotulo: string, dica?: string, max?: string) => (
    <Campo rotulo={rotulo} id={k} dica={dica}><input id={`fc-e-${k}`} type="date" max={max} value={v[k]} aria-describedby={dica && `fc-d-${k}`} onChange={(e) => mudar(k, e.target.value)} /></Campo>
  );
  const some = v.situacao === "falta" && !!v.valor;

  return (
    <Gaveta titulo={titulo} sub={nomeCasa} fechar={fechar}>
      <form className="casas fc-form" noValidate onSubmit={(e) => { e.preventDefault(); salvar(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); salvar(); } }}>
        <Foco />
        <datalist id="fc-nomes">{nomes.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="fc-campos">
          {dado ? (<>
            {texto("valor", "O que aparece na ficha", { linhas: dado.valor && dado.valor.length > 90 ? 4 : 2, inativo: some, dica: some ? "Ao salvar como Falta, este texto sai da ficha. Ele continua guardado no histórico." : DICA[dado.campo] })}
            <fieldset className="fc-opcoes">
              <legend>Situação</legend>
              {SITUACAO_DADO.map(([s, nome, quando]) => (
                <label key={s}><input type="radio" name="situacao" value={s} checked={v.situacao === s} onChange={() => mudar("situacao", s)} /><span><b>{nome}</b><small>{quando}</small></span></label>
              ))}
            </fieldset>
            {texto("fonte", "Fonte", { linhas: 1, dica: v.situacao === "falta" ? "O que já se sabe ou por que falta" : "De onde veio a informação" })}
            <div className="fc-dupla">{data("conferido_em", "Conferido em", undefined, hoje)}{texto("quem_resolve", "Quem resolve", { lista: true })}</div>
            {dado.campo !== "anotacoes_internas" && (
              <label className="fc-marca"><input type="checkbox" checked={!!v.interno} onChange={(e) => mudar("interno", e.target.checked ? "sim" : "")} /><span><b>Só administradores veem</b><small>Franqueado, gerente e funcionário não recebem este campo.</small></span></label>
            )}
          </>) : (<>
            {nova && nova.length > 1 && (
              <fieldset className="fc-opcoes fc-duas">
                <legend>O que é</legend>
                {nova.map((t) => <label key={t}><input type="radio" name="tipo" value={t} checked={v.tipo === t} onChange={() => mudar("tipo", t)} /><span><b>{t === "licenca" ? "Licença" : "Certidão"}</b><small>{t === "licenca" ? "alvará, vigilância, bombeiros" : "de impostos, FGTS, trabalhista"}</small></span></label>)}
              </fieldset>
            )}
            {texto("nome", "Nome")}
            <div className="fc-dupla">
              {texto("orgao", "Órgão")}
              <Campo rotulo="Situação" id="situacao"><select id="fc-e-situacao" value={v.situacao} onChange={(e) => mudar("situacao", e.target.value)}>
                {!SITUACAO_LICENCA.some(([s]) => s === v.situacao) && <option value={v.situacao}>{v.situacao}</option>}
                {SITUACAO_LICENCA.map(([s, nome]) => <option key={s} value={s}>{nome}</option>)}
              </select></Campo>
            </div>
            <div className="fc-dupla">{texto("numero", "Número")}{data("emitido_em", "Emitida em")}</div>
            <div className="fc-dupla">{data("validade", "Vale até")}{data("renovar_ate", "Pedir a renovação até", "A ficha avisa quando esta data estiver perto")}</div>
            {texto("responsavel", "Quem resolve", { lista: true })}
            {texto("proxima_acao", "Próxima ação", { linhas: 2, dica: "O que precisa ser feito agora" })}
            {texto("detalhes", "Detalhes", { linhas: 2 })}
            {texto("observacao", "Observação interna", { linhas: 2, dica: "Franqueado, gerente e funcionário não recebem este texto" })}
          </>)}
        </div>
        <footer>
          {erro && <p className="fc-erro" role="alert">{erro.naoSalvou && <b>Não foi salvo. </b>}{erro.texto}</p>}
          {saindo ? (<Fragment key="sair">
            <p className="fc-sair" role="alert">Você mudou alguma coisa e ainda não salvou.</p>
            <button type="button" className="cs-botao cs-cheio" autoFocus onClick={() => { setSaindo(false); document.getElementById(dado ? "fc-e-valor" : "fc-e-nome")?.focus(); }}>Continuar editando</button>
            <button type="button" className="cs-botao" onClick={() => sair()}>Sair sem salvar</button>
          </Fragment>) : (<Fragment key="salvar">
            <button type="submit" className="cs-botao cs-cheio" disabled={salvando || !mudou}>{salvando ? "Salvando…" : "Salvar"}</button>
            <button type="button" className="cs-botao" onClick={fechar} disabled={salvando}>Cancelar</button>
          </Fragment>)}
        </footer>
      </form>
    </Gaveta>
  );
}

function Campo({ rotulo, id, dica, children }: { rotulo: string; id: string; dica?: string; children: ReactNode }) {
  return <div className="fc-campo"><label htmlFor={`fc-e-${id}`}>{rotulo}</label>{children}{dica && <small id={`fc-d-${id}`}>{dica}</small>}</div>;
}

// Ao abrir, o cursor vai para o primeiro campo, e o Tab não sai da gaveta
function Foco() {
  const marca = useRef<HTMLElement>(null);
  useEffect(() => {
    const caixa = marca.current!.closest<HTMLElement>("[role=dialog]")!;
    caixa.setAttribute("aria-modal", "true");
    caixa.querySelector<HTMLElement>("form textarea, form input:not([type=radio])")?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const todos = [...caixa.querySelectorAll<HTMLElement>("button, input, select, textarea")].filter((x) => !(x as HTMLInputElement).disabled && (x as HTMLInputElement).type !== "radio" || (x as HTMLInputElement).checked);
      const ponta = e.shiftKey ? todos[0] : todos.at(-1);
      if (document.activeElement !== ponta && caixa.contains(document.activeElement)) return;
      e.preventDefault();
      (e.shiftKey ? todos.at(-1) : todos[0])?.focus();
    };
    caixa.addEventListener("keydown", f);
    return () => caixa.removeEventListener("keydown", f);
  }, []);
  return <i ref={marca} hidden />;
}
