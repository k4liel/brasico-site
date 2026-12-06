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
function xmlsDe(buf, nome = "download") {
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

export async function porHotel(ctx) {
  try { await nfcePdv(ctx); } catch (e) { ctx.log(`${ctx.h.id}: NFC-e do PDV falhou: ${e.message.split("\n")[0]}`); }
}
