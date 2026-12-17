import { randomBytes } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { ErreurSnmp, SessionSnmp, type AccesSnmp } from './client.ts'
import { lireEquipement, nomCourt, type EquipementLu } from './equipement.ts'

/**
 * Relevé de proche en proche.
 *
 * On part d'une ou plusieurs adresses, on lit l'équipement, puis on continue chez ses
 * voisins — et seulement chez eux : un équipement qui n'est relié à rien de connu n'est
 * jamais interrogé. Parmi les voisins en attente, le plus relié passe d'abord, et un voisin
 * qui a moins de liaisons que le seuil demandé est rapporté tel que ses voisins l'annoncent,
 * sans être lu.
 *
 * Le nombre de liaisons d'un voisin n'est connu qu'en partie tant qu'on ne l'a pas lu : on
 * ne voit que celles que les équipements déjà lus annoncent vers lui. Un commutateur relié à
 * vingt serveurs n'en montre qu'une, vue du cœur. Quand ce compte partiel est sous le seuil,
 * le voisin reçoit donc **une seule question courte** — combien de voisins annonces-tu ? —
 * et n'est lu en entier que si la réponse atteint le seuil. Au seuil 1, la question ne se
 * pose pas : tout voisin est lu.
 *
 * Deux garde-fous encadrent le parcours :
 *
 * - **le périmètre** : les identifiants ne partent que vers les réseaux que l'administrateur
 *   a autorisés. Une adresse simplement annoncée par un voisin n'est pas digne de confiance —
 *   un équipement compromis pourrait annoncer l'adresse d'une machine qui écoute, et récolter
 *   les secrets SNMP du parc ;
 * - **un plafond** d'équipements interrogés, pour qu'une erreur de saisie ne lance pas le
 *   serveur à l'assaut de tout le réseau.
 */

// ─── Périmètre ───────────────────────────────────────────────────────────────

function enNombre(ip: string): number {
  return ip.split('.').reduce((total, octet) => total * 256 + Number(octet), 0)
}

/** Vérifie et normalise un réseau « 10.20.0.0/16 » (ou une adresse seule). Null si invalide. */
export function reseauValide(saisie: string): string | null {
  const m = saisie.trim().match(/^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/)
  if (!m || !isIPv4(m[1] ?? '')) return null
  const bits = m[2] === undefined ? 32 : Number(m[2])
  if (bits > 32) return null
  const taille = 2 ** (32 - bits)
  const base = Math.floor(enNombre(m[1] ?? '') / taille) * taille
  return `${[24, 16, 8, 0].map((d) => Math.floor(base / 2 ** d) % 256).join('.')}/${bits}`
}

export function dansPerimetre(ip: string, perimetre: string[]): boolean {
  if (!isIPv4(ip)) return false
  const n = enNombre(ip)
  // Jamais de diffusion ni de multidiffusion, quel que soit le périmètre déclaré.
  if (n === 0 || n >= enNombre('224.0.0.0')) return false
  return perimetre.some((reseau) => {
    const [base, bits] = reseau.split('/')
    const taille = 2 ** (32 - Number(bits))
    return Math.floor(n / taille) === Math.floor(enNombre(base ?? '') / taille)
  })
}

// ─── Parcours ────────────────────────────────────────────────────────────────

export type EtatLigne = 'attente' | 'cours' | 'lu' | 'non-interroge' | 'muet' | 'acces' | 'erreur'
export type MotifNonInterroge = 'seuil' | 'perimetre' | 'sans-adresse' | 'limite' | 'annule'

export interface LigneReleve {
  cle: string
  nom: string
  adresse?: string
  /** « départ », ou le nom de l'équipement qui l'a annoncé en premier. */
  trouvePar: string
  liaisons: number
  /** Nombre de voisins qu'il annonce lui-même, quand on le lui a demandé. */
  annonces?: number
  etat: EtatLigne
  motif?: MotifNonInterroge
  /** Nom de l'accès qui a fonctionné. */
  acces?: string
  message?: string
  /** Ce que les voisins disent de lui, quand lui-même n'a pas été lu. */
  annonce?: { description?: string; capacites?: string }
  equipement?: EquipementLu
}

export interface LiaisonLue {
  de: string
  portDe: string
  vers: string
  portVers?: string
}

export interface DemandeReleve {
  departs: string[]
  /** Nombre de liaisons à partir duquel un voisin est interrogé (1 = tous les voisins). */
  seuil: number
  perimetre: string[]
  maxEquipements?: number
}

