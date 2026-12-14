@echo off
rem ============================================================================
rem  NetSchema - installation complete (double-cliquez sur ce fichier)
rem
rem  Ce fichier ne contient volontairement aucun accent : les consoles Windows
rem  les affichent selon la page de codes active, et le resultat serait illisible.
rem ============================================================================
title NetSchema - installation

rem Les outils du systeme sont appeles par leur chemin complet : sans cela, un
rem fichier nomme net.exe ou powershell.exe depose a cote de celui-ci serait
rem lance a leur place, avec les droits administrateur.
"%SystemRoot%\System32\net.exe" session >nul 2>&1
if %errorlevel% neq 0 (
    echo.
    echo   Demande des droits administrateur...
    "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

rem Les fichiers extraits d'une archive telechargee sont marques "bloques" par
rem Windows : PowerShell refuse alors de les executer.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -Include *.ps1 | Unblock-File" >nul 2>&1

"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Installer-NetSchema.ps1" %*
