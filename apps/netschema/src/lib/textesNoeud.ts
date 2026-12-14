import type { DisplayNode } from './derive'
import type { ModeStyle } from './viewModes'

/**
 * Les lignes écrites sous le nom d'un équipement, communes aux deux apparences.
 *
 * Le mode décide s'il y a des lignes de détail ; les cases d'affichage décident de ce
 * qu'elles portent. Le matériel n'est ni une adresse, ni un VLAN, ni un débit : il suit le
 * mode seul.
 */
export function textesNoeud(
  node: DisplayNode,
  style: ModeStyle,
  showIp: boolean,
  showVlans: boolean,
): { details: string; context: string } {
  if (!style.details) return { details: '', context: '' }
  const details = [
    showIp ? node.ip : undefined,
    showVlans ? node.vlan : undefined,
    node.model,
    style.dense ? node.serial : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  const context = [
    node.zone,
    node.cluster ? undefined : node.vip ? `VIP ${node.vip}` : undefined,
    style.dense && node.owner ? node.owner : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  return { details, context }
}

export function tronquer(valeur: string, max: number): string {
  return valeur.length > max ? `${valeur.slice(0, max - 1)}…` : valeur
}
