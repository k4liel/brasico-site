"use client";
import { useEffect, useRef, useState } from "react";
import { diaMes, nomeBonito, quantidade, reais } from "@/lib/unidade/formato";
import { lerConta, semAcento } from "@/lib/unidade/estoque";
import { useArea, type Leitura } from "../../contexto";
import { useGravar } from "../../estoque/gravar";
import { Estado, Gaveta } from "../../ui";
import { categorias, LUGARES, type DaNota, type Lugar, type Utensilio } from "./tipos";

type Marcada = { nome: string; categoria: string; quantidade: string; lugar: Lugar };
const chave = (n: DaNota) => `${n.ref}|${n.item}`;
const itens = (n: number) => `${n} ${n === 1 ? "item" : "itens"}`;
/** "Não é utensílio": sai do que as notas oferecem, ou volta */
export const foraDasNotas = (casa: string, ns: DaNota[], voltar = false) => ["unidade_utensilios_notas_fora", { p_unidade: casa, p_itens: ns.map(({ ref, item, nome }) => ({ ref, item, nome })), p_voltar: voltar }] as const;
export const sairam = (n: number) => (n === 1 ? "1 item não aparece mais nas notas." : `${n} itens não aparecem mais nas notas.`);
const ruim = (m: Marcada) => m.nome.trim().length < 2 || lerConta(m.quantidade) === null;

