// Acessos da casa e a senha criada pelo link (lib/unidade/acessos.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { codigoDoEndereco, forcaDaSenha, HOST_FRANQUIA, linkDaSenha, siteDaFranquia, sugerirUsuario, textoDoConvite, USUARIO_OK } from "../lib/unidade/acessos.ts";

test("o usuário sugerido não tem acento, não repete e o banco aceita", () => {
  assert.equal(sugerirUsuario("  Antônio de Souza ", []), "antonio");
  assert.equal(sugerirUsuario("Antônio de Souza", ["antonio"]), "antonio.souza");
  assert.equal(sugerirUsuario("Antônio de Souza", ["antonio", "antonio.souza"]), "antonio.souza2");
  assert.equal(sugerirUsuario("Antônio", ["antonio", "antonio2"]), "antonio3");
  assert.equal(sugerirUsuario("D'Ávila", []), "davila");
  assert.equal(sugerirUsuario(" ", []), "");
  assert.match(sugerirUsuario("a".repeat(60), ["a".repeat(36)]), USUARIO_OK);
});

test("o link aponta para o endereço da franquia e o código volta inteiro", () => {
  assert.ok(readFileSync("lib/portas.ts", "utf8").includes(`HOSTS_FRANQUIA = new Set(["${HOST_FRANQUIA}"`));
  assert.equal(siteDaFranquia({ hostname: "localhost", port: "3000" }), "http://cicchetti.localhost:3000");
  const link = linkDaSenha(siteDaFranquia({ hostname: "brasico.vercel.app", port: "" }), "abc123");
  assert.equal(link, `https://${HOST_FRANQUIA}/entrar#criar=abc123`);
  assert.equal(codigoDoEndereco(new URL(link).hash), "abc123");
  assert.equal(codigoDoEndereco("#criar="), "");
  assert.equal(codigoDoEndereco("#outra"), null);
  assert.equal(codigoDoEndereco(""), null);
});

test("a mensagem leva o link e o usuário", () => {
  const t = textoDoConvite({ nome: "Fulana de Tal", usuario: "fulana", casa: "Cicchetti", site: "https://x", link: "https://x/entrar#criar=1", novo: true });
  assert.ok(t.startsWith("Oi, Fulana!") && t.includes("https://x/entrar#criar=1") && t.includes("Seu usuário: fulana"));
});

test("a força da senha, em palavras", () => {
  assert.deepEqual(forcaDaSenha("abcdefghi"), { nivel: 0, texto: "Falta 1 caractere" });
  assert.equal(forcaDaSenha("abc").texto, "Faltam 7 caracteres");
  for (const s of ["8462917350", "aaaaaaaaaaaa", "minhasenha9"]) assert.equal(forcaDaSenha(s).nivel, 1, s);
  assert.equal(forcaDaSenha("mesaverdex").nivel, 2);
  assert.equal(forcaDaSenha("mesa verde no quintal").nivel, 3);
});
