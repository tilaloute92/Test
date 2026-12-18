# Installer NetSchema sur un serveur Windows

Objectif : un service Windows qui démarre tout seul, sert l'application en HTTPS aux postes du
réseau interne, et range comptes et schémas dans **un seul dossier** que l'on sauvegarde.

Compté large, l'installation prend une demi-heure. Ce document la déroule étape par étape :
chaque commande est à taper dans une console **PowerShell ouverte en tant qu'administrateur**,
sur le serveur.

**Sommaire**

0. [Ce qu'il faut décider avant de commencer](#0-ce-quil-faut-décider-avant-de-commencer)
1. [Prérequis et vérifications](#1-prérequis-et-vérifications)
2. [Récupérer les sources](#2-récupérer-les-sources)
3. [Installation automatique](#3-installation-automatique-voie-normale)
4. [Installation manuelle, pas à pas](#4-installation-manuelle-pas-à-pas)
5. [Le fichier de configuration](#5-le-fichier-de-configuration-netschemaenv)
6. [Activer le HTTPS](#6-activer-le-https)
7. [Créer le premier compte](#7-créer-le-premier-compte)
8. [Vérifier l'installation](#8-vérifier-linstallation)
9. [Exploitation](#9-exploitation)
10. [Problèmes courants](#10-problèmes-courants)
11. [Ce qui reste à votre charge](#11-ce-qui-reste-à-votre-charge)
12. [Annexe — installation derrière IIS, pas à pas](#12-annexe--installation-derrière-iis-pas-à-pas)

---

## 0. Ce qu'il faut décider avant de commencer

Trois décisions, à prendre une fois pour toutes. Notez les réponses : elles reviennent à
chaque étape.

### a. Qui porte le certificat HTTPS ?

| | **Scénario A — le service** | **Scénario B — IIS en façade** |
| --- | --- | --- |
| Quand le choisir | Serveur dédié, pas d'IIS, on veut le moins de pièces possible | Le serveur héberge déjà des sites, ou le certificat doit rester dans le magasin Windows |
| Le service écoute sur | `0.0.0.0:8443`, en HTTPS | `127.0.0.1:8080`, en clair (jamais exposé) |
| Certificat | Un PFX (ou deux fichiers PEM) lu par le service | Binding IIS habituel |
| Pare-feu | Port 8443 ouvert | Rien à ouvrir pour le service (443 par IIS) |

Le scénario A est le plus simple ; on peut passer de A à B plus tard sans rien réinstaller,
en changeant trois lignes de configuration.

### b. Les emplacements

Valeurs par défaut, reprises dans tout ce document :

| Rôle | Chemin par défaut |
| --- | --- |
| Sources (dépôt) | `C:\Sources\Test` |
| Application installée | `C:\Apps\NetSchema` |
| Interface web | `C:\Apps\NetSchema\web` |
| **Données (à sauvegarder)** | `C:\ProgramData\NetSchema\data` |
| Certificats PEM (scénario A) | `C:\ProgramData\NetSchema\tls` |

Les données sont **séparées de l'application** exprès : une mise à jour remplace
`C:\Apps\NetSchema` sans jamais toucher aux schémas ni aux comptes.

### c. Le nom et le port

Les postes clients ouvriront `https://<nom-dns-du-serveur>:8443`. Le nom doit correspondre au
certificat, sans quoi le navigateur affichera un avertissement. Prévoyez l'enregistrement DNS
avant d'installer.

---

## 1. Prérequis et vérifications

| | |
| --- | --- |
| Système | Windows Server 2016 ou plus récent (fonctionne aussi sur Windows 10/11 Pro) |
| Node.js | **20.11 LTS ou plus récent**, installé pour toute la machine — <https://nodejs.org> |
| Droits | Une console PowerShell « exécuter en tant qu'administrateur » |
| Réseau | Un port libre (8443 par défaut) joignable depuis les postes clients |
| Certificat | Un certificat serveur pour le nom DNS retenu — **pas nécessaire pour démarrer** : on met d'abord en service en HTTP, le certificat s'ajoute ensuite |
| Facultatif | [`nssm.exe`](https://nssm.cc) — recommandé, voir l'étape 3 |

Vérifications, dans l'ordre :

```powershell
# 1. Node.js présent et assez récent (v20.11.0 ou plus)
node --version
npm --version

# 2. Console bien élevée en administrateur (doit répondre True)
([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)

# 3. Port libre (aucune ligne = libre)
netstat -ano | findstr :8443

# 4. Politique d'exécution des scripts : autoriser les scripts signés localement
Get-ExecutionPolicy -List
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass   # le temps de l'installation
```

> **Serveur sans accès Internet ?** La compilation télécharge les dépendances npm. Voir
> l'encadré « Serveur isolé » à la fin de l'étape 3.

---

## 2. Récupérer le paquet (ou les sources)

Deux façons d'apporter l'application sur le serveur. **La première est celle à préférer** :
elle ne demande ni Git, ni compilation, ni accès au registre npm.

### a. Le paquet prêt à installer (recommandé)

Un fichier `NetSchema-<version>-windows.zip` d'environ 1,5 Mo, qui contient l'interface
compilée, le serveur compilé, ses dépendances et les scripts d'installation. Copiez-le sur le
serveur, par exemple dans `C:\Temp`, puis **clic droit → Propriétés → Débloquer**, puis
**Extraire tout…**

Ce paquet se fabrique depuis le dépôt, sur n'importe quelle machine ayant Node.js :

```bash
cd apps/netschema-server
node tools/creer-paquet.mjs          # produit paquet/NetSchema-<version>-windows.zip
```

### b. Le dépôt complet

```powershell
mkdir C:\Sources -Force
cd C:\Sources
git clone <url-du-depot> Test
cd C:\Sources\Test
git checkout claude/network-infrastructure-schema-app-hxmk8h
```

Sans Git : téléchargez l'archive ZIP du dépôt, **clic droit → Propriétés → Débloquer** avant
de l'extraire (sinon Windows marque les scripts comme « venant d'Internet » et refuse de les
exécuter). L'installeur compilera alors lui-même, ce qui suppose un accès au registre npm.

---

## 3. Installation automatique (voie normale)

Depuis le dossier extrait : **clic droit sur `1-Installer.cmd` → Exécuter en tant
qu'administrateur**. Un double-clic simple marche aussi, le script demande l'élévation.

En ligne de commande, dans une console administrateur :

```powershell
cd C:\Temp\NetSchema-1.0.0-windows
.\Installer-NetSchema.ps1

# depuis le dépôt plutôt que le paquet :
.\Installer-NetSchema.ps1 -SourceRoot C:\Sources\Test
```

### Paramètres

| Paramètre | Défaut | À quoi il sert |
| --- | --- | --- |
| `-Port` | `8080` | Port d'écoute, aussi ouvert dans le pare-feu |
| `-Admin` | `admin` | Identifiant proposé pour le premier compte |
| `-InstallDir` | `C:\Apps\NetSchema` | Où l'application est installée |
| `-DataDir` | `C:\ProgramData\NetSchema\data` | Comptes, schémas, journal |
| `-ServiceName` | `NetSchema` | Nom du service Windows |
| `-SourceRoot` | — | Dépôt à compiler, quand on n'utilise pas le paquet |
| `-NssmPath` | téléchargé si besoin | Gestionnaire de service |
| `-NodeVersion` | `22.20.0` | Version installée si Node.js est absent |
| `-SansNode` | — | N'installe pas Node.js : échoue s'il manque |
| `-Diagnostic` | — | N'installe rien, écrit un rapport d'état |
| `-Desinstaller` | — | Retire service, pare-feu et fichiers (données conservées) |
| `-LaisserDossierParent` | — | Ne touche pas aux droits du dossier qui contient l'installation (`C:\Apps`) — voir « Qui peut toucher aux fichiers » |
| `-SansPause` | — | Ne demande pas d'appuyer sur Entrée à la fin (installation scriptée) |

### Ce que le script fait, dans l'ordre

1. **Node.js** — vérifie la version (20.11 minimum) et, s'il manque, l'installe : par winget
   s'il est disponible, sinon en téléchargeant le paquet MSI officiel.
2. **Fichiers** — utilise le paquet s'il est à côté du script, sinon compile depuis le dépôt.
3. **Installation** — arrête le service en place, réserve `C:\Apps\NetSchema` aux
   administrateurs, retire aux comptes ordinaires le droit de modifier `C:\Apps` lui-même, copie
   les fichiers, crée le dossier de données.
4. **Configuration** — écrit `netschema.env`. *Un fichier déjà présent n'est jamais écrasé.*
5. **Service** — déclare le service Windows en démarrage automatique (NSSM, téléchargé au
   besoin ; à défaut une tâche planifiée), et lui passe la configuration.
6. **Droits et pare-feu** — réserve le dossier de données au compte du service et aux
   administrateurs (dont les noms sont retrouvés par identifiant de sécurité, pour valoir sur
   un Windows de n'importe quelle langue), ouvre le port (profils Domaine et Privé uniquement,
   jamais Public).
7. **Démarrage** — démarre, puis **attend que `/api/health` réponde** ; en cas d'échec,
   affiche les dernières lignes du journal du service et les causes les plus fréquentes.
8. **Premier compte** — demande identifiant et mot de passe (saisie masquée, transmise par
   l'entrée standard et non en argument de commande), et crée l'administrateur.

Tout est consigné dans `C:\ProgramData\NetSchema\logs\installation-….log`.

Le script est **rejouable sans risque** : une seconde exécution répare ou met à jour
l'installation sans toucher aux schémas, aux comptes ni à la configuration.

### NSSM ou tâche planifiée

- **Avec [`nssm.exe`](https://nssm.cc)** — vrai service Windows, **redémarrage automatique en
  cas de plantage**, journaux dans `service.log` avec rotation à 10 Mo, service tournant sous
  le compte système local — celui que Windows donne par défaut aux services. L'installeur
  télécharge NSSM tout seul ; on peut aussi le poser à côté du script ou le désigner par
  `-NssmPath`.

  > Le téléchargement de NSSM se fait en HTTPS mais **sans contrôle d'empreinte** : son
  > éditeur ne signe pas le programme. Sur un serveur sensible, téléchargez `nssm.exe`
  > vous-même, vérifiez-le, et posez-le à côté de `1-Installer.cmd` : c'est alors celui-là qui
  > est utilisé. Le programme d'installation de Node.js, lui, est vérifié — il doit porter la
  > signature de son éditeur, sinon rien n'est installé.

  > Un compte de service dédié serait plus fin, mais il se paie cher sur une installation
  > qu'on veut sans surprise : NSSM refuse un compte virtuel (`ObjectName` exige un mot de
  > passe), et un compte créé à la main doit recevoir le droit « ouvrir une session en tant
  > que service », faute de quoi le service ne démarre pas. Ce qui protège réellement les
  > schémas et les comptes, c'est la restriction d'accès posée sur le dossier de données.
  > Conséquence à connaître : une faille dans le service donnerait les droits du système.
  > D'où le verrouillage ci-dessous, et l'intérêt de garder le serveur à jour.

- **Sans NSSM** (serveur sans Internet) — repli sur une tâche planifiée au démarrage, exécutée
  en `SYSTEM`. Utilisable, mais elle ne relance pas le serveur s'il s'arrête seul.

### Qui peut toucher aux fichiers

Le service s'exécute avec les droits du système : tout ce qu'il exécute doit être hors de
portée des comptes ordinaires. L'installeur s'en charge, à chaque exécution :

| Dossier | Système et administrateurs | Autres comptes |
| --- | --- | --- |
| `C:\Apps\NetSchema` (programme, scripts, collecteur) | tout | lecture seule |
| `C:\Apps\NetSchema\netschema.env` (peut contenir le mot de passe du certificat) | tout | rien |
| `C:\ProgramData\NetSchema` (données, journaux, rapports de diagnostic) | tout | rien |

Un dossier créé à la racine d'un disque est, par défaut sous Windows, modifiable par tout
compte ouvert sur la machine : avant ce verrouillage, déposer un fichier dans
`C:\Apps\NetSchema` suffisait à le faire exécuter par le service. **Si des comptes non
administrateurs ont accès à ce serveur, relancez `1-Installer.cmd` avec cette version** : il
reprend la propriété du dossier, remet ses droits à plat et remplace entièrement le programme.

Pour vérifier : `icacls C:\Apps\NetSchema` ne doit lister que `SYSTEM`, les administrateurs
(`F`) et les utilisateurs (`RX`).

L'installeur ne suit pas les liens : il s'arrête si `C:\Apps\NetSchema` est lui-même un lien
(jonction, lien symbolique) vers un autre dossier, et il retire ceux qu'il trouve dans ce qu'il
s'apprête à vider, sans toucher à ce qu'ils désignent. Déposer vos logos ou vos images de types
dans `web\logos` et `web\symboles` demande donc une session administrateur.

#### Le dossier du dessus : `C:\Apps`

Réserver `C:\Apps\NetSchema` ne suffit pas si le dossier qui le contient reste modifiable. Avec
les réglages d'origine d'un Windows de poste, un dossier créé à la racine du disque peut être
renommé par tout compte ouvert sur la machine. Service arrêté — pendant une mise à jour, ou au
redémarrage du serveur —, il suffit alors de renommer `C:\Apps` et d'en recréer un autre, avec
son propre `NetSchema` dedans, pour que le service exécute au démarrage suivant ce qu'on lui a
préparé, avec les droits du système. Avec les réglages d'origine d'un Windows Server, les
comptes ordinaires ne peuvent pas le renommer, mais ils peuvent y créer des dossiers et des
fichiers.

L'installeur retire donc aux comptes ordinaires le droit de modifier **`C:\Apps` lui-même** :
y créer, le renommer, le supprimer. Et seulement cela :

- les **sous-dossiers** de `C:\Apps` et leurs fichiers gardent exactement leurs droits, et ce
  dont ils héritaient — une autre application rangée là continue de fonctionner, tant qu'elle
  n'écrit pas directement dans `C:\Apps` sous un compte ordinaire ;
- les comptes ordinaires **lisent** toujours `C:\Apps` ;
- sont tenus pour ordinaires tous les comptes sauf le système, les administrateurs (de la
  machine, du domaine, de l'entreprise), le compte « Administrateur » et l'installeur de
  Windows. Si le dossier appartient à un compte ordinaire, il passe aux administrateurs ;
- seul le dossier juste au-dessus de l'installation est modifié. Plus haut (`D:\Outils` pour
  une installation dans `D:\Outils\Reseau\NetSchema`), l'installeur **signale** un dossier
  qu'un compte ordinaire peut renommer, sans y toucher. La racine d'un disque et les dossiers
  du système ne sont jamais modifiés.

Le changement tient en une écriture, qui passe entière ou pas du tout ; elle est précédée
d'une autre, sans effet pour personne, qui recopie à l'identique sur `C:\Apps` les droits qu'il
tenait du dossier du dessus. Le résultat est relu avant d'être annoncé. Avant tout cela, les
droits d'origine sont notés dans
`C:\ProgramData\NetSchema\logs\droits-Apps-avant-….txt`, avec les commandes pour les remettre.
La plus simple rend à `C:\Apps` les droits d'un dossier que personne n'a réglé à la main :

```powershell
icacls C:\Apps /reset
```

La désinstallation (`-Desinstaller`) ne remet pas ces droits : `C:\Apps` reste protégé.

Pour que l'installeur n'y touche pas — vous gérez vous-même les droits de ce dossier, ou un
autre programme doit pouvoir y créer des fichiers sous un compte ordinaire —, lancez-le avec
`-LaisserDossierParent` : il se contente alors de signaler ce qu'il constate.

Pour vérifier : dans `icacls C:\Apps`, aucun compte ordinaire ne doit garder `(M)`, `(F)`,
`(AD)` ou `(WD)` sur une ligne **sans** `(IO)` — les lignes marquées `(IO)` ne valent que pour
les sous-dossiers. Avant l'installation, on y lit d'ordinaire `Utilisateurs authentifiés:(I)(M)`
sur un poste, `Utilisateurs:(I)(CI)(AD)` et `(I)(CI)(WD)` sur un serveur ; après, les mêmes
comptes n'ont plus que `(RX)` sur le dossier.

#### Le service ne charge rien hors de son dossier

Quand un module qu'il demande n'est pas dans `C:\Apps\NetSchema\node_modules`, Node.js ne
s'arrête pas là : il remonte chercher dans `C:\Apps\node_modules`, puis dans
`C:\node_modules`. Or une bibliothèque du serveur demande un module facultatif, absent en
temps normal — et tout compte peut d'ordinaire créer `C:\node_modules`. Y poser un fichier au
bon nom suffisait à le faire exécuter par le service.

Le service borne désormais cette recherche à son propre dossier, avant de charger quoi que ce
soit : un module absent reste absent, quels que soient les droits des dossiers du dessus. À
partir de Node.js 22.15, il refuse en plus tout fichier trouvé hors de son dossier, de quelque
façon qu'il ait été demandé ; l'installeur installe une version qui le permet, et le signale
si celle déjà en place est plus ancienne.

### En cas de problème

```powershell
.\Installer-NetSchema.ps1 -Diagnostic
```

Écrit `C:\ProgramData\NetSchema\logs\diagnostic-….txt` : version de Node, état du service,
ports en écoute, configuration, droits du dossier, journaux. Les valeurs secrètes de la
configuration (mot de passe du certificat, secret de session) y sont remplacées par
« (masqué) » — c'est le fichier à transmettre. Il cite le journal d'audit, donc des
identifiants et des adresses de postes : le dossier `logs` est réservé aux administrateurs.

---

## 4. Installation manuelle, pas à pas

À utiliser si la politique du serveur interdit les scripts, ou pour comprendre exactement ce
qui est posé sur la machine. Le résultat est identique à l'étape 3.

**1. Compiler**

```powershell
cd C:\Sources\Test\apps\netschema
npm ci
npm run build                      # produit dist\

cd C:\Sources\Test\apps\netschema-server
npm ci
npm run build                      # produit dist\
```

**2. Copier**

```powershell
mkdir C:\Apps\NetSchema\web -Force
mkdir C:\ProgramData\NetSchema\data -Force

Copy-Item C:\Sources\Test\apps\netschema\dist\* C:\Apps\NetSchema\web -Recurse -Force
foreach ($item in 'dist','node_modules','package.json','tools') {
    Copy-Item "C:\Sources\Test\apps\netschema-server\$item" C:\Apps\NetSchema -Recurse -Force
}
Copy-Item C:\Sources\Test\apps\netschema-server\deploy\windows\Start-NetSchema.ps1 C:\Apps\NetSchema
```

**3. Configurer**

```powershell
Copy-Item C:\Sources\Test\apps\netschema-server\deploy\windows\netschema.env.example `
          C:\Apps\NetSchema\netschema.env
notepad C:\Apps\NetSchema\netschema.env      # voir l'étape 5
```

**4. Essai en premier plan** (on garde la console ouverte, on vérifie, on arrête par Ctrl+C)

```powershell
cd C:\Apps\NetSchema
.\Start-NetSchema.ps1
```

Le serveur annonce son adresse, son dossier de données et son dossier d'interface. S'il
signale « écoute en clair » c'est normal tant que l'étape 6 n'est pas faite.

**5. Déclarer le service**

Avec NSSM :

```powershell
C:\Outils\nssm.exe install NetSchema "C:\Program Files\nodejs\node.exe" C:\Apps\NetSchema\dist\index.js
C:\Outils\nssm.exe set NetSchema AppDirectory C:\Apps\NetSchema
C:\Outils\nssm.exe set NetSchema DisplayName "NetSchema — schémas d'infrastructure"
C:\Outils\nssm.exe set NetSchema Start SERVICE_AUTO_START
C:\Outils\nssm.exe set NetSchema AppStdout C:\ProgramData\NetSchema\data\service.log
C:\Outils\nssm.exe set NetSchema AppStderr C:\ProgramData\NetSchema\data\service.log
C:\Outils\nssm.exe set NetSchema AppRotateFiles 1
C:\Outils\nssm.exe set NetSchema AppRotateBytes 10485760
# Le service lit lui-même le fichier de configuration : on ne lui donne que son chemin.
C:\Outils\nssm.exe set NetSchema AppEnvironmentExtra NETSCHEMA_ENV_FILE=C:\Apps\NetSchema\netschema.env
```

Puis réservez le dossier et la configuration (identifiants de sécurité, valables sur un
Windows français comme anglais) :

```powershell
icacls C:\Apps\NetSchema /setowner *S-1-5-32-544 /T /C /Q
icacls C:\Apps\NetSchema /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-32-545:(OI)(CI)RX"
icacls C:\Apps\NetSchema\netschema.env /inheritance:r /grant:r "*S-1-5-18:F" "*S-1-5-32-544:F"
```

Regardez aussi le dossier du dessus (`icacls C:\Apps`) : aucun compte ordinaire ne doit pouvoir
le modifier ni le renommer. L'installeur automatique s'en charge ; ce qu'il fait, et comment
le vérifier, est décrit plus haut dans « Le dossier du dessus ».

Sans NSSM, tâche planifiée au démarrage :

```powershell
$action = New-ScheduledTaskAction -Execute powershell.exe `
    -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Apps\NetSchema\Start-NetSchema.ps1"' `
    -WorkingDirectory C:\Apps\NetSchema
Register-ScheduledTask -TaskName NetSchema -Action $action `
    -Trigger (New-ScheduledTaskTrigger -AtStartup) -User SYSTEM -RunLevel Highest -Force
```

**6. Droits sur les données** (après la création du service : le compte virtuel n'existe pas avant)

Attention aux noms de comptes : ils sont **traduits**. Sur un Windows français, le groupe des
administrateurs s'appelle `BUILTIN\Administrateurs` et le compte système `AUTORITE NT\Système`
— un nom anglais écrit en dur fait échouer `icacls` avec « Le mappage entre les noms de compte
et les ID de sécurité n'a pas été effectué ». Le plus sûr est de les retrouver par leur
identifiant de sécurité, qui, lui, est le même partout :

```powershell
function Nom-Compte($sid) {
    (New-Object Security.Principal.SecurityIdentifier($sid)).Translate(
        [Security.Principal.NTAccount]).Value
}
$systeme = Nom-Compte 'S-1-5-18'          # compte du service
$admins  = Nom-Compte 'S-1-5-32-544'      # administrateurs locaux

icacls C:\ProgramData\NetSchema\data /inheritance:r `
    /grant:r "$($systeme):(OI)(CI)F" "$($admins):(OI)(CI)F"
```

**7. Pare-feu, puis démarrage**

```powershell
New-NetFirewallRule -DisplayName "NetSchema (8443/TCP)" -Direction Inbound -Action Allow `
    -Protocol TCP -LocalPort 8443 -Profile Domain,Private
Start-Service NetSchema          # ou : Start-ScheduledTask -TaskName NetSchema
```

---

## 5. Le fichier de configuration (`netschema.env`)

`C:\Apps\NetSchema\netschema.env`, une ligne `NOM=valeur` par réglage, sans guillemets. Il est
relu à chaque démarrage du service : **toute modification demande un redémarrage**.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `NETSCHEMA_HOST` | `0.0.0.0` | Cartes réseau d'écoute. `127.0.0.1` derrière IIS |
| `NETSCHEMA_PORT` | `8443` en HTTPS, `8080` sinon | Port d'écoute |
| `NETSCHEMA_TLS_PFX` | — | Certificat PFX/PKCS#12 du magasin Windows. **Renseigné = HTTPS activé** |
| `NETSCHEMA_TLS_PASSPHRASE` | — | Mot de passe du PFX |
| `NETSCHEMA_TLS_CERT` / `NETSCHEMA_TLS_KEY` | — | Variante PEM : certificat et clé. **Les deux renseignés = HTTPS activé** |
| `NETSCHEMA_DATA_DIR` | `data` | Comptes, schémas, journal. **À sauvegarder** |
| `NETSCHEMA_WEB_DIR` | `../netschema/dist` | Interface web compilée |
| `NETSCHEMA_SESSION_SECRET` | tiré au hasard, conservé | Signature des sessions, 32 caractères minimum |
| `NETSCHEMA_SESSION_MINUTES` | `720` (12 h) | Durée d'une session |
| `NETSCHEMA_TRUST_PROXY` | `false` | Derrière IIS : lire l'adresse du client dans `X-Forwarded-For` |
| `NETSCHEMA_SECURE_COOKIES` | comme le HTTPS | Forcer les cookies `Secure` quand IIS termine le TLS |
| `NETSCHEMA_LOGIN_ATTEMPTS` | `10` | Tentatives par quart d'heure et par adresse |
| `NETSCHEMA_LOCK_AFTER_FAILURES` | `10` | Échecs consécutifs avant blocage d'un compte |
| `NETSCHEMA_LOCK_MINUTES` | `15` | Durée du blocage |
| `NETSCHEMA_MAX_BODY_BYTES` | `8388608` (8 Mo) | Taille maximale d'un schéma envoyé |
| `NETSCHEMA_MAX_DIAGRAMS` | `500` | Nombre de schémas que le serveur accepte de porter |
| `NETSCHEMA_SNMP_PORT` | `161` | Port UDP sur lequel les équipements répondent en SNMP |
| `NETSCHEMA_SNMP_MAX_EQUIPEMENTS` | `200` | Nombre d'équipements qu'un relevé peut interroger (2000 au plus) |

Le secret de session n'a pas à être inventé : s'il est absent, le service en tire un au hasard
au premier démarrage et le conserve dans `session-secret.key` (lisible par lui seul).
Redémarrer le service ne déconnecte donc personne.

> Le service relit `netschema.env` à chaque démarrage (la variable `NETSCHEMA_ENV_FILE` lui
> en donne le chemin) : après une modification, `Restart-Service NetSchema` suffit. Seules les
> lignes `NETSCHEMA_…` sont prises en compte ; une variable déjà posée dans l'environnement du
> service garde sa valeur. Les versions précédentes recopiaient tout le fichier dans la
> définition du service, donc dans le registre, lisible par tout compte de la machine — mot
> de passe du certificat compris. Rejouer `1-Installer.cmd` avec cette version l'en retire.

---

## 6. Activer le HTTPS

### Scénario A — le service porte le certificat

> **Le HTTPS décide aussi du micro.** Les navigateurs refusent l'accès au microphone sur une
> page servie en clair. Sans HTTPS, la commande vocale ne fonctionne que sur le serveur
> lui-même — `http://localhost` fait exception —, ce qui donne un symptôme déroutant : « ça
> marche sur le serveur et sur aucun poste ». Voir le § 10.

**Le plus simple : `2-Activer-HTTPS.cmd`**, clic droit → *Exécuter en tant qu'administrateur*.
Il propose trois certificats : en fabriquer un pour cette machine, un fichier `.pfx` que vous
possédez, ou un certificat déjà présent dans le magasin de l'ordinateur. Puis il installe,
bascule la configuration, redémarre et vérifie.

En ligne de commande, dans une console administrateur :

```powershell
cd C:\Temp\NetSchema-1.0.0-windows

# certificat fabriqué sur place : le plus rapide, et il suffit pour débloquer le micro
.\Configurer-HTTPS.ps1 -AutoSigne

# en précisant les noms que les postes taperont dans la barre d'adresse
.\Configurer-HTTPS.ps1 -AutoSigne -Noms winas, winas.societe.lan

# depuis un fichier .pfx
.\Configurer-HTTPS.ps1 -Pfx C:\Certificats\winas.pfx

# ou depuis un certificat déjà installé dans le magasin de l'ordinateur :
# le script liste ceux qui conviennent et laisse choisir par numéro
.\Configurer-HTTPS.ps1 -Magasin

# le même, sur un autre port que 8443
.\Configurer-HTTPS.ps1 -Magasin -Port 8084

# ou en donnant directement l'empreinte
.\Configurer-HTTPS.ps1 -Empreinte 9F2C4A… -Port 8084
```

Le port se choisit avec `-Port` (8443 par défaut) ; `2-Activer-HTTPS.cmd` le demande. Le
script refuse de continuer, sans rien modifier, si ce port est déjà pris par un autre
programme. Il retire l'ancienne règle de pare-feu de NetSchema et ouvre le nouveau port.

> **Certificat du magasin et clé « non exportable ».** Le service lit un fichier : le script
> doit donc sortir le certificat du magasin avec sa clé. Si la clé a été marquée non
> exportable à l'installation, Windows refuse, le script le dit et ne touche à rien. Deux
> issues : relancer avec `-Pfx` et le fichier `.pfx` d'origine, ou laisser IIS porter le
> certificat (scénario B).

Le script :

1. vérifie le certificat (clé privée présente, mot de passe correct) et affiche sa date
   d'expiration ;
2. le copie dans `C:\ProgramData\NetSchema\data\tls\netschema.pfx`, dont il réserve la lecture
   au compte de service et aux administrateurs ;
3. renseigne `NETSCHEMA_TLS_PFX`, `NETSCHEMA_TLS_PASSPHRASE`, le port (8443 par défaut) et
   `NETSCHEMA_SECURE_COOKIES=true` ; protège aussi `netschema.env`, qui contient désormais le
   mot de passe du certificat ;
4. ouvre le nouveau port dans le pare-feu, redémarre le service et **attend que l'application
   réponde en HTTPS** avant d'afficher la nouvelle adresse.

Le service lit donc **directement le PFX** du magasin Windows : pas de conversion, pas
d'OpenSSL à installer. Les cookies de session passent en `Secure` et l'en-tête HSTS apparaît.

<details>
<summary>À la main, ou avec un certificat au format PEM</summary>

Le service accepte aussi deux fichiers PEM — utile quand le certificat vient d'une autorité
Linux ou d'un Let's Encrypt :

```
NETSCHEMA_TLS_CERT=C:\ProgramData\NetSchema\data\tls\netschema.crt
NETSCHEMA_TLS_KEY=C:\ProgramData\NetSchema\data\tls\netschema.key
NETSCHEMA_SECURE_COOKIES=true
NETSCHEMA_PORT=8443
```

Si la chaîne de certification est fournie à part, concaténez le certificat serveur **puis**
les intermédiaires dans le `.crt`, dans cet ordre. Puis redémarrez :

```powershell
Restart-Service NetSchema
```

</details>

### Scénario B — IIS en façade

En résumé : IIS termine le TLS sur 443 et relaie vers le service, qui n'écoute plus que sur
`127.0.0.1:8080`. Il faut les modules **URL Rewrite** et **Application Request Routing**, un
site IIS portant le certificat, le `web.config` fourni, et ces quatre lignes dans
`netschema.env` :

```
NETSCHEMA_HOST=127.0.0.1
NETSCHEMA_PORT=8080
NETSCHEMA_TRUST_PROXY=true
NETSCHEMA_SECURE_COOKIES=true
# NETSCHEMA_TLS_CERT / NETSCHEMA_TLS_KEY restent commentés : IIS porte le certificat
```

La procédure complète, commande par commande, est en
[annexe](#12-annexe--installation-derrière-iis-pas-à-pas). Elle se fait en deux temps : mise
en service **en HTTP** d'abord (avec `NETSCHEMA_SECURE_COOKIES=false`, le temps de vérifier la
chaîne), certificat ensuite.

---

## 7. Créer le premier compte

Tant qu'aucun compte n'existe, la page de connexion affiche la commande à taper sur le serveur
— plutôt qu'un compte par défaut que personne ne pense à changer.

```powershell
cd C:\Apps\NetSchema
$env:NETSCHEMA_DATA_DIR = 'C:\ProgramData\NetSchema\data'
node tools\netschema-user.mjs add rnelson --role admin
```

Le mot de passe est demandé en **saisie masquée** : au moins 12 caractères, mêlant trois
catégories parmi minuscules, majuscules, chiffres et symboles. Il n'apparaît ni à l'écran ni
dans l'historique du terminal.

Les rôles :

| Rôle | Peut |
| --- | --- |
| `lecteur` | Ouvrir, consulter, rechercher, exporter. Le schéma s'ouvre verrouillé |
| `editeur` | Tout cela, plus modifier et créer des schémas |
| `admin` | Tout cela, plus gérer les comptes et supprimer des schémas |

Gestion courante des comptes :

```powershell
node tools\netschema-user.mjs list
node tools\netschema-user.mjs add mdupont --role editeur
node tools\netschema-user.mjs passwd mdupont       # réinitialisation : débloque le compte, ferme ses séances
node tools\netschema-user.mjs role mdupont admin
node tools\netschema-user.mjs disable mdupont      # départ : on désactive (séances fermées), on ne supprime pas
node tools\netschema-user.mjs enable mdupont
node tools\netschema-user.mjs remove mdupont       # refusé si c'est le dernier admin actif
```

---

## 8. Vérifier l'installation

**Sur le serveur :**

```powershell
Get-Service NetSchema                                  # Status : Running
Invoke-RestMethod https://serveur:8443/api/health      # ok = True
Get-Content C:\ProgramData\NetSchema\data\service.log -Tail 20
Get-Content C:\ProgramData\NetSchema\data\audit.log -Tail 20
```

Le service doit avoir créé, dans le dossier de données : `users.json`, `session-secret.key`,
le dossier `diagrams\` et `audit.log`. S'y ajoute `seances-fermees.json` à la première
déconnexion : le registre qui empêche de rejouer le cookie d'une séance fermée.

**Depuis un poste client**, la recette en six points :

1. `https://serveur:8443` s'ouvre sur la **page de connexion**, cadenas fermé dans le
   navigateur, sans avertissement de certificat.
2. Un mauvais mot de passe donne *« Identifiant ou mot de passe incorrect. »* — le même
   message qu'un identifiant inconnu, volontairement.
3. Le bon mot de passe ouvre l'application ; le bandeau du haut affiche le compte et son rôle.
4. **Schémas** → nommer, **Créer** : le schéma apparaît dans la liste.
5. Ajouter un équipement, attendre trois secondes : le bandeau indique *« Enregistré hh:mm »*.
   `Ctrl+S` force l'enregistrement.
6. **F5** : le schéma revient du serveur. **Quitter** ramène à la page de connexion.

Contrôle de bon cloisonnement : ouvrez `https://serveur:8443/api/diagrams` dans une fenêtre de
navigation privée — la réponse doit être **401**, pas la liste des schémas.

---

## 9. Exploitation

### Deux protections différentes, à ne pas confondre

**L'historique interne** garde les vingt dernières versions de chaque schéma, dans
`C:\ProgramData\NetSchema\data\historique`. Il protège de l'erreur humaine : un import mal
réglé, un placement automatique appliqué à la mauvaise page, une suppression regrettée. Il
est automatique, il n'y a rien à activer. La dernière version est aussi copiée juste avant
une suppression — c'est le moment où l'on en a le plus besoin.

**La sauvegarde** protège d'autre chose : le disque qui lâche, le rançongiciel, la machine
perdue. Elle doit donc sortir du serveur. L'historique ne la remplace pas, puisqu'il vit
dans le même dossier.

### Relevé SNMP : ce qu'il faut ouvrir et protéger

Le relevé par adresse IP part **du serveur** : c'est lui qui doit joindre les équipements en
**UDP 161**, et eux qui doivent l'accepter (liste d'accès SNMP des commutateurs, pare-feu
entre le serveur et le réseau d'administration). Aucun port n'est à ouvrir vers le serveur.
Les équipements doivent annoncer leurs voisins en LLDP ou CDP, faute de quoi le relevé
s'arrête au premier.

Les accès SNMP saisis par l'administrateur sont rangés dans
`C:\ProgramData\NetSchema\data\snmp.json`, **en clair** : le serveur en a besoin tels quels
pour interroger. Le dossier n'est lisible que par le compte du service et les
administrateurs ; gardez cette restriction, et traitez les sauvegardes de ce dossier comme
des secrets. Préférez un utilisateur SNMPv3 en lecture seule, dédié à NetSchema.

### Sauvegarde

Tout tient dans `C:\ProgramData\NetSchema\data` : comptes, schémas, historique, secret de
session, journal. Les écritures étant atomiques, la copie peut se faire service en marche.

Le script fourni crée une archive horodatée, garde les quatorze plus récentes, et relit
l'archive pour vérifier qu'elle contient bien `users.json` — une sauvegarde qu'on ne sait
pas relire ne sauvegarde rien.

```powershell
cd C:\Apps\NetSchema

# Une fois, pour vérifier que la destination est accessible :
.\Sauvegarder-NetSchema.ps1 -Destination \\nas\sauvegardes\netschema

# Puis tous les soirs :
.\Sauvegarder-NetSchema.ps1 -Destination \\nas\sauvegardes\netschema -Planifier
```

L'installeur copie ce script dans `C:\Apps\NetSchema`, dossier réservé aux administrateurs :
lancez-le **de là**. La tâche planifiée tourne sous le compte système, et le script refuse de
la créer si elle devait pointer vers un dossier que d'autres comptes peuvent modifier (un
dossier de téléchargement, par exemple) — sinon, remplacer le script suffirait à prendre la
main sur la machine.

Indiquez une destination **hors du serveur**. Une archive posée sur le même disque ne sert
à rien le jour où c'est le disque qui lâche.

**Une archive est aussi sensible que le serveur.** Elle contient les comptes (mots de passe
hachés), le secret qui signe les séances et, si le HTTPS est activé, la clé privée du
certificat : qui la lit peut se faire passer pour le serveur ou pour un utilisateur. Un dossier
local créé par le script est réservé aux administrateurs ; sur un partage réseau, c'est à vous
de restreindre la lecture.

Si vous préférez vos propres outils, un simple miroir fait aussi l'affaire :

```powershell
robocopy C:\ProgramData\NetSchema\data \\sauvegarde\netschema\$(Get-Date -f yyyy-MM-dd) /MIR /R:2 /W:5
```

Restauration — dans les deux cas, service arrêté :

```powershell
Stop-Service NetSchema
# Depuis une archive du script :
Expand-Archive \\nas\sauvegardes\netschema\netschema-20260915-214000.zip `
  -DestinationPath C:\ProgramData\NetSchema\data -Force
# Ou depuis un miroir robocopy :
robocopy \\sauvegarde\netschema\2026-09-15 C:\ProgramData\NetSchema\data /MIR
Start-Service NetSchema
```

Testez une restauration au moins une fois, sur un serveur de rechange. Une sauvegarde
jamais restaurée est une hypothèse, pas une protection.

### Journal d'audit

`audit.log` tourne tout seul au-delà de 5 Mo — environ 30 000 événements. Quatre
générations sont gardées (`audit.log.1` à `audit.log.4`), les plus anciennes disparaissent.
Rien à planifier.

### Collecte SNMP planifiée

Le paquet contient le collecteur dans `C:\Apps\NetSchema\collector`. Il tourne sur le poste
d'administration — c'est de là qu'on peut interroger les équipements — et produit, ou met à
jour, un schéma NetSchema.

```powershell
cd C:\Apps\NetSchema

# Une fois, pour vérifier les chemins et la joignabilité :
.\Collecter-NetSchema.ps1 -Captures C:\NetSchema\captures -Schema C:\NetSchema\site.json

# Puis toutes les nuits :
.\Collecter-NetSchema.ps1 -Captures C:\NetSchema\captures -Schema C:\NetSchema\site.json -Planifier
```

La règle qui gouverne la tâche : **un ajout s'applique tout seul, une disparition non.** Un
équipement absent du relevé est presque toujours une communauté SNMP expirée, une maintenance
ou un pare-feu qui bloque le 161 — pas un parc démonté. Dans ce cas le rapport est écrit dans
`collecte.log` et rien n'est appliqué, jusqu'à ce qu'un humain ait regardé.

Le schéma est copié avant chaque écriture (`site.json.AAAAMMJJ-HHMMSS.avant`), et la fusion
ne touche jamais aux positions, sites, zones, notes, VLAN, baies, annotations ni au
cartouche : la collecte ne décide que de ce que SNMP lui a dit.

Comme pour la sauvegarde, la tâche tourne sous le compte système : le script et le collecteur
doivent se trouver dans `C:\Apps\NetSchema` (l'installeur les y copie), et le script prévient
si le dossier des captures ou celui du schéma est modifiable par d'autres comptes que les
administrateurs — réservez-les.

**Communauté SNMP.** Pour une collecte en direct (`--subnet … --topologie`), ne la donnez pas
sur la ligne de commande, où elle reste lisible dans la liste des processus et l'historique :
écrivez-la dans un fichier réservé (`--snmp-community-file C:\NetSchema\communaute.txt`) ou
dans la variable `NETSCHEMA_SNMP_COMMUNITY`. Le collecteur ne l'envoie qu'aux adresses qui ont
répondu à votre balayage ou qui appartiennent aux réseaux balayés ; une adresse simplement
annoncée par un voisin LLDP ou une table ARP n'est pas interrogée, sauf si vous l'autorisez
avec `--snmp-perimetre <réseau>`. SNMP v2c transporte la communauté en clair sur le réseau :
gardez-la en lecture seule, et limitée par liste d'accès aux postes d'administration.

### Mise à jour

```powershell
# Avec le paquet : extraire la nouvelle version, puis
.\Installer-NetSchema.ps1

# Depuis le dépôt :
cd C:\Sources\Test
git pull
cd apps\netschema-server\deploy\windows
.\Installer-NetSchema.ps1 -SourceRoot C:\Sources\Test
```

Le script recompile et remplace l'installation ; `netschema.env` et le dossier de données sont
conservés. Une sauvegarde du dossier de données avant mise à jour reste la bonne habitude.

Sont conservés aussi les fichiers que vous avez déposés dans `C:\Apps\NetSchema\web\logos` et
`C:\Apps\NetSchema\web\symboles` : la table `index.json` que vous avez remplie et les images
(`.svg`, `.png`, `.jpg`, `.webp`, `.gif`) posées directement dans ces deux dossiers. Tout le
reste de `web` est remplacé par la nouvelle version — un fichier ajouté à la main ailleurs, ou
d'un autre type, ne survit pas. Désinstaller (`-Desinstaller`) supprime le dossier entier :
gardez une copie de vos images si vous comptez réinstaller.

Ce que la mise à jour de sécurité change pour les utilisateurs, une fois pour toutes :

- chacun se reconnecte une fois (les séances ouvertes avant la mise à jour ne portent pas
  l'identifiant qui permet de les fermer à la déconnexion) ;
- l'empreinte de chaque mot de passe est recalculée, plus coûteuse à attaquer, à la première
  connexion réussie — sans rien demander à l'utilisateur ;
- un compte désactivé ou inexistant reçoit désormais le même refus qu'un mot de passe faux :
  « Compte désactivé » n'est plus affiché qu'à qui présente le bon mot de passe.

Et pour l'administrateur du serveur :

- le dossier d'installation et celui des données sont réservés au système et aux
  administrateurs (voir « Qui peut toucher aux fichiers ») ;
- le service lit lui-même `netschema.env` : le mot de passe du certificat quitte le registre ;
- les scripts de sauvegarde et de collecte sont copiés dans `C:\Apps\NetSchema` : **recréez
  les tâches planifiées depuis ce dossier** si vous les aviez créées depuis le dossier du
  paquet (`.\Sauvegarder-NetSchema.ps1 … -Planifier`, `.\Collecter-NetSchema.ps1 … -Planifier`) ;
- les rapports de diagnostic vont dans `C:\ProgramData\NetSchema\logs` et masquent les secrets ;
- un certificat auto-signé créé à partir de cette version ne peut servir qu'à authentifier
  le serveur (il ne peut plus signer d'autres certificats). Pour en bénéficier sur un
  certificat déjà créé, relancez `2-Activer-HTTPS.cmd` et redistribuez
  `netschema-autorite.cer` aux postes.

### Logos des constructeurs

Les boîtes du schéma portent le monogramme de leur fabricant. Pour afficher vos logos
officiels à la place, déposez les fichiers dans `C:\Apps\NetSchema\web\logos` et déclarez-les
dans `index.json` (voir le `LISEZ-MOI.txt` du même dossier) :

```json
{ "Cisco": "cisco.svg", "Fortinet": "fortinet.svg" }
```

Aucun redémarrage : les postes prennent le changement au rechargement de la page. Ces fichiers
survivent aux mises à jour (voir « Mise à jour »).

### Images des types d'équipement

En apparence « Symboles » — celle d'ouverture — chaque type d'équipement est dessiné par une
silhouette de l'application. Pour la remplacer par vos images sur **tous les postes** (exports
de vos gabarits de dessin, pictogrammes maison, photos du matériel), remplissez
`C:\Apps\NetSchema\web\symboles`, de l'une des deux façons décrites dans son `LISEZ-MOI.txt` :

- **le plus simple** : sur un poste, choisissez les images dans l'application (onglet
  *Catalogue* → *Images des types*), cliquez « Exporter mes images (.json) », et déposez le
  fichier obtenu dans ce dossier sous le nom `index.json` ;
- ou déposez les fichiers image et déclarez-les dans `index.json` :

  ```json
  { "Pare-feu": "pare-feu.png", "Routeur": "routeur.svg" }
  ```

Aucun redémarrage là non plus, et ces fichiers survivent aux mises à jour. Un utilisateur qui
choisit sa propre image pour un type la voit à la place de celle de l'installation, sur son
poste seulement. Les gabarits des éditeurs de logiciels de dessin sont des œuvres protégées :
n'y déposez que des images que vous avez le droit d'utiliser.

### Journal d'audit

`audit.log` contient une ligne JSON par événement : `login`, `login-refuse`, `logout`,
`schema-cree`, `schema-modifie`, `schema-supprime`, `compte-modifie`.

```powershell
Get-Content C:\ProgramData\NetSchema\data\audit.log -Tail 50 | ConvertFrom-Json |
    Format-Table at, event, username, ip, title

# Les échecs de connexion des dernières 24 h
Get-Content C:\ProgramData\NetSchema\data\audit.log | ConvertFrom-Json |
    Where-Object { $_.event -eq 'login-refuse' -and [datetime]$_.at -gt (Get-Date).AddDays(-1) }
```

### Arrêt, démarrage, désinstallation

```powershell
Stop-Service NetSchema ; Start-Service NetSchema ; Restart-Service NetSchema

.\Installer-NetSchema.ps1 -Desinstaller
```

La désinstallation retire le service, la règle de pare-feu et le dossier d'installation.
**Le dossier de données n'est jamais supprimé par le script.**

---

## 10. La commande vocale sous Windows 11

L'application comprend 68 commandes dictées. Deux moteurs peuvent les entendre, et ils ne se
valent pas.

### Le micro du navigateur

Edge et Chrome savent transcrire la parole, et c'est ce que NetSchema utilise par défaut.
Deux conditions :

1. **La page doit être servie en HTTPS.** C'est la cause numéro un des micros muets. Le
   panneau vocal le diagnostique lui-même : il nomme l'hôte en cause et renvoie vers
   `2-Activer-HTTPS.cmd`.
2. **Le micro doit être autorisé** pour le site, à la première demande du navigateur.

**Ce qu'il faut savoir avant de dicter** : ces moteurs n'analysent pas la parole sur le poste.
Edge l'envoie aux serveurs de Microsoft, Chrome à ceux de Google. Pour un outil qui décrit des
topologies internes, cela mérite d'être pesé — on y dicte des noms d'équipements et
d'emplacements. Le panneau vocal l'affiche, pour qu'on le sache avant et non après.

### La dictée locale de Windows 11

Si l'audio ne doit pas quitter le poste, Windows 11 sait reconnaître la parole **sur
l'appareil** :

1. *Paramètres ▸ Accessibilité ▸ Accès vocal*, puis activer et laisser télécharger le modèle
   de langue.
2. Dans NetSchema, ouvrir le panneau vocal : le champ de commande prend le curseur tout seul.
3. Dicter la commande, puis dire « appuyer sur Entrée ».

Les mêmes 68 commandes sont comprises : l'interprétation ne dépend pas du moteur, seulement
du texte. Et cette voie n'exige ni HTTPS ni autorisation micro du navigateur, puisque c'est
Windows qui écoute, pas la page.

Vérifiez la disponibilité du français pour l'accès vocal sur votre version de Windows : la
couverture des langues a évolué d'une mise à jour à l'autre.

### Certificat auto-signé : la réserve

`-AutoSigne` fabrique un certificat couvrant le nom court de la machine, son nom de domaine
complet et ses adresses IPv4, et l'installe comme autorité de confiance **sur le serveur**.
Les autres postes, eux, afficheront un avertissement tant que le certificat public ne leur a
pas été distribué — le script l'exporte dans `…\data\tls\netschema-autorite.cer`, à déployer
par stratégie de groupe dans les autorités de certification racines de confiance.

Tant que cet avertissement subsiste, ne comptez pas sur le micro du navigateur : les
navigateurs restreignent les fonctions sensibles sur une page dont le certificat n'est pas
validé. Un certificat délivré par votre autorité interne reste la voie propre ; l'auto-signé
est là pour essayer, ou pour un poste unique.

## 11. Problèmes courants

| Symptôme | Cause habituelle | Correction |
| --- | --- | --- |
| `.\Installer-NetSchema.ps1 : impossible de charger le fichier` | Politique d'exécution, ou archive non débloquée | `Set-ExecutionPolicy -Scope Process Bypass`, et `Unblock-File` sur les scripts |
| `Node.js x.y est trop ancien` | Version en dessous de 20.11 | Installer la LTS, rouvrir la console (PATH) |
| Page blanche, erreur 503 « Application web introuvable » | `NETSCHEMA_WEB_DIR` ne pointe pas sur le `dist` copié | Corriger le chemin, redémarrer |
| Le service démarre puis s'arrête | Port pris, certificat illisible, dossier de données non accessible | `Get-Content …\data\service.log` ; `netstat -ano \| findstr :8443` |
| « Jeton de sécurité absent ou invalide » | Onglet resté ouvert après un redémarrage, ou cookies bloqués | Recharger la page (F5) |
| Connexion impossible, message d'installation | Aucun compte créé | Étape 7 |
| Compte bloqué | 10 échecs consécutifs | Attendre 15 minutes, ou `node tools\netschema-user.mjs passwd <compte>` |
| Avertissement « écoute en clair » au démarrage | HTTPS non configuré | Étape 6, scénario A ou B |
| Avertissement de certificat sur les postes | Nom du certificat ≠ nom utilisé, ou autorité interne non déployée | Utiliser le nom DNS du certificat ; diffuser l'autorité interne par GPO |
| Tout le monde vu avec la même adresse IP dans le journal | Derrière IIS sans `NETSCHEMA_TRUST_PROXY` | Passer la variable à `true` |
| « Le schéma a été modifié entre-temps » | Deux personnes sur le même schéma | Rouvrir le schéma pour repartir de la version du serveur |
| Les modifications ne s'enregistrent pas | Compte `lecteur`, ou schéma verrouillé | Vérifier le rôle ; déverrouiller le schéma |
| Un autre programme, ou un compte ordinaire, ne peut plus créer de fichier ou de dossier directement dans `C:\Apps` | L'installeur a retiré ce droit aux comptes ordinaires (voir « Le dossier du dessus ») | Créer le dossier depuis une session administrateur ; ou remettre les droits (`icacls C:\Apps /reset`, ou la note `droits-Apps-avant-….txt` du dossier des journaux) puis réinstaller avec `-LaisserDossierParent` |

---

## 12. Ce qui reste à votre charge

- **Certificat** : renouvellement et remplacement des fichiers PEM (ou du binding IIS). Notez
  la date d'expiration dès aujourd'hui.
- **Sauvegarde** : le dossier de données, vers une destination hors du serveur, testée au
  moins une fois par une vraie restauration. `Sauvegarder-NetSchema.ps1 -Planifier` s'en
  charge ; l'historique interne des schémas ne la remplace pas, il vit dans le même dossier.
- **Comptes** : ils sont locaux au serveur. Un raccordement à l'annuaire d'entreprise
  (LDAP/Entra ID) n'est pas fourni ; l'authentification est isolée dans `src/auth/` si vous
  souhaitez l'ajouter plus tard.
- **Mises à jour de Node.js** : suivre les versions LTS — 22.15 au moins, pour que le service
  refuse tout fichier trouvé hors de son dossier.
- **Supervision** : surveiller le service et l'URL `/api/health` avec vos outils habituels.


---

## 13. Annexe — installation derrière IIS, pas à pas

À suivre **après** les étapes 1 à 4 : le service est installé et fonctionne. IIS ne remplace
pas le service, il se place devant lui.

La procédure se fait en **deux temps**. On met d'abord la chaîne complète en service **en
HTTP**, sans certificat : c'est ce qui permet de vérifier séparément le relais IIS, le
service, les comptes et les schémas. Le certificat s'ajoute ensuite, sans rien réinstaller.

```
Phase 1   Poste client ──80/HTTP───► IIS (URL Rewrite + ARR) ──8080/HTTP──► NetSchema
Phase 2   Poste client ──443/HTTPS─► IIS (certificat, ARR)   ──8080/HTTP──► NetSchema
                                                                127.0.0.1 uniquement
```

> **La phase 1 est une phase de mise au point, pas un état de fonctionnement.** En HTTP, les
> mots de passe et les cookies de session circulent en clair sur le réseau : n'y laissez pas
> de comptes réels ni de schémas de production, et enchaînez sur la phase 2 le jour même.
> Créez le compte administrateur définitif **après** le passage en HTTPS (ou changez son mot
> de passe à ce moment-là).

---

# Phase 1 — mettre en service en HTTP

### 12.1 Installer IIS et ses modules

```powershell
# IIS et la console de gestion (Windows Server)
Install-WindowsFeature Web-Server, Web-Mgmt-Console -IncludeManagementTools
# Sur Windows 10/11 Pro :
# Enable-WindowsOptionalFeature -Online -FeatureName IIS-WebServerRole, IIS-ManagementConsole -All
```

Puis deux modules, à télécharger sur <https://www.iis.net/downloads> et à installer dans cet
ordre :

1. **URL Rewrite 2.1** (`rewrite_amd64_fr-FR.msi`)
2. **Application Request Routing 3.0** (`requestRouterAMD64.msi`) — il installe aussi
   *External Cache*

Sur un serveur isolé, récupérez les deux `.msi` depuis un poste connecté ; ils s'installent
sans accès Internet. Contrôle :

```powershell
Get-WebGlobalModule | Where-Object Name -match 'Rewrite|RequestRouter'
```

### 12.2 Activer le proxy ARR

Installé, ARR ne relaie rien tant que le proxy n'est pas activé : IIS répond alors **404.4**
sans autre explication.

```powershell
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' `
    -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True'

# Ne pas annoncer la version d'ARR dans les réponses.
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' `
    -Filter 'system.webServer/proxy' -Name 'reverseRewriteHostInResponseHeaders' -Value 'False'

(Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy').enabled
# True
```

Équivalent à la souris : console IIS → nœud du **serveur** → *Application Request Routing
Cache* → panneau de droite *Server Proxy Settings…* → cocher **Enable proxy** → *Appliquer*.

### 12.3 Créer le site, en HTTP

Le site ne sert aucun fichier : il ne fait que relayer. Un dossier vide suffit, et le pool
d'applications n'a besoin d'aucun code managé.

```powershell
mkdir C:\inetpub\netschema -Force

New-WebAppPool -Name NetSchemaPool
Set-ItemProperty IIS:\AppPools\NetSchemaPool -Name managedRuntimeVersion -Value ''   # No Managed Code

New-WebSite -Name NetSchema -PhysicalPath C:\inetpub\netschema -ApplicationPool NetSchemaPool `
    -Port 80 -HostHeader netschema.societe.local
```

Si `Default Web Site` occupe déjà le port 80 sans en-tête d'hôte, arrêtez-le
(`Stop-WebSite 'Default Web Site'`) ou donnez-lui un en-tête d'hôte distinct — deux sites ne
peuvent pas écouter le même port avec le même en-tête.

### 12.4 Déposer le `web.config`

```powershell
Copy-Item C:\Sources\Test\apps\netschema-server\deploy\windows\web.config `
          C:\inetpub\netschema\web.config
```

Il contient trois choses, et rien de plus :

- une **règle entrante** qui relaie tout (`(.*)`) vers `http://127.0.0.1:8080/{R:1}` ;
- une **limite de taille** de requête alignée sur celle du service (8 Mo) ;
- le retrait de l'en-tête `X-Powered-By`.

Volontairement, **aucune règle sortante** : c'est le service qui marque ses cookies `Secure`
et qui pose les en-têtes de sécurité. Une règle sortante serait inutile, et IIS la refuserait
sur des réponses compressées — le service comprime les siennes.

Si vous changez le port du service, changez-le **aussi** dans cette règle.

### 12.5 Basculer le service en écoute locale

Dans `C:\Apps\NetSchema\netschema.env` :

```
NETSCHEMA_HOST=127.0.0.1
NETSCHEMA_PORT=8080
NETSCHEMA_TRUST_PROXY=true
NETSCHEMA_SECURE_COOKIES=false
# NETSCHEMA_TLS_CERT= et NETSCHEMA_TLS_KEY= commentés : le TLS ne sera pas porté par le service
```

Trois points méritent l'attention :

- `TRUST_PROXY=true` fait lire l'adresse réelle du client dans l'`X-Forwarded-For` ajouté par
  ARR. Sans elle, le journal d'audit et la limitation des tentatives de connexion verraient
  tout le monde sous l'adresse du serveur — et dix échecs venant d'un seul poste bloqueraient
  tout le monde.
- `SECURE_COOKIES=false` **pendant cette phase seulement** : un cookie marqué `Secure` n'est
  pas renvoyé par le navigateur sur une connexion en clair, et la connexion retomberait
  indéfiniment sur la page d'accueil. Il repassera à `true` en phase 2.
- `HOST=127.0.0.1` : le service n'est plus joignable que depuis la machine elle-même.

Le service relit `netschema.env` à chaque démarrage : redémarrez-le après la modification.

```powershell
Restart-Service NetSchema
Start-Sleep 2
Invoke-RestMethod http://127.0.0.1:8080/api/health      # ok = True, en local
```

### 12.6 Pare-feu

```powershell
# Le service ne doit plus être joignable directement : tout passe par IIS.
Get-NetFirewallRule -DisplayName "NetSchema (8443/TCP)" -ErrorAction SilentlyContinue |
    Remove-NetFirewallRule

# Le port 80 est ouvert par la règle IIS standard « World Wide Web Services (HTTP Traffic-In) ».
Get-NetFirewallRule -DisplayName '*World Wide Web*' | Select-Object DisplayName, Enabled
Enable-NetFirewallRule -DisplayName 'World Wide Web Services (HTTP Traffic-In)'
```

### 12.7 Vérifier la chaîne complète

```powershell
iisreset /noforce
Get-Website NetSchema                                      # State : Started
Invoke-RestMethod http://netschema.societe.local/api/health  # ok = True, à travers IIS
```

Depuis un poste client, la recette de l'[étape 8](#8-vérifier-linstallation), avec un compte
**provisoire** créé pour l'occasion :

```powershell
cd C:\Apps\NetSchema
$env:NETSCHEMA_DATA_DIR = 'C:\ProgramData\NetSchema\data'
node tools\netschema-user.mjs add recette --role admin
```

Contrôlez aussi que l'adresse vue dans le journal est bien celle du poste, pas celle du
serveur — c'est le seul moyen de savoir que `TRUST_PROXY` est effectif :

```powershell
Get-Content C:\ProgramData\NetSchema\data\audit.log -Tail 5 | ConvertFrom-Json |
    Format-Table at, event, username, ip
```

Et que le service n'est plus joignable en direct, depuis un autre poste :

```powershell
Test-NetConnection serveur -Port 8080      # doit échouer
Test-NetConnection serveur -Port 80        # doit réussir
```

À ce stade, toute la chaîne fonctionne. Il ne reste qu'à la chiffrer.

---

# Phase 2 — ajouter le certificat

Rien de ce qui précède n'est défait : on ajoute un binding, on bascule un réglage, on ferme
le HTTP.

### 12.8 Importer le certificat

Depuis un `.pfx` (ici, pas de conversion PEM : IIS lit le magasin Windows) :

```powershell
$pwd = Read-Host 'Mot de passe du PFX' -AsSecureString
$cert = Import-PfxCertificate -FilePath C:\Certificats\netschema.pfx `
        -CertStoreLocation Cert:\LocalMachine\My -Password $pwd
$cert.Thumbprint
```

Le nom du certificat doit être **exactement** celui que les postes utiliseront
(`netschema.societe.local` dans nos exemples), sans quoi le navigateur affichera un
avertissement. Vérification :

```powershell
$cert | Select-Object Subject, DnsNameList, NotAfter
```

Notez la date d'expiration dès maintenant : c'est elle qui vous rappellera à l'ordre dans un
an.

### 12.9 Ajouter le binding HTTPS

```powershell
New-WebBinding -Name NetSchema -Protocol https -Port 443 `
    -HostHeader netschema.societe.local -SslFlags 1        # 1 = SNI

$binding = Get-WebBinding -Name NetSchema -Protocol https
$binding.AddSslCertificate($cert.Thumbprint, 'My')
```

Le site répond maintenant **en 80 et en 443**. Testez le HTTPS avant d'aller plus loin :

```powershell
Invoke-RestMethod https://netschema.societe.local/api/health    # ok = True
```

Ouvrez la page dans un navigateur : cadenas fermé, aucun avertissement. Si le certificat
vient d'une autorité interne, assurez-vous qu'elle est diffusée sur les postes (GPO) —
sinon l'avertissement apparaîtra sur tous les clients.

### 12.10 Repasser les cookies en `Secure`

Maintenant que le HTTPS fonctionne, dans `netschema.env` :

```
NETSCHEMA_SECURE_COOKIES=true
```

puis :

```powershell
Restart-Service NetSchema
```

Le service marque alors ses cookies de session `Secure` et ajoute l'en-tête HSTS. Les
personnes connectées pendant la bascule devront se reconnecter une fois — sans conséquence.

> Ne faites **pas** cette bascule avant que le HTTPS réponde : les cookies `Secure` ne
> circulent pas en clair, et l'accès en HTTP cesserait de fonctionner d'un coup, sans message
> d'erreur explicite.

### 12.11 Fermer le HTTP

Deux façons, au choix.

**Rediriger** (recommandé : un favori en `http://` continue de fonctionner). Ajoutez cette
règle **avant** la règle `NetSchema` dans `C:\inetpub\netschema\web.config` — sinon le relais
l'emporte :

```xml
<rule name="HTTPS obligatoire" stopProcessing="true">
  <match url="(.*)" />
  <conditions>
    <add input="{HTTPS}" pattern="off" />
  </conditions>
  <action type="Redirect" url="https://{HTTP_HOST}/{R:1}" redirectType="Permanent" />
</rule>
```

**Ou supprimer purement le binding 80** :

```powershell
Remove-WebBinding -Name NetSchema -Protocol http -Port 80 -HostHeader netschema.societe.local
```

Dans les deux cas, vérifiez que le port 443 est bien ouvert dans le pare-feu :

```powershell
Enable-NetFirewallRule -DisplayName 'World Wide Web Services (HTTPS Traffic-In)'
# ou, si la règle n'existe pas :
New-NetFirewallRule -DisplayName 'NetSchema HTTPS (443/TCP)' -Direction Inbound -Action Allow `
    -Protocol TCP -LocalPort 443 -Profile Domain, Private
```

### 12.12 Comptes définitifs

Le compte de recette a circulé en clair : supprimez-le, et créez les comptes réels maintenant
que la liaison est chiffrée.

```powershell
cd C:\Apps\NetSchema
$env:NETSCHEMA_DATA_DIR = 'C:\ProgramData\NetSchema\data'
node tools\netschema-user.mjs add rnelson --role admin
node tools\netschema-user.mjs remove recette
```

### 12.13 Vérification finale

```powershell
iisreset /noforce
Invoke-RestMethod https://netschema.societe.local/api/health

# Les cookies doivent revenir marqués Secure et HttpOnly
(Invoke-WebRequest https://netschema.societe.local/api/session).Headers['Set-Cookie']

# En HTTP : une redirection 301 (ou plus rien, si le binding a été retiré)
try   { (Invoke-WebRequest http://netschema.societe.local -MaximumRedirection 0).StatusCode }
catch { $_.Exception.Response.StatusCode.value__ }
```

Depuis un poste client, rejouez la recette de l'[étape 8](#8-vérifier-linstallation) en
`https://`, et contrôlez que `https://netschema.societe.local/api/diagrams` répond **401** en
navigation privée.

---

### 12.14 Problèmes propres à IIS

| Symptôme | Cause | Correction |
| --- | --- | --- |
| **404.4** « aucun gestionnaire configuré » | Proxy ARR non activé | § 12.2 |
| **502.3** « mauvaise passerelle » / délai dépassé | Service arrêté, ou mauvais port dans la règle | `Get-Service NetSchema` ; `Invoke-RestMethod http://127.0.0.1:8080/api/health` |
| **500.52** « outbound rewrite … encoded (gzip) » | Une règle sortante a été ajoutée | La retirer : le service marque déjà ses cookies `Secure` |
| **500.50** « server variable … not allowed » | Une règle pose une variable non déclarée | Ne pas en poser, ou l'ajouter à `allowedServerVariables` |
| **413** « Request Entity Too Large » sur un gros schéma | `requestLimits` d'IIS plus bas que la limite du service | Aligner `maxAllowedContentLength` et `NETSCHEMA_MAX_BODY_BYTES` |
| La connexion « retombe » sur la page de connexion | Cookies `Secure` sur une liaison en clair (ou l'inverse) | Phase 1 : `SECURE_COOKIES=false`. Phase 2 : `true` **et** accès en `https://` |
| Tout le monde sous la même adresse dans le journal | `NETSCHEMA_TRUST_PROXY` resté à `false` | Passer à `true`, redémarrer |
| Blocages de comptes en cascade | Même cause : les échecs sont comptés par adresse | Idem |
| Le site ne démarre pas, port occupé | `Default Web Site` sur le même binding | Lui donner un en-tête d'hôte, ou l'arrêter |
| Avertissement de certificat | Binding sans SNI, mauvais nom, ou autorité interne non déployée | `Get-WebBinding` ; diffuser l'autorité par GPO |
| `New-WebBinding` refuse le certificat | Certificat importé dans le magasin de l'utilisateur | Réimporter dans `Cert:\LocalMachine\My` |

### 12.15 Mise à jour, avec IIS devant

Rien ne change : le script d'installation recompile et remplace le service, IIS n'est pas
touché. Le `web.config` n'a à être recopié que s'il a évolué dans le dépôt — attention, une
recopie écrase la règle de redirection ajoutée au § 12.11.
