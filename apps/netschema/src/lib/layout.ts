import { debordBas } from './empreinte'
import { regrouperBrins, traceeALaMain } from './faisceaux'
import { tracerFils } from './traces'
import type { CadreAEviter } from './cadres'
import { LAYER_LABELS, rankOf } from './catalog'
import { NODE_H, NODE_W, type Diagram, type LayoutOptions, type NetNode } from '../types'

const ORIGIN_MAIN = 130
const ORIGIN_CROSS_TB = 660
const ORIGIN_CROSS_LR = 420

/** Coordonnée « transversale » (dans une couche) d'un équipement. */
function cross(node: NetNode, direction: LayoutOptions['direction']): number {
  return direction === 'TB' ? node.x : node.y
}

function buildAdjacency(diagram: Diagram): Map<string, string[]> {
  const adj = new Map<string, string[]>()
  for (const node of diagram.nodes) adj.set(node.id, [])
  for (const link of diagram.links) {
    adj.get(link.from)?.push(link.to)
    adj.get(link.to)?.push(link.from)
  }
  return adj
}

const trimmed = (value?: string) => value?.trim() ?? ''

/**
 * Placement automatique par couches.
 *
 * 1. chaque équipement reçoit une couche (celle de son type, ou celle forcée à la main) ;
 * 2. les couches vides sont supprimées pour éviter les trous ;
 * 3. l'ordre à l'intérieur d'une couche est affiné par barycentres successifs — chaque
 *    équipement glisse en face de ses voisins des couches du dessus puis du dessous, ce qui
 *    réduit fortement les croisements ;
 * 4. les regroupements (site, zone, grappe HA) gardent la main sur cet ordre : les membres
 *    d'un groupe restent côte à côte, et c'est le groupe entier qui glisse vers ses voisins ;
 * 5. les positions sont réparties avec un espacement variable — serré dans une grappe,
 *    large entre deux zones — puis chaque couche est centrée ;
 * 6. à partir de deux sites, chacun reçoit sa colonne : ses couches s'empilent à la
 *    verticale les unes des autres au lieu de se chevaucher d'une rangée à l'autre. Ce qui
 *    n'a pas de site (Internet, les opérateurs) coiffe l'ensemble.
 *
 * Les équipements épinglés (`pinned`) gardent leur position : c'est le côté « semi »
 * de l'automatisation — on laisse l'algorithme faire le gros du travail, puis on fige
 * à la main ce qui doit l'être.
 */
