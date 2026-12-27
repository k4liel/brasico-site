"use client";
import { useEffect, useState } from "react";
import { useParte } from "../area";
import { useArea } from "../contexto";
import { Cabecalho, Estado, Seletor, Vazio } from "../ui";
import { Calendario } from "./rhdp/Calendario";
import { ASSUNTOS, encerrado, MODULOS, responsavel, SITUACAO, useControles, type Acao } from "./rhdp/dados";
import { Lista } from "./rhdp/Lista";
import { Registro } from "./rhdp/Registro";
import { UmaAcao } from "./rhdp/UmaAcao";
import "./rhdp/rhdp.css";

type Visao = "aberto" | "acoes" | "calendario";
const FRASES: Record<Visao, string> = { aberto: "Os registros de jornada, benefícios, folha, férias e segurança.", acoes: "As tarefas da casa: o que fazer, quem faz e até quando.", calendario: "Tudo o que tem data na casa." };
const junto = (...p: (string | false | null)[]) => p.filter(Boolean).join(" · ");
const temAberto = (l: { status: string }[]) => l.some((x) => !encerrado(x.status));

// RH e DP: os registros (api_controles) e as ações (api_acoes) da Camila, por prazo
export default function RhDp() {
  const { texto } = useArea();
  const ks = useControles();
  const as = useParte<Acao[]>("api_acoes");
  const [escolhida, setVisao] = useState<Visao | null>(null);
  const [assunto, setAssunto] = useState("");
  const [aberta, setAberta] = useState<{ tipo: "acao" | "controle"; id?: number } | null>(null);
  const [versao, setVersao] = useState(0);
  // Abre onde há o que fazer: sem registro em aberto, nas ações. Decide uma vez só, para não pular de visão ao concluir o último
  const comeca = ks.dados && (as.dados || as.erro) ? (!temAberto(ks.dados) && temAberto(as.dados ?? []) ? "acoes" : "aberto") : null;
  useEffect(() => { if (comeca) setVisao((v) => v ?? comeca); }, [comeca]);
  const visao = escolhida ?? "aberto";
  const fechar = () => setAberta(null);
  const relerUm = (tipo: "acao" | "controle", id?: number) => { const m = ks.dados?.find((x) => x.id === id)?.modulo; if (tipo === "acao") as.reler(); else if (m) ks.relerUm(m); };
  const abrir = (tipo: "acao" | "controle", id: number) => { setAberta({ tipo, id }); relerUm(tipo, id); }; // abre com o que está na tela e já busca o de agora
  const pronto = (reler: () => void) => (fechou: boolean) => { reler(); setVersao((v) => v + 1); if (fechou) fechar(); };
  const k = aberta?.tipo === "controle" ? ks.dados?.find((x) => x.id === aberta.id) : undefined, a = aberta?.tipo === "acao" ? as.dados?.find((x) => x.id === aberta.id) : undefined;
  return (
    <>
      <Cabecalho titulo="RH e DP" texto={FRASES[visao]}>
        <Seletor<Visao> rotulo="O que ver" valor={visao} mudar={(v) => { setVisao(v); setAssunto(""); }} opcoes={[{ id: "aberto", nome: "Em aberto" }, { id: "acoes", nome: "Ações" }, { id: "calendario", nome: "Calendário" }]} />
        {visao !== "calendario" && <button type="button" className="un-bt p" onClick={() => setAberta({ tipo: visao === "acoes" ? "acao" : "controle" })}>{visao === "acoes" ? "Nova ação" : "Registrar"}</button>}
      </Cabecalho>
      {visao === "aberto" && <Estado l={escolhida ? ks : { ...ks, dados: undefined }}>{(d) => (
        <Lista assunto={assunto} mudar={setAssunto} nomes={(m) => MODULOS[m].nome} abrir={(id) => abrir("controle", id)}
          vazio={<Vazio titulo="Nenhum registro em aberto.">Troca de escala, uniforme entregue, férias, atestado: registre aqui para o DP não perder.</Vazio>}
          linhas={d.map((x) => ({ id: x.id, assunto: x.modulo, titulo: texto(x.descricao), prazo: x.prazo, fim: encerrado(x.status) ? x.status : undefined, em: x.atualizado_em, detalhe: junto(MODULOS[x.modulo].nome, x.pessoa ?? "A casa toda", x.etapa) }))} />)}</Estado>}
      {visao === "acoes" && <Estado l={as}>{(d) => (
        <Lista assunto={assunto} mudar={setAssunto} nomes={(m) => ASSUNTOS[m] ?? m} abrir={(id) => abrir("acao", id)}
          vazio={<Vazio titulo="Nenhuma ação em aberto.">Anote aqui o que a casa precisa resolver, com um responsável e uma data.</Vazio>}
          linhas={d.map((x) => ({ id: x.id, assunto: x.modulo, titulo: texto(x.assunto), prazo: x.prazo, fim: encerrado(x.status) ? x.status : undefined, em: x.atualizado_em, detalhe: junto(responsavel(x.responsavel) || "Sem responsável", x.pessoa, !encerrado(x.status) && x.status !== "aberta" && SITUACAO[x.status]) }))} />)}</Estado>}
      {visao === "calendario" && <Calendario versao={versao} abrir={abrir} />}
      {aberta?.tipo === "controle" && (!aberta.id || k) && <Registro k={k} assunto={assunto} reler={() => relerUm("controle", aberta.id)} fechar={fechar} pronto={(m, fechou) => pronto(() => ks.relerUm(m))(fechou)} />}
      {aberta?.tipo === "acao" && (!aberta.id || a) && <UmaAcao a={a} assunto={assunto} reler={as.reler} fechar={fechar} pronto={pronto(as.reler)} />}
    </>
  );
}
