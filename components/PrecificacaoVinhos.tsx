"use client";

// Precificação → Vinhos e doses (/precificacao/vinhos; 12/12/2026, pedido do dono). Três abas na mesma página (pedido do dono):
// RN (Natal e Tibau do Sul: a planilha "Simulador Preço"), PB (João Pessoa: a mesma planilha adaptada, com a ST no lugar
// do ICMS da venda) e Doses (components/PrecificacaoDoses.tsx). Contas em lib/precificacao/vinho.ts. Só os admins e quem tem operacao_pessoas.precificacao (o Maicon, com o topo simples; precificacao_pode). CSS no bloco "Precificação" (`pv-*`).
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Topo from "./Topo";
import { TopoSimples } from "./Compras";
import type { EquipePrecificacao } from "@/lib/precificacao/equipe";
import Gaveta from "./Gaveta";
import PrecificacaoDoses from "./PrecificacaoDoses";
import { conta, lerNumero, multiplicador, PADRAO, PADRAO_PB, pct, reais, type Conta, type Parametros, type Regiao } from "@/lib/precificacao/vinho";

type Vinho = {
  id: string; nome: string; fornecedor: string | null; custo: number; nota_descricao: string | null; nota_emitente: string | null;
  observacao: string | null; arquivado_em: string | null; atualizado_em: string;
};
type DaNota = {
  descricao: string; emitente_cnpj: string; emitente_nome: string; ultima: string; unidade: string; custo: number;
  importado: boolean; ipi_pct: number | null; icms_pct: number | null; quantidade: number; compras: number; casas: string[] | null;
};
type Campo = { chave: keyof Parametros; nome: string; como: string };

const REGIOES: Record<Regiao, { nome: string; casas: string; texto: string; campos: Campo[]; padrao: Parametros; nota: string; notas: string }> = {
  rn: {
    nome: "RN", casas: "Natal e Tibau do Sul",
    notas: "do Rio Grande do Norte (Cicchetti Pipa, Filha da Lua, Sempre Vivo e Ponta Negra)",
    texto: "Natal e Tibau do Sul (mesmo estado, mesma conta). A conta é a da planilha Simulador Preço.",
    padrao: PADRAO, nota: "com IPI",
    campos: [
      { chave: "ipi", nome: "IPI", como: "sobre o custo" },
      { chave: "icms_compra", nome: "ICMS da compra", como: "sobre o custo" },
      { chave: "icms", nome: "ICMS", como: "sobre o custo net" },
      { chave: "imp_federal", nome: "Imp. federal", como: "sobre o custo" },
      { chave: "margem", nome: "Margem", como: "sobre o val" },
    ],
  },
  pb: {
    nome: "PB", casas: "João Pessoa",
    notas: "da Paraíba (Cicchetti João Pessoa)",
    texto: "João Pessoa. A mesma conta do RN, partindo do preço da garrafa na nota: ele já traz o IPI e o ICMS-ST, então não se soma ICMS.",
    padrao: PADRAO_PB, nota: "com IPI e ST",
    campos: [
      { chave: "imp_federal", nome: "Imp. federal", como: "sobre o custo" },
      { chave: "margem", nome: "Margem", como: "sobre o val" },
    ],
  },
};

type Aba = Regiao | "doses";
const ABAS: { id: Aba; nome: string; sub: string }[] = [
  { id: "rn", nome: "Vinhos · RN", sub: "Natal e Tibau do Sul" },
  { id: "pb", nome: "Vinhos · PB", sub: "João Pessoa" },
  { id: "doses", nome: "Doses", sub: "custo por dose" },
];
const eAba = (s: string): s is Aba => ABAS.some((a) => a.id === s);

