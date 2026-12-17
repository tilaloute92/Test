import type { CadreAEviter } from './cadres'
import { apparenceCourante, reglerApparence, type Apparence } from './empreinte'
import { regrouperBrins, type Faisceaux } from './faisceaux'
import { tracerPlanAvec, type DemiFigure, type PlanTrace } from './planCoeur'
import type { StyleRendu } from './rendu'
import type { LayoutDirection, NetLink, NetNode } from '../types'

/**
 * Un plan à tracer, tel qu'on peut l'envoyer à un autre fil d'exécution.
 *
 * Le plan de travail décrit son tracé par des fonctions — l'aspect d'un trait, la largeur
 * d'une figure — et par des objets qui en savent bien plus que le tracé n'en lit. Un autre
 * fil ne reçoit ni fonctions ni catalogue : on lui envoie donc des tables, calculées ici une
 * fois, et le strict nécessaire de chaque équipement.
 *
 * `traiterDemande` est le calcul que fait l'ouvrier (`planOuvrier.ts`). Il est écrit à part
 * pour que les essais puissent vérifier, sans navigateur, qu'une demande rend exactement le
 * plan que le fil principal aurait tracé.
 */

/** Ce dont dépend le tracé d'un plan, côté plan de travail. */
export interface EntreesPlan {
  nodes: NetNode[]
  links: NetLink[]
  style: StyleRendu
  direction: LayoutDirection
  cadres?: CadreAEviter[]
  /** Faisceaux affichés, ou `null` quand chaque brin garde son trait. */
  faisceaux: Faisceaux | null
  aspect: (link: NetLink, double: boolean) => string
}

export interface DemandePlan {
  numero: number
  apparence: Apparence
  noeuds: { id: string; kind: string; x: number; y: number }[]
  liens: NetLink[]
  style: StyleRendu
  direction: LayoutDirection
  cadres?: CadreAEviter[]
  enFaisceaux: boolean
  /** Aspect de chaque trait : seul, puis en double. */
  aspects: Record<string, [string, string]>
  /** Demi-largeur de la figure de chaque type : de haut en bas, puis de gauche à droite. */
  demis: Record<string, [number | null, number | null]>
}

export interface ReponsePlan {
  numero: number
  plan?: PlanTrace
  /** Temps qu'a pris le tracé, en millisecondes. */
  duree: number
  erreur?: string
}

export function preparerDemande(numero: number, entrees: EntreesPlan, demi: DemiFigure): DemandePlan {
  const aspects: DemandePlan['aspects'] = {}
  for (const link of entrees.faisceaux?.fils ?? entrees.links) {
    aspects[link.id] = [entrees.aspect(link, false), entrees.aspect(link, true)]
  }
  const demis: DemandePlan['demis'] = {}
  for (const node of entrees.nodes) {
    if (demis[node.kind] === undefined) demis[node.kind] = [demi(node.kind, 'TB') ?? null, demi(node.kind, 'LR') ?? null]
  }
  return {
    numero,
    apparence: apparenceCourante(),
    noeuds: entrees.nodes.map((node) => ({ id: node.id, kind: node.kind, x: node.x, y: node.y })),
    liens: entrees.links,
    style: entrees.style,
    direction: entrees.direction,
    cadres: entrees.cadres,
    enFaisceaux: entrees.faisceaux !== null,
    aspects,
    demis,
  }
}

export function traiterDemande(demande: DemandePlan): ReponsePlan {
  const debut = performance.now()
  try {
    reglerApparence(demande.apparence)
    const plan = tracerPlanAvec(demande.noeuds as NetNode[], demande.liens, {
      style: demande.style,
      direction: demande.direction,
      cadres: demande.cadres,
      // Le même regroupement que celui du plan de travail : il ne dépend que des liaisons.
      faisceaux: demande.enFaisceaux ? regrouperBrins(demande.liens) : null,
      aspect: (link, double) => demande.aspects[link.id]?.[double ? 1 : 0] ?? '',
      demi: (type, direction) => demande.demis[type]?.[direction === 'LR' ? 1 : 0] ?? undefined,
    })
    // Les liaisons ne refont pas le voyage : le plan de travail a les siennes, à jour.
    return { numero: demande.numero, plan: { ...plan, fils: [] }, duree: performance.now() - debut }
  } catch (erreur) {
    return { numero: demande.numero, duree: performance.now() - debut, erreur: String(erreur) }
  }
}
