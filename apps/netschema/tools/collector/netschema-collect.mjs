#!/usr/bin/env node
/**
 * Collecteur NetSchema — découverte réseau en ligne de commande.
 *
 * Un navigateur ne peut ni envoyer un ping, ni interroger un équipement en SNMP. Ce script
 * fait la collecte depuis un poste d'administration et écrit un fichier de projet NetSchema
 * (ouvrable avec « Ouvrir… » dans l'application).
 *
 * Il n'a aucune dépendance npm : il s'appuie sur les outils déjà présents sur le poste
 * (`nmap`, `snmpwalk`) et se contente d'interpréter leurs sorties. Sans ces outils, il sait
 * aussi relire des relevés déjà pris (`--from`).
 *
 * Exemples :
 *   node netschema-collect.mjs --subnet 10.10.0.0/24 --out decouverte.json
 *   node netschema-collect.mjs --subnet 10.10.0.0/24 --snmp-community public --out site.json
 *   node netschema-collect.mjs --from exemples/lldp.txt exemples/nmap.xml --out exemple.json
 */

import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, delimiter, isAbsolute, join } from 'node:path'
import { readdirSync, existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { lireEquipement, verserDansSchema } from './snmp-topologie.mjs'
import { fusionner, resumerFusion, sansEcart } from './reconciliation.mjs'

const HELP = `Collecteur NetSchema

  --subnet <CIDR>          Balaye un réseau avec nmap (peut être répété)
  --snmp-community-file <fichier>
                           Interroge en SNMP v2c les hôtes trouvés par le balayage (sysName,
                           voisins LLDP) ; la communauté est lue dans ce fichier. La variable
                           d'environnement NETSCHEMA_SNMP_COMMUNITY convient aussi.
  --snmp-community <nom>   Même chose, communauté donnée en clair : à éviter, elle reste
                           lisible dans la liste des processus et l'historique des commandes
  --snmp-perimetre <CIDR>  Autorise aussi l'interrogation SNMP des adresses de ce réseau (peut
                           être répété). Par défaut, seuls les hôtes vus par nmap et ceux des
                           réseaux balayés reçoivent la communauté — jamais une adresse
                           simplement annoncée par un voisin LLDP/CDP ou une table ARP.
  --topologie              Avec une communauté : lit aussi les interfaces, les agrégats
                           (ifStackTable) et le vPC — donne les ports des deux côtés
  --walk <dossier>         Relit des captures snmpwalk déjà prises : un sous-dossier par
                           équipement, contenant interfaces.txt, lldp.txt, lldp-local.txt,
                           pile.txt et vpc.txt (tous facultatifs)
  --from <fichier...>      Relit des relevés déjà pris (nmap XML, LLDP/CDP, ARP)
  --title <texte>          Titre du schéma produit
  --out <fichier>          Fichier de sortie (défaut : netschema-decouverte.json)

  --fusion <fichier>       Repose la collecte sur un schéma existant au lieu d'en créer un
                           neuf : les positions, sites, zones, notes, VLAN, baies et
                           annotations sont conservés ; les ports, débits, agrégats et
                           liaisons sont repris du relevé. Rien n'est supprimé.
  --rapport                N'écrit rien : affiche seulement ce que la fusion changerait.
                           Code de sortie : 0 aucun écart, 3 des écarts sans disparition,
                           4 une disparition — à regarder avant d'appliquer.
  --retirer-liens-absents  Avec --fusion : retire les liaisons dont les deux extrémités ont
                           répondu mais que le relevé ne voit plus. À n'utiliser qu'après
                           avoir lu le rapport.
  --help                   Affiche cette aide

Le fichier produit s'ouvre dans NetSchema avec « Ouvrir… ».

Collecte répétée — la façon normale de s'en servir :

  # Première fois
  node netschema-collect.mjs --walk captures/ --out site.json

  # Les fois suivantes : on regarde d'abord, on applique ensuite
  node netschema-collect.mjs --walk captures/ --fusion site.json --rapport
  node netschema-collect.mjs --walk captures/ --fusion site.json --out site.json`

// ─── Arguments ───────────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const options = {
    subnets: [], from: [], out: 'netschema-decouverte.json', title: 'Découverte réseau',
    community: null, communityFile: null, perimetre: [], topologie: false, walk: null,
    fusion: null, rapport: false, retirerLiensAbsents: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    // Une option qui attend une valeur ne prend pas l'option suivante à sa place.
    const valeur = () => {
      const suivante = argv[i + 1]
      if (suivante === undefined) throw new Error(`Valeur attendue après ${arg}`)
      i += 1
      return suivante
    }
    if (arg === '--help' || arg === '-h') return { help: true, ...options }
    else if (arg === '--subnet') options.subnets.push(cibleNmap(valeur()))
    else if (arg === '--snmp-community') options.community = valeur()
    else if (arg === '--snmp-community-file') options.communityFile = valeur()
    else if (arg === '--snmp-perimetre') options.perimetre.push(reseau(valeur()))
    else if (arg === '--topologie') options.topologie = true
    else if (arg === '--walk') options.walk = valeur()
    else if (arg === '--fusion') options.fusion = valeur()
    else if (arg === '--rapport') options.rapport = true
    else if (arg === '--retirer-liens-absents') options.retirerLiensAbsents = true
    else if (arg === '--title') options.title = valeur().slice(0, MAX_TEXTE)
    else if (arg === '--out') options.out = valeur()
    else if (arg === '--from') {
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) options.from.push(argv[++i])
    } else if (arg.startsWith('--')) throw new Error(`Option inconnue : ${arg}`)
  }
  return options
}

