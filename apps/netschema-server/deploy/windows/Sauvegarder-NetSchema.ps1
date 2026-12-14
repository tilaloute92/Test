<#
    .SYNOPSIS
    Sauvegarde le dossier de données de NetSchema.

    .DESCRIPTION
    Les données de NetSchema sont des fichiers : comptes, schémas, historique, journal.
    Une sauvegarde est donc une copie de dossier, et une restauration aussi — c'est tout
    l'intérêt d'avoir écarté une base de données.

    Ce script en fait une archive horodatée, garde les N plus récentes et jette le reste.
    L'historique interne protège de l'erreur humaine ; cette copie-ci protège du disque,
    du chiffrement par rançongiciel et de la machine. Ce sont deux risques différents, et
    l'un ne remplace pas l'autre : rangez la destination ailleurs que sur le serveur.

    Le service n'est pas arrêté : toutes les écritures passent par un fichier temporaire
    renommé, donc une copie prise en cours de route attrape soit l'ancien fichier, soit le
    nouveau, jamais un fichier à moitié écrit.

    .PARAMETER DataDir
    Dossier de données à sauvegarder.

    .PARAMETER Destination
    Où déposer les archives. Un chemin UNC (\\serveur\partage\netschema) est recommandé :
    une sauvegarde sur le même disque ne sert à rien le jour où c'est le disque qui lâche.

    .PARAMETER Garder
    Nombre d'archives conservées. Les plus anciennes sont supprimées au-delà.

    .PARAMETER Planifier
    Crée la tâche planifiée quotidienne au lieu de sauvegarder tout de suite.

    .PARAMETER Heure
    Heure de la tâche planifiée, au format HH:mm.

    .EXAMPLE
    .\Sauvegarder-NetSchema.ps1 -Destination \\nas\sauvegardes\netschema -Planifier

    .EXAMPLE
    .\Sauvegarder-NetSchema.ps1 -Destination D:\Sauvegardes\NetSchema
#>
[CmdletBinding()]
param(
    [string]$DataDir = 'C:\ProgramData\NetSchema\data',
    [Parameter(Mandatory = $true)][string]$Destination,
    [int]$Garder = 14,
    [switch]$Planifier,
    [string]$Heure = '21:40',
    [string]$NomTache = 'NetSchema - sauvegarde',
    [string]$InstallDir = 'C:\Apps\NetSchema'
)

$ErrorActionPreference = 'Stop'

function Ok([string]$t) { Write-Host "    $t" -ForegroundColor Green }
function Etape([string]$t) { Write-Host "  → $t" -ForegroundColor Cyan }
function Avert([string]$t) { Write-Host "    $t" -ForegroundColor Yellow }

function Test-DroitEcriture {
    <# Vrai si ce masque de droits permet de modifier un dossier ou ce qu'il contient. #>
    param([long]$Droits)
    # Écrire 0x2, ajouter 0x4, attributs étendus 0x10, supprimer un enfant 0x40, attributs
    # 0x100, supprimer 0x10000, changer les droits 0x40000, prendre possession 0x80000, et les
    # droits génériques « tout » 0x10000000 et « écriture » 0x40000000.
    $masque = 0x2 -bor 0x4 -bor 0x10 -bor 0x40 -bor 0x100 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x10000000 -bor 0x40000000
    return (($Droits -band $masque) -ne 0)
}

