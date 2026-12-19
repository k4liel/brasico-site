// Robô do PMS dos hotéis (TOTVS Hospitalidade, "PMS SaaS") para a VPS. Autorizado pelo dono e pela TOTVS (08/11/2026).
// A cada ~30 min: abre um Chromium novo (sessão nova, nada fica salvo), entra no PMS com o usuário do Vault,
// escolhe cada hotel, lê o painel do dia e a disponibilidade dos próximos 60 dias e grava no Supabase.
// O usuário e a senha vêm do banco a cada rodada (pms_robo_credenciais) e só ficam na memória.
// Grava no banco os números do hotel e, desde 08/11/2026 (pedido do dono), o cadastro dos hóspedes, os detalhes e o
// histórico das reservas (só os sócios veem). Tokens e dados de hóspede nunca são impressos no registro.
//
// Variáveis: SUPABASE_URL, SUPABASE_ANON_KEY (públicas), PMS_ROBO_SEGREDO (Vault: pms_robo_segredo),
//            INTERVALO_MIN (padrão 30; o banco manda, por pms_robo_intervalo), UMA_VEZ=1 (roda uma vez e sai).
import { chromium } from "playwright";
import { mkdirSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const BASE = "https://gestaopms.totvshospitalidade.com";
const DISPONIBILIDADE = "https://group05.totvshospitalidade.com/availability/api";
const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SEGREDO = process.env.PMS_ROBO_SEGREDO;
const INTERVALO_MIN = Number(process.env.INTERVALO_MIN || 30);
const DIAS_PREVISAO = 60;
const FALHAS = "/dados/falhas";

const log = (...m) => console.log(new Date().toISOString(), ...m);
const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const formataCnpj = (c) => String(c).replace(/\D/g, "").replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

async function rpc(nome, corpo) {
  // Falha de rede ("fetch failed", comum na rede do escritório) tenta de novo até 3 vezes; resposta de erro do banco não
  let r;
  for (let tentativa = 1; ; tentativa++) {
    try {
      r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nome}`, {
        method: "POST",
        headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      break;
    } catch (e) {
      if (tentativa >= 3) throw new Error(`${nome}: ${e.message}${e.cause ? ` (${e.cause.code ?? e.cause.message})` : ""}`);
      await espera(3000 * tentativa);
    }
  }
  const t = await r.text();
  if (!r.ok) throw new Error(`${nome}: HTTP ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

// ---------- telas do PMS (o login e a escolha de empresa ficam num iframe de acesso.totvshospitalidade.com)
async function quadroCom(page, alvo, ms = 30000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    for (const f of page.frames()) {
      const loc = typeof alvo === "string" ? f.getByText(alvo).first() : f.locator(alvo.css).first();
      if (await loc.isVisible().catch(() => false)) return f;
    }
    await espera(700);
  }
  return null;
}

// Desde 19/11/2026 a TOTVS mostra, depois do login, o aviso "Alerta de segurança da sua conta" (recomenda ligar a
// verificação em duas etapas) por cima da lista de empresas; ele bloqueia o clique em "Acessar". O robô clica em "Entendi".
// É só uma recomendação: se um dia a TOTVS passar a exigir o código, o robô para (ver "pediu verificação em duas etapas").
async function fecharAvisos(page) {
  let fechou = false;
  for (const f of page.frames()) {
    if (!(await f.getByText("Alerta de segurança", { exact: false }).first().isVisible().catch(() => false))) continue;
    const botao = f.getByRole("button", { name: /^\s*Entendi\s*$/i }).or(f.getByText("Entendi", { exact: true })).first();
    if (await botao.isVisible().catch(() => false)) {
      await botao.click({ timeout: 5000 }).catch(() => {});
      fechou = true;
    }
  }
  if (fechou) { log("[aviso] fechei o alerta de segurança da TOTVS (Entendi)"); await espera(800); }
  return fechou;
}

async function entrar(page, usuario, senha) {
  await page.goto(`${BASE}/auth/login`, { waitUntil: "domcontentloaded" });
  const f = await quadroCom(page, { css: 'input[type="password"]' }, 60000);
  if (!f) { await diagnostico(page, "sem-login"); throw new Error("a tela de login não apareceu"); }
  await f.locator('input:not([type="password"]):not([type="checkbox"]):not([type="hidden"])').first().fill(usuario);
  await f.locator('input[type="password"]').first().fill(senha);
  await espera(500);
  // Registra só o código de resposta do pedido de login (nunca o corpo)
  // 04/12/2026: a tela nova (12.1.2612.1) pode chamar outro endereço; registra toda resposta de /signin, de qualquer servidor
  const respostasLogin = [];
  page.on("response", (r) => {
    if (!/\/signin/i.test(r.url())) return;
    const u = new URL(r.url()); const linha = `${r.status()} ${u.host}${u.pathname}`;
    respostasLogin.push(linha); log(`[login] resposta ${linha}`);
  });
  page.on("requestfailed", (r) => { if (/\/signin/i.test(r.url())) log(`[login] pedido falhou: ${new URL(r.url()).pathname} ${r.failure()?.errorText ?? ""}`); });
  log(`[login] navegador: ${await page.evaluate(() => navigator.userAgent)}`);
  // 04/12/2026: o clique não gerava pedido nenhum; registra os erros da página e os pedidos que saem depois do clique
  // (só endereço e código, nunca o corpo)
  const pedidos = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") log(`[login] console ${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => log(`[login] erro na página: ${String(e?.message ?? e).slice(0, 300)}`));
  page.on("request", (r) => { try { const u = new URL(r.url()); if (!/\.(js|css|png|svg|woff2?|jpg|ico)$/i.test(u.pathname)) pedidos.push(`${r.method()} ${u.host}${u.pathname}`.slice(0, 120)); } catch { /* data: */ } });
  const botao = f.getByRole("button", { name: /^\s*Entrar\s*$/i }).first();
  if (await botao.isDisabled().catch(() => false)) await f.locator('input[type="password"]').first().press("Enter");
  else await botao.click();
  await espera(8000);
  if (!respostasLogin.length) {
    log(`[login] sem resposta 8 s depois do clique; pedidos: ${pedidos.slice(-15).join(" ; ") || "nenhum"}`);
    await f.locator('input[type="password"]').first().press("Enter").catch(() => {});
    await espera(3000);
    if (!respostasLogin.length) await f.locator("po-button button, button").filter({ hasText: /^\s*Entrar\s*$/i }).first().evaluate((b) => b.click()).catch(() => {});
  }
  // Depois do login: lista de empresas, ou direto o sistema
  const fim = Date.now() + 60000;
  while (Date.now() < fim) {
    if (await quadroCom(page, "Acessar", 1500)) return;
    const t = await page.locator("body").innerText().catch(() => "");
    if (/Você está no|Consulta Geral/i.test(t)) return;
    for (const fr of page.frames()) {
      const tx = await fr.locator("body").innerText({ timeout: 1000 }).catch(() => "");
      if (/Acesso não autorizado|senha inválida|usuário ou senha|verifique seus dados/i.test(tx)) throw new Error("login recusado pelo PMS (usuário ou senha)");
      const soAviso = /Alerta de segurança da sua conta|ainda não possui a autenticação/i.test(tx);
      if (!soAviso && /código de verificação|autenticação de dois fatores|two-factor/i.test(tx)) { await diagnostico(page, "duas-etapas", 600); throw new Error("o PMS pediu verificação em duas etapas"); }
      if (/captcha/i.test(tx)) throw new Error("o PMS mostrou um CAPTCHA; o robô parou");
    }
    await espera(1000);
  }
  const tela = await diagnostico(page, "login", 600);
  const estado = await f.getByRole("button", { name: /^\s*Entrar\s*$/i }).first().isDisabled().then((d) => (d ? "botão desligado" : "botão ligado")).catch(() => "botão não achado");
  const avisos = await f.locator("po-toaster, .po-toaster, [role=alert]").allInnerTexts().catch(() => []);
  log(`[login] pedidos depois do clique: ${pedidos.slice(-25).join(" ; ") || "nenhum"}`);
  throw new Error(`o login não terminou em 60 s · ${estado} · respostas: ${respostasLogin.join(", ") || "nenhuma"}` +
    ` · pedidos: ${pedidos.filter((p) => !/getdemo|google|gstatic/i.test(p)).slice(-8).join(" ; ").slice(0, 400) || "nenhum"}` +
    `${avisos.length ? ` · aviso: ${avisos.join(" | ").replace(/\s+/g, " ").slice(0, 200)}` : ""} · tela: ${tela.replace(/^.*?acesso\.totvshospitalidade\.com\/: /, "").slice(0, 300)}`);
}

// Mostra no log onde a tela parou (endereços e começo do texto de cada quadro), sem senha nem dados de hóspede
// Devolve também um resumo curto (endereço e começo do texto de cada quadro), que vai junto no erro gravado no banco:
// assim o painel de Integrações mostra onde a tela parou sem precisar abrir o registro da VPS (04/12/2026).
async function diagnostico(page, etapa, max = 300) {
  const resumo = [];
  for (const f of page.frames()) {
    const tx = (await f.locator("body").innerText({ timeout: 2000 }).catch(() => "")).replace(/\s+/g, " ").slice(0, max);
    const campos = await f.locator("input").evaluateAll((els) => els.map((e) => `${e.type}:${e.name || e.getAttribute("formcontrolname") || e.placeholder || ""}:${e.value ? "preenchido" : "vazio"}`)).catch(() => []);
    log(`[${etapa}] quadro ${f.url().slice(0, 80)} | campos ${campos.join(", ")} | texto: ${tx}`);
    let host = f.url(); try { host = new URL(f.url()).host + new URL(f.url()).pathname; } catch { /* about:blank */ }
    resumo.push(`${host.slice(0, 60)}: ${tx.slice(0, Math.min(max, 400))}`);
  }
  return resumo.join(" || ").slice(0, 1200);
}

async function escolherHotel(page, cnpj) {
  let f = await quadroCom(page, cnpj, 3000);
  await fecharAvisos(page);
  if (!f) {
    // Na janela da pessoa (CDP) a página nunca é recarregada: no PMS 12.1.2612.1 recarregar perde a sessão
    if (!CDP) await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.locator(".toolbar-profile-container").first().click({ timeout: 30000 }).catch(() => {});
    await espera(800);
    await page.evaluate(() => document.querySelector(".tenant-selection__action")?.click());
    f = await quadroCom(page, cnpj, 30000);
    if (!f && CDP && (await quadroCom(page, { css: 'input[type="password"]' }, 2000)))
      throw new Error("precisa de login manual: a sessão do PMS expirou; entre no PMS na janela do Chrome do robô no computador do escritório");
    if (!f) throw new Error("a lista de empresas não apareceu");
    await fecharAvisos(page);
  }
  const acessar = f.locator("div", { hasText: cnpj }).filter({ has: f.getByText("Acessar", { exact: true }) }).last()
    .getByText("Acessar", { exact: true });
  // Ao entrar na empresa o PMS abre a Home e pede o painel: guarda essa resposta para o lerHotel (sem recarregar)
  page.__painel = page.waitForResponse((r) => /reservationReport\/propertydashboard/.test(r.url()) && r.ok(), { timeout: 90000 });
  page.__painel.catch(() => {});
  try {
    await acessar.click({ timeout: 30000 });
  } catch (e) {
    // 19/11/2026: o clique em "Acessar" passou a esgotar o tempo. Registra o que está na tela (sem senha nem hóspede)
    // e tenta de novo depois de fechar algum aviso que esteja por cima da lista.
    await diagnostico(page, "empresa", 900);
    for (const fr of page.frames()) {
      const avisos = await fr.locator('[role="dialog"], .modal, .cdk-overlay-pane, .mat-dialog-container, .swal2-popup').evaluateAll(
        (els) => els.filter((el) => el.offsetParent !== null).map((el) => el.innerText.replace(/\s+/g, " ").slice(0, 300))).catch(() => []);
      if (avisos.length) log(`[empresa] aviso por cima em ${fr.url().slice(0, 60)}: ${avisos.join(" || ")}`);
    }
    const botoes = await f.getByText("Acessar", { exact: true }).evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const topo = document.elementFromPoint(x, y);
      return `${el.tagName}.${el.className} ${Math.round(r.width)}x${Math.round(r.height)} @${Math.round(x)},${Math.round(y)} por cima: ${topo ? `${topo.tagName}.${topo.className}`.slice(0, 80) : "nada"}`;
    })).catch(() => []);
    log(`[empresa] botões "Acessar": ${botoes.length} · ${botoes.slice(0, 4).join(" | ")}`);
    if (!(await fecharAvisos(page))) { await page.keyboard.press("Escape").catch(() => {}); await espera(800); }
    await acessar.click({ timeout: 15000 });
  }
  const fim = Date.now() + 60000;
  let repetiu = false;
  while (Date.now() < fim) {
    await espera(1000);
    // Logo depois do login, o aviso de segurança da TOTVS às vezes engole o clique em "Acessar" (05/12/2026):
    // se a lista continua na tela depois de 15 s, fecha o aviso e clica de novo, uma vez
    if (!repetiu && Date.now() > fim - 45000 && (await quadroCom(page, cnpj, 500))) {
      repetiu = true;
      await fecharAvisos(page);
      log("[empresa] a lista continuou na tela: cliquei em Acessar de novo");
      await acessar.click({ timeout: 15000 }).catch(() => {});
      continue;
    }
    if (!(await quadroCom(page, cnpj, 500))) {
      const t = await page.locator("body").innerText().catch(() => "");
      if (/PMS SaaS/.test(t) && !/Carregando/.test(t.slice(0, 30))) return;
    }
  }
  throw new Error("o PMS não abriu depois de escolher a empresa");
}

