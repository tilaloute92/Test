import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Liaisons droites entre deux symboles, et leur raccord sous la figure.
 *
 * Le défaut d'origine : une droite en biais partait du milieu d'un côté du cadre, et son
 * prolongement sous le symbole continuait « tout droit » — il ressortait de l'autre côté. On
 * voyait une barre traverser le nuage et le pare-feu au lieu d'une liaison de l'un à l'autre.
 */

const { ecartsDesDroites, linkGeometry, parallelOffsets } = await import('../../src/lib/routing.ts')
const { traitsConfondus } = await import('../../src/lib/separer.ts')
const { raccords } = await import('../../src/lib/raccords.ts')
const { tracerPlan } = await import('../../src/lib/plan.ts')
const { boiteAccroche, prolongementSilhouette, reglerApparence } = await import('../../src/lib/empreinte.ts')

// L'apparence est un réglage de l'application : chaque essai la remet comme il l'a trouvée.
afterEach(() => reglerApparence('cartes'))

const noeud = (id, x, y, kind = 'switch') => ({ id, kind, name: id.toUpperCase(), x, y })
const nuage = noeud('isp', 772, 202, 'cloud')
const pareFeu = noeud('fw', 510, 374, 'firewall')
const droite = (a, b, plus = {}) => linkGeometry(a, b, { style: 'orthogonal', shape: 'straight', ...plus })

