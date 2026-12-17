import type { Point } from './routing'

/**
 * Dernier rempart contre les liaisons superposées.
 *
 * Les tracés d'ensemble sont construits pour que deux liaisons ne partagent jamais un bout de
 * trait. Restent les cas qu'aucune construction ne couvre : un tracé dessiné à la main, qui
 * passe où on l'a mis sans rien demander à personne ; deux équipements posés si près l'un de
 * l'autre qu'il n'y a plus la place de ranger quoi que ce soit entre eux.
 *
 * Ce module relit le plan une fois tracé, cherche les tronçons qui se recouvrent, et pousse
 * l'un des deux de quelques points, perpendiculairement — le temps de trouver un endroit où il
 * ne gêne plus personne. Un tronçon du milieu glisse comme une piste ; un tronçon du bout
 * emmène son accroche le long du bord de l'équipement, sans en sortir. Ce que l'utilisateur a
 * dessiné lui-même ne bouge pas : ce sont les autres qui s'écartent.
 *
 * Chaque retouche est vérifiée contre tout le plan avant d'être gardée : elle ne peut pas
 * créer une superposition ailleurs. Le nombre de tronçons confondus ne fait donc que baisser.
 */

/** Latitude d'un bout de liaison : il glisse le long d'un bord, entre deux limites. */
export interface Latitude {
  /** Coordonnée qui varie quand le bout glisse : `x` sur un bord horizontal, `y` sur un flanc. */
  axe: 'x' | 'y'
  min: number
  max: number
}

export interface TraitASeparer {
  id: string
  /** Angles du tracé. Remplacés par un nouveau tableau quand le trait est retouché. */
  points: Point[]
  /** Tronc commun : deux traits d'un même tronc se recouvrent exprès, et bougent ensemble. */
  tronc?: string
  /** Tracé imposé — dessiné à la main : on ne le déplace pas. */
  fixe?: boolean
  /** Équipements des deux bouts : leurs boîtes ne comptent pas comme des obstacles pour lui. */
  from?: string
  to?: string
  /** Latitude de chaque bout. Sans elle, le bout ne bouge pas. */
  boutA?: Latitude
  boutB?: Latitude
}

