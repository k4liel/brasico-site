"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createClient } from "@/lib/supabase/client";
import { lerTema, ouvirTema, porTema, type Tema } from "@/lib/tema";
import { acertar, CASAS_DA_AREA, endereco, parteDe, setoresDe, type Onde, type Quem } from "@/lib/unidade/mapa";
import { semNomeDoSistema } from "@/lib/unidade/formato";
import type { Porta } from "@/lib/portas";
import type { PainelUnidade } from "@/lib/unidade/tipos";
import { MarcaBrasico } from "@/components/MarcaBrasico";
import { AreaContexto, montarLink, usePainel } from "./contexto";
import { Cabecalho, Gaveta, IC, Icone, Vazio } from "./ui";

// Área da unidade (21/12/2026): desenho "A · Trilho", escolhido pelo dono entre 3 prévias. Os setores ficam sempre à
// esquerda e as partes em abas no alto; no celular, os setores viram a barra de baixo. A mesma tela serve às duas portas
// (lib/portas.ts) e é igual nas duas; muda só o pé do trilho: na Brasico, o selo que abre o menu dela; no endereço do
// Cicchetti, o nome de quem entrou e o Sair.

const carregando = () => <div className="un-esq" aria-busy="true" aria-label="Carregando"><i /><i /><i /></div>;
type Baixar = () => Promise<{ default: ComponentType }>;
const PARTES: Record<string, Baixar> = {
  "dia/hoje": () => import("./dia/Hoje"),
  "dia/pendencias": () => import("./dia/Pendencias"),
  "vendas/resumo": () => import("./vendas/Resumo"),
  "vendas/garcons": () => import("./vendas/Garcons"),
  "vendas/produtos": () => import("./vendas/Produtos"),
  "estoque/contagem": () => import("./estoque/Contagem"),
  "estoque/itens": () => import("./estoque/Itens"),
  "estoque/compras": () => import("./estoque/Compras"),
  "estoque/perdas": () => import("./estoque/Perdas"),
  "estoque/cmv": () => import("./estoque/Cmv"),
  "equipe/escala": () => import("./equipe/Escala"),
  "casa/ficha": () => import("./casa/Ficha"),
  "dia/checklists": () => import("./dia/Checklists"),
  "equipe/pessoas": () => import("./equipe/Pessoas"),
  "equipe/rh-dp": () => import("./equipe/RhDp"),
  "equipe/desenvolvimento": () => import("./equipe/Desenvolvimento"),
  "equipe/acessos": () => import("./equipe/Acessos"),
  "casa/utensilios": () => import("./casa/Utensilios"),
  "casa/fornecedores": () => import("./casa/Fornecedores"),
  "documentos/modelos": () => import("./documentos/Modelos"),
  "documentos/franquia": () => import("./documentos/Franquia"),
};
// Sem internet, a parte que ainda não tinha sido aberta não baixa: o aviso fica no lugar dela e o resto da área continua
const TELAS = Object.fromEntries(Object.entries(PARTES).map(([id, baixar]) => [id, dynamic(() => baixar().catch(() => ({ default: () => <SemBaixar baixar={baixar} /> })), { loading: carregando })]));

function SemBaixar({ baixar }: { baixar: Baixar }) {
  const [Tela, setTela] = useState<ComponentType>();
  const [falhou, setFalhou] = useState(false);
  const tentar = useCallback(async (clicou = false) => {
    setFalhou(false);
    try { const m = await baixar(); setTela(() => m.default); }
    catch {
      setFalhou(true);
      // Com internet e mesmo assim não vem: o site mudou de versão, e só recarregando
      if (clicou && await fetch(location.pathname, { method: "HEAD", cache: "no-store" }).then((r) => r.ok, () => false)) location.reload();
    }
  }, [baixar]);
  useEffect(() => { const f = () => { tentar(); }; f(); addEventListener("online", f); return () => removeEventListener("online", f); }, [tentar]);
  if (Tela) return <Tela />;
  return falhou ? <Vazio titulo="Não deu para carregar agora."><button type="button" className="un-bt" onClick={() => tentar(true)}>Tentar de novo</button></Vazio> : carregando();
}
export const NOMES_PAPEL: Record<string, string> = { administrador: "Administrador", equipe_central: "Equipe central", franqueado: "Dono da franquia", gerente: "Gerente", funcionario: "Equipe da casa" };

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
  try { Object.keys(sessionStorage).filter((k) => k.startsWith("un-")).forEach((k) => sessionStorage.removeItem(k)); } catch {} // rascunho com dado de gente não fica para quem entrar depois
  location.href = "/entrar";
}

const abrirBrasico = () => dispatchEvent(new Event("brasico-menu")); // components/Topo.tsx

