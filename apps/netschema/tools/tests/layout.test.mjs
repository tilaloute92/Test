import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Placement automatique.
 *
 * Le placement est ce qui fait d'une liste d'équipements un plan lisible. Ces essais fixent ce
 * qu'il promet : personne ne se chevauche, chaque site a sa colonne, les groupes restent d'un
 * seul tenant, et chacun se range en face de ceux auxquels il est relié.
 */

const { autoLayout, inversions } = await import('../../src/lib/layout.ts')
const { recetteDe } = await import('../../src/lib/rendu.ts')
const { cadresDuPlan } = await import('../../src/lib/cadres.ts')
const { demiAccroche } = await import('../../src/lib/accroches.ts')
const { MODELES } = await import('../../src/lib/modeles.ts')
const { NODE_W, NODE_H } = await import('../../src/types.ts')

const TB = { direction: 'TB', nodeGap: 52, layerGap: 96, groupByZone: true, groupBySite: true }
const LR = { ...TB, direction: 'LR' }

const noeud = (id, kind, extra = {}) => ({ id, kind, name: id, x: 0, y: 0, ...extra })
const lien = (from, to, kind = 'ethernet') => ({ id: `${from}-${to}`, from, to, kind })
const schema = (nodes, links) => ({ title: 'Essai', nodes, links })
const placer = (plan, options = TB) => new Map(autoLayout(plan, options).map((node) => [node.id, node]))

/** Aucun équipement n'en recouvre un autre, dans un sens comme dans l'autre. */
function sansChevauchement(nodes) {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i]
      const b = nodes[j]
      const libre = Math.abs(a.x - b.x) >= NODE_W || Math.abs(a.y - b.y) >= NODE_H
      assert.ok(libre, `${a.name} et ${b.name} se chevauchent (${a.x},${a.y}) / (${b.x},${b.y})`)
    }
  }
}

