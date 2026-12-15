<#
.SYNOPSIS
    Installe NetSchema de bout en bout sur un serveur Windows.

.DESCRIPTION
    Un seul script pour toute l'installation : il vérifie (et au besoin installe) Node.js,
    met en place l'application, déclare le service Windows, ouvre le pare-feu, crée le premier
    compte administrateur, démarre le service et vérifie que la page de connexion répond.

    Il est fait pour être relancé sans risque : une seconde exécution répare ou met à jour
    l'installation sans toucher aux schémas, aux comptes ni au fichier de configuration.

    Tout ce qu'il fait est écrit dans un journal, sous C:\ProgramData\NetSchema\logs.

.PARAMETER Port
    Port d'écoute (8080 par défaut).

.PARAMETER Admin
    Identifiant du premier compte administrateur. Le mot de passe est demandé, masqué.

.PARAMETER Diagnostic
    N'installe rien : rassemble l'état complet de la machine dans un fichier à transmettre.

.PARAMETER Desinstaller
    Retire le service, la règle de pare-feu et les fichiers installés. Les données restent.

.PARAMETER LaisserDossierParent
    Ne touche pas aux droits du dossier qui contient l'installation (C:\Apps par défaut).
    Sans ce commutateur, l'installation retire aux comptes ordinaires le droit de modifier ce
    dossier lui-même — y créer, le renommer, le supprimer — sans rien changer dans ses
    sous-dossiers. Les droits d'avant sont notés dans le dossier des journaux.

.EXAMPLE
    .\Installer-NetSchema.ps1

.EXAMPLE
    .\Installer-NetSchema.ps1 -Port 8080 -Admin rnelson

.EXAMPLE
    .\Installer-NetSchema.ps1 -Diagnostic

.NOTES
    À lancer dans une console PowerShell « exécuter en tant qu'administrateur », ou par un
    double-clic sur Installer-NetSchema.cmd qui s'en charge.
#>

