import { devinerType } from './discovery'
import { uid } from './ids'
import type { Diagram, LinkKind, NetLink, NetNode } from '../types'

/**
 * Relevé par le serveur : rapprocher ce que les équipements ont répondu du schéma ouvert.
 *
 * Le serveur rapporte une fiche neutre par équipement (voir `netschema-server/src/snmp`).
 * Ce module en tire, pour chaque équipement et chaque liaison, **la liste des champs qui
 * changeraient** — c'est ce que l'écran montre avant d'appliquer — puis le schéma résultant.
 *
 * Trois règles :
 *
 * - ce qui est **lu** fait foi : un port, un débit, un VLAN lus sur l'équipement remplacent
 *   ce qui était saisi ;
 * - ce qui n'est **pas lu** n'est jamais touché : site, baie, garantie, notes, tracé des
 *   liaisons, position sur le plan ;
 * - rien n'est **supprimé** : un équipement ou une liaison que le relevé ne voit pas reste
 *   en place. Un relevé partiel ne doit pas pouvoir vider un schéma.
 */

// ─── Ce que le serveur renvoie ───────────────────────────────────────────────

export interface InterfaceLue {
  index: number
  nom: string
  description?: string
  type?: number
  mtu?: number
  debitMbps?: number
  active: boolean
  ouverte: boolean
  adresses: string[]
  mode?: 'access' | 'trunk'
  vlans?: string
  vlanNatif?: string
  agregat?: string
  vrf?: string
  routage?: 'ospf'
}

export interface VoisinLu {
  portLocal: string
  nom: string
  portDistant?: string
  description?: string
  adresse?: string
  capacites?: string
  protocole: 'lldp' | 'cdp'
}

export interface EquipementLu {
  adresse: string
  nom: string
  description: string
  objet: string
  emplacement?: string
  modele?: string
  serie?: string
  constructeur?: string
  interfaces: InterfaceLue[]
  voisins: VoisinLu[]
  adressesVirtuelles: string[]
  pairsBgp: string[]
  vpc?: { domaine: number; lienPairs?: string }
  lacunes: string[]
}

export type EtatLigne = 'attente' | 'cours' | 'lu' | 'non-interroge' | 'muet' | 'acces' | 'erreur'

export interface LigneReleve {
  cle: string
  nom: string
  adresse?: string
  trouvePar: string
  liaisons: number
  annonces?: number
  etat: EtatLigne
  motif?: 'seuil' | 'perimetre' | 'sans-adresse' | 'limite' | 'annule'
  acces?: string
  message?: string
  annonce?: { description?: string; capacites?: string }
  equipement?: EquipementLu
}

export interface LiaisonLue {
  de: string
  portDe: string
  vers: string
  portVers?: string
}

export interface Releve {
  id: string
  etat: 'cours' | 'fini' | 'annule'
  seuil: number
  lignes: LigneReleve[]
  liaisons: LiaisonLue[]
}

// ─── Petits outils ───────────────────────────────────────────────────────────

const cle = (nom: string) => nom.trim().toLowerCase().split('.')[0] ?? ''

/** Forme courte d'un nom de port : « Ethernet1/49 » et « Eth1/49 » désignent le même. */
export function portCourt(port: string | undefined): string {
  const m = (port ?? '').trim().toLowerCase().match(/^([a-z-]*)[\s-]*(\d.*)?$/)
  if (!m) return (port ?? '').trim().toLowerCase()
  const lettres = (m[1] ?? '').replace(/-/g, '')
  return `${/^port?channel|^po$/.test(lettres) ? 'po' : lettres.slice(0, 2)}${m[2] ?? ''}`
}

/** « 10 Gb/s », « 100 Mb/s » : l'écriture des débits dans toute l'application. */
export function debitLisible(mbps: number | undefined): string | undefined {
  if (!mbps || mbps <= 0) return undefined
  return mbps >= 1000 ? `${Number((mbps / 1000).toFixed(1))} Gb/s` : `${mbps} Mb/s`
}

/** Réseau « 10.20.255.0/30 » d'une adresse « 10.20.255.1/30 ». */
export function reseauDe(adresse: string): string | undefined {
  const [ip, bits] = adresse.split('/')
  const prefixe = Number(bits)
  const octets = (ip ?? '').split('.').map(Number)
  if (octets.length !== 4 || !Number.isInteger(prefixe) || prefixe < 0 || prefixe > 32) return undefined
  const n = octets.reduce((total, o) => total * 256 + o, 0)
  const taille = 2 ** (32 - prefixe)
  const base = Math.floor(n / taille) * taille
  return `${[24, 16, 8, 0].map((d) => Math.floor(base / 2 ** d) % 256).join('.')}/${prefixe}`
}

