"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { semAcento } from "@/lib/unidade/estoque";
import { hojeFortaleza } from "@/lib/unidade/formato";
import { useParte } from "../../area";
import { FormControle } from "../../casa/fornecedores/FormControle";
import { maiuscula, pendente, STATUS, vence, type Controle } from "../../casa/fornecedores/controles";
import { Bloco, Estado, Etiqueta, Gaveta, IC, Icone, Vazio } from "../../ui";

// O registro aponta só o primeiro dos dez formulários disciplinares; os outros estão na mesma pasta
const DISCIPLINARES = [
  ["001_advertencia_por_atraso", "Advertência por atraso"], ["002_advertencia_por_ausencia_injustificada", "Advertência por ausência injustificada"],
  ["003_advertencia_por_ma_conduta_ou_falta_de_respeito", "Advertência por má conduta ou falta de respeito"], ["004_advertencia_por_descumprimento_de_pop", "Advertência por descumprimento de POP"],
  ["005_advertencia_por_uso_indevido_de_celular", "Advertência por uso indevido de celular"], ["006_advertencia_por_desperdicio_ou_danificacao_de_material", "Advertência por desperdício ou danificação de material"],
  ["007_advertencia_por_consumo_ou_retirada_de_produtos_sem_autorizacao", "Advertência por consumo ou retirada de produtos sem autorização"], ["008_advertencia_por_apresentacao_pessoal_inadequada", "Advertência por apresentação pessoal inadequada"],
  ["009_suspensao_disciplinar", "Suspensão disciplinar"], ["010_rescisao_por_justa_causa", "Rescisão por justa causa"],
];

type Manual = { k: Controle; codigo: string; titulo: string; obs: string; pdf?: string; capa?: string; varios?: { titulo: string; pdf: string }[] };
/** "FRQ-RH-001 · Título — observação" e o arquivo na pasta da franquia (o registro guarda o caminho sem .pdf) */
function lerManual(k: Controle): Manual {
  const [, codigo = "", resto] = k.descricao.match(/^(FRQ-[\w.-]+) · (.*)$/) ?? [, "", k.descricao];
  const [titulo, ...obs] = resto!.split(" — ");
  const [, pasta, arq] = k.comprovante_ref?.match(/^\/api\/arquivo\/(.+\/documentos-franquia\/)([a-z0-9_]+)(?:\.pdf)?$/) ?? [];
  return { k, codigo, titulo: maiuscula(titulo.replace(/^Descrição de cargo · /, "")), obs: obs.join(" — "), ...(arq && { pdf: `${pasta}${arq}.pdf`, capa: `${pasta}capas/${arq}.jpg` }),
    ...(arq && codigo.includes("..") && { varios: DISCIPLINARES.map(([a, t]) => ({ titulo: t, pdf: `${pasta}frq_rh_dis_${a}.pdf` })) }) };
}

const HORA = 3600, RENOVA = 45 * 60_000;
/** Endereços assinados, pedidos antes do toque: assim o PDF abre num link comum, que o iPhone não bloqueia. Renovados enquanto a tela está aberta. */
function useAssinados(caminhos: string[]) {
  const chave = caminhos.join("|");
  const [r, setR] = useState<{ urls: Record<string, string>; erro?: boolean }>({ urls: {} });
  const pedir = useCallback(async () => {
    if (!chave) return;
    const { data, error } = await createClient().storage.from("workspace-files").createSignedUrls(chave.split("|"), HORA);
    setR((v) => (error ? { ...v, erro: true } : { urls: Object.fromEntries(data.flatMap((x) => (x.path && x.signedUrl ? [[x.path, x.signedUrl]] : []))) }));
  }, [chave]);
  useEffect(() => {
    let em = Date.now();
    pedir();
    const f = () => { if (document.visibilityState === "visible" && Date.now() - em > RENOVA) { em = Date.now(); pedir(); } };
    const t = setInterval(f, 60_000);
    document.addEventListener("visibilitychange", f);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", f); };
  }, [pedir]);
  return { ...r, pedir };
}

