import { apparenceCourante, boiteAccroche, debordBas, retraitRepartition } from './empreinte'
import type { CadreAEviter } from './cadres'
import type { LinkGeometry, Point, Side } from './routing'
import { separer, type Latitude, type TraitASeparer } from './separer'
import {
  ecrireTraits,
  type Coins,
  type FilATracer,
  type Jonction,
  type NoeudATracer,
  type ResultatTraces,
  type TraitAEcrire,
  type TraitFixe,
} from './traces'
import { NODE_W, type LayoutDirection } from '../types'

/**
 * Tracé libre.
 *
 * Le tracé en rangées (`traces.ts`) lit le plan comme le placement automatique l'a rangé :
 * des lignes d'équipements, des couloirs entre elles. Un schéma posé à la main n'a pas à s'y
 * plier — un cœur au milieu et ses commutateurs autour, un escalier, un équipement glissé
 * entre deux rangées. Les couloirs n'existent plus, et les traits passeraient sur les
 * équipements.
 *
 * Ce module ne suppose rien du placement. Il pose sur le plan un **quadrillage** fin, et chaque
 * liaison y cherche son chemin, l'une après l'autre, la plus courte d'abord :
 *
 * - un équipement, son nom compris, est un **obstacle** : on le contourne ;
 * - un bout de quadrillage n'appartient qu'à **une** liaison : la suivante prend celui d'à
 *   côté. Deux liaisons ne peuvent donc pas se recouvrir — c'est la construction même qui
 *   l'interdit, et non une correction après coup ;
 * - deux liaisons peuvent se **croiser**, à angle droit et en un point ; aucune ne tourne là
 *   où une autre passe, pour qu'un croisement ne se lise jamais comme un raccordement ;
 * - le chemin retenu est le moins coûteux : court, avec peu de coudes et peu de croisements,
 *   à distance des équipements et sans longer le bord d'un cadre.
 *
 * Les accroches se répartissent sur le côté de l'équipement qui regarde le voisin, dans
 * l'ordre des destinations ; quand deux équipements se font face, le chemin le moins cher est
 * la ligne droite, et les deux accroches s'alignent d'elles-mêmes.
 *
 * Avec les troncs communs (« Peigne », « Rameaux »), les liaisons de même aspect qui quittent
 * un équipement partent d'une seule accroche : chacune se branche sur ce que les précédentes
 * ont déjà tracé, là où cela lui coûte le moins de trait neuf.
 *
 * Les tracés dessinés à la main sont posés d'abord, tels quels : ils occupent le quadrillage
 * comme les autres, et tout le monde les évite.
 */

/**
 * Une liaison à tracer. Ce que l'utilisateur a posé à la main l'accompagne : la liaison passe
 * par ses points, sort par le côté qu'il a choisi, s'accroche où il l'a mise.
 */
export interface FilLibre extends FilATracer {
  /** Points de passage, du départ vers l'arrivée. */
  passages?: Point[]
  /** Côté par lequel la liaison quitte son départ, rejoint son arrivée. */
  coteA?: Side
  coteB?: Side
  /** Ce côté a été choisi à la main : la liaison n'en prend pas d'autre. */
  strictA?: boolean
  strictB?: boolean
  /** Accroche posée à la main : sa place sur le bord de l'équipement. */
  pointA?: Point
  pointB?: Point
}

export interface OptionsLibre {
  direction: LayoutDirection
  /**
   * Réunir en un tronc les liaisons de même aspect qui quittent un équipement. `'eventails'`
   * ne le fait que pour les équipements très reliés — un commutateur et sa colonne de serveurs
   * — : là, une piste par liaison fait des boucles emboîtées que personne ne suit ; un tronc
   * qui longe la colonne et se branche sur chacun se lit d'un coup d'œil.
   */
  troncs?: boolean | 'eventails'
  coins?: Coins
  /** Cadres affichés : les traits ne longent pas leurs bords, ni ne courent sur leurs titres. */
  cadres?: CadreAEviter[]
  /** Demi-étendue de la figure d'un type d'équipement, là où les liaisons la touchent. */
  figure?: (type: string) => { largeur?: number; hauteur?: number } | undefined
  /** Tracés dessinés à la main : ils passent où on les a mis, et les autres s'en écartent. */
  fixes?: TraitFixe[]
}

export interface ResultatLibre extends ResultatTraces {
  /** Liaisons tirées tout droit, faute de chemin : deux équipements posés l'un sur l'autre. */
  echecs: number
  /** Positions examinées par la recherche : la mesure de ce que le tracé a coûté. */
  etats: number
  /** Où passent pour finir les points de passage posés à la main, par liaison. */
  passages: Map<string, Point[]>
}

/** Distance à laquelle un trait quitte un équipement avant de pouvoir tourner. */
const JEU = 8
/** Distance jusqu'à laquelle la proximité d'un équipement se paie : les traits prennent le large. */
const PORTEE = 40
/** Marge du quadrillage autour du plan : de quoi contourner par l'extérieur. */
const MARGE_PLAN = 90
/** Distance gardée avec le bord d'un cadre qu'un trait longerait. */
const GARDE_CADRE = 9
/** En deçà, un trait du quadrillage toucherait un tracé dessiné à la main. */
const ECART_FIXE = 4
/** Écart voulu entre deux accroches voisines, tant que la figure a la place. */
const PAS_ACCROCHE = 10
/** À partir de combien de liaisons de même aspect un équipement les réunit en éventail. */
export const SEUIL_EVENTAIL = 4

/**
 * Liaisons qui appartiennent à un éventail : même aspect, même équipement très relié, voisins
 * de même type posés du même côté de lui. Rend, pour chacune, la clé de son éventail.
 */
export function eventailsDe(noeuds: NoeudATracer[], fils: FilATracer[]): Map<string, string> {
  const parId = new Map(noeuds.map((noeud) => [noeud.id, noeud]))
  const cle = (moyeu: NoeudATracer, voisin: NoeudATracer, aspect: string) =>
    `${moyeu.id}|${aspect}|${voisin.kind ?? ''}|${voisin.x < moyeu.x ? 'g' : 'd'}`
  const groupes = new Map<string, string[]>()
  for (const fil of fils) {
    const a = parId.get(fil.from)
    const b = parId.get(fil.to)
    if (!a || !b || a === b) continue
    for (const c of [cle(a, b, fil.aspect), cle(b, a, fil.aspect)]) {
      const groupe = groupes.get(c)
      if (groupe) groupe.push(fil.id)
      else groupes.set(c, [fil.id])
    }
  }
  const eventails = new Map<string, string>()
  for (const [c, groupe] of groupes) {
    if (groupe.length < SEUIL_EVENTAIL) continue
    for (const id of groupe) if (!eventails.has(id)) eventails.set(id, c)
  }
  return eventails
}

/** Taille d'un coin coupé. */
const BISEAU = 12

/*
  Coûts, en demi-points de trait : avancer d'un point coûte 2. Un coude vaut quarante points
  de détour, un croisement cinquante — on préfère allonger un peu que couper une liaison.
*/
const COUDE = 80
const CROIX = 100
/** Traverser un équipement : seulement quand il n'y a vraiment aucun autre chemin. */
const DESESPOIR = 4000
/** Accroche posée hors de la figure de l'équipement, faute de place dessus. */
const HORS_FIGURE = 30
/** Quitter un équipement par un autre côté que celui qui regarde le voisin : pour contourner. */
const AUTRE_COTE = 100
/** Écart d'une accroche à sa place idéale, par point : plus cher que le trajet qu'il épargne. */
const ECART_IDEAL = 3

const HAUT = 0
const BAS = 1
const GAUCHE = 2
const DROITE = 3
type Cote = 0 | 1 | 2 | 3

/** Sens dans lequel on quitte l'équipement par chaque côté : nord, sud, ouest, est. */
const SORTIE = [3, 2, 1, 0]
const COTE_DE: Record<Side, Cote> = { top: HAUT, bottom: BAS, left: GAUCHE, right: DROITE }

const PLUSIEURS = -1
const FIXE = 1 << 30

/* ---- Mémoire de travail, gardée d'un tracé à l'autre ------------------------------------ */

interface Memoire {
  cases: number
  bloc: Int16Array
  anneau: Int16Array
  champ: Uint8Array
  prixH: Uint8Array
  prixV: Uint8Array
  occH: Int32Array
  occV: Int32Array
  coude: Int32Array
  butVu: Uint32Array
  butIndex: Int32Array
  g: Int32Array
  pere: Int32Array
  vu: Uint32Array
  clos: Uint32Array
  generation: number
  tasF: Int32Array
  tasE: Int32Array
}

let memoire: Memoire | null = null

