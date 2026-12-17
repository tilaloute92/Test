import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Schémas faits à la main : équipements posés librement, liaisons dessinées.
 *
 * La promesse des tracés rangés — deux liaisons différentes ne partagent jamais un bout de
 * trait — ne dépend pas de « Ranger ». Elle tient sur un plan éparpillé, sur une étoile, une
 * pile ou un escalier, et autour de ce que l'utilisateur a dessiné lui-même : points de
 * passage, côté choisi, droite tirée d'un équipement à l'autre.
 *
 * Les mesures de ce fichier sont refaites ici, sans rien emprunter au tracé : c'est le dessin
 * rendu qu'on relit.
 */

const { tracerPlan } = await import('../../src/lib/plan.ts')
const { separer, traitsConfondus } = await import('../../src/lib/separer.ts')
const { pathMidpoints } = await import('../../src/lib/routing.ts')
const { autoLayout } = await import('../../src/lib/layout.ts')
const { RECETTES, recetteDe } = await import('../../src/lib/rendu.ts')
const { cadresDuPlan } = await import('../../src/lib/cadres.ts')
const { demiAccroche } = await import('../../src/lib/accroches.ts')
const { boiteAccroche, debordBas, reglerApparence } = await import('../../src/lib/empreinte.ts')
const { MODELES } = await import('../../src/lib/modeles.ts')

// L'apparence est un réglage de l'application : chaque essai la remet comme il l'a trouvée.
afterEach(() => reglerApparence('cartes'))

const RANGES = RECETTES.filter((recette) => recette.range).map((recette) => recette.id)
const VISIBLES = { sites: true, zones: true, grappes: true, familles: false }
const GRILLE = 20
const surGrille = (valeur) => Math.round(valeur / GRILLE) * GRILLE

