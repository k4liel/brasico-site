"use client";
import { useState } from "react";
import { nomeBonito, parte, quantidade, reais } from "@/lib/unidade/formato";
import { Bloco, Cabecalho, Seletor } from "../ui";
import { ComVendas, EscolherPeriodo, useVendas } from "./periodo";

type Lado = "tudo" | "comida" | "bebida";

export default function Produtos() {
  const v = useVendas();
  const [lado, setLado] = useState<Lado>("tudo");
  const [ordem, setOrdem] = useState<"valor" | "quantidade">("valor");
  return (
    <>
      <Cabecalho titulo="Mais vendidos" texto={`${v.titulo ? `${v.titulo}. ` : ""}Sem os 10% do serviço.`}><EscolherPeriodo v={v} /></Cabecalho>
      <ComVendas v={v}>{(d) => {
        const lista = d.produtos.filter((p) => lado === "tudo" || (p.categoria ?? "").toLowerCase().startsWith(lado)).sort((a, b) => b[ordem] - a[ordem]);
        const max = Math.max(...lista.map((p) => p[ordem]), 1);
        return (
          <Bloco>
            <div className="un-ferr">
              <Seletor rotulo="Mostrar" opcoes={[{ id: "tudo", nome: "Tudo" }, { id: "comida", nome: "Comida" }, { id: "bebida", nome: "Bebida" }]} valor={lado} mudar={setLado} />
              <Seletor rotulo="Ordem" opcoes={[{ id: "valor", nome: "Por valor" }, { id: "quantidade", nome: "Por quantidade" }]} valor={ordem} mudar={setOrdem} />
            </div>
            <ol className="un-linhas un-rank">{lista.map((p, i) => (
              <li key={p.codigo}>
                <span className="un-pos">{i + 1}</span>
                <span className="un-quem-r"><b>{nomeBonito(p.nome)}</b>{p.subgrupo && <small>{nomeBonito(p.subgrupo)}</small>}</span>
                <span className="un-trilha" aria-hidden="true"><i style={{ width: `${Math.max(p[ordem] / max, 0) * 100}%` }} /></span>
                <span className="un-val"><b>{ordem === "valor" ? reais(p.valor) : quantidade(p.quantidade)}</b><small>{ordem === "valor" ? `${quantidade(p.quantidade)} un · ${parte(p.valor, d.totais.sem_servico)}` : reais(p.valor)}</small></span>
              </li>))}</ol>
            {d.produtos_total > d.produtos.length && <p className="un-nota un-pe">Os {d.produtos.length} itens de maior valor, de {d.produtos_total} vendidos.</p>}
          </Bloco>
        );
      }}</ComVendas>
    </>
  );
}
