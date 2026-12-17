import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Tracés rangés : les styles de liaisons autres que « Classique ».
 *
 * Leur promesse tient en une phrase — deux liaisons différentes ne partagent jamais un bout
 * de trait — et elle se vérifie sur les schémas préparés, du plus simple au plus chargé. Le
 * reste suit : aucun trait ne passe sur un équipement qui n'est pas le sien, chaque liaison
 * est tracée, et les étiquettes se posent contre leur propre trait.
 */

const { tracerFils } = await import('../../src/lib/traces.ts')
const { autoLayout } = await import('../../src/lib/layout.ts')
const { regrouperBrins } = await import('../../src/lib/faisceaux.ts')
const { RECETTES, recetteDe, RENDU_PAR_DEFAUT, STYLES_AU_MENU, lireRendu } = await import('../../src/lib/rendu.ts')
const { cadresDuPlan } = await import('../../src/lib/cadres.ts')
const { demiAccroche } = await import('../../src/lib/accroches.ts')
const { demiEmprise } = await import('../../src/lib/symboles.ts')
const { boiteAccroche, debordBas, reglerApparence } = await import('../../src/lib/empreinte.ts')
const { MODELES } = await import('../../src/lib/modeles.ts')
const { placeLabels, couperEnDeux, POIDS_TEXTE } = await import('../../src/lib/labels.ts')

// L'apparence est un réglage de l'application : chaque essai la remet comme il l'a trouvée.
afterEach(() => reglerApparence('cartes'))

const VISIBLES = { sites: true, zones: true, grappes: true, familles: false }

