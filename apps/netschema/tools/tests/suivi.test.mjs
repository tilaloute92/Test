import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Le plan suivi d'un changement à l'autre : ce qui se trace pareil n'est pas retracé, ce qui
 * change est repris seul, et le plan complet — refait à côté — est le même que si l'on avait
 * tout tracé d'un coup.
 *
 * Ces essais tournent sans navigateur : il n'y a pas d'ouvrier ici, et le suivi retombe sur
 * le calcul sur place. Le calcul de l'ouvrier lui-même (`traiterDemande`) est essayé à part,
 * après un aller-retour par `structuredClone` — le voyage que fait un message entre deux fils.
 */

const { tracerPlan } = await import('../../src/lib/plan.ts')
const { preparerDemande, traiterDemande } = await import('../../src/lib/planDemande.ts')
const { SuiviDuPlan } = await import('../../src/lib/planSuivi.ts')
const { regrouperBrins } = await import('../../src/lib/faisceaux.ts')
const { RECETTES } = await import('../../src/lib/rendu.ts')
const { demiAccroche } = await import('../../src/lib/accroches.ts')
const { apparenceCourante, reglerApparence } = await import('../../src/lib/empreinte.ts')
const { MODELES } = await import('../../src/lib/modeles.ts')

// L'apparence est un réglage de l'application : chaque essai la remet comme il l'a trouvée.
afterEach(() => reglerApparence('cartes'))

const RANGES = RECETTES.filter((recette) => recette.range).map((recette) => recette.id)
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

const modele = (id) => MODELES.find((item) => item.id === id).construire()

/** Les équipements posés au hasard sur la grille, sans se chevaucher : un plan fait à la main. */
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

/** Un plan posé à la main, et de quoi le tracer. */
function planEpars(id = 'pme-un-site', graine = 7) {
  const schema = modele(id)
  return { nodes: eparpiller(schema, hasard(graine)), links: schema.links }
}

