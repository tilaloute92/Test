/**
 * Fonds du plan : ce qui se dessine derrière le schéma. C'est un réglage du poste, pas du
 * document — les exports gardent leur fond blanc, quel que soit le fond choisi à l'écran.
 */
export type FondPlan = 'points' | 'quadrille' | 'croix' | 'papier' | 'brume' | 'classique'

export type MotifFond = 'points' | 'lignes' | 'quadrille' | 'croix'

export interface RecetteFond {
  id: FondPlan
  label: string
  resume: string
  /** Couleur (ou dégradé CSS) de la surface, sous le motif. */
  surface: string
  motif: MotifFond
  /** Teinte du motif ; `fort` sert aux lignes maîtresses du quadrillé. */
  trait: string
  fort?: string
}

export const FONDS: RecetteFond[] = [
  { id: 'points', label: 'Points', resume: 'Une trame de points discrets sur fond clair : le schéma passe devant.', surface: '#f8fafc', motif: 'points', trait: '#c5cfdc' },
  { id: 'quadrille', label: 'Quadrillé', resume: 'Fond blanc, carreaux très pâles et une ligne maîtresse tous les cinq carreaux.', surface: '#ffffff', motif: 'quadrille', trait: '#f1f5f9', fort: '#e2e8f0' },
  { id: 'croix', label: 'Repères en croix', resume: 'De petites croix aux intersections, comme sur une planche à dessin.', surface: '#fafafa', motif: 'croix', trait: '#cbd5e1' },
  { id: 'papier', label: 'Papier', resume: 'Un ton ivoire, doux pour les longues séances, avec des points sable.', surface: '#fbf8f1', motif: 'points', trait: '#ddd3bd' },
  { id: 'brume', label: 'Brume', resume: 'Un dégradé bleuté très léger et des points assortis.', surface: 'linear-gradient(160deg, #f5f8fd 0%, #eaf0f9 100%)', motif: 'points', trait: '#b9c8de' },
  { id: 'classique', label: 'Classique', resume: 'Le quadrillage gris d’origine.', surface: '#f8fafc', motif: 'lignes', trait: '#e2e8f0' },
]

export const FOND_PAR_DEFAUT: FondPlan = 'points'

export function recetteFond(id: FondPlan): RecetteFond {
  return FONDS.find((fond) => fond.id === id) ?? FONDS[0]
}

export function lireFond(valeur: unknown): FondPlan | null {
  return typeof valeur === 'string' && FONDS.some((fond) => fond.id === valeur) ? (valeur as FondPlan) : null
}

/**
 * Pas du motif à l'écran. En dézoomant, la grille se resserre jusqu'à noircir le fond : on
 * double alors le pas autant de fois qu'il faut pour que le motif reste une trame, pas une
 * tache. Doubler garde les repères alignés sur la grille d'aimantation.
 */
export function pasDuMotif(pasGrille: number, minimum = 16): number {
  if (!(pasGrille > 0)) return minimum
  let pas = pasGrille
  while (pas < minimum) pas *= 2
  return pas
}
