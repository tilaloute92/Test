import { apparenceCourante, boiteAccroche, debordBas, retraitRepartition } from './empreinte'
import { midpointOf, type LinkGeometry, type Point } from './routing'
import type { CadreAEviter, Rectangle } from './cadres'
import { separer, type Latitude, type TraitASeparer } from './separer'
import { NODE_H, NODE_W, type LayoutDirection } from '../types'

/**
 * Tracés rangés.
 *
 * Le tracé historique relie deux équipements sans regarder le reste du plan : un coude à
 * mi-hauteur, quoi qu'il y ait sur le chemin. Tant que le schéma est petit, cela suffit. Sur
 * un schéma redondé, les coudes de quarante liaisons tombent dans la même bande, les
 * liaisons qui sautent une rangée passent sous les équipements de cette rangée, et le plan
 * devient une pelote.
 *
 * Ce module trace toutes les liaisons **ensemble**, en connaissant le plan :
 *
 * - les équipements sont lus par **rangées** ; l'espace entre deux rangées est un
 *   **couloir**, seul endroit où une liaison a le droit de se déplacer de côté ;
 * - une liaison qui saute une ou plusieurs rangées les traverse par un **passage** libre,
 *   entre deux équipements, jamais sous l'un d'eux ;
 * - dans un couloir, chaque déplacement reçoit sa **piste** : deux tronçons qui se
 *   recouvriraient n'ont jamais la même, et l'ordre des pistes est choisi pour que les
 *   montées et les descentes coupent le moins de tronçons possible.
 *
 * Deux réglages donnent des dessins différents à partir de la même lecture du plan : chaque
 * liaison sur sa piste, ou les liaisons d'un même équipement réunies en un tronc ; et la
 * façon de tourner — angle arrondi, virage ample, coin coupé à 45°.
 *
 * Il n'y a pas de tracé « en ligne droite » : entre deux rangées proches et des équipements
 * éloignés, deux droites voisines partent presque parallèles et se confondent sur toute leur
 * longueur. Seules des pistes les tiennent à distance.
 *
 * ## Aucune liaison n'en recouvre une autre
 *
 * C'est la règle du module, et elle tient par construction plutôt que par correction après
 * coup. Deux traits ne peuvent se confondre que de trois façons, toutes fermées :
 *
 * - deux déplacements sur la même piste — impossible, deux déplacements qui se frôlent
 *   reçoivent des pistes différentes ;
 * - deux traits dans le même passage — impossible, chaque passage est réservé, avec un écart ;
 * - une liaison qui descend d'un équipement et une autre qui monte vers celui d'en dessous,
 *   au même endroit — impossible, les accroches du bas sont posées en dernier, en évitant
 *   tout ce qui descend déjà dans le couloir.
 *
 * Reste le tronc commun du « peigne », où des liaisons partagent un trait exprès : il est
 * signalé comme tel (`troncs`), avec une pastille à chaque division.
 *
 * ## Ni le long d'un cadre, ni sur son titre
 *
 * Un trait qui suit le bord pointillé d'une zone se confond avec lui : à l'œil, ce sont encore
 * deux lignes superposées. Quand on lui donne les cadres affichés (`cadres`), le tracé tient
 * donc ses pistes à l'écart de leurs bords et de leurs titres, et ses passages à l'écart de
 * leurs flancs. Un trait peut toujours **couper** un bord — il le faut bien pour entrer dans
 * une zone — mais il ne le longe pas.
 *
 * Tout est calculé dans un repère « travers / avancée » : l'avancée est le sens des couches
 * (vers le bas, ou vers la droite pour un schéma de gauche à droite), le travers est l'autre
 * axe. Le même code sert donc aux deux sens.
 */

/** Façon de tourner : angle arrondi, virage ample, ou coin coupé à 45° (plan de métro). */
export type Coins = 'arrondis' | 'amples' | 'coupes'

/** Une liaison à tracer — ou un faisceau, déjà réuni en un seul trait. */
export interface FilATracer {
  id: string
  from: string
  to: string
  /**
   * Ce à quoi ressemble le trait (couleur, pointillé, simple ou double). Deux fils de même
   * aspect peuvent partager un tronc ; deux fils d'aspects différents se recouvriraient.
   */
  aspect: string
}

export interface NoeudATracer {
  id: string
  x: number
  y: number
  /** Type de l'équipement : sert à connaître la largeur de sa figure (voir `accroche`). */
  kind?: string
}

export interface OptionsTraces {
  direction: LayoutDirection
  /**
   * Demi-largeur sur laquelle les liaisons peuvent toucher un équipement de ce type, quand sa
   * figure est plus étroite — ou plus large — que la zone habituelle. Les accroches s'y
   * tiennent tant qu'elles y logent : un trait ne s'arrête pas à côté de son équipement.
   */
  accroche?: (type: string) => number | undefined
  /**
   * Réunir en un tronc les liaisons de même aspect qui quittent un équipement : le tronc se
   * divise au-dessus de chaque destinataire, à la manière d'un peigne.
   */
  troncs?: boolean
  coins?: Coins
  /** Cadres affichés sur le plan : les traits ne longent pas leurs bords, ni ne barrent leurs titres. */
  cadres?: CadreAEviter[]
  /** Tracés dessinés à la main : ils passent où on les a mis, et les autres s'en écartent. */
  fixes?: TraitFixe[]
}

/** Tracé imposé par l'utilisateur : points de passage, accroche posée, forme choisie. */
export interface TraitFixe {
  id: string
  points: Point[]
  from: string
  to: string
}

/** Point où un tronc se divise : on y pose une pastille, pour le distinguer d'un croisement. */
export interface Jonction {
  x: number
  y: number
  /** Liaison dont la pastille reprend la couleur. */
  fil: string
}

export interface ResultatTraces {
  geometries: Map<string, LinkGeometry>
  jonctions: Jonction[]
  /**
   * Tronc de chaque liaison. Deux liaisons d'un même tronc se recouvrent exprès, sur leur
   * partie commune : ce n'est pas une superposition à signaler.
   */
  troncs: Map<string, string>
  /**
   * Place demandée dans chaque couloir : nombre de pistes, et hauteur dont il dispose. Le
   * placement automatique s'en sert pour écarter deux rangées trop serrées.
   */
  couloirs: Encombrement[]
  /**
   * Place des titres de cadres, par clé de cadre. Un titre glisse le long du bord de son
   * cadre jusqu'à un endroit qu'aucune liaison ne traverse ; le plan l'écrit là.
   */
  titres: Map<string, Rectangle>
  /**
   * Le plan se lit en rangées : des équipements alignés, séparés par des couloirs. C'est la
   * condition de ce tracé ; sur un plan posé librement, mieux vaut le tracé libre (`libre.ts`).
   */
  lisible: boolean
  /** Angles de chaque tracé, avant arrondi : ce que lit un autre tracé pour s'en écarter. */
  angles: Map<string, Point[]>
  /** Les tracés tels qu'ils ont été écrits : de quoi les réécrire avec ceux d'un autre calcul. */
  ecrits: TraitAEcrire[]
  /** Équipements d'une rangée qui n'en est pas une : leurs liaisons sont mieux tracées librement. */
  irreguliers: Set<string>
  /** Couples de liaisons qu'on n'a pas su séparer : deux tracés imposés, le plus souvent. */
  restantes: [string, string][]
}

export interface Encombrement {
  /** Rangée qui suit le couloir, comptée depuis l'amont ; le dernier suit la dernière. */
  rangee: number
  pistes: number
  hauteur: number
  /**
   * Position, sur l'avancée, du premier équipement qui suit le couloir : tout ce qui est à
   * partir de là se décale quand on élargit le couloir. Infinie pour le dernier couloir.
   */
  depuis: number
  /**
   * Hauteur qui manque au couloir pour loger ses pistes à l'aise, hors des bords de cadres et
   * des titres. Le placement automatique écarte les rangées d'autant.
   */
  manque: number
  /** Les pistes ont dû se serrer, ou mordre sur un cadre : le couloir demande de la place. */
  etroit: boolean
}

/** Retrait entre une rangée d'équipements et la première piste du couloir. */
const MARGE = 9
/** Écart entre deux pistes voisines, tant que le couloir a la place. */
const PAS_PISTE = 13
/** En dessous, deux pistes se lisent mal : le couloir est déclaré trop étroit. */
const PISTE_MIN = 6
/** Plancher absolu : deux pistes ne se touchent jamais, quitte à déborder du couloir. */
const PISTE_PLANCHER = 4
/** Écart que le placement automatique réserve entre deux pistes d'un couloir chargé. */
const PAS_AISE = 10
/** Écarts essayés, du plus confortable au plus serré, quand des cadres encombrent un couloir. */
const PAS_ESSAYES = [13, 11, 10, 9, 8, 7, 6]
/** Écarts acceptés pour qu'aucun trait ne traverse un titre : on ne serre pas trop pour cela. */
const PAS_SOIGNES = [13, 11, 10, 9, 8]
/**
 * Distance gardée entre un trait et le bord d'un cadre qu'il longerait. À moins, le trait et
 * le pointillé se lisent comme un seul bord épais.
 */
const GARDE_CADRE = 9
/**
 * Écart voulu entre les cadres de deux rangées qui se suivent. Deux pointillés à deux pixels
 * l'un de l'autre se lisent, eux aussi, comme des lignes superposées.
 */
const ECART_CADRES = 14
/** Marge gardée autour d'un titre de cadre. */
const GARDE_TITRE = 3
/** Longueur à partir de laquelle un trait « longe » un bord : en dessous, il ne fait que le couper. */
const LONGE = 10
/**
 * Marge intérieure d'un cadre, fermée aux pistes qui ne font que passer : un trait qui court
 * entre le pointillé et les équipements semble appartenir au cadre.
 */
const GARDE_DEDANS = 34
/** Écart entre deux accroches voisines sur le bord d'un équipement. */
const PAS_ACCROCHE = 18
const ACCROCHE_MIN = 6
/** Écart entre deux liaisons qui empruntent le même passage. */
const PAS_COLONNE = 11
const COLONNE_MIN = 7
/** Jeu gardé de part et d'autre d'un équipement par une liaison qui passe à côté. */
const JEU = 7
const JEU_MIN = 4
/** Distance à laquelle on contourne un équipement quand rien n'oblige à le serrer. */
const RECUL = 23
/** Deux tronçons plus proches que cela ne partagent pas une piste : ils se toucheraient. */
const PROCHE = 12
/** Deux traits parallèles plus proches que cela se confondent à l'œil. */
const ECART_TRAITS = 6
/**
 * Deux voisins d'une rangée peuvent se serrer de près — « Ranger » pose les paires redondées
 * presque bord à bord. Au-delà de ce recouvrement, ce n'est plus une rangée mais une pile.
 */
const CHEVAUCHEMENT = 20
/** Profondeur des couloirs situés au-dessus de la première rangée et sous la dernière. */
const HORS_PLAN = 58
/** Taille d'un coin coupé, tant que les traits voisins sont assez loin. */
const BISEAU = 14
const BISEAU_MIN = 5
/** Rayon des angles : discret, ou ample pour les courbes. */
const RAYON = 7
const RAYON_AMPLE = 30
/** Surcoût d'un passage qui n'est ni sous le départ ni au-dessus de l'arrivée. */
const PRIX_DETOUR = 24
/** Surcoût d'un passage qui coupe la liaison de deux équipements voisins (une grappe). */
const PRIX_VOISINS = 60
/** Ce que coûte d'entrer dans un cadre auquel la liaison n'a pas affaire : un détour vaut mieux. */
const PRIX_CADRE = 120
/** Distance à laquelle un passage se tient d'un tel cadre, quand il a la place de l'éviter. */
const AU_LARGE = 14