/** Les deux bouts d'un raccord « M x y L x y » ; plusieurs raccords à la suite. */
function bouts(d) {
  return [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({
    de: { x: Number(m[1]), y: Number(m[2]) },
    a: { x: Number(m[3]), y: Number(m[4]) },
  }))
}
const dansLeCadre = (point, centre, marge = 0.6) => {
  const { w, h } = boiteAccroche()
  return Math.abs(point.x - centre.x) <= w / 2 + marge && Math.abs(point.y - centre.y) <= h / 2 + marge
}
const surLeBord = (point, centre) => {
  const { w, h } = boiteAccroche()
  const ex = Math.abs(point.x - centre.x) - w / 2
  const ey = Math.abs(point.y - centre.y) - h / 2
  return dansLeCadre(point, centre) && (Math.abs(ex) < 0.6 || Math.abs(ey) < 0.6)
}
/** Distance d'un point à la droite qui passe par deux autres. */
const ecartALaDroite = (point, a, b) =>
  Math.abs((b.x - a.x) * (a.y - point.y) - (a.x - point.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y)
const bout = (centre) => ({ ...prolongementSilhouette(), centre: { x: centre.x, y: centre.y } })

describe('droite entre deux symboles', () => {
  it('vise les centres : elle sort de chaque figure dans sa propre direction', () => {
    reglerApparence('symboles')
    const { points } = droite(nuage, pareFeu)
    assert.equal(points.length, 2)
    assert.ok(surLeBord(points[0], nuage), 'le départ est sur le cadre du nuage')
    assert.ok(surLeBord(points[1], pareFeu), "l'arrivée est sur le cadre du pare-feu")
    assert.ok(ecartALaDroite(points[0], nuage, pareFeu) < 0.01, 'le départ est sur la ligne des centres')
    assert.ok(ecartALaDroite(points[1], nuage, pareFeu) < 0.01, "l'arrivée est sur la ligne des centres")
    // Le pare-feu est en bas à gauche du nuage : la droite quitte le nuage par là, pas par ailleurs.
    assert.ok(points[0].x < nuage.x && points[0].y > nuage.y)
    assert.ok(points[1].x > pareFeu.x && points[1].y < pareFeu.y)
  })

  it('se raccorde au centre de chaque figure, sans ressortir de l’autre côté', () => {
    reglerApparence('symboles')
    const { points } = droite(nuage, pareFeu)
    const [debut, fin] = bouts(raccords(points, bout(nuage), bout(pareFeu)))
    assert.ok(Math.hypot(debut.a.x - nuage.x, debut.a.y - nuage.y) < 0.2, 'le raccord finit au centre du nuage')
    assert.ok(Math.hypot(fin.a.x - pareFeu.x, fin.a.y - pareFeu.y) < 0.2, 'le raccord finit au centre du pare-feu')
  })

  it('en tous sens, ses raccords restent dans le cadre des figures', () => {
    reglerApparence('symboles')
    const centre = noeud('c', 400, 300)
    for (let pas = 0; pas < 48; pas += 1) {
      const angle = (pas / 48) * Math.PI * 2
      const autre = noeud('a', Math.round(400 + Math.cos(angle) * 260), Math.round(300 + Math.sin(angle) * 190))
      for (const [a, b] of [[centre, autre], [autre, centre]]) {
        const { points } = droite(a, b)
        for (const trait of bouts(raccords(points, bout(a), bout(b)))) {
          const figure = Math.hypot(trait.de.x - a.x, trait.de.y - a.y) < Math.hypot(trait.de.x - b.x, trait.de.y - b.y) ? a : b
          assert.ok(dansLeCadre(trait.a, figure), `angle ${pas} : le raccord sort du cadre de ${figure.id}`)
        }
      }
    }
  })

  it('garde le côté choisi à la main, et rejoint le centre depuis ce côté', () => {
    reglerApparence('symboles')
    const { h } = boiteAccroche()
    const { points } = droite(nuage, pareFeu, { anchorA: 'top' })
    assert.deepEqual(points[0], { x: nuage.x, y: nuage.y - h / 2 })
    const [debut] = bouts(raccords(points, bout(nuage), bout(pareFeu)))
    assert.ok(dansLeCadre(debut.a, nuage))
    assert.ok(Math.hypot(debut.a.x - nuage.x, debut.a.y - nuage.y) < 0.2)
  })

  it('deux câbles entre les mêmes équipements courent côte à côte, même saisis en sens inverse', () => {
    reglerApparence('symboles')
    const [un, deux] = parallelOffsets(2)
    const premier = droite(nuage, pareFeu, { offset: un }).points
    const second = droite(pareFeu, nuage, { offset: deux }).points
    const distances = second.map((point) => ecartALaDroite(point, premier[0], premier[1]))
    assert.ok(Math.abs(distances[0] - distances[1]) < 0.01, 'les deux droites sont parallèles')
    assert.ok(distances[0] > 10, `elles sont écartées (${distances[0].toFixed(1)} px)`)
    for (const point of [...premier, ...second]) assert.ok(surLeBord(point, point.y < 300 ? nuage : pareFeu))
  })

  it('trois équipements alignés : la droite qui saute le deuxième ne se confond pas avec celle qui s’y arrête', () => {
    reglerApparence('symboles')
    const internet = noeud('net', 894, 162, 'cloud')
    const operateurB = noeud('ispb', 655, 162, 'cloud')
    const operateurA = noeud('ispa', 455, 162, 'cloud')
    const centres = (id, a, b) => ({ id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } })
    const ecarts = ecartsDesDroites([
      centres('court', internet, operateurB),
      centres('long', internet, operateurA),
      centres('ailleurs', operateurB, pareFeu),
    ])
    assert.equal(ecarts.size, 2, 'seules les deux droites du même axe s’écartent')
    assert.equal(ecarts.get('court') + ecarts.get('long'), 0, 'de part et d’autre de l’axe')
    const traits = [
      { id: 'court', points: droite(internet, operateurB, { offset: ecarts.get('court') }).points },
      { id: 'long', points: droite(internet, operateurA, { offset: ecarts.get('long') }).points },
    ]
    assert.deepEqual(traitsConfondus(traits), [])
    // Sans l'écart, elles se confondraient : c'est bien lui qui les sépare.
    const sans = [
      { id: 'court', points: droite(internet, operateurB).points },
      { id: 'long', points: droite(internet, operateurA).points },
    ]
    assert.equal(traitsConfondus(sans).length, 1)
  })

  it('deux droites bout à bout sur le même axe ne s’écartent pas', () => {
    const a = { x: 0, y: 0 }
    const b = { x: 200, y: 100 }
    const c = { x: 400, y: 200 }
    assert.equal(ecartsDesDroites([{ id: 'ab', a, b }, { id: 'bc', a: b, b: c }]).size, 0)
    // Mais deux câbles entre les mêmes équipements, si — quel que soit leur sens.
    const jumelles = ecartsDesDroites([{ id: 'un', a, b }, { id: 'deux', a: b, b: a }])
    assert.deepEqual([jumelles.get('deux'), jumelles.get('un')].sort((x, y) => x - y), parallelOffsets(2))
  })

  it('en cartes, part toujours du milieu des côtés qui se font face', () => {
    const { h } = boiteAccroche()
    const { points } = droite(nuage, pareFeu)
    assert.deepEqual(points, [
      { x: nuage.x, y: nuage.y + h / 2 },
      { x: pareFeu.x, y: pareFeu.y - h / 2 },
    ])
  })

  it('dans un style rangé, garde ces règles : centres visés, jumelles écartées', () => {
    reglerApparence('symboles')
    const nodes = [nuage, pareFeu, noeud('sw', 640, 560)]
    const links = [
      { id: 'd1', from: 'isp', to: 'fw', kind: 'wan', shape: 'straight' },
      { id: 'd2', from: 'fw', to: 'isp', kind: 'fiber', shape: 'straight' },
      { id: 'l1', from: 'fw', to: 'sw', kind: 'ethernet' },
      { id: 'l2', from: 'isp', to: 'sw', kind: 'ethernet' },
    ]
    const plan = tracerPlan(nodes, links, { style: 'couloirs', direction: 'TB', aspect: (link) => link.kind })
    const d1 = plan.geometries.get('d1').points
    const d2 = plan.geometries.get('d2').points
    for (const points of [d1, d2]) {
      assert.equal(points.length, 2)
      for (const point of points) assert.ok(surLeBord(point, point.y < 300 ? nuage : pareFeu))
    }
    const distances = d2.map((point) => ecartALaDroite(point, d1[0], d1[1]))
    assert.ok(distances.every((distance) => distance > 10), 'les deux droites ne se confondent pas')
    assert.equal(plan.restantes.length, 0)
  })
})

