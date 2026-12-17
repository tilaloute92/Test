import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createSocket, type Socket } from 'node:dgram'
import { isIPv6 } from 'node:net'

/**
 * Client SNMP en lecture seule, sans dépendance.
 *
 * Le serveur doit interroger les équipements lui-même : un navigateur ne sait pas parler
 * SNMP, et s'appuyer sur un `snmpwalk` installé à côté n'est pas tenable sur un serveur
 * Windows. Ce module parle donc le protocole directement, sur UDP.
 *
 * Il ne sait faire que ce dont un relevé a besoin — lire des valeurs et parcourir des
 * tables — et **aucune écriture** : le type de requête SET n'existe pas ici. Un accès
 * mal configuré côté équipement ne peut donc pas être exploité par ce chemin.
 *
 * Deux versions : v2c (communauté) et v3 (utilisateur, authentification HMAC, chiffrement
 * AES-128). La v1 est laissée de côté : elle n'a ni compteurs 64 bits ni lecture groupée.
 */

// ─── Codage BER ──────────────────────────────────────────────────────────────

const SEQUENCE = 0x30
const ENTIER = 0x02
const OCTETS = 0x04
const NUL = 0x05
const OID = 0x06
const GET = 0xa0
const GETBULK = 0xa5
const RAPPORT = 0xa8

export type TypeSnmp =
  | 'entier' | 'octets' | 'oid' | 'ip' | 'compteur' | 'jauge' | 'ticks' | 'compteur64' | 'opaque' | 'nul' | 'absent' | 'fin'

export interface Valeur {
  oid: string
  type: TypeSnmp
  valeur: number | bigint | Buffer | string | null
}

function longueur(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n])
  const octets: number[] = []
  for (let reste = n; reste > 0; reste = Math.floor(reste / 256)) octets.unshift(reste % 256)
  return Buffer.from([0x80 | octets.length, ...octets])
}

function tlv(etiquette: number, contenu: Buffer): Buffer {
  return Buffer.concat([Buffer.from([etiquette]), longueur(contenu.length), contenu])
}

function suite(etiquette: number, morceaux: Buffer[]): Buffer {
  return tlv(etiquette, Buffer.concat(morceaux))
}

function entier(n: number): Buffer {
  const octets: number[] = []
  let reste = Math.trunc(n)
  do {
    octets.unshift(reste & 0xff)
    reste = Math.floor(reste / 256)
  } while (reste !== 0 && reste !== -1)
  // Le bit de poids fort porte le signe : un positif qui commence par 1 reçoit un zéro devant.
  const tete = octets[0] ?? 0
  if (n >= 0 && tete & 0x80) octets.unshift(0)
  if (n < 0 && !(tete & 0x80)) octets.unshift(0xff)
  return tlv(ENTIER, Buffer.from(octets))
}

function oidVersBer(oid: string): Buffer {
  const arcs = oid.replace(/^\./, '').split('.').map(Number)
  if (arcs.length < 2 || arcs.some((a) => !Number.isInteger(a) || a < 0)) throw new ErreurSnmp('requete', `OID invalide : ${oid}`)
  const octets: number[] = [(arcs[0] ?? 0) * 40 + (arcs[1] ?? 0)]
  for (const arc of arcs.slice(2)) {
    const groupe = [arc & 0x7f]
    for (let reste = Math.floor(arc / 128); reste > 0; reste = Math.floor(reste / 128)) groupe.unshift((reste & 0x7f) | 0x80)
    octets.push(...groupe)
  }
  return tlv(OID, Buffer.from(octets))
}

interface Element {
  etiquette: number
  contenu: Buffer
  /** Position de l'élément suivant dans le tampon d'origine. */
  suivant: number
  /** Position du contenu dans le tampon d'origine. */
  debut: number
}