interface Place {
  id: string
  /** Position sur le travers. */
  c: number
  /** Position sur l'avancée. */
  m: number
  rangee: number
  /** Place dans la rangée, depuis le début du travers. */
  rang: number
  /** Demi-largeur où ses accroches se répartissent d'ordinaire. */
  utile: number
}

interface Rangee {
  repere: number
  noeuds: Place[]
  /** Début et fin de la rangée sur l'avancée, nom des équipements compris. */
  debut: number
  fin: number
}

/** Déplacement de côté, dans un couloir. */
interface Saut {
  couloir: number
  de: number
  a: number
  piste: number
}

interface Parcours {
  fil: FilATracer
  /**
   * « entre » : d'une rangée à une autre. « voisins » : deux équipements côte à côte.
   * « detour » : deux équipements de la même rangée séparés par d'autres — la liaison
   * contourne par un couloir.
   */
  genre: 'entre' | 'voisins' | 'detour'
  /** « entre » : l'équipement amont puis l'aval. Sinon : dans l'ordre du travers. */
  a: Place
  b: Place
  ancreA: number
  ancreB: number
  sauts: Saut[]
  /** Liaison qui saute des rangées : le rameau avec lequel elle les traverse. */
  rameau: Rameau | null
  /** Ce qui quitte l'équipement amont par la même accroche. */
  tronc: Tronc | null
  /** « detour » : le couloir emprunté, et s'il est après la rangée (dessous) ou avant. */
  couloir: number
  apres: boolean
  /** « voisins » : décalage sur l'avancée, quand deux liaisons relient le même couple. */
  decalage: number
}

/**
 * Liaisons qui traversent ensemble les rangées intermédiaires. Hors « peigne », chaque
 * liaison a le sien. En « peigne », celles qui ont le même départ, le même aspect et la même
 * rangée d'arrivée descendent d'un seul trait et ne se séparent qu'au-dessus de leurs
 * destinataires.
 */
interface Rameau {
  cle: string
  source: Place
  membres: Parcours[]
  /** Première rangée traversée. */
  premiere: number
  /** Passage emprunté dans chaque rangée traversée. */
  colonnes: number[]
  /** Piste du dernier couloir, celui où le rameau se divise. */
  piste: number | null
}

/** Ce qui quitte un équipement par une même accroche : une liaison, ou tout un tronc. */
interface Tronc {
  cle: string
  source: Place
  membres: Parcours[]
  ancre: number
  /** Piste du premier couloir, celui où le tronc se divise. */
  piste: number | null
}

/** Ce qui se dispute une piste dans un couloir : un déplacement, ou un tronc entier. */
interface Unite {
  cle: string
  couloir: number
  min: number
  max: number
  /** Traits qui relient la piste à la rangée amont. */
  montants: number[]
  /** Traits qui relient la piste à la rangée aval. */
  descentes: number[]
  /** Déplacements qui partagent cette piste. */
  sauts: Saut[]
  /** Liaison dont une pastille de division reprend la couleur. */
  fil: string
  poser?: (piste: number) => void
}

/** Ce qui se dispute une place sur le bord d'un équipement. */
interface Attache {
  cle: string
  /** Liaisons que porte l'accroche. */
  fils: string[]
  /** Où va le trait : sert à ranger les accroches dans l'ordre de leurs destinations. */
  cible: () => number
  /** Position qui rendrait le trait droit, si l'accroche peut s'y mettre. */
  vise: () => number | null
  poser: (c: number) => void
  /** Position retenue. */
  c: number
}

/** Trait qui parcourt un couloir dans le sens de l'avancée, à une position donnée. */
interface Verticale {
  c: number
  fils: string[]
}

/** Point d'un tracé ; `coupe` est la taille du coin coupé qu'il peut recevoir. */
type Repere = { c: number; m: number; coupe?: number }

const moyenne = (valeurs: number[]) => valeurs.reduce((total, valeur) => total + valeur, 0) / valeurs.length

/** Valeurs distinctes, à un demi-pixel près, dans l'ordre. */
function distinctes(valeurs: number[]): number[] {
  const triees = [...valeurs].sort((a, b) => a - b)
  return triees.filter((valeur, index) => index === 0 || valeur - triees[index - 1] >= 0.75)
}

/**
 * Ordre des pistes dans un couloir.
 *
 * Mettre une unité au-dessus d'une autre a un prix : chaque descente de la première qui
 * tombe dans l'étendue de la seconde la coupe, et chaque montant de la seconde qui tombe
 * dans l'étendue de la première aussi. Pire qu'une coupe : une descente et un montant au
 * même endroit se recouvriraient sur toute la hauteur qui sépare les deux pistes. Les
 * accroches sont posées pour que cela n'arrive pas ; le prix fort est là en dernier rempart.
 */
function coutAuDessus(dessus: Unite, dessous: Unite): number {
  let total = 0
  for (const x of dessus.descentes) {
    if (x > dessous.min + 0.5 && x < dessous.max - 0.5) total += 1
    for (const y of dessous.montants) if (Math.abs(x - y) < ECART_TRAITS) total += 60
  }
  for (const x of dessous.montants) {
    if (x > dessus.min + 0.5 && x < dessus.max - 0.5) total += 1
  }
  return total
}

const seGenent = (a: Unite, b: Unite) => a.min < b.max + PROCHE && b.min < a.max + PROCHE

/**
 * Vrai si `haut` doit passer avant `bas` : un trait de `haut` rejoint la rangée amont là où un
 * trait de `bas` rejoint la rangée aval. Dans l'autre ordre, les deux se recouvriraient.
 */
const doitPreceder = (haut: Unite, bas: Unite) =>
  haut.montants.some((x) => bas.descentes.some((y) => Math.abs(x - y) < ECART_TRAITS))

/** Range les unités d'un couloir sur des pistes numérotées depuis l'amont. */
function rangerPistes(unites: Unite[]): Map<Unite, number> {
  const score = new Map<Unite, number>()
  for (const unite of unites) {
    let total = 0
    for (const autre of unites) {
      if (autre === unite || !seGenent(unite, autre)) continue
      total += coutAuDessus(autre, unite) - coutAuDessus(unite, autre)
    }
    score.set(unite, total)
  }
  const ordre = [...unites].sort(
    (a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || a.min - b.min || a.cle.localeCompare(b.cle),
  )

  /*
    Les obligations d'abord : une unité ne se place qu'après celles qui doivent la précéder.
    Tri topologique, dans l'ordre du score ; un cycle (rarissime) se rompt au premier venu.
  */
  const avant = new Map<Unite, Unite[]>()
  for (const unite of ordre) {
    avant.set(unite, ordre.filter((autre) => autre !== unite && doitPreceder(autre, unite) && !doitPreceder(unite, autre)))
  }
  const restantes = [...ordre]
  ordre.length = 0
  const placees = new Set<Unite>()
  while (restantes.length > 0) {
    let index = restantes.findIndex((unite) => (avant.get(unite) ?? []).every((autre) => placees.has(autre)))
    if (index < 0) index = 0
    const [unite] = restantes.splice(index, 1)
    ordre.push(unite)
    placees.add(unite)
  }

  // Puis des échanges de voisins affinent l'ordre, sans défaire une obligation.
  for (let passe = 0; passe < ordre.length + 2; passe += 1) {
    let echange = false
    for (let i = 0; i < ordre.length - 1; i += 1) {
      const haut = ordre[i]
      const bas = ordre[i + 1]
      if (!seGenent(haut, bas)) continue
      if (doitPreceder(haut, bas) && !doitPreceder(bas, haut)) continue
      if (coutAuDessus(haut, bas) > coutAuDessus(bas, haut)) {
        ordre[i] = bas
        ordre[i + 1] = haut
        echange = true
      }
    }
    if (!echange) break
  }

  // Deux unités qui ne se gênent pas partagent une piste : on tasse vers l'amont.
  const niveaux = new Map<Unite, number>()
  ordre.forEach((unite, index) => {
    let niveau = 0
    for (let j = 0; j < index; j += 1) {
      if (seGenent(ordre[j], unite)) niveau = Math.max(niveau, (niveaux.get(ordre[j]) ?? 0) + 1)
    }
    niveaux.set(unite, niveau)
  })
  return niveaux
}

/** Retire d'une ligne brisée les points confondus, puis ceux qui ne marquent aucun angle. */
function nettoyer(points: Repere[]): Repere[] {
  const nets = points.filter(
    (point, index) =>
      index === 0 || Math.abs(point.c - points[index - 1].c) > 0.5 || Math.abs(point.m - points[index - 1].m) > 0.5,
  )
  return nets.filter((point, index) => {
    if (index === 0 || index === nets.length - 1) return true
    const avant = nets[index - 1]
    const apres = nets[index + 1]
    const memeC = Math.abs(avant.c - point.c) < 0.5 && Math.abs(point.c - apres.c) < 0.5
    const memeM = Math.abs(avant.m - point.m) < 0.5 && Math.abs(point.m - apres.m) < 0.5
    return !memeC && !memeM
  })
}

/**
 * Coupe chaque coin d'une ligne brisée : deux points à la place d'un. Chaque coin a sa taille,
 * réglée sur l'écart des traits voisins — deux coins coupés trop grands, l'un derrière
 * l'autre, mettraient leurs biais bout à bout.
 */
export function biseauter(points: Point[], coupes: number[]): Point[] {
  if (points.length < 3) return points
  const sortie: Point[] = [points[0]]
  for (let i = 1; i < points.length - 1; i += 1) {
    const avant = points[i - 1]
    const coin = points[i]
    const apres = points[i + 1]
    const entree = Math.hypot(coin.x - avant.x, coin.y - avant.y)
    const sortieLongueur = Math.hypot(apres.x - coin.x, apres.y - coin.y)
    const coupe = Math.min(coupes[i] ?? BISEAU_MIN, entree / 2, sortieLongueur / 2)
    if (coupe < 3) {
      sortie.push(coin)
      continue
    }
    sortie.push(
      { x: coin.x + ((avant.x - coin.x) / entree) * coupe, y: coin.y + ((avant.y - coin.y) / entree) * coupe },
      { x: coin.x + ((apres.x - coin.x) / sortieLongueur) * coupe, y: coin.y + ((apres.y - coin.y) / sortieLongueur) * coupe },
    )
  }
  sortie.push(points[points.length - 1])
  return sortie
}

const nombre = (valeur: number) => String(Math.round(valeur * 100) / 100)

/**
 * Chemin SVG d'une ligne brisée, angles arrondis.
 *
 * Le premier et le dernier tronçon se donnent en entier à leur virage ; les autres n'en
 * donnent que la moitié, puisqu'ils en servent deux. Avec un grand rayon, la liaison quitte
 * l'équipement en tournant déjà : c'est ce qui fait les « courbes ».
 */
export function chemin(points: Point[], rayon: number): string {
  if (points.length < 2) return ''
  let d = `M ${nombre(points[0].x)} ${nombre(points[0].y)}`
  for (let i = 1; i < points.length - 1; i += 1) {
    const avant = points[i - 1]
    const coin = points[i]
    const apres = points[i + 1]
    const entree = Math.hypot(coin.x - avant.x, coin.y - avant.y)
    const sortie = Math.hypot(apres.x - coin.x, apres.y - coin.y)
    const rayonEntree = Math.min(rayon, i === 1 ? entree : entree / 2)
    const rayonSortie = Math.min(rayon, i === points.length - 2 ? sortie : sortie / 2)
    if (rayon <= 0 || rayonEntree < 1 || rayonSortie < 1) {
      d += ` L ${nombre(coin.x)} ${nombre(coin.y)}`
      continue
    }
    const debut = { x: coin.x + ((avant.x - coin.x) / entree) * rayonEntree, y: coin.y + ((avant.y - coin.y) / entree) * rayonEntree }
    const fin = { x: coin.x + ((apres.x - coin.x) / sortie) * rayonSortie, y: coin.y + ((apres.y - coin.y) / sortie) * rayonSortie }
    d += ` L ${nombre(debut.x)} ${nombre(debut.y)} Q ${nombre(coin.x)} ${nombre(coin.y)} ${nombre(fin.x)} ${nombre(fin.y)}`
  }
  const dernier = points[points.length - 1]
  return `${d} L ${nombre(dernier.x)} ${nombre(dernier.y)}`
}

/**
 * Le même tracé, déplacé d'un bloc : ses deux équipements ont glissé ensemble, du même pas.
 *
 * Un chemin écrit par `chemin` ne contient que des points — départ, tronçons, virages — donnés
 * par couples « x y » : on les décale tous, sans rien recalculer.
 */
export function glisserTrace(geometry: LinkGeometry, dx: number, dy: number): LinkGeometry {
  const glisse = (point: Point): Point => ({ x: point.x + dx, y: point.y + dy })
  const etiquette = geometry.etiquette
  return {
    ...geometry,
    d: geometry.d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x: string, y: string) => `${nombre(Number(x) + dx)} ${nombre(Number(y) + dy)}`),
    mid: glisse(geometry.mid),
    points: geometry.points.map(glisse),
    nodes: geometry.nodes.map(glisse),
    waypoints: geometry.waypoints.map(glisse),
    etiquette: etiquette && {
      ...etiquette,
      x: etiquette.x + dx,
      y: etiquette.y + dy,
      troncon: etiquette.troncon && [glisse(etiquette.troncon[0]), glisse(etiquette.troncon[1])],
    },
  }
}

