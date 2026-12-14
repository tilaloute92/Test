import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Éditeur de la nouvelle interface : ce qui se décide sans écran — la bibliothèque, le menu
 * « Affichage », la barre d'actions de la sélection.
 */

const { ajouterRecent, lireRecents, recentsConnus, familleOuverte, basculerFamille, RECENTS_MAX } = await import('../../src/lib/bibliotheque.ts')
const { filtresActifs, GROUPES_AFFICHAGE, SANS_FILTRE } = await import('../../src/lib/affichage.ts')
const { actionsSelection } = await import('../../src/lib/actionsSelection.ts')

describe('bibliothèque : types récents', () => {
  it('met le dernier type posé en tête, sans doublon', () => {
    assert.deepEqual(ajouterRecent(['switch', 'router'], 'firewall'), ['firewall', 'switch', 'router'])
    assert.deepEqual(ajouterRecent(['switch', 'router'], 'router'), ['router', 'switch'])
  })

  it('borne la liste et ignore un type vide', () => {
    const plein = Array.from({ length: RECENTS_MAX }, (_, i) => `t${i}`)
    const suite = ajouterRecent(plein, 'nouveau')
    assert.equal(suite.length, RECENTS_MAX)
    assert.equal(suite[0], 'nouveau')
    assert.ok(!suite.includes(`t${RECENTS_MAX - 1}`), 'le plus ancien sort')
    assert.deepEqual(ajouterRecent(['switch'], '   '), ['switch'])
  })

  it('ne modifie pas la liste reçue', () => {
    const recents = Object.freeze(['switch'])
    assert.deepEqual(ajouterRecent(recents, 'router'), ['router', 'switch'])
  })

  it('relit ce que le navigateur a gardé, et rien d’autre', () => {
    assert.deepEqual(lireRecents('["switch","router"]'), ['switch', 'router'])
    assert.deepEqual(lireRecents(null), [])
    assert.deepEqual(lireRecents(''), [])
    assert.deepEqual(lireRecents('pas du json'), [])
    assert.deepEqual(lireRecents('{"0":"switch"}'), [], 'un objet n’est pas une liste')
    assert.deepEqual(lireRecents('["switch", 3, null, {"a":1}, "switch", "  ", "router"]'), ['switch', 'router'])
    assert.deepEqual(lireRecents(JSON.stringify(['x'.repeat(65), 'ok'])), ['ok'], 'un nom démesuré est écarté')
    const trop = JSON.stringify(Array.from({ length: 50 }, (_, i) => `t${i}`))
    assert.equal(lireRecents(trop).length, RECENTS_MAX)
  })

  it('écarte les types qui ne sont plus au catalogue', () => {
    assert.deepEqual(recentsConnus(['switch', 'retire', 'router'], (kind) => kind !== 'retire'), ['switch', 'router'])
  })

  it('ouvre les premières familles, et retient ce qu’on bascule', () => {
    const aucune = new Set()
    assert.equal(familleOuverte('A', 0, aucune), true)
    assert.equal(familleOuverte('C', 2, aucune), true)
    assert.equal(familleOuverte('D', 3, aucune), false)
    const fermee = basculerFamille(aucune, 'A')
    assert.equal(familleOuverte('A', 0, fermee), false, 'une famille ouverte d’office se referme')
    const ouverte = basculerFamille(fermee, 'D')
    assert.equal(familleOuverte('D', 3, ouverte), true, 'une famille fermée d’office s’ouvre')
    assert.equal(familleOuverte('A', 0, basculerFamille(ouverte, 'A')), true, 'basculer deux fois revient à l’état d’arrivée')
    assert.equal(aucune.size, 0, 'l’ensemble reçu n’est pas modifié')
  })
})

