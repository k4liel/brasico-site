"use client";
import { useState } from "react";
import { useGravarParte } from "../../area";
import { IC, Icone } from "../../ui";
import { REPETE, type ItemModelo, type Modelo, type Periodicidade } from "./dados";

type ItemForm = ItemModelo & { k: number };
let proximo = 0;
const comChave = (i: ItemModelo): ItemForm => ({ ...i, k: proximo++ });
const emBranco = (): ItemForm => comChave({ id: null, texto: "", orientacao: null, obrigatorio: true, exige_evidencia: false });

/** Criar ou mudar um modelo. A ordem da lista é a ordem em que se confere. */
export function FormModelo({ m, pronto }: { m?: Modelo; pronto: () => void }) {
  const g = useGravarParte();
  const [f, setF] = useState({ nome: m?.nome ?? "", periodicidade: m?.periodicidade ?? ("diaria" as Periodicidade), responsavel: m?.responsavel ?? "", conferente: m?.conferente ?? "", setor: m?.setor ?? "", modelo_doc: m?.modelo_doc ?? "", finalidade: m?.finalidade ?? "", ativo: m?.ativo ?? true });
  const [itens, setItens] = useState<ItemForm[]>(() => (m ? m.itens.map(comChave) : []));
  const [aberto, setAberto] = useState<number | null>(null);
  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const mudar = (k: number, x: Partial<ItemModelo>) => setItens((is) => is.map((i) => (i.k === k ? { ...i, ...x } : i)));
  const mover = (n: number, d: 1 | -1) => setItens((is) => { const r = [...is]; [r[n], r[n + d]] = [r[n + d], r[n]]; return r; });
  const incluir = () => { const i = emBranco(); setItens([...itens, i]); setAberto(i.k); };
  const escritos = itens.filter((i) => i.texto.trim()); // item sem texto não vai: sai do modelo
  const falta = !f.nome.trim() || !escritos.length;
  const salvar = async () => {
    const lista = escritos.map(({ id, texto, orientacao, obrigatorio, exige_evidencia }) => ({ id, texto, orientacao: orientacao?.trim() || null, obrigatorio, exige_evidencia }));
    if (await g.gravar("api_checklist_modelo_salvar", { id: m?.id ?? null, ...f, setor: f.setor.trim() || null, modelo_doc: f.modelo_doc.trim() || null, finalidade: f.finalidade.trim() || null, itens: lista })) pronto();
  };
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (!falta && !g.indo) salvar(); }}>
      <label>Nome<input value={f.nome} onChange={por("nome")} maxLength={120} placeholder="Abertura, fechamento…" autoComplete="off" /></label>
      <div className="un-dois">
        <label>Quando se faz<select value={f.periodicidade} onChange={por("periodicidade")}>{Object.entries(REPETE).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label>Quem faz<input value={f.responsavel} onChange={por("responsavel")} maxLength={120} placeholder="A definir" autoComplete="off" /></label>
      </div>
      <fieldset><legend>O que conferir</legend>
        <ol className="un-linhas">{itens.map((i, n) => (aberto !== i.k
          ? <li key={i.k} className="un-ct-l"><button type="button" onClick={() => setAberto(i.k)}><span><b>{i.texto || "Item em branco"}</b>{(!i.obrigatorio || i.exige_evidencia) && <small>{[!i.obrigatorio && "opcional", i.exige_evidencia && "pede documento"].filter(Boolean).join(" · ")}</small>}</span><Icone d={IC.dir} /></button></li>
          : <li key={i.k} className="un-ck-item"><div className="un-form">
            <label>Item {n + 1}<input value={i.texto} onChange={(e) => mudar(i.k, { texto: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (i.texto.trim()) { if (n === itens.length - 1) incluir(); else setAberto(null); } } }} autoFocus maxLength={300} enterKeyHint="next" autoComplete="off" /></label>
            <label>Como fazer (se quiser)<input value={i.orientacao ?? ""} onChange={(e) => mudar(i.k, { orientacao: e.target.value })} maxLength={500} autoComplete="off" /></label>
            <div className="un-dois"><label className="un-opc"><input type="checkbox" checked={i.obrigatorio} onChange={(e) => mudar(i.k, { obrigatorio: e.target.checked })} /><b>Obrigatório</b></label>
              <label className="un-opc"><input type="checkbox" checked={i.exige_evidencia} onChange={(e) => mudar(i.k, { exige_evidencia: e.target.checked })} /><b>Pede documento</b></label></div>
            <div className="un-botoes"><button type="button" className="un-bt" disabled={n === 0} onClick={() => mover(n, -1)}>Subir</button><button type="button" className="un-bt" disabled={n === itens.length - 1} onClick={() => mover(n, 1)}>Descer</button><button type="button" className="un-bt" onClick={() => setItens(itens.filter((x) => x.k !== i.k))}>Tirar</button></div>
          </div></li>))}</ol>
        <button type="button" className="un-bt un-ck-mais" onClick={incluir}>Incluir item</button>
      </fieldset>
      <details className="un-det"><summary>Mais detalhes</summary><div className="un-form">
        <label>Quem confere<input value={f.conferente} onChange={por("conferente")} maxLength={120} placeholder="A definir" autoComplete="off" /></label>
        <div className="un-dois"><label>Setor<input value={f.setor} onChange={por("setor")} maxLength={60} autoComplete="off" /></label><label>Modelo de documento<input value={f.modelo_doc} onChange={por("modelo_doc")} maxLength={60} autoComplete="off" /></label></div>
        <label>Para que serve<textarea value={f.finalidade} onChange={por("finalidade")} maxLength={500} /></label>
        {m && <label className="un-opc"><input type="checkbox" checked={f.ativo} onChange={(e) => setF({ ...f, ativo: e.target.checked })} /><span><b>Em uso</b><small>Sem a marca, deixa de aparecer nos próximos períodos.</small></span></label>}
      </div></details>
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      {m && <small>A mudança vale para os próximos. Os checklists já criados ficam como estão.</small>}
      <button className="un-bt p un-largo" disabled={g.indo || falta}>{g.indo ? "Gravando…" : "Gravar"}</button>
    </form>
  );
}
