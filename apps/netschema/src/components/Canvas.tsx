import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useHandler } from '../lib/useHandler'
import { LinkHandles } from './LinkHandles'

/**
 * Nombre d'équipements au-delà duquel une page devient pénible à manipuler.
 * Valeur mesurée, pas choisie : voir le commentaire de l'avertissement plus bas.
 */
const SEUIL_PAGE_CHARGEE = 800
import { LinkShape, type PlacedLabel } from './LinkShape'
import { LinkTooltip } from './LinkTooltip'
import { AnnotationShape } from './AnnotationShape'
import { DepartVide } from './DepartVide'
import { LegendShape } from './LegendShape'
import { TitleBlockShape } from './TitleBlockShape'
import { legendSize, titleBlockSize } from '../lib/layoutBlocks'
import { NodeTooltip } from './NodeTooltip'
import { NodeShape } from './NodeShape'
import { Minimap } from './Minimap'
import { LINKS, ROLES, rankOf } from '../lib/catalog'
import { deriveDiagram, groupMembers, type DisplayNode } from '../lib/derive'
import { textesNoeud } from '../lib/textesNoeud'
import { setDiagramSvg } from '../lib/exportRegistry'
import { readProjectFile } from '../lib/storage'
import { linkColorFor, linkEndLabels, linkLabelFor, resumeCommunDesBouts } from '../lib/osi'
import { crossingCount, linkCrossings, overlappingPairs, type Crossing } from '../lib/crossings'
import { modeStyle } from '../lib/viewModes'
import { analyseImpact, COULEURS_IMPACT } from '../lib/impact'
import { noterPointeur } from '../lib/pointeur'
import { agregats, libelleAgregat, ovaleAgregat, type Agregat, type OvaleAgregat } from '../lib/aggregates'
import { porteurs, projectionLogique, VUES_LOGIQUES } from '../lib/vlanViews'
import { marqueInterconnexion, usagesVlans } from '../lib/vlanUsage'
import { AggregateShape } from './AggregateShape'
import { diagramBounds, groupBoxes, layerBands, type GroupBox } from '../lib/layout'
import { cadresAEviter, GABARITS, ligneDeBase, texteDuTitre, type GenreCadre, type Rectangle } from '../lib/cadres'
import { couleurFamille, familleDe } from '../lib/familles'
import { couleurGrappe } from '../lib/couleurs'
import {
  droiteCentree,
  ecartsDesDroites,
  insertIndexAt,
  linkGeometry,
  parallelOffsets,
  pathLength,
  pointAlong,
  snapAttach,
  ANCHOR_RING,
  attachToPoint,
  resolveSide,
  type LinkGeometry,
  type Point,
} from '../lib/routing'
import { couperEnDeux, couperLignes, labelSize, placeLabels, POIDS_TEXTE, type LabelCandidate, type Rect } from '../lib/labels'
import { assignLanes, corridorOf, spreadAnchors, type SpreadResult } from '../lib/spread'
import { libelleFaisceau, regrouperBrins } from '../lib/faisceaux'
import { recetteDe } from '../lib/rendu'
import { type Encombrement, type Jonction } from '../lib/traces'
import type { Routeur } from '../lib/plan'
import type { EntreesPlan } from '../lib/planDemande'
import { suiviDuPlan } from '../lib/planSuivi'
import { pasDuMotif, recetteFond } from '../lib/fonds'
import { GRID, useDiagram } from '../store/useDiagram'
import { useAudit } from '../store/useAudit'
import { DRAG_MIME } from '../lib/dnd'
import { demiAccroche } from '../lib/accroches'
import { boiteAccroche, prolongementSilhouette, type Prolongement } from '../lib/empreinte'
import { imageDuType, retraitsImage } from '../lib/imagesTypes'
import type { BoutDeLiaison } from '../lib/raccords'
import { NODE_H, NODE_W, type Annotation, type Attach, type DeviceKind, type NetLink, type NetNode, type UsageVlan } from '../types'

/**
 * De combien prolonger une liaison au bout qui touche un équipement de ce type : jusqu'au bord
 * de son image s'il en a une, sous sa silhouette sinon.
 */
function prolongementVers(type: string | undefined): Prolongement {
  const image = type ? imageDuType(type) : null
  return image ? retraitsImage(image, boiteAccroche()) : prolongementSilhouette()
}

/** Le bout d'une liaison côté équipement : son prolongement, et le centre vers lequel il va. */
function boutVers(noeud: NetNode | undefined): BoutDeLiaison {
  return { ...prolongementVers(noeud?.kind), centre: noeud ? { x: noeud.x, y: noeud.y } : undefined }
}

/** Un tronçon droit, raccourci à ses deux bouts ; rien s'il est en biais ou trop court pour porter un texte. */
function raccourcir(de: Point, a: Point, debut: number, fin: number): { de: Point; a: Point }[] {
  const longueur = Math.hypot(a.x - de.x, a.y - de.y)
  if ((Math.abs(a.x - de.x) > 0.5 && Math.abs(a.y - de.y) > 0.5) || longueur - debut - fin < 12) return []
  const ux = (a.x - de.x) / longueur
  const uy = (a.y - de.y) / longueur
  return [{ de: { x: de.x + ux * debut, y: de.y + uy * debut }, a: { x: a.x - ux * fin, y: a.y - uy * fin } }]
}

/**
 * Tronçons droits d'un tracé où son étiquette peut se poser. Une branche de tronc commun n'a
 * que sa descente à elle ; une liaison seule, tous ses tronçons. Chacun est raccourci à ses
 * coins, où le trait tourne et où d'autres traits le rejoignent.
 */
function tronconsPropres(geometry: LinkGeometry, retrait: number): { de: Point; a: Point }[] {
  const propre = geometry.etiquette?.troncon
  if (propre) return raccourcir(propre[0], propre[1], retrait, 0)
  const { points } = geometry
  return points.slice(0, -1).flatMap((de, index) =>
    raccourcir(de, points[index + 1], index > 0 ? retrait : 0, index < points.length - 2 ? retrait : 0),
  )
}

/**
 * Tronçons droits de la moitié d'un tracé qui part d'un de ses bouts : c'est là que se pose ce
 * qui appartient à ce bout — son port —, du plus près de l'équipement au plus loin, sans jamais
 * passer du côté de l'autre.
 */
function tronconsDuBout(points: Point[], depuisLaFin: boolean, retrait: number): { de: Point; a: Point }[] {
  const chemin = depuisLaFin ? [...points].reverse() : points
  let reste = pathLength(chemin) / 2
  const troncons: { de: Point; a: Point }[] = []
  for (let i = 0; i < chemin.length - 1 && reste > 0.5; i += 1) {
    const de = chemin[i]
    const longueur = Math.hypot(chemin[i + 1].x - de.x, chemin[i + 1].y - de.y)
    if (longueur < 0.5) continue
    const part = Math.min(1, reste / longueur)
    const a = { x: de.x + (chemin[i + 1].x - de.x) * part, y: de.y + (chemin[i + 1].y - de.y) * part }
    // Au départ, un peu d'air sous l'équipement ; à un coin, le retrait du style.
    troncons.push(...raccourcir(de, a, i > 0 ? retrait : 4, part < 1 ? 0 : retrait))
    reste -= longueur
  }
  return troncons
}

/**
 * Ce que plusieurs tracés partis du même équipement ont en commun, depuis leur départ : le
 * tronc, avant la première division. Chaque tracé est lu depuis l'équipement partagé.
 */
function tronconsCommuns(chemins: Point[][]): { de: Point; a: Point }[] {
  const communs: { de: Point; a: Point }[] = []
  const premier = chemins[0]
  for (let i = 0; i < premier.length - 1; i += 1) {
    const de = premier[i]
    if (!chemins.every((chemin) => chemin.length > i + 1 && Math.hypot(chemin[i].x - de.x, chemin[i].y - de.y) < 0.5)) break
    const longueur = Math.hypot(premier[i + 1].x - de.x, premier[i + 1].y - de.y)
    if (longueur < 0.5) break
    const ux = (premier[i + 1].x - de.x) / longueur
    const uy = (premier[i + 1].y - de.y) / longueur
    // Jusqu'où tous vont du même pas : la branche la plus courte arrête le tronc.
    let partage = Infinity
    let ensemble = true
    for (const chemin of chemins) {
      const vx = chemin[i + 1].x - de.x
      const vy = chemin[i + 1].y - de.y
      const avance = vx * ux + vy * uy
      if (avance < 0.5 || Math.abs(vx * uy - vy * ux) > 0.5) partage = 0
      else partage = Math.min(partage, avance)
      if (Math.abs(avance - longueur) > 0.5) ensemble = false
    }
    if (partage > 0.5) communs.push({ de, a: { x: de.x + ux * partage, y: de.y + uy * partage } })
    if (!ensemble || partage <= 0.5) break
  }
  return communs
}

/** Largeur de ce qu'un équipement montre : sa silhouette, plus étroite que son cadre d'accroche. */
function largeurFigure(node: DisplayNode, largeurBoite: number): number {
  // Un bloc replié empile trois figures décalées : il occupe tout son cadre.
  const demi = node.group ? undefined : demiAccroche(node.kind, 'TB')
  return demi === undefined ? largeurBoite : Math.min(largeurBoite, (demi + 2) * 2)
}

/**
 * Ce qui est écrit sous une silhouette : le nom, et selon l'affichage une ou deux lignes de
 * détail. L'obstacle a la taille de ce texte — un nom court laisse de la place de part et
 * d'autre, que l'étiquette d'une liaison voisine peut prendre.
 */
function blocDuNom(node: DisplayNode, hauteurBoite: number, textes: { details: string; context: string }): Rect {
  const lignes = node.group
    ? [22 * 7.6, 28 * 5.6, 23 * 5.6]
    : [
        Math.min(22, node.name.length) * 7.6,
        ...(textes.details ? [Math.min(28, textes.details.length) * 5.6] : []),
        ...(textes.context ? [Math.min(26, textes.context.length) * 5.6] : []),
      ]
  const hauteur = lignes.length * 12 + 6
  return {
    x: node.x,
    y: node.y + hauteurBoite / 2 + 2 + hauteur / 2,
    width: Math.max(40, Math.min(122, Math.max(...lignes) + 8)),
    height: hauteur,
    poids: POIDS_TEXTE,
  }
}

/** La pastille de rôle (ACTIF, A/A…) dépasse du coin d'une silhouette : une étiquette l'évite. */
function pastilleDeRole(node: DisplayNode, largeurBoite: number, hauteurBoite: number): Rect[] {
  const role = node.role && node.role !== 'standalone' ? ROLES[node.role] : undefined
  if (!role) return []
  const largeur = role.badge.length * 6 + 12
  return [{ x: node.x + largeurBoite / 2 + 8 - largeur / 2, y: node.y - hauteurBoite / 2 + 1, width: largeur, height: 14, poids: POIDS_TEXTE }]
}

/** Ce que le tracé d'ensemble dit de lui-même : ce qu'il n'a pas su séparer ou contourner. */
interface BilanTrace {
  restantes: number
  traversees: number
  echecs: number
  routeur: Routeur
}

interface DragState {
  pointerId: number
  startX: number
  startY: number
  origins: Record<string, { x: number; y: number }>
  /** L'équipement saisi : c'est lui qui s'aligne sur la grille, le reste du groupe le suit. */
  prise: string
  /**
   * Alt + glisser : la copie n'est créée qu'au premier vrai déplacement. Un Alt+clic qui ne
   * bouge pas ne doit pas laisser un doublon posé sur l'original.
   */
  aDupliquer?: boolean
}

/**
 * Glissement d'un agrégat : l'anneau coulisse le long du faisceau, l'étiquette se pose
 * librement. Les deux gestes partagent le même état, distingués par la partie saisie.
 */
interface LagDragState {
  pointerId: number
  ids: string[]
  partie: 'anneau' | 'etiquette'
  /** Point de départ, en coordonnées du schéma. */
  depart: { x: number; y: number }
  /** Centre de l'ovale au moment de la prise. */
  centre: { x: number; y: number }
  /** Direction du faisceau, pour projeter le glissement de l'anneau. */
  axe: { x: number; y: number }
  glissementInitial: number
}

/** Déplacement d'un point de passage de liaison (ou création par tirage du trait). */
interface LinkDragState {
  pointerId: number
  linkId: string
  index: number
  /** Vrai tant que le point n'est pas encore créé : il naîtra au premier mouvement. */
  pending: boolean
  startX: number
  startY: number
}

/** Déplacement d'une extrémité de liaison vers un équipement (et un point de sa boîte). */
interface EndpointDragState {
  pointerId: number
  linkId: string
  end: 'a' | 'b'
}

/** Glissement d'une étiquette de liaison. */
interface LabelDragState {
  pointerId: number
  linkId: string
  which: 'mid' | 'a' | 'b'
  anchor: { x: number; y: number }
}

/** Écart entre deux couloirs voisins quand des liaisons doivent être séparées. */
const LANE_STEP = 12
/** Couleur du fond du plan : le liseré des titres posés sur un bord de cadre. */
const FOND_DU_PLAN = '#f8fafc'

interface PanState {
  pointerId: number
  startX: number
  startY: number
  tx: number
  ty: number
}

