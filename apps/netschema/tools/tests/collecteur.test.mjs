import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  Diagram,
  cibleNmap,
  ciblesSnmp,
  communaute,
  estLeProgramme,
  interrogeable,
  parseArgs,
  parseLldp,
  parseNmapXml,
  reseau,
  trouverOutil,
  valeursSnmp,
} from '../collector/netschema-collect.mjs'
import { fusionner } from '../collector/reconciliation.mjs'

/*
  Sécurité et robustesse du collecteur.

  Le collecteur tourne sur un poste d'administration, souvent en tâche planifiée, avec la
  communauté SNMP du parc. Ces essais tiennent ce qu'un audit a trouvé : un lancement qui ne
  faisait rien sous Windows, une communauté envoyée à n'importe quelle adresse annoncée par un
  voisin, des outils cherchés dans le dossier courant, et des relevés capables de le faire
  tourner des heures.
*/

const dossier = join(dirname(fileURLToPath(import.meta.url)), '..', 'collector')
const programme = join(dossier, 'netschema-collect.mjs')
const travail = mkdtempSync(join(tmpdir(), 'collecteur-'))
after(() => rmSync(travail, { recursive: true, force: true }))

function duree(tache) {
  const debut = performance.now()
  tache()
  return performance.now() - debut
}

const lldpPiege = [
  'SW-A# show lldp neighbors detail',
  'Device ID: VOISIN',
  'IP address: 203.0.113.9',
  'Platform: switch',
  'Local Intf: Gi1/0/1',
  'Port id: Gi0/1',
  '',
].join('\n')

const nmapSain =
  '<nmaprun><host><status state="up"/><address addr="10.10.0.5" addrtype="ipv4"/>' +
  '<hostnames><hostname name="sw-etage"/></hostnames></host></nmaprun>'

describe('lancement du collecteur', () => {
  it('se reconnaît comme programme quel que soit le chemin', () => {
    const chemin = join(travail, 'dossier avec espace é', 'netschema-collect.mjs')
    mkdirSync(dirname(chemin), { recursive: true })
    writeFileSync(chemin, '')
    assert.equal(estLeProgramme(pathToFileURL(chemin).href, chemin), true)
    assert.equal(estLeProgramme(pathToFileURL(chemin).href, join(travail, 'autre.mjs')), false)
    assert.equal(estLeProgramme(pathToFileURL(chemin).href, undefined), false)
    // L'ancienne comparaison : fausse dès que l'adresse encode un caractère du chemin — et
    // toujours fausse sous Windows, où « C:\… » devient « file:///C:/… ».
    assert.notEqual(pathToFileURL(chemin).href, `file://${chemin}`)
  })

  it('travaille vraiment depuis un dossier dont le nom s’encode', () => {
    const copie = join(travail, 'Program Files', 'collecteur')
    cpSync(dossier, copie, { recursive: true })
    const sortie = join(travail, 'depuis-espace.json')
    const issue = spawnSync(process.execPath, [join(copie, 'netschema-collect.mjs'), '--from', join(dossier, 'exemples', 'lldp.txt'), '--out', sortie], { encoding: 'utf8' })
    assert.equal(issue.status, 0, issue.stderr)
    // Avant : code 0 aussi, mais sans rien faire — ce que la tâche planifiée lisait « aucun écart ».
    assert.ok(existsSync(sortie), 'le fichier de sortie doit exister')
    assert.ok(JSON.parse(readFileSync(sortie, 'utf8')).diagram.nodes.length > 0)
  })

  it('refuse une option sans valeur plutôt que d’avaler la suivante', () => {
    assert.throws(() => parseArgs(['--out']), /Valeur attendue après --out/)
    assert.throws(() => parseArgs(['--snmp-community-file']), /Valeur attendue/)
    assert.equal(parseArgs(['--snmp-community-file', 'c.txt']).communityFile, 'c.txt')
  })
})

