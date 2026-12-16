import { boiteAccroche, type Prolongement } from './empreinte'
import type { Point } from './routing'

/** Un bout de liaison : de combien le prolonger, et sous quel équipement. */
export interface BoutDeLiaison extends Prolongement {
  /**
   * Centre de l'équipement touché. Sans lui, le prolongement ne peut que continuer le trait
   * tout droit — ce qui ne convient qu'à un trait qui arrive d'équerre.
   */
  centre?: Point
}

/**
 * Prolongement d'un bout de liaison sous la figure qu'il touche.
 *
 * Trois cas, selon la façon dont le trait arrive sur le cadre d'accroche :
 *  - d'équerre : il continue tout droit, jusqu'à l'axe du cadre ;
 *  - en biais, mais visant la figure (une droite tirée d'un centre à l'autre, ou sa parallèle
 *    quand deux câbles relient les mêmes équipements) : il continue sur sa lancée et s'arrête
 *    au plus près du centre ;
 *  - en biais et de côté : il rejoint le centre.
 *
 * Continuer un trait en biais « tout droit » le ferait ressortir de l'autre côté de la figure :
 * on verrait une barre traverser l'équipement au lieu d'une liaison qui s'y arrête.
 */
function raccord(p: Point, voisin: Point, bout: BoutDeLiaison): string {
  const dx = p.x - voisin.x
  const dy = p.y - voisin.y
  const norme = Math.hypot(dx, dy)
  if (norme < 0.5) return ''
  const trait = (x: number, y: number) => `M${p.x} ${p.y}L${x.toFixed(1)} ${y.toFixed(1)}`

  const centre = bout.centre
  if (centre) {
    const { w, h } = boiteAccroche()
    const versX = centre.x - p.x
    const versY = centre.y - p.y
    // Sur quel côté du cadre le bout se trouve : celui dont il est le plus près.
    const dessusDessous = Math.abs(versY) / (h / 2) >= Math.abs(versX) / (w / 2)
    const entre = dx * versX + dy * versY > 0
    const dEquerre = entre && (dessusDessous ? Math.abs(dx) < 0.5 : Math.abs(dy) < 0.5)
    if (!dEquerre) {
      const longueur = dessusDessous ? bout.vertical : bout.horizontal
      const profondeur = dessusDessous ? Math.abs(versY) : Math.abs(versX)
      if (longueur < 0.5 || profondeur < 0.5) return ''
      // Une image s'arrête avant l'axe du cadre : le trait ne fait que la part du chemin qu'il lui faut.
      const part = Math.min(1, longueur / profondeur)
      const ux = dx / norme
      const uy = dy / norme
      const avance = ux * versX + uy * versY
      const ecart = Math.abs(ux * versY - uy * versX)
      if (entre && ecart <= Math.min(w, h) / 2 - 6) return trait(p.x + ux * avance * part, p.y + uy * avance * part)
      return trait(p.x + versX * part, p.y + versY * part)
    }
  }

  const longueur = Math.abs(dy) >= Math.abs(dx) ? bout.vertical : bout.horizontal
  if (longueur < 0.5) return ''
  return trait(p.x + (dx / norme) * longueur, p.y + (dy / norme) * longueur)
}

/**
 * Prolongements d'une liaison jusqu'aux deux figures qu'elle relie.
 *
 * Une liaison s'arrête au cadre de l'équipement. Une carte remplit son cadre ; une silhouette
 * non — un nuage, un bouclier laissent les coins vides, et le trait finirait dans le blanc à
 * quelques pixels de la forme. On le prolonge donc : sous une silhouette jusqu'à l'axe du
 * cadre, vers une image jusqu'à son bord seulement (voir `retraitsImage`).
 */
export function raccords(points: Point[], debut: BoutDeLiaison, fin: BoutDeLiaison): string {
  if (points.length < 2) return ''
  return raccord(points[0], points[1], debut) + raccord(points[points.length - 1], points[points.length - 2], fin)
}