export function autoLayout(diagram: Diagram, options: LayoutOptions, aerer?: Aeration): NetNode[] {
  if (diagram.nodes.length === 0) return diagram.nodes

  const { direction, nodeGap, layerGap, groupByZone, groupBySite } = options
  const adj = buildAdjacency(diagram)

  const buckets = new Map<number, NetNode[]>()
  for (const node of diagram.nodes) {
    const rank = rankOf(node.kind, node.rank)
    const bucket = buckets.get(rank)
    if (bucket) bucket.push(node)
    else buckets.set(rank, [node])
  }

  const ranks = [...buckets.keys()].sort((a, b) => a - b)
  const layers = ranks.map((rank) =>
    [...buckets.get(rank)!].sort(
      (a, b) => cross(a, direction) - cross(b, direction) || a.name.localeCompare(b.name),
    ),
  )
  const layerOf = new Map<string, number>()
  layers.forEach((layer, li) => layer.forEach((node) => layerOf.set(node.id, li)))

  const crossCenter = direction === 'TB' ? ORIGIN_CROSS_TB : ORIGIN_CROSS_LR
  const size = direction === 'TB' ? NODE_W : NODE_H
  const thickness = direction === 'TB' ? NODE_H : NODE_W

  // Sites, dans l'ordre alphabétique ; ce qui n'a pas de site passe en dernier.
  const siteOf = (node: NetNode) => (groupBySite ? trimmed(node.site) : '')
  const sites = [...new Set(diagram.nodes.map(siteOf).filter(Boolean))].sort()
  const siteIndex = (node: NetNode) => {
    const site = siteOf(node)
    return site ? sites.indexOf(site) : sites.length
  }
  const enColonnes = sites.length >= 2

  /*
    Clés de regroupement à l'intérieur d'une couche. Un équipement sans zone forme un groupe
    à lui seul (ou avec sa grappe) : il se place près de ses voisins au lieu d'être repoussé
    en bout de rangée.
  */
  const zoneKey = (node: NetNode) =>
    groupByZone
      ? `${siteOf(node)}\u0001${trimmed(node.zone) || `\u0002${trimmed(node.cluster) || node.id}`}`
      : siteOf(node)
  const clusterKey = (node: NetNode) => `${zoneKey(node)}\u0001${trimmed(node.cluster) || `\u0002${node.id}`}`

  /*
    Passages. Une liaison qui saute une rangée doit bien la traverser quelque part. Dans un plan
    rangé, on lui réserve sa place dans chaque rangée franchie, comme à un équipement très
    étroit : l'ordre des rangées en tient compte — les croisements se comptent alors entre
    rangées voisines, là où ils se produisent vraiment — et l'alignement lui garde un couloir
    libre, à l'aplomb de l'équipement du bas. Deux branches du réseau qui se coupaient au
    passage (les serveurs sous les commutateurs d'accès, les postes sous les serveurs) se
    retrouvent ainsi côte à côte.

    `passages` donne, pour chaque passage, le maillon suivant vers le bas ; `chaine` est le
    voisinage où chaque saut est remplacé par sa suite de passages.
  */
  const passages = new Map<string, string>()
  const chaine = new Map<string, string[]>()
  for (const [id, voisins] of adj) chaine.set(id, [...voisins])
  if (aerer) {
    const parId = new Map(diagram.nodes.map((node) => [node.id, node]))
    const vus = new Set<string>()
    for (const link of diagram.links) {
      const a = layerOf.get(link.from)
      const b = layerOf.get(link.to)
      if (a === undefined || b === undefined || Math.abs(a - b) < 2) continue
      const [haut, bas] = a < b ? [link.from, link.to] : [link.to, link.from]
      const cle = `${haut}\u0001${bas}`
      if (vus.has(cle)) continue
      vus.add(cle)
      const dessus = parId.get(haut)!
      const dessous = parId.get(bas)!
      // D'un site à l'autre, la liaison passe entre les colonnes : rien à réserver.
      if (siteOf(dessus) !== siteOf(dessous) || (enColonnes && !siteOf(dessus))) continue
      const memeZone = groupByZone && trimmed(dessus.zone) !== '' && trimmed(dessus.zone) === trimmed(dessous.zone)
      chaine.set(haut, chaine.get(haut)!.filter((id) => id !== bas))
      chaine.set(bas, chaine.get(bas)!.filter((id) => id !== haut))
      let precedent = haut
      for (let li = Math.min(a, b) + 1; li < Math.max(a, b); li += 1) {
        const id = `\u0000passage\u0001${cle}\u0001${li}`
        layers[li].push({ ...dessous, id, name: '', zone: memeZone ? dessous.zone : undefined, cluster: undefined, pinned: false })
        layerOf.set(id, li)
        chaine.set(id, [precedent])
        chaine.get(precedent)!.push(id)
        if (passages.has(precedent)) passages.set(precedent, id)
        passages.set(id, bas)
        precedent = id
      }
      chaine.get(precedent)!.push(bas)
      chaine.get(bas)!.push(precedent)
    }
  }
  const LARGEUR_PASSAGE = 10
  const sizeOf = (node: NetNode) => (passages.has(node.id) ? LARGEUR_PASSAGE : size)

  /** Espacement entre deux voisins d'une couche, resserré dans une grappe, élargi entre groupes. */
  const gapBetween = (a: NetNode, b: NetNode): number => {
    if (passages.has(a.id) && passages.has(b.id)) return 4
    if (trimmed(a.cluster) && trimmed(a.cluster) === trimmed(b.cluster)) return Math.max(14, nodeGap * 0.3)
    if (groupBySite && trimmed(a.site) !== trimmed(b.site)) return nodeGap * 2.2
    if (groupByZone && trimmed(a.zone) !== trimmed(b.zone)) return nodeGap * 1.5
    return nodeGap
  }
  const span = (row: NetNode[]) =>
    row.reduce((acc, node, i) => acc + sizeOf(node) + (i === 0 ? 0 : gapBetween(row[i - 1], node)), 0)
  const placeRow = (row: NetNode[], centre: number, out: Map<string, number>) => {
    let offset = centre - span(row) / 2
    row.forEach((node, i) => {
      if (i > 0) offset += gapBetween(row[i - 1], node)
      out.set(node.id, offset + sizeOf(node) / 2)
      offset += sizeOf(node)
    })
  }

  /*
    Glisse une rangée en face de ses voisins : chaque équipement vise la moyenne des positions
    de ceux auxquels il est relié sur les autres rangées, sans que l'ordre change ni que deux
    voisins se rapprochent en deçà de leur écart. Une grappe se déplace d'un bloc.

    C'est une régression isotone : en retranchant à chaque bloc la place prise par ceux qui le
    précèdent, la contrainte d'écart devient « ne pas passer devant le précédent », que
    l'algorithme des blocs adjacents résout exactement. Un bloc sans voisin ailleurs n'a pas
    d'avis : il garde sa place, avec un poids infime qui le laisse céder aux autres.
  */
  const alignRow = (row: NetNode[], coords: Map<string, number>, seen: (id: string) => boolean) => {
    if (row.length === 0) return
    interface Block { members: NetNode[]; offsets: number[]; width: number; target: number; weight: number }
    const blocks: Block[] = []
    for (const node of row) {
      const last = blocks[blocks.length - 1]
      const previous = last?.members[last.members.length - 1]
      if (last && previous && trimmed(node.cluster) && trimmed(node.cluster) === trimmed(previous.cluster)) {
        last.offsets.push(last.width + gapBetween(previous, node))
        last.width += gapBetween(previous, node) + sizeOf(node)
        last.members.push(node)
      } else {
        blocks.push({ members: [node], offsets: [0], width: sizeOf(node), target: 0, weight: 0 })
      }
    }
    // Abscisse du bord gauche que chaque bloc occuperait si tous se touchaient.
    const packed: number[] = []
    blocks.forEach((block, i) => {
      const before = blocks[i - 1]
      packed.push(
        i === 0 ? 0 : packed[i - 1] + before.width + gapBetween(before.members[before.members.length - 1], block.members[0]),
      )
    })
    blocks.forEach((block, i) => {
      let total = 0
      let weight = 0
      block.members.forEach((node, k) => {
        // Un passage ne suit que ce qu'il surplombe : la liaison tombe droit sur son équipement.
        const suivant = passages.get(node.id)
        const neighbours = (suivant !== undefined ? [suivant] : (chaine.get(node.id) ?? [])).filter(
          (id) => seen(id) && layerOf.get(id) !== layerOf.get(node.id) && coords.has(id),
        )
        for (const id of neighbours) total += coords.get(id)! - sizeOf(node) / 2 - block.offsets[k]
        weight += neighbours.length
      })
      const current = (coords.get(block.members[0].id) ?? 0) - sizeOf(block.members[0]) / 2
      block.weight = weight || 0.001
      block.target = (weight ? total / weight : current) - packed[i]
    })
    const pools: { total: number; weight: number; count: number }[] = []
    for (const block of blocks) {
      pools.push({ total: block.target * block.weight, weight: block.weight, count: 1 })
      while (pools.length > 1) {
        const b = pools[pools.length - 1]
        const a = pools[pools.length - 2]
        if (a.total / a.weight <= b.total / b.weight) break
        pools.splice(pools.length - 2, 2, { total: a.total + b.total, weight: a.weight + b.weight, count: a.count + b.count })
      }
    }
    let index = 0
    for (const pool of pools) {
      for (let k = 0; k < pool.count; k += 1) {
        const block = blocks[index]
        const left = pool.total / pool.weight + packed[index]
        block.members.forEach((node, m) => coords.set(node.id, left + block.offsets[m] + sizeOf(node) / 2))
        index += 1
      }
    }
  }

  /**
   * Place un ensemble de rangées (le schéma entier, ou un site) autour de zéro et rend son
   * emprise. `aligned` fait glisser les rangées en face les unes des autres ; sans lui, chaque
   * rangée est simplement serrée et centrée — suffisant pour comparer des ordres entre eux.
   */
  const placeBand = (rows: NetNode[][], aligned: boolean, out: Map<string, number>) => {
    const coords = new Map<string, number>()
    for (const row of rows) placeRow(row, 0, coords)
    if (aligned) {
      // Huit allers-retours : chaque passe réduit la distance aux voisins, jamais l'inverse.
      for (let pass = 0; pass < 8; pass += 1) {
        for (const row of rows) alignRow(row, coords, (id) => coords.has(id))
        for (const row of [...rows].reverse()) alignRow(row, coords, (id) => coords.has(id))
      }
    }
    let min = Infinity
    let max = -Infinity
    for (const row of rows) {
      for (const node of row) {
        const value = coords.get(node.id)
        if (value === undefined) continue
        min = Math.min(min, value - sizeOf(node) / 2)
        max = Math.max(max, value + sizeOf(node) / 2)
      }
    }
    if (coords.size === 0) return { coords, min: 0, max: 0 }
    for (const [id, value] of coords) out.set(id, value)
    return { coords, min, max }
  }

  /** Coordonnée transversale de chaque équipement, pour l'ordre courant des couches. */
  const place = (aligned = false): Map<string, number> => {
    const out = new Map<string, number>()
    if (!enColonnes) {
      const band = placeBand(layers, aligned, out)
      const shift = crossCenter - (band.min + band.max) / 2
      for (const [id, value] of band.coords) out.set(id, value + shift)
      return out
    }
    /*
      Hors site : seule sur sa couche, la rangée coiffe l'ensemble (Internet, les opérateurs) ;
      mêlée à des équipements de site, elle part dans une colonne de fin pour ne pas
      s'intercaler entre deux sites.
    */
    const loose = layers.map((layer) => layer.filter((node) => !siteOf(node)))
    const shared = layers.map((layer, li) => loose[li].length > 0 && loose[li].length < layer.length)
    const bands = [
      ...sites.map((site) => layers.map((layer) => layer.filter((node) => siteOf(node) === site))),
      loose.map((row, li) => (shared[li] ? row : [])),
    ]
      .map((rows) => placeBand(rows, aligned, out))
      .filter((band) => band.coords.size > 0)
    const between = nodeGap * 2.2
    const total = bands.reduce((acc, band) => acc + band.max - band.min, 0) + between * (bands.length - 1)
    let cursor = crossCenter - total / 2
    for (const band of bands) {
      for (const [id, value] of band.coords) out.set(id, value - band.min + cursor)
      cursor += band.max - band.min + between
    }
    loose.forEach((row, li) => {
      if (shared[li] || row.length === 0) return
      placeRow(row, crossCenter, out)
      // Chaque opérateur vient au-dessus des sites qu'il dessert.
      if (aligned) alignRow(row, out, () => true)
    })
    return out
  }

  /** Range une couche d'après un score par équipement, sans défaire les regroupements. */
  const order = (layer: NetNode[], score: Map<string, number>) => {
    const mean = (key: (node: NetNode) => string) => {
      const sums = new Map<string, { total: number; count: number }>()
      for (const node of layer) {
        const entry = sums.get(key(node)) ?? { total: 0, count: 0 }
        entry.total += score.get(node.id) ?? 0
        entry.count += 1
        sums.set(key(node), entry)
      }
      return (node: NetNode) => {
        const entry = sums.get(key(node))!
        return entry.total / entry.count
      }
    }
    const byZone = mean(zoneKey)
    const byCluster = mean(clusterKey)
    const current = new Map(layer.map((node, i) => [node.id, i]))
    layer.sort(
      (a, b) =>
        siteIndex(a) - siteIndex(b) ||
        byZone(a) - byZone(b) ||
        zoneKey(a).localeCompare(zoneKey(b)) ||
        byCluster(a) - byCluster(b) ||
        clusterKey(a).localeCompare(clusterKey(b)) ||
        (score.get(a.id) ?? 0) - (score.get(b.id) ?? 0) ||
        (current.get(a.id) ?? 0) - (current.get(b.id) ?? 0),
    )
  }

  // Regroupements d'abord, pour que le premier barycentre parte de positions plausibles.
  for (const layer of layers) order(layer, new Map(layer.map((node, i) => [node.id, i])))
  let coords = place()

  /*
    Tri par barycentre, sur les coordonnées réelles et non sur le rang dans la couche : une
    couche de deux équipements et une couche de vingt n'ont pas la même échelle. Les voisins
    comptent quelle que soit la distance en couches — un serveur relié à un switch deux
    couches plus haut doit quand même se ranger dessous.
  */
  const sweep = (reference: 'previous' | 'next') => {
    const sequence = reference === 'previous' ? layers.map((_, i) => i) : layers.map((_, i) => layers.length - 1 - i)
    for (const li of sequence) {
      // Barycentre des voisins du côté de référence, pour ceux qui en ont.
      const base = new Map<string, number>()
      for (const node of layers[li]) {
        const neighbours = (chaine.get(node.id) ?? []).filter((id) => {
          const other = layerOf.get(id)
          if (other === undefined) return false
          return reference === 'previous' ? other < li : other > li
        })
        if (neighbours.length === 0) continue
        base.set(node.id, neighbours.reduce((acc, id) => acc + (coords.get(id) ?? 0), 0) / neighbours.length)
      }
      /*
        Les voisins de la même couche comptent aussi : une borne reliée à son switch d'accès se
        range à côté de lui, au lieu de rester là où l'ordre alphabétique l'avait posée et de
        tirer sa liaison par-dessus les équipements qui les séparent.
      */
      const score = new Map<string, number>()
      for (const node of layers[li]) {
        const beside = (chaine.get(node.id) ?? []).filter((id) => layerOf.get(id) === li && base.has(id))
        const lateral = beside.length ? beside.reduce((acc, id) => acc + base.get(id)!, 0) / beside.length : undefined
        const own = base.get(node.id)
        score.set(
          node.id,
          own !== undefined && lateral !== undefined ? (own + lateral) / 2 : (own ?? lateral ?? coords.get(node.id) ?? 0),
        )
      }
      order(layers[li], score)
      coords = place()
    }
  }

  // Quatre allers-retours suffisent à stabiliser le résultat.
  for (let pass = 0; pass < 4; pass += 1) {
    sweep('previous')
    sweep('next')
  }

  /*
    Le barycentre range chaque équipement près de ses voisins, sans regarder ce que ses
    liaisons coupent en chemin. Pour un plan rangé, on finit donc par compter : chaque
    équipement (puis chaque grappe, chaque zone) essaie les places voisines dans sa rangée et
    garde celle où le plan a le moins de croisements — à égalité, les traits les plus courts.
    Les regroupements restent entiers, les sites gardent leur ordre.
  */
  if (aerer) {
    interface Trait { haut: string; bas: string; r1: number; r2: number }
    const paires = new Map<string, Trait>()
    for (const [de, voisins] of chaine) {
      for (const vers of voisins) {
        const a = layerOf.get(de)
        const b = layerOf.get(vers)
        if (a === undefined || b === undefined || de === vers) continue
        const [haut, bas] = a < b || (a === b && de < vers) ? [de, vers] : [vers, de]
        paires.set(`${haut}\u0001${bas}`, { haut, bas, r1: Math.min(a, b), r2: Math.max(a, b) })
      }
    }
    const liens = [...paires.values()]
    // Les liaisons qui touchent ou franchissent chaque rangée : seules concernées quand elle bouge.
    const liensDe = layers.map((_, li) => liens.filter((lien) => lien.r1 <= li && li <= lien.r2))

    /**
     * Croisements d'un plan dont les liaisons seraient tirées droit, puis longueur des traits.
     * Avec `rangee`, on ne regarde que ce qui touche cette rangée.
     */
    const peser = (positions: Map<string, number>, rangee?: number): [number, number] => {
      const traits = (rangee === undefined ? liens : liensDe[rangee]).map((lien) => ({
        haut: lien.haut,
        bas: lien.bas,
        r1: lien.r1,
        x1: positions.get(lien.haut) ?? 0,
        y1: lien.r1,
        x2: positions.get(lien.bas) ?? 0,
        y2: lien.r2,
      }))
      let croisements = 0
      let longueur = 0
      for (const trait of traits) longueur += Math.abs(trait.x1 - trait.x2)
      // Une liaison dans la rangée contourne ce qui la sépare de son autre bout.
      for (const trait of traits) {
        if (trait.y1 !== trait.y2) continue
        const de = Math.min(trait.x1, trait.x2)
        const a = Math.max(trait.x1, trait.x2)
        for (const node of layers[trait.r1]) {
          const x = positions.get(node.id) ?? 0
          if (x > de + 1 && x < a - 1) croisements += 1
        }
      }
      for (let i = 0; i < traits.length; i += 1) {
        const p = traits[i]
        const pPlat = p.y1 === p.y2
        for (let j = i + 1; j < traits.length; j += 1) {
          const q = traits[j]
          if (p.haut === q.haut || p.haut === q.bas || p.bas === q.haut || p.bas === q.bas) continue
          const qPlat = q.y1 === q.y2
          if (pPlat && qPlat) {
            if (p.y1 !== q.y1) continue
            const [p1, p2] = p.x1 < p.x2 ? [p.x1, p.x2] : [p.x2, p.x1]
            const [q1, q2] = q.x1 < q.x2 ? [q.x1, q.x2] : [q.x2, q.x1]
            if ((p1 < q1 && q1 < p2 && p2 < q2) || (q1 < p1 && p1 < q2 && q2 < p2)) croisements += 1
            continue
          }
          if (pPlat || qPlat) {
            const plat = pPlat ? p : q
            const autre = pPlat ? q : p
            if (!(autre.y1 < plat.y1 && plat.y1 < autre.y2)) continue
            const x = autre.x1 + ((autre.x2 - autre.x1) * (plat.y1 - autre.y1)) / (autre.y2 - autre.y1)
            if (x > Math.min(plat.x1, plat.x2) && x < Math.max(plat.x1, plat.x2)) croisements += 1
            continue
          }
          const debut = Math.max(p.y1, q.y1)
          const fin = Math.min(p.y2, q.y2)
          if (debut >= fin) continue
          const avant =
            p.x1 + ((p.x2 - p.x1) * (debut - p.y1)) / (p.y2 - p.y1) - (q.x1 + ((q.x2 - q.x1) * (debut - q.y1)) / (q.y2 - q.y1))
          const apres =
            p.x1 + ((p.x2 - p.x1) * (fin - p.y1)) / (p.y2 - p.y1) - (q.x1 + ((q.x2 - q.x1) * (fin - q.y1)) / (q.y2 - q.y1))
          if (avant * apres < -1e-6) croisements += 1
        }
      }
      return [croisements, longueur]
    }
    const mieux = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1] - 0.5)

    // Du plus gros au plus fin : zones d'un site, grappes d'une zone, équipements d'une grappe.
    const niveaux: { cle: (node: NetNode) => string; parent: (node: NetNode) => string }[] = [
      { cle: zoneKey, parent: (node) => String(siteIndex(node)) },
      { cle: clusterKey, parent: zoneKey },
      { cle: (node) => node.id, parent: clusterKey },
    ]
    /** Places essayées de part et d'autre : au-delà, le gain ne vaut plus le temps passé. */
    const PORTEE = 8
    const glisser = (li: number, niveau: (typeof niveaux)[number]): boolean => {
      const initial = layers[li]
      for (const cle of [...new Set(initial.map(niveau.cle))]) {
        // Suites d'équipements de même clé, dans l'ordre courant.
        const suites: NetNode[][] = []
        for (const node of layers[li]) {
          const derniere = suites[suites.length - 1]
          if (derniere && niveau.cle(derniere[0]) === niveau.cle(node)) derniere.push(node)
          else suites.push([node])
        }
        const k = suites.findIndex((suite) => niveau.cle(suite[0]) === cle)
        const parent = niveau.parent(suites[k][0])
        let debut = k
        while (debut > 0 && niveau.parent(suites[debut - 1][0]) === parent) debut -= 1
        let fin = k
        while (fin + 1 < suites.length && niveau.parent(suites[fin + 1][0]) === parent) fin += 1
        if (debut === fin) continue
        const sans = [...suites.slice(0, k), ...suites.slice(k + 1)]
        let choix = layers[li]
        const reference = place()
        let meilleur = peser(reference, li)
        /*
          Hors colonnes de sites, toutes les rangées sont centrées sur le même axe : déplacer un
          équipement ne change que les positions de sa rangée. Inutile de tout replacer.
        */
        const premier = layers[li][0]
        const dernier = layers[li][layers[li].length - 1]
        const axe = (reference.get(premier.id)! - sizeOf(premier) / 2 + reference.get(dernier.id)! + sizeOf(dernier) / 2) / 2
        for (let pos = Math.max(debut, k - PORTEE); pos <= Math.min(fin, k + PORTEE); pos += 1) {
          if (pos === k) continue
          const essai = [...sans.slice(0, pos), suites[k], ...sans.slice(pos)].flat()
          let positions: Map<string, number>
          if (enColonnes) {
            layers[li] = essai
            positions = place()
          } else {
            positions = new Map(reference)
            placeRow(essai, axe, positions)
          }
          const poids = peser(positions, li)
          if (mieux(poids, meilleur)) {
            meilleur = poids
            choix = essai
          }
        }
        layers[li] = choix
      }
      return layers[li] !== initial
    }
    const depart = layers.map((layer) => [...layer])
    const poidsDepart = peser(place(true))
    for (let passe = 0; passe < 4; passe += 1) {
      let gagne = false
      const ordre = layers.map((_, li) => (passe % 2 === 0 ? li : layers.length - 1 - li))
      for (const li of ordre) for (const niveau of niveaux) gagne = glisser(li, niveau) || gagne
      if (!gagne) break
    }
    // L'alignement final déplace un peu tout le monde : on ne garde ce rangement que s'il y gagne.
    if (!mieux(peser(place(true)), poidsDepart)) depart.forEach((layer, li) => (layers[li] = layer))
  }

  // L'ordre est arrêté : reste à aligner les rangées les unes sur les autres.
  coords = place(true)

  const positions = new Map<string, { x: number; y: number }>()
  layers.forEach((layer, li) => {
    const main = ORIGIN_MAIN + li * (thickness + layerGap) + thickness / 2
    for (const node of layer) {
      const c = coords.get(node.id) ?? crossCenter
      positions.set(node.id, direction === 'TB' ? { x: c, y: main } : { x: main, y: c })
    }
  })

  const places = diagram.nodes.map((node) => {
    const next = positions.get(node.id)
    if (!next || node.pinned) return node
    return { ...node, x: Math.round(next.x), y: Math.round(next.y) }
  })
  return aerer ? ecarterRangees(places, diagram, direction, aerer) : places
}