/** Constructeur d'après le numéro d'entreprise du sysObjectID (1.3.6.1.4.1.<numéro>…). */
const ENTREPRISES: Record<string, string> = {
  '9': 'Cisco', '11': 'HPE', '318': 'APC', '674': 'Dell', '2011': 'Huawei', '2544': 'Adtran', '2636': 'Juniper',
  '3375': 'F5', '6027': 'Dell', '6876': 'VMware', '8741': 'SonicWall', '11129': 'Google', '12356': 'Fortinet',
  '14823': 'Aruba', '14988': 'MikroTik', '25461': 'Palo Alto Networks', '25506': 'H3C', '30065': 'Arista',
  '41112': 'Ubiquiti', '41263': 'Nutanix', '47196': 'Aruba', '789': 'NetApp', '1916': 'Extreme Networks',
  '2620': 'Check Point', '11256': 'Stormshield', '6486': 'Alcatel-Lucent Enterprise', '534': 'Eaton',
}

function constructeurDe(equipement: EquipementLu): string | undefined {
  if (equipement.constructeur) return equipement.constructeur
  return ENTREPRISES[equipement.objet.match(/^1\.3\.6\.1\.4\.1\.(\d+)/)?.[1] ?? '']
}

// ─── Plan de fusion ──────────────────────────────────────────────────────────

export interface Champ {
  /** Nom du champ dans le schéma. */
  champ: string
  libelle: string
  avant?: string
  apres: string
}

export interface ChangementNoeud {
  nom: string
  cree: boolean
  /** Faux : l'équipement n'a pas été lu, il n'est connu que par ce que ses voisins annoncent. */
  interroge: boolean
  apres: NetNode
  champs: Champ[]
}

export interface ChangementLien {
  de: string
  vers: string
  cree: boolean
  apres: NetLink
  champs: Champ[]
}

export interface PlanReleve {
  noeuds: ChangementNoeud[]
  liens: ChangementLien[]
}

const LIBELLES: Record<string, string> = {
  name: 'Nom', kind: 'Type', model: 'Modèle', vendor: 'Constructeur', serial: 'Numéro de série', ip: 'Adresse IP',
  vip: 'Adresse virtuelle', cluster: 'Grappe', haTech: 'Mécanisme de haute disponibilité', role: 'Rôle dans la grappe',
  portA: 'Port (départ)', portB: 'Port (arrivée)', speed: 'Débit', modeA: 'Mode (départ)', modeB: 'Mode (arrivée)',
  vlansA: 'VLAN (départ)', vlansB: 'VLAN (arrivée)', nativeVlanA: 'VLAN natif (départ)', nativeVlanB: 'VLAN natif (arrivée)',
  lagA: 'Agrégat (départ)', lagB: 'Agrégat (arrivée)', mtu: 'MTU', subnet: 'Sous-réseau', ipA: 'Adresse IP (départ)',
  ipB: 'Adresse IP (arrivée)', vrf: 'VRF', routing: 'Protocole de routage', kind_lien: 'Nature',
}

/** Champs d'un équipement qu'aucune requête ne fournit : ils restent à saisir. */
export const CHAMPS_A_SAISIR = ['Site', 'Zone', 'Baie et position', "Date d'achat, fin de garantie", "Numéro d'immobilisation, responsable"]
/** Champs d'une liaison que SNMP ne fournit pas de façon fiable. */
export const CHAMPS_LIEN_NON_LUS = ['Mode LACP', 'Rôle spanning-tree']

/** Pose les valeurs lues sur une copie, et note ce qui change. Une valeur non lue ne touche à rien. */
function poser<T extends object>(avant: T | undefined, base: T, lues: Partial<T>, libelles = LIBELLES): { apres: T; champs: Champ[] } {
  const apres = { ...base }
  const champs: Champ[] = []
  for (const [champ, valeur] of Object.entries(lues) as [keyof T & string, T[keyof T]][]) {
    if (valeur === undefined || valeur === null || valeur === '') continue
    const ancien = avant?.[champ]
    if (ancien === valeur) continue
    ;(apres as Record<string, unknown>)[champ] = valeur
    champs.push({ champ, libelle: libelles[champ] ?? champ, avant: ancien === undefined || ancien === '' ? undefined : String(ancien), apres: String(valeur) })
  }
  return { apres, champs }
}

function interfaceDe(equipement: EquipementLu | undefined, port: string | undefined): InterfaceLue | undefined {
  if (!equipement || !port) return undefined
  const court = portCourt(port)
  return equipement.interfaces.find((i) => i.nom === port) ?? equipement.interfaces.find((i) => portCourt(i.nom) === court)
}