describe('raccord sous une figure', () => {
  it('un trait qui arrive d’équerre continue tout droit, jusqu’à l’axe du cadre', () => {
    reglerApparence('symboles')
    const centre = { x: 420, y: 162 }
    const d = raccords([{ x: 430, y: 192 }, { x: 430, y: 243 }, { x: 600, y: 243 }, { x: 600, y: 300 }], bout(centre), bout({ x: 600, y: 330 }))
    assert.equal(d, 'M430 192L430.0 162.0M600 300L600.0 330.0')
  })

  it('un trait en biais posé au milieu d’un côté rejoint le centre — il ne traverse pas la figure', () => {
    reglerApparence('symboles')
    // Le tracé d'origine du défaut : du milieu du bas du nuage au milieu du haut du pare-feu.
    const points = [{ x: 772, y: 232 }, { x: 510, y: 344 }]
    const [debut, fin] = bouts(raccords(points, bout(nuage), bout(pareFeu)))
    assert.deepEqual(debut.a, { x: nuage.x, y: nuage.y })
    assert.deepEqual(fin.a, { x: pareFeu.x, y: pareFeu.y })
  })

  it('quel que soit l’angle d’arrivée sur un côté, le raccord reste dans le cadre', () => {
    reglerApparence('symboles')
    const centre = { x: 300, y: 200 }
    const { w, h } = boiteAccroche()
    const accroches = [
      { x: centre.x, y: centre.y + h / 2 },
      { x: centre.x + 20, y: centre.y - h / 2 },
      { x: centre.x - w / 2, y: centre.y + 10 },
      { x: centre.x + w / 2, y: centre.y },
    ]
    for (const accroche of accroches) {
      for (let pas = 0; pas < 36; pas += 1) {
        const angle = (pas / 36) * Math.PI * 2
        const voisin = { x: accroche.x + Math.cos(angle) * 200, y: accroche.y + Math.sin(angle) * 200 }
        for (const trait of bouts(raccords([accroche, voisin], bout(centre), { horizontal: 0, vertical: 0 }))) {
          assert.ok(dansLeCadre(trait.a, centre), `accroche ${accroche.x},${accroche.y}, angle ${pas * 10}° : le raccord sort du cadre`)
        }
      }
    }
  })

  it('un trait qui longe le côté où il est accroché rejoint le centre lui aussi', () => {
    reglerApparence('symboles')
    const centre = { x: 300, y: 200 }
    const [debut] = bouts(raccords([{ x: 300, y: 230 }, { x: 520, y: 230 }], bout(centre), bout({ x: 560, y: 230 })))
    assert.deepEqual(debut.a, centre)
  })

  it('vers une image, ne fait que le chemin qui la sépare du cadre', () => {
    reglerApparence('symboles')
    const image = { horizontal: 0, vertical: 10, centre: { x: nuage.x, y: nuage.y } }
    const [debut] = bouts(raccords([{ x: 772, y: 232 }, { x: 510, y: 344 }], image, bout(pareFeu)))
    assert.deepEqual(debut.a, { x: 772, y: 222 })
    // Sur un côté où l'image touche le cadre, il n'y a rien à prolonger.
    const { points } = droite(nuage, noeud('v', 400, 210))
    assert.equal(bouts(raccords(points, image, { horizontal: 0, vertical: 0 })).length, 0)
  })

  it('sans centre connu, garde le prolongement d’origine', () => {
    reglerApparence('symboles')
    const d = raccords([{ x: 100, y: 130 }, { x: 100, y: 200 }], prolongementSilhouette(), prolongementSilhouette())
    assert.equal(d, 'M100 130L100.0 100.0M100 200L100.0 230.0')
  })
})
