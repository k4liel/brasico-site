// As duas portas (lib/portas.ts), o mapa da área da unidade (lib/unidade/mapa.ts) e os números (lib/unidade/formato.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ICONES_PADRAO, oQueFazer, portaDoHost, voltaSegura } from "../lib/portas.ts";
import { acertar, endereco, SETORES } from "../lib/unidade/mapa.ts";
import { diasEntre, fimDoMes, nomeBonito, somarDias, somarMeses } from "../lib/unidade/formato.ts";

test("a porta vem só do endereço exato", () => {
  assert.equal(portaDoHost("gestao-cicchetti.vercel.app"), "franquia");
  assert.equal(portaDoHost("CICCHETTI.localhost:3000"), "franquia");
  assert.equal(portaDoHost("gestao-cicchetti.vercel.app."), "franquia");
  for (const h of ["brasico.vercel.app", "menus.brasico.com.br", "localhost:3000", "gestao-cicchetti.vercel.app.outro.com", "x.gestao-cicchetti.vercel.app", "", null]) assert.equal(portaDoHost(h), "brasico", String(h));
});

test("na porta da franquia só existem o login e a área", () => {
  assert.equal(oQueFazer("/entrar"), "livre");
  assert.equal(oQueFazer("/marcas/cicchetti-selo-ouro.png"), "livre");
  for (const c of ["/unidade", "/unidade/joao-pessoa", "/unidade/joao-pessoa/vendas/resumo"]) assert.equal(oQueFazer(c), "login", c);
  for (const c of ["/", "/login", "/colaboradores", "/casas", "/casas/joao-pessoa", "/receita", "/usuarios", "/auth/callback", "/auth/senha", "/p/x", "/menus/x", "/restaurantes/joao-pessoa",
    "/api/mcp", "/api/arquivo", "/api/notas/danfe/1", "/marca/brasico-assinatura-clara.png", "/marcas/filha-da-lua.png", "/icon.svg", "/_next/image", "/unidade/a/b/c/d", "/unidade/../receita", "/unidadex", "/entrar/x"])
    assert.equal(oQueFazer(c), "nao", c);
});

test("cada endereço da franquia está também no matcher do middleware, e o de sempre não mudou", () => {
  const m = readFileSync("middleware.ts", "utf8"), p = readFileSync("lib/portas.ts", "utf8");
  const hosts = [...p.match(/HOSTS_FRANQUIA = new Set\(\[(.*?)\]\)/)![1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.ok(hosts.length);
  for (const h of hosts) assert.ok(m.includes(`{ type: "host", value: "${h}" }`), h);
  assert.ok(m.includes('"/((?!api|_vercel|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|escala/logos/|marcas/|marca/).*)"'));
});

test("os arquivos liberados e os ícones existem", () => {
  for (const a of [...Object.values(ICONES_PADRAO), "/marcas/cicchetti-selo-ouro.png", "/marcas/ccht-selo.png", "/escala/logos/cicchetti.png"]) {
    assert.ok(existsSync(`public${a}`), a);
    assert.equal(oQueFazer(a), "livre", a);
  }
});

test("depois do login só se volta para dentro da área", () => {
  assert.equal(voltaSegura("/unidade/joao-pessoa/equipe/escala"), "/unidade/joao-pessoa/equipe/escala");
  for (const v of ["https://x.com", "//x.com", "/\\x.com", "/unidade//x.com", "/receita", "javascript:alert(1)", "/unidade/a?b", null]) assert.equal(voltaSegura(v), "/unidade", String(v));
});

test("mapa: 6 setores, 20 partes, sem código repetido, e o que não tem tela diz o que vai ter", () => {
  assert.equal(SETORES.length, 6);
  assert.equal(SETORES.flatMap((s) => s.partes).length, 20);
  const telas = readFileSync("components/unidade/Unidade.tsx", "utf8");
  for (const s of SETORES) {
    assert.equal(new Set(s.partes.map((p) => p.id)).size, s.partes.length);
    for (const p of s.partes) {
      const o = { casa: "joao-pessoa", setor: s.id, parte: p.id };
      assert.deepEqual(acertar("joao-pessoa", s.id, p.id), o);
      assert.equal(oQueFazer(endereco(o)), "login");
      assert.equal(!p.breve, telas.includes(`"${s.id}/${p.id}":`), `${s.id}/${p.id}`);
    }
  }
});

test("endereço antigo, errado ou pela metade", () => {
  assert.equal(endereco(acertar("joao-pessoa")), "/unidade/joao-pessoa/dia/hoje");
  assert.equal(endereco(acertar("joao-pessoa", "vendas")), "/unidade/joao-pessoa/vendas/resumo");
  assert.equal(endereco(acertar("joao-pessoa", "vendas", "xx")), "/unidade/joao-pessoa/vendas/resumo");
  assert.equal(endereco(acertar("joao-pessoa", "casa", "licencas")), "/unidade/joao-pessoa/casa/ficha");
  assert.equal(endereco(acertar("joao-pessoa", "constructor", "toString")), "/unidade/joao-pessoa/dia/hoje");
});

test("datas e nomes", () => {
  assert.equal(fimDoMes("2028-02-10"), "2028-02-29");
  assert.equal(somarMeses("2027-01-31", -1), "2026-12-01");
  assert.equal(somarMeses("2026-12-15", 1), "2027-01-01");
  assert.equal(somarDias("2026-12-31", 1), "2027-01-01");
  assert.equal(diasEntre("2026-12-20", "2026-12-25"), 5);
  assert.equal(diasEntre("2026-12-31", "2027-01-01"), 1);
  assert.equal(nomeBonito("AGUA COM GAS"), "Agua com Gas");
  assert.equal(nomeBonito("LN FOOD SERVICE LTDA"), "Ln Food Service Ltda");
});