/** Hasard rejouable : le même plan à chaque passage des essais. */
function hasard(graine) {
  let a = graine >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const noeud = (id, kind, x, y) => ({ id, kind, name: id.toUpperCase(), x, y })
const lien = (id, from, to, kind = 'ethernet', plus = {}) => ({ id, from, to, kind, ...plus })
const modele = (id) => MODELES.find((item) => item.id === id).construire()

/** Le schéma rangé comme le fait l'application, cadres compris. */
function ranger(schema, style, direction = 'TB') {
  const recette = recetteDe(style)
  const cadres = (nodes) => cadresDuPlan(nodes, VISIBLES, direction)
  const nodes = autoLayout(
    schema,
    { direction, nodeGap: 52, layerGap: 96, groupByZone: true, groupBySite: true },
    { troncs: recette.troncs, cadres, accroche: (type) => demiAccroche(type, direction) },
  )
  return { nodes, cadres: cadres(nodes) }
}

/** Les équipements posés au hasard sur la grille, sans se chevaucher. */
function eparpiller(schema, alea) {
  const cote = Math.ceil(Math.sqrt(schema.nodes.length))
  const poses = []
  return schema.nodes.map((node) => {
    let x = 0
    let y = 0
    for (let essai = 0; essai < 400; essai += 1) {
      x = surGrille(alea() * cote * 190)
      y = surGrille(alea() * cote * 150)
      if (poses.every((p) => Math.abs(p.x - x) >= 140 || Math.abs(p.y - y) >= 110)) break
    }
    poses.push({ x, y })
    return { ...node, x, y }
  })
}

/** Une liaison sur quatre retouchée à la main : point de passage, côté choisi, ou droite. */
function retoucher(schema, nodes, alea) {
  const place = new Map(nodes.map((node) => [node.id, node]))
  return schema.links.map((link) => {
    const tirage = alea()
    if (tirage > 0.25) return link
    const a = place.get(link.from)
    const b = place.get(link.to)
    if (tirage < 0.1) {
      return { ...link, waypoints: [{ x: surGrille((a.x + b.x) / 2 + (alea() - 0.5) * 200), y: surGrille((a.y + b.y) / 2 + (alea() - 0.5) * 160) }] }
    }
    if (tirage < 0.18) return { ...link, anchorA: ['top', 'bottom', 'left', 'right'][Math.floor(alea() * 4)] }
    return { ...link, shape: 'straight' }
  })
}

/** Longueur sur laquelle deux segments parallèles courent l'un sur l'autre, à moins de 2,5 px. */
function confondus(a1, a2, b1, b2) {
  const ax = a2.x - a1.x
  const ay = a2.y - a1.y
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(b2.x - b1.x, b2.y - b1.y)
  if (la < 0.5 || lb < 0.5) return 0
  // Parallèles seulement : un croisement n'est pas une superposition.
  if (Math.abs(ax * (b2.y - b1.y) - ay * (b2.x - b1.x)) / (la * lb) > 0.02) return 0
  const ux = ax / la
  const uy = ay / la
  const le = (p) => (p.x - a1.x) * ux + (p.y - a1.y) * uy
  const ecart = (p) => Math.abs((p.x - a1.x) * -uy + (p.y - a1.y) * ux)
  if (ecart(b1) >= 2.5 || ecart(b2) >= 2.5) return 0
  return Math.max(0, Math.min(la, Math.max(le(b1), le(b2))) - Math.max(0, Math.min(le(b1), le(b2))))
}

/** Couples de liaisons qui partagent un bout de trait sans appartenir au même tronc. */
function superpositions(plan) {
  const traits = plan.fils.flatMap((link) => {
    const geometry = plan.geometries.get(link.id)
    return geometry && geometry.shape !== 'curved' ? [{ link, points: geometry.points }] : []
  })
  const trouvees = []
  for (let i = 0; i < traits.length; i += 1) {
    for (let j = i + 1; j < traits.length; j += 1) {
      const tronc = plan.troncs.get(traits[i].link.id)
      if (tronc !== undefined && tronc === plan.troncs.get(traits[j].link.id)) continue
      const a = traits[i].points
      const b = traits[j].points
      let commun = 0
      for (let s = 0; s < a.length - 1; s += 1) {
        for (let k = 0; k < b.length - 1; k += 1) commun = Math.max(commun, confondus(a[s], a[s + 1], b[k], b[k + 1]))
      }
      if (commun > 6) trouvees.push(`${traits[i].link.id} / ${traits[j].link.id} sur ${Math.round(commun)} px`)
    }
  }
  return trouvees
}

/** Liaisons tracées d'office qui passent sur un équipement autre que leurs deux extrémités. */
function traversees(plan, nodes) {
  const boite = boiteAccroche()
  const trouvees = []
  for (const link of plan.fils) {
    if (plan.main.has(link.id)) continue
    const points = plan.geometries.get(link.id).points
    for (const node of nodes) {
      if (node.id === link.from || node.id === link.to) continue
      const x1 = node.x - boite.w / 2 + 1
      const x2 = node.x + boite.w / 2 - 1
      const y1 = node.y - boite.h / 2 + 1
      const y2 = node.y + boite.h / 2 + debordBas() - 1
      for (let s = 0; s < points.length - 1; s += 1) {
        const p = points[s]
        const q = points[s + 1]
        if (Math.max(p.x, q.x) > x1 && Math.min(p.x, q.x) < x2 && Math.max(p.y, q.y) > y1 && Math.min(p.y, q.y) < y2) {
          // Un coin coupé qui passe au large : seuls comptent les tronçons droits.
          if (Math.abs(p.x - q.x) > 0.5 && Math.abs(p.y - q.y) > 0.5) continue
          trouvees.push(`${link.id} sur ${node.name}`)
          break
        }
      }
    }
  }
  return trouvees
}

/** Un tracé à angles droits : aucun tronçon en biais. */
const enBiais = (points) => points.some((p, i) => i > 0 && Math.abs(p.x - points[i - 1].x) > 0.5 && Math.abs(p.y - points[i - 1].y) > 0.5)

/* ---- Figures posées à la main ---------------------------------------------------------- */

const FIGURES = {
  'une étoile': () => {
    const nodes = [noeud('coeur', 'switch-l3', 400, 300)]
    const links = []
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2
      nodes.push(noeud('b' + i, i % 2 ? 'server' : 'switch', surGrille(400 + Math.cos(angle) * 300), surGrille(300 + Math.sin(angle) * 220)))
      links.push(lien('c' + i, 'coeur', 'b' + i), lien('v' + i, 'b' + i, 'b' + ((i + 1) % 8), 'fiber'))
    }
    return { nodes, links }
  },
  'un escalier': () => {
    const nodes = []
    const links = []
    for (let i = 0; i < 8; i += 1) {
      nodes.push(noeud('e' + i, 'switch', 100 + i * 120, 100 + i * 60))
      if (i > 0) links.push(lien('s' + i, 'e' + (i - 1), 'e' + i))
      if (i > 1) links.push(lien('t' + i, 'e' + (i - 2), 'e' + i, 'fiber'))
      if (i > 2) links.push(lien('u' + i, 'e' + (i - 3), 'e' + i, 'wan'))
    }
    return { nodes, links }
  },
  'une pile': () => {
    const nodes = []
    const links = []
    for (let i = 0; i < 6; i += 1) {
      nodes.push(noeud('p' + i, 'switch', 300, 100 + i * 120))
      if (i > 0) links.push(lien('s' + i, 'p' + (i - 1), 'p' + i))
      if (i > 1) links.push(lien('t' + i, 'p' + (i - 2), 'p' + i, 'fiber'))
      if (i > 2) links.push(lien('u' + i, 'p' + (i - 3), 'p' + i, 'wan'))
    }
    links.push(lien('z', 'p0', 'p5', 'vpn'))
    return { nodes, links }
  },
  'un maillage complet': () => {
    const lieux = [[100, 100], [320, 130], [560, 90], [140, 330], [360, 300], [580, 350]]
    const nodes = lieux.map(([x, y], i) => noeud('m' + i, i < 3 ? 'router' : 'switch', x, y))
    const links = []
    for (let i = 0; i < 6; i += 1) for (let j = i + 1; j < 6; j += 1) links.push(lien(`k${i}${j}`, 'm' + i, 'm' + j))
    return { nodes, links }
  },
  'deux colonnes toutes reliées': () => {
    const nodes = []
    const links = []
    for (let i = 0; i < 4; i += 1) nodes.push(noeud('g' + i, 'switch', 100, 100 + i * 130), noeud('d' + i, 'server', 620, 80 + i * 140))
    for (let i = 0; i < 4; i += 1) for (let j = 0; j < 4; j += 1) links.push(lien(`x${i}${j}`, 'g' + i, 'd' + j))
    return { nodes, links }
  },
}