// ─── Bornes ──────────────────────────────────────────────────────────────────

/*
  Un relevé vient du réseau : un équipement mal réglé — ou malveillant — peut annoncer ce qu'il
  veut, en quantité. Les bornes ci-dessous sont celles que l'application applique à l'ouverture
  d'un schéma : inutile de produire un fichier qu'elle refuserait, ou de tourner des heures sur
  une capture qui ne décrit aucun parc réel.
*/
const MAX_NOEUDS = 20_000
const MAX_LIAISONS = 60_000
const MAX_TEXTE = 200
const MAX_FICHIER = 64 * 1024 * 1024

/** Lecture d'un relevé, refusée au-delà d'une taille qu'aucune capture légitime n'atteint. */
function lireReleve(chemin) {
  const taille = statSync(chemin).size
  if (taille > MAX_FICHIER) throw new Error(`${chemin} : relevé trop volumineux (${Math.round(taille / 1048576)} Mo), ignoré.`)
  return readFileSync(chemin, 'utf8')
}

// ─── Cibles ──────────────────────────────────────────────────────────────────

/**
 * Cible d'un balayage nmap : adresse, réseau, plage ou nom d'hôte.
 *
 * Rien qui commence par un tiret : nmap y lirait une option (`--script=…`, `-iL…`) et ferait
 * tout autre chose qu'un balayage.
 */
export function cibleNmap(texte) {
  const cible = String(texte).trim()
  if (cible.length > 200 || !/^[0-9A-Za-z][0-9A-Za-z.:,/-]*$/.test(cible)) {
    throw new Error(`Réseau à balayer invalide : « ${cible.slice(0, 60)} » (attendu : 10.10.0.0/24, 10.10.0.1-50, un nom d'hôte)`)
  }
  return cible
}

function entierIPv4(adresse) {
  const octets = String(adresse).split('.')
  if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) return null
  return octets.reduce((total, o) => total * 256 + Number(o), 0)
}

/** Réseau IPv4 « a.b.c.d/n » (ou une adresse seule), sous une forme comparable. */
export function reseau(texte) {
  const [adresse, longueur = '32'] = String(texte).trim().split('/')
  const base = entierIPv4(adresse)
  const bits = /^\d{1,2}$/.test(longueur) ? Number(longueur) : NaN
  if (base === null || !(bits >= 0 && bits <= 32)) throw new Error(`Réseau invalide : « ${String(texte).slice(0, 60)} » (attendu : 10.10.0.0/24)`)
  const taille = 2 ** (32 - bits)
  return { base: Math.floor(base / taille) * taille, taille }
}

/**
 * Peut-on envoyer la communauté SNMP à cette adresse ?
 *
 * Oui si l'exploitant l'a désignée : elle a répondu à son balayage, ou elle appartient à un
 * réseau qu'il a nommé. Non si elle est seulement annoncée par un voisin LLDP/CDP ou lue dans
 * une table ARP : il suffisait qu'un appareil branché sur le réseau annonce l'adresse de son
 * choix pour recevoir la communauté du parc.
 */
