"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { caminhoOperacao } from "@/lib/operacaoLocais";
import { ouvirTema, porTema } from "@/lib/tema";

const OPERACAO = ["compras", "precos", "fichas", "cardapios", "estoque", "producao", "producao-estoque", "precificacao", "avaliacoes"];
// Fiscal e Contábil: a página Fiscal (/receita), as Notas fiscais (15/11/2026, pedido do dono; as notas saíram de Operação)
// e as Skills contábeis (25/11/2026); Certificados digitais entrou aqui em 27/11/2026 (pedido do dono)
const FISCAL = ["receita", "gastos", "notas", "skills", "certificados"];
const RH = ["esocial", "escala"];
// Hotéis e restaurantes (22/11/2026, pedido do dono): uma página por hotel (/hoteis/<id>, tabela hoteis).
// Os cardápios saíram daqui em 25/11/2026: página Menus (/cardapios, lib/restaurantes.ts), com todas as casas.
const HOTEIS = [
  { id: "filha-da-lua", nome: "Filha da Lua", icone: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /> },
  { id: "sempre-vivo", nome: "Sempre Vivo", icone: <path d="M12 21c0-6 0-9 5-13-6 0-9 3-9 7M12 21c0-4-1-6-5-8 3-.5 5 1 5 3" /> },
];
// Restaurantes com área própria (16/12/2026, pedido do dono): João Pessoa, criada pela Camila com o Claude dela
const RESTAURANTES = [
  { id: "joao-pessoa", nome: "João Pessoa", icone: <path d="M7 3v7a2.5 2.5 0 0 1-5 0V3M4.5 12.5V21M18 3c-2.5 1.5-4 4.5-4 8h4M18 3v18" transform="translate(2 0)" /> },
];

