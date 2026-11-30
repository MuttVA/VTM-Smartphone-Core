# Foundry Companion

A tiny background watcher for the GM PC. Whenever Foundry VTT opens, it starts what the suite needs,
skipping anything already running:

- **Name Bridge** (`D:\Ashenfell - Foundry\ashenfell-modules\tools\namebridge\Start Name Bridge.cmd`, port 30778): real names for the Forge
- **Scene Scout helper** (`vtm-chronicle-scout/helper/Start Scene Scout.bat`, port 30777)
- **Chrome**, if no Chrome window is open (the Ashenfell Names extension runs there)

Helpers open minimized. Each Foundry launch starts them once; closing one while Foundry is open leaves
it closed. Checks every 5 seconds, no visible window.

## Install / uninstall

- Install: `powershell -ExecutionPolicy Bypass -File install.ps1` (copies to `%LOCALAPPDATA%\FoundryCompanion`,
  adds a "Foundry Companion" shortcut to the Windows Startup folder, starts it now).
- Uninstall: delete `Foundry Companion.lnk` from the Startup folder (Win+R → `shell:startup`) and end the
  hidden `powershell.exe` running `foundry-companion.ps1` (or just restart Windows).
- Paths are at the top of `foundry-companion.ps1`. Log: `%LOCALAPPDATA%\FoundryCompanion\companion.log`.

Installed on the GM PC 2026-11-29.