function lireElement(tampon: Buffer, position: number): Element {
  const etiquette = tampon[position]
  const premier = tampon[position + 1]
  if (etiquette === undefined || premier === undefined) throw new ErreurSnmp('reponse', 'Réponse SNMP tronquée.')
  let taille = premier
  let debut = position + 2
  if (premier & 0x80) {
    const combien = premier & 0x7f
    if (combien === 0 || combien > 4) throw new ErreurSnmp('reponse', 'Réponse SNMP mal formée.')
    taille = 0
    for (let i = 0; i < combien; i += 1) {
      const octet = tampon[debut + i]
      if (octet === undefined) throw new ErreurSnmp('reponse', 'Réponse SNMP tronquée.')
      taille = taille * 256 + octet
    }
    debut += combien
  }
  if (debut + taille > tampon.length) throw new ErreurSnmp('reponse', 'Réponse SNMP tronquée.')
  return { etiquette, contenu: tampon.subarray(debut, debut + taille), suivant: debut + taille, debut }
}

function lireSuite(tampon: Buffer): Element[] {
  const elements: Element[] = []
  for (let position = 0; position < tampon.length; ) {
    const element = lireElement(tampon, position)
    elements.push(element)
    position = element.suivant
  }
  return elements
}

function versEntier(contenu: Buffer, signe: boolean): number {
  let n = signe && contenu.length > 0 && (contenu[0] ?? 0) & 0x80 ? -1 : 0
  for (const octet of contenu) n = n * 256 + octet
  return n
}

function versOid(contenu: Buffer): string {
  const premier = contenu[0] ?? 0
  const arcs = [Math.min(2, Math.floor(premier / 40)), premier - Math.min(2, Math.floor(premier / 40)) * 40]
  let courant = 0
  for (const octet of contenu.subarray(1)) {
    courant = courant * 128 + (octet & 0x7f)
    if (!(octet & 0x80)) {
      arcs.push(courant)
      courant = 0
    }
  }
  return arcs.join('.')
}

function versValeur(oid: string, element: Element): Valeur {
  const c = element.contenu
  switch (element.etiquette) {
    case ENTIER: return { oid, type: 'entier', valeur: versEntier(c, true) }
    case OCTETS: return { oid, type: 'octets', valeur: Buffer.from(c) }
    case NUL: return { oid, type: 'nul', valeur: null }
    case OID: return { oid, type: 'oid', valeur: versOid(c) }
    case 0x40: return { oid, type: 'ip', valeur: [...c].join('.') }
    case 0x41: return { oid, type: 'compteur', valeur: versEntier(c, false) }
    case 0x42: return { oid, type: 'jauge', valeur: versEntier(c, false) }
    case 0x43: return { oid, type: 'ticks', valeur: versEntier(c, false) }
    case 0x44: return { oid, type: 'opaque', valeur: Buffer.from(c) }
    case 0x46: return { oid, type: 'compteur64', valeur: c.reduce((n, octet) => n * 256n + BigInt(octet), 0n) }
    case 0x80: case 0x81: return { oid, type: 'absent', valeur: null }
    case 0x82: return { oid, type: 'fin', valeur: null }
    default: return { oid, type: 'opaque', valeur: Buffer.from(c) }
  }
}

// ─── Erreurs ─────────────────────────────────────────────────────────────────

/**
 * `muet` : personne n'a répondu. `acces` : l'équipement a répondu qu'il refusait ces
 * identifiants. La différence compte pour l'exploitant — dans un cas on vérifie le réseau
 * ou l'adresse, dans l'autre le compte.
 */
export type MotifSnmp = 'muet' | 'acces' | 'reponse' | 'requete' | 'agent'

export class ErreurSnmp extends Error {
  readonly motif: MotifSnmp
  constructor(motif: MotifSnmp, message: string) {
    super(message)
    this.motif = motif
  }
}

// ─── Accès ───────────────────────────────────────────────────────────────────

export type AlgoAuth = 'md5' | 'sha1' | 'sha256'