// `discreto`: sem a barra de cima (área da unidade). O menu é o mesmo e abre pelo evento "brasico-menu", do selo no canto da tela.
export default function Topo({ email, ativo, discreto }: { email: string; discreto?: boolean; ativo?: `unidade:${string}` | "projetos" | "brainstorm" | "whatsapp" | "vendas" | "esocial" | "escala" | "receita" | "gastos" | "certificados" | "integracoes" | "avaliacoes" | "skills" | "conectar" | "usuarios" | "notas" | "precos" | "compras" | "fichas" | "estoque" | "producao" | "producao-estoque" | `hotel:${string}` | `ophotel:${string}` | "cardapios" | "precificacao" | "casas" }) {
  const [tema, setTema] = useState<"light" | "dark">("dark");
  useEffect(() => {
    setTema(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    return ouvirTema(setTema); // a área da unidade tem o próprio botão
  }, []);
  // Troca o tema com um círculo que se abre a partir do botão
  function trocarTema(e: React.MouseEvent<HTMLButtonElement>) {
    const t = tema === "dark" ? "light" : "dark";
    const aplicar = () => porTema(t); // lib/tema.ts guarda, aplica e avisa
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    const semMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || semMovimento) return aplicar();

    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const raio = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const vt = doc.startViewTransition(() => flushSync(aplicar));
    vt.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${raio}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" }
      );
    });
  }

  async function sair() {
    await createClient().auth.signOut();
    try { Object.keys(sessionStorage).filter((k) => k.startsWith("un-")).forEach((k) => sessionStorage.removeItem(k)); } catch {} // rascunho com dado de gente não fica para quem entrar depois
    window.location.href = "/login";
  }

  // Menu lateral retrátil (computador e celular)
  const [aberto, setAberto] = useState(false);
  const deOnde = useRef<Element | null>(null); // o foco volta para o botão que abriu
  useEffect(() => {
    if (!discreto) return;
    const f = () => { deOnde.current = document.activeElement; setAberto(true); };
    addEventListener("brasico-menu", f);
    return () => removeEventListener("brasico-menu", f);
  }, [discreto]);
  useEffect(() => { if (!aberto) { (deOnde.current as HTMLElement | null)?.focus?.(); deOnde.current = null; } }, [aberto]);
  // Operação começa fechada, a não ser quando a página aberta é uma das dela
  const [opAberta, setOpAberta] = useState(OPERACAO.includes(ativo ?? ""));
  const [fiscalAberta, setFiscalAberta] = useState(FISCAL.includes(ativo ?? ""));
  const [rhAberta, setRhAberta] = useState(RH.includes(ativo ?? ""));
  const [hotAberta, setHotAberta] = useState(/^((op)?hotel|unidade):/.test(ativo ?? ""));
  // cada hotel abre e fecha (Gestão e Operação dentro); começa aberto o da página atual
  const hotelAtual = (ativo ?? "").replace(/^((op)?hotel|unidade):/, "").split("/")[0];
  const [hotelAberto, setHotelAberto] = useState<Record<string, boolean>>({ [hotelAtual]: true });
  const primeiro = useRef<HTMLAnchorElement | null>(null);
  useEffect(() => {
    if (!aberto) return;
    primeiro.current?.focus();
    const f = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [aberto]);

  // Áreas que a pessoa vê no menu (usuario_areas; null = todas, como os sócios). Até chegar, nada aparece.
  const [areas, setAreas] = useState<string[] | null | undefined>(undefined);
  useEffect(() => {
    createClient().rpc("minhas_areas").then(({ data, error }) => setAreas(error ? null : ((data as string[] | null) ?? null)));
  }, []);
  const ve = (a: string) => areas === null || (areas !== undefined && areas.includes(a));
  // telas de cada Operação (subpáginas no menu; operacao_menu em supabase/acessos_registro.sql)
  const [telasOp, setTelasOp] = useState<Record<string, { slug: string; titulo: string; rascunho: boolean }[]>>({});
  const temOp = [...HOTEIS, ...RESTAURANTES].some((h) => ve(opArea(h.id)));
  useEffect(() => {
    if (!temOp) return;
    createClient().rpc("operacao_menu").then(({ data }) => setTelasOp((data as typeof telasOp) ?? {}));
  }, [temOp]);

  const inicial = (email || "?").trim().charAt(0).toUpperCase();

  return (
    <>
      {!discreto && <header className="topo">
        <button
          className={aberto ? "menu-botao aberto" : "menu-botao"}
          onClick={() => setAberto((a) => !a)}
          aria-label={aberto ? "Fechar menu" : "Abrir menu"}
          aria-expanded={aberto}
          aria-controls="menu-lateral"
        >
          <span /><span /><span />
        </button>
        <a className="marca" href="/">Brasico</a>
      </header>}

      <div className={aberto ? "menu-fundo on" : "menu-fundo"} onClick={() => setAberto(false)} aria-hidden="true" />
      <aside id="menu-lateral" className={aberto ? "menu-lateral aberto" : "menu-lateral"} aria-hidden={!aberto} aria-label="Menu">
        <div className="menu-cabeca">
          <a className="marca" href="/" tabIndex={aberto ? 0 : -1}>Brasico</a>
          <button className="fechar" onClick={() => setAberto(false)} aria-label="Fechar menu" tabIndex={aberto ? 0 : -1}>×</button>
        </div>

        {/* A lista rola sozinha: a marca em cima e a conta embaixo ficam presas */}
        <nav className="menu-nav">
          {ve("projetos") && <Item ref={primeiro} href="/" on={ativo === "projetos"} vis={aberto} icone={I.projetos}>Projetos</Item>}
          {ve("brainstorm") && <Item href="/brainstorm" on={ativo === "brainstorm"} vis={aberto} icone={I.brainstorm}>Brainstorm</Item>}
          {ve("whatsapp") && <Item href="/whatsapp" on={ativo === "whatsapp"} vis={aberto} icone={I.whatsapp}>WhatsApp</Item>}

          {/* Casas (20/12/2026, pedido do dono): tudo de cada casa num lugar só; por enquanto só os administradores (sem linha em usuario_areas) */}
          {areas === null && <Item href="/casas" on={ativo === "casas"} vis={aberto} icone={I.casas}>Casas</Item>}
          {ve("totvs") && <Item href="/vendas" on={ativo === "vendas"} vis={aberto} icone={I.vendas}>Vendas · TOTVS</Item>}
          {ve("rh") && (<>
            {/* RH: um item que abre e fecha (começa fechado), com o RH · eSocial e a Escala dentro */}
            <Pasta id="menu-rh" on={RH.includes(ativo ?? "")} aberta={rhAberta} alternar={() => setRhAberta((o) => !o)} vis={aberto} icone={I.rh}>RH</Pasta>
            <div id="menu-rh" className={rhAberta ? "menu-sub aberto" : "menu-sub"}><div>
              <Item href="/esocial" on={ativo === "esocial"} vis={aberto && rhAberta} icone={I.rh}>RH · eSocial</Item>
              <Item href="/escala" on={ativo === "escala"} vis={aberto && rhAberta} icone={I.escala}>Escala</Item>
            </div></div>
          </>)}
          {(ve("receita") || ve("operacao") || ve("certificados")) && (<>
            <Pasta id="menu-fiscal" on={FISCAL.includes(ativo ?? "")} aberta={fiscalAberta} alternar={() => setFiscalAberta((o) => !o)} vis={aberto} icone={I.receita}>Fiscal e Contábil</Pasta>
            <div id="menu-fiscal" className={fiscalAberta ? "menu-sub aberto" : "menu-sub"}><div>
              {ve("receita") && <Item href="/receita" on={ativo === "receita"} vis={aberto && fiscalAberta} icone={I.receita}>Fiscal</Item>}
              {/* Gastos com o SERPRO (13/12/2026): quanto já foi gasto e quanto está sendo gasto, ao vivo */}
              {ve("receita") && <Item href="/receita/gastos" on={ativo === "gastos"} vis={aberto && fiscalAberta} icone={I.gastos}>Gastos SERPRO</Item>}
              {ve("operacao") && <Item href="/notas" on={ativo === "notas"} vis={aberto && fiscalAberta} icone={I.notas}>Notas fiscais</Item>}
              {/* Skills contábeis: a Biblioteca PRO de prompts (25/11/2026); só os sócios (sem linha em usuario_areas) */}
              {areas === null && <Item href="/skills" on={ativo === "skills"} vis={aberto && fiscalAberta} icone={I.skills}>Skills contábeis</Item>}
              {ve("certificados") && <Item href="/certificados" on={ativo === "certificados"} vis={aberto && fiscalAberta} icone={I.certificados}>Certificados digitais</Item>}
            </div></div>
          </>)}

          {/* Hotéis e restaurantes → cada hotel → Gestão (dados do PMS, /hoteis/<id>) e Operação (área de criação, /hoteis/<id>/operacao);
              os cardápios ficam na página Menus (/cardapios) */}
          {(ve("hoteis") || temOp) && (<>
            <Pasta id="menu-hoteis" on={/^((op)?hotel|unidade):/.test(ativo ?? "")} aberta={hotAberta} alternar={() => setHotAberta((o) => !o)} vis={aberto} icone={I.hoteis}>Hotels &amp; Restaurants</Pasta>
            <div id="menu-hoteis" className={hotAberta ? "menu-sub aberto" : "menu-sub"}><div>
              {HOTEIS.filter((h) => ve("hoteis") || ve(opArea(h.id))).map((h) => {
                const vis = aberto && hotAberta;
                const ab = !!hotelAberto[h.id];
                return (
                  <div key={h.id} className="menu-hotel">
                    <Pasta id={`menu-hotel-${h.id}`} on={hotelAtual === h.id} aberta={ab} alternar={() => setHotelAberto((o) => ({ ...o, [h.id]: !o[h.id] }))} vis={vis} icone={h.icone}>{h.nome}</Pasta>
                    <div id={`menu-hotel-${h.id}`} className={ab ? "menu-sub aberto" : "menu-sub"}><div>
                      {ve("hoteis") && <Item href={`/hoteis/${h.id}`} on={ativo === `hotel:${h.id}`} vis={vis && ab} icone={I.gestao}>Gestão</Item>}
                      {ve(opArea(h.id)) && <Item href={`/hoteis/${h.id}/operacao`} on={ativo === `ophotel:${h.id}`} vis={vis && ab} icone={I.ophoteis}>Operação</Item>}
                      {/* subpáginas da Operação: cada tela criada lá dentro (CRM, governança…) */}
                      {ve(opArea(h.id)) && (telasOp[h.id] ?? []).length > 0 && (
                        <div className="menu-subpaginas">
                          {(telasOp[h.id] ?? []).map((t) => (
                            <Item key={t.slug} href={`/hoteis/${h.id}/operacao/${t.slug}${t.rascunho ? "?rascunho=1" : ""}`} on={ativo === `ophotel:${h.id}/${t.slug}`} vis={vis && ab} icone={I.tela}>{t.titulo}</Item>
                          ))}
                        </div>
                      )}
                    </div></div>
                  </div>
                );
              })}
              {/* restaurantes: uma pasta com a página inicial da área e as páginas criadas lá dentro */}
              {RESTAURANTES.filter((r) => ve(opArea(r.id))).map((r) => {
                // Administradores: um item só. Tudo da casa, inclusive o que a Camila criou, está na área da unidade (21/12/2026, pedido do dono)
                if (areas === null) return <Item key={r.id} href={`/unidade/${r.id}`} on={ativo === `unidade:${r.id}`} vis={aberto && hotAberta} icone={r.icone}>{r.nome}</Item>;
                const vis = aberto && hotAberta;
                const ab = !!hotelAberto[r.id];
                return (
                  <div key={r.id} className="menu-hotel">
                    <Pasta id={`menu-hotel-${r.id}`} on={hotelAtual === r.id} aberta={ab} alternar={() => setHotelAberto((o) => ({ ...o, [r.id]: !o[r.id] }))} vis={vis} icone={r.icone}>{r.nome}</Pasta>
                    <div id={`menu-hotel-${r.id}`} className={ab ? "menu-sub aberto" : "menu-sub"}><div>
                      <Item href={caminhoOperacao(r.id)} on={ativo === `ophotel:${r.id}`} vis={vis && ab} icone={I.ophoteis}>Início</Item>
                      {(telasOp[r.id] ?? []).map((t) => (
                        <Item key={t.slug} href={`${caminhoOperacao(r.id, t.slug)}${t.rascunho ? "?rascunho=1" : ""}`} on={ativo === `ophotel:${r.id}/${t.slug}`} vis={vis && ab} icone={I.tela}>{t.titulo}</Item>
                      ))}
                    </div></div>
                  </div>
                );
              })}
            </div></div>
          </>)}
          {/* Operação: compras, índice de preços, fichas, menus e câmara fria. Menus (todas as casas: editar na tela, PDFs para
              imprimir e o link público) entrou aqui em 27/11/2026, pedido do dono; quem só tem a área de hotéis também vê */}
          {(ve("operacao") || ve("hoteis") || ve("camara_fria")) && (<>
            <Pasta id="menu-operacao" on={OPERACAO.includes(ativo ?? "")} aberta={opAberta} alternar={() => setOpAberta((o) => !o)} vis={aberto} icone={I.operacao}>Operação</Pasta>
            <div id="menu-operacao" className={opAberta ? "menu-sub aberto" : "menu-sub"}><div>
              {ve("operacao") && <Item href="/compras" on={ativo === "compras"} vis={aberto && opAberta} icone={I.compras}>Compras</Item>}
              {ve("operacao") && <Item href="/precos" on={ativo === "precos"} vis={aberto && opAberta} icone={I.precos}>Índice de preços</Item>}
              {ve("operacao") && <Item href="/fichas" on={ativo === "fichas"} vis={aberto && opAberta} icone={I.fichas}>Fichas técnicas</Item>}
              <Item href="/cardapios" on={ativo === "cardapios"} vis={aberto && opAberta} icone={I.cardapios}>Menus</Item>
              {(ve("operacao") || ve("camara_fria")) && <Item href="/estoque" on={ativo === "estoque"} vis={aberto && opAberta} icone={I.estoque}>Produção · Câmara fria</Item>}
              {/* Produção · Estoque (21/12/2026, pedido do dono): a contagem do que está guardado na produção do Sempre Vivo; mesma área da Câmara fria */}
              {(ve("operacao") || ve("camara_fria")) && <Item href="/producao/estoque" on={ativo === "producao-estoque"} vis={aberto && opAberta} icone={I.producaoEstoque}>Produção · Estoque</Item>}
              {/* Avaliações de todas as casas (Google, Tripadvisor, Booking, Expedia; 24/11/2026); dentro de Operação desde 14/12/2026, pedido do dono */}
              {ve("hoteis") && <Item href="/avaliacoes" on={ativo === "avaliacoes"} vis={aberto && opAberta} icone={I.avaliacoes}>Avaliações</Item>}
              {/* Precificação (vinhos e doses): dentro de Operação desde 14/12/2026, pedido do dono; só os admins (sem linha em usuario_areas) */}
              {areas === null && <Item href="/precificacao/vinhos" on={ativo === "precificacao"} vis={aberto && opAberta} icone={I.precificacao}>Precificação</Item>}
            </div></div>
          </>)}

          {ve("integracoes") && <Item href="/integracoes" on={ativo === "integracoes"} vis={aberto} icone={I.integracoes}>Integrações</Item>}
          {/* Usuários e o Claude de cada um numa página só (15/11/2026) */}
          {(ve("usuarios") || ve("conectar")) && <Item href="/usuarios" on={ativo === "usuarios" || ativo === "conectar"} vis={aberto} icone={I.usuarios}>Usuários</Item>}
        </nav>

        <div className="menu-rodape">
          <div className="menu-tema">
            <span>{tema === "dark" ? "Modo escuro" : "Modo claro"}</span>
            <button
              className={tema === "dark" ? "tema-switch escuro" : "tema-switch"}
              onClick={trocarTema}
              role="switch"
              aria-checked={tema === "dark"}
              title={tema === "dark" ? "Modo claro" : "Modo escuro"}
              aria-label="Modo escuro"
              tabIndex={aberto ? 0 : -1}
            >
              <span className="tema-estrelas" aria-hidden>
                <i /><i /><i /><i />
              </span>
              <span className="tema-nuvens" aria-hidden>
                <i /><i />
              </span>
              <span className="tema-bola" aria-hidden>
                <span className="tema-sol" />
                <span className="tema-lua">
                  <i /><i /><i />
                </span>
              </span>
            </button>
          </div>
          <div className="menu-conta">
            <span className="menu-avatar" aria-hidden="true">{inicial}</span>
            <span className="menu-email" title={email}>{email}</span>
            <button className="menu-sair" onClick={sair} tabIndex={aberto ? 0 : -1}>Sair</button>
          </div>
        </div>
      </aside>
    </>
  );
}

