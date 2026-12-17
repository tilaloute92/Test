import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Éventails.
 *
 * Sur un plan posé à la main, un commutateur et sa colonne de serveurs donnaient, avec une
 * piste par liaison, des boucles emboîtées que personne ne pouvait suivre. Les styles à pistes
 * réunissent alors ces liaisons en un tronc qui longe la colonne. Un plan rangé garde ses
 * pistes, une par liaison.
 */

const { tracerPlan } = await import('../../src/lib/plan.ts')
const { eventailsDe, SEUIL_EVENTAIL } = await import('../../src/lib/libre.ts')
const { autoLayout } = await import('../../src/lib/layout.ts')
const { MODELES } = await import('../../src/lib/modeles.ts')
const { reglerApparence } = await import('../../src/lib/empreinte.ts')

afterEach(() => reglerApparence('cartes'))

const noeud = (id, kind, x, y) => ({ id, kind, name: id, x, y })
const fil = (id, from, to, kind = 'fiber') => ({ id, from, to, kind })
const enFils = (links) => links.map((link) => ({ id: link.id, from: link.from, to: link.to, aspect: link.kind }))

/** Deux commutateurs l'un sous l'autre, et une colonne de serveurs serrés à côté. */
function colonne(serveurs) {
  const nodes = [noeud('SW-1', 'switch', 200, 100), noeud('SW-2', 'switch', 200, 300), noeud('COEUR', 'core-switch', 700, 100)]
  const fils = [fil('m1', 'SW-1', 'COEUR'), fil('m2', 'SW-2', 'COEUR')]
  for (let i = 0; i < serveurs; i += 1) {
    nodes.push(noeud(`SRV-${i}`, 'hypervisor', 520, 420 + i * 90))
    fils.push(fil(`a${i}`, `SRV-${i}`, 'SW-1'), fil(`b${i}`, 'SW-2', `SRV-${i}`))
  }
  return { nodes, fils }
}

const groupes = (plan) => {
  const parTronc = new Map()
  for (const [id, cle] of plan.troncs) parTronc.set(cle, [...(parTronc.get(cle) ?? []), id].sort())
  return [...parTronc.values()].sort((a, b) => a[0].localeCompare(b[0]))
}

