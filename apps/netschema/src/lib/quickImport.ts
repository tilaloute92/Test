import { hasDevice, LINKS, searchDevices } from './catalog'
import { uid } from './ids'
import { suggestLinkKind } from './linkRules'
import { trouverMecanisme } from './haTech'
import { analyserVlans } from './vlanImport'
import { possede, table } from './tables'
import type { Diagram, HaRole, LinkKind, NetLink, NetNode, VlanDef } from '../types'

export interface ImportResult {
  /** Équipements créés par l'import. */
  nodes: NetNode[]
  /** Copies modifiées d'équipements déjà présents (jamais mutés sur place). */
  updates: NetNode[]
  links: NetLink[]
  /** Plan d'adressage repris dans le même collage. */
  vlans: VlanDef[]
  warnings: string[]
}

const ROLE_WORDS: Record<string, HaRole> = table({
  actif: 'active',
  active: 'active',
  maitre: 'active',
  passif: 'passive',
  passive: 'passive',
  secours: 'passive',
  'actif-actif': 'active-active',
  'active-active': 'active-active',
  aa: 'active-active',
  temoin: 'witness',
  quorum: 'witness',
  witness: 'witness',
})

const LINK_WORDS: Record<string, LinkKind> = table({
  cuivre: 'ethernet',
  ethernet: 'ethernet',
  rj45: 'ethernet',
  fibre: 'fiber',
  fiber: 'fiber',
  optique: 'fiber',
  trunk: 'trunk',
  lacp: 'trunk',
  agregat: 'trunk',
  stack: 'stack',
  mlag: 'stack',
  vss: 'stack',
  wan: 'wan',
  mpls: 'wan',
  vpn: 'vpn',
  tunnel: 'vpn',
  wifi: 'wireless',
  'sans-fil': 'wireless',
  overlay: 'overlay',
  vxlan: 'overlay',
  sdwan: 'overlay',
  heartbeat: 'heartbeat',
  ha: 'heartbeat',
  battement: 'heartbeat',
  replication: 'replication',
  synchro: 'replication',
  oob: 'oob',
  admin: 'oob',
  power: 'power',
  elec: 'power',
  alim: 'power',
})

const STP_WORDS: Record<string, 'root' | 'designated' | 'alternate' | 'blocking' | 'edge'> = table({
  root: 'root',
  racine: 'root',
  designated: 'designated',
  designe: 'designated',
  alternate: 'alternate',
  alternatif: 'alternate',
  blocking: 'blocking',
  bloquant: 'blocking',
  edge: 'edge',
})

const ROUTING_WORDS: Record<string, 'static' | 'ospf' | 'bgp' | 'eigrp' | 'is-is' | 'rip'> = table({
  static: 'static',
  statique: 'static',
  ospf: 'ospf',
  bgp: 'bgp',
  eigrp: 'eigrp',
  isis: 'is-is',
  'is-is': 'is-is',
  rip: 'rip',
})

const NAME_HINTS: { pattern: RegExp; kind: string }[] = [
  { pattern: /^(olt|gpon)/i, kind: 'olt' },
  { pattern: /^(ont|onu)/i, kind: 'ont' },
  { pattern: /^(spl|splitter|coupleur)/i, kind: 'optical-splitter' },
  { pattern: /^(odf|tiroir)/i, kind: 'odf' },
  { pattern: /^(nid|demarc|démarc)/i, kind: 'nid' },
  { pattern: /^(wlc|ctrl-?wifi|controleur|contrôleur)/i, kind: 'wlan-controller' },
  { pattern: /^(fc|sw-?fc|sansw)/i, kind: 'san-switch' },
  { pattern: /^(pp|patch|brassage)/i, kind: 'patch-panel' },
  { pattern: /^(ipbx|pbx)/i, kind: 'ipbx' },
  { pattern: /^(fw|pare-?feu|ngfw)/i, kind: 'firewall' },
  { pattern: /^(rtr|rout)/i, kind: 'router' },
  { pattern: /^(sw-?core|core)/i, kind: 'core-switch' },
  { pattern: /^(sw-?dist|dist)/i, kind: 'switch' },
  { pattern: /^(sw-?acc|acc)/i, kind: 'access-switch' },
  { pattern: /^(sw|switch)/i, kind: 'switch' },
  { pattern: /^(spine)/i, kind: 'spine' },
  { pattern: /^(leaf|tor)/i, kind: 'leaf' },
  { pattern: /^(ap|wifi|borne)/i, kind: 'wifi7' },
  { pattern: /^(lb|vip)/i, kind: 'loadbalancer' },
  { pattern: /^(esxi|hv|hyper)/i, kind: 'hypervisor' },
  { pattern: /^(san|nas|baie)/i, kind: 'storage' },
  { pattern: /^(bkp|backup|sauv)/i, kind: 'backup' },
  { pattern: /^(k8s|kube)/i, kind: 'k8s-cluster' },
  { pattern: /^(pc|poste)/i, kind: 'workstation' },
  { pattern: /^(ups|onduleur)/i, kind: 'ups' },
]

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
}

