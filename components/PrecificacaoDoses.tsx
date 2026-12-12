"use client";

// Precificação → Doses (terceira aba da página de vinhos; 12/12/2026, pedido do dono): valor da garrafa, ml da garrafa
// e ml da dose → custo da dose. Preço de venda = custo da dose × multiplicador (um só para todas as doses, editável
// no topo; precificacao_ajustes 'doses_multiplicador', precificacao_doses_multiplicador_salvar). Conta em lib/precificacao/dose.ts.
// Banco: precificacao_doses (precificacao_doses_dados, precificacao_dose_salvar; nada se apaga, arquivado_em).
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Gaveta from "./Gaveta";
import { calcularDose, type Dose } from "@/lib/precificacao/dose";
import { lerNumero, reais } from "@/lib/precificacao/vinho";

type Bebida = {
  id: string; nome: string; categoria: string | null; valor_garrafa: number; ml_garrafa: number; ml_dose: number;
  preco_venda: number | null; observacao: string | null; arquivado_em: string | null;
};

const CATEGORIAS = ["Cachaça", "Gin", "Licor", "Rum", "Tequila", "Vermute", "Vinho", "Vodka", "Whisky", "Outros"];
const ML_GARRAFA = [700, 750, 1000];
const ML_DOSE = [30, 40, 50, 60];
const num = (n: number, casas = 2) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const MULT_PADRAO = 4;
const doseDe = (b: Bebida, mult: number) => calcularDose(+b.valor_garrafa, +b.ml_garrafa, +b.ml_dose, mult);

type Form = { valor: string; garrafa: string; dose: string };
const lerForm = (f: Form, mult: number) => calcularDose(lerNumero(f.valor) ?? 0, lerNumero(f.garrafa) ?? 0, lerNumero(f.dose) ?? 0, mult);

