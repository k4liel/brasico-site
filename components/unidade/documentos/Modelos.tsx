"use client";
import { useEffect, useState } from "react";
import { semAcento } from "@/lib/unidade/estoque";
import { useParte } from "../area";
import { Bloco, Cabecalho, Estado, Etiqueta, IC, Icone, Seletor, Vazio } from "../ui";
import { Aberto, Novo, quando, SITUACAO, VerModelo, type Preenchido, type Situacao } from "./modelos/Documento";
import { descobrirQuem } from "./modelos/guardado";
import "./modelos/modelos.css";

// Modelos e assinados: os papéis da casa (os modelos são da Camila) e o que já foi preenchido, do rascunho à via assinada.
type Modelo = { codigo: string; titulo: string; grupo: string; restrito: boolean; qtd: number };
type Lista = { modelos: Modelo[]; documentos: Preenchido[] };
type Aberta = { modelo: string } | { novo: string } | { id: number } | null;
const ORDEM: Situacao[] = ["rascunho", "revisado", "assinado", "substituido"];
const PLURAL: Record<Situacao, string> = { rascunho: "Rascunhos", revisado: "Revisados", assinado: "Assinados", substituido: "Substituídos" };

export default function Modelos() {
  const l = useParte<Lista>("api_documentos");
  const [visao, setVisao] = useState<"modelos" | "preenchidos">("modelos");
  const [aberta, setAberta] = useState<Aberta>(null);
  useEffect(() => { descobrirQuem(); }, []); // de quem é o que ficar digitado
  const fechar = () => setAberta(null), abrir = (id: number) => setAberta({ id });
  const emUso = l.dados?.documentos.filter((d) => d.status !== "substituido").length;
  return (
    <>
      <Cabecalho titulo="Modelos e assinados" texto={visao === "modelos" ? "Escolha o papel, preencha e imprima." : "Do rascunho à via assinada."}>
        <Seletor rotulo="O que ver" valor={visao} mudar={setVisao} opcoes={[{ id: "modelos", nome: "Modelos" }, { id: "preenchidos", nome: emUso ? `Preenchidos (${emUso})` : "Preenchidos" }]} />
      </Cabecalho>
      <Estado l={l}>{(d) => (visao === "modelos" ? <DosModelos modelos={d.modelos} abrir={(modelo) => setAberta({ modelo })} /> : <DosPreenchidos d={d} abrir={abrir} />)}</Estado>
      {aberta && "modelo" in aberta && <VerModelo codigo={aberta.modelo} preencher={() => setAberta({ novo: aberta.modelo })} fechar={fechar} />}
      {aberta && "novo" in aberta && <Novo codigo={aberta.novo} pronto={(id) => { l.reler(); setVisao("preenchidos"); abrir(id); }} fechar={fechar} />}
      {aberta && "id" in aberta && <Aberto id={aberta.id} abrir={abrir} mudou={l.reler} fechar={fechar} />}
    </>
  );
}

function DosModelos({ modelos, abrir }: { modelos: Modelo[]; abrir: (codigo: string) => void }) {
  const [busca, setBusca] = useState("");
  const [assunto, setAssunto] = useState("");
  const t = semAcento(busca.trim()), assuntos = [...new Set(modelos.map((m) => m.grupo))];
  const vistos = modelos.filter((m) => (!assunto || m.grupo === assunto) && (!t || semAcento(`${m.codigo} ${m.titulo} ${m.grupo}`).includes(t)));
  return (
    <>
      <div className="un-md-ferr">
        <input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar modelo" aria-label="Procurar modelo" />
        <select value={assunto} onChange={(e) => setAssunto(e.target.value)} aria-label="Assunto"><option value="">Todos os assuntos</option>{assuntos.map((a) => <option key={a}>{a}</option>)}</select>
      </div>
      {vistos.length ? <div className="un-colunas">{assuntos.filter((a) => vistos.some((m) => m.grupo === a)).map((a) => (
        <Bloco key={a} titulo={a}><ul className="un-linhas un-baixas">{vistos.filter((m) => m.grupo === a).map((m) => (
          <li key={m.codigo} className="un-ct-l"><button type="button" onClick={() => abrir(m.codigo)}>
            <span><b>{m.titulo}</b><small>{m.codigo}{m.qtd > 0 && ` · ${m.qtd} em uso`}</small></span>{m.restrito ? <Etiqueta>Restrito</Etiqueta> : <Icone d={IC.dir} />}
          </button></li>))}</ul></Bloco>))}</div> : <Vazio titulo="Nenhum modelo com essa busca." />}
    </>
  );
}

function DosPreenchidos({ d, abrir }: { d: Lista; abrir: (id: number) => void }) {
  const [busca, setBusca] = useState("");
  const [so, setSo] = useState<Situacao | "">("");
  if (!d.documentos.length) return <Vazio titulo="Nada preenchido ainda.">Escolha um modelo e toque em Preencher.</Vazio>;
  const nome = new Map(d.modelos.map((m) => [m.codigo, m.titulo])), t = semAcento(busca.trim());
  const conta = (s: Situacao) => d.documentos.filter((x) => x.status === s).length;
  const vistos = d.documentos.filter((x) => (!so || x.status === so) && (!t || semAcento(`${x.titulo} ${x.pessoa ?? ""}`).includes(t))).sort((a, b) => ORDEM.indexOf(a.status) - ORDEM.indexOf(b.status));
  return (
    <>
      <div className="un-md-ferr"><input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar pessoa ou documento" aria-label="Procurar pessoa ou documento" /></div>
      <div className="un-chips" role="group" aria-label="Situação">
        <button type="button" aria-pressed={!so} onClick={() => setSo("")}>Todos <i>{d.documentos.length}</i></button>
        {ORDEM.filter((s) => conta(s)).map((s) => <button type="button" key={s} aria-pressed={so === s} onClick={() => setSo(s)}>{PLURAL[s]} <i>{conta(s)}</i></button>)}
      </div>
      {vistos.length ? <Bloco><ul className="un-linhas">{vistos.map((x) => (
        <li key={x.id} className="un-ct-l"><button type="button" onClick={() => abrir(x.id)}>
          <span><b>{x.pessoa ?? "Da unidade"}</b><small>{nome.get(x.modelo_codigo) ?? x.titulo}{x.versao > 1 && ` · versão ${x.versao}`} · {quando(x)}</small></span><Etiqueta s={SITUACAO[x.status][1]}>{SITUACAO[x.status][0]}</Etiqueta>
        </button></li>))}</ul></Bloco> : <Vazio titulo="Nada com esse filtro." />}
    </>
  );
}
