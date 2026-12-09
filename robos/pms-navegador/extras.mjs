// Passos extras do robô do PMS, baixados do GitHub a cada rodada (robo.mjs → carregarExtras): mudar este arquivo não exige
// reiniciar o robô na VPS. Cada passo roda dentro da sessão do hotel (página, token) e uma falha aqui nunca derruba a rodada.
//
// NFC-e do PDV (01/12/2026, pedido do dono; supabase/nfce_pms.sql): o PDV do restaurante do Sempre Vivo emite NFC-e pela LAIF
// e o PMS tem a tela "Download XML NFC-e", que baixa um ZIP com os XMLs do período. O banco diz quais períodos ler
// (pms_nfce_robo_pedir), o robô baixa, abre o ZIP e manda os XMLs (pms_nfce_robo_gravar), que viram notas em nfce_notas.
// Nada de dado de cliente vai para o registro do robô: só contagens e o status das chamadas.
import { inflateRawSync } from "node:zlib";

const NFCE_URL = "https://group05.totvshospitalidade.com/pmsintegration/api/BillingInvoiceIntegration/property";
const LOTE = 40;
const legivel = (buf, n) => buf.toString("latin1").replace(/[^ -~ -ÿ]/g, ".").slice(0, n);

// Lê um ZIP (sem biblioteca): diretório central no fim do arquivo, cada arquivo guardado (0) ou comprimido (8)
export function abrirZip(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) throw new Error("ZIP sem diretório central");
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = [];
  for (let k = 0; k < total; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("ZIP com diretório estragado");
    const metodo = buf.readUInt16LE(p + 10);
    const tamComp = buf.readUInt32LE(p + 20);
    const nLen = buf.readUInt16LE(p + 28), xLen = buf.readUInt16LE(p + 30), cLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.subarray(p + 46, p + 46 + nLen).toString("utf8");
    p += 46 + nLen + xLen + cLen;
    if (nome.endsWith("/")) continue;
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(ini, ini + tamComp);
    arquivos.push({ nome, dados: metodo === 8 ? inflateRawSync(dados) : dados });
  }
  return arquivos;
}

// Abre ZIPs dentro de ZIPs e devolve só os XMLs
export function xmlsDe(buf, nome = "download") {
  // ZIP vazio (só o fim do diretório, 22 bytes): o período não tem nota
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x06054b50) return [];
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    return abrirZip(buf).flatMap((a) => xmlsDe(a.dados, a.nome));
  }
  const t = buf.toString("utf8").replace(/^﻿/, "").trim();
  return t.startsWith("<") ? [{ nome, xml: t }] : [];
}

async function baixar(page, url, token) {
  return page.evaluate(async ([u, t]) => {
    const r = await fetch(u, { headers: { Authorization: t, Accept: "application/octet-stream" } });
    const b = new Uint8Array(await r.arrayBuffer());
    let s = "";
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return { status: r.status, tipo: r.headers.get("content-type"), b64: btoa(s) };
  }, [url, token]);
}

// Séries de nota cadastradas no PMS do hotel (NFS-e, NFC-e…). Em 06/12/2026 a LAIF só tinha a série de NFS-e: as NFC-e
// do PDV do restaurante não saem pelo PMS, e o download devolvia sempre um ZIP vazio (105 leituras de 01 a 06/12).
async function seriesDoHotel(page, propriedade, token) {
  return page.evaluate(async ([p, t]) => {
    const r = await fetch(`https://group05.totvshospitalidade.com/pmsbilling/api/billinginvoiceproperty/${p}/getall`,
      { headers: { Authorization: t, Accept: "application/json" } });
    if (!r.ok) return null;
    return ((await r.json())?.items ?? []).map((i) => String(i.billingInvoiceModeName ?? ""));
  }, [propriedade, token]).catch(() => null);
}

