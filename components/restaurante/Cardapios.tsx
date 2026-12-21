"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import Topo from "../Topo";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RESTAURANTES } from "@/lib/restaurantes";
import { useCasasOcultas, casaOculta } from "@/lib/casasOcultas";
import CardapiosLinkGeral, { type GeralDados } from "./CardapiosLinkGeral";

// Página Menus (/cardapios/<casa>, 25/11/2026): uma aba por casa no topo; a casa sem projeto ainda não tem menus.
// Só os PDFs (02/12/2026, pedido do dono: "tire essa opção de editar dos menus, somente os PDFs"): a parte
// "Editar na tela" (menus vivos, cardapios_vivos + VisorMenu) saiu da página; as tabelas ficam guardadas.
// Os PDFs (cardapios_impressos) e o link público (/menus/<código>) que a equipe e o marketing usam para baixar
// sempre a versão atual. Quando um menu muda, o Claude troca `arquivo`; o link continua o mesmo.
// Os pausados aparecem marcados e ficam fora do link.
// No topo, o link geral com os menus de todas as casas (CardapiosLinkGeral) e, em cada cartão, Pausar/Ativar,
// só para quem gerencia (13/12/2026; `cardapios_geral_dados` devolve null para os outros).

type Impresso = {
  id: string; codigo: string; menu_codigo: string | null; menu_versao: number | null; titulo: string; descricao: string; formato: string;
  paginas: number | null; arquivo: string; situacao: "ativo" | "pausado"; ordem: number; atualizado_em: string;
};
type LinkPub = { slug: string; nome: string; ativo: boolean; criado_em: string };