export interface BoiteAEviter {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface OptionsSeparation {
  /** Place occupée par les équipements : un tronçon retouché n'y entre pas. */
  boites?: BoiteAEviter[]
}

/** En deçà, deux traits parallèles se confondent : c'est le défaut à corriger. */
const CONFONDUS = 2.5
/** … s'ils courent ensemble sur au moins cette longueur. */
const LONGUEUR = 6
/** Écart exigé d'un tronçon retouché avec tous les autres : il ne revient pas frôler. */
const ECART = 4
/** Longueur commune tolérée à moins de cet écart : celle d'un simple croisement. */
const COMMUN = 2
/** Décalages essayés, du plus discret au plus franc. */
const DECALAGES = [5, -5, 6, -6, 8, -8, 10, -10, 12, -12, 15, -15, 18, -18, 22, -22, 26, -26, 32, -32, 40, -40]

type Sens = 'h' | 'v' | 'd'

interface Troncon {
  trait: number
  index: number
  sens: Sens
  /** Ordonnée d'un tronçon horizontal, abscisse d'un vertical. */
  niveau: number
  de: number
  a: number
}

const sensDe = (p: Point, q: Point): Sens =>
  Math.abs(p.y - q.y) < 0.01 ? 'h' : Math.abs(p.x - q.x) < 0.01 ? 'v' : 'd'

function tronconDe(trait: number, index: number, p: Point, q: Point): Troncon {
  const sens = sensDe(p, q)
  if (sens === 'h') return { trait, index, sens, niveau: p.y, de: Math.min(p.x, q.x), a: Math.max(p.x, q.x) }
  if (sens === 'v') return { trait, index, sens, niveau: p.x, de: Math.min(p.y, q.y), a: Math.max(p.y, q.y) }
  return { trait, index, sens, niveau: 0, de: 0, a: 0 }
}

/** Longueur sur laquelle deux segments quelconques courent l'un sur l'autre, à moins de `ecart`. */
export function longueurCommune(a1: Point, a2: Point, b1: Point, b2: Point, ecart = CONFONDUS): number {
  const ax = a2.x - a1.x
  const ay = a2.y - a1.y
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(b2.x - b1.x, b2.y - b1.y)
  if (la < 0.5 || lb < 0.5) return 0
  // Parallèles seulement : un croisement n'est pas une superposition.
  if (Math.abs(ax * (b2.y - b1.y) - ay * (b2.x - b1.x)) / (la * lb) > 0.02) return 0
  const ux = ax / la
  const uy = ay / la
  const le = (p: Point) => (p.x - a1.x) * ux + (p.y - a1.y) * uy
  const distance = (p: Point) => Math.abs((p.x - a1.x) * -uy + (p.y - a1.y) * ux)
  if (distance(b1) >= ecart || distance(b2) >= ecart) return 0
  return Math.max(0, Math.min(la, Math.max(le(b1), le(b2))) - Math.max(0, Math.min(le(b1), le(b2))))
}

/** Un segment entre-t-il dans un rectangle ? (Liang-Barsky.) */
function entreDans(p: Point, q: Point, boite: BoiteAEviter): boolean {
  let t0 = 0
  let t1 = 1
  const dx = q.x - p.x
  const dy = q.y - p.y
  const bords: [number, number][] = [
    [-dx, p.x - boite.x1],
    [dx, boite.x2 - p.x],
    [-dy, p.y - boite.y1],
    [dy, boite.y2 - p.y],
  ]
  for (const [pente, reste] of bords) {
    if (Math.abs(pente) < 1e-9) {
      if (reste < 0) return false
      continue
    }
    const r = reste / pente
    if (pente < 0) t0 = Math.max(t0, r)
    else t1 = Math.min(t1, r)
  }
  return t0 < t1 - 1e-6
}

/**
 * Couples de liaisons dont les tracés se confondent, hors troncs communs. C'est la mesure que
 * le plan affiche, et celle que les essais vérifient.
 */
export function traitsConfondus(traits: { id: string; points: Point[]; tronc?: string }[]): [string, string][] {
  const couples: [string, string][] = []
  /*
    Cette relecture est refaite à chaque pas d'un glisser, sur tous les couples du plan. Deux
    traits ne peuvent se confondre que s'ils passent au même endroit : on compare donc d'abord
    leurs emprises — quatre nombres par trait, calculés une fois — et la mesure fine ne se fait
    que sur les rares tronçons qui se côtoient vraiment. Le résultat est le même, couple pour
    couple.
  */
  const emprises = new Float64Array(traits.length * 4)
  traits.forEach(({ points }, index) => {
    let x1 = Infinity
    let y1 = Infinity
    let x2 = -Infinity
    let y2 = -Infinity
    for (const point of points) {
      if (point.x < x1) x1 = point.x
      if (point.x > x2) x2 = point.x
      if (point.y < y1) y1 = point.y
      if (point.y > y2) y2 = point.y
    }
    emprises.set([x1 - CONFONDUS, y1 - CONFONDUS, x2 + CONFONDUS, y2 + CONFONDUS], index * 4)
  })
  for (let i = 0; i < traits.length; i += 1) {
    const a = traits[i]
    const ax1 = emprises[i * 4]
    const ay1 = emprises[i * 4 + 1]
    const ax2 = emprises[i * 4 + 2]
    const ay2 = emprises[i * 4 + 3]
    for (let j = i + 1; j < traits.length; j += 1) {
      const bx1 = emprises[j * 4]
      const by1 = emprises[j * 4 + 1]
      const bx2 = emprises[j * 4 + 2]
      const by2 = emprises[j * 4 + 3]
      if (ax2 < bx1 || bx2 < ax1 || ay2 < by1 || by2 < ay1) continue
      const b = traits[j]
      if (a.tronc !== undefined && a.tronc === b.tronc) continue
      let trouve = false
      for (let s = 0; s < a.points.length - 1 && !trouve; s += 1) {
        const p = a.points[s]
        const q = a.points[s + 1]
        // Ce tronçon de `a`, à peine élargi : hors de l'emprise de `b`, il ne longe aucun des siens.
        const sx1 = Math.min(p.x, q.x) - CONFONDUS
        const sx2 = Math.max(p.x, q.x) + CONFONDUS
        const sy1 = Math.min(p.y, q.y) - CONFONDUS
        const sy2 = Math.max(p.y, q.y) + CONFONDUS
        if (sx2 < bx1 || bx2 < sx1 || sy2 < by1 || by2 < sy1) continue
        for (let k = 0; k < b.points.length - 1 && !trouve; k += 1) {
          const r = b.points[k]
          const t = b.points[k + 1]
          if (Math.max(r.x, t.x) < sx1 || Math.min(r.x, t.x) > sx2 || Math.max(r.y, t.y) < sy1 || Math.min(r.y, t.y) > sy2) continue
          trouve = longueurCommune(p, q, r, t) > LONGUEUR
        }
      }
      if (trouve) couples.push([a.id, b.id])
    }
  }
  return couples
}

/**
 * Écarte les tronçons qui se recouvrent. Les `points` des traits retouchés sont remplacés ;
 * la fonction rend les couples qu'elle n'a pas su séparer — deux tracés imposés, le plus
 * souvent, que seul leur auteur peut déplacer.
 */
export function separer(traits: TraitASeparer[], options: OptionsSeparation = {}): { restantes: [string, string][]; retouches: number } {
  const boites = options.boites ?? []
  const memeTronc = (a: number, b: number) => traits[a].tronc !== undefined && traits[a].tronc === traits[b].tronc

  const tronconsDe = (trait: number): Troncon[] => {
    const points = traits[trait].points
    const liste: Troncon[] = []
    for (let i = 0; i < points.length - 1; i += 1) liste.push(tronconDe(trait, i, points[i], points[i + 1]))
    return liste
  }

  /** Tous les couples de tronçons confondus, entre traits de troncs différents. */
  const chercher = (): [Troncon, Troncon][] => {
    const trouves: [Troncon, Troncon][] = []
    const tous = traits.flatMap((_, index) => tronconsDe(index))
    for (const sens of ['h', 'v'] as const) {
      const liste = tous.filter((t) => t.sens === sens).sort((x, y) => x.niveau - y.niveau)
      for (let i = 0; i < liste.length; i += 1) {
        for (let j = i + 1; j < liste.length && liste[j].niveau - liste[i].niveau < CONFONDUS; j += 1) {
          const x = liste[i]
          const y = liste[j]
          if (x.trait === y.trait || memeTronc(x.trait, y.trait)) continue
          if (Math.min(x.a, y.a) - Math.max(x.de, y.de) > LONGUEUR) trouves.push([x, y])
        }
      }
    }
    // Les obliques sont rares : droites tirées à la main, voisins qui ne sont pas à la même hauteur.
    const obliques = tous.filter((t) => t.sens === 'd')
    for (let i = 0; i < obliques.length; i += 1) {
      for (let j = i + 1; j < obliques.length; j += 1) {
        const x = obliques[i]
        const y = obliques[j]
        if (x.trait === y.trait || memeTronc(x.trait, y.trait)) continue
        const p = traits[x.trait].points
        const q = traits[y.trait].points
        if (longueurCommune(p[x.index], p[x.index + 1], q[y.index], q[y.index + 1]) > LONGUEUR) trouves.push([x, y])
      }
    }
    return trouves
  }

  /** Tronçons d'un même tronc qui sont, sur le plan, le même trait que celui-ci : ils bougent ensemble. */
  const solidaires = (origine: Troncon): Troncon[] => {
    const tronc = traits[origine.trait].tronc
    if (tronc === undefined) return [origine]
    const candidats = traits
      .flatMap((trait, index) => (trait.tronc === tronc ? tronconsDe(index) : []))
      .filter((t) => t.sens === origine.sens && Math.abs(t.niveau - origine.niveau) < 0.5)
    const groupe: Troncon[] = []
    const file = [origine]
    const pris = new Set<string>([`${origine.trait}:${origine.index}`])
    while (file.length > 0) {
      const courant = file.pop()!
      groupe.push(courant)
      for (const autre of candidats) {
        const cle = `${autre.trait}:${autre.index}`
        if (pris.has(cle)) continue
        if (autre.de <= courant.a + 0.5 && courant.de <= autre.a + 0.5) {
          pris.add(cle)
          file.push(autre)
        }
      }
    }
    return groupe
  }

  /** Nouveau tracé d'un trait dont le tronçon `index` est poussé de `ecart`, ou rien si c'est impossible. */
  const pousser = (points: Point[], trait: TraitASeparer, index: number, sens: Sens, ecart: number): Point[] | null => {
    const axe = sens === 'h' ? 'y' : 'x'
    const dernier = points.length - 2
    const neufs = points.map((p) => ({ ...p }))
    neufs[index][axe] += ecart
    neufs[index + 1][axe] += ecart
    // Un bout glisse le long du bord de son équipement, dans sa latitude.
    for (const [bout, latitude] of [[index === 0 ? 0 : -1, trait.boutA], [index === dernier ? points.length - 1 : -1, trait.boutB]] as const) {
      if (bout < 0) continue
      if (!latitude || latitude.axe !== axe) return null
      const valeur = neufs[bout][axe]
      if (valeur < latitude.min - 0.01 || valeur > latitude.max + 0.01) return null
    }
    // Les tronçons voisins s'allongent ou raccourcissent ; ils ne se retournent pas.
    for (const voisin of [index - 1, index + 1]) {
      if (voisin < 0 || voisin > dernier) continue
      const avant = sensDe(points[voisin], points[voisin + 1])
      if (avant === sens || avant === 'd') return null
      const longueur = (liste: Point[]) => (axe === 'y' ? liste[voisin + 1].y - liste[voisin].y : liste[voisin + 1].x - liste[voisin].x)
      const ancienne = longueur(points)
      const nouvelle = longueur(neufs)
      if (ancienne * nouvelle <= 0 || Math.abs(nouvelle) < 3) return null
    }
    return neufs
  }

  /** Les tronçons `indices` de ce tracé gênent-ils un autre trait, ou entrent-ils dans un équipement ? */
  const genent = (numero: number, points: Point[], indices: number[]): boolean => {
    const trait = traits[numero]
    for (const index of indices) {
      if (index < 0 || index > points.length - 2) continue
      const p = points[index]
      const q = points[index + 1]
      for (const boite of boites) {
        if (boite.id === trait.from || boite.id === trait.to) continue
        if (entreDans(p, q, boite)) return true
      }
      for (let autre = 0; autre < traits.length; autre += 1) {
        if (autre === numero || memeTronc(autre, numero)) continue
        const liste = traits[autre].points
        for (let k = 0; k < liste.length - 1; k += 1) {
          if (longueurCommune(p, q, liste[k], liste[k + 1], ECART) > COMMUN) return true
        }
      }
    }
    return false
  }

  /** Essaie de pousser ce tronçon (et ceux de son tronc) ; vrai si une place a été trouvée. */
  const ecarter = (origine: Troncon): boolean => {
    if (origine.sens === 'd') return false
    const groupe = solidaires(origine)
    if (groupe.some((t) => traits[t.trait].fixe)) return false
    for (const ecart of DECALAGES) {
      const neufs = new Map<number, Point[]>()
      let possible = true
      for (const t of groupe) {
        const base = neufs.get(t.trait) ?? traits[t.trait].points
        const pousse = pousser(base, traits[t.trait], t.index, t.sens, ecart)
        if (!pousse) {
          possible = false
          break
        }
        neufs.set(t.trait, pousse)
      }
      if (!possible) continue
      // Les traits d'un même tronc ne se gênent pas entre eux : chacun est jugé contre les autres.
      const gene = groupe.some((t) => genent(t.trait, neufs.get(t.trait)!, [t.index - 1, t.index, t.index + 1]))
      if (gene) continue
      for (const [numero, points] of neufs) traits[numero].points = points
      return true
    }
    return false
  }

  let retouches = 0
  for (let tour = 0; tour < 60; tour += 1) {
    const confondus = chercher()
    if (confondus.length === 0) break
    let progres = false
    for (const [x, y] of confondus) {
      // Le plan a pu changer depuis la recherche : on ne retouche que ce qui se recouvre encore.
      const p = traits[x.trait].points
      const q = traits[y.trait].points
      if (x.index > p.length - 2 || y.index > q.length - 2) continue
      if (longueurCommune(p[x.index], p[x.index + 1], q[y.index], q[y.index + 1]) <= LONGUEUR) continue
      const actuelX = tronconDe(x.trait, x.index, p[x.index], p[x.index + 1])
      const actuelY = tronconDe(y.trait, y.index, q[y.index], q[y.index + 1])
      // D'abord un tronçon du milieu, qui glisse sans toucher aux accroches ; puis le plus court.
      const bout = (t: Troncon) => Number(t.index === 0 || t.index === traits[t.trait].points.length - 2)
      const ordre = [actuelX, actuelY].sort((s, t) => bout(s) - bout(t) || s.a - s.de - (t.a - t.de))
      if (ecarter(ordre[0]) || ecarter(ordre[1])) {
        retouches += 1
        progres = true
      }
    }
    if (!progres) break
  }

  const restantes = new Map<string, [string, string]>()
  for (const [x, y] of chercher()) {
    const a = traits[x.trait].id
    const b = traits[y.trait].id
    restantes.set(a < b ? `${a}|${b}` : `${b}|${a}`, [a, b])
  }
  return { restantes: [...restantes.values()], retouches }
}
