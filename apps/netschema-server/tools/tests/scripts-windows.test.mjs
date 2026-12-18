import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/*
  Scripts d'installation Windows.

  Ils ne peuvent pas s'exécuter hors de Windows, mais deux défauts qui les rendaient inutilisables
  se voient sans les lancer : un script sans marque d'ordre d'octets que Windows PowerShell 5.1
  lit dans la mauvaise page de code (une apostrophe typographique devient une fin de chaîne), et
  un lanceur .cmd qui appelle un outil du système par son seul nom.

  Si PowerShell est installé sur le poste (pwsh), l'analyse complète et les essais de logique
  de scripts-windows.ps1 sont lancés aussi ; sinon ils sont sautés, et dits comme tels.
*/

const ici = dirname(fileURLToPath(import.meta.url))
const dossier = join(ici, '..', '..', 'deploy', 'windows')
const fichiers = readdirSync(dossier)

function trouverPwsh() {
  const candidats = [
    ...(process.env.PATH ?? '').split(delimiter).map((d) => join(d, process.platform === 'win32' ? 'pwsh.exe' : 'pwsh')),
    join(homedir(), '.dotnet', 'tools', 'pwsh'),
  ]
  return candidats.find((chemin) => existsSync(chemin)) ?? null
}

describe('scripts PowerShell', () => {
  const scripts = fichiers.filter((nom) => nom.endsWith('.ps1'))

  it('portent tous une marque d’ordre d’octets', () => {
    assert.ok(scripts.length >= 5)
    for (const nom of scripts) {
      const octets = readFileSync(join(dossier, nom))
      // Sans elle, Windows PowerShell 5.1 lit le fichier en Windows-1252 : les accents sont
      // abîmés, et certains octets deviennent des guillemets qui coupent les chaînes.
      assert.deepEqual([...octets.subarray(0, 3)], [0xef, 0xbb, 0xbf], `${nom} : marque absente`)
    }
  })

  it('n’ont pas de guillemet typographique dans une chaîne de code', () => {
    // PowerShell prend ’ ‘ pour des apostrophes et “ ” pour des guillemets : dans une chaîne,
    // ils la terminent. Seuls les commentaires peuvent en contenir.
    for (const nom of scripts) {
      const lignes = readFileSync(join(dossier, nom), 'utf8').split(/\r?\n/)
      let dansBloc = false
      lignes.forEach((ligne, i) => {
        if (ligne.includes('<#')) dansBloc = true
        const code = dansBloc ? '' : ligne.replace(/#.*$/, '')
        if (ligne.includes('#>')) dansBloc = false
        const chaines = code.match(/'[^']*'/g) ?? []
        for (const chaine of chaines) assert.doesNotMatch(chaine, /[‘’‚‛]/, `${nom}:${i + 1} ${chaine}`)
      })
    }
  })

  it('ne recopient plus la configuration dans les réglages du service', () => {
    const installateur = readFileSync(join(dossier, 'Installer-NetSchema.ps1'), 'utf8')
    // Le registre des services est lisible par tout compte de la machine : il ne doit porter
    // que le chemin du fichier de configuration.
    assert.match(installateur, /'AppEnvironmentExtra', "NETSCHEMA_ENV_FILE=\$fichierEnv"/)
    assert.doesNotMatch(installateur, /\^\[A-Z\]\[A-Z_\]\*=/)
    // Et le rapport de diagnostic masque les secrets.
    assert.match(installateur, /ForEach-Object \{ Masquer-Secret \$_ \}/)
  })

  it('verrouillent le dossier d’installation avant d’y copier quoi que ce soit', () => {
    const installateur = readFileSync(join(dossier, 'Installer-NetSchema.ps1'), 'utf8')
    const verrou = installateur.indexOf('Reserver-Dossier -Chemin $InstallDir -LectureUtilisateurs -Reinitialiser')
    const copie = installateur.indexOf("Copy-Item (Join-Path $webSource '*')")
    assert.ok(verrou > 0 && copie > verrou, 'le verrouillage doit précéder la copie')
  })

  it('refusent de planifier une tâche système sur un script non protégé', () => {
    for (const nom of ['Sauvegarder-NetSchema.ps1', 'Collecter-NetSchema.ps1']) {
      const texte = readFileSync(join(dossier, nom), 'utf8')
      assert.match(texte, /\$script = Chemin-Protege -Chemin \$MyInvocation\.MyCommand\.Path/, nom)
      assert.match(texte, /if \(-not \$script/, nom)
    }
  })
})

describe('lanceurs .cmd', () => {
  const lanceurs = fichiers.filter((nom) => nom.endsWith('.cmd'))

  it('restent en ASCII', () => {
    for (const nom of lanceurs) {
      const octets = readFileSync(join(dossier, nom))
      assert.ok(octets.every((o) => o < 128), `${nom} contient un caractère accentué`)
    }
  })

  it('appellent les outils du système par leur chemin complet', () => {
    assert.ok(lanceurs.length >= 3)
    for (const nom of lanceurs) {
      const lignes = readFileSync(join(dossier, nom), 'latin1').split(/\r?\n/)
      lignes.forEach((ligne, i) => {
        if (/^\s*(rem|echo|title)\b/i.test(ligne)) return
        // Un « powershell » ou un « net » nu serait cherché d'abord dans le dossier du paquet.
        assert.doesNotMatch(ligne, /^\s*(powershell|net|icacls|sc)(\.exe)?\s/i, `${nom}:${i + 1}`)
      })
    }
  })
})

describe('activation du HTTPS', () => {
  it('chaque « goto » du lanceur mène à une étiquette, définie une seule fois', () => {
    const texte = readFileSync(join(dossier, '2-Activer-HTTPS.cmd'), 'latin1')
    const etiquettes = [...texte.matchAll(/^:(\w+)\s*$/gm)].map((m) => m[1])
    assert.equal(new Set(etiquettes).size, etiquettes.length, 'étiquette en double')
    for (const [, cible] of texte.matchAll(/goto :(\w+)/g)) assert.ok(etiquettes.includes(cible), `goto :${cible} sans étiquette`)
  })

  it('le port se choisit, et un certificat déjà installé se prend dans le magasin', () => {
    const lanceur = readFileSync(join(dossier, '2-Activer-HTTPS.cmd'), 'latin1')
    assert.match(lanceur, /set \/p PORT=/)
    assert.equal((lanceur.match(/-Port "%PORT%"/g) ?? []).length, 3, 'les trois choix transmettent le port')
    const script = readFileSync(join(dossier, 'Configurer-HTTPS.ps1'), 'utf8')
    assert.match(script, /\[switch\]\$Magasin/)
    assert.match(script, /\[int\]\$Port = 8443/)
    // Le port est vérifié avant toute écriture : le contrôle précède la copie du certificat.
    assert.ok(script.indexOf('est déjà utilisé par') < script.indexOf("Join-Path $DataDir 'tls'"))
  })
})

describe('analyse et logique sous PowerShell', () => {
  const pwsh = trouverPwsh()

  it('scripts-windows.ps1 ne signale aucun échec', { skip: pwsh ? false : 'pwsh absent de ce poste' }, () => {
    const issue = spawnSync(pwsh, ['-NoLogo', '-NoProfile', '-File', join(ici, 'scripts-windows.ps1')], { encoding: 'utf8', timeout: 120_000 })
    const echecs = issue.stdout.split(/\r?\n/).filter((ligne) => ligne.startsWith('ECHEC'))
    assert.deepEqual(echecs, [])
    assert.equal(issue.status, 0, issue.stderr)
    assert.ok(issue.stdout.split(/\r?\n/).filter((ligne) => ligne.startsWith('ok')).length >= 50)
  })
})
