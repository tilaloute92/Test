import type { DeviceKind, LinkKind, NetLink, NetNode } from '../types'

/**
 * De quoi écrire un schéma préparé à la main.
 *
 * Un modèle est une donnée : une liste d'équipements et une liste de liaisons, saisies comme
 * on les dicterait. Ces trois fonctions ne font qu'ôter le bruit — les coordonnées, que le
 * placement automatique calcule à la pose, et les identifiants de liaison, qui doivent rester
 * les mêmes d'une pose à l'autre pour que deux versions d'une même page se comparent.
 */
export interface Atelier {
  noeud: (id: string, kind: DeviceKind, name: string, extra?: Partial<NetNode>) => NetNode
  lien: (from: string, to: string, kind: LinkKind, extra?: Partial<NetLink>) => NetLink
  /**
   * Double attachement : un brin vers chacun des deux châssis, dans un même agrégat LACP.
   * C'est le raccordement d'un équipement sur une paire MLAG — aucun des deux brins n'est un
   * secours, les deux travaillent.
   */
  agregat: (chassis: [string, string], vers: string, kind: LinkKind, lag: string, extra?: Partial<NetLink>) => NetLink[]
}

export function atelier(): Atelier {
  // Deux câbles de même nature entre les mêmes équipements : c'est le cas de tout agrégat.
  const rangs = new Map<string, number>()

  const noeud: Atelier['noeud'] = (id, kind, name, extra = {}) => ({ id, kind, name, x: 0, y: 0, ...extra })

  const lien: Atelier['lien'] = (from, to, kind, extra = {}) => {
    const base = `l_${from}_${to}_${kind}`
    const rang = (rangs.get(base) ?? 0) + 1
    rangs.set(base, rang)
    return { id: rang === 1 ? base : `${base}_${rang}`, from, to, kind, ...extra }
  }

  const agregat: Atelier['agregat'] = (chassis, vers, kind, lag, extra = {}) =>
    chassis.map((membre) => lien(membre, vers, kind, { lag, lacp: 'active', ...extra }))

  return { noeud, lien, agregat }
}