export type AccesSnmp =
  | { version: '2c'; communaute: string }
  | {
      version: '3'
      utilisateur: string
      auth?: { algo: AlgoAuth; secret: string }
      /** Chiffrement AES-128 ; exige une authentification. */
      chiffrement?: { secret: string }
    }

const HMAC: Record<AlgoAuth, { hash: string; tronque: number }> = {
  md5: { hash: 'md5', tronque: 12 },
  sha1: { hash: 'sha1', tronque: 12 },
  sha256: { hash: 'sha256', tronque: 24 },
}

/** Clé localisée (RFC 3414, annexe A.2) : le secret étiré sur 1 Mo, puis lié au moteur. */
export function cleLocalisee(algo: AlgoAuth, secret: string, moteur: Buffer): Buffer {
  const mot = Buffer.from(secret, 'utf8')
  if (mot.length === 0) throw new ErreurSnmp('requete', 'Secret SNMPv3 vide.')
  const hache = createHash(HMAC[algo].hash)
  const bloc = Buffer.alloc(64)
  for (let ecrit = 0, i = 0; ecrit < 1_048_576; ecrit += 64) {
    for (let j = 0; j < 64; j += 1, i += 1) bloc[j] = mot[i % mot.length] ?? 0
    hache.update(bloc)
  }
  const ku = hache.digest()
  return createHash(HMAC[algo].hash).update(Buffer.concat([ku, moteur, ku])).digest()
}

// ─── Session ─────────────────────────────────────────────────────────────────

export interface OptionsSession {
  hote: string
  port?: number
  acces: AccesSnmp
  /** Attente d'une réponse, en millisecondes, avant de renvoyer la question. */
  delaiMs?: number
  /** Nombre d'envois d'une même question avant de conclure au silence. */
  essais?: number
}

interface Message {
  type: number
  id: number
  erreur: number
  valeurs: Valeur[]
  moteur?: { id: Buffer; redemarrages: number; temps: number }
}

const RAPPORTS: Record<string, [MotifSnmp, string]> = {
  '1.3.6.1.6.3.15.1.1.1.0': ['acces', "L'équipement refuse ce niveau de sécurité SNMPv3."],
  '1.3.6.1.6.3.15.1.1.3.0': ['acces', 'Utilisateur SNMPv3 inconnu de cet équipement.'],
  '1.3.6.1.6.3.15.1.1.5.0': ['acces', "Secret d'authentification SNMPv3 refusé."],
  '1.3.6.1.6.3.15.1.1.6.0': ['acces', 'Secret de chiffrement SNMPv3 refusé.'],
}
const HORS_FENETRE = '1.3.6.1.6.3.15.1.1.2.0'
const MOTEUR_INCONNU = '1.3.6.1.6.3.15.1.1.4.0'

export class SessionSnmp {
  private readonly hote: string
  private readonly port: number
  private readonly acces: AccesSnmp
  private readonly delaiMs: number
  private readonly essais: number
  private prise: Socket | null = null
  private compteur = randomBytes(2).readUInt16BE(0)
  private readonly attentes = new Map<number, (message: Message | ErreurSnmp) => void>()
  // SNMPv3 : ce que l'équipement a dit de son moteur, et les clés qui en découlent.
  private moteur: { id: Buffer; redemarrages: number; temps: number; lu: number } | null = null
  private cleAuth: Buffer | null = null
  private cleChiffre: Buffer | null = null
  private sel = randomBytes(8).readBigUInt64BE(0)
  /** Nombre de valeurs demandées d'un coup ; réduit si l'équipement dit « trop gros ». */
  private parLot = 24

  constructor(options: OptionsSession) {
    this.hote = options.hote
    this.port = options.port ?? 161
    this.acces = options.acces
    this.delaiMs = options.delaiMs ?? 1500
    this.essais = options.essais ?? 2
    if (options.acces.version === '3' && options.acces.chiffrement && !options.acces.auth) {
      throw new ErreurSnmp('requete', "SNMPv3 : le chiffrement exige une authentification.")
    }
  }

