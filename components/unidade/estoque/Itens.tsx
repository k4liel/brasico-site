"use client";
import { useMemo, useState } from "react";
import { diaMes, inteiro, nomeBonito, quantidade, reais } from "@/lib/unidade/formato";
import { AREAS, lerFator, NAO_ENTENDI, plural, porGrupo, semAcento, type AreaCmv, type Estoque, type ItemEstoque, type Ligacao } from "@/lib/unidade/estoque";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Gaveta, IC, Icone, Seletor, Vazio } from "../ui";
import { FormItem } from "./FormItem";
import { useGravar } from "./gravar";

// Estoque: o que sobrou na última contagem e a lista do que se conta. A ligação com as notas é aprendida uma vez só.
const PRECO = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function Itens() {
  const { casa } = useArea();
  const l = useLeitura<Estoque>("cmv_estoque", useMemo(() => ({ p_unidade: casa }), [casa]));
  const [visao, setVisao] = useState<"itens" | "notas">("itens");
  return (
    <>
      <Cabecalho titulo="Estoque" texto={visao === "itens" ? "O que sobrou na última contagem e a lista do que se conta." : "O que cada produto das notas é na sua lista. Vale também para as próximas notas do mesmo fornecedor."}>
        {l.dados?.gestao && <Seletor rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={[{ id: "itens", nome: "Itens" }, { id: "notas", nome: l.dados.a_ligar ? `Notas (${l.dados.a_ligar} novos)` : "Notas" }]} />}
      </Cabecalho>
      <Estado l={l}>{(d) => (visao === "itens" ? <Lista d={d} reler={l.reler} /> : <Notas d={d} reler={l.reler} />)}</Estado>
    </>
  );
}

function Lista({ d, reler }: { d: Estoque; reler: () => void }) {
  const [area, setArea] = useState<AreaCmv>(d.areas[0]);
  const [busca, setBusca] = useState("");
  const [so, setSo] = useState(false);
  const [aberto, setAberto] = useState<ItemEstoque | "novo" | null>(null);
  const [fora, setFora] = useState(false);
  const todosDaArea = d.itens.filter((i) => i.area === area), daArea = todosDaArea.filter((i) => i.ativo !== fora), tirados = todosDaArea.filter((i) => !i.ativo).length;
  const duvidas = todosDaArea.filter((i) => i.duvida && i.ativo).length;
  const t = semAcento(busca.trim());
  const vistos = daArea.filter((i) => (!t || semAcento(i.nome).includes(t)) && (!so || (i.duvida && i.ativo)));
  const ultima = d.contagens.find((c) => c.area === area && c.situacao === "fechada");
  return (
    <>
      <div className="un-ferr">
        {d.areas.length > 1 && <Seletor<AreaCmv> rotulo="Área" valor={area} mudar={(a) => { setArea(a); setSo(false); }} opcoes={d.areas.map((id) => ({ id, nome: AREAS[id] }))} />}
        <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar item" aria-label="Procurar item" />
        {d.gestao && <button type="button" className="un-bt p" onClick={() => setAberto("novo")}>Novo item</button>}
      </div>
      <div className="un-chips" role="group" aria-label="Filtro">
        <button type="button" aria-pressed={!so && !fora} onClick={() => { setSo(false); setFora(false); }}>Todos <i>{inteiro(todosDaArea.length - tirados)}</i></button>
        {duvidas > 0 && d.gestao && <button type="button" aria-pressed={so} onClick={() => { setSo(true); setFora(false); }}>Para conferir <i>{duvidas}</i></button>}
        {tirados > 0 && d.gestao && <button type="button" aria-pressed={fora} onClick={() => { setSo(false); setFora(true); }}>Fora da lista <i>{tirados}</i></button>}
      </div>
      <p className="un-nota un-antes">{ultima ? `Quantidades da contagem de ${diaMes(ultima.fecha_em)}.` : "Ainda não houve contagem: as quantidades aparecem depois da primeira."}</p>
      {vistos.length ? <div className="un-colunas">{porGrupo(vistos).map(([g, is]) => (
        <Bloco key={g} titulo={g}><ul className="un-linhas">{is.map((i) => {
          const c = <><span><b>{i.nome}</b><small>{!i.ativo ? "fora da lista" : i.preco != null ? `${PRECO(i.preco)} cada ${i.unidade}` : d.gestao ? "sem preço ainda" : plural(i.unidade, 2)}{i.lugar && ` · ${i.lugar}`}</small></span>
            <span className="un-nota-v">{i.duvida && i.ativo && d.gestao && i.origem !== "cardapio" && <Etiqueta s="atencao">Conferir</Etiqueta>}{i.ultima && <b>{i.ultima.quantidade === null ? "em branco" : `${quantidade(i.ultima.quantidade)} ${plural(i.ultima.unidade ?? i.unidade, i.ultima.quantidade)}`}</b>}</span></>;
          return <li key={i.id} className="un-ct-l">{d.gestao ? <button type="button" onClick={() => setAberto(i)}>{c}</button> : <div>{c}</div>}</li>;
        })}</ul></Bloco>))}</div> : <Vazio titulo="Nenhum item com esse filtro." />}
      {aberto && <Gaveta titulo={aberto === "novo" ? "Novo item" : aberto.nome} sub={aberto === "novo" ? AREAS[area] : aberto.preco_info ? `Última compra: ${nomeBonito(aberto.preco_info.fornecedor)}, ${diaMes(aberto.preco_info.dia)}` : "Nenhuma nota ligada"} fechar={() => setAberto(null)}>
        <FormItem i={aberto === "novo" ? undefined : aberto} area={area} grupos={[...new Set(d.itens.map((i) => i.grupo))]} gestao={d.gestao} pronto={() => { setAberto(null); reler(); }} /></Gaveta>}
    </>
  );
}

