import { demiAccroche } from './accroches'
import type { CadreAEviter, Rectangle } from './cadres'
import { apparenceCourante, boiteAccroche, debordBas } from './empreinte'
import { regrouperBrins, traceeALaMain, type Faisceaux } from './faisceaux'
import { tracerLibre, type FilLibre, type OptionsLibre } from './libre'
import { recetteDe, type StyleRendu } from './rendu'
import { attachToPoint, droiteCentree, ecartsDesDroites, linkGeometry, resolveSide, type LinkGeometry, type Point } from './routing'
import { traitsConfondus, type TraitASeparer } from './separer'
import { spreadAnchors, type SpreadInput } from './spread'
import { ecrireTraits, tracerFils, type Encombrement, type FilATracer, type Jonction, type TraitAEcrire, type TraitFixe } from './traces'
import { NODE_W, type LayoutDirection, type NetLink, type NetNode } from '../types'

/**
 * Tracé d'un plan entier dans un style rangé : ce que le plan de travail dessine, et ce que
 * les essais vérifient — le même calcul pour les deux.
 *
 * Deux tracés savent tenir la promesse « aucune liaison superposée » :
 *
 * - le tracé **en rangées** (`traces.ts`), qui lit le plan comme « Ranger » l'a laissé — des
 *   lignes d'équipements, des couloirs entre elles. C'est lui qui donne les schémas les plus
 *   nets, tant que le plan a bien cette forme ;
 * - le tracé **libre** (`libre.ts`), qui ne suppose rien : il contourne les équipements où
 *   qu'ils soient posés.
 *
 * Le plan se trace en trois temps :
 *
 * 1. ce que l'utilisateur a **dessiné à la main** — points de passage, côté choisi, accroche
 *    posée — est tracé d'abord, par où il l'a dit ;
 * 2. le reste est tracé **en rangées**, autour de ces tracés-là ;
 * 3. on relit le résultat. Une liaison qui passe sur un équipement, ou qui en recouvre une
 *    autre, est reprise par le tracé libre, les autres restant où elles sont. Un équipement
 *    glissé hors de sa rangée ne redessine donc pas tout le schéma ; et un plan posé
 *    entièrement à la main est tracé librement d'un bout à l'autre.
 */
export interface OptionsPlan {
  style: StyleRendu
  direction: LayoutDirection
  /** Cadres affichés (sites, zones, grappes) : les traits ne les longent pas. */
  cadres?: CadreAEviter[]
  /** Faisceaux déjà calculés, ou `null` pour dessiner chaque brin. Par défaut : selon le style. */
  faisceaux?: Faisceaux | null
  /** Ce à quoi ressemble le trait d'une liaison ; deux aspects différents ne partagent pas un tronc. */
  aspect?: (link: NetLink, double: boolean) => string
  /** Imposer un tracé plutôt que de choisir d'après le placement : pour les essais. */
  routeur?: 'rangees' | 'libre'
  /**
   * Plan tracé juste avant, quand l'utilisateur est en train de glisser un équipement ou un
   * point de passage. Seules les liaisons que le geste touche sont alors retracées, autour des
   * autres qui ne bougent pas : le plan suit la main. Le résultat est provisoire — au
   * relâcher, on retrace sans ce réglage, et le plan ne dépend plus que de ce qu'il contient.
   */
  precedent?: PlanTrace
}

/** Ce qu'un plan retient de lui-même pour être retouché pendant un geste. */
export interface MemoirePlan {
  /** Ce dont dépend le plan entier : style, sens, apparence. */
  cle: string
  /** Place et type de chaque équipement. */
  noeuds: Map<string, string>
  /** Ce qui fait le tracé de chaque liaison : extrémités, forme, points de passage, aspect. */
  liens: Map<string, string>
  /** Angles de chaque tracé à angles droits, avant arrondi. */
  angles: Map<string, Point[]>
  /** Place de chaque cadre : un titre ne reste où il est que si son cadre n'a pas bougé. */
  cadres: Map<string, string>
}