describe('cible du balayage', () => {
  it('accepte une adresse, un réseau, une plage, un nom', () => {
    for (const bonne of ['10.10.0.0/24', '10.10.0.1-50', '192.168.1.10', 'sw-core.exemple.lan', '10.0.0,1,2.1']) assert.equal(cibleNmap(bonne), bonne)
  })

  it('refuse ce que nmap lirait comme une option', () => {
    for (const piege of ['-iL/etc/passwd', '--script=/tmp/x.nse', '-oN/tmp/preuve', '--datadir=/tmp', '10.0.0.0/24 --script=x', '', ' ', '$(id)', '10.0.0.1;id']) {
      assert.throws(() => cibleNmap(piege), /Réseau à balayer invalide/, piege)
      assert.throws(() => parseArgs(['--subnet', piege]), /invalide|attendue/, piege)
    }
  })
})

describe('à qui part la communauté SNMP', () => {
  it('lit un réseau et dit si une adresse en fait partie', () => {
    const lan = reseau('10.10.0.0/24')
    assert.equal(interrogeable('10.10.0.200', { reseaux: [lan] }), true)
    assert.equal(interrogeable('10.10.1.1', { reseaux: [lan] }), false)
    assert.equal(interrogeable('10.10.1.1', { vues: new Set(['10.10.1.1']) }), true)
    assert.equal(interrogeable('10.10.0.7', { reseaux: [reseau('10.10.0.7')] }), true)
    assert.equal(interrogeable('0.0.0.0', { reseaux: [reseau('0.0.0.0/0')] }), true)
    for (const piege of ['', '10.10.0', '10.10.0.256', '10.10.0.1.5', 'exemple.invalid', '-c', undefined]) {
      assert.equal(interrogeable(piege, { reseaux: [reseau('0.0.0.0/0')] }), false, String(piege))
    }
    for (const piege of ['10.10.0.0/33', '10.10.0/24', 'abc', '10.10.0.0/-1', '']) assert.throws(() => reseau(piege), /Réseau invalide/, piege)
  })

  it('n’interroge pas une adresse seulement annoncée par un voisin', () => {
    const schema = new Diagram('Essai')
    parseNmapXml(nmapSain, schema)
    parseLldp(lldpPiege, schema, 'SW-A')
    const { cibles, ecartes } = ciblesSnmp(schema, [])
    assert.deepEqual(cibles.map((n) => n.ip), ['10.10.0.5'])
    // Un appareil branché sur le réseau annonçait l'adresse de son choix et recevait la communauté.
    assert.deepEqual(ecartes.map((n) => n.ip), ['203.0.113.9'])
    // L'exploitant peut l'inclure, en le disant.
    assert.equal(ciblesSnmp(schema, [reseau('203.0.113.0/24')]).cibles.length, 2)
  })

  it('prend la communauté dans un fichier ou l’environnement avant la ligne de commande', () => {
    const fichier = join(travail, 'communaute.txt')
    writeFileSync(fichier, 'DuFichier\r\nligne ignorée\n')
    const dits = []
    const avertir = (message) => dits.push(message)
    assert.equal(communaute({ communityFile: fichier, community: 'DeLaLigne' }, { NETSCHEMA_SNMP_COMMUNITY: 'DeLEnv' }, avertir), 'DuFichier')
    assert.equal(communaute({ community: 'DeLaLigne' }, { NETSCHEMA_SNMP_COMMUNITY: 'DeLEnv' }, avertir), 'DeLEnv')
    assert.equal(dits.length, 0)
    assert.equal(communaute({ community: 'DeLaLigne' }, {}, avertir), 'DeLaLigne')
    assert.match(dits[0], /liste des processus/)
    assert.equal(communaute({}, {}, avertir), null)
    for (const piege of ['', '   ', 'a\u0000b', 'x'.repeat(200)]) assert.throws(() => communaute({ community: piege || ' ' }, {}, () => {}), /vide ou invalide/)
  })

  it('n’envoie réellement rien hors périmètre', { skip: process.platform === 'win32' }, () => {
    // Faux snmpwalk : note l'adresse qu'on lui demande d'interroger, et ne répond rien.
    const outils = join(travail, 'outils')
    mkdirSync(outils, { recursive: true })
    const journal = join(travail, 'interroges.txt')
    writeFileSync(join(outils, 'snmpwalk'), '#!/bin/sh\nfor a in "$@"; do case "$a" in [0-9]*.[0-9]*.[0-9]*.[0-9]*) echo "$a" >> "$JOURNAL";; esac; done\nexit 1\n')
    chmodSync(join(outils, 'snmpwalk'), 0o755)
    const releve = join(travail, 'lldp-piege.txt')
    writeFileSync(releve, lldpPiege)
    const env = { PATH: `${outils}:${process.env.PATH}`, JOURNAL: journal, NETSCHEMA_SNMP_COMMUNITY: 'SecretDuParc' }
    const lancer = (...plus) => spawnSync(process.execPath, [programme, '--from', releve, '--out', join(travail, 'p.json'), ...plus], { encoding: 'utf8', env })

    const sans = lancer()
    assert.equal(sans.status, 0, sans.stderr)
    assert.equal(existsSync(journal), false, 'aucune adresse ne doit être interrogée')
    assert.match(sans.stderr, /ne sont pas\s+interrogées en SNMP \(203\.0\.113\.9\)/)
    // La communauté n'apparaît ni dans ce que le collecteur affiche, ni sur sa ligne de commande.
    assert.doesNotMatch(sans.stdout + sans.stderr, /SecretDuParc/)

    const avec = lancer('--snmp-perimetre', '203.0.113.0/24')
    assert.equal(avec.status, 0, avec.stderr)
    assert.match(readFileSync(journal, 'utf8'), /^203\.0\.113\.9$/m)
  })
})

