<#
  Foundry Companion: when Foundry VTT opens, start the helpers it needs (if they aren't already running).
    - Name Bridge   (real names for the Forge / Athenaeum)   port 30778
    - Scene Scout helper                                    port 30777
    - Chrome        (the Ashenfell Names extension lives there)
  Runs hidden from the Windows Startup folder. Checks every 5 seconds. Each Foundry launch starts them
  once; if you close one while Foundry is still open, it is left closed.
  Log: %LOCALAPPDATA%\FoundryCompanion\companion.log
#>

$NameBridge = 'D:\Ashenfell - Foundry\ashenfell-modules\tools\namebridge\Start Name Bridge.cmd'
$SceneScout = Join-Path $env:LOCALAPPDATA 'FoundryVTT\Data\modules\vtm-chronicle-scout\helper\Start Scene Scout.bat'
$Chrome     = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
                "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
                "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$FoundryProcess = 'Foundry Virtual Tabletop'
$Log = Join-Path $env:LOCALAPPDATA 'FoundryCompanion\companion.log'

function Write-Log ($msg) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg" | Add-Content -Path $Log -Encoding utf8 }

function Test-Port ([int]$port) {
  $c = New-Object System.Net.Sockets.TcpClient
  try { return $c.ConnectAsync('127.0.0.1', $port).Wait(400) -and $c.Connected } catch { return $false } finally { $c.Dispose() }
}

function Start-Helper ($name, $path, [int]$port) {
  if (Test-Port $port) { Write-Log "$name already running"; return }
  if (-not (Test-Path $path)) { Write-Log "$name not found at $path"; return }
  Start-Process -FilePath $path -WorkingDirectory (Split-Path $path) -WindowStyle Minimized
  Write-Log "started $name"
}

# Only one companion at a time
$mutex = New-Object System.Threading.Mutex($false, 'Local\FoundryCompanion')
if (-not $mutex.WaitOne(0)) { exit }

Write-Log 'companion watching for Foundry'
$wasRunning = $false
while ($true) {
  $running = [bool](Get-Process -Name $FoundryProcess -ErrorAction SilentlyContinue)
  if ($running -and -not $wasRunning) {
    Write-Log 'Foundry opened'
    Start-Helper 'Name Bridge' $NameBridge 30778
    Start-Helper 'Scene Scout' $SceneScout 30777
    if (-not (Get-Process -Name chrome -ErrorAction SilentlyContinue)) {
      if ($Chrome) { Start-Process -FilePath $Chrome; Write-Log 'started Chrome' } else { Write-Log 'Chrome not found' }
    } else { Write-Log 'Chrome already open' }
  }
  $wasRunning = $running
  Start-Sleep -Seconds 5
}