/** Un tracé prêt à être écrit : ses angles, dans le sens où il se dessine. */
export interface TraitAEcrire {
  id: string
  angles: Point[]
  /** Taille du coin coupé que chaque angle peut recevoir. */
  coupes: number[]
  /** Le tracé est donné de l'arrivée de la liaison vers son départ. */
  inverse: boolean
  /** Il partage son départ avec d'autres : il se dessine depuis le tronc. */
  partage: boolean
  etiquette?: LinkGeometry['etiquette']
}

/**
 * Écrit les tracés : coins arrondis, amples ou coupés, chemin SVG, milieu pour l'étiquette.
 *
 * Coins coupés : deux biais de même pente, l'un derrière l'autre, se prolongeraient en un seul
 * trait. Un coin raboté par un tronçon court peut tomber dans l'axe d'un autre ; on raccourcit
 * alors le plus grand des deux, jusqu'à ce qu'il ne reste rien de commun.
 */
export function ecrireTraits(traits: TraitAEcrire[], coins: Coins, troncs: Map<string, string>): Map<string, LinkGeometry> {
  const rayon = coins === 'coupes' ? 0 : coins === 'amples' ? RAYON_AMPLE : RAYON
  if (coins === 'coupes') {
    for (let tour = 0; tour < 6; tour += 1) {
      interface Biais {
        trait: number
        coin: number
        de: Point
        a: Point
      }
      const biais: Biais[] = []
      traits.forEach((trait, index) => {
        const points = biseauter(trait.angles, trait.coupes)
        // Chaque coin coupé a laissé deux points : on retrouve à quel coin ils appartiennent.
        let coin = 1
        for (let i = 0; i < points.length - 1; i += 1) {
          const dx = points[i + 1].x - points[i].x
          const dy = points[i + 1].y - points[i].y
          if (Math.abs(dx) < 0.5 || Math.abs(dy) < 0.5) continue
          while (
            coin < trait.angles.length - 1 &&
            Math.hypot(trait.angles[coin].x - points[i].x, trait.angles[coin].y - points[i].y) > trait.coupes[coin] + 0.5
          ) {
            coin += 1
          }
          biais.push({ trait: index, coin, de: points[i], a: points[i + 1] })
        }
      })
      let retouche = false
      for (let i = 0; i < biais.length; i += 1) {
        for (let j = i + 1; j < biais.length; j += 1) {
          const x = biais[i]
          const y = biais[j]
          if (x.trait === y.trait) continue
          const tronc = troncs.get(traits[x.trait].id)
          if (tronc !== undefined && tronc === troncs.get(traits[y.trait].id)) continue
          const ux = x.a.x - x.de.x
          const uy = x.a.y - x.de.y
          const vx = y.a.x - y.de.x
          const vy = y.a.y - y.de.y
          // Même pente : les deux biais montent, ou descendent, du même côté.
          if (ux * uy * (vx * vy) <= 0) continue
          const longueur = Math.hypot(ux, uy)
          const ecart = Math.abs((y.de.x - x.de.x) * uy - (y.de.y - x.de.y) * ux) / longueur
          if (ecart >= ECART_TRAITS / 2) continue
          const le = (p: Point) => ((p.x - x.de.x) * ux + (p.y - x.de.y) * uy) / longueur
          const commun = Math.min(longueur, Math.max(le(y.de), le(y.a))) - Math.max(0, Math.min(le(y.de), le(y.a)))
          if (commun <= 1) continue
          const grand = (traits[x.trait].coupes[x.coin] ?? 0) >= (traits[y.trait].coupes[y.coin] ?? 0) ? x : y
          const coupes = traits[grand.trait].coupes
          // Deux droites tirées en biais : il n'y a pas de coin à raboter.
          if (!(coupes[grand.coin] > 0)) continue
          coupes[grand.coin] = Math.max(0, coupes[grand.coin] - commun / Math.SQRT2 - 2)
          retouche = true
        }
      }
      if (!retouche) break
    }
  }

  const geometries = new Map<string, LinkGeometry>()
  for (const trait of traits) {
    const points = coins === 'coupes' ? biseauter(trait.angles, trait.coupes) : trait.angles
    const ordonnes = trait.inverse ? [...points].reverse() : points
    /*
      Les branches d'un tronc se dessinent toutes depuis le tronc : sur un trait pointillé,
      leurs tirets tombent alors au même endroit au lieu de se brouiller.
    */
    geometries.set(trait.id, {
      d: chemin(trait.partage ? points : ordonnes, rayon),
      shape: points.length === 2 ? 'straight' : 'orthogonal',
      mid: midpointOf(ordonnes),
      points: ordonnes,
      nodes: [ordonnes[0], ordonnes[ordonnes.length - 1]],
      waypoints: [],
      etiquette: trait.etiquette,
    })
  }
  return geometries
}

