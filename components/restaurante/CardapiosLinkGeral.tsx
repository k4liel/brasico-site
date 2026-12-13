"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MENUS_GERAL_SLUG, MENUS_URL } from "@/lib/menusLink";
import { baixar, qrPdf, qrPng, qrSvg } from "@/lib/menusQr";

// Link geral com os menus de todas as casas (/menus/<código>), gerenciado na página Menus (13/12/2026, pedido do
// dono: "eu deveria conseguir gerenciar essa parte, onde aparece todos os menus, essa área pública").
// Endereço curto e fixo: menus.brasico.com.br (13/12/2026; lib/menusLink.ts). Ver, copiar e abrir; desligar/ligar
// (sem "gerar novo": o endereço é sempre o mesmo); escolher quais casas entram e a
// ordem das abas; pausar/ativar cada menu (pausado sai do link da casa e do link geral, fica só aqui, marcado).
// Dados de `cardapios_geral_dados()` (null para quem não gerencia: o painel nem aparece).

export type GeralMenu = { id: string; codigo: string; titulo: string; situacao: "ativo" | "pausado" };
export type GeralCasa = { workspace_id: string; chave: string; nome: string; ordem: number; no_link: boolean; instagram?: string | null; menus: GeralMenu[] };
export type GeralDados = { link: { slug: string; nome: string; ativo: boolean; criado_em: string } | null; casas: GeralCasa[] };