/** Devine le type d'un équipement d'après son nom, à la façon des conventions de nommage. */
export function guessKind(name: string): string {
  for (const hint of NAME_HINTS) if (hint.pattern.test(name.trim())) return hint.kind
  return 'server'
}

function resolveKind(raw: string | undefined, name: string): { kind: string; guessed: boolean } {
  if (!raw || !raw.trim()) return { kind: guessKind(name), guessed: true }
  const value = raw.trim()
  if (hasDevice(value)) return { kind: value, guessed: false }
  const found = searchDevices(value)[0]
  if (found) return { kind: found.id, guessed: false }
  return { kind: guessKind(name), guessed: true }
}

/**
 * Import rapide par collage de texte : une ligne par équipement, une ligne par liaison.
 *
 *   SW-CORE-01 ; switch cœur ; ip=10.10.0.11 ; zone=Datacenter ; cluster=CORE-MLAG ; role=actif
 *   FW-01 -> SW-CORE-01 : fibre 10 Gb/s
 *   FW-02 -> SW-CORE-02 : fibre ! secours
 *
 * Le type accepte l'identifiant, le libellé ou un synonyme (« k8s », « waf », « pare-feu ») ;
 * s'il est absent, il est deviné d'après le nom. Un équipement cité dans une liaison sans
 * avoir été déclaré est créé automatiquement.
 */
/** Longueur au-delà de laquelle une ligne collée n'est plus analysée. */
const MAX_LIGNE = 2000