const DESTINO: Record<string, string> = { cozinha: "Cozinha, sem contar", bar: "Bar, sem contar", fora: "Fora do CMV" };
function Notas({ d, reler }: { d: Estoque; reler: () => void }) {
  const { casa } = useArea();
  const l = useLeitura<Ligacao[]>("cmv_ligacoes_ver", useMemo(() => ({ p_unidade: casa }), [casa]));
  const [quais, setQuais] = useState<"novos" | "custo" | "fora">(d.a_ligar ? "novos" : "custo");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<Ligacao | null>(null);
  const nomes = useMemo(() => new Map(d.itens.map((i) => [i.id, i])), [d.itens]);
  return (
    <Estado l={l}>{(todas) => {
      const onde = (x: Ligacao) => (!x.destino && x.area ? "novos" : x.area ? "custo" : "fora");
      const t = semAcento(busca.trim());
      const vistas = todas.filter((x) => (t ? semAcento(`${x.descricao} ${x.fornecedor}`).includes(t) : onde(x) === quais));
      return (
        <>
          <div className="un-chips" role="group" aria-label="Filtro">{([["novos", "Novos nas notas"], ["custo", "Entram no CMV"], ["fora", "Fora do CMV"]] as const).map(([id, n]) => <button type="button" key={id} aria-pressed={!t && quais === id} onClick={() => { setQuais(id); setBusca(""); }}>{n} <i>{todas.filter((x) => onde(x) === id).length}</i></button>)}</div>
          <p className="un-nota un-antes">{quais === "novos" ? "Comida e bebida novas já entram no custo pelo valor da nota. Ligar serve para o preço chegar à contagem." : quais === "fora" ? "Utensílio, limpeza, embalagem e equipamento não são comida nem bebida. Se algo aqui for, toque e corrija." : "Toque para mudar o que um produto é ou quanto vem em cada embalagem."}</p>
          <Bloco>
            <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar produto ou fornecedor" aria-label="Procurar produto ou fornecedor" />
            {vistas.length ? <ul className="un-linhas">{vistas.map((x) => {
              const i = x.item ? nomes.get(x.item) : null;
              return <li key={`${x.raiz}|${x.norm}|${x.un}`} className="un-ct-l"><button type="button" onClick={() => setAberta(x)}>
                <span><b>{nomeBonito(x.descricao)}</b><small>{nomeBonito(x.fornecedor)} · {quantidade(x.quantidade)} {x.un.toLowerCase()} · {x.brinde ? "brinde" : reais(x.valor, true)}</small></span>
                <span className="un-lig">{i ? <>{i.nome}{x.fator !== 1 && <small>1 {x.un.toLowerCase()} = {quantidade(x.fator!)} {plural(i.unidade, x.fator!)}</small>}</> : x.destino ? DESTINO[x.destino] : x.area ? <Etiqueta s="atencao">Novo · {AREAS[x.area]}</Etiqueta> : "Fora do CMV"}</span>
              </button></li>;
            })}</ul> : <p className="un-nota">{quais === "novos" && !t ? "Nada novo. Tudo o que chegou já está ligado." : "Nenhum produto aqui."}</p>}
          </Bloco>
          {aberta && <Ligar x={aberta} itens={d.itens.filter((i) => i.ativo)} fechar={() => setAberta(null)} pronto={() => { setAberta(null); l.reler(); reler(); }} />}
        </>
      );
    }}</Estado>
  );
}