export function interrogeable(ip, { vues = new Set(), reseaux = [] } = {}) {
  const valeur = entierIPv4(ip)
  if (valeur === null) return false
  if (vues.has(ip)) return true
  return reseaux.some((r) => valeur >= r.base && valeur < r.base + r.taille)
}

/**
 * Communauté SNMP, d'où qu'elle vienne — un fichier, l'environnement, ou la ligne de commande
 * en dernier recours. `null` quand aucune n'est donnée.
 */
export function communaute(options, env = process.env, avertir = console.warn) {
  let valeur = null
  if (options.communityFile) valeur = readFileSync(options.communityFile, 'utf8').split(/\r?\n/)[0]
  else if (env.NETSCHEMA_SNMP_COMMUNITY) valeur = env.NETSCHEMA_SNMP_COMMUNITY
  else if (options.community) {
    valeur = options.community
    avertir(
      '  Communauté SNMP donnée sur la ligne de commande : elle reste lisible dans la liste des ' +
      'processus et l’historique. Préférez --snmp-community-file ou NETSCHEMA_SNMP_COMMUNITY.',
    )
  }
  if (valeur === null) return null
  valeur = valeur.trim()
  // eslint-disable-next-line no-control-regex
  if (valeur === '' || valeur.length > 128 || /[\u0000-\u001f\u007f]/.test(valeur)) throw new Error('Communauté SNMP vide ou invalide.')
  return valeur
}

// ─── Outils externes ─────────────────────────────────────────────────────────

/**
 * Chemin complet d'un outil, cherché dans le PATH et nulle part ailleurs.
 *
 * `which` n'existe pas sous Windows — le collecteur y concluait toujours « nmap absent ». Et
 * lancer un outil par son seul nom y fait d'abord chercher dans le dossier courant : un
 * `snmpwalk.exe` déposé là aurait reçu la communauté. On ne lance donc que des chemins
 * absolus, pris dans des dossiers du PATH eux-mêmes absolus.
 */
export function trouverOutil(nom, env = process.env, plateforme = process.platform) {
  const windows = plateforme === 'win32'
  const chemins = String((windows ? env.Path ?? env.PATH : env.PATH) ?? '').split(windows ? ';' : delimiter)
  const suffixes = windows ? ['.exe', '.com'] : ['']
  for (const dossier of chemins) {
    const propre = dossier.trim().replace(/^"(.*)"$/, '$1')
    if (!propre || !(isAbsolute(propre) || (windows && /^[A-Za-z]:[\\/]/.test(propre)))) continue
    for (const suffixe of suffixes) {
      const candidat = join(propre, nom + suffixe)
      try {
        if (statSync(candidat).isFile()) return candidat
      } catch {
        // Pas ici : dossier suivant.
      }
    }
  }
  return null
}

const outils = new Map()

function outil(nom) {
  if (!outils.has(nom)) outils.set(nom, trouverOutil(nom))
  return outils.get(nom)
}

function hasTool(name) {
  return outil(name) !== null
}

function run(command, args) {
  return execFileSync(outil(command), args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true })
}

// ─── Modèle ──────────────────────────────────────────────────────────────────

