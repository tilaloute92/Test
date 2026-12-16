import { deviceMeta } from './catalog'
import { apparenceCourante, boiteAccroche, SYMBOLE_ECHELLE } from './empreinte'
import { ajustement, imageDuType } from './imagesTypes'
import { demiEmprise, silhouetteDe } from './symboles'
import type { LayoutDirection } from '../types'

/** Retrait gardé au bord de la figure : un trait posé pile sur son contour s'y confondrait. */
const RETRAIT = 2

/**
 * Demi-largeur sur laquelle les liaisons peuvent toucher un équipement de ce type.
 *
 * En symboles, le cadre d'accroche est le même pour tous, mais ce qu'on voit ne l'est pas : un
 * serveur n'en occupe que la moitié. Un trait accroché au bord du cadre descendait alors à côté
 * de la figure et s'arrêtait dans le vide. On rend ici la demi-étendue de ce qui se voit
 * vraiment — la silhouette du type, ou l'image qu'on lui a choisie — dans le sens où les
 * liaisons arrivent. Sans objet pour les cartes, qui remplissent leur cadre.
 */
export function demiAccroche(type: string, direction: LayoutDirection): number | undefined {
  if (apparenceCourante() !== 'symboles') return undefined
  const enLargeur = direction !== 'LR'
  const image = imageDuType(type)
  if (image) {
    const place = ajustement(image, boiteAccroche())
    return Math.max(4, (enLargeur ? place.w : place.h) / 2 - RETRAIT)
  }
  return Math.max(4, demiEmprise(silhouetteDe(deviceMeta(type)), enLargeur) * SYMBOLE_ECHELLE - RETRAIT)
}