export default function PrecificacaoDoses() {
  const sb = useMemo(() => createClient(), []);
  const [lista, setLista] = useState<Bebida[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [arquivados, setArquivados] = useState(false);
  const [aberta, setAberta] = useState<Bebida | "nova" | null>(null);
  const [sim, setSim] = useState<Form>({ valor: "150,00", garrafa: "750", dose: "50" });
  // Multiplicador do preço de venda: o salvo e o rascunho enquanto alguém mexe (a tela já calcula com o rascunho)
  const [multSalvo, setMultSalvo] = useState<number | null>(null);
  const [rascMult, setRascMult] = useState<string | null>(null);
  const [salvandoMult, setSalvandoMult] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await sb.rpc("precificacao_doses_dados");
    if (error) { setErro(error.message); return; }
    const d = (data ?? {}) as { doses?: Bebida[]; multiplicador?: number | null };
    setMultSalvo(d.multiplicador == null ? MULT_PADRAO : +d.multiplicador);
    setLista((d.doses ?? []).map((b) => ({ ...b, valor_garrafa: +b.valor_garrafa, ml_garrafa: +b.ml_garrafa, ml_dose: +b.ml_dose, preco_venda: b.preco_venda === null ? null : +b.preco_venda })));
  }, [sb]);
  const multRasc = rascMult === null ? null : lerNumero(rascMult);
  const mult = multRasc !== null && multRasc > 0 ? multRasc : multSalvo ?? MULT_PADRAO;
  const multMudou = multSalvo !== null && mult !== multSalvo;

  async function salvarMult() {
    setSalvandoMult(true);
    const { error } = await sb.rpc("precificacao_doses_multiplicador_salvar", { p_valor: mult });
    setSalvandoMult(false);
    if (error) { setAviso(`Não salvou: ${error.message}`); return; }
    setAviso("Multiplicador salvo: vale para todas as doses.");
    setMultSalvo(mult);
    setRascMult(null);
  }
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 3500); return () => clearTimeout(t); }, [aviso]);

  async function salvar(id: string | null, dados: Record<string, unknown>, msg: string) {
    const { data, error } = await sb.rpc("precificacao_dose_salvar", { p_id: id, p_dados: dados });
    if (error) { setAviso(`Não salvou: ${error.message}`); return null; }
    setAviso(msg);
    await carregar();
    return data as Bebida;
  }

  const ativas = (lista ?? []).filter((b) => !b.arquivado_em);
  const nArq = (lista ?? []).length - ativas.length;
  const filtradas = useMemo(() => {
    const t = semAcento(busca.trim());
    return (lista ?? []).filter((b) => (arquivados ? !!b.arquivado_em : !b.arquivado_em)
      && (!t || semAcento(`${b.nome} ${b.categoria ?? ""}`).includes(t)));
  }, [lista, busca, arquivados]);
  const grupos = useMemo(() => {
    const m = new Map<string, Bebida[]>();
    for (const b of filtradas) { const k = b.categoria || "Sem categoria"; m.set(k, [...(m.get(k) ?? []), b]); }
    return [...m.entries()].sort(([a], [b]) => (a === "Sem categoria" ? 1 : b === "Sem categoria" ? -1 : a.localeCompare(b, "pt-BR")));
  }, [filtradas]);

  function baixarPlanilha() {
    const linhas = [["Bebida", "Categoria", "Valor da garrafa", "ml da garrafa", "ml da dose", "Doses cheias", "Custo da dose", "Multiplicador", "Preço de venda", "CMV %", "Lucro por dose"]];
    for (const b of filtradas) {
      const d = doseDe(b, mult);
      const f = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", ","));
      linhas.push([b.nome, b.categoria ?? "", f(b.valor_garrafa), String(b.ml_garrafa), String(b.ml_dose), String(d.dosesInteiras), f(d.custoDose), f(mult), f(d.preco), f(d.cmv), f(d.lucro)]);
    }
    const csv = "﻿" + linhas.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `precificacao-doses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  if (erro) return <p className="vazio muted">{/Só os sócios/.test(erro) ? "Só os sócios veem a precificação." : `Não foi possível abrir as doses: ${erro}`}</p>;

  const r = lerForm(sim, mult);

  return (<>
    <div className="pv-regiao-topo">
      <p className="muted">Quanto custa cada dose de uma garrafa: o valor da garrafa dividido pelos ml, vezes os ml da dose. O preço de venda é o custo da dose vezes o multiplicador.</p>
      <dl className="pv-numeros">
        <div><dt>Bebidas</dt><dd>{lista ? ativas.length : "–"}</dd></div>
      </dl>
    </div>

    {/* Multiplicador: preço de venda = custo da dose × este número, para todas as doses */}
    <section className="pv-cartao pd-mult">
      <div className="pv-cartao-cabeca">
        <h2>Preço de venda</h2>
        <p className="muted">Custo da dose × multiplicador. Vale para todas as doses da lista.</p>
      </div>
      <div className="pd-mult-linha">
        <span className="pd-mult-conta">Custo da dose <b>×</b></span>
        <label className={multMudou ? "pv-campo mexido" : "pv-campo"}>
          <span>Multiplicador</span>
          <span className="pv-campo-caixa grande">
            <input inputMode="decimal" value={rascMult ?? (multSalvo === null ? "" : num(multSalvo))}
              onChange={(e) => setRascMult(e.target.value)} aria-label="Multiplicador do preço de venda" disabled={multSalvo === null} />
            <i>×</i>
          </span>
        </label>
        <dl className="pd-stats pd-mult-stats">
          <div><dt>CMV de cada dose</dt><dd className="pd-destaque">{num(100 / mult, 1)}%</dd></div>
          <div><dt>Lucro sobre o custo</dt><dd>{num((mult - 1) * 100, 0)}%</dd></div>
        </dl>
      </div>
      {rascMult !== null && (multRasc === null || multRasc <= 0) && <p className="pd-alerta">Digite um número maior que zero (ex.: 4 ou 4,5).</p>}
      {multMudou && (
        <div className="pv-param-acoes">
          <span className="muted">Todas as doses passam a vender a {num(mult)}× o custo (era {num(multSalvo!)}×).</span>
          <button className="ghost small" onClick={() => setRascMult(null)}>Desfazer</button>
          <button className="small" onClick={salvarMult} disabled={salvandoMult}>{salvandoMult ? "Salvando…" : "Salvar multiplicador"}</button>
        </div>
      )}
    </section>

    {/* Calculadora */}
    <section className="pv-cartao pd-calc">
      <div className="pd-calc-campos">
        <div className="pv-cartao-cabeca">
          <h2>Calcular a dose</h2>
          <p className="muted">Preencha e o resultado aparece ao lado.</p>
        </div>
        <CamposDose form={sim} mudar={setSim} />
      </div>
      <Resultado d={r} mult={mult} mlGarrafa={lerNumero(sim.garrafa) ?? 0} mlDose={lerNumero(sim.dose) ?? 0}>
        <button className="small" onClick={() => setAberta("nova")} disabled={!r.custoDose}>Guardar na lista</button>
      </Resultado>
    </section>

    {/* Lista */}
    <section className="pv-lista-sec">
      <div className="pv-barra">
        <h2>Doses</h2>
        <input type="search" className="pv-busca" placeholder="Buscar bebida ou categoria" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar bebida" />
        {nArq > 0 && <button className={arquivados ? "ghost small on" : "ghost small"} onClick={() => setArquivados((a) => !a)}>{arquivados ? "Ver os da lista" : `Arquivadas (${nArq})`}</button>}
        <span className="pv-barra-espaco" />
        <button className="ghost small" onClick={baixarPlanilha} disabled={!filtradas.length}>Baixar planilha</button>
        <button className="small" onClick={() => setAberta("nova")}>+ Nova bebida</button>
      </div>

      {lista === null ? <div className="sk-carregando"><span /><span /><span /></div>
        : !filtradas.length ? (
          <div className="pv-vazio">
            {arquivados ? <p className="muted">Nenhuma bebida arquivada.</p>
              : busca ? <p className="muted">Nenhuma bebida com “{busca}”.</p>
              : (<>
                <p><b>Nenhuma dose na lista ainda.</b></p>
                <p className="muted">Calcule acima e clique em “Guardar na lista”, ou cadastre direto.</p>
                <div><button className="small" onClick={() => setAberta("nova")}>+ Nova bebida</button></div>
              </>)}
          </div>
        ) : (
          <div className="pv-tabela-caixa">
            <table className="pv-tabela pd-tabela">
              <thead>
                <tr>
                  <th>Bebida</th><th className="n">Garrafa</th><th className="n">Dose</th><th className="n">Doses</th>
                  <th className="n">Custo da dose</th><th className="n">Venda</th><th className="n">CMV</th><th className="n">Lucro</th>
                </tr>
              </thead>
              {grupos.map(([cat, bs]) => (
                <tbody key={cat}>
                  <tr className="pd-grupo"><th colSpan={8}>{cat}<span>{bs.length}</span></th></tr>
                  {bs.map((b) => {
                    const d = doseDe(b, mult);
                    return (
                      <tr key={b.id} onClick={() => setAberta(b)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setAberta(b)}>
                        <td><b>{b.nome}</b>{b.observacao && <small>{b.observacao}</small>}</td>
                        <td className="n">{reais(b.valor_garrafa)}<small>{num(b.ml_garrafa, 0)} ml</small></td>
                        <td className="n">{num(b.ml_dose, 0)} ml</td>
                        <td className="n">{d.dosesInteiras}</td>
                        <td className="n pv-preco">{reais(d.custoDose)}</td>
                        <td className="n">{d.preco ? reais(d.preco) : <span className="muted">–</span>}</td>
                        <td className="n">{d.cmv !== null ? <span className="pd-cmv">{num(d.cmv, 1)}%</span> : <span className="muted">–</span>}</td>
                        <td className="n">{d.lucro !== null ? reais(d.lucro) : <span className="muted">–</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
        )}
    </section>

    {aberta && (
      <GavetaDose bebida={aberta === "nova" ? null : aberta} inicial={aberta === "nova" ? sim : undefined} mult={mult} fechar={() => setAberta(null)}
        salvar={async (dados) => {
          const b = await salvar(aberta === "nova" ? null : aberta.id, dados, aberta === "nova" ? "Bebida incluída." : "Bebida salva.");
          if (b) setAberta(dados.arquivar !== undefined ? null : b);
        }} />
    )}
    {aviso && <div className="pv-aviso" role="status">{aviso}</div>}
  </>);
}

function CamposDose({ form, mudar }: { form: Form; mudar: (f: Form) => void }) {
  const set = (k: keyof Form, v: string) => mudar({ ...form, [k]: v });
  return (
    <div className="pd-campos">
      <label className="pv-sim-custo pd-campo-largo">
        <span>Valor da garrafa</span>
        <span className="pv-campo-caixa grande"><i className="antes">R$</i>
          <input inputMode="decimal" value={form.valor} onChange={(e) => set("valor", e.target.value)} aria-label="Valor da garrafa" />
        </span>
      </label>
      <Ml rotulo="Garrafa" valor={form.garrafa} mudar={(v) => set("garrafa", v)} atalhos={ML_GARRAFA} />
      <Ml rotulo="Dose" valor={form.dose} mudar={(v) => set("dose", v)} atalhos={ML_DOSE} />
    </div>
  );
}

function Ml({ rotulo, valor, mudar, atalhos }: { rotulo: string; valor: string; mudar: (v: string) => void; atalhos: number[] }) {
  const atual = lerNumero(valor);
  return (
    <div className="pv-sim-custo">
      <span>{rotulo}</span>
      <span className="pv-campo-caixa">
        <input inputMode="decimal" value={valor} onChange={(e) => mudar(e.target.value)} aria-label={`ml da ${rotulo.toLowerCase()}`} />
        <i>ml</i>
      </span>
      <span className="pd-atalhos">
        {atalhos.map((a) => <button key={a} type="button" className={atual === a ? "on" : undefined} onClick={() => mudar(String(a))}>{a}</button>)}
      </span>
    </div>
  );
}

function Resultado({ d, mult, mlGarrafa, mlDose, children }: { d: Dose; mult: number; mlGarrafa: number; mlDose: number; children?: React.ReactNode }) {
  return (
    <div className="pd-resultado">
      <Garrafa doses={d.doses} />
      <div className="pd-resultado-num">
        <span className="pd-rotulo">Custo da dose</span>
        <strong className="pd-valor">{reais(d.custoDose)}</strong>
        <span className="muted pd-conta">{reais(d.custoMl)} por ml × {num(mlDose, 0)} ml</span>
        <div className="pd-venda">
          <span className="pd-rotulo">Preço de venda</span>
          <strong>{d.preco !== null ? reais(d.preco) : "–"}</strong>
          <span className="muted pd-conta">{reais(d.custoDose)} × {num(mult)}</span>
        </div>
        <dl className="pd-stats">
          <div><dt>Doses na garrafa</dt><dd>{d.dosesInteiras}</dd></div>
          <div><dt>Sobra</dt><dd>{num(d.sobraMl, 0)} ml</dd></div>
          {d.preco !== null && <>
            <div><dt>CMV</dt><dd className="pd-destaque">{num(d.cmv ?? 0, 1)}%</dd></div>
            <div><dt>Lucro por dose</dt><dd>{reais(d.lucro ?? 0)}</dd></div>
            <div><dt>Garrafa vendida</dt><dd>{reais(d.receitaGarrafa ?? 0)}</dd></div>
          </>}
        </dl>
        {mlGarrafa > 0 && mlDose > mlGarrafa && <p className="pd-alerta">A dose é maior que a garrafa.</p>}
        {children && <div className="pd-acoes">{children}</div>}
      </div>
    </div>
  );
}

// Garrafa desenhada: o líquido com um traço por dose (até 40 tracos)
function Garrafa({ doses }: { doses: number }) {
  const id = useId().replace(/:/g, "");
  const topo = 78, fundo = 196, alt = fundo - topo;
  const n = Math.floor(doses + 1e-9);
  const tracos = n > 0 && n <= 40 ? Array.from({ length: n - 1 }, (_, i) => fundo - (alt * (i + 1)) / doses) : [];
  return (
    <svg className="pd-garrafa" viewBox="0 0 90 210" aria-hidden="true">
      <defs>
        <clipPath id={`c${id}`}><path d="M36 6h18v40c0 8 20 14 20 34v108c0 8-5 14-13 14H29c-8 0-13-6-13-14V80c0-20 20-26 20-34z" /></clipPath>
        <linearGradient id={`l${id}`} x1="0" x2="1"><stop offset="0" stopColor="var(--gold)" stopOpacity=".55" /><stop offset=".5" stopColor="var(--gold)" stopOpacity=".85" /><stop offset="1" stopColor="var(--gold)" stopOpacity=".55" /></linearGradient>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect x="0" y={topo} width="90" height={alt + 20} fill={`url(#l${id})`} />
        {tracos.map((y, i) => <line key={i} x1="16" x2="74" y1={y} y2={y} className="pd-traco" />)}
      </g>
      <path className="pd-contorno" d="M36 6h18v40c0 8 20 14 20 34v108c0 8-5 14-13 14H29c-8 0-13-6-13-14V80c0-20 20-26 20-34z" />
      <rect className="pd-tampa" x="34" y="2" width="22" height="12" rx="2" />
    </svg>
  );
}

