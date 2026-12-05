# Cria (ou refaz) a tarefa "Brasico - PMS" no Agendador de Tarefas do Windows (04/12/2026).
# A cada 30 min roda pc.mjs (uma rodada e sai), que liga o robô do PMS à janela do Chrome do robô (aberta o tempo todo,
# com o login feito por uma pessoa). Só com o usuário conectado. Sem janela de console (o node é chamado por um .vbs).
# Instalar: rode este arquivo no PowerShell. Ele cria %LOCALAPPDATA%\Brasico\pms-robo, instala o playwright (sem
# navegadores: usa o Chrome do computador) e copia pc.mjs. As variáveis ficam em %LOCALAPPDATA%\Brasico\pms-robo.env.
$base = Join-Path $env:LOCALAPPDATA "Brasico\pms-robo"
New-Item -ItemType Directory -Force $base | Out-Null
Copy-Item (Join-Path $PSScriptRoot "pc.mjs") (Join-Path $base "pc.mjs") -Force
if (-not (Test-Path (Join-Path $base "node_modules\playwright"))) {
  if (-not (Test-Path (Join-Path $base "package.json"))) { '{ "type": "module", "private": true }' | Set-Content -Encoding ascii (Join-Path $base "package.json") }
  $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1"
  Push-Location $base; npm install --no-audit --no-fund playwright@1.65.2; Pop-Location
}
$node = (Get-Command node).Source
$vbs = Join-Path $base "rodar.vbs"
@"
CreateObject("WScript.Shell").Run """$node"" ""$base\pc.mjs""", 0, True
"@ | Set-Content -Encoding ascii $vbs
$acao = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`"" -WorkingDirectory $base
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 30)
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 29) -MultipleInstances IgnoreNew
$quem = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "Brasico - PMS" -Action $acao -Trigger $gatilho -Settings $ajustes -Principal $quem -Force |
  Select-Object TaskName, State
