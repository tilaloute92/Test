import type { NetLink, NetNode } from '../types'

/**
 * Actions proposées sur la sélection, par la barre posée en haut du plan.
 *
 * La barre ne montre que ce qui a un sens pour ce qui est sélectionné : on ne « relie » pas
 * trois équipements d'un coup, on n'ouvre pas la fiche d'une liaison. En lecture seule, les
 * actions qui modifient restent visibles mais grisées — on voit ce qu'on pourrait faire, et
 * pourquoi on ne le peut pas.
 */

export interface ActionSelection {
  id: 'relier' | 'dupliquer' | 'serie' | 'figer' | 'fiche' | 'secours' | 'supprimer'
  label: string
  aide: string
  /** Bouton enfoncé : l'état est déjà celui-là (équipement figé, liaison de secours). */
  actif?: boolean
  /** Bouton grisé : l'action modifierait un schéma en lecture seule. */
  inactif?: boolean
}

export interface SelectionCourante {
  noeuds: readonly Pick<NetNode, 'id' | 'name' | 'pinned'>[]
  liaisons: readonly Pick<NetLink, 'id' | 'redundant'>[]
  /** Nombre de notes, cadres et flèches sélectionnés. */
  annotations: number
  /** Schéma verrouillé, ou vue logique : rien ne se modifie. */
  lectureSeule: boolean
  /** Une liaison est en train d'être tirée depuis l'équipement sélectionné. */
  enLiaison?: boolean
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

export function actionsSelection(selection: SelectionCourante): { titre: string; actions: ActionSelection[] } {
  const { noeuds, liaisons, annotations, lectureSeule } = selection
  const total = noeuds.length + liaisons.length + annotations
  if (total === 0) return { titre: '', actions: [] }

  const sortes = [noeuds.length, liaisons.length, annotations].filter((n) => n > 0).length
  const titre =
    sortes > 1
      ? pluriel(total, 'élément')
      : noeuds.length === 1
        ? noeuds[0].name
        : noeuds.length > 1
          ? pluriel(noeuds.length, 'équipement')
          : liaisons.length === 1
            ? 'Liaison'
            : liaisons.length > 1
              ? pluriel(liaisons.length, 'liaison')
              : annotations === 1
                ? 'Annotation'
                : pluriel(annotations, 'annotation')

  const inactif = lectureSeule || undefined
  const actions: ActionSelection[] = []

  if (noeuds.length === 1 && liaisons.length === 0) {
    actions.push({
      id: 'relier',
      label: 'Relier',
      aide: selection.enLiaison
        ? 'Liaison en cours : cliquez l’équipement d’arrivée, ou ce bouton pour renoncer'
        : 'Tirer une liaison depuis cet équipement, puis cliquer l’équipement d’arrivée',
      actif: selection.enLiaison || undefined,
      inactif,
    })
  }
  if (noeuds.length > 0) {
    const figes = noeuds.every((noeud) => noeud.pinned)
    actions.push({ id: 'dupliquer', label: 'Dupliquer', aide: 'Dupliquer la sélection et ses liaisons internes (Ctrl+D)', inactif })
    actions.push({ id: 'serie', label: 'En série…', aide: 'Dupliquer plusieurs fois, en ligne ou en grille, avec renumérotation', inactif })
    actions.push({
      id: 'figer',
      label: figes ? 'Libérer' : 'Figer',
      aide: figes
        ? 'Position figée : la libérer pour que le placement automatique s’en occupe'
        : 'Figer la position : le placement automatique n’y touchera plus',
      actif: figes || undefined,
      inactif,
    })
  }
  if (noeuds.length === 1) {
    actions.push({ id: 'fiche', label: 'Fiche', aide: 'Ouvrir la fiche de l’équipement : interfaces, voisins, constats' })
  }
  if (liaisons.length > 0 && noeuds.length === 0) {
    const secours = liaisons.every((liaison) => liaison.redundant)
    actions.push({
      id: 'secours',
      label: 'Secours',
      aide: secours ? 'Liaison de secours : la repasser en liaison nominale' : 'Marquer comme liaison de secours (pointillés)',
      actif: secours || undefined,
      inactif,
    })
  }
  actions.push({ id: 'supprimer', label: 'Supprimer', aide: 'Supprimer la sélection (Suppr)', inactif })
  return { titre, actions }
}
