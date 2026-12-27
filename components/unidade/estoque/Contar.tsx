"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { diaMes, quantidade } from "@/lib/unidade/formato";
import { AREAS, escrever, lerConta, plural, porGrupo, semAcento, type ContagemAberta, type LinhaContagem } from "@/lib/unidade/estoque";
import { esquecer } from "../contexto";
import { Bloco, Etiqueta, Gaveta, IC, Icone, Seletor, Vazio } from "../ui";
import { Motivo } from "./ContagemFechada";
import { FormItem } from "./FormItem";
import { esvaziar, lerFila, ouvirFila, parado, porNaFila, subirFila, type Contado, type Fila, type NaFila } from "./fila";
import { useGravar } from "./gravar";
import { nomeContagem } from "./Contagem";

// Contar: um campo grande por item, gravado ao sair dele. Sem internet (câmara, estoque), o que foi digitado fica neste
// aparelho e sobe sozinho quando a rede volta. Item em branco não é zero: "Não tem" é que é.
const VAZIO: Contado = { quantidade: null, conta: null, visto: null };
type Filtro = "falta" | "feitos" | "todos";
type Banco = Record<string, Contado>;
const doBanco = (ls: LinhaContagem[]): Banco => Object.fromEntries(ls.map((l) => [l.item, { quantidade: l.quantidade, conta: l.conta, visto: l.visto }]));
const numero = (q: number | null) => (q === null ? "em branco" : quantidade(q));