describe('menu Affichage', () => {
  it('ne compte aucun filtre quand tout est affiché', () => {
    assert.deepEqual(filtresActifs(SANS_FILTRE), [])
    assert.deepEqual(filtresActifs({ vlanFocus: '  ', osi: 'all', detail: 'full' }), [])
  })

  it('nomme chaque filtre qui masque ou estompe', () => {
    assert.deepEqual(filtresActifs({ vlanFocus: '10', osi: 'all', detail: 'full' }), ['VLAN 10'])
    assert.deepEqual(filtresActifs({ vlanFocus: null, osi: 'l2', detail: 'full' }), ['L2 — liaison'])
    assert.deepEqual(filtresActifs({ vlanFocus: '20', osi: 'l3', detail: 'summary' }), ['VLAN 20', 'L3 — réseau', 'Synthèse'])
  })

  it('propose chaque case une seule fois', () => {
    const cles = GROUPES_AFFICHAGE.flatMap((groupe) => groupe.cases.map((item) => item.cle))
    assert.equal(new Set(cles).size, cles.length)
    assert.ok(cles.includes('showIp') && cles.includes('showGrid') && cles.includes('showLegend'))
    for (const groupe of GROUPES_AFFICHAGE) for (const item of groupe.cases) assert.ok(item.label && item.aide)
  })
})

describe('barre d’actions de la sélection', () => {
  const noeud = (id, plus = {}) => ({ id, name: id.toUpperCase(), ...plus })
  const ids = (resultat) => resultat.actions.map((action) => action.id)
  const base = { noeuds: [], liaisons: [], annotations: 0, lectureSeule: false }

  it('ne propose rien sans sélection', () => {
    assert.deepEqual(actionsSelection(base), { titre: '', actions: [] })
  })

  it('un équipement : relier, dupliquer, série, figer, fiche, supprimer', () => {
    const resultat = actionsSelection({ ...base, noeuds: [noeud('fw-01')] })
    assert.equal(resultat.titre, 'FW-01')
    assert.deepEqual(ids(resultat), ['relier', 'dupliquer', 'serie', 'figer', 'fiche', 'supprimer'])
    assert.ok(resultat.actions.every((action) => !action.inactif))
  })

  it('plusieurs équipements : ni liaison à tirer, ni fiche', () => {
    const resultat = actionsSelection({ ...base, noeuds: [noeud('a'), noeud('b'), noeud('c')] })
    assert.equal(resultat.titre, '3 équipements')
    assert.deepEqual(ids(resultat), ['dupliquer', 'serie', 'figer', 'supprimer'])
  })

  it('dit « Libérer » quand toute la sélection est figée', () => {
    const figer = (noeuds) => actionsSelection({ ...base, noeuds }).actions.find((action) => action.id === 'figer')
    assert.equal(figer([noeud('a', { pinned: true }), noeud('b', { pinned: true })]).label, 'Libérer')
    assert.equal(figer([noeud('a', { pinned: true }), noeud('b', { pinned: true })]).actif, true)
    assert.equal(figer([noeud('a', { pinned: true }), noeud('b')]).label, 'Figer')
  })

  it('une liaison : secours et supprimer', () => {
    const resultat = actionsSelection({ ...base, liaisons: [{ id: 'l1' }] })
    assert.equal(resultat.titre, 'Liaison')
    assert.deepEqual(ids(resultat), ['secours', 'supprimer'])
    const secours = actionsSelection({ ...base, liaisons: [{ id: 'l1', redundant: true }] }).actions[0]
    assert.equal(secours.actif, true)
  })

  it('une annotation ne se supprime que', () => {
    const resultat = actionsSelection({ ...base, annotations: 2 })
    assert.equal(resultat.titre, '2 annotations')
    assert.deepEqual(ids(resultat), ['supprimer'])
  })

  it('une sélection mêlée se compte en éléments', () => {
    const resultat = actionsSelection({ ...base, noeuds: [noeud('a')], liaisons: [{ id: 'l1' }], annotations: 1 })
    assert.equal(resultat.titre, '3 éléments')
    assert.ok(!ids(resultat).includes('relier'), 'on ne tire pas une liaison depuis une sélection mêlée')
    assert.ok(!ids(resultat).includes('secours'))
  })

  it('en lecture seule, grise tout ce qui modifie et laisse la fiche', () => {
    const resultat = actionsSelection({ ...base, noeuds: [noeud('a')], lectureSeule: true })
    for (const action of resultat.actions) {
      assert.equal(Boolean(action.inactif), action.id !== 'fiche', action.id)
    }
  })

  it('signale la liaison en cours', () => {
    const relier = actionsSelection({ ...base, noeuds: [noeud('a')], enLiaison: true }).actions[0]
    assert.equal(relier.actif, true)
    assert.match(relier.aide, /renoncer/)
  })
})