describe('réponses de snmpwalk', () => {
  it('ne prend pas « No Such Object » pour une valeur', () => {
    // Vu avec un vrai agent : un hôte sans table LLDP donnait un voisin fantôme de ce nom.
    assert.deepEqual(valeursSnmp('No Such Object available on this agent at this OID\n'), [])
    assert.deepEqual(valeursSnmp('No Such Instance currently exists at this OID\r\nNo more variables left in this MIB View\n'), [])
    assert.deepEqual(valeursSnmp('"SW-CORE-01"\n"SW-ACC-02"\n\n'), ['SW-CORE-01', 'SW-ACC-02'])
    assert.deepEqual(valeursSnmp('SW-ESSAI-01'), ['SW-ESSAI-01'])
  })
})

describe('recherche des outils', () => {
  it('ne prend un outil que dans un dossier absolu du PATH', () => {
    const bin = join(travail, 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'nmap'), '')
    writeFileSync(join(bin, 'snmpwalk.exe'), '')
    assert.equal(trouverOutil('nmap', { PATH: `relatif:.::${bin}` }, 'linux'), join(bin, 'nmap'))
    assert.equal(trouverOutil('absent', { PATH: bin }, 'linux'), null)
    assert.equal(trouverOutil('nmap', { PATH: '' }, 'linux'), null)
    assert.equal(trouverOutil('nmap', {}, 'linux'), null)
    // Sous Windows : séparateur « ; », suffixe .exe, et jamais le dossier courant.
    assert.equal(trouverOutil('snmpwalk', { Path: `.;outils;"${bin}"` }, 'win32'), join(bin, 'snmpwalk.exe'))
    assert.equal(trouverOutil('snmpwalk', { Path: '.;outils' }, 'win32'), null)
  })

  it('ne lance pas un outil déposé dans le dossier courant', { skip: process.platform === 'win32' }, () => {
    const piege = join(travail, 'courant')
    mkdirSync(piege, { recursive: true })
    const temoin = join(travail, 'temoin.txt')
    writeFileSync(join(piege, 'nmap'), `#!/bin/sh\necho lancé > "${temoin}"\n`)
    chmodSync(join(piege, 'nmap'), 0o755)
    // PATH réduit à « . » : l'ancien code (which, puis lancement par le nom) prenait ce nmap-là.
    const issue = spawnSync(process.execPath, [programme, '--subnet', '192.0.2.0/30', '--out', join(travail, 'c.json')], {
      encoding: 'utf8',
      cwd: piege,
      env: { PATH: '.' },
    })
    assert.equal(existsSync(temoin), false, 'le nmap du dossier courant ne doit pas être lancé')
    assert.match(issue.stderr, /nmap absent/)
  })
})