/** Longueur sur laquelle deux segments parallèles courent l'un sur l'autre, à moins de 2,5 px. */
function confondus(a1, a2, b1, b2) {
  const ax = a2.x - a1.x
  const ay = a2.y - a1.y
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(b2.x - b1.x, b2.y - b1.y)
  if (la < 0.5 || lb < 0.5) return 0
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

/** Le dessin d'un plan, réduit à ce qui se compare : les points de chaque trait. */
const dessin = (plan) => [...plan.geometries].map(([id, geometry]) => [id, geometry.points]).sort(([a], [b]) => (a < b ? -1 : 1))

/** Deux équipements que rien ne relie encore. */
function coupleLibre(nodes, links) {
  const relies = new Set(links.flatMap((link) => [`${link.from}~${link.to}`, `${link.to}~${link.from}`]))
  for (const a of nodes) {
    for (const b of nodes) if (a !== b && !relies.has(`${a.id}~${b.id}`)) return [a, b]
  }
  throw new Error('plan complet : aucun couple libre')
}

describe('plan connu : ce qui se trace pareil n’est pas retracé', () => {
  it('reprend le plan quand seuls des noms, des adresses et des libellés changent', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const reglages = { style: 'couloirs', direction: 'TB' }
    const avant = tracerPlan(nodes, links, reglages)
    assert.equal(avant.deMemoire, false)

    const renommes = nodes.map((node) => ({ ...node, name: `${node.name} bis`, ip: '10.0.0.1' }))
    const annotes = links.map((link) => ({ ...link, label: 'vers le cœur', speed: '10G' }))
    const apres = tracerPlan(renommes, annotes, { ...reglages, connus: [avant] })
    assert.equal(apres.deMemoire, true)
    assert.equal(apres.provisoire, false)
    // Les tracés sont les mêmes objets : rien n'a été recalculé, rien ne sera redessiné.
    for (const fil of avant.fils) assert.equal(apres.geometries.get(fil.id), avant.geometries.get(fil.id))
    // Mais les liaisons rendues sont celles d'aujourd'hui, avec leur nouveau libellé.
    assert.ok(apres.fils.every((fil) => fil.label === 'vers le cœur'))
    assert.deepEqual(dessin(apres), dessin(tracerPlan(renommes, annotes, reglages)))
  })

  it('ne le reprend pas dès qu’un trait pourrait bouger', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const reglages = { style: 'couloirs', direction: 'TB' }
    const avant = tracerPlan(nodes, links, reglages)
    const connus = [avant]

    const glisse = nodes.map((node, i) => (i === 2 ? { ...node, x: node.x + 40 } : node))
    assert.equal(tracerPlan(glisse, links, { ...reglages, connus }).deMemoire, false)
    assert.equal(tracerPlan(nodes, links.slice(1), { ...reglages, connus }).deMemoire, false)
    const autreNature = links.map((link, i) => (i === 0 ? { ...link, kind: link.kind === 'fiber' ? 'ethernet' : 'fiber' } : link))
    assert.equal(tracerPlan(nodes, autreNature, { ...reglages, connus }).deMemoire, false)
    const passage = links.map((link, i) => (i === 0 ? { ...link, waypoints: [{ x: 400, y: 400 }] } : link))
    assert.equal(tracerPlan(nodes, passage, { ...reglages, connus }).deMemoire, false)
    assert.equal(tracerPlan(nodes, links, { ...reglages, style: 'metro', connus }).deMemoire, false)
    assert.equal(tracerPlan(nodes, links, { ...reglages, direction: 'LR', connus }).deMemoire, false)
    const cadres = [{ x: 0, y: 0, width: 300, height: 200, cle: 'site:a' }]
    assert.equal(tracerPlan(nodes, links, { ...reglages, cadres, connus }).deMemoire, false)
    // Une figure plus large : l'image posée sur un type, par exemple.
    const large = (type, direction) => (type === nodes[0].kind ? 60 : demiAccroche(type, direction))
    assert.equal(tracerPlan(nodes, links, { ...reglages, demi: large, connus }).deMemoire, false)
    reglerApparence('cartes')
    assert.equal(tracerPlan(nodes, links, { ...reglages, connus }).deMemoire, false)
  })

  it('retrouve, parmi plusieurs plans connus, celui qui convient', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const reglages = { style: 'peigne', direction: 'TB' }
    const glisse = nodes.map((node, i) => (i === 2 ? { ...node, x: node.x + 200, y: node.y + 60 } : node))
    const ici = tracerPlan(nodes, links, reglages)
    const la = tracerPlan(glisse, links, reglages)
    const retour = tracerPlan(nodes, links, { ...reglages, connus: [la, ici] })
    assert.equal(retour.deMemoire, true)
    assert.deepEqual(dessin(retour), dessin(ici))
    const aller = tracerPlan(glisse, links, { ...reglages, connus: [la, ici] })
    assert.equal(aller.deMemoire, true)
    assert.deepEqual(dessin(aller), dessin(la))
  })

  it('en faisceaux, un brin ajouté à un faisceau suit le trait de son porteur', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars('siege-redonde')
    const reglages = { style: 'couloirs', direction: 'TB' }
    const groupes = regrouperBrins(links)
    const [porteur, brins] = [...groupes.brins].find(([, liste]) => liste.length > 1)
    const avant = tracerPlan(nodes, links, { ...reglages, faisceaux: groupes })
    const troisieme = { ...brins[1], id: 'brin-de-plus' }
    const plus = [...links, troisieme]
    const apres = tracerPlan(nodes, plus, { ...reglages, faisceaux: regrouperBrins(plus), connus: [avant] })
    assert.equal(apres.deMemoire, true)
    assert.equal(apres.geometries.get('brin-de-plus'), avant.geometries.get(porteur))
  })
})