/** Ce que le style de tracé demande au placement : de la place pour ses pistes. */
export interface Aeration {
  /** Le style réunit en troncs les liaisons d'un même équipement : il lui faut moins de pistes. */
  troncs: boolean
  /**
   * Cadres que le plan dessinera autour de ces équipements. Les liaisons ne longent ni leurs
   * bords ni leurs titres : il faut donc de la place à côté d'eux.
   */
  cadres?: (nodes: NetNode[]) => CadreAEviter[]
  /** Demi-largeur de la figure d'un type d'équipement, là où les liaisons la touchent. */
  accroche?: (type: string) => number | undefined
}

/**
 * Écarte deux rangées quand les liaisons qui passent entre elles n'y tiennent pas.
 *
 * L'écart entre couches est le même partout, et il suffit presque toujours. Entre un cœur de
 * réseau et douze commutateurs d'accès doublement raccordés, il faut vingt pistes là où cinq
 * tiennent : sans place, elles se serrent jusqu'à se toucher, ou débordent sur les
 * équipements. On demande donc au tracé ce qu'il manque à chaque couloir, et l'on décale
 * d'autant tout ce qui suit. Les positions sur le travers ne bougent pas : le nombre de pistes
 * non plus.
 */
function ecarterRangees(nodes: NetNode[], diagram: Diagram, direction: LayoutOptions['direction'], aerer: Aeration): NetNode[] {
  const groupes = regrouperBrins(diagram.links.filter((link) => !traceeALaMain(link)))
  const fils = groupes.fils.map((link) => ({
    id: link.id,
    from: link.from,
    to: link.to,
    aspect: `${link.kind}|${link.redundant || link.dashed ? 'p' : ''}|${(groupes.brins.get(link.id)?.length ?? 1) > 1 ? '2' : '1'}`,
  }))
  /*
    Les cadres suivent les rangées : un couloir élargi déplace leurs bords, et la place qu'ils
    laissent aux pistes change un peu. Deux ou trois passes suffisent à s'y retrouver.
  */
  let places = nodes
  for (let passe = 0; passe < 5; passe += 1) {
    const { couloirs } = tracerFils(places, fils, { direction, troncs: aerer.troncs, cadres: aerer.cadres?.(places), accroche: aerer.accroche })
    const manques = couloirs
      // Le premier couloir précède tout le plan, le dernier le suit : rien à écarter.
      .filter((item, index) => index > 0 && Number.isFinite(item.depuis) && item.manque > 0)
    if (manques.length === 0) break
    places = places.map((node) => {
      if (node.pinned) return node
      const position = direction === 'TB' ? node.y : node.x
      const decalage = manques.reduce((total, item) => (position >= item.depuis - 0.5 ? total + item.manque : total), 0)
      if (decalage === 0) return node
      return direction === 'TB' ? { ...node, y: node.y + decalage } : { ...node, x: node.x + decalage }
    })
  }
  return places
}

