# Essais des scripts d'installation Windows — ce qui peut se vérifier sans Windows.
#
# Deux choses :
#   1. chaque script s'analyse sans erreur, lu comme le fait Windows PowerShell 5.1 (UTF-8 s'il
#      porte une marque d'ordre d'octets, page de code Windows-1252 sinon) ;
#   2. la logique pure — masquage des secrets, droits d'écriture, choix des variables, suite des
#      appels à icacls — rend ce qu'on attend. Les fonctions sont extraites des scripts par
#      l'analyseur et exécutées seules, avec des doublures pour les commandes de Windows.
#
# Ce qui n'est PAS vérifié ici : l'effet réel d'icacls, la lecture et l'écriture réelles des
# droits d'un dossier (elles sont simulées), les tâches planifiées, le magasin de certificats
# et NSSM. Cela demande un vrai Windows.
param([string]$Dossier = (Join-Path $PSScriptRoot '..\..\deploy\windows'))

$ErrorActionPreference = 'Stop'
$Dossier = (Resolve-Path ($Dossier -replace '\\', [IO.Path]::DirectorySeparatorChar)).Path
$script:echecs = 0
function Verifier([string]$libelle, [bool]$condition, [string]$detail = '') {
    if ($condition) { Write-Output "ok      $libelle" }
    else { $script:echecs += 1; Write-Output "ECHEC   $libelle $detail" }
}

# ── 1. Analyse ───────────────────────────────────────────────────────────────
[Text.Encoding]::RegisterProvider([Text.CodePagesEncodingProvider]::Instance)
$ansi = [Text.Encoding]::GetEncoding(1252)
$arbres = @{}
foreach ($fichier in Get-ChildItem $Dossier -Filter '*.ps1') {
    $octets = [IO.File]::ReadAllBytes($fichier.FullName)
    $marque = $octets.Length -ge 3 -and $octets[0] -eq 0xEF -and $octets[1] -eq 0xBB -and $octets[2] -eq 0xBF
    $texte = if ($marque) { [Text.Encoding]::UTF8.GetString($octets, 3, $octets.Length - 3) } else { $ansi.GetString($octets) }
    $jetons = $null; $erreurs = $null
    $arbres[$fichier.Name] = [Management.Automation.Language.Parser]::ParseInput($texte, [ref]$jetons, [ref]$erreurs)
    $premiere = if ($erreurs.Count) { "(ligne $($erreurs[0].Extent.StartLineNumber) : $($erreurs[0].Message))" } else { '' }
    Verifier "$($fichier.Name) s'analyse comme sous Windows PowerShell 5.1" ($erreurs.Count -eq 0) $premiere
    Verifier "$($fichier.Name) porte une marque d'ordre d'octets" $marque
}

# ── 2. Logique ───────────────────────────────────────────────────────────────
function Charger([string]$Script, [string[]]$Fonctions) {
    # Définit dans la portée globale les fonctions demandées, telles qu'écrites dans le script.
    foreach ($nom in $Fonctions) {
        $definition = $arbres[$Script].Find({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $nom }, $true)
        if (-not $definition) { throw "Fonction $nom introuvable dans $Script" }
        Invoke-Expression ($definition.Extent.Text -replace "^function\s+$nom", "function global:$nom")
    }
}

Charger 'Installer-NetSchema.ps1' @('Masquer-Secret', 'Test-DossierDedie', 'Reserver-Dossier')

# Masquage du rapport de diagnostic.
Verifier 'le mot de passe du certificat est masqué' ((Masquer-Secret 'NETSCHEMA_TLS_PASSPHRASE=Zm9vYmFy+/==') -eq 'NETSCHEMA_TLS_PASSPHRASE=(masqué)')
Verifier 'le secret de session est masqué' ((Masquer-Secret '  NETSCHEMA_SESSION_SECRET = abc def') -eq '  NETSCHEMA_SESSION_SECRET =(masqué)')
Verifier 'une communauté SNMP est masquée' ((Masquer-Secret 'NETSCHEMA_SNMP_COMMUNITY=public') -eq 'NETSCHEMA_SNMP_COMMUNITY=(masqué)')
Verifier 'un réglage ordinaire reste lisible' ((Masquer-Secret 'NETSCHEMA_PORT=8443') -eq 'NETSCHEMA_PORT=8443')
Verifier 'un chemin de certificat reste lisible' ((Masquer-Secret 'NETSCHEMA_TLS_PFX=C:\ProgramData\NetSchema\data\tls\netschema.pfx') -like '*netschema.pfx')
Verifier 'une ligne commentée sans valeur reste telle quelle' ((Masquer-Secret '# NETSCHEMA_TLS_PASSPHRASE=') -eq '# NETSCHEMA_TLS_PASSPHRASE=')

