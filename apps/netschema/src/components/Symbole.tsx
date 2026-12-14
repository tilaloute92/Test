import type { ReactNode } from 'react'
import { DeviceIcon } from '../lib/icons'
import { pictogrammeUtile, teintes, type Silhouette, type Teintes } from '../lib/symboles'

/**
 * Silhouettes des équipements, dessinées dans un cadre de 64 × 48.
 *
 * Tout est tracé avec des attributs de présentation explicites — ni classe CSS, ni dégradé,
 * ni filtre : le dessin doit sortir identique dans un export SVG, une image, une page
 * interactive ou un copier-coller dans un traitement de texte.
 *
 * Un volume se lit par trois faces : le dessus clair, la façade dans la couleur de la
 * famille, le flanc dans l'ombre. Les détails (ports, flèches, briques) sont en blanc.
 */

const BLANC = '#ffffff'

/** Pavé vu de trois quarts : `x`, `y`, `w`, `h` décrivent la façade ; `px`, `py` la fuite. */
function Pave({ x, y, w, h, px, py, t }: { x: number; y: number; w: number; h: number; px: number; py: number; t: Teintes }) {
  return (
    <>
      <path d={`M${x} ${y}h${w}v${h}h${-w}Z`} fill={t.base} />
      <path d={`M${x} ${y}l${px} ${-py}h${w}l${-px} ${py}Z`} fill={t.clair} />
      <path d={`M${x + w} ${y}l${px} ${-py}v${h}l${-px} ${py}Z`} fill={t.fonce} />
      <path
        d={`M${x} ${y}l${px} ${-py}h${w}v${h}l${-px} ${py}h${-w}ZM${x} ${y}h${w}l${px} ${-py}M${x + w} ${y}v${h}`}
        fill="none"
        stroke={t.trait}
        strokeWidth={1}
        strokeLinejoin="round"
      />
    </>
  )
}

/** Pictogramme du type, frappé sur une face. `cx`, `cy` : son centre ; `e` : son échelle. */
function Frappe({ icon, cx, cy, e, couleur = BLANC }: { icon: string; cx: number; cy: number; e: number; couleur?: string }) {
  return (
    <g transform={`translate(${cx - 12 * e}, ${cy - 12 * e}) scale(${e})`}>
      <DeviceIcon icon={icon} color={couleur} />
    </g>
  )
}

/** Pastille en coin, pour les formes dont aucune face n'a la place d'une frappe. */
function Pastille({ icon, t }: { icon: string; t: Teintes }) {
  return (
    <>
      <circle cx={53} cy={37.5} r={9.5} fill={BLANC} stroke={t.base} strokeWidth={1.2} />
      <Frappe icon={icon} cx={53} cy={37.5} e={0.6} couleur={t.trait} />
    </>
  )
}

