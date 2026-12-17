import type { Point } from './routing'

/**
 * Placement des étiquettes de liaison.
 *
 * Une étiquette qui en recouvre une autre ne dit plus rien : c'est le même défaut que deux
 * câbles superposés, en plus sournois, parce qu'on croit lire une valeur qui appartient à la
 * liaison d'à côté. Chaque étiquette est donc posée à un endroit libre — près de son point
 * d'ancrage, jamais sur une boîte ni sur une autre étiquette.
 *
 * Une étiquette déplacée à la main n'est jamais recalculée : elle est posée en premier, et
 * les autres s'arrangent autour.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
  /**
   * Ce qu'il en coûte de le recouvrir, faute de mieux. Un trait qui passe derrière une étiquette
   * se lit encore ; un nom d'équipement, un titre ou une autre étiquette ne se lisent plus :
   * ceux-là pèsent davantage.
   */
  poids?: number
}

export interface LabelCandidate {
  /** Identifiant stable : « <liaison>:mid », « <liaison>:a », « <liaison>:b ». */
  id: string
  /** Point du tracé auquel l'étiquette se rattache. */
  anchor: Point
  /** Direction du tracé à cet endroit : l'étiquette s'écarte perpendiculairement. */
  dir: { dx: number; dy: number }
  width: number
  height: number
  /** Décalage souhaité par défaut (celui du rendu automatique). */
  base: { dx: number; dy: number }
  /** Décalage imposé par l'utilisateur : l'étiquette ne bouge plus. */
  manual?: { dx: number; dy: number }
  /** Ordre de priorité : plus petit = placé en premier, donc au plus près de son ancre. */
  priority: number
  /**
   * Tronçons droits de son propre trait le long desquels l'étiquette peut se poser. Elle glisse
   * alors de l'un à l'autre jusqu'à un endroit dégagé, collée à son trait, au lieu de s'en
   * écarter au bout d'un fil de rappel.
   */
  troncons?: { de: Point; a: Point }[]
}

export interface Placement {
  x: number
  y: number
  /** Vrai si l'étiquette a dû être écartée de sa position naturelle. */
  moved: boolean
  /** Vrai si elle est posée contre son trait : aucun fil de rappel n'est nécessaire. */
  colle?: boolean
  /** Point de son trait en face duquel elle est posée : un fil de rappel en partirait. */
  ancre?: Point
}

const MARGIN = 2

function overlaps(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.width + b.width + MARGIN * 2 &&
    Math.abs(a.y - b.y) * 2 < a.height + b.height + MARGIN * 2
  )
}

/** Côté d'une case du rangement : de l'ordre d'une étiquette. */
const CASE = 96

/**
 * Ce qui est déjà posé sur le plan — équipements, titres, traits, étiquettes —, rangé par cases.
 *
 * Chaque étiquette essaie des dizaines d'emplacements, et chaque essai se comparait à tout ce
 * qui est posé : sur un grand plan, c'était le premier poste de calcul d'un glisser. Une
 * étiquette ne peut pourtant recouvrir que ses voisins. On ne lui montre donc que ceux des
 * cases qu'elle touche, dans l'ordre où ils ont été posés : les sommes se font dans le même
 * ordre qu'avant, et le placement est le même au pixel près.
 */
class Poses {
  private readonly rects: Rect[] = []
  private readonly cases = new Map<number, number[]>()
  /** Dernière recherche qui a vu chaque rectangle : il ne compte qu'une fois par recherche. */
  private readonly vus: number[] = []
  private recherche = 0

  private readonly cote: number

  constructor(rects: Rect[], cote: number) {
    this.cote = cote
    for (const rect of rects) this.poser(rect)
  }

  poser(rect: Rect): void {
    const index = this.rects.length
    this.rects.push(rect)
    this.vus.push(0)
    this.parCases(rect, (cle) => {
      const liste = this.cases.get(cle)
      if (liste) liste.push(index)
      else this.cases.set(cle, [index])
    })
  }