const RODAPE = {
  bloqueadas: "bloqueadas", disponiveis: "disponiveis", ocupacao: "ocupadas",
  "ocup. individuais": "individuais", "ocup. grupo": "grupo", "ocup. confirmada": "confirmadas",
  "ocup. a confirmar": "a_confirmar", tentativas: "tentativas",
};
function juntarDisponibilidade(respostas, inicio) {
  const dias = new Map();
  let uhs = null;
  for (const a of respostas) {
    const tipos = new Map((a?.roomTypeList ?? []).map((t) => [Number(t.id), String(t.name ?? "")]));
    uhs = (a?.roomTypeList ?? []).reduce((s, t) => s + (Number(t.total) || 0), 0) || uhs;
    for (const linha of a?.footerList ?? []) {
      const campo = RODAPE[semAcento(linha?.name)];
      if (!campo) continue;
      for (const v of linha?.values ?? []) {
        const dia = String(v?.dateFormatted ?? "").slice(0, 10);
        if (dia < inicio) continue;
        const d = dias.get(dia) ?? { dia, por_tipo: [] };
        d[campo] = v?.number ?? null;
        if (campo === "ocupadas") d.ocupacao = v?.percentage ?? null;
        dias.set(dia, d);
      }
    }
    for (const x of a?.availabilityList ?? []) {
      const d = dias.get(String(x?.day ?? "").slice(0, 10));
      if (d) d.por_tipo.push({ tipo: tipos.get(Number(x.roomTypeId)) ?? String(x.roomTypeId), total: x.roomTotal,
        ocupadas: x.occupiedRooms, disponiveis: x.availableRooms, bloqueadas: x.blockedQuantity });
    }
  }
  return { uhs, dias: [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia)) };
}

