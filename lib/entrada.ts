// O que as telas de entrada têm em comum (/login, /colaboradores e /entrar).

// Quem entra com usuário (o primeiro nome), sem e-mail: vira <usuario>@usuarios.brasico (supabase/compras_acessos.sql)
export const DOMINIO_EQUIPE = "usuarios.brasico";
export const DOMINIO_FRANQUIA = "unidade.cicchetti"; // os logins da franquia (/entrar)
export const paraEmail = (v: string, dominio = DOMINIO_EQUIPE) => { const t = v.trim().toLowerCase(); return t.includes("@") ? t : `${t}@${dominio}`; };

export function traduzErro(msg: string) {
  if (/invalid login credentials/i.test(msg)) return "Usuário ou senha incorretos. Confira e tente de novo.";
  if (/rate limit|too many/i.test(msg)) return "Muitas tentativas seguidas. Espere um minuto e tente de novo.";
  if (/email not confirmed/i.test(msg)) return "E-mail ainda não confirmado.";
  if (/signups not allowed|user not found/i.test(msg)) return "Este e-mail não tem acesso. Peça o convite a um dos sócios.";
  return "Não deu para entrar agora. Tente de novo em instantes.";
}