  fermer(): void {
    for (const repondre of this.attentes.values()) repondre(new ErreurSnmp('muet', 'Session fermée.'))
    this.attentes.clear()
    try {
      this.prise?.close()
    } catch {
      /* déjà fermée */
    }
    this.prise = null
  }

  /** Lit des valeurs précises. Une valeur absente revient avec le type `absent`. */
  async lire(oids: string[]): Promise<Valeur[]> {
    return (await this.demander(GET, oids, 0, 0)).valeurs
  }

  /**
   * Parcourt un sous-arbre. S'arrête à la sortie du sous-arbre, à la fin de la MIB, ou à
   * `max` valeurs : une table démesurée ne doit pas retenir le relevé indéfiniment.
   */
  async parcourir(racine: string, max = 20_000): Promise<Valeur[]> {
    const base = racine.replace(/^\./, '')
    const resultat: Valeur[] = []
    let depuis = base
    for (;;) {
      let lot: Message
      try {
        lot = await this.demander(GETBULK, [depuis], 0, this.parLot)
      } catch (erreur) {
        // « tooBig » : la réponse ne tient pas dans un datagramme. On redemande moins.
        if (erreur instanceof ErreurSnmp && erreur.motif === 'agent' && /trop gros/.test(erreur.message) && this.parLot > 1) {
          this.parLot = Math.max(1, Math.floor(this.parLot / 2))
          continue
        }
        throw erreur
      }
      if (lot.valeurs.length === 0) return resultat
      for (const valeur of lot.valeurs) {
        // Un agent qui renvoie un OID qui n'avance pas ferait tourner la boucle sans fin.
        if (valeur.type === 'fin' || !valeur.oid.startsWith(`${base}.`) || !apres(valeur.oid, depuis)) return resultat
        resultat.push(valeur)
        depuis = valeur.oid
        if (resultat.length >= max) return resultat
      }
    }
  }

  // ─── Échanges ──────────────────────────────────────────────────────────────

  private async demander(type: number, oids: string[], nonRepetes: number, repetitions: number): Promise<Message> {
    if (this.acces.version === '3' && !this.moteur) await this.decouvrirMoteur()
    for (let tour = 0; ; tour += 1) {
      const id = this.idSuivant()
      const pdu = suite(type, [
        entier(id), entier(nonRepetes), entier(repetitions),
        suite(SEQUENCE, oids.map((oid) => suite(SEQUENCE, [oidVersBer(oid), tlv(NUL, Buffer.alloc(0))]))),
      ])
      const paquet = this.acces.version === '2c'
        ? suite(SEQUENCE, [entier(1), tlv(OCTETS, Buffer.from(this.acces.communaute, 'utf8')), pdu])
        : this.paquetV3(id, pdu, true)
      const reponse = await this.echanger(id, paquet)
      if (reponse.type === RAPPORT) {
        const oid = reponse.valeurs[0]?.oid ?? ''
        // Horloge décalée ou moteur changé (redémarrage) : l'équipement vient de redonner
        // les bonnes valeurs dans son rapport, on repose la question une fois.
        if ((oid === HORS_FENETRE || oid === MOTEUR_INCONNU) && tour === 0 && reponse.moteur) {
          this.retenirMoteur(reponse.moteur)
          continue
        }
        const connu = RAPPORTS[oid]
        throw new ErreurSnmp(connu?.[0] ?? 'acces', connu?.[1] ?? `Requête SNMPv3 refusée (${oid || 'rapport sans motif'}).`)
      }
      if (reponse.erreur !== 0) {
        if (reponse.erreur === 1) throw new ErreurSnmp('agent', 'Réponse trop gros volume (trop gros).')
        if (reponse.erreur === 16 || reponse.erreur === 6) throw new ErreurSnmp('acces', "L'équipement refuse l'accès à cette partie de la MIB.")
        throw new ErreurSnmp('agent', `L'équipement a répondu par une erreur SNMP (${reponse.erreur}).`)
      }
      return reponse
    }
  }