export function parseQuickImport(text: string, existing?: Diagram): ImportResult {
  const warnings: string[] = []
  const nodes: NetNode[] = []
  const links: NetLink[] = []

  // Un équipement déjà présent est retrouvé par son nom : réimporter une liste enrichie
  // met à jour les fiches au lieu de créer des doublons. On travaille sur des copies,
  // pour ne jamais modifier le schéma courant sous les pieds de l'historique.
  const knownByName = new Map<string, NetNode>()
  for (const node of existing?.nodes ?? []) knownByName.set(normalize(node.name), node)
  const working = new Map<string, NetNode>()
  const updates = new Map<string, NetNode>()

  const ensureNode = (rawName: string, kind?: string): NetNode => {
    const name = rawName.trim()
    const key = normalize(name)
    const active = working.get(key)
    if (active) return active
    const known = knownByName.get(key)
    if (known) {
      const copy = { ...known }
      working.set(key, copy)
      updates.set(copy.id, copy)
      return copy
    }
    const resolved = resolveKind(kind, name)
    const node: NetNode = { id: uid('n'), kind: resolved.kind, name, x: 0, y: 0 }
    working.set(key, node)
    nodes.push(node)
    return node
  }

  const existingPairs = new Set(
    (existing?.links ?? []).map((link) => [link.from, link.to].sort().join('~') + `|${link.kind}`),
  )

  const vlans: VlanDef[] = []

  const lines = text.split(/\r?\n/)
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    const where = `ligne ${index + 1}`
    // Aucune ligne d'inventaire n'approche cette longueur ; au-delà, c'est autre chose qu'une
    // liste, et l'analyser coûterait un temps qui croît comme le carré de sa taille.
    if (line.length > MAX_LIGNE) {
      warnings.push(`${where} : ligne trop longue (${line.length} caractères), ignorée.`)
      continue
    }

    /*
      Plan d'adressage dans le même collage : « vlan 20 ; Bureautique ; 10.10.20.0/24 ;
      10.10.20.254 ». Un plan VLAN et une liste d'équipements arrivent souvent ensemble, et
      les séparer en deux imports n'apporte rien à personne.
    */
    const vlanMatch = line.match(/^vlans?\s+(.+)$/i)
    if (vlanMatch) {
      const lus = analyserVlans(vlanMatch[1].replace(/\s*;\s*/g, ';')).vlans
      if (lus.length === 0) {
        warnings.push(`${where} : numéro de VLAN illisible, ligne ignorée.`)
      } else {
        vlans.push(...lus)
      }
      continue
    }

    const linkMatch = line.match(/^(.+?)\s*(?:->|-->|--|→)\s*([^:]+)(?::(.*))?$/)
    if (linkMatch) {
      const from = ensureNode(linkMatch[1])
      const to = ensureNode(linkMatch[2])
      if (from.id === to.id) {
        warnings.push(`${where} : une liaison ne peut pas boucler sur le même équipement.`)
        continue
      }
      const rest = (linkMatch[3] ?? '').trim()
      let kind: LinkKind | undefined
      const labelWords: string[] = []
      let redundant = false
      const extra: Partial<NetLink> = {}
      for (const word of rest.split(/\s+/).filter(Boolean)) {
        // Champs de niveau 1/2/3 : vlans=10,20 mode=trunk mtu=9000 lag=Po1 subnet=10.0.0.0/30
        const pair = word.match(/^([a-zA-Zé]+)=(.+)$/)
        if (pair) {
          const field = normalize(pair[1])
          const value = pair[2]
          if (field === 'vlan' || field === 'vlans') extra.vlans = value
          else if (field === 'mode') extra.mode = normalize(value) === 'trunk' ? 'trunk' : 'access'
          else if (field === 'natif' || field === 'native') extra.nativeVlan = value
          else if (field === 'lag' || field === 'po' || field === 'agregat') extra.lag = value
          else if (field === 'lacp') {
            const mode = value.toLowerCase()
            extra.lacp = mode.startsWith('act')
              ? 'active'
              : mode.startsWith('pass')
                ? 'passive'
                : mode.startsWith('stat') || mode === 'on'
                  ? 'static'
                  : undefined
          }
          else if (field === 'mtu') extra.mtu = Number(value) || undefined
          else if (field === 'stp') extra.stp = STP_WORDS[normalize(value)]
          else if (field === 'subnet' || field === 'reseau' || field === 'sousreseau') extra.subnet = value
          else if (field === 'ipa') extra.ipA = value
          else if (field === 'ipb') extra.ipB = value
          else if (field === 'vrf') extra.vrf = value
          else if (field === 'routage' || field === 'routing') extra.routing = ROUTING_WORDS[normalize(value)]
          else if (field === 'porta') extra.portA = value
          else if (field === 'portb') extra.portB = value
          else if (field === 'debit' || field === 'speed') extra.speed = value
          else warnings.push(`${where} : champ « ${pair[1]} » ignoré.`)
          continue
        }
        const token = normalize(word.replace(/^!/, ''))
        if (word.startsWith('!') || token === 'secours' || token === 'backup') {
          redundant = true
          if (token === 'secours' || token === 'backup') continue
        }
        // Tables sans prototype et clés propres : « constructor » n'est pas un type de liaison.
        if (!kind && token in LINK_WORDS) kind = LINK_WORDS[token]
        else if (possede(LINKS, token)) kind = token as LinkKind
        else labelWords.push(word)
      }
      const resolvedKind = kind ?? suggestLinkKind(from, to)
      /*
        Deux lignes strictement identiques sont un doublon ; deux brins d'un même
        port-channel n'en sont pas. La signature retient donc aussi le nom de l'agrégat et
        les ports — c'est ce qui distingue un faisceau d'une ligne recopiée deux fois.
      */
      const signature = [
        [from.id, to.id].sort().join('~'),
        resolvedKind,
        extra.lag ?? '',
        extra.portA ?? '',
        extra.portB ?? '',
      ].join('|')
      if (existingPairs.has(signature)) continue
      existingPairs.add(signature)
      links.push({
        id: uid('l'),
        from: from.id,
        to: to.id,
        kind: resolvedKind,
        label: labelWords.join(' ') || undefined,
        redundant: redundant || undefined,
        ...extra,
      })
      continue
    }

    const parts = line.split(/\s*;\s*/)
    const name = parts[0]?.trim()
    if (!name) continue
    const typeField = parts[1] && !parts[1].includes('=') ? parts[1] : undefined
    const node = ensureNode(name, typeField)
    if (typeField) {
      const resolved = resolveKind(typeField, name)
      if (resolved.guessed) {
        warnings.push(`${where} : type « ${typeField.trim()} » inconnu, « ${resolved.kind} » utilisé.`)
      }
      node.kind = resolved.kind
    }

    for (const part of parts.slice(typeField ? 2 : 1)) {
      const [rawKey, ...valueParts] = part.split('=')
      const key = normalize(rawKey ?? '')
      const value = valueParts.join('=').trim()
      if (!value) continue
      switch (key) {
        case 'ip':
          node.ip = value
          break
        case 'vlan':
          node.vlan = value
          break
        case 'zone':
          node.zone = value
          break
        case 'site':
          node.site = value
          break
        case 'cluster':
        case 'grappe':
          node.cluster = value
          break
        case 'vip':
          node.vip = value
          break
        case 'modele':
        case 'model':
          node.model = value
          break
        case 'role':
          /*
            « actif / actif » est la graphie de l'interface et du dossier : la barre oblique
            doit être acceptée au même titre que le tiret, avec ou sans espaces autour.
          */
          node.role = ROLE_WORDS[normalize(value).replace(/[/-]+/g, '-')] ?? undefined
          if (!node.role) warnings.push(`${where} : rôle « ${value} » inconnu.`)
          break
        case 'bascule':
        case 'hatech':
        case 'mecanisme':
        case 'ha': {
          // « bascule=vss », « bascule=StackWise Virtual », « bascule=stackwise-virtual ».
          const mecanisme = trouverMecanisme(value)
          if (mecanisme) node.haTech = mecanisme.id
          else warnings.push(`${where} : mécanisme de bascule « ${value} » inconnu.`)
          break
        }
        case 'couche':
        case 'rang':
        case 'layer':
        case 'rank': {
          /*
            La couche que l'inspecteur permet déjà de forcer. Un switch d'interconnexion entre
            le pare-feu et le cœur est un cas courant : sans cela, il tombe en distribution,
            sous le cœur qu'il dessert, et le schéma se lit à l'envers.
          */
          const rang = Number(value)
          if (Number.isInteger(rang) && rang >= 0 && rang <= 8) node.rank = rang
          else warnings.push(`${where} : couche « ${value} » hors de l'échelle 0 à 8.`)
          break
        }
        case 'alim':
        case 'power':
          node.dualPower = /^(oui|yes|ab|a\/b|true|1)$/i.test(value)
          break
        case 'note':
        case 'notes':
          node.notes = value
          break
        default:
          warnings.push(`${where} : champ « ${rawKey?.trim()} » ignoré.`)
      }
    }
  }

  return { nodes, updates: [...updates.values()], links, vlans, warnings }
}

