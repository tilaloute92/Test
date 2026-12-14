import type { DetailLevel, OsiView } from '../types'

/**
 * Ce que le menu « Affichage » de l'éditeur sait sans écran.
 *
 * Tout ce qui répond à « qu'est-ce que je vois ? » tient dans un seul menu : ce qu'on met en
 * avant (un VLAN, une couche, un niveau de détail) et ce qu'on montre (adresses, cadres,
 * grille). Ces réglages étaient répartis entre la barre d'outils et trois sections de
 * l'inspecteur ; on les cherchait.
 */

/** Cases du menu : la clé est celle du magasin d'état. */
export type CleAffichage =
  | 'showIp'
  | 'showVlans'
  | 'showSpeeds'
  | 'showSites'
  | 'showZones'
  | 'showClusters'
  | 'showFamilies'
  | 'showLags'
  | 'showInterco'
  | 'showLayerLabels'
  | 'showGrid'
  | 'showLegend'
  | 'showHops'

export interface CaseAffichage {
  cle: CleAffichage
  label: string
  aide: string
}

export interface GroupeAffichage {
  titre: string
  cases: CaseAffichage[]
}

export const GROUPES_AFFICHAGE: GroupeAffichage[] = [
  {
    titre: 'Informations',
    cases: [
      { cle: 'showIp', label: 'Adresses IP', aide: 'Adresses des équipements et des interfaces, sous-réseaux' },
      { cle: 'showVlans', label: 'VLAN', aide: 'Listes de VLAN, VLAN natif et mode de port' },
      { cle: 'showSpeeds', label: 'Débits', aide: 'Débits annoncés, sur les liaisons comme sur les agrégats' },
    ],
  },
  {
    titre: 'Cadres et repères',
    cases: [
      { cle: 'showSites', label: 'Sites', aide: 'Cadre autour des équipements d’un même site' },
      { cle: 'showZones', label: 'Zones', aide: 'Cadre en pointillés autour d’une zone logique' },
      { cle: 'showClusters', label: 'Grappes HA', aide: 'Cadre d’une grappe et son adresse virtuelle' },
      { cle: 'showFamilies', label: 'Familles', aide: 'Cadres par famille d’équipements' },
      { cle: 'showLags', label: 'Agrégats', aide: 'Ovale autour des liens d’un même port-channel' },
      { cle: 'showInterco', label: 'VLAN d’interconnexion', aide: 'Marque les câbles qui portent du transit ou du battement de cœur' },
    ],
  },
  {
    titre: 'Plan',
    cases: [
      { cle: 'showLayerLabels', label: 'Noms des couches', aide: 'Internet, périmètre, cœur… en marge du schéma' },
      { cle: 'showGrid', label: 'Grille', aide: 'Quadrillage de repérage' },
      { cle: 'showLegend', label: 'Légende', aide: 'Légende posée sous le schéma, d’après son contenu' },
      { cle: 'showHops', label: 'Ponts aux croisements', aide: 'Un pont là où deux liaisons se croisent' },
    ],
  },
]

export const COUCHES: { value: OsiView; label: string }[] = [
  { value: 'all', label: 'Toutes les couches' },
  { value: 'l1', label: 'L1 — physique' },
  { value: 'l2', label: 'L2 — liaison' },
  { value: 'l3', label: 'L3 — réseau' },
]

export const DETAILS: { value: DetailLevel; label: string }[] = [
  { value: 'full', label: 'Détail complet' },
  { value: 'no-endpoints', label: 'Sans les postes' },
  { value: 'summary', label: 'Synthèse' },
]

export interface Filtres {
  vlanFocus: string | null
  osi: OsiView
  detail: DetailLevel
}

/**
 * Les filtres qui masquent ou estompent quelque chose, en clair.
 *
 * Un filtre oublié est la première cause de « il manque des équipements sur mon schéma » :
 * le bouton du menu en porte donc le compte, et le menu les nomme.
 */
export function filtresActifs(filtres: Filtres): string[] {
  const actifs: string[] = []
  const vlan = filtres.vlanFocus?.trim()
  if (vlan) actifs.push(`VLAN ${vlan}`)
  if (filtres.osi !== 'all') actifs.push(COUCHES.find((couche) => couche.value === filtres.osi)?.label ?? filtres.osi)
  if (filtres.detail !== 'full') actifs.push(DETAILS.find((detail) => detail.value === filtres.detail)?.label ?? filtres.detail)
  return actifs
}

/** Les réglages qui remettent tout à plat : plus rien de masqué ni d'estompé. */
export const SANS_FILTRE: Filtres = { vlanFocus: null, osi: 'all', detail: 'full' }