/** Le plan se redessine à chaque geste : on ne redemande pas des mégaoctets à chaque fois. */
function reserver(cases: number): Memoire {
  if (!memoire || memoire.cases < cases || memoire.generation > 4_000_000_000) {
    const taille = Math.ceil(cases * 1.25)
    memoire = {
      cases: taille,
      bloc: new Int16Array(taille),
      anneau: new Int16Array(taille),
      champ: new Uint8Array(taille),
      prixH: new Uint8Array(taille),
      prixV: new Uint8Array(taille),
      occH: new Int32Array(taille),
      occV: new Int32Array(taille),
      coude: new Int32Array(taille),
      butVu: new Uint32Array(taille),
      butIndex: new Int32Array(taille),
      g: new Int32Array(taille * 4),
      pere: new Int32Array(taille * 4),
      vu: new Uint32Array(taille * 4),
      clos: new Uint32Array(taille * 4),
      generation: 0,
      tasF: new Int32Array(4096),
      tasE: new Int32Array(4096),
    }
    return memoire
  }
  memoire.bloc.fill(0, 0, cases)
  memoire.anneau.fill(0, 0, cases)
  memoire.champ.fill(0, 0, cases)
  memoire.prixH.fill(0, 0, cases)
  memoire.prixV.fill(0, 0, cases)
  memoire.occH.fill(0, 0, cases)
  memoire.occV.fill(0, 0, cases)
  memoire.coude.fill(0, 0, cases)
  return memoire
}

/* ---- Lecture commune de deux tracés d'un même tronc ---------------------------------------- */

const memePoint = (p: Point, q: Point) => Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5
const distance = (p: Point, q: Point) => Math.hypot(q.x - p.x, q.y - p.y)

/** Où deux tracés partis du même point se séparent, et après quelle longueur. */
function quitter(p: Point[], q: Point[]): { lieu: Point; longueur: number } {
  let i = 0
  let longueur = 0
  while (i + 1 < p.length && i + 1 < q.length && memePoint(p[i + 1], q[i + 1])) {
    longueur += distance(p[i], p[i + 1])
    i += 1
  }
  if (i + 1 >= p.length || i + 1 >= q.length) return { lieu: p[i], longueur }
  const lp = distance(p[i], p[i + 1])
  const lq = distance(q[i], q[i + 1])
  if (lp < 0.5 || lq < 0.5) return { lieu: p[i], longueur }
  const meme =
    Math.abs((p[i + 1].x - p[i].x) / lp - (q[i + 1].x - q[i].x) / lq) < 0.01 &&
    Math.abs((p[i + 1].y - p[i].y) / lp - (q[i + 1].y - q[i].y) / lq) < 0.01
  if (!meme) return { lieu: p[i], longueur }
  // Même direction : l'un des deux tourne avant l'autre, et c'est là qu'ils se quittent.
  const court = Math.min(lp, lq)
  return {
    lieu: { x: p[i].x + ((p[i + 1].x - p[i].x) / lp) * court, y: p[i].y + ((p[i + 1].y - p[i].y) / lp) * court },
    longueur: longueur + court,
  }
}

/** Plus long tronçon d'un tracé au-delà d'une certaine longueur parcourue. */
function plusLongTroncon(points: Point[], depuis: number): [Point, Point] | null {
  let parcouru = 0
  let meilleur: [Point, Point] | null = null
  let record = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const longueur = distance(points[i], points[i + 1])
    const debut = Math.max(0, depuis - parcouru)
    parcouru += longueur
    if (longueur < 0.5 || debut >= longueur - 0.5) continue
    const reste = longueur - debut
    if (reste > record) {
      record = reste
      const t = debut / longueur
      meilleur = [
        { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t },
        points[i + 1],
      ]
    }
  }
  return meilleur
}

/** Retire d'une ligne brisée les points confondus, puis ceux qui ne marquent aucun angle. */
function nettoyer(points: Point[]): Point[] {
  const nets = points.filter((p, index) => index === 0 || !memePoint(p, points[index - 1]))
  return nets.filter((p, index) => {
    if (index === 0 || index === nets.length - 1) return true
    const avant = nets[index - 1]
    const apres = nets[index + 1]
    const memeX = Math.abs(avant.x - p.x) < 0.5 && Math.abs(p.x - apres.x) < 0.5
    const memeY = Math.abs(avant.y - p.y) < 0.5 && Math.abs(p.y - apres.y) < 0.5
    return !memeX && !memeY
  })
}

