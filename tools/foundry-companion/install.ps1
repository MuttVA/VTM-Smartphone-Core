# Copies the Foundry Companion to %LOCALAPPDATA%\FoundryCompanion, adds it to the Windows Startup
# folder and starts it now. Run:  powershell -ExecutionPolicy Bypass -File install.ps1
$dest = Join-Path $env:LOCALAPPDATA 'FoundryCompanion'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'foundry-companion.ps1'), (Join-Path $PSScriptRoot 'Start Foundry Companion.vbs') $dest -Force
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Foundry Companion.lnk'
$sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$sc.TargetPath = "$env:WINDIR\System32\wscript.exe"
$sc.Arguments = '"' + (Join-Path $dest 'Start Foundry Companion.vbs') + '"'
$sc.Description = 'Starts Name Bridge, Scene Scout and Chrome when Foundry VTT opens'
$sc.Save()
Start-Process wscript.exe -ArgumentList ('"' + (Join-Path $dest 'Start Foundry Companion.vbs') + '"')
"Installed. Log: $dest\companion.log"