  /** Ce que `rect` recouvre, dans l'ordre de pose. */
  voisins(rect: Rect): Rect[] {
    this.recherche += 1
    const trouves: number[] = []
    this.parCases(rect, (cle) => {
      const liste = this.cases.get(cle)
      if (!liste) return
      for (const index of liste) {
        if (this.vus[index] === this.recherche) continue
        this.vus[index] = this.recherche
        if (overlaps(rect, this.rects[index])) trouves.push(index)
      }
    })
    if (trouves.length > 1) trouves.sort((a, b) => a - b)
    return trouves.map((index) => this.rects[index])
  }

  /** Les cases que touche un rectangle, marge comprise. */
  private parCases(rect: Rect, faire: (cle: number) => void): void {
    const i1 = Math.floor((rect.x - rect.width / 2 - MARGIN) / this.cote)
    const i2 = Math.floor((rect.x + rect.width / 2 + MARGIN) / this.cote)
    const j1 = Math.floor((rect.y - rect.height / 2 - MARGIN) / this.cote)
    const j2 = Math.floor((rect.y + rect.height / 2 + MARGIN) / this.cote)
    // Deux cases de même clé ne font que montrer quelques voisins de trop : le test les écarte.
    for (let j = j1; j <= j2; j += 1) for (let i = i1; i <= i2; i += 1) faire(i * 73856093 + j * 19349663)
  }
}

/**
 * Décalages essayés successivement, en multiples du pas : d'abord de part et d'autre du
 * trait (perpendiculairement), puis en glissant le long du trait, ce qui garde l'étiquette
 * lisible comme appartenant à sa liaison. On s'éloigne par anneaux successifs, pour prendre
 * toujours la place libre la plus proche.
 */
const TRIES: { across: number; along: number }[] = [{ across: 0, along: 0 }]
for (let ring = 1; ring <= 8; ring += 1) {
  TRIES.push(
    { across: ring, along: 0 },
    { across: -ring, along: 0 },
    { across: 0, along: ring },
    { across: 0, along: -ring },
    { across: ring, along: ring },
    { across: -ring, along: -ring },
    { across: ring, along: -ring },
    { across: -ring, along: ring },
  )
}

/** Surface de recouvrement entre deux rectangles : sert à départager les cas sans place. */
function overlapArea(a: Rect, b: Rect): number {
  const dx = (a.width + b.width) / 2 - Math.abs(a.x - b.x)
  const dy = (a.height + b.height) / 2 - Math.abs(a.y - b.y)
  return dx > 0 && dy > 0 ? dx * dy : 0
}

/** Poids d'un obstacle qu'il ne faut vraiment pas recouvrir : texte, équipement, étiquette. */
export const POIDS_TEXTE = 6

/** Écart entre une étiquette et le trait qu'elle longe. */
const ECART_TRAIT = 6
/** Pas du glissement le long d'un tronçon. */
const PAS_GLISSE = 8

/**
 * Pose une étiquette contre l'un des tronçons de son trait, au plus près de son ancre.
 *
 * Le long d'un tronçon horizontal elle se met au-dessus ou au-dessous ; le long d'un vertical,
 * à droite ou à gauche. Le premier endroit où elle ne recouvre rien est le bon. S'il n'y en a
 * aucun — un faisceau serré, un couloir plein —, elle prend celui où elle gêne le moins : un
 * trait voisin passe derrière elle, mais jamais un nom ni une autre étiquette si on peut
 * l'éviter. Rend `null` quand aucun tronçon ne peut la porter.
 */
