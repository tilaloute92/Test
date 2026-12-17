import { demiAccroche } from './accroches'
import { tracerPlanAvec, type OptionsPlan as OptionsCoeur, type PlanTrace } from './planCoeur'
import type { NetLink, NetNode } from '../types'

/**
 * Tracé d'un plan entier dans un style rangé — l'appel dont se servent le plan de travail et
 * les essais.
 *
 * Le calcul lui-même est dans `planCoeur.ts`, qui ne connaît ni le catalogue ni les images
 * du poste : il reçoit la demi-largeur des figures au lieu d'aller la lire. C'est ce qui
 * lui permet de tourner hors du fil principal (`planOuvrier.ts`). Ici, on la lui fournit
 * depuis le catalogue, comme toujours.
 */
export type OptionsPlan = Omit<OptionsCoeur, 'demi'> & Partial<Pick<OptionsCoeur, 'demi'>>
export type { DemiFigure, MemoirePlan, PlanTrace, Routeur } from './planCoeur'

export function tracerPlan(nodes: NetNode[], links: NetLink[], options: OptionsPlan): PlanTrace {
  return tracerPlanAvec(nodes, links, { ...options, demi: options.demi ?? demiAccroche })
}