export interface LayerBand {
  rank: number
  label: string
  /** Centre de la couche sur l'axe principal (y si TB, x si LR). */
  main: number
}

/**
 * Bandes de couches déduites des positions réelles (et pas du dernier placement auto),
 * afin que les libellés restent justes même après un déplacement à la main.
 */
export function layerBands(
  nodes: NetNode[],
  direction: LayoutOptions['direction'],
  noms?: Record<string, string>,
): LayerBand[] {
  const buckets = new Map<number, number[]>()
  for (const node of nodes) {
    const rank = rankOf(node.kind, node.rank)
    const main = direction === 'TB' ? node.y : node.x
    const bucket = buckets.get(rank)
    if (bucket) bucket.push(main)
    else buckets.set(rank, [main])
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rank, values]) => ({
      rank,
      label: noms?.[String(rank)] ?? LAYER_LABELS[rank] ?? `Couche ${rank}`,
      main: values.reduce((acc, v) => acc + v, 0) / values.length,
    }))
}

export interface GroupBox {
  key: string
  /** Libellé affiché ; vide sur les rangées de continuation d'un même groupe. */
  label: string
  x: number
  y: number
  width: number
  height: number
}

/**
 * Cadres regroupant les équipements partageant une même valeur (site, zone ou grappe).
 *
 * Un groupe étalé sur plusieurs couches ne donne pas un grand rectangle — qui engloberait
 * des équipements voisins n'appartenant pas au groupe — mais un cadre par rangée, étiré
 * jusqu'à la rangée suivante quand elles se suivent : l'ensemble se lit comme une seule
 * forme sans déborder sur les autres groupes.
 */