function poserLeLong(candidate: LabelCandidate, placed: Poses): Placement | null {
  const { width, height, anchor } = candidate
  const essais: { x: number; y: number; cout: number; sur: Point; colle: boolean }[] = []
  let long: { de: Point; a: Point; longueur: number; horizontal: boolean } | null = null
  for (const { de, a } of candidate.troncons ?? []) {
    const horizontal = Math.abs(de.y - a.y) < 0.5
    if (!horizontal && Math.abs(de.x - a.x) >= 0.5) continue
    const debut = horizontal ? Math.min(de.x, a.x) : Math.min(de.y, a.y)
    const longueur = horizontal ? Math.abs(a.x - de.x) : Math.abs(a.y - de.y)
    if (!long || longueur > long.longueur) long = { de, a, longueur, horizontal }
    // La place que l'étiquette prend le long du tronçon : elle ne doit pas en dépasser.
    const encombre = (horizontal ? width : height) + 4
    if (longueur < encombre) continue
    const premier = debut + encombre / 2
    const fin = debut + longueur - encombre / 2
    const positions: number[] = []
    for (let t = premier; t < fin; t += PAS_GLISSE) positions.push(t)
    positions.push(fin)
    // Et juste en face de l'ancre, si elle est sur ce tronçon : c'est là qu'on l'attend.
    const enFace = horizontal ? anchor.x : anchor.y
    if (Math.abs((horizontal ? anchor.y - de.y : anchor.x - de.x)) < 0.5 && enFace > premier && enFace < fin) positions.push(enFace)
    for (const t of positions) {
      const sur = horizontal ? { x: t, y: de.y } : { x: de.x, y: t }
      const distance = Math.hypot(sur.x - anchor.x, sur.y - anchor.y)
      // Au-dessus d'un trait horizontal, à droite d'un vertical : le côté essayé d'abord.
      for (const cote of horizontal ? [-1, 1] : [1, -1]) {
        essais.push({
          x: horizontal ? t : de.x + cote * (width / 2 + ECART_TRAIT),
          y: horizontal ? de.y + cote * (height / 2 + ECART_TRAIT) : t,
          cout: distance + essais.length * 1e-6,
          sur,
          colle: true,
        })
      }
    }
  }
  if (essais.length === 0) {
    /*
      Aucun tronçon n'est assez long pour la porter : deux équipements voisins, un texte plus
      large que l'espace qui les sépare. Elle se pose alors en face du milieu du plus long, d'un
      côté ou de l'autre, en s'écartant d'un rang à la fois — droit devant, jamais en biais.
    */
    if (!long) return null
    const sur = { x: (long.de.x + long.a.x) / 2, y: (long.de.y + long.a.y) / 2 }
    const pas = (long.horizontal ? height : width) + 4
    for (let rang = 0; rang < 4; rang += 1) {
      for (const cote of long.horizontal ? [1, -1] : [1, -1]) {
        const ecart = cote * ((long.horizontal ? height : width) / 2 + ECART_TRAIT + rang * pas)
        essais.push({
          x: long.horizontal ? sur.x : sur.x + ecart,
          y: long.horizontal ? sur.y + ecart : sur.y,
          cout: rang * 40 + essais.length * 1e-6,
          sur,
          colle: rang === 0,
        })
      }
    }
  }
  essais.sort((p, q) => p.cout - q.cout)

  let moindre: { essai: (typeof essais)[number]; gene: number } | null = null
  for (const essai of essais) {
    const rect = { x: essai.x, y: essai.y, width, height }
    let gene = 0
    for (const other of placed.voisins(rect)) {
      const poids = other.poids ?? 1
      gene += (overlapArea(rect, other) + (poids > 1 ? 30 : 2)) * poids
    }
    if (gene === 0) return { x: essai.x, y: essai.y, moved: false, colle: essai.colle, ancre: essai.sur }
    // À gêne presque égale, rester près de l'ancre.
    gene += essai.cout * 0.04
    if (!moindre || gene < moindre.gene) moindre = { essai, gene }
  }
  if (!moindre) return null
  return { x: moindre.essai.x, y: moindre.essai.y, moved: true, colle: moindre.essai.colle, ancre: moindre.essai.sur }
}