[CmdletBinding()]
param(
    [int]$Port = 8080,
    [string]$InstallDir = 'C:\Apps\NetSchema',
    [string]$DataDir = 'C:\ProgramData\NetSchema\data',
    [string]$ServiceName = 'NetSchema',
    [string]$Admin = 'admin',
    [string]$SourceRoot,
    [string]$NssmPath,
    [string]$NodeVersion = '22.20.0',
    [switch]$SansNode,
    [switch]$Diagnostic,
    [switch]$Desinstaller,
    [switch]$LaisserDossierParent,
    [switch]$SansPause
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

# ══════════════════════════════════════════════════════════════════════════════
#  Affichage
# ══════════════════════════════════════════════════════════════════════════════

$script:Avertissements = @()

function Titre([string]$texte) {
    Write-Host ''
    Write-Host "  $texte" -ForegroundColor White
    Write-Host ('  ' + ('─' * [Math]::Min($texte.Length, 70))) -ForegroundColor DarkGray
}
function Etape([string]$texte) { Write-Host "  → $texte" -ForegroundColor Cyan }
function Ok([string]$texte) { Write-Host "    $texte" -ForegroundColor Green }
function Info([string]$texte) { Write-Host "    $texte" -ForegroundColor Gray }
function Avert([string]$texte) {
    $script:Avertissements += $texte
    Write-Host "    $texte" -ForegroundColor Yellow
}

function Test-Administrateur {
    $identite = [Security.Principal.WindowsIdentity]::GetCurrent()
    return ([Security.Principal.WindowsPrincipal]$identite).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

# ══════════════════════════════════════════════════════════════════════════════
#  Outils
# ══════════════════════════════════════════════════════════════════════════════

function Recharger-Path {
    # Après l'installation de Node.js, le PATH de la console en cours ne le connaît pas encore.
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $utilisateur = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = @($machine, $utilisateur) -join ';'
}

function Get-VersionNode {
    try {
        $brut = (& node --version 2>$null)
        if (-not $brut) { return $null }
        return [version](($brut -replace '^v', '') -replace '-.*$', '')
    } catch { return $null }
}

function Installer-Node {
    Etape "Installation de Node.js $NodeVersion"

    if (Get-Command winget -ErrorAction SilentlyContinue) {
        Info 'Tentative par winget…'
        try {
            & winget install --id OpenJS.NodeJS.LTS -e --silent `
                --accept-package-agreements --accept-source-agreements | Out-Null
            Recharger-Path
            if (Get-VersionNode) { Ok 'Node.js installé par winget.'; return }
        } catch { Info "winget n'a pas abouti, passage au téléchargement direct." }
    }

    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $nom = "node-v$NodeVersion-$arch.msi"
    $url = "https://nodejs.org/dist/v$NodeVersion/$nom"
    $msi = Join-Path $env:TEMP $nom

    Info "Téléchargement de $url"
    try {
        Invoke-WebRequest -Uri $url -OutFile $msi -UseBasicParsing -TimeoutSec 180
    } catch {
        throw @"
Node.js n'a pas pu être téléchargé ($url).

Ce serveur n'a probablement pas d'accès Internet. Installez Node.js à la main :
  1. depuis un poste connecté, téléchargez $nom sur https://nodejs.org ;
  2. copiez le fichier sur ce serveur et double-cliquez dessus ;
  3. relancez ce script.
"@
    }

    # Le fichier vient d'Internet et s'installe avec tous les droits : on vérifie qu'il porte
    # bien la signature de l'éditeur de Node.js avant de le lancer.
    $signature = Get-AuthenticodeSignature -FilePath $msi
    $signataire = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { '' }
    if ($signature.Status -ne 'Valid' -or $signataire -notmatch 'OpenJS Foundation|Node\.js Foundation') {
        Remove-Item $msi -ErrorAction SilentlyContinue
        throw @"
Le fichier téléchargé ($nom) ne porte pas la signature attendue de l'éditeur de Node.js
(état : $($signature.Status)). Rien n'a été installé.

Installez Node.js à la main depuis https://nodejs.org, puis relancez ce script.
"@
    }

    Info 'Installation silencieuse…'
    $process = Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "L'installation de Node.js a échoué (code $($process.ExitCode))." }
    Recharger-Path
    Remove-Item $msi -ErrorAction SilentlyContinue
    if (-not (Get-VersionNode)) { throw "Node.js reste introuvable après installation. Redémarrez la session et relancez." }
    Ok 'Node.js installé.'
}

$script:DerniereSortieNpm = ''

function Invoke-Externe {
    <#
        Lance un programme externe et rend son code de sortie.

        Indispensable : quand un programme écrit sur sa sortie d'erreur, PowerShell en fait
        une erreur à part entière, et le script s'arrêterait net sur un simple avertissement
        d'icacls ou de sc.exe. Ici, la sortie est ramassée et c'est l'appelant qui décide.
    #>
    param([string]$Fichier, [string[]]$Arguments, [string]$Dossier)
    $precedent = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    if ($Dossier) { Push-Location $Dossier }
    try {
        $sortie = & $Fichier @Arguments 2>&1 | ForEach-Object { "$_" }
        return [pscustomobject]@{
            Code = $LASTEXITCODE
            Sortie = ($sortie -join [Environment]::NewLine)
        }
    } catch {
        return [pscustomobject]@{ Code = -1; Sortie = $_.Exception.Message }
    } finally {
        if ($Dossier) { Pop-Location }
        $ErrorActionPreference = $precedent
    }
}

function Nom-Compte {
    <#
        Nom local d'un compte à partir de son identifiant de sécurité.

        Sur un Windows français, le groupe des administrateurs s'appelle
        « BUILTIN\Administrateurs » : un nom écrit en dur en anglais fait échouer icacls avec
        « Le mappage entre les noms de compte et les ID de sécurité n'a pas été effectué ».
        L'identifiant de sécurité, lui, est le même partout.
    #>
    param([string]$Sid)
    try {
        return (New-Object Security.Principal.SecurityIdentifier($Sid)).Translate(
            [Security.Principal.NTAccount]).Value
    } catch { return $null }
}

function Test-DossierDedie {
    <#
        Vrai si ce dossier peut être verrouillé et vidé sans dommage : ni la racine d'un
        disque, ni un dossier du système. Garde-fou contre un -InstallDir ou un -DataDir
        fourni par erreur.
    #>
    param([string]$Chemin)
    if (-not $Chemin) { return $false }
    $propre = $Chemin.TrimEnd('\', '/')
    if ($propre.Length -le 2 -or -not (Split-Path -Leaf $propre)) { return $false }
    $interdits = @($env:SystemRoot, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:ProgramData,
        $env:SystemDrive, $env:USERPROFILE, $env:PUBLIC)
    if ($env:SystemDrive) { $interdits += (Join-Path $env:SystemDrive 'Users') }
    foreach ($interdit in ($interdits | Where-Object { $_ })) {
        if ($propre -ieq $interdit.TrimEnd('\', '/')) { return $false }
    }
    return $true
}

function Reserver-Dossier {
    <#
        Réserve un dossier au système et aux administrateurs.

        Un dossier créé hors de « Program Files » hérite des droits de la racine du disque, et
        ceux-ci laissent tout compte ouvert sur la machine y créer et y modifier des fichiers.
        Or le service exécute ce dossier sous le compte système : y déposer un fichier
        revenait à devenir administrateur de la machine.

        Les comptes sont désignés par leur identifiant de sécurité, précédé d'un astérisque
        pour icacls : le même sur un Windows français ou anglais.
          S-1-5-18      compte système        S-1-5-32-544  administrateurs
          S-1-5-32-545  utilisateurs (lecture seule, et seulement sur demande)
    #>
    param([string]$Chemin, [switch]$LectureUtilisateurs, [switch]$Reinitialiser)
    if (-not (Test-DossierDedie $Chemin) -or -not (Test-Path $Chemin)) { return $false }
    $reussi = $true
    $etapes = @(
        # Propriétaire d'abord : celui d'un dossier peut toujours en réécrire les droits.
        @($Chemin, '/setowner', '*S-1-5-32-544', '/T', '/C', '/Q'),
        # Remise à plat : un droit posé à la main sur ce dossier avant nous ne survit pas.
        @($Chemin, '/reset', '/C', '/Q')
    )
    $droits = @($Chemin, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F')
    if ($LectureUtilisateurs) { $droits += '*S-1-5-32-545:(OI)(CI)RX' }
    $etapes += , $droits
    # Les fichiers déjà là reprennent alors les droits du dossier, et rien d'autre.
    if ($Reinitialiser) { $etapes += , @((Join-Path $Chemin '*'), '/reset', '/T', '/C', '/Q') }
    foreach ($arguments in $etapes) {
        $resultat = Invoke-Externe -Fichier (Join-Path $env:SystemRoot 'System32\icacls.exe') -Arguments $arguments
        if ($resultat.Code -ne 0) {
            $reussi = $false
            Write-Verbose $resultat.Sortie
        }
    }
    return $reussi
}

function Test-Lien {
    <#
        Vrai si ce chemin est un lien (jonction, lien symbolique, point de montage) plutôt
        qu'un vrai fichier ou dossier. Un lien posé là par un autre compte ferait agir
        l'installation, qui tourne en administrateur, sur le dossier qu'il désigne.
    #>
    param([string]$Chemin)
    try {
        $element = Get-Item -LiteralPath $Chemin -Force -ErrorAction Stop
        return [bool]($element.Attributes -band [IO.FileAttributes]::ReparsePoint)
    } catch { return $false }
}

function Retirer-Liens {
    <#
        Retire les liens trouvés dans ce dossier, sans jamais les suivre : le lien disparaît,
        ce qu'il désigne n'est pas touché. À faire avant de vider un dossier : selon la
        version de PowerShell, une suppression récursive traverse les jonctions et efface le
        contenu du dossier visé. Rend le nombre de liens retirés.
    #>
    param([string]$Chemin)
    $retires = 0
    if (-not (Test-Path -LiteralPath $Chemin)) { return 0 }
    $racine = Get-Item -LiteralPath $Chemin -Force
    if ($racine.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        # Suppression non récursive : c'est le lien lui-même qui part.
        try {
            if ($racine.PSIsContainer) { [IO.Directory]::Delete($racine.FullName, $false) } else { [IO.File]::Delete($racine.FullName) }
            return 1
        } catch { return 0 }
    }
    if (-not $racine.PSIsContainer) { return 0 }
    foreach ($element in @(Get-ChildItem -LiteralPath $racine.FullName -Force -ErrorAction SilentlyContinue)) {
        if (($element.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $element.PSIsContainer) {
            $retires += (Retirer-Liens $element.FullName)
        }
    }
    return $retires
}

function Test-FichierDepose {
    <#
        Vrai pour un fichier que l'exploitant a pu déposer dans « logos » ou « symboles » :
        la table index.json, ou une image au nom simple. C'est la règle de l'application, qui
        ne charge rien d'autre de ces dossiers.
    #>
    param([string]$Nom)
    if (-not $Nom -or $Nom.Contains('..')) { return $false }
    if ($Nom -ieq 'index.json') { return $true }
    return ($Nom -match '^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(svg|png|jpe?g|webp|gif)$')
}

function Test-TableDeposee {
    <#
        Vrai si cette table index.json a été remplie : au moins une entrée qui ne soit pas un
        commentaire (les clés du fichier livré commencent par « _ »). Dans le doute — fichier
        volumineux, illisible — elle est tenue pour remplie : on ne jette pas le travail de
        l'exploitant.
    #>
    param([string]$Chemin)
    try {
        if ((Get-Item -LiteralPath $Chemin -Force).Length -gt 65536) { return $true }
        $table = Get-Content -LiteralPath $Chemin -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -eq $table) { return $true }
        foreach ($propriete in $table.PSObject.Properties) {
            if (-not $propriete.Name.StartsWith('_')) { return $true }
        }
        return $false
    } catch { return $true }
}

function Abriter-FichiersDeposes {
    <#
        Avant de vider l'interface : copie dans un abri ce que l'exploitant a déposé dans
        « logos » (logos des constructeurs) et « symboles » (images des types). Ne sont pris
        que la table index.json, si elle a été remplie, et les images au nom simple posées
        directement dans ces deux dossiers : ni sous-dossier, ni lien, ni autre fichier.

        Un abri resté d'une mise à jour interrompue est complété, pas effacé : il porte
        peut-être les seuls exemplaires. Rend le nombre de fichiers mis à l'abri.
    #>
    param([string]$Web, [string]$Abri, [string[]]$Dossiers = @('logos', 'symboles'))
    $nombre = 0
    if (Test-Lien $Abri) { return 0 }
    foreach ($nom in $Dossiers) {
        $dossier = Join-Path $Web $nom
        if (-not (Test-Path -LiteralPath $dossier -PathType Container) -or (Test-Lien $dossier)) { continue }
        foreach ($fichier in @(Get-ChildItem -LiteralPath $dossier -File -Force -ErrorAction SilentlyContinue)) {
            if ($fichier.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            if (-not (Test-FichierDepose $fichier.Name)) { continue }
            if ($fichier.Name -ieq 'index.json' -and -not (Test-TableDeposee $fichier.FullName)) { continue }
            $vers = Join-Path $Abri $nom
            New-Item -ItemType Directory -Force -Path $vers | Out-Null
            Copy-Item -LiteralPath $fichier.FullName -Destination (Join-Path $vers $fichier.Name) -Force
            $nombre += 1
        }
    }
    return $nombre
}

function Rendre-FichiersDeposes {
    <#
        Après la copie de la nouvelle interface : remet en place les fichiers de l'abri, puis
        le supprime. Un fichier que la nouvelle version livre sous le même nom l'emporte —
        sauf la table index.json, qui est celle de l'exploitant. Les règles de nom de la
        mise à l'abri sont appliquées de nouveau. Rend le nombre de fichiers remis.
    #>
    param([string]$Abri, [string]$Web, [string[]]$Dossiers = @('logos', 'symboles'))
    $nombre = 0
    if (-not (Test-Path -LiteralPath $Abri -PathType Container) -or (Test-Lien $Abri)) { return 0 }
    foreach ($nom in $Dossiers) {
        $depuis = Join-Path $Abri $nom
        if (-not (Test-Path -LiteralPath $depuis -PathType Container) -or (Test-Lien $depuis)) { continue }
        $vers = Join-Path $Web $nom
        New-Item -ItemType Directory -Force -Path $vers | Out-Null
        foreach ($fichier in @(Get-ChildItem -LiteralPath $depuis -File -Force -ErrorAction SilentlyContinue)) {
            if ($fichier.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            if (-not (Test-FichierDepose $fichier.Name)) { continue }
            $cible = Join-Path $vers $fichier.Name
            if ($fichier.Name -ine 'index.json' -and (Test-Path -LiteralPath $cible)) { continue }
            Copy-Item -LiteralPath $fichier.FullName -Destination $cible -Force
            $nombre += 1
        }
    }
    Remove-Item -LiteralPath $Abri -Recurse -Force -ErrorAction SilentlyContinue
    return $nombre
}

function Test-DroitEcriture {
    <# Vrai si ce masque de droits permet de modifier un dossier ou ce qu'il contient. #>
    param([long]$Droits)
    # Écrire 0x2, ajouter 0x4, attributs étendus 0x10, supprimer un enfant 0x40, attributs
    # 0x100, supprimer 0x10000, changer les droits 0x40000, prendre possession 0x80000, et les
    # droits génériques « tout » 0x10000000 et « écriture » 0x40000000.
    $masque = 0x2 -bor 0x4 -bor 0x10 -bor 0x40 -bor 0x100 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x10000000 -bor 0x40000000
    return (($Droits -band $masque) -ne 0)
}

function Test-DroitDeplacement {
    <#
        Vrai si ce masque de droits permet de renommer ou de supprimer le dossier, ou ce qu'il
        contient directement : c'est ce qu'il faut pour mettre un autre dossier à sa place.
    #>
    param([long]$Droits)
    # Supprimer un enfant 0x40, supprimer 0x10000, changer les droits 0x40000, prendre
    # possession 0x80000, et le droit générique « tout » 0x10000000.
    $masque = 0x40 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x10000000
    return (($Droits -band $masque) -ne 0)
}

function Droits-SansEcriture {
    <#
        Ce qu'il reste d'un masque de droits une fois retiré tout ce qui permet de modifier :
        lire, parcourir, exécuter. Rend 0 s'il ne reste rien d'utile.
    #>
    param([long]$Droits)
    # Ramené à 32 bits sans signe : le bit de poids fort (lecture générique) rend le nombre négatif.
    $masque = $Droits -band 4294967295
    # « Tout » générique contient la lecture et l'exécution : on les garde sous leur nom générique.
    if (($masque -band 268435456) -ne 0) { $masque = $masque -bor 2147483648 -bor 536870912 }
    $ecriture = 2 -bor 4 -bor 16 -bor 64 -bor 256 -bor 65536 -bor 262144 -bor 524288 -bor 268435456 -bor 1073741824
    $reste = $masque -band (4294967295 - $ecriture)
    # Lire 0x1, attributs étendus 0x8, parcourir 0x20, attributs 0x80, lecture et exécution génériques.
    $utile = 1 -bor 8 -bor 32 -bor 128 -bor 2147483648 -bor 536870912
    if (($reste -band $utile) -eq 0) { return [long]0 }
    return [long]$reste
}

function Masque-Entier {
    <# Le même masque de droits, sur 32 bits signés : la forme qu'attend Windows. #>
    param([long]$Droits)
    $masque = $Droits -band 4294967295
    if ($masque -ge 2147483648) { return [int]($masque - 4294967296) }
    return [int]$masque
}

function Test-CompteSur {
    <#
        Vrai pour un compte qui administre déjà la machine : le système, les administrateurs,
        l'installeur de Windows, le compte « Administrateur », les administrateurs du domaine
        et de l'entreprise — et « créateur propriétaire », qui ne désigne personne en soi.
        Tout autre compte est tenu pour ordinaire.
    #>
    param([string]$Sid)
    $surs = @('S-1-5-18', 'S-1-5-32-544', 'S-1-3-0',
        'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
    return (($surs -contains $Sid) -or ($Sid -match '^S-1-5-21-[0-9-]+-(500|512|519)$'))
}

function Plan-RestrictionDossier {
    <#
        Ce qu'il faut changer aux droits d'un dossier pour que les comptes ordinaires ne
        puissent plus le modifier LUI-MÊME — ni y créer, ni le renommer, ni le supprimer —
        sans rien changer à ce qu'ils peuvent faire dans ses sous-dossiers.

        Le service tourne avec les droits du système depuis un sous-dossier de celui-ci. Qui
        peut renommer le dossier parent peut, service arrêté, en mettre un autre à sa place :
        au démarrage suivant, le service exécute ce qu'on lui a préparé.

        Pour chaque règle qui donne à un compte ordinaire un droit de modification sur le
        dossier, le plan la retire et pose à la place :
          - sur le dossier lui-même, ce qu'elle donnait en lecture ;
          - pour les sous-dossiers et les fichiers, exactement ce qu'elle leur transmettait.
        Les règles qui ne valent que pour les sous-dossiers ne sont pas touchées.

        Reçoit le propriétaire et les règles sous une forme simple (voir Lire-Droits) et rend
        le plan, sans rien exécuter.
    #>
    param([string]$Proprietaire, [object[]]$Regles)
    $parCompte = [ordered]@{}
    foreach ($regle in @($Regles)) {
        if (-not $regle -or "$($regle.Type)" -ne 'Allow') { continue }
        $sid = "$($regle.Sid)"
        if (-not $sid -or (Test-CompteSur $sid)) { continue }
        # Propagation 2 = « hérité seulement » : la règle ne vaut pas pour ce dossier.
        if (([int]$regle.Propagation -band 2) -ne 0) { continue }
        if (-not (Test-DroitEcriture ([long]$regle.Droits))) { continue }
        if (-not $parCompte.Contains($sid)) { $parCompte[$sid] = @() }
        $parCompte[$sid] += $regle
    }
    $comptes = @()
    foreach ($sid in @($parCompte.Keys)) {
        $lecture = [long]0
        $ajouts = @()
        foreach ($regle in $parCompte[$sid]) {
            $lecture = $lecture -bor (Droits-SansEcriture ([long]$regle.Droits))
            # Héritage : 1 = sous-dossiers, 2 = fichiers. La même règle, mais pour eux seuls.
            if ([int]$regle.Heritage -ne 0) {
                $ajouts += [pscustomobject]@{
                    Droits = ([long]$regle.Droits -band 4294967295)
                    Heritage = [int]$regle.Heritage
                    Propagation = ([int]$regle.Propagation -bor 2)
                }
            }
        }
        if ($lecture -ne 0) {
            $ajouts = @([pscustomobject]@{ Droits = $lecture; Heritage = 0; Propagation = 0 }) + $ajouts
        }
        $comptes += [pscustomobject]@{ Sid = $sid; Retirer = @($parCompte[$sid]); Ajouter = @($ajouts) }
    }
    return [pscustomobject]@{
        PrendrePossession = [bool]($Proprietaire -and -not (Test-CompteSur $Proprietaire))
        Comptes = @($comptes)
    }
}

function Comptes-PouvantDeplacer {
    <#
        Les comptes ordinaires qui peuvent renommer ou supprimer ce dossier, ou ce qu'il
        contient directement : son propriétaire s'il n'administre pas la machine, et ceux à
        qui une règle en donne le droit. Sert à signaler un dossier situé plus haut que celui
        qu'on verrouille, sans y toucher.
    #>
    param([string]$Proprietaire, [object[]]$Regles)
    $comptes = @()
    if ($Proprietaire -and -not (Test-CompteSur $Proprietaire)) { $comptes += $Proprietaire }
    foreach ($regle in @($Regles)) {
        if (-not $regle -or "$($regle.Type)" -ne 'Allow') { continue }
        $sid = "$($regle.Sid)"
        if (-not $sid -or (Test-CompteSur $sid)) { continue }
        if (([int]$regle.Propagation -band 2) -ne 0) { continue }
        if (Test-DroitDeplacement ([long]$regle.Droits)) { $comptes += $sid }
    }
    return @($comptes | Select-Object -Unique)
}

function Lire-Droits {
    <#
        Droits d'un dossier : l'objet de Windows, le propriétaire, et les règles d'accès sous
        une forme simple — identifiant de sécurité, masque de droits, type, héritage
        (1 = sous-dossiers, 2 = fichiers), propagation (1 = un seul niveau, 2 = hérité
        seulement). Rend $null si les droits sont illisibles.
    #>
    param([string]$Chemin)
    try {
        $type = [Security.Principal.SecurityIdentifier]
        $acl = Get-Acl -LiteralPath $Chemin
        $regles = @()
        foreach ($regle in $acl.GetAccessRules($true, $true, $type)) {
            $regles += [pscustomobject]@{
                Sid = $regle.IdentityReference.Value
                Droits = [long][int]$regle.FileSystemRights
                Type = "$($regle.AccessControlType)"
                Heritage = [int]$regle.InheritanceFlags
                Propagation = [int]$regle.PropagationFlags
                Source = $regle
            }
        }
        return [pscustomobject]@{ Acl = $acl; Proprietaire = $acl.GetOwner($type).Value; Regles = $regles }
    } catch { return $null }
}

function Ecrire-Droits {
    <#
        Écrit sur le dossier ce qui a changé dans ses droits, et cela seulement, en une fois :
        les règles d'accès si elles ont changé, le propriétaire s'il a changé. Set-Acl, lui,
        réécrit aussi le propriétaire en place, ce que Windows refuse quand ce n'est pas un
        compte d'administration.
    #>
    param([string]$Chemin, $Acl)
    $dossier = New-Object IO.DirectoryInfo($Chemin)
    # Windows PowerShell porte la méthode sur le dossier ; PowerShell 7 la range à part.
    if ($dossier.PSObject.Methods['SetAccessControl']) { $dossier.SetAccessControl($Acl) }
    else { [IO.FileSystemAclExtensions]::SetAccessControl($dossier, $Acl) }
}

function Sid-Administrateurs {
    <# Le groupe des administrateurs, sous la forme qu'attend Windows pour un propriétaire. #>
    return (New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544'))
}

function Restreindre-DossierParent {
    <#
        Retire aux comptes ordinaires le droit de modifier ce dossier lui-même, d'après
        Plan-RestrictionDossier. Rien ne change plus bas : les sous-dossiers et les fichiers
        gardent leurs droits, et ce dont ils héritent.

        En deux écritures, chacune d'un seul tenant — elle passe entière ou pas du tout :
          1. les droits hérités du dossier du dessus deviennent des droits propres à
             celui-ci, à l'identique : c'est ce qui permet de les réécrire ;
          2. les règles du plan sont retirées et remplacées, le propriétaire changé au besoin.
        Les droits d'avant sont d'abord écrits dans un fichier, avec de quoi les remettre.

        Rend un objet. Etat :
          'ignore'     dossier du système, racine d'un disque ou dossier absent
          'lien'       le chemin est un lien vers un autre dossier : rien n'est fait
          'illisible'  les droits n'ont pas pu être lus
          'deja'       aucun compte ordinaire ne peut le modifier
          'ouvert'     des comptes ordinaires le peuvent, et -Constater demandait de ne rien changer
          'fait'       droits restreints, et relus
          'echec'      la restriction a échoué
        Comptes : les comptes ordinaires concernés. Sauvegarde : le fichier des droits d'avant.
        Detail : en cas d'échec, ce que Windows a répondu.
    #>
    param([string]$Chemin, [string]$Sauvegardes, [switch]$Constater)
    $rendu = {
        param($etat, $comptes, $fichier, $detail)
        [pscustomobject]@{ Etat = $etat; Comptes = @($comptes | Where-Object { $_ } | Select-Object -Unique); Sauvegarde = $fichier; Detail = $detail }
    }
    if (-not (Test-DossierDedie $Chemin) -or -not (Test-Path -LiteralPath $Chemin -PathType Container)) {
        return (& $rendu 'ignore' @() $null)
    }
    if (Test-Lien $Chemin) { return (& $rendu 'lien' @() $null) }
    $droits = Lire-Droits $Chemin
    if (-not $droits) { return (& $rendu 'illisible' @() $null) }
    $plan = Plan-RestrictionDossier -Proprietaire $droits.Proprietaire -Regles $droits.Regles
    $comptes = @($plan.Comptes | ForEach-Object { $_.Sid })
    if ($plan.PrendrePossession) { $comptes += $droits.Proprietaire }
    if ($comptes.Count -eq 0) { return (& $rendu 'deja' @() $null) }
    if ($Constater) { return (& $rendu 'ouvert' $comptes $null) }

    # Avant tout changement : les droits tels qu'ils sont, et de quoi les remettre.
    $fichier = $null
    try {
        $sddl = "$($droits.Acl.Sddl)"
        if (-not $sddl) { throw 'Droits impossibles à transcrire.' }
        $cite = $Chemin.Replace("'", "''")
        $nom = Split-Path -Leaf $Chemin.TrimEnd('\', '/')
        $fichier = Join-Path $Sauvegardes ('droits-{0}-avant-{1:yyyyMMdd-HHmmss}.txt' -f $nom, (Get-Date))
        Ecrire-Fichier -Chemin $fichier -Lignes @(
            "Droits de $Chemin avant leur restriction par l'installeur de NetSchema, le $(Get-Date -Format 'yyyy-MM-dd HH:mm').",
            '',
            'Pour revenir aux droits hérités du dossier du dessus — ceux d''un dossier que personne',
            'n''a réglé à la main —, dans une console ouverte en administrateur :',
            '',
            "    icacls `"$Chemin`" /reset",
            '',
            'Pour remettre exactement les règles d''avant, dans Windows PowerShell (powershell.exe)',
            'ouvert en administrateur. Le propriétaire, lui, reste le groupe des administrateurs.',
            '',
            "    `$acl = Get-Acl -LiteralPath '$cite'",
            "    `$acl.SetSecurityDescriptorSddlForm('$sddl', 'Access')",
            "    (Get-Item -LiteralPath '$cite' -Force).SetAccessControl(`$acl)"
        )
    } catch {
        # Sans trace des droits d'avant, on ne change rien.
        return (& $rendu 'echec' $comptes $null "Les droits d'avant n'ont pas pu être notés ($($_.Exception.Message)) : rien n'a été changé.")
    }

    try {
        $acl = $droits.Acl
        if (@($plan.Comptes).Count -gt 0) {
            if (-not $acl.AreAccessRulesProtected) {
                # 1. Copie à l'identique des droits hérités : personne n'y gagne ni n'y perd rien.
                $acl.SetAccessRuleProtection($true, $true)
                Ecrire-Droits -Chemin $Chemin -Acl $acl
                $droits = Lire-Droits $Chemin
                if (-not $droits) { throw 'Droits illisibles après la copie des droits hérités.' }
                $acl = $droits.Acl
                $plan = Plan-RestrictionDossier -Proprietaire $droits.Proprietaire -Regles $droits.Regles
            }
            # 2. Les règles du plan, retirées puis remplacées.
            foreach ($compte in @($plan.Comptes)) {
                $identite = $compte.Retirer[0].Source.IdentityReference
                foreach ($regle in @($compte.Retirer)) { $acl.RemoveAccessRuleSpecific($regle.Source) | Out-Null }
                foreach ($ajout in @($compte.Ajouter)) {
                    $nouvelle = $acl.AccessRuleFactory($identite, (Masque-Entier $ajout.Droits), $false,
                        [Security.AccessControl.InheritanceFlags]$ajout.Heritage,
                        [Security.AccessControl.PropagationFlags]$ajout.Propagation,
                        [Security.AccessControl.AccessControlType]::Allow)
                    $acl.AddAccessRule($nouvelle) | Out-Null
                }
            }
        }
        # Le propriétaire d'un dossier peut toujours en réécrire les droits.
        if ($plan.PrendrePossession) { $acl.SetOwner((Sid-Administrateurs)) | Out-Null }
        Ecrire-Droits -Chemin $Chemin -Acl $acl
    } catch {
        return (& $rendu 'echec' $comptes $fichier $_.Exception.Message)
    }

    # Le résultat est relu : on ne dit « fait » que si plus aucun compte ordinaire ne peut modifier.
    $apres = Lire-Droits $Chemin
    if ($apres) {
        $reste = Plan-RestrictionDossier -Proprietaire $apres.Proprietaire -Regles $apres.Regles
        if (-not $reste.PrendrePossession -and @($reste.Comptes).Count -eq 0) { return (& $rendu 'fait' $comptes $fichier) }
    }
    return (& $rendu 'echec' $comptes $fichier 'Après écriture, la relecture montre encore des droits de modification.')
}

function Masquer-Secret {
    <#
        Une ligne de configuration, sa valeur masquée si le nom annonce un secret. Le rapport
        de diagnostic est fait pour être transmis : le mot de passe du certificat n'a pas à
        voyager avec lui.
    #>
    param([string]$Ligne)
    if ($Ligne -match '^(\s*#?\s*[A-Za-z_][A-Za-z0-9_]*(PASS|SECRET|TOKEN|COMMUNITY|CREDENTIAL)[A-Za-z0-9_]*\s*=)\s*\S') {
        return $Matches[1] + '(masqué)'
    }
    return $Ligne
}

function Compte-Du-Service {
    <# Compte sous lequel le service tourne réellement, tel que Windows le rapporte. #>
    param([string]$Nom)
    try {
        $service = Get-CimInstance Win32_Service -Filter "Name='$Nom'" -ErrorAction SilentlyContinue
        if ($service -and $service.StartName) {
            if ($service.StartName -match '^(LocalSystem|\.\\LocalSystem)$') { return (Nom-Compte 'S-1-5-18') }
            return $service.StartName
        }
    } catch { }
    return $null
}

function Invoke-Npm {
    param([string]$Dossier, [string[]]$Arguments)
    # La sortie de npm est gardée de côté : inutile à l'écran quand tout va bien,
    # indispensable dans le journal quand la compilation échoue.
    $resultat = Invoke-Externe -Fichier 'npm' -Arguments $Arguments -Dossier $Dossier
    $script:DerniereSortieNpm = $resultat.Sortie
    return ($resultat.Code -eq 0)
}

function Detail-Npm {
    $texte = $script:DerniereSortieNpm
    if (-not $texte) { return '' }
    $lignes = $texte -split "`r?`n" | Where-Object { $_ -ne '' } | Select-Object -Last 12
    return "`n`nDernières lignes de npm :`n" + ($lignes -join "`n")
}

function Recuperer-Nssm {
    param([string]$Destination)
    # NSSM transforme un programme en service Windows qui redémarre tout seul. Sans lui, on
    # se rabat sur une tâche planifiée — utilisable, mais sans relance après un plantage.
    $zip = Join-Path $env:TEMP 'nssm-2.24.zip'
    $dossier = Join-Path $env:TEMP 'nssm-2.24'
    try {
        Invoke-WebRequest -Uri 'https://nssm.cc/release/nssm-2.24.zip' -OutFile $zip -UseBasicParsing -TimeoutSec 60
        if (Test-Path $dossier) { Remove-Item $dossier -Recurse -Force }
        Expand-Archive -Path $zip -DestinationPath $env:TEMP -Force
        $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'AMD64') { 'win64' } else { 'win32' }
        $exe = Join-Path $dossier "$arch\nssm.exe"
        if (Test-Path $exe) {
            Copy-Item $exe $Destination -Force
            return $Destination
        }
    } catch {
        return $null
    } finally {
        Remove-Item $zip -ErrorAction SilentlyContinue
    }
    return $null
}

function Ecrire-Fichier {
    param([string]$Chemin, [string[]]$Lignes)
    # WriteAllLines écrit de l'UTF-8 sans marque d'ordre des octets : une marque en tête de
    # fichier se retrouverait collée au nom de la première variable de configuration.
    [IO.File]::WriteAllLines($Chemin, $Lignes, (New-Object Text.UTF8Encoding $false))
}

function Attendre-Service {
    param([int]$Secondes = 45)
    $fin = (Get-Date).AddSeconds($Secondes)
    while ((Get-Date) -lt $fin) {
        try {
            $reponse = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3
            if ($reponse.ok) { return $true }
        } catch { Start-Sleep -Seconds 2 }
    }
    return $false
}

function Tache-Planifiee {
    if (-not (Get-Command Get-ScheduledTask -ErrorAction SilentlyContinue)) { return $null }
    return Get-ScheduledTask -TaskName $ServiceName -ErrorAction SilentlyContinue
}

function Etat-Service {
    $service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if ($service) { return "service $($service.Status)" }
    $tache = Tache-Planifiee
    if ($tache) { return "tâche planifiée $($tache.State)" }
    return 'absent'
}

function Arreter-Service {
    if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
        Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
    }
    if (Tache-Planifiee) { Stop-ScheduledTask -TaskName $ServiceName -ErrorAction SilentlyContinue }
    # Un processus resté en vie garderait les fichiers ouverts pendant la copie.
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine -match [regex]::Escape($InstallDir) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Demarrer-Service {
    if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
        Start-Service -Name $ServiceName -ErrorAction SilentlyContinue
    } elseif (Tache-Planifiee) {
        Start-ScheduledTask -TaskName $ServiceName
    }
}

