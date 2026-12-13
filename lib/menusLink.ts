// Endereço curto do link com os menus de todas as casas (13/12/2026, pedido do dono: um link sem "vercel" nem
// "brasico" para mandar à equipe e aos clientes; escolheu o subdomínio da Hostinger, sem custo).
// menus.brasico.com.br/ abre o link geral, que no banco tem o código fixo abaixo (cardapios_link_geral).
// O middleware reescreve "/" desse domínio para /menus/<código> e manda o endereço antigo para o curto.
export const MENUS_HOST = "menus.brasico.com.br";
export const MENUS_GERAL_SLUG = "todas-as-casas";
export const MENUS_URL = `https://${MENUS_HOST}`;