/** Tracé retenu : tout en rangées, quelques liaisons reprises librement, ou tout en libre. */
export type Routeur = 'rangees' | 'mixte' | 'libre'

export interface PlanTrace {
  /** Liaisons dessinées : une par faisceau, ou toutes. */
  fils: NetLink[]
  /** Tracé de chaque liaison, brins de faisceaux compris. */
  geometries: Map<string, LinkGeometry>
  /** Liaisons dont le tracé a été dessiné à la main. */
  main: Set<string>
  jonctions: Jonction[]
  troncs: Map<string, string>
  couloirs: Encombrement[]
  titres: Map<string, Rectangle>
  routeur: Routeur
  /** Liaisons reprises par le tracé libre. */
  reprises: number
  /**
   * Liaisons encore confondues, par paires. Il n'en reste que si l'on a imposé à deux liaisons
   * la même ligne droite, ou si le plan n'offre plus aucun passage.
   */
  restantes: [string, string][]
  /** Liaisons qui passent sur un équipement, faute d'un chemin qui le contourne. */
  traversees: number
  /** Liaisons tirées tout droit, faute de tout chemin : des équipements posés l'un sur l'autre. */
  echecs: number
  /** Tracé fait pendant un geste, à partir du plan précédent : il sera repris au relâcher. */
  provisoire: boolean
  memoire: MemoirePlan
}

const aspectHabituel = (link: NetLink, double: boolean) =>
  `${link.kind}|${link.redundant || link.dashed ? 'p' : ''}|${double ? '2' : '1'}`

/** Part des liaisons en défaut au-delà de laquelle le plan n'est plus un plan en rangées. */
const PART_LIBRE = 0.4
/** Reprises successives avant de tout confier au tracé libre. */
const REPRISES = 2
/** Part des liaisons qu'un geste peut toucher sans qu'on retrace tout le plan. */
const PART_GESTE = 0.5

const empreinteNoeud = (node: NetNode) => `${node.x}|${node.y}|${node.kind}`
const empreinteCadre = (cadre: CadreAEviter) => `${cadre.x}|${cadre.y}|${cadre.width}|${cadre.height}`

interface Boite {
  id: string
  x1: number
  y1: number
  x2: number
  y2: number
}

