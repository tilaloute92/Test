import { deviceMeta, ROLES } from '../lib/catalog'
import { groupSummary } from '../lib/derive'
import { SYMBOLE_ECHELLE, SYMBOLE_H, SYMBOLE_W } from '../lib/empreinte'
import { silhouetteDe } from '../lib/symboles'
import { textesNoeud, tronquer } from '../lib/textesNoeud'
import { logoDe } from '../lib/vendorLogos'
import { vendorMark } from '../lib/vendorMarks'
import type { PropsNoeud } from './NodeShape'
import { Symbole } from './Symbole'

const DEMI_L = SYMBOLE_W / 2
const DEMI_H = SYMBOLE_H / 2

/**
 * Texte posé sur le plan, lisible quand une liaison passe derrière lui.
 *
 * Le liseré blanc est un second texte, dessiné dessous : `paint-order` ferait la même chose
 * en une ligne, mais les traitements de texte et les visionneuses qui reprennent le SVG
 * exporté ne le connaissent pas tous.
 */
function Libelle({
  y,
  taille,
  couleur,
  gras,
  couche,
  children,
}: {
  y: number
  taille: number
  couleur: string
  gras?: boolean
  couche?: string
  children: string
}) {
  const commun = { x: 0, y, textAnchor: 'middle' as const, fontSize: taille, fontWeight: gras ? 600 : 400 }
  return (
    <g data-couche={couche}>
      <text {...commun} fill="#ffffff" stroke="#ffffff" strokeWidth={3.2} strokeLinejoin="round" opacity={0.92}>
        {children}
      </text>
      <text {...commun} fill={couleur}>
        {children}
      </text>
    </g>
  )
}

/**
 * Un équipement dessiné en symbole : la silhouette au centre, le nom dessous.
 *
 * Le repère est le centre de l'équipement — c'est aussi le centre du cadre que touchent les
 * liaisons (voir `empreinte.ts`). Ce qui déborde sous le cadre (nom, adresse) est du texte,
 * derrière lequel une liaison peut passer sans rien cacher.
 */