async function lerHotel(page, h, ctx) {
  // Painel: a resposta que o próprio PMS recebe ao abrir a Home (e o token dessa chamada, só na memória)
  let r;
  if (CDP) {
    // Se a empresa escolhida já era a aberta, o PMS não volta à Home: abre a Home pelo próprio roteador da página
    // (o mesmo que um clique no menu faz), sem recarregar
    r = await Promise.race([page.__painel ?? Promise.reject(new Error("sem painel")), espera(25000).then(() => null)]).catch(() => null);
    if (!r) {
      const resp = page.waitForResponse((x) => /reservationReport\/propertydashboard/.test(x.url()) && x.ok(), { timeout: 60000 });
      await page.evaluate(async () => {
        const ir = (u) => { history.pushState({}, "", u); dispatchEvent(new PopStateEvent("popstate", { state: {} })); };
        ir("/not-found"); await new Promise((ok) => setTimeout(ok, 1500)); ir("/dashboard");
      });
      r = await resp;
    }
  } else {
    const resp = page.waitForResponse((x) => /reservationReport\/propertydashboard/.test(x.url()) && x.ok(), { timeout: 90000 });
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    r = await resp;
  }
  page.__painel = null;
  const token = r.request().headers()["authorization"];
  const o = (await r.json())?.overview ?? {};
  const painel = {
    ocupacao: o.occupationPercentage, ocupacao_prevista: o.predictedOccupationPercentage,
    ocupadas: o.totalOccupiedRoom, livres: o.totalAvailableRoom, bloqueadas: o.totalBlockedRoom,
    checkins: o.totalCheckIn, checkouts: o.totalCheckOut,
    checkins_previstos: o.totalEstimatedCheckIn, checkouts_previstos: o.totalEstimatedCheckOut,
    walk_in: o.totalWalkIn, day_use: o.totalDayUse,
  };
  // Disponibilidade: mesma chamada que a grade do PMS faz, de 30 em 30 dias, de dentro da página
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
  const respostas = [];
  let disponibilidade = null, erroDisp = null;
  try {
    if (!h.propriedade) throw new Error("hotel sem número de propriedade");
    for (let desloc = 0; desloc < DIAS_PREVISAO; desloc += 30) {
      const d = new Date(`${hoje}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + desloc);
      const url = `${DISPONIBILIDADE}/Availability/${h.propriedade}/roomtypes?InitialDate=${d.toISOString().slice(0, 10)}T00:00:00&Period=30&culture=pt-BR`;
      respostas.push(await page.evaluate(async ([u, t]) => {
        const x = await fetch(u, { headers: { Authorization: t, Accept: "application/json" } });
        if (!x.ok) throw new Error(`disponibilidade HTTP ${x.status}`);
        return x.json();
      }, [url, token]));
    }
    disponibilidade = juntarDisponibilidade(respostas, hoje);
  } catch (e) { erroDisp = e.message.split("\n")[0]; }
  return { hotel: h.id, ok: true, nome_no_pms: o.propertyName ?? null, propriedade: h.propriedade, painel, disponibilidade,
    ...(erroDisp ? { aviso: erroDisp } : {}), _token: token };
}

// ---------- reservas por quarto, UHs e bloqueios (para a página de Reservas e o Mapa) ----------
async function lerReservas(page, h, token) {
  const pid = h.propriedade;
  if (!pid) throw new Error("hotel sem número de propriedade");
  const get = (url) => page.evaluate(async ([u, t]) => {
    const r = await fetch(u, { headers: { Authorization: t, Accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${new URL(u).pathname}`);
    return r.json();
  }, [url, token]);
  const lista = (j) => (Array.isArray(j) ? j : j?.items ?? []);

  const quartos = lista(await get(`https://group02.totvshospitalidade.com/pms/api/properties/${pid}/rooms?_expandables=ChildRoomIdList&culture=pt-BR`));
  const uhs = quartos.map((q) => ({ uh_id: q.id, numero: String(q.roomNumber ?? q.id), tipo_id: q.roomTypeId ?? q.roomType?.id ?? null,
    tipo: q.roomType?.name ?? q.roomTypeName ?? null, andar: q.floor ?? null, ativa: q.isActive !== false, fora_inventario: !!q.outOfInventory }));

  const motivos = new Map();
  try {
    for (const m of lista(await get(`https://group02.totvshospitalidade.com/pms/api/reason/${pid}/getallreason?culture=pt-BR`)))
      motivos.set(Number(m.id), m.reasonName ?? m.name ?? m.description ?? null);
  } catch { /* sem motivos: o bloqueio fica sem nome */ }

  // Todas as reservas, status por status (1 Confirmada, 2 Check-In, 3 Check-Out, 4 Pendente, 5 No-Show, 6 Cancelada; 0 e 7–9 por garantia)
  const linhas = [];
  for (const st of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    for (let pg = 1; pg <= 200; pg++) {
      const j = await get(`https://group03.totvshospitalidade.com/booking/api/booking/searchv2?page=${pg}&pageSize=100&order=&guestReservationItemStatusId=${st}&culture=pt-BR`);
      linhas.push(...(j?.items ?? []));
      if (!j?.hasNext) break;
    }
  }
  // A busca acima para em 1500 linhas por status (sem ordem de data): os check-outs recentes não vêm.
  // Complementos: os check-outs do dia (checkOutToday) e, uma a uma pelo código (freeCodeSearch), as reservas que o
  // banco pede para conferir (status velho ou só nas transações; pms_robo_reservas_conferir). Estas valem por cima.
  const extras = [];
  try {
    for (let pg = 1; pg <= 20; pg++) {
      const j = await get(`https://group03.totvshospitalidade.com/booking/api/booking/searchv2?checkOutToday=true&page=${pg}&pageSize=100&order=&culture=pt-BR`);
      extras.push(...(j?.items ?? []));
      if (!j?.hasNext) break;
    }
  } catch (e) { log(`  ${h.id}: check-outs do dia falharam: ${e.message}`); }
  let conferidas = 0;
  try {
    const codigos = (await rpc("pms_robo_reservas_conferir", { p_segredo: SEGREDO, p_hotel: h.id, p_limite: 80 })) ?? [];
    for (const c of codigos) {
      try {
        const j = await get(`https://group03.totvshospitalidade.com/booking/api/booking/searchv2?freeCodeSearch=${encodeURIComponent(c)}&page=1&pageSize=50&order=&culture=pt-BR`);
        extras.push(...(j?.items ?? []).filter((x) => x.reservationItemCode === c));
        conferidas++;
      } catch { /* tenta de novo na próxima rodada */ }
      await espera(150 + Math.random() * 250);
    }
  } catch (e) { log(`  ${h.id}: conferência por código falhou: ${e.message}`); }
  if (extras.length) {
    const idsExtras = new Set(extras.map((x) => x.reservationItemId));
    const vistos = new Set();
    const juntas = [...linhas.filter((x) => !idsExtras.has(x.reservationItemId)), ...extras]
      .filter((x) => { const k = `${x.reservationItemId}|${x.guestReservationItemId ?? x.guestName ?? ""}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
    linhas.length = 0; linhas.push(...juntas);
  }
  log(`  ${h.id}: ${extras.length} linhas extras (check-outs do dia + ${conferidas} reservas conferidas pelo código)`);
  const porItem = new Map();
  for (const x of linhas) {
    const id = x.reservationItemId;
    if (id == null) continue;
    const e = porItem.get(id) ?? { item_id: id, codigo: x.reservationItemCode ?? null, grupo_codigo: x.reservationGroupCode ?? null,
      grupo_nome: x.groupName || null, uh_id: x.roomId || null, uh_numero: x.roomNumber || null, tipo_id: x.receivedRoomTypeId ?? null,
      tipo: x.receivedRoomTypeName ?? null, checkin: String(x.arrivalDate ?? "").slice(0, 10) || null, checkout: String(x.departureDate ?? "").slice(0, 10) || null,
      status_id: x.reservationItemStatusId ?? x.guestReservationItemStatusId ?? null, status: x.reservationItemStatusName ?? x.guestReservationItemStatusName ?? null,
      hospede: null, adultos: 0, criancas: 0, hospedes: 0, vip: false, fora_inventario: !!x.outOfInventory };
    e.hospedes++;
    e.adultos = Math.max(e.adultos, Number(x.adultsCount) || 0);
    e.criancas = Math.max(e.criancas, Number(x.childCount) || 0);
    if (x.guestIsVip) e.vip = true;
    if ((x.isMain || !e.hospede) && x.guestName && !x.guestIsIncognito) e.hospede = String(x.guestName).trim();
    porItem.set(id, e);
  }

  // Bloqueios de UH: vêm na disponibilidade (janelas de 30 dias), de 60 dias atrás a ~10 meses à frente
  const bloqueios = new Map();
  const hoje = new Date(Date.now() - 3 * 3600000);
  for (let d = -60; d <= 300; d += 30) {
    const ini = new Date(hoje.getTime() + d * 86400000).toISOString().slice(0, 10);
    try {
      const a = await get(`${DISPONIBILIDADE}/Availability/${pid}/roomtypes?InitialDate=${ini}T00:00:00&Period=30&culture=pt-BR`);
      for (const b of a?.roomsBlocked ?? []) {
        bloqueios.set(b.id, { bloqueio_id: b.id, uh_id: b.roomId || null, inicio: String(b.blockingStartDate ?? "").slice(0, 10) || null,
          fim: String(b.blockingEndDate ?? "").slice(0, 10) || null, motivo: motivos.get(Number(b.reasonId)) ?? null,
          comentario: b.comments ? String(b.comments).slice(0, 200) : null });
      }
    } catch { /* uma janela que falhou não impede as outras */ }
  }
  const dados = { uhs, estadias: [...porItem.values()], bloqueios: [...bloqueios.values()] };
  const g = await rpc("pms_robo_gravar_reservas", { p_segredo: SEGREDO, p_hotel: h.id, p_dados: dados });
  // Primeira chegada do hotel no PMS: o histórico só para de buscar o passado depois de passar dela
  const primeira = dados.estadias.map((e) => e.checkin).filter(Boolean).sort()[0] ?? null;
  return { uhs: uhs.length, estadias: dados.estadias.length, bloqueios: dados.bloqueios.length, gravado: g, primeira };
}

// ---------- hóspedes, detalhes e histórico de cada reserva (pedido do dono, 08/11/2026) ----------
// Fila vem do banco (pms_robo_detalhes_fila, supabase/pms_hospedes_releitura.sql): mudadas no PMS e do dia a cada rodada,
// nunca lidas aos poucos, próximos 30 dias a cada 6 h, mais distantes e saídas da semana a cada 24 h.
// Por reserva: hóspedes da reserva → detalhes (observações, criação, alteração, total) → cadastro de cada hóspede →
// histórico de alterações. O IP de quem alterou no PMS não se copia.
const LIMITE_DETALHES = Number(process.env.LIMITE_DETALHES || 80);
const localTz = (v) => {
  if (!v) return null;
  const s = String(v);
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}T${br[4]}:${br[5]}:${br[6] ?? "00"}-03:00`;
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/);
  if (iso) return /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${iso[1]}T${iso[2]}-03:00`;
  return null;
};
const txt = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim());
const fone = (o) => (o && (o.number || o.Number) ? `${o.countryCode ? `+${String(o.countryCode).replace(/^\+/, "")} ` : ""}${o.number ?? o.Number}` : null);

async function lerDetalhes(page, h, token) {
  // Cada consulta espera no máximo 8 s (o cadastro de hóspede sem ficha às vezes demora e volta 504)
  const get = (url) => page.evaluate(async ([u, t]) => {
    const c = new AbortController(); const tm = setTimeout(() => c.abort(), 8000);
    try {
      const r = await fetch(u, { headers: { Authorization: t, Accept: "application/json" }, signal: c.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${new URL(u).pathname}`);
      return r.json();
    } finally { clearTimeout(tm); }
  }, [url, token]);
  const fila = (await rpc("pms_robo_detalhes_fila", { p_segredo: SEGREDO, p_hotel: h.id, p_limite: LIMITE_DETALHES })) ?? [];
  const B = "https://group03.totvshospitalidade.com/booking/api";
  let lote = { hospedes: [], reserva_hospedes: [], detalhes: [], historico: [] };
  const soma = { reservas: 0, hospedes: 0, historico: 0, erros: 0 };
  const gravar = async () => {
    if (!lote.detalhes.length && !lote.hospedes.length) return;
    await rpc("pms_robo_gravar_hospedes", { p_segredo: SEGREDO, p_hotel: h.id, p_dados: lote });
    lote = { hospedes: [], reserva_hospedes: [], detalhes: [], historico: [] };
  };
  for (const { item_id: item, status_id: st } of fila) {
    // A ficha completa (documento, endereço, nascimento) só existe depois do check-in: nas futuras, só o contato dos detalhes
    const comFicha = st === 2 || st === 3;
    try {
      const gs = await get(`${B}/reservationItem/${item}/guestReservationItems?culture=pt-BR`);
      const hospedes = Array.isArray(gs) ? gs : gs?.items ?? [];
      const principal = hospedes.find((g) => g.isMain) ?? hospedes[0];
      const guestDe = new Map();
      for (const g of hospedes.slice(0, 12)) {
        if (comFicha) try {
          const p = await get(`${B}/guestReservationItem/${g.guestReservationItemId}?culture=pt-BR`);
          if (p?.guestId) {
            guestDe.set(g.guestReservationItemId, p.guestId);
            const end = p.addressLocation ?? {};
            lote.hospedes.push({ guest_id: p.guestId, person_id: txt(p.personId), nome: txt(p.fullName ?? g.fullName), email: txt(p.email),
              telefone: fone(p.phone), celular: p.mobilePhoneNumber ? `${p.mobilePhoneCountrycode ? `+${p.mobilePhoneCountrycode} ` : ""}${p.mobilePhoneNumber}` : null,
              nascimento: txt(p.birthDate)?.slice(0, 10) ?? null, sexo: txt(p.gender), documento_tipo_id: p.documentTypeId ?? null, documento: txt(p.documentInformation),
              rua: txt(p.streetName ?? end.streetName), numero: txt(p.streetNumber ?? end.streetNumber), complemento: txt(p.additionalAddressDetails ?? end.additionalAddressDetails),
              bairro: txt(p.neighborhood ?? end.neighborhood), cep: txt(p.postalCode ?? end.postalCode), cidade: txt(p.cityName), estado: txt(p.stateName),
              uf: txt(p.divisionCode ?? end.divisionCode), pais: txt(p.countryName), motivo_viagem: txt(p.purposeOfTrip), tipo_hospede: null });
            soma.hospedes++;
          }
        } catch { /* hóspede sem cadastro: fica só o nome */ }
        lote.reserva_hospedes.push({ guest_item_id: g.guestReservationItemId, item_id: item, guest_id: guestDe.get(g.guestReservationItemId) ?? null,
          nome: txt(g.fullName), principal: !!g.isMain, crianca: !!g.isChild, idade_crianca: g.childAge ?? null, vip: !!g.isVip, status: txt(g.status) });
        await espera(40 + Math.random() * 80);
      }
      let d = null;
      if (principal) { try { d = await get(`${B}/booking/searchDetails/${principal.guestReservationItemId}?culture=pt-BR`); } catch { /* sem detalhes */ } }
      // Hóspede principal sem cadastro lido: fica com o contato que vem nos detalhes da reserva
      if (d?.guestId && principal && !guestDe.has(principal.guestReservationItemId)) {
        guestDe.set(principal.guestReservationItemId, d.guestId);
        lote.hospedes.push({ guest_id: d.guestId, nome: txt(d.guestName ?? principal.fullName), email: txt(d.guestEmail),
          telefone: fone(d.mainGuestPhone) ?? txt(d.guestPhoneNumber),
          celular: d.mainGuestMobilePhoneNumber ? `${d.mainGuestMobilePhoneCountrycode ? `+${d.mainGuestMobilePhoneCountrycode} ` : ""}${d.mainGuestMobilePhoneNumber}` : null,
          tipo_hospede: txt(d.guestTypeName) });
        const rh = lote.reserva_hospedes.find((x) => x.guest_item_id === principal.guestReservationItemId);
        if (rh) rh.guest_id = d.guestId;
        soma.hospedes++;
      }
      let comHistorico = false;
      try {
        const hi = await get(`https://pms.totvshospitalidade.com/dataextractor/api/reservation/${item}?culture=pt-BR`);
        for (const ev of hi?.reservationList ?? []) {
          const campos = (ev.events ?? []).flatMap((e) => (e.details ?? []).map((c) => ({ campo: c.fieldName ?? null, nome: c.fieldNameTranslated ?? c.fieldName ?? null,
            antes: c.before === "" ? null : c.before ?? null, depois: c.after === "" ? null : c.after ?? null })));
          lote.historico.push({ evento_id: String(ev.id), item_id: item, quando: localTz(ev.date), usuario: txt(ev.userName), tipo: txt(ev.aggregateType), acao: txt(ev.statusMessage), campos });
          soma.historico++;
        }
        comHistorico = true;
      } catch { /* sem histórico nesta rodada */ }
      lote.detalhes.push({ item_id: item, reserva_codigo: txt(d?.reservationCode), codigo: txt(d?.reservationItemCode), guest_id: d?.guestId ?? guestDe.get(principal?.guestReservationItemId) ?? null,
        criada_por: txt(d?.fullNameUserCreator), criada_em: localTz(d?.creationTime), alterada_por: txt(d?.fullNameUserModifield), alterada_em: localTz(d?.lastModificationTime),
        total: d?.total ?? null, total_arr: d?.totalARR ?? null, segmento: txt(d?.marketSegmentName), origem: txt(d?.businessSourceName), tarifa: txt(d?.ratePlanName),
        grupo: txt(d?.groupName), tipo_hospede: txt(d?.guestTypeName), adultos: d?.adultsCount ?? null, criancas: d?.childCount ?? null,
        obs_internas: txt(d?.internalComments), obs_externas: txt(d?.externalComments), obs_item_internas: txt(d?.reservationItemInternalComments),
        obs_item_externas: txt(d?.reservationItemExternalComments), numero_externo: txt(d?.externalReservationNumber),
        hospede_nome: txt(d?.guestName), hospede_email: txt(d?.guestEmail), hospede_telefone: fone(d?.mainGuestPhone) ?? txt(d?.guestPhoneNumber),
        hospede_celular: d?.mainGuestMobilePhoneNumber ? `${d.mainGuestMobilePhoneCountrycode ? `+${d.mainGuestMobilePhoneCountrycode} ` : ""}${d.mainGuestMobilePhoneNumber}` : null, com_historico: comHistorico });
      soma.reservas++;
    } catch { soma.erros++; }
    if (lote.detalhes.length >= 15) await gravar();
    await espera(150 + Math.random() * 300);
  }
  await gravar();
  return soma;
}

