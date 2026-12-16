import type { NetLink } from '../types'

/**
 * Faisceaux : les câbles parallèles d'un même couple d'équipements, réunis en un seul trait.
 *
 * Un agrégat de deux brins dessiné brin par brin, ce sont deux traits, deux étiquettes et un
 * ovale pour dire une seule chose : « ces deux équipements sont reliés, deux fois ». Sur un
 * schéma redondé, la moitié de l'encre y passe. Le faisceau dit la même chose d'un double
 * trait, et le détail de chaque brin reste dans l'inspecteur, l'info-bulle et le dossier.
 *
 * Le regroupement est un choix de dessin : le modèle n'est pas touché, et les vues qui
 * documentent chaque port (mode technique, lectures par couche) ne regroupent rien.
 */

export interface Faisceaux {
  /** Ce qu'on dessine : un trait par faisceau, porté par son premier brin. */
  fils: NetLink[]
  /** Brins de chaque faisceau, par identifiant du brin porteur. */
  brins: Map<string, NetLink[]>
  /** Brin porteur de chaque liaison. */
  porteur: Map<string, string>
}

/** Une liaison tracée à la main garde son trait à elle : on ne la range dans aucun faisceau. */
export function traceeALaMain(link: NetLink): boolean {
  return (
    (link.waypoints?.length ?? 0) > 0 ||
    link.attachA !== undefined ||
    link.attachB !== undefined ||
    (link.anchorA !== undefined && link.anchorA !== 'auto') ||
    (link.anchorB !== undefined && link.anchorB !== 'auto') ||
    (link.shape !== undefined && link.shape !== 'auto')
  )
}

export function regrouperBrins(links: NetLink[]): Faisceaux {
  const brins = new Map<string, NetLink[]>()
  const porteur = new Map<string, string>()
  const parCle = new Map<string, NetLink>()
  const fils: NetLink[] = []

  for (const link of links) {
    if (traceeALaMain(link)) {
      fils.push(link)
      brins.set(link.id, [link])
      porteur.set(link.id, link.id)
      continue
    }
    // Même couple, même nature, même trait : sinon ce ne sont pas des brins jumeaux.
    const couple = [link.from, link.to].sort().join('~')
    const cle = `${couple}|${link.kind}|${link.redundant || link.dashed ? 'pointille' : 'plein'}`
    const chef = parCle.get(cle)
    if (chef) {
      brins.get(chef.id)?.push(link)
      porteur.set(link.id, chef.id)
      continue
    }
    parCle.set(cle, link)
    fils.push(link)
    brins.set(link.id, [link])
    porteur.set(link.id, link.id)
  }
  return { fils, brins, porteur }
}

/** Valeur commune à tous les brins, ou `undefined` s'ils diffèrent. */
function commun(brins: NetLink[], lire: (link: NetLink) => string | undefined): string | undefined {
  const premier = lire(brins[0])?.trim()
  if (!premier) return undefined
  return brins.every((brin) => lire(brin)?.trim() === premier) ? premier : undefined
}

/**
 * Ce qu'on écrit sur un faisceau : son libellé, le nom de l'agrégat, « 2 × 10 Gb/s ».
 *
 * Seul ce que tous les brins partagent est écrit : un faisceau dont les brins portent des
 * libellés différents n'a pas de libellé, plutôt que celui du premier.
 */
export function libelleFaisceau(brins: NetLink[], options: { debits: boolean; agregats: boolean }): string {
  const morceaux: string[] = []
  const libelle = commun(brins, (link) => link.label)
  if (libelle) morceaux.push(libelle)
  if (options.agregats) {
    const agregat = commun(brins, (link) => link.lag ?? link.lagA ?? link.lagB)
    if (agregat && agregat !== libelle) morceaux.push(agregat)
  }
  if (options.debits) {
    const debit = commun(brins, (link) => link.speed)
    if (debit) morceaux.push(brins.length > 1 ? `${brins.length} × ${debit}` : debit)
  }
  return morceaux.join(' · ')
}
