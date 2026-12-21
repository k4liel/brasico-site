# Uma rodada da leitura do WhatsApp pelo app do Windows (sem iPhone).
# 1) copia o indice do WhatsApp   2) decifra o texto (ferramenta local; o WhatsApp pisca ~20s)
# 3) junta e manda ao Brasico o que falta (enviar_pc.py).  Registra tudo em rodadas.log.
#
# Uso (como Administrador; a tarefa do Agendador ja roda assim):
#   powershell -ExecutionPolicy Bypass -File rodada.ps1            # rodada normal (envia)
#   powershell -ExecutionPolicy Bypass -File rodada.ps1 -Teste     # so mostra o que enviaria
param([switch]$Teste)
$ErrorActionPreference = "Continue"
$base = "$env:LOCALAPPDATA\brasico-wa-pc"
$fer  = "$base\ferramenta"
$log  = "$base\rodadas.log"
$py   = "$base\venv\Scripts\python.exe"
$script = Split-Path -Parent $MyInvocation.MyCommand.Path   # pasta deste .ps1 (tem o enviar_pc.py)
$pkg = "$env:LOCALAPPDATA\Packages\5319275A.WhatsAppDesktop_cv1g1gvanyjgm"
$appid = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"

function Reg($t){ $linha = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $t; Add-Content $log $linha; Write-Host $linha }

# minimiza as janelas com um dado titulo (para o WhatsApp nao pular na frente a cada rodada)
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class Jan {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
}
"@
function MinimizarTitulo($titulo){
  $cb = [Jan+EnumWindowsProc]{ param($h,$l)
    if([Jan]::IsWindowVisible($h)){ $sb = New-Object System.Text.StringBuilder 256; [Jan]::GetWindowText($h,$sb,256) | Out-Null
      if($sb.ToString() -like "$titulo*"){ [Jan]::ShowWindowAsync($h,6) | Out-Null } }  # 6 = minimizar
    return $true }
  [Jan]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
}

# precisa de Administrador (a ferramenta de decifrar exige); se nao estiver, se re-abre elevado
$souAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltinRole]::Administrator)
if(-not $souAdmin){
  $a = @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$($MyInvocation.MyCommand.Path)`"")
  if($Teste){ $a += '-Teste' }
  Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList $a -Wait
  exit
}

Reg ("=== rodada " + $(if($Teste){"(teste)"}else{"(envio)"}) + " ===")

# 1) copia o indice (leveldb + blob) para idb_snap, com o WhatsApp aberto
$idbPai = "$pkg\LocalCache\EBWebView\Default\IndexedDB"
if(-not (Test-Path $idbPai)){ Reg "ERRO: indice do WhatsApp nao encontrado"; exit 1 }
robocopy $idbPai "$base\idb_snap" /MIR /B /R:1 /W:1 /NFL /NDL /NJH /NJS | Out-Null
Reg "indice copiado"

# 2) decifra o texto com a ferramenta local (fecha e reabre o WhatsApp)
Get-ChildItem $base -Directory -Filter "zx_*" -EA SilentlyContinue | Remove-Item -Recurse -Force -EA SilentlyContinue  # restos de rodadas antigas
$tmp = "$base\zx_$PID"; Remove-Item $tmp -Recurse -Force -EA SilentlyContinue; New-Item -ItemType Directory -Force $tmp | Out-Null
try {
  & "$fer\ZAPiXDESK.ps1" -OutputPath $tmp *> "$tmp\run.log"
  $g = Get-ChildItem $tmp -Recurse -Filter "genericStorage.dec.db" -EA SilentlyContinue | Select-Object -First 1
  if($g){ Copy-Item $g.FullName "$base\genericStorage.dec.db" -Force; Reg ("texto decifrado ({0:n1} MB)" -f ($g.Length/1MB)) }
  else  { Reg "AVISO: nao saiu o texto decifrado (segue com o texto anterior)" }
} catch { Reg ("ERRO ao decifrar: " + $_.Exception.Message) }
Remove-Item $tmp -Recurse -Force -EA SilentlyContinue

# garante o WhatsApp aberto de novo e JA MINIMIZADO (nao pula na frente de quem usa o computador)
if((Get-Process WhatsApp* -EA SilentlyContinue | Measure-Object).Count -eq 0){ Start-Process "shell:AppsFolder\$appid"; Start-Sleep 6 }
Start-Sleep 1; MinimizarTitulo "WhatsApp"; Start-Sleep 1; MinimizarTitulo "WhatsApp"

# 3) envia
$arg = @("$script\enviar_pc.py"); if($Teste){ $arg += "--teste" }
$saida = & $py $arg 2>&1 | Out-String
Add-Content $log $saida.TrimEnd()

# minimiza o WhatsApp no fim (a janela ja materializou de vez): algumas tentativas ate pegar
for($k=0; $k -lt 6; $k++){ MinimizarTitulo "WhatsApp"; Start-Sleep 2 }
Reg "=== fim ==="