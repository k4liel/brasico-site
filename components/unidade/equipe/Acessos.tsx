"use client";
import { useMemo, useState } from "react";
import { nomeDoTipo, type Acesso } from "@/lib/unidade/acessos";
import { useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Vazio } from "../ui";
import { NovoAcesso, UmAcesso } from "./acessos/Gavetas";
import { diaDe, situacao } from "./acessos/situacao";
import "./acessos/acessos.css";

// Quem entra na área da unidade (só administrador, só na porta da Brasico). O administrador cria o login e manda um link de uso único;
// a senha é a pessoa que escolhe (components/unidade/CriarSenha.tsx). Nada se apaga: tirar o acesso encerra o vínculo.
export default function Acessos() {
  const { casa } = useArea();
  const l = useLeitura<Acesso[]>("unidade_acessos_lista", useMemo(() => ({ p_unidade: casa }), [casa]));
  const [aberto, setAberto] = useState<Acesso | "novo" | null>(null);
  const [fora, setFora] = useState(false);
  const todos = l.dados ?? [], cortados = todos.filter((a) => a.tipo === "cortado").length;
  const verFora = fora && cortados > 0;
  const vistos = todos.filter((a) => (a.tipo === "cortado") === verFora);
  return (
    <>
      <Cabecalho titulo="Acessos" texto="Quem entra na área da unidade e o que cada um faz. Cada pessoa cria a própria senha.">
        <button type="button" className="un-bt p" onClick={() => setAberto("novo")} disabled={!l.dados}>Novo acesso</button>
      </Cabecalho>
      <Estado l={l}>{() => (
        <>
          {cortados > 0 && <div className="un-chips" role="group" aria-label="Filtro">
            <button type="button" aria-pressed={!verFora} onClick={() => setFora(false)}>Com acesso <i>{todos.length - cortados}</i></button>
            <button type="button" aria-pressed={verFora} onClick={() => setFora(true)}>Sem acesso <i>{cortados}</i></button>
          </div>}
          {vistos.length ? <Bloco><ul className="un-linhas">{vistos.map((a) => {
            const s = situacao(a);
            return <li key={a.user_id} className="un-ct-l un-ac-l"><button type="button" onClick={() => setAberto(a)}>
              <span><b>{a.nome}</b><small>{a.usuario}{!verFora && ` · ${nomeDoTipo(a.tipo)}`}{a.ate && ` · até ${diaDe(a.ate)}`}</small></span>
              <Etiqueta s={s.cor}>{s.texto}</Etiqueta>
            </button></li>;
          })}</ul></Bloco> : <Vazio titulo="Ninguém da casa tem acesso ainda.">Crie o primeiro em Novo acesso. Leva menos de um minuto.</Vazio>}
        </>
      )}</Estado>
      {aberto === "novo" && <NovoAcesso usados={todos.map((a) => a.usuario)} mudou={l.reler} fechar={() => setAberto(null)} />}
      {aberto && aberto !== "novo" && <UmAcesso key={aberto.user_id} a={aberto} mudou={l.reler} fechar={() => setAberto(null)} />}
    </>
  );
}