export default function CardapiosLinkGeral({ dados, supabase, recarregar, origem }: { dados: GeralDados; supabase: SupabaseClient; recarregar: () => void; origem: string }) {
  const [aberto, setAberto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [mexendo, setMexendo] = useState(false);
  const [qr, setQr] = useState(false);
  const link = dados.link;
  const fixo = link?.slug === MENUS_GERAL_SLUG;
  const url = !link ? "" : fixo ? MENUS_URL : `${origem}/menus/${link.slug}`;
  const mostrar = !link ? "" : fixo ? MENUS_URL.replace("https://", "") : url || `/menus/${link.slug}`;

  const casasNoLink = dados.casas.filter((c) => c.no_link);
  const menusNoLink = casasNoLink.reduce((n, c) => n + c.menus.filter((m) => m.situacao === "ativo").length, 0);

  async function rodar(fn: string, args: Record<string, unknown>) {
    setMexendo(true);
    const { error } = await supabase.rpc(fn, args);
    setMexendo(false);
    if (error) {
      alert(error.message);
      return false;
    }
    recarregar();
    return true;
  }
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      prompt("Copie o link:", url);
    }
  }
  function gerar() {
    if (link && !confirm(`Trocar para o endereço ${MENUS_URL.replace("https://", "")}? O link atual para de abrir na hora.`)) return;
    rodar("cardapios_geral_gerar", {});
  }
  function ligar(ligado: boolean) {
    if (!ligado && !confirm("Desligar o link com todas as casas? Ninguém consegue abrir até você ligar de novo.")) return;
    rodar("cardapios_geral_ligar", { p_ligado: ligado });
  }
  function casa(c: GeralCasa) {
    if (c.no_link && !confirm(`Tirar ${c.nome} do link com todas as casas? A aba dela some da página pública (o link da própria casa continua).`)) return;
    rodar("cardapios_geral_casa", { p_ws: c.workspace_id, p_no_link: !c.no_link });
  }
  function instagram(c: GeralCasa, valor: string) {
    const novo = valor.trim().replace(/^@/, "");
    if (novo === (c.instagram ?? "")) return;
    rodar("cardapios_geral_instagram", { p_ws: c.workspace_id, p_instagram: novo });
  }
  function menu(m: GeralMenu) {
    const pausar = m.situacao === "ativo";
    if (pausar && !confirm(`Pausar "${m.titulo}"? Ele sai do link da casa e do link com todas as casas. Continua na página Menus, marcado como pausado.`)) return;
    rodar("cardapios_impresso_situacao", { p_id: m.id, p_situacao: pausar ? "pausado" : "ativo" });
  }

  return (
    <section className={`rc-link rc-geral${link?.ativo ? "" : " desligado"}`} aria-label="Link com todas as casas">
      <div className="rc-link-texto">
        <span className="rc-link-titulo">
          <span className={`rc-ponto${link?.ativo ? " on" : ""}`} aria-hidden="true" />
          {!link ? "Sem link com todas as casas" : link.ativo ? "Link com todas as casas" : "Link com todas as casas desligado"}
        </span>
        <span className="rc-link-desc">
          {!link
            ? "Uma página pública só, com os menus de todas as casas em abas. Ligue o endereço para mandar à equipe e aos clientes."
            : link.ativo
              ? `Uma página pública com os menus de todas as casas, em abas: hoje ${menusNoLink} ${menusNoLink === 1 ? "menu" : "menus"} de ${casasNoLink.length} ${casasNoLink.length === 1 ? "casa" : "casas"}. Sem login; o endereço é sempre o mesmo.`
              : "Ninguém consegue abrir agora. Ligue de novo para voltar a funcionar no mesmo endereço."}
        </span>
        {link && <code className="rc-url">{mostrar}</code>}
      </div>
      <div className="rc-link-acoes">
        {!link ? (
          <button type="button" className="rc-botao forte" onClick={gerar} disabled={mexendo}>Ligar o link</button>
        ) : link.ativo ? (
          <>
            <button type="button" className="rc-botao forte" onClick={copiar}>{copiado ? "Copiado ✓" : "Copiar link"}</button>
            <a className="rc-botao" href={fixo ? MENUS_URL : `/menus/${link.slug}`} target="_blank" rel="noreferrer">Abrir a página</a>
            <button type="button" className="rc-botao" onClick={() => setQr(true)}>QR Code</button>
            <details className="rc-mais">
              <summary className="rc-botao">Mais</summary>
              <div>
                {!fixo && <button type="button" onClick={gerar} disabled={mexendo}>Trocar para o endereço curto (derruba o atual)</button>}
                <button type="button" onClick={() => ligar(false)} disabled={mexendo}>Desligar o link</button>
              </div>
            </details>
          </>
        ) : (
          <button type="button" className="rc-botao forte" onClick={() => ligar(true)} disabled={mexendo}>Ligar o link</button>
        )}
      </div>

      {qr && link && <JanelaQr url={url} endereco={mostrar} fechar={() => setQr(false)} />}

      <div className="rc-geral-corpo">
        <button type="button" className="rc-geral-abrir" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
          <span className="rc-geral-seta" aria-hidden="true">{aberto ? "▾" : "▸"}</span>
          O que aparece no link
          <span className="rc-geral-dica">casas, ordem das abas e menus pausados</span>
        </button>
        {aberto && (
          <ol className="rc-geral-casas">
            {dados.casas.map((c, idx) => {
              const ativos = c.menus.filter((m) => m.situacao === "ativo").length;
              return (
                <li key={c.workspace_id} className={`rc-geral-casa${c.no_link ? "" : " fora"}`}>
                  <div className="rc-geral-casa-cab">
                    <span className="rc-geral-ordem">
                      <button type="button" aria-label={`Subir ${c.nome}`} title="Subir a aba" disabled={mexendo || idx === 0} onClick={() => rodar("cardapios_geral_mover", { p_ws: c.workspace_id, p_direcao: -1 })}>↑</button>
                      <button type="button" aria-label={`Descer ${c.nome}`} title="Descer a aba" disabled={mexendo || idx === dados.casas.length - 1} onClick={() => rodar("cardapios_geral_mover", { p_ws: c.workspace_id, p_direcao: 1 })}>↓</button>
                    </span>
                    <b>{c.nome}</b>
                    <span className="rc-geral-conta">{c.no_link ? `${ativos} de ${c.menus.length} no link` : "fora do link"}</span>
                    <button type="button" role="switch" aria-checked={c.no_link} className={`rc-chave${c.no_link ? " on" : ""}`} onClick={() => casa(c)} disabled={mexendo}>
                      <span aria-hidden="true" />
                      {c.no_link ? "No link" : "Fora"}
                    </button>
                  </div>
                  <label className="rc-geral-insta">
                    <span>Instagram</span>
                    <i aria-hidden="true">@</i>
                    <input
                      key={c.instagram ?? ""}
                      defaultValue={c.instagram ?? ""}
                      placeholder="perfil da casa (aparece na página pública)"
                      spellCheck={false}
                      autoCapitalize="off"
                      disabled={mexendo}
                      onBlur={(e) => instagram(c, e.currentTarget.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    />
                    {c.instagram && <a href={`https://www.instagram.com/${c.instagram}/`} target="_blank" rel="noopener noreferrer">abrir</a>}
                  </label>
                  {c.menus.length === 0 ? (
                    <span className="rc-geral-sem">Nenhum menu nesta casa ainda.</span>
                  ) : (
                    <div className="rc-geral-menus">
                      {c.menus.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          className={`rc-geral-menu${m.situacao === "pausado" ? " pausado" : ""}`}
                          onClick={() => menu(m)}
                          disabled={mexendo}
                          title={m.situacao === "pausado" ? "Pausado: clique para ativar" : "Ativo: clique para pausar"}
                        >
                          <span aria-hidden="true">{m.situacao === "pausado" ? "❚❚" : "✓"}</span>
                          {m.titulo}
                          {m.situacao === "pausado" && <em>pausado</em>}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

// QR Code do link: na tela e para baixar em PDF (folha A4 para imprimir ou mandar) ou imagem
function JanelaQr({ url, endereco, fechar }: { url: string; endereco: string; fechar: () => void }) {
  const [svg, setSvg] = useState("");
  const [gerando, setGerando] = useState(false);
  useEffect(() => {
    qrSvg(url).then(setSvg);
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [url, fechar]);
  async function pdf() {
    setGerando(true);
    try {
      baixar(await qrPdf(url, endereco), "menus-qr-code.pdf", "application/pdf");
    } finally {
      setGerando(false);
    }
  }
  async function png() {
    baixar(await qrPng(url), "menus-qr-code.png", "image/png");
  }
  return (
    <div className="rc-qr-fundo" onClick={fechar}>
      <div className="rc-qr" role="dialog" aria-modal="true" aria-label="QR Code do link com todas as casas" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="rc-qr-fechar" aria-label="Fechar" onClick={fechar}>×</button>
        <span className="rc-olho">Todas as casas</span>
        <b className="rc-qr-titulo">QR Code dos menus</b>
        <span className="rc-qr-desc">Quem apontar a câmera do celular abre direto a página com os menus.</span>
        <div className="rc-qr-img" dangerouslySetInnerHTML={{ __html: svg }} />
        <code className="rc-qr-url">{endereco}</code>
        <div className="rc-qr-acoes">
          <button type="button" className="rc-botao forte" onClick={pdf} disabled={gerando}>{gerando ? "Gerando…" : "Baixar PDF"}</button>
          <button type="button" className="rc-botao" onClick={png}>Baixar imagem</button>
        </div>
      </div>
    </div>
  );
}