export default function Contar({ c, gestao, voltar, reler }: { c: ContagemAberta; gestao: boolean; voltar: () => void; reler: () => void }) {
  // Duas fontes, e a tela sai delas: o que o banco confirmou e o que está guardado neste aparelho (que vale por cima, menos o que ficou parado)
  const [banco, setBanco] = useState<Banco>(() => doBanco(c.linhas));
  const bancoAgora = useRef(banco);
  const [fila, setFila] = useState<Fila>(() => lerFila(c.id));
  const meus = useRef<Record<string, string | null>>({}); // o `visto` da última gravação feita daqui
  const [parou, setParou] = useState<"" | "rede" | "login" | "acesso">("");
  const [filtro, setFiltro] = useState<Filtro>("falta");
  const [vez, setVez] = useState(0);
  const [busca, setBusca] = useState("");
  const [fim, setFim] = useState(false);
  const [novo, setNovo] = useState(false);
  const [cancelar, setCancelar] = useState(false);
  const porBanco = useCallback((b: Banco) => { bancoAgora.current = b; setBanco(b); }, []);

  // Leitura nova (outra pessoa contando junto). O que o banco confirmou depois de ela ter saído ganha, pelo `visto` mais novo
  useEffect(() => {
    const b = doBanco(c.linhas);
    for (const k of Object.keys(b)) if ((bancoAgora.current[k]?.visto ?? "") > (b[k].visto ?? "")) b[k] = bancoAgora.current[k];
    porBanco(b);
    setFila(porNaFila(c.id, (f) => { for (const [k, x] of Object.entries(f)) if (x.outro && b[k] && b[k].quantidade === x.quantidade) delete f[k]; }));
  }, [c, porBanco]);

  useEffect(() => {
    const parar = ouvirFila(c.id, (item, v, meu) => {
      if (meu) meus.current[item] = v.visto;
      porBanco({ ...bancoAgora.current, [item]: v });
      setFila(lerFila(c.id));
    });
    // a mesma pessoa com outra aba aberta: o que ela resolveu lá vale aqui
    const quantos = (t: string | null) => { try { return Object.keys(JSON.parse(t ?? "{}")).length; } catch { return 0; } };
    const outraAba = (e: StorageEvent) => { if (!e.key?.endsWith(c.id)) return; setFila(lerFila(c.id)); if (quantos(e.newValue) < quantos(e.oldValue)) { esquecer("cmv_"); reler(); } };
    addEventListener("storage", outraAba);
    return () => { parar(); removeEventListener("storage", outraAba); };
  }, [c.id, porBanco, reler]);
  const subir = useCallback(async () => {
    const f = await subirFila(c.id);
    setFila(lerFila(c.id));
    setParou(f === "rede" || f === "login" || f === "acesso" ? f : "");
    if (f === "fechada") { esquecer("cmv_"); reler(); } // alguém concluiu: a tela vira o retrato, com o que não entrou
  }, [c.id, reler]);
  useEffect(() => {
    subir();
    const t = setInterval(() => { if (Object.values(lerFila(c.id)).some((x) => !parado(x))) subir(); }, 8000);
    const r = setInterval(() => { if (document.visibilityState === "visible") reler(); }, 45_000);
    addEventListener("online", subir);
    return () => { clearInterval(t); clearInterval(r); removeEventListener("online", subir); };
  }, [c.id, subir, reler]);

  // `visto` = o que estava na tela quando a pessoa começou a digitar: se outra pessoa mudou nesse meio-tempo, o banco avisa
  const contar = useCallback((item: string, q: number | null, conta: string | null, visto?: string | null) => {
    const f = lerFila(c.id)[item], b = bancoAgora.current[item] ?? VAZIO, a = f && !parado(f) ? f : b;
    if (a.quantidade === q && a.conta === conta && (a === f || !f?.enviado?.length)) { // já é isso: só tira o aviso, se havia
      if (parado(f)) setFila(porNaFila(c.id, (x) => { delete x[item]; }));
      return;
    }
    const x: NaFila = { quantidade: q, conta, visto: visto === undefined || meus.current[item] === b.visto ? b.visto : visto, enviado: f?.enviado };
    setFila(porNaFila(c.id, (o) => { o[item] = x; })); // primeiro no aparelho, depois no banco
    subir();
  }, [c.id, subir]);
  const naoEntendi = useCallback((item: string, texto: string) => {
    setFila(porNaFila(c.id, (f) => { const x = f[item]; f[item] = { ...(x && !parado(x) ? x : bancoAgora.current[item] ?? VAZIO), enviado: x?.enviado, texto }; }));
  }, [c.id]);
  const largar = useCallback((item: string) => setFila(porNaFila(c.id, (f) => { delete f[item]; })), [c.id]);

  const valor = (i: string): Contado => (fila[i] && !parado(fila[i]) ? fila[i] : banco[i] ?? VAZIO);
  const feito = (i: string) => valor(i).quantidade !== null && fila[i]?.texto === undefined;
  const feitos = c.linhas.filter((l) => feito(l.item)).length, total = c.linhas.length;
  // A lista do filtro é tirada na hora em que se escolhe: o item contado não some debaixo do dedo. Item novo entra; nenhum sai.
  const escolha = `${filtro}${vez}`;
  const lista = useRef<{ escolha: string; ids: Set<string>; vistos: Set<string> }>({ escolha: "", ids: new Set(), vistos: new Set() });
  if (lista.current.escolha !== escolha) lista.current = { escolha, ids: new Set(), vistos: new Set() };
  for (const { item } of c.linhas) if (!lista.current.vistos.has(item)) {
    lista.current.vistos.add(item);
    if (filtro === "todos" || (filtro === "feitos" ? feito(item) : !feito(item) || parado(fila[item]))) lista.current.ids.add(item);
  }
  const t = semAcento(busca.trim());
  const vistas = c.linhas.filter((l) => (t ? semAcento(l.nome).includes(t) : lista.current.ids.has(l.item)));
  const espera = Object.values(fila).filter((x) => !parado(x)).length;

  return (
    <div className="un-contar">
      <div className="un-ct-topo">
        <div className="un-ct-linha"><button type="button" className="un-bt q" onClick={voltar} aria-label="Voltar"><Icone d={IC.esq} /></button>
          <div><h2>{AREAS[c.area]}</h2><p className="un-nota">{nomeContagem(c)} · depois do fechamento de {diaMes(c.fecha_em)}</p></div>
          <button type="button" className="un-bt p" onClick={() => { reler(); setFim(true); }}>Concluir</button></div>
        <div className="un-trilha" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={feitos} aria-label="Itens contados"><i style={{ width: `${(feitos / Math.max(total, 1)) * 100}%` }} /></div>
        <p className="un-nota" role="status">{feitos} de {total} contados{parou === "rede" && espera > 0 && ` · ${espera} esperando a internet para gravar`}</p>
        {parou === "acesso" && <p className="un-aviso" role="alert">Seu acesso não deixa gravar nesta contagem. O que você contou está guardado neste aparelho. Fale com quem cuida da casa.</p>}
        {parou === "login" && <p className="un-aviso" role="alert">Seu login venceu. {espera === 1 ? "O número que falta" : `Os ${espera} números que faltam`} gravar {espera === 1 ? "está guardado" : "estão guardados"} neste aparelho. <button type="button" className="un-liga" onClick={() => location.reload()}>Entrar de novo</button></p>}
      </div>
      <div className="un-ferr">
        <Seletor<Filtro> rotulo="Mostrar" valor={filtro} mudar={(f) => { setFiltro(f); setVez((n) => n + 1); setBusca(""); }} opcoes={[{ id: "falta", nome: "Falta contar" }, { id: "feitos", nome: "Contados" }, { id: "todos", nome: "Todos" }]} />
        <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar item" aria-label="Procurar item" />
      </div>
      {vistas.length ? porGrupo(vistas).map(([g, ls]) => (
        <Bloco key={g} titulo={g} classe="un-ct-g"><ul className="un-linhas">{ls.map((l) => <Linha key={l.item} l={l} v={valor(l.item)} na={fila[l.item]} contar={contar} naoEntendi={naoEntendi} largar={largar} />)}</ul></Bloco>
      )) : <Vazio titulo={t ? "Nenhum item com esse nome." : filtro === "falta" ? "Tudo contado." : "Nada por aqui ainda."}>{!t && filtro === "falta" && "Confira e toque em Concluir."}</Vazio>}
      <div className="un-botoes"><button type="button" className="un-bt" onClick={() => setNovo(true)}>Falta um item na lista</button>{gestao && <button type="button" className="un-bt" onClick={() => setCancelar(true)}>Cancelar esta contagem</button>}</div>
      {novo && <Gaveta titulo="Novo item" sub={AREAS[c.area]} fechar={() => setNovo(false)}><FormItem area={c.area} grupos={[...new Set(c.linhas.map((l) => l.grupo))]} gestao={gestao} simples pronto={() => { setNovo(false); setFiltro("falta"); reler(); }} /></Gaveta>}
      {cancelar && <Motivo c={c} oque="cancelar" fechar={() => setCancelar(false)} pronto={() => { esvaziar(c.id); voltar(); }} />}
      {fim && <Concluir c={c} faltam={c.linhas.filter((l) => !feito(l.item))} ruins={c.linhas.filter((l) => fila[l.item]?.texto !== undefined).length} outros={c.linhas.filter((l) => fila[l.item]?.outro || fila[l.item]?.motivo !== undefined)} espera={espera} fechar={() => setFim(false)} voltarAContar={() => { setFim(false); setBusca(""); setFiltro("falta"); setVez((n) => n + 1); scrollTo(0, 0); }} pronto={voltar} />}
    </div>
  );
}