// Ícones do menu (traço fino, 24×24)
const I = {
  projetos: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  brainstorm: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2V16h5v-.2c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z" /></>,
  whatsapp: <path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4.1A8 8 0 1 1 20 11.5Z" />,
  casas: <><path d="M4.5 12v8h15v-8M3 8l2-4h14l2 4a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Z" /><path d="M10 20v-4.5h4V20" /></>,
  vendas: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  rh: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  escala: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4M7 13h4M7 17h4M14 13h3M14 17h3" /></>,
  receita: <path d="M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18M12 3l9 5H3Z" />,
  gastos: <path d="M4 19V5M4 19h16M8 15l3.5-4 3 2.5L20 7" />,
  hoteis: <><path d="M3 21V9l9-5 9 5v12" /><path d="M9 21v-6h6v6M3 21h18" /></>,
  cardapios: <><path d="M6 3h10a2 2 0 0 1 2 2v16l-3-2-3 2-3-2-3 2V5a2 2 0 0 1 2-2Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  tela: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 9h16" /></>,
  precos: <path d="M3 17l5-5 4 4 8-8M15 8h5v5" />,
  precificacao: <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9Z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
  vinho: <><path d="M8 3h8l-.5 6a3.5 3.5 0 0 1-7 0Z" /><path d="M12 12.5V20M8.5 21h7" /></>,
  gestao: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  ophoteis: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M17.5 14v7M14 17.5h7" /></>,
  operacao: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 4v5M16 4v5" /></>,
  notas: <><path d="M6 3h9l4 4v14l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21V4a1 1 0 0 1 1-1Z" /><path d="M9 9h6M9 13h6" /></>,
  compras: <><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></>,
  fichas: <><path d="M6 3h12v18H6z" /><path d="M9 7h6M9 11h6M9 15h4" /></>,
  estoque: <path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9" />,
  producaoEstoque: <><path d="M4 8l8-4 8 4v9l-8 4-8-4Z" /><path d="M4 8l8 4 8-4M12 12v9" /></>,
  skills: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5ZM9 8h7M9 11.5h5" /></>,
  avaliacoes: <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9Z" />,
  integracoes: <><circle cx="12" cy="12" r="2.6" /><circle cx="4.5" cy="5.5" r="1.8" /><circle cx="19.5" cy="5.5" r="1.8" /><circle cx="4.5" cy="18.5" r="1.8" /><circle cx="19.5" cy="18.5" r="1.8" /><path d="M6 7l4 3.3M18 7l-4 3.3M6 17l4-3.3M18 17l-4-3.3" /></>,
  certificados: <><circle cx="12" cy="9" r="5" /><path d="M9 13.5 8 21l4-2 4 2-1-7.5" /></>,
  usuarios: <><rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  conectar: <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><path d="M16 4.5a3 3 0 0 1 0 6M17.5 14.2A5 5 0 0 1 20.5 19" /></>,
};

