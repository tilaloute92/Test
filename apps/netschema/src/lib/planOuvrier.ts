import { traiterDemande, type DemandePlan } from './planDemande'

/**
 * L'ouvrier du tracé : il refait le plan en entier pendant que le plan de travail reste
 * disponible.
 *
 * Sur un grand schéma posé à la main, tracer toutes les liaisons prend une fraction de
 * seconde — assez pour figer l'écran si le calcul se fait là où l'on dessine. Il se fait
 * donc ici, à côté ; le plan de travail montre entre-temps le tracé retouché, et prend le
 * plan complet quand il arrive (voir `planSuivi.ts`).
 */
const portee = self as unknown as {
  onmessage: ((message: MessageEvent<DemandePlan>) => void) | null
  postMessage: (reponse: unknown) => void
}

portee.onmessage = (message) => {
  portee.postMessage(traiterDemande(message.data))
}
