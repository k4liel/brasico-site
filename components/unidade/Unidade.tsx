"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createClient } from "@/lib/supabase/client";
import { lerTema, ouvirTema, porTema, type Tema } from "@/lib/tema";
import { acertar, CASAS_DA_AREA, endereco, parteDe, setorDe, SETORES, type Onde } from "@/lib/unidade/mapa";
import { semNomeDoSistema } from "@/lib/unidade/formato";
import type { Porta } from "@/lib/portas";
import type { PainelUnidade } from "@/lib/unidade/tipos";
import { AreaContexto, montarLink, usePainel } from "./contexto";
import { Bloco, Cabecalho, Gaveta, IC, Icone } from "./ui";

// Área da unidade (21/12/2026): desenho "A · Trilho", escolhido pelo dono entre 3 prévias. Os setores ficam sempre à
// esquerda e as partes em abas no alto; no celular, os setores viram a barra de baixo. A mesma tela serve às duas portas
// (lib/portas.ts): pela Brasico, com o menu de sempre em cima; pelo endereço do Cicchetti, em tela cheia, com o Sair no trilho.

const carregando = () => <div className="un-esq" aria-busy="true" aria-label="Carregando"><i /><i /><i /></div>;
const parte = (f: () => Promise<{ default: ComponentType }>) => dynamic(f, { loading: carregando });
const TELAS: Record<string, ComponentType> = {
  "dia/hoje": parte(() => import("./dia/Hoje")),
  "dia/pendencias": parte(() => import("./dia/Pendencias")),
  "vendas/resumo": parte(() => import("./vendas/Resumo")),
  "vendas/garcons": parte(() => import("./vendas/Garcons")),
  "vendas/produtos": parte(() => import("./vendas/Produtos")),
  "estoque/contagem": parte(() => import("./estoque/Contagem")),
  "estoque/itens": parte(() => import("./estoque/Itens")),
  "estoque/compras": parte(() => import("./estoque/Compras")),
  "estoque/perdas": parte(() => import("./estoque/Perdas")),
  "estoque/cmv": parte(() => import("./estoque/Cmv")),
  "equipe/escala": parte(() => import("./equipe/Escala")),
  "casa/ficha": parte(() => import("./casa/Ficha")),
};
export const NOMES_PAPEL: Record<string, string> = { administrador: "Administrador", equipe_central: "Equipe central", franqueado: "Dono da franquia", gerente: "Gerente", funcionario: "Equipe da casa" };

// Uma parte que ainda não existe diz o que vai ter, sem número de mentira
function EmBreve({ onde, porta }: { onde: Onde; porta: Porta }) {
  const p = parteDe(onde);
  return (
    <>
      <Cabecalho titulo={p.nome} texto={p.frase} />
      <Bloco classe="un-breve" titulo="Em construção">
        <ul>{p.breve?.map((t) => <li key={t}>{t}</li>)}</ul>
        {p.hoje && porta === "brasico" && <p className="un-nota">Por enquanto, isto está na tela <a className="un-liga" href={`/restaurantes/${onde.casa}/${p.hoje.slug}?rascunho=1`}>{p.hoje.nome}</a>, da Camila.</p>}
      </Bloco>
    </>
  );
}

// Avisos por escrito no trilho, só do que é de verdade
function avisos(p?: PainelUnidade): Record<string, string> {
  const n = (p?.pendencias?.acao ?? 0) + (p?.pendencias?.vence ?? 0);
  return n ? { dia: `${n} para resolver` } : {};
}

function BotaoTema() {
  const [tema, setTema] = useState<Tema | null>(null);
  useEffect(() => { setTema(lerTema()); return ouvirTema(setTema); }, []);
  return <button type="button" className="un-bt q" onClick={() => porTema(tema === "dark" ? "light" : "dark")} aria-label={tema === "dark" ? "Mudar para o tema claro" : "Mudar para o tema escuro"} title={tema === "dark" ? "Tema claro" : "Tema escuro"}><Icone d={tema === "dark" ? IC.sol : IC.lua} /></button>;
}

async function sair() {
  await createClient().auth.signOut({ scope: "local" }); // só este aparelho e esta porta
  location.href = "/entrar";
}