# ══════════════════════════════════════════════════════════════════════════════
#  Diagnostic
# ══════════════════════════════════════════════════════════════════════════════

function Rapport-Diagnostic {
    # Écrit dans le dossier des journaux, réservé aux administrateurs : le rapport cite le
    # journal d'audit et la configuration.
    $dossierRapport = Join-Path ([IO.Path]::GetDirectoryName($DataDir)) 'logs'
    New-Item -ItemType Directory -Force -Path $dossierRapport | Out-Null
    $chemin = Join-Path $dossierRapport ("diagnostic-{0:yyyyMMdd-HHmmss}.txt" -f (Get-Date))
    $lignes = New-Object Collections.Generic.List[string]
    function Bloc([string]$titre, [scriptblock]$action) {
        $lignes.Add('')
        $lignes.Add("=== $titre ===")
        try {
            $sortie = @(& $action | Out-String -Width 200 -Stream)
            if ($sortie.Count) { $lignes.AddRange([string[]]$sortie) } else { $lignes.Add('(rien)') }
        } catch { $lignes.Add("(erreur : $($_.Exception.Message))") }
    }

    $lignes.Add("Diagnostic NetSchema — $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
    Bloc 'Machine' { "$env:COMPUTERNAME — $((Get-CimInstance Win32_OperatingSystem).Caption)" }
    Bloc 'PowerShell' { $PSVersionTable }
    Bloc 'Node.js' { & node --version 2>&1; (Get-Command node -ErrorAction SilentlyContinue).Source }
    Bloc 'Service' { Get-Service -Name $ServiceName -ErrorAction SilentlyContinue | Format-List * }
    Bloc 'Tâche planifiée' { Tache-Planifiee | Format-List TaskName, State }
    Bloc 'Dossier installé' { Get-ChildItem $InstallDir -ErrorAction SilentlyContinue | Select-Object Name, Length, LastWriteTime }
    Bloc 'Configuration' {
        Get-Content (Join-Path $InstallDir 'netschema.env') -ErrorAction SilentlyContinue |
            ForEach-Object { Masquer-Secret $_ }
    }
    Bloc 'Droits du dossier installé' { (Invoke-Externe -Fichier 'icacls' -Arguments @($InstallDir)).Sortie }
    Bloc 'Droits du dossier qui le contient' { (Invoke-Externe -Fichier 'icacls' -Arguments @((Split-Path -Parent $InstallDir))).Sortie }
    Bloc 'Dossier de données' { Get-ChildItem $DataDir -ErrorAction SilentlyContinue | Select-Object Name, Length, LastWriteTime }
    Bloc 'Ports en écoute' { (Invoke-Externe -Fichier 'netstat' -Arguments @('-ano')).Sortie -split "`r?`n" | Select-String ":$Port" }
    Bloc 'Santé du service' { try { Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 5 } catch { $_.Exception.Message } }
    Bloc 'Pare-feu' { Get-NetFirewallRule -DisplayName 'NetSchema*' -ErrorAction SilentlyContinue | Select-Object DisplayName, Enabled, Direction }
    Bloc 'Journal du service (50 dernières lignes)' { Get-Content (Join-Path $DataDir 'service.log') -Tail 50 -ErrorAction SilentlyContinue }
    Bloc 'Journal d''audit (20 dernières lignes)' { Get-Content (Join-Path $DataDir 'audit.log') -Tail 20 -ErrorAction SilentlyContinue }
    Bloc 'Dernier journal d''installation' {
        $dossierLogs = Join-Path ([IO.Path]::GetDirectoryName($DataDir)) 'logs'
        Get-ChildItem $dossierLogs -Filter 'installation-*.log' -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1 |
            ForEach-Object { Get-Content $_.FullName -Tail 80 }
    }

    Ecrire-Fichier -Chemin $chemin -Lignes $lignes.ToArray()
    return $chemin
}

# ══════════════════════════════════════════════════════════════════════════════
#  Désinstallation
# ══════════════════════════════════════════════════════════════════════════════

function Desinstallation {
    Titre 'Désinstallation de NetSchema'
    Arreter-Service

    if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
        $nssm = Join-Path $InstallDir 'nssm.exe'
        if (Test-Path $nssm) { Invoke-Externe -Fichier $nssm -Arguments @('remove', $ServiceName, 'confirm') | Out-Null }
        else { Invoke-Externe -Fichier 'sc.exe' -Arguments @('delete', $ServiceName) | Out-Null }
        Ok 'Service retiré.'
    }
    if (Tache-Planifiee) {
        Unregister-ScheduledTask -TaskName $ServiceName -Confirm:$false
        Ok 'Tâche planifiée retirée.'
    }
    Get-NetFirewallRule -DisplayName "NetSchema*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    if (Test-Path $InstallDir) {
        Remove-Item $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
        Ok "Dossier $InstallDir supprimé."
    }
    Info "Les données ($DataDir) ont été conservées : schémas, comptes et journal."
}