export function groupBoxes(
  nodes: NetNode[],
  pick: (node: NetNode) => string | undefined,
  padding: number,
  topSpace = 14,
  direction: LayoutOptions['direction'] = 'TB',
  /*
    Couper une rangée en tronçons quand ses membres ne se touchent pas.

    Un cadre s'étire par défaut du premier au dernier membre de sa rangée, quitte à enjamber
    des équipements qui ne lui appartiennent pas — c'est voulu pour un site ou une zone, où
    l'on veut une forme d'un seul tenant. Mais là où plusieurs groupes s'entremêlent sur une
    même rangée, cela donne des cadres superposés qui ne se lisent plus : la famille
    « Données » encadrerait alors les serveurs de calcul posés entre deux baies. Avec cette
    option, un écart supérieur à la valeur donnée ouvre un nouveau tronçon.
  */
  ecartMax?: number,
): GroupBox[] {
  const buckets = new Map<string, NetNode[]>()
  for (const node of nodes) {
    const key = trimmed(pick(node))
    if (!key) continue
    const bucket = buckets.get(key)
    if (bucket) bucket.push(node)
    else buckets.set(key, [node])
  }

  const vertical = direction === 'TB'
  const thickness = vertical ? NODE_H : NODE_W
  const boxes: GroupBox[] = []

  for (const [key, members] of buckets) {
    const main = (node: NetNode) => (vertical ? node.y : node.x)
    const sorted = [...members].sort((a, b) => main(a) - main(b))

    // Découpage en rangées : deux équipements d'une même rangée sont à la même hauteur
    // (à une hauteur de boîte près).
    const rows: NetNode[][] = []
    for (const node of sorted) {
      const row = rows[rows.length - 1]
      if (row && main(node) - main(row[row.length - 1]) <= thickness * 1.2) row.push(node)
      else rows.push([node])
    }

    // Chaque rangée se découpe en tronçons contigus quand l'appelant le demande.
    const troncons = ecartMax
      ? rows.flatMap((row) => {
          const enLigne = [...row].sort((a, b) => (vertical ? a.x - b.x : a.y - b.y))
          const morceaux: NetNode[][] = []
          for (const node of enLigne) {
            const courant = morceaux[morceaux.length - 1]
            const precedent = courant?.[courant.length - 1]
            const ecart = precedent
              ? vertical
                ? node.x - precedent.x - NODE_W
                : node.y - precedent.y - NODE_H
              : 0
            if (courant && ecart <= ecartMax) courant.push(node)
            else morceaux.push([node])
          }
          return morceaux
        })
      : rows

    const rects = troncons.map((row) => {
      const minX = Math.min(...row.map((n) => n.x - NODE_W / 2)) - padding
      const maxX = Math.max(...row.map((n) => n.x + NODE_W / 2)) + padding
      const minY = Math.min(...row.map((n) => n.y - NODE_H / 2)) - padding
      // En symboles, le nom est écrit sous l'équipement : le cadre descend pour l'englober.
      const maxY = Math.max(...row.map((n) => n.y + NODE_H / 2)) + padding + debordBas()
      return { minX, maxX, minY, maxY }
    })

    if (!ecartMax) {
      rects.forEach((rect, i) => {
        const next = rects[i + 1]
        if (!next) return
        // Rangées qui se suivent : on étire la précédente jusqu'à la suivante pour souder le cadre.
        if (vertical && next.minY - rect.maxY < 170) rect.maxY = next.minY
        if (!vertical && next.minX - rect.maxX < 170) rect.maxX = next.minX
      })
    }

    rects.forEach((rect, i) => {
      const labelled = i === 0
      const top = labelled ? rect.minY - topSpace : rect.minY
      boxes.push({
        key: `${key}#${i}`,
        label: labelled ? key : '',
        x: rect.minX,
        y: top,
        width: rect.maxX - rect.minX,
        height: rect.maxY - top,
      })
    })
  }

  return boxes
}

export function diagramBounds(nodes: NetNode[]) {
  if (nodes.length === 0) return { minX: 0, minY: 0, maxX: 1200, maxY: 800 }
  return {
    minX: Math.min(...nodes.map((n) => n.x - NODE_W / 2)),
    maxX: Math.max(...nodes.map((n) => n.x + NODE_W / 2)),
    minY: Math.min(...nodes.map((n) => n.y - NODE_H / 2)),
    maxY: Math.max(...nodes.map((n) => n.y + NODE_H / 2)),
  }
}