// ---------- histórico (relatórios Metabase do PMS, mês a mês) ----------
const EBS = "https://ebs.totvshospitalidade.com/report";
const RELATORIOS = { kpi: 7408, reservas: 364, recebimentos: 9, transacoes: 4 }; // metabaseKey de cada relatório no menu do PMS
const LIMITE_NAVEGACOES = Number(process.env.LIMITE_HISTORICO || 150); // por hotel e rodada (carga do passado aos poucos)
const MESES_VAZIOS_PARA_PARAR = 6;

const ymd = (d) => d.toISOString().slice(0, 10);
const inicioMes = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const somaMes = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
const fimMes = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));

// "01/10/2026", "30/10/2026 03:00:00" ou ISO -> "2026-10-01"
function dataDe(v) {
  if (v == null || v === "") return null;
  const s = String(v);
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return iso ? iso[1] : null;
}
function instanteDe(v) {
  if (v == null || v === "" || /não cancel/i.test(String(v))) return null;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
  const d = dataDe(s);
  return d ? `${d}T${(s.match(/(\d{2}:\d{2}:\d{2})/) || [, "00:00:00"])[1]}-03:00` : null;
}
const numero = (v) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

// Acha a coluna pelo nome (sem acento, minúsculas)
function colunas(cols) {
  const nomes = cols.map((c) => semAcento(c.display_name ?? c.name));
  return (re) => nomes.findIndex((n) => re.test(n));
}