export default function Unidade({ porta, inicio, nome }: { porta: Porta; inicio: Onde; nome: string }) {
  const [onde, setOnde] = useState(inicio);
  const [mais, setMais] = useState(false);
  const painel = usePainel(onde.casa);
  const casa = CASAS_DA_AREA[onde.casa];
  const setor = setorDe(onde.setor), aba = parteDe(onde);
  const ultima = useRef<Record<string, string>>({}); // o setor abre na última parte vista
  ultima.current[onde.setor] = onde.parte;
  const rolar = useRef<number | null>(null);

  const ir = useCallback((o: Onde) => {
    setMais(false);
    if (location.pathname === endereco(o)) return scrollTo(0, 0); // já está aqui: sem passo repetido no Voltar
    history.replaceState({ unRola: scrollY }, ""); // só dados nossos: o Next completa com os dele
    history.pushState({}, "", endereco(o));
    rolar.current = 0;
    setOnde(o);
  }, []);
  useEffect(() => {
    // endereço incompleto ou antigo é corrigido sem criar um passo no Voltar
    if (location.pathname !== endereco(inicio)) history.replaceState({}, "", endereco(inicio));
    const voltar = () => { setMais(false); const [, , c, s, p] = location.pathname.split("/"); rolar.current = history.state?.unRola ?? 0; setOnde(acertar(c || inicio.casa, s, p)); };
    addEventListener("popstate", voltar);
    return () => removeEventListener("popstate", voltar);
  }, [inicio]);
  useLayoutEffect(() => { if (rolar.current !== null) { scrollTo(0, rolar.current); rolar.current = null; } }, [onde]);

  // O Next escreve o título geral depois do nosso: vale o da parte aberta
  useLayoutEffect(() => {
    const certo = `${aba.nome} · ${casa.nome} ${casa.cidade}${porta === "brasico" ? " | Brasico" : ""}`;
    const por = () => { if (document.title !== certo) document.title = certo; };
    por();
    const obs = new MutationObserver(por);
    obs.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, [aba.nome, casa, porta]);

  const abas = useRef<HTMLDivElement>(null);
  useEffect(() => { // no celular as abas não cabem: a aberta fica à vista
    const f = abas.current, a = f?.querySelector<HTMLElement>("[aria-current]");
    if (f && a) f.scrollTo({ left: a.offsetLeft - f.clientWidth / 2 + a.offsetWidth / 2 });
  }, [onde]);

  const area = useMemo(() => ({ casa: onde.casa, porta, painel, texto: (s: string) => (porta === "franquia" ? semNomeDoSistema(s) : s), link: montarLink(onde.casa, ir) }), [onde.casa, porta, painel, ir]);
  const doSetor = (id: string) => area.link(id, ultima.current[id] ?? setorDe(id).partes[0].id);
  const av = avisos(painel.dados);
  const papel = NOMES_PAPEL[painel.dados?.papel ?? ""] ?? "";
  const Tela = TELAS[`${onde.setor}/${onde.parte}`];
  const naBarra = SETORES.slice(0, 4);

  return (
    <AreaContexto.Provider value={area}>
      <div className="un" data-porta={porta}>
        <a className="un-pular" href="#un-conteudo">Ir para o conteúdo</a>
        <aside className="un-trilho">
          <div className="un-logo"><span className="un-selo" role="img" aria-label={casa.nome} /><b>{casa.nome}</b><small>{casa.cidade}</small></div>
          <nav aria-label="Setores">{SETORES.map((s) => (
            <a key={s.id} className="un-setor" {...doSetor(s.id)} aria-current={s.id === onde.setor || undefined}><Icone d={s.icone} /><span>{s.nome}</span>{av[s.id] && <small>{av[s.id]}</small>}</a>
          ))}</nav>
          {porta === "franquia" && <button type="button" className="un-quem" onClick={sair}><b>{nome || papel}</b>{nome && papel && <small>{papel}</small>}<span>Sair</span></button>}
        </aside>

        <div className="un-miolo">
          <div className="un-topo">
            <span className="un-selo un-cel" role="img" aria-label={casa.nome} />
            <div className="un-tit"><span>{casa.nome} {casa.cidade}</span><h1>{setor.nome}</h1></div>
            <BotaoTema />
          </div>
          <nav className="un-abas" aria-label={`Partes de ${setor.nome}`}><div ref={abas}>{setor.partes.map((p) => (
            <a key={p.id} {...area.link(onde.setor, p.id)} aria-current={p.id === onde.parte ? "page" : undefined}>{p.nome}</a>
          ))}</div></nav>
          <main id="un-conteudo" tabIndex={-1} key={`${onde.setor}/${onde.parte}`} data-parte={`${onde.setor}/${onde.parte}`}>{Tela ? <Tela /> : <EmBreve onde={onde} porta={porta} />}</main>
        </div>

        <nav className="un-barra" aria-label="Setores">
          {naBarra.map((s) => <a key={s.id} {...doSetor(s.id)} aria-current={s.id === onde.setor || undefined}><Icone d={s.icone} /><span>{s.curto ?? s.nome}</span>{av[s.id] && <i aria-label={av[s.id]} />}</a>)}
          <button type="button" onClick={() => setMais(true)} aria-current={!naBarra.includes(setor) || undefined}><Icone d={IC.pontos} /><span>Mais</span></button>
        </nav>
        {mais && <Gaveta titulo="Mais" sub={papel} fechar={() => setMais(false)}>
          <div className="un-mais">{SETORES.slice(4).map((s) => <a key={s.id} {...doSetor(s.id)}><Icone d={s.icone} />{s.nome}</a>)}
            {porta === "franquia" && <button type="button" onClick={sair}><Icone d={IC.pessoa} />Sair</button>}</div>
        </Gaveta>}
      </div>
    </AreaContexto.Provider>
  );
}
