<#
    .SYNOPSIS
    Recollecte la topologie SNMP et la repose sur un schéma existant.

    .DESCRIPTION
    Relance le collecteur NetSchema, compare le relevé au schéma en place, et n'applique la
    fusion que si rien n'a disparu. C'est toute l'idée : un ajout de switch peut s'appliquer
    à trois heures du matin, une disparition non.

    Une disparition est presque toujours une communauté SNMP expirée, une maintenance ou un
    pare-feu qui bloque le 161 — pas un parc démonté. Appliquer dans ce cas détruirait un
    travail sur une supposition. Le rapport est donc écrit dans le journal et la fusion
    attend un œil humain.

    Le collecteur rend un code de sortie qui dit quoi faire, sans qu'on ait à relire son
    texte : 0 aucun écart, 3 des écarts sans disparition, 4 une disparition.

    .PARAMETER Captures
    Dossier des relevés snmpwalk : un sous-dossier par équipement.

    .PARAMETER Schema
    Schéma NetSchema à tenir à jour. Il est sauvegardé avant toute écriture.

    .PARAMETER Journal
    Fichier où sont écrits les rapports successifs.

    .PARAMETER Planifier
    Installe la tâche quotidienne au lieu de collecter tout de suite.

    .PARAMETER Heure
    Heure de la tâche planifiée, au format HH:mm.

    .PARAMETER AppliquerLesDisparitions
    Applique la fusion même quand des équipements ont disparu du relevé. À ne passer qu'après
    avoir lu le journal et compris pourquoi.

    .EXAMPLE
    .\Collecter-NetSchema.ps1 -Captures C:\NetSchema\captures -Schema C:\NetSchema\site.json

    .EXAMPLE
    .\Collecter-NetSchema.ps1 -Captures C:\NetSchema\captures -Schema C:\NetSchema\site.json -Planifier
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Captures,
    [Parameter(Mandatory = $true)][string]$Schema,
    [string]$Collecteur = 'C:\Apps\NetSchema\collector\netschema-collect.mjs',
    [string]$Journal = 'C:\ProgramData\NetSchema\data\collecte.log',
    [switch]$Planifier,
    [string]$Heure = '02:40',
    [switch]$AppliquerLesDisparitions,
    [string]$NomTache = 'NetSchema - collecte SNMP',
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

function Journaliser([string]$texte) {
    $dossier = Split-Path -Parent $Journal
    if ($dossier -and -not (Test-Path $dossier)) { New-Item -ItemType Directory -Force -Path $dossier | Out-Null }
    Add-Content -Path $Journal -Value $texte -Encoding UTF8
}

if ($Planifier) {
    # La tâche rappelle ce script avec les mêmes paramètres, sans -Planifier : le même code
    # tourne à la main et toutes les nuits, donc rien qui diverge en silence.
    $script = Chemin-Protege -Chemin $MyInvocation.MyCommand.Path -Copie (Join-Path $InstallDir 'Collecter-NetSchema.ps1')
    $collecteurSur = Chemin-Protege -Chemin $Collecteur -Copie (Join-Path $InstallDir 'collector\netschema-collect.mjs')
    if (-not $script -or -not $collecteurSur) {
        throw @"
La tâche planifiée tourne sous le compte système : elle ne peut exécuter ni un script ni un
collecteur que d'autres comptes de la machine pourraient modifier, et c'est le cas ici.

Relancez 1-Installer.cmd : il copie les scripts et le collecteur dans $InstallDir, réservé aux
administrateurs. Lancez ensuite la copie qui s'y trouve :
  $InstallDir\Collecter-NetSchema.ps1 -Captures <dossier> -Schema <fichier> -Planifier
"@
    }
    if ($script -ne $MyInvocation.MyCommand.Path) { Ok "La tâche utilisera la copie protégée : $script" }
    if ($collecteurSur -ne $Collecteur) { Ok "Collecteur utilisé par la tâche : $collecteurSur" }
    $Collecteur = $collecteurSur
    # Les relevés et le schéma sont des données, pas du code, mais la tâche les lit et les
    # réécrit avec tous les droits : autant qu'ils ne soient pas à la portée de chacun.
    foreach ($dossier in @($Captures, (Split-Path -Parent $Schema))) {
        if ($dossier -and (Test-Path $dossier) -and -not (Test-DossierReserve $dossier)) {
            Avert "$dossier est modifiable par d'autres comptes que les administrateurs : réservez-le."
        }
    }
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$script`" " +
                 "-Captures `"$Captures`" -Schema `"$Schema`" " +
                 "-Collecteur `"$Collecteur`" -Journal `"$Journal`""
    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
    $declencheur = New-ScheduledTaskTrigger -Daily -At $Heure
    $reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable `
        -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
    Register-ScheduledTask -TaskName $NomTache -Action $action -Trigger $declencheur `
        -Settings $reglages -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
    Ok "Tâche « $NomTache » créée : tous les jours à $Heure."
    Ok 'Lancez-la une fois à la main pour vérifier les chemins et la joignabilité :'
    Write-Host "      Start-ScheduledTask -TaskName '$NomTache'" -ForegroundColor Gray
    return
}

foreach ($chemin in @($Captures, $Schema, $Collecteur)) {
    if (-not (Test-Path $chemin)) { throw "Introuvable : $chemin" }
}
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js est introuvable dans le PATH : le collecteur ne peut pas tourner." }

$horodatage = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
Etape "Collecte et comparaison avec $Schema"

# Premier passage : on regarde, on n'écrit rien.
$rapport = & node $Collecteur --walk $Captures --fusion $Schema --rapport 2>&1 | Out-String
$code = $LASTEXITCODE
Journaliser "===== $horodatage (code $code) =====`r`n$rapport"
Write-Host $rapport

switch ($code) {
    0 {
        Ok 'Aucun écart : le schéma correspond déjà au relevé.'
        return
    }
    3 { Ok 'Des écarts, aucune disparition : la fusion peut être appliquée.' }
    4 {
        if (-not $AppliquerLesDisparitions) {
            Avert 'Des équipements ou des liaisons ont disparu du relevé : rien n''a été appliqué.'
            Avert "Lisez $Journal, vérifiez la communauté SNMP et la joignabilité, puis"
            Avert 'relancez avec -AppliquerLesDisparitions si la disparition est réelle.'
            return
        }
        Avert 'Disparitions appliquées sur demande explicite.'
    }
    default {
        Avert "Le collecteur a rendu le code $code : rien n'a été appliqué."
        return
    }
}

# Copie avant écriture : la fusion est réversible tant qu'on garde la version d'avant.
$copie = "$Schema.$(Get-Date -Format 'yyyyMMdd-HHmmss').avant"
Copy-Item $Schema $copie -Force
Ok "Version précédente conservée : $copie"

& node $Collecteur --walk $Captures --fusion $Schema --out $Schema
if ($LASTEXITCODE -ne 0) {
    Avert "L'écriture a échoué (code $LASTEXITCODE) ; $copie contient la version d'avant."
    Journaliser "$horodatage : ÉCHEC de l'écriture (code $LASTEXITCODE)"
    exit 1
}
Ok "Schéma mis à jour : $Schema"
Journaliser "$horodatage : fusion appliquée"