export default function Unidade({ porta, inicio, nome, quem }: { porta: Porta; inicio: Onde; nome: string; quem: Quem }) {
  const setores = useMemo(() => setoresDe(quem, porta), [quem, porta]);
  const [onde, setOnde] = useState(inicio);
  const [mais, setMais] = useState(false);
  const painel = usePainel(onde.casa);
  const casa = CASAS_DA_AREA[onde.casa];
  const setor = setores.find((s) => s.id === onde.setor)!, aba = parteDe(onde);
  const ultima = useRef<Record<string, string>>({}); // o setor abre na última parte vista
  ultima.current[onde.setor] = onde.parte;
  const rolar = useRef<number | null>(null);
  const aberta = useRef("");
  aberta.current = endereco(onde);

  const ir = useCallback((o: Onde) => {
    setMais(false);
    if (location.pathname === endereco(o)) return scrollTo(0, 0); // já está aqui: sem passo repetido no Voltar
    if (history.state?.unGaveta) history.replaceState({}, "", endereco(o)); // o toque veio de uma gaveta: o passo dela vira o da parte nova
    else {
      history.replaceState({ unRola: scrollY }, ""); // só dados nossos: o Next completa com os dele
      history.pushState({}, "", endereco(o));
    }
    rolar.current = 0;
    setOnde(o);
  }, []);
  useEffect(() => {
    // endereço incompleto ou antigo é corrigido sem criar um passo no Voltar
    if (location.pathname !== endereco(inicio)) history.replaceState({}, "", endereco(inicio));
    const voltar = () => { if (location.pathname === aberta.current) return; // só fechou uma gaveta
      setMais(false); const [, , c, s, p] = location.pathname.split("/"); rolar.current = history.state?.unRola ?? 0; setOnde(acertar(c || inicio.casa, s, p, setores)); };
    addEventListener("popstate", voltar);
    return () => removeEventListener("popstate", voltar);
  }, [inicio, setores]);
  // Com a parte aberta na tela, as outras vêm em segundo plano: na câmara fria ou na despensa, sem sinal, elas abrem
  useEffect(() => {
    let parou = false;
    const t = setTimeout(async () => { for (const s of setores) for (const p of s.partes) { if (parou) return; await PARTES[`${s.id}/${p.id}`]?.().catch(() => { parou = true; }); } }, 4000);
    return () => { parou = true; clearTimeout(t); };
  }, [setores]);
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

  const area = useMemo(() => ({ casa: onde.casa, porta, quem, painel, texto: (s: string) => (porta === "franquia" ? semNomeDoSistema(s) : s), link: montarLink(onde.casa, ir) }), [onde.casa, porta, quem, painel, ir]);
  const doSetor = (id: string) => area.link(id, ultima.current[id] ?? setores.find((s) => s.id === id)!.partes[0].id);
  const av = avisos(painel.dados);
  const papel = quem.papel === "funcionario" && quem.conta.length ? (quem.conta.includes("bar") ? "Chefe de bar" : "Chefe de cozinha") : NOMES_PAPEL[quem.papel] ?? "";
  const Tela = TELAS[`${onde.setor}/${onde.parte}`];
  const naBarra = setores.length > 5 ? setores.slice(0, 4) : setores;
  const resto = setores.slice(naBarra.length);

  return (
    <AreaContexto.Provider value={area}>
      <div className="un" data-porta={porta}>
        <a className="un-pular" href="#un-conteudo">Ir para o conteúdo</a>
        <aside className="un-trilho">
          <div className="un-logo"><span className="un-selo" role="img" aria-label={casa.nome} /><b>{casa.nome}</b><small>{casa.cidade}</small></div>
          <nav aria-label="Setores">{setores.map((s) => (
            <a key={s.id} className="un-setor" {...doSetor(s.id)} aria-current={s.id === onde.setor || undefined}><Icone d={s.icone} /><span>{s.nome}</span>{av[s.id] && <small>{av[s.id]}</small>}</a>
          ))}</nav>
          {porta === "brasico" && <button type="button" className="un-brasico" onClick={abrirBrasico} aria-haspopup="menu" title="Abrir o menu do Brasico"><MarcaBrasico formato="icone" altura={30} titulo="" /><span>Brasico</span></button>}
          {porta === "franquia" && <button type="button" className="un-quem" onClick={sair}><b>{nome || papel}</b>{nome && papel && <small>{papel}</small>}<span>Sair</span></button>}
        </aside>

        <div className="un-miolo">
          <div className="un-topo">
            <span className="un-selo un-cel" role="img" aria-label={casa.nome} />
            <div className="un-tit"><span>{casa.nome} {casa.cidade}</span><h1>{setor.nome}</h1></div>
            <BotaoTema />
            {porta === "brasico" && <button type="button" className="un-bt q un-cel un-brasico-c" onClick={abrirBrasico} aria-label="Abrir o menu do Brasico"><MarcaBrasico formato="icone" altura={28} titulo="" /></button>}
          </div>
          <nav className="un-abas" aria-label={`Partes de ${setor.nome}`}><div ref={abas}>{setor.partes.map((p) => (
            <a key={p.id} {...area.link(onde.setor, p.id)} aria-current={p.id === onde.parte ? "page" : undefined}>{p.nome}</a>
          ))}</div></nav>
          <main id="un-conteudo" tabIndex={-1} key={`${onde.setor}/${onde.parte}`} data-parte={`${onde.setor}/${onde.parte}`}>{Tela ? <Tela /> : <><Cabecalho titulo={aba.nome} texto={aba.frase} /><Vazio titulo="Esta parte ainda não abriu." /></>}</main>
        </div>

        <nav className="un-barra" aria-label="Setores">
          {naBarra.map((s) => <a key={s.id} {...doSetor(s.id)} aria-current={s.id === onde.setor || undefined}><Icone d={s.icone} /><span>{s.curto ?? s.nome}</span>{av[s.id] && <i aria-label={av[s.id]} />}</a>)}
          {(resto.length > 0 || porta === "franquia") && <button type="button" onClick={() => setMais(true)} aria-current={!naBarra.includes(setor) || undefined}><Icone d={IC.pontos} /><span>Mais</span></button>}
        </nav>
        {mais && <Gaveta titulo="Mais" sub={papel} fechar={() => setMais(false)}>
          <div className="un-mais">{resto.map((s) => <a key={s.id} {...doSetor(s.id)}><Icone d={s.icone} />{s.nome}</a>)}
            {porta === "franquia" && <button type="button" onClick={sair}><Icone d={IC.pessoa} />Sair</button>}</div>
        </Gaveta>}
      </div>
    </AreaContexto.Provider>
  );
}