# ══════════════════════════════════════════════════════════════════════════════
#  Installation
# ══════════════════════════════════════════════════════════════════════════════

function Installation {
    # ── 1. Node.js ────────────────────────────────────────────────────────────
    Titre '1/8  Node.js'
    $version = Get-VersionNode
    if ($version -and $version -ge [version]'20.11.0') {
        Ok "Node.js $version déjà présent."
        if ($version -lt [version]'22.15.0') {
            Info 'À partir de Node.js 22.15, le service refuse en plus tout fichier trouvé hors de son dossier : pensez-y à la prochaine mise à jour de Node.js.'
        }
    } elseif ($SansNode) {
        throw "Node.js 20.11 ou plus récent est requis (trouvé : $(if ($version) { $version } else { 'aucun' }))."
    } else {
        if ($version) { Info "Node.js $version est trop ancien (20.11 minimum)." }
        else { Info 'Node.js est absent.' }
        Installer-Node
    }

    # ── 2. Sources ────────────────────────────────────────────────────────────
    Titre '2/8  Fichiers de l''application'
    $webPaquet = Join-Path $PSScriptRoot 'web\index.html'
    $srvPaquet = Join-Path $PSScriptRoot 'serveur\dist\index.js'

    if ((Test-Path $webPaquet) -and (Test-Path $srvPaquet)) {
        $webSource = Join-Path $PSScriptRoot 'web'
        $serveurSource = Join-Path $PSScriptRoot 'serveur'
        $collecteurSource = Join-Path $PSScriptRoot 'collector'
        Ok 'Paquet prêt à installer détecté : aucune compilation nécessaire.'
    } else {
        if (-not $SourceRoot) {
            $candidats = @(
                (Join-Path $PSScriptRoot '..\..\..\..'),
                (Join-Path $PSScriptRoot '..\..\..'),
                (Join-Path $PSScriptRoot '..\..')
            )
            foreach ($candidat in $candidats) {
                $resolu = (Resolve-Path $candidat -ErrorAction SilentlyContinue)
                if ($resolu -and (Test-Path (Join-Path $resolu.Path 'apps\netschema-server\package.json'))) {
                    $SourceRoot = $resolu.Path
                    break
                }
            }
        }
        if (-not $SourceRoot -or -not (Test-Path (Join-Path $SourceRoot 'apps\netschema-server\package.json'))) {
            throw @"
Ni paquet prêt à installer, ni sources trouvés.

Attendu, à côté de ce script : les dossiers « web » et « serveur ».
Ou bien indiquez le dépôt : .\Installer-NetSchema.ps1 -SourceRoot C:\Sources\Test
"@
        }
        $webSource = Join-Path $SourceRoot 'apps\netschema\dist'
        $serveurSource = Join-Path $SourceRoot 'apps\netschema-server'
        $collecteurSource = Join-Path $SourceRoot 'apps\netschema\tools\collector'
        Info "Compilation depuis $SourceRoot (quelques minutes)…"

        Etape 'Interface web'
        $web = Join-Path $SourceRoot 'apps\netschema'
        if (-not (Invoke-Npm $web @('ci', '--no-audit', '--no-fund'))) {
            if (-not (Invoke-Npm $web @('install', '--no-audit', '--no-fund'))) {
                throw ("Les dépendances de l'interface n'ont pas pu être installées (accès au registre npm ?)." + (Detail-Npm))
            }
        }
        if (-not (Invoke-Npm $web @('run', 'build'))) { throw ("La compilation de l'interface a échoué." + (Detail-Npm)) }
        Ok 'Interface compilée.'

        Etape 'Serveur'
        if (-not (Invoke-Npm $serveurSource @('ci', '--no-audit', '--no-fund'))) {
            if (-not (Invoke-Npm $serveurSource @('install', '--no-audit', '--no-fund'))) {
                throw ("Les dépendances du serveur n'ont pas pu être installées (accès au registre npm ?)." + (Detail-Npm))
            }
        }
        if (-not (Invoke-Npm $serveurSource @('run', 'build'))) { throw ("La compilation du serveur a échoué." + (Detail-Npm)) }
        Ok 'Serveur compilé.'
    }

    # ── 3. Copie ──────────────────────────────────────────────────────────────
    Titre '3/8  Installation des fichiers'
    # Mise à jour ou première installation : seule une mise à jour conserve des fichiers.
    $dejaInstalle = (Etat-Service) -ne 'absent'
    if ($dejaInstalle) {
        Info 'Arrêt du service en place…'
        Arreter-Service
        Start-Sleep -Seconds 2
    }
    # Un lien à la place du dossier ferait verrouiller, vider puis remplir le dossier qu'il désigne.
    if (Test-Lien $InstallDir) {
        throw ("$InstallDir est un lien vers un autre dossier, pas un dossier. L'installation s'arrête : " +
            "elle agirait sur le dossier visé. Supprimez ce lien, ou indiquez un autre emplacement avec -InstallDir.")
    }
    # Ce qui va être vidé puis rempli. Les liens en sont retirés avant le verrouillage, puis
    # de nouveau après : entre les deux, le dossier n'est pas encore réservé.
    $aVider = @('web', 'dist', 'node_modules', 'tools', 'collector', '_fichiers-deposes')
    $liens = 0
    foreach ($ancien in $aVider) { $liens += (Retirer-Liens (Join-Path $InstallDir $ancien)) }
    New-Item -ItemType Directory -Force -Path $InstallDir, (Join-Path $InstallDir 'web'), $DataDir | Out-Null

    # Verrouillage avant toute copie : rien de ce qui suit ne doit pouvoir être remplacé par
    # un compte ordinaire entre la copie et le démarrage du service.
    if (Reserver-Dossier -Chemin $InstallDir -LectureUtilisateurs -Reinitialiser) {
        Ok "Dossier $InstallDir réservé en écriture au système et aux administrateurs."
    } else {
        Avert "Les droits de $InstallDir n'ont pas pu être restreints : vérifiez-les (icacls `"$InstallDir`")."
    }
    # Journaux d'installation et rapports de diagnostic : administrateurs seulement. Le dossier
    # parent des données n'est verrouillé que s'il est bien celui de NetSchema.
    $racineDonnees = [IO.Path]::GetDirectoryName($DataDir)
    if ((Split-Path -Leaf $racineDonnees) -ieq 'NetSchema') { Reserver-Dossier -Chemin $racineDonnees | Out-Null }
    Reserver-Dossier -Chemin (Join-Path $racineDonnees 'logs') | Out-Null

    # Le dossier qui contient l'installation. Le service s'exécute avec les droits du système
    # depuis $InstallDir : qui peut renommer le dossier du dessus peut, service arrêté, en
    # mettre un autre à sa place. Seul ce dossier-là est modifié ; plus haut, on signale.
    $lisible = { param($sid) $nom = Nom-Compte $sid; if ($nom) { $nom } else { $sid } }
    $parent = Split-Path -Parent $InstallDir
    $etatParent = Restreindre-DossierParent -Chemin $parent -Sauvegardes (Join-Path $racineDonnees 'logs') -Constater:$LaisserDossierParent
    $nomsParent = (@($etatParent.Comptes | ForEach-Object { & $lisible $_ }) -join ', ')
    switch ($etatParent.Etat) {
        'deja' { Ok "Dossier $parent : aucun compte ordinaire ne peut le modifier." }
        'fait' {
            Ok "Dossier $parent : les comptes ordinaires ($nomsParent) ne peuvent plus y créer, le renommer ni le supprimer. Rien ne change dans ses sous-dossiers."
            Info "Droits d'avant, et de quoi les remettre : $($etatParent.Sauvegarde)"
        }
        'ouvert' { Avert "Des comptes ordinaires ($nomsParent) peuvent modifier $parent, et -LaisserDossierParent demandait de ne pas y toucher : s'ils peuvent le renommer, ils peuvent mettre un autre dossier à la place de $InstallDir." }
        'echec' {
            Avert "Les droits de $parent n'ont pas pu être restreints : des comptes ordinaires ($nomsParent) peuvent encore le modifier. Vérifiez-les (icacls `"$parent`")."
            if ($etatParent.Detail) { Info "Raison : $($etatParent.Detail)" }
        }
        'illisible' { Avert "Les droits de $parent n'ont pas pu être lus : vérifiez qu'aucun compte ordinaire ne peut le modifier (icacls `"$parent`")." }
        'lien' { Avert "$parent est un lien vers un autre dossier : ses droits n'ont été ni vérifiés ni modifiés." }
    }
    $ancetre = Split-Path -Parent $parent
    while ($ancetre -and (Test-DossierDedie $ancetre)) {
        $droitsAncetre = $null
        if (-not (Test-Lien $ancetre)) { $droitsAncetre = Lire-Droits $ancetre }
        if ($droitsAncetre) {
            $risque = @(Comptes-PouvantDeplacer -Proprietaire $droitsAncetre.Proprietaire -Regles $droitsAncetre.Regles)
            if ($risque.Count -gt 0) {
                Avert "Plus haut, $ancetre peut être renommé ou supprimé par des comptes ordinaires ($((@($risque | ForEach-Object { & $lisible $_ })) -join ', ')) : ses droits n'ont pas été modifiés, vérifiez-les (icacls `"$ancetre`")."
            }
        }
        $ancetre = Split-Path -Parent $ancetre
    }

    foreach ($ancien in $aVider) { $liens += (Retirer-Liens (Join-Path $InstallDir $ancien)) }
    if ($liens -gt 0) {
        Avert "$liens lien(s) vers d'autres dossiers trouvé(s) dans $InstallDir et retiré(s) ; ce qu'ils désignaient n'a pas été touché."
    }

    # Ce que vous avez déposé dans web\logos (logos des constructeurs) et web\symboles (images
    # des types) survit à une mise à jour — et à elle seule : avant la première installation,
    # le dossier n'était pas encore réservé aux administrateurs, et ce qui s'y trouve n'est
    # pas forcément de vous.
    $webInstalle = Join-Path $InstallDir 'web'
    $abri = Join-Path $InstallDir '_fichiers-deposes'
    if ($dejaInstalle) { [void](Abriter-FichiersDeposes -Web $webInstalle -Abri $abri) }
    else { Remove-Item -LiteralPath $abri -Recurse -Force -ErrorAction SilentlyContinue }

    # On vide l'ancien contenu : une mise à jour ne doit laisser traîner ni les fichiers d'une
    # version précédente, ni un fichier déposé là par quelqu'un d'autre. Les données et la
    # configuration, elles, ne sont pas touchées.
    Remove-Item (Join-Path $InstallDir 'web\*') -Recurse -Force -ErrorAction SilentlyContinue
    foreach ($ancien in @('dist', 'node_modules', 'tools', 'collector')) {
        Remove-Item (Join-Path $InstallDir $ancien) -Recurse -Force -ErrorAction SilentlyContinue
    }
    Copy-Item (Join-Path $webSource '*') (Join-Path $InstallDir 'web') -Recurse -Force
    $rendus = Rendre-FichiersDeposes -Abri $abri -Web $webInstalle
    if ($rendus -gt 0) { Ok "$rendus fichier(s) déposé(s) dans web\logos et web\symboles : conservé(s)." }
    foreach ($element in @('dist', 'node_modules', 'package.json', 'tools')) {
        $depuis = Join-Path $serveurSource $element
        if (Test-Path $depuis) { Copy-Item $depuis $InstallDir -Recurse -Force }
    }
    # Les scripts d'exploitation et le collecteur sont copiés ici, dans le dossier verrouillé :
    # les tâches planifiées tournent sous le compte système, et ne doivent jamais pointer vers
    # un dossier de téléchargement que d'autres comptes pourraient modifier.
    foreach ($nom in @('Start-NetSchema.ps1', 'Sauvegarder-NetSchema.ps1', 'Collecter-NetSchema.ps1', 'Configurer-HTTPS.ps1')) {
        $depuis = Join-Path $PSScriptRoot $nom
        if (Test-Path $depuis) { Copy-Item $depuis $InstallDir -Force -ErrorAction SilentlyContinue }
    }
    if ($collecteurSource -and (Test-Path $collecteurSource)) {
        Copy-Item $collecteurSource (Join-Path $InstallDir 'collector') -Recurse -Force -ErrorAction SilentlyContinue
    }
    Ok "Fichiers installés dans $InstallDir"

    # ── 4. Configuration ──────────────────────────────────────────────────────
    Titre '4/8  Configuration'
    $fichierEnv = Join-Path $InstallDir 'netschema.env'
    if (Test-Path $fichierEnv) {
        Ok 'Configuration existante conservée.'
        $lignesEnv = Get-Content $fichierEnv
    } else {
        $lignesEnv = @(
            '# Configuration du service NetSchema — écrite par Installer-NetSchema.ps1.',
            '# Après toute modification : Restart-Service NetSchema',
            '',
            'NETSCHEMA_HOST=0.0.0.0',
            "NETSCHEMA_PORT=$Port",
            "NETSCHEMA_DATA_DIR=$DataDir",
            "NETSCHEMA_WEB_DIR=$(Join-Path $InstallDir 'web')",
            '',
            '# HTTPS : renseigner les deux lignes suivantes (certificat et clé au format PEM),',
            '# puis redémarrer le service. Voir Configurer-HTTPS.ps1.',
            '# NETSCHEMA_TLS_CERT=C:\ProgramData\NetSchema\tls\netschema.crt',
            '# NETSCHEMA_TLS_KEY=C:\ProgramData\NetSchema\tls\netschema.key',
            '',
            '# Tant que la liaison est en clair, les cookies ne peuvent pas être marqués Secure :',
            '# le navigateur ne les renverrait pas et la connexion bouclerait sur la page d''accueil.',
            'NETSCHEMA_SECURE_COOKIES=false',
            'NETSCHEMA_TRUST_PROXY=false',
            'NETSCHEMA_SESSION_MINUTES=720'
        )
        Ecrire-Fichier -Chemin $fichierEnv -Lignes $lignesEnv
        Ok "Configuration écrite : $fichierEnv"
    }
    # La configuration peut porter le mot de passe du certificat : elle ne se lit que par le
    # système et les administrateurs, pas par tout compte ouvert sur la machine.
    Invoke-Externe -Fichier (Join-Path $env:SystemRoot 'System32\icacls.exe') `
        -Arguments @($fichierEnv, '/inheritance:r', '/grant:r', '*S-1-5-18:F', '*S-1-5-32-544:F') | Out-Null

    # ── 5. Service ────────────────────────────────────────────────────────────
    Titre '5/8  Service Windows'
    if (-not $NssmPath) {
        $local = Join-Path $PSScriptRoot 'nssm.exe'
        $installe = Join-Path $InstallDir 'nssm.exe'
        if (Test-Path $local) { $NssmPath = $local }
        elseif (Test-Path $installe) { $NssmPath = $installe }
        else {
            Info 'Téléchargement de NSSM (gestionnaire de service)…'
            $NssmPath = Recuperer-Nssm -Destination $installe
        }
    }
    if ($NssmPath -and (Test-Path $NssmPath) -and $NssmPath -ne (Join-Path $InstallDir 'nssm.exe')) {
        Copy-Item $NssmPath (Join-Path $InstallDir 'nssm.exe') -Force
        $NssmPath = Join-Path $InstallDir 'nssm.exe'
    }

    $node = (Get-Command node).Source
    $avecNssm = [bool]($NssmPath -and (Test-Path $NssmPath))

    if ($avecNssm) {
        if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
            Invoke-Externe -Fichier $NssmPath -Arguments @('remove', $ServiceName, 'confirm') | Out-Null
            Start-Sleep -Seconds 1
        }
        $pose = Invoke-Externe -Fichier $NssmPath -Arguments @('install', $ServiceName, $node, (Join-Path $InstallDir 'dist\index.js'))
        if ($pose.Code -ne 0) { throw "Le service n'a pas pu être déclaré :`n$($pose.Sortie)" }
        foreach ($reglage in @(
                @('AppDirectory', $InstallDir),
                @('DisplayName', 'NetSchema — schémas d''infrastructure'),
                @('Description', 'Serveur NetSchema : interface web et API authentifiée.'),
                @('Start', 'SERVICE_AUTO_START'),
                @('AppStdout', (Join-Path $DataDir 'service.log')),
                @('AppStderr', (Join-Path $DataDir 'service.log')),
                @('AppRotateFiles', '1'),
                @('AppRotateBytes', '10485760'))) {
            Invoke-Externe -Fichier $NssmPath -Arguments (@('set', $ServiceName) + $reglage) | Out-Null
        }
        # Le service lit lui-même netschema.env : on ne lui donne que le chemin du fichier.
        # Recopier les variables ici les écrivait dans le registre, que tout compte de la
        # machine peut lire — mot de passe du certificat compris.
        Invoke-Externe -Fichier $NssmPath -Arguments @('set', $ServiceName, 'AppEnvironmentExtra', "NETSCHEMA_ENV_FILE=$fichierEnv") | Out-Null
        Ok "Service « $ServiceName » déclaré (redémarrage automatique en cas d'arrêt)."
    } else {
        Avert "NSSM indisponible : repli sur une tâche planifiée (pas de relance après un plantage)."
        $lanceur = Join-Path $InstallDir 'Start-NetSchema.ps1'
        if (-not (Test-Path $lanceur)) {
            Ecrire-Fichier -Chemin $lanceur -Lignes @(
                '# Démarre le serveur NetSchema en chargeant netschema.env.',
                '$dossier = $PSScriptRoot',
                'foreach ($ligne in Get-Content (Join-Path $dossier ''netschema.env'')) {',
                '    $t = $ligne.Trim()',
                '    if (-not $t -or $t.StartsWith(''#'')) { continue }',
                '    $i = $t.IndexOf(''='')',
                '    if ($i -lt 1) { continue }',
                '    if ($t.Substring(0, $i).Trim() -cnotmatch ''^NETSCHEMA_[A-Z0-9_]+$'') { continue }',
                '    [Environment]::SetEnvironmentVariable($t.Substring(0, $i).Trim(), $t.Substring($i + 1).Trim(), ''Process'')',
                '}',
                'Set-Location $dossier',
                '& node (Join-Path $dossier ''dist\index.js'')'
            )
        }
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
            -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$lanceur`"" `
            -WorkingDirectory $InstallDir
        $parametres = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
        Register-ScheduledTask -TaskName $ServiceName -Action $action `
            -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $parametres `
            -User 'SYSTEM' -RunLevel Highest -Force | Out-Null
        Ok "Tâche planifiée « $ServiceName » déclarée."
    }

    # ── 6. Droits et pare-feu ─────────────────────────────────────────────────
    Titre '6/8  Droits et pare-feu'

    # Le service tourne sous le compte système local, celui que Windows donne par défaut aux
    # services. Un compte dédié serait plus fin, mais il se paie cher : compte virtuel refusé
    # par certains gestionnaires, droit « ouvrir une session en tant que service » à accorder
    # à part, service qui refuse alors de démarrer. Ce qui protège vraiment les schémas et les
    # comptes, c'est la restriction d'accès posée juste en dessous.
    #
    # On demande à Windows sous quel compte le service tourne réellement, plutôt que de le
    # supposer : les droits posés ensuite portent alors forcément sur le bon.
    $compte = Compte-Du-Service -Nom $ServiceName
    if (-not $compte) { $compte = (Nom-Compte 'S-1-5-18') }
    if (-not $compte) { $compte = 'NT AUTHORITY\SYSTEM' }

    $administrateurs = Nom-Compte 'S-1-5-32-544'
    $systeme = Nom-Compte 'S-1-5-18'

    $droits = @($DataDir, '/inheritance:r', '/grant:r', "$($compte):(OI)(CI)M")
    if ($administrateurs) { $droits += "$($administrateurs):(OI)(CI)F" }
    if ($systeme -and $systeme -ne $compte) { $droits += "$($systeme):(OI)(CI)F" }

    $resultat = Invoke-Externe -Fichier 'icacls' -Arguments $droits
    if ($resultat.Code -ne 0) {
        Avert "Les droits n'ont pas pu être restreints sur $DataDir (voir le journal)."
        Write-Verbose $resultat.Sortie
    } else {
        Ok "Dossier de données réservé à $compte et aux administrateurs."
        if ($compte -ne $systeme) {
            Invoke-Externe -Fichier 'icacls' -Arguments @($InstallDir, '/grant:r', "$($compte):(OI)(CI)RX") | Out-Null
            # Le service doit pouvoir lire sa configuration, et lui seul en plus des administrateurs.
            Invoke-Externe -Fichier 'icacls' -Arguments @($fichierEnv, '/grant:r', "$($compte):R") | Out-Null
        }
    }

    try {
        Get-NetFirewallRule -DisplayName 'NetSchema*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        New-NetFirewallRule -DisplayName "NetSchema ($Port/TCP)" -Direction Inbound -Action Allow `
            -Protocol TCP -LocalPort $Port -Profile Domain, Private | Out-Null
        Ok "Port $Port ouvert (profils Domaine et Privé)."
    } catch {
        Avert "La règle de pare-feu n'a pas pu être créée : ouvrez le port $Port à la main."
    }

    # ── 7. Démarrage ──────────────────────────────────────────────────────────
    Titre '7/8  Démarrage'
    Demarrer-Service
    if (Attendre-Service -Secondes 45) {
        Ok 'Le service répond.'
    } else {
        Write-Host ''
        Write-Host '  Le service ne répond pas encore.' -ForegroundColor Red
        $journal = Join-Path $DataDir 'service.log'
        if (Test-Path $journal) {
            Write-Host '  Dernières lignes du journal du service :' -ForegroundColor Yellow
            Get-Content $journal -Tail 20 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
        }
        Write-Host ''
        Write-Host '  Causes les plus fréquentes :' -ForegroundColor Yellow
        Write-Host "    • le port $Port est déjà utilisé  →  netstat -ano | findstr :$Port"
        Write-Host '    • Node.js absent du PATH du service  →  redémarrer le serveur'
        Write-Host "    • droits insuffisants sur $DataDir"
        Write-Host ''
        Write-Host '  Lancez ensuite :  .\Installer-NetSchema.ps1 -Diagnostic' -ForegroundColor Yellow
        return $false
    }

    # ── 8. Premier compte ─────────────────────────────────────────────────────
    Titre '8/8  Compte administrateur'
    $fichierComptes = Join-Path $DataDir 'users.json'
    if (Test-Path $fichierComptes) {
        Ok 'Des comptes existent déjà : aucune création.'
    } else {
        Write-Host '    Créons le premier compte administrateur.' -ForegroundColor Gray
        Write-Host '    Mot de passe : 12 caractères minimum, avec au moins trois catégories' -ForegroundColor Gray
        Write-Host '    parmi minuscules, majuscules, chiffres et symboles.' -ForegroundColor Gray
        Write-Host ''
        $identifiant = Read-Host "    Identifiant [$Admin]"
        if (-not $identifiant) { $identifiant = $Admin }

        $cree = $false
        for ($essai = 1; $essai -le 3 -and -not $cree; $essai++) {
            $secret = Read-Host '    Mot de passe' -AsSecureString
            $confirmation = Read-Host '    Confirmation' -AsSecureString
            # Par NetworkCredential : pas de copie en mémoire non gérée à libérer ensuite.
            $a = (New-Object Net.NetworkCredential('', $secret)).Password
            $b = (New-Object Net.NetworkCredential('', $confirmation)).Password
            if ($a -cne $b) { Avert 'Les deux saisies diffèrent.'; continue }

            $env:NETSCHEMA_DATA_DIR = $DataDir
            # Le mot de passe passe par l'entrée standard : en argument, il serait lisible
            # dans la liste des processus par n'importe qui sur la machine.
            # L'outil refuse un mot de passe trop faible en écrivant sur sa sortie d'erreur :
            # il faut donc désarmer l'arrêt sur erreur, sinon l'installation s'interromprait
            # sur une simple faute de frappe.
            #
            # Windows PowerShell transmet par défaut le texte en ASCII à un programme externe :
            # un « é » ou un « € » du mot de passe arrivait changé en « ? », et le compte était
            # créé avec un autre mot de passe que celui saisi. On impose l'UTF-8, sans marque
            # d'ordre d'octets — elle ferait partie du mot de passe.
            $precedent = $ErrorActionPreference
            $encodagePrecedent = $OutputEncoding
            $ErrorActionPreference = 'Continue'
            $OutputEncoding = New-Object Text.UTF8Encoding $false
            $sortie = $a | & node (Join-Path $InstallDir 'tools\netschema-user.mjs') `
                add $identifiant --role admin --password-stdin 2>&1
            $code = $LASTEXITCODE
            $OutputEncoding = $encodagePrecedent
            $ErrorActionPreference = $precedent
            $a = $null; $b = $null
            if ($code -eq 0) {
                Ok "Compte « $identifiant » créé (administrateur)."
                $cree = $true
            } else {
                Avert ($sortie | Out-String).Trim()
            }
        }
        if (-not $cree) {
            Avert 'Compte non créé. À faire ensuite, sur le serveur :'
            Write-Host "      cd $InstallDir" -ForegroundColor Gray
            Write-Host "      `$env:NETSCHEMA_DATA_DIR='$DataDir'" -ForegroundColor Gray
            Write-Host "      node tools\netschema-user.mjs add $Admin --role admin" -ForegroundColor Gray
        }
    }
    return $true
}

