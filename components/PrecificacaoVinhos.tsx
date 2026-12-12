"use client";

// Precificação → Vinhos · RN (/precificacao/vinhos; 12/12/2026, pedido do dono).
// A conta é a da planilha "Simulador Preço" (lib/precificacao/vinho.ts). Natal e Tibau do Sul usam a mesma (mesmo estado);
// João Pessoa (PB) vem depois, como outra região. Só os admins (precificacao_pode). CSS no bloco "Precificação" (`pv-*`).
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Topo from "./Topo";
import Gaveta from "./Gaveta";
import { calcular, lerNumero, multiplicador, PADRAO, pct, reais, type Conta, type Parametros } from "@/lib/precificacao/vinho";

type Vinho = {
  id: string; nome: string; fornecedor: string | null; custo: number; nota_descricao: string | null; nota_emitente: string | null;
  observacao: string | null; arquivado_em: string | null; atualizado_em: string;
};
type DaNota = {
  descricao: string; emitente_cnpj: string; emitente_nome: string; ultima: string; unidade: string; custo: number;
  importado: boolean; ipi_pct: number | null; icms_pct: number | null; quantidade: number; compras: number;
};

const CAMPOS: { chave: keyof Parametros; nome: string; como: string }[] = [
  { chave: "ipi", nome: "IPI", como: "sobre o custo" },
  { chave: "icms_compra", nome: "ICMS da compra", como: "sobre o custo" },
  { chave: "icms", nome: "ICMS", como: "sobre o custo net" },
  { chave: "imp_federal", nome: "Imp. federal", como: "sobre o custo" },
  { chave: "margem", nome: "Margem", como: "sobre o val" },
];