describe('retouche : seul ce qui change est retracé', () => {
  const reglages = { style: 'couloirs', direction: 'TB' }

  it('trace une liaison ajoutée autour des autres, qui ne bougent pas', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const avant = tracerPlan(nodes, links, reglages)
    const [a, b] = coupleLibre(nodes, links)
    const plus = [...links, { id: 'nouvelle', from: a.id, to: b.id, kind: 'ethernet' }]
    const retouche = tracerPlan(nodes, plus, { ...reglages, precedent: avant })
    assert.equal(retouche.provisoire, true)
    assert.ok(retouche.geometries.get('nouvelle'))
    assert.ok(retouche.reprises >= 1 && retouche.reprises < plus.length / 2, `${retouche.reprises} reprises`)
    const gardees = links.filter((link) => retouche.geometries.get(link.id) === avant.geometries.get(link.id))
    assert.ok(gardees.length >= links.length - retouche.reprises, 'les autres liaisons gardent leur tracé')
    assert.deepEqual(superpositions(retouche), [])
  })

  it('retire une liaison supprimée sans toucher aux autres', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const avant = tracerPlan(nodes, links, reglages)
    const moins = links.slice(0, -1)
    const retouche = tracerPlan(nodes, moins, { ...reglages, precedent: avant })
    assert.equal(retouche.provisoire, true)
    assert.equal(retouche.geometries.has(links.at(-1).id), false)
    assert.ok(retouche.jonctions.every((jonction) => jonction.fil !== links.at(-1).id))
    assert.deepEqual(superpositions(retouche), [])
  })

  it('pose un équipement de plus : rien à retracer s’il ne gêne personne', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const avant = tracerPlan(nodes, links, reglages)
    const plus = [...nodes, { id: 'nouveau', kind: 'server', name: 'NOUVEAU', x: 4000, y: 4000 }]
    const retouche = tracerPlan(plus, links, { ...reglages, precedent: avant })
    assert.equal(retouche.provisoire, true)
    assert.equal(retouche.reprises, 0)
    for (const link of links) assert.equal(retouche.geometries.get(link.id), avant.geometries.get(link.id))
  })

  it('pose un équipement sur un trait : la liaison le contourne', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const avant = tracerPlan(nodes, links, reglages)
    // Le milieu du plus long segment du plan : assez de place pour y poser un équipement.
    let lieu = null
    for (const link of avant.fils) {
      const points = avant.geometries.get(link.id).points
      for (let i = 0; i < points.length - 1; i += 1) {
        const longueur = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
        if (!lieu || longueur > lieu.longueur) {
          lieu = { longueur, id: link.id, x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 }
        }
      }
    }
    const plus = [...nodes, { id: 'nouveau', kind: 'server', name: 'NOUVEAU', x: surGrille(lieu.x), y: surGrille(lieu.y) }]
    const retouche = tracerPlan(plus, links, { ...reglages, precedent: avant })
    assert.equal(retouche.provisoire, true)
    assert.ok(retouche.reprises >= 1)
    assert.notEqual(retouche.geometries.get(lieu.id), avant.geometries.get(lieu.id))
    assert.deepEqual(superpositions(retouche), [])
  })

  it('retire un équipement : ses liaisons partent avec lui', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const avant = tracerPlan(nodes, links, reglages)
    // Le moins relié : le plan change peu.
    const degre = (node) => links.filter((link) => link.from === node.id || link.to === node.id).length
    const parti = [...nodes].sort((a, b) => degre(a) - degre(b))[0]
    const restent = nodes.filter((node) => node !== parti)
    const liens = links.filter((link) => link.from !== parti.id && link.to !== parti.id)
    const retouche = tracerPlan(restent, liens, { ...reglages, precedent: avant })
    assert.equal(retouche.provisoire, true)
    assert.equal(retouche.geometries.size, tracerPlan(restent, liens, reglages).geometries.size)
    assert.deepEqual(superpositions(retouche), [])
  })
})