export interface ResultatReleve {
  lignes: LigneReleve[]
  liaisons: LiaisonLue[]
}

export interface Sonde {
  /** Lit l'équipement en entier. */
  lire(adresse: string): Promise<{ equipement: EquipementLu; acces: string }>
  /** Demande seulement combien de voisins l'équipement annonce. */
  compter(adresse: string): Promise<number>
}

const cleDe = (nom: string) => nomCourt(nom).toLowerCase()

/**
 * Forme courte d'un nom de port, pour reconnaître la même liaison vue des deux bouts :
 * « Ethernet1/49 » d'un côté, « Eth1/49 » de l'autre.
 */
export function portCourt(port: string | undefined): string {
  const m = (port ?? '').trim().toLowerCase().match(/^([a-z-]*)[\s-]*(\d.*)?$/)
  if (!m) return (port ?? '').trim().toLowerCase()
  const lettres = (m[1] ?? '').replace(/-/g, '')
  const court = /^port?channel|^po$/.test(lettres) ? 'po' : lettres.slice(0, 2)
  return `${court}${m[2] ?? ''}`
}

const PARALLELE = 3

export async function mener(
  demande: DemandeReleve,
  sonde: Sonde,
  options: { surProgres?: (resultat: ResultatReleve) => void; annule?: () => boolean } = {},
): Promise<ResultatReleve> {
  const lignes = new Map<string, LigneReleve>()
  /** Liaisons dédoublonnées, par la paire de leurs bouts. */
  const liaisons = new Map<string, LiaisonLue>()
  /** Toutes les adresses déjà attribuées à un équipement lu. */
  const adressesLues = new Set<string>()
  const max = demande.maxEquipements ?? 200
  let interroges = 0

  for (const adresse of demande.departs) {
    if (!lignes.has(`ip:${adresse}`)) {
      lignes.set(`ip:${adresse}`, { cle: `ip:${adresse}`, nom: adresse, adresse, trouvePar: 'départ', liaisons: 0, etat: 'attente' })
    }
  }

  const resultat = (): ResultatReleve => ({ lignes: [...lignes.values()], liaisons: [...liaisons.values()] })
  const signaler = () => options.surProgres?.(resultat())

  const recompter = () => {
    for (const ligne of lignes.values()) ligne.liaisons = 0
    const fixer = () => { for (const ligne of lignes.values()) ligne.liaisons = Math.max(ligne.liaisons, ligne.annonces ?? 0) }
    for (const liaison of liaisons.values()) {
      for (const bout of [cleDe(liaison.de), cleDe(liaison.vers)]) {
        const ligne = lignes.get(bout)
        if (ligne) ligne.liaisons += 1
      }
    }
    fixer()
  }

  /** La prochaine ligne à traiter, et ce qu'il faut en faire : la lire, ou seulement compter. */
  const suivante = (): { ligne: LigneReleve; action: 'lire' | 'compter' } | undefined => {
    if (options.annule?.() || interroges >= max) return undefined
    let aLire: LigneReleve | undefined
    let aCompter: LigneReleve | undefined
    for (const ligne of lignes.values()) {
      if (ligne.etat !== 'attente' || !ligne.adresse) continue
      if (ligne.trouvePar === 'départ') return { ligne, action: 'lire' } // les départs d'abord, dans l'ordre donné
      if (!dansPerimetre(ligne.adresse, demande.perimetre) || adressesLues.has(ligne.adresse)) continue
      if (ligne.liaisons >= demande.seuil) {
        if (!aLire || ligne.liaisons > aLire.liaisons) aLire = ligne
      } else if (ligne.annonces === undefined && !aCompter) {
        aCompter = ligne
      }
    }
    return aLire ? { ligne: aLire, action: 'lire' } : aCompter ? { ligne: aCompter, action: 'compter' } : undefined
  }

  const integrer = (ligne: LigneReleve, equipement: EquipementLu, acces: string) => {
    const cle = cleDe(equipement.nom)
    const deja = lignes.get(cle)
    if (deja && deja !== ligne) {
      if (deja.etat === 'lu') {
        // Deux adresses du même équipement : la seconde lecture n'apprend rien.
        lignes.delete(ligne.cle)
        return
      }
      // L'équipement était déjà annoncé par un voisin : sa ligne prend la place de l'annonce.
      if (ligne.trouvePar !== 'départ') ligne.trouvePar = deja.trouvePar
      lignes.delete(deja.cle)
    }
    lignes.delete(ligne.cle)
    Object.assign(ligne, { cle, nom: nomCourt(equipement.nom), etat: 'lu', acces, equipement })
    delete ligne.annonce
    lignes.set(cle, ligne)
    adressesLues.add(equipement.adresse)
    for (const i of equipement.interfaces) for (const a of i.adresses) adressesLues.add(a.split('/')[0] ?? '')

    for (const voisin of equipement.voisins) {
      const cleVoisin = cleDe(voisin.nom)
      if (!cleVoisin || cleVoisin === cle) continue
      const connue = lignes.get(cleVoisin)
      if (!connue) {
        lignes.set(cleVoisin, {
          cle: cleVoisin, nom: nomCourt(voisin.nom), adresse: voisin.adresse, trouvePar: ligne.nom, liaisons: 0, etat: 'attente',
          annonce: { description: voisin.description, capacites: voisin.capacites },
        })
      } else if (connue.etat !== 'lu') {
        connue.adresse ??= voisin.adresse
        connue.annonce = { description: connue.annonce?.description ?? voisin.description, capacites: connue.annonce?.capacites ?? voisin.capacites }
      }
      const ici = `${cle}|${portCourt(voisin.portLocal)}`
      const exacte = [ici, `${cleVoisin}|${portCourt(voisin.portDistant)}`].sort().join('~')
      // Le voisin, lu plus tôt, a pu décrire la même liaison : on ne la compte qu'une fois.
      const miroir = [...liaisons.entries()].find(([, l]) =>
        cleDe(l.de) === cleVoisin && cleDe(l.vers) === cle && (portCourt(l.portVers) === portCourt(voisin.portLocal) || (!l.portVers && portCourt(l.portDe) === portCourt(voisin.portDistant))))
      if (miroir) {
        miroir[1].portVers ??= voisin.portLocal
      } else if (!liaisons.has(exacte)) {
        liaisons.set(exacte, { de: ligne.nom, portDe: voisin.portLocal, vers: nomCourt(voisin.nom), portVers: voisin.portDistant })
      }
    }
    recompter()
  }

  await new Promise<void>((fini) => {
    let enCours = 0
    const avancer = () => {
      for (let choix = suivante(); enCours < PARALLELE && choix; choix = suivante()) {
        const courante = choix.ligne
        courante.etat = 'cours'
        enCours += 1
        if (choix.action === 'compter') {
          // Une seule question courte ; un voisin qui n'y répond pas n'annonce rien.
          sonde.compter(courante.adresse ?? '')
            .then((combien) => combien, () => 0)
            .then((combien) => {
              courante.annonces = combien
              courante.etat = 'attente'
              recompter()
            })
            .finally(() => {
              enCours -= 1
              signaler()
              avancer()
            })
          continue
        }
        interroges += 1
        sonde.lire(courante.adresse ?? '')
          .then(({ equipement, acces }) => integrer(courante, equipement, acces))
          .catch((erreur: unknown) => {
            const motif = erreur instanceof ErreurSnmp ? erreur.motif : 'erreur'
            courante.etat = motif === 'muet' ? 'muet' : motif === 'acces' ? 'acces' : 'erreur'
            courante.message = erreur instanceof ErreurSnmp ? erreur.message : 'Lecture interrompue.'
          })
          .finally(() => {
            enCours -= 1
            signaler()
            avancer()
          })
      }
      if (enCours === 0) fini()
    }
    signaler()
    avancer()
  })

  // Ce qui reste en attente ne sera pas interrogé : on dit pourquoi.
  for (const ligne of lignes.values()) {
    if (ligne.etat !== 'attente') continue
    ligne.etat = 'non-interroge'
    ligne.motif = options.annule?.() ? 'annule'
      : !ligne.adresse ? 'sans-adresse'
      : !dansPerimetre(ligne.adresse, demande.perimetre) ? 'perimetre'
      : ligne.liaisons < demande.seuil ? 'seuil'
      : 'limite'
  }
  signaler()
  return resultat()
}