# ══════════════════════════════════════════════════════════════════════════════
#  Déroulement
# ══════════════════════════════════════════════════════════════════════════════

Write-Host ''
Write-Host '  ╔══════════════════════════════════════════════════════════╗' -ForegroundColor Blue
Write-Host '  ║   NetSchema — installation sur serveur Windows           ║' -ForegroundColor Blue
Write-Host '  ╚══════════════════════════════════════════════════════════╝' -ForegroundColor Blue

if (-not (Test-Administrateur)) {
    Write-Host ''
    Write-Host '  Ce script doit être lancé en administrateur.' -ForegroundColor Red
    Write-Host '  Fermez cette fenêtre et faites un clic droit sur Installer-NetSchema.cmd' -ForegroundColor Yellow
    Write-Host '  → « Exécuter en tant qu''administrateur ».' -ForegroundColor Yellow
    if (-not $SansPause) { Read-Host '  Appuyez sur Entrée pour fermer' }
    exit 1
}

$dossierLogs = Join-Path ([IO.Path]::GetDirectoryName($DataDir)) 'logs'
New-Item -ItemType Directory -Force -Path $dossierLogs | Out-Null
$journalInstallation = Join-Path $dossierLogs ("installation-{0:yyyyMMdd-HHmmss}.log" -f (Get-Date))
try { Start-Transcript -Path $journalInstallation | Out-Null } catch { }

