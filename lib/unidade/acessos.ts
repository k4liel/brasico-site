// Os acessos da casa (components/unidade/equipe/Acessos.tsx) e a senha que a pessoa cria pelo link (components/unidade/CriarSenha.tsx).

export type TipoAcesso = "dono" | "gerente" | "chefe_cozinha" | "chefe_bar";
export type Acesso = {
  user_id: string; nome: string; usuario: string; tipo: TipoAcesso | "equipe" | "cortado";
  ate: string | null; criado_em: string; entrou_em: string | null; senha: boolean; link_ate: string | null;
};
/** O que a pessoa faz e o que ela vai ver (o mesmo que lib/unidade/mapa.ts abre para cada papel). */
export const TIPOS: { id: TipoAcesso; nome: string; ve: string }[] = [
  { id: "dono", nome: "Dono da franquia", ve: "Vê tudo da casa, com o dinheiro: vendas, notas de compra, CMV, equipe e documentos." },
  { id: "gerente", nome: "Gerente", ve: "Cuida do dia a dia: vendas, escala, equipe, checklists e estoque. Não vê as notas de compra nem o CMV." },
  { id: "chefe_cozinha", nome: "Chefe de cozinha", ve: "Conta o estoque da cozinha, lança perdas e cuida dos utensílios. Não vê valores." },
  { id: "chefe_bar", nome: "Chefe de bar", ve: "Conta o estoque do bar, lança perdas e cuida dos utensílios. Não vê valores." },
];
export const nomeDoTipo = (t: Acesso["tipo"]) => TIPOS.find((x) => x.id === t)?.nome ?? (t === "equipe" ? "Equipe da casa" : "Sem acesso");

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const USUARIO_OK = /^[a-z0-9][a-z0-9._-]{1,39}$/; // a mesma regra de unidade_acesso_criar
/** O primeiro nome; se já existe, com o último sobrenome; se também existe, com número. */
export function sugerirUsuario(nome: string, usados: string[]) {
  const p = nome.split(/\s+/).map(limpo).filter(Boolean);
  if (!p.length) return "";
  const livre = (u: string) => !usados.includes(u);
  const base = (p.length > 1 && !livre(p[0]) ? `${p[0]}.${p.at(-1)}` : p[0]).slice(0, 36);
  if (livre(base)) return base;
  for (let n = 2; ; n++) if (livre(`${base}${n}`)) return `${base}${n}`;
}

// O primeiro de HOSTS_FRANQUIA (lib/portas.ts); tests/unidade-acessos.test.ts confere que é o mesmo
export const HOST_FRANQUIA = "gestao-cicchetti.vercel.app";
/** O site da franquia visto deste endereço (no computador de quem programa, o de teste). */
export const siteDaFranquia = (aqui: { hostname: string; port: string }) =>
  aqui.hostname === "localhost" ? `http://cicchetti.localhost${aqui.port && `:${aqui.port}`}` : `https://${HOST_FRANQUIA}`;
/** O código vai depois do #: não chega a servidor nenhum nem fica em registro. */
export const linkDaSenha = (site: string, codigo: string) => `${site}/entrar#criar=${codigo}`;
export const codigoDoEndereco = (hash: string) => hash.match(/^#criar=(.*)$/)?.[1].trim() ?? null;

/** A mensagem do WhatsApp. Nunca leva senha: quem escolhe é a pessoa. */
export const textoDoConvite = (a: { nome: string; usuario: string; casa: string; site: string; link: string; novo: boolean }) =>
  `Oi, ${a.nome.trim().split(/\s+/)[0]}! ${a.novo ? `Este é o seu acesso à gestão do ${a.casa}.` : `Este é o link para criar uma senha nova na gestão do ${a.casa}.`}\n\n` +
  `Abra e crie a sua senha (vale 3 dias e só uma vez):\n${a.link}\n\nSeu usuário: ${a.usuario}\n\nDepois, para entrar, é sempre aqui:\n${a.site}`;

export const SENHA_MINIMA = 10;
/** Em palavras: 0 curta · 1 fraca · 2 boa · 3 forte. Só a curta impede de gravar. */
export function forcaDaSenha(s: string): { nivel: 0 | 1 | 2 | 3; texto: string } {
  const falta = SENHA_MINIMA - s.length;
  if (falta > 0) return { nivel: 0, texto: s ? `Falta${falta > 1 ? "m" : ""} ${falta} caracter${falta > 1 ? "es" : "e"}` : `${SENHA_MINIMA} ou mais caracteres` };
  const tipos = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(s)).length;
  if (/^\d+$/.test(s) || new Set(s.toLowerCase()).size < 5 || /12345|qwert|abcde|senha|cicchetti/i.test(s)) return { nivel: 1, texto: "Fraca, fácil de adivinhar" };
  return s.length >= 14 || tipos >= 3 ? { nivel: 3, texto: "Senha forte" } : { nivel: 2, texto: "Senha boa" };
}