describe('séparation de dernier recours', () => {
  it('reconnaît deux traits confondus, pas un croisement ni les branches d’un tronc', () => {
    const a = { id: 'a', points: [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 100 }] }
    const b = { id: 'b', points: [{ x: 20, y: 0 }, { x: 20, y: 50 }, { x: 220, y: 50 }, { x: 220, y: 100 }] }
    const c = { id: 'c', points: [{ x: 100, y: 0 }, { x: 100, y: 200 }] }
    assert.deepEqual(traitsConfondus([a, b]), [['a', 'b']])
    assert.deepEqual(traitsConfondus([a, c]), [], 'un croisement n’est pas une superposition')
    assert.deepEqual(traitsConfondus([{ ...a, tronc: 't' }, { ...b, tronc: 't' }]), [], 'un tronc se partage exprès')
  })

  it('relit un grand plan comme le ferait la comparaison de tous les tronçons deux à deux', () => {
    // Des traits à angles droits sur une grille serrée : beaucoup se longent, quelques-uns se confondent.
    const alea = hasard(31)
    const traits = []
    for (let i = 0; i < 140; i += 1) {
      let x = Math.round(alea() * 60) * 10 - 300
      let y = Math.round(alea() * 40) * 10 - 200
      const points = [{ x, y }]
      let horizontal = alea() < 0.5
      const coudes = 1 + Math.floor(alea() * 4)
      for (let k = 0; k < coudes; k += 1) {
        const pas = (Math.round(alea() * 20) - 10) * 10 || 30
        if (horizontal) x += pas
        else y += pas
        points.push({ x, y })
        horizontal = !horizontal
      }
      traits.push({ id: `t${i}`, points, tronc: alea() < 0.15 ? `tronc${Math.floor(alea() * 4)}` : undefined })
    }
    // Un biais, un trait d'un seul point, un trait à 2 px d'un autre : les cas limites de la mesure.
    traits.push({ id: 'biais', points: [{ x: -300, y: -200 }, { x: 300, y: 200 }] })
    traits.push({ id: 'point', points: [{ x: 0, y: 0 }] })
    traits.push({ id: 'pres', points: traits[0].points.map((p) => ({ x: p.x + 2, y: p.y + 2 })) })
    traits.push({ id: 'loin', points: traits[0].points.map((p) => ({ x: p.x + 3, y: p.y + 3 })) })

    const attendus = []
    for (let i = 0; i < traits.length; i += 1) {
      for (let j = i + 1; j < traits.length; j += 1) {
        const a = traits[i]
        const b = traits[j]
        if (a.tronc !== undefined && a.tronc === b.tronc) continue
        let commun = 0
        for (let s = 0; s < a.points.length - 1; s += 1) {
          for (let k = 0; k < b.points.length - 1; k += 1) commun = Math.max(commun, confondus(a.points[s], a.points[s + 1], b.points[k], b.points[k + 1]))
        }
        if (commun > 6) attendus.push([a.id, b.id])
      }
    }
    assert.ok(attendus.length > 20, `${attendus.length} couples confondus : le plan d'essai en contient assez`)
    assert.ok(attendus.some(([a, b]) => a === 't0' && b === 'pres'))
    assert.ok(!attendus.some(([a, b]) => a === 't0' && b === 'loin'))
    assert.deepEqual(traitsConfondus(traits), attendus)
  })

  it('écarte deux traits qui se recouvrent, sans toucher à celui qui est imposé', () => {
    const impose = [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 100 }]
    const traits = [
      { id: 'a', points: impose.map((p) => ({ ...p })), fixe: true },
      { id: 'b', points: [{ x: 20, y: 0 }, { x: 20, y: 50 }, { x: 220, y: 50 }, { x: 220, y: 100 }] },
    ]
    const { restantes, retouches } = separer(traits)
    assert.deepEqual(restantes, [])
    assert.ok(retouches > 0, 'le second trait a été déplacé')
    assert.deepEqual(traits[0].points, impose)
    assert.deepEqual(traitsConfondus(traits), [])
  })
})