export function Manuais() {
  const l = useParte<Controle[]>("api_controles", { modulo: "franquia" });
  const manuais = useMemo(() => (l.dados ?? []).map(lerManual), [l.dados]);
  const { urls, erro, pedir } = useAssinados(useMemo(() => manuais.flatMap((m) => [m.pdf, m.capa, ...(m.varios ?? []).map((v) => v.pdf)]).filter((x): x is string => !!x), [manuais]));
  const [aberto, setAberto] = useState<Manual | "novo" | null>(null);
  const [varios, setVarios] = useState<Manual | null>(null);
  const [busca, setBusca] = useState("");
  const t = semAcento(busca.trim());
  const vistos = manuais.filter((m) => !t || semAcento(m.k.descricao).includes(t));
  const grupo = (m: Manual) => (pendente(m.k) ? "Para resolver" : !m.pdf ? "Treinamentos, auditorias e desvios" : m.codigo.includes("-CAR-") ? "Descrições de cargo" : "Manuais da marca");
  return (
    <>
      <div className="un-ferr un-fq-f"><input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar manual ou cargo" aria-label="Procurar manual ou cargo" />
        <button type="button" className="un-bt p" onClick={() => setAberto("novo")}>Novo registro</button></div>
      {erro && <p className="un-aviso" role="status">Não deu para preparar os arquivos agora. <button type="button" className="un-liga" onClick={pedir}>Tentar de novo</button></p>}
      <Estado l={l}>{() => (vistos.length ? <div className="un-grade">{["Para resolver", "Manuais da marca", "Descrições de cargo", "Treinamentos, auditorias e desvios"].map((g) => {
        const daqui = vistos.filter((m) => grupo(m) === g).sort((a, b) => a.k.id - b.k.id);
        return daqui.length > 0 && <Bloco key={g} titulo={g}><ul className="un-fq">{daqui.map((m) => <Item key={m.k.id} m={m} urls={urls} abrir={() => setVarios(m)} situacao={() => setAberto(m)} />)}</ul></Bloco>;
      })}</div> : <Vazio titulo={t ? "Nenhum manual com esse nome." : "Nenhum manual ainda."} />)}</Estado>
      {varios && <Gaveta titulo={varios.titulo} sub={varios.obs && maiuscula(varios.obs)} fechar={() => setVarios(null)}>
        <ul className="un-linhas">{varios.varios!.map((v) => <li key={v.pdf} className="un-ct-l"><a href={urls[v.pdf]} target="_blank" rel="noreferrer"><b>{v.titulo}</b><span className="un-nota">Abrir</span></a></li>)}</ul></Gaveta>}
      {aberto && <Gaveta titulo={aberto === "novo" ? "Novo registro" : aberto.titulo} sub={aberto === "novo" ? "Treinamento, auditoria, desvio ou versão recebida" : aberto.codigo} fechar={() => setAberto(null)}>
        <FormControle modulo="franquia" k={aberto === "novo" ? undefined : aberto.k} arquivo={aberto !== "novo" && !!aberto.pdf} pronto={() => { setAberto(null); l.reler(); }} /></Gaveta>}
    </>
  );
}

function Item({ m, urls, abrir, situacao }: { m: Manual; urls: Record<string, string>; abrir: () => void; situacao: () => void }) {
  const [semCapa, setSemCapa] = useState(false);
  const { k } = m, capa = m.capa && urls[m.capa];
  const v = pendente(k) && k.prazo ? vence(k.prazo, hojeFortaleza(), 7) : null;
  const dentro = <>
    <span className="un-fq-c" aria-hidden="true">{capa && !semCapa ? <img src={capa} alt="" loading="lazy" onError={() => setSemCapa(true)} /> : <Icone d={IC.papel} />}</span>
    <span className="un-fq-t"><b>{m.titulo}</b><small>{m.obs ? maiuscula(m.obs) : [m.codigo || k.tipo, k.dados?.versao?.split(" · ")[0] && `versão\u00a0${k.dados.versao.split(" · ")[0]}`].filter(Boolean).join(" · ")}</small></span></>;
  return (
    <li>
      {m.varios ? <button type="button" className="un-fq-a" onClick={abrir}>{dentro}</button>
        : m.pdf ? <a className="un-fq-a" href={urls[m.pdf]} target="_blank" rel="noreferrer" aria-label={`Abrir o PDF: ${m.titulo}`}>{dentro}</a>
        : <button type="button" className="un-fq-a" onClick={situacao}>{dentro}</button>}
      <button type="button" className="un-fq-s" onClick={situacao} aria-label={`Situação de ${m.titulo}`}><Etiqueta s={v ? v.s : pendente(k) ? "atencao" : k.status === "concluido" ? "ok" : undefined}>{v ? v.texto : k.status === "concluido" && k.etapa ? maiuscula(k.etapa) : STATUS[k.status]}</Etiqueta></button>
    </li>
  );
}