/** O que veio nas notas: primeiro marcar, depois acertar o nome e a categoria só do que foi marcado. */
export function DasNotas({ l, naLista, fechar, mudou, pronto }: { l: Leitura<DaNota[]>; naLista: Utensilio[]; fechar: (fora: DaNota[]) => void; mudou: () => void; pronto: (n: number) => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [marcadas, setMarcadas] = useState<Record<string, Marcada>>({});
  const [conferir, setConferir] = useState(false);
  const [busca, setBusca] = useState("");
  const [indo, setIndo] = useState("");
  const [fora, setFora] = useState<DaNota[]>([]); // os últimos marcados como "não é utensílio", para desfazer
  const aberta = useRef(true);
  useEffect(() => { aberta.current = true; return () => { aberta.current = false; }; }, []);

  const mudar = (k: string, m: Marcada | null) => setMarcadas((t) => { const { [k]: _, ...resto } = t; return m ? { ...t, [k]: m } : resto; });
  const nomes = new Set(naLista.map((i) => semAcento(i.nome)));
  const todas = l.dados ?? [], escolhidas = todas.filter((n) => marcadas[chave(n)]);
  const t = semAcento(busca.trim());
  const vistas = todas.filter((n) => !t || semAcento(`${n.nome} ${n.fornecedor ?? ""}`).includes(t));

  const tirar = async (ns: DaNota[], voltar = false) => {
    if (!(await g.gravar(...foraDasNotas(casa, ns, voltar)))) return;
    await l.reler();
    if (!voltar) ns.forEach((n) => mudar(chave(n), null));
    setFora(voltar ? [] : ns);
  };
  const incluir = async () => {
    for (const [i, n] of escolhidas.entries()) {
      if (!aberta.current) return mudou(); // fechou no meio: o que já entrou fica, o resto não entra
      const m = marcadas[chave(n)];
      setIndo(`Incluindo ${i + 1} de ${escolhidas.length}…`);
      const r = await g.gravar("unidade_utensilio_salvar", { p_unidade: casa, p_item: { nome: m.nome, categoria: m.categoria, lugar: m.lugar, quantidade: lerConta(m.quantidade)!.valor, valor: n.valor, comprado_em: n.data, nota_ref: n.ref, nota_item: n.item } });
      if (!r) { setIndo(""); return mudou(); } // os que faltam continuam marcados
      mudar(chave(n), null);
    }
    pronto(escolhidas.length);
  };

  const saiu = g.erro ? <p className="un-erro" role="alert">{g.erro}</p> : fora.length > 0 && <p className="un-nota" role="status">{sairam(fora.length)} <button type="button" className="un-liga" disabled={g.indo} onClick={() => tirar(fora, true)}>Desfazer</button></p>;
  return (
    <Gaveta titulo={conferir ? "Conferir e incluir" : "Trazer das notas"} sub={conferir ? "Acerte o nome, a categoria e onde fica." : "O que veio nas notas de compra e ainda não está na lista."} fechar={() => fechar(fora)}>
      <Estado l={l}>{() => !todas.length ? <><p className="un-nota">Nada novo nas notas.</p>{saiu && <div className="un-ut-pe">{saiu}</div>}</> : conferir && (escolhidas.length || indo) ? (
        <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (!indo) incluir(); }}>
          <ul className="un-ut-conf">{escolhidas.map((n) => {
            const k = chave(n), m = marcadas[k];
            return <li key={k} className="un-form">
              <label>Nome<input value={m.nome} onChange={(e) => mudar(k, { ...m, nome: e.target.value })} maxLength={120} autoComplete="off" /></label>
              <div className="un-ut-3">
                <label>Quantos<input value={m.quantidade} onChange={(e) => mudar(k, { ...m, quantidade: e.target.value })} inputMode="decimal" aria-invalid={lerConta(m.quantidade) === null || undefined} autoComplete="off" /></label>
                <label>Categoria<select value={m.categoria} onChange={(e) => mudar(k, { ...m, categoria: e.target.value })}>{categorias([...naLista, n]).map((c) => <option key={c}>{c}</option>)}</select></label>
                <label>Onde fica<select value={m.lugar} onChange={(e) => mudar(k, { ...m, lugar: e.target.value as Lugar })}>{LUGARES.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>
              </div>
            </li>;
          })}</ul>
          <div className="un-ut-pe">{g.erro && <p className="un-erro" role="alert">{g.erro}</p>}<button type="button" className="un-bt" disabled={!!indo} onClick={() => { g.setErro(""); setConferir(false); }}>Voltar</button>
            <button className="un-bt p" disabled={!!indo || escolhidas.some((n) => ruim(marcadas[chave(n)]))}>{indo || `Incluir ${itens(escolhidas.length)}`}</button></div>
        </form>
      ) : (
        <>
          <div className="un-form"><input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto ou fornecedor" aria-label="Procurar produto ou fornecedor" /></div>
          <ul className="un-linhas un-ut-notas">{vistas.map((n) => {
            const k = chave(n), nome = nomeBonito(n.nome);
            return <li key={k}><label><input type="checkbox" checked={!!marcadas[k]} onChange={(e) => mudar(k, e.target.checked ? { nome: nome.slice(0, 120), categoria: n.categoria, quantidade: String(n.quantidade).replace(".", ","), lugar: "geral" } : null)} />
              <span><b>{nome}</b><small>{quantidade(n.quantidade)} {(n.unidade ?? "un").toLowerCase()}{n.valor != null && ` · ${reais(n.valor, true)}`} · {diaMes(n.data)}{n.fornecedor && ` · ${nomeBonito(n.fornecedor)}`}</small>{nomes.has(semAcento(nome)) && <small className="un-ut-ja">Já tem um item com este nome na lista</small>}</span></label></li>;
          })}</ul>
          {!vistas.length && <p className="un-nota">Nada com esse nome.</p>}
          <div className="un-ut-pe">{escolhidas.length ? g.erro && <p className="un-erro" role="alert">{g.erro}</p> : saiu}
            {escolhidas.length > 0 && <button type="button" className="un-bt" disabled={g.indo} onClick={() => tirar(escolhidas)}>Não é utensílio</button>}
            <button type="button" className="un-bt p" disabled={!escolhidas.length || g.indo} onClick={() => { g.setErro(""); setConferir(true); }}>{escolhidas.length ? `Incluir ${itens(escolhidas.length)}` : "Marque os itens"}</button></div>
        </>
      )}</Estado>
    </Gaveta>
  );
}
