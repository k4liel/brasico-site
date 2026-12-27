"use client";
import { useState } from "react";
import { quantidade } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { useArea, useLeitura } from "../contexto";
import { useGravar } from "../estoque/gravar";
import { Cabecalho, Estado, Etiqueta, Gaveta, Icone, Seletor, Vazio } from "../ui";
import { DasNotas, foraDasNotas, sairam } from "./utensilios/DasNotas";
import { FormUtensilio } from "./utensilios/FormUtensilio";
import { useFotos } from "./utensilios/fotos";
import { CAMERA, LUGARES, nomeDoLugar, SITUACOES, type DaNota, type Lista, type Lugar, type Utensilio } from "./utensilios/tipos";
import "./utensilios/utensilios.css";

// Inventário da casa: foto, nome, quantidade, onde fica e situação. Feito para ir andando com o celular na mão.
type Aberto = { n: number; item?: Utensilio; base?: { categoria: string; lugar: Lugar }; recado?: string };

export default function Utensilios() {
  const { casa } = useArea();
  const l = useLeitura<Lista>("unidade_utensilios_lista", { p_unidade: casa });
  const gestao = !!l.dados?.gestao, itens = l.dados?.itens ?? [];
  const notas = useLeitura<DaNota[]>("unidade_utensilios_notas", gestao ? { p_unidade: casa } : null);
  const g = useGravar();
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [trazer, setTrazer] = useState(false);
  const [feito, setFeito] = useState<{ texto: string; tirado?: Utensilio; fora?: DaNota[] } | null>(null);
  const reler = () => { l.reler(); if (gestao) notas.reler(); };
  const abrir = (item?: Utensilio) => { setFeito(null); g.setErro(""); setAberto((a) => ({ n: (a?.n ?? 0) + 1, item })); };
  const voltar = async (u: Utensilio) => {
    if (await g.gravar("unidade_utensilio_tirar", { p_unidade: casa, p_id: u.id, p_voltar: true })) { setFeito({ texto: `${u.nome} voltou para a lista.` }); reler(); }
  };
  const voltarNotas = async (ns: DaNota[]) => {
    if (await g.gravar(...foraDasNotas(casa, ns, true))) { setFeito({ texto: ns.length === 1 ? "O item voltou para as notas." : `${ns.length} itens voltaram para as notas.` }); reler(); }
  };
  const nasNotas = notas.dados?.length ?? 0;
  const botoes = <span className="un-ut-bts">
    {(nasNotas > 0 || notas.erro) && <button type="button" className="un-bt" onClick={() => { setFeito(null); setTrazer(true); }}>Trazer das notas{nasNotas > 0 && ` (${nasNotas})`}</button>}
    <button type="button" className="un-bt p" onClick={() => abrir()}>Incluir</button>
  </span>;
  return (
    <>
      <Cabecalho titulo="Utensílios e equipamentos" texto="O que a casa tem, onde fica e em que estado está.">{itens.length > 0 && botoes}</Cabecalho>
      {feito && <p className="un-aviso" role="status">{feito.texto} {(feito.tirado || feito.fora) && <button type="button" className="un-liga" disabled={g.indo} onClick={() => (feito.tirado ? voltar(feito.tirado) : voltarNotas(feito.fora!))}>Desfazer</button>}</p>}
      {g.erro && <p className="un-erro un-ut-erro" role="alert">{g.erro}</p>}
      <Estado l={l}>{(d) => d.itens.length ? <Grade itens={d.itens} abrir={abrir} /> : (
        <Vazio titulo="A lista ainda está vazia.">{nasNotas > 0 ? "Comece pelo que já veio nas notas de compra ou pelo que está na sua frente." : "Comece pelo que está na sua frente. Bastam a foto, o nome e a quantidade."}{botoes}</Vazio>
      )}</Estado>
      {aberto && <Gaveta titulo={aberto.item?.nome ?? "Novo item"} fechar={() => setAberto(null)}>
        <FormUtensilio key={aberto.n} i={aberto.item} base={aberto.base} recado={aberto.recado} itens={itens} gestao={gestao} abrir={abrir} mudou={reler}
          pronto={(f, outro) => { reler(); setAberto((a) => (a && outro ? { n: a.n + 1, base: f, recado: `${f.nome} está na lista.` } : null)); }}
          tirou={(tirado) => { setAberto(null); setFeito({ texto: `${tirado.nome} saiu da lista.`, tirado }); reler(); }} />
      </Gaveta>}
      {trazer && <DasNotas l={notas} naLista={itens} fechar={(fora) => { setTrazer(false); if (fora.length) setFeito({ texto: sairam(fora.length), fora }); }} mudou={reler}
        pronto={(n) => { setTrazer(false); setFeito({ texto: n === 1 ? "1 item entrou na lista. Falta a foto." : `${n} itens entraram na lista. Faltam as fotos.` }); reler(); }} />}
    </>
  );
}

type Filtro = [id: string, nome: string, serve: (i: Utensilio) => boolean];
function Grade({ itens, abrir }: { itens: Utensilio[]; abrir: (i: Utensilio) => void }) {
  const [busca, setBusca] = useState("");
  const [lugar, setLugar] = useState<Lugar | "todos">("todos");
  const [filtro, setFiltro] = useState("todos");
  const url = useFotos(itens.flatMap((i) => i.foto ?? []));
  const t = semAcento(busca.trim());
  const aqui = itens.filter((i) => lugar === "todos" || i.lugar === lugar); // os números dos filtros seguem o lugar escolhido
  const cats = [...new Set(itens.map((i) => i.categoria))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const todos: Filtro = ["todos", "Tudo", () => true];
  const filtros: Filtro[] = [todos, ...([
    ["ruim", "Com problema", (i) => i.situacao === "quebrado" || i.situacao === "conserto"], ["sem-foto", "Sem foto", (i) => !i.foto],
    ...cats.map((c): Filtro => [`c:${c}`, c, (i) => i.categoria === c])] as Filtro[]).filter(([, , f]) => itens.some(f))];
  const uso = filtros.find(([id]) => id === filtro) ?? todos;
  const vistos = aqui.filter((i) => uso[2](i) && (!t || semAcento(`${i.nome} ${i.descricao} ${i.categoria}`).includes(t)));
  return (
    <>
      <div className="un-ferr">
        <Seletor<Lugar | "todos"> rotulo="Onde fica" valor={lugar} mudar={setLugar} opcoes={[{ id: "todos", nome: "Todos" }, ...LUGARES]} />
        <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar item" aria-label="Procurar item" />
      </div>
      <div className="un-chips" role="group" aria-label="Filtro">{filtros.map(([id, nome, f]) => (
        <button type="button" key={id} aria-pressed={uso[0] === id} onClick={() => setFiltro(id)}>{nome} <i>{aqui.filter(f).length}</i></button>))}</div>
      {vistos.length ? <ul className="un-ut-grade">{vistos.map((i) => {
        const s = SITUACOES[i.situacao], foto = url(i.foto);
        return <li key={i.id}><button type="button" onClick={() => abrir(i)}>
          <span className="un-ut-img">{foto ? <img src={foto} alt="" loading="lazy" decoding="async" /> : <Icone d={CAMERA} />}</span>
          <span className="un-ut-txt"><b>{i.nome}</b><small>{quantidade(i.quantidade)} un · {nomeDoLugar(i.lugar)}</small><Etiqueta s={s.s}>{s.nome}</Etiqueta></span>
        </button></li>;
      })}</ul> : <Vazio titulo="Nenhum item com esse filtro." />}
    </>
  );
}