export function tracerFils(noeuds: NoeudATracer[], fils: FilATracer[], options: OptionsTraces): ResultatTraces {
  const geometries = new Map<string, LinkGeometry>()
  const jonctions: Jonction[] = []
  const troncsDesFils = new Map<string, string>()
  const encombrement: Encombrement[] = []
  const titresPoses = new Map<string, Rectangle>()
  const resultat: ResultatTraces = {
    geometries,
    jonctions,
    troncs: troncsDesFils,
    couloirs: encombrement,
    titres: titresPoses,
    lisible: true,
    angles: new Map(),
    ecrits: [],
    irreguliers: new Set(),
    restantes: [],
  }
  if (noeuds.length === 0) return resultat

  const vertical = options.direction !== 'LR'
  const boite = boiteAccroche()
  /** Demi-dimensions du cadre que touchent les liaisons, sur le travers et sur l'avancée. */
  const demiC = (vertical ? boite.w : boite.h) / 2
  const demiM = (vertical ? boite.h : boite.w) / 2
  // Un symbole porte son nom dessous, plus large que lui : c'est la place à contourner.
  const large = apparenceCourante() === 'symboles' ? 62 : NODE_W / 2
  const emprise = vertical
    ? { cAvant: large, cApres: large, mAvant: demiM, mApres: demiM + debordBas() }
    : { cAvant: demiC, cApres: demiC + debordBas(), mAvant: large, mApres: large }
  const point = (c: number, m: number): Point => (vertical ? { x: c, y: m } : { x: m, y: c })
  const enPlan = (points: Repere[]): Point[] => points.map((p) => point(p.c, p.m))

  /* ---- Rangées et couloirs ---------------------------------------------------------- */

  const utileHabituel = Math.max(4, demiC - retraitRepartition())
  const places = new Map<string, Place>()
  for (const noeud of noeuds) {
    const figure = noeud.kind === undefined ? undefined : options.accroche?.(noeud.kind)
    places.set(noeud.id, {
      id: noeud.id,
      c: vertical ? noeud.x : noeud.y,
      m: vertical ? noeud.y : noeud.x,
      rangee: 0,
      rang: 0,
      utile: Math.min(demiC - 3, figure ?? utileHabituel),
    })
  }
  /*
    Une rangée réunit les équipements qui se suivent sans laisser la place d'un couloir : tant
    que le haut du suivant n'est pas franchement sous le bas des précédents, il est des leurs.
    Deux rangées ne se chevauchent donc jamais, où que les équipements aient été posés — un
    couloir a toujours une hauteur.
  */
  const tolerance = (vertical ? NODE_H : NODE_W) * 0.6
  const rangees: Rangee[] = []
  let basCourant = -Infinity
  for (const place of [...places.values()].sort((a, b) => a.m - b.m || a.c - b.c || a.id.localeCompare(b.id))) {
    const courante = rangees[rangees.length - 1]
    if (courante && place.m - emprise.mAvant < basCourant + 2 * MARGE) {
      courante.noeuds.push(place)
      basCourant = Math.max(basCourant, place.m + emprise.mApres)
    } else {
      rangees.push({ repere: place.m, noeuds: [place], debut: 0, fin: 0 })
      basCourant = place.m + emprise.mApres
    }
  }
  rangees.forEach((rangee, index) => {
    rangee.noeuds.sort((a, b) => a.c - b.c || a.id.localeCompare(b.id))
    rangee.noeuds.forEach((place, rang) => {
      place.rangee = index
      place.rang = rang
    })
    rangee.debut = Math.min(...rangee.noeuds.map((place) => place.m)) - emprise.mAvant
    rangee.fin = Math.max(...rangee.noeuds.map((place) => place.m)) + emprise.mApres
    /*
      Une vraie rangée : des équipements à la même hauteur, à peu de chose près, et côte à
      côte. Un escalier, une pile, deux équipements l'un sur l'autre ne se lisent pas ainsi.
    */
    const hauteurs = rangee.noeuds.map((place) => place.m)
    let reguliere = Math.max(...hauteurs) - Math.min(...hauteurs) <= tolerance
    for (let i = 1; i < rangee.noeuds.length; i += 1) {
      if (rangee.noeuds[i].c - rangee.noeuds[i - 1].c < emprise.cAvant + emprise.cApres - CHEVAUCHEMENT) reguliere = false
    }
    if (!reguliere) {
      resultat.lisible = false
      for (const place of rangee.noeuds) resultat.irreguliers.add(place.id)
    }
  })

  /** Le couloir `k` précède la rangée `k` ; le dernier suit la dernière rangée. */
  const couloir = (k: number): { debut: number; fin: number } => {
    const debut = k > 0 ? rangees[k - 1].fin + MARGE : rangees[0].debut - HORS_PLAN
    const fin = k < rangees.length ? rangees[k].debut - MARGE : rangees[rangees.length - 1].fin + HORS_PLAN
    return { debut, fin }
  }

  const libre = (rangee: Rangee, c: number, jeu = JEU): boolean =>
    rangee.noeuds.every((place) => c < place.c - emprise.cAvant - jeu || c > place.c + emprise.cApres + jeu)

  /** Intervalles du travers que n'occupe aucun équipement des rangées données. */
  const intervallesLibres = (premiere: number, derniere: number, jeu: number): [number, number][] => {
    const pris: [number, number][] = []
    for (let r = premiere; r <= derniere; r += 1) {
      for (const place of rangees[r].noeuds) pris.push([place.c - emprise.cAvant - jeu, place.c + emprise.cApres + jeu])
    }
    pris.sort((x, y) => x[0] - y[0])
    const libres: [number, number][] = []
    let curseur = -Infinity
    for (const [debut, fin] of pris) {
      if (debut > curseur) libres.push([curseur, debut])
      curseur = Math.max(curseur, fin)
    }
    libres.push([curseur, Infinity])
    return libres
  }

  /* ---- Cadres : ce que les traits ne doivent ni longer ni barrer --------------------- */

  /**
   * Zone à éviter. Un bord de cadre ne gêne que les traits qui vont dans son sens : `travers`
   * pour un bord que suivrait une piste, `avancee` pour un flanc que suivrait un passage. Un
   * titre gêne dans les deux sens. `seuil` : longueur commune à partir de laquelle un trait
   * « suit » la zone au lieu de la couper.
   */
  interface Obstacle {
    c0: number
    c1: number
    m0: number
    m1: number
    seuil: number
    sens: 'travers' | 'avancee' | 'titre'
    /** Bord qui ouvre le cadre sur l'avancée (`tete`) ou qui le ferme (`pied`), et son cadre. */
    bord?: 'tete' | 'pied'
    cadre?: number
    /** Bord commun à deux boîtes d'un même groupe : il n'a pas d'extérieur. */
    soude?: boolean
  }
  /**
   * Titre d'un cadre : il peut glisser le long du bord, jusqu'à `a`. `pied` est la position
   * du bord opposé sur l'avancée, quand le titre a le droit de s'y poser.
   */
  interface Titre {
    cle: string
    obstacle: Obstacle
    a: number
    pied: number | null
  }
  const obstacles: Obstacle[] = []
  const titres: Titre[] = []
  const enTravers = (r: Rectangle) =>
    vertical
      ? { c0: r.x, c1: r.x + r.width, m0: r.y, m1: r.y + r.height }
      : { c0: r.y, c1: r.y + r.height, m0: r.x, m1: r.x + r.width }
  const groupeDe = (cadre: CadreAEviter) => (cadre.cle ?? '').replace(/#\d+$/, '')
  for (const [numero, cadre] of (options.cadres ?? []).entries()) {
    const { c0, c1, m0, m1 } = enTravers(cadre)
    // Bord accolé à celui d'une autre boîte du même groupe (une zone sur deux rangées).
    const soude = (bord: number, cote: 'm0' | 'm1') =>
      groupeDe(cadre) !== '' &&
      (options.cadres ?? []).some((autre, j) => {
        if (j === numero || groupeDe(autre) !== groupeDe(cadre)) return false
        const e = enTravers(autre)
        return Math.abs(e[cote] - bord) < 2 && Math.min(e.c1, c1) - Math.max(e.c0, c0) > 0
      })
    // Les quatre bords : des bandes minces, qu'un trait peut couper mais pas suivre.
    obstacles.push(
      { c0, c1, m0: m0 - GARDE_CADRE, m1: m0 + GARDE_CADRE, seuil: LONGE, sens: 'travers', bord: 'tete', cadre: numero, soude: soude(m0, 'm1') },
      { c0, c1, m0: m1 - GARDE_CADRE, m1: m1 + GARDE_CADRE, seuil: LONGE, sens: 'travers', bord: 'pied', cadre: numero, soude: soude(m1, 'm0') },
      { c0: c0 - GARDE_CADRE, c1: c0 + GARDE_CADRE, m0, m1, seuil: LONGE, sens: 'avancee' },
      { c0: c1 - GARDE_CADRE, c1: c1 + GARDE_CADRE, m0, m1, seuil: LONGE, sens: 'avancee' },
    )
    // Le titre : aucun trait ne le traverse, dans un sens ni dans l'autre.
    if (cadre.titre) {
      const t = enTravers(cadre.titre)
      const obstacle: Obstacle = {
        c0: t.c0 - GARDE_TITRE,
        c1: t.c1 + GARDE_TITRE,
        m0: t.m0 - GARDE_TITRE,
        m1: t.m1 + GARDE_TITRE,
        seuil: 1,
        sens: 'titre',
      }
      obstacles.push(obstacle)
      titres.push({ cle: cadre.cle ?? '', obstacle, a: c1 - (t.c0 - c0), pied: cadre.pied && vertical ? m1 : null })
    }
  }
  /*
    Tracés dessinés à la main : chaque tronçon se tient comme un bord de cadre. Une piste ne
    le suit pas, un passage non plus, et les accroches s'en écartent.
  */
  for (const fixe of options.fixes ?? []) {
    for (let i = 0; i < fixe.points.length - 1; i += 1) {
      const p = fixe.points[i]
      const q = fixe.points[i + 1]
      const [pc, pm, qc, qm] = vertical ? [p.x, p.y, q.x, q.y] : [p.y, p.x, q.y, q.x]
      if (Math.abs(pm - qm) < 0.5) {
        obstacles.push({ c0: Math.min(pc, qc), c1: Math.max(pc, qc), m0: pm - ECART_TRAITS, m1: pm + ECART_TRAITS, seuil: ECART_TRAITS, sens: 'travers', soude: true })
      } else if (Math.abs(pc - qc) < 0.5) {
        obstacles.push({ c0: pc - ECART_TRAITS, c1: pc + ECART_TRAITS, m0: Math.min(pm, qm), m1: Math.max(pm, qm), seuil: ECART_TRAITS, sens: 'avancee' })
      }
    }
  }
  /*
    Cadres « étrangers » à un trait qui traverse des rangées : ceux qu'il y rencontre et qui
    n'entourent aucun de ses bouts. Y entrer pour en ressortir fait croire que la liaison s'y
    arrête ; le passage se cherche donc d'abord à côté. Les boîtes d'un même groupe comptent
    pour un seul cadre : une liaison interne à une zone peut en traverser toutes les rangées.
  */
  const emprises = (options.cadres ?? []).map((cadre) => ({
    ...enTravers(cadre),
    groupe: (cadre.cle ?? '').replace(/#\d+$/, ''),
  }))
  const cadresEtrangers = (bouts: Place[], premiere: number, derniere: number): [number, number][] => {
    if (emprises.length === 0) return []
    const milieu = (place: Place) => (rangees[place.rangee].debut + rangees[place.rangee].fin) / 2
    const entoure = (e: (typeof emprises)[number], place: Place) =>
      place.c >= e.c0 && place.c <= e.c1 && milieu(place) >= e.m0 && milieu(place) <= e.m1
    const siens = new Set<string>()
    for (const e of emprises) if (e.groupe && bouts.some((place) => entoure(e, place))) siens.add(e.groupe)
    const de = rangees[premiere].debut
    const a = rangees[derniere].fin
    return emprises
      .filter((e) => e.m1 > de && e.m0 < a && !siens.has(e.groupe) && !bouts.some((place) => entoure(e, place)))
      .map((e) => [e.c0 - AU_LARGE, e.c1 + AU_LARGE])
  }
  /** Un trait qui suit l'avancée à la position `c`, de `de` à `a` : longe-t-il un cadre ? */
  const longe = (c: number, de: number, a: number, avecTitres: boolean): boolean =>
    obstacles.some(
      (o) =>
        (o.sens === 'avancee' || (avecTitres && o.sens === 'titre')) &&
        c > o.c0 &&
        c < o.c1 &&
        Math.min(a, o.m1) - Math.max(de, o.m0) > o.seuil,
    )
  /** Bords de cadres qui suivent l'avancée entre `de` et `a` : des traits à ne pas doubler. */
  const flancs = (de: number, a: number): Verticale[] =>
    obstacles
      .filter((o) => o.sens === 'avancee' && Math.min(a, o.m1) - Math.max(de, o.m0) > o.seuil)
      .map((o) => ({ c: (o.c0 + o.c1) / 2, fils: [] }))
  /**
   * Bandes de l'avancée fermées à une piste, dans un couloir qui va de `debut` à `fin`.
   *
   * Un déplacement de côté ne suit ni un bord de cadre ni un titre. Avec `aplomb`, un titre
   * ne se laisse pas davantage traverser par les traits qui relient la piste aux rangées : si
   * l'un d'eux tombe à l'aplomb du titre, la piste reste du même côté que la rangée qu'il
   * rejoint. C'est une préférence — deux pistes peuvent la vouloir en sens contraires.
   */
  const bandesFermees = (
    unite: Unite,
    debut: number,
    fin: number,
    avecTitres: boolean,
    aplomb: boolean,
  ): [number, number][] => {
    const bandes: [number, number][] = []
    for (const o of obstacles) {
      if (o.sens === 'avancee' || (o.sens === 'titre' && !avecTitres)) continue
      if (Math.min(unite.max, o.c1) - Math.max(unite.min, o.c0) > o.seuil) {
        /*
          Une piste qui ne rejoint rien dans le cadre reste dehors : sa marge intérieure lui est
          fermée aussi. Celle qui y dessert un équipement peut s'y tenir — un tronc sous ses
          commutateurs, par exemple.
        */
        const siens = o.bord === 'pied' ? unite.montants : unite.descentes
        const etrangere = o.sens === 'travers' && !o.soude && !siens.some((c) => c >= o.c0 && c <= o.c1)
        if (!etrangere) bandes.push([o.m0, o.m1])
        else if (o.bord === 'pied') bandes.push([o.m1 - GARDE_CADRE - GARDE_DEDANS, o.m1])
        else bandes.push([o.m0, o.m0 + GARDE_CADRE + GARDE_DEDANS])
      }
      if (!aplomb || o.sens !== 'titre' || o.m1 < debut || o.m0 > fin) continue
      const dessus = (c: number) => c > o.c0 && c < o.c1
      if (unite.montants.some(dessus)) bandes.push([o.m0, Infinity])
      if (unite.descentes.some(dessus)) bandes.push([-Infinity, o.m1])
    }
    return bandes
  }

  /* ---- Lecture des liaisons --------------------------------------------------------- */

  const parcours: Parcours[] = []
  /** Couples de voisins reliés entre eux, repérés par la rangée et le rang du premier. */
  const voisinsRelies = new Set<string>()
  for (const fil of fils) {
    const depart = places.get(fil.from)
    const arrivee = places.get(fil.to)
    if (!depart || !arrivee || depart === arrivee) continue
    const base = { fil, sauts: [], rameau: null, tronc: null, couloir: 0, apres: true, decalage: 0 }

    if (depart.rangee !== arrivee.rangee) {
      const [a, b] = depart.rangee < arrivee.rangee ? [depart, arrivee] : [arrivee, depart]
      parcours.push({ ...base, genre: 'entre', a, b, ancreA: a.c, ancreB: b.c })
      continue
    }

    const [a, b] = depart.c <= arrivee.c ? [depart, arrivee] : [arrivee, depart]
    if (b.rang - a.rang === 1) {
      parcours.push({ ...base, genre: 'voisins', a, b, ancreA: a.c, ancreB: b.c })
      voisinsRelies.add(`${a.rangee}|${a.rang}`)
      continue
    }
    // Contourner par l'extérieur du plan quand la rangée est au bord : rien n'y passe.
    const apres = a.rangee !== 0 || rangees.length === 1
    parcours.push({
      ...base,
      genre: 'detour',
      a,
      b,
      ancreA: a.c,
      ancreB: b.c,
      apres,
      couloir: apres ? a.rangee + 1 : a.rangee,
    })
  }
  if (parcours.length === 0) return resultat

  // Deux liaisons d'aspects différents entre les mêmes voisins : côte à côte, pas confondues.
  const parCouple = new Map<string, Parcours[]>()
  for (const item of parcours) {
    if (item.genre !== 'voisins') continue
    const cle = `${item.a.id}~${item.b.id}`
    const groupe = parCouple.get(cle)
    if (groupe) groupe.push(item)
    else parCouple.set(cle, [item])
  }
  for (const groupe of parCouple.values()) {
    groupe.forEach((item, index) => {
      item.decalage = (index - (groupe.length - 1) / 2) * 10
    })
  }


  /* ---- Rameaux : qui traverse les rangées intermédiaires, et avec qui ---------------- */

  const rameaux = new Map<string, Rameau>()
  for (const item of parcours) {
    if (item.genre !== 'entre' || item.b.rangee - item.a.rangee < 2) continue
    const cle = options.troncs ? `${item.a.id}|${item.fil.aspect}|${item.b.rangee}` : item.fil.id
    let rameau = rameaux.get(cle)
    if (!rameau) {
      rameau = { cle, source: item.a, membres: [], premiere: item.a.rangee + 1, colonnes: [], piste: null }
      rameaux.set(cle, rameau)
    }
    rameau.membres.push(item)
    item.rameau = rameau
  }

  /* ---- Passages à travers les rangées intermédiaires -------------------------------- */

  /** Ce que coûte de couper, dans ces rangées, la liaison de deux voisins. */
  const prixVoisins = (c: number, premiere: number, derniere: number): number => {
    let total = 0
    for (let r = premiere; r <= derniere; r += 1) {
      const liste = rangees[r].noeuds
      for (let i = 0; i < liste.length - 1; i += 1) {
        if (liste[i].c < c && c < liste[i + 1].c && voisinsRelies.has(`${r}|${i}`)) total += PRIX_VOISINS
      }
    }
    return total
  }

  /** Meilleur passage d'un seul trait à travers les rangées, pour un départ et des cibles. */
  const choisirPassage = (
    depart: number,
    cibles: number[],
    premiere: number,
    derniere: number,
    etrangers: [number, number][],
  ): { c: number; prix: number } => {
    const mini = Math.min(...cibles)
    const maxi = Math.max(...cibles)
    const centre = moyenne(cibles)
    const prix = (c: number, prefere: boolean) =>
      Math.abs(depart - c) +
      Math.max(0, mini - c, c - maxi) +
      0.15 * Math.abs(c - centre) +
      (prefere ? 0 : PRIX_DETOUR) +
      (etrangers.some(([c0, c1]) => c > c0 && c < c1) ? PRIX_CADRE : 0) +
      prixVoisins(c, premiere, derniere)

    let choix = depart
    let meilleur = Infinity
    const essayer = (c: number, prefere: boolean) => {
      const valeur = prix(c, prefere)
      if (valeur < meilleur - 0.001) {
        meilleur = valeur
        choix = c
      }
    }
    const essais = (debut: number, fin: number, recule: number) => {
      if (fin - debut < 1) return
      const recul = Math.min(recule, (fin - debut) / 2)
      const ranger = (c: number) => Math.min(Math.max(c, debut + recul), fin - recul)
      // Monter droit dans l'équipement aval, ou descendre droit de l'amont : un seul coude.
      for (const c of [...cibles, depart]) {
        if (c >= debut && c <= fin) essayer(c, true)
        else essayer(ranger(c), false)
      }
      essayer(ranger(centre), false)
      if (Number.isFinite(debut) && Number.isFinite(fin)) essayer((debut + fin) / 2, false)
    }
    const coupes = [...etrangers].sort((x, y) => x[0] - y[0])
    for (const [debut, fin] of intervallesLibres(premiere, derniere, JEU)) {
      essais(debut, fin, RECUL)
      // Les mêmes essais dans ce qu'il reste de l'intervalle hors des cadres étrangers.
      let curseur = debut
      for (const [c0, c1] of coupes) {
        if (c1 <= curseur || c0 >= fin) continue
        if (c0 > curseur) essais(curseur, c0, RECUL)
        curseur = Math.max(curseur, c1)
      }
      if (curseur > debut && curseur < fin) essais(curseur, fin, RECUL)
    }
    return { c: Math.round(choix), prix: meilleur }
  }

  for (const rameau of rameaux.values()) {
    const derniere = rameau.membres[0].b.rangee - 1
    const cibles = rameau.membres.map((membre) => membre.b.c)
    const bouts = [rameau.source, ...rameau.membres.map((membre) => membre.b)]
    const direct = choisirPassage(rameau.source.c, cibles, rameau.premiere, derniere, cadresEtrangers(bouts, rameau.premiere, derniere))
    rameau.colonnes = []
    for (let r = rameau.premiere; r <= derniere; r += 1) rameau.colonnes.push(direct.c)
    if (derniere === rameau.premiere) continue

    // Plusieurs rangées : un passage par rangée, si un seul trait impose un grand détour.
    let position = rameau.source.c
    let total = 0
    const etapes: number[] = []
    for (let r = rameau.premiere; r <= derniere; r += 1) {
      const etape = choisirPassage(position, cibles, r, r, cadresEtrangers(bouts, r, r))
      total += Math.abs(etape.c - position) + (etapes.length > 0 && etape.c !== etapes[etapes.length - 1] ? 30 : 0)
      total += prixVoisins(etape.c, r, r)
      position = etape.c
      etapes.push(etape.c)
    }
    total += Math.max(0, Math.min(...cibles) - position, position - Math.max(...cibles))
    if (total + 150 < direct.prix) rameau.colonnes = etapes
  }

  /*
    Réservation. Chaque trait vertical tracé dans les passages reçoit une position à lui :
    deux rameaux dont les traits se suivraient ou se côtoieraient sont écartés d'un pas.
  */
  interface Montee {
    rameau: Rameau
    /** Rangées traversées par ce trait, première et dernière. */
    premiere: number
    derniere: number
    voulu: number
    c: number
  }
  const montees: Montee[] = []
  for (const rameau of rameaux.values()) {
    let debut = 0
    for (let i = 1; i <= rameau.colonnes.length; i += 1) {
      if (i < rameau.colonnes.length && rameau.colonnes[i] === rameau.colonnes[debut]) continue
      montees.push({
        rameau,
        premiere: rameau.premiere + debut,
        derniere: rameau.premiere + i - 1,
        voulu: rameau.colonnes[debut],
        c: rameau.colonnes[debut],
      })
      debut = i
    }
  }
  const penchant = (rameau: Rameau) => rameau.source.c + moyenne(rameau.membres.map((membre) => membre.b.c))
  montees.sort(
    (x, y) => x.voulu - y.voulu || penchant(x.rameau) - penchant(y.rameau) || x.rameau.cle.localeCompare(y.rameau.cle),
  )
  const posees: Montee[] = []
  const passable = (montee: Montee, c: number, jeu: number) => {
    for (let r = montee.premiere; r <= montee.derniere; r += 1) if (!libre(rangees[r], c, jeu)) return false
    return true
  }
  const encombre = (montee: Montee, c: number, pas: number) =>
    posees.some(
      (autre) =>
        autre.rameau !== montee.rameau &&
        autre.premiere <= montee.derniere + 1 &&
        montee.premiere <= autre.derniere + 1 &&
        Math.abs(autre.c - c) < pas - 0.5,
    )
  /** 2 : ni bord de cadre ni titre sur le chemin ; 1 : aucun bord ; 0 : sans regarder les cadres. */
  type Egard = 0 | 1 | 2
  for (const montee of montees) {
    // Le trait court du couloir qui précède sa première rangée à celui qui suit la dernière.
    const haut = couloir(montee.premiere).debut
    const bas = couloir(montee.derniere + 1).fin
    const chercher = (pas: number, portee: number, jeu: number, egard: Egard): number | null => {
      for (let ecart = 0; ecart <= portee; ecart += 1) {
        for (const c of ecart === 0 ? [montee.voulu] : [montee.voulu + ecart, montee.voulu - ecart]) {
          if (!passable(montee, c, jeu) || encombre(montee, c, pas)) continue
          if (egard > 0 && longe(c, haut, bas, egard === 2)) continue
          return c
        }
      }
      return null
    }
    /*
      D'abord au large et tout près ; puis plus serré ; enfin n'importe où, mais séparé. Un
      passage qui longerait le flanc d'un cadre ne se prend qu'en dernier recours : mieux vaut
      un détour qu'un trait confondu avec un pointillé. Un titre, lui, ne vaut pas un détour.
    */
    const etapes: [number, number, number, Egard][] = [
      [PAS_COLONNE, 30, JEU, 0],
      [COLONNE_MIN, 30, JEU_MIN, 0],
      [PAS_COLONNE, 2000, JEU_MIN, 0],
    ]
    if (obstacles.length > 0) {
      etapes.unshift(
        [PAS_COLONNE, 30, JEU, 2],
        [PAS_COLONNE, 30, JEU, 1],
        [COLONNE_MIN, 30, JEU_MIN, 2],
        [COLONNE_MIN, 30, JEU_MIN, 1],
        [PAS_COLONNE, 2000, JEU_MIN, 1],
      )
    }
    let choix: number | null = null
    for (const [pas, portee, jeu, egard] of etapes) {
      choix = chercher(pas, portee, jeu, egard)
      if (choix !== null) break
    }
    montee.c = choix ?? montee.voulu
    posees.push(montee)
  }
  /*
    Dans un même passage, les traits se rangent dans l'ordre de leurs extrémités : celui qui
    vient de la gauche et y retourne prend la gauche. Sans cela ils se croiseraient deux fois.
  */
  const parPassage = new Map<string, Montee[]>()
  for (const montee of posees) {
    const signature: string[] = [`${montee.premiere}-${montee.derniere}`]
    for (let r = montee.premiere; r <= montee.derniere; r += 1) {
      signature.push(String(rangees[r].noeuds.filter((place) => place.c < montee.c).length))
    }
    const cle = signature.join('|')
    const groupe = parPassage.get(cle)
    if (groupe) groupe.push(montee)
    else parPassage.set(cle, [montee])
  }
  for (const groupe of parPassage.values()) {
    if (groupe.length < 2) continue
    const positions = groupe.map((montee) => montee.c).sort((x, y) => x - y)
    const ordre = [...groupe].sort(
      (x, y) => penchant(x.rameau) - penchant(y.rameau) || x.rameau.source.c - y.rameau.source.c || x.rameau.cle.localeCompare(y.rameau.cle),
    )
    ordre.forEach((montee, index) => {
      montee.c = positions[index]
    })
  }
  for (const montee of posees) {
    for (let r = montee.premiere; r <= montee.derniere; r += 1) montee.rameau.colonnes[r - montee.rameau.premiere] = montee.c
  }

  /* ---- Troncs : ce qui quitte un équipement par une même accroche -------------------- */

  const troncs = new Map<string, Tronc>()
  for (const item of parcours) {
    if (item.genre !== 'entre') continue
    const cle = options.troncs ? `${item.a.id}|${item.fil.aspect}` : item.fil.id
    let tronc = troncs.get(cle)
    if (!tronc) {
      tronc = { cle, source: item.a, membres: [], ancre: item.a.c, piste: null }
      troncs.set(cle, tronc)
    }
    tronc.membres.push(item)
    item.tronc = tronc
  }
  for (const tronc of troncs.values()) {
    if (tronc.membres.length < 2) continue
    for (const membre of tronc.membres) troncsDesFils.set(membre.fil.id, tronc.cle)
  }

  /** Premier arrêt d'une liaison après son équipement amont : un passage, ou l'arrivée. */
  const premierArret = (item: Parcours) => item.rameau?.colonnes[0] ?? item.ancreB
  const dernierArret = (item: Parcours) =>
    item.rameau ? item.rameau.colonnes[item.rameau.colonnes.length - 1] : (item.tronc?.ancre ?? item.ancreA)

  /* ---- Accroches sur les bords des équipements -------------------------------------- */

  /**
   * Pose les accroches d'un bord. Elles se rangent dans l'ordre de leurs destinations, en
   * éventail régulier ; celle qui peut se mettre en face de sa destination le fait, et le
   * trait devient droit. Avec `interdits`, aucune ne se pose à moins d'un écart d'un trait
   * qui parcourt déjà le couloir — sauf le sien, qu'elle prolonge. Les `bords` de cadres qui
   * suivent le même couloir s'évitent de la même façon, tant qu'il reste de la place.
   */
  const repartir = (noeud: Place, attaches: Attache[], interdits: Verticale[] | null, bords: Verticale[] = []) => {
    const tri = attaches
      .map((attache) => ({ attache, cible: attache.cible() }))
      .sort((x, y) => x.cible - y.cible || x.attache.cle.localeCompare(y.attache.cle))
    const total = tri.length
    // La zone habituelle, élargie quand il faut loger beaucoup d'accroches.
    const demi = Math.min(demiC - 3, Math.max(noeud.utile, ((total - 1) * ACCROCHE_MIN) / 2))
    const pas = total > 1 ? Math.min(PAS_ACCROCHE, (demi * 2) / (total - 1)) : 0
    const ecart = Math.min(pas || ACCROCHE_MIN, ACCROCHE_MIN)
    const ideales = tri.map((_, index) => (index - (total - 1) / 2) * pas)
    const visees = tri.map((item) => {
      const vise = item.attache.vise()
      return vise === null ? null : vise - noeud.c
    })
    tri.forEach((_, index) => {
      const voulu = visees[index]
      if (voulu === null) return
      const mini = index > 0 ? ideales[index - 1] + ecart : -demi
      const maxi = index < total - 1 ? ideales[index + 1] - ecart : demi
      if (voulu >= mini && voulu <= maxi) ideales[index] = voulu
    })

    /** Positions qui évitent ces traits, ou rien s'il n'y a pas moyen. */
    const contraindre = (traits: Verticale[]): number[] | null => {
      const proches = traits.filter((trait) => Math.abs(trait.c - noeud.c) <= demiC + ECART_TRAITS)
      if (proches.length === 0) return ideales
      const permis = (attache: Attache, position: number): boolean => {
        const c = noeud.c + position
        for (const trait of proches) {
          const distance = Math.abs(trait.c - c)
          if (distance >= ECART_TRAITS) continue
          // Son propre trait, exactement en face : c'est la même liaison qui continue.
          if (distance < 0.75 && trait.fils.some((id) => attache.fils.includes(id))) continue
          return false
        }
        return true
      }
      if (tri.every((item, index) => permis(item.attache, ideales[index]))) return ideales
      {
        /*
          Placement sous contraintes, par programmation dynamique : garder l'ordre, un écart
          minimal entre voisines, éviter les interdits, et s'éloigner le moins possible de
          l'éventail idéal. On élargit la zone, puis on resserre l'écart, avant de renoncer.
        */
        const placer = (limite: number, jeu: number): number[] | null => {
          const grille = new Set<number>()
          for (let x = -Math.floor(limite); x <= Math.floor(limite); x += 1) grille.add(x)
          for (const valeur of [...ideales, ...visees]) {
            if (valeur !== null && Math.abs(valeur) <= limite) grille.add(valeur)
          }
          const xs = [...grille].sort((x, y) => x - y)
          const origines: number[][] = []
          let precedent: number[] = []
          for (let i = 0; i < total; i += 1) {
            const courant = xs.map(() => Infinity)
            const origine = xs.map(() => -1)
            let meilleur = Infinity
            let meilleurJ = -1
            let k = 0
            for (let j = 0; j < xs.length; j += 1) {
              if (i > 0) {
                while (k < xs.length && xs[k] <= xs[j] - jeu + 1e-9) {
                  if (precedent[k] < meilleur) {
                    meilleur = precedent[k]
                    meilleurJ = k
                  }
                  k += 1
                }
                if (meilleur === Infinity) continue
              }
              if (!permis(tri[i].attache, xs[j])) continue
              const voulu = visees[i]
              // Ni tout à fait en face ni franchement à côté : un petit décroché, à éviter.
              const decroche = voulu !== null && Math.abs(xs[j] - voulu) > 0.75 && Math.abs(xs[j] - voulu) < 10 ? 12 : 0
              courant[j] = (i > 0 ? meilleur : 0) + Math.abs(xs[j] - ideales[i]) + decroche
              origine[j] = meilleurJ
            }
            origines.push(origine)
            precedent = courant
          }
          let fin = -1
          for (let j = 0; j < xs.length; j += 1) if (precedent[j] < (fin < 0 ? Infinity : precedent[fin])) fin = j
          if (fin < 0) return null
          const choisies: number[] = new Array(total).fill(0)
          for (let i = total - 1; i >= 0; i -= 1) {
            choisies[i] = xs[fin]
            fin = origines[i][fin]
          }
          return choisies
        }
        /*
          Dernier recours : renoncer à l'ordre. Quand les passages de plusieurs liaisons
          s'ouvrent juste devant l'équipement, il ne reste parfois de place que d'un côté ;
          une accroche s'y range alors hors de son tour. Deux traits se croisent près de
          l'équipement — mais aucun n'en recouvre un autre.
        */
        const caser = (limite: number, jeu: number): number[] | null => {
          const prises: number[] = []
          const choisies: number[] = new Array(total).fill(0)
          const candidates: number[] = []
          for (let x = -Math.floor(limite); x <= Math.floor(limite); x += 1) candidates.push(x)
          // D'abord celles qui peuvent prolonger leur propre trait, puis les autres.
          const tour = tri
            .map((_, index) => index)
            .sort((x, y) => Number(visees[y] !== null && Math.abs(visees[y]!) <= limite) - Number(visees[x] !== null && Math.abs(visees[x]!) <= limite) || x - y)
          for (const index of tour) {
            const voulu = visees[index]
            const essais = [...(voulu !== null && Math.abs(voulu) <= limite ? [voulu] : []), ...candidates.slice().sort((x, y) => Math.abs(x - ideales[index]) - Math.abs(y - ideales[index]))]
            const place = essais.find((x) => permis(tri[index].attache, x) && prises.every((prise) => Math.abs(prise - x) >= jeu))
            if (place === undefined) return null
            prises.push(place)
            choisies[index] = place
          }
          return choisies
        }
        return (
          placer(demi, ecart) ??
          placer(demiC - 3, ecart) ??
          placer(demiC - 3, 3) ??
          caser(demiC - 3, ecart) ??
          caser(demiC - 1, 3)
        )
      }
    }
    const lignes = interdits ?? []
    // Les liaisons d'abord : un bord de cadre ne vaut pas que deux d'entre elles se recouvrent.
    const positions = (bords.length > 0 ? contraindre([...lignes, ...bords]) : null) ?? contraindre(lignes) ?? ideales
    tri.forEach((item, index) => {
      item.attache.c = noeud.c + positions[index]
      item.attache.poser(item.attache.c)
    })
  }

  /** Accroches par bord : « apres » regarde l'aval, « avant » l'amont. */
  const bords = { apres: new Map<Place, Attache[]>(), avant: new Map<Place, Attache[]>() }
  const attacher = (cote: 'apres' | 'avant', noeud: Place, attache: Attache) => {
    const liste = bords[cote].get(noeud)
    if (liste) liste.push(attache)
    else bords[cote].set(noeud, [attache])
  }

  for (const item of parcours) {
    if (item.genre !== 'detour') continue
    const cote = item.apres ? 'apres' : 'avant'
    attacher(cote, item.a, {
      cle: item.fil.id,
      fils: [item.fil.id],
      cible: () => item.b.c,
      vise: () => null,
      poser: (c) => {
        item.ancreA = c
      },
      c: item.a.c,
    })
    attacher(cote, item.b, {
      cle: item.fil.id,
      fils: [item.fil.id],
      cible: () => item.a.c,
      vise: () => null,
      poser: (c) => {
        item.ancreB = c
      },
      c: item.b.c,
    })
  }
  for (const tronc of troncs.values()) {
    attacher('apres', tronc.source, {
      cle: tronc.cle,
      fils: tronc.membres.map((membre) => membre.fil.id),
      cible: () => moyenne(tronc.membres.map(premierArret)),
      // Un tronc se met en face de la branche la plus proche : elle descend alors tout droit.
      vise: () =>
        tronc.membres
          .map(premierArret)
          .reduce((garde, arret) => (Math.abs(arret - tronc.source.c) < Math.abs(garde - tronc.source.c) ? arret : garde)),
      poser: (c) => {
        tronc.ancre = c
        for (const membre of tronc.membres) membre.ancreA = c
      },
      c: tronc.source.c,
    })
    for (const membre of tronc.membres) {
      attacher('avant', membre.b, {
        cle: membre.fil.id,
        fils: [membre.fil.id],
        cible: () => dernierArret(membre),
        vise: () => dernierArret(membre),
        poser: (c) => {
          membre.ancreB = c
        },
        c: membre.b.c,
      })
    }
  }

  // Chaque bord se règle sur ce que l'autre a déjà décidé : trois tours suffisent.
  for (let tour = 0; tour < 3; tour += 1) {
    for (const [noeud, attaches] of bords.apres) repartir(noeud, attaches, null)
    for (const [noeud, attaches] of bords.avant) repartir(noeud, attaches, null)
  }

  /*
    Dernier tour, sous contraintes. Les passages sont arrêtés ; les accroches de l'amont se
    posent en évitant ceux qui s'ouvrent juste dessous, puis celles de l'aval en évitant tout
    ce qui descend déjà dans leur couloir. Après quoi plus rien ne bouge.
  */
  const descendants = new Map<number, Verticale[]>()
  const montants = new Map<number, Verticale[]>()
  const noter = (registre: Map<number, Verticale[]>, k: number, trait: Verticale) => {
    const liste = registre.get(k)
    if (liste) liste.push(trait)
    else registre.set(k, [trait])
  }
  for (const rameau of rameaux.values()) {
    const proprietaires = rameau.membres.map((membre) => membre.fil.id)
    rameau.colonnes.forEach((c, index) => {
      const r = rameau.premiere + index
      // Un passage arrive par le couloir qui précède sa rangée, et repart par le suivant.
      noter(montants, r, { c, fils: proprietaires })
      noter(descendants, r + 1, { c, fils: proprietaires })
    })
  }
  for (const [noeud, attaches] of bords.apres) {
    const suivant = couloir(noeud.rangee + 1)
    repartir(noeud, attaches, montants.get(noeud.rangee + 1) ?? [], flancs(noeud.m + demiM, suivant.fin))
    for (const attache of attaches) noter(descendants, noeud.rangee + 1, { c: attache.c, fils: attache.fils })
  }
  for (const [noeud, attaches] of bords.avant) {
    const precedent = couloir(noeud.rangee)
    repartir(noeud, attaches, descendants.get(noeud.rangee) ?? [], flancs(precedent.debut, noeud.m - demiM))
    for (const attache of attaches) noter(montants, noeud.rangee, { c: attache.c, fils: attache.fils })
  }

  /* ---- Titres des cadres : là où rien ne les traverse -------------------------------- */

  /*
    Un titre posé sur le bord d'un cadre est coupé par toutes les liaisons qui entrent à cet
    endroit. Les accroches sont arrêtées : on le fait glisser le long du bord jusqu'au premier
    emplacement qu'aucun trait ne traverse. Les pistes, placées ensuite, s'en tiendront à
    l'écart. Dans un schéma de gauche à droite, le titre court le long des couloirs : ce sont
    les pistes seules qui l'évitent.
  */
  if (vertical) {
    /** Couloir où tombe cette position de l'avancée, ou −1 si elle est dans une rangée. */
    const couloirDe = (m: number): number => {
      for (let k = 0; k <= rangees.length; k += 1) {
        const apres = k === 0 || m > rangees[k - 1].fin
        const avant = k === rangees.length || m < rangees[k].debut
        if (apres && avant) return k
      }
      return -1
    }
    for (const titre of titres) {
      const o = titre.obstacle
      const largeur = o.c1 - o.c0
      /*
        Meilleure place le long d'un bord, à la hauteur `m`. Au mieux, rien ne traverse le
        titre. Sinon, le moins possible — d'abord ce qui rejoint la rangée du cadre, qui le
        coupe à coup sûr ; ce qui vient de la rangée d'en face peut encore s'arrêter avant.
        À égalité, le plus près du début du bord.
      */
      const evaluer = (m: number, enTete: boolean): { place: number; prix: number } | null => {
        const k = couloirDe(m)
        if (k < 0) return null
        const surs = (enTete ? montants : descendants).get(k) ?? []
        const autres = (enTete ? descendants : montants).get(k) ?? []
        const traverses = (traits: Verticale[], c0: number) =>
          traits.filter((trait) => trait.c > c0 - 2 && trait.c < c0 + largeur + 2).length
        const candidats = [o.c0, ...[...surs, ...autres].map((trait) => trait.c + 2).filter((c) => c > o.c0)]
          .filter((c0) => c0 === o.c0 || c0 + largeur - GARDE_TITRE <= titre.a)
          .sort((x, y) => x - y)
        let place = o.c0
        let prix = Infinity
        for (const c0 of candidats) {
          const valeur = traverses(surs, c0) * 100 + traverses(autres, c0)
          if (valeur < prix) {
            prix = valeur
            place = c0
          }
        }
        return { place, prix }
      }
      const tete = evaluer((o.m0 + o.m1) / 2, true)
      // Le bord du bas : seulement si celui du haut est coupé à coup sûr, et pas lui.
      const pied = titre.pied !== null && (tete?.prix ?? 0) >= 100 ? evaluer(titre.pied, false) : null
      const choix = pied && pied.prix < 100 ? pied : tete
      if (!choix) continue
      if (choix === pied && titre.pied !== null) {
        const descente = titre.pied - (o.m0 + o.m1) / 2
        o.m0 += descente
        o.m1 += descente
      }
      o.c1 += choix.place - o.c0
      o.c0 = choix.place
    }
  }
  for (const titre of titres) {
    if (!titre.cle) continue
    const o = titre.obstacle
    const c = o.c0 + GARDE_TITRE
    const m = o.m0 + GARDE_TITRE
    const longueurC = o.c1 - o.c0 - GARDE_TITRE * 2
    const longueurM = o.m1 - o.m0 - GARDE_TITRE * 2
    titresPoses.set(
      titre.cle,
      vertical ? { x: c, y: m, width: longueurC, height: longueurM } : { x: m, y: c, width: longueurM, height: longueurC },
    )
  }

  /* ---- Pistes ------------------------------------------------------------------------ */

  const unites: Unite[] = []
  const etendue = (valeurs: number[]) => ({ min: Math.min(...valeurs), max: Math.max(...valeurs) })

  for (const item of parcours) {
    item.sauts = []
    if (item.genre !== 'detour') continue
    const saut: Saut = { couloir: item.couloir, de: item.ancreA, a: item.ancreB, piste: 0 }
    item.sauts = [saut]
    const bouts = [item.ancreA, item.ancreB]
    unites.push({
      cle: item.fil.id,
      couloir: item.couloir,
      ...etendue(bouts),
      montants: item.apres ? bouts : [],
      descentes: item.apres ? [] : bouts,
      sauts: [saut],
      fil: item.fil.id,
    })
  }

  {
    for (const tronc of troncs.values()) {
      const k = tronc.source.rangee + 1
      const sauts: Saut[] = []
      const arrets: number[] = []
      for (const membre of tronc.membres) {
        const arret = premierArret(membre)
        arrets.push(arret)
        if (Math.abs(arret - tronc.ancre) < 0.75) continue
        const saut: Saut = { couloir: k, de: tronc.ancre, a: arret, piste: 0 }
        membre.sauts.push(saut)
        sauts.push(saut)
      }
      if (sauts.length === 0) continue
      unites.push({
        cle: tronc.cle,
        couloir: k,
        ...etendue([tronc.ancre, ...arrets]),
        montants: [tronc.ancre],
        descentes: distinctes(arrets),
        sauts,
        fil: tronc.membres[0].fil.id,
        poser: (piste) => {
          tronc.piste = piste
        },
      })
    }
    for (const rameau of rameaux.values()) {
      const colonnes = rameau.colonnes
      for (let i = 0; i < colonnes.length - 1; i += 1) {
        if (Math.abs(colonnes[i] - colonnes[i + 1]) < 0.75) continue
        const k = rameau.premiere + i + 1
        const sauts = rameau.membres.map((membre) => {
          const saut: Saut = { couloir: k, de: colonnes[i], a: colonnes[i + 1], piste: 0 }
          membre.sauts.push(saut)
          return saut
        })
        unites.push({
          cle: `${rameau.cle}#${k}`,
          couloir: k,
          ...etendue([colonnes[i], colonnes[i + 1]]),
          montants: [colonnes[i]],
          descentes: [colonnes[i + 1]],
          sauts,
          fil: rameau.membres[0].fil.id,
        })
      }
      // Le dernier couloir : celui où le rameau rejoint ses destinataires.
      const k = rameau.premiere + colonnes.length
      const colonne = colonnes[colonnes.length - 1]
      const sauts: Saut[] = []
      for (const membre of rameau.membres) {
        if (Math.abs(membre.ancreB - colonne) < 0.75) continue
        const saut: Saut = { couloir: k, de: colonne, a: membre.ancreB, piste: 0 }
        membre.sauts.push(saut)
        sauts.push(saut)
      }
      if (sauts.length === 0) continue
      const arrivees = rameau.membres.map((membre) => membre.ancreB)
      unites.push({
        cle: `${rameau.cle}#fin`,
        couloir: k,
        ...etendue([colonne, ...arrivees]),
        montants: [colonne],
        descentes: distinctes(arrivees),
        sauts,
        fil: rameau.membres[0].fil.id,
        poser: (piste) => {
          rameau.piste = piste
        },
      })
    }
  }

  const parCouloir = new Map<number, Unite[]>()
  for (const unite of unites) {
    const liste = parCouloir.get(unite.couloir)
    if (liste) liste.push(unite)
    else parCouloir.set(unite.couloir, [unite])
  }
  for (let k = 0; k <= rangees.length; k += 1) {
    const liste = parCouloir.get(k) ?? []
    let { debut, fin } = couloir(k)
    const niveaux = rangerPistes(liste)
    const total = liste.length > 0 ? Math.max(...niveaux.values()) + 1 : 0
    const hauteur = Math.max(0, fin - debut)

    /*
      Bandes fermées à chaque piste : les bords de cadres et les titres que ses déplacements
      longeraient. `soignees` y ajoute les titres à ne pas traverser, `larges` ne garde que
      les bords.
    */
    const soignees: [number, number][][] = Array.from({ length: total }, () => [])
    const strictes: [number, number][][] = Array.from({ length: total }, () => [])
    const larges: [number, number][][] = Array.from({ length: total }, () => [])
    if (obstacles.length > 0) {
      for (const [unite, niveau] of niveaux) {
        soignees[niveau].push(...bandesFermees(unite, debut, fin, true, true))
        strictes[niveau].push(...bandesFermees(unite, debut, fin, true, false))
        larges[niveau].push(...bandesFermees(unite, debut, fin, false, false))
      }
    }
    const fermee = (bandes: [number, number][][], niveau: number, m: number) =>
      bandes[niveau].some(([m0, m1]) => m > m0 && m < m1)

    /*
      Ce qu'il manque au couloir : on pose les pistes l'une après l'autre depuis l'amont, à
      l'aise, en sautant les bandes fermées ; ce qui dépasse du couloir est à ajouter.
    */
    let manque = 0
    if (total > 0) {
      let position = debut
      for (let niveau = 0; niveau < total; niveau += 1) {
        if (niveau > 0) position += PAS_AISE
        for (let garde = 0; garde < 40; garde += 1) {
          const prises = strictes[niveau].filter(([m0, m1]) => position > m0 && position < m1)
          if (prises.length === 0) break
          position = Math.max(...prises.map(([, m1]) => m1))
        }
      }
      manque = Math.max(0, Math.ceil(position - fin))
    }
    /*
      Les cadres eux-mêmes : celui qui ferme la rangée d'avant et celui qui ouvre la suivante
      ne doivent ni se toucher ni se chevaucher. Deux boîtes soudées d'un même groupe partagent
      leur bord exprès, et ne comptent pas.
    */
    if (k > 0 && k < rangees.length) {
      const de = rangees[k - 1].fin - 2
      const a = rangees[k].debut + 2
      const dansLeCouloir = (o: Obstacle) => (o.m0 + o.m1) / 2 > de && (o.m0 + o.m1) / 2 < a
      const pieds = obstacles.filter((o) => o.bord === 'pied' && dansLeCouloir(o))
      const tetes = obstacles.filter((o) => o.bord === 'tete' && dansLeCouloir(o))
      const milieu = (o: Obstacle) => (o.m0 + o.m1) / 2
      for (const pied of pieds) {
        // Un bord soudé à la boîte suivante suit la rangée d'après : l'écarter n'y changerait rien.
        if (tetes.some((tete) => tete.cadre !== pied.cadre && Math.abs(milieu(tete) - milieu(pied)) < 0.5)) continue
        for (const tete of tetes) {
          if (pied.cadre === tete.cadre || Math.min(pied.c1, tete.c1) - Math.max(pied.c0, tete.c0) < 20) continue
          const ecart = (tete.m0 + tete.m1) / 2 - (pied.m0 + pied.m1) / 2
          if (Math.abs(ecart) < 0.5) continue
          manque = Math.max(manque, Math.ceil(ECART_CADRES - ecart))
        }
      }
    }
    const etat: Encombrement = {
      rangee: k,
      pistes: total,
      hauteur,
      depuis: k < rangees.length ? Math.min(...rangees[k].noeuds.map((place) => place.m)) : Infinity,
      manque,
      etroit: false,
    }
    encombrement.push(etat)
    if (total === 0) continue

    // Au-dessus de la première rangée et sous la dernière, rien ne borne le couloir.
    if (k === 0) debut -= manque
    if (k === rangees.length) fin += manque

    /** Pistes à intervalles réguliers, centrées dans le couloir. */
    const regulieres = (de: number, a: number, pas: number) =>
      Array.from({ length: total }, (_, niveau) => (de + a) / 2 + (niveau - (total - 1) / 2) * pas)
    const pasLibre = (de: number, a: number) =>
      total > 1 ? Math.max(PISTE_PLANCHER, Math.min(PAS_PISTE, Math.max(0, a - de) / (total - 1))) : 0

    // Couloir trop étroit : on mord sur les marges avant de serrer les pistes.
    const serre = total > 1 && (fin - debut) / (total - 1) < PISTE_MIN
    const large = serre ? { debut: debut - (MARGE - 3), fin: fin + (MARGE - 3) } : { debut, fin }
    let positions = regulieres(large.debut, large.fin, pasLibre(large.debut, large.fin))
    etat.etroit = serre

    if (positions.some((m, niveau) => fermee(soignees, niveau, m))) {
      /*
        Des cadres passent dans le couloir. Placement par programmation dynamique : garder
        l'ordre des pistes et un écart entre voisines, n'en poser aucune dans une bande fermée,
        et rester au plus près d'une répartition régulière.
      */
      const ranger = (bandes: [number, number][][], de: number, a: number, pas: number): number[] | null => {
        if (a < de) return null
        const xs: number[] = []
        for (let x = de; x <= a + 1e-9; x += 1) xs.push(x)
        const ideales = regulieres(de, a, pas)
        const origines: number[][] = []
        let precedent: number[] = []
        for (let i = 0; i < total; i += 1) {
          const courant = xs.map(() => Infinity)
          const origine = xs.map(() => -1)
          let meilleur = Infinity
          let meilleurJ = -1
          let suivi = 0
          for (let j = 0; j < xs.length; j += 1) {
            if (i > 0) {
              while (suivi < xs.length && xs[suivi] <= xs[j] - pas + 1e-9) {
                if (precedent[suivi] < meilleur) {
                  meilleur = precedent[suivi]
                  meilleurJ = suivi
                }
                suivi += 1
              }
              if (meilleur === Infinity) continue
            }
            if (fermee(bandes, i, xs[j])) continue
            courant[j] = (i > 0 ? meilleur : 0) + Math.abs(xs[j] - ideales[i])
            origine[j] = meilleurJ
          }
          origines.push(origine)
          precedent = courant
        }
        let dernier = -1
        for (let j = 0; j < xs.length; j += 1) if (precedent[j] < (dernier < 0 ? Infinity : precedent[dernier])) dernier = j
        if (dernier < 0) return null
        const choisies: number[] = new Array(total).fill(0)
        for (let i = total - 1; i >= 0; i -= 1) {
          choisies[i] = xs[dernier]
          dernier = origines[i][dernier]
        }
        return choisies
      }
      /*
        Du plus propre au moins propre : hors des bords et des titres, sans qu'aucun trait ne
        traverse un titre ; puis en laissant un trait passer derrière un titre ; puis hors des
        bords seulement ; puis en mordant sur les marges. Faute de mieux, la répartition
        régulière reste — et le couloir est signalé comme trop étroit.
      */
      const essayer = (bandes: [number, number][][], de: number, a: number, liste: number[]): number[] | null => {
        for (const pas of total > 1 ? liste : [0]) {
          const trouvees = ranger(bandes, de, a, pas)
          if (!trouvees) continue
          if (total > 1 && pas < PISTE_MIN) etat.etroit = true
          return trouvees
        }
        return null
      }
      const propres = essayer(soignees, debut, fin, PAS_SOIGNES) ?? essayer(strictes, debut, fin, PAS_ESSAYES)
      if (propres) positions = propres
      else {
        etat.etroit = true
        positions =
          essayer(larges, debut, fin, PAS_ESSAYES) ??
          essayer(larges, debut - (MARGE - 3), fin + (MARGE - 3), [6, 5, PISTE_PLANCHER]) ??
          positions
      }
    }

    for (const [unite, niveau] of niveaux) {
      const piste = positions[niveau]
      for (const saut of unite.sauts) saut.piste = piste
      unite.poser?.(piste)
    }
  }

  /* ---- Dessin ------------------------------------------------------------------------ */

  /*
    Taille des coins coupés d'un couloir : l'écart entre les deux traits les plus proches qui
    le parcourent, à peine plus. Deux biais de même pente ne peuvent alors se suivre que sur
    un ou deux points — un croisement, pas un trait commun.
  */
  const coupes = new Map<number, number>()
  const coupeDe = (k: number): number => {
    const connue = coupes.get(k)
    if (connue !== undefined) return connue
    const positions = distinctes([...(descendants.get(k) ?? []), ...(montants.get(k) ?? [])].map((trait) => trait.c))
    let ecart = Infinity
    for (let i = 1; i < positions.length; i += 1) ecart = Math.min(ecart, positions[i] - positions[i - 1])
    const coupe = Math.max(BISEAU_MIN, Math.min(BISEAU, ecart + 2))
    coupes.set(k, coupe)
    return coupe
  }

  /** Les tracés, avant d'être écrits : les coins coupés se règlent les uns sur les autres. */
  const traits: { item: Parcours; angles: Point[]; coupes: number[]; etiquette?: LinkGeometry['etiquette'] }[] = []
  const dessiner = (item: Parcours, reperes: Repere[], etiquette?: LinkGeometry['etiquette']) => {
    const nets = nettoyer(reperes)
    traits.push({ item, angles: enPlan(nets), coupes: nets.map((repere) => repere.coupe ?? BISEAU_MIN), etiquette })
  }

  for (const item of parcours) {
    if (item.genre === 'voisins') {
      // Deux voisins : une droite d'un flanc à l'autre, même s'ils ne sont pas à la même hauteur.
      dessiner(item, [
        { c: item.a.c + demiC, m: item.a.m + item.decalage },
        { c: item.b.c - demiC, m: item.b.m + item.decalage },
      ])
      continue
    }

    if (item.genre === 'detour') {
      const sens = item.apres ? 1 : -1
      const piste = item.sauts[0].piste
      const coupe = coupeDe(item.couloir)
      dessiner(item, [
        { c: item.ancreA, m: item.a.m + sens * demiM },
        { c: item.ancreA, m: piste, coupe },
        { c: item.ancreB, m: piste, coupe },
        { c: item.ancreB, m: item.b.m + sens * demiM },
      ])
      continue
    }

    const depart = { c: item.ancreA, m: item.a.m + demiM }
    const arrivee = { c: item.ancreB, m: item.b.m - demiM }

    // Angles droits : chaque déplacement sur sa piste.
    const reperes: Repere[] = [depart]
    for (const saut of item.sauts) {
      const coupe = coupeDe(saut.couloir)
      reperes.push({ c: saut.de, m: saut.piste, coupe }, { c: saut.a, m: saut.piste, coupe })
    }
    reperes.push(arrivee)

    // L'étiquette d'une branche se pose sur ce qui n'appartient qu'à elle, pas sur le tronc.
    let etiquette: LinkGeometry['etiquette']
    const partage = (item.rameau?.membres.length ?? 1) > 1 || (item.tronc?.membres.length ?? 1) > 1
    const dernier = item.sauts[item.sauts.length - 1]
    const division = dernier ? dernier.piste : (item.rameau?.piste ?? item.tronc?.piste ?? null)
    if (partage && division !== null) {
      const milieu = point(item.ancreB, (division + arrivee.m) / 2)
      const direction = point(0, 1)
      const inverse = item.fil.from !== item.a.id
      etiquette = {
        x: milieu.x,
        y: milieu.y,
        dx: inverse ? -direction.x : direction.x,
        dy: inverse ? -direction.y : direction.y,
        troncon: [point(item.ancreB, division), point(item.ancreB, arrivee.m)],
      }
    }
    dessiner(item, reperes, etiquette)
  }

  /* ---- Dernier rempart : rien ne recouvre rien ---------------------------------------- */

  /*
    Par construction, deux liaisons tracées ici ne se recouvrent pas. Un tracé dessiné à la
    main, lui, passe où on l'a mis ; et sur un plan trop serré une piste peut encore en toucher
    une autre. On relit donc tout, et ce qui se recouvre est écarté de quelques points.
  */
  const axeTravers = vertical ? 'x' : 'y'
  const axeAvancee = vertical ? 'y' : 'x'
  const aSeparer: TraitASeparer[] = traits.map((trait) => {
    const item = trait.item
    const surLeFlanc = item.genre === 'voisins'
    const latitude = (place: Place): Latitude =>
      surLeFlanc
        ? { axe: axeAvancee, min: place.m - demiM + 3, max: place.m + demiM - 3 }
        : { axe: axeTravers, min: place.c - demiC + 3, max: place.c + demiC - 3 }
    return {
      id: item.fil.id,
      points: trait.angles,
      tronc: troncsDesFils.get(item.fil.id),
      from: item.a.id,
      to: item.b.id,
      boutA: latitude(item.a),
      boutB: latitude(item.b),
    }
  })
  for (const fixe of options.fixes ?? []) aSeparer.push({ id: fixe.id, points: fixe.points, fixe: true, from: fixe.from, to: fixe.to })
  const separation = separer(aSeparer, {
    boites: [...places.values()].map((place) => {
      const centre = point(place.c, place.m)
      return {
        id: place.id,
        x1: centre.x - (vertical ? emprise.cAvant : emprise.mAvant) + 1,
        x2: centre.x + (vertical ? emprise.cApres : emprise.mApres) - 1,
        y1: centre.y - (vertical ? emprise.mAvant : emprise.cAvant) + 1,
        y2: centre.y + (vertical ? emprise.mApres : emprise.cApres) - 1,
      }
    }),
  })
  resultat.restantes = separation.restantes
  if (separation.retouches > 0) {
    traits.forEach((trait, index) => {
      trait.angles = aSeparer[index].points
      // L'étiquette d'une branche suit son dernier tronçon, là où il est maintenant.
      if (trait.etiquette?.troncon && trait.angles.length >= 2) {
        const de = trait.angles[trait.angles.length - 2]
        const a = trait.angles[trait.angles.length - 1]
        trait.etiquette = { ...trait.etiquette, x: (de.x + a.x) / 2, y: (de.y + a.y) / 2, troncon: [de, a] }
      }
    })
  }

  for (const trait of traits) resultat.angles.set(trait.item.fil.id, trait.angles)

  resultat.ecrits = traits.map((trait) => ({
    id: trait.item.fil.id,
    angles: trait.angles,
    coupes: trait.coupes,
    // Le parcours va de l'amont vers l'aval ; la liaison, de son départ à son arrivée.
    inverse: trait.item.fil.from !== trait.item.a.id,
    partage: (trait.item.tronc?.membres.length ?? 1) > 1,
    etiquette: trait.etiquette,
  }))
  const ecrits = ecrireTraits(resultat.ecrits, options.coins ?? 'arrondis', troncsDesFils)
  for (const [id, geometry] of ecrits) geometries.set(id, geometry)

  /* ---- Pastilles de division --------------------------------------------------------- */

  for (const unite of unites) {
    if (unite.montants.length !== 1 || unite.descentes.length < 2) continue
    const piste = unite.sauts[0].piste
    const origine = unite.montants[0]
    const positions = distinctes([origine, ...unite.descentes])
    for (const c of positions) {
      const amont = Math.abs(c - origine) < 0.75
      const aval = unite.descentes.some((descente) => Math.abs(descente - c) < 0.75)
      const avant = positions.some((autre) => autre < c - 0.75)
      const apres = positions.some((autre) => autre > c + 0.75)
      if (Number(amont) + Number(aval) + Number(avant) + Number(apres) < 3) continue
      const lieu = point(c, piste)
      jonctions.push({ x: lieu.x, y: lieu.y, fil: unite.fil })
    }
  }

  return resultat
}