function normalizar(relatorio, j) {
  const cols = j?.data?.cols ?? [], rows = j?.data?.rows ?? [];
  const c = colunas(cols);
  if (relatorio === "kpi") {
    const i = { dia: c(/data refer/), cat: c(/categoria/), disp: c(/disponiveis/), bloq: c(/bloqueadas/), tot: c(/total uhs/), ocup: c(/ocupadas/), rec: c(/receita/) };
    return rows.map((r) => ({ dia: dataDe(r[i.dia]), categoria: r[i.cat], disponiveis: numero(r[i.disp]), bloqueadas: numero(r[i.bloq]),
      total: numero(r[i.tot]), ocupadas: numero(r[i.ocup]), receita: numero(r[i.rec]) })).filter((x) => x.dia);
  }
  if (relatorio === "reservas") {
    // A coluna do nome do hóspede ("Hóspede") nunca é lida
    const i = { canal: c(/channel name/), reserva: c(/^reserva$/), loc: c(/localizador/), criada: c(/data integra/), empresa: c(/^empresa$/),
      tarifa: c(/rateplan|tarifa/), uh: c(/uh cobrada|^uh$/), ci: c(/checkin/), co: c(/checkout/), valor: c(/total diarias/),
      status: c(/status/), canc: c(/cancelamento/) };
    return rows.map((r) => ({ reserva: r[i.reserva] != null ? String(r[i.reserva]) : null, canal: r[i.canal], localizador_canal: r[i.loc] != null ? String(r[i.loc]) : null,
      criada_em: instanteDe(r[i.criada]), empresa: r[i.empresa], tarifa: r[i.tarifa], uh: r[i.uh], checkin: dataDe(r[i.ci]), checkout: dataDe(r[i.co]),
      valor_diarias: numero(r[i.valor]), status: r[i.status], cancelada_em: instanteDe(r[i.canc]) })).filter((x) => x.reserva);
  }
  if (relatorio === "recebimentos") {
    const i = { grupo: c(/^grupo$/), tipo: c(/^tipo$/), dia: c(/^data$/), valor: c(/valor liquido/) };
    return rows.map((r) => ({ dia: dataDe(r[i.dia]), grupo: r[i.grupo], tipo: r[i.tipo], valor: numero(r[i.valor]) })).filter((x) => x.dia);
  }
  if (relatorio === "transacoes") {
    // Só os campos do lançamento e da reserva. Nunca: Hóspede, CPF/CNPJ, cliente, nome da conta, contato, e-mail, telefone.
    const i = { dia: c(/^datalancto$/), reserva: c(/^numreservapms$/), uh: c(/^uh$/), tipo_uh: c(/^tipouh$/), status: c(/^statusrsv$/),
      origem: c(/^origemrsv$/), segmento: c(/^segmentorsv$/), tarifa: c(/^rateplan$/), pernoites: c(/^pernoites$/), chegada: c(/^datachegada$/),
      partida: c(/^datapartida$/), conta: c(/^tipoconta$/), item: c(/^tipoitem$/), cod: c(/^codreduzido$/), desc: c(/^lactodescricao$/),
      valor: c(/^valor$/), obs: c(/^observacao$/), est: c(/^estornado$/) };
    const vistos = new Map();
    return rows.map((r) => {
      const x = { dia: dataDe(r[i.dia]), reserva: r[i.reserva] ?? null, uh: r[i.uh] ?? null, tipo_uh: r[i.tipo_uh] ?? null, status_reserva: r[i.status] ?? null,
        origem: r[i.origem] ?? null, segmento: r[i.segmento] ?? null, tarifa: r[i.tarifa] ?? null, pernoites: numero(r[i.pernoites]),
        chegada: dataDe(r[i.chegada]), partida: dataDe(r[i.partida]), conta_tipo: r[i.conta] ?? null, item_tipo: r[i.item] ?? null,
        codigo: r[i.cod] ?? null, descricao: r[i.desc] ?? null, valor: numero(r[i.valor]), estornado: /estornad/i.test(String(r[i.est] ?? "")),
        observacao: r[i.obs] && r[i.obs] !== "-" ? String(r[i.obs]).slice(0, 160) : null };
      x.grupo = grupoTransacao(x);
      const base = [x.dia, x.reserva, x.uh, x.conta_tipo, x.item_tipo, x.codigo, x.descricao, x.valor, x.estornado].join("|");
      const n = (vistos.get(base) ?? 0) + 1; vistos.set(base, n);
      x.chave = createHash("sha1").update(`${base}|${n}`).digest("hex");
      return x;
    }).filter((x) => x.dia && x.valor != null);
  }
  return [];
}

// Classificação do Brasico para cada lançamento
function grupoTransacao(x) {
  const t = semAcento(`${x.item_tipo ?? ""}`), d = semAcento(`${x.descricao ?? ""}`);
  if (/payment|pagamento/.test(t)) return "Pagamento";
  if (/tax|taxa/.test(t) || /taxa de servico|(^|[^a-z])iss([^a-z]|$)|taxa de turismo|taxa municipal/.test(d)) return "Taxa";
  if (/daily|diaria/.test(t) || /^diaria|^hospedagem|diferenca de diaria/.test(d)) return "Diária";
  if (/point of sale/.test(t) || /restaurante|(^|[^a-z])bar([^a-z]|$)|a&b|aliment|bebida|frigobar|(^|[^a-z])menu([^a-z]|$)|room service/.test(d)) return "Consumo";
  if (/massagem|tratamento|(^|[^a-z])spa([^a-z]|$)|facial|ayurveda|detox|shiatsu|facelift|reflexolog|drenagem/.test(d)) return "Spa";
  return "Serviço";
}