describe('tracé libre : le plan n’a pas besoin d’être rangé', () => {
  for (const [nom, figure] of Object.entries(FIGURES)) {
    for (const style of ['couloirs', 'metro', 'peigne']) {
      it(`${nom}, style ${style} : aucune superposition, aucun équipement traversé`, () => {
        reglerApparence('symboles')
        const { nodes, links } = figure()
        const plan = tracerPlan(nodes, links, { style, direction: 'TB' })
        assert.equal(plan.geometries.size, links.length, 'chaque liaison est tracée')
        assert.deepEqual(superpositions(plan), [])
        assert.deepEqual(traversees(plan, nodes), [])
        assert.deepEqual(plan.restantes, [])
        assert.equal(plan.traversees + plan.echecs, 0)
      })
    }
  }

  it('trace à angles droits, sans trait en biais, un plan qui n’est pas en rangées', () => {
    reglerApparence('symboles')
    const { nodes, links } = FIGURES['un escalier']()
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB' })
    assert.notEqual(plan.routeur, 'rangees')
    for (const link of links) assert.equal(enBiais(plan.geometries.get(link.id).points), false, link.id)
  })

  it('contourne un équipement posé entre deux autres', () => {
    reglerApparence('symboles')
    const nodes = [noeud('a', 'switch', 100, 300), noeud('milieu', 'firewall', 400, 300), noeud('b', 'switch', 700, 300)]
    const links = [lien('ab', 'a', 'b'), lien('am', 'a', 'milieu'), lien('mb', 'milieu', 'b')]
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB' })
    assert.deepEqual(traversees(plan, nodes), [])
    assert.deepEqual(superpositions(plan), [])
  })

  it('tient sur des équipements posés au hasard, dans les deux apparences', () => {
    for (const apparence of ['symboles', 'cartes']) {
      reglerApparence(apparence)
      for (const [id, graine] of [['pme-un-site', 11], ['siege-redonde', 12], ['salle-serveurs', 13]]) {
        const schema = modele(id)
        const nodes = eparpiller(schema, hasard(graine))
        for (const style of ['couloirs', 'peigne']) {
          const plan = tracerPlan(nodes, schema.links, { style, direction: 'TB' })
          const quoi = `${id}, ${style}, ${apparence}`
          assert.deepEqual(superpositions(plan), [], quoi)
          assert.deepEqual(traversees(plan, nodes), [], quoi)
          assert.deepEqual(plan.restantes, [], quoi)
          assert.equal(plan.echecs, 0, quoi)
        }
      }
    }
  })
})