function Linha({ l, v, na, contar, naoEntendi, largar }: { l: LinhaContagem; v: Contado; na?: NaFila; contar: (i: string, q: number | null, conta: string | null, visto?: string | null) => void; naoEntendi: (i: string, texto: string) => void; largar: (i: string) => void }) {
  const certo = na?.texto ?? escrever(v.quantidade, v.conta);
  const [t, setT] = useState(certo);
  const ruim = na?.texto !== undefined && t === na.texto;
  const campo = useRef<HTMLInputElement>(null);
  const linha = useRef<HTMLLIElement>(null);
  const mexeu = useRef<{ visto: string | null } | null>(null); // só grava o que a pessoa digitou: passar pelo campo não muda nada
  useEffect(() => { if (!mexeu.current) setT(certo); }, [certo]);
  const digitou = (texto: string) => { mexeu.current ??= { visto: v.visto }; setT(texto); };
  const gravar = () => {
    const m = mexeu.current;
    if (!m) return;
    mexeu.current = null;
    const x = t.trim() ? lerConta(t) : null;
    if (t.trim() && !x) return naoEntendi(l.item, t);
    if (x) setT(x.conta);
    contar(l.item, x?.valor ?? null, x?.conta.includes("+") ? x.conta : null, m.visto);
  };
  // Fechar, recarregar, voltar ou bloquear o celular com o número ainda no campo: grava antes de sair
  const gravarAgora = useRef(gravar);
  gravarAgora.current = gravar;
  useEffect(() => {
    const g = () => { if (document.activeElement === campo.current) gravarAgora.current(); };
    const some = () => { if (document.visibilityState === "hidden") g(); };
    addEventListener("pagehide", g); document.addEventListener("visibilitychange", some);
    return () => { removeEventListener("pagehide", g); document.removeEventListener("visibilitychange", some); gravarAgora.current(); };
  }, []);
  const teclas = (e: KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const todos = [...document.querySelectorAll<HTMLInputElement>(".un-ct-q input")];
    const prox = todos[todos.indexOf(campo.current!) + 1];
    if (prox) { prox.focus(); prox.select(); } else campo.current?.blur();
  };
  const x = lerConta(t);
  const feito = v.quantidade !== null && na?.texto === undefined;
  return (
    <li ref={linha} className="un-ct-i" data-feito={feito || undefined} onBlur={(e) => { if (!linha.current?.contains(e.relatedTarget as Node)) gravar(); }}>
      <span><b>{l.nome}</b><small>{l.lugar ? `${l.lugar} · ` : ""}{plural(l.unidade, 2)}{t.includes("+") && x ? ` · dá ${quantidade(x.valor)}` : ""}{na && !parado(na) ? " · gravando…" : ""}</small></span>
      <span className="un-ct-q">
        <button type="button" className="un-ct-nao" aria-pressed={v.quantidade === 0} onClick={() => { mexeu.current = null; setT("0"); contar(l.item, 0, null, v.visto); }}>Não tem</button>
        <button type="button" className="un-ct-mais" aria-label={`Somar outro lugar em ${l.nome}`} title="Somar outro lugar" disabled={!x} onPointerDown={(e) => e.preventDefault()} onClick={() => { if (!t.trim().endsWith("+")) digitou(t.trim() + "+"); campo.current?.focus(); }}>+</button>
        <input ref={campo} value={t} onChange={(e) => digitou(e.target.value.replace(/[^\d.,+ ]/g, ""))} onKeyDown={teclas} onFocus={(e) => { if (!t.endsWith("+")) e.target.select(); }} inputMode="decimal" enterKeyHint="next" autoComplete="off" maxLength={40} aria-label={`Quantidade de ${l.nome}, em ${plural(l.unidade, 2)}`} aria-invalid={ruim || undefined} />
      </span>
      {ruim && <p className="un-ct-av" role="alert">Não entendi esse número. Use vírgula para quebrado (1,5) e + para somar lugares (12+5).</p>}
      {na?.outro && <p className="un-ct-av" role="alert">{v.quantidade === null ? "Outra pessoa deixou em branco" : `Outra pessoa contou ${quantidade(v.quantidade)}`}. Você contou {numero(na.quantidade)}.
        <span><button type="button" className="un-liga" onClick={() => contar(l.item, na.quantidade, na.conta)}>Usar o meu</button><button type="button" className="un-liga" onClick={() => largar(l.item)}>Deixar o outro</button></span></p>}
      {na?.motivo !== undefined && <p className="un-ct-av" role="alert">O seu número ({numero(na.quantidade)}) não foi gravado. {na.motivo} <span><button type="button" className="un-liga" onClick={() => largar(l.item)}>Entendi</button></span></p>}
    </li>
  );
}