/** Place un schéma préparé et trace ses liaisons, comme le fait l'application. */
function tracer(modele, style, direction = 'TB') {
  const recette = recetteDe(style)
  const disposition = { direction, nodeGap: 52, layerGap: 96, groupByZone: true, groupBySite: true }
  const cadres = (nodes) => cadresDuPlan(nodes, VISIBLES, direction)
  const accroche = (type) => demiAccroche(type, direction)
  const brut = modele.construire()
  const nodes = autoLayout(brut, disposition, { troncs: recette.troncs, cadres, accroche })
  const groupes = regrouperBrins(brut.links)
  const fils = groupes.fils.map((link) => ({
    id: link.id,
    from: link.from,
    to: link.to,
    aspect: `${link.kind}|${link.redundant || link.dashed ? 'p' : ''}|${(groupes.brins.get(link.id)?.length ?? 1) > 1 ? '2' : '1'}`,
  }))
  const resultat = tracerFils(nodes, fils, { direction, troncs: recette.troncs, coins: recette.coins, cadres: cadres(nodes), accroche })
  return { nodes, fils, resultat }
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
function superpositions({ fils, resultat }) {
  const trouvees = []
  for (let i = 0; i < fils.length; i += 1) {
    for (let j = i + 1; j < fils.length; j += 1) {
      const tronc = resultat.troncs.get(fils[i].id)
      if (tronc !== undefined && tronc === resultat.troncs.get(fils[j].id)) continue
      const a = resultat.geometries.get(fils[i].id).points
      const b = resultat.geometries.get(fils[j].id).points
      let commun = 0
      for (let s = 0; s < a.length - 1; s += 1) {
        for (let k = 0; k < b.length - 1; k += 1) commun = Math.max(commun, confondus(a[s], a[s + 1], b[k], b[k + 1]))
      }
      if (commun > 6) trouvees.push(`${fils[i].id} / ${fils[j].id} sur ${Math.round(commun)} px`)
    }
  }
  return trouvees
}

/** Liaisons qui passent sur un équipement autre que leurs deux extrémités. */
function traversees({ nodes, fils, resultat }) {
  const boite = boiteAccroche()
  const trouvees = []
  for (const fil of fils) {
    const points = resultat.geometries.get(fil.id).points
    for (const noeud of nodes) {
      if (noeud.id === fil.from || noeud.id === fil.to) continue
      const x1 = noeud.x - boite.w / 2 + 1
      const x2 = noeud.x + boite.w / 2 - 1
      const y1 = noeud.y - boite.h / 2 + 1
      const y2 = noeud.y + boite.h / 2 + debordBas() - 1
      for (let s = 0; s < points.length - 1; s += 1) {
        // Tronçons droits : il suffit de comparer les étendues.
        const p = points[s]
        const q = points[s + 1]
        if (Math.abs(p.x - q.x) > 0.5 && Math.abs(p.y - q.y) > 0.5) continue
        if (Math.max(p.x, q.x) > x1 && Math.min(p.x, q.x) < x2 && Math.max(p.y, q.y) > y1 && Math.min(p.y, q.y) < y2) {
          trouvees.push(`${fil.id} sur ${noeud.name}`)
          break
        }
      }
    }
  }
  return trouvees
}

describe('styles de liaisons', () => {
  it('propose le tracé classique et au moins cinq styles rangés', () => {
    assert.equal(RECETTES[0].id, 'classique')
    assert.equal(RECETTES[0].range, false)
    assert.ok(RECETTES.filter((recette) => recette.range).length >= 5)
    assert.equal(new Set(RECETTES.map((recette) => recette.id)).size, RECETTES.length)
  })

  it('ouvre une installation neuve en « Couloirs », un style rangé', () => {
    assert.equal(RENDU_PAR_DEFAUT, 'couloirs')
    assert.equal(recetteDe(RENDU_PAR_DEFAUT).range, true)
    assert.equal(recetteDe(RENDU_PAR_DEFAUT).troncs, false)
  })

  it('présente les menus avec le style par défaut en tête et le tracé d’origine en dernier', () => {
    assert.equal(STYLES_AU_MENU[0].id, RENDU_PAR_DEFAUT)
    assert.equal(STYLES_AU_MENU.at(-1).id, 'classique')
    assert.deepEqual([...STYLES_AU_MENU.map((recette) => recette.id)].sort(), [...RECETTES.map((recette) => recette.id)].sort())
  })

  it('ne retient d’un réglage enregistré que les styles connus', () => {
    assert.equal(lireRendu('peigne'), 'peigne')
    assert.equal(lireRendu('classique'), 'classique')
    assert.equal(lireRendu('zigzag'), null)
    assert.equal(lireRendu(null), null)
  })
})

describe('tracés rangés sur les schémas préparés', () => {
  // Deux familles de tracés : une piste par liaison (couloirs), des troncs communs (peigne).
  for (const style of ['couloirs', 'peigne']) {
    for (const modele of MODELES) {
      it(`${style} — ${modele.id} : aucune liaison superposée, aucune sur un équipement`, () => {
        reglerApparence('symboles')
        const trace = tracer(modele, style)
        assert.equal(trace.resultat.geometries.size, trace.fils.length, 'chaque liaison a son tracé')
        assert.deepEqual(superpositions(trace), [])
        assert.deepEqual(traversees(trace), [])
      })
    }
  }

  it('tient aussi avec des cartes, et de gauche à droite', () => {
    const modele = MODELES.find((item) => item.id === 'siege-redonde')
    for (const [apparence, direction] of [['cartes', 'TB'], ['symboles', 'LR'], ['cartes', 'LR']]) {
      reglerApparence(apparence)
      for (const style of ['couloirs', 'metro', 'rameaux']) {
        const trace = tracer(modele, style, direction)
        assert.deepEqual(superpositions(trace), [], `${style}, ${apparence}, ${direction}`)
        assert.deepEqual(traversees(trace), [], `${style}, ${apparence}, ${direction}`)
      }
    }
  })

  it('réunit en troncs les liaisons d’un même équipement, pour les styles qui le demandent', () => {
    reglerApparence('symboles')
    const modele = MODELES.find((item) => item.id === 'campus')
    assert.equal(tracer(modele, 'couloirs').resultat.troncs.size, 0)
    const peigne = tracer(modele, 'peigne').resultat
    assert.ok(peigne.troncs.size > 0)
    assert.ok(peigne.jonctions.length > 0, 'une pastille marque chaque division du tronc')
  })
})

describe('accroche des liaisons sur une silhouette', () => {
  it('ne vaut que pour les symboles', () => {
    reglerApparence('cartes')
    assert.equal(demiAccroche('server', 'TB'), undefined)
    reglerApparence('symboles')
    assert.ok(demiAccroche('server', 'TB') > 0)
  })

  it('suit la largeur de la figure : un serveur est plus étroit qu’un commutateur', () => {
    reglerApparence('symboles')
    assert.ok(demiAccroche('server', 'TB') < demiAccroche('switch', 'TB'))
    // De gauche à droite, c'est la hauteur qui compte : la galette d'un commutateur est basse.
    assert.ok(demiAccroche('switch', 'LR') < demiAccroche('server', 'LR'))
  })

  it('garde chaque emprise dans le cadre de la silhouette', () => {
    for (const silhouette of ['nuage', 'routeur', 'commutateur', 'chassis', 'parefeu', 'bouclier', 'serveur', 'baie', 'stockage', 'borne', 'poste', 'imprimante', 'telephone', 'camera', 'boitier', 'service']) {
      assert.ok(demiEmprise(silhouette, true) > 4 && demiEmprise(silhouette, true) <= 32, silhouette)
      assert.ok(demiEmprise(silhouette, false) > 4 && demiEmprise(silhouette, false) <= 24, silhouette)
    }
  })

  it('fait arriver les liaisons d’un serveur sur sa silhouette, pas à côté', () => {
    reglerApparence('symboles')
    const modele = MODELES.find((item) => item.id === 'siege-redonde')
    const { nodes, fils, resultat } = tracer(modele, 'couloirs')
    const serveurs = nodes.filter((node) => node.kind === 'server')
    assert.ok(serveurs.length > 0)
    for (const serveur of serveurs) {
      for (const fil of fils.filter((item) => item.from === serveur.id || item.to === serveur.id)) {
        const points = resultat.geometries.get(fil.id).points
        const bout = fil.from === serveur.id ? points[0] : points[points.length - 1]
        // Une liaison entre voisins arrive par le flanc ; les autres, par le haut ou le bas.
        if (Math.abs(bout.y - serveur.y) < 1) continue
        assert.ok(Math.abs(bout.x - serveur.x) <= demiAccroche('server', 'TB') + 0.5, `${fil.id} arrive à ${bout.x - serveur.x} px de l'axe`)
      }
    }
  })
})

describe('étiquettes posées le long de leur trait', () => {
  const etiquette = (plus = {}) => ({
    id: 'l1:mid',
    anchor: { x: 100, y: 0 },
    dir: { dx: 1, dy: 0 },
    width: 60,
    height: 16,
    base: { dx: 0, dy: -11 },
    priority: 1,
    troncons: [{ de: { x: 0, y: 0 }, a: { x: 200, y: 0 } }],
    ...plus,
  })

  it('se pose contre un tronçon horizontal, sans fil de rappel', () => {
    const pose = placeLabels([etiquette()], []).get('l1:mid')
    assert.equal(pose.colle, true)
    assert.equal(pose.x, 100)
    // Au-dessus du trait, à quelques pixels : ni dessus, ni au loin.
    assert.ok(pose.y < -8 && pose.y > -20)
  })

  it('se pose à côté d’un tronçon vertical, jamais à cheval dessus', () => {
    const pose = placeLabels([etiquette({ anchor: { x: 0, y: 100 }, dir: { dx: 0, dy: 1 }, troncons: [{ de: { x: 0, y: 0 }, a: { x: 0, y: 200 } }] })], []).get('l1:mid')
    assert.equal(pose.colle, true)
    assert.ok(Math.abs(pose.x) - 30 >= 4, 'le bord de l’étiquette reste à l’écart du trait')
    assert.equal(pose.y, 100)
  })

  it('glisse le long de son trait pour éviter un texte, sans le quitter', () => {
    const obstacle = { x: 150, y: 0, width: 80, height: 80, poids: POIDS_TEXTE }
    const long = { anchor: { x: 150, y: 0 }, troncons: [{ de: { x: 0, y: 0 }, a: { x: 300, y: 0 } }] }
    const pose = placeLabels([etiquette(long)], [obstacle]).get('l1:mid')
    assert.equal(pose.colle, true)
    assert.ok(Math.abs(pose.x - 150) >= 70, 'elle a glissé hors de l’obstacle')
    assert.ok(Math.abs(pose.y) < 20, 'elle est restée contre son trait')
  })

  it('préfère recouvrir un trait qu’un texte quand rien n’est libre', () => {
    // À gauche un nom d'équipement, à droite un simple trait : faute de mieux, c'est le trait.
    const texte = { x: 40, y: 0, width: 100, height: 80, poids: POIDS_TEXTE }
    const trait = { x: 150, y: 0, width: 1, height: 80 }
    const mur = { x: 100, y: 0, width: 200, height: 1 }
    const pose = placeLabels([etiquette()], [texte, trait, mur]).get('l1:mid')
    assert.ok(pose.x > 100)
  })

  it('reste en face de son trait quand il est trop court pour la porter', () => {
    const pose = placeLabels([etiquette({ anchor: { x: 10, y: 0 }, troncons: [{ de: { x: 0, y: 0 }, a: { x: 20, y: 0 } }] })], []).get('l1:mid')
    assert.equal(pose.x, 10)
    assert.deepEqual(pose.ancre, { x: 10, y: 0 })
  })

  it('laisse les étiquettes déplacées à la main où on les a mises', () => {
    const pose = placeLabels([etiquette({ manual: { dx: 33, dy: 44 } })], []).get('l1:mid')
    assert.deepEqual({ x: pose.x, y: pose.y }, { x: 133, y: 44 })
  })

  it('le rangement par cases ne décide de rien : même placement, quelle que soit leur taille', () => {
    // Un plan serré, des deux côtés de l'origine : beaucoup d'étiquettes n'ont pas de place libre.
    let graine = 12345
    const alea = () => {
      graine = (Math.imul(graine, 1664525) + 1013904223) >>> 0
      return graine / 4294967296
    }
    const obstacles = []
    for (let i = 0; i < 120; i += 1) {
      const texte = alea() < 0.4
      obstacles.push({
        x: Math.round(alea() * 1600 - 800),
        y: Math.round(alea() * 1000 - 500),
        width: texte ? 60 + Math.round(alea() * 80) : alea() < 0.5 ? 2 : 40 + Math.round(alea() * 400),
        height: texte ? 16 + Math.round(alea() * 40) : alea() < 0.5 ? 40 + Math.round(alea() * 300) : 2,
        ...(texte ? { poids: POIDS_TEXTE } : {}),
      })
    }
    const candidats = []
    for (let i = 0; i < 160; i += 1) {
      const x = Math.round(alea() * 1600 - 800)
      const y = Math.round(alea() * 1000 - 500)
      const horizontal = alea() < 0.5
      const longueur = 20 + Math.round(alea() * 260)
      const sorte = alea()
      candidats.push({
        id: `l${i}:mid`,
        anchor: { x, y },
        dir: horizontal ? { dx: 1, dy: 0 } : { dx: 0, dy: 1 },
        width: 30 + Math.round(alea() * 120),
        height: alea() < 0.3 ? 28 : 16,
        base: { dx: 0, dy: -11 },
        priority: 1 + Math.floor(alea() * 3),
        ...(sorte < 0.1 ? { manual: { dx: Math.round(alea() * 40), dy: Math.round(alea() * 40) } } : {}),
        // Une étiquette sur cinq n'a pas de tronçon : elle cherche sa place par anneaux.
        ...(sorte > 0.3
          ? { troncons: [horizontal ? { de: { x: x - longueur / 2, y }, a: { x: x + longueur / 2, y } } : { de: { x, y: y - longueur / 2 }, a: { x, y: y + longueur / 2 } }] }
          : {}),
      })
    }
    for (const portee of [3, 8]) {
      // Une seule case, grande comme le monde : chaque essai est comparé à tout ce qui est posé.
      const reference = [...placeLabels(candidats, obstacles, 15, portee, 1e9)]
      assert.equal(reference.length, candidats.length)
      assert.ok(reference.some(([, pose]) => pose.moved), 'le plan est assez serré pour déplacer des étiquettes')
      for (const cote of [undefined, 17, 64, 400]) {
        assert.deepEqual([...placeLabels(candidats, obstacles, 15, portee, cote)], reference, `cases de ${cote ?? 'taille habituelle'}`)
      }
    }
  })

  it('coupe un texte en deux lignes à l’espace le plus proche du milieu', () => {
    assert.deepEqual(couperEnDeux('Synchro des contrôleurs'), ['Synchro des', 'contrôleurs'])
    assert.deepEqual(couperEnDeux('Sauvegarde nocturne'), ['Sauvegarde', 'nocturne'])
    assert.equal(couperEnDeux('Fibre'), null)
  })
})

describe('ce que les deux bouts d’une liaison ont en commun', () => {
  const trunk = { id: 'l', from: 'a', to: 'b', kind: 'ethernet', portA: 'Eth1/25', portB: 'Eth1/1', mode: 'trunk', vlans: '10,20,30', lag: 'Po21' }

  it('ne s’écrit qu’une fois quand les deux bouts disent la même chose', async () => {
    const { resumeCommunDesBouts, linkEndLabels } = await import('../../src/lib/osi.ts')
    const commun = resumeCommunDesBouts(trunk, 'all', true)
    assert.match(commun, /^T 10,20,30/)
    assert.match(commun, /Po21/)
    // C'est bien la ligne que chaque bout aurait écrite sous son port.
    const bouts = linkEndLabels(trunk, 'all', true)
    assert.deepEqual(bouts.a, ['Eth1/25', commun])
    assert.deepEqual(bouts.b, ['Eth1/1', commun])
    assert.equal(resumeCommunDesBouts(trunk, 'l2'), commun)
  })

  it('reste à chaque bout quand ils diffèrent, et hors des vues qui documentent les ports', async () => {
    const { resumeCommunDesBouts } = await import('../../src/lib/osi.ts')
    assert.equal(resumeCommunDesBouts({ ...trunk, stpA: 'root', stpB: 'blocking' }, 'all', true), '')
    assert.equal(resumeCommunDesBouts({ ...trunk, vlansB: '10,20' }, 'all', true), '')
    assert.equal(resumeCommunDesBouts(trunk, 'all', false), '')
    assert.equal(resumeCommunDesBouts(trunk, 'l3', true), '')
    assert.equal(resumeCommunDesBouts({ id: 'l', from: 'a', to: 'b', kind: 'ethernet', portA: 'Gi0/1' }, 'all', true), '')
  })
})
