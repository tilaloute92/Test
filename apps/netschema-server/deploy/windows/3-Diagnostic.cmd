@echo off
rem ============================================================================
rem  NetSchema - diagnostic
rem  N'installe rien : ecrit un rapport complet a transmettre en cas de probleme.
rem ============================================================================
title NetSchema - diagnostic

rem Les outils du systeme sont appeles par leur chemin complet : sans cela, un
rem fichier nomme net.exe ou powershell.exe depose a cote de celui-ci serait
rem lance a leur place, avec les droits administrateur.
"%SystemRoot%\System32\net.exe" session >nul 2>&1
if %errorlevel% neq 0 (
    "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -Include *.ps1 | Unblock-File" >nul 2>&1
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Installer-NetSchema.ps1" -Diagnostic