describe('groupe glissé d’un bloc : ses liaisons le suivent telles quelles', () => {
  const reglages = { style: 'couloirs', direction: 'TB' }
  const decale = (points, dx, dy) => points.map((point) => ({ x: point.x + dx, y: point.y + dy }))

  it('tout le plan déplacé : rien n’est retracé, tout est décalé', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars('siege-redonde', 5)
    const avant = tracerPlan(nodes, links, reglages)
    const ailleurs = nodes.map((node) => ({ ...node, x: node.x + 260, y: node.y - 120 }))
    const geste = tracerPlan(ailleurs, links, { ...reglages, precedent: avant })
    assert.equal(geste.provisoire, true)
    assert.equal(geste.reprises, 0)
    for (const fil of avant.fils) {
      const hier = avant.geometries.get(fil.id)
      const ici = geste.geometries.get(fil.id)
      assert.deepEqual(ici.points, decale(hier.points, 260, -120), fil.id)
      assert.deepEqual(ici.mid, { x: hier.mid.x + 260, y: hier.mid.y - 120 }, fil.id)
    }
    assert.deepEqual(geste.jonctions, avant.jonctions.map((jonction) => ({ ...jonction, x: jonction.x + 260, y: jonction.y - 120 })))
    // Le chemin dessiné est celui qu'on aurait écrit à partir des points décalés.
    const refait = tracerPlan(ailleurs, links, reglages)
    assert.deepEqual(dessin(geste), dessin(refait))
    for (const fil of refait.fils) assert.equal(geste.geometries.get(fil.id).d, refait.geometries.get(fil.id).d, fil.id)
    assert.deepEqual(superpositions(geste), [])
  })

  it('une partie du plan déplacée : ses liaisons internes suivent, les autres sont reprises', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars('centre-de-donnees', 3)
    const avant = tracerPlan(nodes, links, reglages)
    // Un groupe comme on en sélectionne : un équipement, et ses voisins de proche en proche.
    const voisins = (id) => links.flatMap((link) => (link.from === id ? [link.to] : link.to === id ? [link.from] : []))
    const degre = (node) => voisins(node.id).length
    const groupe = new Set([[...nodes].sort((a, b) => degre(a) - degre(b) || (a.id < b.id ? -1 : 1))[0].id])
    for (const id of groupe) {
      for (const voisin of voisins(id)) if (groupe.size < nodes.length / 6) groupe.add(voisin)
    }
    const bas = Math.max(...nodes.map((node) => node.y)) - Math.min(...nodes.map((node) => node.y)) + 200
    const ailleurs = nodes.map((node) => (groupe.has(node.id) ? { ...node, y: node.y + bas } : node))
    const geste = tracerPlan(ailleurs, links, { ...reglages, precedent: avant })
    assert.equal(geste.provisoire, true)
    const internes = avant.fils.filter((fil) => groupe.has(fil.from) && groupe.has(fil.to))
    const suivies = internes.filter((fil) => {
      const ici = geste.geometries.get(fil.id).points
      const hier = avant.geometries.get(fil.id).points
      return ici.length === hier.length && ici.every((point, i) => point.x === hier[i].x && point.y === hier[i].y + bas)
    })
    assert.ok(internes.length >= 3, `${internes.length} liaisons internes au groupe`)
    assert.ok(suivies.length >= internes.length / 2, `${suivies.length} liaisons sur ${internes.length} ont suivi le groupe`)
    const dehors = avant.fils.filter((fil) => !groupe.has(fil.from) && !groupe.has(fil.to))
    const gardees = dehors.filter((fil) => geste.geometries.get(fil.id) === avant.geometries.get(fil.id))
    assert.ok(gardees.length >= dehors.length / 2, `${gardees.length} liaisons sur ${dehors.length} n'ont pas bougé`)
    assert.ok(geste.reprises < avant.fils.length / 2, `${geste.reprises} reprises`)
    assert.deepEqual(superpositions(geste), [])
    assert.equal(geste.traversees, 0)
  })

  it('un groupe posé sur le reste du plan : ce qui se recouvrirait est retracé', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars('pme-un-site', 9)
    const avant = tracerPlan(nodes, links, reglages)
    // La moitié des équipements glissée d'un cran, au milieu des autres.
    const groupe = new Set(nodes.filter((_, i) => i % 2 === 0).map((node) => node.id))
    for (const [dx, dy] of [[20, 0], [0, 20], [60, 40], [-40, 100]]) {
      const ailleurs = nodes.map((node) => (groupe.has(node.id) ? { ...node, x: node.x + dx, y: node.y + dy } : node))
      const geste = tracerPlan(ailleurs, links, { ...reglages, precedent: avant })
      assert.deepEqual(superpositions(geste), [], `glissé de ${dx}, ${dy}`)
    }
  })

  it('une liaison tenue par un point de passage n’est pas emportée : elle y repasse', () => {
    reglerApparence('symboles')
    const { nodes, links: nus } = planEpars('pme-un-site', 9)
    const a = nodes.find((node) => node.id === nus[2].from)
    const b = nodes.find((node) => node.id === nus[2].to)
    const passage = { x: surGrille((a.x + b.x) / 2 + 100), y: surGrille((a.y + b.y) / 2 + 60) }
    const links = nus.map((link, i) => (i === 2 ? { ...link, waypoints: [passage] } : link))
    const avant = tracerPlan(nodes, links, reglages)
    const ailleurs = nodes.map((node) => ({ ...node, x: node.x + 200, y: node.y + 100 }))
    const geste = tracerPlan(ailleurs, links, { ...reglages, precedent: avant })
    assert.equal(geste.provisoire, true)
    assert.ok(geste.reprises >= 1)
    const points = geste.geometries.get(links[2].id).points
    /** Distance d'un point à un segment. */
    const ecart = (p, a, b) => {
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2))
      return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)))
    }
    const auPlusPres = Math.min(...points.slice(1).map((point, i) => ecart(passage, points[i], point)))
    assert.ok(auPlusPres <= 15, `le trait passe à ${auPlusPres.toFixed(1)} px de son point`)
    // Et il a été refait : ses deux bouts ont suivi les équipements, pas le point.
    assert.notDeepEqual(points, decale(avant.geometries.get(links[2].id).points, 200, 100))
    assert.deepEqual(superpositions(geste), [])
  })
})

