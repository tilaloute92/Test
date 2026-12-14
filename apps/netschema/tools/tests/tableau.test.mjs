import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Le tableau de bord et la fiche d'un équipement.
 *
 * Tout ce qui s'y affiche vient de ce que l'application calculait déjà — relecture du
 * dossier, audit de haute disponibilité, simulation de panne. Ce qu'on vérifie ici, c'est
 * que le tableau de bord les rapporte sans les déformer, compte chaque équipement une fois,
 * et ne prétend jamais connaître l'état réel d'un équipement.
 */

const { tableauDeBord, ficheEquipement, echeancesDeGarantie, lireDate } = await import('../../src/lib/tableauDeBord.ts')
const { controlerDossier } = await import('../../src/lib/quality.ts')
const { auditDiagram } = await import('../../src/lib/ha.ts')
const { classementCriticite } = await import('../../src/lib/impact.ts')
const { sampleDiagram } = await import('../../src/lib/sample.ts')

const JOUR = new Date(2026, 11, 14) // 14 décembre 2026
let compteur = 0
const noeud = (name, kind, extra = {}) => ({ id: `n${(compteur += 1)}`, kind, name, x: 0, y: 0, ...extra })
const lien = (a, b, extra = {}) => ({ id: `l${(compteur += 1)}`, from: a.id, to: b.id, kind: 'ethernet', ...extra })
const page = (pageName, nodes, links = [], extra = {}) => ({ title: 'Parc', pageName, nodes, links, ...extra })
const tuile = (tableau, id) => tableau.tuiles.find((item) => item.id === id)

/** Un petit réseau en chaîne : le pare-feu et le cœur sont des points de passage obligés. */
function chaine() {
  const internet = noeud('Internet', 'internet')
  const parefeu = noeud('FW-01', 'firewall', { status: 'production', warrantyEnd: '2026-11-01', vendor: 'Fortinet', site: 'Siège' })
  const coeur = noeud('SW-CORE-01', 'core-switch', { status: 'production', warrantyEnd: '2027-02-01', vendor: 'Cisco', site: 'Siège', rack: 'r1', rackUnit: 40, heightU: 2 })
  const acces1 = noeud('SW-ACC-01', 'access-switch', { status: 'maintenance', warrantyEnd: '2029-01-01', vendor: 'Cisco', site: 'Siège', rack: 'r1' })
  const acces2 = noeud('SW-ACC-02', 'access-switch', { status: 'stock', vendor: 'Cisco', site: 'Lyon' })
  return page(
    'Siège',
    [internet, parefeu, coeur, acces1, acces2],
    [
      lien(internet, parefeu),
      lien(parefeu, coeur, { speed: '10 Gb/s', portA: 'port1', portB: 'Te1/0/1' }),
      lien(coeur, acces1, { mode: 'trunk', vlans: '10,20', lag: 'Po1', portA: 'Te1/0/47' }),
      lien(coeur, acces2, { redundant: true }),
    ],
    { racks: [{ id: 'r1', name: 'Baie A1', units: 42 }], vlans: [{ id: '10' }, { id: '20' }] },
  )
}

describe('compter', () => {
  it('chaque équipement une fois, même présent sur deux pages', () => {
    const siege = chaine()
    const detail = page('Détail', [noeud('sw-core-01', 'core-switch'), noeud('SRV-01', 'server')])
    const tableau = tableauDeBord([siege, detail], 'Parc', 0, JOUR)
    assert.equal(tuile(tableau, 'equipements').valeur, '6', 'cinq sur la première page, un de plus sur la seconde')
    assert.equal(tuile(tableau, 'liaisons').valeur, '4')
    assert.deepEqual(tableau.pages.map((p) => [p.nom, p.equipements, p.liaisons]), [['Siège', 5, 4], ['Détail', 2, 0]])
  })

  it('les statuts d’inventaire, sans en inventer', () => {
    const tableau = tableauDeBord([chaine()], 'Parc', 0, JOUR)
    assert.deepEqual(tableau.statuts, { production: 2, stock: 1, maintenance: 1, retire: 0, nonRenseigne: 1 })
    const total = Object.values(tableau.statuts).reduce((a, b) => a + b, 0)
    assert.equal(total, 5, 'tout équipement est dans une case, « non renseigné » compris')
  })

  it('répartit par type, par site et par constructeur', () => {
    const tableau = tableauDeBord([chaine()], 'Parc', 0, JOUR)
    assert.deepEqual(tableau.parSite, [{ libelle: 'Siège', nombre: 3 }, { libelle: 'Lyon', nombre: 1 }])
    assert.deepEqual(tableau.parConstructeur[0], { libelle: 'Cisco', nombre: 3 })
    assert.equal(tableau.parType.reduce((total, part) => total + part.nombre, 0), 5)
  })

  it('un document vide ne casse rien et ne s’alarme de rien', () => {
    const tableau = tableauDeBord([page('Schéma', [])], 'Parc', 0, JOUR)
    assert.equal(tuile(tableau, 'equipements').valeur, '0')
    assert.equal(tuile(tableau, 'robustesse').valeur, '—')
    assert.equal(tuile(tableau, 'qualite').valeur, '—')
    assert.ok(tableau.tuiles.every((item) => item.ton !== 'critique'), 'pas de rouge sur une page blanche')
    assert.deepEqual(tableau.criticite, [])
  })
})