describe('placement — règles de base', () => {
  it('un schéma vide reste vide', () => {
    assert.deepEqual(autoLayout(schema([], []), TB), [])
  })

  it('une chaîne se range à la verticale : chacun sous son voisin du dessus', () => {
    const plan = schema(
      [noeud('net', 'internet'), noeud('fw', 'firewall'), noeud('core', 'core-switch'), noeud('srv', 'server')],
      [lien('net', 'fw'), lien('fw', 'core'), lien('core', 'srv')],
    )
    const place = placer(plan)
    const abscisses = new Set([...place.values()].map((node) => node.x))
    assert.equal(abscisses.size, 1, 'les quatre équipements partagent la même abscisse')
    const hauteurs = ['net', 'fw', 'core', 'srv'].map((id) => place.get(id).y)
    assert.deepEqual([...hauteurs].sort((a, b) => a - b), hauteurs, 'les couches descendent dans l’ordre')
  })

  it('un parent se centre au-dessus de ses enfants', () => {
    const plan = schema(
      [noeud('sw', 'switch'), noeud('a', 'server'), noeud('b', 'server'), noeud('c', 'server')],
      [lien('sw', 'a'), lien('sw', 'b'), lien('sw', 'c')],
    )
    const place = placer(plan)
    const enfants = ['a', 'b', 'c'].map((id) => place.get(id).x).sort((x, y) => x - y)
    assert.equal(place.get('sw').x, enfants[1])
  })

  it('chaque groupe d’enfants se range sous son parent, sans se mêler au voisin', () => {
    const plan = schema(
      [
        noeud('swA', 'switch'), noeud('swB', 'switch'),
        noeud('a1', 'server'), noeud('a2', 'server'), noeud('b1', 'server'), noeud('b2', 'server'),
      ],
      [lien('swA', 'a1'), lien('swA', 'a2'), lien('swB', 'b1'), lien('swB', 'b2')],
    )
    const place = placer(plan)
    const x = (id) => place.get(id).x
    const gauche = x('swA') < x('swB') ? ['a1', 'a2'] : ['b1', 'b2']
    const droite = x('swA') < x('swB') ? ['b1', 'b2'] : ['a1', 'a2']
    assert.ok(Math.max(...gauche.map(x)) < Math.min(...droite.map(x)))
    assert.equal(x('swA'), (x('a1') + x('a2')) / 2)
    assert.equal(x('swB'), (x('b1') + x('b2')) / 2)
  })

  it('un serveur relié deux couches plus haut se range quand même sous son switch', () => {
    // La couche « accès » s'intercale entre les switchs de distribution et les serveurs.
    const plan = schema(
      [
        noeud('swA', 'switch'), noeud('swB', 'switch'), noeud('acc', 'access-switch'),
        noeud('srvB', 'server', { name: 'A-serveur-de-B' }), noeud('srvA', 'server', { name: 'Z-serveur-de-A' }),
      ],
      [lien('swA', 'srvA'), lien('swB', 'srvB'), lien('swA', 'acc')],
    )
    const place = placer(plan)
    const x = (id) => place.get(id).x
    assert.equal(x('swA') < x('swB'), x('srvA') < x('srvB'), 'les serveurs suivent l’ordre de leurs switchs')
  })

  it('une borne se range à côté du switch de sa couche auquel elle est reliée', () => {
    const plan = schema(
      [
        noeud('core', 'core-switch'),
        noeud('sw1', 'access-switch'), noeud('sw2', 'access-switch'), noeud('sw3', 'access-switch'),
        noeud('ap', 'wifi', { name: 'AAA-borne' }),
        noeud('p1', 'workstation'), noeud('p2', 'workstation'), noeud('p3', 'workstation'),
      ],
      [
        lien('core', 'sw1'), lien('core', 'sw2'), lien('core', 'sw3'), lien('sw3', 'ap'),
        lien('sw1', 'p1'), lien('sw2', 'p2'), lien('sw3', 'p3'),
      ],
    )
    const place = placer(plan)
    const rangee = ['sw1', 'sw2', 'sw3', 'ap'].sort((a, b) => place.get(a).x - place.get(b).x)
    assert.equal(Math.abs(rangee.indexOf('ap') - rangee.indexOf('sw3')), 1, `ordre obtenu : ${rangee.join(', ')}`)
  })

  it('les membres d’une grappe restent côte à côte, serrés', () => {
    const plan = schema(
      [
        noeud('core', 'core-switch'),
        noeud('fw1', 'firewall', { cluster: 'FW-HA' }), noeud('autre', 'firewall'), noeud('fw2', 'firewall', { cluster: 'FW-HA' }),
      ],
      [lien('fw1', 'core'), lien('fw2', 'core'), lien('autre', 'core')],
    )
    const place = placer(plan)
    const ecart = Math.abs(place.get('fw1').x - place.get('fw2').x)
    assert.ok(ecart < NODE_W + TB.nodeGap, `écart dans la grappe : ${ecart}`)
  })

  it('une zone reste d’un seul tenant dans sa couche', () => {
    const plan = schema(
      [
        noeud('sw', 'switch'),
        noeud('s1', 'server', { zone: 'Production' }), noeud('s2', 'server', { zone: 'Recette' }),
        noeud('s3', 'server', { zone: 'Production' }), noeud('s4', 'server', { zone: 'Recette' }),
      ],
      [lien('sw', 's1'), lien('sw', 's2'), lien('sw', 's3'), lien('sw', 's4')],
    )
    const place = placer(plan)
    const rangee = ['s1', 's2', 's3', 's4'].sort((a, b) => place.get(a).x - place.get(b).x)
    const zones = rangee.map((id) => plan.nodes.find((node) => node.id === id).zone)
    assert.equal(zones[0], zones[1])
    assert.equal(zones[2], zones[3])
  })

  it('un équipement épinglé garde sa position', () => {
    const plan = schema(
      [noeud('fw', 'firewall'), noeud('srv', 'server', { x: 4242, y: 77, pinned: true })],
      [lien('fw', 'srv')],
    )
    const place = placer(plan)
    assert.deepEqual([place.get('srv').x, place.get('srv').y], [4242, 77])
  })

  it('de gauche à droite, les couches s’enchaînent sur l’axe horizontal', () => {
    const plan = schema(
      [noeud('fw', 'firewall'), noeud('core', 'core-switch'), noeud('a', 'server'), noeud('b', 'server')],
      [lien('fw', 'core'), lien('core', 'a'), lien('core', 'b')],
    )
    const place = placer(plan, LR)
    assert.ok(place.get('fw').x < place.get('core').x && place.get('core').x < place.get('a').x)
    assert.equal(place.get('a').x, place.get('b').x)
    assert.equal(place.get('core').y, (place.get('a').y + place.get('b').y) / 2)
    sansChevauchement([...place.values()])
  })
})