function Icone({ d }: { d: React.ReactNode }) {
  return (
    <span className="menu-icone" aria-hidden="true">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
    </span>
  );
}

const opArea = (hotel: string) => `op_${hotel.replace(/-/g, "_")}`;

function Item({ href, on, vis, icone, children, ref }: {
  href: string; on: boolean; vis: boolean; icone: React.ReactNode; children: React.ReactNode; ref?: React.Ref<HTMLAnchorElement>;
}) {
  return (
    <a ref={ref} className={on ? "menu-item ativo" : "menu-item"} href={href} tabIndex={vis ? 0 : -1} aria-current={on ? "page" : undefined}>
      <Icone d={icone} />
      <span className="menu-texto">{children}</span>
    </a>
  );
}

function Pasta({ id, on, aberta, alternar, vis, icone, children }: {
  id: string; on: boolean; aberta: boolean; alternar: () => void; vis: boolean; icone: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <button className={on ? "menu-item menu-pasta ativo-grupo" : "menu-item menu-pasta"} onClick={alternar}
      aria-expanded={aberta} aria-controls={id} tabIndex={vis ? 0 : -1}>
      <Icone d={icone} />
      <span className="menu-texto">{children}</span>
      <span className={aberta ? "menu-pasta-seta aberta" : "menu-pasta-seta"} aria-hidden="true" />
    </button>
  );
}
