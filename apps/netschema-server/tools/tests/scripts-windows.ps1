# Essais des scripts d'installation Windows — ce qui peut se vérifier sans Windows.
#
# Deux choses :
#   1. chaque script s'analyse sans erreur, lu comme le fait Windows PowerShell 5.1 (UTF-8 s'il
#      porte une marque d'ordre d'octets, page de code Windows-1252 sinon) ;
#   2. la logique pure — masquage des secrets, droits d'écriture, choix des variables, suite des
#      appels à icacls — rend ce qu'on attend. Les fonctions sont extraites des scripts par
#      l'analyseur et exécutées seules, avec des doublures pour les commandes de Windows.
#
# Ce qui n'est PAS vérifié ici : l'effet réel d'icacls, des tâches planifiées, du magasin de
# certificats et de NSSM. Cela demande un vrai Windows.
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

Write-Output ''
Write-Output ("{0} échec(s)" -f $script:echecs)
exit $script:echecs