async function nfcePdv({ page, h, token, rpc, segredo, log }) {
  if (!h.propriedade) return;
  // Só baixa se o PMS tiver série de NFC-e (se um dia o hotel passar a emitir pelo PMS, a leitura volta sozinha)
  const series = await seriesDoHotel(page, h.propriedade, token);
  if (series && !series.some((s) => /nfc/i.test(s))) return;
  const periodos = (await rpc("pms_nfce_robo_pedir", { p_segredo: segredo, p_hotel: h.id })) ?? [];
  if (!periodos.length) return;
  const resumo = [];
  for (const per of periodos) try {
    const info = { motivo: per.motivo, tentativas: [] };
    let xmls = null;
    // O formato da data que o PMS aceita não está documentado: tenta só a data, depois data e hora
    for (const [ini, fim] of [[per.ini, per.fim], [`${per.ini}T00:00:00`, `${per.fim}T23:59:59`]]) {
      const url = `${NFCE_URL}/${h.propriedade}/invoice/download?initialDate=${encodeURIComponent(ini)}` +
        `&finalDate=${encodeURIComponent(fim)}&Xml=true`;
      try {
        const r = await baixar(page, url, token);
        const buf = Buffer.from(r.b64, "base64");
        const t = { status: r.status, tipo: r.tipo, bytes: buf.length };
        if (r.status >= 200 && r.status < 300) {
          xmls = xmlsDe(buf);
          t.xmls = xmls.length;
          if (!xmls.length && buf.length > 22) t.inicio = legivel(buf, 160);
          info.tentativas.push(t);
          break;
        }
        t.inicio = legivel(buf, 200);
        info.tentativas.push(t);
      } catch (e) {
        info.tentativas.push({ erro: e.message.split("\n")[0].slice(0, 200) });
      }
    }
    if (xmls === null) {
      info.erro = "o PMS não entregou o arquivo";
      await rpc("pms_nfce_robo_gravar", { p_segredo: segredo, p_hotel: h.id, p_ini: per.ini, p_fim: per.fim, p_xmls: [], p_info: info, p_final: true });
      resumo.push(`${per.ini}..${per.fim} falhou`);
      continue;
    }
    let notas = 0;
    info.total_xmls = xmls.length;
    for (let i = 0; ; i += LOTE) {
      const final = i + LOTE >= xmls.length;
      const g = await rpc("pms_nfce_robo_gravar", { p_segredo: segredo, p_hotel: h.id, p_ini: per.ini, p_fim: per.fim,
        p_xmls: xmls.slice(i, i + LOTE), p_info: final ? { ...info, notas_antes: notas } : null, p_final: final });
      notas += g?.notas ?? 0;
      if (final) break;
    }
    resumo.push(`${per.ini}..${per.fim} ${xmls.length} XML, ${notas} notas`);
  } catch (e) { resumo.push(`${per.ini}..${per.fim} erro: ${e.message.split(/\r?\n/)[0].slice(0, 120)}`); }
  log(`${h.id}: NFC-e do PDV · ${resumo.join(" · ")}`);
}

// NFC-e do restaurante do Sempre Vivo pelo POS da TOTVS (09/12/2026; supabase/nfce_pos_sempre_vivo.sql). O restaurante
// vende pelo Thex POS (admin.thexpos.net), não pelo PMS. Uma pessoa entra no POS numa aba do mesmo Chrome do robô (o login
// fica em localStorage "pos.token" e vale ~24 h, sem renovação); o robô só lê: lista as notas do período e usa a
// exportação da própria tela (ZIP com os XMLs). O POS recusa o lote inteiro se alguma nota tiver valor zero e às vezes
// dá erro interno numa nota antiga: as de valor zero ficam de fora e, se um lote falhar, baixa nota por nota.
const POS_API = "https://api.thexpos.net/olympus/api/payment/fiscaldocument";
const LAIF = "50639716000101";

export async function lerPos(pos, ini, fim) {
  return pos.evaluate(async ([api, ini, fim]) => {
    const h = { Authorization: `Bearer ${localStorage.getItem("pos.token")}`, Accept: "application/json" };
    const lr = await fetch(`${api}/simplified-getinvoice?initialDate=${ini}&endDate=${fim}`, { headers: h });
    if (!lr.ok) return { erro: `lista ${lr.status}` };
    const lista = await lr.json();
    const baixa = async (ids) => {
      const e = await fetch(`${api}/generatexmldanfe`, { method: "POST", headers: { ...h, "Content-Type": "application/json" },
        body: JSON.stringify({ fiscalDocumentId: ids }) });
      const u = new Uint8Array(await e.arrayBuffer());
      if (e.status !== 200 || u[0] !== 0x50 || u[1] !== 0x4b) return null;
      let s = "";
      for (let k = 0; k < u.length; k += 32768) s += String.fromCharCode.apply(null, u.subarray(k, k + 32768));
      return btoa(s);
    };
    const comValor = lista.filter((x) => x.amount > 0);
    const zips = [];
    // Até jan/2025 o POS não exporta nenhum XML (erro interno em todas as notas): 5 falhas seguidas sem nenhum sucesso
    // no período = desiste dele (o resto conta como falha de download).
    let falhas = 0, seguidas = 0, algum = false;
    for (let i = 0; i < comValor.length; i += 50) {
      const lote = comValor.slice(i, i + 50);
      const z = await baixa(lote.map((x) => x.id));
      if (z) { zips.push(z); algum = true; continue; }
      for (const x of lote) {
        if (!algum && seguidas >= 5) { falhas++; continue; }
        const z1 = await baixa([x.id]);
        if (z1) { zips.push(z1); algum = true; seguidas = 0; } else { falhas++; seguidas++; }
      }
    }
    return { zips, falhas, zeradas: lista.length - comValor.length,
      lista: lista.map((x) => ({ chave: x.fiscalInvoiceKey, st: x.fiscalStatus, data: x.fiscalDocumentDate, valor: x.amount })) };
  }, [POS_API, ini, fim]);
}

