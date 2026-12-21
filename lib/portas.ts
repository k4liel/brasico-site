// As duas portas do site (21/12/2026, pedido do dono): a da Brasico (tudo) e a da franquia, um endereço próprio do
// Cicchetti com login próprio, onde só existe a área da unidade e nada da Brasico aparece. O endereço decide o que a
// TELA mostra; quem decide o que cada pessoa LÊ é o banco (vinculos, unidade_pode_ver).
// Sem import de servidor: serve ao middleware, às páginas e aos testes.

export type Porta = "brasico" | "franquia";

// Endereço novo: aqui E no matcher do middleware.ts (lá tem de ser texto fixo). O gestao-cicchetti é o provisório;
// o definitivo será o do Cicchetti Management.
const HOSTS_FRANQUIA = new Set(["gestao-cicchetti.vercel.app", "cicchetti.localhost"]);
export const portaDoHost = (host: string | null | undefined): Porta =>
  HOSTS_FRANQUIA.has((host ?? "").split(":")[0].replace(/\.$/, "").toLowerCase()) ? "franquia" : "brasico";

// Lista FECHADA: o que não está aqui não existe na porta da franquia
const SEM_LOGIN = [
  /^\/entrar$/,
  /^\/marcas\/(ccht-selo|ccht-selo-180|ccht-selo-512|ccht-icone-32|ccht-icone-64|cicchetti|cicchetti-selo-ouro)\.png$/,
  /^\/escala\/logos\/cicchetti\.png$/, // o PDF da escala
];
const COM_LOGIN = [/^\/unidade(\/[a-z0-9-]+){0,3}$/];

// Os ícones que o navegador pede sozinho viram o selo do Cicchetti
export const ICONES_PADRAO: Record<string, string> = {
  "/favicon.ico": "/marcas/ccht-icone-32.png",
  "/icon.svg": "/marcas/ccht-icone-64.png",
  "/apple-icon.png": "/marcas/ccht-selo-180.png",
  "/apple-touch-icon.png": "/marcas/ccht-selo-180.png",
  "/apple-touch-icon-precomposed.png": "/marcas/ccht-selo-180.png",
};

/** Na porta da franquia: "livre" abre sem login, "login" pede login, "nao" não existe. Nenhuma /api por enquanto. */
export function oQueFazer(caminho: string): "livre" | "login" | "nao" {
  if (SEM_LOGIN.some((r) => r.test(caminho))) return "livre";
  if (COM_LOGIN.some((r) => r.test(caminho))) return "login";
  return "nao";
}

/** Para onde voltar depois do login: só para dentro da área, nunca um endereço de fora. */
export const voltaSegura = (v: string | null | undefined) => (v && COM_LOGIN.some((r) => r.test(v)) ? v : "/unidade");