// ─── Sonde réelle ────────────────────────────────────────────────────────────

export interface AccesNomme {
  id: string
  nom: string
  acces: AccesSnmp
}

/**
 * Essaie les accès dans l'ordre sur une adresse. Le premier qui obtient une réponse lit
 * l'équipement en entier.
 *
 * Une communauté v2c fausse ne provoque aucune réponse : rien ne distingue alors un mauvais
 * accès d'un équipement éteint. On ne conclut « accès refusé » que si l'équipement l'a dit.
 */
export function sondeSnmp(acces: AccesNomme[], options: { port?: number; delaiMs?: number; essais?: number; limiteMs?: number } = {}): Sonde {
  /** Mène `travail` avec le premier accès auquel l'adresse répond. */
  async function avecAcces<T>(adresse: string, travail: (session: SessionSnmp, nom: string) => Promise<T>): Promise<T> {
    let refus: ErreurSnmp | undefined
    for (const candidat of acces) {
      const session = new SessionSnmp({ hote: adresse, port: options.port, acces: candidat.acces, delaiMs: options.delaiMs ?? 1200, essais: options.essais ?? 2 })
      let minuterie: NodeJS.Timeout | undefined
      try {
        await session.lire(['1.3.6.1.2.1.1.5.0'])
        // Répond : on poursuit, dans un temps borné — un équipement qui s'enlise ne doit pas
        // retenir le relevé entier.
        const limite = new Promise<never>((_, rejeter) => {
          minuterie = setTimeout(() => rejeter(new ErreurSnmp('muet', `${adresse} : lecture trop longue, abandonnée.`)), options.limiteMs ?? 120_000)
        })
        return await Promise.race([travail(session, candidat.nom), limite])
      } catch (erreur) {
        if (!(erreur instanceof ErreurSnmp)) throw erreur
        if (erreur.motif === 'acces') refus = erreur
        else if (erreur.motif !== 'muet') throw erreur
      } finally {
        clearTimeout(minuterie)
        session.fermer()
      }
    }
    throw refus ?? new ErreurSnmp('muet', `${adresse} ne répond à aucun des accès SNMP.`)
  }
  const combien = async (session: SessionSnmp, racine: string) => {
    try {
      return (await session.parcourir(racine)).length
    } catch (erreur) {
      if (erreur instanceof ErreurSnmp && erreur.motif === 'muet') throw erreur
      return 0
    }
  }
  return {
    lire: (adresse) => avecAcces(adresse, async (session, nom) => ({ equipement: await lireEquipement(session, adresse), acces: nom })),
    // Noms des voisins LLDP, à défaut des voisins CDP : une colonne suffit pour compter.
    compter: (adresse) => avecAcces(adresse, async (session) =>
      (await combien(session, '1.0.8802.1.1.2.1.4.1.1.9')) || (await combien(session, '1.3.6.1.4.1.9.9.23.1.2.1.1.6'))),
  }
}