const data = (s: string) => new Date(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

function capaDe(projeto: string, arquivo: string) {
  const i = arquivo.lastIndexOf("/");
  const pasta = i >= 0 ? arquivo.slice(0, i + 1) : "";
  return `/api/arquivo/${projeto}/${pasta}capas/${arquivo.slice(i + 1)}.jpg`;
}

// `previa`: dados de exemplo, sem ler o banco (para conferir o visual)
export type PreviaCardapios = { impressos: Impresso[]; link: LinkPub | null; geral?: GeralDados | null };

export default function Cardapios({ casa, nome, projeto, userEmail, previa }: { casa: string; nome: string; projeto: string | null; userEmail: string; previa?: PreviaCardapios }) {
  const supabase = useRef(createClient()).current;
  const router = useRouter();
  const ocultas = useCasasOcultas(supabase);
  useEffect(() => { if (casaOculta(ocultas, casa)) router.replace("/cardapios"); }, [ocultas, casa, router]);
  const [carregado, setCarregado] = useState(false);
  const [impressos, setImpressos] = useState<Impresso[]>([]);
  const [link, setLink] = useState<LinkPub | null>(null);
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [mexendo, setMexendo] = useState(false);
  const [origem, setOrigem] = useState("");
  const [geral, setGeral] = useState<GeralDados | null>(null);

  const carregar = useCallback(async () => {
    if (previa) {
      setImpressos(previa.impressos);
      setLink(previa.link);
      setGeral(previa.geral ?? null);
      setCarregado(true);
      return;
    }
    const g = supabase.rpc("cardapios_geral_dados").then((r) => setGeral((r.data as GeralDados | null) ?? null));
    if (!projeto) {
      await g;
      setCarregado(true);
      return;
    }
    const [i, l] = await Promise.all([
      supabase.from("cardapios_impressos").select("id,codigo,menu_codigo,menu_versao,titulo,descricao,formato,paginas,arquivo,situacao,ordem,atualizado_em").eq("workspace_id", projeto).is("arquivado_em", null).order("ordem"),
      supabase.from("cardapios_links").select("slug,nome,ativo,criado_em").eq("workspace_id", projeto).maybeSingle(),
    ]);
    if (i.error) setErro("Não foi possível ler os menus. Você precisa fazer parte do projeto da casa.");
    setImpressos((i.data ?? []) as Impresso[]);
    setLink((l.data as LinkPub | null) ?? null);
    await g;
    setCarregado(true);
  }, [supabase, projeto, previa]);
  useEffect(() => {
    carregar();
    setOrigem(window.location.origin);
  }, [carregar]);

  const ativos = impressos.filter((i) => i.situacao === "ativo").length;

  const url = link ? `${origem}/menus/${link.slug}` : "";
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      prompt("Copie o link:", url);
    }
  }
  async function gerar() {
    if (link && !confirm("Gerar um link novo? O link atual para de abrir na hora (quem já recebeu precisa do novo).")) return;
    setMexendo(true);
    if (!projeto) return;
    const { error } = await supabase.rpc("cardapios_link_gerar", { p_ws: projeto, p_nome: link?.nome ?? nome });
    setMexendo(false);
    if (error) return alert(error.message);
    carregar();
  }
  async function situacao(i: Impresso) {
    const pausar = i.situacao === "ativo";
    if (pausar && !confirm(`Pausar "${i.titulo}"? Ele sai do link da casa e do link com todas as casas. Continua aqui, marcado como pausado.`)) return;
    setMexendo(true);
    const { error } = await supabase.rpc("cardapios_impresso_situacao", { p_id: i.id, p_situacao: pausar ? "pausado" : "ativo" });
    setMexendo(false);
    if (error) return alert(error.message);
    carregar();
  }
  async function ligar(ligado: boolean) {
    if (!ligado && !confirm("Desligar o link? Ninguém consegue baixar até você ligar de novo.")) return;
    setMexendo(true);
    const { error } = await supabase.rpc("cardapios_link_ligar", { p_ws: projeto, p_ligado: ligado });
    setMexendo(false);
    if (error) return alert(error.message);
    carregar();
  }

  return (
    <div className="pagina rc-pagina">
      <Topo email={userEmail} ativo="cardapios" />
      <main className="rc-main">
        <header className="rc-cab">
          <span className="rc-olho">Toda a companhia</span>
          <h1>Menus</h1>
          <p>Escolha a casa. Os PDFs prontos para imprimir e o link para a equipe e o marketing baixarem.</p>
        </header>

        {geral && <CardapiosLinkGeral dados={geral} supabase={supabase} recarregar={carregar} origem={origem} />}

        <nav className="rc-abas" aria-label="Casas">
          {RESTAURANTES.filter((r) => !casaOculta(ocultas, r.id)).map((r) => (
            <Link key={r.id} href={`/cardapios/${r.id}`} className={`rc-aba${r.id === casa ? " on" : ""}`} aria-current={r.id === casa ? "page" : undefined}>
              {r.casa}
              {!r.projeto && <span className="rc-aba-sem">em breve</span>}
            </Link>
          ))}
        </nav>

        {erro && <div className="rc-erro">{erro}</div>}

        {!projeto ? (
          <div className="rc-vazio rc-vazio-casa">
            <b>{nome} ainda não tem menus aqui.</b>
            <span>Mande os menus da casa (PDF, foto ou arquivo) para o Claude: ele monta os PDFs para imprimir e o link público, como no Ponta Negra.</span>
          </div>
        ) : (<>

        <section className="rc-secao">
          <div className="rc-secao-cab">
            <div>
              <h2>Para imprimir</h2>
              <p>Os PDFs no tamanho certo da gráfica. Quando um menu mudar, mande o PDF novo para o Claude: ele troca aqui e no link, que continua o mesmo.</p>
            </div>
          </div>

          {link && (
            <div className={`rc-link${link.ativo ? "" : " desligado"}`}>
              <div className="rc-link-texto">
                <span className="rc-link-titulo">
                  <span className={`rc-ponto${link.ativo ? " on" : ""}`} aria-hidden="true" />
                  {link.ativo ? "Link público para baixar" : "Link público desligado"}
                </span>
                <span className="rc-link-desc">
                  {link.ativo
                    ? `Quem tiver o link baixa os ${ativos} cardápios ativos, sem login. Mande no grupo da casa e para o marketing.`
                    : "Ninguém consegue abrir agora. Ligue de novo para voltar a funcionar no mesmo endereço."}
                </span>
                <code className="rc-url">{url || `/menus/${link.slug}`}</code>
              </div>
              <div className="rc-link-acoes">
                {link.ativo ? (
                  <>
                    <button type="button" className="rc-botao forte" onClick={copiar}>{copiado ? "Copiado ✓" : "Copiar link"}</button>
                    <a className="rc-botao" href={`/menus/${link.slug}`} target="_blank" rel="noreferrer">Abrir a página</a>
                    <details className="rc-mais">
                      <summary className="rc-botao">Mais</summary>
                      <div>
                        <button type="button" onClick={gerar} disabled={mexendo}>Gerar link novo (derruba o atual)</button>
                        <button type="button" onClick={() => ligar(false)} disabled={mexendo}>Desligar o link</button>
                      </div>
                    </details>
                  </>
                ) : (
                  <button type="button" className="rc-botao forte" onClick={() => ligar(true)} disabled={mexendo}>Ligar o link</button>
                )}
              </div>
            </div>
          )}
          {!link && carregado && !erro && (
            <div className="rc-link desligado">
              <div className="rc-link-texto">
                <span className="rc-link-titulo">Sem link público</span>
                <span className="rc-link-desc">Gere um link para a equipe e o marketing baixarem os PDFs sem login.</span>
              </div>
              <div className="rc-link-acoes"><button type="button" className="rc-botao forte" onClick={gerar} disabled={mexendo}>Gerar link</button></div>
            </div>
          )}

          {impressos.length === 0 ? (
            carregado && <div className="rc-vazio">Nenhum PDF para imprimir ainda.</div>
          ) : (
            <div className="rc-grade">
              {impressos.map((i) => {
                const pdf = `/api/arquivo/${projeto}/${i.arquivo}.pdf`;
                return (
                  <div key={i.id} className={`rc-cartao rc-pdf${i.situacao === "pausado" ? " pausado" : ""}`}>
                    <a className="rc-capa" href={pdf} target="_blank" rel="noreferrer" aria-label={`Abrir o PDF ${i.titulo}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={capaDe(projeto, i.arquivo)} alt="" loading="lazy" />
                    </a>
                    <span className="rc-info">
                      <span className="rc-etiquetas">
                        <span className="rc-tag pdf">PDF</span>
                        {i.situacao === "pausado" ? <span className="rc-tag pausa" title="Pausado: fica fora do link público">Pausado</span> : link?.ativo && <span className="rc-tag link">No link</span>}
                      </span>
                      <b>{i.titulo}</b>
                      <span className="rc-meta">{[i.formato, i.paginas ? `${i.paginas} ${i.paginas > 1 ? "páginas" : "página"}` : ""].filter(Boolean).join(" · ")}</span>
                      <span className="rc-rodape">PDF de {data(i.atualizado_em)}{i.situacao === "pausado" ? " · fora do link" : ""}</span>
                      <span className="rc-acoes">
                        <a className="rc-botao" href={pdf} target="_blank" rel="noreferrer">Abrir</a>
                        <a className="rc-botao forte" href={`${pdf}?baixar`}>Baixar</a>
                      </span>
                      {geral && (
                        <button type="button" className="rc-pausar" onClick={() => situacao(i)} disabled={mexendo}
                          title={i.situacao === "pausado" ? "Volta para o link da casa e o link com todas as casas" : "Sai do link da casa e do link com todas as casas"}>
                          {i.situacao === "pausado" ? "▶ Ativar" : "❚❚ Pausar"}
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </>)}
      </main>
    </div>
  );
}