describe('éventails — un commutateur et sa colonne de serveurs', () => {
  it('reconnaît les éventails : même aspect, même type de voisin, même côté', () => {
    const { nodes, fils } = colonne(6)
    const eventails = eventailsDe(nodes, enFils(fils))
    const membres = (cle) => [...eventails].filter(([, c]) => c === cle).map(([id]) => id)
    assert.equal(membres(eventails.get('a0')).length, 6)
    assert.equal(membres(eventails.get('b0')).length, 6)
    assert.notEqual(eventails.get('a0'), eventails.get('b0'))
    // Les montées vers le cœur ne sont pas des serveurs : elles restent à part.
    assert.equal(eventails.has('m1'), false)
    assert.equal(eventails.has('m2'), false)
  })

  it('ne réunit rien en dessous du seuil', () => {
    const { nodes, fils } = colonne(SEUIL_EVENTAIL - 1)
    assert.equal(eventailsDe(nodes, enFils(fils)).size, 0)
    reglerApparence('symboles')
    assert.equal(tracerPlan(nodes, fils, { style: 'couloirs', direction: 'TB' }).troncs.size, 0)
  })

  for (const style of ['couloirs', 'courbes', 'metro']) {
    it(`${style} : chaque commutateur dessert la colonne d'un seul tronc, sans superposition`, () => {
      reglerApparence('symboles')
      const { nodes, fils } = colonne(7)
      const plan = tracerPlan(nodes, fils, { style, direction: 'TB' })
      assert.deepEqual(groupes(plan), [
        ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'],
        ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6'],
      ])
      assert.deepEqual(plan.restantes, [])
      assert.equal(plan.traversees, 0)
      assert.equal(plan.echecs, 0)
      // Un tronc se divise : il y a une pastille à chaque branchement.
      assert.ok(plan.jonctions.length >= 10, `${plan.jonctions.length} branchements`)
    })
  }

  it('fait bien moins de trait qu’une piste par liaison', () => {
    reglerApparence('symboles')
    const { nodes, fils } = colonne(7)
    const longueur = (plan) => {
      // Un tronçon partagé par plusieurs liaisons d'un tronc ne compte qu'une fois.
      const vus = new Set()
      let total = 0
      for (const geometry of plan.geometries.values()) {
        for (let i = 0; i < geometry.points.length - 1; i += 1) {
          const [p, q] = [geometry.points[i], geometry.points[i + 1]]
          const cle = [p.x, p.y, q.x, q.y].map(Math.round).join(',')
          if (vus.has(cle)) continue
          vus.add(cle)
          total += Math.hypot(q.x - p.x, q.y - p.y)
        }
      }
      return total
    }
    const enEventails = tracerPlan(nodes, fils, { style: 'couloirs', direction: 'TB' })
    // Les mêmes liaisons, d'aspects tous différents : plus rien à réunir.
    const seules = tracerPlan(nodes, fils, { style: 'couloirs', direction: 'TB', aspect: (link) => link.id })
    assert.equal(seules.troncs.size, 0)
    assert.ok(longueur(enEventails) < longueur(seules) * 0.75, `${Math.round(longueur(enEventails))} contre ${Math.round(longueur(seules))}`)
  })

  it('laisse ses pistes à un plan rangé par le placement automatique', () => {
    reglerApparence('symboles')
    for (const id of ['siege-redonde', 'centre-de-donnees']) {
      const brut = MODELES.find((m) => m.id === id).construire()
      const nodes = autoLayout(brut, { direction: 'TB', nodeGap: 52, layerGap: 96, groupByZone: true, groupBySite: true })
      const plan = tracerPlan(nodes, brut.links, { style: 'couloirs', direction: 'TB' })
      if (plan.routeur === 'rangees') assert.equal(plan.troncs.size, 0, id)
    }
  })
})

describe('« Retracer » : toutes les liaisons rendues au tracé automatique, d’un geste', () => {
  it('efface ce qui a été posé à la main, compte les liaisons remises, et s’annule d’un coup', async () => {
    const { useDiagram } = await import('../../src/store/useDiagram.ts')
    const magasin = () => useDiagram.getState()
    const nodes = [noeud('a', 'switch', 0, 0), noeud('b', 'server', 300, 200), noeud('c', 'server', 600, 200)]
    const links = [
      { id: 'l1', from: 'a', to: 'b', kind: 'ethernet', portA: 'Gi0/1', waypoints: [{ x: 100, y: 300 }], labelOffset: { dx: 40, dy: 10 } },
      { id: 'l2', from: 'a', to: 'c', kind: 'fiber', shape: 'straight', anchorA: 'left', attachB: { side: 'top', t: 0.2 } },
      { id: 'l3', from: 'b', to: 'c', kind: 'ethernet', speed: '10 Gb/s' },
    ]
    useDiagram.setState({ diagram: { ...magasin().diagram, nodes, links }, locked: false })
    assert.equal(magasin().clearAllLinkRoutes(), 2)
    const apres = magasin().diagram.links
    for (const link of apres) {
      for (const champ of ['waypoints', 'anchorA', 'anchorB', 'attachA', 'attachB', 'labelOffset', 'labelOffsetA', 'labelOffsetB', 'shape']) {
        assert.equal(link[champ], undefined, `${link.id}.${champ}`)
      }
    }
    // Ce qui documente la liaison n'est pas touché, et une liaison déjà automatique reste la même.
    assert.equal(apres[0].portA, 'Gi0/1')
    assert.equal(apres[2], links[2])
    assert.match(magasin().toast, /2 liaison/)
    magasin().undo()
    assert.deepEqual(magasin().diagram.links, links)
    // Rien à remettre : rien ne change, et rien ne s'ajoute à l'historique.
    useDiagram.setState({ diagram: { ...magasin().diagram, links: [links[2]] } })
    const avant = magasin().diagram
    assert.equal(magasin().clearAllLinkRoutes(), 0)
    assert.equal(magasin().diagram, avant)
  })
})