export function NodeSymbole({
  node,
  selected,
  isConnectSource,
  showIp,
  showVlans,
  flagged,
  dimmed,
  style,
  onPointerDown,
  onDoubleClick,
  onHover,
}: PropsNoeud) {
  const meta = deviceMeta(node.kind)
  const group = node.group
  const silhouette = silhouetteDe(meta)
  const { details, context } = textesNoeud(node, style, showIp, showVlans)
  const role = node.role && node.role !== 'standalone' ? ROLES[node.role] : undefined
  const marque = group ? null : vendorMark(node.vendor, node.model)
  const logo = group ? null : logoDe(node.vendor, node.model)
  const badgeWidth = role ? role.badge.length * 6 + 12 : 0
  const tailleNom = Math.min(12.5, Math.max(11, style.nameSize - 1))

  // Les lignes sous la silhouette, de haut en bas.
  const lignes: { texte: string; taille: number; couleur: string; gras?: boolean; couche?: string }[] = [
    { texte: tronquer(node.name, 22), taille: tailleNom, couleur: '#0f172a', gras: true },
  ]
  if (group) {
    lignes.push({ texte: tronquer(groupSummary(group), 28), taille: 9.5, couleur: '#475569' })
    lignes.push({ texte: 'Double-clic pour ouvrir', taille: 9, couleur: meta.accent, gras: true })
  } else {
    if (details) lignes.push({ texte: tronquer(details, 28), taille: 9.5, couleur: '#475569', couche: 'details' })
    if (context) lignes.push({ texte: tronquer(context, 26), taille: 9, couleur: meta.accent, gras: true, couche: 'details' })
  }
  const basDesLignes = DEMI_H + 6 + lignes.length * 12

  return (
    <g
      data-noeud={node.id}
      transform={`translate(${node.x}, ${node.y})`}
      onPointerDown={(event) => onPointerDown(event, node)}
      onDoubleClick={onDoubleClick}
      onPointerEnter={(event) => onHover?.(node, event)}
      onPointerMove={(event) => onHover?.(node, event)}
      onPointerLeave={() => onHover?.(null)}
      opacity={dimmed ? 0.22 : 1}
      style={{ cursor: group ? 'pointer' : 'grab' }}
    >
      {/* Prise à la souris : une silhouette a des vides, on doit pouvoir la saisir partout. */}
      <rect data-export="false" x={-DEMI_L - 4} y={-DEMI_H - 4} width={SYMBOLE_W + 8} height={basDesLignes + DEMI_H + 6} fill="transparent" />

      {(selected || isConnectSource) && (
        <rect
          data-export="false"
          x={-DEMI_L - 8}
          y={-DEMI_H - 8}
          width={SYMBOLE_W + 16}
          height={basDesLignes + DEMI_H + 12}
          rx={12}
          fill={isConnectSource ? 'none' : '#2563eb'}
          fillOpacity={0.06}
          stroke={isConnectSource ? '#059669' : '#2563eb'}
          strokeWidth={2}
          strokeDasharray={isConnectSource ? '5 4' : undefined}
        />
      )}

      {flagged && (
        <rect x={-DEMI_L - 4} y={-DEMI_H - 4} width={SYMBOLE_W + 8} height={SYMBOLE_H + 8} rx={9} fill="#dc2626" fillOpacity={0.07} stroke="#dc2626" strokeWidth={1.8} />
      )}

      {/* Bloc replié : la même silhouette, empilée, dit qu'il en contient plusieurs. */}
      {group && (
        <>
          <g transform={`translate(${-DEMI_L + 10}, ${-DEMI_H - 8}) scale(${SYMBOLE_ECHELLE})`} opacity={0.3}>
            <Symbole silhouette={silhouette} icon={meta.icon} accent={meta.accent} />
          </g>
          <g transform={`translate(${-DEMI_L + 5}, ${-DEMI_H - 4}) scale(${SYMBOLE_ECHELLE})`} opacity={0.55}>
            <Symbole silhouette={silhouette} icon={meta.icon} accent={meta.accent} />
          </g>
        </>
      )}

      <g transform={`translate(${-DEMI_L}, ${-DEMI_H}) scale(${SYMBOLE_ECHELLE})`}>
        <Symbole silhouette={silhouette} icon={meta.icon} accent={meta.accent} />
      </g>

      {lignes.map((ligne, index) => (
        <Libelle
          key={index}
          y={DEMI_H + 14 + index * 12}
          taille={ligne.taille}
          couleur={ligne.couleur}
          gras={ligne.gras}
          couche={ligne.couche}
        >
          {ligne.texte}
        </Libelle>
      ))}

      {group && (
        <g transform={`translate(${DEMI_L - 8}, ${-DEMI_H - 9})`}>
          <rect width={22} height={15} rx={7.5} fill={meta.accent} stroke="#ffffff" strokeWidth={1.2} />
          <text x={11} y={11} textAnchor="middle" fontSize={9} fontWeight={700} fill="#ffffff">
            {group.count}
          </text>
        </g>
      )}

      {role && (
        <g transform={`translate(${DEMI_L - badgeWidth + 8}, ${-DEMI_H - 6})`}>
          <rect width={badgeWidth} height={14} rx={7} fill={role.color} stroke="#ffffff" strokeWidth={1.2} />
          <text x={badgeWidth / 2} y={10.2} textAnchor="middle" fontSize={8} fontWeight={700} fill="#ffffff">
            {role.badge}
          </text>
        </g>
      )}

      {logo ? (
        <g transform={`translate(${-DEMI_L - 8}, ${-DEMI_H - 7})`}>
          <title>{marque?.label ?? node.vendor ?? 'Constructeur'}</title>
          <image href={logo} x={0} y={0} width={18} height={18} preserveAspectRatio="xMidYMid meet" />
        </g>
      ) : (
        marque && (
          <g transform={`translate(${-DEMI_L - 8}, ${-DEMI_H - 6})`}>
            <title>{marque.label}</title>
            <rect width={marque.code.length * 6.4 + 10} height={14} rx={4} fill={marque.color} stroke="#ffffff" strokeWidth={1.2} />
            <text
              x={(marque.code.length * 6.4 + 10) / 2}
              y={10.2}
              textAnchor="middle"
              fontSize={8.8}
              fontWeight={700}
              letterSpacing="0.4"
              fill="#ffffff"
            >
              {marque.code}
            </text>
          </g>
        )
      )}

      {/* Marqueurs : des pastilles au coin bas-gauche, là où aucune liaison n'arrive. */}
      {!group && node.dualPower && (
        <g transform={`translate(${-DEMI_L - 3}, ${DEMI_H - 15})`}>
          <title>Double alimentation électrique (chaînes A et B)</title>
          <circle cx={7} cy={7} r={7.5} fill="#ffffff" stroke="#a16207" strokeWidth={1.2} />
          <path d="M7.800 2.200 4.300 8h2.800l-.9 4 4-6.200H7.300Z" fill="#a16207" />
        </g>
      )}

      {!group && node.pinned && (
        <g transform={`translate(${-DEMI_L - 3 + (node.dualPower ? 17 : 0)}, ${DEMI_H - 15})`}>
          <title>Position figée : ignoré par le placement automatique</title>
          <circle cx={7} cy={7} r={7.5} fill="#ffffff" stroke={meta.accent} strokeWidth={1.2} />
          <path d="M7 2.500v3.800M4.300 6.300h5.400l-.8 2.700H5.100ZM7 9v3" fill="none" stroke={meta.accent} strokeWidth={1.3} strokeLinejoin="round" strokeLinecap="round" />
        </g>
      )}

      {flagged && (
        <g transform={`translate(${-DEMI_L - 12}, ${-DEMI_H - 12})`}>
          <title>Point de défaillance unique — voir l’analyse haute disponibilité</title>
          <circle cx="8" cy="8" r="8" fill="#dc2626" />
          <path d="M8 4v5" stroke="#ffffff" strokeWidth={1.8} strokeLinecap="round" />
          <circle cx="8" cy="11.6" r="1" fill="#ffffff" />
        </g>
      )}
    </g>
  )
}
