import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { caminhoOperacao } from "@/lib/operacaoLocais";
import { MENUS_GERAL_SLUG, MENUS_HOST, MENUS_URL } from "@/lib/menusLink";
import { ICONES_PADRAO, oQueFazer, portaDoHost } from "@/lib/portas";

// Páginas de cada área (as mesmas do menu, components/Topo.tsx; tabela usuario_areas). A primeira é a de entrada.
// /casas não está aqui de propósito: quem tem linha em usuario_areas é levado para a área dele, e a equipe das casas
// (operacao_pessoas) cai na página dela mais abaixo. Ficam os administradores. Para liberar uma casa a alguém desses
// grupos, a página entra aqui; o que cada pessoa vê dentro dela já é cortado no banco (supabase/unidades_ficha.sql).
const PAGINAS_DA_AREA: Record<string, string[]> = {
  projetos: ["/", "/projeto"],
  brainstorm: ["/brainstorm"],
  whatsapp: ["/whatsapp"],
  totvs: ["/vendas"],
  rh: ["/esocial", "/escala"],
  receita: ["/receita"],
  certificados: ["/certificados"],
  integracoes: ["/integracoes"],
  usuarios: ["/usuarios"],
  conectar: ["/usuarios", "/conectar"], // o Claude de cada um fica na página Usuários
  hoteis: ["/hoteis/filha-da-lua", "/hoteis", "/filha-da-lua", "/restaurantes", "/cardapios", "/avaliacoes"],
  operacao: ["/notas", "/compras", "/precos", "/fichas", "/cardapios", "/estoque", "/producao"],
  camara_fria: ["/estoque", "/producao/estoque"], // só a Câmara fria e o estoque da produção (supabase/acessos_camara_fria.sql, producao_estoque.sql)
  // Operação de cada hotel: a área de criação (supabase/operacao_hoteis.sql)
  op_filha_da_lua: ["/hoteis/filha-da-lua/operacao"],
  op_sempre_vivo: ["/hoteis/sempre-vivo/operacao"],
  op_joao_pessoa: ["/restaurantes/joao-pessoa"], // área do Cicchetti João Pessoa (supabase/operacao_joao_pessoa.sql)
};

