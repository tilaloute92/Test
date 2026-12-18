@echo off
rem ============================================================================
rem  NetSchema - activation du HTTPS (a lancer apres l'installation)
rem
rem  Le HTTPS n'est pas qu'une question de confidentialite : sans lui, les
rem  navigateurs refusent l'acces au micro, et la commande vocale ne fonctionne
rem  que sur le serveur lui-meme (localhost fait exception).
rem
rem  Trois certificats possibles : un auto-signe fabrique ici, un fichier .pfx,
rem  ou un certificat deja present dans le magasin de l'ordinateur.
rem ============================================================================
title NetSchema - HTTPS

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

"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -Include *.ps1 | Unblock-File" >nul 2>&1
if not "%~1"=="" goto :lancer

echo.
echo   Quel certificat utiliser ?
echo.
echo     1. En fabriquer un pour cette machine (le plus rapide ; suffit pour le micro)
echo     2. Un fichier .pfx que vous possedez
echo     3. Un certificat deja installe dans le magasin de l'ordinateur
echo.
set "CHOIX="
set /p CHOIX=  Votre choix [1] : 
if "%CHOIX%"=="" set CHOIX=1
set "PORT="
set /p PORT=  Port d'ecoute HTTPS [8443] : 
if "%PORT%"=="" set PORT=8443
if "%CHOIX%"=="1" goto :autosigne
if "%CHOIX%"=="3" goto :magasin
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurer-HTTPS.ps1" -Port "%PORT%"
goto :fin

:autosigne
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurer-HTTPS.ps1" -AutoSigne -Port "%PORT%"
goto :fin

:magasin
rem Le script liste les certificats utilisables et laisse choisir par numero.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurer-HTTPS.ps1" -Magasin -Port "%PORT%"
goto :fin

:lancer
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurer-HTTPS.ps1" %*

:fin