  private idSuivant(): number {
    this.compteur = (this.compteur % 0x7fff_fff0) + 1
    return this.compteur
  }

  private ouvrir(): Socket {
    if (this.prise) return this.prise
    const prise = createSocket(isIPv6(this.hote) ? 'udp6' : 'udp4')
    prise.on('message', (tampon) => {
      let message: Message
      try {
        message = this.decoder(tampon)
      } catch {
        return // un datagramme illisible ou mal signé est ignoré : la question sera reposée
      }
      const repondre = this.attentes.get(message.id)
      if (repondre) repondre(message)
    })
    prise.on('error', () => {
      for (const repondre of this.attentes.values()) repondre(new ErreurSnmp('muet', `${this.hote} est injoignable.`))
    })
    prise.unref()
    this.prise = prise
    return prise
  }

  private echanger(id: number, paquet: Buffer): Promise<Message> {
    const prise = this.ouvrir()
    return new Promise<Message>((resolve, reject) => {
      let envois = 0
      let minuterie: NodeJS.Timeout | undefined
      const finir = (resultat: Message | ErreurSnmp) => {
        clearTimeout(minuterie)
        this.attentes.delete(id)
        if (resultat instanceof ErreurSnmp) reject(resultat)
        else resolve(resultat)
      }
      const envoyer = () => {
        if (envois >= this.essais) {
          finir(new ErreurSnmp('muet', `${this.hote} ne répond pas en SNMP.`))
          return
        }
        envois += 1
        prise.send(paquet, this.port, this.hote, (erreur) => {
          if (erreur) finir(new ErreurSnmp('muet', `${this.hote} est injoignable.`))
        })
        minuterie = setTimeout(envoyer, this.delaiMs)
      }
      this.attentes.set(id, finir)
      envoyer()
    })
  }

  // ─── SNMPv3 ────────────────────────────────────────────────────────────────

  private retenirMoteur(moteur: { id: Buffer; redemarrages: number; temps: number }): void {
    const change = !this.moteur || !this.moteur.id.equals(moteur.id)
    this.moteur = { ...moteur, lu: Date.now() }
    if (change && this.acces.version === '3') {
      const { auth, chiffrement } = this.acces
      this.cleAuth = auth ? cleLocalisee(auth.algo, auth.secret, moteur.id) : null
      this.cleChiffre = auth && chiffrement ? cleLocalisee(auth.algo, chiffrement.secret, moteur.id).subarray(0, 16) : null
    }
  }

  /** Premier échange v3 : une question vide, à laquelle l'équipement répond en se présentant. */
  private async decouvrirMoteur(): Promise<void> {
    const id = this.idSuivant()
    const pdu = suite(GET, [entier(id), entier(0), entier(0), suite(SEQUENCE, [])])
    const reponse = await this.echanger(id, this.paquetV3(id, pdu, false))
    if (!reponse.moteur || reponse.moteur.id.length === 0) throw new ErreurSnmp('reponse', "L'équipement n'a pas annoncé son moteur SNMPv3.")
    this.retenirMoteur(reponse.moteur)
  }