describe('demande à l’ouvrier : le même plan, calculé ailleurs', () => {
  const aspect = (link, double) => `${link.kind}|${link.redundant ? 'p' : ''}|${double ? 2 : 1}`

  for (const apparence of ['symboles', 'cartes']) {
    it(`rend le plan que le fil principal aurait tracé, dans chaque style (${apparence})`, () => {
      for (const style of RANGES) {
        reglerApparence(apparence)
        const { nodes, links } = planEpars('siege-redonde', 11)
        const cadres = [{ x: -40, y: -40, width: 520, height: 380, cle: 'site:a', titre: { x: -40, y: -40, width: 120, height: 22 } }]
        const faisceaux = style === 'metro' ? null : regrouperBrins(links)
        const entrees = { nodes, links, style, direction: 'TB', cadres, faisceaux, aspect }
        const direct = tracerPlan(nodes, links, { style, direction: 'TB', cadres, faisceaux, aspect })

        const demande = structuredClone(preparerDemande(4, entrees, demiAccroche))
        // L'ouvrier ne partage rien avec le fil principal : il règle l'apparence d'après la demande.
        reglerApparence(apparence === 'symboles' ? 'cartes' : 'symboles')
        const reponse = structuredClone(traiterDemande(demande))
        assert.equal(reponse.erreur, undefined)
        assert.equal(reponse.numero, 4)
        assert.equal(apparenceCourante(), apparence)

        const recu = reponse.plan
        assert.deepEqual(dessin(recu), dessin(direct), style)
        assert.deepEqual([...recu.troncs], [...direct.troncs], style)
        assert.deepEqual(recu.jonctions, direct.jonctions, style)
        assert.deepEqual([...recu.titres], [...direct.titres], style)
        assert.deepEqual(recu.restantes, direct.restantes, style)
        assert.equal(recu.routeur, direct.routeur, style)

        // Et le fil principal le reconnaît pour le plan qu'il attendait.
        const repris = tracerPlan(nodes, links, { style, direction: 'TB', cadres, faisceaux, aspect, connus: [recu] })
        assert.equal(repris.deMemoire, true, style)
        assert.equal(repris.fils.length, direct.fils.length, style)
        assert.deepEqual(dessin(repris), dessin(direct), style)
      }
    })
  }

  it('n’envoie que ce que le tracé lit : places, liaisons, tables d’aspects et de tailles', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const entrees = { nodes, links, style: 'couloirs', direction: 'TB', faisceaux: null, aspect }
    const demande = preparerDemande(1, entrees, (type, direction) => (direction === 'LR' ? 31 : type === 'server' ? 44 : undefined))
    assert.deepEqual(Object.keys(demande.noeuds[0]).sort(), ['id', 'kind', 'x', 'y'])
    assert.equal(demande.apparence, 'symboles')
    assert.equal(demande.enFaisceaux, false)
    assert.deepEqual(demande.aspects[links[0].id], [aspect(links[0], false), aspect(links[0], true)])
    const types = [...new Set(nodes.map((node) => node.kind))]
    assert.deepEqual(Object.keys(demande.demis).sort(), [...types].sort())
    for (const type of types) assert.deepEqual(demande.demis[type], [type === 'server' ? 44 : null, 31])
  })

  it('rend l’erreur au lieu de la lever', () => {
    const { nodes, links } = planEpars()
    const entrees = { nodes, links, style: 'couloirs', direction: 'TB', faisceaux: null, aspect }
    const reponse = traiterDemande({ ...preparerDemande(9, entrees, demiAccroche), noeuds: null })
    assert.equal(reponse.plan, undefined)
    assert.equal(reponse.numero, 9)
    assert.match(reponse.erreur, /\S/)
  })
})

