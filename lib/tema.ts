// Tema claro ou escuro, uma troca só para o menu da Brasico (Topo) e para a área da unidade.
// No endereço da franquia a escolha fica em outra chave e o padrão é o claro (app/layout.tsx aplica antes de pintar a tela).
export type Tema = "light" | "dark";
const chave = () => (/cicchetti/.test(location.hostname) ? "cicchetti-tema" : "brasico-tema-v2");

export const lerTema = (): Tema => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
export function porTema(t: Tema) {
  try { localStorage.setItem(chave(), t); } catch {}
  document.documentElement.dataset.theme = t;
  dispatchEvent(new CustomEvent("tema", { detail: t }));
}
export function ouvirTema(f: (t: Tema) => void) {
  const g = (e: Event) => f((e as CustomEvent<Tema>).detail);
  addEventListener("tema", g);
  return () => removeEventListener("tema", g);
}