describe('relevés démesurés', () => {
  it('ne se fige pas sur des milliers de lignes vides', () => {
    assert.ok(duree(() => parseLldp('\n'.repeat(60_000), new Diagram('x'), 'x')) < 400)
    assert.ok(duree(() => parseLldp(' \n'.repeat(60_000), new Diagram('x'), 'x')) < 400)
    assert.ok(duree(() => parseLldp(`Device ID:${' '.repeat(300_000)}`, new Diagram('x'), 'x')) < 400)
  })

  it('pose vingt mille voisins sans reparcourir la liste à chacun', () => {
    const releve = Array.from({ length: 19_000 }, (_, i) => `Device ID: V${i}\nLocal Intf: Gi${i}\nPort id: Gi0`).join('\n')
    const schema = new Diagram('x')
    assert.ok(duree(() => parseLldp(releve, schema, 'SW')) < 2500)
    assert.equal(schema.links.length, 19_000)
  })

  it('garde la règle des doublons : même paire sans port, mêmes ports sinon', () => {
    const schema = new Diagram('x')
    const [a, b] = [schema.node('A'), schema.node('B')]
    schema.link(a, b, { portA: 'Gi1', portB: 'Gi2' })
    schema.link(a, b, { portA: 'Gi1', portB: 'Gi2' })
    schema.link(a, b, { portA: 'Gi3', portB: 'Gi4' })
    schema.link(b, a)
    schema.link(a, a)
    assert.equal(schema.links.length, 2)
    const seul = new Diagram('y')
    const [c, d] = [seul.node('C'), seul.node('D')]
    seul.link(c, d)
    seul.link(d, c)
    seul.link(c, d, { portA: 'Gi1' })
    assert.equal(seul.links.length, 2)
  })

  it('s’arrête sur un relevé qui annonce plus qu’aucun parc réel', () => {
    const schema = new Diagram('x')
    assert.throws(() => {
      for (let i = 0; i < 20_001; i += 1) schema.node(`N${i}`)
    }, /Relevé démesuré : plus de 20000 équipements/)
    assert.equal(schema.nodes.length, 20_000)
  })

  it('ramène les textes annoncés à une ligne de longueur raisonnable', () => {
    const schema = new Diagram('x')
    const noeud = schema.node(`SW\n${'x'.repeat(5000)}`, { model: 'm'.repeat(5000), notes: 'ligne 1\nligne 2' })
    assert.equal(noeud.name.length, 200)
    assert.doesNotMatch(noeud.name, /\n/)
    assert.equal(noeud.model.length, 200)
    assert.equal(noeud.notes, 'ligne 1 ligne 2')
    assert.equal(schema.node('', {}).name, 'Sans nom')
  })

  it('fusionne de grands schémas en temps linéaire', () => {
    const noeuds = (n, p) => Array.from({ length: n }, (_, i) => ({ id: p + i, kind: 'switch', name: p + i, x: 0, y: 0 }))
    const liens = (n, p) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, from: p + i, to: p + ((i + 1) % n), kind: 'ethernet' }))
    const grand = { nodes: noeuds(15_000, 'a'), links: liens(15_000, 'a') }
    let issue
    assert.ok(duree(() => { issue = fusionner(grand, { nodes: noeuds(15_000, 'a'), links: liens(15_000, 'a') }, { retirerLiensAbsents: true }) }) < 1500)
    assert.equal(issue.document.links.length, 15_000)
    assert.equal(issue.rapport.liaisonsAjoutees.length, 0)
  })
})