describe('suivi du plan, d’un changement à l’autre', () => {
  const aspect = (link, double) => `${link.kind}|${double ? 2 : 1}`
  const entreesDe = (nodes, links, style = 'couloirs') => ({ nodes, links, style, direction: 'TB', faisceaux: null, aspect })
  /** Le plan complet, quand le suivi l'aura refait. */
  const complet = (suivi, entrees) => new Promise((pret) => suivi.completer(entrees, pret))

  it('ne retrace rien quand on renomme, ni quand on annule', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: Infinity })
    const premier = suivi.tracer(entreesDe(nodes, links), false)
    assert.equal(premier.deMemoire, false)
    const renommes = nodes.map((node) => ({ ...node, name: 'X' }))
    assert.equal(suivi.tracer(entreesDe(renommes, links), false).deMemoire, true)
    // Un équipement glissé, puis « Annuler » : le plan d'avant est encore là.
    const glisse = nodes.map((node, i) => (i === 1 ? { ...node, x: node.x + 300 } : node))
    assert.equal(suivi.tracer(entreesDe(glisse, links), false).deMemoire, false)
    const retour = suivi.tracer(entreesDe(nodes, links), false)
    assert.equal(retour.deMemoire, true)
    assert.deepEqual(dessin(retour), dessin(premier))
    assert.equal(suivi.tracer(entreesDe(glisse, links), false).deMemoire, true)
  })

  it('sur un plan rapide, trace tout, tout de suite : le plan affiché est exact', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: Infinity })
    suivi.tracer(entreesDe(nodes, links), false)
    assert.equal(suivi.estLent, false)
    const [a, b] = coupleLibre(nodes, links)
    const plus = [...links, { id: 'nouvelle', from: a.id, to: b.id, kind: 'ethernet' }]
    const plan = suivi.tracer(entreesDe(nodes, plus), false)
    assert.equal(plan.provisoire, false)
    assert.deepEqual(dessin(plan), dessin(tracerPlan(nodes, plus, { style: 'couloirs', direction: 'TB', faisceaux: null, aspect })))
  })

  it('pendant un geste, ne reprend que les liaisons touchées, même sur un plan rapide', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: Infinity })
    suivi.tracer(entreesDe(nodes, links), false)
    const glisse = nodes.map((node, i) => (i === 1 ? { ...node, x: node.x + 40 } : node))
    assert.equal(suivi.tracer(entreesDe(glisse, links), true).provisoire, true)
    // Au relâcher : le plan entier.
    assert.equal(suivi.tracer(entreesDe(glisse, links), false).provisoire, false)
  })

  it('sur un plan long à tracer, retouche d’abord, puis rend le plan complet', async () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: -1, repos: 5 })
    suivi.tracer(entreesDe(nodes, links), false)
    assert.equal(suivi.estLent, true)

    const [a, b] = coupleLibre(nodes, links)
    const plus = [...links, { id: 'nouvelle', from: a.id, to: b.id, kind: 'ethernet' }]
    const entrees = entreesDe(nodes, plus)
    const retouche = suivi.tracer(entrees, false)
    assert.equal(retouche.provisoire, true)
    assert.ok(retouche.geometries.get('nouvelle'))

    await complet(suivi, entrees)
    const plan = suivi.tracer(entrees, false)
    assert.equal(plan.provisoire, false)
    assert.equal(plan.deMemoire, true)
    // Le plan au repos ne dépend que de ce que le schéma contient, pas du chemin pris.
    assert.deepEqual(dessin(plan), dessin(tracerPlan(nodes, plus, { style: 'couloirs', direction: 'TB', faisceaux: null, aspect })))
    suivi.arreter()
  })

  it('plusieurs changements de suite : chacun part du dernier plan complet', async () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: -1, repos: 5 })
    suivi.tracer(entreesDe(nodes, links), false)
    let courants = links
    let entrees = null
    for (let i = 0; i < 3; i += 1) {
      const [a, b] = coupleLibre(nodes, courants)
      courants = [...courants, { id: `ajout-${i}`, from: a.id, to: b.id, kind: 'ethernet' }]
      entrees = entreesDe(nodes, courants)
      const retouche = suivi.tracer(entrees, false)
      assert.equal(retouche.provisoire, true)
      for (let j = 0; j <= i; j += 1) assert.ok(retouche.geometries.get(`ajout-${j}`), `ajout-${j} au pas ${i}`)
      assert.deepEqual(superpositions(retouche), [])
    }
    await complet(suivi, entrees)
    const plan = suivi.tracer(entrees, false)
    assert.equal(plan.provisoire, false)
    assert.deepEqual(dessin(plan), dessin(tracerPlan(nodes, courants, { style: 'couloirs', direction: 'TB', faisceaux: null, aspect })))
    suivi.arreter()
  })

  it('une demande dépassée n’aboutit pas', async () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: -1, repos: 5 })
    suivi.tracer(entreesDe(nodes, links), false)
    const plus = [...links, { id: 'nouvelle', from: nodes[0].id, to: nodes.at(-1).id, kind: 'ethernet' }]
    let abouties = 0
    const annuler = suivi.completer(entreesDe(nodes, plus), () => (abouties += 1))
    annuler()
    // Une demande que la suivante remplace ne doit pas aboutir non plus.
    suivi.completer(entreesDe(nodes, plus), () => (abouties += 10))
    const derniere = entreesDe(nodes, links.slice(1))
    await complet(suivi, derniere)
    await new Promise((suite) => setTimeout(suite, 30))
    assert.equal(abouties, 0)
    assert.equal(suivi.tracer(derniere, false).deMemoire, true)
    suivi.arreter()
  })

  it('un changement de style retrace tout de suite, même sur un plan long', () => {
    reglerApparence('symboles')
    const { nodes, links } = planEpars()
    const suivi = new SuiviDuPlan({ seuil: -1 })
    suivi.tracer(entreesDe(nodes, links), false)
    const plan = suivi.tracer(entreesDe(nodes, links, 'rameaux'), false)
    assert.equal(plan.provisoire, false)
    assert.equal(plan.deMemoire, false)
  })
})