/**
 * Coupe un texte en deux lignes à peu près égales, à l'espace le plus proche du milieu. Rend
 * `null` s'il n'y a pas d'espace où couper.
 */
export function couperEnDeux(texte: string): [string, string] | null {
  const milieu = texte.length / 2
  let coupe = -1
  for (let i = texte.indexOf(' '); i !== -1; i = texte.indexOf(' ', i + 1)) {
    if (coupe === -1 || Math.abs(i - milieu) < Math.abs(coupe - milieu)) coupe = i
  }
  if (coupe <= 0 || coupe >= texte.length - 1) return null
  return [texte.slice(0, coupe).trim(), texte.slice(coupe + 1).trim()]
}

export function placeLabels(
  candidates: LabelCandidate[],
  obstacles: Rect[],
  step = 15,
  /**
   * Nombre d'anneaux explorés autour de l'ancre. Au-delà, l'étiquette reste à l'endroit qui
   * recouvre le moins plutôt que de partir chercher au loin une place tout à fait libre.
   */
  portee = 8,
  /** Côté des cases du rangement. Les essais le changent pour vérifier qu'il ne décide de rien. */
  cote = CASE,
): Map<string, Placement> {
  const placed = new Poses(obstacles, cote)
  const result = new Map<string, Placement>()

  // Les étiquettes déplacées à la main occupent leur place avant toutes les autres.
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(b.manual !== undefined) - Number(a.manual !== undefined) ||
      a.priority - b.priority ||
      a.anchor.y - b.anchor.y ||
      a.anchor.x - b.anchor.x ||
      a.id.localeCompare(b.id),
  )

  for (const candidate of ordered) {
    if (candidate.manual) {
      const x = candidate.anchor.x + candidate.manual.dx
      const y = candidate.anchor.y + candidate.manual.dy
      placed.poser({ x, y, width: candidate.width, height: candidate.height })
      result.set(candidate.id, { x, y, moved: false })
      continue
    }

    if (candidate.troncons && candidate.troncons.length > 0) {
      const pose = poserLeLong(candidate, placed)
      if (pose) {
        placed.poser({ x: pose.x, y: pose.y, width: candidate.width, height: candidate.height, poids: POIDS_TEXTE })
        result.set(candidate.id, pose)
        continue
      }
    }

    // Repère local du trait : « le long » suit la liaison, « en travers » lui est perpendiculaire.
    const length = Math.hypot(candidate.dir.dx, candidate.dir.dy) || 1
    const ux = candidate.dir.dx / length
    const uy = candidate.dir.dy / length

    /*
      Le pas de recherche suit la forme de l'étiquette, pas une valeur fixe.

      Deux étiquettes empilées en travers du trait se dégagent quand elles s'écartent d'une
      hauteur ; deux étiquettes posées l'une derrière l'autre le long du trait, quand elles
      s'écartent d'une largeur. Un pas de quinze pixels ne dégageait donc jamais une étiquette
      large de deux cents : elle passait par huit essais tous en recouvrement, et l'on se
      retrouvait à empiler du texte.
    */
    const pasTravers = Math.max(step, candidate.height + 4)
    const pasLong = Math.max(step, candidate.width * 0.55)

    let chosen: Placement | null = null
    // À défaut de place entièrement libre, on retient le moindre mal : la position qui
    // recouvre le moins. Une étiquette un peu à l'étroit vaut mieux qu'une pile illisible.
    let best: { placement: Placement; score: number } | null = null
    for (const attempt of TRIES) {
      if (Math.max(Math.abs(attempt.across), Math.abs(attempt.along)) > portee) break
      const x =
        candidate.anchor.x +
        candidate.base.dx +
        -uy * attempt.across * pasTravers +
        ux * attempt.along * pasLong
      const y =
        candidate.anchor.y +
        candidate.base.dy +
        ux * attempt.across * pasTravers +
        uy * attempt.along * pasLong
      const rect = { x, y, width: candidate.width, height: candidate.height }
      const moved = attempt.across !== 0 || attempt.along !== 0
      const voisins = placed.voisins(rect)
      if (voisins.length === 0) {
        chosen = { x, y, moved }
        break
      }
      // Un peu de préférence pour rester près de l'ancre, à recouvrement égal.
      const score =
        voisins.reduce((total, other) => total + overlapArea(rect, other) * (other.poids ?? 1), 0) +
        (Math.abs(attempt.across) + Math.abs(attempt.along)) * 4
      if (!best || score < best.score) best = { placement: { x, y, moved }, score }
    }

    const spot = chosen ?? best?.placement ?? {
      x: candidate.anchor.x + candidate.base.dx,
      y: candidate.anchor.y + candidate.base.dy,
      moved: false,
    }
    placed.poser({ x: spot.x, y: spot.y, width: candidate.width, height: candidate.height })
    result.set(candidate.id, spot)
  }

  return result
}

