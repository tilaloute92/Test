import { NODE_H, NODE_W } from '../types'

/**
 * Apparence des équipements sur le plan.
 *
 * « Cartes » : la fiche rectangulaire d'origine, qui porte nom, adresse et modèle dans son
 * cadre. « Symboles » : une silhouette en volume, à la manière des gabarits des outils de
 * dessin de réseau, le nom posé dessous.
 *
 * Le placement ne change pas d'une apparence à l'autre : un équipement réserve toujours la
 * même place (`NODE_W` × `NODE_H`), si bien qu'on passe de l'une à l'autre sans rien déplacer
 * et qu'un schéma enregistré se rouvre indifféremment dans les deux. Seul change ce que les
 * liaisons viennent toucher : le cadre de la carte, ou la silhouette seule.
 */
export type Apparence = 'cartes' | 'symboles'

/**
 * Cadre qu'occupe une silhouette sur le plan, centré sur l'équipement. Les silhouettes sont
 * dessinées dans un cadre de 64 × 48 (voir `Symbole.tsx`) et agrandies d'un quart : c'est la
 * taille où le pictogramme frappé sur une façade reste lisible à l'échelle d'un plan entier.
 */
export const SYMBOLE_ECHELLE = 1.25
export const SYMBOLE_W = 64 * SYMBOLE_ECHELLE
export const SYMBOLE_H = 48 * SYMBOLE_ECHELLE

let courante: Apparence = 'cartes'

export function lireApparence(valeur: string | null | undefined): Apparence | null {
  return valeur === 'cartes' || valeur === 'symboles' ? valeur : null
}

/**
 * Règle l'apparence pour tous les calculs de tracé. C'est un réglage d'affichage unique pour
 * l'application : le magasin d'état l'appelle à l'ouverture et à chaque changement, jamais un
 * composant en cours de rendu.
 */
export function reglerApparence(apparence: Apparence): void {
  courante = apparence
}

export function apparenceCourante(): Apparence {
  return courante
}

/** Ce que touchent les liaisons : la carte entière, ou la silhouette seule. */
export function boiteAccroche(): { w: number; h: number } {
  return courante === 'symboles' ? { w: SYMBOLE_W, h: SYMBOLE_H } : { w: NODE_W, h: NODE_H }
}

/**
 * Place à réserver sous un équipement, au-delà de son emplacement. Une carte tient dans son
 * cadre ; un symbole porte son nom dessous, et les cadres de groupe (site, zone, grappe)
 * doivent descendre d'autant pour ne pas le barrer.
 */
export function debordBas(): number {
  return courante === 'symboles' ? 28 : 0
}

/**
 * Retrait gardé aux extrémités d'un côté quand plusieurs liaisons s'y répartissent. Une
 * carte a des coins arrondis à éviter ; une silhouette est trop étroite pour s'en priver.
 */
export function retraitRepartition(): number {
  return courante === 'symboles' ? 14 : 16
}