function GavetaDose({ bebida, inicial, mult, fechar, salvar }: {
  bebida: Bebida | null; inicial?: Form; mult: number; fechar: () => void; salvar: (dados: Record<string, unknown>) => Promise<void>;
}) {
  const [nome, setNome] = useState(bebida?.nome ?? "");
  const [categoria, setCategoria] = useState(bebida?.categoria ?? "");
  const [obs, setObs] = useState(bebida?.observacao ?? "");
  const [form, setForm] = useState<Form>(bebida
    ? { valor: num(bebida.valor_garrafa), garrafa: String(bebida.ml_garrafa), dose: String(bebida.ml_dose) }
    : inicial ?? { valor: "", garrafa: "750", dose: "50" });
  const [ocupado, setOcupado] = useState(false);
  const d = lerForm(form, mult);
  const valor = lerNumero(form.valor), garrafa = lerNumero(form.garrafa), dose = lerNumero(form.dose);
  const valido = !!nome.trim() && valor !== null && valor >= 0 && !!garrafa && garrafa > 0 && !!dose && dose > 0;

  async function ir(dados: Record<string, unknown>) { setOcupado(true); await salvar(dados); setOcupado(false); }

  return (
    <Gaveta titulo={bebida ? bebida.nome : "Nova bebida"} fechar={fechar}
      sub={bebida ? `${bebida.categoria ?? "Sem categoria"} · dose de ${num(bebida.ml_dose, 0)} ml: custo ${reais(doseDe(bebida, mult).custoDose)}, venda ${reais(doseDe(bebida, mult).preco ?? 0)}` : "Cadastre a garrafa e a dose"}>
      <div className="pv-form">
        <label><span>Bebida</span><input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Tanqueray London Dry 750 ml" /></label>
        <label><span>Categoria</span>
          <input list="pd-categorias" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Gin, Whisky, Cachaça…" />
          <datalist id="pd-categorias">{CATEGORIAS.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
      </div>
      <CamposDose form={form} mudar={setForm} />
      <div className="pd-gaveta-res"><Resultado d={d} mult={mult} mlGarrafa={garrafa ?? 0} mlDose={dose ?? 0} /></div>
      <div className="pv-form"><label><span>Observação</span><textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></label></div>
      <div className="pv-gaveta-acoes">
        {bebida && (bebida.arquivado_em
          ? <button className="ghost small" disabled={ocupado} onClick={() => ir({ arquivar: false })}>Voltar para a lista</button>
          : <button className="ghost small danger" disabled={ocupado} onClick={() => ir({ arquivar: true })}>Arquivar</button>)}
        <span className="pv-barra-espaco" />
        <button className="ghost small" onClick={fechar}>Fechar</button>
        <button className="small" disabled={ocupado || !valido}
          onClick={() => ir({ nome, categoria, observacao: obs, valor_garrafa: valor, ml_garrafa: garrafa, ml_dose: dose, preco_venda: "" })}>
          {ocupado ? "Salvando…" : bebida ? "Salvar" : "Incluir"}
        </button>
      </div>
    </Gaveta>
  );
}
