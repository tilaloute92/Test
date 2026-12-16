import type { Prolongement } from '../lib/empreinte'
import { LINKS } from '../lib/catalog'
import { pathFrom, type LinkGeometry, type Point } from '../lib/routing'
import type { Crossing } from '../lib/crossings'
import type { ModeStyle } from '../lib/viewModes'
import { COULEUR_INTERCONNEXION, type MarqueInterconnexion } from '../lib/vlanUsage'
import type { NetLink } from '../types'

/** Étiquette déjà placée par le plan de travail : il est le seul à voir toutes les autres. */
export interface PlacedLabel {
  which: 'mid' | 'a' | 'b'
  lines: string[]
  x: number
  y: number
  width: number
  height: number
  size: number
  /** Point du tracé auquel elle se rattache : un trait de rappel y mène si elle en est loin. */
  anchor: Point
  /** Déplacée à la main. */
  manual: boolean
  /** Posée contre son trait : pas de fil de rappel. */
  colle?: boolean
  /** D'où part le fil de rappel, quand ce n'est pas de l'ancre. */
  rappel?: Point
}

interface Props {
  link: NetLink
  /** Tracé déjà calculé par le plan de travail (il en a besoin pour les croisements). */
  geometry: LinkGeometry
  selected: boolean
  /** Étiquettes du milieu et des extrémités, positions comprises. */
  labels: PlacedLabel[]
  /** Croisements à enjamber sur cette liaison. */
  hops: Crossing[]
  /** Couleur de tracé (couleur du VLAN en vue niveau 2, sinon couleur du type). */
  color: string
  /** Hors de la couche regardée : conservée pour le contexte, mais estompée. */
  dimmed?: boolean
  /**
   * VLAN d'interconnexion portés par ce câble.
   *
   * « Totale » repeint le trait : le câble ne sert qu'à cela. « Partielle » pose un liseré :
   * de l'interconnexion voyage sur un câble qui porte aussi des utilisateurs, ce qui se
   * remarque alors au premier coup d'œil.
   */
  interco?: MarqueInterconnexion
  /** Les poignées de tracé ne sont proposées que sur le schéma réel, pas sur une vue dérivée. */
  editable?: boolean
  /**
   * Équipements en symboles : de combien la liaison se prolonge à chaque bout, au-delà du
   * cadre d'accroche (voir `raccords`). Absent, elle s'arrête au cadre.
   */
  prolonge?: { debut: Prolongement; fin: Prolongement }
  /** Étiquettes déplaçables : faux si elles sont verrouillées ou le schéma en lecture seule. */
  labelsEditable?: boolean
  /**
   * Nombre de câbles que ce trait représente. Au-delà d'un, c'est un faisceau : il se dessine
   * d'un double trait, comme deux brins qui courent ensemble.
   */
  brins?: number
  /** Étiquettes sans cadre : le texte sur un fond clair, pour ne pas ajouter de traits au plan. */
  leger?: boolean
  style: ModeStyle
  onPointerDown: (event: React.PointerEvent<SVGPathElement>, link: NetLink, geometry: LinkGeometry) => void
  /** Survol du trait : c'est lui qui déclenche l'info-bulle. */
  onHover: (link: NetLink | null, event?: React.PointerEvent<SVGPathElement>) => void
  onLabelDown: (event: React.PointerEvent<SVGGElement>, link: NetLink, label: PlacedLabel) => void
  onLabelReset: (link: NetLink, label: PlacedLabel) => void
}

/**
 * Prolongements d'une liaison jusqu'aux deux figures qu'elle relie.
 *
 * Une liaison s'arrête au cadre de l'équipement. Une carte remplit son cadre ; une silhouette
 * non — un nuage, un bouclier laissent les coins vides, et le trait finirait dans le blanc à
 * quelques pixels de la forme. On le prolonge donc : sous une silhouette jusqu'à l'axe du
 * cadre, vers une image jusqu'à son bord seulement (voir `retraitsImage`).
 */
function raccords(points: { x: number; y: number }[], debut: Prolongement, fin: Prolongement): string {
  if (points.length < 2) return ''
  const bout = (p: { x: number; y: number }, voisin: { x: number; y: number }, prolongement: Prolongement) => {
    const dx = p.x - voisin.x
    const dy = p.y - voisin.y
    const norme = Math.hypot(dx, dy)
    if (norme < 0.5) return ''
    const longueur = Math.abs(dy) >= Math.abs(dx) ? prolongement.vertical : prolongement.horizontal
    if (longueur < 0.5) return ''
    return `M${p.x} ${p.y}L${(p.x + (dx / norme) * longueur).toFixed(1)} ${(p.y + (dy / norme) * longueur).toFixed(1)}`
  }
  return bout(points[0], points[1], debut) + bout(points[points.length - 1], points[points.length - 2], fin)
}

