import { ErreurSnmp, nombre, texte, type Valeur } from './client.ts'

/**
 * Tout ce qu'un équipement sait dire de lui-même en SNMP, rassemblé en une fiche neutre.
 *
 * Le serveur ne décide pas de ce qui s'inscrit sur le schéma : il rapporte ce qu'il a lu, et
 * c'est l'application qui rapproche ce relevé du schéma, sous les yeux de l'utilisateur.
 *
 * Les tables lues sont d'abord les tables **normalisées** (IF-MIB, IP-MIB, Q-BRIDGE-MIB,
 * LLDP-MIB, ENTITY-MIB…) : elles valent pour tous les constructeurs. Quelques tables Cisco
 * les complètent là où Cisco ne remplit pas les tables normalisées (VLAN, CDP, HSRP, vPC).
 * Une table absente n'est jamais une erreur — c'est le cas normal sur un parc hétérogène.
 */

export interface SourceSnmp {
  lire(oids: string[]): Promise<Valeur[]>
  parcourir(racine: string, max?: number): Promise<Valeur[]>
}

export interface InterfaceLue {
  index: number
  nom: string
  /** Libellé posé par l'exploitant sur le port (ifAlias). */
  description?: string
  /** Type IANA (6 = Ethernet, 24 = boucle locale, 53/161 = agrégat, 136 = interface VLAN…). */
  type?: number
  mtu?: number
  debitMbps?: number
  active: boolean
  /** Faux si le port est fermé par configuration. */
  ouverte: boolean
  /** Adresses portées, en notation « 10.0.0.1/24 ». */
  adresses: string[]
  mode?: 'access' | 'trunk'
  /** VLAN transportés : « 120 » en accès, « 110-140, 200 » sur un trunk. */
  vlans?: string
  vlanNatif?: string
  /** Nom de l'agrégat dont le port est un brin. */
  agregat?: string
  vrf?: string
  routage?: 'ospf'
}

export interface VoisinLu {
  portLocal: string
  nom: string
  portDistant?: string
  /** Ce que le voisin dit de lui-même (modèle, système). */
  description?: string
  /** Adresse de gestion annoncée par le voisin. */
  adresse?: string
  /** Capacités annoncées : « bridge router »… */
  capacites?: string
  protocole: 'lldp' | 'cdp'
}

export interface EquipementLu {
  adresse: string
  nom: string
  description: string
  /** sysObjectID : identifie le constructeur et la gamme. */
  objet: string
  emplacement?: string
  modele?: string
  serie?: string
  constructeur?: string
  interfaces: InterfaceLue[]
  voisins: VoisinLu[]
  adressesVirtuelles: string[]
  /** Adresses des pairs BGP. */
  pairsBgp: string[]
  /** Domaine vPC et lien entre pairs, sur les Nexus. */
  vpc?: { domaine: number; lienPairs?: string }
  /** Tables qui n'ont pas pu être lues en entier. */
  lacunes: string[]
}