// Porta da franquia (lib/portas.ts): um endereço próprio do Cicchetti onde só existem o login (/entrar) e a área da
// unidade (/unidade). Lista fechada: o resto não existe ali, nem as rotas /api (o matcher lá embaixo as traz para cá).
async function portaDaFranquia(request: NextRequest) {
  const caminho = request.nextUrl.pathname;
  const icone = ICONES_PADRAO[caminho];
  if (icone) return NextResponse.rewrite(new URL(icone, request.url));
  const acao = oQueFazer(caminho);
  if (acao === "livre" && caminho !== "/entrar") return NextResponse.next();
  if (acao === "nao" && caminho !== "/") {
    if (caminho.startsWith("/api")) return NextResponse.json({ erro: "Não encontrado" }, { status: 404 });
    return NextResponse.redirect(new URL("/", request.url));
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(lista: { name: string; value: string; options: CookieOptions }[]) {
        lista.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        lista.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data: { user } } = await supabase.auth.getUser();
  const ir = (para: string) => { // a sessão renovada vai junto no redirecionamento
    const r = NextResponse.redirect(new URL(para, request.url));
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };
  if (caminho === "/") return ir(user ? "/unidade" : "/entrar");
  if (caminho === "/entrar") return user ? ir("/unidade") : response; // login sem casa: a página da área avisa e tem o Sair
  return user ? response : ir(`/entrar?volta=${encodeURIComponent(caminho)}`);
}

export async function middleware(request: NextRequest) {
  // Endereço curto dos menus (lib/menusLink.ts): no domínio menus.brasico.com.br só existe a página com os
  // menus de todas as casas; qualquer outro caminho volta para "/". No endereço do site, o caminho fixo do
  // link geral vai para o endereço curto (fica um link só, o curto).
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const geral = `/menus/${MENUS_GERAL_SLUG}`;
  if (host === MENUS_HOST) {
    const u = request.nextUrl.clone();
    if (u.pathname === "/") {
      u.pathname = geral;
      return NextResponse.rewrite(u);
    }
    if (u.pathname !== geral) u.search = "";
    u.pathname = "/";
    return NextResponse.redirect(u, 308);
  }
  if (portaDoHost(host) === "franquia") return portaDaFranquia(request);
  if (request.nextUrl.pathname === geral && process.env.NODE_ENV === "production") return NextResponse.redirect(`${MENUS_URL}/${request.nextUrl.search}`, 308);

  // Se o Supabase devolver o login para outra página (ex.: a raiz do site,
  // quando a Redirect URL não está cadastrada), encaminha o código para o callback.
  const code = request.nextUrl.searchParams.get("code");
  if (code && !request.nextUrl.pathname.startsWith("/auth/callback")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    url.search = `?code=${encodeURIComponent(code)}`;
    return NextResponse.redirect(url);
  }

  // Links públicos (/p/<código> do projeto e /menus/<código> dos cardápios) não precisam de login: saem
  // antes de perguntar ao Supabase quem é o usuário. Antes a pergunta vinha primeiro e, com o banco
  // sobrecarregado de manhã (24 e 25/11/2026), travava 25 s e a página dos menus caía.
  const caminho = request.nextUrl.pathname;
  if (caminho.startsWith("/p/") || caminho.startsWith("/menus/")) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = caminho;
  // /colaboradores: login próprio da equipe das casas (só usuário e senha)
  const isPublic = path.startsWith("/login") || path.startsWith("/auth") || path.startsWith("/colaboradores");
  const areaEquipe = path.startsWith("/compras") || path.startsWith("/estoque") || path.startsWith("/producao") || path.startsWith("/escala");

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = areaEquipe ? "/colaboradores" : "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  // Quem já entrou e abre o login dos colaboradores vai direto para a sua área
  if (user && path.startsWith("/colaboradores")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  // Quem tem áreas definidas (usuario_areas) só abre as páginas delas; o resto leva à primeira área dele.
  if (user && !isPublic) {
    const { data: areas } = await supabase.rpc("minhas_areas");
    if (Array.isArray(areas)) {
      const caminhos = (areas as string[]).flatMap((a) => PAGINAS_DA_AREA[a] ?? []);
      const pode = caminhos.some((c) => (c === "/" ? path === "/" : path === c || path.startsWith(c + "/")));
      if (!pode) {
        const url = request.nextUrl.clone();
        url.pathname = caminhos[0] ?? "/login";
        url.search = "";
        if (url.pathname === "/login") await supabase.auth.signOut({ scope: "local" });
        return NextResponse.redirect(url);
      }
    }
  }

  // Solicitantes e setor de compras (operacao_pessoas) só abrem as Compras e o Estoque;
  // quem é só da câmara fria (papel estoque), só o Estoque e a Produção.
  // A trava de verdade é a do banco (RLS): aqui é só o caminho certo na tela.
  if (user && !isPublic && !path.startsWith("/estoque") && !path.startsWith("/producao")) {
    const { data: papel } = await supabase.rpc("operacao_papel", { p_user: user.id });
    const destino = papel === "estoque" ? "/estoque" : papel === "solicitante" || papel === "compras" ? "/compras" : papel === "lider" ? "/escala" : null;
    // o setor de compras (Fernanda) também abre as Notas fiscais (só NF-e, índice e nota avulsa)
    const liberadas = papel === "compras" ? ["/compras", "/notas", "/precos"] : destino ? [destino] : [];
    // quem tem a Operação completa (operacao_pessoas.operacao_completa) abre também as Fichas e os projetos de que é membro
    if (papel === "compras") {
      const { data: completa } = await supabase.rpc("operacao_completa", { p_user: user.id });
      if (completa) liberadas.push("/fichas", "/projeto");
    }
    // quem tem a Precificação liberada (operacao_pessoas.precificacao; ex.: o Maicon) abre /precificacao
    if (destino && path.startsWith("/precificacao")) {
      const { data: prec } = await supabase.rpc("precificacao_pode", { p_user: user.id });
      if (prec) liberadas.push("/precificacao");
    }
    // quem lidera um grupo da escala também abre a Escala
    if (destino && destino !== "/escala" && path.startsWith("/escala")) {
      const { data: lider } = await supabase.rpc("escala_eh_lider", { p_user: user.id });
      if (lider) liberadas.push("/escala");
    }
    // telas da Operação dos hotéis liberadas para a pessoa (op_paginas_pessoas; ex.: o Memo do Sempre Vivo para a Carol)
    if (destino && (path.startsWith("/restaurantes/") || (path.startsWith("/hoteis/") && path.includes("/operacao")))) {
      const { data: telas } = await supabase.rpc("operacao_minhas_telas");
      for (const t of (Array.isArray(telas) ? telas : []) as { hotel: string }[]) liberadas.push(caminhoOperacao(t.hotel));
    }
    // Gestão de um hotel (dados do PMS) liberada para a pessoa (pms_gestao_acesso; ex.: o Sempre Vivo para a Carol)
    if (destino && path.startsWith("/hoteis/") && !path.includes("/operacao")) {
      const { data: hoteis } = await supabase.rpc("pms_minha_gestao");
      for (const h of (Array.isArray(hoteis) ? hoteis : []) as { hotel: string }[]) {
        if (path === `/hoteis/${h.hotel}`) liberadas.push(path);
      }
    }
    if (destino && !liberadas.some((p) => path.startsWith(p))) {
      const url = request.nextUrl.clone();
      url.pathname = destino;
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  // A rota do Claude (/api/...) tem autenticação própria por token.
  matcher: [
    "/((?!api|_vercel|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|escala/logos/|marcas/|marca/).*)",
    // Endereços da franquia (os mesmos de lib/portas.ts): aqui também as /api passam pela porteira. Um por linha.
    { source: "/((?!_next/static|_next/webpack-hmr|_vercel).*)", has: [{ type: "host", value: "gestao-cicchetti.vercel.app" }] },
    { source: "/((?!_next/static|_next/webpack-hmr|_vercel).*)", has: [{ type: "host", value: "cicchetti.localhost" }] },
  ],
};
