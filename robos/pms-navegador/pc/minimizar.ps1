# Minimiza a janela do Chrome do robô do PMS (a que tem a porta de controle 9333), para não ficar na frente.
# Não mexe no outro Chrome que o usuário usa. A automação (CDP) continua funcionando com a janela minimizada.
$ids = @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" -EA SilentlyContinue |
         Where-Object { $_.CommandLine -match '--remote-debugging-port=9333' } |
         Select-Object -ExpandProperty ProcessId)
if(-not $ids){ return }
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class Wmin {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc c, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
}
"@
1..6 | ForEach-Object {
  $cb = [Wmin+EnumWindowsProc]{ param($h,$l) $p = [uint32]0; [Wmin]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null
    if(($ids -contains [int]$p) -and [Wmin]::IsWindowVisible($h)){ [Wmin]::ShowWindowAsync($h,6) | Out-Null }  # 6 = minimizar
    return $true }
  [Wmin]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null; Start-Sleep -Milliseconds 800
}