describe('liaisons dessinées à la main', () => {
  const trois = () => ({
    nodes: [noeud('a', 'switch', 100, 100), noeud('b', 'switch', 600, 100), noeud('c', 'server', 100, 400), noeud('d', 'server', 600, 400)],
    links: [lien('ab', 'a', 'b'), lien('ad', 'a', 'd', 'fiber'), lien('cb', 'c', 'b', 'fiber'), lien('cd', 'c', 'd')],
  })

  it('fait passer la liaison par son point de passage, et les autres autour', () => {
    reglerApparence('symboles')
    const { nodes, links } = trois()
    const point = { x: 340, y: 260 }
    links[1] = { ...links[1], waypoints: [point] }
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB' })
    const geometry = plan.geometries.get('ad')
    assert.ok(plan.main.has('ad'))
    assert.equal(geometry.waypoints.length, 1, 'une poignée par point de passage')
    assert.ok(Math.hypot(geometry.waypoints[0].x - point.x, geometry.waypoints[0].y - point.y) <= 15, 'la poignée reste où on l’a posée')
    assert.ok(
      geometry.points.some((p, i) => i > 0 && confondus(geometry.points[i - 1], p, geometry.waypoints[0], { x: geometry.waypoints[0].x + 0.6, y: geometry.waypoints[0].y }) + confondus(geometry.points[i - 1], p, geometry.waypoints[0], { x: geometry.waypoints[0].x, y: geometry.waypoints[0].y + 0.6 }) > 0),
      'le trait passe par la poignée',
    )
    assert.equal(enBiais(geometry.points), false)
    assert.deepEqual(superpositions(plan), [])
  })

  it('sort par le côté choisi', () => {
    reglerApparence('symboles')
    const { nodes, links } = trois()
    links[0] = { ...links[0], anchorA: 'left' }
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB' })
    const points = plan.geometries.get('ab').points
    assert.equal(points[0].x, 100 - boiteAccroche().w / 2, 'le trait part du bord gauche')
    assert.ok(points[1].x < points[0].x, 'et s’en éloigne vers la gauche')
    assert.deepEqual(superpositions(plan), [])
  })

  it('sépare deux liaisons qui passent par le même point', () => {
    reglerApparence('symboles')
    const { nodes, links } = trois()
    const point = { x: 340, y: 260 }
    links[1] = { ...links[1], waypoints: [point] }
    links[2] = { ...links[2], waypoints: [point] }
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB' })
    assert.deepEqual(superpositions(plan), [])
    assert.deepEqual(plan.restantes, [])
  })

  it('garde droite une liaison tirée tout droit, les autres ne s’y couchent pas', () => {
    reglerApparence('symboles')
    const { nodes, links } = trois()
    links[1] = { ...links[1], shape: 'straight' }
    for (const style of ['couloirs', 'metro']) {
      const plan = tracerPlan(nodes, links, { style, direction: 'TB' })
      assert.equal(plan.geometries.get('ad').points.length, 2, style)
      assert.deepEqual(superpositions(plan), [], style)
    }
  })

  it('tient sur des plans décalés dont une liaison sur quatre est retouchée', () => {
    reglerApparence('symboles')
    for (const [id, graine] of [['siege-agence', 21], ['siege-redonde', 22], ['publication-web', 23]]) {
      const schema = modele(id)
      const alea = hasard(graine)
      const nodes = ranger(schema, 'couloirs').nodes.map((node) => ({
        ...node,
        x: surGrille(node.x + (alea() - 0.5) * 40),
        y: surGrille(node.y + (alea() - 0.5) * 40),
      }))
      const links = retoucher(schema, nodes, alea)
      for (const style of ['couloirs', 'metro', 'rameaux']) {
        const plan = tracerPlan(nodes, links, { style, direction: 'TB' })
        assert.deepEqual(superpositions(plan), [], `${id}, ${style}`)
        assert.equal(plan.restantes.length, 0, `${id}, ${style}`)
      }
    }
  })
})

