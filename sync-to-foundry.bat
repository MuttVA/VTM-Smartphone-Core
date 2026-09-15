@echo off
setlocal enabledelayedexpansion

set "SOURCE=%~dp0"
set "DEST=C:\Users\genny\AppData\Local\FoundryVTT\Data\modules"

echo ============================================
echo  VtM Chronicle Suite - Sync to Foundry
echo ============================================
echo.
echo From: %SOURCE%
echo To:   %DEST%
echo.

if not exist "%DEST%" (
    echo ERROR: Foundry modules folder not found at:
    echo   %DEST%
    echo Check the path in this script if Foundry's data folder ever moves.
    pause
    exit /b 1
)

for /d %%M in ("%SOURCE%vtm-chronicle-*") do (
    echo Updating %%~nxM ...
    robocopy "%%M" "%DEST%\%%~nxM" /MIR /NFL /NDL /NJH /NJS /NC /NS >nul
)

echo.
echo ============================================
echo  Done! Fully close and reopen Foundry
echo  (a browser refresh alone may not be enough
echo  to pick up changed CSS/JS files).
echo ============================================
echo.
pause
