"use client";
import { useEffect, useRef, useState } from "react";
import { hojeFortaleza, quantidade } from "@/lib/unidade/formato";
import { lerConta, NAO_ENTENDI, semAcento } from "@/lib/unidade/estoque";
import { useArea } from "../../contexto";
import { lerDinheiro } from "../../estoque/ContagemFechada";
import { useGravar } from "../../estoque/gravar";
import { Icone, Seletor } from "../../ui";
import { enviar, reduzir, soltar, useFotos, type FotoNova } from "./fotos";
import { CAMERA, categorias, LUGARES, SITUACOES, type Lugar, type Situacao, type Utensilio } from "./tipos";

const numero = (v?: number | null) => (v == null ? "" : String(v).replace(".", ","));
const MAXIMO = 100_000;

/** Incluir ou mudar um item. A foto vem primeiro: é o que se faz em pé, na frente da coisa.
    `mudou` = gravou, mas a gaveta continua aberta (a foto não foi). `pronto(…, true)` = gravou e quer incluir outro. */
export function FormUtensilio({ i, base, itens, gestao, recado, abrir, mudou, pronto, tirou }: {
  i?: Utensilio; base?: { categoria: string; lugar: Lugar }; itens: Utensilio[]; gestao: boolean; recado?: string;
  abrir: (i: Utensilio) => void; mudou: () => void; pronto: (feito: { nome: string; categoria: string; lugar: Lugar }, outro: boolean) => void; tirou: (i: Utensilio) => void;
}) {
  const { casa } = useArea();
  const g = useGravar();
  const form = useRef<HTMLFormElement>(null);
  const [f, setF] = useState({ nome: i?.nome ?? "", descricao: i?.descricao ?? "", categoria: i?.categoria ?? base?.categoria ?? "", quantidade: numero(i?.quantidade ?? 1), valor: numero(i?.valor), comprado_em: i?.comprado_em ?? "" });
  const [lugar, setLugar] = useState<Lugar>(i?.lugar ?? base?.lugar ?? "geral");
  const [situacao, setSituacao] = useState<Situacao>(i?.situacao ?? "em_uso");
  const [outra, setOutra] = useState(false);
  const [id, setId] = useState(i?.id);
  const [foto, setFoto] = useState(i?.foto ?? null); // a que já está guardada
  const [nova, setNova] = useState<FotoNova | null>(null); // a que ainda não foi enviada
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");
  const url = useFotos(foto ? [foto] : [])(foto);
  const vista = nova?.url ?? url;
  useEffect(() => { form.current?.parentElement?.scrollTo(0, 0); }, []); // incluiu e vai fazer outro: volta para a foto

  useEffect(() => () => { if (nova) soltar(nova); }, [nova]); // trocou, tirou ou fechou

  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const n = lerConta(f.quantidade)?.valor, valor = f.valor.trim() ? lerDinheiro(f.valor) : null;
  const igual = id ? undefined : itens.find((x) => semAcento(x.nome) === semAcento(f.nome.trim()));
  const indo = enviando || g.indo;
  const falta = f.nome.trim().length < 2 || f.categoria.trim().length < 2 || n === undefined || n > MAXIMO || (!!f.valor.trim() && valor === null);
  const passo = (d: number) => setF({ ...f, quantidade: numero(Math.min(MAXIMO, Math.max(0, (n ?? 0) + d))) });

  const escolher = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const a = e.target.files?.[0];
    e.target.value = ""; // a mesma foto pode ser escolhida de novo
    if (!a) return;
    setAviso("");
    try { setNova(await reduzir(a)); } catch (x) { setAviso((x as Error).message); }
  };
  // Primeiro a foto, depois o item. Se a foto falhar, o item grava assim mesmo e ela espera aqui para tentar de novo.
  const salvar = async (outro = false) => {
    if (falta || indo) return;
    setAviso("");
    let caminho = foto, ficou = false;
    if (nova) {
      setEnviando(true);
      const c = await enviar(casa, nova).catch(() => null);
      setEnviando(false);
      if (c) { caminho = c; setFoto(c); setNova(null); } else ficou = true;
    }
    const r = await g.gravar<number>("unidade_utensilio_salvar", { p_unidade: casa, p_item: {
      id, nome: f.nome, descricao: f.descricao, categoria: f.categoria, lugar, situacao, quantidade: n,
      ...(caminho !== (i?.foto ?? null) && { foto: caminho }), ...(gestao && { valor, comprado_em: f.comprado_em || null }),
    } });
    if (!r) return;
    if (!ficou) return pronto({ nome: f.nome.trim(), categoria: f.categoria.trim(), lugar }, outro);
    setId(r.ok);
    mudou();
    setAviso("O item está gravado, mas a foto não foi. Ela continua aqui: toque em Gravar para enviar de novo.");
  };

  return (
    <form ref={form} className="un-form" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
      {recado && <p className="un-aviso" role="status">{recado}</p>}
      <div className="un-ut-foto">
        <div className="un-ut-quadro">{vista ? <img src={vista} alt={`Foto de ${f.nome || "item"}`} /> : <span><Icone d={CAMERA} />{foto ? "Abrindo a foto…" : "Sem foto"}</span>}</div>
        <div className="un-botoes">
          <label className="un-bt un-ut-camera"><input type="file" accept="image/*" capture="environment" onChange={escolher} disabled={indo} /><Icone d={CAMERA} />Tirar foto</label>
          <label className="un-bt"><input type="file" accept="image/*" onChange={escolher} disabled={indo} />{vista ? "Trocar foto" : "Escolher foto"}</label>
          {(nova || foto) && <button type="button" className="un-liga" disabled={indo} onClick={() => { if (nova) setNova(null); else setFoto(null); }}>{nova && foto ? "Voltar à anterior" : "Ficar sem foto"}</button>}
        </div>
      </div>
      <label>Nome<input value={f.nome} onChange={por("nome")} maxLength={120} placeholder="Forno, frigideira, taça de vinho…" autoComplete="off" /></label>
      {igual && <div className="un-escolhido"><span><b>{igual.nome}</b><small>Já está na lista. Quantidade {quantidade(igual.quantidade)}</small></span><button type="button" className="un-liga" onClick={() => abrir(igual)}>Abrir</button></div>}
      <fieldset><legend>Categoria</legend><div className="un-chips un-quebra">
        {categorias(base ? [...itens, base] : itens).map((c) => <button type="button" key={c} aria-pressed={!outra && f.categoria === c} onClick={() => { setOutra(false); setF({ ...f, categoria: c }); }}>{c}</button>)}
        <button type="button" aria-pressed={outra} onClick={() => { setOutra(true); setF({ ...f, categoria: "" }); }}>Outra</button>
      </div></fieldset>
      {outra && <label>Qual categoria?<input value={f.categoria} onChange={por("categoria")} maxLength={60} autoFocus autoComplete="off" /></label>}
      <div className="un-campo">Quantidade
        <div className="un-ut-qtd"><button type="button" className="un-bt" onClick={() => passo(-1)} disabled={!n} aria-label="Menos um">−</button>
          <input value={f.quantidade} onChange={por("quantidade")} inputMode="decimal" aria-label="Quantidade" autoComplete="off" />
          <button type="button" className="un-bt" onClick={() => passo(1)} aria-label="Mais um">+</button></div>
        {f.quantidade.trim() && n === undefined && <small>{NAO_ENTENDI}</small>}
      </div>
      <div className="un-campo">Onde fica<Seletor<Lugar> rotulo="Onde fica" valor={lugar} mudar={setLugar} opcoes={LUGARES} /></div>
      <fieldset><legend>Situação</legend><div className="un-chips un-quebra">{(Object.keys(SITUACOES) as Situacao[]).map((s) => <button type="button" key={s} aria-pressed={situacao === s} onClick={() => setSituacao(s)}>{SITUACOES[s].nome}</button>)}</div></fieldset>
      <label>Descrição (se quiser)<textarea value={f.descricao} onChange={por("descricao")} maxLength={600} placeholder="Marca, modelo, número de série, defeito…" /></label>
      {gestao && <div className="un-dois">
        <label>Valor pago, no total (R$)<input value={f.valor} onChange={por("valor")} inputMode="decimal" autoComplete="off" />{f.valor.trim() && valor === null && <small>{NAO_ENTENDI}</small>}</label>
        <label>Comprado em<input type="date" value={f.comprado_em} max={hojeFortaleza()} onChange={por("comprado_em")} /></label>
      </div>}
      {i && <button type="button" className="un-bt" disabled={indo} onClick={async () => { if (await g.gravar("unidade_utensilio_tirar", { p_unidade: casa, p_id: i.id })) tirou(i); }}>Tirar da lista</button>}
      <div className="un-ut-pe">
        {(aviso || g.erro) && <p className="un-erro" role="alert">{aviso || g.erro}</p>}
        {!id && <button type="button" className="un-bt" disabled={indo || falta} onClick={() => salvar(true)}>Incluir e fazer outro</button>}
        <button className="un-bt p" disabled={indo || falta}>{enviando ? "Enviando a foto…" : g.indo ? "Gravando…" : id ? "Gravar" : "Incluir"}</button>
      </div>
    </form>
  );
}