/** Taille d'une étiquette, pour le placement comme pour le rendu. */
export function labelSize(lines: string[], size: number): { width: number; height: number } {
  const longest = lines.reduce((max, line) => Math.max(max, line.length), 0)
  const lineHeight = size + 2.5
  return { width: longest * size * 0.62 + 12, height: lines.length * lineHeight + 6 }
}

/**
 * Largeur maximale d'une étiquette, en pixels du plan.
 *
 * Un peu moins de deux boîtes d'équipement (148 px chacune) : au-delà, l'étiquette cesse
 * d'accompagner le trait et se met à traverser le schéma.
 */
export const LARGEUR_ETIQUETTE_MAX = 210

/** Coupe au caractère : dernier recours, quand un seul mot dépasse déjà la largeur. */
function couperBrut(texte: string, parLigne: number): string[] {
  const sortie: string[] = []
  let reste = texte
  while (reste.length > parLigne) {
    sortie.push(reste.slice(0, parLigne))
    reste = reste.slice(parLigne)
  }
  if (reste) sortie.push(reste)
  return sortie
}

/** Regroupe des morceaux en lignes, en recoupant ceux qui dépassent encore. */
function regrouper(morceaux: string[], parLigne: number, separateur: string): string[] {
  const sortie: string[] = []
  let courante = ''
  for (const morceau of morceaux) {
    const candidat = courante ? courante + separateur + morceau : morceau
    if (candidat.length <= parLigne) {
      courante = candidat
      continue
    }
    if (courante) {
      sortie.push(courante)
      courante = ''
    }
    const sous = couperMorceau(morceau, parLigne)
    sortie.push(...sous.slice(0, -1))
    courante = sous[sous.length - 1] ?? ''
  }
  if (courante) sortie.push(courante)
  return sortie
}

/** Un morceau encore trop long : on tente la virgule des listes, puis le caractère. */
function couperMorceau(texte: string, parLigne: number): string[] {
  if (texte.length <= parLigne) return [texte]
  const bouts = texte.split(/(?<=,)/)
  return bouts.length > 1 ? regrouper(bouts, parLigne, '') : couperBrut(texte, parLigne)
}

/**
 * Coupe les lignes trop longues d'une étiquette.
 *
 * On essaie les séparations naturelles avant de couper au caractère : d'abord le point médian
 * qui sépare les informations (« Te1/0/1 · T 10,20 · Po1 »), puis la virgule des listes de
 * VLAN. Couper là où le lecteur s'arrête déjà donne des lignes qui se relisent ; couper au
 * milieu d'un numéro de VLAN donne une étiquette fausse à la lecture rapide.
 */
export function couperLignes(
  lines: string[],
  size: number,
  largeurMax = LARGEUR_ETIQUETTE_MAX,
): string[] {
  const parLigne = Math.max(10, Math.floor((largeurMax - 10) / (size * 0.62)))
  return lines.flatMap((ligne) =>
    ligne.length <= parLigne ? [ligne] : regrouper(ligne.split(' · '), parLigne, ' · '),
  )
}
