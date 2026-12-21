# Instala a tarefa "Brasico - WhatsApp PC" no Agendador do Windows.
# RODE ISTO NA MAQUINA ESCOLHIDA, como Administrador, so quando decidir onde a rotina vai morar.
#   powershell -ExecutionPolicy Bypass -File instalar_agenda_pc.ps1
# Para desinstalar:  Unregister-ScheduledTask -TaskName "Brasico - WhatsApp PC" -Confirm:$false
#
# A cada disparo roda rodada.ps1 (copia o indice, decifra o texto e envia o que falta ao Brasico).
# O WhatsApp pisca ~20s em cada rodada. Horario: a cada 5 minutos, o dia todo (mude abaixo se quiser).
$ErrorActionPreference = "Stop"
$nome = "Brasico - WhatsApp PC"
$script = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) "rodada.ps1"
if(-not (Test-Path $script)){ throw "nao achei rodada.ps1 ao lado deste arquivo" }

# roda via um .vbs (wscript nao mostra console nenhum, como os robos de avaliacoes/PMS)
$base = Join-Path $env:LOCALAPPDATA "brasico-wa-pc"
New-Item -ItemType Directory -Force $base | Out-Null
$vbs = Join-Path $base "rodar.vbs"
@"
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$script""", 0, False
"@ | Set-Content $vbs -Encoding ASCII
$acao = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`""

# a cada 5 minutos, sem parar (repeticao indefinida)
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)

# roda como o usuario logado, com privilegios de Administrador, so com alguem conectado
$conta = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Highest
# limite de 4 min por rodada (uma rodada normal leva ~73s): se travar, e morta antes do proximo disparo
$opc = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Principal $conta -Settings $opc -Force | Out-Null
Write-Host "Tarefa '$nome' instalada. Roda a cada 5 minutos."
Write-Host "Testar agora:  Start-ScheduledTask -TaskName '$nome'"
Write-Host "Ver registro:  Get-Content `"$env:LOCALAPPDATA\brasico-wa-pc\rodadas.log`" -Tail 30"