describe('placement — un site par colonne', () => {
  const deuxSites = () =>
    schema(
      [
        noeud('net', 'internet'),
        noeud('fwA', 'firewall', { site: 'Agence' }), noeud('swA', 'access-switch', { site: 'Agence' }),
        noeud('pA', 'workstation', { site: 'Agence' }),
        noeud('fwS', 'firewall', { site: 'Siège' }), noeud('coreS', 'core-switch', { site: 'Siège' }),
        noeud('swS', 'access-switch', { site: 'Siège' }),
        noeud('s1', 'server', { site: 'Siège' }), noeud('s2', 'server', { site: 'Siège' }), noeud('s3', 'server', { site: 'Siège' }),
        noeud('pS', 'workstation', { site: 'Siège' }),
      ],
      [
        lien('net', 'fwA', 'wan'), lien('net', 'fwS', 'wan'), lien('fwA', 'fwS', 'vpn'),
        lien('fwA', 'swA'), lien('swA', 'pA'),
        lien('fwS', 'coreS'), lien('coreS', 'swS'), lien('swS', 'pS'),
        lien('coreS', 's1'), lien('coreS', 's2'), lien('coreS', 's3'),
      ],
    )

  it('les emprises de deux sites ne se recouvrent sur aucune rangée', () => {
    const plan = deuxSites()
    const nodes = autoLayout(plan, TB)
    const emprise = (site) => {
      const membres = nodes.filter((node) => node.site === site)
      return [Math.min(...membres.map((n) => n.x)) - NODE_W / 2, Math.max(...membres.map((n) => n.x)) + NODE_W / 2]
    }
    const [, finAgence] = emprise('Agence')
    const [debutSiege] = emprise('Siège')
    assert.ok(finAgence < debutSiege, `Agence finit à ${finAgence}, Siège commence à ${debutSiege}`)
    sansChevauchement(nodes)
  })

  it('ce qui n’a pas de site coiffe l’ensemble quand il est seul sur sa couche', () => {
    const nodes = autoLayout(deuxSites(), TB)
    const net = nodes.find((node) => node.id === 'net')
    const gauche = Math.min(...nodes.map((n) => n.x))
    const droite = Math.max(...nodes.map((n) => n.x))
    assert.ok(net.x > gauche && net.x < droite, 'Internet est au-dessus des sites, pas rejeté sur un bord')
  })

  it('mêlé à des équipements de site, ce qui n’a pas de site part en colonne de fin', () => {
    const plan = deuxSites()
    plan.nodes.push(noeud('temoin', 'witness', { rank: 2 }))
    plan.links.push(lien('temoin', 's1', 'heartbeat'))
    const nodes = autoLayout(plan, TB)
    const temoin = nodes.find((node) => node.id === 'temoin')
    const sites = nodes.filter((node) => node.site)
    assert.ok(temoin.x > Math.max(...sites.map((n) => n.x)) + NODE_W)
  })

  it('sans regroupement par site, pas de colonnes : chaque couche est rangée d’un bloc', () => {
    const nodes = autoLayout(deuxSites(), { ...TB, groupBySite: false })
    sansChevauchement(nodes)
    const largeur = Math.max(...nodes.map((n) => n.x)) - Math.min(...nodes.map((n) => n.x))
    const enColonnes = autoLayout(deuxSites(), TB)
    const largeurColonnes = Math.max(...enColonnes.map((n) => n.x)) - Math.min(...enColonnes.map((n) => n.x))
    assert.ok(largeur <= largeurColonnes)
  })
})

describe('placement — sur les modèles préparés', () => {
  for (const modele of MODELES) {
    it(`${modele.id} : aucun chevauchement, dans les deux sens`, () => {
      const plan = modele.construire()
      sansChevauchement(autoLayout(plan, TB))
      sansChevauchement(autoLayout(plan, LR))
    })

    it(`${modele.id} : rejouer le placement ne déplace plus rien`, () => {
      const plan = modele.construire()
      const premier = autoLayout(plan, TB)
      const second = autoLayout({ ...plan, nodes: premier }, TB)
      assert.deepEqual(second.map((n) => [n.id, n.x, n.y]), premier.map((n) => [n.id, n.x, n.y]))
    })

    it(`${modele.id} : chaque site tient dans sa colonne`, () => {
      const nodes = autoLayout(modele.construire(), TB)
      const sites = [...new Set(nodes.map((node) => node.site).filter(Boolean))]
      const emprises = sites
        .map((site) => {
          const membres = nodes.filter((node) => node.site === site)
          return { site, debut: Math.min(...membres.map((n) => n.x)) - NODE_W / 2, fin: Math.max(...membres.map((n) => n.x)) + NODE_W / 2 }
        })
        .sort((a, b) => a.debut - b.debut)
      emprises.forEach((emprise, i) => {
        if (i > 0) assert.ok(emprises[i - 1].fin < emprise.debut, `${emprises[i - 1].site} déborde sur ${emprise.site}`)
      })
    })
  }

  it('le centre de données ne dépasse pas dix équipements par rangée', () => {
    const nodes = autoLayout(MODELES.find((m) => m.id === 'centre-de-donnees').construire(), TB)
    const rangees = new Map()
    for (const node of nodes) rangees.set(node.y, (rangees.get(node.y) ?? 0) + 1)
    assert.ok(Math.max(...rangees.values()) <= 10, `rangées : ${[...rangees.values()].join('/')}`)
  })
})