// ─── Relevés en cours ────────────────────────────────────────────────────────

export interface Releve extends ResultatReleve {
  id: string
  etat: 'cours' | 'fini' | 'annule'
  par: string
  debut: string
  fin?: string
  seuil: number
}

const GARDES = 8
const DUREE_MS = 30 * 60_000

/** Les relevés lancés depuis l'application : un seul à la fois, gardés en mémoire un moment. */
export class Releves {
  private readonly connus = new Map<string, Releve & { annule: boolean; expire: number }>()

  enCours(): boolean {
    return [...this.connus.values()].some((r) => r.etat === 'cours')
  }

  lancer(demande: DemandeReleve, sonde: Sonde, par: string): Releve {
    const maintenant = Date.now()
    for (const [id, releve] of this.connus) if (releve.etat !== 'cours' && releve.expire < maintenant) this.connus.delete(id)
    while (this.connus.size >= GARDES) {
      const ancien = [...this.connus.values()].find((r) => r.etat !== 'cours')
      if (!ancien) break
      this.connus.delete(ancien.id)
    }
    const releve: Releve & { annule: boolean; expire: number } = {
      id: randomBytes(12).toString('base64url'), etat: 'cours', par, debut: new Date().toISOString(),
      seuil: demande.seuil, lignes: [], liaisons: [], annule: false, expire: maintenant + DUREE_MS,
    }
    this.connus.set(releve.id, releve)
    const poser = (r: ResultatReleve) => Object.assign(releve, r)
    void mener(demande, sonde, { surProgres: poser, annule: () => releve.annule })
      .then(poser)
      .catch(() => undefined)
      .finally(() => {
        releve.etat = releve.annule ? 'annule' : 'fini'
        releve.fin = new Date().toISOString()
        releve.expire = Date.now() + DUREE_MS
      })
    return releve
  }

  lire(id: string): Releve | undefined {
    const releve = this.connus.get(id)
    if (!releve) return undefined
    const { annule: _annule, expire: _expire, ...visible } = releve
    return visible
  }

  annuler(id: string): boolean {
    const releve = this.connus.get(id)
    if (!releve) return false
    releve.annule = true
    return true
  }
}