function Concluir({ c, faltam, ruins, outros, espera, fechar, voltarAContar, pronto }: { c: ContagemAberta; faltam: LinhaContagem[]; ruins: number; outros: LinhaContagem[]; espera: number; fechar: () => void; voltarAContar: () => void; pronto: () => void }) {
  const g = useGravar();
  const n = faltam.length;
  const ir = async () => { if (await g.gravar("cmv_contagem_concluir", { p_contagem: c.id, p_faltando: n > 0 })) { esvaziar(c.id); pronto(); } };
  return (
    <Gaveta titulo="Concluir a contagem" sub={`${AREAS[c.area]} · ${nomeContagem(c)}`} fechar={fechar}>
      {espera > 0 ? <p className="un-aviso">Há {espera} {espera === 1 ? "número" : "números"} esperando a internet. Chegue perto da rede e espere gravar antes de concluir.</p>
        : n > 0 ? <>
          <p><b>{n === 1 ? "Falta contar 1 item." : `Faltam contar ${n} itens.`}</b> Em branco não é zero: se acabou, toque em &quot;Não tem&quot;. O que ficar em branco não entra no valor do estoque{c.tipo === "mensal" && ", e o CMV sai maior do que é"}.</p>
          {ruins > 0 && <p className="un-aviso">{ruins === 1 ? "Um deles tem" : `${ruins} deles têm`} um número que não deu para entender. Volte e corrija.</p>}
          <ul className="un-linhas un-baixas un-pe">{faltam.slice(0, 12).map((l) => <li key={l.item}>{l.nome}</li>)}</ul>
          {n > 12 && <p className="un-nota">E mais {n - 12}.</p>}
        </> : <p>Todos os itens foram contados. Depois de concluir, os preços ficam guardados e a contagem não muda mais. <Etiqueta s="ok">Pronta</Etiqueta></p>}
      {outros.length > 0 && <p className="un-aviso">{outros.length === 1 ? "Em 1 item, vale um número diferente do que você contou" : `Em ${outros.length} itens, vale um número diferente do que você contou`}: {outros.map((l) => l.nome).join(", ")}.</p>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes">
        {n > 0 && <button type="button" className="un-bt p" onClick={voltarAContar}>Voltar e contar</button>}
        <button type="button" className={`un-bt${n > 0 ? "" : " p"}`} disabled={g.indo || espera > 0 || ruins > 0} onClick={ir}>{g.indo ? "Concluindo…" : n > 0 ? "Concluir com itens em branco" : "Concluir"}</button>
      </div>
    </Gaveta>
  );
}