export function LinkShape({
  link,
  geometry,
  selected,
  labels,
  hops,
  color,
  dimmed,
  interco,
  editable,
  labelsEditable,
  prolonge,
  brins = 1,
  leger = false,
  style,
  onPointerDown,
  onHover,
  onLabelDown,
  onLabelReset,
}: Props) {
  const meta = LINKS[link.kind]
  const brin = Math.max(1, meta.width * style.linkWidth)
  const double = brins > 1
  /*
    Faisceau : un trait large, évidé en son milieu. Les deux bords sont les deux brins, et le
    dessin suit n'importe quel tracé — angle droit, courbe ou droite — sans avoir à calculer
    deux chemins parallèles.
  */
  const ame = Math.max(1.4, brin * 0.8)
  const width = double ? Math.max(1.1, brin * 0.85) * 2 + ame : brin
  const couleurTrait = interco === 'totale' ? COULEUR_INTERCONNEXION : color
  const pointille = link.redundant || link.dashed ? '8 6' : meta.dash
  const { points } = geometry
  // Le tracé n'est reconstruit que s'il y a des ponts à poser : sinon celui du calcul suffit.
  const d = hops.length > 0 ? pathFrom(points, geometry.shape, hops) : geometry.d
  const bouts = prolonge ? raccords(points, prolonge.debut, prolonge.fin) : ''

  return (
    <g data-liaison={link.id} opacity={dimmed ? 0.16 : 1}>
      {selected && (
        <path data-export="false" d={d} fill="none" stroke="#bfdbfe" strokeWidth={width + 8} strokeLinecap="round" />
      )}
      <path
        d={d}
        fill="none"
        stroke={couleurTrait}
        strokeWidth={width}
        strokeDasharray={pointille}
        strokeLinecap={double ? 'butt' : 'round'}
        strokeLinejoin="round"
      />
      {bouts && (
        <path d={bouts} fill="none" stroke={couleurTrait} strokeWidth={width} strokeLinecap={double ? 'butt' : 'round'} />
      )}
      {double && (
        <path
          data-couche="ame"
          d={`${d} ${bouts}`}
          fill="none"
          stroke="#ffffff"
          strokeWidth={ame}
          strokeLinecap="butt"
          strokeLinejoin="round"
        />
      )}
      {/*
        Le liseré d'interconnexion. Posé par-dessus le trait, en pointillé fin, il appartient
        au dessin et part donc dans les exports : c'est une information du schéma, pas un
        ornement de l'éditeur.
      */}
      {interco === 'partielle' && (
        <path
          d={d}
          fill="none"
          stroke={COULEUR_INTERCONNEXION}
          strokeWidth={Math.max(1.2, width * 0.42)}
          strokeDasharray="2 7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <path
        data-export="false"
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        style={{ cursor: editable ? 'grab' : 'pointer' }}
        onPointerDown={(event) => onPointerDown(event, link, geometry)}
        onPointerEnter={(event) => onHover(link, event)}
        onPointerMove={(event) => onHover(link, event)}
        onPointerLeave={() => onHover(null)}
      />

      {labels.map((label) => {
        const origine = label.rappel ?? label.anchor
        const distance = Math.hypot(label.x - origine.x, label.y - origine.y)
        const lineHeight = label.size + 2.5
        return (
          <g key={label.which} data-couche={label.which === 'mid' ? 'etiquette' : 'bout'}>
            {/* Trait de rappel : une étiquette écartée dit encore à quelle liaison elle est. */}
            {!label.colle && distance > label.height / 2 + 14 && (
              <line
                x1={origine.x}
                y1={origine.y}
                x2={label.x}
                y2={label.y}
                stroke={color}
                strokeWidth={0.8}
                strokeDasharray="3 3"
                opacity={0.6}
              />
            )}
            <g
              transform={`translate(${label.x}, ${label.y})`}
              style={{ cursor: labelsEditable ? 'move' : 'default' }}
              onPointerDown={(event) => labelsEditable && onLabelDown(event, link, label)}
              onDoubleClick={(event) => {
                if (!labelsEditable) return
                event.stopPropagation()
                onLabelReset(link, label)
              }}
            >
              <title>
                {!labelsEditable
                  ? 'Étiquettes verrouillées'
                  : label.manual
                    ? 'Étiquette déplacée à la main — double-clic pour la replacer automatiquement'
                    : 'Glisser pour déplacer l’étiquette'}
              </title>
              {/*
                La pastille ne reste une pastille qu'à une ligne : arrondie de moitié sur trois
                lignes, elle devient un ovale qui mange son propre texte. Au-delà, un coin
                franc. Le liséré s'efface aussi un peu : sur un plan dense, quarante contours
                pleins se disputent l'attention avec les câbles qu'ils annotent.
              */}
              <rect
                x={-label.width / 2}
                y={-label.height / 2}
                width={label.width}
                height={label.height}
                rx={label.which === 'mid' && label.lines.length === 1 ? label.height / 2 : 5}
                fill="#ffffff"
                stroke={color}
                strokeWidth={label.manual ? 1.1 : 0.8}
                strokeOpacity={label.manual ? 0.9 : leger ? 0 : 0.55}
                opacity={leger ? 0.9 : 0.95}
              />
              {label.lines.map((line, index) => (
                <text
                  key={`${label.which}-${index}`}
                  textAnchor="middle"
                  y={-label.height / 2 + 2 + lineHeight * (index + 1) - lineHeight / 3.2}
                  fontSize={index === 0 ? label.size : label.size - 0.8}
                  fill={color}
                  fontWeight={index === 0 ? 600 : 500}
                >
                  {line}
                </text>
              ))}
            </g>
          </g>
        )
      })}
    </g>
  )
}
