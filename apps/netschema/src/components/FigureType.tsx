import { SYMBOLE_H, SYMBOLE_W } from '../lib/empreinte'
import { imageDuType, vueDe } from '../lib/imagesTypes'
import { silhouetteDe } from '../lib/symboles'
import { useDiagram } from '../store/useDiagram'
import { Symbole } from './Symbole'

/**
 * Ce qui représente un type d'équipement en apparence « symboles » : l'image qu'on lui a
 * choisie, à défaut la silhouette dessinée par l'application.
 *
 * Dessinée dans un cadre de `largeur` × `hauteur` dont le coin haut-gauche est à l'origine :
 * sur le plan, dans une tuile de la bibliothèque, dans une liste — partout la même figure.
 * L'image est posée entière, sans déformation, centrée ; son éventuel cadre de rognage
 * devient la `viewBox` d'un SVG imbriqué, ce que tous les exports savent relire.
 */
export function FigureType({
  type,
  largeur = SYMBOLE_W,
  hauteur = SYMBOLE_H,
}: {
  type: { id: string; icon: string; family: string; accent: string }
  largeur?: number
  hauteur?: number
}) {
  // Une image ajoutée ou retirée fait avancer la révision du catalogue : la figure se redessine.
  useDiagram((s) => s.catalogRevision)
  const image = imageDuType(type.id)
  if (image) {
    return (
      <svg x={0} y={0} width={largeur} height={hauteur} viewBox={vueDe(image).join(' ')} preserveAspectRatio="xMidYMid meet" data-image-type={type.id}>
        <image href={image.href} x={0} y={0} width={image.w} height={image.h} preserveAspectRatio="none" />
      </svg>
    )
  }
  return (
    <g transform={`scale(${largeur / 64}, ${hauteur / 48})`} data-silhouette={type.id}>
      <Symbole silhouette={silhouetteDe(type)} icon={type.icon} accent={type.accent} />
    </g>
  )
}