export const QUICK_IMPORT_EXAMPLE = `# Plan d'adressage : vlan numéro ; nom ; sous-réseau ; passerelle
vlan 10 ; Serveurs ; 10.10.0.0/24 ; 10.10.0.254
vlan 20 ; Bureautique ; 10.10.20.0/24 ; 10.10.20.254

# Équipements : nom ; type ; champs=valeur
RTR-EDGE-01 ; routeur ; ip=192.168.0.1 ; site=Siège ; zone=DMZ ; cluster=EDGE-VRRP ; role=actif ; vip=192.168.0.254
RTR-EDGE-02 ; routeur ; ip=192.168.0.2 ; site=Siège ; zone=DMZ ; cluster=EDGE-VRRP ; role=passif ; vip=192.168.0.254
FW-01 ; ngfw ; site=Siège ; zone=DMZ ; cluster=FW-HA ; role=actif ; alim=oui
SW-CORE-01 ; switch cœur ; site=Siège ; zone=Datacenter ; cluster=CORE-MLAG ; role=aa
K8S-PROD ; k8s ; site=Siège ; zone=Datacenter

# Liaisons : A -> B : type libellé (! = liaison de secours)
RTR-EDGE-01 -> FW-01 : fibre 10 Gb/s
RTR-EDGE-02 -> FW-01 : fibre !
FW-01 -> SW-CORE-01 : fibre
# Deux brins de même nom d'agrégat forment un port-channel, encerclé sur le schéma
SW-CORE-01 -> K8S-PROD : trunk vlans=100,110 mtu=9000 lag=Po1 lacp=actif porta=Te1/0/9
SW-CORE-02 -> K8S-PROD : trunk vlans=100,110 mtu=9000 lag=Po1 lacp=actif porta=Te1/0/9
FW-01 -> SW-CORE-01 : subnet=10.0.0.0/30 ipa=10.0.0.1 ipb=10.0.0.2 routage=ospf`
