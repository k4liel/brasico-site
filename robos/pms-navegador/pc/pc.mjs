// Robô do PMS no computador do escritório (04/12/2026). Roda uma vez e sai; o Agendador do Windows chama a cada 30 min.
// Desde a versão 12.1.2612.1 do PMS o login do robô na VPS não passa e a sessão só vale enquanto a janela está aberta.
// Então: um Chrome com perfil próprio fica aberto o tempo todo (porta de controle só local, 127.0.0.1:9333), uma pessoa
// entra no PMS nessa janela, e a cada rodada este arquivo baixa o robo.mjs do GitHub e o liga a essa janela (CDP).
// O robô nunca digita senha e nunca recarrega a página. Sem a janela aberta, abre o Chrome e registra "precisa de login".
// Pasta: %LOCALAPPDATA%\Brasico\pms-robo (node_modules com o playwright); variáveis em %LOCALAPPDATA%\Brasico\pms-robo.env
// (SUPABASE_URL, SUPABASE_ANON_KEY, PMS_ROBO_SEGREDO; fora do GitHub). Registro em pms-robo\rodadas.log.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PASTA = join(process.env.LOCALAPPDATA, "Brasico");
const BASE = join(PASTA, "pms-robo");
const PERFIL = join(PASTA, "pms-perfil");
const PORTA = 9333;
const REGISTRO = join(BASE, "rodadas.log");
const log = (m) => appendFileSync(REGISTRO, `${new Date().toLocaleString("pt-BR", { timeZone: "America/Fortaleza" })} ${m}\n`);

// minimiza a janela do Chrome do PMS para nao ficar na frente de quem usa o computador (nao atrapalha o CDP)
function minimizarJanela() {
  try {
    spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", join(BASE, "minimizar.ps1")],
      { detached: true, stdio: "ignore" }).unref();
  } catch { /* nao e critico */ }
}

function lerEnv() {
  const env = {};
  for (const l of readFileSync(join(PASTA, "pms-robo.env"), "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

async function chromeAberto() {
  try { return (await fetch(`http://127.0.0.1:${PORTA}/json/version`, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}

function abrirChrome() {
  const candidatos = [
    join(process.env.ProgramFiles ?? "", "Google/Chrome/Application/chrome.exe"),
    join(process.env["ProgramFiles(x86)"] ?? "", "Google/Chrome/Application/chrome.exe"),
    join(process.env.LOCALAPPDATA ?? "", "Google/Chrome/Application/chrome.exe"),
  ];
  const chrome = candidatos.find((c) => existsSync(c));
  if (!chrome) throw new Error("Google Chrome não encontrado");
  spawn(chrome, [`--remote-debugging-port=${PORTA}`, "--remote-debugging-address=127.0.0.1", `--user-data-dir=${PERFIL}`,
    "--no-first-run", "--no-default-browser-check", "https://gestaopms.totvshospitalidade.com/"], { detached: true, stdio: "ignore" }).unref();
}

// Trava de segurança: nenhuma rodada passa de 28 min pelo relógio de parede (que conta também o tempo em suspensão).
const inicio = Date.now();
let filho = null;
setInterval(() => {
  if (Date.now() - inicio > 28 * 60000) {
    try { filho?.kill(); } catch {}
    log("rodada passou de 28 min (computador suspenso?): encerrei"); process.exit(2);
  }
}, 30000).unref();

try {
  if (!(await chromeAberto())) {
    abrirChrome();
    log("o Chrome do robô estava fechado: abri de novo. Entre no PMS nessa janela para as leituras voltarem.");
    await new Promise((r) => setTimeout(r, 8000));
  }
  minimizarJanela();
  // Com prazo: em 05/12/2026 o computador entrou em suspensão no meio do pedido e a rodada ficou parada 18 h,
  // segurando a tarefa (o Agendador não abre outra enquanto uma roda) e deixando a sessão do PMS expirar.
  const r = await fetch("https://api.github.com/repos/k4liel/brasico-site/contents/robos/pms-navegador/robo.mjs?ref=main",
    { headers: { Accept: "application/vnd.github.raw", "User-Agent": "brasico-pms-robo" }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  writeFileSync(join(BASE, "robo.mjs"), await r.text());
  log("rodada começou");
  // Assíncrono, para a trava (pelo relógio de parede) poder encerrar o robô se ele parar.
  let texto = "";
  filho = spawn(process.execPath, [join(BASE, "robo.mjs")], {
    cwd: BASE, windowsHide: true,
    env: { ...process.env, ...lerEnv(), CDP: `http://127.0.0.1:${PORTA}`, UMA_VEZ: "1" },
  });
  filho.stdout.on("data", (d) => { texto += d; });
  filho.stderr.on("data", (d) => { texto += d; });
  const codigo = await new Promise((ok) => { filho.on("close", (c, sinal) => ok(c ?? sinal)); filho.on("error", (e) => ok(e.message)); });
  const linhas = texto.trim().split(/\r?\n/).filter(Boolean);
  for (const l of linhas.slice(-60)) log(`  ${l}`);
  log(`rodada terminou (código ${codigo})`);
  minimizarJanela();
} catch (e) {
  log(`falhou: ${e.message}`);
}