const chaveNota = (d: string | null, e: string | null) => `${d ?? ""}|${e ?? ""}`;
const data = (s: string) => new Date(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export default function PrecificacaoVinhos({ userEmail }: { userEmail: string }) {
  const sb = useMemo(() => createClient(), []);
  const [param, setParam] = useState<Parametros | null>(null);
  const [paramEm, setParamEm] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Record<keyof Parametros, string> | null>(null);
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
    const { data: d, error } = await sb.rpc("precificacao_vinhos_dados", { p_regiao: "rn" });
    if (error) { setErro(error.message); return; }
    const p = (d as { parametros: Parametros & { atualizado_em: string }; vinhos: Vinho[] });
    const pr = p.parametros
      ? { ipi: +p.parametros.ipi, icms_compra: +p.parametros.icms_compra, icms: +p.parametros.icms, imp_federal: +p.parametros.imp_federal, margem: +p.parametros.margem }
      : PADRAO;
    setParam(pr);
    setParamEm(p.parametros?.atualizado_em ?? null);
    setRascunho(null);
    setVinhos(p.vinhos.map((v) => ({ ...v, custo: +v.custo })));
  }, [sb]);

  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    sb.rpc("precificacao_vinhos_notas", { p_dias: 730 }).then(({ data: d }) =>
      setNotas(((d as DaNota[] | null) ?? []).map((n) => ({ ...n, custo: +n.custo }))));
  }, [sb]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 3500); return () => clearTimeout(t); }, [aviso]);

  // Percentuais em edição (o rascunho só existe enquanto alguém mexe)
  const efetivo: Parametros | null = useMemo(() => {
    if (!param) return null;
    if (!rascunho) return param;
    const p = { ...param };
    for (const c of CAMPOS) { const n = lerNumero(rascunho[c.chave]); if (n !== null && n >= 0) p[c.chave] = n; }
    return p;
  }, [param, rascunho]);
  const mudou = !!param && !!efetivo && CAMPOS.some((c) => efetivo[c.chave] !== param[c.chave]);

  async function salvarParametros() {
    if (!efetivo) return;
    setSalvando(true);
    const { error } = await sb.rpc("precificacao_vinhos_parametros_salvar", { p_regiao: "rn", p_dados: efetivo });
    setSalvando(false);
    if (error) { setAviso(`Não salvou: ${error.message}`); return; }
    setAviso("Percentuais salvos para Natal e Tibau do Sul.");
    carregar();
  }

  async function salvarVinho(id: string | null, dados: Record<string, unknown>, msg: string) {
    const { data: v, error } = await sb.rpc("precificacao_vinho_salvar", { p_id: id, p_dados: dados });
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
  const comCustoNovo = ativos.filter((v) => { const n = ultimaNota.get(chaveNota(v.nota_descricao, v.nota_emitente)); return n && Math.abs(n.custo - v.custo) > 0.01; }).length;

  function baixarPlanilha() {
    if (!efetivo) return;
    const linhas = [["Vinho", "Fornecedor", "Custo", "IPI", "ICMS da compra", "Custo net", "ICMS", "Imp. federal", "Val", "Margem", "Preço de venda"]];
    for (const v of filtrados) {
      const c = calcular(v.custo, efetivo);
      linhas.push([v.nome, v.fornecedor ?? "", ...[c.custo, c.ipi, c.icmsCompra, c.custoNet, c.icms, c.impFederal, c.val, c.margem, c.preco].map((n) => n.toFixed(2).replace(".", ","))]);
    }
    const csv = "﻿" + linhas.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `precificacao-vinhos-rn-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  if (erro) {
    return (
      <div className="pagina">
        <Topo email={userEmail} ativo="precificacao" />
        <main className="miolo"><p className="vazio muted">{/Só os sócios/.test(erro) ? "Só os sócios veem a precificação." : `Não foi possível abrir a precificação: ${erro}`}</p></main>
      </div>
    );
  }

  const sim = efetivo ? calcular(lerNumero(simCusto) ?? 0, efetivo) : null;

  return (
    <div className="pagina">
      <Topo email={userEmail} ativo="precificacao" />
      <main className="miolo pv-pagina">
        <header className="pv-cabeca">
          <div>
            <a className="pv-sobre" href="/precificacao">Precificação</a>
            <h1>Vinhos · RN</h1>
            <p className="muted">Natal e Tibau do Sul (mesmo estado, mesma conta). A conta é a da planilha Simulador Preço.</p>
          </div>
          {efetivo && vinhos && (
            <dl className="pv-numeros">
              <div><dt>Vinhos</dt><dd>{ativos.length}</dd></div>
              <div><dt>Preço de venda</dt><dd>{num(multiplicador(efetivo))}× <small>o custo</small></dd></div>
              {comCustoNovo > 0 && <div className="pv-alerta"><dt>Custo novo na nota</dt><dd>{comCustoNovo}</dd></div>}
            </dl>
          )}
        </header>

        {!efetivo || !vinhos ? <div className="sk-carregando"><span /><span /><span /></div> : (<>
          <div className="pv-topo-grade">
            {/* Percentuais: valem para todos os vinhos */}
            <section className="pv-cartao">
              <div className="pv-cartao-cabeca">
                <h2>Percentuais</h2>
                <p className="muted">Valem para todos os vinhos.{paramEm && ` Mudados em ${data(paramEm)}.`}</p>
              </div>
              <div className="pv-param">
                {CAMPOS.map((c) => (
                  <label key={c.chave} className={param && efetivo[c.chave] !== param[c.chave] ? "pv-campo mexido" : "pv-campo"}>
                    <span>{c.nome}</span>
                    <span className="pv-campo-caixa">
                      <input inputMode="decimal" value={rascunho ? rascunho[c.chave] : num(efetivo[c.chave])}
                        onChange={(e) => setRascunho({ ...(rascunho ?? Object.fromEntries(CAMPOS.map((k) => [k.chave, num(efetivo[k.chave])])) as Record<keyof Parametros, string>), [c.chave]: e.target.value })}
                        aria-label={`${c.nome} em %`} />
                      <i>%</i>
                    </span>
                    <small>{c.como}</small>
                  </label>
                ))}
              </div>
              {mudou && (
                <div className="pv-param-acoes">
                  <span className="muted">O preço passa a ser {num(multiplicador(efetivo))}× o custo (era {num(multiplicador(param!))}×).</span>
                  <button className="ghost small" onClick={() => setRascunho(null)}>Desfazer</button>
                  <button className="small" onClick={salvarParametros} disabled={salvando}>{salvando ? "Salvando…" : "Salvar percentuais"}</button>
                </div>
              )}
            </section>

            {/* Simulador: a planilha, para um custo qualquer */}
            <section className="pv-cartao">
              <div className="pv-cartao-cabeca">
                <h2>Simulador</h2>
                <p className="muted">Digite o custo da garrafa e veja a conta.</p>
              </div>
              <label className="pv-sim-custo">
                <span>Custo</span>
                <span className="pv-campo-caixa grande"><i className="antes">R$</i><input inputMode="decimal" value={simCusto} onChange={(e) => setSimCusto(e.target.value)} aria-label="Custo da garrafa" /></span>
              </label>
              {sim && <ContaTabela conta={sim} />}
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
              <button className="ghost small" onClick={() => setTrazer(true)}>Trazer das notas de compra</button>
              <button className="small" onClick={() => setAberto("novo")}>+ Novo vinho</button>
            </div>

            {!filtrados.length ? (
              <div className="pv-vazio">
                {arquivados ? <p className="muted">Nenhum vinho arquivado.</p>
                  : busca ? <p className="muted">Nenhum vinho com “{busca}”.</p>
                  : (<>
                    <p><b>Nenhum vinho na lista ainda.</b></p>
                    <p className="muted">Traga os vinhos das notas de compra (com o último custo de cada um) ou cadastre à mão.</p>
                    <div><button className="small" onClick={() => setTrazer(true)}>Trazer das notas de compra</button> <button className="ghost small" onClick={() => setAberto("novo")}>+ Novo vinho</button></div>
                  </>)}
              </div>
            ) : (
              <div className="pv-tabela-caixa">
                <table className="pv-tabela">
                  <thead>
                    <tr><th>Vinho</th><th className="n">Custo</th><th className="n">Custo net</th><th className="n">ICMS + federal</th><th className="n">Margem</th><th className="n">Preço de venda</th></tr>
                  </thead>
                  <tbody>
                    {filtrados.map((v) => {
                      const c = calcular(v.custo, efetivo);
                      const n = ultimaNota.get(chaveNota(v.nota_descricao, v.nota_emitente));
                      const novo = n && Math.abs(n.custo - v.custo) > 0.01 ? n : null;
                      return (
                        <tr key={v.id} onClick={() => setAberto(v)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setAberto(v)}>
                          <td>
                            <b>{v.nome}</b>
                            <small>{v.fornecedor ?? "sem fornecedor"}{novo && <span className="pv-etiqueta">nota de {data(novo.ultima)}: {reais(novo.custo)}</span>}</small>
                          </td>
                          <td className="n">{reais(c.custo)}</td>
                          <td className="n">{reais(c.custoNet)}</td>
                          <td className="n">{reais(c.icms + c.impFederal)}</td>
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
        </>)}
      </main>

      {aberto && efetivo && (
        <GavetaVinho vinho={aberto === "novo" ? null : aberto} param={efetivo} nota={aberto === "novo" ? undefined : ultimaNota.get(chaveNota(aberto.nota_descricao, aberto.nota_emitente))}
          fechar={() => setAberto(null)}
          salvar={async (dados) => {
            const v = await salvarVinho(aberto === "novo" ? null : aberto.id, dados, aberto === "novo" ? "Vinho incluído." : "Vinho salvo.");
            if (v) setAberto(dados.arquivar !== undefined ? null : v);
          }} />
      )}

      {trazer && (
        <GavetaNotas notas={notas} naLista={naLista} param={efetivo ?? PADRAO} fechar={() => setTrazer(false)}
          incluir={(n) => salvarVinho(null, { regiao: "rn", nome: n.descricao, fornecedor: n.emitente_nome, custo: Math.round(n.custo * 100) / 100, nota_descricao: n.descricao, nota_emitente: n.emitente_cnpj }, `${n.descricao} entrou na lista.`)} />
      )}

      {aviso && <div className="pv-aviso" role="status">{aviso}</div>}
    </div>
  );
}

function ContaTabela({ conta }: { conta: Conta }) {
  return (
    <table className="pv-conta">
      <tbody>
        {conta.passos.map((p) => (
          <tr key={p.chave} className={p.chave === "preco" ? "final" : p.total ? "total" : undefined}>
            <th>{p.nome}{p.pct !== undefined && <span className="pv-pct">{pct(p.pct)}</span>}</th>
            <td className="muted">{p.como}</td>
            <td className="n">{reais(p.valor)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GavetaVinho({ vinho, param, nota, fechar, salvar }: {
  vinho: Vinho | null; param: Parametros; nota?: DaNota; fechar: () => void; salvar: (dados: Record<string, unknown>) => Promise<void>;
}) {
  const [nome, setNome] = useState(vinho?.nome ?? "");
  const [fornecedor, setFornecedor] = useState(vinho?.fornecedor ?? "");
  const [custo, setCusto] = useState(vinho ? num(vinho.custo) : "");
  const [obs, setObs] = useState(vinho?.observacao ?? "");
  const [ocupado, setOcupado] = useState(false);
  const valor = lerNumero(custo);
  const conta = calcular(valor ?? 0, param);
  const mexeu = !vinho || nome !== vinho.nome || fornecedor !== (vinho.fornecedor ?? "") || valor !== vinho.custo || obs !== (vinho.observacao ?? "");

  async function ir(dados: Record<string, unknown>) {
    setOcupado(true);
    await salvar(dados);
    setOcupado(false);
  }

  return (
    <Gaveta titulo={vinho ? vinho.nome : "Novo vinho"} sub={vinho ? `${vinho.fornecedor ?? "sem fornecedor"} · preço de venda ${reais(calcular(vinho.custo, param).preco)}` : "Cadastre o vinho e o custo da garrafa"} fechar={fechar}>
      <div className="pv-form">
        <label><span>Vinho</span><input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Familia Viu Cabernet Sauvignon Reserva 750 ml" /></label>
        <label><span>Fornecedor</span><input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} /></label>
        <label><span>Custo da garrafa (valor na nota)</span>
          <span className="pv-campo-caixa grande"><i className="antes">R$</i><input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} /></span>
        </label>
        {nota && valor !== null && Math.abs(nota.custo - valor) > 0.01 && (
          <div className="pv-nota-aviso">
            <span>Na nota de {data(nota.ultima)} ({nota.emitente_nome}) a garrafa custou <b>{reais(nota.custo)}</b>.</span>
            <button className="ghost small" onClick={() => setCusto(num(Math.round(nota.custo * 100) / 100))}>Usar esse custo</button>
          </div>
        )}
        <label><span>Observação</span><textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></label>
      </div>

      <h3 className="pv-sub">A conta</h3>
      <ContaTabela conta={conta} />
      {vinho?.nota_descricao && <p className="pv-origem muted">Ligado ao item “{vinho.nota_descricao}” das notas de compra.</p>}

      <div className="pv-gaveta-acoes">
        {vinho && (vinho.arquivado_em
          ? <button className="ghost small" disabled={ocupado} onClick={() => ir({ arquivar: false })}>Voltar para a lista</button>
          : <button className="ghost small danger" disabled={ocupado} onClick={() => ir({ arquivar: true })}>Arquivar</button>)}
        <span className="pv-barra-espaco" />
        <button className="ghost small" onClick={fechar}>Fechar</button>
        <button className="small" disabled={ocupado || !mexeu || !nome.trim() || valor === null || valor < 0}
          onClick={() => ir({ regiao: "rn", nome, fornecedor, custo: valor, observacao: obs })}>
          {ocupado ? "Salvando…" : vinho ? "Salvar" : "Incluir"}
        </button>
      </div>
    </Gaveta>
  );
}

function GavetaNotas({ notas, naLista, param, fechar, incluir }: {
  notas: DaNota[] | null; naLista: Set<string>; param: Parametros; fechar: () => void; incluir: (n: DaNota) => Promise<unknown>;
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
    <Gaveta titulo="Trazer das notas de compra" sub="Vinhos (NCM 2204) das NF-e dos últimos 2 anos, com o custo da garrafa na última compra" fechar={fechar}>
      <div className="pv-barra">
        <input type="search" className="pv-busca" placeholder="Buscar vinho ou fornecedor" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar nas notas" />
        <span className="pv-barra-espaco" />
        {faltam.length > 1 && <button className="small" disabled={!!indo} onClick={todos}>Incluir os {faltam.length}</button>}
      </div>
      {notas === null ? <div className="sk-carregando"><span /><span /><span /></div>
        : !lista.length ? <p className="muted">Nenhum vinho encontrado nas notas.</p>
        : (
          <ul className="pv-notas">
            {lista.map((n) => {
              const k = chaveNota(n.descricao, n.emitente_cnpj);
              const ja = naLista.has(k);
              return (
                <li key={k}>
                  <div>
                    <b>{n.descricao}</b>
                    <small>{n.emitente_nome} · última compra {data(n.ultima)} · {num(n.quantidade)} {n.unidade} em {n.compras} {n.compras === 1 ? "nota" : "notas"}
                      {n.importado && <span className="pv-etiqueta neutra">importado</span>}
                      {n.ipi_pct ? <span className="pv-etiqueta neutra">IPI {pct(n.ipi_pct)}</span> : null}
                      {n.icms_pct !== null && <span className="pv-etiqueta neutra">ICMS {pct(+n.icms_pct)}</span>}
                    </small>
                  </div>
                  <div className="pv-notas-valor">
                    <b>{reais(n.custo)}</b>
                    <small>venda {reais(calcular(n.custo, param).preco)}</small>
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