export function planifier(diagram: Diagram, releve: Pick<Releve, 'lignes' | 'liaisons'>): PlanReleve {
  const parNom = new Map(diagram.nodes.map((n) => [cle(n.name), n]))
  const parIp = new Map(diagram.nodes.filter((n) => n.ip).map((n) => [n.ip!.trim(), n]))
  const noeuds: ChangementNoeud[] = []
  /** Nœud (existant ou à créer) de chaque équipement du relevé, par nom court. */
  const idDe = new Map<string, string>()
  const lus = new Map<string, EquipementLu>()

  for (const ligne of releve.lignes) {
    const e = ligne.equipement
    // Une adresse de départ restée muette n'a pas de nom : il n'y a rien à poser.
    if (!e && (ligne.trouvePar === 'départ' || ligne.etat === 'attente' || ligne.etat === 'cours')) continue
    const adresses = e ? [e.adresse, ...e.interfaces.flatMap((i) => i.adresses.map((a) => a.split('/')[0] ?? ''))] : ligne.adresse ? [ligne.adresse] : []
    const existant = parNom.get(cle(ligne.nom)) ?? adresses.map((a) => parIp.get(a)).find(Boolean)
    const description = e ? [e.modele, e.description].filter(Boolean).join(' ') : ligne.annonce?.description
    const base: NetNode = existant ?? { id: uid('n'), kind: devinerType(description, ligne.annonce?.capacites), name: ligne.nom, x: 0, y: 0 }
    const garderIp = existant?.ip !== undefined && adresses.includes(existant.ip.trim())
    const lues: Partial<NetNode> = e
      ? {
          model: e.modele ?? (existant?.model ? undefined : e.description.split(/[\r\n,]/)[0]?.slice(0, 60)),
          vendor: constructeurDe(e),
          serial: e.serie,
          ip: garderIp ? undefined : e.adresse,
          vip: e.adressesVirtuelles[0],
          ...(e.vpc ? { cluster: existant?.cluster ?? `vPC-${e.vpc.domaine}`, haTech: 'vpc', role: 'active-active' as const } : {}),
        }
      : { ip: garderIp ? undefined : ligne.adresse, model: existant?.model ? undefined : ligne.annonce?.description?.split(/[\r\n,]/)[0]?.slice(0, 60) }
    const { apres, champs } = poser(existant, base, lues)
    if (!existant) {
      champs.unshift({ champ: 'name', libelle: LIBELLES.name ?? 'Nom', apres: apres.name }, { champ: 'kind', libelle: LIBELLES.kind ?? 'Type', apres: apres.kind })
    }
    idDe.set(cle(ligne.nom), apres.id)
    if (e) lus.set(cle(ligne.nom), e)
    if (!existant || champs.length > 0) noeuds.push({ nom: apres.name, cree: !existant, interroge: Boolean(e), apres, champs })
  }

  const liens: ChangementLien[] = []
  const pris = new Set<string>()
  for (const liaison of releve.liaisons) {
    const de = idDe.get(cle(liaison.de))
    const vers = idDe.get(cle(liaison.vers))
    if (!de || !vers || de === vers) continue
    const entre = diagram.links.filter((l) => !pris.has(l.id) && ((l.from === de && l.to === vers) || (l.from === vers && l.to === de)))
    const memePort = (l: NetLink) => {
      const [a, b] = l.from === de ? [l.portA, l.portB] : [l.portB, l.portA]
      return (a !== undefined && portCourt(a) === portCourt(liaison.portDe)) || (b !== undefined && liaison.portVers !== undefined && portCourt(b) === portCourt(liaison.portVers))
    }
    // La liaison déjà tracée sur ces ports ; à défaut, une liaison entre les deux équipements
    // dont les ports n'ont pas encore été renseignés.
    const existant = entre.find(memePort) ?? entre.find((l) => !l.portA && !l.portB)
    if (existant) pris.add(existant.id)

    const [ifDe, ifVers] = [interfaceDe(lus.get(cle(liaison.de)), liaison.portDe), interfaceDe(lus.get(cle(liaison.vers)), liaison.portVers)]
    const cote = (i: InterfaceLue | undefined, port: string | undefined) => ({
      port: i?.nom ?? port, mode: i?.mode, vlans: i?.vlans, natif: i?.vlanNatif, agregat: i?.agregat, ip: i?.adresses[0],
    })
    // Les champs « départ » et « arrivée » suivent le sens de la liaison déjà tracée.
    const inverse = existant !== undefined && existant.from !== de
    const [a, b] = inverse ? [cote(ifVers, liaison.portVers), cote(ifDe, liaison.portDe)] : [cote(ifDe, liaison.portDe), cote(ifVers, liaison.portVers)]
    const debits = [ifDe?.debitMbps, ifVers?.debitMbps].filter((d): d is number => d !== undefined)
    const mtus = [ifDe?.mtu, ifVers?.mtu].filter((m): m is number => m !== undefined)
    const ipA = a.ip?.split('/')[0]
    const ipB = b.ip?.split('/')[0]
    const pairBgp = [[lus.get(cle(liaison.de)), ifVers], [lus.get(cle(liaison.vers)), ifDe]]
      .some(([e, i]) => (e as EquipementLu | undefined)?.pairsBgp.some((p) => (i as InterfaceLue | undefined)?.adresses.some((x) => x.split('/')[0] === p)))
    const trunk = a.mode === 'trunk' || b.mode === 'trunk'
    const base: NetLink = existant ?? { id: uid('l'), from: de, to: vers, kind: (trunk ? 'trunk' : 'ethernet') as LinkKind }
    const { apres, champs } = poser(existant, base, {
      portA: a.port, portB: b.port,
      speed: debitLisible(debits.length ? Math.min(...debits) : undefined),
      modeA: a.mode, modeB: b.mode, vlansA: a.vlans, vlansB: b.vlans, nativeVlanA: a.natif, nativeVlanB: b.natif,
      lagA: a.agregat, lagB: b.agregat,
      mtu: mtus.length ? Math.min(...mtus) : undefined,
      subnet: (a.ip && reseauDe(a.ip)) || (b.ip && reseauDe(b.ip)) || undefined,
      ipA, ipB,
      vrf: ifDe?.vrf ?? ifVers?.vrf,
      routing: pairBgp ? 'bgp' : ifDe?.routage ?? ifVers?.routage,
    })
    if (!existant || champs.length > 0) liens.push({ de: liaison.de, vers: liaison.vers, cree: !existant, apres, champs })
  }
  return { noeuds, liens }
}