const traitBlanc = { fill: 'none', stroke: BLANC, strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const FORMES: Record<Silhouette, (t: Teintes, icon: string, precise: boolean) => ReactNode> = {
  nuage: (t, icon, precise) => (
    <>
      <path
        d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 6.8 10.2 3.9 3.9 0 0 0 7 18Z"
        transform="translate(-5 -13) scale(3.05)"
        fill={t.pale}
        stroke={t.base}
        strokeWidth={0.55}
        strokeLinejoin="round"
      />
      {precise && <Frappe icon={icon} cx={31.5} cy={27} e={0.8} couleur={t.base} />}
    </>
  ),

  routeur: (t, icon, precise) => (
    <>
      <path d="M6 17v16a26 10 0 0 0 52 0V17Z" fill={t.base} />
      <path d="M45 26.6c7.6-1.8 13-5.4 13-9.6v16c0 4.2-5.4 7.800-13 9.600Z" fill={t.fonce} opacity={0.55} />
      <ellipse cx={32} cy={17} rx={26} ry={10} fill={t.clair} />
      <path d="M6 17v16a26 10 0 0 0 52 0V17" fill="none" stroke={t.trait} strokeWidth={1} />
      <ellipse cx={32} cy={17} rx={26} ry={10} fill="none" stroke={t.trait} strokeWidth={1} />
      {/* Les quatre flèches du palet : deux qui entrent, deux qui sortent. */}
      <path d="M12 17h11m-3.500-2.300 3.500 2.300-3.500 2.300M52 17H41m3.500-2.300L41 17l3.500 2.300" {...traitBlanc} />
      <path d="M32 14.500V9.800m-2.800 2.100 2.800-2.100 2.800 2.100M32 19.500v4.700m-2.800-2.100 2.800 2.100 2.800-2.100" {...traitBlanc} />
      {precise && <Frappe icon={icon} cx={32} cy={35.5} e={0.56} />}
    </>
  ),

  commutateur: (t, icon, precise) => (
    <>
      <Pave x={4} y={23} w={46} h={15} px={10} py={12} t={t} />
      {/* Deux flèches croisées sur le dessus : le trafic commuté dans les deux sens. */}
      <path d="M17 19.200h15m-3.600-2.400 3.600 2.400-3.600 2.400M49 14.400H34m3.600-2.400L34 14.400l3.600 2.400" {...traitBlanc} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <rect key={i} x={8 + i * 5} y={28.5} width={3.2} height={4} rx={0.6} fill={BLANC} opacity={0.92} />
      ))}
      {precise && <Pastille icon={icon} t={t} />}
    </>
  ),

  chassis: (t, icon, precise) => (
    <>
      <Pave x={9} y={15} w={38} h={29} px={9} py={8} t={t} />
      <path d="M22 11.500h12m-3-2 3 2-3 2M46 9.500H38" {...traitBlanc} strokeWidth={1.4} />
      {/* Les cartes enfichées, chacune avec son voyant. */}
      <path d="M16.600 15v29M24.200 15v29M31.800 15v29M39.400 15v29" fill="none" stroke={t.trait} strokeWidth={0.8} opacity={0.7} />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <circle cx={12.8 + i * 7.6} cy={19.5} r={1.3} fill={BLANC} />
          <rect x={11.3 + i * 7.6} y={24} width={3} height={15} rx={0.8} fill={BLANC} opacity={0.38} />
        </g>
      ))}
      {precise && <Pastille icon={icon} t={t} />}
    </>
  ),

  parefeu: (t, icon, precise) => (
    <>
      <Pave x={7} y={14} w={42} h={30} px={8} py={7} t={t} />
      {/* L'appareil de briques : les rangs, puis les joints en quinconce. */}
      <path
        d="M7 21.500h42M7 29h42M7 36.500h42M21 14v7.500M35 14v7.500M14 21.500V29M28 21.500V29M42 21.500V29M21 29v7.500M35 29v7.500M14 36.500V44M28 36.500V44M42 36.500V44"
        fill="none"
        stroke={BLANC}
        strokeWidth={1.1}
        opacity={0.82}
      />
      {precise && <Pastille icon={icon} t={t} />}
    </>
  ),

  bouclier: (t, icon, precise) => (
    <>
      <path d="M32 3.500 52 10.500v13.500c0 10.300-8.200 17.400-20 20.800C20.200 41.400 12 34.300 12 24V10.500Z" fill={t.base} />
      <path d="M32 3.500 52 10.500v13.500c0 10.300-8.200 17.400-20 20.800Z" fill={t.fonce} opacity={0.6} />
      <path
        d="M32 3.500 52 10.500v13.500c0 10.300-8.200 17.400-20 20.800C20.200 41.400 12 34.300 12 24V10.500Z"
        fill="none"
        stroke={t.trait}
        strokeWidth={1}
        strokeLinejoin="round"
      />
      {precise ? (
        <Frappe icon={icon} cx={32} cy={23.5} e={0.82} />
      ) : (
        <path d="m24.500 23.500 5.200 5.300 9.800-10.600" {...traitBlanc} strokeWidth={2.4} />
      )}
    </>
  ),

  serveur: (t, icon, precise) => (
    <>
      <Pave x={17} y={11} w={23} h={34} px={8} py={7} t={t} />
      <path d="M20.500 16.500h16M20.500 21h16" fill="none" stroke={BLANC} strokeWidth={1.5} strokeLinecap="round" opacity={0.9} />
      {precise ? (
        <Frappe icon={icon} cx={28.5} cy={33} e={0.62} />
      ) : (
        <>
          <path d="M20.500 25.500h16M20.500 30h16" fill="none" stroke={BLANC} strokeWidth={1.5} strokeLinecap="round" opacity={0.55} />
          <circle cx={28.5} cy={38.5} r={2.6} fill="none" stroke={BLANC} strokeWidth={1.4} />
        </>
      )}
    </>
  ),

  baie: (t, icon, precise) => (
    <>
      <Pave x={16} y={9} w={26} h={38} px={7} py={6} t={t} />
      <rect x={19} y={12} width={20} height={32} rx={1} fill="none" stroke={BLANC} strokeWidth={1} opacity={0.75} />
      {precise ? (
        <Frappe icon={icon} cx={29} cy={28} e={0.66} />
      ) : (
        <path d="M21 17.500h16M21 22.500h16M21 27.500h16M21 32.500h16M21 37.500h16" fill="none" stroke={BLANC} strokeWidth={1.5} opacity={0.6} />
      )}
    </>
  ),

  stockage: (t, icon, precise) => (
    <>
      <path d="M14 11v26a18 6.500 0 0 0 36 0V11Z" fill={t.base} />
      <path d="M41 16.600c5.400-1.100 9-3.200 9-5.600v26c0 2.400-3.600 4.500-9 5.600Z" fill={t.fonce} opacity={0.5} />
      <ellipse cx={32} cy={11} rx={18} ry={6.5} fill={t.clair} />
      <path d="M14 11v26a18 6.500 0 0 0 36 0V11" fill="none" stroke={t.trait} strokeWidth={1} />
      <ellipse cx={32} cy={11} rx={18} ry={6.5} fill="none" stroke={t.trait} strokeWidth={1} />
      {precise ? (
        <>
          <path d="M14 19a18 6.500 0 0 0 36 0" fill="none" stroke={BLANC} strokeWidth={1.2} opacity={0.7} />
          <Frappe icon={icon} cx={32} cy={34} e={0.56} />
        </>
      ) : (
        <path d="M14 19.700a18 6.500 0 0 0 36 0M14 28.400a18 6.500 0 0 0 36 0" fill="none" stroke={BLANC} strokeWidth={1.2} opacity={0.75} />
      )}
    </>
  ),

  borne: (t, icon, precise) => (
    <>
      {/* Les ondes, puis le boîtier qui les émet. */}
      <path d="M26.500 19a9 9 0 0 1 13 0M21.500 14a16 16 0 0 1 23 0M16.500 9a23 23 0 0 1 33 0" fill="none" stroke={t.base} strokeWidth={2.2} strokeLinecap="round" />
      <circle cx={33} cy={23.5} r={2.2} fill={t.base} />
      <Pave x={13} y={33} w={31} h={9} px={9} py={7} t={t} />
      <circle cx={18} cy={37.5} r={1.4} fill={BLANC} />
      <path d="M23 37.500h16" fill="none" stroke={BLANC} strokeWidth={1.4} strokeLinecap="round" opacity={0.6} />
      {precise && <Pastille icon={icon} t={t} />}
    </>
  ),

  poste: (t, icon, precise) => (
    <>
      <path d="M26.500 34h11l2 7.500h-15Z" fill={t.fonce} stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
      <rect x={19} y={41} width={26} height={3.6} rx={1.8} fill={t.base} stroke={t.trait} strokeWidth={1} />
      <rect x={9} y={4.5} width={46} height={30} rx={3} fill={t.fonce} stroke={t.trait} strokeWidth={1} />
      <rect x={12} y={7.5} width={40} height={24} rx={1.2} fill={t.base} />
      <path d="M12 31.500V8.700a1.200 1.200 0 0 1 1.200-1.200H36Z" fill={BLANC} opacity={0.13} />
      {precise ? (
        <Frappe icon={icon} cx={32} cy={19.5} e={0.74} />
      ) : (
        <path d="M17 14h14M17 19h22M17 24h9" fill="none" stroke={BLANC} strokeWidth={1.6} strokeLinecap="round" opacity={0.85} />
      )}
    </>
  ),

  imprimante: (t) => (
    <>
      <path d="M21 14.500 24.500 4h19.500L40.500 14.500Z" fill={BLANC} stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
      <path d="M27 8h13M26 11h13" fill="none" stroke={t.base} strokeWidth={1} opacity={0.7} />
      <Pave x={7} y={21} w={41} h={15} px={8} py={7} t={t} />
      <path d="M13 28.500h22" fill="none" stroke={BLANC} strokeWidth={1.6} strokeLinecap="round" />
      <circle cx={42} cy={28.5} r={1.5} fill={BLANC} />
      <path d="M13 36h29l3.500 7H9.500Z" fill={t.clair} stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
    </>
  ),

  telephone: (t) => (
    <>
      <path d="M17 42 20.500 15h32L56 42Z" fill={t.base} stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
      <rect x={28} y={19} width={21} height={8.5} rx={1} fill={t.clair} stroke={t.trait} strokeWidth={0.8} />
      {[0, 1, 2].map((ligne) =>
        [0, 1, 2].map((colonne) => (
          <rect key={`${ligne}-${colonne}`} x={30 + colonne * 6.4} y={30.5 + ligne * 3.6} width={4} height={2.2} rx={0.6} fill={BLANC} opacity={0.9} />
        )),
      )}
      <rect x={8} y={9} width={12} height={34} rx={5} fill={t.fonce} stroke={t.trait} strokeWidth={1} />
      <path d="M11.500 15v22" fill="none" stroke={BLANC} strokeWidth={1.2} strokeLinecap="round" opacity={0.4} />
    </>
  ),

  camera: (t) => (
    <>
      <rect x={15} y={38} width={22} height={4.5} rx={2.2} fill={t.base} stroke={t.trait} strokeWidth={1} />
      <path d="M23.500 30h5v8h-5Z" fill={t.fonce} stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
      <rect x={8} y={12} width={38} height={18} rx={4.5} fill={t.base} stroke={t.trait} strokeWidth={1} />
      <path d="M8 16.500a4.500 4.500 0 0 1 4.500-4.500H40v5H8Z" fill={t.clair} opacity={0.8} />
      <circle cx={46} cy={21} r={9.5} fill={t.fonce} stroke={t.trait} strokeWidth={1} />
      <circle cx={46} cy={21} r={5.6} fill={t.clair} />
      <circle cx={46} cy={21} r={2.6} fill={t.trait} />
      <circle cx={14} cy={25} r={1.4} fill={BLANC} />
    </>
  ),

  boitier: (t, icon) => (
    <>
      <Pave x={6} y={20} w={44} h={21} px={9} py={8} t={t} />
      <Frappe icon={icon} cx={19} cy={30.5} e={0.66} />
      <circle cx={34} cy={27} r={1.4} fill={BLANC} />
      <circle cx={39} cy={27} r={1.4} fill={BLANC} opacity={0.7} />
      <circle cx={44} cy={27} r={1.4} fill={BLANC} opacity={0.45} />
      <path d="M33 33h12M33 36.500h12" fill="none" stroke={BLANC} strokeWidth={1.3} strokeLinecap="round" opacity={0.55} />
    </>
  ),

  service: (t, icon) => (
    <>
      <path d="M32 2.500 52 13.300v21.400L32 45.500 12 34.700V13.300Z" fill={t.base} />
      <path d="M32 2.500 52 13.300v21.400L32 45.500Z" fill={t.fonce} opacity={0.45} />
      <path d="M32 2.500 52 13.300v21.400L32 45.500 12 34.700V13.300Z" fill="none" stroke={t.trait} strokeWidth={1} strokeLinejoin="round" />
      <path d="M32 7 48 15.600v16.800L32 41 16 32.400V15.600Z" fill="none" stroke={BLANC} strokeWidth={0.9} opacity={0.4} strokeLinejoin="round" />
      <Frappe icon={icon} cx={32} cy={24} e={0.8} />
    </>
  ),
}

interface Props {
  silhouette: Silhouette
  /** Pictogramme du type (registre `icons.tsx`). */
  icon: string
  /** Couleur de la famille. */
  accent: string
}

/** Une silhouette, dans son cadre de 64 × 48 dont l'origine est le coin haut-gauche. */
export function Symbole({ silhouette, icon, accent }: Props) {
  return <>{FORMES[silhouette](teintes(accent), icon, pictogrammeUtile(silhouette, icon))}</>
}