/** Un segment entre-t-il dans un rectangle ? */
function coupe(p: Point, q: Point, boite: Boite): boolean {
  let t0 = 0
  let t1 = 1
  const dx = q.x - p.x
  const dy = q.y - p.y
  const bords: [number, number][] = [
    [-dx, p.x - boite.x1],
    [dx, boite.x2 - p.x],
    [-dy, p.y - boite.y1],
    [dy, boite.y2 - p.y],
  ]
  for (const [pente, reste] of bords) {
    if (Math.abs(pente) < 1e-9) {
      // Longer le bord n'est pas entrer.
      if (reste <= 0) return false
      continue
    }
    const t = reste / pente
    if (pente < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return false
  }
  // Effleurer un coin n'est pas traverser.
  return (t1 - t0) * Math.hypot(dx, dy) > 1
}

const seChevauchent = (a: Boite, b: Boite | undefined) =>
  b !== undefined && a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2

/** Liaisons dont le trait passe sur un équipement qui n'est pas le leur. */
function traversantes(
  fils: FilATracer[],
  geometries: Map<string, LinkGeometry>,
  boites: Boite[],
  figures: Map<string, Boite>,
): Set<string> {
  const fautives = new Set<string>()
  const parBoite = new Map(boites.map((boite) => [boite.id, boite]))
  for (const fil of fils) {
    const points = geometries.get(fil.id)?.points
    if (!points) continue
    let x1 = Infinity
    let y1 = Infinity
    let x2 = -Infinity
    let y2 = -Infinity
    for (const p of points) {
      x1 = Math.min(x1, p.x)
      y1 = Math.min(y1, p.y)
      x2 = Math.max(x2, p.x)
      y2 = Math.max(y2, p.y)
    }
    let touche = false
    for (const boite of boites) {
      if (boite.x2 < x1 || boite.x1 > x2 || boite.y2 < y1 || boite.y1 > y2) continue
      const sien = boite.id === fil.from || boite.id === fil.to
      if (sien) {
        /*
          Son propre équipement : le premier tronçon en sort, le dernier y entre, c'est tout.
          Un trait qui repasse ensuite sur la figure la barre — on le lit comme une erreur.
        */
        const figure = figures.get(boite.id)
        if (!figure) continue
        const debut = boite.id === fil.from ? 1 : 0
        const fin = boite.id === fil.to ? points.length - 2 : points.length - 1
        for (let i = debut; i < fin && !touche; i += 1) touche = coupe(points[i], points[i + 1], figure)
      } else {
        /*
          Deux équipements serrés l'un contre l'autre : en quittant le sien, la liaison passe
          forcément sur la place de l'autre — son nom déborde sous la figure. Ce tronçon-là ne
          compte pas.
        */
        const debut = seChevauchent(boite, parBoite.get(fil.from)) ? 1 : 0
        const fin = seChevauchent(boite, parBoite.get(fil.to)) ? points.length - 2 : points.length - 1
        for (let i = debut; i < fin && !touche; i += 1) touche = coupe(points[i], points[i + 1], boite)
      }
      if (touche) break
    }
    if (touche) fautives.add(fil.id)
  }
  return fautives
}

const impose = (cote: NetLink['anchorA']) => cote !== undefined && cote !== 'auto'

export function tracerPlan(nodes: NetNode[], links: NetLink[], options: OptionsPlan): PlanTrace {
  const recette = recetteDe(options.style)
  const faisceaux = options.faisceaux === undefined ? (recette.faisceaux ? regrouperBrins(links) : null) : options.faisceaux
  const liens = faisceaux ? faisceaux.fils : links
  const parId = new Map(nodes.map((node) => [node.id, node]))
  const aspect = options.aspect ?? aspectHabituel

  // Place que prend un équipement, son nom compris : aucun trait d'une autre liaison n'y passe.
  const boite = boiteAccroche()
  const large = apparenceCourante() === 'symboles' ? 62 : NODE_W / 2
  const boites: Boite[] = nodes.map((node) => ({
    id: node.id,
    x1: node.x - large + 1,
    x2: node.x + large - 1,
    y1: node.y - boite.h / 2 + 1,
    y2: node.y + boite.h / 2 + debordBas() - 1,
  }))

  // La figure seule, à peine en retrait : ce qu'une liaison ne doit pas barrer chez elle.
  const figures = new Map<string, Boite>(
    nodes.map((node) => [
      node.id,
      { id: node.id, x1: node.x - boite.w / 2 + 3, x2: node.x + boite.w / 2 - 3, y1: node.y - boite.h / 2 + 3, y2: node.y + boite.h / 2 - 3 },
    ]),
  )

  const geometries = new Map<string, LinkGeometry>()
  const main = new Set<string>()
  const empreintes = new Map<string, string>()
  /** Tracées avec les autres, par le tracé en rangées. */
  const fils: FilATracer[] = []
  /** Dessinées à la main, à angles droits : elles passent par leurs points, sur le quadrillage. */
  const dessinees: FilLibre[] = []
  /** Droites ou courbes : la forme est imposée, on ne peut que les écarter l'une de l'autre. */
  const formes: { link: NetLink; from: NetNode; to: NetNode }[] = []
  for (const link of liens) {
    const from = parId.get(link.from)
    const to = parId.get(link.to)
    if (!from || !to) continue
    const double = (faisceaux?.brins.get(link.id)?.length ?? 1) > 1
    const fil: FilATracer = { id: link.id, from: link.from, to: link.to, aspect: aspect(link, double) }
    empreintes.set(
      link.id,
      JSON.stringify([link.from, link.to, link.shape, link.waypoints, link.anchorA, link.anchorB, link.attachA, link.attachB, fil.aspect]),
    )
    if (link.shape === 'straight' || link.shape === 'curved') {
      main.add(link.id)
      formes.push({ link, from, to })
      continue
    }
    if (!traceeALaMain(link)) {
      fils.push(fil)
      continue
    }
    const passages = (link.waypoints ?? []).map((point) => ({ x: point.x, y: point.y }))
    const strictA = link.attachA !== undefined || impose(link.anchorA)
    const strictB = link.attachB !== undefined || impose(link.anchorB)
    // Une forme « à angles droits » imposée sans rien d'autre ne dit rien de plus que le style.
    if (passages.length === 0 && !strictA && !strictB) {
      fils.push(fil)
      continue
    }
    main.add(link.id)
    dessinees.push({
      ...fil,
      passages,
      // Sans point de passage ni côté choisi à ce bout, le tracé prend le côté qui convient.
      coteA: strictA || passages.length > 0 ? resolveSide(from, passages[0] ?? to, { forced: link.anchorA, attach: link.attachA }) : undefined,
      coteB:
        strictB || passages.length > 0
          ? resolveSide(to, passages[passages.length - 1] ?? from, { forced: link.anchorB, attach: link.attachB })
          : undefined,
      strictA,
      strictB,
      pointA: link.attachA ? attachToPoint(from, link.attachA) : undefined,
      pointB: link.attachB ? attachToPoint(to, link.attachB) : undefined,
    })
  }

  /* ---- 1. Les formes imposées, puis les tracés à la main ------------------------------- */

  const fixes: TraitFixe[] = []
  if (formes.length > 0) {
    // Deux droites qui quittent un équipement du même côté n'en partent pas du même point. Entre
    // deux silhouettes, une droite vise les centres : elle ne prend pas de place sur un côté.
    const entrees: SpreadInput[] = formes.map(({ link, from, to }) => {
      const premier = link.waypoints?.[0] ?? to
      const dernier = link.waypoints?.[link.waypoints.length - 1] ?? from
      const centree = droiteCentree(link.shape)
      return {
        id: link.id,
        a: {
          nodeId: link.from,
          side: resolveSide(from, premier, { forced: link.anchorA, attach: link.attachA }),
          toward: { x: premier.x, y: premier.y },
          fixed: link.attachA !== undefined || centree,
        },
        b: {
          nodeId: link.to,
          side: resolveSide(to, dernier, { forced: link.anchorB, attach: link.attachB }),
          toward: { x: dernier.x, y: dernier.y },
          fixed: link.attachB !== undefined || centree,
        },
      }
    })
    const ecarts = spreadAnchors(entrees)
    // Plusieurs droites sur le même axe — mêmes équipements, ou équipements alignés — courent
    // côte à côte, pas l'une sur l'autre.
    const cotes = ecartsDesDroites(
      formes
        .filter(({ link }) => droiteCentree(link.shape) && !link.waypoints?.length)
        .map(({ link, from, to }) => ({ id: link.id, a: { x: from.x, y: from.y }, b: { x: to.x, y: to.y } })),
    )
    for (const { link, from, to } of formes) {
      const ecart = ecarts.get(link.id)
      const geometry = linkGeometry(from, to, {
        style: 'orthogonal',
        shape: link.shape,
        offset: droiteCentree(link.shape) ? cotes.get(link.id) : undefined,
        waypoints: link.waypoints,
        anchorA: link.anchorA,
        anchorB: link.anchorB,
        attachA: link.attachA,
        attachB: link.attachB,
        offsetA: ecart?.offsetA,
        offsetB: ecart?.offsetB,
      })
      geometries.set(link.id, geometry)
      // Une courbe ne suit pas sa ligne brisée : les autres liaisons ne peuvent que l'approcher.
      if (geometry.shape !== 'curved') fixes.push({ id: link.id, points: geometry.points, from: link.from, to: link.to })
    }
  }

  const reglages: OptionsLibre = {
    direction: options.direction,
    coins: recette.coins,
    cadres: options.cadres,
    figure: (type) => ({ largeur: demiAccroche(type, 'TB'), hauteur: demiAccroche(type, 'LR') }),
  }
  const parDessin = new Set(dessinees.map((fil) => fil.id))
  /** Compte des défauts d'un jeu de tracés : liaisons confondues, liaisons sur un équipement. */
  const relire = (traces: Map<string, LinkGeometry>, troncs: Map<string, string>) => {
    const tous: TraitASeparer[] = []
    for (const link of liens) {
      const geometry = traces.get(link.id) ?? geometries.get(link.id)
      if (!geometry || geometry.shape === 'curved') continue
      tous.push({ id: link.id, points: geometry.points, tronc: troncs.get(link.id) })
    }
    return { restantes: traitsConfondus(tous), sur: traversantes(fils, traces, boites, figures) }
  }
  /** Une liaison dessinée à la main : ses poignées se posent là où le trait passe vraiment. */
  const avecPoignees = (geometry: LinkGeometry, passages: Point[]): LinkGeometry => ({
    ...geometry,
    nodes: [geometry.points[0], ...passages, geometry.points[geometry.points.length - 1]],
    waypoints: passages,
  })
  const cle = `${options.style}|${options.direction}|${apparenceCourante()}|${faisceaux ? 'faisceaux' : 'brins'}`
  const cadresConnus = new Map<string, string>()
  for (const cadre of options.cadres ?? []) if (cadre.cle) cadresConnus.set(cadre.cle, empreinteCadre(cadre))

  /* ---- Pendant un geste : on ne retrace que ce que le geste touche ----------------------- */

  const retoucher = (precedent: PlanTrace): PlanTrace | null => {
    const memoire = precedent.memoire
    if (memoire.cle !== cle || memoire.noeuds.size !== nodes.length || memoire.liens.size !== empreintes.size) return null
    const bouges = new Set<string>()
    for (const node of nodes) {
      const connu = memoire.noeuds.get(node.id)
      if (connu === undefined) return null
      if (connu !== empreinteNoeud(node)) bouges.add(node.id)
    }
    for (const id of empreintes.keys()) if (!memoire.liens.has(id)) return null

    const droits: FilLibre[] = [...dessinees, ...fils]
    const aReprendre = new Set<string>()
    const deplacees = boites.filter((item) => bouges.has(item.id))
    for (const fil of droits) {
      const points = precedent.geometries.get(fil.id)?.points
      if (
        !points ||
        !memoire.angles.has(fil.id) ||
        memoire.liens.get(fil.id) !== empreintes.get(fil.id) ||
        bouges.has(fil.from) ||
        bouges.has(fil.to)
      ) {
        aReprendre.add(fil.id)
        continue
      }
      // Une liaison qui ne bouge pas, mais sur laquelle on vient de glisser un équipement.
      let barree = false
      for (const item of deplacees) {
        for (let i = 0; i < points.length - 1 && !barree; i += 1) barree = coupe(points[i], points[i + 1], item)
        if (barree) break
      }
      if (barree) aReprendre.add(fil.id)
    }
    // Un tronc se reprend en entier.
    for (const id of [...aReprendre]) {
      const tronc = precedent.troncs.get(id)
      if (tronc === undefined) continue
      for (const [autre, autreCle] of precedent.troncs) if (autreCle === tronc) aReprendre.add(autre)
    }
    // Le geste emporte la moitié du plan : autant tout retracer.
    if (aReprendre.size > PART_GESTE * droits.length) return null

    const gardees: TraitFixe[] = [...fixes]
    const troncs = new Map<string, string>()
    for (const fil of droits) {
      if (aReprendre.has(fil.id)) continue
      geometries.set(fil.id, precedent.geometries.get(fil.id)!)
      gardees.push({ id: fil.id, points: memoire.angles.get(fil.id)!, from: fil.from, to: fil.to })
      const tronc = precedent.troncs.get(fil.id)
      if (tronc !== undefined) troncs.set(fil.id, tronc)
    }
    // Un titre reste où le plan précédent l'avait glissé, tant que son cadre n'a pas bougé.
    const titres = new Map<string, Rectangle>()
    const cadres = options.cadres?.map((cadre) => {
      const place = cadre.cle ? precedent.titres.get(cadre.cle) : undefined
      if (!cadre.cle || !place || memoire.cadres.get(cadre.cle) !== empreinteCadre(cadre)) return cadre
      titres.set(cadre.cle, place)
      return { ...cadre, titre: place }
    })
    let jonctions = precedent.jonctions.filter((jonction) => !aReprendre.has(jonction.fil))
    let echecs = 0
    const repris = droits.filter((fil) => aReprendre.has(fil.id))
    if (repris.length > 0) {
      const libre = tracerLibre(nodes, repris, { ...reglages, cadres, troncs: recette.troncs, fixes: gardees })
      echecs = libre.echecs
      for (const fil of repris) {
        const geometry = libre.geometries.get(fil.id)
        if (!geometry) continue
        geometries.set(
          fil.id,
          parDessin.has(fil.id) ? avecPoignees(geometry, libre.passages.get(fil.id) ?? fil.passages ?? []) : geometry,
        )
      }
      for (const [id, tronc] of libre.troncs) troncs.set(id, `geste:${tronc}`)
      jonctions = [...jonctions, ...libre.jonctions]
    }
    const bilan = relire(geometries, troncs)
    if (faisceaux) {
      for (const [id, porteur] of faisceaux.porteur) {
        const geometry = geometries.get(porteur)
        if (geometry && !geometries.has(id)) geometries.set(id, geometry)
      }
    }
    return {
      fils: liens,
      geometries,
      main,
      jonctions,
      troncs,
      couloirs: precedent.couloirs,
      titres,
      routeur: precedent.routeur,
      reprises: aReprendre.size,
      restantes: bilan.restantes,
      traversees: bilan.sur.size,
      echecs,
      provisoire: true,
      memoire,
    }
  }
  if (options.precedent && options.routeur === undefined) {
    const retouche = retoucher(options.precedent)
    if (retouche) return retouche
  }

  /* ---- Le plan entier ---------------------------------------------------------------------- */

  let echecs = 0
  /** Ce qui a été écrit, calcul par calcul : les coins coupés se règlent sur l'ensemble. */
  let ecritsMain: TraitAEcrire[] = []
  let ecrits: TraitAEcrire[] = []
  if (dessinees.length > 0) {
    const trace = tracerLibre(nodes, dessinees, { ...reglages, fixes })
    echecs += trace.echecs
    ecritsMain = trace.ecrits
    for (const fil of dessinees) {
      const geometry = trace.geometries.get(fil.id)
      if (!geometry) continue
      geometries.set(fil.id, avecPoignees(geometry, trace.passages.get(fil.id) ?? fil.passages ?? []))
      const angles = trace.angles.get(fil.id)
      if (angles) fixes.push({ id: fil.id, points: angles, from: fil.from, to: fil.to })
    }
  }

  /* ---- 2. Le reste, en rangées ; 3. ce qui ne passe pas, en libre ------------------------ */

  const enRangees = () =>
    tracerFils(nodes, fils, {
      direction: options.direction,
      troncs: recette.troncs,
      coins: recette.coins,
      cadres: options.cadres,
      accroche: (type) => demiAccroche(type, options.direction),
      fixes,
    })

  let traces = new Map<string, LinkGeometry>()
  let jonctions: Jonction[] = []
  let troncs = new Map<string, string>()
  let couloirs: Encombrement[] = []
  let titres = new Map<string, Rectangle>()
  let routeur: Routeur = 'rangees'
  let reprises = 0
  let bilan = { restantes: [] as [string, string][], sur: new Set<string>() }

  const toutEnLibre = () => {
    const libre = tracerLibre(nodes, fils, { ...reglages, troncs: recette.troncs, fixes })
    const relu = relire(libre.geometries, libre.troncs)
    return { libre, relu, defauts: relu.restantes.length + relu.sur.size + libre.echecs }
  }

  if (fils.length > 0 && options.routeur === 'libre') {
    const { libre, relu } = toutEnLibre()
    traces = libre.geometries
    ecrits = libre.ecrits
    jonctions = libre.jonctions
    troncs = libre.troncs
    routeur = 'libre'
    reprises = fils.length
    echecs += libre.echecs
    bilan = relu
  } else if (fils.length > 0) {
    const rangees = enRangees()
    traces = rangees.geometries
    ecrits = rangees.ecrits
    jonctions = rangees.jonctions
    troncs = rangees.troncs
    couloirs = rangees.couloirs
    titres = rangees.titres
    bilan = relire(traces, troncs)

    const parFil = new Map(fils.map((fil) => [fil.id, fil]))
    /** Liaisons à reprendre : celles en défaut, et tout leur tronc avec elles. */
    const aReprendre = new Set<string>()
    const ajouter = (id: string) => {
      if (!parFil.has(id) || aReprendre.has(id)) return
      aReprendre.add(id)
      const tronc = rangees.troncs.get(id)
      if (tronc === undefined) return
      for (const [autre, cle] of rangees.troncs) if (cle === tronc) aReprendre.add(autre)
    }
    const noter = (relu: typeof bilan) => {
      for (const id of relu.sur) ajouter(id)
      for (const [a, b] of relu.restantes) {
        ajouter(a)
        ajouter(b)
      }
    }
    noter(bilan)
    for (const fil of fils) {
      // Une rangée qui n'en est pas une — un escalier, une pile : ses liaisons se tracent librement.
      if (rangees.irreguliers.has(fil.from) || rangees.irreguliers.has(fil.to)) ajouter(fil.id)
      // Un trait en biais entre deux voisins mal alignés : repris à angles droits.
      const angles = rangees.angles.get(fil.id)
      if (!angles) continue
      for (let i = 0; i < angles.length - 1; i += 1) {
        if (Math.abs(angles[i + 1].x - angles[i].x) > 2 && Math.abs(angles[i + 1].y - angles[i].y) > 2) {
          ajouter(fil.id)
          break
        }
      }
    }

    if (options.routeur === undefined && aReprendre.size > 0) {
      let defauts = bilan.restantes.length + bilan.sur.size
      let regle = false
      let echecsReprise = 0
      // Les titres de cadres ont déjà glissé hors des traits en rangées : on les évite là où ils sont.
      const cadres = options.cadres?.map((cadre) => {
        const place = cadre.cle ? rangees.titres.get(cadre.cle) : undefined
        return place ? { ...cadre, titre: place } : cadre
      })
      for (let tour = 0; tour < REPRISES && aReprendre.size <= PART_LIBRE * fils.length; tour += 1) {
        const gardees: TraitFixe[] = []
        for (const fil of fils) {
          const angles = rangees.angles.get(fil.id)
          if (angles && !aReprendre.has(fil.id)) gardees.push({ id: fil.id, points: angles, from: fil.from, to: fil.to })
        }
        const libre = tracerLibre(
          nodes,
          fils.filter((fil) => aReprendre.has(fil.id)),
          { ...reglages, cadres, troncs: recette.troncs, fixes: [...fixes, ...gardees] },
        )
        const melange = new Map(rangees.geometries)
        for (const [id, geometry] of libre.geometries) melange.set(id, geometry)
        const troncsMeles = new Map<string, string>()
        for (const [id, cle] of rangees.troncs) if (!aReprendre.has(id)) troncsMeles.set(id, cle)
        for (const [id, cle] of libre.troncs) troncsMeles.set(id, `libre:${cle}`)
        const relu = relire(melange, troncsMeles)
        const restants = relu.restantes.length + relu.sur.size + libre.echecs
        if (restants <= defauts) {
          defauts = restants
          traces = melange
          ecrits = [...rangees.ecrits.filter((trait) => !libre.geometries.has(trait.id)), ...libre.ecrits]
          echecsReprise = libre.echecs
          troncs = troncsMeles
          jonctions = [...rangees.jonctions.filter((jonction) => !aReprendre.has(jonction.fil)), ...libre.jonctions]
          routeur = 'mixte'
          reprises = aReprendre.size
          bilan = relu
        }
        if (restants === 0) {
          regle = true
          break
        }
        // Ce qui gêne encore est repris à son tour, avec ses voisines.
        const avant = aReprendre.size
        noter(relu)
        if (aReprendre.size === avant) break
      }
      if (!regle) {
        // Trop de liaisons en défaut : ce n'est pas un plan en rangées. Tout est tracé librement.
        const tout = toutEnLibre()
        if (tout.defauts <= defauts) {
          echecsReprise = 0
          traces = tout.libre.geometries
          ecrits = tout.libre.ecrits
          jonctions = tout.libre.jonctions
          troncs = tout.libre.troncs
          couloirs = []
          titres = new Map()
          routeur = 'libre'
          reprises = fils.length
          echecs += tout.libre.echecs
          bilan = tout.relu
        }
      }
      echecs += echecsReprise
    }
  } else {
    bilan = relire(traces, troncs)
  }

  /*
    Coins coupés : deux biais de même pente, l'un derrière l'autre, se liraient comme un seul
    trait. Chaque calcul l'évite chez lui ; quand le plan en mêle plusieurs — tracés à la main,
    rangées, reprises — on réécrit le tout ensemble.
  */
  if (recette.coins === 'coupes' && (ecritsMain.length > 0 || routeur === 'mixte' || fixes.length > 0)) {
    // Une droite tirée en biais compte aussi : un coin coupé ne se couche pas dessus.
    const droites: TraitAEcrire[] = []
    for (const { link } of formes) {
      const geometry = geometries.get(link.id)
      if (!geometry || geometry.shape === 'curved') continue
      droites.push({ id: link.id, angles: geometry.points, coupes: geometry.points.map(() => 0), inverse: false, partage: false })
    }
    const refaits = ecrireTraits([...droites, ...ecritsMain, ...ecrits], 'coupes', troncs)
    for (const [id, refait] of refaits) {
      if (!traces.has(id) && !parDessin.has(id)) continue
      const auto = traces.get(id)
      if (auto) {
        traces.set(id, refait)
        continue
      }
      const ancien = geometries.get(id)
      if (ancien) geometries.set(id, { ...refait, nodes: ancien.nodes, waypoints: ancien.waypoints })
    }
    bilan = relire(traces, troncs)
  }

  for (const [id, geometry] of traces) geometries.set(id, geometry)
  // Chaque brin d'un faisceau répond du tracé de son porteur : projecteur, analyse d'impact.
  if (faisceaux) {
    for (const [id, porteur] of faisceaux.porteur) {
      const geometry = geometries.get(porteur)
      if (geometry && !geometries.has(id)) geometries.set(id, geometry)
    }
  }

  const angles = new Map<string, Point[]>()
  for (const trait of ecritsMain) angles.set(trait.id, trait.angles)
  for (const trait of ecrits) angles.set(trait.id, trait.angles)
  return {
    fils: liens,
    geometries,
    main,
    jonctions,
    troncs,
    couloirs,
    titres,
    routeur,
    reprises,
    restantes: bilan.restantes,
    traversees: bilan.sur.size,
    echecs,
    provisoire: false,
    memoire: {
      cle,
      noeuds: new Map(nodes.map((node) => [node.id, empreinteNoeud(node)])),
      liens: empreintes,
      angles,
      cadres: cadresConnus,
    },
  }
}