/**
 * Pose le plan sur le schéma. Les équipements déjà placés ne bougent pas ; les nouveaux sont
 * posés sous l'équipement auquel ils sont reliés, pour ne pas atterrir en tas dans un coin.
 */
export function appliquer(diagram: Diagram, plan: PlanReleve): Diagram {
  const remplaces = new Map(plan.noeuds.filter((n) => !n.cree).map((n) => [n.apres.id, n.apres]))
  const nodes = diagram.nodes.map((n) => remplaces.get(n.id) ?? n)
  const nouveaux = plan.noeuds.filter((n) => n.cree).map((n) => ({ ...n.apres }))
  const liensRemplaces = new Map(plan.liens.filter((l) => !l.cree).map((l) => [l.apres.id, l.apres]))
  const links = [...diagram.links.map((l) => liensRemplaces.get(l.id) ?? l), ...plan.liens.filter((l) => l.cree).map((l) => l.apres)]

  if (diagram.nodes.length > 0 && nouveaux.length > 0) {
    const places = new Map(nodes.map((n) => [n.id, n]))
    const enfants = new Map<string, number>()
    const droite = Math.max(...nodes.map((n) => n.x)) + 220
    let reste = [...nouveaux]
    let orphelins = 0
    for (let tour = 0; reste.length > 0 && tour <= nouveaux.length; tour += 1) {
      const suivant: NetNode[] = []
      for (const noeud of reste) {
        const lien = links.find((l) => (l.from === noeud.id && places.has(l.to)) || (l.to === noeud.id && places.has(l.from)))
        const parent = lien ? places.get(lien.from === noeud.id ? lien.to : lien.from) : undefined
        if (!parent) {
          suivant.push(noeud)
          continue
        }
        // En éventail sous le parent : 0, +1, −1, +2, −2… en sautant les places déjà prises,
        // pour ne jamais poser un équipement sur un autre.
        let rang = enfants.get(parent.id) ?? 0
        const y = parent.y + 150
        const place = (r: number) => parent.x + (r === 0 ? 0 : (r % 2 === 1 ? 1 : -1) * Math.ceil(r / 2)) * 170
        const prise = (x: number) => [...places.values()].some((autre) => Math.abs(autre.x - x) < 160 && Math.abs(autre.y - y) < 90)
        while (rang < 400 && prise(place(rang))) rang += 1
        enfants.set(parent.id, rang + 1)
        noeud.x = place(rang)
        noeud.y = y
        places.set(noeud.id, noeud)
      }
      if (suivant.length === reste.length) {
        // Reliés à rien de placé : rangés en colonne à droite du plan.
        for (const noeud of suivant) {
          noeud.x = droite
          noeud.y = (nodes[0]?.y ?? 0) + orphelins * 120
          orphelins += 1
          places.set(noeud.id, noeud)
        }
        break
      }
      reste = suivant
    }
  }
  return { ...diagram, nodes: [...nodes, ...nouveaux], links }
}

export function resumer(plan: PlanReleve): { crees: number; modifies: number; liensCrees: number; liensModifies: number } {
  return {
    crees: plan.noeuds.filter((n) => n.cree).length,
    modifies: plan.noeuds.filter((n) => !n.cree).length,
    liensCrees: plan.liens.filter((l) => l.cree).length,
    liensModifies: plan.liens.filter((l) => !l.cree).length,
  }
}