$succes = $false
try {
    if ($Diagnostic) {
        Titre 'Diagnostic'
        $rapport = Rapport-Diagnostic
        Ok "Rapport écrit : $rapport"
        Info 'Transmettez ce fichier pour analyse : il ne contient aucun mot de passe.'
        $succes = $true
    } elseif ($Desinstaller) {
        Desinstallation
        $succes = $true
    } else {
        $succes = Installation
    }
} catch {
    Write-Host ''
    Write-Host '  ┌──────────────────────────────────────────────────────────' -ForegroundColor Red
    Write-Host '  │  L''installation s''est arrêtée' -ForegroundColor Red
    Write-Host '  └──────────────────────────────────────────────────────────' -ForegroundColor Red
    Write-Host ''
    Write-Host "  $($_.Exception.Message)" -ForegroundColor Yellow
    Write-Host ''
    Write-Host "  Journal complet : $journalInstallation" -ForegroundColor Gray
    Write-Host '  Pour un état détaillé :  .\Installer-NetSchema.ps1 -Diagnostic' -ForegroundColor Gray
} finally {
    try { Stop-Transcript | Out-Null } catch { }
}

if ($succes -and -not $Diagnostic -and -not $Desinstaller) {
    $adresse = "http://$($env:COMPUTERNAME):$Port"
    Write-Host ''
    Write-Host '  ╔══════════════════════════════════════════════════════════╗' -ForegroundColor Green
    Write-Host '  ║   NetSchema est installé et démarré                      ║' -ForegroundColor Green
    Write-Host '  ╚══════════════════════════════════════════════════════════╝' -ForegroundColor Green
    Write-Host ''
    Write-Host "    Adresse          $adresse" -ForegroundColor White
    Write-Host "    Données          $DataDir   (à sauvegarder)"
    Write-Host "    Configuration    $(Join-Path $InstallDir 'netschema.env')"
    Write-Host "    Journal          $journalInstallation"
    Write-Host ''
    Write-Host '    Depuis un poste du réseau, ouvrez cette adresse : la page de connexion'
    Write-Host '    doit apparaître. La liaison est en clair (HTTP).'
    Write-Host ''
    Write-Host '    Pour la chiffrer — et pour que la commande vocale fonctionne depuis les' -ForegroundColor Yellow
    Write-Host '    postes : les navigateurs refusent le micro sur une page servie en clair,' -ForegroundColor Yellow
    Write-Host '    donc la dictée ne marcherait que sur ce serveur. Lancez 2-Activer-HTTPS.cmd,' -ForegroundColor Yellow
    Write-Host '    qui sait fabriquer un certificat si vous n''en avez pas encore.' -ForegroundColor Yellow
    if ($script:Avertissements.Count) {
        Write-Host ''
        Write-Host '    Points à regarder :' -ForegroundColor Yellow
        $script:Avertissements | ForEach-Object { Write-Host "      • $_" -ForegroundColor Yellow }
    }
    Write-Host ''
}

if (-not $SansPause) { Read-Host '  Appuyez sur Entrée pour fermer' | Out-Null }