describe('rapporter sans déformer', () => {
  it('la qualité est celle de la relecture du dossier', () => {
    const pages = [chaine()]
    const rapport = controlerDossier(pages, 'Parc')
    const tableau = tableauDeBord(pages, 'Parc', 0, JOUR)
    assert.equal(tableau.qualite.score, rapport.score)
    assert.deepEqual(tableau.qualite.compte, rapport.compte)
    assert.equal(tableau.attention.length, rapport.constats.length, 'aucun constat perdu ni ajouté')
    assert.equal(tuile(tableau, 'qualite').valeur, `${rapport.score} / 100`)
  })

  it('la robustesse est celle de l’audit de la page ouverte', () => {
    const pages = [chaine()]
    const audit = auditDiagram(pages[0])
    const tableau = tableauDeBord(pages, 'Parc', 0, JOUR)
    assert.equal(tuile(tableau, 'robustesse').valeur, `${audit.score} / 100`)
    assert.deepEqual(tableau.pointsUniques.map((p) => p.id).sort(), [...audit.spof].sort())
    assert.ok(tableau.pointsUniques.some((p) => p.nom === 'SW-CORE-01'), 'le cœur unique est un point de défaillance')
  })

  it('le classement de criticité est celui de la simulation de panne', () => {
    const pages = [chaine()]
    const tableau = tableauDeBord(pages, 'Parc', 0, JOUR)
    const attendu = classementCriticite(pages[0], 10).filter((item) => item.isoles + item.fragiles > 0)
    assert.deepEqual(tableau.criticite, attendu)
    assert.ok(tableau.criticite.length > 0 && tableau.criticite[0].isoles > 0)
  })

  it('les plus graves d’abord', () => {
    const ordre = { critique: 0, majeur: 1, mineur: 2, info: 3 }
    const rangs = tableauDeBord([sampleDiagram()], 'Parc', 0, JOUR).attention.map((item) => ordre[item.gravite])
    assert.deepEqual(rangs, [...rangs].sort((a, b) => a - b))
  })

  it('une page dupliquée ne fait pas citer deux fois le même équipement', () => {
    const origine = sampleDiagram()
    const copie = { ...structuredClone(origine), pageName: 'Copie' }
    const tableau = tableauDeBord([{ ...origine, pageName: 'Origine' }, copie], 'Parc', 0, JOUR)
    for (const constat of tableau.attention) {
      const noms = constat.equipements.map((e) => e.nom)
      assert.equal(new Set(noms).size, noms.length, constat.titre)
    }
  })

  it('un constat mène aux équipements qu’il cite', () => {
    const tableau = tableauDeBord([sampleDiagram()], 'Parc', 0, JOUR)
    const avecCibles = tableau.attention.filter((item) => item.cibles.length > 0)
    assert.ok(avecCibles.length > 0, 'l’exemple a des constats qui citent des équipements')
    const parId = new Map(sampleDiagram().nodes.map((n) => [n.id, n.name]))
    for (const constat of avecCibles) {
      assert.deepEqual(
        constat.equipements.map((e) => e.nom).sort(),
        [...new Set(constat.cibles.map((id) => parId.get(id)))].sort(),
        constat.titre,
      )
    }
  })

  it('le schéma d’exemple entier se résume sans erreur', () => {
    const tableau = tableauDeBord([sampleDiagram()], 'Architecture réseau', 0, JOUR)
    assert.equal(tuile(tableau, 'equipements').valeur, String(sampleDiagram().nodes.length))
    assert.equal(tableau.tuiles.length, 6)
    for (const item of tableau.tuiles) assert.ok(item.detail.length > 0, item.id)
  })
})