# Garde-fou des dossiers : chemins écrits à la mode du poste d'essai.
$sep = [IO.Path]::DirectorySeparatorChar
$racine = if ($sep -eq '\') { 'C:\' } else { '/' }
$env:SystemRoot = Join-Path $racine 'Windows'
$env:ProgramFiles = Join-Path $racine 'Program Files'
$env:ProgramData = Join-Path $racine 'ProgramData'
$env:SystemDrive = $racine.TrimEnd($sep)
Verifier 'la racine du disque n''est pas un dossier dédié' (-not (Test-DossierDedie $racine))
Verifier 'le dossier de Windows n''est pas un dossier dédié' (-not (Test-DossierDedie $env:SystemRoot))
Verifier 'ProgramData n''est pas un dossier dédié' (-not (Test-DossierDedie ($env:ProgramData + $sep)))
Verifier 'un chemin vide n''est pas un dossier dédié' (-not (Test-DossierDedie ''))
Verifier 'le dossier de NetSchema est un dossier dédié' (Test-DossierDedie (Join-Path (Join-Path $racine 'Apps') 'NetSchema'))

# Suite des appels à icacls, avec une doublure qui les note.
$script:appels = @()
function global:Invoke-Externe { param([string]$Fichier, [string[]]$Arguments, [string]$Dossier)
    $script:appels += , @($Arguments)
    return [pscustomobject]@{ Code = 0; Sortie = '' }
}
$essai = Join-Path ([IO.Path]::GetTempPath()) ("netschema-essai-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $essai | Out-Null
try {
    $rendu = Reserver-Dossier -Chemin $essai -LectureUtilisateurs -Reinitialiser
    Verifier 'le verrouillage complet réussit et fait quatre appels' ($rendu -eq $true -and $script:appels.Count -eq 4) "($($script:appels.Count) appels)"
    Verifier '1er appel : propriétaire = administrateurs, récursif' (($script:appels[0] -join ' ') -eq "$essai /setowner *S-1-5-32-544 /T /C /Q")
    Verifier '2e appel : remise à plat du dossier' (($script:appels[1] -join ' ') -eq "$essai /reset /C /Q")
    Verifier '3e appel : héritage coupé, système et administrateurs, lecture aux utilisateurs' (
        ($script:appels[2] -join ' ') -eq "$essai /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX")
    Verifier '4e appel : le contenu reprend les droits du dossier' (($script:appels[3] -join ' ') -eq "$(Join-Path $essai '*') /reset /T /C /Q")
    $script:appels = @()
    [void](Reserver-Dossier -Chemin $essai)
    Verifier 'sans option : trois appels, aucun droit aux utilisateurs' ($script:appels.Count -eq 3 -and ($script:appels[2] -join ' ') -notmatch 'S-1-5-32-545')
    $script:appels = @()
    Verifier 'un dossier du système n''est jamais verrouillé' ((Reserver-Dossier -Chemin $racine) -eq $false -and $script:appels.Count -eq 0)
    function global:Invoke-Externe { param([string]$Fichier, [string[]]$Arguments, [string]$Dossier) return [pscustomobject]@{ Code = 5; Sortie = 'Accès refusé' } }
    Verifier 'un échec d''icacls est rendu, pas avalé' ((Reserver-Dossier -Chemin $essai) -eq $false)
} finally { Remove-Item $essai -Recurse -Force -ErrorAction SilentlyContinue }

# Droits d'écriture : mêmes fonctions dans les deux scripts planifiables.
foreach ($nom in @('Sauvegarder-NetSchema.ps1', 'Collecter-NetSchema.ps1')) {
    Charger $nom @('Test-DroitEcriture')
    $cas = [ordered]@{
        'lecture et exécution (0x1200A9)' = @(0x1200A9, $false)
        'lecture (0x120089)'              = @(0x120089, $false)
        'modification (0x1301BF)'         = @(0x1301BF, $true)
        'contrôle total (0x1F01FF)'       = @(0x1F01FF, $true)
        'écriture seule (0x100116)'       = @(0x100116, $true)
        'créer des fichiers (0x2)'        = @(0x2, $true)
        'créer des dossiers (0x4)'        = @(0x4, $true)
        'changer les droits (0x40000)'    = @(0x40000, $true)
        'générique : tout'                = @(0x10000000, $true)
        'générique : écriture'            = @(0x40000000, $true)
        'générique : lecture et exécution' = @(-1610612736, $false)
    }
    foreach ($libelle in $cas.Keys) {
        $attendu = $cas[$libelle][1]
        Verifier "$nom — $libelle : écriture = $attendu" ((Test-DroitEcriture $cas[$libelle][0]) -eq $attendu)
    }
}

# Lanceur : seules les variables du service passent dans l'environnement du serveur.
$lanceur = Join-Path ([IO.Path]::GetTempPath()) ("netschema-lanceur-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $lanceur | Out-Null
try {
    @('# essai', 'NETSCHEMA_PORT=8443', ' NETSCHEMA_TLS_PASSPHRASE = a=b== ', 'NODE_OPTIONS=--require piege.js', 'Path=piege', 'netschema_host=x', '=vide', 'sans egal') |
        Set-Content (Join-Path $lanceur 'netschema.env')
    # Le serveur est remplacé par un script qui affiche ce qu'il reçoit.
    $faux = 'process.stdout.write([process.env.NETSCHEMA_PORT, process.env.NETSCHEMA_TLS_PASSPHRASE, process.env.NODE_OPTIONS ?? "aucune", process.env.netschema_host ?? "aucun"].join("|"))'
    New-Item -ItemType Directory -Path (Join-Path $lanceur 'dist') | Out-Null
    [IO.File]::WriteAllText((Join-Path (Join-Path $lanceur 'dist') 'index.js'), $faux)
    $avant = $env:NODE_OPTIONS
    $recu = & (Join-Path $Dossier 'Start-NetSchema.ps1') -InstallDir $lanceur
    Verifier 'le lanceur pose les variables NETSCHEMA_, valeur entière' ("$recu" -like '8443|a=b==|*') "(reçu : $recu)"
    Verifier 'le lanceur ne pose ni NODE_OPTIONS ni une variable d''un autre nom' ("$recu" -notmatch 'piege' -and "$recu" -like '*|aucun' -and $env:NODE_OPTIONS -eq $avant) "(reçu : $recu)"
} finally { Remove-Item $lanceur -Recurse -Force -ErrorAction SilentlyContinue }

# Mot de passe transmis à l'outil des comptes : l'encodage posé par l'installateur le garde entier.
$motDePasse = 'Motdepassé-2026€'
$lire = 'let t="";process.stdin.setEncoding("utf8").on("data",d=>t+=d).on("end",()=>process.stdout.write(Buffer.from(t.trim(),"utf8").toString("hex")))'
$attendu = -join ([Text.Encoding]::UTF8.GetBytes($motDePasse) | ForEach-Object { $_.ToString('x2') })
$precedent = $OutputEncoding
$OutputEncoding = [Text.Encoding]::ASCII
$enAscii = $motDePasse | & node -e $lire
$OutputEncoding = New-Object Text.UTF8Encoding $false
$enUtf8 = $motDePasse | & node -e $lire
$OutputEncoding = $precedent
Verifier 'en ASCII (réglage par défaut de Windows PowerShell), le mot de passe arrive altéré' ($enAscii -ne $attendu)
Verifier 'avec l''encodage posé par l''installateur, il arrive entier' ($enUtf8 -eq $attendu)
$pose = $arbres['Installer-NetSchema.ps1'].Extent.Text
Verifier 'l''installateur pose bien cet encodage avant de transmettre le mot de passe' ($pose -match '\$OutputEncoding = New-Object Text\.UTF8Encoding \$false\s+\$sortie = \$a \| & node')

# Fichiers déposés par l'exploitant (logos, images des types) : gardés d'une version à l'autre.
Charger 'Installer-NetSchema.ps1' @('Test-Lien', 'Retirer-Liens', 'Test-FichierDepose', 'Test-TableDeposee', 'Abriter-FichiersDeposes', 'Rendre-FichiersDeposes')
foreach ($nom in @('index.json', 'INDEX.JSON', 'pare-feu.png', 'Routeur_2.SVG', 'photo.jpeg', 'a.webp')) {
    Verifier "fichier déposé reconnu : $nom" (Test-FichierDepose $nom)
}
foreach ($nom in @('', 'piege.js', 'page.html', 'index.json.bak', 'nom avec espace.png', '.cache.png', 'a..png', 'LISEZ-MOI.txt', 'image.png.exe', 'web.config')) {
    Verifier "fichier écarté : « $nom »" (-not (Test-FichierDepose $nom))
}
$depot = Join-Path ([IO.Path]::GetTempPath()) ("netschema-depot-" + [guid]::NewGuid().ToString('N'))
$ecrire = { param($chemin, $texte) New-Item -ItemType Directory -Force -Path (Split-Path -Parent $chemin) | Out-Null; [IO.File]::WriteAllText($chemin, $texte) }
$lire = { param($chemin) if (Test-Path -LiteralPath $chemin) { [IO.File]::ReadAllText($chemin) } else { $null } }
try {
    $web = Join-Path (Join-Path $depot 'installe') 'web'
    $abri = Join-Path (Join-Path $depot 'installe') '_fichiers-deposes'
    $source = Join-Path $depot 'paquet'
    $dehors = Join-Path $depot 'ailleurs'
    $exemple = '{ "_commentaire": "exemple livré", "_exemple_a_activer": "exemple.svg" }'
    # L'installation en place : ce que la version précédente a livré, et ce que l'exploitant a déposé.
    & $ecrire (Join-Path $web 'index.html') 'ancienne interface'
    & $ecrire (Join-Path $web 'assets/ancien.js') 'ancien script'
    & $ecrire (Join-Path $web 'logos/index.json') '{ "Cisco": "cisco.svg" }'
    & $ecrire (Join-Path $web 'logos/cisco.svg') 'logo déposé'
    & $ecrire (Join-Path $web 'logos/exemple-cisco.svg') 'ancien exemple'
    & $ecrire (Join-Path $web 'logos/LISEZ-MOI.txt') 'ancienne notice'
    & $ecrire (Join-Path $web 'logos/piege.js') 'alert(1)'
    & $ecrire (Join-Path $web 'logos/sous/dedans.png') 'image dans un sous-dossier'
    & $ecrire (Join-Path $web 'symboles/index.json') $exemple
    & $ecrire (Join-Path $web 'symboles/pare-feu.png') 'image déposée'
    & $ecrire (Join-Path $web 'symboles/nom avec espace.png') 'nom que l''application ne charge pas'
    & $ecrire (Join-Path $dehors 'precieux.txt') 'à ne pas toucher'
    & $ecrire (Join-Path $dehors 'secret.png') 'fichier d''un autre dossier'
    # La nouvelle version.
    & $ecrire (Join-Path $source 'index.html') 'nouvelle interface'
    & $ecrire (Join-Path $source 'logos/index.json') $exemple
    & $ecrire (Join-Path $source 'logos/exemple-cisco.svg') 'nouvel exemple'
    & $ecrire (Join-Path $source 'logos/LISEZ-MOI.txt') 'nouvelle notice'
    & $ecrire (Join-Path $source 'symboles/index.json') $exemple
    & $ecrire (Join-Path $source 'symboles/exemple-pare-feu.svg') 'nouvel exemple'

    Verifier 'table livrée telle quelle : pas « remplie »' (-not (Test-TableDeposee (Join-Path $web 'symboles/index.json')))
    Verifier 'table avec une entrée : remplie' (Test-TableDeposee (Join-Path $web 'logos/index.json'))
    & $ecrire (Join-Path $depot 'lot.json') '{ "format": "netschema-images-types", "version": 1, "images": {} }'
    Verifier 'lot exporté déposé comme table : remplie' (Test-TableDeposee (Join-Path $depot 'lot.json'))
    & $ecrire (Join-Path $depot 'abimee.json') '{ "Pare-feu": "pare-feu.png", '
    Verifier 'table illisible : gardée dans le doute' (Test-TableDeposee (Join-Path $depot 'abimee.json'))
    & $ecrire (Join-Path $depot 'vide.json') '{}'
    Verifier 'table vide : pas « remplie »' (-not (Test-TableDeposee (Join-Path $depot 'vide.json')))

    # Des liens posés dans l'installation : ils ne sont ni suivis, ni gardés.
    $liensPossibles = $true
    try {
        New-Item -ItemType SymbolicLink -Path (Join-Path $web 'vers-ailleurs') -Target $dehors -ErrorAction Stop | Out-Null
        New-Item -ItemType SymbolicLink -Path (Join-Path $web 'symboles/lien.png') -Target (Join-Path $dehors 'secret.png') -ErrorAction Stop | Out-Null
    } catch { $liensPossibles = $false }
    if ($liensPossibles) {
        Verifier 'un lien est reconnu comme tel' ((Test-Lien (Join-Path $web 'vers-ailleurs')) -and -not (Test-Lien (Join-Path $web 'logos')))
        $retires = Retirer-Liens $web
        Verifier 'les deux liens sont retirés' ($retires -eq 2 -and -not (Test-Path -LiteralPath (Join-Path $web 'vers-ailleurs')) -and -not (Test-Path -LiteralPath (Join-Path $web 'symboles/lien.png'))) "($retires retirés)"
        Verifier 'ce qu''ils désignaient est intact' ((& $lire (Join-Path $dehors 'precieux.txt')) -eq 'à ne pas toucher' -and (& $lire (Join-Path $dehors 'secret.png')) -eq 'fichier d''un autre dossier')
        Verifier 'un second passage ne trouve plus rien' ((Retirer-Liens $web) -eq 0)
        Verifier 'un dossier absent ne gêne pas' ((Retirer-Liens (Join-Path $depot 'absent')) -eq 0)
    } else { Write-Output 'saute   liens symboliques impossibles à créer sur ce poste' }

    # La mise à jour, comme la déroule l'installateur : abri, vidage, copie, remise en place.
    $abrites = Abriter-FichiersDeposes -Web $web -Abri $abri
    Verifier 'mise à l''abri : la table remplie, les deux images déposées et l''ancien exemple' ($abrites -eq 4) "($abrites fichiers)"
    Verifier 'ni script, ni notice, ni sous-dossier, ni nom refusé, ni table d''exemple dans l''abri' (
        @(Get-ChildItem -LiteralPath $abri -Recurse -File | ForEach-Object { $_.Name } | Sort-Object) -join ',' -eq 'cisco.svg,exemple-cisco.svg,index.json,pare-feu.png')
    Remove-Item (Join-Path $web '*') -Recurse -Force
    Copy-Item (Join-Path $source '*') $web -Recurse -Force
    $rendus = Rendre-FichiersDeposes -Abri $abri -Web $web
    Verifier 'remise en place : trois fichiers' ($rendus -eq 3) "($rendus fichiers)"
    Verifier 'la nouvelle interface est en place, l''ancienne partie' ((& $lire (Join-Path $web 'index.html')) -eq 'nouvelle interface' -and -not (Test-Path (Join-Path $web 'assets')))
    Verifier 'la table des logos est celle de l''exploitant' ((& $lire (Join-Path $web 'logos/index.json')) -eq '{ "Cisco": "cisco.svg" }')
    Verifier 'le logo déposé est revenu' ((& $lire (Join-Path $web 'logos/cisco.svg')) -eq 'logo déposé')
    Verifier 'l''image de type déposée est revenue' ((& $lire (Join-Path $web 'symboles/pare-feu.png')) -eq 'image déposée')
    Verifier 'un fichier livré par la nouvelle version l''emporte sur l''ancien' ((& $lire (Join-Path $web 'logos/exemple-cisco.svg')) -eq 'nouvel exemple' -and (& $lire (Join-Path $web 'logos/LISEZ-MOI.txt')) -eq 'nouvelle notice')
    Verifier 'la table d''exemple non remplie est remplacée par la nouvelle' ((& $lire (Join-Path $web 'symboles/index.json')) -eq $exemple)
    Verifier 'le script déposé, le sous-dossier et le nom refusé ont disparu' (
        -not (Test-Path (Join-Path $web 'logos/piege.js')) -and -not (Test-Path (Join-Path $web 'logos/sous')) -and -not (Test-Path -LiteralPath (Join-Path $web 'symboles/nom avec espace.png')))
    Verifier 'l''abri est supprimé' (-not (Test-Path -LiteralPath $abri))

    # Mise à jour interrompue après le vidage : l'abri est resté, l'interface est vide.
    [void](Abriter-FichiersDeposes -Web $web -Abri $abri)
    Remove-Item (Join-Path $web '*') -Recurse -Force
    $encore = Abriter-FichiersDeposes -Web $web -Abri $abri
    Verifier 'relance après interruption : l''abri resté n''est pas effacé' ($encore -eq 0 -and (Test-Path -LiteralPath (Join-Path $abri 'symboles/pare-feu.png')))
    Copy-Item (Join-Path $source '*') $web -Recurse -Force
    $rendus = Rendre-FichiersDeposes -Abri $abri -Web $web
    Verifier 'relance après interruption : les fichiers déposés reviennent' ($rendus -eq 3 -and (& $lire (Join-Path $web 'symboles/pare-feu.png')) -eq 'image déposée' -and (& $lire (Join-Path $web 'logos/index.json')) -eq '{ "Cisco": "cisco.svg" }')

    # Un abri préparé par un autre : seuls des fichiers aux noms admis en sortent.
    & $ecrire (Join-Path $abri 'symboles/piege.js') 'alert(1)'
    & $ecrire (Join-Path $abri 'autre/index.html') 'page'
    & $ecrire (Join-Path $abri 'symboles/sous/image.png') 'x'
    $rendus = Rendre-FichiersDeposes -Abri $abri -Web $web
    Verifier 'd''un abri préparé par un autre, rien d''exécutable ne sort' ($rendus -eq 0 -and -not (Test-Path (Join-Path $web 'symboles/piege.js')) -and -not (Test-Path (Join-Path $web 'autre')) -and -not (Test-Path (Join-Path $web 'symboles/sous')))
    if ($liensPossibles) {
        New-Item -ItemType SymbolicLink -Path $abri -Target $dehors | Out-Null
        Verifier 'un abri qui est un lien n''est ni lu ni rempli' ((Rendre-FichiersDeposes -Abri $abri -Web $web) -eq 0 -and (Abriter-FichiersDeposes -Web $web -Abri $abri) -eq 0 -and -not (Test-Path (Join-Path $dehors 'logos')))
        Verifier 'et il est retiré sans toucher à sa cible' ((Retirer-Liens $abri) -eq 1 -and (& $lire (Join-Path $dehors 'precieux.txt')) -eq 'à ne pas toucher')
    }
    & $ecrire (Join-Path $depot 'neuf/logos/index.json') $exemple
    & $ecrire (Join-Path $depot 'neuf/logos/LISEZ-MOI.txt') 'notice'
    Verifier 'sans rien de déposé, rien n''est mis à l''abri' ((Abriter-FichiersDeposes -Web (Join-Path $depot 'neuf') -Abri (Join-Path $depot 'abri-vide')) -eq 0 -and -not (Test-Path (Join-Path $depot 'abri-vide')))
} finally { Remove-Item $depot -Recurse -Force -ErrorAction SilentlyContinue }
$pose = $arbres['Installer-NetSchema.ps1'].Extent.Text
$ordre = @('Abriter-FichiersDeposes -Web', "Remove-Item (Join-Path `$InstallDir 'web\*')", "Copy-Item (Join-Path `$webSource '*')", 'Rendre-FichiersDeposes -Abri') | ForEach-Object { $pose.LastIndexOf($_) }
Verifier 'l''installateur abrite, vide, copie puis remet, dans cet ordre' (($ordre -notcontains -1) -and $ordre[0] -lt $ordre[1] -and $ordre[1] -lt $ordre[2] -and $ordre[2] -lt $ordre[3]) "($($ordre -join ', '))"
Verifier 'il ne garde des fichiers que lors d''une mise à jour' ($pose -match 'if \(\$dejaInstalle\) \{ \[void\]\(Abriter-FichiersDeposes')
Verifier 'il refuse un dossier d''installation qui est un lien' ($pose -match 'if \(Test-Lien \$InstallDir\) \{\s+throw')

# ── Dossier qui contient l'installation : plus modifiable par les comptes ordinaires ──────────
Charger 'Installer-NetSchema.ps1' @('Test-DroitEcriture', 'Test-DroitDeplacement', 'Droits-SansEcriture', 'Masque-Entier',
    'Test-CompteSur', 'Plan-RestrictionDossier', 'Comptes-PouvantDeplacer', 'Lire-Droits', 'Ecrire-Droits', 'Sid-Administrateurs',
    'Restreindre-DossierParent', 'Ecrire-Fichier')

$LECTURE = 0x1200A9; $MODIFIER = 0x1301BF; $TOUT = 0x1F01FF
$GEN_TOUT = 0x10000000; $GEN_LECTURE = -1610612736; $GEN_MODIFIER = -536805376
$ADMINS = 'S-1-5-32-544'; $SYSTEME = 'S-1-5-18'; $UTILISATEURS = 'S-1-5-32-545'; $AUTHENTIFIES = 'S-1-5-11'
$CREATEUR = 'S-1-3-0'; $ALICE = 'S-1-5-21-1111-2222-3333-1001'

Verifier 'sans écriture : modification devient lecture et exécution' ((Droits-SansEcriture $MODIFIER) -eq $LECTURE)
Verifier 'sans écriture : contrôle total devient lecture et exécution' ((Droits-SansEcriture $TOUT) -eq $LECTURE)
Verifier 'sans écriture : lecture et exécution reste telle quelle' ((Droits-SansEcriture $LECTURE) -eq $LECTURE)
Verifier 'sans écriture : créer des dossiers ne laisse rien' ((Droits-SansEcriture 0x4) -eq 0)
Verifier 'sans écriture : écriture seule ne laisse rien d''utile' ((Droits-SansEcriture 0x100116) -eq 0)
Verifier 'sans écriture : « tout » générique devient lecture et exécution génériques' ((Droits-SansEcriture $GEN_TOUT) -eq 2684354560)
Verifier 'sans écriture : modification générique devient lecture et exécution génériques' ((Droits-SansEcriture $GEN_MODIFIER) -eq 2684354560)
Verifier 'un masque à bit de poids fort repasse en entier signé' ((Masque-Entier 2684354560) -eq $GEN_LECTURE -and (Masque-Entier $LECTURE) -eq $LECTURE -and (Masque-Entier $GEN_MODIFIER) -eq $GEN_MODIFIER)
Verifier 'déplacer : modification et contrôle total le permettent' ((Test-DroitDeplacement $MODIFIER) -and (Test-DroitDeplacement $TOUT) -and (Test-DroitDeplacement 0x40) -and (Test-DroitDeplacement $GEN_TOUT))
Verifier 'déplacer : créer des fichiers ou des dossiers, ou lire, ne le permet pas' (-not (Test-DroitDeplacement 0x2) -and -not (Test-DroitDeplacement 0x4) -and -not (Test-DroitDeplacement $LECTURE) -and -not (Test-DroitDeplacement $GEN_LECTURE))
Verifier 'comptes sûrs : système, administrateurs, créateur propriétaire, installeur de Windows' (
    (Test-CompteSur $SYSTEME) -and (Test-CompteSur $ADMINS) -and (Test-CompteSur $CREATEUR) -and
    (Test-CompteSur 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))
Verifier 'comptes sûrs : administrateur local, administrateurs du domaine et de l''entreprise' (
    (Test-CompteSur 'S-1-5-21-1-2-3-500') -and (Test-CompteSur 'S-1-5-21-1-2-3-512') -and (Test-CompteSur 'S-1-5-21-1-2-3-519'))
Verifier 'comptes ordinaires : utilisateurs, utilisateurs authentifiés, tout le monde, un compte nommé' (
    -not (Test-CompteSur $UTILISATEURS) -and -not (Test-CompteSur $AUTHENTIFIES) -and -not (Test-CompteSur 'S-1-1-0') -and
    -not (Test-CompteSur $ALICE) -and -not (Test-CompteSur 'S-1-5-21-1-2-3-5120') -and -not (Test-CompteSur ''))

function Regle($sid, $droits, $heritage = 0, $propagation = 0, $type = 'Allow', $herite = $true) {
    [pscustomobject]@{ Sid = $sid; Droits = [long]$droits; Type = $type; Heritage = $heritage; Propagation = $propagation; Herite = $herite }
}
# Dossier créé à la racine d'un Windows de poste : les utilisateurs authentifiés peuvent le modifier.
$reglesPoste = @(
    (Regle $ADMINS $TOUT), (Regle $ADMINS $GEN_TOUT 3 2), (Regle $SYSTEME $TOUT), (Regle $SYSTEME $GEN_TOUT 3 2),
    (Regle $UTILISATEURS $LECTURE), (Regle $UTILISATEURS $GEN_LECTURE 3 2),
    (Regle $AUTHENTIFIES $MODIFIER), (Regle $AUTHENTIFIES $GEN_MODIFIER 3 2))
# Le même sur un Windows Server : les utilisateurs peuvent y créer des dossiers et des fichiers.
$reglesServeur = @(
    (Regle $SYSTEME $TOUT 3), (Regle $ADMINS $TOUT 3), (Regle $UTILISATEURS $LECTURE 3),
    (Regle $UTILISATEURS 0x4 1), (Regle $UTILISATEURS 0x2 1), (Regle $CREATEUR $GEN_TOUT 3 2))
# Dossier créé par un compte ordinaire, qui s'y est donné tous les droits.
$reglesAlice = @((Regle $ADMINS $TOUT 3), (Regle $SYSTEME $TOUT 3), (Regle $ALICE $TOUT 3 0 'Allow' $false))

$plan = Plan-RestrictionDossier -Proprietaire $ADMINS -Regles $reglesPoste
Verifier 'poste : seuls les utilisateurs authentifiés sont restreints' (-not $plan.PrendrePossession -and $plan.Comptes.Count -eq 1 -and $plan.Comptes[0].Sid -eq $AUTHENTIFIES)
Verifier 'poste : leur règle de modification devient lecture, ce dont héritent les sous-dossiers n''est pas touché' (
    $plan.Comptes[0].Retirer.Count -eq 1 -and $plan.Comptes[0].Retirer[0].Droits -eq $MODIFIER -and
    $plan.Comptes[0].Ajouter.Count -eq 1 -and $plan.Comptes[0].Ajouter[0].Droits -eq $LECTURE -and
    $plan.Comptes[0].Ajouter[0].Heritage -eq 0 -and $plan.Comptes[0].Ajouter[0].Propagation -eq 0)
$plan = Plan-RestrictionDossier -Proprietaire $ADMINS -Regles $reglesServeur
Verifier 'serveur : seuls les utilisateurs sont restreints, leur lecture n''est pas touchée' ($plan.Comptes.Count -eq 1 -and $plan.Comptes[0].Sid -eq $UTILISATEURS -and $plan.Comptes[0].Retirer.Count -eq 2)
Verifier 'serveur : créer des dossiers et des fichiers ne vaut plus que pour les sous-dossiers' (
    $plan.Comptes[0].Ajouter.Count -eq 2 -and
    @($plan.Comptes[0].Ajouter | Where-Object { $_.Heritage -eq 1 -and $_.Propagation -eq 2 }).Count -eq 2 -and
    (@($plan.Comptes[0].Ajouter | ForEach-Object { $_.Droits } | Sort-Object) -join ',') -eq '2,4')
$plan = Plan-RestrictionDossier -Proprietaire $ALICE -Regles $reglesAlice
Verifier 'dossier d''un compte ordinaire : la possession est reprise' ($plan.PrendrePossession -and $plan.Comptes.Count -eq 1 -and $plan.Comptes[0].Sid -eq $ALICE)
Verifier 'dossier d''un compte ordinaire : lecture ici, tous ses droits plus bas' (
    $plan.Comptes[0].Ajouter.Count -eq 2 -and $plan.Comptes[0].Ajouter[0].Droits -eq $LECTURE -and $plan.Comptes[0].Ajouter[0].Heritage -eq 0 -and
    $plan.Comptes[0].Ajouter[1].Droits -eq $TOUT -and $plan.Comptes[0].Ajouter[1].Heritage -eq 3 -and $plan.Comptes[0].Ajouter[1].Propagation -eq 2)
$plan = Plan-RestrictionDossier -Proprietaire $ADMINS -Regles @((Regle 'S-1-1-0' $MODIFIER 1 1), (Regle 'S-1-1-0' $TOUT 0 0 'Deny'))
Verifier 'une règle limitée à un niveau le reste, un refus n''est pas touché' (
    $plan.Comptes.Count -eq 1 -and $plan.Comptes[0].Retirer.Count -eq 1 -and $plan.Comptes[0].Ajouter[1].Heritage -eq 1 -and $plan.Comptes[0].Ajouter[1].Propagation -eq 3)
$plan = Plan-RestrictionDossier -Proprietaire $SYSTEME -Regles @((Regle $ADMINS $TOUT 3), (Regle $UTILISATEURS $LECTURE 3), (Regle $AUTHENTIFIES $GEN_MODIFIER 3 2))
Verifier 'un dossier déjà réservé ne demande rien' (-not $plan.PrendrePossession -and $plan.Comptes.Count -eq 0)
Verifier 'plus haut, poste : les utilisateurs authentifiés peuvent renommer le dossier' ((@(Comptes-PouvantDeplacer -Proprietaire $ADMINS -Regles $reglesPoste) -join ',') -eq $AUTHENTIFIES)
Verifier 'plus haut, serveur : y créer ne suffit pas à le renommer' (@(Comptes-PouvantDeplacer -Proprietaire $ADMINS -Regles $reglesServeur).Count -eq 0)
Verifier 'plus haut : un propriétaire ordinaire est signalé, une seule fois' ((@(Comptes-PouvantDeplacer -Proprietaire $ALICE -Regles $reglesAlice) -join ',') -eq $ALICE)

# L'application du plan, sur des droits simulés : Windows n'est pas là, mais l'ordre des
# écritures, la relecture et les replis se vérifient. Les règles héritées ne peuvent pas être
# retirées tant qu'elles n'ont pas été copiées, comme sous Windows.
$script:dossiers = @{}
$script:ecritures = @()
$script:panne = 0          # numéro de l'écriture qui échoue ; 0 = aucune
$script:sourde = $false    # vrai : l'écriture réussit en apparence, sans rien changer
function CopieRegle($r, $herite) {
    [pscustomobject]@{ IdentityReference = [pscustomobject]@{ Value = $r.IdentityReference.Value }; FileSystemRights = [int]$r.FileSystemRights
        AccessControlType = $r.AccessControlType; InheritanceFlags = [int]$r.InheritanceFlags; PropagationFlags = [int]$r.PropagationFlags; IsInherited = $herite }
}
function Poser-Dossier($chemin, $proprietaire, $regles, $protege = $false) {
    $script:dossiers[$chemin] = @{ Proprietaire = $proprietaire; Protege = $protege; Regles = @($regles | ForEach-Object {
                [pscustomobject]@{ IdentityReference = [pscustomobject]@{ Value = $_.Sid }; FileSystemRights = (Masque-Entier $_.Droits)
                    AccessControlType = $_.Type; InheritanceFlags = $_.Heritage; PropagationFlags = $_.Propagation; IsInherited = [bool]$_.Herite } }) }
}
function global:Get-Acl { param([string]$LiteralPath)
    $etat = $script:dossiers[$LiteralPath]
    if (-not $etat) { throw "Droits illisibles : $LiteralPath" }
    $acl = [pscustomobject]@{ Proprietaire = $etat.Proprietaire; AreAccessRulesProtected = [bool]$etat.Protege; Garder = $true
        Regles = @($etat.Regles | ForEach-Object { CopieRegle $_ $_.IsInherited }); Sddl = "O:$($etat.Proprietaire)D:(simulé)" }
    $acl | Add-Member ScriptMethod GetAccessRules { param($explicites, $heritees, $type) return @($this.Regles) }
    $acl | Add-Member ScriptMethod GetOwner { param($type) return [pscustomobject]@{ Value = $this.Proprietaire } }
    $acl | Add-Member ScriptMethod SetOwner { param($sid) $this.Proprietaire = $sid.Value }
    $acl | Add-Member ScriptMethod SetAccessRuleProtection { param($protege, $garder) $this.AreAccessRulesProtected = [bool]$protege; $this.Garder = [bool]$garder }
    $acl | Add-Member ScriptMethod RemoveAccessRuleSpecific { param($regle)
        $this.Regles = @($this.Regles | Where-Object { $_.IsInherited -or -not (
                    $_.IdentityReference.Value -eq $regle.IdentityReference.Value -and $_.FileSystemRights -eq $regle.FileSystemRights -and
                    $_.AccessControlType -eq $regle.AccessControlType -and $_.InheritanceFlags -eq $regle.InheritanceFlags -and $_.PropagationFlags -eq $regle.PropagationFlags) }) }
    $acl | Add-Member ScriptMethod AccessRuleFactory { param($identite, $masque, $herite, $heritage, $propagation, $type)
        if ($masque -eq 0) { throw 'Masque nul refusé.' }
        return [pscustomobject]@{ IdentityReference = $identite; FileSystemRights = [int]$masque; AccessControlType = "$type"
            InheritanceFlags = [int]$heritage; PropagationFlags = [int]$propagation; IsInherited = [bool]$herite } }
    $acl | Add-Member ScriptMethod AddAccessRule { param($regle) $this.Regles = @($this.Regles) + $regle }
    return $acl
}
function global:Ecrire-Droits { param([string]$Chemin, $Acl)
    $numero = $script:ecritures.Count + 1
    if ($script:panne -eq $numero) { $script:ecritures += 'panne'; throw 'Accès refusé.' }
    $script:ecritures += 'faite'
    if ($script:sourde) { return }
    $regles = @($Acl.Regles | Where-Object { -not $Acl.AreAccessRulesProtected -or $Acl.Garder -or -not $_.IsInherited } |
            ForEach-Object { CopieRegle $_ ($_.IsInherited -and -not $Acl.AreAccessRulesProtected) })
    $script:dossiers[$Chemin] = @{ Proprietaire = $Acl.Proprietaire; Protege = $Acl.AreAccessRulesProtected; Regles = $regles }
}
function global:Sid-Administrateurs { return [pscustomobject]@{ Value = 'S-1-5-32-544' } }
# Ce que chaque compte peut faire sur le dossier lui-même, et ce que reçoivent ses sous-dossiers.
function Ici($chemin, $sid) { $m = 0; foreach ($r in $script:dossiers[$chemin].Regles) { if ($r.IdentityReference.Value -eq $sid -and $r.AccessControlType -eq 'Allow' -and -not ($r.PropagationFlags -band 2)) { $m = $m -bor $r.FileSystemRights } }; return $m }
function PlusBas($chemin, $sid) { return (@($script:dossiers[$chemin].Regles | Where-Object { $_.IdentityReference.Value -eq $sid -and $_.InheritanceFlags -ne 0 } |
            ForEach-Object { "$($_.FileSystemRights)/$($_.InheritanceFlags)" } | Sort-Object -Unique) -join ' ') }

$banc = Join-Path ([IO.Path]::GetTempPath()) ("netschema-parent-" + [guid]::NewGuid().ToString('N'))
$journaux = Join-Path $banc 'logs'
New-Item -ItemType Directory -Path $journaux | Out-Null
try {
    $nouveau = { param($nom) $d = Join-Path $banc $nom; New-Item -ItemType Directory -Path $d | Out-Null; $d }
    $remise = { $script:ecritures = @(); $script:panne = 0; $script:sourde = $false; Get-ChildItem $journaux | Remove-Item -Force }

    # Poste : C:\Apps créé à la racine, modifiable par les utilisateurs authentifiés.
    $apps = & $nouveau 'Apps'
    Poser-Dossier $apps $ADMINS $reglesPoste
    $plusBasAvant = PlusBas $apps $AUTHENTIFIES
    $r = Restreindre-DossierParent -Chemin $apps -Sauvegardes $journaux
    Verifier 'poste : la restriction est faite, et dite pour les utilisateurs authentifiés' ($r.Etat -eq 'fait' -and ($r.Comptes -join ',') -eq $AUTHENTIFIES) "($($r.Etat) ; $($r.Comptes -join ','))"
    Verifier 'poste : deux écritures, la copie des droits hérités puis le changement' (($script:ecritures -join ',') -eq 'faite,faite')
    Verifier 'poste : sur le dossier, il ne leur reste que lecture et exécution' ((Ici $apps $AUTHENTIFIES) -eq $LECTURE -and -not (Test-DroitEcriture (Ici $apps $AUTHENTIFIES)))
    Verifier 'poste : leurs droits dans les sous-dossiers sont les mêmes qu''avant' ((PlusBas $apps $AUTHENTIFIES) -eq $plusBasAvant -and $plusBasAvant -eq "$GEN_MODIFIER/3")
    Verifier 'poste : administrateurs, système et utilisateurs gardent leurs droits' ((Ici $apps $ADMINS) -eq $TOUT -and (Ici $apps $SYSTEME) -eq $TOUT -and (Ici $apps $UTILISATEURS) -eq $LECTURE -and (PlusBas $apps $UTILISATEURS) -eq "$GEN_LECTURE/3")
    Verifier 'poste : le propriétaire n''a pas changé, le dossier ne suit plus les droits du dessus' ($script:dossiers[$apps].Proprietaire -eq $ADMINS -and $script:dossiers[$apps].Protege)
    $notes = @(Get-ChildItem $journaux -Filter 'droits-Apps-avant-*.txt')
    $note = if ($notes.Count) { Get-Content $notes[0].FullName -Raw } else { '' }
    Verifier 'poste : les droits d''avant sont notés, avec de quoi les remettre' ($notes.Count -eq 1 -and $r.Sauvegarde -eq $notes[0].FullName -and $note.Contains("O:$ADMINS") -and $note.Contains('/reset') -and $note.Contains("SetSecurityDescriptorSddlForm('O:"))
    & $remise
    $r = Restreindre-DossierParent -Chemin $apps -Sauvegardes $journaux
    Verifier 'second passage : plus rien à faire, aucune écriture, aucune note' ($r.Etat -eq 'deja' -and $script:ecritures.Count -eq 0 -and @(Get-ChildItem $journaux).Count -eq 0) "($($r.Etat))"

    # Serveur : les utilisateurs peuvent créer dans le dossier.
    $outils = & $nouveau 'Outils'
    Poser-Dossier $outils $ADMINS $reglesServeur
    & $remise
    $r = Restreindre-DossierParent -Chemin $outils -Sauvegardes $journaux
    Verifier 'serveur : la restriction est faite pour les utilisateurs' ($r.Etat -eq 'fait' -and ($r.Comptes -join ',') -eq $UTILISATEURS) "($($r.Etat))"
    Verifier 'serveur : ils lisent le dossier mais n''y créent plus rien' ((Ici $outils $UTILISATEURS) -eq $LECTURE)
    Verifier 'serveur : dans les sous-dossiers, ils lisent et créent comme avant' ((PlusBas $outils $UTILISATEURS) -eq "$LECTURE/3 2/1 4/1")
    Verifier 'serveur : le créateur d''un fichier en reste maître' ((PlusBas $outils $CREATEUR) -eq "$GEN_TOUT/3")

    # Dossier créé par un compte ordinaire.
    $perso = & $nouveau 'Perso'
    Poser-Dossier $perso $ALICE $reglesAlice $true
    & $remise
    $r = Restreindre-DossierParent -Chemin $perso -Sauvegardes $journaux
    Verifier 'dossier d''un compte ordinaire : fait en une écriture, les droits étant déjà propres au dossier' ($r.Etat -eq 'fait' -and $script:ecritures.Count -eq 1 -and ($r.Comptes -join ',') -eq $ALICE) "($($r.Etat) ; $($script:ecritures.Count))"
    Verifier 'dossier d''un compte ordinaire : il appartient maintenant aux administrateurs' ($script:dossiers[$perso].Proprietaire -eq $ADMINS -and (Ici $perso $ALICE) -eq $LECTURE -and (PlusBas $perso $ALICE) -eq "$TOUT/3")

    # Propriétaire ordinaire sans autre droit : une seule écriture, l'héritage n'est pas touché.
    $seul = & $nouveau 'Seul'
    Poser-Dossier $seul $ALICE @((Regle $ADMINS $TOUT 3), (Regle $UTILISATEURS $LECTURE 3))
    & $remise
    $r = Restreindre-DossierParent -Chemin $seul -Sauvegardes $journaux
    Verifier 'propriétaire ordinaire seul : la possession est reprise, rien d''autre ne change' ($r.Etat -eq 'fait' -and $script:ecritures.Count -eq 1 -and $script:dossiers[$seul].Proprietaire -eq $ADMINS -and -not $script:dossiers[$seul].Protege)

    # -LaisserDossierParent : on constate, on ne touche à rien.
    $laisse = & $nouveau 'Laisse'
    Poser-Dossier $laisse $ADMINS $reglesPoste
    & $remise
    $r = Restreindre-DossierParent -Chemin $laisse -Sauvegardes $journaux -Constater
    Verifier 'sur demande : constat seul, aucune écriture, aucune note' ($r.Etat -eq 'ouvert' -and ($r.Comptes -join ',') -eq $AUTHENTIFIES -and $script:ecritures.Count -eq 0 -and @(Get-ChildItem $journaux).Count -eq 0 -and (Ici $laisse $AUTHENTIFIES) -eq $MODIFIER)

    # Pannes : jamais de droits à moitié changés.
    & $remise; $script:panne = 1
    $r = Restreindre-DossierParent -Chemin $laisse -Sauvegardes $journaux
    Verifier 'première écriture refusée : échec dit, rien n''a changé' ($r.Etat -eq 'echec' -and (Ici $laisse $AUTHENTIFIES) -eq $MODIFIER -and -not $script:dossiers[$laisse].Protege) "($($r.Etat))"
    & $remise; $script:panne = 2
    $r = Restreindre-DossierParent -Chemin $laisse -Sauvegardes $journaux
    Verifier 'seconde écriture refusée : échec dit avec sa raison, chacun garde exactement ses droits' ($r.Etat -eq 'echec' -and $r.Detail -eq 'Accès refusé.' -and (Ici $laisse $AUTHENTIFIES) -eq $MODIFIER -and (PlusBas $laisse $AUTHENTIFIES) -eq "$GEN_MODIFIER/3" -and (Ici $laisse $UTILISATEURS) -eq $LECTURE) "($($r.Etat))"
    Verifier 'et la note des droits d''avant est là' ($r.Sauvegarde -and (Test-Path -LiteralPath $r.Sauvegarde))
    & $remise; $script:sourde = $true
    Poser-Dossier $laisse $ADMINS $reglesPoste
    $r = Restreindre-DossierParent -Chemin $laisse -Sauvegardes $journaux
    Verifier 'écriture sans effet : la relecture le voit, échec dit' ($r.Etat -eq 'echec' -and $r.Detail -like '*relecture*') "($($r.Etat))"
    & $remise
    $r = Restreindre-DossierParent -Chemin $laisse -Sauvegardes (Join-Path $banc 'absent')
    Verifier 'note des droits d''avant impossible à écrire : rien n''est changé, et c''est dit' ($r.Etat -eq 'echec' -and $r.Detail -like '*rien n''a été changé*' -and $script:ecritures.Count -eq 0 -and (Ici $laisse $AUTHENTIFIES) -eq $MODIFIER) "($($r.Etat))"

    # Ce qui n'est jamais touché.
    & $remise
    $illisible = & $nouveau 'Illisible'
    Verifier 'droits illisibles : dit, rien n''est tenté' ((Restreindre-DossierParent -Chemin $illisible -Sauvegardes $journaux).Etat -eq 'illisible' -and $script:ecritures.Count -eq 0)
    Verifier 'dossier absent, racine du disque, dossier du système : ignorés' (
        (Restreindre-DossierParent -Chemin (Join-Path $banc 'nulle-part') -Sauvegardes $journaux).Etat -eq 'ignore' -and
        (Restreindre-DossierParent -Chemin $racine -Sauvegardes $journaux).Etat -eq 'ignore' -and
        (Restreindre-DossierParent -Chemin $env:ProgramFiles -Sauvegardes $journaux).Etat -eq 'ignore' -and $script:ecritures.Count -eq 0)
    $lien = Join-Path $banc 'Lien'
    $lienPose = $false
    try { New-Item -ItemType SymbolicLink -Path $lien -Target $apps -ErrorAction Stop | Out-Null; $lienPose = $true } catch { }
    if ($lienPose) {
        Poser-Dossier $lien $ADMINS $reglesPoste
        $r = Restreindre-DossierParent -Chemin $lien -Sauvegardes $journaux
        Verifier 'un lien à la place du dossier : dit, rien n''est changé' ($r.Etat -eq 'lien' -and $script:ecritures.Count -eq 0 -and (Ici $lien $AUTHENTIFIES) -eq $MODIFIER)
    } else { Write-Output 'saute   liens symboliques impossibles à créer sur ce poste' }
} finally { Remove-Item $banc -Recurse -Force -ErrorAction SilentlyContinue }

$pose = $arbres['Installer-NetSchema.ps1'].Extent.Text
$ordre = @('Reserver-Dossier -Chemin $InstallDir -LectureUtilisateurs', 'Restreindre-DossierParent -Chemin $parent', "Copy-Item (Join-Path `$webSource '*')") | ForEach-Object { $pose.LastIndexOf($_) }
Verifier 'l''installateur réserve son dossier, puis celui qui le contient, avant toute copie' (($ordre -notcontains -1) -and $ordre[0] -lt $ordre[1] -and $ordre[1] -lt $ordre[2]) "($($ordre -join ', '))"
Verifier 'seul le dossier juste au-dessus est modifié' ($pose -match '\$parent = Split-Path -Parent \$InstallDir' -and ([regex]::Matches($pose, 'Restreindre-DossierParent -Chemin')).Count -eq 1)
Verifier '-LaisserDossierParent ramène la restriction à un constat' ($pose -match 'Restreindre-DossierParent -Chemin \$parent [^\r\n]*-Constater:\$LaisserDossierParent')
Verifier 'l''écriture des droits ne passe pas par Set-Acl, qui réécrit aussi le propriétaire' (-not ($pose -match '(?m)^\s*Set-Acl '))

Write-Output ''
Write-Output ("{0} échec(s)" -f $script:echecs)
exit $script:echecs