function Ligar({ x, itens, fechar, pronto }: { x: Ligacao; itens: ItemEstoque[]; fechar: () => void; pronto: () => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [destino, setDestino] = useState<string>(x.destino ?? "item");
  const [item, setItem] = useState(x.item ?? "");
  const [busca, setBusca] = useState("");
  const [fator, setFator] = useState(x.fator ? String(x.fator).replace(".", ",") : "1");
  const i = itens.find((k) => k.id === item);
  const n = lerFator(fator) ?? 0, un = x.un.toLowerCase() || "unidade";
  const t = semAcento(busca.trim());
  // sem busca: os que têm palavra em comum com a nota
  const palavras = new Set(semAcento(x.descricao).split(/[^a-z0-9]+/).filter((p) => p.length > 3));
  const sugestoes = itens.filter((k) => (t ? semAcento(k.nome).includes(t) : semAcento(k.nome).split(/[^a-z0-9]+/).some((p) => p.length > 3 && palavras.has(p)))).slice(0, 8);
  const unitario = x.quantidade > 0 ? x.valor / x.quantidade : 0;
  return (
    <Gaveta titulo={nomeBonito(x.descricao)} sub={`${nomeBonito(x.fornecedor)} · 1 ${un} = ${x.brinde ? "brinde" : PRECO(unitario)}`} fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar("cmv_ligar", { p_unidade: casa, p_raiz: x.raiz, p_norm: x.norm, p_un: x.un, p_destino: destino, p_item: destino === "item" ? item : null, p_fator: destino === "item" ? n : null })) pronto(); }}>
        <fieldset><legend>O que é?</legend>{([["item", "Um item da minha lista", "O preço da nota vai para a contagem"], ["cozinha", "Custo da cozinha, sem contar", "Entra no CMV, mas ninguém conta"], ["bar", "Custo do bar, sem contar", "Entra no CMV, mas ninguém conta"], ["fora", "Não é comida nem bebida", "Fica fora do CMV"]] as const).map(([id, a, b]) => (
          <label key={id} className="un-opc"><input type="radio" name="destino" checked={destino === id} onChange={() => setDestino(id)} /><span><b>{a}</b><small>{b}</small></span></label>))}</fieldset>
        {destino === "item" && (i ? <>
          <div className="un-escolhido"><span><b>{i.nome}</b><small>{AREAS[i.area]} · conta em {plural(i.unidade, 2)}</small></span><button type="button" className="un-liga" onClick={() => setItem("")}>Trocar</button></div>
          <label>1 {un} da nota tem quantos {plural(i.unidade, 2)}?<input value={fator} onChange={(e) => setFator(e.target.value)} inputMode="decimal" autoComplete="off" />{fator.trim() && !n && <small>{NAO_ENTENDI}</small>}</label>
          {n > 0 && !x.brinde && <p className="un-nota">Cada {i.unidade} sai por {PRECO(unitario / n)}.</p>}
        </> : <>
          <label>Qual item?<input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar na lista" autoComplete="off" /></label>
          <ul className="un-linhas un-baixas">{sugestoes.map((k) => <li key={k.id} className="un-ct-l"><button type="button" onClick={() => setItem(k.id)}><span><b>{k.nome}</b><small>{AREAS[k.area]} · {k.grupo}</small></span><Icone d={IC.dir} /></button></li>)}</ul>
          {!sugestoes.length && <p className="un-nota">{t ? "Nenhum item com esse nome. Crie o item em Itens e volte aqui." : "Escreva o nome para procurar."}</p>}
        </>)}
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || (destino === "item" && (!i || !(n > 0)))}>{g.indo ? "Gravando…" : "Gravar"}</button>
      </form>
    </Gaveta>
  );
}