describe('garanties', () => {
  it('lit les deux écritures de date, et rien d’autre', () => {
    assert.equal(lireDate('2027-02-01')?.getFullYear(), 2027)
    assert.equal(lireDate('01/02/2027')?.getMonth(), 1)
    for (const faux of ['', undefined, 'bientôt', '2027-13-01', '31/02/2027', '2027']) assert.equal(lireDate(faux), null, String(faux))
  })

  it('les échues et celles des six mois, les plus urgentes d’abord', () => {
    const echeances = echeancesDeGarantie([chaine()], JOUR)
    assert.deepEqual(echeances.map((e) => e.nom), ['FW-01', 'SW-CORE-01'], '2029 est hors horizon')
    assert.ok(echeances[0].jours < 0, 'la garantie du pare-feu est échue')
    assert.equal(echeances[1].jours, 49, 'du 14 décembre au 1er février')
  })

  it('un équipement retiré du parc n’a plus de garantie à suivre', () => {
    const p = chaine()
    p.nodes[1].status = 'retire'
    assert.deepEqual(echeancesDeGarantie([p], JOUR).map((e) => e.nom), ['SW-CORE-01'])
  })

  it('la tuile passe au rouge quand une garantie est échue', () => {
    assert.equal(tuile(tableauDeBord([chaine()], 'Parc', 0, JOUR), 'garanties').ton, 'critique')
    const sain = chaine()
    sain.nodes[1].warrantyEnd = '2030-01-01'
    assert.equal(tuile(tableauDeBord([sain], 'Parc', 0, JOUR), 'garanties').ton, 'attention')
  })
})

describe('baies', () => {
  it('le remplissage est celui de la vue des baies', () => {
    const [baie] = tableauDeBord([chaine()], 'Parc', 0, JOUR).baies
    assert.deepEqual([baie.nom, baie.occupees, baie.total, baie.taux, baie.aPlacer], ['Baie A1', 2, 42, 5, 1])
  })
})

describe('la fiche d’un équipement', () => {
  const ouvrir = (nom) => {
    const pages = [chaine()]
    const node = pages[0].nodes.find((n) => n.name === nom)
    return ficheEquipement(pages, 'Parc', 0, node.id, JOUR)
  }

  it('ses liaisons, vues de son côté', () => {
    const fiche = ouvrir('SW-CORE-01')
    assert.deepEqual(fiche.liaisons.map((l) => l.voisin.nom), ['FW-01', 'SW-ACC-01', 'SW-ACC-02'])
    const versParefeu = fiche.liaisons[0]
    assert.deepEqual([versParefeu.port, versParefeu.portVoisin, versParefeu.debit], ['Te1/0/1', 'port1', '10 Gb/s'], 'son port à lui, puis celui d’en face')
    const versAcces = fiche.liaisons[1]
    assert.deepEqual([versAcces.port, versAcces.vlans, versAcces.agregat], ['Te1/0/47', '10,20', 'Po1'])
    assert.equal(fiche.liaisons[2].secours, true)
  })

  it('ce que son arrêt isolerait', () => {
    const fiche = ouvrir('SW-CORE-01')
    assert.deepEqual(fiche.impact.isoles.sort(), ['SW-ACC-01', 'SW-ACC-02'])
    assert.equal(fiche.impact.pointUnique, true)
    assert.ok(fiche.impact.disponibilite < 100)
  })

  it('un équipement en bout de chaîne n’isole personne', () => {
    const fiche = ouvrir('SW-ACC-01')
    assert.deepEqual(fiche.impact.isoles, [])
    assert.equal(fiche.impact.pointUnique, false)
  })

  it('sa baie, sa garantie, son type', () => {
    const fiche = ouvrir('SW-CORE-01')
    assert.deepEqual(fiche.baie, { nom: 'Baie A1', unite: 40 })
    assert.equal(fiche.garantie.jours, 49)
    assert.equal(fiche.type, 'Switch cœur')
    assert.equal(ouvrir('SW-ACC-02').baie, null)
    assert.equal(ouvrir('SW-ACC-02').garantie, null)
  })

  it('les constats qui le citent, et seulement eux', () => {
    const pages = [sampleDiagram()]
    const rapport = controlerDossier(pages, 'Architecture réseau')
    const cite = rapport.constats.find((c) => c.cibles.length > 0)
    const node = pages[0].nodes.find((n) => n.id === cite.cibles[0])
    const fiche = ficheEquipement(pages, 'Architecture réseau', 0, node.id, JOUR)
    assert.ok(fiche.attention.length > 0)
    for (const constat of fiche.attention) assert.ok(constat.cibles.includes(node.id))
    assert.equal(fiche.attention.length, rapport.constats.filter((c) => c.cibles.includes(node.id)).length)
  })

  it('dit sur quelles autres pages il figure', () => {
    const siege = chaine()
    const detail = page('Détail', [noeud('SW-CORE-01', 'core-switch')])
    const node = siege.nodes.find((n) => n.name === 'SW-CORE-01')
    assert.deepEqual(ficheEquipement([siege, detail], 'Parc', 0, node.id, JOUR).autresPages, ['Détail'])
  })

  it('un identifiant inconnu ne donne pas de fiche', () => {
    assert.equal(ficheEquipement([chaine()], 'Parc', 0, 'inconnu', JOUR), null)
    assert.equal(ficheEquipement([chaine()], 'Parc', 7, 'n1', JOUR), null)
  })
})
