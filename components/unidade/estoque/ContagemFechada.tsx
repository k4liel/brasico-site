"use client";
import { useEffect, useState } from "react";
import { diaMes, nomeBonito, quantidade, reais } from "@/lib/unidade/formato";
import { AREAS, plural, porGrupo, type ContagemAberta, type LinhaContagem } from "@/lib/unidade/estoque";
import { Bloco, Etiqueta, Faixa, Gaveta, IC, Icone } from "../ui";
import { nomeContagem } from "./Contagem";
import { esvaziar, lerFila, type Fila } from "./fila";
import { useGravar } from "./gravar";

const PRECO = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Contagem concluída: o retrato do dia. Os preços ficaram guardados; mudar pede reabrir, com o motivo.
export default function ContagemFechada({ c, gestao, voltar, reler }: { c: ContagemAberta; gestao: boolean; voltar: () => void; reler: () => void }) {
  const [oque, setOque] = useState<"reabrir" | "cancelar" | null>(null);
  const [preco, setPreco] = useState<LinhaContagem | null>(null);
  // Contado neste aparelho depois que alguém concluiu: não entrou, mas não some
  const [fora, setFora] = useState<Fila>({});
  useEffect(() => setFora(lerFila(c.id)), [c.id]);
  const contadas = c.linhas.filter((l) => l.quantidade !== null);
  const branco = c.linhas.filter((l) => l.quantidade === null);
  const semPreco = contadas.filter((l) => l.quantidade! > 0 && l.preco == null);
  const valor = (l: LinhaContagem) => Math.round((l.quantidade ?? 0) * (l.preco ?? 0) * 100) / 100;
  const linha = (l: LinhaContagem) => (
    <li key={l.item} className="un-l2">
      <span><b>{l.nome}</b><small>{l.quantidade ? `${quantidade(l.quantidade)} ${plural(l.unidade, l.quantidade)}` : "Não tinha"}{l.conta && ` (${l.conta})`}
        {gestao && l.preco != null && ` × ${PRECO(l.preco)}`}{gestao && l.preco_info && ` · ${nomeBonito(l.preco_info.fornecedor)}, ${diaMes(l.preco_info.dia)}`}{gestao && l.preco_de === "digitado" && " · preço digitado"}</small></span>
      {gestao && (l.quantidade! > 0 && (l.preco == null || l.preco_de === "digitado") ? <button type="button" className="un-liga" onClick={() => setPreco(l)}>{l.preco == null ? "Pôr o preço" : reais(valor(l), true)}</button> : <b>{l.quantidade ? reais(valor(l), true) : "–"}</b>)}
    </li>
  );
  return (
    <>
      <div className="un-ct-linha un-ct-fe"><button type="button" className="un-bt q" onClick={voltar} aria-label="Voltar"><Icone d={IC.esq} /></button>
        <div><h2>{AREAS[c.area]} · {nomeContagem(c)}</h2><p className="un-nota">Depois do fechamento de {diaMes(c.fecha_em)}{c.contado_por && ` · contada por ${c.contado_por}`}{c.motivo && ` · reaberta: ${c.motivo}`}</p></div></div>
      {Object.keys(fora).length > 0 && <Bloco titulo="Contado neste aparelho, mas não entrou" lado={<Etiqueta s="atencao">Conferir</Etiqueta>}>
        <p className="un-nota">A contagem foi concluída antes de estes números subirem. {gestao ? "Se reabrir a contagem, eles sobem deste aparelho." : "Peça a quem cuida da casa para reabrir a contagem. Depois, abra esta página de novo neste aparelho e eles sobem."}</p>
        <ul className="un-linhas un-baixas">{c.linhas.filter((l) => l.item in fora).map((l) => <li key={l.item} className="un-l2"><span>{l.nome}</span><b>{fora[l.item].texto ?? (fora[l.item].quantidade === null ? "em branco" : quantidade(fora[l.item].quantidade!))}</b></li>)}</ul>
        <div className="un-botoes"><button type="button" className="un-bt" onClick={() => setFora(esvaziar(c.id))}>Não precisa: descartar</button></div>
      </Bloco>}
      <Faixa itens={[
        ...(gestao ? [{ rotulo: "Valor do estoque", valor: reais(contadas.reduce((s, l) => s + valor(l), 0)), nota: semPreco.length ? `sem ${semPreco.length} ${semPreco.length === 1 ? "item" : "itens"} por falta de preço` : "todos com preço" }] : []),
        { rotulo: "Itens contados", valor: contadas.length }, { rotulo: "Em branco", valor: branco.length, nota: branco.length ? "não entram no valor" : undefined },
      ]} />
      {gestao && semPreco.length > 0 && <Bloco titulo="Falta o preço" lado={<Etiqueta s="atencao">{semPreco.length}</Etiqueta>}><p className="un-nota">Nenhuma nota tem estes itens. Ponha o preço de compra para o valor ficar completo.</p><ul className="un-linhas">{semPreco.map(linha)}</ul></Bloco>}
      {porGrupo(contadas.filter((l) => !gestao || !semPreco.includes(l))).map(([g, ls]) => <Bloco key={g} titulo={g} lado={gestao && <b className="un-ct-soma">{reais(ls.reduce((s, l) => s + valor(l), 0))}</b>}><ul className="un-linhas">{ls.map(linha)}</ul></Bloco>)}
      {branco.length > 0 && <Bloco titulo="Ficaram em branco"><p>{branco.map((l) => l.nome).join(", ")}.</p></Bloco>}
      {gestao && <div className="un-botoes"><button type="button" className="un-bt" onClick={() => setOque("reabrir")}>Reabrir para corrigir</button><button type="button" className="un-bt" onClick={() => setOque("cancelar")}>Cancelar esta contagem</button></div>}
      {oque && <Motivo c={c} oque={oque} fechar={() => setOque(null)} pronto={() => { setOque(null); if (oque === "cancelar") voltar(); else reler(); }} />}
      {preco && <Preco c={c} l={preco} fechar={() => setPreco(null)} pronto={() => { setPreco(null); reler(); }} />}
    </>
  );
}