const O = {
  systeme: ['1.3.6.1.2.1.1.1.0', '1.3.6.1.2.1.1.2.0', '1.3.6.1.2.1.1.5.0', '1.3.6.1.2.1.1.6.0'],
  ifDescr: '1.3.6.1.2.1.2.2.1.2', ifType: '1.3.6.1.2.1.2.2.1.3', ifMtu: '1.3.6.1.2.1.2.2.1.4', ifSpeed: '1.3.6.1.2.1.2.2.1.5',
  ifAdmin: '1.3.6.1.2.1.2.2.1.7', ifOper: '1.3.6.1.2.1.2.2.1.8',
  ifName: '1.3.6.1.2.1.31.1.1.1.1', ifHighSpeed: '1.3.6.1.2.1.31.1.1.1.15', ifAlias: '1.3.6.1.2.1.31.1.1.1.18',
  pile: '1.3.6.1.2.1.31.1.2.1.3',
  ipIndex: '1.3.6.1.2.1.4.20.1.2', ipMasque: '1.3.6.1.2.1.4.20.1.3',
  entClasse: '1.3.6.1.2.1.47.1.1.1.1.5', entSerie: '1.3.6.1.2.1.47.1.1.1.1.11', entFabricant: '1.3.6.1.2.1.47.1.1.1.1.12', entModele: '1.3.6.1.2.1.47.1.1.1.1.13',
  pontPort: '1.3.6.1.2.1.17.1.4.1.2', pvid: '1.3.6.1.2.1.17.7.1.4.5.1.1',
  vlanSortie: '1.3.6.1.2.1.17.7.1.4.2.1.4', vlanSansMarque: '1.3.6.1.2.1.17.7.1.4.2.1.5',
  lldpDistant: '1.0.8802.1.1.2.1.4.1.1', lldpAdresses: '1.0.8802.1.1.2.1.4.2.1', lldpLocal: '1.0.8802.1.1.2.1.3.7.1',
  ospf: '1.3.6.1.2.1.14.7.1.1', bgp: '1.3.6.1.2.1.15.3.1.7', vrrp: '1.3.6.1.2.1.68.1.4.1.2', vrf: '1.3.6.1.2.1.10.166.11.1.2.1.1.5',
  // Cisco
  ciscoVlanAcces: '1.3.6.1.4.1.9.9.68.1.2.2.1.2', ciscoTrunkEtat: '1.3.6.1.4.1.9.9.46.1.6.1.1.14',
  ciscoTrunkNatif: '1.3.6.1.4.1.9.9.46.1.6.1.1.5', ciscoTrunkVlans: '1.3.6.1.4.1.9.9.46.1.6.1.1.4',
  cdp: '1.3.6.1.4.1.9.9.23.1.2.1.1', hsrp: '1.3.6.1.4.1.9.9.106.1.2.1.1.11', vpc: '1.3.6.1.4.1.9.9.807.1.1.1.1',
}

/** Une colonne de table, rangée par indice (la fin de l'OID). */
async function colonne(source: SourceSnmp, racine: string, lacunes: string[]): Promise<Map<string, Valeur>> {
  const lignes = new Map<string, Valeur>()
  try {
    for (const valeur of await source.parcourir(racine)) lignes.set(valeur.oid.slice(racine.length + 1), valeur)
  } catch (erreur) {
    // Un équipement devenu muet en cours de route arrête la lecture ; tout autre refus ne
    // concerne que cette table, et le reste du relevé garde sa valeur.
    if (erreur instanceof ErreurSnmp && erreur.motif === 'muet') throw erreur
    lacunes.push(racine)
  }
  return lignes
}

/** « 110-112, 120 » à partir d'une liste de numéros. */
export function enPlages(numeros: number[]): string {
  const tries = [...new Set(numeros)].sort((a, b) => a - b)
  const plages: string[] = []
  for (let i = 0; i < tries.length; ) {
    let j = i
    while (tries[j + 1] === (tries[j] ?? 0) + 1) j += 1
    plages.push(i === j ? String(tries[i]) : `${tries[i]}-${tries[j]}`)
    i = j + 1
  }
  return plages.join(', ')
}

/** Numéros des bits à 1 d'un champ de bits, le premier bit de poids fort portant `premier`. */
function bits(valeur: Valeur | undefined, premier: number): number[] {
  const numeros: number[] = []
  if (!valeur || !Buffer.isBuffer(valeur.valeur)) return numeros
  valeur.valeur.forEach((octet, rang) => {
    for (let bit = 0; bit < 8; bit += 1) if (octet & (0x80 >> bit)) numeros.push(rang * 8 + bit + premier)
  })
  return numeros
}

function prefixe(masque: string): number {
  return masque.split('.').reduce((total, octet) => total + (Number(octet) >>> 0).toString(2).replace(/0/g, '').length, 0)
}

const ressembleAUnPort = (v: string) => /[A-Za-z]/.test(v) && /\d/.test(v) && !/\s/.test(v) && !/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(v)

/** Le nom de port le plus parlant entre l'identifiant et la description annoncés. */
function portLisible(identifiant: string, description: string): string | undefined {
  if (ressembleAUnPort(identifiant)) return identifiant
  if (ressembleAUnPort(description)) return description
  return description || identifiant || undefined
}