  private paquetV3(id: number, pdu: Buffer, securise: boolean): Buffer {
    if (this.acces.version !== '3') throw new ErreurSnmp('requete', 'Accès v3 attendu.')
    const moteur = this.moteur
    const idMoteur = moteur?.id ?? Buffer.alloc(0)
    const temps = moteur ? moteur.temps + Math.floor((Date.now() - moteur.lu) / 1000) : 0
    const redemarrages = moteur?.redemarrages ?? 0
    const signe = securise && this.cleAuth !== null && this.acces.auth !== undefined
    const chiffre = signe && this.cleChiffre !== null
    let donnees = suite(SEQUENCE, [tlv(OCTETS, idMoteur), tlv(OCTETS, Buffer.alloc(0)), pdu])
    let selPaquet = Buffer.alloc(0)
    if (chiffre && this.cleChiffre) {
      this.sel = (this.sel + 1n) & 0xffff_ffff_ffff_ffffn
      selPaquet = Buffer.alloc(8)
      selPaquet.writeBigUInt64BE(this.sel)
      const iv = Buffer.alloc(16)
      iv.writeUInt32BE(redemarrages >>> 0, 0)
      iv.writeUInt32BE(temps >>> 0, 4)
      selPaquet.copy(iv, 8)
      const chiffreur = createCipheriv('aes-128-cfb', this.cleChiffre, iv)
      donnees = tlv(OCTETS, Buffer.concat([chiffreur.update(donnees), chiffreur.final()]))
    }
    const tailleSceau = signe && this.acces.auth ? HMAC[this.acces.auth.algo].tronque : 0
    // Le sceau se calcule sur le message entier, sceau à zéro : on pose un repère unique à
    // sa place pour le retrouver une fois le message assemblé.
    const repere = randomBytes(tailleSceau)
    const securite = suite(SEQUENCE, [
      tlv(OCTETS, idMoteur), entier(redemarrages), entier(temps),
      tlv(OCTETS, Buffer.from(securise ? this.acces.utilisateur : '', 'utf8')),
      tlv(OCTETS, repere), tlv(OCTETS, selPaquet),
    ])
    const drapeaux = 0x04 | (signe ? 0x01 : 0) | (chiffre ? 0x02 : 0)
    const message = suite(SEQUENCE, [
      entier(3),
      suite(SEQUENCE, [entier(id), entier(65_000), tlv(OCTETS, Buffer.from([drapeaux])), entier(3)]),
      tlv(OCTETS, securite),
      donnees,
    ])
    if (signe && this.cleAuth && this.acces.auth) {
      const place = message.indexOf(repere)
      message.fill(0, place, place + tailleSceau)
      const sceau = createHmac(HMAC[this.acces.auth.algo].hash, this.cleAuth).update(message).digest().subarray(0, tailleSceau)
      sceau.copy(message, place)
    }
    return message
  }