const chaveNota = (d: string | null, e: string | null) => `${d ?? ""}|${e ?? ""}`;
const data = (s: string) => new Date(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const lerParam = (p: Record<string, unknown> | null, padrao: Parametros): Parametros => {
  if (!p) return padrao;
  const n = (k: keyof Parametros) => (p[k] === null || p[k] === undefined ? padrao[k] : Number(p[k]));
  return { ipi: n("ipi")!, icms_compra: n("icms_compra")!, icms: n("icms")!, imp_federal: n("imp_federal")!, margem: n("margem")!, mva: n("mva"), icms_st: n("icms_st") };
};

export default function PrecificacaoVinhos({ userEmail, equipe }: { userEmail: string; equipe?: EquipePrecificacao | null }) {
  // A aba fica no endereço (#rn, #pb, #doses) e é lembrada no aparelho
  const [regiao, setRegiao] = useState<Aba | null>(null);
  useEffect(() => {
    const h = window.location.hash.replace("#", "");
    let r: Aba = "rn";
    if (eAba(h)) r = h;
    else try { const g = localStorage.getItem("brasico-precificacao-vinhos"); if (g && eAba(g)) r = g; } catch {}
    setRegiao(r);
  }, []);
  function escolher(r: Aba) {
    setRegiao(r);
    history.replaceState(null, "", `#${r}`);
    try { localStorage.setItem("brasico-precificacao-vinhos", r); } catch {}
  }

  return (
    <div className="pagina">
      {equipe ? <TopoSimples email={userEmail} nome={equipe.nome} area="Precificação" outra={equipe.outra} /> : <Topo email={userEmail} ativo="precificacao" />}
      <main className="miolo pv-pagina">
        <header className="pv-cabeca pv-cabeca-abas">
          <div>
            <a className="pv-sobre" href="/precificacao">Precificação</a>
            <h1>Vinhos e doses</h1>
          </div>
          <nav className="pv-abas" role="tablist" aria-label="Estado">
            {ABAS.map((a) => (
              <button key={a.id} role="tab" aria-selected={regiao === a.id} className={regiao === a.id ? "pv-aba on" : "pv-aba"} onClick={() => escolher(a.id)}>
                <b>{a.nome}</b><small>{a.sub}</small>
              </button>
            ))}
          </nav>
        </header>
        {regiao === "doses" ? <PrecificacaoDoses /> : regiao ? <Painel key={regiao} regiao={regiao} /> : <div className="sk-carregando"><span /><span /><span /></div>}
      </main>
    </div>
  );
}

function Painel({ regiao }: { regiao: Regiao }) {
  const R = REGIOES[regiao];
  const sb = useMemo(() => createClient(), []);
  const [param, setParam] = useState<Parametros | null>(null);
  const [paramEm, setParamEm] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Partial<Record<keyof Parametros, string>> | null>(null);
  const [vinhos, setVinhos] = useState<Vinho[] | null>(null);
  const [notas, setNotas] = useState<DaNota[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [busca, setBusca] = useState("");
  const [arquivados, setArquivados] = useState(false);
  const [aberto, setAberto] = useState<Vinho | "novo" | null>(null);
  const [trazer, setTrazer] = useState(false);
  const [simCusto, setSimCusto] = useState("100,00");

  const carregar = useCallback(async () => {
    const { data: d, error } = await sb.rpc("precificacao_vinhos_dados", { p_regiao: regiao });
    if (error) { setErro(error.message); return; }
    const p = d as { parametros: (Record<string, unknown> & { atualizado_em: string }) | null; vinhos: Vinho[] };
    setParam(lerParam(p.parametros, R.padrao));
    setParamEm(p.parametros?.atualizado_em ?? null);
    setRascunho(null);
    setVinhos(p.vinhos.map((v) => ({ ...v, custo: +v.custo })));
  }, [sb, regiao, R.padrao]);

  useEffect(() => { carregar(); }, [carregar]);
  // Só as notas de compra das casas do mesmo estado da aba (RN ou PB), para não misturar custo de um estado no outro
  // Relida ao abrir a aba e toda vez que alguém abre "Trazer das notas": nota de vinho que chegou depois já aparece
  const lerNotas = useCallback(() =>
    sb.rpc("precificacao_vinhos_notas", { p_dias: 730, p_regiao: regiao }).then(({ data: d }) =>
      setNotas(((d as DaNota[] | null) ?? []).map((n) => ({ ...n, custo: +n.custo })))), [sb, regiao]);
  useEffect(() => { lerNotas(); }, [lerNotas]);
  useEffect(() => { if (trazer) lerNotas(); }, [trazer, lerNotas]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 3500); return () => clearTimeout(t); }, [aviso]);

  // Percentuais em edição (o rascunho só existe enquanto alguém mexe)
  const efetivo: Parametros | null = useMemo(() => {
    if (!param) return null;
    if (!rascunho) return param;
    const p = { ...param };
    for (const c of R.campos) { const t = rascunho[c.chave]; const n = t === undefined ? null : lerNumero(t); if (n !== null && n >= 0) p[c.chave] = n; }
    return p;
  }, [param, rascunho, R.campos]);
  const mudou = !!param && !!efetivo && R.campos.some((c) => efetivo[c.chave] !== param[c.chave]);
  const calc = useCallback((custo: number) => conta(regiao, custo, efetivo ?? R.padrao), [regiao, efetivo, R.padrao]);

  async function salvarParametros() {
    if (!efetivo) return;
    setSalvando(true);
    const { error } = await sb.rpc("precificacao_vinhos_parametros_salvar", { p_regiao: regiao, p_dados: efetivo });
    setSalvando(false);
    if (error) { setAviso(`Não salvou: ${error.message}`); return; }
    setAviso(`Percentuais salvos para ${R.casas}.`);
    carregar();
  }

  async function salvarVinho(id: string | null, dados: Record<string, unknown>, msg: string) {
    const { data: v, error } = await sb.rpc("precificacao_vinho_salvar", { p_id: id, p_dados: { ...dados, regiao } });
    if (error) { setAviso(`Não salvou: ${error.message}`); return null; }
    setAviso(msg);
    await carregar();
    return v as Vinho;
  }

  // Último custo nas notas de cada vinho ligado a um item de nota
  const ultimaNota = useMemo(() => {
    const m = new Map<string, DaNota>();
    for (const n of notas ?? []) m.set(chaveNota(n.descricao, n.emitente_cnpj), n);
    return m;
  }, [notas]);
  const naLista = useMemo(() => new Set((vinhos ?? []).filter((v) => !v.arquivado_em).map((v) => chaveNota(v.nota_descricao, v.nota_emitente))), [vinhos]);

  const filtrados = useMemo(() => {
    const t = semAcento(busca.trim());
    return (vinhos ?? []).filter((v) => (arquivados ? !!v.arquivado_em : !v.arquivado_em)
      && (!t || semAcento(`${v.nome} ${v.fornecedor ?? ""}`).includes(t)));
  }, [vinhos, busca, arquivados]);
  const ativos = (vinhos ?? []).filter((v) => !v.arquivado_em);
  const nArquivados = (vinhos ?? []).length - ativos.length;
  const custoNovo = ativos.flatMap((v) => { const n = ultimaNota.get(chaveNota(v.nota_descricao, v.nota_emitente)); return n && Math.abs(n.custo - v.custo) > 0.01 ? [{ v, n }] : []; });
  const comCustoNovo = custoNovo.length;
  const [atualizando, setAtualizando] = useState(false);

  // Põe em cada vinho ligado a uma nota o custo da garrafa na última compra (cada mudança fica no histórico)
  async function atualizarPelaNota() {
    if (!confirm(`Atualizar o custo de ${comCustoNovo} ${comCustoNovo === 1 ? "vinho" : "vinhos"} para o da última nota de compra?`)) return;
    setAtualizando(true);
    let ok = 0;
    for (const { v, n } of custoNovo) {
      const { error } = await sb.rpc("precificacao_vinho_salvar", { p_id: v.id, p_dados: { custo: Math.round(n.custo * 100) / 100, regiao } });
      if (!error) ok++;
    }
    setAtualizando(false);
    setAviso(ok === comCustoNovo ? `${ok} ${ok === 1 ? "custo atualizado" : "custos atualizados"} pela última nota.` : `Atualizou ${ok} de ${comCustoNovo}; tente de novo.`);
    carregar();
  }

  function baixarPlanilha() {
    const cab = regiao === "pb"
      ? ["Vinho", "Fornecedor", "Preço na nota", "ICMS da venda", "Imp. federal", "Val", "Margem", "Preço de venda"]
      : ["Vinho", "Fornecedor", "Custo", "IPI", "ICMS da compra", "Custo net", "ICMS", "Imp. federal", "Val", "Margem", "Preço de venda"];
    const linhas = [cab];
    for (const v of filtrados) {
      const c = calc(v.custo);
      const nums = regiao === "pb"
        ? [c.custoNet, c.icms, c.impFederal, c.val, c.margem, c.preco]
        : [c.custo, c.ipi, c.icmsCompra, c.custoNet, c.icms, c.impFederal, c.val, c.margem, c.preco];
      linhas.push([v.nome, v.fornecedor ?? "", ...nums.map((n) => n.toFixed(2).replace(".", ","))]);
    }
    const csv = "﻿" + linhas.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `precificacao-vinhos-${regiao}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  if (erro) return <p className="vazio muted">{/Só os sócios/.test(erro) ? "Só os sócios veem a precificação." : `Não foi possível abrir a precificação: ${erro}`}</p>;
  if (!efetivo || !vinhos) return <div className="sk-carregando"><span /><span /><span /></div>;

  const valorSim = lerNumero(simCusto) ?? 0;
  const sim = calc(valorSim);
  const rasc = (c: Campo) => rascunho?.[c.chave] ?? num(efetivo[c.chave] ?? 0);

  return (<>
    <div className="pv-regiao-topo">
      <p className="muted">{R.texto}</p>
      <dl className="pv-numeros">
        <div><dt>Vinhos</dt><dd>{ativos.length}</dd></div>
        <div><dt>Preço de venda</dt><dd>{num(multiplicador(efetivo, regiao))}× <small>o custo</small></dd></div>
        {comCustoNovo > 0 && (
          <div className="pv-alerta">
            <dt>Custo novo na nota</dt><dd>{comCustoNovo}</dd>
            <button className="small" disabled={atualizando} onClick={atualizarPelaNota}>{atualizando ? "Atualizando…" : "Atualizar todos pela nota"}</button>
          </div>
        )}
      </dl>
    </div>

    <div className="pv-topo-grade">
      {/* Percentuais: valem para todos os vinhos da aba */}
      <section className="pv-cartao">
        <div className="pv-cartao-cabeca">
          <h2>Percentuais</h2>
          <p className="muted">Valem para todos os vinhos de {R.casas}.{paramEm && ` Mudados em ${data(paramEm)}.`}</p>
        </div>
        <div className="pv-param">
          {R.campos.map((c) => (
            <label key={c.chave} className={param && efetivo[c.chave] !== param[c.chave] ? "pv-campo mexido" : "pv-campo"}>
              <span>{c.nome}</span>
              <span className="pv-campo-caixa">
                <input inputMode="decimal" value={rasc(c)}
                  onChange={(e) => setRascunho({ ...(rascunho ?? {}), [c.chave]: e.target.value })} aria-label={`${c.nome} em %`} />
                <i>%</i>
              </span>
              <small>{c.como}</small>
            </label>
          ))}
        </div>
        {regiao === "pb" && (
          <p className="pv-explica muted">
            Na Paraíba o vinho vem com ICMS-ST: o fornecedor já cobra na nota o IPI e o ICMS da venda (MVA 65,17%,
            25% + 2% FUNCEP). Por isso a conta parte do preço da nota e não soma ICMS.
          </p>
        )}
        {mudou && (
          <div className="pv-param-acoes">
            <span className="muted">O preço passa a ser {num(multiplicador(efetivo, regiao))}× o custo (era {num(multiplicador(param!, regiao))}×).</span>
            <button className="ghost small" onClick={() => setRascunho(null)}>Desfazer</button>
            <button className="small" onClick={salvarParametros} disabled={salvando}>{salvando ? "Salvando…" : "Salvar percentuais"}</button>
          </div>
        )}
      </section>

      {/* Simulador: a planilha, para um custo qualquer */}
      <section className="pv-cartao">
        <div className="pv-cartao-cabeca">
          <h2>Simulador</h2>
          <p className="muted">{regiao === "pb" ? "Digite o preço da garrafa na nota e veja a conta." : "Digite o custo da garrafa e veja a conta."}</p>
        </div>
        <CamposCusto regiao={regiao} valor={simCusto} mudar={setSimCusto} />
        <ContaTabela conta={sim} />
      </section>
    </div>

    {/* Lista de vinhos */}
    <section className="pv-lista-sec">
      <div className="pv-barra">
        <h2>Vinhos</h2>
        <input type="search" className="pv-busca" placeholder="Buscar vinho ou fornecedor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar vinho" />
        {nArquivados > 0 && (
          <button className={arquivados ? "ghost small on" : "ghost small"} onClick={() => setArquivados((a) => !a)}>
            {arquivados ? "Ver os da lista" : `Arquivados (${nArquivados})`}
          </button>
        )}
        <span className="pv-barra-espaco" />
        <button className="ghost small" onClick={baixarPlanilha} disabled={!filtrados.length}>Baixar planilha</button>
        <button className="ghost small" onClick={() => setTrazer(true)}>Trazer das notas {regiao === "pb" ? "da PB" : "do RN"}</button>
        <button className="small" onClick={() => setAberto("novo")}>+ Novo vinho</button>
      </div>

      {!filtrados.length ? (
        <div className="pv-vazio">
          {arquivados ? <p className="muted">Nenhum vinho arquivado.</p>
            : busca ? <p className="muted">Nenhum vinho com “{busca}”.</p>
            : (<>
              <p><b>Nenhum vinho na lista ainda.</b></p>
              <p className="muted">Traga os vinhos das notas de compra {R.notas}, com o último custo de cada um, ou cadastre à mão.</p>
              <div>
                <button className="small" onClick={() => setTrazer(true)}>Trazer das notas {regiao === "pb" ? "da PB" : "do RN"}</button>{" "}
                <button className="ghost small" onClick={() => setAberto("novo")}>+ Novo vinho</button>
              </div>
            </>)}
        </div>
      ) : (
        <div className="pv-tabela-caixa">
          <table className="pv-tabela">
            <thead>
              <tr>
                <th>Vinho</th><th className="n">{regiao === "pb" ? "Preço na nota" : "Custo"}</th>
                {regiao === "pb" ? <><th className="n">Imp. federal</th><th className="n">Val</th></> : <><th className="n">Custo net</th><th className="n">ICMS + federal</th></>}
                <th className="n">Margem</th><th className="n">Preço de venda</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((v) => {
                const c = calc(v.custo);
                const n = ultimaNota.get(chaveNota(v.nota_descricao, v.nota_emitente));
                const novo = n && Math.abs(n.custo - v.custo) > 0.01 ? n : null;
                return (
                  <tr key={v.id} onClick={() => setAberto(v)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setAberto(v)}>
                    <td>
                      <b>{v.nome}</b>
                      <small>{v.fornecedor ?? "sem fornecedor"}{novo && <span className="pv-etiqueta">nota de {data(novo.ultima)}: {reais(novo.custo)}</span>}</small>
                    </td>
                    <td className="n">{reais(c.custo)}</td>
                    {regiao === "pb"
                      ? <><td className="n">{reais(c.impFederal)}</td><td className="n">{reais(c.val)}</td></>
                      : <><td className="n">{reais(c.custoNet)}</td><td className="n">{reais(c.icms + c.impFederal)}</td></>}
                    <td className="n">{reais(c.margem)}</td>
                    <td className="n pv-preco">{reais(c.preco)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>

    {aberto && (
      <GavetaVinho regiao={regiao} vinho={aberto === "novo" ? null : aberto} param={efetivo}
        nota={aberto === "novo" ? undefined : ultimaNota.get(chaveNota(aberto.nota_descricao, aberto.nota_emitente))}
        fechar={() => setAberto(null)}
        salvar={async (dados) => {
          const v = await salvarVinho(aberto === "novo" ? null : aberto.id, dados, aberto === "novo" ? "Vinho incluído." : "Vinho salvo.");
          if (v) setAberto(dados.arquivar !== undefined ? null : v);
        }} />
    )}

    {trazer && (
      <GavetaNotas regiao={regiao} notas={notas} naLista={naLista} calc={calc} fechar={() => setTrazer(false)}
        incluir={(n) => salvarVinho(null, { nome: n.descricao, fornecedor: n.emitente_nome, custo: Math.round(n.custo * 100) / 100, nota_descricao: n.descricao, nota_emitente: n.emitente_cnpj }, `${n.descricao} entrou na lista.`)} />
    )}

    {aviso && <div className="pv-aviso" role="status">{aviso}</div>}
  </>);
}

// Um campo só de preço (pedido do dono: "dois valores ficam confusos"). RN: o custo da garrafa como na planilha (valor
// unitário na nota, sem IPI; a conta soma IPI e ICMS da compra). PB: o preço da garrafa na nota, já com IPI e ICMS-ST.
function CamposCusto({ regiao, valor, mudar }: { regiao: Regiao; valor: string; mudar: (v: string) => void }) {
  const pb = regiao === "pb";
  const rotulo = pb ? "Preço da garrafa na nota" : "Custo da garrafa";
  return (
    <div className="pv-custos">
      <label className="pv-sim-custo">
        <span>{rotulo}</span>
        <span className="pv-campo-caixa grande"><i className="antes">R$</i>
          <input inputMode="decimal" value={valor} onChange={(e) => mudar(e.target.value)} aria-label={rotulo} />
        </span>
        <small className="muted">{pb ? "o valor que se paga por garrafa, já com IPI e ICMS-ST" : "valor unitário do vinho na nota, sem IPI (a conta soma os impostos)"}</small>
      </label>
    </div>
  );
}

function ContaTabela({ conta: c }: { conta: Conta }) {
  return (
    <table className="pv-conta">
      <tbody>
        {c.passos.map((p) => (
          <tr key={p.chave} className={p.chave === "preco" ? "final" : p.total ? "total" : p.info ? "info" : undefined}>
            <th>{p.nome}{p.pct !== undefined && <span className="pv-pct">{pct(p.pct)}</span>}</th>
            <td className="muted">{p.como}</td>
            <td className="n">{reais(p.valor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GavetaVinho({ regiao, vinho, param, nota, fechar, salvar }: {
  regiao: Regiao; vinho: Vinho | null; param: Parametros; nota?: DaNota; fechar: () => void; salvar: (dados: Record<string, unknown>) => Promise<void>;
}) {
  const [nome, setNome] = useState(vinho?.nome ?? "");
  const [fornecedor, setFornecedor] = useState(vinho?.fornecedor ?? "");
  const [custo, setCusto] = useState(vinho ? vinho.custo.toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : "");
  const [obs, setObs] = useState(vinho?.observacao ?? "");
  const [ocupado, setOcupado] = useState(false);
  const valor = lerNumero(custo);
  const c = conta(regiao, valor ?? 0, param);
  const mexeu = !vinho || nome !== vinho.nome || fornecedor !== (vinho.fornecedor ?? "") || valor !== vinho.custo || obs !== (vinho.observacao ?? "");

  async function ir(dados: Record<string, unknown>) {
    setOcupado(true);
    await salvar(dados);
    setOcupado(false);
  }

  return (
    <Gaveta titulo={vinho ? vinho.nome : "Novo vinho"} fechar={fechar}
      sub={vinho ? `${vinho.fornecedor ?? "sem fornecedor"} · ${REGIOES[regiao].casas} · preço de venda ${reais(conta(regiao, vinho.custo, param).preco)}` : `Vinho de ${REGIOES[regiao].casas}`}>
      <div className="pv-form">
        <label><span>Vinho</span><input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Familia Viu Cabernet Sauvignon Reserva 750 ml" /></label>
        <label><span>Fornecedor</span><input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} /></label>
        <CamposCusto regiao={regiao} valor={custo} mudar={setCusto} />
        {nota && valor !== null && Math.abs(nota.custo - valor) > 0.01 && (
          <div className="pv-nota-aviso">
            <span>Na nota de {data(nota.ultima)} ({nota.emitente_nome}) a garrafa custou <b>{reais(nota.custo)}</b>.</span>
            <button className="ghost small" onClick={() => setCusto(num(Math.round(nota.custo * 100) / 100))}>Usar esse custo</button>
          </div>
        )}
        <label><span>Observação</span><textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></label>
      </div>

      <h3 className="pv-sub">A conta</h3>
      <ContaTabela conta={c} />
      {vinho?.nota_descricao && <p className="pv-origem muted">Ligado ao item “{vinho.nota_descricao}” das notas de compra {REGIOES[regiao].notas}.</p>}

      <div className="pv-gaveta-acoes">
        {vinho && (vinho.arquivado_em
          ? <button className="ghost small" disabled={ocupado} onClick={() => ir({ arquivar: false })}>Voltar para a lista</button>
          : <button className="ghost small danger" disabled={ocupado} onClick={() => ir({ arquivar: true })}>Arquivar</button>)}
        <span className="pv-barra-espaco" />
        <button className="ghost small" onClick={fechar}>Fechar</button>
        <button className="small" disabled={ocupado || !mexeu || !nome.trim() || valor === null || valor < 0}
          onClick={() => ir({ nome, fornecedor, custo: Math.round((valor ?? 0) * 10000) / 10000, observacao: obs })}>
          {ocupado ? "Salvando…" : vinho ? "Salvar" : "Incluir"}
        </button>
      </div>
    </Gaveta>
  );
}

function GavetaNotas({ regiao, notas, naLista, calc, fechar, incluir }: {
  regiao: Regiao; notas: DaNota[] | null; naLista: Set<string>; calc: (custo: number) => Conta; fechar: () => void; incluir: (n: DaNota) => Promise<unknown>;
}) {
  const [busca, setBusca] = useState("");
  const [indo, setIndo] = useState<string | null>(null);
  const t = semAcento(busca.trim());
  const lista = (notas ?? []).filter((n) => !t || semAcento(`${n.descricao} ${n.emitente_nome}`).includes(t));
  const faltam = lista.filter((n) => !naLista.has(chaveNota(n.descricao, n.emitente_cnpj)));

  async function todos() {
    for (const n of faltam) { setIndo(chaveNota(n.descricao, n.emitente_cnpj)); await incluir(n); }
    setIndo(null);
  }

  return (
    <Gaveta titulo={`Trazer das notas de compra · ${REGIOES[regiao].nome}`}
      sub={`Só os vinhos (NCM 2204) das NF-e de compra ${REGIOES[regiao].notas}, dos últimos 2 anos, com o custo da garrafa na última compra`} fechar={fechar}>
      <p className="pv-estado">
        <span className="pv-etiqueta">{regiao === "pb" ? "Notas da Paraíba" : "Notas do Rio Grande do Norte"}</span>
        {regiao === "pb"
          ? " Os vinhos comprados no RN não aparecem aqui: estão na aba Vinhos · RN."
          : " Os vinhos comprados em João Pessoa não aparecem aqui: estão na aba Vinhos · PB."}
      </p>
      <div className="pv-barra">
        <input type="search" className="pv-busca" placeholder="Buscar vinho ou fornecedor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar nas notas" />
        <span className="pv-barra-espaco" />
        {faltam.length > 1 && <button className="small" disabled={!!indo} onClick={todos}>Incluir os {faltam.length}</button>}
      </div>
      {notas === null ? <div className="sk-carregando"><span /><span /><span /></div>
        : !lista.length ? <p className="muted">Nenhum vinho encontrado nas notas {REGIOES[regiao].notas}.</p>
        : (
          <ul className="pv-notas">
            {lista.map((n) => {
              const k = chaveNota(n.descricao, n.emitente_cnpj);
              const ja = naLista.has(k);
              return (
                <li key={k}>
                  <div>
                    <b>{n.descricao}</b>
                    <small>{n.emitente_nome}{n.casas?.length ? ` → ${n.casas.join(", ")}` : ""} · última compra {data(n.ultima)} · {num(n.quantidade)} {n.unidade} em {n.compras} {n.compras === 1 ? "nota" : "notas"}
                      {n.importado && <span className="pv-etiqueta neutra">importado</span>}
                      {n.ipi_pct ? <span className="pv-etiqueta neutra">IPI {pct(n.ipi_pct)}</span> : null}
                      {n.icms_pct !== null && <span className="pv-etiqueta neutra">ICMS {pct(+n.icms_pct)}</span>}
                    </small>
                  </div>
                  <div className="pv-notas-valor">
                    <b>{reais(n.custo)}</b>
                    <small>venda {reais(calc(n.custo).preco)}</small>
                  </div>
                  {ja ? <span className="pv-ja">na lista</span>
                    : <button className="ghost small" disabled={!!indo} onClick={async () => { setIndo(k); await incluir(n); setIndo(null); }}>{indo === k ? "…" : "Incluir"}</button>}
                </li>
              );
            })}
          </ul>
        )}
    </Gaveta>
  );
}
