"use client";
import { useState } from "react";
import { AREAS, lerFator, NAO_ENTENDI, type AreaCmv, type ItemEstoque } from "@/lib/unidade/estoque";
import { useArea } from "../contexto";
import { Seletor } from "../ui";
import { lerDinheiro } from "./ContagemFechada";
import { useGravar } from "./gravar";

const UNIDADES = ["un", "garrafa", "lata", "kg", "L", "porção", "pacote", "caixa", "maço", "bandeja"];
/** Criar ou mudar um item da lista. `simples` = na hora da contagem: só o nome, o grupo e como se conta. */
export function FormItem({ i, area: areaInicial, grupos, gestao, simples, pronto }: { i?: ItemEstoque; area: AreaCmv; grupos: string[]; gestao: boolean; simples?: boolean; pronto: () => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [f, setF] = useState({ nome: i?.nome ?? "", area: areaInicial, grupo: i?.grupo ?? "", lugar: i?.lugar ?? "", unidade: i?.unidade ?? "", preco: i?.preco_base != null ? String(i.preco_base).replace(".", ",") : "", vale: "" });
  const [resolvida, setResolvida] = useState(false);
  const por = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const mudouUn = !!i && f.unidade.trim() !== i.unidade && ((i.ligadas ?? 0) > 0 || i.preco_base != null);
  const vale = lerFator(f.vale), preco = f.preco.trim() ? lerDinheiro(f.preco) : null;
  const salvar = async (ativo = true) => {
    if (await g.gravar("cmv_item_salvar", { p_unidade: casa, p_item: { id: i?.id, nome: f.nome, area: f.area, grupo: f.grupo, lugar: f.lugar, unidade: f.unidade, preco_base: preco, duvida: resolvida ? null : i?.duvida, ativo, fator_unidade: mudouUn ? vale : null } })) pronto();
  };
  // Tirar e pôr de volta não gravam o que estiver pela metade no formulário
  const tirar = async () => { if (await g.gravar("cmv_item_salvar", { p_unidade: casa, p_item: { ...i, preco_base: i!.preco_base ?? null, ativo: !i!.ativo } })) pronto(); };
  const falta = !f.nome.trim() || !f.grupo.trim() || !f.unidade.trim() || (mudouUn && !vale) || (!!f.preco.trim() && preco === null);
  return (
    <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (!falta) salvar(i?.ativo ?? true); }}>
      {i?.duvida && gestao && <label className="un-opc un-duv"><input type="checkbox" checked={resolvida} onChange={(e) => setResolvida(e.target.checked)} /><span><b>{i.duvida}</b><small>Marque quando estiver conferido</small></span></label>}
      <label>Nome<input value={f.nome} onChange={por("nome")} maxLength={120} autoComplete="off" /></label>
      {!simples && <div className="un-campo">Área<Seletor<AreaCmv> rotulo="Área" valor={f.area} mudar={(a) => setF({ ...f, area: a })} opcoes={(Object.keys(AREAS) as AreaCmv[]).map((id) => ({ id, nome: AREAS[id] }))} /></div>}
      <div className="un-dois">
        <label>Grupo<input value={f.grupo} onChange={por("grupo")} list="un-grupos" maxLength={60} autoComplete="off" /></label>
        <label>Como se conta<input value={f.unidade} onChange={por("unidade")} list="un-unidades" maxLength={30} autoCapitalize="none" autoComplete="off" /></label>
      </div>
      <datalist id="un-grupos">{grupos.map((x) => <option key={x} value={x} />)}</datalist><datalist id="un-unidades">{UNIDADES.map((x) => <option key={x} value={x} />)}</datalist>
      {mudouUn && <label>1 {i!.unidade} vale quantos {f.unidade || "…"}?<input value={f.vale} onChange={por("vale")} inputMode="decimal" autoComplete="off" /><small>{f.vale.trim() && !vale ? NAO_ENTENDI : vale && preco !== null && preco === i!.preco_base ? `O preço passa a ser R$ ${(preco / vale).toLocaleString("pt-BR", { maximumFractionDigits: 4 })} por ${f.unidade}. As contagens já feitas não mudam.` : "As notas ligadas e o preço acompanham. As contagens já feitas não mudam."}</small></label>}
      {!simples && <label>Onde fica (se quiser)<input value={f.lugar} onChange={por("lugar")} maxLength={60} placeholder="Câmara, estoque seco, balcão…" autoComplete="off" /></label>}
      {!simples && gestao && <label>Preço de 1 {f.unidade || "unidade"}, se não houver nota (R$)<input value={f.preco} onChange={por("preco")} inputMode="decimal" autoComplete="off" /><small>{f.preco.trim() && preco === null ? NAO_ENTENDI : "Com compra ligada, vale sempre o preço da nota."}</small></label>}
      {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
      <div className="un-botoes"><button className="un-bt p" disabled={g.indo || falta}>{g.indo ? "Gravando…" : i ? "Gravar" : "Incluir"}</button>
        {i && <button type="button" className="un-bt" disabled={g.indo} onClick={tirar}>{i.ativo ? "Tirar da lista" : "Pôr de volta na lista"}</button>}</div>
    </form>
  );
}