let counter = 0
const uid = (prefix) => `${prefix}_${(counter += 1).toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Le relevé annonce plus qu'aucun parc réel : on s'arrête plutôt que de tourner. */
class Demesure extends Error {}

/** Texte venu d'un équipement : une ligne, de longueur raisonnable. */
function court(valeur) {
  return typeof valeur === 'string' ? valeur.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTE) : valeur
}

export class Diagram {
  constructor(title) {
    this.title = title
    this.nodes = []
    this.links = []
    this.byName = new Map()
    this.byIp = new Map()
    /** Adresses qui ont répondu au balayage de l'exploitant : les seules qu'on interroge d'office. */
    this.vues = new Set()
    // Liaisons déjà posées, pour ne pas reparcourir toute la liste à chaque voisin annoncé.
    this.paires = new Set()
    this.signatures = new Set()
  }

  node(name, seed = {}) {
    const nom = court(String(name)) || 'Sans nom'
    const key = nom.toLowerCase()
    const propre = Object.fromEntries(Object.entries(seed).map(([champ, valeur]) => [champ, court(valeur)]))
    const existing = this.byName.get(key) ?? (propre.ip ? this.byIp.get(propre.ip) : undefined)
    if (existing) {
      for (const [field, value] of Object.entries(propre)) {
        if (value !== undefined && existing[field] === undefined) existing[field] = value
      }
      return existing
    }
    if (this.nodes.length >= MAX_NOEUDS) {
      throw new Demesure(`Relevé démesuré : plus de ${MAX_NOEUDS} équipements annoncés. Collecte interrompue, rien n’a été écrit.`)
    }
    const node = { id: uid('n'), kind: propre.kind ?? 'server', name: nom, x: 0, y: 0, ...propre }
    this.nodes.push(node)
    this.byName.set(key, node)
    if (node.ip) this.byIp.set(node.ip, node)
    return node
  }

  link(from, to, extra = {}) {
    if (from.id === to.id) return
    const propre = Object.fromEntries(Object.entries(extra).map(([champ, valeur]) => [champ, court(valeur)]))
    const paire = [from.id, to.id].sort().join('~')
    const signature = `${paire}|${[propre.portA ?? '', propre.portB ?? ''].join('~')}`
    const anonyme = !propre.portA && !propre.portB
    // Sans port, une liaison entre les deux mêmes équipements suffit ; avec, il faut les mêmes ports.
    if (anonyme ? this.paires.has(paire) : this.signatures.has(signature)) return
    if (this.links.length >= MAX_LIAISONS) {
      throw new Demesure(`Relevé démesuré : plus de ${MAX_LIAISONS} liaisons annoncées. Collecte interrompue, rien n’a été écrit.`)
    }
    this.paires.add(paire)
    this.signatures.add(signature)
    this.links.push({ id: uid('l'), from: from.id, to: to.id, kind: 'ethernet', layers: ['l1', 'l2'], ...propre })
  }

  toFile() {
    return JSON.stringify(
      {
        version: 1,
        diagram: {
          title: this.title,
          nodes: this.nodes.map(({ id, kind, name, x, y, ...rest }) => ({ id, kind, name, x, y, ...rest })),
          links: this.links,
        },
      },
      null,
      2,
    )
  }
}

// ─── Déduction du type ───────────────────────────────────────────────────────

const PLATFORM_HINTS = [
  [/fortigate|palo\s?alto|checkpoint|asa\b|srx|pfsense|firewall/i, 'ngfw'],
  [/nexus|c9500|c9600/i, 'core-switch'],
  [/air-|aironet|access point|aruba ap/i, 'wifi7'],
  [/isr|asr\b|router|vedge/i, 'router'],
  [/catalyst|c9300|c2960|ex\d|switch|procurve/i, 'switch'],
  [/esxi|vmware|proxmox|hyper-?v/i, 'hypervisor'],
  [/netapp|unity|synology|qnap|storage/i, 'storage'],
  [/ups|smart-?ups|eaton/i, 'ups'],
  [/laserjet|printer/i, 'printer'],
]

const PORT_HINTS = [
  [[902, 5989], 'hypervisor'],
  [[9100, 515, 631], 'printer'],
  [[3389], 'workstation'],
  [[6443, 10250], 'k8s-cluster'],
  [[3260], 'storage'],
  [[389, 636, 88], 'idp'],
  [[161, 23], 'switch'],
]

function kindFrom(text = '', ports = []) {
  for (const [pattern, kind] of PLATFORM_HINTS) if (pattern.test(text)) return kind
  for (const [list, kind] of PORT_HINTS) if (list.some((port) => ports.includes(port))) return kind
  return ports.length > 0 ? 'server' : 'server'
}

// ─── Analyse des relevés ─────────────────────────────────────────────────────

/** nmap XML, sans dépendance : on lit les blocs <host> tels quels. */
export function parseNmapXml(xml, diagram) {
  for (const block of xml.split(/<host\b/).slice(1)) {
    if (!/<status[^>]*state="up"/.test(block)) continue
    const ip = block.match(/<address addr="([\d.]+)" addrtype="ipv4"/)?.[1]
    const vendor = block.match(/addrtype="mac"[^>]*vendor="([^"]+)"/)?.[1]
    const hostname = block.match(/<hostname name="([^"]+)"/)?.[1]
    const os = block.match(/<osmatch name="([^"]+)"/)?.[1]
    const ports = [...block.matchAll(/<port protocol="\w+" portid="(\d+)"><state state="open"/g)].map((m) => Number(m[1]))
    const services = [...block.matchAll(/<service name="([^"]+)"/g)].map((m) => m[1]).slice(0, 6)
    if (!ip && !hostname) continue
    // Elle a répondu au balayage de l'exploitant : on pourra l'interroger en SNMP.
    if (ip) diagram.vues?.add(ip)
    diagram.node(hostname ?? ip, {
      kind: kindFrom([os, hostname, vendor].filter(Boolean).join(' '), ports),
      ip,
      vendor,
      model: os,
      notes: [services.length > 0 ? `Ports : ${services.join(', ')}` : null, 'Découvert par nmap'].filter(Boolean).join(' · '),
    })
  }
  return diagram
}

/** Voisinages LLDP/CDP en sortie « detail », ou table LLDP remontée par SNMP. */
export function parseLldp(text, diagram, localNameHint) {
  /*
    Les blancs se cherchent sur la ligne ([ \t]), jamais à cheval sur plusieurs (\s) : avec
    \s, un relevé fait de milliers de lignes vides se relisait depuis chacune d'elles, et la
    lecture prenait un temps qui croissait comme le carré de sa longueur.
  */
  const localName = text.match(/^[ \t]*([\w.-]+)[ \t]*[#>][ \t]*sh(?:ow)?\b/im)?.[1] ?? localNameHint ?? 'Équipement local'
  const local = diagram.node(localName, { kind: 'switch' })
  const blocks = text.split(/\n-{3,}\n|\n(?=(?:Device ID:|Chassis id:|Local Intf:))/i)
  let found = 0

  for (const block of blocks) {
    const field = (...names) => {
      for (const name of names) {
        const match = block.match(new RegExp(`^[ \\t]*${name}[ \\t]*:[ \\t]*(\\S.*)$`, 'im'))
        if (match) return match[1].trim().replace(/,$/, '')
      }
      return undefined
    }
    const remoteName = field('Device ID', 'System Name') ?? field('Chassis id')?.split(/\s/)[0]
    if (!remoteName || /^show\b/i.test(remoteName)) continue
    const platform = field('Platform', 'System Description')
    const ip = block.match(/\b(?:IP(?:v4)? address|IP)\s*:\s*([\d.]+)/i)?.[1]
    const remote = diagram.node(remoteName.replace(/\.(local|lan)$/i, ''), {
      kind: kindFrom(`${platform ?? ''} ${remoteName}`),
      ip,
      model: platform?.slice(0, 60),
      notes: 'Découvert par LLDP/CDP',
    })
    diagram.link(local, remote, {
      portA: field('Interface', 'Local Intf', 'Local Interface')?.split(',')[0],
      portB: field('Port ID \\(outgoing port\\)', 'Port id', 'Port ID'),
    })
    found += 1
  }
  return found
}

export function parseArp(text, diagram) {
  let found = 0
  for (const line of text.split(/\r?\n/)) {
    const ip = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/)?.[1]
    const mac = line.match(/\b((?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}|(?:[0-9a-f]{4}\.){2}[0-9a-f]{4})\b/i)?.[1]
    if (!ip || !mac) continue
    const vlan = line.match(/\bVlan\s*(\d+)/i)?.[1]
    diagram.node(ip, { ip, vlan: vlan ? `VLAN ${vlan}` : undefined, notes: `Découvert par ARP · ${mac}` })
    found += 1
  }
  return found
}

function detect(text) {
  if (/<nmaprun\b/i.test(text)) return 'nmap'
  if (/(Device ID:|Chassis id:|Local Intf:|System Name:)/i.test(text)) return 'lldp'
  if (/(Protocol\s+Address\s+Age|\bat\s+([0-9a-f]{2}[:-]){5})/i.test(text)) return 'arp'
  return 'inconnu'
}

// ─── Collecte ────────────────────────────────────────────────────────────────

function sweep(subnet, diagram) {
  if (!hasTool('nmap')) {
    console.warn(`  nmap absent : balayage de ${subnet} ignoré.`)
    return 0
  }
  console.log(`  Balayage de ${subnet}…`)
  const before = diagram.nodes.length
  parseNmapXml(run('nmap', ['-sn', '-oX', '-', subnet]), diagram)
  return diagram.nodes.length - before
}

/**
 * Les équipements à interroger en SNMP, et ceux qu'on laisse de côté.
 *
 * La communauté ne part que vers les adresses que l'exploitant a désignées. Les autres sont
 * comptées et dites : il sait pourquoi tel voisin n'a pas été lu, et comment l'inclure.
 */
export function ciblesSnmp(diagram, reseaux = []) {
  const perimetre = { vues: diagram.vues ?? new Set(), reseaux }
  const cibles = []
  const ecartes = []
  for (const node of diagram.nodes) {
    if (!node.ip) continue
    if (interrogeable(node.ip, perimetre)) cibles.push(node)
    else ecartes.push(node)
  }
  return { cibles, ecartes }
}

function direEcartes(ecartes) {
  if (ecartes.length === 0) return
  const exemples = ecartes.slice(0, 5).map((node) => node.ip).join(', ')
  console.warn(
    `  ${ecartes.length} adresse(s) seulement annoncée(s) par un voisin ou une table ARP ne sont pas ` +
    `interrogées en SNMP (${exemples}${ecartes.length > 5 ? '…' : ''}). ` +
    'Pour les inclure : --snmp-perimetre <réseau>, une fois par réseau de confiance.',
  )
}

/**
 * Valeurs rendues par `snmpwalk -Oqv`, une par ligne.
 *
 * Un agent qui n'a pas la table demandée ne se tait pas : il répond « No Such Object available
 * on this agent at this OID », et snmpwalk l'écrit comme une valeur. Prise telle quelle, cette
 * phrase devenait le nom d'un voisin — un équipement fantôme par hôte sans LLDP.
 */
export function valeursSnmp(texte) {
  return String(texte)
    .split(/\r?\n/)
    .map((ligne) => ligne.trim().replace(/^"(.*)"$/, '$1').trim())
    .filter((ligne) => ligne !== '' && !/^(No Such (Object|Instance)|No more variables|End of MIB)/i.test(ligne))
}

function snmpDetails(diagram, community, reseaux) {
  if (!hasTool('snmpwalk')) {
    console.warn('  snmpwalk absent : relevés SNMP ignorés.')
    return
  }
  const { cibles, ecartes } = ciblesSnmp(diagram, reseaux)
  direEcartes(ecartes)
  for (const node of cibles) {
    try {
      const lire = (oid) => valeursSnmp(run('snmpwalk', ['-v2c', '-c', community, '-Oqv', '-t', '1', '-r', '0', node.ip, oid]))
      const sysName = lire('1.3.6.1.2.1.1.5.0')[0]
      if (sysName && sysName !== node.name) node.name = court(sysName)
      const sysDescr = lire('1.3.6.1.2.1.1.1.0')[0]
      if (sysDescr) {
        node.model = node.model ?? sysDescr.slice(0, 60)
        node.kind = kindFrom(sysDescr) ?? node.kind
      }
      // Table LLDP distante : lldpRemSysName
      for (const name of lire('1.0.8802.1.1.2.1.4.1.1.9')) {
        diagram.link(node, diagram.node(name, { kind: 'switch', notes: 'Découvert par LLDP (SNMP)' }))
      }
    } catch (error) {
      // Hôte muet en SNMP : ce n'est pas une erreur de collecte. Un relevé démesuré, si.
      if (error instanceof Demesure) throw error
    }
  }
}

/**
 * Relecture de captures `snmpwalk` déjà prises.
 *
 * Un sous-dossier par équipement, son nom valant nom d'équipement à défaut de mieux. C'est
 * la forme la plus commode pour travailler : on prend les captures une fois sur le réseau,
 * et l'on rejoue le décodage autant de fois qu'il le faut sans retourner interroger quoi que
 * ce soit. C'est aussi ce qui permet de corriger un décodage à distance, sur la foi d'une
 * capture envoyée, plutôt qu'à l'aveugle.
 */
function lireCaptures(diagram, dossier) {
  if (!existsSync(dossier)) throw new Error(`Dossier de captures introuvable : ${dossier}`)
  const equipements = readdirSync(dossier, { withFileTypes: true }).filter((e) => e.isDirectory())
  if (equipements.length === 0) {
    console.warn(`  Aucun sous-dossier dans ${dossier} : un dossier par équipement est attendu.`)
    return 0
  }
  let liaisons = 0
  for (const entree of equipements) {
    const base = join(dossier, entree.name)
    const fichier = (nom) => {
      for (const candidat of [`${nom}.txt`, `${nom}.log`, nom]) {
        const chemin = join(base, candidat)
        if (existsSync(chemin)) return lireReleve(chemin)
      }
      return undefined
    }
    const releve = lireEquipement({
      interfaces: fichier('interfaces'),
      lldpDistant: fichier('lldp'),
      lldpLocal: fichier('lldp-local'),
      pile: fichier('pile'),
      vpc: fichier('vpc'),
    })
    const nom = nomSysteme(fichier('systeme')) ?? entree.name
    liaisons += verserDansSchema(diagram, nom, releve)
    console.log(`  ${nom} : ${releve.voisins.length} voisin(s), ${releve.agregats.length} agrégat(s)`)
    for (const reserve of releve.reserves) console.warn(`    réserve — ${reserve}`)
  }
  return liaisons
}

/** Nom annoncé par l'équipement lui-même, s'il figure dans la capture. */
function nomSysteme(texte) {
  if (!texte) return undefined
  const m = texte.match(/1\.3\.6\.1\.2\.1\.1\.5\.0\s*=\s*\w*:?\s*"?([^"\n]+)"?/)
  return m?.[1]?.trim() || undefined
}

/**
 * Interrogation en direct des tables de topologie.
 *
 * Trois sous-arbres par équipement, en lecture seule. C'est volontairement peu : un
 * superviseur interroge déjà ces machines, et demander davantage rendrait l'autorisation
 * plus difficile à obtenir qu'elle n'en vaut la peine.
 */
function snmpTopologie(diagram, community, reseaux) {
  if (!hasTool('snmpwalk')) {
    console.warn('  snmpwalk absent : lecture de topologie ignorée.')
    return 0
  }
  const { cibles, ecartes } = ciblesSnmp(diagram, reseaux)
  direEcartes(ecartes)
  const walk = (ip, oid) => {
    try {
      return run('snmpwalk', ['-v2c', '-c', community, '-On', '-t', '2', '-r', '1', ip, oid])
    } catch {
      return ''
    }
  }
  let liaisons = 0
  for (const node of cibles) {
    const releve = lireEquipement({
      interfaces: walk(node.ip, '1.3.6.1.2.1.31.1.1.1'),
      lldpDistant: walk(node.ip, '1.0.8802.1.1.2.1.4'),
      lldpLocal: walk(node.ip, '1.0.8802.1.1.2.1.3.7.1.3'),
      pile: walk(node.ip, '1.3.6.1.2.1.31.1.2.1.3'),
      vpc: walk(node.ip, '1.3.6.1.4.1.9.9.807.1.1.1.1'),
    })
    if (releve.voisins.length === 0 && releve.agregats.length === 0) continue
    liaisons += verserDansSchema(diagram, node.name, releve, { kindLocal: node.kind })
    console.log(`  ${node.name} : ${releve.voisins.length} voisin(s), ${releve.agregats.length} agrégat(s)`)
    for (const reserve of releve.reserves) console.warn(`    réserve — ${reserve}`)
  }
  return liaisons
}

// ─── Programme ───────────────────────────────────────────────────────────────

function main() {
  let options
  let community
  try {
    options = parseArgs(process.argv.slice(2))
    community = communaute(options)
  } catch (error) {
    console.error(error.message)
    process.exit(2)
  }
  if (options.help || (options.subnets.length === 0 && options.from.length === 0 && !options.walk)) {
    console.log(HELP)
    process.exit(options.help ? 0 : 1)
  }
  try {
    collecter(options, community)
  } catch (error) {
    // Relevé illisible ou démesuré : on le dit et on sort en erreur, sans rien écrire.
    console.error(`\n${error.message}`)
    process.exit(2)
  }
}

function collecter(options, community) {
  const diagram = new Diagram(options.title)
  // Réseaux où la communauté peut partir : ceux qu'on balaye, et ceux nommés exprès.
  const reseaux = [...options.perimetre]
  for (const subnet of options.subnets) {
    try {
      reseaux.push(reseau(subnet))
    } catch {
      // Plage ou nom d'hôte : seuls les hôtes qui répondent au balayage seront interrogés.
    }
  }

  for (const file of options.from) {
    const text = lireReleve(file)
    const format = detect(text)
    const hint = basename(file).replace(/\.[^.]+$/, '')
    let count = 0
    if (format === 'nmap') {
      const before = diagram.nodes.length
      parseNmapXml(text, diagram)
      count = diagram.nodes.length - before
    } else if (format === 'lldp') count = parseLldp(text, diagram, hint)
    else if (format === 'arp') count = parseArp(text, diagram)
    console.log(`  ${file} → ${format} (${count} entrée(s))`)
  }

  for (const subnet of options.subnets) sweep(subnet, diagram)
  if (options.walk) {
    console.log('→ Relecture des captures snmpwalk')
    lireCaptures(diagram, options.walk)
  }
  if (community && options.topologie) {
    console.log('→ Lecture des tables de topologie')
    snmpTopologie(diagram, community, reseaux)
  } else if (community) snmpDetails(diagram, community, reseaux)

  if (options.fusion) {
    terminerParFusion(diagram, options)
    return
  }

  if (options.rapport) {
    console.log('\n--rapport n’a de sens qu’avec --fusion : sans schéma existant, tout est nouveau.')
    process.exit(2)
  }

  writeFileSync(options.out, diagram.toFile(), 'utf8')
  console.log(`\n${diagram.nodes.length} équipement(s) et ${diagram.links.length} liaison(s) → ${options.out}`)
  console.log('Ouvrez ce fichier dans NetSchema avec « Ouvrir… », puis lancez le placement automatique.')
}

/**
 * Repose la collecte sur un schéma existant.
 *
 * Séparé du reste parce que c'est le chemin qu'on emprunte le plus souvent : la première
 * collecte n'a lieu qu'une fois, les suivantes toute l'année. Le rapport se lit avant
 * d'écrire, et c'est lui qui permet de refuser une fusion annonçant trente disparitions
 * parce que la communauté SNMP a expiré.
 */
function terminerParFusion(diagram, options) {
  if (!existsSync(options.fusion)) {
    console.error(`Schéma introuvable : ${options.fusion}`)
    process.exit(2)
  }
  let existant
  try {
    const brut = JSON.parse(readFileSync(options.fusion, 'utf8'))
    existant = brut?.diagram ?? brut
    if (!Array.isArray(existant?.nodes)) throw new Error('pas de liste « nodes »')
  } catch (error) {
    console.error(`${options.fusion} n’est pas un schéma NetSchema lisible : ${error.message}`)
    process.exit(2)
  }

  const collecte = { nodes: diagram.nodes, links: diagram.links }
  const { document, rapport } = fusionner(existant, collecte, {
    retirerLiensAbsents: options.retirerLiensAbsents,
  })

  console.log(`\n→ Fusion avec ${options.fusion}`)
  console.log(resumerFusion(rapport))

  if (options.rapport) {
    console.log('\n--rapport : rien n’a été écrit.')
    if (!sansEcart(rapport)) {
      console.log(`Pour appliquer : relancez la même commande avec --out ${options.fusion}`)
    }
    /*
      Code de sortie, pour qu'une collecte planifiée décide sans relire le texte :
        0  aucun écart ;
        3  des écarts, mais rien n'a disparu — on peut appliquer sans réveiller personne ;
        4  quelque chose a disparu — cela demande un œil humain.
      Un relevé où tout s'est volatilisé est presque toujours une communauté SNMP expirée,
      pas un parc démonté.
    */
    const disparitions = rapport.equipementsAbsents.length + rapport.liaisonsAbsentes.length
    process.exit(sansEcart(rapport) ? 0 : disparitions > 0 ? 4 : 3)
  }

  if (rapport.equipementsAbsents.length > 0 && !options.retirerLiensAbsents) {
    console.log(
      `\n${rapport.equipementsAbsents.length} équipement(s) n’ont pas répondu : ils sont ` +
      'conservés et annotés, pas supprimés. Vérifiez la communauté SNMP et la joignabilité ' +
      'avant de conclure qu’ils ont quitté le parc.',
    )
  }

  writeFileSync(options.out, JSON.stringify({ version: 1, diagram: document }, null, 2), 'utf8')
  console.log(
    `\n${document.nodes.length} équipement(s) et ${document.links.length} liaison(s) → ${options.out}`,
  )
}

/**
 * Ce fichier est-il le programme lancé, ou un module importé par un essai ?
 *
 * La comparaison se fait entre deux adresses construites de la même façon. Coller « file:// »
 * devant le chemin ne donnait la bonne adresse que sous Linux, et sans espace ni accent : sous
 * Windows (« C:\… » devient « file:///C:/… ») le programme ne démarrait jamais et sortait sans
 * rien dire, avec le code 0 — celui que la collecte planifiée lit comme « aucun écart ».
 */
export function estLeProgramme(adresseModule, lance = process.argv[1]) {
  if (!lance) return false
  try {
    return pathToFileURL(realpathSync(lance)).href === adresseModule
  } catch {
    return false
  }
}

if (estLeProgramme(import.meta.url)) main()