async function lerMetabase(pagina, permissao, ini, fim) {
  await pagina.goto(`${EBS}/MetabaseReport?auth=${permissao}&StartDate=${ini}&EndDate=${fim}`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await pagina.waitForURL(/metabase\.totvshospitalidade\.com\/embed\/question\//, { timeout: 30000 });
  const tok = new URL(pagina.url()).pathname.split("/").pop();
  return pagina.evaluate(async (t) => {
    let ultimo = "";
    for (let i = 0; i < 3; i++) {
      const ctl = new AbortController();
      const relogio = setTimeout(() => ctl.abort(), 45000);
      try {
        const r = await fetch(`/api/embed/card/${t}/query`, { signal: ctl.signal });
        const j = await r.json().catch(() => null);
        if (j?.data?.rows) return j;
        ultimo = `HTTP ${r.status} ${j?.error ?? j?.status ?? ""}`.trim();
      } catch (e) { ultimo = ctl.signal.aborted ? "tempo esgotado (45 s)" : String(e); }
      finally { clearTimeout(relogio); }
      await new Promise((ok) => setTimeout(ok, 3000));
    }
    throw new Error(`o relatório não respondeu: ${ultimo}`);
  }, tok);
}

// Decide os meses a ler: os recentes e futuros sempre que estiverem velhos; o passado aos poucos até achar o começo do hotel
function mesesParaLer(h, relatorio, lidos, agora) {
  const atual = inicioMes(agora);
  const meus = new Map(lidos.filter((x) => x.hotel === h.id && x.relatorio === relatorio).map((x) => [x.mes, x]));
  const velho = (mes, horas) => { const x = meus.get(ymd(mes)); return !x || agora - new Date(x.lido_em) > horas * 3600000; };
  const fila = [];
  // Só o passado e o mês atual: KPIs e recebimentos do futuro vêm zerados, e as reservas são filtradas pela data
  // em que foram feitas (as com chegada no futuro entram pelo mês em que foram criadas)
  const futuros = 0;
  for (let n = -1; n <= futuros; n++) {
    const m = somaMes(atual, n);
    if (velho(m, n <= 3 ? 1 : 24)) fila.push(ymd(m));
  }
  // Passado: meses ainda não lidos (ou lidos antes do fim do mês + 7 dias), do mais novo para o mais velho
  if (!h.historico_completo?.[relatorio]) {
    for (let n = -2; n >= -180; n--) {
      const m = somaMes(atual, n);
      const x = meus.get(ymd(m));
      const fechou = new Date(fimMes(m).getTime() + 8 * 86400000);
      if (!x || new Date(x.lido_em) < fechou) fila.push(ymd(m));
    }
  } else {
    // Histórico completo: ainda busca os meses que ficaram sem leitura no meio (falharam numa rodada)
    const lidosDesc = [...meus.keys()].sort();
    const maisVelho = lidosDesc[0];
    for (let n = -2; n >= -180 && maisVelho; n--) {
      const m = ymd(somaMes(atual, n));
      if (m < maisVelho) break;
      if (!meus.get(m)) fila.push(m);
    }
  }
  return fila;
}

async function historico(page, ctx, h, token, lidos) {
  const resumo = { kpi: 0, reservas: 0, recebimentos: 0, erros: [] };
  const menu = await page.evaluate(async (t) => (await fetch("https://ebs.totvshospitalidade.com/report/api/MenuReports?culture=pt-BR",
    { headers: { Authorization: t, Accept: "application/json" } })).json(), token);
  // Catálogo de relatórios do PMS no banco (para escolher o que mais trazer)
  if (Array.isArray(menu)) await rpc("pms_robo_gravar_menu", { p_segredo: SEGREDO, p_hotel: h.id, p_itens: menu }).catch((e) => log(`  ${h.id}: catálogo de relatórios não gravou: ${e.message}`));
  const atual = ymd(inicioMes(new Date()));
  // Um estado por relatório. A permissão de abrir vale uma abertura só, e o PMS devolve a mesma por ~30 s se pedida de novo:
  // por isso os três relatórios andam intercalados (enquanto um espera permissão nova, os outros seguem).
  const estados = [];
  for (const [relatorio, chave] of Object.entries(RELATORIOS)) {
    const item = menu.find((m) => m.metabaseKey === chave);
    if (!item) { resumo.erros.push(`${relatorio}: relatório não está no menu`); continue; }
    estados.push({ relatorio, id: item.reportParameterUId, usadas: new Set(), fila: mesesParaLer(h, relatorio, lidos, new Date()), vazios: 0, parado: false });
  }
  const pedirPermissao = async (id) => (await page.evaluate(async ([i, t]) => (await fetch(`https://ebs.totvshospitalidade.com/report/api/FiltersReport/${i}?culture=pt-BR`,
    { headers: { Authorization: t, Accept: "application/json" } })).json(), [id, token]))?.permissionToken;
  let navegacoes = 0, semPermissaoSeguidas = 0;
  while (navegacoes < LIMITE_NAVEGACOES && resumo.erros.length <= 15) {
    const ativos = estados.filter((e) => !e.parado && e.fila.length);
    if (!ativos.length) break;
    let andou = false;
    for (const e of ativos) {
      if (navegacoes >= LIMITE_NAVEGACOES) break;
      const mes = e.fila[0];
      const passado = mes < atual;
      // Para depois de 6 meses seguidos sem movimento, mas só antes da primeira chegada do hotel (um hotel que parou de
      // usar o PMS tem meses vazios recentes e o histórico mais antigo)
      const antesDoHotel = !h.primeiraChegada || mes < h.primeiraChegada;
      if (passado && antesDoHotel && e.vazios >= MESES_VAZIOS_PARA_PARAR) { e.parado = true; continue; } // passou do começo do hotel
      const permissao = await pedirPermissao(e.id).catch(() => null);
      if (!permissao || e.usadas.has(permissao)) continue; // ainda a mesma: tenta outro relatório
      e.usadas.add(permissao);
      e.fila.shift();
      andou = true;
      const t0 = Date.now();
      // Uma aba nova por abertura
      const pagina = await ctx.newPage();
      try {
        const j = await lerMetabase(pagina, permissao, mes, ymd(fimMes(new Date(`${mes}T00:00:00Z`))));
        navegacoes++;
        const linhas = normalizar(e.relatorio, j);
        const temMovimento = e.relatorio === "kpi" ? linhas.some((x) => (x.ocupadas || 0) > 0 || (x.receita || 0) !== 0) : linhas.length > 0;
        if (passado) e.vazios = temMovimento ? 0 : e.vazios + 1;
        if (e.relatorio === "transacoes") {
          await rpc("pms_robo_gravar_transacoes", { p_segredo: SEGREDO, p_hotel: h.id, p_mes: mes, p_linhas: linhas });
          // O relatório devolve no máximo 2000 linhas: perto disso, relê o mês em quinzenas (a chave de cada lançamento é a mesma)
          if ((j?.data?.rows ?? []).length >= 1900) {
            const fimM = ymd(fimMes(new Date(`${mes}T00:00:00Z`)));
            for (const [a, b] of [[mes, `${mes.slice(0, 8)}15`], [`${mes.slice(0, 8)}16`, fimM]]) {
              let p = null;
              for (let k = 0; k < 40 && !p; k++) { const q = await pedirPermissao(e.id).catch(() => null); if (q && !e.usadas.has(q)) p = q; else await espera(1500); }
              if (!p) { resumo.erros.push(`transacoes ${mes}: sem permissão para a quinzena`); break; }
              e.usadas.add(p);
              const pg = await ctx.newPage();
              try {
                const jq = await lerMetabase(pg, p, a, b);
                navegacoes++;
                const lq = normalizar("transacoes", jq);
                if ((jq?.data?.rows ?? []).length >= 2000) log(`  ${h.id} transacoes ${a}..${b}: 2000 linhas mesmo na quinzena — pode faltar lançamento`);
                await rpc("pms_robo_gravar_transacoes", { p_segredo: SEGREDO, p_hotel: h.id, p_mes: mes, p_linhas: lq });
                log(`  ${h.id} transacoes ${a}..${b}: ${lq.length} linhas (quinzena)`);
              } finally { await pg.close().catch(() => {}); }
            }
          }
        } else {
          await rpc("pms_robo_gravar_mes", { p_segredo: SEGREDO, p_hotel: h.id, p_relatorio: e.relatorio, p_mes: mes, p_linhas: linhas });
        }
        resumo[e.relatorio]++;
        log(`  ${h.id} ${e.relatorio} ${mes.slice(0, 7)}: ${linhas.length} linhas em ${Math.round((Date.now() - t0) / 1000)} s`);
      } catch (err) {
        navegacoes++;
        const msg = err.message.split("\n")[0];
        resumo.erros.push(`${e.relatorio} ${mes}: ${msg}`);
        log(`  ${h.id} ${e.relatorio} ${mes.slice(0, 7)}: falhou em ${Math.round((Date.now() - t0) / 1000)} s: ${msg}`);
      } finally {
        await pagina.close().catch(() => {});
      }
      await espera(800 + Math.random() * 2500); // pausa variável entre aberturas
    }
    if (!andou) {
      if (++semPermissaoSeguidas > 60) { resumo.erros.push("o PMS parou de dar permissões novas"); break; }
      await espera(1500 + Math.random() * 1500);
    } else semPermissaoSeguidas = 0;
  }
  for (const e of estados) {
    if (e.parado) {
      await rpc("pms_robo_historico_completo", { p_segredo: SEGREDO, p_hotel: h.id, p_relatorio: e.relatorio }).catch(() => {});
    }
  }
  return resumo;
}

// ---------- relatórios extras configuráveis (pms_relatorios_config / pms_relatorio_dados) ----------
// O banco diz o que está vencido (retratos de hoje, mês atual, passado que falta); o robô abre cada relatório com as
// datas pedidas e guarda o resultado inteiro (colunas e linhas). A permissão do PMS vale uma abertura só: os pedidos do
// mesmo relatório são intercalados com os de outros enquanto a permissão não muda.
const LIMITE_RELATORIOS = Number(process.env.LIMITE_RELATORIOS || 30);
async function relatoriosExtras(page, ctx, h, token) {
  const fila = (await rpc("pms_robo_relatorios_fila", { p_segredo: SEGREDO, p_hotel: h.id, p_limite: LIMITE_RELATORIOS })) ?? [];
  const soma = { lidos: 0, erros: 0, restantes: 0 };
  if (!fila.length) return soma;
  const menu = await page.evaluate(async (t) => (await fetch("https://ebs.totvshospitalidade.com/report/api/MenuReports?culture=pt-BR",
    { headers: { Authorization: t, Accept: "application/json" } })).json(), token);
  const idDe = new Map((Array.isArray(menu) ? menu : []).map((m) => [Number(m.metabaseKey), m.reportParameterUId]));
  const pedirPermissao = async (id) => (await page.evaluate(async ([i, t]) => (await fetch(`https://ebs.totvshospitalidade.com/report/api/FiltersReport/${i}?culture=pt-BR`,
    { headers: { Authorization: t, Accept: "application/json" } })).json(), [id, token]))?.permissionToken;
  const gravar = (item, colunas, linhas, erro) => rpc("pms_robo_gravar_relatorio", { p_segredo: SEGREDO, p_hotel: h.id, p_chave: item.chave,
    p_ini: item.ini, p_fim: item.fim, p_colunas: colunas, p_linhas: linhas, p_erro: erro });
  const usadas = new Map();
  // O PMS não abre o mesmo relatório duas vezes em menos de ~30 s (a segunda fica parada e estoura o tempo;
  // visto em 13/11/2026 lendo o 11850 dia a dia): entre duas aberturas do mesmo relatório, 35 s, passando outros na frente
  const abertoEm = new Map();
  const INTERVALO_MESMO = 35000;
  const pendentes = [...fila];
  let tentativas = 0;
  while (pendentes.length && tentativas < LIMITE_RELATORIOS * 8) {
    tentativas++;
    const item = pendentes.shift();
    const id = idDe.get(Number(item.chave));
    if (!id) { soma.erros++; await gravar(item, null, null, "relatório não está no menu deste hotel").catch(() => {}); continue; }
    const desde = Date.now() - (abertoEm.get(id) ?? 0);
    if (desde < INTERVALO_MESMO) {
      if (pendentes.some((p) => idDe.get(Number(p.chave)) !== id && Date.now() - (abertoEm.get(idDe.get(Number(p.chave))) ?? 0) >= INTERVALO_MESMO)) {
        pendentes.push(item); tentativas--; continue;
      }
      await espera(INTERVALO_MESMO - desde);
    }
    abertoEm.set(id, Date.now());
    const u = usadas.get(id) ?? new Set(); usadas.set(id, u);
    const perm = await pedirPermissao(id).catch(() => null);
    if (!perm || u.has(perm)) { pendentes.push(item); await espera(1200 + Math.random() * 800); continue; }
    u.add(perm);
    const pg = await ctx.newPage();
    const t0 = Date.now();
    try {
      const j = await lerMetabase(pg, perm, item.ini, item.fim);
      const colunas = (j?.data?.cols ?? []).map((c) => ({ nome: c.display_name ?? c.name ?? null, tipo: c.base_type ?? null }));
      await gravar(item, colunas, j?.data?.rows ?? [], null);
      soma.lidos++;
      log(`  ${h.id} relatório ${item.chave} ${item.ini}..${item.fim}: ${(j?.data?.rows ?? []).length} linhas em ${Math.round((Date.now() - t0) / 1000)} s`);
    } catch (e) {
      soma.erros++;
      const msg = String(e?.message ?? e).split("\n")[0];
      await gravar(item, null, null, msg).catch(() => {});
      log(`  ${h.id} relatório ${item.chave} ${item.ini}..${item.fim}: falhou: ${msg}`);
    } finally { await pg.close().catch(() => {}); }
    await espera(800 + Math.random() * 2000);
  }
  soma.restantes = pendentes.length;
  return soma;
}

async function guardarFalha(page, nome) {
  try {
    mkdirSync(FALHAS, { recursive: true });
    const velhas = readdirSync(FALHAS).sort();
    for (const v of velhas.slice(0, Math.max(0, velhas.length - 9))) rmSync(`${FALHAS}/${v}`);
    writeFileSync(`${FALHAS}/${new Date().toISOString().replace(/[:.]/g, "-")}-${nome}.png`, await page.screenshot());
  } catch { /* sem tela */ }
}

// Passos extras (robos/pms-navegador/extras.mjs, hoje as NFC-e do PDV), baixados do GitHub a cada rodada: mudar esse
// arquivo não exige reiniciar o robô. Sem o arquivo ou com erro, a rodada segue sem eles.
async function carregarExtras() {
  try {
    const r = await fetch("https://api.github.com/repos/k4liel/brasico-site/contents/robos/pms-navegador/extras.mjs?ref=main",
      { headers: { Accept: "application/vnd.github.raw", "User-Agent": "brasico-pms-robo" } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const arquivo = "/tmp/pms-extras.mjs";
    writeFileSync(arquivo, await r.text());
    return await import(`${pathToFileURL(arquivo).href}?v=${Date.now()}`);
  } catch (e) { log(`[extras] não carregou: ${e.message.split(/\r?\n/)[0]}`); return null; }
}

// Modo "janela da pessoa" (04/12/2026): desde a versão 12.1.2612.1 do PMS o login feito pelo robô na VPS não passa, e
// o PMS guarda a sessão só enquanto a janela está aberta (fechar o Chrome ou recarregar a página perde o login).
// Com CDP=http://127.0.0.1:9333 o robô roda no computador do escritório e se liga a um Chrome que fica aberto o tempo
// todo, com perfil próprio (robos/pms-navegador/pc/abrir_chrome_pms.ps1). O login é feito por uma pessoa, na janela; o
// robô nunca digita a senha, nunca recarrega a página e, no fim, só se desliga do Chrome (a janela continua aberta).
// Se a sessão cair, avisa no registro e grava "precisa de login" até alguém entrar de novo.
const CDP = process.env.CDP || "";
const ESPERA_LOGIN_MIN = Number(process.env.ESPERA_LOGIN_MIN || 2);

async function sessaoDaPessoa(page) {
  const fim = Date.now() + ESPERA_LOGIN_MIN * 60000;
  while (Date.now() < fim) {
    const partes = await Promise.all(page.frames().map((f) => f.locator("body").innerText({ timeout: 3000 }).catch(() => "")));
    const t = partes.join(" ");
    if (/Acessar/.test(t) && /CNPJ/.test(t)) return;          // lista de empresas
    // já dentro de uma empresa (em 13/12/2026 o texto "Suporte" do topo virou só ícone: vale também a saudação do painel)
    if (/PMS SaaS/.test(t) && /Suporte|Você está n[oa]\b|Acomodações/.test(t)) return;
    await espera(3000);
  }
  throw new Error("precisa de login manual: a sessão do PMS caiu; entre no PMS na janela do Chrome do robô no computador do escritório");
}

async function rodada() {
  const leitura = { inicio: new Date().toISOString(), hoteis: [] };
  const extras = await carregarExtras();
  // CANAL=chrome usa o Chrome instalado (teste no Windows); na VPS vale o Chromium da imagem
  let browser;
  try {
    if (CDP) {
      // close() de uma ligação por CDP só desliga o robô do Chrome: a janela e a sessão continuam
      browser = await chromium.connectOverCDP(CDP, { timeout: 30000 });
    } else {
      browser = await chromium.launch({ headless: process.env.JANELA !== "1", channel: process.env.CANAL || undefined });
    }
  } catch (e) {
    log(`o navegador não abriu: ${e.message.split("\n")[0]}`);
    return;
  }
  try {
    const cred = (await rpc("pms_robo_credenciais", { p_segredo: SEGREDO }))?.[0];
    if (!CDP && (!cred?.usuario || !cred?.senha)) throw new Error("faltam pms_usuario e pms_senha no Vault");
    const ctx = CDP ? browser.contexts()[0] : await browser.newContext({ locale: "pt-BR", timezoneId: "America/Fortaleza", viewport: { width: 1366, height: 900 } });
    // Desde ~02/12/2026 o PMS carrega 6 quadros do app.getdemo.com.br (tours e avisos de novidades), que num navegador
    // novo, como o do robô a cada rodada, abrem por cima das telas. São só apresentação: o robô não os carrega.
    await ctx.route(/getdemo\.com\.br/, (r) => r.abort()).catch(() => {});
    let page;
    if (CDP) {
      page = ctx.pages().find((p) => p.url().startsWith(BASE));
      if (!page) throw new Error("precisa de login manual: a aba do PMS não está aberta no Chrome do robô");
    } else page = await ctx.newPage();
    try {
      if (CDP) { await sessaoDaPessoa(page); log("sessão ok (janela da pessoa)"); }
      else { await entrar(page, cred.usuario, cred.senha); log("login ok"); }
    } catch (e) { await guardarFalha(page, "login"); throw e; }
    const lidos = (await rpc("pms_robo_meses_lidos", { p_segredo: SEGREDO }).catch(() => [])) ?? [];
    for (const h of cred.hoteis ?? []) {
      try {
        await escolherHotel(page, formataCnpj(h.cnpj));
        const r = await lerHotel(page, h, ctx);
        const token = r._token; delete r._token;
        leitura.hoteis.push(r);
        // Grava o painel e a previsão deste hotel já (19/12/2026): depois de uma parada longa a rodada passava dos
        // 28 min do computador do escritório recuperando reservas e relatórios e era encerrada antes do fim, sem o
        // painel. A mesma execução é atualizada a cada hotel e no fim (supabase/pms_robo_gravar_por_hotel.sql).
        try {
          const g = await rpc("pms_robo_gravar", { p_segredo: SEGREDO,
            p_leitura: { ...leitura, fim: new Date().toISOString() } });
          if (g?.execucao) leitura.execucao = g.execucao;
          r.ja_gravado = true; r.dias_previsao = r.disponibilidade?.dias.length ?? 0; delete r.disponibilidade;
          log(`${h.id}: painel gravado`);
        } catch (e) { log(`${h.id}: painel não gravou agora (vai no fim): ${e.message.split("\n")[0]}`); }
        try {
          const rs = await lerReservas(page, h, token);
          r.reservas = { uhs: rs.uhs, estadias: rs.estadias, bloqueios: rs.bloqueios };
          if (rs.primeira) h.primeiraChegada = `${rs.primeira.slice(0, 7)}-01`;
          log(`${h.id}: reservas · ${rs.uhs} UHs · ${rs.estadias} estadias · ${rs.bloqueios} bloqueios`);
        } catch (e) { log(`${h.id}: reservas falharam: ${e.message.split("\n")[0]}`); }
        try {
          const dt = await lerDetalhes(page, h, token);
          log(`${h.id}: hóspedes e detalhes · ${dt.reservas} reservas · ${dt.hospedes} cadastros · ${dt.historico} registros de histórico${dt.erros ? ` · ${dt.erros} erro(s)` : ""}`);
        } catch (e) { log(`${h.id}: hóspedes e detalhes falharam: ${e.message.split("\n")[0]}`); }
        try {
          const hist = await historico(page, ctx, h, token, lidos);
          r.historico = hist;
          log(`${h.id}: histórico · kpi ${hist.kpi} meses · reservas ${hist.reservas} · recebimentos ${hist.recebimentos}` +
            (hist.erros.length ? ` · ${hist.erros.length} erro(s): ${hist.erros.slice(0, 3).join(" | ")}` : ""));
        } catch (e) { log(`${h.id}: histórico falhou: ${e.message.split("\n")[0]}`); }
        try {
          const rx = await relatoriosExtras(page, ctx, h, token);
          log(`${h.id}: relatórios extras · ${rx.lidos} lidos · ${rx.erros} erro(s)${rx.restantes ? ` · ${rx.restantes} ficaram para a próxima rodada` : ""}`);
        } catch (e) { log(`${h.id}: relatórios extras falharam: ${e.message.split("\n")[0]}`); }
        if (extras?.porHotel) {
          try { await extras.porHotel({ page, ctx, h, token, rpc, segredo: SEGREDO, log }); }
          catch (e) { log(`${h.id}: passos extras falharam: ${e.message.split("\n")[0]}`); }
        }
        log(`${h.id}: ${r.nome_no_pms} · ocupação ${r.painel.ocupacao}% · ocupadas ${r.painel.ocupadas} · livres ${r.painel.livres}` +
          ` · bloqueadas ${r.painel.bloqueadas} · previsão ${r.disponibilidade?.dias.length ?? r.dias_previsao ?? 0} dias${r.aviso ? ` · aviso: ${r.aviso}` : ""}`);
      } catch (e) {
        const msg = e.message.split("\n")[0];
        leitura.hoteis.push({ hotel: h.id, ok: false, erro: msg });
        log(`${h.id}: falhou: ${msg}`);
        await guardarFalha(page, h.id);
        if (msg.startsWith("precisa de login")) { leitura.erro = msg; break; }
      }
    }
    if (CDP) await ctx.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
    else await ctx.close();
  } catch (e) {
    leitura.erro = e.message.split("\n")[0];
    log(`rodada falhou: ${leitura.erro}`);
  } finally {
    await browser.close();
    leitura.fim = new Date().toISOString();
  }
  try {
    const g = await rpc("pms_robo_gravar", { p_segredo: SEGREDO, p_leitura: leitura });
    log(`gravado: ${JSON.stringify(g)}`);
  } catch (e) { log(`não gravou: ${e.message}`); }
}

// Leitura diária do Chef Web (TOTVS) com login próprio (22/11/2026; supabase/chefweb_robo.sql): o módulo vem do GitHub a
// cada vez (robos/chefweb/chefweb.mjs), então mudar a leitura do Chef Web não exige reiniciar o robô. O banco decide se já
// leu hoje (chefweb_robo_comecar); uma falha aqui nunca derruba o robô do PMS.
async function passoChefWeb() {
  try {
    const r = await fetch("https://api.github.com/repos/k4liel/brasico-site/contents/robos/chefweb/chefweb.mjs?ref=main",
      { headers: { Accept: "application/vnd.github.raw", "User-Agent": "brasico-pms-robo" } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const arquivo = "/tmp/chefweb.mjs";
    writeFileSync(arquivo, await r.text());
    const m = await import(`${pathToFileURL(arquivo).href}?v=${Date.now()}`);
    await m.lerChefWeb({ chromium, rpc, segredo: SEGREDO, log });
  } catch (e) { log(`[chefweb] falhou: ${e.message.split(/\r?\n/)[0]}`); }
}

if (!SUPABASE_URL || !ANON || !SEGREDO) { console.error("Faltam SUPABASE_URL, SUPABASE_ANON_KEY ou PMS_ROBO_SEGREDO"); process.exit(1); }
log(`robô do PMS ligado (a cada ${INTERVALO_MIN} min)`);
do {
  await rodada();
  // No modo janela da pessoa (computador do escritório) o Chef Web e a vigia das avaliações ficam com a VPS
  if (!CDP) await passoChefWeb();
  if (process.env.UMA_VEZ) break;
  // Intervalo variável entre as rodadas (75% a 125% do intervalo; com 30 min, entre 22 e 38 min).
  // O intervalo vem do banco a cada rodada (pms_robo_intervalo); sem resposta, vale o INTERVALO_MIN do ambiente.
  // No modo janela da pessoa vale o INTERVALO_MIN do computador (o do banco segura a VPS, que não consegue entrar).
  let minutos = INTERVALO_MIN;
  if (!CDP) try { const v = Number(await rpc("pms_robo_intervalo", { p_segredo: SEGREDO })); if (v >= 10 && v <= 240) minutos = v; } catch { /* usa o do ambiente */ }
  const proxima = minutos * 60000 * (0.75 + Math.random() * 0.5);
  log(`próxima rodada em ${Math.round(proxima / 60000)} min`);
  await espera(proxima);
} while (true);