describe('plan : rangées d’abord, tracé libre pour ce qui en sort', () => {
  it('garde le tracé en rangées sur les schémas préparés, dans chaque style et chaque sens', () => {
    reglerApparence('symboles')
    for (const direction of ['TB', 'LR']) {
      for (const style of RANGES) {
        for (const item of MODELES) {
          const schema = item.construire()
          const { nodes, cadres } = ranger(schema, style, direction)
          const plan = tracerPlan(nodes, schema.links, { style, direction, cadres })
          const quoi = `${item.id}, ${style}, ${direction}`
          assert.equal(plan.routeur, 'rangees', quoi)
          assert.deepEqual(plan.restantes, [], quoi)
          assert.equal(plan.traversees + plan.echecs, 0, quoi)
        }
      }
    }
  })

  it('ne reprend que quelques liaisons quand un équipement est glissé hors de sa rangée', () => {
    reglerApparence('symboles')
    const schema = modele('siege-redonde')
    const { nodes, cadres } = ranger(schema, 'couloirs')
    const glisse = nodes.map((node, index) => (index === 6 ? { ...node, x: node.x + 60, y: node.y + 40 } : node))
    const plan = tracerPlan(glisse, schema.links, { style: 'couloirs', direction: 'TB', cadres })
    assert.equal(plan.routeur, 'mixte')
    assert.ok(plan.reprises > 0 && plan.reprises <= plan.fils.length * 0.4, `${plan.reprises} reprises sur ${plan.fils.length}`)
    assert.deepEqual(superpositions(plan), [])
    assert.deepEqual(traversees(plan, glisse), [])
  })

  it('pendant un geste, ne retrace que les liaisons touchées ; au relâcher, tout le plan', () => {
    reglerApparence('symboles')
    const schema = modele('siege-redonde')
    const reglages = { style: 'couloirs', direction: 'TB' }
    const nodes = eparpiller(schema, hasard(31))
    const avant = tracerPlan(nodes, schema.links, reglages)
    assert.equal(avant.provisoire, false)

    const bouge = nodes[4]
    const apres = nodes.map((node) => (node === bouge ? { ...node, x: node.x + 40, y: node.y + 20 } : node))
    const geste = tracerPlan(apres, schema.links, { ...reglages, precedent: avant })
    assert.equal(geste.provisoire, true)
    assert.ok(geste.reprises > 0 && geste.reprises < geste.fils.length)
    let gardees = 0
    for (const link of geste.fils) {
      const touchee = link.from === bouge.id || link.to === bouge.id
      if (touchee) assert.notEqual(geste.geometries.get(link.id), avant.geometries.get(link.id), `${link.id} suit l’équipement`)
      else if (geste.geometries.get(link.id) === avant.geometries.get(link.id)) gardees += 1
    }
    assert.ok(gardees >= geste.fils.length - geste.reprises, 'les autres liaisons ne bougent pas')
    assert.deepEqual(superpositions(geste), [])

    // Au relâcher : le plan ne dépend que de ce qu'il contient, pas du chemin pris pour y arriver.
    const pose = tracerPlan(apres, schema.links, reglages)
    assert.equal(pose.provisoire, false)
    assert.deepEqual(superpositions(pose), [])
    // Le plan d'avant n'a pas été retouché en passant.
    assert.deepEqual(
      [...avant.geometries].map(([id, geometry]) => [id, geometry.points]),
      [...tracerPlan(nodes, schema.links, reglages).geometries].map(([id, geometry]) => [id, geometry.points]),
    )
  })

  it('pendant un geste, suit un point de passage qu’on déplace', () => {
    reglerApparence('symboles')
    const schema = modele('pme-un-site')
    const reglages = { style: 'couloirs', direction: 'TB' }
    const { nodes, cadres } = ranger(schema, 'couloirs')
    const avant = tracerPlan(nodes, schema.links, { ...reglages, cadres })
    const cible = schema.links[3]
    const a = nodes.find((node) => node.id === cible.from)
    const b = nodes.find((node) => node.id === cible.to)
    const point = { x: surGrille((a.x + b.x) / 2 + 120), y: surGrille((a.y + b.y) / 2) }
    const links = schema.links.map((link) => (link === cible ? { ...link, waypoints: [point] } : link))
    const geste = tracerPlan(nodes, links, { ...reglages, cadres, precedent: avant })
    assert.equal(geste.provisoire, true)
    assert.ok(geste.main.has(cible.id))
    assert.equal(geste.geometries.get(cible.id).waypoints.length, 1)
    assert.deepEqual(superpositions(geste), [])
  })

  it('retrace tout quand le plan précédent ne vaut plus : autre style, autre apparence, plan bouleversé', () => {
    reglerApparence('symboles')
    const schema = modele('pme-un-site')
    const { nodes } = ranger(schema, 'couloirs')
    const avant = tracerPlan(nodes, schema.links, { style: 'couloirs', direction: 'TB' })
    assert.equal(tracerPlan(nodes, schema.links, { style: 'peigne', direction: 'TB', precedent: avant }).provisoire, false)
    // Chacun est parti de son côté : il n'y a plus rien à garder du plan d'avant.
    const ailleurs = nodes.map((node, i) => ({ ...node, x: node.x + 400 + i * 20, y: node.y + (i % 3) * 40 }))
    assert.equal(tracerPlan(ailleurs, schema.links, { style: 'couloirs', direction: 'TB', precedent: avant }).provisoire, false)
    reglerApparence('cartes')
    assert.equal(tracerPlan(nodes, schema.links, { style: 'couloirs', direction: 'TB', precedent: avant }).provisoire, false)
  })
})

describe('poignées d’un tracé d’ensemble', () => {
  it('pose la poignée d’insertion sur le trait, pas sur la corde entre ses deux bouts', () => {
    const points = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }]
    const milieux = pathMidpoints({ points, nodes: [points[0], points[3]], waypoints: [] })
    assert.deepEqual(milieux, [{ index: 0, point: { x: 150, y: 100 } }])
  })

  it('en pose une par tronçon, de part et d’autre d’un point de passage', () => {
    const points = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }]
    const passage = { x: 200, y: 100 }
    const milieux = pathMidpoints({ points, nodes: [points[0], passage, points[3]], waypoints: [passage] })
    assert.deepEqual(milieux, [
      { index: 0, point: { x: 50, y: 100 } },
      { index: 1, point: { x: 200, y: 200 } },
    ])
  })
})