export function Canvas({ svgRef }: { svgRef: React.RefObject<SVGSVGElement | null> }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const panRef = useRef<PanState | null>(null)
  const linkDragRef = useRef<LinkDragState | null>(null)
  const endpointDragRef = useRef<EndpointDragState | null>(null)
  const labelDragRef = useRef<LabelDragState | null>(null)
  const lagDragRef = useRef<LagDragState | null>(null)
  /**
   * Un équipement ou un point de passage est en train d'être glissé. Les tracés d'ensemble ne
   * retracent alors que les liaisons touchées, à partir du dernier plan complet ; au relâcher,
   * le plan entier est retracé.
   */
  const [enGeste, setEnGeste] = useState(false)
  /** Avance quand le plan complet, refait à côté, est arrivé : le tracé est alors redemandé. */
  const [planRecu, setPlanRecu] = useState(0)
  /** Point d'accroche choisi sur l'équipement de départ, en mode « Relier ». */
  const connectAttachRef = useRef<Attach | null>(null)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  /**
   * Sélection au lasso : Maj + glisser sur le fond. Le fond seul déplace la vue — c'est le
   * geste le plus fréquent — d'où la touche Maj, qui veut déjà dire « ajouter à la sélection ».
   */
  const lassoRef = useRef<{ pointerId: number; depart: { x: number; y: number } } | null>(null)
  const [lasso, setLasso] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null,
  )
  /** Boîte survolée pendant qu'on pose une accroche, et repère retenu : c'est l'aide visuelle. */
  const [accroche, setAccroche] = useState<{ nodeId: string; attach: Attach } | null>(null)
  /**
   * Renommage sur le schéma : couche, site, zone ou grappe. Le champ est posé en HTML par
   * dessus le plan — un champ de saisie dans du SVG ne se comporte pas pareil d'un navigateur
   * à l'autre.
   */
  const [edition, setEdition] = useState<{
    type: 'layer' | 'site' | 'zone' | 'cluster' | 'annotation' | 'agregat'
    cle: string
    valeur: string
    x: number
    y: number
  } | null>(null)
  /** Le second clic d'un double-clic vole le focus au champ à peine affiché : on l'ignore. */
  const editionFraiche = useRef(false)
  /** Glissement d'une annotation : déplacement, redimensionnement ou bout de flèche. */
  const annotationDragRef = useRef<{
    pointerId: number
    id: string
    poignee: 'deplacer' | 'taille' | 'depart' | 'arrivee'
    depart: { x: number; y: number }
    origine: { x: number; y: number; w: number; h: number }
  } | null>(null)
  const layerDragRef = useRef<{
    pointerId: number
    rang: number
    bord: 'deplacer' | 'debut' | 'fin' | 'marge'
    depart: { x: number; y: number }
    cadre: { x: number; y: number; width: number; height: number; centreX: number; centreY: number }
    padDepart: number
  } | null>(null)
  /** Liaison survolée et position du pointeur : c'est ce que l'info-bulle affiche. */
  const [hovered, setHovered] = useState<{ link: NetLink; x: number; y: number } | null>(null)
  /** Équipement survolé : même mécanique que pour les liaisons, même délai. */
  const [hoveredNode, setHoveredNode] = useState<{ node: DisplayNode; x: number; y: number } | null>(null)
  const nodeHoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const document_ = useDiagram((s) => s.diagram)
  const vueLogique = useDiagram((s) => s.vueLogique)
  const layout = useDiagram((s) => s.layout)
  const vlanFocus = useDiagram((s) => s.vlanFocus)
  const vlanPropagation = useDiagram((s) => s.vlanPropagation)
  const view = useDiagram((s) => s.view)
  const mode = useDiagram((s) => s.mode)
  const connectFrom = useDiagram((s) => s.connectFrom)
  const selectedNodes = useDiagram((s) => s.selectedNodes)
  const selectedLinks = useDiagram((s) => s.selectedLinks)
  const projecteurLiens = useDiagram((s) => s.projecteurLiens)
  const selectedAnnotations = useDiagram((s) => s.selectedAnnotations)
  const snap = useDiagram((s) => s.snap)
  const showGrid = useDiagram((s) => s.showGrid)
  const fond = recetteFond(useDiagram((s) => s.fond))
  const showZones = useDiagram((s) => s.showZones)
  const showSites = useDiagram((s) => s.showSites)
  const showClusters = useDiagram((s) => s.showClusters)
  const showFamilies = useDiagram((s) => s.showFamilies)
  const showAudit = useDiagram((s) => s.showAudit)
  const showLayerLabels = useDiagram((s) => s.showLayerLabels)
  const showIp = useDiagram((s) => s.showIp)
  const apparence = useDiagram((s) => s.apparence)
  // Ce qu'on vise à la souris : la carte, ou la silhouette (voir empreinte.ts).
  const boite = boiteAccroche()
  const showVlans = useDiagram((s) => s.showVlans)
  const showSpeeds = useDiagram((s) => s.showSpeeds)
  // Le filtre des étiquettes, tel que les trois cases le décrivent.
  const filtreEtiquettes = useMemo(
    () => ({ ip: showIp, vlans: showVlans, debits: showSpeeds }),
    [showIp, showVlans, showSpeeds],
  )
  const linkStyle = useDiagram((s) => s.linkStyle)
  const rendu = useDiagram((s) => s.rendu)
  const canvasSize = useDiagram((s) => s.canvasSize)
  /** Schéma verrouillé : lecture seule. Étiquettes verrouillées : elles ne se déplacent plus. */
  const verrouille = useDiagram((s) => s.diagram.locked === true)
  const panel = useDiagram((s) => s.panel)
  // Le catalogue et les logos constructeurs arrivent après le premier rendu : s'abonner à leur
  // compteur de révision suffit à repeindre le plan quand ils sont là.
  const catalogRevision = useDiagram((s) => s.catalogRevision)
  const pannes = useDiagram((s) => s.pannes)
  const labelsLocked = useDiagram((s) => s.diagram.labelsLocked === true)
  const showHops = useDiagram((s) => s.showHops)
  const spreadLinks = useDiagram((s) => s.spreadLinks)
  const showLegend = useDiagram((s) => s.showLegend)
  const viewMode = useDiagram((s) => s.viewMode)
  const direction = useDiagram((s) => s.layout.direction)

  const collapsed = useDiagram((s) => s.collapsed)
  const detail = useDiagram((s) => s.detail)
  const showLags = useDiagram((s) => s.showLags)
  const showInterco = useDiagram((s) => s.showInterco)
  const osi = useDiagram((s) => s.osi)
  const strictOsi = useDiagram((s) => s.strictOsi)
  const minimapOpen = useDiagram((s) => s.minimapOpen)

  /**
   * Le plan de travail n'affiche pas le schéma brut mais sa version dérivée : niveau de
   * détail appliqué et blocs repliés remplacés par un équipement unique. Le modèle, lui,
   * n'est jamais modifié.
   */
  /*
    Les vues « rails VLAN » et « domaines de diffusion » ne sont pas des filtres : ce sont des
    projections du document, recalculées à partir de lui. On les dessine avec la même
    machinerie — couches, cadres, liaisons — mais elles sont en lecture seule : ce qu'on y
    voit n'existe pas dans le document.
  */
  const projection = viewMode === 'logique'
  const diagram = useMemo(
    () => (projection ? projectionLogique(document_, vueLogique, layout, vlanPropagation) : document_),
    [document_, projection, vueLogique, layout, vlanPropagation],
  )

  /*
    L'écart entre le plan physique et le plan logique, dit en une ligne.

    Les VLAN d'interconnexion existent bel et bien sur le câblage — ils sont autorisés sur des
    trunks, ils se voient en vue physique — mais ils ne portent aucun utilisateur. Le plan de
    routage les traite donc autrement : la synchronisation disparaît, le transit devient une
    adjacence. Encore faut-il le dire, sinon on cherche un VLAN qu'on ne trouve plus.
  */
  /*
    Nature des VLAN du schéma affiché. Sur une projection, les VLAN d'interconnexion ont déjà
    été écartés ou transformés : le liseré n'a plus rien à y marquer.
  */
  const usagesAffiches = useMemo(
    () => (projection || !showInterco ? new Map<string, UsageVlan>() : usagesVlans(diagram, vlanPropagation)),
    [projection, showInterco, diagram, vlanPropagation],
  )

  const ecartLogique = useMemo(() => {
    if (!projection) return ''
    const usages = usagesVlans(document_, vlanPropagation)
    const synchro = [...usages.entries()].filter(([, usage]) => usage === 'synchro').map(([id]) => id)
    const transit = [...usages.entries()].filter(([, usage]) => usage === 'transit').map(([id]) => id)
    const morceaux: string[] = []
    if (vueLogique === 'routage') {
      if (synchro.length > 0) {
        morceaux.push(`VLAN ${synchro.join(', ')} : synchronisation de grappe, non routée — absente de cette vue`)
      }
      if (transit.length > 0) {
        morceaux.push(`VLAN ${transit.join(', ')} : transit, tracé comme adjacence et non comme réseau desservi`)
      }
    } else if (synchro.length + transit.length > 0) {
      morceaux.push(
        `${synchro.length + transit.length} VLAN d’interconnexion, regroupés en bas : ils ne portent aucun utilisateur`,
      )
    }
    return morceaux.join(' · ')
  }, [projection, document_, vueLogique, vlanPropagation])
  const locked = verrouille || projection

  const display = useMemo(
    // Une projection est déjà la lecture demandée : lui appliquer en plus le filtre de
    // couche la viderait de la moitié de son contenu.
    () =>
      deriveDiagram(diagram, {
        collapsed,
        detail,
        direction,
        osi: projection ? 'all' : osi,
        strictOsi: projection ? false : strictOsi,
      }),
    [diagram, collapsed, detail, direction, osi, projection, strictOsi],
  )

  /*
    Projecteur VLAN : on n'enlève rien du plan, on éteint ce qui ne porte pas le VLAN
    regardé. C'est la lecture de dépannage — « par où passe le 20 ? » — et elle garde le
    contexte, contrairement à un filtre.
  */
  const eteints = useMemo(() => {
    if (!vlanFocus) return null
    const { nodes, links } = porteurs(diagram, vlanFocus, vlanPropagation)
    return {
      nodes: new Set(display.nodes.filter((node) => !nodes.has(node.id)).map((node) => node.id)),
      links: new Set(display.links.filter((link) => !links.has(link.id)).map((link) => link.id)),
    }
  }, [diagram, display.links, display.nodes, vlanFocus, vlanPropagation])

  const nodeById = useMemo(() => new Map(display.nodes.map((n) => [n.id, n])), [display.nodes])

  /** Un bloc replié représente plusieurs équipements réels : on agit sur ses membres. */
  const realIds = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const node of display.nodes) {
      map.set(node.id, node.group ? groupMembers(diagram, node.group.key).map((n) => n.id) : [node.id])
    }
    return map
  }, [display.nodes, diagram])

  /** Conversion écran → coordonnées du schéma. */
  const toDiagram = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return {
        x: (clientX - rect.left - view.tx) / view.zoom,
        y: (clientY - rect.top - view.ty) / view.zoom,
      }
    },
    [view.tx, view.ty, view.zoom],
  )

  useEffect(() => {
    setDiagramSvg(svgRef.current)
    return () => setDiagramSvg(null)
  }, [svgRef])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      useDiagram.getState().setCanvasSize(element.clientWidth, element.clientHeight)
    })
    observer.observe(element)
    useDiagram.getState().setCanvasSize(element.clientWidth, element.clientHeight)
    return () => observer.disconnect()
  }, [])

  // Molette : zoom centré sur le pointeur (avec Ctrl ou non, comme dans les outils de dessin).
  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const factor = Math.exp(-event.deltaY * 0.0015)
      useDiagram.getState().zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const onNodePointerDown = (event: React.PointerEvent<SVGGElement>, node: DisplayNode) => {
    event.stopPropagation()
    const store = useDiagram.getState()

    // Analyse d'impact : le clic déclare une panne. Le schéma n'est pas modifié.
    if (panel === 'impact' && !node.group) {
      store.togglePanne('node', node.id)
      return
    }
    // Schéma verrouillé : on peut encore sélectionner pour consulter la fiche, pas déplacer.
    if (locked) {
      store.select({ nodes: node.group ? [] : [node.id] })
      return
    }

    if (mode === 'connect') {
      // Cliquer près d'un bord fixe le point d'accroche de ce côté ; cliquer au centre
      // laisse l'accroche se calculer, comme avant.
      const point = toDiagram(event.clientX, event.clientY)
      const attach = edgeAttach(node, point, event.altKey)
      if (!connectFrom) {
        connectAttachRef.current = attach
        store.setConnectFrom(node.id)
        store.select({ nodes: [node.id] })
      } else if (connectFrom === node.id) {
        connectAttachRef.current = null
        store.setConnectFrom(null)
      } else {
        store.addLink(connectFrom, node.id, {
          attachA: connectAttachRef.current ?? undefined,
          attachB: attach ?? undefined,
        })
        connectAttachRef.current = null
        store.setConnectFrom(null)
      }
      return
    }

    const additive = event.shiftKey
    const own = realIds.get(node.id) ?? [node.id]
    const alreadySelected = own.every((id) => selectedNodes.includes(id))
    const ids = additive
      ? alreadySelected
        ? selectedNodes.filter((id) => !own.includes(id))
        : [...new Set([...selectedNodes, ...own])]
      : alreadySelected
        ? selectedNodes
        : own
    store.select({ nodes: ids })
    if (ids.length === 0) return

    /*
      Alt + glisser : on emporte une copie et on laisse l'original en place. C'est le geste
      de tous les éditeurs de schéma, et celui qui évite de rouvrir un dialogue pour répéter
      une baie, une salle ou un bloc d'agence de plus. La copie n'est créée qu'au premier
      déplacement réel — voir `aDupliquer` plus bas.
    */
    const aDupliquer = event.altKey
    if (!aDupliquer) store.pushHistory()

    const origins: Record<string, { x: number; y: number }> = {}
    for (const id of ids) {
      const target = store.diagram.nodes.find((n) => n.id === id)
      if (target) origins[id] = { x: target.x, y: target.y }
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origins,
      prise: node.id,
      aDupliquer,
    }
    ;(event.currentTarget as SVGGElement).setPointerCapture?.(event.pointerId)
  }

  /** Une liaison de la vue dérivée (blocs repliés) n'est pas modifiable telle quelle. */
  const isRealLink = (id: string) => diagram.links.some((link) => link.id === id)

  const onLinkPointerDown = (
    event: React.PointerEvent<SVGPathElement>,
    link: NetLink,
    geometry: LinkGeometry,
  ) => {
    event.stopPropagation()
    const store = useDiagram.getState()

    // Analyse d'impact : cliquer une liaison la débranche, le temps de la simulation.
    if (panel === 'impact' && isRealLink(link.id)) {
      store.togglePanne('link', link.id)
      return
    }

    // Un faisceau se prend d'un bloc : tous ses brins sont sélectionnés, et l'inspecteur
    // les montre un par un.
    const brins = regroupes?.brins.get(link.id)
    if (brins && brins.length > 1) {
      store.select({ links: brins.map((brin) => brin.id) }, event.shiftKey)
      return
    }

    store.select({ links: [link.id] }, event.shiftKey)
    if (locked || !isRealLink(link.id) || event.shiftKey) return

    // Tirer le trait lui-même pose un point de passage à cet endroit : c'est le geste
    // attendu quand on veut « faire passer la liaison par là ».
    const point = toDiagram(event.clientX, event.clientY)
    linkDragRef.current = {
      pointerId: event.pointerId,
      linkId: link.id,
      index: insertIndexAt(geometry, point),
      pending: true,
      startX: event.clientX,
      startY: event.clientY,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const beginWaypointDrag = (
    event: React.PointerEvent<SVGCircleElement>,
    link: NetLink,
    index: number,
    insert: boolean,
    point?: { x: number; y: number },
  ) => {
    event.stopPropagation()
    if (locked || !isRealLink(link.id)) return
    const store = useDiagram.getState()
    store.select({ links: [link.id] })
    store.pushHistory()
    if (insert && point) {
      const waypoints = [...(link.waypoints ?? [])]
      waypoints.splice(index, 0, point)
      store.setLinkWaypoints(link.id, waypoints)
    }
    linkDragRef.current = {
      pointerId: event.pointerId,
      linkId: link.id,
      index,
      pending: false,
      startX: event.clientX,
      startY: event.clientY,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  /**
   * Équipement réel sous le pointeur. Les blocs repliés sont ignorés : ils représentent
   * plusieurs équipements, on ne saurait pas auquel accrocher la liaison.
   */
  /**
   * Accroche déduite d'un clic sur un équipement : seulement si le clic tombe dans la bande
   * proche du bord, là où l'on désigne visiblement un point de branchement précis.
   */
  const edgeAttach = (
    node: { x: number; y: number },
    point: { x: number; y: number },
    libre = false,
  ): Attach | null => {
    // Zone morte au centre : cliquer sur le nom ou l'icône laisse l'accroche se calculer toute
    // seule, comme avant. Partout ailleurs, on désigne un point précis.
    const margin = apparence === 'symboles' ? 12 : 20
    const nearEdge =
      Math.abs(point.x - node.x) > boite.w / 2 - margin || Math.abs(point.y - node.y) > boite.h / 2 - margin
    return nearEdge ? snapAttach(node, point, libre) : null
  }

  /**
   * Équipement sous le pointeur. `marge` élargit la zone : en tirant une extrémité, on vise le
   * bord d'une boîte, et le pointeur déborde forcément un peu.
   */
  const nodeAt = (point: { x: number; y: number }, marge = 0) => {
    for (let i = display.nodes.length - 1; i >= 0; i -= 1) {
      const node = display.nodes[i]
      if (node.group) continue
      if (
        Math.abs(point.x - node.x) <= boite.w / 2 + marge &&
        Math.abs(point.y - node.y) <= boite.h / 2 + marge
      ) {
        return node
      }
    }
    return null
  }

  const beginEndpointDrag = (event: React.PointerEvent<SVGRectElement>, link: NetLink, end: 'a' | 'b') => {
    event.stopPropagation()
    if (locked || !isRealLink(link.id)) return
    const store = useDiagram.getState()
    store.select({ links: [link.id] })
    store.pushHistory()
    endpointDragRef.current = { pointerId: event.pointerId, linkId: link.id, end }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const removeWaypoint = (link: NetLink, index: number) => {
    if (locked || !isRealLink(link.id)) return
    const store = useDiagram.getState()
    store.pushHistory()
    store.setLinkWaypoints(
      link.id,
      (link.waypoints ?? []).filter((_, position) => position !== index),
    )
  }

  const onBackgroundPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    const store = useDiagram.getState()
    if (mode === 'connect' && connectFrom) store.setConnectFrom(null)

    if (event.shiftKey && mode === 'select') {
      const depart = toDiagram(event.clientX, event.clientY)
      lassoRef.current = { pointerId: event.pointerId, depart }
      setLasso({ x: depart.x, y: depart.y, width: 0, height: 0 })
      event.currentTarget.setPointerCapture?.(event.pointerId)
      return
    }

    if (!event.shiftKey) store.clearSelection()
    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      tx: view.tx,
      ty: view.ty,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    // Mémorisé pour le collage : Ctrl+V pose le bloc là où l'on regarde.
    const survol = toDiagram(event.clientX, event.clientY)
    noterPointeur(survol.x, survol.y)
    if (mode === 'connect') {
      const point = toDiagram(event.clientX, event.clientY)
      if (connectFrom) setCursor(point)
      // Survol en mode Relier : on montre où la liaison se branchera si l'on clique ici.
      const survole = nodeAt(point)
      if (survole && !endpointDragRef.current) {
        const attach = edgeAttach(survole, point, event.altKey)
        setAccroche(attach ? { nodeId: survole.id, attach } : { nodeId: survole.id, attach: { dx: 0, dy: 0 } })
      } else if (!endpointDragRef.current) {
        setAccroche(null)
      }
    }

    const lagDrag = lagDragRef.current
    if (lagDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      const store = useDiagram.getState()
      if (lagDrag.partie === 'etiquette') {
        store.setLagPlacement(lagDrag.ids, {
          offset: {
            dx: Math.round(point.x - lagDrag.centre.x),
            dy: Math.round(point.y - lagDrag.centre.y),
          },
        })
      } else {
        // Projection sur l'axe du faisceau : l'anneau reste sur les câbles.
        const dx = point.x - lagDrag.depart.x
        const dy = point.y - lagDrag.depart.y
        const long = dx * lagDrag.axe.x + dy * lagDrag.axe.y
        store.setLagPlacement(lagDrag.ids, {
          shift: Math.round(lagDrag.glissementInitial + long),
        })
      }
      return
    }

    const labelDrag = labelDragRef.current
    if (labelDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      useDiagram.getState().setLabelOffset(labelDrag.linkId, labelDrag.which, {
        dx: Math.round(point.x - labelDrag.anchor.x),
        dy: Math.round(point.y - labelDrag.anchor.y),
      })
      return
    }

    const annotationDrag = annotationDragRef.current
    if (annotationDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      const dx = point.x - annotationDrag.depart.x
      const dy = point.y - annotationDrag.depart.y
      const origine = annotationDrag.origine
      const store = useDiagram.getState()
      if (annotationDrag.poignee === 'deplacer') {
        store.updateAnnotation(annotationDrag.id, {
          x: Math.round(origine.x + dx),
          y: Math.round(origine.y + dy),
        })
      } else if (annotationDrag.poignee === 'taille') {
        store.updateAnnotation(annotationDrag.id, {
          w: Math.max(60, Math.round(origine.w + dx)),
          h: Math.max(36, Math.round(origine.h + dy)),
        })
      } else if (annotationDrag.poignee === 'depart') {
        // Le départ bouge, la pointe reste : on compense sur la taille.
        store.updateAnnotation(annotationDrag.id, {
          x: Math.round(origine.x + dx),
          y: Math.round(origine.y + dy),
          w: Math.round(origine.w - dx),
          h: Math.round(origine.h - dy),
        })
      } else {
        store.updateAnnotation(annotationDrag.id, {
          w: Math.round(origine.w + dx),
          h: Math.round(origine.h + dy),
        })
      }
      return
    }

    const layerDrag = layerDragRef.current
    if (layerDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      const dx = point.x - layerDrag.depart.x
      const dy = point.y - layerDrag.depart.y
      const store = useDiagram.getState()
      const long = direction === 'TB' ? 'x' : 'y'

      if (layerDrag.bord === 'deplacer') {
        store.moveLayer(layerDrag.rang, dx, dy)
        layerDrag.depart = point
      } else if (layerDrag.bord === 'marge') {
        // Bord en travers : la marge du cadre, sans toucher aux équipements.
        const sens = direction === 'TB' ? dy : dx
        store.setLayerPad(layerDrag.rang, layerDrag.padDepart + (point.y < layerDrag.cadre.centreY ? -sens : sens))
      } else {
        // Bord long : on étale ou resserre la couche autour du bord opposé.
        const demi = (direction === 'TB' ? layerDrag.cadre.width : layerDrag.cadre.height) / 2
        const deplacement = long === 'x' ? dx : dy
        const signe = layerDrag.bord === 'fin' ? 1 : -1
        const facteur = demi > 10 ? Math.max(0.25, (demi + signe * deplacement) / demi) : 1
        const ancre = direction === 'TB' ? layerDrag.cadre.centreX : layerDrag.cadre.centreY
        store.spreadLayer(layerDrag.rang, facteur, ancre, long)
        layerDrag.depart = point
        layerDrag.cadre = {
          ...layerDrag.cadre,
          width: direction === 'TB' ? demi * 2 * facteur : layerDrag.cadre.width,
          height: direction === 'TB' ? layerDrag.cadre.height : demi * 2 * facteur,
        }
      }
      return
    }

    const endpointDrag = endpointDragRef.current
    if (endpointDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      const target = nodeAt(point, 26)
      if (target) {
        const attach = snapAttach(target, point, event.altKey)
        setAccroche({ nodeId: target.id, attach })
        useDiagram.getState().attachLink(endpointDrag.linkId, endpointDrag.end, target.id, attach)
      } else {
        setAccroche(null)
      }
      return
    }

    const linkDrag = linkDragRef.current
    if (linkDrag) {
      const moved = Math.hypot(event.clientX - linkDrag.startX, event.clientY - linkDrag.startY)
      if (linkDrag.pending && moved < 4) return
      const store = useDiagram.getState()
      const link = store.diagram.links.find((item) => item.id === linkDrag.linkId)
      if (!link) return
      const raw = toDiagram(event.clientX, event.clientY)
      const point = snap
        ? { x: Math.round(raw.x / GRID) * GRID, y: Math.round(raw.y / GRID) * GRID }
        : { x: Math.round(raw.x), y: Math.round(raw.y) }
      const waypoints = [...(link.waypoints ?? [])]
      if (linkDrag.pending) {
        store.pushHistory()
        waypoints.splice(linkDrag.index, 0, point)
        linkDragRef.current = { ...linkDrag, pending: false }
      } else {
        waypoints[linkDrag.index] = point
      }
      setEnGeste(true)
      store.setLinkWaypoints(link.id, waypoints)
      return
    }

    const drag = dragRef.current
    if (drag) {
      const dx = (event.clientX - drag.startX) / view.zoom
      const dy = (event.clientY - drag.startY) / view.zoom
      // Le geste devient une duplication dès qu'il dépasse le simple clic.
      if (drag.aDupliquer && Math.abs(dx) + Math.abs(dy) > 3) {
        const copies = useDiagram.getState().duplicateSelection({ dx: 0, dy: 0 })
        drag.aDupliquer = false
        if (copies.length > 0) {
          const nodes = useDiagram.getState().diagram.nodes
          const origines: Record<string, { x: number; y: number }> = {}
          for (const id of copies) {
            const clone = nodes.find((node) => node.id === id)
            if (clone) origines[id] = { x: clone.x, y: clone.y }
          }
          drag.origins = origines
          useDiagram.getState().notify('Copie en cours de déplacement — relâchez pour la poser.')
        }
      }
      /*
        Le groupe se déplace d'un bloc : l'équipement saisi s'aligne sur la grille, les autres
        gardent leur place par rapport à lui. Alignés un par un, ils se décalaient les uns des
        autres de quelques points à chaque déplacement — un plan rangé se dérangeait un peu, et
        toutes les liaisons du groupe étaient à retracer à chaque pas de la souris.
      */
      const repere = drag.origins[drag.prise] ?? Object.values(drag.origins)[0]
      const aligne = (valeur: number) => (snap ? Math.round(valeur / GRID) * GRID : Math.round(valeur))
      const pasX = repere ? aligne(repere.x + dx) - repere.x : Math.round(dx)
      const pasY = repere ? aligne(repere.y + dy) - repere.y : Math.round(dy)
      const positions: Record<string, { x: number; y: number }> = {}
      for (const [id, origin] of Object.entries(drag.origins)) positions[id] = { x: origin.x + pasX, y: origin.y + pasY }
      setEnGeste(true)
      useDiagram.getState().setNodePositions(positions)
      return
    }

    const lassoDrag = lassoRef.current
    if (lassoDrag) {
      const point = toDiagram(event.clientX, event.clientY)
      setLasso({
        x: Math.min(lassoDrag.depart.x, point.x),
        y: Math.min(lassoDrag.depart.y, point.y),
        width: Math.abs(point.x - lassoDrag.depart.x),
        height: Math.abs(point.y - lassoDrag.depart.y),
      })
      return
    }

    const pan = panRef.current
    if (pan) {
      useDiagram.getState().setView({
        tx: pan.tx + (event.clientX - pan.startX),
        ty: pan.ty + (event.clientY - pan.startY),
      })
    }
  }

  const endGesture = () => {
    // Fin du lasso : tout ce que le rectangle touche entre dans la sélection.
    if (lassoRef.current && lasso) {
      const dedans = (x: number, y: number, w: number, h: number) =>
        x + w >= lasso.x && x <= lasso.x + lasso.width && y + h >= lasso.y && y <= lasso.y + lasso.height
      const noeuds = display.nodes
        .filter((node) => dedans(node.x - NODE_W / 2, node.y - NODE_H / 2, NODE_W, NODE_H))
        .flatMap((node) => realIds.get(node.id) ?? [node.id])
      const annotations = (diagram.annotations ?? [])
        .filter((annotation) =>
          dedans(
            Math.min(annotation.x, annotation.x + annotation.w),
            Math.min(annotation.y, annotation.y + annotation.h),
            Math.abs(annotation.w),
            Math.abs(annotation.h),
          ),
        )
        .map((annotation) => annotation.id)
      // Un simple Maj+clic sans glisser ne doit pas vider la sélection en cours.
      if (lasso.width > 3 || lasso.height > 3) {
        useDiagram.getState().select({ nodes: noeuds, annotations })
      }
    }
    lassoRef.current = null
    setLasso(null)
    dragRef.current = null
    annotationDragRef.current = null
    panRef.current = null
    linkDragRef.current = null
    endpointDragRef.current = null
    labelDragRef.current = null
    lagDragRef.current = null
    layerDragRef.current = null
    setAccroche(null)
    setEnGeste(false)
    clearTimeout(nodeHoverTimer.current)
    setHoveredNode(null)
  }

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (locked) {
      useDiagram.getState().notify('Schéma verrouillé : déverrouillez-le pour le modifier.')
      return
    }

    // Un fichier lâché sur le plan de travail est un schéma à ouvrir (projet ou draw.io).
    const file = event.dataTransfer.files?.[0]
    if (file) {
      void readProjectFile(file)
        .then(({ classeur, warnings }) => {
          const store = useDiagram.getState()
          store.loadClasseur(classeur)
          const equipements = classeur.pages.reduce((total, page) => total + page.nodes.length, 0)
          store.notify(
            `« ${file.name} » chargé : ${equipements} équipement(s), ${classeur.pages.length} page(s).` +
              (warnings.length > 0 ? ` ${warnings[0]}` : ''),
          )
        })
        .catch((error: unknown) =>
          useDiagram.getState().notify(error instanceof Error ? error.message : 'Fichier illisible.'),
        )
      return
    }

    const kind = event.dataTransfer.getData(DRAG_MIME) as DeviceKind
    if (!kind) return
    const point = toDiagram(event.clientX, event.clientY)
    const x = snap ? Math.round(point.x / GRID) * GRID : Math.round(point.x)
    const y = snap ? Math.round(point.y / GRID) * GRID : Math.round(point.y)
    useDiagram.getState().addNode(kind, x, y)
  }

  const report = useAudit()
  const flagged = useMemo(() => {
    if (!showAudit) return new Set<string>()
    return new Set(report.findings.filter((f) => f.severity === 'critique').flatMap((f) => f.nodeIds))
  }, [report, showAudit])

  /** Adresse virtuelle portée par chaque grappe, affichée sur son cadre. */
  const clusterVips = useMemo(() => {
    const map = new Map<string, string>()
    for (const node of diagram.nodes) {
      const cluster = node.cluster?.trim()
      const vip = node.vip?.trim()
      if (cluster && vip && !map.has(cluster)) map.set(cluster, vip)
    }
    return map
  }, [diagram.nodes])

  // Les cadres de groupe ne s'appuient que sur les équipements réellement affichés :
  // un groupe replié est déjà représenté par son bloc, inutile de l'encadrer.
  /*
    Ces cinq valeurs alimentent la scène mémoïsée : recalculées à chaque rendu, elles
    n'étaient jamais identiques d'une fois sur l'autre et suffisaient à en annuler l'effet.
    Un tableau vide littéral est déjà un objet neuf.
  */
  const framed = useMemo(() => display.nodes.filter((node) => !node.group), [display.nodes])
  const bounds = useMemo(() => diagramBounds(display.nodes), [display.nodes])

  /*
    Le schéma tient-il dans le champ visible ? C'est la seule question qui décide d'afficher
    la minicarte. On garde une marge de 5 % : sans elle, la vignette clignoterait à chaque
    coup de molette autour du point d'équilibre.
  */
  const deborde = useMemo(() => {
    if (display.nodes.length < 8) return false
    const largeur = bounds.maxX - bounds.minX + NODE_W
    const hauteur = bounds.maxY - bounds.minY + NODE_H
    return (
      largeur * view.zoom > canvasSize.width * 1.05 || hauteur * view.zoom > canvasSize.height * 1.05
    )
  }, [bounds, canvasSize.height, canvasSize.width, display.nodes.length, view.zoom])
  const bands = useMemo(
    () => (showLayerLabels ? layerBands(display.nodes, direction, diagram.layerNames) : []),
    [showLayerLabels, display.nodes, direction, diagram.layerNames],
  )

  /*
    Un rail par couche colorée : c'est la vue « plan VLAN ». Le trait passe au milieu de la
    rangée, et chaque équipement s'y raccroche par un court ergot — comme on dessine un
    segment depuis toujours.
  */
  const rails = useMemo(() => {
    const couleurs = diagram.layerColors
    if (!couleurs) return []
    const parRang = new Map<number, DisplayNode[]>()
    for (const node of display.nodes) {
      const rang = rankOf(node.kind, node.rank)
      const liste = parRang.get(rang)
      if (liste) liste.push(node)
      else parRang.set(rang, [node])
    }
    return [...parRang.entries()]
      .filter(([rang]) => couleurs[String(rang)])
      .map(([rang, membres]) => {
        const principal =
          membres.reduce((somme, node) => somme + (direction === 'TB' ? node.y : node.x), 0) /
          membres.length
        return {
          rank: rang,
          couleur: couleurs[String(rang)],
          main: direction === 'TB' ? principal - NODE_H / 2 - 18 : principal - NODE_W / 2 - 24,
          attaches: membres.map((node) => ({ x: node.x, y: node.y - NODE_H / 2 })),
        }
      })
  }, [diagram.layerColors, direction, display.nodes])

  /**
   * Cadres de couche : le rectangle qui entoure les équipements d'un même rang. Il n'existait
   * que comme étiquette en marge ; on le dessine pour pouvoir le saisir — le déplacer emmène
   * la couche, l'étirer étale ses équipements, ses bords longs règlent sa marge.
   */
  const cadresCouches = useMemo(() => {
    void catalogRevision
    if (!showLayerLabels) return []
    const parRang = new Map<number, DisplayNode[]>()
    for (const node of display.nodes) {
      const rang = rankOf(node.kind, node.rank)
      const liste = parRang.get(rang)
      if (liste) liste.push(node)
      else parRang.set(rang, [node])
    }
    return [...parRang.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([rang, noeuds]) => {
        const marge = 18 + (diagram.layerPads?.[String(rang)] ?? 0)
        const minX = Math.min(...noeuds.map((n) => n.x)) - NODE_W / 2
        const maxX = Math.max(...noeuds.map((n) => n.x)) + NODE_W / 2
        const minY = Math.min(...noeuds.map((n) => n.y)) - NODE_H / 2
        const maxY = Math.max(...noeuds.map((n) => n.y)) + NODE_H / 2
        // La couche s'étire dans le sens de la mise en page : marge large dans ce sens,
        // resserrée en travers, pour que deux couches voisines ne se recouvrent pas.
        const padLong = direction === 'TB' ? 26 : marge
        const padTravers = direction === 'TB' ? marge : 26
        return {
          rang,
          noeuds,
          x: minX - padLong,
          y: minY - padTravers,
          width: maxX - minX + padLong * 2,
          height: maxY - minY + padTravers * 2,
          centreX: (minX + maxX) / 2,
          centreY: (minY + maxY) / 2,
        }
      })
  }, [showLayerLabels, display.nodes, direction, diagram.layerPads, catalogRevision])
  const sites = useMemo(
    () => (showSites ? groupBoxes(framed, (n) => n.site, 50, 28, direction) : []),
    [showSites, framed, direction],
  )
  const zones = useMemo(
    () => (showZones ? groupBoxes(framed, (n) => n.zone, 26, 14, direction) : []),
    [showZones, framed, direction],
  )
  const clusters = useMemo(
    () => (showClusters ? groupBoxes(framed, (n) => n.cluster, 11, 13, direction) : []),
    [showClusters, framed, direction],
  )
  /*
    Cadres par famille d'équipements. Même machinerie que les sites et les zones — y compris le
    découpage en rangées, qui évite qu'un cadre n'enjambe des équipements qui ne lui
    appartiennent pas. La marge est la plus large des quatre : la famille est le groupement le
    plus englobant, et son cadre doit rester lisible par-dessus les autres.
  */
  const familles = useMemo(() => {
    // La famille vient du catalogue, qui arrive après le premier rendu : son compteur de
    // révision est la dépendance réelle, invisible pour l'analyse statique.
    void catalogRevision
    // Écart maximal entre deux membres d'un même tronçon : au-delà d'une boîte et demie,
    // c'est qu'une autre famille s'est intercalée et qu'il faut ouvrir un second cadre.
    return showFamilies ? groupBoxes(framed, (n) => familleDe(n), 34, 26, direction, NODE_W * 0.9) : []
  }, [showFamilies, framed, direction, catalogRevision])

  // Étalement des liaisons parallèles (deux équipements reliés par plusieurs câbles).
  const linkOffsets = useMemo(() => {
    const groups = new Map<string, NetLink[]>()
    for (const link of display.links) {
      const key = [link.from, link.to].sort().join('~')
      const group = groups.get(key)
      if (group) group.push(link)
      else groups.set(key, [link])
    }
    const offsets = new Map<string, number>()
    for (const group of groups.values()) {
      const values = parallelOffsets(group.length)
      group.forEach((link, i) => offsets.set(link.id, values[i]))
    }
    // Les droites tirées de centre à centre s'écartent dès qu'elles partagent un axe : mêmes
    // équipements, ou équipements alignés. (L'apparence est lue dans son réglage commun.)
    void apparence
    const droites = display.links.flatMap((link) => {
      const from = nodeById.get(link.from)
      const to = nodeById.get(link.to)
      if (!from || !to || link.waypoints?.length) return []
      if (!droiteCentree(link.shape && link.shape !== 'auto' ? link.shape : linkStyle)) return []
      return [{ id: link.id, a: { x: from.x, y: from.y }, b: { x: to.x, y: to.y } }]
    })
    for (const [id, ecart] of ecartsDesDroites(droites)) offsets.set(id, ecart)
    return offsets
  }, [display.links, nodeById, linkStyle, apparence])

  const style = modeStyle(viewMode)

  /*
    Ce que les tracés rangés doivent éviter : les bords des cadres affichés, et leurs titres.
    Un trait qui longe un pointillé se confond avec lui.
  */
  const cadresDuTrace = useMemo(
    () => [
      ...cadresAEviter('site', sites),
      ...cadresAEviter('zone', zones),
      ...cadresAEviter('grappe', clusters, (nom) =>
        style.annotations && clusterVips.get(nom) ? ` · VIP ${clusterVips.get(nom)}` : '',
      ),
      ...cadresAEviter('famille', familles),
    ],
    [sites, zones, clusters, familles, style.annotations, clusterVips],
  )

  /*
    Style de tracé des liaisons. Le style « classique » laisse tout comme avant ; les autres
    lisent le plan avant de tracer et réunissent les câbles parallèles en faisceaux.
  */
  const recette = recetteDe(rendu)
  const tracesRanges = recette.range
  /*
    Les faisceaux sont un choix de lecture d'ensemble : dès qu'une vue documente chaque port
    (mode technique, lecture par couche), chaque brin retrouve son trait.
  */
  const regroupes = useMemo(
    () => (recette.faisceaux && !style.endLabels && osi === 'all' ? regrouperBrins(display.links) : null),
    [recette.faisceaux, style.endLabels, osi, display.links],
  )
  /** Ce qu'on dessine : un trait par faisceau, ou toutes les liaisons. */
  const liens = regroupes ? regroupes.fils : display.links
  const styleLiens = useMemo(
    () => (recette.epaisseur === 1 ? style : { ...style, linkWidth: style.linkWidth * recette.epaisseur }),
    [style, recette.epaisseur],
  )

  /**
   * Analyse d'impact : elle ne s'affiche que lorsque son panneau est ouvert — c'est une
   * lecture du schéma, pas un état permanent, et le calcul a un coût.
   */
  const impact = useMemo(
    () => (panel === 'impact' ? analyseImpact(diagram, pannes) : null),
    [panel, diagram, pannes],
  )

  /**
   * Répartition des accroches : sans elle, toutes les liaisons quittant un équipement par le
   * même côté partent du même point et se superposent. Les accroches posées à la main sont
   * laissées telles quelles — c'est la seule façon d'obtenir deux liaisons confondues, et
   * c'est alors un choix.
   */
  const spreads = useMemo(() => {
    // L'apparence décide de ce qu'une droite vient toucher : le calcul la lit dans son réglage
    // commun, hors de vue de l'analyse statique.
    void apparence
    // Les tracés rangés répartissent eux-mêmes leurs accroches, en connaissant tout le plan.
    if (!spreadLinks || tracesRanges) return new Map<string, SpreadResult>()
    const inputs = display.links.flatMap((link) => {
      const from = nodeById.get(link.from)
      const to = nodeById.get(link.to)
      if (!from || !to) return []
      const waypoints = link.waypoints ?? []
      const towardA = waypoints[0] ?? { x: to.x, y: to.y }
      const towardB = waypoints[waypoints.length - 1] ?? { x: from.x, y: from.y }
      // Un tracé dessiné à la main ne se fait pas déplacer, pas même ses accroches. Une droite
      // entre deux silhouettes vise leurs centres : elle ne prend pas de place sur un côté.
      const drawn = waypoints.length > 0 || droiteCentree(link.shape && link.shape !== 'auto' ? link.shape : linkStyle)
      return [
        {
          id: link.id,
          a: {
            nodeId: link.from,
            side: resolveSide(from, towardA, { forced: link.anchorA, attach: link.attachA }),
            toward: towardA,
            fixed: drawn || link.attachA !== undefined,
          },
          b: {
            nodeId: link.to,
            side: resolveSide(to, towardB, { forced: link.anchorB, attach: link.attachB }),
            toward: towardB,
            fixed: drawn || link.attachB !== undefined,
          },
        },
      ]
    })
    return spreadAnchors(inputs)
  }, [display.links, nodeById, spreadLinks, tracesRanges, linkStyle, apparence])

  /**
   * Tracés calculés une fois pour toutes : les liaisons en ont besoin pour se dessiner, et
   * la recherche des croisements pour comparer les lignes brisées entre elles.
   */
  /*
    Ce dont dépend un tracé d'ensemble. Réuni en un objet : c'est lui qu'on confie au suivi du
    plan, et lui qui dit, d'un rendu à l'autre, si le plan demandé est encore le même.
  */
  const entreesPlan = useMemo<EntreesPlan | null>(() => {
    // L'apparence décide de ce qu'un trait vient toucher : le calcul la lit dans son réglage commun.
    void apparence
    if (!tracesRanges) return null
    return {
      nodes: display.nodes,
      links: display.links,
      style: rendu,
      direction,
      cadres: cadresDuTrace,
      faisceaux: regroupes,
      // Deux traits ne partagent un tronc que s'ils se dessinent exactement pareil.
      aspect: (link, double) => {
        const couleur = linkColorFor(link, osi, diagram.vlans) ?? LINKS[link.kind].color
        const marque = showInterco ? marqueInterconnexion(link, usagesAffiches) ?? '' : ''
        return `${link.kind}|${couleur}|${link.redundant || link.dashed ? 'p' : ''}|${double ? '2' : '1'}|${marque}`
      },
    }
  }, [tracesRanges, display.nodes, display.links, rendu, direction, cadresDuTrace, regroupes, osi, diagram.vlans, showInterco, usagesAffiches, apparence])

  const traces = useMemo(() => {
    const aucune: Jonction[] = []
    const sansTronc = new Map<string, string>()
    const sansCouloir: Encombrement[] = []
    const sansTitre = new Map<string, Rectangle>()
    if (entreesPlan) {
      /*
        Tracé d'ensemble : le plan entier est lu avant de tracer. Ce que l'utilisateur a dessiné
        à la main — points de passage, accroche posée, côté choisi — passe par où il l'a dit, et
        les autres liaisons s'écartent autour.

        Le suivi du plan évite de tout refaire quand rien ne bouge (un nom, une adresse), et ne
        reprend que les liaisons touchées pendant un geste ou sur un plan long à tracer.
      */
      void planRecu
      const plan = suiviDuPlan.tracer(entreesPlan, enGeste)
      return {
        geometries: plan.geometries,
        jonctions: plan.jonctions,
        troncs: plan.troncs,
        couloirs: plan.couloirs,
        titres: plan.titres,
        bilan: { restantes: plan.restantes.length, traversees: plan.traversees, echecs: plan.echecs, routeur: plan.routeur } as BilanTrace | null,
        provisoire: plan.provisoire,
      }
    }

    const build = (lanes: Map<string, number>) => {
      const map = new Map<string, LinkGeometry>()
      for (const link of display.links) {
        const from = nodeById.get(link.from)
        const to = nodeById.get(link.to)
        if (!from || !to) continue
        map.set(
          link.id,
          linkGeometry(from, to, {
            style: linkStyle,
            shape: link.shape,
            offset: linkOffsets.get(link.id) ?? 0,
            waypoints: link.waypoints,
            anchorA: link.anchorA,
            anchorB: link.anchorB,
            attachA: link.attachA,
            attachB: link.attachB,
            offsetA: spreads.get(link.id)?.offsetA,
            offsetB: spreads.get(link.id)?.offsetB,
            lane: lanes.get(link.id),
          }),
        )
      }
      return map
    }

    const map = build(new Map())
    if (!spreadLinks) return { geometries: map, jonctions: aucune, troncs: sansTronc, couloirs: sansCouloir, titres: sansTitre, bilan: null as BilanTrace | null, provisoire: false }

    /*
     * Après la répartition des accroches, deux liaisons peuvent encore emprunter le même
     * couloir : on les range alors dans des couloirs voisins, comme des câbles dans un
     * chemin de câbles. Un tracé posé à la main garde le sien — les autres s'écartent
     * autour de lui.
     */
    const fixed = (link: NetLink) => (link.waypoints?.length ?? 0) > 0 || link.shape === 'straight'
    const corridors = display.links.flatMap((link) => {
      const geometry = map.get(link.id)
      if (!geometry) return []
      const corridor = corridorOf(link.id, geometry.points, fixed(link))
      return corridor ? [corridor] : []
    })
    const lanes = assignLanes(corridors, LANE_STEP)
    return { geometries: lanes.size > 0 ? build(lanes) : map, jonctions: aucune, troncs: sansTronc, couloirs: sansCouloir, titres: sansTitre, bilan: null as BilanTrace | null, provisoire: false }
  }, [display.links, nodeById, linkStyle, linkOffsets, spreads, spreadLinks, entreesPlan, enGeste, planRecu])

  /*
    Le tracé affiché n'a repris qu'une partie des liaisons : le plan complet est refait à côté,
    et redemandé ici dès qu'il est prêt. Pendant un geste on attend — il sera périmé au pas
    suivant.
  */
  useEffect(() => {
    if (!traces.provisoire || enGeste || !entreesPlan) return
    return suiviDuPlan.completer(entreesPlan, () => setPlanRecu((n) => n + 1))
  }, [traces, enGeste, entreesPlan])
  const geometries = traces.geometries
  const jonctions = traces.jonctions
  /*
    Place des titres de cadres avec les tracés rangés : celle que le tracé a trouvée, ou à
    défaut le début du bord. Vide pour le tracé classique, qui les laisse dans le coin.
  */
  const titresPoses = useMemo(() => {
    const places = new Map<string, Rectangle>()
    if (!tracesRanges) return places
    for (const cadre of cadresDuTrace) {
      if (cadre.cle && cadre.titre) places.set(cadre.cle, traces.titres.get(cadre.cle) ?? cadre.titre)
    }
    return places
  }, [tracesRanges, cadresDuTrace, traces.titres])

  const crossings = useMemo(() => {
    // Sans tronc commun, deux traits qui se coupent ne peuvent pas se lire comme un
    // raccordement ; avec, c'est la pastille de jonction qui fait la différence.
    if (!showHops || !recette.ponts) return new Map<string, Crossing[]>()
    return linkCrossings(
      liens.flatMap((link) => {
        const geometry = geometries.get(link.id)
        if (!geometry) return []
        return [
          {
            id: link.id,
            points: geometry.points,
            ends: [link.from, link.to] as [string, string],
            hoppable: geometry.shape !== 'curved',
          },
        ]
      }),
    )
  }, [liens, geometries, showHops, recette.ponts])

  /*
    Agrégats de liens. On les calcule sur les liaisons affichées : un groupe replié fusionne
    ses câbles, et il n'y a alors plus de faisceau à encercler.
  */
  const ovales = useMemo(() => {
    if (!showLags) return []
    const obstacles = display.nodes.map((node) => ({ x: node.x, y: node.y }))
    return agregats({ nodes: display.nodes, links: display.links })
      // Un ovale masqué à la main ne se dessine plus, mais l'agrégat continue d'exister :
      // l'inspecteur, le dossier et les contrôles de cohérence le voient toujours.
      .filter((agregat) => !agregat.masque)
      .map((agregat) => {
        // Un agrégat réuni en un seul faisceau n'a rien à encercler : le double trait le dit.
        const porteurs = new Set(agregat.membres.map((membre) => regroupes?.porteur.get(membre.id) ?? membre.id))
        if (regroupes && porteurs.size < 2) return null
        const vus = new Set<string>()
        const membres = agregat.membres
          .map((membre) => {
            const porteur = regroupes?.porteur.get(membre.id) ?? membre.id
            if (vus.has(porteur)) return null
            vus.add(porteur)
            const geometry = geometries.get(porteur)
            if (!geometry) return null
            return { points: geometry.points, depuisLaFin: membre.to === agregat.proprietaire }
          })
          .filter(
            (membre): membre is { points: { x: number; y: number }[]; depuisLaFin: boolean } =>
              membre !== null,
          )
        const ovale = ovaleAgregat(membres, agregat.position, obstacles, {
          glissement: agregat.glissement,
          decalage: agregat.decalage,
        })
        return ovale ? { agregat, ovale } : null
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
  }, [display.links, display.nodes, geometries, showLags, regroupes])

  /**
   * Étiquettes : leur position est calculée ici, où l'on voit à la fois toutes les liaisons
   * et toutes les boîtes. Chacune se pose au plus près de son point d'ancrage, sans recouvrir
   * ni une autre étiquette ni un équipement ; celles que l'on a déplacées à la main gardent
   * leur place et les autres s'arrangent autour.
   */
  const labels = useMemo(() => {
    const byLink = new Map<string, PlacedLabel[]>()
    const size = style.labelSize
    const candidates: LabelCandidate[] = []
    const content = new Map<string, { lines: string[]; width: number; height: number; anchor: { x: number; y: number } }>()
    // Un coin arrondi ou coupé quitte l'angle : l'étiquette ne s'en approche pas.
    const retraitCoins = recette.coins === 'amples' ? 30 : recette.coins === 'coupes' ? 4 : 9

    // Chaque mode montre ce qu'on vient y chercher : l'architecture, le débit ; la
    // documentation, les ports des deux bouts ; la présentation, rien du tout.
    /*
      Tracés rangés : ce que les deux bouts écriraient à l'identique — la liste des VLAN d'un
      trunk, son agrégat — s'écrit une fois, au milieu. Aux bouts ne reste que le port : une
      étiquette courte, qui tient contre son trait au lieu de s'empiler autour de l'équipement.
    */
    const communDe = (link: NetLink): string =>
      tracesRanges && style.linkLabels && (style.endLabels || osi !== 'all')
        ? resumeCommunDesBouts(link, osi, style.endLabels, filtreEtiquettes)
        : ''
    const milieuDe = (link: NetLink): string => {
      if (!style.linkLabels) return ''
      const brins = regroupes?.brins.get(link.id)
      if (brins && brins.length > 1) return libelleFaisceau(brins, { debits: showSpeeds, agregats: showLags })
      const propre =
        linkLabelFor(link, osi, filtreEtiquettes) ||
        (style.labelAlways ? [link.label, showSpeeds ? link.speed : undefined].filter(Boolean).join(' · ') : '')
      return [propre, communDe(link)].filter(Boolean).join(' · ')
    }

    /*
      Tronc commun : ses branches portent souvent le même texte — « Fibre Channel » six fois de
      suite, au-dessus de six serveurs serrés. Il s'écrit alors une seule fois, sur la partie
      que toutes partagent ; une branche dont le texte diffère, ou dont l'étiquette a été
      déplacée à la main, garde la sienne.
    */
    const porteurs = new Map<string, { de: Point; a: Point }[]>()
    const muets = new Set<string>()
    if (tracesRanges) {
      const groupes = new Map<string, NetLink[]>()
      for (const link of liens) {
        const tronc = traces.troncs.get(link.id)
        const texte = tronc === undefined || link.labelOffset ? '' : milieuDe(link)
        if (!texte || !geometries.has(link.id)) continue
        const cle = `${tronc}\u0001${texte}`
        const groupe = groupes.get(cle)
        if (groupe) groupe.push(link)
        else groupes.set(cle, [link])
      }
      for (const groupe of groupes.values()) {
        if (groupe.length < 2) continue
        // Les branches partent toutes du même équipement : on lit chaque tracé depuis lui.
        const source = [groupe[0].from, groupe[0].to].find((id) => groupe.every((link) => link.from === id || link.to === id))
        if (source === undefined) continue
        const chemins = groupe.map((link) => {
          const points = geometries.get(link.id)?.points ?? []
          return link.from === source ? points : [...points].reverse()
        })
        porteurs.set(groupe[0].id, tronconsCommuns(chemins))
        for (const link of groupe.slice(1)) muets.add(link.id)
      }
    }

    for (const link of liens) {
      const geometry = geometries.get(link.id)
      if (!geometry) continue

      const middle = muets.has(link.id) ? '' : milieuDe(link)
      // Deux raisons d'écrire aux extrémités : le mode technique, qui documente tout, et une
      // couche OSI choisie explicitement — on y vient pour voir les ports ou les adresses.
      const ends =
        style.endLabels || osi !== 'all'
          ? linkEndLabels(link, osi, style.endLabels, filtreEtiquettes)
          : {}
      const commun = communDe(link)
      if (commun) {
        ends.a = ends.a?.filter((ligne) => ligne !== commun)
        ends.b = ends.b?.filter((ligne) => ligne !== commun)
      }
      const entries: { which: 'mid' | 'a' | 'b'; lines: string[]; manual?: { dx: number; dy: number } }[] = []
      if (middle) entries.push({ which: 'mid', lines: [middle], manual: link.labelOffset })
      if (ends.a && ends.a.length > 0) entries.push({ which: 'a', lines: ends.a, manual: link.labelOffsetA })
      if (ends.b && ends.b.length > 0) entries.push({ which: 'b', lines: ends.b, manual: link.labelOffsetB })

      for (const entry of entries) {
        entry.lines = couperLignes(entry.lines, entry.which === 'mid' ? size : size - 1)
        // L'étiquette d'un tronc se tient sur ce que ses branches partagent, si elle y loge.
        const partage =
          entry.which === 'mid'
            ? (porteurs.get(link.id) ?? []).flatMap(({ de, a }) => raccourcir(de, a, 0, retraitCoins))
            : []
        const commun = [...partage].sort((p, q) => Math.hypot(q.a.x - q.de.x, q.a.y - q.de.y) - Math.hypot(p.a.x - p.de.x, p.a.y - p.de.y))[0]
        // Tracés rangés : l'étiquette glisse le long de son propre trait, collée à lui.
        const troncons = !tracesRanges
          ? undefined
          : entry.which !== 'mid'
            ? tronconsDuBout(geometry.points, entry.which === 'b', retraitCoins)
            : partage.length > 0
              ? [...partage, ...tronconsPropres(geometry, retraitCoins)]
              : tronconsPropres(geometry, retraitCoins)
        /*
          Deux voisins reliés d'un trait droit : ce qui se voit du trait va d'une silhouette à
          l'autre, un peu plus loin que le cadre d'accroche où le tracé s'arrête.
        */
        if (troncons && entry.which === 'mid' && troncons.length === 1 && geometry.points.length === 2 && apparence === 'symboles') {
          const [{ de, a }] = troncons
          const plat = Math.abs(de.y - a.y) < 0.5
          const allonge = (id: string) => {
            const type = nodeById.get(id)?.kind
            const figure = type === undefined ? undefined : demiAccroche(type, plat ? 'TB' : 'LR')
            return figure === undefined ? 0 : Math.max(0, (plat ? boite.w : boite.h) / 2 - figure - 6)
          }
          const ux = Math.sign(a.x - de.x)
          const uy = Math.sign(a.y - de.y)
          const debut = allonge(link.from)
          const fin = allonge(link.to)
          troncons[0] = { de: { x: de.x - ux * debut, y: de.y - uy * debut }, a: { x: a.x + ux * fin, y: a.y + uy * fin } }
        }
        /*
          Un texte plus large que ce trait déborderait sur les équipements. Coupé en deux
          lignes, il tient entre eux.
        */
        if (troncons && troncons.length > 0 && entry.lines.length === 1) {
          const large = labelSize(entry.lines, size)
          const longueurs = troncons.map(({ de, a }) => ({ plat: Math.abs(de.y - a.y) < 0.5, longueur: Math.hypot(a.x - de.x, a.y - de.y) }))
          const tient = longueurs.some((t) => t.longueur >= (t.plat ? large.width : large.height) + 4)
          const deux = tient ? null : couperEnDeux(entry.lines[0])
          if (deux && longueurs.some((t) => t.plat && t.longueur >= labelSize(deux, size).width + 4)) entry.lines = deux
        }
        const spot =
          entry.which !== 'mid'
            ? pointAlong(geometry.points, 30, entry.which === 'b')
            : commun
              ? {
                  x: (commun.de.x + commun.a.x) / 2,
                  y: (commun.de.y + commun.a.y) / 2,
                  dx: Math.sign(commun.a.x - commun.de.x),
                  dy: Math.sign(commun.a.y - commun.de.y),
                }
              : (geometry.etiquette ?? pointAlong(geometry.points, pathLength(geometry.points) / 2, false, 0.5))
        const { width, height } = labelSize(entry.lines, entry.which === 'mid' ? size : size - 1)
        // Toutes les étiquettes se posent *à côté* du trait, jamais dessus : le trait reste
        // lisible, et l'étiquette ne se retrouve pas sous une poignée de tracé.
        const across = (entry.which === 'mid' ? 3 : 6) + height / 2
        const base = { dx: -spot.dy * across, dy: spot.dx * across }
        const id = `${link.id}:${entry.which}`
        candidates.push({
          id,
          anchor: { x: spot.x, y: spot.y },
          dir: { dx: spot.dx, dy: spot.dy },
          width,
          height,
          base,
          manual: entry.manual,
          priority: entry.which === 'mid' ? 1 : 0,
          troncons,
        })
        content.set(id, { lines: entry.lines, width, height, anchor: { x: spot.x, y: spot.y } })
      }
    }

    /*
      Ce qu'une étiquette ne doit pas recouvrir : les boîtes d'équipement, et les pastilles des
      agrégats. Ces dernières sont posées sur le trait, exactement là où une étiquette de
      liaison voudrait aller — les oublier revenait à empiler « Po21 · 2 × 10 Gb/s » sur la
      liste des VLAN du même câble.
    */
    const obstacles: Rect[] = [
      // En symboles, l'obstacle est la silhouette et le nom écrit dessous, pas la carte.
      ...display.nodes.flatMap((node): Rect[] =>
        apparence !== 'symboles'
          ? [{ x: node.x, y: node.y, width: NODE_W + 4, height: NODE_H + 4, poids: POIDS_TEXTE }]
          : tracesRanges
            ? // Deux obstacles plutôt qu'un : entre deux silhouettes voisines, au-dessus des
              // noms, il reste la place d'une étiquette — celle de la liaison qui les relie.
              [
                { x: node.x, y: node.y - 4, width: largeurFigure(node, boite.w) + 4, height: boite.h + 12, poids: POIDS_TEXTE },
                blocDuNom(node, boite.h, textesNoeud(node, style, showIp, showVlans)),
                ...pastilleDeRole(node, boite.w, boite.h),
              ]
            : [{ x: node.x, y: node.y + 10, width: 122, height: boite.h + 26, poids: POIDS_TEXTE }],
      ),
      ...ovales.map(({ agregat, ovale }) => ({
        x: ovale.labelX,
        y: ovale.labelY,
        // Même mesure que la pastille elle-même (AggregateShape) : largeur au caractère.
        width: libelleAgregat(agregat, true).length * 5 + 16,
        height: 18,
        poids: POIDS_TEXTE,
      })),
    ]
    if (tracesRanges) {
      /*
        Avec les tracés rangés, une étiquette ne se pose pas non plus sur le trait d'une autre
        liaison, ni sur le titre d'un cadre : elle glisse le long du sien jusqu'à un endroit
        dégagé. Son propre trait ne la gêne pas — elle est posée à côté, pas dessus.
      */
      for (const place of titresPoses.values()) {
        obstacles.push({ x: place.x + place.width / 2, y: place.y + place.height / 2, width: place.width + 6, height: place.height + 4, poids: POIDS_TEXTE })
      }
      // Les bords des cadres aussi : une étiquette à cheval sur un pointillé se lit mal.
      for (const cadre of cadresDuTrace) {
        const milieuX = cadre.x + cadre.width / 2
        const milieuY = cadre.y + cadre.height / 2
        obstacles.push(
          { x: milieuX, y: cadre.y, width: cadre.width, height: 1 },
          { x: milieuX, y: cadre.y + cadre.height, width: cadre.width, height: 1 },
          { x: cadre.x, y: milieuY, width: 1, height: cadre.height },
          { x: cadre.x + cadre.width, y: milieuY, width: 1, height: cadre.height },
        )
      }
      const vus = new Set<LinkGeometry>()
      for (const link of liens) {
        const geometry = geometries.get(link.id)
        if (!geometry || vus.has(geometry)) continue
        vus.add(geometry)
        for (let i = 0; i < geometry.points.length - 1; i += 1) {
          const de = geometry.points[i]
          const a = geometry.points[i + 1]
          // Les biais et les courbes sont courts : seuls comptent les tronçons droits.
          if (Math.abs(de.x - a.x) > 0.5 && Math.abs(de.y - a.y) > 0.5) continue
          obstacles.push({
            x: (de.x + a.x) / 2,
            y: (de.y + a.y) / 2,
            width: Math.max(1, Math.abs(de.x - a.x)),
            height: Math.max(1, Math.abs(de.y - a.y)),
          })
        }
      }
    }
    /*
      Les traits des autres liaisons laissent peu d'endroits entièrement libres : plutôt que
      d'envoyer une étiquette au loin, au bout d'un long fil de rappel, on la garde près de son
      trait, là où elle gêne le moins.
    */
    const placements = placeLabels(candidates, obstacles, 15, tracesRanges ? 3 : undefined)

    for (const candidate of candidates) {
      const placement = placements.get(candidate.id)
      const info = content.get(candidate.id)
      if (!placement || !info) continue
      const [linkId, which] = [candidate.id.slice(0, candidate.id.lastIndexOf(':')), candidate.id.slice(candidate.id.lastIndexOf(':') + 1)]
      const list = byLink.get(linkId) ?? []
      list.push({
        which: which as 'mid' | 'a' | 'b',
        lines: info.lines,
        x: placement.x,
        y: placement.y,
        width: info.width,
        height: info.height,
        size: which === 'mid' ? style.labelSize : style.labelSize - 1,
        anchor: info.anchor,
        manual: candidate.manual !== undefined,
        colle: placement.colle,
        rappel: placement.ancre,
      })
      byLink.set(linkId, list)
    }
    // Le store a besoin de ces positions pour pouvoir les figer au verrouillage.
    const offsets = new Map<string, { dx: number; dy: number }>()
    for (const candidate of candidates) {
      const placement = placements.get(candidate.id)
      if (placement) {
        offsets.set(candidate.id, {
          dx: Math.round(placement.x - candidate.anchor.x),
          dy: Math.round(placement.y - candidate.anchor.y),
        })
      }
    }
    useDiagram.getState().publishLabelPlacements(offsets)

    return byLink
  }, [liens, regroupes, display.nodes, geometries, osi, ovales, filtreEtiquettes, showSpeeds, showLags, style, apparence, boite.h, boite.w, tracesRanges, traces.troncs, recette.coins, titresPoses, cadresDuTrace, showIp, showVlans, nodeById])

  /**
   * Survol d'une liaison. Un court délai évite que l'info-bulle clignote quand on traverse
   * le schéma, et tout geste en cours (déplacement, tracé) la fait disparaître.
   */
  const onLinkHover = (link: NetLink | null, event?: React.PointerEvent<SVGPathElement>) => {
    clearTimeout(hoverTimer.current)
    if (link) {
      clearTimeout(nodeHoverTimer.current)
      setHoveredNode(null)
    }
    if (!link || !event || dragRef.current || linkDragRef.current || labelDragRef.current || lagDragRef.current || endpointDragRef.current) {
      setHovered(null)
      return
    }
    const rect = containerRef.current?.getBoundingClientRect()
    const x = event.clientX - (rect?.left ?? 0)
    const y = event.clientY - (rect?.top ?? 0)
    if (hovered?.link.id === link.id) {
      setHovered({ link, x, y })
      return
    }
    hoverTimer.current = setTimeout(() => setHovered({ link, x, y }), 260)
  }

  /**
   * Survol d'un équipement. Un bloc replié n'a pas de fiche : il en contient plusieurs, et
   * c'est son contenu qu'on veut voir — un double-clic l'ouvre.
   */
  const onNodeHover = (node: DisplayNode | null, event?: React.PointerEvent<SVGGElement>) => {
    clearTimeout(nodeHoverTimer.current)
    if (
      !node ||
      !event ||
      node.group ||
      dragRef.current ||
      linkDragRef.current ||
      labelDragRef.current ||
      endpointDragRef.current
    ) {
      setHoveredNode(null)
      return
    }
    const rect = containerRef.current?.getBoundingClientRect()
    const x = event.clientX - (rect?.left ?? 0)
    const y = event.clientY - (rect?.top ?? 0)
    if (hoveredNode?.node.id === node.id) {
      setHoveredNode({ node, x, y })
      return
    }
    nodeHoverTimer.current = setTimeout(() => setHoveredNode({ node, x, y }), 320)
  }

  /**
   * Prise en main d'un cadre de couche : déplacement en bloc, ou étirement par un bord.
   * `bord` vaut 'deplacer' pour le corps du cadre, ou le bord saisi.
   */
  const beginLayerDrag = (
    event: React.PointerEvent<SVGElement>,
    rang: number,
    bord: 'deplacer' | 'debut' | 'fin' | 'marge',
    cadre: { x: number; y: number; width: number; height: number; centreX: number; centreY: number },
  ) => {
    event.stopPropagation()
    if (locked) {
      useDiagram.getState().notify('Schéma verrouillé : déverrouillez-le pour le modifier.')
      return
    }
    useDiagram.getState().pushHistory()
    const point = toDiagram(event.clientX, event.clientY)
    layerDragRef.current = {
      pointerId: event.pointerId,
      rang,
      bord,
      depart: point,
      cadre,
      padDepart: diagram.layerPads?.[String(rang)] ?? 0,
    }
    ;(event.currentTarget as SVGElement).setPointerCapture?.(event.pointerId)
  }

  /**
   * Annotation : le corps se déplace, les poignées redimensionnent ou tirent un bout de
   * flèche. Aucun magnétisme forcé — une note se pose où on veut, pas sur la grille.
   */
  const onAnnotationPointerDown = (event: React.PointerEvent<SVGGElement>, annotation: Annotation) => {
    event.stopPropagation()
    const store = useDiagram.getState()
    store.select({ annotations: [annotation.id] }, event.shiftKey)
    if (locked || event.shiftKey) return
    store.pushHistory()
    annotationDragRef.current = {
      pointerId: event.pointerId,
      id: annotation.id,
      poignee: 'deplacer',
      depart: toDiagram(event.clientX, event.clientY),
      origine: { x: annotation.x, y: annotation.y, w: annotation.w, h: annotation.h },
    }
    ;(event.currentTarget as SVGGElement).setPointerCapture?.(event.pointerId)
  }

  const onAnnotationHandleDown = (
    event: React.PointerEvent<SVGElement>,
    annotation: Annotation,
    poignee: 'taille' | 'depart' | 'arrivee',
  ) => {
    event.stopPropagation()
    if (locked) return
    const store = useDiagram.getState()
    store.select({ annotations: [annotation.id] })
    store.pushHistory()
    annotationDragRef.current = {
      pointerId: event.pointerId,
      id: annotation.id,
      poignee,
      depart: toDiagram(event.clientX, event.clientY),
      origine: { x: annotation.x, y: annotation.y, w: annotation.w, h: annotation.h },
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  /** Ouvre le champ de renommage à l'endroit du libellé double-cliqué. */
  const ouvrirEdition = (
    type: 'layer' | 'site' | 'zone' | 'cluster' | 'annotation' | 'agregat',
    cle: string,
    valeur: string,
    point: { x: number; y: number },
  ) => {
    if (locked) {
      useDiagram.getState().notify('Schéma verrouillé : déverrouillez-le pour le modifier.')
      return
    }
    setEdition({
      type,
      cle,
      valeur,
      x: point.x * view.zoom + view.tx,
      y: point.y * view.zoom + view.ty,
    })
    editionFraiche.current = true
    setTimeout(() => {
      editionFraiche.current = false
    }, 350)
  }

  /** Double-clic sur une annotation : on saisit son texte là où elle est posée. */
  const ouvrirEditionAnnotation = (annotation: Annotation) => {
    ouvrirEdition('annotation', annotation.id, annotation.text ?? '', {
      x: annotation.x,
      y: annotation.y + (annotation.kind === 'arrow' ? -22 : 6),
    })
  }

  const validerEdition = (valeur: string) => {
    if (!edition) return
    const store = useDiagram.getState()
    if (edition.type === 'layer') store.setLayerName(Number(edition.cle), valeur)
    else if (edition.type === 'annotation') store.updateAnnotation(edition.cle, { text: valeur })
    // La clé porte les identifiants des brins : un agrégat se renomme sur tout le faisceau.
    else if (edition.type === 'agregat') store.renameLag(edition.cle.split(','), valeur)
    else store.renameGroup(edition.type, edition.cle, valeur)
    setEdition(null)
  }

  /**
   * Prise d'un agrégat. L'anneau ne quitte pas le faisceau — on le fait coulisser dessus, en
   * projetant le déplacement sur l'axe des câbles. L'étiquette, elle, se pose librement.
   */
  const beginLagDrag = (
    event: React.PointerEvent<SVGElement>,
    agregat: Agregat,
    ovale: OvaleAgregat,
    partie: 'anneau' | 'etiquette',
  ) => {
    event.stopPropagation()
    if (locked) return
    const store = useDiagram.getState()
    const ids = agregat.membres.map((membre) => membre.id)
    store.select({ links: ids })
    store.pushHistory()
    /*
      L'axe du faisceau est la perpendiculaire du grand axe de l'ovale, orientée dans le sens
      où l'on s'éloigne de l'équipement qui porte le port-channel : tirer vers l'aval éloigne
      l'ovale, tirer vers l'amont le rapproche.
    */
    const radians = (ovale.angle * Math.PI) / 180
    lagDragRef.current = {
      pointerId: event.pointerId,
      ids,
      partie,
      depart: toDiagram(event.clientX, event.clientY),
      centre: { x: ovale.cx, y: ovale.cy },
      axe: { x: Math.sin(radians), y: -Math.cos(radians) },
      glissementInitial: agregat.glissement,
    }
    /*
      La capture est un confort, pas une nécessité : le suivi se fait sur le plan de travail.
      Elle échoue quand l'événement ne vient pas d'un vrai pointeur — on ne laisse pas une
      commodité interrompre le geste.
    */
    try {
      ;(event.currentTarget as SVGElement).setPointerCapture?.(event.pointerId)
    } catch {
      /* pointeur déjà relâché : sans importance */
    }
  }

  const beginLabelDrag = (event: React.PointerEvent<SVGGElement>, link: NetLink, label: PlacedLabel) => {
    event.stopPropagation()
    if (locked || labelsLocked || !isRealLink(link.id)) return
    const store = useDiagram.getState()
    store.select({ links: [link.id] })
    store.pushHistory()
    labelDragRef.current = {
      pointerId: event.pointerId,
      linkId: link.id,
      which: label.which,
      anchor: label.anchor,
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  /** Ovales masqués à la main : le bandeau d'état le dit, comme pour les groupes repliés. */
  const agregatsMasques = useMemo(
    () =>
      showLags
        ? agregats({ nodes: display.nodes, links: display.links }).filter((item) => item.masque).length
        : 0,
    [display.links, display.nodes, showLags],
  )

  const hopCount = crossingCount(crossings)
  /** Liaisons encore confondues : c'est la mesure de ce qui reste illisible. */
  const overlapCount = useMemo(
    () =>
      // Le tracé d'ensemble compte lui-même ce qu'il n'a pas su séparer.
      traces.bilan
        ? traces.bilan.restantes
        : overlappingPairs(
            liens.flatMap((link) => {
              const geometry = geometries.get(link.id)
              return geometry ? [{ id: link.id, points: geometry.points }] : []
            }),
          ).length,
    [liens, geometries, traces.bilan],
  )
  /** Liaisons qui passent sur un équipement : il n'y a plus de place pour le contourner. */
  const surEquipement = traces.bilan ? traces.bilan.traversees + traces.bilan.echecs : 0
  /**
   * Couloirs où les pistes ne tiennent pas à l'aise : deux rangées trop proches pour le
   * nombre de liaisons qui passent entre elles. « Ranger » les écarte.
   */
  const couloirsEtroits = useMemo(
    () => traces.couloirs.filter((item) => item.etroit).length,
    [traces.couloirs],
  )

  const source = connectFrom ? nodeById.get(connectFrom) : undefined
  const gridStep = GRID * view.zoom
  // Le motif du fond garde un pas lisible à tous les zooms (voir fonds.ts).
  const pasFond = pasDuMotif(gridStep)

  /*
    ── La scène, mémoïsée ──────────────────────────────────────────────────────

    Zoomer ou déplacer la vue ne change qu'une chose : la matrice de transformation posée
    sur le groupe qui contient tout. Rien du contenu ne bouge. React, lui, re-parcourait
    les trois mille cinq cents éléments à chaque cran de molette — quatre-vingt-quatorze
    millisecondes de réconciliation par image sur un plan de deux cents équipements, pour
    un résultat identique au pixel près.

    On fige donc l'arbre : tant que les données du plan ne changent pas, `useMemo` rend le
    même objet, React reconnaît l'identité et saute le sous-arbre entier. Seul le navigateur
    travaille encore, ce qu'on ne peut lui éviter.

    Deux conditions pour que cela tienne, et elles sont toutes les deux vérifiées ici : les
    gestionnaires d'événements doivent être stables (`useHandler` s'en charge), et la liste
    de dépendances doit être complète — d'où son étendue, qui recense tout ce que la scène
    lit. Les repères d'accroche, seuls à dépendre du zoom, sont dessinés en dehors.
  */
  const beginEndpointDragStable = useHandler(beginEndpointDrag)
  const beginLabelDragStable = useHandler(beginLabelDrag)
  const beginLagDragStable = useHandler(beginLagDrag)
  const beginLayerDragStable = useHandler(beginLayerDrag)
  const beginWaypointDragStable = useHandler(beginWaypointDrag)
  const onAnnotationHandleDownStable = useHandler(onAnnotationHandleDown)
  const onAnnotationPointerDownStable = useHandler(onAnnotationPointerDown)
  const onLinkHoverStable = useHandler(onLinkHover)
  const onLinkPointerDownStable = useHandler(onLinkPointerDown)
  const onNodeHoverStable = useHandler(onNodeHover)
  const onNodePointerDownStable = useHandler(onNodePointerDown)
  const ouvrirEditionStable = useHandler(ouvrirEdition)
  const ouvrirEditionAnnotationStable = useHandler(ouvrirEditionAnnotation)
  const removeWaypointStable = useHandler(removeWaypoint)
  const isRealLinkStable = useHandler(isRealLink)

  const scene = useMemo(
    () => {
      /*
        Titre d'un cadre. D'ordinaire il est écrit dans le coin du cadre. Avec les tracés
        rangés, il est posé sur le bord, à l'endroit libre que le tracé lui a trouvé, et un
        liseré de la couleur du fond interrompt le pointillé derrière lui.
      */
      const titreCadre = (
        genre: GenreCadre,
        boite: GroupBox,
        texte: string,
        couleur: string,
        renommer?: 'site' | 'zone' | 'cluster',
      ) => {
        const gabarit = GABARITS[genre].titre
        const place = titresPoses.get(`${genre}:${boite.key}`)
        const x = place ? place.x : boite.x + gabarit.dx
        const y = place ? ligneDeBase(place, gabarit.corps) : boite.y + gabarit.dy
        const designe = renommer === 'site' ? 'ce site' : renommer === 'zone' ? 'cette zone' : 'cette grappe'
        return (
          <text
            key={`titre-${genre}-${boite.key}`}
            data-couche="groupe"
            data-renommer={renommer ? `${renommer}:${boite.label}` : undefined}
            x={x}
            y={y}
            fontSize={gabarit.corps}
            fontWeight={700}
            fill={couleur}
            {...(place ? { stroke: FOND_DU_PLAN, strokeWidth: 5, strokeLinejoin: 'round' as const, paintOrder: 'stroke' } : {})}
            pointerEvents={renommer ? 'all' : 'none'}
            style={renommer ? { cursor: 'text' } : undefined}
            onPointerDown={renommer ? (event) => event.stopPropagation() : undefined}
            onDoubleClick={
              renommer
                ? (event) => {
                    event.stopPropagation()
                    ouvrirEditionStable(renommer, boite.label, boite.label, { x, y: y - gabarit.corps })
                  }
                : undefined
            }
          >
            {renommer && <title>{`Double-clic pour renommer ${designe}`}</title>}
            {texte}
          </text>
        )
      }
      /*
        L'adresse virtuelle d'une grappe est une donnée d'exploitation : elle n'a rien à faire
        sur une vue de présentation.
      */
      const complementGrappe = (nom: string) =>
        style.annotations && clusterVips.get(nom) ? ` · VIP ${clusterVips.get(nom)}` : ''
      return (
      <>
            {familles.map((famille) => {
              // Les rangées de continuation n'ont pas de libellé : la clé « famille#rangée » le garde.
              const teinte = couleurFamille(famille.label || famille.key.split('#')[0])
              return (
                <g key={`famille-${famille.key}`} data-couche="groupe">
                  <rect
                    x={famille.x}
                    y={famille.y}
                    width={famille.width}
                    height={famille.height}
                    rx={20}
                    fill={teinte}
                    fillOpacity={0.07 * style.groupStrength}
                    stroke={teinte}
                    strokeOpacity={0.55}
                    strokeWidth={1.6 * style.groupStrength}
                    strokeDasharray="9 6"
                  />
                  {!tracesRanges && famille.label && titreCadre('famille', famille, texteDuTitre('famille', famille.label), teinte)}
                </g>
              )
            })}

            {sites.map((site) => (
              <g key={`site-${site.key}`} data-couche="groupe">
                <rect
                  x={site.x}
                  y={site.y}
                  width={site.width}
                  height={site.height}
                  rx={22}
                  fill="#0f172a"
                  fillOpacity={0.03 * style.groupStrength}
                  stroke={style.groupStrength > 1 ? '#94a3b8' : '#cbd5e1'}
                  strokeWidth={1.6 * style.groupStrength}
                />
                {!tracesRanges && site.label && titreCadre('site', site, texteDuTitre('site', site.label), '#64748b', 'site')}
              </g>
            ))}

            {zones.map((zone) => (
              <g key={`zone-${zone.key}`} data-couche="groupe">
                <rect
                  x={zone.x}
                  y={zone.y}
                  width={zone.width}
                  height={zone.height}
                  rx={16}
                  fill="#0f172a"
                  fillOpacity={0.025 * style.groupStrength}
                  stroke="#94a3b8"
                  strokeWidth={1.2 * style.groupStrength}
                  strokeDasharray="7 6"
                />
                {!tracesRanges && zone.label && titreCadre('zone', zone, texteDuTitre('zone', zone.label), '#64748b', 'zone')}
              </g>
            ))}

            {clusters.map((cluster) => {
              // Les rangées de continuation n'ont pas de libellé : la clé « grappe#rangée »
              // le garde, et c'est lui qui désigne la couleur choisie.
              const teinte = couleurGrappe(
                cluster.label || cluster.key.split('#')[0],
                diagram.clusterColors,
              )
              return (
              <g key={`cluster-${cluster.key}`} data-couche="groupe">
                <rect
                  x={cluster.x}
                  y={cluster.y}
                  width={cluster.width}
                  height={cluster.height}
                  rx={12}
                  fill={teinte}
                  fillOpacity={0.04 * style.groupStrength}
                  stroke={teinte}
                  strokeWidth={1.2 * style.groupStrength}
                  strokeDasharray="4 4"
                />
                {!tracesRanges && cluster.label && titreCadre('grappe', cluster, texteDuTitre('grappe', cluster.label, complementGrappe(cluster.label)), teinte, 'cluster')}
              </g>
              )
            })}

            {/*
              Cadres de couche : saisissables. Le corps déplace la couche entière, les bords longs
              l'étalent ou la resserrent, les bords en travers règlent la marge du cadre.
            */}
            {cadresCouches.map((cadre) => (
              <g key={`couche-${cadre.rang}`} data-couche="bande">
                {/* Le cadre ne prend pas les clics : à l'intérieur, on doit pouvoir saisir un
                    équipement ou une liaison comme d'habitude. */}
                <rect
                  data-cadre={`couche-${cadre.rang}`}
                  x={cadre.x}
                  y={cadre.y}
                  width={cadre.width}
                  height={cadre.height}
                  rx={14}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                  strokeDasharray="2 6"
                  pointerEvents="none"
                />

              </g>
            ))}

            {/*
              Rails VLAN : quand une couche est un domaine de diffusion, on la matérialise par
              un trait de sa couleur. C'est le dessin classique du segment — tout le monde sur
              la ligne se parle sans routeur.
            */}
            {rails.map((rail) => (
              <g key={`rail-${rail.rank}`} data-couche="rail">
                <line
                  x1={direction === 'TB' ? bounds.minX - 12 : rail.main}
                  y1={direction === 'TB' ? rail.main : bounds.minY - 12}
                  x2={direction === 'TB' ? bounds.maxX + 12 : rail.main}
                  y2={direction === 'TB' ? rail.main : bounds.maxY + 12}
                  stroke={rail.couleur}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  opacity={0.85}
                />
                {rail.attaches.map((point, index) => (
                  <line
                    key={index}
                    x1={point.x}
                    y1={point.y}
                    x2={direction === 'TB' ? point.x : rail.main}
                    y2={direction === 'TB' ? rail.main : point.y}
                    stroke={rail.couleur}
                    strokeWidth={1.4}
                    opacity={0.85}
                  />
                ))}
              </g>
            ))}

            {bands.map((band) =>
              direction === 'TB' ? (
                <text
                  key={band.rank}
                  data-couche="bande"
                  data-renommer={`layer:${band.rank}`}
                  x={bounds.minX - 28}
                  y={band.main + 4}
                  textAnchor="end"
                  fontSize={11}
                  fontWeight={700}
                  fill={diagram.layerColors?.[String(band.rank)] ?? '#94a3b8'}
                  pointerEvents="all"
                  style={{ cursor: 'text' }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    ouvrirEditionStable('layer', String(band.rank), band.label, {
                      x: bounds.minX - 150,
                      y: band.main - 8,
                    })
                  }}
                >
                  <title>Double-clic pour renommer cette couche</title>
                  {band.label}
                </text>
              ) : (
                <text
                  key={band.rank}
                  data-couche="bande"
                  data-renommer={`layer:${band.rank}`}
                  x={band.main}
                  y={bounds.minY - 30}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={700}
                  fill={diagram.layerColors?.[String(band.rank)] ?? '#94a3b8'}
                  pointerEvents="all"
                  style={{ cursor: 'text' }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    ouvrirEditionStable('layer', String(band.rank), band.label, {
                      x: band.main - 60,
                      y: bounds.minY - 44,
                    })
                  }}
                >
                  <title>Double-clic pour renommer cette couche</title>
                  {band.label}
                </text>
              ),
            )}

            {/*
              Cadres d'annotation : en fond, comme les cadres de groupe — ils délimitent un
              périmètre de travaux ou de projet, pas un équipement.
            */}
            {(diagram.annotations ?? [])
              .filter((annotation) => annotation.kind === 'zone')
              .map((annotation) => (
                <AnnotationShape
                  key={annotation.id}
                  annotation={annotation}
                  selected={selectedAnnotations.includes(annotation.id)}
                  editable={!locked}
                  onPointerDown={onAnnotationPointerDownStable}
                  onHandleDown={onAnnotationHandleDownStable}
                  onDoubleClick={ouvrirEditionAnnotationStable}
                />
              ))}

            {liens.map((link) => {
              const geometry = geometries.get(link.id)
              if (!geometry) return null
              const brins = regroupes?.brins.get(link.id) ?? [link]
              const estompe = (id: string) => display.dimmed.has(id) || eteints?.links.has(id) === true
              return (
                <LinkShape
                  key={link.id}
                  link={link}
                  geometry={geometry}
                  brins={brins.length}
                  leger={recette.etiquettesLegeres}
                  selected={brins.some((brin) => selectedLinks.includes(brin.id))}
                  prolonge={apparence === 'symboles' ? { debut: boutVers(nodeById.get(link.from)), fin: boutVers(nodeById.get(link.to)) } : undefined}
                  labels={labels.get(link.id) ?? []}
                  hops={crossings.get(link.id) ?? []}
                  color={linkColorFor(link, osi, diagram.vlans) ?? LINKS[link.kind].color}
                  interco={showInterco ? marqueInterconnexion(link, usagesAffiches) : undefined}
                  dimmed={brins.every((brin) => estompe(brin.id))}
                  editable={!locked && isRealLinkStable(link.id)}
                  labelsEditable={!locked && !labelsLocked}
                  style={styleLiens}
                  onPointerDown={onLinkPointerDownStable}
                  onHover={onLinkHoverStable}
                  onLabelDown={beginLabelDragStable}
                  onLabelReset={(target, label) => {
                    const store = useDiagram.getState()
                    store.pushHistory()
                    store.setLabelOffset(target.id, label.which, null)
                  }}
                />
              )
            })}

            {/*
              Pastilles de jonction : là où un tronc se divise. Un croisement n'en porte pas —
              c'est ce qui les distingue, comme sur un schéma électrique.
            */}
            {jonctions.map((jonction, index) => {
              const link = liens.find((item) => item.id === jonction.fil)
              if (!link) return null
              const double = (regroupes?.brins.get(link.id)?.length ?? 1) > 1
              const largeur = Math.max(1, LINKS[link.kind].width * styleLiens.linkWidth)
              return (
                <circle
                  key={`jonction-${index}`}
                  data-couche="jonction"
                  cx={jonction.x}
                  cy={jonction.y}
                  r={(double ? largeur * 1.5 : largeur) * 0.5 + 1.7}
                  fill={linkColorFor(link, osi, diagram.vlans) ?? LINKS[link.kind].color}
                  opacity={display.dimmed.has(link.id) || eteints?.links.has(link.id) === true ? 0.16 : 1}
                  pointerEvents="none"
                />
              )
            })}

            {/*
              Titres des cadres, avec les tracés rangés : écrits après les liaisons. Le tracé
              leur cherche un endroit que rien ne traverse ; s'il n'y en a pas, le titre reste
              lisible, la liaison passant derrière lui.
            */}
            {tracesRanges && (
              <g data-couche="groupe">
                {familles.map((famille) =>
                  famille.label
                    ? titreCadre('famille', famille, texteDuTitre('famille', famille.label), couleurFamille(famille.label))
                    : null,
                )}
                {sites.map((site) =>
                  site.label ? titreCadre('site', site, texteDuTitre('site', site.label), '#64748b', 'site') : null,
                )}
                {zones.map((zone) =>
                  zone.label ? titreCadre('zone', zone, texteDuTitre('zone', zone.label), '#64748b', 'zone') : null,
                )}
                {clusters.map((cluster) =>
                  cluster.label
                    ? titreCadre(
                        'grappe',
                        cluster,
                        texteDuTitre('grappe', cluster.label, complementGrappe(cluster.label)),
                        couleurGrappe(cluster.label, diagram.clusterColors),
                        'cluster',
                      )
                    : null,
                )}
              </g>
            )}

            {source && cursor && (
              <path
                data-export="false"
                d={`M ${source.x} ${source.y} L ${cursor.x} ${cursor.y}`}
                stroke="#059669"
                strokeWidth={2}
                strokeDasharray="6 5"
                fill="none"
                pointerEvents="none"
              />
            )}

            {display.nodes.map((node) => {
              const own = realIds.get(node.id) ?? [node.id]
              return (
                <NodeShape
                  key={node.id}
                  node={node}
                  selected={own.every((id) => selectedNodes.includes(id))}
                  isConnectSource={connectFrom === node.id}
                  showIp={showIp}
                  showVlans={showVlans}
                  flagged={own.some((id) => flagged.has(id))}
                  dimmed={display.dimmed.has(node.id) || eteints?.nodes.has(node.id) === true}
                  style={style}
                  apparence={apparence}
                  onPointerDown={onNodePointerDownStable}
                  onDoubleClick={() => node.group && useDiagram.getState().toggleCollapse(node.group.key)}
                  onHover={onNodeHoverStable}
                />
              )
            })}

            {/*
              Légende et cartouche : posés sous le schéma, dans le même repère. Le cadrage de
              l'export les englobe donc naturellement, sans mise en page particulière.
            */}
            {showLegend && (
              <LegendShape diagram={diagram} x={bounds.minX} y={bounds.maxY + 46} />
            )}
            {diagram.titleBlock?.show && (
              <TitleBlockShape
                diagram={diagram}
                x={Math.max(
                  bounds.maxX - titleBlockSize(diagram).width,
                  showLegend ? bounds.minX + legendSize(diagram).width + 24 : bounds.minX,
                )}
                y={bounds.maxY + 46}
              />
            )}

            {lasso && (lasso.width > 2 || lasso.height > 2) && (
              <rect
                data-export="false"
                x={lasso.x}
                y={lasso.y}
                width={lasso.width}
                height={lasso.height}
                fill="#2563eb"
                fillOpacity={0.08}
                stroke="#2563eb"
                strokeWidth={1.4}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}

            {/* Notes et flèches : au-dessus des équipements, ce sont elles qu'on vient lire. */}
            {(diagram.annotations ?? [])
              .filter((annotation) => annotation.kind !== 'zone')
              .map((annotation) => (
                <AnnotationShape
                  key={annotation.id}
                  annotation={annotation}
                  selected={selectedAnnotations.includes(annotation.id)}
                  editable={!locked}
                  onPointerDown={onAnnotationPointerDownStable}
                  onHandleDown={onAnnotationHandleDownStable}
                  onDoubleClick={ouvrirEditionAnnotationStable}
                />
              ))}

            {/* Poignées de tracé : au-dessus des équipements pour rester attrapables. */}
            {display.links.map((link) => {
              if (locked || !selectedLinks.includes(link.id) || !isRealLinkStable(link.id)) return null
              // Un faisceau se sélectionne d'un bloc : ses brins n'ont pas de tracé à eux.
              if (regroupes && (regroupes.brins.get(regroupes.porteur.get(link.id) ?? link.id)?.length ?? 1) > 1) return null
              const from = nodeById.get(link.from)
              const to = nodeById.get(link.to)
              if (!from || !to) return null
              return (
                <LinkHandles
                  key={`handles-${link.id}`}
                  link={link}
                  from={from}
                  to={to}
                  geometry={tracesRanges ? geometries.get(link.id) : undefined}
                  style={linkStyle}
                  offset={linkOffsets.get(link.id) ?? 0}
                  onWaypointDown={(event, target, index) => beginWaypointDragStable(event, target, index, false)}
                  onWaypointRemove={removeWaypointStable}
                  onInsertDown={(event, target, index, point) =>
                    beginWaypointDragStable(event, target, index, true, point)
                  }
                  onEndpointDown={beginEndpointDragStable}
                  onEndpointReset={(target) => useDiagram.getState().clearLinkAttach(target.id)}
                />
              )
            })}

            {/*
              Poignées des cadres de couche. Elles vivent dans la couche des poignées : posées
              plus bas, le tracé de saisie d'une liaison les recouvrirait.
            */}
            {cadresCouches.map((cadre) => (
              <g key={`poignees-couche-${cadre.rang}`} data-export="false">
                {/* Poignée de déplacement, posée en marge du cadre : elle ne recouvre rien. */}
                <g
                  data-export="false"
                  data-poignee={`couche-${cadre.rang}`}
                  transform={`translate(${direction === 'TB' ? cadre.x - 9 : cadre.centreX - 14}, ${
                    direction === 'TB' ? cadre.centreY - 14 : cadre.y - 9
                  })`}
                  style={{ cursor: locked ? 'default' : 'move' }}
                  onPointerDown={(event) => beginLayerDragStable(event, cadre.rang, 'deplacer', cadre)}
                >
                  <title>Glisser pour déplacer toute la couche</title>
                  <rect
                    width={direction === 'TB' ? 18 : 28}
                    height={direction === 'TB' ? 28 : 18}
                    rx={6}
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeWidth={1.2}
                  />
                  {[0, 1, 2].map((rangee) => (
                    <g key={rangee} fill="#94a3b8">
                      <circle cx={direction === 'TB' ? 7 : 9 + rangee * 5} cy={direction === 'TB' ? 9 + rangee * 5 : 7} r={1.3} />
                      <circle cx={direction === 'TB' ? 11 : 9 + rangee * 5} cy={direction === 'TB' ? 9 + rangee * 5 : 11} r={1.3} />
                    </g>
                  ))}
                </g>

                {/* Bords longs : étaler ou resserrer. */}
                {(direction === 'TB'
                  ? [
                      { bord: 'debut' as const, x: cadre.x, y: cadre.y, w: 10, h: cadre.height, curseur: 'ew-resize' },
                      { bord: 'fin' as const, x: cadre.x + cadre.width - 10, y: cadre.y, w: 10, h: cadre.height, curseur: 'ew-resize' },
                      { bord: 'marge' as const, x: cadre.x, y: cadre.y, w: cadre.width, h: 8, curseur: 'ns-resize' },
                      { bord: 'marge' as const, x: cadre.x, y: cadre.y + cadre.height - 8, w: cadre.width, h: 8, curseur: 'ns-resize' },
                    ]
                  : [
                      { bord: 'debut' as const, x: cadre.x, y: cadre.y, w: cadre.width, h: 10, curseur: 'ns-resize' },
                      { bord: 'fin' as const, x: cadre.x, y: cadre.y + cadre.height - 10, w: cadre.width, h: 10, curseur: 'ns-resize' },
                      { bord: 'marge' as const, x: cadre.x, y: cadre.y, w: 8, h: cadre.height, curseur: 'ew-resize' },
                      { bord: 'marge' as const, x: cadre.x + cadre.width - 8, y: cadre.y, w: 8, h: cadre.height, curseur: 'ew-resize' },
                    ]
                ).map((poignee, index) => (
                  <rect
                    key={`poignee-${cadre.rang}-${poignee.bord}-${index}`}
                    data-export="false"
                    x={poignee.x}
                    y={poignee.y}
                    width={poignee.w}
                    height={poignee.h}
                    fill="transparent"
                    style={{ cursor: locked ? 'default' : poignee.curseur }}
                    onPointerDown={(event) => beginLayerDragStable(event, cadre.rang, poignee.bord, cadre)}
                  >
                    <title>
                      {poignee.bord === 'marge'
                        ? 'Glisser pour agrandir ou resserrer le cadre'
                        : 'Glisser pour étaler ou resserrer les équipements de la couche'}
                    </title>
                  </rect>
                ))}
              </g>
            ))}

            {/*
              Agrégats de liens : l'ovale qui encercle les brins d'un port-channel. Dessiné en
              dernier, pour rester attrapable : les poignées de tracé et les bords de cadre de
              couche sont des zones invisibles qui, sinon, passent devant l'anneau.
            */}
            {showLags &&
              detail !== 'summary' &&
              ovales.map(({ agregat, ovale }) => (
                <AggregateShape
                  key={agregat.id}
                  agregat={agregat}
                  ovale={ovale}
                  surbrillance={agregat.membres.some((membre) => selectedLinks.includes(membre.id))}
                  details={showSpeeds}
                  editable={!locked}
                  onSelect={
                    locked
                      ? undefined
                      : () =>
                          useDiagram
                            .getState()
                            .select({ links: agregat.membres.map((membre) => membre.id) })
                  }
                  onRingDown={(event) => beginLagDragStable(event, agregat, ovale, 'anneau')}
                  onLabelDown={(event) => beginLagDragStable(event, agregat, ovale, 'etiquette')}
                  onReset={() => {
                    const store = useDiagram.getState()
                    store.pushHistory()
                    store.setLagPlacement(
                      agregat.membres.map((membre) => membre.id),
                      { shift: null, offset: null },
                    )
                    store.notify('Ovale replacé automatiquement.')
                  }}
                  onRename={() =>
                    ouvrirEditionStable('agregat', agregat.membres.map((membre) => membre.id).join(','), agregat.nom, {
                      x: ovale.labelX - 60,
                      y: ovale.labelY - 10,
                    })
                  }
                />
              ))}

            {/*
              Analyse d'impact : un halo dit l'état de chaque équipement, sans toucher au dessin
              du schéma lui-même — on doit pouvoir lire les deux en même temps.
            */}
            {/*
              Projecteur : le chemin qu'on vient de demander à voir.

              Il bat quelques secondes puis s'efface de lui-même. Posé par-dessus les
              liaisons mais sans capter le pointeur, il montre sans gêner — et il est exclu
              des exports, parce qu'un repère de lecture n'appartient pas au document.
            */}
            {projecteurLiens.length > 0 && (
              <g data-export="false" pointerEvents="none">
                {projecteurLiens.map((id) => {
                  const geometry = geometries.get(id)
                  if (!geometry) return null
                  return (
                    <path
                      key={`projecteur-${id}`}
                      className="trait-clignotant"
                      d={geometry.d}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={11}
                      strokeLinecap="round"
                    />
                  )
                })}
              </g>
            )}

            {impact && (
              <g data-export="false" pointerEvents="none">
                {display.nodes.map((node) => {
                  if (node.group) return null
                  const etat = impact.etats.get(node.id)
                  if (!etat || etat === 'intact') return null
                  return (
                    <rect
                      key={`impact-${node.id}`}
                      x={node.x - boite.w / 2 - 4}
                      y={node.y - boite.h / 2 - 4}
                      width={boite.w + 8}
                      height={boite.h + 8}
                      rx={12}
                      fill={COULEURS_IMPACT[etat]}
                      fillOpacity={etat === 'panne' ? 0.2 : 0.11}
                      stroke={COULEURS_IMPACT[etat]}
                      strokeWidth={etat === 'panne' ? 2.4 : 1.8}
                      strokeDasharray={etat === 'fragile' ? '6 4' : undefined}
                    />
                  )
                })}
                {/*
                  Les liaisons coupées battent.

                  La croix dit « celle-ci est morte » quand on la cherche ; le clignotement le
                  dit quand on ne la cherche pas encore. Sur un schéma de deux cents
                  équipements, c'est la différence entre trouver et balayer.
                */}
                {display.links.map((link) => {
                  if (!impact.liensCoupes.has(link.id)) return null
                  const geometry = geometries.get(link.id)
                  if (!geometry) return null
                  return (
                    <path
                      key={`clignotement-coupe-${link.id}`}
                      className="trait-clignotant"
                      d={geometry.d}
                      fill="none"
                      stroke={COULEURS_IMPACT.panne}
                      strokeWidth={9}
                      strokeLinecap="round"
                    />
                  )
                })}

                {/* Liaisons hors service : marquées d'une croix à mi-parcours. */}
                {display.links.map((link) => {
                  if (!impact.liensCoupes.has(link.id)) return null
                  const geometry = geometries.get(link.id)
                  if (!geometry) return null
                  const milieu = pointAlong(geometry.points, pathLength(geometry.points) / 2, false, 0.5)
                  return (
                    <g
                      key={`coupe-${link.id}`}
                      stroke={COULEURS_IMPACT.panne}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                      transform={`translate(${milieu.x}, ${milieu.y})`}
                    >
                      <circle r={8} fill="#ffffff" stroke={COULEURS_IMPACT.panne} strokeWidth={1.6} />
                      <path d="M -4 -4 l 8 8" />
                      <path d="M 4 -4 l -8 8" />
                    </g>
                  )
                })}

                {/* Croix sur ce qui est déclaré en panne : l'état le plus fort se voit de loin. */}
                {display.nodes.map((node) => {
                  if (node.group || impact.etats.get(node.id) !== 'panne') return null
                  return (
                    <g key={`croix-${node.id}`} stroke={COULEURS_IMPACT.panne} strokeWidth={3} strokeLinecap="round">
                      <path d={`M ${node.x - 14} ${node.y - 14} l 28 28`} />
                      <path d={`M ${node.x + 14} ${node.y - 14} l -28 28`} />
                    </g>
                  )
                })}
              </g>
            )}

      </>
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [titresPoses, apparence, bands, bounds, cadresCouches, catalogRevision, clusterVips, clusters, connectFrom, crossings, detail, diagram, direction, display, eteints, familles, flagged, geometries, jonctions, liens, regroupes, recette, styleLiens, tracesRanges, impact, labels, labelsLocked, linkOffsets, linkStyle, locked, nodeById, osi, ovales, projecteurLiens, rails, realIds, selectedAnnotations, selectedLinks, selectedNodes, showInterco, showIp, showLags, showLegend, showSpeeds, showVlans, sites, source, style, usagesAffiches, zones, beginEndpointDragStable, beginLabelDragStable, beginLagDragStable, beginLayerDragStable, beginWaypointDragStable, onAnnotationHandleDownStable, onAnnotationPointerDownStable, onLinkHoverStable, onLinkPointerDownStable, onNodeHoverStable, onNodePointerDownStable, ouvrirEditionStable, ouvrirEditionAnnotationStable, removeWaypointStable, isRealLinkStable],
  )


  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden"
      style={{ background: fond.surface }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        className="h-full w-full touch-none select-none"
        onPointerDown={onBackgroundPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        style={{ cursor: mode === 'connect' ? 'crosshair' : 'default' }}
      >
        <defs>
          {fond.motif === 'quadrille' ? (
            <pattern
              id="netschema-grid"
              width={pasFond * 5}
              height={pasFond * 5}
              patternUnits="userSpaceOnUse"
              patternTransform={`translate(${view.tx % (pasFond * 5)}, ${view.ty % (pasFond * 5)})`}
            >
              <path
                d={[1, 2, 3, 4].map((n) => `M ${n * pasFond} 0 V ${pasFond * 5} M 0 ${n * pasFond} H ${pasFond * 5}`).join(' ')}
                fill="none"
                stroke={fond.trait}
                strokeWidth={1}
              />
              <path d={`M ${pasFond * 5} 0 L 0 0 0 ${pasFond * 5}`} fill="none" stroke={fond.fort ?? fond.trait} strokeWidth={1} />
            </pattern>
          ) : (
            <pattern
              id="netschema-grid"
              width={pasFond}
              height={pasFond}
              patternUnits="userSpaceOnUse"
              // Décalé d'un demi-pas pour les points et les croix : le repère tombe sur
              // l'intersection de la grille sans être coupé par le bord du motif.
              patternTransform={
                fond.motif === 'lignes'
                  ? `translate(${view.tx % pasFond}, ${view.ty % pasFond})`
                  : `translate(${(view.tx % pasFond) - pasFond / 2}, ${(view.ty % pasFond) - pasFond / 2})`
              }
            >
              {fond.motif === 'lignes' && <path d={`M ${pasFond} 0 L 0 0 0 ${pasFond}`} fill="none" stroke={fond.trait} strokeWidth={1} />}
              {fond.motif === 'points' && <circle cx={pasFond / 2} cy={pasFond / 2} r={1.1} fill={fond.trait} />}
              {fond.motif === 'croix' && (
                <path
                  d={`M ${pasFond / 2 - 3} ${pasFond / 2} h 6 M ${pasFond / 2} ${pasFond / 2 - 3} v 6`}
                  fill="none"
                  stroke={fond.trait}
                  strokeWidth={1}
                  strokeLinecap="round"
                />
              )}
            </pattern>
          )}
        </defs>

        {showGrid && <rect data-export="false" width="100%" height="100%" fill="url(#netschema-grid)" />}

        <g data-export-root transform={`translate(${view.tx}, ${view.ty}) scale(${view.zoom})`}>
          {scene}
          {/*
            Repères d'accroche : ils n'apparaissent qu'au moment utile — quand on tire une
            extrémité ou qu'on relie — et disent, avant le clic, où la liaison se branchera.
          */}
          {accroche &&
            (() => {
              const cible = nodeById.get(accroche.nodeId)
              if (!cible) return null
              const retenu = attachToPoint(cible, accroche.attach)
              // Les repères gardent leur taille à l'écran : à 40 % de zoom, des pastilles
              // réduites d'autant ne se verraient plus.
              const echelle = 1 / Math.max(0.2, view.zoom)
              return (
                <g key="reperes" data-export="false" pointerEvents="none">
                  <rect
                    x={cible.x - boite.w / 2 - 3}
                    y={cible.y - boite.h / 2 - 3}
                    width={boite.w + 6}
                    height={boite.h + 6}
                    rx={10}
                    fill="none"
                    stroke="#059669"
                    strokeWidth={1.4 * echelle}
                    strokeDasharray={`${5 * echelle} ${4 * echelle}`}
                    opacity={0.75}
                  />
                  {ANCHOR_RING.map((repere) => {
                    const point = attachToPoint(cible, repere)
                    const actif =
                      Math.abs(repere.dx - accroche.attach.dx) < 0.01 &&
                      Math.abs(repere.dy - accroche.attach.dy) < 0.01
                    return (
                      <circle
                        key={`repere-${repere.dx}-${repere.dy}`}
                        cx={point.x}
                        cy={point.y}
                        r={(actif ? 5 : 2.8) * echelle}
                        fill={actif ? '#059669' : '#ffffff'}
                        stroke="#059669"
                        strokeWidth={(actif ? 2 : 1.2) * echelle}
                      />
                    )
                  })}
                  {/* Accroche posée entre deux repères (touche Alt) : on la montre quand même. */}
                  {!ANCHOR_RING.some(
                    (repere) =>
                      Math.abs(repere.dx - accroche.attach.dx) < 0.01 &&
                      Math.abs(repere.dy - accroche.attach.dy) < 0.01,
                  ) && (
                    <circle
                      cx={retenu.x}
                      cy={retenu.y}
                      r={5 * echelle}
                      fill="#059669"
                      stroke="#ffffff"
                      strokeWidth={1.6 * echelle}
                    />
                  )}
                </g>
              )
            })()}
        </g>
      </svg>

      {/*
        Saisie du texte d'une annotation : une note tient sur plusieurs lignes, un nom de
        couche non — d'où deux champs et un seul mécanisme.
      */}
      {edition?.type === 'annotation' && (
        <textarea
          data-export="false"
          autoFocus
          value={edition.valeur}
          onChange={(event) => setEdition({ ...edition, valeur: event.target.value })}
          onBlur={(event) => {
            if (editionFraiche.current) {
              event.currentTarget.focus()
              return
            }
            validerEdition(edition.valeur)
          }}
          onKeyDown={(event) => {
            // Entrée valide, Maj+Entrée passe à la ligne : le réflexe d'un champ de note.
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              validerEdition(edition.valeur)
            }
            if (event.key === 'Escape') setEdition(null)
            event.stopPropagation()
          }}
          placeholder="Texte de l’annotation (Maj+Entrée : nouvelle ligne)"
          className="absolute z-40 h-24 w-64 resize rounded-lg border border-blue-500 bg-white px-2 py-1.5 text-[12.5px] leading-snug shadow-lg outline-none"
          style={{ left: Math.max(4, edition.x), top: Math.max(4, edition.y) }}
        />
      )}

      {/* Renommage sur le schéma : couche, site, zone, grappe ou agrégat. */}
      {edition && edition.type !== 'annotation' && (
        <input
          data-export="false"
          autoFocus
          value={edition.valeur}
          onChange={(event) => setEdition({ ...edition, valeur: event.target.value })}
          onBlur={(event) => {
            // Ce premier retrait de focus n'est pas une validation : il vient du double-clic.
            if (editionFraiche.current) {
              event.currentTarget.focus()
              return
            }
            validerEdition(edition.valeur)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') validerEdition(edition.valeur)
            if (event.key === 'Escape') setEdition(null)
            event.stopPropagation()
          }}
          placeholder={
            edition.type === 'layer'
              ? 'Nom de la couche'
              : edition.type === 'agregat'
                ? 'Nom du port-channel (Po1, ag1, bond0…)'
                : 'Nouveau nom'
          }
          className="absolute z-40 h-7 w-52 rounded-lg border border-blue-500 bg-white px-2 text-[12.5px] shadow-lg outline-none"
          style={{ left: Math.max(4, edition.x), top: Math.max(4, edition.y) }}
        />
      )}

      {hoveredNode && !hovered && (
        <NodeTooltip
          node={hoveredNode.node}
          links={diagram.links}
          nodes={diagram.nodes}
          x={hoveredNode.x}
          y={hoveredNode.y}
          width={canvasSize.width}
          height={canvasSize.height}
        />
      )}

      {hovered && (
        <LinkTooltip
          link={hovered.link}
          from={diagram.nodes.find((node) => node.id === hovered.link.from)}
          to={diagram.nodes.find((node) => node.id === hovered.link.to)}
          x={hovered.x}
          y={hovered.y}
          width={canvasSize.width}
          height={canvasSize.height}
        />
      )}

      {/*
        Dire ce qu'on regarde. Une projection ressemble à un schéma et n'en est pas un : sans
        ce rappel, on croirait avoir perdu la moitié de son document.
      */}
      {projection && (
        <div
          data-export="false"
          className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 flex-col items-center gap-1"
        >
          <div className="rounded-full bg-blue-600/90 px-3.5 py-1.5 text-[11.5px] font-medium text-white shadow-sm">
            {VUES_LOGIQUES.find((item) => item.value === vueLogique)?.label} — lecture du document,
            rien n’y est modifiable
          </div>
          {/*
            Ce que la vue logique a fait des VLAN d'interconnexion. Sans cette ligne, on cherche
            le VLAN de synchronisation sur le plan de routage et l'on croit à une perte.
          */}
          {ecartLogique && (
            <div className="rounded-full bg-white/95 px-3 py-1 text-[11px] text-slate-600 shadow-sm ring-1 ring-slate-200">
              {ecartLogique}
            </div>
          )}
        </div>
      )}

      {/*
        Minicarte : elle ne s'affiche que quand elle sert, c'est-à-dire quand le schéma
        dépasse le champ visible. Sur un plan de dix boîtes, elle ne ferait que prendre la
        place d'un coin du dessin.
      */}
      {minimapOpen && deborde && (
        <Minimap
          nodes={display.nodes}
          links={display.links}
          selection={selectedNodes}
          view={view}
          canvasSize={canvasSize}
          setView={useDiagram.getState().setView}
          onClose={() => useDiagram.getState().setPanelOpen('minicarte', false)}
        />
      )}

      {/*
        Page trop chargée : mesuré sur le build de production, un redessin complet coûte
        110 ms à 29 équipements, 247 ms à 300, 618 ms à 800, puis 2 783 ms à 2 000, et le
        placement automatique 3,4 s à ce dernier palier. Le seuil est posé là où la courbe
        se casse, et l'application dit quoi faire : le document a des pages, c'est leur
        raison d'être. Le banc qui produit ces chiffres est dans tools/banc/, pour que le
        seuil se revérifie au lieu de se croire.
      */}
      {diagram.nodes.length > SEUIL_PAGE_CHARGEE && (
        <div className="pointer-events-none absolute bottom-14 right-4 max-w-[320px] rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800 shadow-sm ring-1 ring-amber-200">
          {diagram.nodes.length} équipements sur cette page : l’affichage et le placement
          automatique ralentissent nettement au-delà de {SEUIL_PAGE_CHARGEE}. Répartissez-les
          sur plusieurs pages (onglet « + » en bas).
        </div>
      )}

      {(display.hiddenNodes > 0 ||
        collapsed.length > 0 ||
        hopCount > 0 ||
        overlapCount > 0 ||
        surEquipement > 0 ||
        couloirsEtroits > 0 ||
        (tracesRanges && liens.length > 0) ||
        agregatsMasques > 0) && (
        <div className="pointer-events-none absolute bottom-4 right-4 rounded-lg bg-white/90 px-3 py-1.5 text-[11px] text-slate-500 shadow-sm ring-1 ring-slate-200">
          {[
            collapsed.length > 0 ? `${collapsed.length} groupe(s) replié(s)` : null,
            display.hiddenNodes > 0 ? `${display.hiddenNodes} équipement(s) masqué(s)` : null,
            agregatsMasques > 0 ? `${agregatsMasques} agrégat(s) sans ovale` : null,
            hopCount > 0 ? `${hopCount} croisement(s) enjambé(s)` : null,
            overlapCount > 0
              ? `${overlapCount} liaison(s) encore superposée(s)`
              : tracesRanges && liens.length > 0
                ? 'aucune liaison superposée'
                : null,
            surEquipement > 0
              ? `${surEquipement} liaison(s) sur un équipement — écartez ceux qui se chevauchent`
              : null,
            couloirsEtroits > 0 ? `${couloirsEtroits} couloir(s) trop étroit(s) — « Ranger » écarte les rangées` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}

      {diagram.nodes.length === 0 && (diagram.annotations ?? []).length === 0 && <DepartVide />}

      {mode === 'connect' && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white shadow">
          {connectFrom ? 'Cliquez sur l’équipement de destination' : 'Cliquez sur l’équipement de départ'}
        </div>
      )}
    </div>
  )
}
