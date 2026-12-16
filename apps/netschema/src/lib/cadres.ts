import { familleDe } from './familles'
import { groupBoxes, type GroupBox } from './layout'
import { NODE_W, type LayoutDirection, type NetNode } from '../types'

/**
 * Cadres du plan — sites, zones, grappes, familles — vus par le tracé des liaisons.
 *
 * Un trait qui longe le bord pointillé d'un cadre se confond avec lui, et un trait qui suit
 * un titre le barre : pour le lecteur, ce sont des lignes superposées, au même titre que deux
 * liaisons l'une sur l'autre. Le tracé rangé reçoit donc la liste des cadres affichés, avec
 * la place de leur titre, et s'en tient à l'écart.
 *
 * Les marges sont définies ici, une seule fois : le plan qui dessine les cadres et le
 * placement automatique qui leur fait de la place lisent les mêmes.
 */

export type GenreCadre = 'site' | 'zone' | 'grappe' | 'famille'

interface Gabarit {
  /** Marge autour des équipements. */
  marge: number
  /** Place gardée au-dessus, pour le titre. */
  tete: number
  /**
   * Titre écrit dans le cadre : retrait, ligne de base, corps du texte. `bord` est le retrait
   * du titre quand il est posé sur le bord du cadre — après l'arrondi du coin.
   */
  titre: { dx: number; dy: number; corps: number; bord: number }
}

export const GABARITS: Record<GenreCadre, Gabarit> = {
  site: { marge: 50, tete: 28, titre: { dx: 18, dy: 22, corps: 12.5, bord: 30 } },
  zone: { marge: 26, tete: 14, titre: { dx: 14, dy: 17, corps: 11, bord: 24 } },
  grappe: { marge: 11, tete: 13, titre: { dx: 12, dy: 16, corps: 9.5, bord: 18 } },
  famille: { marge: 34, tete: 26, titre: { dx: 16, dy: 20, corps: 12, bord: 28 } },
}

/** Ligne de base d'un titre dont on connaît la place : ses capitales y sont centrées. */
export const ligneDeBase = (place: Rectangle, corps: number) => place.y + corps * 0.86

/** Rectangle du plan, en pixels. */
export interface Rectangle {
  x: number
  y: number
  width: number
  height: number
}

/** Cadre que les liaisons ne doivent ni longer ni barrer. */
export interface CadreAEviter extends Rectangle {
  /** Ce qui désigne le cadre sur le plan : genre et clé de la boîte. */
  cle?: string
  /** Place qu'occupe le titre, s'il y en a un. */
  titre?: Rectangle
  /**
   * Le titre peut aussi se poser sur le bord du bas, quand celui du haut est encombré. Faux
   * quand le cadre se prolonge par celui de la rangée suivante : le titre se retrouverait au
   * milieu de la forme.
   */
  pied?: boolean
}

export interface CadresVisibles {
  sites: boolean
  zones: boolean
  grappes: boolean
  familles: boolean
}

/** Ce qui est écrit en tête d'un cadre. */
export function texteDuTitre(genre: GenreCadre, libelle: string, complement = ''): string {
  if (genre === 'site') return `SITE — ${libelle.toUpperCase()}`
  if (genre === 'grappe') return `GRAPPE ${libelle}${complement}`
  return libelle.toUpperCase()
}

/**
 * Largeur d'un titre, estimée sans le mesurer : des capitales grasses font un peu plus des
 * deux tiers de leur corps. L'estimation est large exprès — mieux vaut garder libre un peu
 * trop de place que laisser un trait mordre sur la dernière lettre.
 */
export function largeurDuTitre(texte: string, corps: number): number {
  let total = 0
  for (const lettre of texte) {
    if (lettre === ' ') total += 0.32
    else if ('.·:-—\'’,|iIl1'.includes(lettre)) total += 0.38
    else if ('MWŒÆ@'.includes(lettre)) total += 0.92
    else if (lettre >= '0' && lettre <= '9') total += 0.62
    else if (lettre === lettre.toLowerCase()) total += 0.58
    else total += 0.72
  }
  return Math.ceil(total * corps * 1.04)
}

/**
 * Les cadres d'un genre, avec la place de leur titre.
 *
 * Avec les tracés rangés, le titre est posé **sur** le bord du cadre, à la manière d'une
 * légende : il n'occupe plus de place à l'intérieur, là où arrivent les liaisons, et le tracé
 * peut le faire glisser le long du bord jusqu'à un endroit libre.
 */
export function cadresAEviter(
  genre: GenreCadre,
  boites: GroupBox[],
  complement: (libelle: string) => string = () => '',
): CadreAEviter[] {
  const { corps, bord } = GABARITS[genre].titre
  // Une clé de boîte est « groupe#rangée » : deux boîtes d'un même groupe peuvent être soudées.
  const groupe = (boite: GroupBox) => boite.key.slice(0, boite.key.lastIndexOf('#'))
  const prolongee = (boite: GroupBox) =>
    boites.some(
      (autre) =>
        autre !== boite &&
        groupe(autre) === groupe(boite) &&
        (Math.abs(autre.y - (boite.y + boite.height)) < 1 || Math.abs(autre.x - (boite.x + boite.width)) < 1),
    )
  return boites.map((boite) => {
    const cadre: CadreAEviter = { cle: `${genre}:${boite.key}`, x: boite.x, y: boite.y, width: boite.width, height: boite.height }
    if (!boite.label) return cadre
    cadre.titre = {
      x: boite.x + bord,
      y: boite.y - corps / 2,
      width: largeurDuTitre(texteDuTitre(genre, boite.label, complement(boite.label)), corps),
      height: corps,
    }
    cadre.pied = !prolongee(boite)
    return cadre
  })
}

/** Les boîtes des groupes d'un genre, avec les marges du gabarit. */
export function boitesDe(genre: GenreCadre, nodes: NetNode[], direction: LayoutDirection): GroupBox[] {
  const { marge, tete } = GABARITS[genre]
  if (genre === 'site') return groupBoxes(nodes, (n) => n.site, marge, tete, direction)
  if (genre === 'zone') return groupBoxes(nodes, (n) => n.zone, marge, tete, direction)
  if (genre === 'grappe') return groupBoxes(nodes, (n) => n.cluster, marge, tete, direction)
  /*
    Écart maximal entre deux membres d'un même tronçon : au-delà d'une boîte et demie, c'est
    qu'une autre famille s'est intercalée et qu'il faut ouvrir un second cadre.
  */
  return groupBoxes(nodes, (n) => familleDe(n), marge, tete, direction, NODE_W * 0.9)
}

/**
 * Tous les cadres affichés pour ces équipements. Sert au placement automatique, qui n'a pas
 * le plan sous les yeux : il retrouve les cadres que le plan dessinera.
 */
export function cadresDuPlan(nodes: NetNode[], visibles: CadresVisibles, direction: LayoutDirection): CadreAEviter[] {
  const genres: GenreCadre[] = []
  if (visibles.sites) genres.push('site')
  if (visibles.zones) genres.push('zone')
  if (visibles.grappes) genres.push('grappe')
  if (visibles.familles) genres.push('famille')
  return genres.flatMap((genre) => cadresAEviter(genre, boitesDe(genre, nodes, direction)))
}