export function tracerLibre(noeuds: NoeudATracer[], fils: FilLibre[], options: OptionsLibre): ResultatLibre {
  const geometries = new Map<string, LinkGeometry>()
  const jonctions: Jonction[] = []
  const troncsDesFils = new Map<string, string>()
  const resultat: ResultatLibre = {
    geometries,
    jonctions,
    troncs: troncsDesFils,
    couloirs: [],
    titres: new Map(),
    lisible: true,
    restantes: [],
    angles: new Map(),
    ecrits: [],
    irreguliers: new Set(),
    echecs: 0,
    etats: 0,
    passages: new Map(),
  }
  if (noeuds.length === 0 || fils.length === 0) return resultat

  /* ---- Les équipements : ce qu'on touche, ce qu'on contourne --------------------------- */

  const boite = boiteAccroche()
  const demiL = boite.w / 2
  const demiH = boite.h / 2
  // Un symbole porte son nom dessous, plus large que lui : c'est la place à contourner.
  const large = apparenceCourante() === 'symboles' ? 62 : NODE_W / 2
  const dessous = demiH + debordBas()
  const utileL = Math.max(4, demiL - retraitRepartition())
  const utileH = Math.max(4, demiH - retraitRepartition())

  interface Lieu {
    id: string
    numero: number
    x: number
    y: number
    x1: number
    x2: number
    y1: number
    y2: number
    /** Demi-étendue où ses accroches se tiennent d'ordinaire : en largeur, en hauteur. */
    utileL: number
    utileH: number
  }
  const lieux = new Map<string, Lieu>()
  noeuds.forEach((noeud, index) => {
    const figure = noeud.kind === undefined ? undefined : options.figure?.(noeud.kind)
    lieux.set(noeud.id, {
      id: noeud.id,
      numero: index + 1,
      x: noeud.x,
      y: noeud.y,
      x1: noeud.x - large,
      x2: noeud.x + large,
      y1: noeud.y - demiH,
      y2: noeud.y + dessous,
      utileL: Math.min(demiL - 3, figure?.largeur ?? utileL),
      utileH: Math.min(demiH - 3, figure?.hauteur ?? utileH),
    })
  })

  /* ---- Le quadrillage -------------------------------------------------------------------- */

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const lieu of lieux.values()) {
    minX = Math.min(minX, lieu.x1)
    minY = Math.min(minY, lieu.y1)
    maxX = Math.max(maxX, lieu.x2)
    maxY = Math.max(maxY, lieu.y2)
  }
  // Un point de passage posé au large fait partie du plan : il faut pouvoir y aller.
  for (const fil of fils) {
    for (const passage of fil.passages ?? []) {
      minX = Math.min(minX, passage.x)
      minY = Math.min(minY, passage.y)
      maxX = Math.max(maxX, passage.x)
      maxY = Math.max(maxY, passage.y)
    }
  }
  // Dix points entre deux traits voisins ; un plan immense se contente de vingt.
  let pas = 10
  const nombreDeCases = (p: number) =>
    (Math.ceil((maxX - minX + 2 * MARGE_PLAN) / p) + 2) * (Math.ceil((maxY - minY + 2 * MARGE_PLAN) / p) + 2)
  if (nombreDeCases(pas) > 400_000) pas = 20
  const ox = Math.floor((minX - MARGE_PLAN) / pas) * pas
  const oy = Math.floor((minY - MARGE_PLAN) / pas) * pas
  const W = Math.ceil((maxX + MARGE_PLAN - ox) / pas) + 1
  const H = Math.ceil((maxY + MARGE_PLAN - oy) / pas) + 1
  const cases = W * H
  const m = reserver(cases)
  const { bloc, anneau, champ, prixH, prixV, occH, occV, coude, butVu, butIndex, g, pere, vu, clos } = m

  const coutPas = 2 * pas
  const VOISINE = pas
  const ANNEAU = 6 * pas
  const CHAMP = Math.round(1.2 * pas)
  const BORD = 8 * pas
  const TITRE = 12 * pas

  const sommet = (x: number, y: number) => Math.round((y - oy) / pas) * W + Math.round((x - ox) / pas)
  const lieuDe = (v: number): Point => ({ x: ox + (v % W) * pas, y: oy + Math.floor(v / W) * pas })
  /** Parcourt les sommets du quadrillage compris dans un rectangle du plan. */
  const surZone = (xa: number, ya: number, xb: number, yb: number, f: (v: number, x: number, y: number) => void) => {
    const i0 = Math.max(0, Math.ceil((xa - ox) / pas))
    const i1 = Math.min(W - 1, Math.floor((xb - ox) / pas))
    const j0 = Math.max(0, Math.ceil((ya - oy) / pas))
    const j1 = Math.min(H - 1, Math.floor((yb - oy) / pas))
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) f(j * W + i, ox + i * pas, oy + j * pas)
  }

  for (const lieu of lieux.values()) {
    surZone(lieu.x1 - 2, lieu.y1 - 2, lieu.x2 + 2, lieu.y2 + 2, (v) => {
      if (bloc[v] === 0) bloc[v] = lieu.numero
    })
  }
  for (const lieu of lieux.values()) {
    // L'anneau : tout près de l'équipement. Ses liaisons y passent, les autres le paient cher.
    surZone(lieu.x1 - JEU + 1, lieu.y1 - JEU + 1, lieu.x2 + JEU - 1, lieu.y2 + JEU - 1, (v) => {
      if (bloc[v] !== 0) return
      anneau[v] = anneau[v] === 0 ? lieu.numero : PLUSIEURS
    })
    // Le champ : plus on est près d'un équipement, plus avancer coûte. Les traits se centrent.
    surZone(lieu.x1 - PORTEE, lieu.y1 - PORTEE, lieu.x2 + PORTEE, lieu.y2 + PORTEE, (v, x, y) => {
      const d = Math.max(lieu.x1 - x, x - lieu.x2, lieu.y1 - y, y - lieu.y2, 0)
      const valeur = Math.round(CHAMP * (1 - d / PORTEE))
      if (valeur > champ[v]) champ[v] = valeur
    })
  }
  for (const cadre of options.cadres ?? []) {
    const droite = cadre.x + cadre.width
    const pied = cadre.y + cadre.height
    for (const y of [cadre.y, pied]) {
      surZone(cadre.x, y - GARDE_CADRE, droite, y + GARDE_CADRE, (v) => {
        if (prixH[v] < BORD) prixH[v] = BORD
      })
    }
    for (const x of [cadre.x, droite]) {
      surZone(x - GARDE_CADRE, cadre.y, x + GARDE_CADRE, pied, (v) => {
        if (prixV[v] < BORD) prixV[v] = BORD
      })
    }
    if (cadre.titre) {
      const t = cadre.titre
      surZone(t.x - 3, t.y - 3, t.x + t.width + 3, t.y + t.height + 3, (v) => {
        prixH[v] = TITRE
        prixV[v] = TITRE
      })
    }
  }

  // Le prix d'un pas réunit tout ce qui tient au lieu : bord de cadre, titre, proximité.
  for (let v = 0; v < cases; v += 1) {
    if (champ[v] === 0) continue
    prixH[v] = Math.min(255, prixH[v] + champ[v])
    prixV[v] = Math.min(255, prixV[v] + champ[v])
  }

  /* ---- Les tracés dessinés à la main : posés d'abord ------------------------------------ */

  /** Accroches déjà prises sur un côté par un tracé à la main. */
  const accrochesFixes: { lieu: Lieu; cote: Cote; ou: number }[] = []
  const coteTouche = (lieu: Lieu, p: Point): { cote: Cote; ou: number } | null => {
    if (Math.abs(p.x - lieu.x) <= demiL + 1.5) {
      if (Math.abs(p.y - (lieu.y - demiH)) < 2) return { cote: HAUT, ou: p.x }
      if (Math.abs(p.y - (lieu.y + demiH)) < 2) return { cote: BAS, ou: p.x }
    }
    if (Math.abs(p.y - lieu.y) <= demiH + 1.5) {
      if (Math.abs(p.x - (lieu.x - demiL)) < 2) return { cote: GAUCHE, ou: p.y }
      if (Math.abs(p.x - (lieu.x + demiL)) < 2) return { cote: DROITE, ou: p.y }
    }
    return null
  }
  ;(options.fixes ?? []).forEach((fixe, numero) => {
    const marque = FIXE + numero
    for (let i = 0; i < fixe.points.length - 1; i += 1) {
      const p = fixe.points[i]
      const q = fixe.points[i + 1]
      if (Math.abs(p.y - q.y) < 0.5) {
        const de = Math.min(p.x, q.x) - 1
        const a = Math.max(p.x, q.x) + 1
        const j0 = Math.ceil((p.y - ECART_FIXE - oy) / pas + 1e-9)
        const j1 = Math.floor((p.y + ECART_FIXE - oy) / pas - 1e-9)
        for (let j = Math.max(0, j0); j <= Math.min(H - 1, j1); j += 1) {
          // L'arête qui part du sommet `i` va jusqu'au sommet `i + 1`.
          const i0 = Math.max(0, Math.ceil((de - ox) / pas) - 1)
          const i1 = Math.min(W - 2, Math.floor((a - ox) / pas))
          for (let k = i0; k <= i1; k += 1) occH[j * W + k] = marque
        }
      } else if (Math.abs(p.x - q.x) < 0.5) {
        const de = Math.min(p.y, q.y) - 1
        const a = Math.max(p.y, q.y) + 1
        const i0 = Math.ceil((p.x - ECART_FIXE - ox) / pas + 1e-9)
        const i1 = Math.floor((p.x + ECART_FIXE - ox) / pas - 1e-9)
        for (let k = Math.max(0, i0); k <= Math.min(W - 1, i1); k += 1) {
          const j0 = Math.max(0, Math.ceil((de - oy) / pas) - 1)
          const j1 = Math.min(H - 2, Math.floor((a - oy) / pas))
          for (let j = j0; j <= j1; j += 1) occV[j * W + k] = marque
        }
      }
      // Personne ne croise un tracé juste sur l'un de ses angles.
      if (i > 0) {
        surZone(p.x - 3, p.y - 3, p.x + 3, p.y + 3, (v) => {
          coude[v] = marque
        })
      }
    }
    // Le tracé peut être donné dans un sens ou dans l'autre : chaque bout cherche son équipement.
    for (const bout of [fixe.points[0], fixe.points[fixe.points.length - 1]]) {
      for (const id of [fixe.from, fixe.to]) {
        const lieu = lieux.get(id)
        const touche = lieu ? coteTouche(lieu, bout) : null
        if (lieu && touche) accrochesFixes.push({ lieu, ...touche })
      }
    }
  })

  /* ---- Par quel côté chaque liaison quitte ses équipements ------------------------------- */

  const enLargeur = options.direction !== 'LR'
  /** Place qu'il faut entre deux équipements pour qu'un trait y fasse son décrochement. */
  const besoin = 2 * JEU + 2 * pas
  const cotesDe = (p: Lieu, q: Lieu): [Cote, Cote] => {
    const dx = q.x - p.x
    const dy = q.y - p.y
    // Espace libre entre les deux, dans chaque sens ; négatif quand ils se chevauchent.
    const ecartX = Math.abs(dx) - 2 * large
    const ecartY = Math.abs(dy) - (demiH + dessous)
    let vertical: boolean
    if (ecartX < 0 && ecartY >= 0) vertical = true
    else if (ecartY < 0 && ecartX >= 0) vertical = false
    else if (ecartX < 0 && ecartY < 0) vertical = Math.abs(dy) >= Math.abs(dx)
    // En biais : on suit le sens du schéma tant qu'il laisse la place d'un décrochement.
    else if (enLargeur) vertical = ecartY >= besoin || ecartY >= ecartX
    else vertical = !(ecartX >= besoin || ecartX >= ecartY)
    if (vertical) return dy >= 0 ? [BAS, HAUT] : [HAUT, BAS]
    return dx >= 0 ? [DROITE, GAUCHE] : [GAUCHE, DROITE]
  }

  interface Membre {
    fil: FilATracer
    cible: Lieu
    cote: Cote
    /** Le tracé part de l'arrivée de la liaison. */
    inverse: boolean
    points: Point[] | null
    /** Côté par lequel elle arrive pour finir : celui prévu, ou un flanc pour contourner. */
    arrivee: Cote
  }
  /** Ce qui quitte un équipement par une même accroche : une liaison, ou tout un tronc. */
  interface Unite {
    cle: string
    numero: number
    source: Lieu
    cote: Cote
    membres: Membre[]
    /** Arbre déjà tracé : chaque sommet connaît celui qui le relie à la source. */
    parent: Map<number, number>
    racine: number
    depart: Point | null
    /** Côté par lequel elle part pour finir. */
    sortie: Cote
    /** Liaison dessinée à la main : elle garde son sens, ses points de passage, ses côtés. */
    dessin?: FilLibre
  }

  /** Position, sur l'axe où l'on s'éloigne de lui, du premier sommet hors de l'équipement. */
  const sortieDe = (lieu: Lieu, cote: Cote): number => {
    if (cote === HAUT) return Math.floor((lieu.y1 - JEU) / pas) * pas
    if (cote === BAS) return Math.ceil((lieu.y2 + JEU) / pas) * pas
    if (cote === GAUCHE) return Math.floor((lieu.x1 - JEU) / pas) * pas
    return Math.ceil((lieu.x2 + JEU) / pas) * pas
  }
  /** Deux équipements face à face, trop proches pour qu'un trait tourne entre eux. */
  const seTouchent = (source: Lieu, cote: Cote, cible: Lieu): boolean =>
    cote === BAS
      ? sortieDe(source, BAS) >= sortieDe(cible, HAUT)
      : cote === HAUT
        ? sortieDe(source, HAUT) <= sortieDe(cible, BAS)
        : cote === DROITE
          ? sortieDe(source, DROITE) >= sortieDe(cible, GAUCHE)
          : sortieDe(source, GAUCHE) <= sortieDe(cible, DROITE)

  const eventails = options.troncs === 'eventails'
  /** Liaisons de même aspect que porte chaque équipement : qui est le moyeu d'un éventail. */
  const portees = new Map<string, number>()
  const types = new Map(noeuds.map((noeud) => [noeud.id, noeud.kind ?? '']))
  /**
   * Un éventail réunit ce qui se ressemble : les liaisons de même aspect d'un équipement vers
   * des voisins de même type, posés du même côté de lui. Les serveurs d'une colonne font un
   * éventail ; les montées vers les cœurs, qui partent ailleurs, n'y sont pas mêlées.
   */
  const cleEventail = (moyeu: Lieu, voisin: Lieu, aspect: string): string =>
    `${moyeu.id}|${aspect}|${types.get(voisin.id)}|${voisin.x < moyeu.x ? 'g' : 'd'}`
  if (eventails) {
    for (const fil of fils) {
      const a = lieux.get(fil.from)
      const b = lieux.get(fil.to)
      if (!a || !b || a === b) continue
      for (const cle of [cleEventail(a, b, fil.aspect), cleEventail(b, a, fil.aspect)]) portees.set(cle, (portees.get(cle) ?? 0) + 1)
    }
  }
  /** Côtés que les membres d'un éventail auraient pris chacun pour soi : le plus demandé l'emporte. */
  const voix = new Map<string, number[]>()
  const coteSeul = new Map<string, Cote>()
  let unites = new Map<string, Unite>()
  for (const fil of fils) {
    const a = lieux.get(fil.from)
    const b = lieux.get(fil.to)
    if (!a || !b || a === b) continue
    const [coteA, coteB] = cotesDe(a, b)
    const dessine =
      (fil.passages?.length ?? 0) > 0 ||
      fil.coteA !== undefined ||
      fil.coteB !== undefined ||
      fil.pointA !== undefined ||
      fil.pointB !== undefined
    if (dessine) {
      // Elle va de son départ à son arrivée, par ses points, et ne partage son trait avec personne.
      const sortie = fil.coteA ? COTE_DE[fil.coteA] : coteA
      const arrivee = fil.coteB ? COTE_DE[fil.coteB] : coteB
      unites.set(fil.id, {
        cle: fil.id,
        numero: unites.size + 1,
        source: a,
        cote: sortie,
        membres: [{ fil, cible: b, cote: arrivee, inverse: false, points: null, arrivee }],
        parent: new Map(),
        racine: -1,
        depart: null,
        sortie,
        dessin: fil,
      })
      continue
    }
    // La source est l'équipement amont : celui du haut, ou celui de gauche.
    const porteeA = eventails ? (portees.get(cleEventail(a, b, fil.aspect)) ?? 0) : 0
    const porteeB = eventails ? (portees.get(cleEventail(b, a, fil.aspect)) ?? 0) : 0
    // En éventail, la source est le moyeu — le plus relié des deux —, où qu'il soit posé.
    const amontA = eventails && porteeA !== porteeB ? porteeA > porteeB : coteA === BAS || coteA === DROITE
    const source = amontA ? a : b
    const cible = amontA ? b : a
    const coteSource = amontA ? coteA : coteB
    const coteCible = amontA ? coteB : coteA
    // Un tronc suit le sens du schéma ; deux équipements collés gardent leur trait direct.
    const enTronc =
      (eventails || (options.troncs === true && (coteSource === BAS) === enLargeur)) && !seTouchent(source, coteSource, cible)
    const cle = !enTronc ? fil.id : eventails ? cleEventail(source, cible, fil.aspect) : `${source.id}|${fil.aspect}|${coteSource}`
    coteSeul.set(fil.id, coteSource)
    if (enTronc && eventails) {
      const compte = voix.get(cle) ?? [0, 0, 0, 0]
      compte[coteSource] += 1
      voix.set(cle, compte)
    }
    let unite = unites.get(cle)
    if (!unite) {
      unite = { cle, numero: unites.size + 1, source, cote: coteSource, membres: [], parent: new Map(), racine: -1, depart: null, sortie: coteSource }
      unites.set(cle, unite)
    }
    unite.membres.push({ fil, cible, cote: coteCible, inverse: fil.from !== source.id, points: null, arrivee: coteCible })
  }
  if (eventails) {
    // Un petit groupe n'est pas un éventail : chacune de ses liaisons reprend son propre trait.
    const gardees = new Map<string, Unite>()
    for (const unite of unites.values()) {
      if (unite.dessin || unite.membres.length >= SEUIL_EVENTAIL || unite.membres.length < 2) {
        const compte = unite.membres.length >= SEUIL_EVENTAIL ? voix.get(unite.cle) : undefined
        const cote = compte ? (compte.indexOf(Math.max(...compte)) as Cote) : unite.cote
        gardees.set(unite.cle, { ...unite, cote, sortie: cote, numero: gardees.size + 1 })
        continue
      }
      for (const membre of unite.membres) {
        gardees.set(membre.fil.id, {
          ...unite,
          cle: membre.fil.id,
          numero: gardees.size + 1,
          cote: coteSeul.get(membre.fil.id) ?? unite.cote,
          sortie: coteSeul.get(membre.fil.id) ?? unite.cote,
          membres: [membre],
          parent: new Map(),
        })
      }
    }
    unites = gardees
  }
  for (const unite of unites.values()) {
    if (unite.membres.length < 2) continue
    for (const membre of unite.membres) troncsDesFils.set(membre.fil.id, unite.cle)
  }

  /* ---- Les accroches : rangées dans l'ordre des destinations ------------------------------ */

  interface Attache {
    cle: string
    /** Vers où part le trait : sert à ranger les accroches sans qu'elles se croisent. */
    vers: Point
    rang: number
    ideal: number
    place: number
  }
  interface Bord {
    lieu: Lieu
    cote: Cote
    attaches: Attache[]
    /** Positions possibles le long du côté : celles du quadrillage. */
    positions: number[]
    prises: boolean[]
    interdites: boolean[]
    sortie: number
    centre: number
    utile: number
  }
  const bords = new Map<string, Bord>()
  const bordDe = (lieu: Lieu, cote: Cote): Bord => {
    const cle = `${lieu.id}|${cote}`
    const connu = bords.get(cle)
    if (connu) return connu
    const vertical = cote === HAUT || cote === BAS
    const centre = vertical ? lieu.x : lieu.y
    const limite = (vertical ? demiL : demiH) - 3
    const positions: number[] = []
    for (let c = Math.ceil((centre - limite) / pas) * pas; c <= centre + limite + 1e-9; c += pas) positions.push(c)
    if (positions.length === 0) positions.push(Math.round(centre / pas) * pas)
    const bord: Bord = {
      lieu,
      cote,
      attaches: [],
      positions,
      prises: positions.map(() => false),
      // Là où un tracé à la main touche déjà ce côté, et juste à côté, on ne s'accroche pas.
      interdites: positions.map((position) =>
        accrochesFixes.some((fixe) => fixe.lieu === lieu && fixe.cote === cote && Math.abs(position - fixe.ou) < ECART_FIXE + 0.5),
      ),
      sortie: sortieDe(lieu, cote),
      centre,
      utile: vertical ? lieu.utileL : lieu.utileH,
    }
    bords.set(cle, bord)
    return bord
  }
  const attachesSource = new Map<Unite, Attache>()
  const attachesCible = new Map<Membre, Attache>()
  for (const unite of unites.values()) {
    const cibles = unite.membres.map((membre) => membre.cible)
    const vers = {
      x: cibles.reduce((total, lieu) => total + lieu.x, 0) / cibles.length,
      y: cibles.reduce((total, lieu) => total + lieu.y, 0) / cibles.length,
    }
    const passages = unite.dessin?.passages ?? []
    const attache: Attache = { cle: unite.cle, vers: passages[0] ?? vers, rang: 0, ideal: 0, place: -1 }
    bordDe(unite.source, unite.cote).attaches.push(attache)
    attachesSource.set(unite, attache)
    for (const membre of unite.membres) {
      const depuis = passages[passages.length - 1] ?? { x: unite.source.x, y: unite.source.y }
      const arrivee: Attache = { cle: membre.fil.id, vers: depuis, rang: 0, ideal: 0, place: -1 }
      bordDe(membre.cible, membre.cote).attaches.push(arrivee)
      attachesCible.set(membre, arrivee)
    }
  }
  for (const bord of bords.values()) {
    const vertical = bord.cote === HAUT || bord.cote === BAS
    const penchant = (attache: Attache) => {
      const dx = attache.vers.x - bord.lieu.x
      const dy = attache.vers.y - bord.lieu.y
      const longueur = Math.hypot(dx, dy) || 1
      return vertical ? dx / longueur : dy / longueur
    }
    bord.attaches.sort((p, q) => penchant(p) - penchant(q) || p.cle.localeCompare(q.cle))
    const total = bord.attaches.length
    const etendue = bord.positions[bord.positions.length - 1] - bord.positions[0]
    const accroche = Math.max(PAS_ACCROCHE, pas)
    let ecart = total > 1 ? Math.min(accroche, (2 * bord.utile) / (total - 1)) : 0
    // La figure est trop étroite pour tant d'accroches : on prend toute la boîte.
    if (total > 1 && ecart < pas) ecart = Math.min(accroche, etendue / (total - 1))
    bord.attaches.forEach((attache, rang) => {
      attache.rang = rang
      attache.ideal = bord.centre + (rang - (total - 1) / 2) * ecart
    })
  }

  // Une accroche posée à la main prend d'avance la place la plus proche de l'endroit choisi.
  const fixer = (bord: Bord, attache: Attache, point: Point) => {
    const ou = bord.cote === HAUT || bord.cote === BAS ? point.x : point.y
    let choix = -1
    bord.positions.forEach((position, place) => {
      if (bord.prises[place] || bord.interdites[place]) return
      if (choix < 0 || Math.abs(position - ou) < Math.abs(bord.positions[choix] - ou)) choix = place
    })
    if (choix < 0) return
    attache.place = choix
    bord.prises[choix] = true
  }
  for (const unite of unites.values()) {
    const dessin = unite.dessin
    if (!dessin) continue
    if (dessin.pointA) fixer(bordDe(unite.source, unite.cote), attachesSource.get(unite)!, dessin.pointA)
    const membre = unite.membres[0]
    if (dessin.pointB) fixer(bordDe(membre.cible, membre.cote), attachesCible.get(membre)!, dessin.pointB)
  }

  /** Places qu'une accroche peut prendre sans passer devant ses voisines, et ce qu'elles coûtent. */
  const placesPermises = (bord: Bord, attache: Attache): { place: number; cout: number }[] => {
    const total = bord.attaches.length
    const nombre = bord.positions.length
    let mini = Math.min(attache.rang, nombre - 1)
    let maxi = Math.max(0, nombre - total + attache.rang)
    for (const autre of bord.attaches) {
      if (autre === attache || autre.place < 0) continue
      if (autre.rang < attache.rang) mini = Math.max(mini, autre.place + 1)
      else maxi = Math.min(maxi, autre.place - 1)
    }
    const cout = (place: number) => {
      const position = bord.positions[place]
      let prix = Math.round(Math.abs(position - attache.ideal) * ECART_IDEAL)
      if (Math.abs(position - bord.centre) > bord.utile + 0.5) prix += HORS_FIGURE
      if (bord.prises[place - 1] || bord.prises[place + 1]) prix += 2 * VOISINE
      return prix
    }
    const libres = (de: number, a: number) => {
      const liste: { place: number; cout: number }[] = []
      for (let place = Math.max(0, de); place <= Math.min(nombre - 1, a); place += 1) {
        if (!bord.prises[place] && !bord.interdites[place]) liste.push({ place, cout: cout(place) })
      }
      return liste
    }
    const rangees = libres(mini, maxi)
    // Faute de place à son tour, n'importe laquelle : deux traits se croisent, aucun ne se recouvre.
    return rangees.length > 0 ? rangees : libres(0, nombre - 1).map((item) => ({ ...item, cout: item.cout + COUDE }))
  }
  /**
   * Places libres sur les trois autres côtés. Quand un équipement se tient juste entre les
   * deux, ou que le passage d'en face est plein, la liaison sort par le flanc et contourne.
   */
  const placesDeSecours = (prevu: Bord): { bord: Bord; place: number; cout: number }[] => {
    const liste: { bord: Bord; place: number; cout: number }[] = []
    for (const cote of [HAUT, BAS, GAUCHE, DROITE] as Cote[]) {
      if (cote === prevu.cote) continue
      const bord = bordDe(prevu.lieu, cote)
      bord.positions.forEach((position, place) => {
        if (bord.prises[place] || bord.interdites[place]) return
        let cout = AUTRE_COTE + Math.round(Math.abs(position - bord.centre) * ECART_IDEAL)
        if (Math.abs(position - bord.centre) > bord.utile + 0.5) cout += HORS_FIGURE
        if (bord.prises[place - 1] || bord.prises[place + 1]) cout += 2 * VOISINE
        liste.push({ bord, place, cout })
      })
    }
    return liste
  }
  /**
   * Dernier recours pour un côté choisi à la main dont les places sont toutes barrées : une
   * place libre quelconque, de ce côté ou d'un autre. Mieux vaut arriver par le flanc que
   * tirer un trait droit en travers du plan.
   */
  const placesDeRepli = (prevu: Bord): { bord: Bord; place: number; cout: number }[] => {
    const liste = placesDeSecours(prevu)
    prevu.positions.forEach((position, place) => {
      if (prevu.prises[place] || prevu.interdites[place]) return
      liste.push({ bord: prevu, place, cout: COUDE + Math.round(Math.abs(position - prevu.centre) * ECART_IDEAL) })
    })
    return liste
  }
  const pointDe = (bord: Bord, place: number): Point => {
    const position = bord.positions[place]
    if (bord.cote === HAUT) return { x: position, y: bord.lieu.y - demiH }
    if (bord.cote === BAS) return { x: position, y: bord.lieu.y + demiH }
    if (bord.cote === GAUCHE) return { x: bord.lieu.x - demiL, y: position }
    return { x: bord.lieu.x + demiL, y: position }
  }
  const sommetDe = (bord: Bord, place: number): number =>
    bord.cote === HAUT || bord.cote === BAS ? sommet(bord.positions[place], bord.sortie) : sommet(bord.sortie, bord.positions[place])

  /* ---- Recherche d'un chemin (A*) -------------------------------------------------------- */

  const pasDe = [1, -1, W, -W]

  interface Depart {
    v: number
    /** Sens dans lequel on arrive sur ce sommet, ou −1 pour un branchement sur un tronc. */
    sens: number
    cout: number
    bord: Bord | null
    place: number
  }
  interface Arrivee {
    v: number
    /** Sens dans lequel on entre dans l'équipement, ou −1 pour un point de passage. */
    sens: number
    cout: number
    bord: Bord | null
    place: number
  }
  interface Chemin {
    sommets: number[]
    depart: number
    arrivee: number
  }

  /*
    Un état : un sommet du quadrillage et le sens dans lequel on y arrive — c'est ce sens qui
    permet de compter les coudes. La boucle est écrite d'un bloc, sans fonction intermédiaire :
    elle tourne des centaines de milliers de fois à chaque geste sur le plan.
  */
  const chercher = (
    departs: Depart[],
    arrivees: Arrivee[],
    numero: number,
    propreA: number,
    propreB: number,
    fenetre: boolean,
    force: boolean,
  ): Chemin | null => {
    if (departs.length === 0 || arrivees.length === 0) return null
    m.generation += 1
    const gen = m.generation
    // Le but : un rectangle qui contient toutes les arrivées, pour estimer ce qu'il reste à faire.
    let bx0 = W
    let bx1 = -1
    let by0 = H
    let by1 = -1
    for (let index = 0; index < arrivees.length; index += 1) {
      const v = arrivees[index].v
      // Deux arrivées sur un même sommet : on garde la moins chère.
      if (butVu[v] === gen && arrivees[butIndex[v]].cout <= arrivees[index].cout) continue
      butVu[v] = gen
      butIndex[v] = index
      const i = v % W
      const j = (v - i) / W
      if (i < bx0) bx0 = i
      if (i > bx1) bx1 = i
      if (j < by0) by0 = j
      if (j > by1) by1 = j
    }
    let fx0 = 1
    let fx1 = W - 2
    let fy0 = 1
    let fy1 = H - 2
    if (fenetre) {
      let dx0 = bx0
      let dx1 = bx1
      let dy0 = by0
      let dy1 = by1
      for (const depart of departs) {
        const i = depart.v % W
        const j = (depart.v - i) / W
        if (i < dx0) dx0 = i
        if (i > dx1) dx1 = i
        if (j < dy0) dy0 = j
        if (j > dy1) dy1 = j
      }
      const marge = Math.ceil(120 / pas)
      fx0 = Math.max(fx0, dx0 - marge)
      fx1 = Math.min(fx1, dx1 + marge)
      fy0 = Math.max(fy0, dy0 - marge)
      fy1 = Math.min(fy1, dy1 + marge)
    }

    let tasF = m.tasF
    let tasE = m.tasE
    let tasN = 0
    let meilleur = 0x3fffffff
    let meilleurEtat = -1
    let meilleureArrivee = -1

    /*
      La file d'attente reçoit des états « à ouvrir ». Pour amorcer la recherche, les départs
      y entrent par un faux état d'origine ; ensuite la boucle n'y met que des voisins.
      `origine` < 0 désigne le départ numéro −origine − 2.
    */
    let aPousser = 0
    const lotE = new Int32Array(departs.length * 4)
    const lotG = new Int32Array(departs.length * 4)
    const lotP = new Int32Array(departs.length * 4)
    for (let index = 0; index < departs.length; index += 1) {
      const depart = departs[index]
      const i = depart.v % W
      const j = (depart.v - i) / W
      if (i < fx0 || i > fx1 || j < fy0 || j > fy1) continue
      if (depart.sens >= 0) {
        if (bloc[depart.v] !== 0 && !force) continue
        lotE[aPousser] = depart.v * 4 + depart.sens
        lotG[aPousser] = depart.cout
        lotP[aPousser] = -(index + 2)
        aPousser += 1
        continue
      }
      // Branchement sur un tronc, ou départ d'un point de passage : dans les quatre sens.
      const v = depart.v
      if (coude[v] !== 0 && coude[v] !== numero) continue
      for (let dn = 0; dn < 4; dn += 1) {
        const vn = v + pasDe[dn]
        const ni = dn === 0 ? i + 1 : dn === 1 ? i - 1 : i
        const nj = dn === 2 ? j + 1 : dn === 3 ? j - 1 : j
        if (ni < fx0 || ni > fx1 || nj < fy0 || nj > fy1) continue
        const arete = dn === 0 ? occH[v] : dn === 1 ? occH[vn] : dn === 2 ? occV[v] : occV[vn]
        if (arete !== 0) continue
        let c = coutPas + (dn < 2 ? prixH[vn] : prixV[vn])
        if (bloc[vn] !== 0) {
          if (!force) continue
          c += DESESPOIR
        }
        const an = anneau[vn]
        if (an !== 0 && an !== propreA && an !== propreB) c += ANNEAU
        lotE[aPousser] = vn * 4 + dn
        lotG[aPousser] = depart.cout + c
        lotP[aPousser] = -(index + 2)
        aPousser += 1
      }
    }

    let ouverts = 0
    let etatCourant = -1
    let coutCourant = 0
    let d = 0
    let v = 0
    let i = 0
    let j = 0
    let libreIci = false
    let coudeIci = 0
    let dn = 0
    for (;;) {
      /* ---- Proposer un état : un départ, ou le voisin suivant de l'état ouvert ---------- */
      let etat = -1
      let total = 0
      let origine = 0
      if (aPousser > 0) {
        aPousser -= 1
        etat = lotE[aPousser]
        total = lotG[aPousser]
        origine = lotP[aPousser]
      } else if (etatCourant >= 0 && dn < 4) {
        const sens = dn
        dn += 1
        if (sens === (d ^ 1)) continue
        let vn: number
        let arete: number
        let ni = i
        let nj = j
        if (sens === 0) {
          vn = v + 1
          ni = i + 1
          arete = occH[v]
        } else if (sens === 1) {
          vn = v - 1
          ni = i - 1
          arete = occH[vn]
        } else if (sens === 2) {
          vn = v + W
          nj = j + 1
          arete = occV[v]
        } else {
          vn = v - W
          nj = j - 1
          arete = occV[vn]
        }
        // Un bout de quadrillage n'appartient qu'à une liaison.
        if (arete !== 0 || ni < fx0 || ni > fx1 || nj < fy0 || nj > fy1) continue
        let c = coutPas
        if (bloc[vn] !== 0) {
          if (!force) continue
          c += DESESPOIR
        }
        if (sens !== d) {
          // On ne tourne que sur un sommet où personne ne passe.
          if (!libreIci) continue
          c += COUDE
        } else {
          if (coudeIci !== 0) continue
          const p1 = sens < 2 ? occV[v] : occH[v]
          const p2 = sens < 2 ? occV[v - W] : occH[v - 1]
          if (p1 !== 0 || p2 !== 0) {
            // Croiser son propre tronc ferait un faux raccordement.
            if (p1 === numero || p2 === numero) continue
            c += CROIX
          }
        }
        // Courir collé à un autre trait se paie : on laisse une place vide quand on peut.
        if (sens < 2) {
          const a = sens === 0 ? v : vn
          if (occH[a - W] !== 0) c += VOISINE
          if (occH[a + W] !== 0) c += VOISINE
          c += prixH[vn]
        } else {
          const a = sens === 2 ? v : vn
          if (occV[a - 1] !== 0) c += VOISINE
          if (occV[a + 1] !== 0) c += VOISINE
          c += prixV[vn]
        }
        const an = anneau[vn]
        if (an !== 0 && an !== propreA && an !== propreB) c += ANNEAU
        etat = vn * 4 + sens
        total = coutCourant + c
        origine = etatCourant
      } else {
        /* ---- Ouvrir l'état le moins cher de la file ------------------------------------- */
        if (tasN === 0 || tasF[0] >> 10 >= meilleur) break
        const ouvert = tasE[0]
        tasN -= 1
        if (tasN > 0) {
          const f = tasF[tasN]
          const e = tasE[tasN]
          let k = 0
          for (;;) {
            let fils = 2 * k + 1
            if (fils >= tasN) break
            if (fils + 1 < tasN && tasF[fils + 1] < tasF[fils]) fils += 1
            if (tasF[fils] >= f) break
            tasF[k] = tasF[fils]
            tasE[k] = tasE[fils]
            k = fils
          }
          tasF[k] = f
          tasE[k] = e
        }
        if (clos[ouvert] === gen) {
          etatCourant = -1
          continue
        }
        clos[ouvert] = gen
        ouverts += 1
        etatCourant = ouvert
        coutCourant = g[ouvert]
        v = ouvert >> 2
        d = ouvert & 3
        i = v % W
        j = (v - i) / W
        coudeIci = coude[v]
        libreIci = coudeIci === 0 && occH[v] === 0 && occH[v - 1] === 0 && occV[v] === 0 && occV[v - W] === 0
        dn = 0
        if (butVu[v] === gen) {
          const arrivee = arrivees[butIndex[v]]
          let fin = -1
          if (arrivee.sens < 0) {
            // Un point de passage : on y arrive dans n'importe quel sens, s'il est à nous seuls.
            if (libreIci) fin = 0
          } else if (d === arrivee.sens) {
            if (coudeIci === 0) {
              const p1 = d < 2 ? occV[v] : occH[v]
              const p2 = d < 2 ? occV[v - W] : occH[v - 1]
              fin = p1 !== 0 || p2 !== 0 ? (p1 === numero || p2 === numero ? -1 : CROIX) : 0
            }
          } else if (d !== (arrivee.sens ^ 1) && libreIci) fin = COUDE
          if (fin >= 0 && coutCourant + fin + arrivee.cout < meilleur) {
            meilleur = coutCourant + fin + arrivee.cout
            meilleurEtat = ouvert
            meilleureArrivee = butIndex[v]
          }
        }
        continue
      }

      /* ---- Ranger l'état proposé dans la file ------------------------------------------- */
      if (vu[etat] === gen && g[etat] <= total) continue
      vu[etat] = gen
      g[etat] = total
      pere[etat] = origine
      /*
        Ce qu'il reste à payer au moins : le chemin jusqu'au but, et les coudes qu'on ne pourra
        pas éviter — un si le but n'est pas droit devant, deux s'il est derrière. Sans compter
        les coudes, la recherche fouillait tout le rectangle entre les deux équipements.
      */
      const ev = etat >> 2
      const ed = etat & 3
      const ei = ev % W
      const ej = (ev - ei) / W
      const ex = ei < bx0 ? bx0 - ei : ei > bx1 ? ei - bx1 : 0
      const ey = ej < by0 ? by0 - ej : ej > by1 ? ej - by1 : 0
      let coudes: number
      if (ed < 2) coudes = (ed === 0 ? ei <= bx1 : ei >= bx0) ? (ey === 0 ? 0 : 1) : 2
      else coudes = (ed === 2 ? ej <= by1 : ej >= by0) ? (ex === 0 ? 0 : 1) : 2
      const pasRestants = ex + ey
      // À coût égal, l'état le plus près du but d'abord.
      const cle = (total + coutPas * pasRestants + COUDE * coudes) * 1024 + (pasRestants > 1023 ? 1023 : pasRestants)
      if (tasN === tasF.length) {
        const f2 = new Int32Array(tasN * 2)
        const e2 = new Int32Array(tasN * 2)
        f2.set(tasF)
        e2.set(tasE)
        tasF = f2
        tasE = e2
        m.tasF = f2
        m.tasE = e2
      }
      let k = tasN
      tasN += 1
      while (k > 0) {
        const parent = (k - 1) >> 1
        if (tasF[parent] <= cle) break
        tasF[k] = tasF[parent]
        tasE[k] = tasE[parent]
        k = parent
      }
      tasF[k] = cle
      tasE[k] = etat
    }
    resultat.etats += ouverts
    if (meilleurEtat < 0) return null
    const sommets: number[] = []
    let etat = meilleurEtat
    for (;;) {
      sommets.push(etat >> 2)
      const origine = pere[etat]
      if (origine < 0) {
        const depart = -origine - 2
        // Un branchement : le chemin commence sur le tronc, un pas avant le premier état.
        if (departs[depart].sens < 0) sommets.push(departs[depart].v)
        sommets.reverse()
        return { sommets, depart, arrivee: meilleureArrivee }
      }
      etat = origine
    }
  }

  /* ---- Pose d'un chemin sur le quadrillage ----------------------------------------------- */

  const occuper = (a: number, b: number, numero: number) => {
    const ecart = b - a
    if (ecart === 1) occH[a] = numero
    else if (ecart === -1) occH[b] = numero
    else if (ecart === W) occV[a] = numero
    else if (ecart === -W) occV[b] = numero
  }
  /** Du premier sommet hors de l'équipement jusqu'à son bord : personne d'autre n'y passe. */
  const poserAmorce = (v: number, vers: number, numero: number) => {
    let courant = v
    for (let garde = 0; garde < 12; garde += 1) {
      const suivant = courant + pasDe[vers]
      if (suivant < 0 || suivant >= cases || bloc[suivant] !== 0) break
      occuper(courant, suivant, numero)
      coude[suivant] = numero
      courant = suivant
    }
  }
  const poser = (sommets: number[], numero: number, departSens: number, arriveeSens: number) => {
    for (let k = 0; k < sommets.length - 1; k += 1) occuper(sommets[k], sommets[k + 1], numero)
    for (let k = 1; k < sommets.length - 1; k += 1) {
      if (sommets[k] - sommets[k - 1] !== sommets[k + 1] - sommets[k]) coude[sommets[k]] = numero
    }
    const premier = sommets[0]
    const dernier = sommets[sommets.length - 1]
    // Un branchement est un point du tronc : plus personne ne le croise.
    if (departSens < 0 || sommets.length < 2 || sommets[1] - premier !== pasDe[departSens]) coude[premier] = numero
    if (sommets.length < 2 || dernier - sommets[sommets.length - 2] !== pasDe[arriveeSens]) coude[dernier] = numero
  }

  /* ---- Tracé, de la liaison la plus courte à la plus longue ------------------------------ */

  const portee = (unite: Unite, membre: Membre) => Math.abs(membre.cible.x - unite.source.x) + Math.abs(membre.cible.y - unite.source.y)
  const ordre = [...unites.values()]
  for (const unite of ordre) unite.membres.sort((p, q) => portee(unite, p) - portee(unite, q) || p.fil.id.localeCompare(q.fil.id))
  // Ce que l'utilisateur a dessiné passe d'abord : les autres liaisons s'en arrangent.
  ordre.sort(
    (p, q) =>
      Number(q.dessin !== undefined) - Number(p.dessin !== undefined) ||
      portee(p, p.membres[0]) - portee(q, q.membres[0]) ||
      p.cle.localeCompare(q.cle),
  )

  /**
   * Ces sommets sont-ils enfermés ? On avance de proche en proche par ce qui est encore libre ;
   * si l'on en a vite fait le tour, inutile de fouiller tout le plan à la recherche d'un chemin.
   */
  const enclave = (sommets: number[]): boolean => {
    m.generation += 1
    const gen = m.generation
    const file: number[] = []
    const voir = (v: number) => {
      if (bloc[v] !== 0 || clos[v] === gen) return
      clos[v] = gen
      file.push(v)
    }
    for (const v of sommets) voir(v)
    for (let k = 0; k < file.length; k += 1) {
      if (file.length > 600) return false
      const v = file[k]
      const i = v % W
      const j = (v - i) / W
      if (i < W - 2 && occH[v] === 0) voir(v + 1)
      if (i > 1 && occH[v - 1] === 0) voir(v - 1)
      if (j < H - 2 && occV[v] === 0) voir(v + W)
      if (j > 1 && occV[v - W] === 0) voir(v - W)
    }
    return true
  }

  /** Un chemin près des deux équipements d'abord ; faute de mieux, par tout le plan, puis au travers. */
  const trouver = (departs: Depart[], arrivees: Arrivee[], numero: number, propreA: number, propreB: number): Chemin | null => {
    // Un point de passage posé sur un équipement : on sait d'avance qu'il faudra le traverser.
    const dedans = departs.every((depart) => bloc[depart.v] !== 0) || arrivees.every((arrivee) => bloc[arrivee.v] !== 0)
    if (!dedans) {
      const proche = chercher(departs, arrivees, numero, propreA, propreB, true, false)
      if (proche) return proche
      const ferme = enclave(arrivees.map((arrivee) => arrivee.v)) || enclave(departs.map((depart) => depart.v))
      if (!ferme) {
        const large = chercher(departs, arrivees, numero, propreA, propreB, false, false)
        if (large) return large
      }
    }
    return (
      chercher(departs, arrivees, numero, propreA, propreB, true, true) ??
      chercher(departs, arrivees, numero, propreA, propreB, false, true)
    )
  }

  /** Une accroche qui a fini sur un autre côté ne tient plus son rang sur celui prévu. */
  const liberer = (bord: Bord, attache: Attache) => {
    const index = bord.attaches.indexOf(attache)
    if (index >= 0) bord.attaches.splice(index, 1)
  }
  /** Places offertes à une accroche : la sienne si elle est déjà posée, sinon celles de son côté. */
  const placesDe = (bord: Bord, attache: Attache): { place: number; cout: number }[] =>
    attache.place >= 0 ? [{ place: attache.place, cout: 0 }] : placesPermises(bord, attache)
  /** Sommet du quadrillage où passe un point posé à la main : le plus proche que personne n'occupe. */
  const sommetPres = (point: Point): number => {
    const i = Math.max(1, Math.min(W - 2, Math.round((point.x - ox) / pas)))
    const j = Math.max(1, Math.min(H - 2, Math.round((point.y - oy) / pas)))
    let choix = j * W + i
    let record = Infinity
    for (let dj = -1; dj <= 1; dj += 1) {
      for (let di = -1; di <= 1; di += 1) {
        const v = (j + dj) * W + i + di
        if (i + di < 1 || i + di > W - 2 || j + dj < 1 || j + dj > H - 2) continue
        if (coude[v] !== 0 || occH[v] !== 0 || occH[v - 1] !== 0 || occV[v] !== 0 || occV[v - W] !== 0) continue
        const ecart = Math.hypot(ox + (i + di) * pas - point.x, oy + (j + dj) * pas - point.y)
        if (ecart < record) {
          record = ecart
          choix = v
        }
      }
    }
    return choix
  }

  for (const unite of ordre) {
    const bordSource = bordDe(unite.source, unite.cote)
    const attacheSource = attachesSource.get(unite)!
    const dessin = unite.dessin
    for (const membre of unite.membres) {
      const bordCible = bordDe(membre.cible, membre.cote)
      const attacheCible = attachesCible.get(membre)!
      const sensEntree = SORTIE[membre.cote] ^ 1
      const enFace: Arrivee[] = placesDe(bordCible, attacheCible).map(({ place, cout }) => ({
        v: sommetDe(bordCible, place),
        sens: sensEntree,
        cout,
        bord: bordCible,
        place,
      }))
      const etapes = (dessin?.passages ?? []).map(sommetPres)

      // Deux équipements collés l'un à l'autre : un trait droit, d'un bord à l'autre.
      if (
        unite.racine < 0 &&
        etapes.length === 0 &&
        seTouchent(unite.source, unite.cote, membre.cible) &&
        SORTIE[unite.cote] === sensEntree
      ) {
        const possibles = placesDe(bordSource, attacheSource)
        let choix: { de: number; a: number; cout: number } | null = null
        for (const p of possibles) {
          for (const q of enFace) {
            if (Math.abs(bordSource.positions[p.place] - bordCible.positions[q.place]) > 0.5) continue
            if (!choix || p.cout + q.cout < choix.cout) choix = { de: p.place, a: q.place, cout: p.cout + q.cout }
          }
        }
        if (choix) {
          attacheSource.place = choix.de
          bordSource.prises[choix.de] = true
          attacheCible.place = choix.a
          bordCible.prises[choix.a] = true
          membre.points = [pointDe(bordSource, choix.de), pointDe(bordCible, choix.a)]
          continue
        }
      }

      // Un côté choisi à la main est tenu ; sinon, les flancs restent ouverts pour contourner.
      const arriveesFinales: Arrivee[] =
        dessin?.strictB || attacheCible.place >= 0
          ? enFace
          : [
              ...enFace,
              ...placesDeSecours(bordCible).map(({ bord, place, cout }) => ({
                v: sommetDe(bord, place),
                sens: SORTIE[bord.cote] ^ 1,
                cout,
                bord: bord as Bord | null,
                place,
              })),
            ]
      let departs: Depart[]
      if (unite.racine < 0) {
        departs = placesDe(bordSource, attacheSource).map(({ place, cout }) => ({
          v: sommetDe(bordSource, place),
          sens: SORTIE[unite.cote],
          cout,
          bord: bordSource as Bord | null,
          place,
        }))
        if (!dessin?.strictA && attacheSource.place < 0) {
          for (const { bord, place, cout } of placesDeSecours(bordSource)) {
            departs.push({ v: sommetDe(bord, place), sens: SORTIE[bord.cote], cout, bord, place })
          }
        }
      } else {
        // Un tronc existe : on s'y branche où l'on veut, hors du voisinage des équipements.
        departs = []
        for (const v of [unite.racine, ...unite.parent.keys()]) {
          if (anneau[v] !== 0 || bloc[v] !== 0) continue
          departs.push({ v, sens: -1, cout: 0, bord: null, place: -1 })
        }
      }

      // D'étape en étape : chaque point de passage, puis l'équipement d'arrivée.
      const propreA = unite.source.numero
      const propreB = membre.cible.numero
      const parcours: number[] = []
      let premier: Depart | null = null
      let dernier: Arrivee | null = null
      for (let etape = 0; etape <= etapes.length; etape += 1) {
        const finale = etape === etapes.length
        let arrivees: Arrivee[] = finale ? arriveesFinales : [{ v: etapes[etape], sens: -1, cout: 0, bord: null, place: -1 }]
        let chemin = trouver(departs, arrivees, unite.numero, propreA, propreB)
        if (!chemin && dessin) {
          // Le côté demandé est barré : on essaie les autres places, à l'arrivée puis au départ.
          const replis: Arrivee[] = finale
            ? placesDeRepli(bordCible).map(({ bord, place, cout }) => ({
                v: sommetDe(bord, place),
                sens: SORTIE[bord.cote] ^ 1,
                cout,
                bord: bord as Bord | null,
                place,
              }))
            : arrivees
          if (finale && replis.length > 0) {
            chemin = trouver(departs, replis, unite.numero, propreA, propreB)
            if (chemin) arrivees = replis
          }
          if (!chemin && etape === 0 && unite.racine < 0) {
            const sorties: Depart[] = placesDeRepli(bordSource).map(({ bord, place, cout }) => ({
              v: sommetDe(bord, place),
              sens: SORTIE[bord.cote],
              cout,
              bord: bord as Bord | null,
              place,
            }))
            const buts = finale && replis.length > 0 ? replis : arrivees
            chemin = sorties.length > 0 ? trouver(sorties, buts, unite.numero, propreA, propreB) : null
            if (chemin) {
              departs = sorties
              arrivees = buts
            }
          }
        }
        if (!chemin) {
          dernier = null
          break
        }
        const depart = departs[chemin.depart]
        dernier = arrivees[chemin.arrivee]
        poser(chemin.sommets, unite.numero, depart.sens, dernier.sens)
        if (etape === 0) premier = depart
        for (let k = etape === 0 ? 0 : 1; k < chemin.sommets.length; k += 1) parcours.push(chemin.sommets[k])
        if (etape < etapes.length) departs = [{ v: etapes[etape], sens: -1, cout: 0, bord: null, place: -1 }]
      }
      if (!premier || !dernier) {
        // Aucun chemin : deux équipements posés l'un sur l'autre. Un trait droit, et on le dit.
        resultat.echecs += 1
        const de = unite.depart ?? pointDe(bordSource, Math.floor(bordSource.positions.length / 2))
        membre.points = [de, ...(dessin?.passages ?? []), pointDe(bordCible, Math.floor(bordCible.positions.length / 2))]
        continue
      }
      const bordArrivee = dernier.bord!
      poserAmorce(dernier.v, dernier.sens, unite.numero)
      // Une place retenue d'avance, puis quittée pour une autre, redevient libre.
      if (attacheCible.place >= 0 && (bordArrivee !== bordCible || attacheCible.place !== dernier.place)) {
        bordCible.prises[attacheCible.place] = false
      }
      bordArrivee.prises[dernier.place] = true
      membre.arrivee = bordArrivee.cote
      if (bordArrivee === bordCible) attacheCible.place = dernier.place
      else liberer(bordCible, attacheCible)
      if (premier.bord) {
        unite.racine = parcours[0]
        unite.depart = pointDe(premier.bord, premier.place)
        unite.sortie = premier.bord.cote
        if (attacheSource.place >= 0 && (premier.bord !== bordSource || attacheSource.place !== premier.place)) {
          bordSource.prises[attacheSource.place] = false
        }
        premier.bord.prises[premier.place] = true
        if (premier.bord === bordSource) attacheSource.place = premier.place
        else liberer(bordSource, attacheSource)
        poserAmorce(unite.racine, premier.sens ^ 1, unite.numero)
      }
      for (let k = 1; k < parcours.length; k += 1) {
        if (!unite.parent.has(parcours[k])) unite.parent.set(parcours[k], parcours[k - 1])
      }
      // Le tracé complet : de la source, le long du tronc, jusqu'à l'équipement.
      const amont: number[] = []
      let v = parcours[0]
      for (let garde = 0; v !== unite.racine && garde < cases; garde += 1) {
        const precedent = unite.parent.get(v)
        if (precedent === undefined) break
        amont.push(precedent)
        v = precedent
      }
      amont.reverse()
      membre.points = nettoyer([
        unite.depart!,
        ...amont.map(lieuDe),
        ...parcours.map(lieuDe),
        pointDe(bordArrivee, dernier.place),
      ])
      // Où passent, pour finir, les points posés à la main : les poignées s'y tiennent.
      if (etapes.length > 0) resultat.passages.set(membre.fil.id, etapes.map(lieuDe))
    }
  }

  /* ---- Dernier rempart, puis écriture ---------------------------------------------------- */

  const latitude = (lieu: Lieu, cote: Cote): Latitude =>
    cote === HAUT || cote === BAS
      ? { axe: 'x', min: lieu.x - demiL + 3, max: lieu.x + demiL - 3 }
      : { axe: 'y', min: lieu.y - demiH + 3, max: lieu.y + demiH - 3 }
  const traces: { unite: Unite; membre: Membre }[] = []
  for (const unite of ordre) for (const membre of unite.membres) if (membre.points) traces.push({ unite, membre })
  const aSeparer: TraitASeparer[] = traces.map(({ unite, membre }) => ({
    id: membre.fil.id,
    points: membre.points!,
    tronc: troncsDesFils.get(membre.fil.id),
    from: unite.source.id,
    to: membre.cible.id,
    boutA: unite.dessin?.pointA ? undefined : latitude(unite.source, unite.sortie),
    boutB: unite.dessin?.pointB ? undefined : latitude(membre.cible, membre.arrivee),
  }))
  for (const fixe of options.fixes ?? []) aSeparer.push({ id: fixe.id, points: fixe.points, fixe: true, from: fixe.from, to: fixe.to })
  const separation = separer(aSeparer, {
    boites: [...lieux.values()].map((lieu) => ({ id: lieu.id, x1: lieu.x1 + 1, x2: lieu.x2 - 1, y1: lieu.y1 + 1, y2: lieu.y2 - 1 })),
  })
  resultat.restantes = separation.restantes
  traces.forEach(({ membre }, index) => {
    membre.points = aSeparer[index].points
    resultat.angles.set(membre.fil.id, membre.points)
  })

  const aEcrire: TraitAEcrire[] = []
  for (const unite of ordre) {
    const membres = unite.membres.filter((membre) => membre.points)
    const partage = membres.length > 1
    const dejaVues = new Set<string>()
    membres.forEach((membre, index) => {
      const points = membre.points!
      let etiquette: LinkGeometry['etiquette']
      if (partage) {
        // Ce qui n'appartient qu'à cette liaison commence là où elle quitte la dernière autre.
        let commun = 0
        membres.forEach((autre, k) => {
          if (k === index) return
          const quitte = quitter(points, autre.points!)
          commun = Math.max(commun, quitte.longueur)
          const cle = `${Math.round(quitte.lieu.x)}|${Math.round(quitte.lieu.y)}`
          if (k > index && !dejaVues.has(cle)) {
            dejaVues.add(cle)
            jonctions.push({ x: quitte.lieu.x, y: quitte.lieu.y, fil: membres[0].fil.id })
          }
        })
        const troncon = plusLongTroncon(points, commun)
        if (troncon) {
          const longueur = distance(troncon[0], troncon[1]) || 1
          const signe = membre.inverse ? -1 : 1
          etiquette = {
            x: (troncon[0].x + troncon[1].x) / 2,
            y: (troncon[0].y + troncon[1].y) / 2,
            dx: (signe * (troncon[1].x - troncon[0].x)) / longueur,
            dy: (signe * (troncon[1].y - troncon[0].y)) / longueur,
            troncon,
          }
        }
      }
      aEcrire.push({
        id: membre.fil.id,
        angles: points,
        coupes: points.map(() => BISEAU),
        inverse: membre.inverse,
        partage,
        etiquette,
      })
    })
  }
  resultat.ecrits = aEcrire
  const ecrits = ecrireTraits(aEcrire, options.coins ?? 'arrondis', troncsDesFils)
  for (const [id, geometry] of ecrits) geometries.set(id, geometry)
  return resultat
}