async function nfcePos({ ctx, h, rpc, segredo, log }) {
  if (h.id !== "sempre-vivo" || typeof ctx?.pages !== "function") return;
  const pos = ctx.pages().find((p) => p.url().startsWith("https://admin.thexpos.net"));
  if (!pos) return; // na VPS (e sem a aba aberta) não há POS: nada a fazer
  const sessao = await pos.evaluate(() => {
    const t = localStorage.getItem("pos.token");
    if (!t) return null;
    try {
      const p = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      return { exp: p.exp * 1000, cnpj: String(p.CompanyCnpj ?? "") };
    } catch { return { exp: 0, cnpj: "" }; }
  }).catch(() => null);
  if (!sessao || sessao.exp < Date.now() + 60000) {
    log(`${h.id}: NFC-e do POS · login do POS vencido ou ausente: alguém precisa entrar de novo na aba do POS`);
    return;
  }
  if (sessao.cnpj.replace(/\D/g, "") !== LAIF) { log(`${h.id}: NFC-e do POS · a aba do POS está em outra empresa`); return; }
  const periodos = (await rpc("pms_nfce_robo_pedir", { p_segredo: segredo, p_hotel: h.id })) ?? [];
  const resumo = [];
  for (const per of periodos) try {
    const r = await lerPos(pos, per.ini, per.fim);
    const info = { motivo: per.motivo, origem: "pos" };
    if (r.erro) {
      await rpc("pms_nfce_robo_gravar", { p_segredo: segredo, p_hotel: h.id, p_ini: per.ini, p_fim: per.fim, p_xmls: [],
        p_info: { ...info, erro: r.erro }, p_final: true });
      resumo.push(`${per.ini}..${per.fim} ${r.erro}`);
      continue;
    }
    const xmls = r.zips.flatMap((z) => xmlsDe(Buffer.from(z, "base64")));
    // nota cancelada vem só com o XML do evento de cancelamento (chNFe)
    const recebidas = new Set(xmls.map((x) => (x.xml.match(/Id="NFe(\d{44})"/) ?? x.xml.match(/<chNFe>(\d{44})<\/chNFe>/) ?? [])[1]));
    Object.assign(info, { lista: r.lista.length, total_xmls: xmls.length, valor_zero: r.zeradas, falhas_download: r.falhas,
      canceladas: r.lista.filter((x) => x.st === 6).map((x) => x.chave),
      canceladas_dados: r.lista.filter((x) => x.st === 6).map((x) => ({ chave: x.chave, data: x.data, valor: x.valor })),
      faltando: r.lista.filter((x) => !recebidas.has(x.chave)).map((x) => x.chave) });
    let notas = 0;
    for (let i = 0; ; i += LOTE) {
      const final = i + LOTE >= xmls.length;
      const g = await rpc("pms_nfce_robo_gravar", { p_segredo: segredo, p_hotel: h.id, p_ini: per.ini, p_fim: per.fim,
        p_xmls: xmls.slice(i, i + LOTE), p_info: final ? { ...info, notas_antes: notas } : null, p_final: final });
      notas += g?.notas ?? 0;
      if (final) break;
    }
    resumo.push(`${per.ini}..${per.fim} ${r.lista.length} no POS, ${notas} gravadas${info.faltando.length ? `, ${info.faltando.length} sem XML` : ""}`);
  } catch (e) { resumo.push(`${per.ini}..${per.fim} erro: ${e.message.split(/\r?\n/)[0].slice(0, 120)}`); }
  if (resumo.length) log(`${h.id}: NFC-e do POS · ${resumo.join(" · ")}`);
}

export async function porHotel(ctx) {
  try { await nfcePdv(ctx); } catch (e) { ctx.log(`${ctx.h.id}: NFC-e do PDV falhou: ${e.message.split("\n")[0]}`); }
  try { await nfcePos(ctx); } catch (e) { ctx.log(`${ctx.h.id}: NFC-e do POS falhou: ${e.message.split("\n")[0]}`); }
}