export function Motivo({ c, oque, fechar, pronto }: { c: ContagemAberta; oque: "reabrir" | "cancelar"; fechar: () => void; pronto: () => void }) {
  const g = useGravar();
  const [t, setT] = useState("");
  return (
    <Gaveta titulo={oque === "reabrir" ? "Reabrir a contagem" : "Cancelar a contagem"} sub={`${AREAS[c.area]} · ${nomeContagem(c)}`} fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (await g.gravar(`cmv_contagem_${oque}`, { p_contagem: c.id, p_motivo: t })) pronto(); }}>
        <p>{oque === "reabrir" ? "Ela volta a aceitar mudanças. O CMV deste mês e do seguinte espera até ela ser concluída de novo, e os preços vindos das notas são refeitos." : `${c.tipo === "mensal" ? "Ela sai da conta do CMV, e o mês fica livre para outra contagem." : "Ela sai da lista, e dá para começar outra."} O que foi contado continua guardado no histórico.`}</p>
        <label>Motivo<input value={t} onChange={(e) => setT(e.target.value)} maxLength={300} required autoComplete="off" /></label>
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || t.trim().length < 3}>{oque === "reabrir" ? "Reabrir" : "Cancelar a contagem"}</button>
      </form>
    </Gaveta>
  );
}

export const lerDinheiro = (t: string): number | null => { const s = t.replace(/[R$\s]/g, ""); if (!/^\d{1,3}(\.\d{3})*(,\d{1,4})?$|^\d+([.,]\d{1,4})?$/.test(s)) return null; return Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s); };

function Preco({ c, l, fechar, pronto }: { c: ContagemAberta; l: LinhaContagem; fechar: () => void; pronto: () => void }) {
  const g = useGravar();
  const [t, setT] = useState(l.preco != null ? String(l.preco).replace(".", ",") : "");
  const v = lerDinheiro(t);
  return (
    <Gaveta titulo={l.nome} sub={`${quantidade(l.quantidade ?? 0)} ${plural(l.unidade, l.quantidade ?? 0)} contados`} fechar={fechar}>
      <form className="un-form" onSubmit={async (e) => { e.preventDefault(); if (v !== null && await g.gravar("cmv_contagem_preco", { p_contagem: c.id, p_item: l.item, p_preco: v })) pronto(); }}>
        <label>Preço de 1 {l.unidade} (R$)<input value={t} onChange={(e) => setT(e.target.value)} inputMode="decimal" autoComplete="off" /></label>
        {v !== null && <p className="un-nota">Dá {reais(v * (l.quantidade ?? 0), true)} no estoque.</p>}
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo || v === null}>Gravar</button>
      </form>
    </Gaveta>
  );
}