function Test-DossierReserve {
    <#
        Vrai si seuls le système et les administrateurs peuvent modifier ce dossier.

        Une tâche planifiée sous le compte système exécute ce qu'on lui désigne avec tous les
        droits. Si le fichier désigné se trouve dans un dossier qu'un autre compte peut
        modifier — un dossier de téléchargement, un dossier créé à la racine du disque —, ce
        compte n'a qu'à le remplacer pour devenir administrateur de la machine.

        Comptes admis en écriture : système (S-1-5-18), administrateurs (S-1-5-32-544),
        installeur de Windows, et « créateur propriétaire » qui ne désigne personne en soi.
    #>
    param([string]$Dossier)
    $surs = @('S-1-5-18', 'S-1-5-32-544', 'S-1-3-0',
        'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
    try {
        $type = [Security.Principal.SecurityIdentifier]
        $acl = Get-Acl -LiteralPath $Dossier
        if ($surs -notcontains $acl.GetOwner($type).Value) { return $false }
        foreach ($regle in $acl.GetAccessRules($true, $true, $type)) {
            if ("$($regle.AccessControlType)" -ne 'Allow') { continue }
            if ($surs -contains $regle.IdentityReference.Value) { continue }
            if (Test-DroitEcriture ([long][int]$regle.FileSystemRights)) { return $false }
        }
        return $true
    } catch { return $false }
}

function Chemin-Protege {
    <#
        Le chemin à donner à la tâche planifiée : celui qu'on lui propose s'il est dans un
        dossier réservé, sinon la copie que l'installation a placée dans le dossier de
        NetSchema, sinon rien.
    #>
    param([string]$Chemin, [string]$Copie)
    if ($Chemin -and (Test-DossierReserve (Split-Path -Parent $Chemin))) { return $Chemin }
    if ($Copie -and (Test-Path $Copie) -and (Test-DossierReserve (Split-Path -Parent $Copie))) { return $Copie }
    return $null
}

if ($Planifier) {
    # La tâche rappelle ce script avec les mêmes paramètres, sans -Planifier : c'est le
    # même code qui tourne à la main et tous les soirs, donc rien qui diverge en silence.
    $script = Chemin-Protege -Chemin $MyInvocation.MyCommand.Path -Copie (Join-Path $InstallDir 'Sauvegarder-NetSchema.ps1')
    if (-not $script) {
        throw @"
La tâche planifiée tourne sous le compte système : elle ne peut pas pointer vers un script que
d'autres comptes de la machine pourraient modifier, et c'est le cas du dossier où se trouve
celui-ci.

Relancez 1-Installer.cmd : il copie les scripts dans $InstallDir, réservé aux administrateurs.
Lancez ensuite la copie qui s'y trouve :
  $InstallDir\Sauvegarder-NetSchema.ps1 -Destination <dossier> -Planifier
"@
    }
    if ($script -ne $MyInvocation.MyCommand.Path) { Ok "La tâche utilisera la copie protégée : $script" }
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" " +
                 "-DataDir `"$DataDir`" -Destination `"$Destination`" -Garder $Garder"
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
    $declencheur = New-ScheduledTaskTrigger -Daily -At $Heure
    $reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable `
        -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
        -ExecutionTimeLimit (New-TimeSpan -Hours 2)
    Register-ScheduledTask -TaskName $NomTache -Action $action -Trigger $declencheur `
        -Settings $reglages -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
    Ok "Tâche « $NomTache » créée : tous les jours à $Heure, vers $Destination."
    Ok 'Lancez-la une fois à la main pour vérifier que la destination est accessible :'
    Write-Host "      Start-ScheduledTask -TaskName '$NomTache'" -ForegroundColor Gray
    return
}

if (-not (Test-Path $DataDir)) { throw "Dossier de données introuvable : $DataDir" }

Etape "Sauvegarde de $DataDir"
$icacls = Join-Path $env:SystemRoot 'System32\icacls.exe'
$reserve = @('/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F')
$nouvelle = -not (Test-Path $Destination)
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
# Une archive contient les comptes (mots de passe hachés), le secret des séances et la clé du
# certificat : qui la lit peut se faire passer pour le serveur ou pour un utilisateur.
if ($nouvelle -and $Destination -notmatch '^\\\\') {
    & $icacls $Destination @reserve | Out-Null
    Ok "Dossier de sauvegarde créé, réservé aux administrateurs : $Destination"
} else {
    Avert "Les archives contiennent les comptes et la clé du certificat : vérifiez que"
    Avert "$Destination n'est lisible que par les administrateurs."
}

$horodatage = Get-Date -Format 'yyyyMMdd-HHmmss'
$archive = Join-Path $Destination "netschema-$horodatage.zip"

# Copie intermédiaire : Compress-Archive échoue sur un fichier ouvert par le service, ce
# qui arrive sur le journal. On copie d'abord, on compresse ensuite.
#
# Le dossier provisoire porte un nom qu'on ne peut pas deviner, il est créé ici (la création
# échoue s'il existe déjà) et réservé aussitôt. Avec un nom prévisible dans le dossier
# temporaire commun, un autre compte pouvait le préparer à l'avance et y recevoir la copie.
$provisoire = Join-Path $env:TEMP ('netschema-sauvegarde-' + [guid]::NewGuid().ToString('N'))
try {
    New-Item -ItemType Directory -Path $provisoire -ErrorAction Stop | Out-Null
    & $icacls $provisoire @reserve | Out-Null
    Copy-Item (Join-Path $DataDir '*') $provisoire -Recurse -Force -ErrorAction Stop
    Compress-Archive -Path (Join-Path $provisoire '*') -DestinationPath $archive -Force
} finally {
    if (Test-Path $provisoire) { Remove-Item $provisoire -Recurse -Force -ErrorAction SilentlyContinue }
}

$taille = [math]::Round((Get-Item $archive).Length / 1MB, 1)
Ok "Archive créée : $archive ($taille Mo)"

# Élagage : on ne garde que les N plus récentes, sinon la destination se remplit seule.
$anciennes = Get-ChildItem $Destination -Filter 'netschema-*.zip' |
    Sort-Object LastWriteTime -Descending | Select-Object -Skip $Garder
foreach ($vieille in $anciennes) {
    Remove-Item $vieille.FullName -Force -ErrorAction SilentlyContinue
}
if ($anciennes) { Ok "$($anciennes.Count) archive(s) ancienne(s) supprimée(s), $Garder gardée(s)." }

# Contrôle : une archive qu'on ne sait pas relire ne sauvegarde rien. On vérifie qu'elle
# s'ouvre et qu'elle contient bien les comptes — c'est le fichier sans lequel une
# restauration ne sert à rien.
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    $noms = $zip.Entries | ForEach-Object { $_.FullName }
    $zip.Dispose()
    if ($noms -contains 'users.json') {
        Ok "Archive relue : $($noms.Count) fichier(s), comptes inclus."
    } else {
        Avert "Archive relue, mais users.json est absent — vérifiez $DataDir."
    }
} catch {
    Avert "L'archive n'a pas pu être relue : $($_.Exception.Message)"
}