/** Tirage reproductible : les mêmes plans à chaque passage. */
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

/** Un parc tiré au hasard : un arbre, plus une moitié de liaisons en travers. */
function parc(graine, taille) {
  const alea = hasard(graine)
  const types = ['router', 'firewall', 'switch-l3', 'switch', 'server', 'pc', 'ap', 'printer']
  const nodes = []
  for (let i = 0; i < taille; i += 1) {
    const kind = types[Math.min(types.length - 1, Math.floor(alea() * alea() * types.length * 1.6))]
    nodes.push(noeud(`n${i}`, kind, alea() < 0.5 ? { zone: ['LAN', 'DMZ', 'Serveurs'][Math.floor(alea() * 3)] } : {}))
  }
  const links = []
  for (let i = 1; i < taille; i += 1) links.push(lien(`n${Math.floor(alea() * i)}`, `n${i}`))
  for (let i = 0; i < taille / 2; i += 1) {
    const a = Math.floor(alea() * taille)
    const b = Math.floor(alea() * taille)
    if (a !== b) links.push({ ...lien(`n${a}`, `n${b}`), id: `x${i}` })
  }
  return schema(nodes, links)
}

/** Le rangement soigné, celui de « Ranger » et de l'ouverture d'un modèle. */
function ranger(plan) {
  const recette = recetteDe('couloirs')
  return autoLayout(plan, TB, {
    troncs: recette.troncs,
    cadres: (nodes) => cadresDuPlan(nodes, { sites: true, zones: true, grappes: true, familles: false }, 'TB'),
    accroche: (type) => demiAccroche(type, 'TB'),
  })
}

describe('placement — sur un grand parc', () => {
  it('compte les couples à l’envers comme le ferait la comparaison de tous les couples', () => {
    const alea = hasard(11)
    for (const taille of [0, 1, 2, 5, 8, 9, 16, 17, 33, 100, 257]) {
      for (let tour = 0; tour < 6; tour += 1) {
        // Peu de valeurs différentes : les égalités, qui ne comptent pas, sont nombreuses.
        const valeurs = Float64Array.from({ length: taille }, () => Math.floor(alea() * (tour < 3 ? 6 : 1000)) / 2)
        let attendu = 0
        for (let i = 0; i < taille; i += 1) for (let j = i + 1; j < taille; j += 1) if (valeurs[i] > valeurs[j]) attendu += 1
        assert.equal(inversions(Float64Array.from(valeurs), taille, new Float64Array(taille)), attendu, `${taille} valeurs, tour ${tour}`)
      }
    }
  })

  it('range cent vingt équipements sans chevauchement, et toujours de la même façon', () => {
    const premier = ranger(parc(7, 120))
    sansChevauchement(premier)
    assert.deepEqual(
      ranger(parc(7, 120)).map((n) => [n.id, n.x, n.y]),
      premier.map((n) => [n.id, n.x, n.y]),
    )
  })

  it('ne s’effondre pas quand le parc grandit : trois fois plus d’équipements, pas dix fois plus de temps', () => {
    // Un rapport plutôt qu'une durée : il ne dépend pas de la machine qui joue les essais.
    const duree = (taille) => {
      let meilleure = Infinity
      for (let tour = 0; tour < 2; tour += 1) {
        const debut = performance.now()
        ranger(parc(7, taille))
        meilleure = Math.min(meilleure, performance.now() - debut)
      }
      return meilleure
    }
    const petit = duree(40)
    const grand = duree(120)
    assert.ok(grand < petit * 10, `40 équipements : ${Math.round(petit)} ms ; 120 : ${Math.round(grand)} ms`)
  })
})