  private decoder(tampon: Buffer): Message {
    const tout = lireElement(tampon, 0)
    const [version, deuxieme, troisieme, quatrieme] = lireSuite(tout.contenu)
    if (!version || !deuxieme || !troisieme) throw new ErreurSnmp('reponse', 'Réponse SNMP incomplète.')
    if (versEntier(version.contenu, true) !== 3) return lirePdu(troisieme)
    if (!quatrieme || this.acces.version !== '3') throw new ErreurSnmp('reponse', 'Réponse SNMPv3 inattendue.')
    const entete = lireSuite(deuxieme.contenu)
    const drapeaux = entete[2]?.contenu[0] ?? 0
    const enveloppe = lireElement(troisieme.contenu, 0)
    const [idMoteur, redemarrages, temps, , sceau, sel] = lireSuite(enveloppe.contenu)
    if (!idMoteur || !redemarrages || !temps || !sceau || !sel) throw new ErreurSnmp('reponse', 'Réponse SNMPv3 incomplète.')
    const moteur = { id: Buffer.from(idMoteur.contenu), redemarrages: versEntier(redemarrages.contenu, false), temps: versEntier(temps.contenu, false) }

    if (drapeaux & 0x01) {
      // Une réponse signée est vérifiée : sans cela, n'importe qui sur le chemin pourrait
      // répondre à la place de l'équipement et dicter ce qui s'inscrit sur le schéma.
      if (!this.cleAuth || !this.acces.auth) throw new ErreurSnmp('reponse', 'Réponse signée sans clé pour la vérifier.')
      const algo = HMAC[this.acces.auth.algo]
      const copie = Buffer.from(tampon)
      const place = tout.debut + troisieme.debut + enveloppe.debut + sceau.debut
      copie.fill(0, place, place + sceau.contenu.length)
      const attendu = createHmac(algo.hash, this.cleAuth).update(copie).digest().subarray(0, algo.tronque)
      if (sceau.contenu.length !== attendu.length || !timingSafeEqual(sceau.contenu, attendu)) {
        throw new ErreurSnmp('reponse', 'Signature SNMPv3 invalide.')
      }
    }

    let donnees = quatrieme
    if (drapeaux & 0x02) {
      if (!this.cleChiffre) throw new ErreurSnmp('reponse', 'Réponse chiffrée sans clé pour la lire.')
      const iv = Buffer.alloc(16)
      iv.writeUInt32BE(moteur.redemarrages >>> 0, 0)
      iv.writeUInt32BE(moteur.temps >>> 0, 4)
      sel.contenu.copy(iv, 8)
      const dechiffreur = createDecipheriv('aes-128-cfb', this.cleChiffre, iv)
      donnees = lireElement(Buffer.concat([dechiffreur.update(quatrieme.contenu), dechiffreur.final()]), 0)
    }
    const pdu = lireSuite(donnees.contenu)[2]
    if (!pdu) throw new ErreurSnmp('reponse', 'Réponse SNMPv3 incomplète.')
    // Nous signons nos questions : seul un rapport d'erreur peut revenir sans signature.
    if (!(drapeaux & 0x01) && this.cleAuth && pdu.etiquette !== RAPPORT) throw new ErreurSnmp('reponse', 'Réponse SNMPv3 non signée.')
    // L'identifiant de message (en-tête) retrouve la question même si le PDU est un rapport.
    return { ...lirePdu(pdu), id: versEntier(entete[0]?.contenu ?? Buffer.alloc(0), true), moteur }
  }
}

function lirePdu(pdu: Element): Message {
  const [id, erreur, , liste] = lireSuite(pdu.contenu)
  if (!id || !erreur || !liste) throw new ErreurSnmp('reponse', 'Réponse SNMP incomplète.')
  const valeurs = lireSuite(liste.contenu).map((couple) => {
    const [nom, valeur] = lireSuite(couple.contenu)
    if (!nom || !valeur) throw new ErreurSnmp('reponse', 'Réponse SNMP incomplète.')
    return versValeur(versOid(nom.contenu), valeur)
  })
  return { type: pdu.etiquette, id: versEntier(id.contenu, true), erreur: versEntier(erreur.contenu, true), valeurs }
}

/** Vrai si `a` vient strictement après `b` dans l'ordre des OID. */
function apres(a: string, b: string): boolean {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const u = x[i]
    const v = y[i]
    if (u === undefined) return false
    if (v === undefined) return true
    if (u !== v) return u > v
  }
  return false
}

/** Texte lisible d'une valeur « octets » : UTF-8 si c'est du texte, hexadécimal sinon. */
export function texte(valeur: Valeur | undefined): string {
  if (!valeur || valeur.valeur === null) return ''
  if (Buffer.isBuffer(valeur.valeur)) {
    const brut = valeur.valeur
    const lisible = brut.every((octet) => octet === 9 || octet === 10 || octet === 13 || (octet >= 32 && octet !== 127))
    return lisible ? brut.toString('utf8').replace(/\0+$/, '').trim() : [...brut].map((o) => o.toString(16).padStart(2, '0')).join(':')
  }
  return String(valeur.valeur)
}

export function nombre(valeur: Valeur | undefined): number | undefined {
  if (!valeur) return undefined
  if (typeof valeur.valeur === 'number') return valeur.valeur
  if (typeof valeur.valeur === 'bigint') return Number(valeur.valeur)
  return undefined
}