const CAPACITES = ['other', 'repeater', 'bridge', 'wlan', 'router', 'phone', 'docsis', 'station']

/** Nom court : sans domaine, sans le numéro de série que CDP colle entre parenthèses. */
export function nomCourt(nom: string): string {
  const sansSerie = nom.replace(/\(.*\)\s*$/, '').trim()
  return /^\d+(\.\d+){3}$/.test(sansSerie) ? sansSerie : (sansSerie.split('.')[0] ?? sansSerie)
}

export async function lireEquipement(source: SourceSnmp, adresse: string): Promise<EquipementLu> {
  const lacunes: string[] = []
  const [descr, objet, nom, lieu] = await source.lire(O.systeme)
  const col = (racine: string) => colonne(source, racine, lacunes)

  // ─── Interfaces ────────────────────────────────────────────────────────────
  const ifDescr = await col(O.ifDescr)
  const ifName = await col(O.ifName)
  const [ifType, ifMtu, ifSpeed, ifAdmin, ifOper, ifHigh, ifAlias] = [
    await col(O.ifType), await col(O.ifMtu), await col(O.ifSpeed), await col(O.ifAdmin), await col(O.ifOper), await col(O.ifHighSpeed), await col(O.ifAlias),
  ]
  const interfaces = new Map<number, InterfaceLue>()
  for (const indice of new Set([...ifDescr.keys(), ...ifName.keys()])) {
    const index = Number(indice)
    const haut = nombre(ifHigh.get(indice))
    const bas = nombre(ifSpeed.get(indice))
    const debit = haut && haut > 0 ? haut : bas && bas > 0 && bas < 4_294_967_295 ? Math.round(bas / 1_000_000) : undefined
    interfaces.set(index, {
      index,
      nom: texte(ifName.get(indice)) || texte(ifDescr.get(indice)) || `ifIndex ${index}`,
      description: texte(ifAlias.get(indice)) || undefined,
      type: nombre(ifType.get(indice)),
      mtu: nombre(ifMtu.get(indice)) || undefined,
      debitMbps: debit || undefined,
      active: nombre(ifOper.get(indice)) === 1,
      ouverte: nombre(ifAdmin.get(indice)) !== 2,
      adresses: [],
    })
  }
  const parNom = new Map<string, InterfaceLue>()
  for (const [indice, valeur] of ifDescr) {
    const interfaceLue = interfaces.get(Number(indice))
    if (interfaceLue) parNom.set(texte(valeur).toLowerCase(), interfaceLue)
  }
  for (const interfaceLue of interfaces.values()) parNom.set(interfaceLue.nom.toLowerCase(), interfaceLue)

  // ─── Adresses ──────────────────────────────────────────────────────────────
  const ipMasque = await col(O.ipMasque)
  for (const [ip, valeur] of await col(O.ipIndex)) {
    const interfaceLue = interfaces.get(nombre(valeur) ?? -1)
    if (!interfaceLue || ip.startsWith('127.')) continue
    const masque = texte(ipMasque.get(ip))
    interfaceLue.adresses.push(masque ? `${ip}/${prefixe(masque)}` : ip)
  }

  // ─── Agrégats : la pile des interfaces dit quels ports sont rangés sous un autre ───
  for (const indice of (await col(O.pile)).keys()) {
    const [dessus, dessous] = indice.split('.').map(Number)
    const haut = interfaces.get(dessus ?? 0)
    const bas = interfaces.get(dessous ?? 0)
    if (haut && bas && (haut.type === 161 || haut.type === 53) && bas.type === 6) bas.agregat = haut.nom
  }

  // ─── VLAN : table normalisée d'abord, tables Cisco à défaut ────────────────
  const portVersIndex = new Map<number, number>()
  for (const [port, valeur] of await col(O.pontPort)) portVersIndex.set(Number(port), nombre(valeur) ?? -1)
  const sortie = await col(O.vlanSortie)
  if (sortie.size > 0) {
    const sansMarque = await col(O.vlanSansMarque)
    const pvid = await col(O.pvid)
    const marques = new Map<number, number[]>()
    const natifs = new Map<number, number[]>()
    for (const [indice, valeur] of sortie) {
      const vlan = Number(indice.split('.').pop())
      const nus = new Set(bits(sansMarque.get(indice), 1))
      for (const port of bits(valeur, 1)) {
        const cible = nus.has(port) ? natifs : marques
        cible.set(port, [...(cible.get(port) ?? []), vlan])
      }
    }
    for (const [port, index] of portVersIndex) {
      const interfaceLue = interfaces.get(index)
      if (!interfaceLue) continue
      const avecMarque = marques.get(port) ?? []
      const natif = nombre(pvid.get(String(port))) ?? natifs.get(port)?.[0]
      if (avecMarque.length > 0) {
        interfaceLue.mode = 'trunk'
        interfaceLue.vlans = enPlages(avecMarque)
        if (natif) interfaceLue.vlanNatif = String(natif)
      } else if (natif) {
        interfaceLue.mode = 'access'
        interfaceLue.vlans = String(natif)
      }
    }
  } else if (texte(objet).startsWith('1.3.6.1.4.1.9.')) {
    for (const [indice, valeur] of await col(O.ciscoVlanAcces)) {
      const interfaceLue = interfaces.get(Number(indice))
      const vlan = nombre(valeur)
      if (interfaceLue && vlan) Object.assign(interfaceLue, { mode: 'access', vlans: String(vlan) })
    }
    const natif = await col(O.ciscoTrunkNatif)
    const permis = await col(O.ciscoTrunkVlans)
    for (const [indice, valeur] of await col(O.ciscoTrunkEtat)) {
      const interfaceLue = interfaces.get(Number(indice))
      if (!interfaceLue || nombre(valeur) !== 1) continue
      // Vide ou plein, le champ veut dire « tous » : on n'écrit pas 1-1023, illisible.
      const liste = bits(permis.get(indice), 0).filter((v) => v > 0)
      Object.assign(interfaceLue, { mode: 'trunk', vlans: liste.length === 0 || liste.length >= 1000 ? 'tous' : enPlages(liste) })
      const vlanNatif = nombre(natif.get(indice))
      if (vlanNatif) interfaceLue.vlanNatif = String(vlanNatif)
    }
  }

  // ─── VRF et routage ────────────────────────────────────────────────────────
  for (const indice of (await col(O.vrf)).keys()) {
    const arcs = indice.split('.').map(Number)
    const taille = arcs[0] ?? 0
    const interfaceLue = interfaces.get(arcs[taille + 1] ?? -1)
    if (interfaceLue) interfaceLue.vrf = String.fromCharCode(...arcs.slice(1, taille + 1))
  }
  const ospf = new Set([...(await col(O.ospf)).values()].map(texte))
  for (const interfaceLue of interfaces.values()) {
    if (interfaceLue.adresses.some((a) => ospf.has(a.split('/')[0] ?? ''))) interfaceLue.routage = 'ospf'
  }
  const pairsBgp = [...(await col(O.bgp)).values()].map(texte).filter(Boolean)

  // ─── Adresses virtuelles (VRRP, HSRP) ──────────────────────────────────────
  const virtuelles = new Set<string>()
  for (const indice of (await col(O.vrrp)).keys()) virtuelles.add(indice.split('.').slice(-4).join('.'))
  if (texte(objet).startsWith('1.3.6.1.4.1.9.')) for (const valeur of (await col(O.hsrp)).values()) virtuelles.add(texte(valeur))
  virtuelles.delete('0.0.0.0')
  virtuelles.delete('')

  // ─── Voisins LLDP ──────────────────────────────────────────────────────────
  const voisins: VoisinLu[] = []
  const local = await col(O.lldpLocal)
  const portLocal = (numero: string): string => {
    const identifiant = texte(local.get(`3.${numero}`))
    const description = texte(local.get(`4.${numero}`))
    const connu = parNom.get(identifiant.toLowerCase()) ?? parNom.get(description.toLowerCase())
    return connu?.nom ?? portLisible(identifiant, description) ?? interfaces.get(Number(numero))?.nom ?? `port ${numero}`
  }
  const distant = await col(O.lldpDistant)
  const adressesLldp = new Map<string, string>()
  if (distant.size > 0) {
    for (const indice of (await col(O.lldpAdresses)).keys()) {
      // colonne . horodatage . port local . rang . sous-type . longueur . adresse
      const arcs = indice.split('.')
      if (arcs[4] === '1' && arcs[5] === '4' && arcs.length >= 10) adressesLldp.set(`${arcs[2]}.${arcs[3]}`, arcs.slice(6, 10).join('.'))
    }
  }
  for (const [indice, valeur] of distant) {
    if (!indice.startsWith('9.')) continue // on part du nom du voisin
    const [, , port, rang] = indice.split('.')
    const cle = indice.slice(2)
    const nomVoisin = texte(valeur)
    if (!nomVoisin || !port) continue
    const capacites = bits(distant.get(`12.${cle}`), 0).map((b) => CAPACITES[b]).filter(Boolean).join(' ')
    voisins.push({
      portLocal: portLocal(port),
      nom: nomVoisin,
      portDistant: portLisible(texte(distant.get(`7.${cle}`)), texte(distant.get(`8.${cle}`))),
      description: texte(distant.get(`10.${cle}`)) || undefined,
      adresse: adressesLldp.get(`${port}.${rang}`),
      capacites: capacites || undefined,
      protocole: 'lldp',
    })
  }

  // ─── Voisins CDP et vPC, sur du matériel Cisco ─────────────────────────────
  let vpc: EquipementLu['vpc']
  if (texte(objet).startsWith('1.3.6.1.4.1.9.')) {
    const cdp = await col(O.cdp)
    for (const [indice, valeur] of cdp) {
      if (!indice.startsWith('6.')) continue
      const cle = indice.slice(2)
      const port = interfaces.get(Number(cle.split('.')[0]))?.nom
      const nomVoisin = texte(valeur)
      if (!port || !nomVoisin) continue
      // LLDP a déjà décrit ce voisin sur ce port : CDP n'apporte alors rien de plus.
      if (voisins.some((v) => v.portLocal === port && nomCourt(v.nom).toLowerCase() === nomCourt(nomVoisin).toLowerCase())) continue
      const brute = cdp.get(`4.${cle}`)?.valeur
      voisins.push({
        portLocal: port,
        nom: nomVoisin,
        portDistant: texte(cdp.get(`7.${cle}`)) || undefined,
        description: texte(cdp.get(`8.${cle}`)) || undefined,
        adresse: Buffer.isBuffer(brute) && brute.length === 4 ? [...brute].join('.') : undefined,
        protocole: 'cdp',
      })
    }
    const tableVpc = await col(O.vpc)
    const domaine = [...tableVpc].find(([indice]) => indice.startsWith('1.'))?.[1]
    if (domaine) {
      const lien = [...tableVpc].find(([indice]) => indice.startsWith('3.'))?.[1]
      vpc = { domaine: nombre(domaine) ?? 0, lienPairs: interfaces.get(nombre(lien) ?? -1)?.nom }
    }
  }

  // ─── Identité matérielle : le châssis, à défaut le premier élément qui a un numéro ───
  const classes = await col(O.entClasse)
  let modele: string | undefined
  let serie: string | undefined
  let constructeur: string | undefined
  if (classes.size > 0) {
    const [series, modeles, fabricants] = [await col(O.entSerie), await col(O.entModele), await col(O.entFabricant)]
    const chassis = [...classes].filter(([, v]) => nombre(v) === 3).map(([i]) => i)
    const choisi = [...chassis, ...series.keys()].find((i) => texte(series.get(i)) || texte(modeles.get(i)))
    if (choisi) {
      modele = texte(modeles.get(choisi)) || undefined
      serie = texte(series.get(choisi)) || undefined
      constructeur = texte(fabricants.get(choisi)) || undefined
    }
  }

  return {
    adresse,
    nom: texte(nom) || adresse,
    description: texte(descr),
    objet: texte(objet),
    emplacement: texte(lieu) || undefined,
    modele, serie, constructeur,
    interfaces: [...interfaces.values()].sort((a, b) => a.index - b.index),
    voisins,
    adressesVirtuelles: [...virtuelles],
    pairsBgp,
    vpc,
    lacunes,
  }
}
