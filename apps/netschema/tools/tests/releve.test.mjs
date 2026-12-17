import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

/**
 * Relevé par le serveur, côté application : ce qui changerait, puis ce qui change.
 *
 * Le relevé fait foi pour ce qu'il a lu, ne touche à rien de ce qu'il n'a pas lu, et ne
 * supprime jamais rien.
 */

const { planifier, appliquer, resumer, portCourt, debitLisible, reseauDe } = await import('../../src/lib/releve.ts')

const iface = (index, nom, plus = {}) => ({ index, nom, active: true, ouverte: true, adresses: [], ...plus })
const equipement = (nom, adresse, interfaces, plus = {}) => ({ adresse, nom, description: '', objet: '', interfaces, voisins: [], adressesVirtuelles: [], pairsBgp: [], lacunes: [], ...plus })
const lu = (e, trouvePar = 'Coeur-SG') => ({ cle: e.nom.toLowerCase(), nom: e.nom, adresse: e.adresse, trouvePar, liaisons: 1, etat: 'lu', equipement: e })

const COEUR = equipement('Coeur-SG', '10.20.0.2', [
  iface(1, 'HundredGigE1/0/49', { debitMbps: 100000, mtu: 9216, mode: 'trunk', vlans: '110-140', vlanNatif: '1' }),
  iface(2, 'TenGigabitEthernet1/0/1', { debitMbps: 10000, mtu: 1500, adresses: ['10.20.255.1/30'], routage: 'ospf', vrf: 'PROD' }),
], { description: 'Cisco IOS-XE Catalyst 9500', objet: '1.3.6.1.4.1.9.1.2593', modele: 'C9500-48Y4C', serie: 'FDO2345A1BC', adressesVirtuelles: ['10.20.0.254'] })
const NX1 = equipement('SG-NX-1', '10.20.0.11', [
  iface(1, 'Ethernet1/49', { debitMbps: 100000, mtu: 9216, mode: 'trunk', vlans: '110-140', vlanNatif: '1', agregat: 'port-channel1' }),
], { description: 'Cisco NX-OS n9000', objet: '1.3.6.1.4.1.9.12.3.1.3.1954', vpc: { domaine: 10 } })
const FW = equipement('FW-SG', '10.20.0.1', [iface(1, 'port1', { debitMbps: 10000, adresses: ['10.20.255.2/30'] })], { description: 'FortiGate-200F', objet: '1.3.6.1.4.1.12356.101.1.2005' })

const RELEVE = {
  lignes: [
    { ...lu(COEUR, 'départ') }, lu(NX1), lu(FW),
    { cle: 'wlc', nom: 'WLC', adresse: '10.20.0.40', trouvePar: 'Coeur-SG', liaisons: 1, etat: 'non-interroge', motif: 'seuil', annonce: { description: 'Cisco C9800-L Wireless Controller', capacites: 'bridge' } },
    { cle: 'ip:10.20.9.9', nom: '10.20.9.9', adresse: '10.20.9.9', trouvePar: 'départ', liaisons: 0, etat: 'muet' },
  ],
  liaisons: [
    { de: 'Coeur-SG', portDe: 'HundredGigE1/0/49', vers: 'SG-NX-1', portVers: 'Ethernet1/49' },
    { de: 'Coeur-SG', portDe: 'TenGigabitEthernet1/0/1', vers: 'FW-SG', portVers: 'port1' },
    { de: 'Coeur-SG', portDe: 'Te1/0/40', vers: 'WLC', portVers: 'Te0/0/0' },
  ],
}

const vide = { title: 'Essai', nodes: [], links: [] }

describe('relevé : ce qui changerait', () => {
  it('sur un schéma vide, tout est à créer, avec tous les champs lus', () => {
    const plan = planifier(vide, RELEVE)
    assert.deepEqual(resumer(plan), { crees: 4, modifies: 0, liensCrees: 3, liensModifies: 0 })
    const coeur = plan.noeuds.find((n) => n.nom === 'Coeur-SG').apres
    assert.deepEqual([coeur.kind, coeur.model, coeur.vendor, coeur.serial, coeur.ip, coeur.vip], ['core-switch', 'C9500-48Y4C', 'Cisco', 'FDO2345A1BC', '10.20.0.2', '10.20.0.254'])
    const nx = plan.noeuds.find((n) => n.nom === 'SG-NX-1').apres
    assert.deepEqual([nx.cluster, nx.haTech, nx.role], ['vPC-10', 'vpc', 'active-active'])
    assert.deepEqual([plan.noeuds.find((n) => n.nom === 'FW-SG').apres.kind, plan.noeuds.find((n) => n.nom === 'FW-SG').apres.vendor], ['ngfw', 'Fortinet'])
    assert.ok(!plan.noeuds.some((n) => n.nom === '10.20.9.9'), 'un départ resté muet ne crée rien')
  })

  it('remplit la liaison de niveau 2 : ports, débit, mode, VLAN, agrégat, MTU', () => {
    const lien = planifier(vide, RELEVE).liens.find((l) => l.vers === 'SG-NX-1').apres
    assert.deepEqual(
      [lien.kind, lien.portA, lien.portB, lien.speed, lien.modeA, lien.modeB, lien.vlansA, lien.vlansB, lien.nativeVlanA, lien.lagB, lien.mtu],
      ['trunk', 'HundredGigE1/0/49', 'Ethernet1/49', '100 Gb/s', 'trunk', 'trunk', '110-140', '110-140', '1', 'port-channel1', 9216],
    )
    assert.equal(lien.subnet, undefined, 'pas d\'adresse sur ces ports : rien au niveau 3')
  })

  it('remplit la liaison routée : sous-réseau, adresses, VRF, routage', () => {
    const lien = planifier(vide, RELEVE).liens.find((l) => l.vers === 'FW-SG').apres
    assert.deepEqual([lien.subnet, lien.ipA, lien.ipB, lien.vrf, lien.routing, lien.speed, lien.mtu], ['10.20.255.0/30', '10.20.255.1', '10.20.255.2', 'PROD', 'ospf', '10 Gb/s', 1500])
  })

  it('pose un voisin non interrogé d\'après ce que son voisin annonce', () => {
    const plan = planifier(vide, RELEVE)
    const wlc = plan.noeuds.find((n) => n.nom === 'WLC')
    assert.deepEqual([wlc.interroge, wlc.apres.kind, wlc.apres.ip], [false, 'wlan-controller', '10.20.0.40'])
    const lien = plan.liens.find((l) => l.vers === 'WLC').apres
    assert.deepEqual([lien.portA, lien.portB, lien.speed], ['Te1/0/40', 'Te0/0/0', undefined])
  })
})

describe('relevé : mise à jour d\'un schéma existant', () => {
  const existant = {
    title: 'Parc',
    nodes: [
      { id: 'a', kind: 'core-switch', name: 'COEUR-SG', x: 400, y: 100, site: 'SG', rack: 'B1', notes: 'à la main', model: 'ancien modèle', warrantyEnd: '2028-01-01' },
      { id: 'b', kind: 'switch', name: 'sg-nx-1', ip: '10.20.0.11', x: 300, y: 300 },
      { id: 'z', kind: 'server', name: 'Hors relevé', x: 900, y: 900 },
    ],
    links: [
      // tracée à la main, sens inverse du relevé, sans ports
      { id: 'l1', from: 'b', to: 'a', kind: 'fiber', label: 'montée', waypoints: [{ x: 1, y: 2 }], speed: '40 Gb/s' },
      { id: 'l9', from: 'a', to: 'z', kind: 'ethernet' },
    ],
  }

  it('reconnaît l\'existant par le nom ou l\'adresse, et ne change que ce qui est lu', () => {
    const plan = planifier(existant, RELEVE)
    assert.deepEqual(resumer(plan), { crees: 2, modifies: 2, liensCrees: 2, liensModifies: 1 })
    const coeur = plan.noeuds.find((n) => n.apres.id === 'a')
    assert.deepEqual([coeur.apres.name, coeur.apres.model, coeur.apres.site, coeur.apres.rack, coeur.apres.notes, coeur.apres.warrantyEnd, coeur.apres.x],
      ['COEUR-SG', 'C9500-48Y4C', 'SG', 'B1', 'à la main', '2028-01-01', 400])
    assert.deepEqual(coeur.champs.find((c) => c.champ === 'model'), { champ: 'model', libelle: 'Modèle', avant: 'ancien modèle', apres: 'C9500-48Y4C' })
    assert.ok(!coeur.champs.some((c) => c.champ === 'kind' || c.champ === 'name'), 'le nom et le type choisis restent')
    assert.ok(!plan.noeuds.find((n) => n.apres.id === 'b').champs.some((c) => c.champ === 'ip'), 'une adresse déjà juste n\'est pas un changement')
  })

  it('complète la liaison déjà tracée dans son propre sens, sans toucher au tracé', () => {
    const plan = planifier(existant, RELEVE)
    const lien = plan.liens.find((l) => l.apres.id === 'l1').apres
    assert.deepEqual([lien.from, lien.to, lien.kind, lien.label, lien.waypoints], ['b', 'a', 'fiber', 'montée', [{ x: 1, y: 2 }]])
    assert.deepEqual([lien.portA, lien.portB, lien.lagA, lien.speed], ['Ethernet1/49', 'HundredGigE1/0/49', 'port-channel1', '100 Gb/s'], 'départ et arrivée suivent le sens tracé')
  })

  it('applique sans rien supprimer ni déplacer, et pose les nouveaux près de leur voisin', () => {
    const apres = appliquer(existant, planifier(existant, RELEVE))
    assert.equal(apres.nodes.length, 5)
    assert.equal(apres.links.length, 4)
    assert.ok(apres.nodes.some((n) => n.id === 'z') && apres.links.some((l) => l.id === 'l9'), 'ce que le relevé ne voit pas reste')
    for (const id of ['a', 'b', 'z']) {
      const [avant, maintenant] = [existant.nodes.find((n) => n.id === id), apres.nodes.find((n) => n.id === id)]
      assert.deepEqual([maintenant.x, maintenant.y], [avant.x, avant.y])
    }
    const fw = apres.nodes.find((n) => n.name === 'FW-SG')
    const wlc = apres.nodes.find((n) => n.name === 'WLC')
    assert.deepEqual([fw.y, wlc.y], [250, 250], 'sous le cœur')
    assert.notEqual(fw.x, wlc.x, 'et pas l\'un sur l\'autre')
  })

  it('un second relevé identique ne propose plus rien', () => {
    const apres = appliquer(existant, planifier(existant, RELEVE))
    assert.deepEqual(resumer(planifier(apres, RELEVE)), { crees: 0, modifies: 0, liensCrees: 0, liensModifies: 0 })
  })
})

describe('relevé : petits outils', () => {
  it('rapproche les écritures d\'un même port, sans confondre deux ports', () => {
    assert.equal(portCourt('TenGigabitEthernet1/0/1'), portCourt('Te1/0/1'))
    assert.equal(portCourt('GigabitEthernet0/1'), portCourt('Gi0/1'))
    assert.notEqual(portCourt('Gi0/1'), portCourt('Gi0/11'))
  })
  it('écrit les débits et les réseaux comme le reste de l\'application', () => {
    assert.deepEqual([debitLisible(100000), debitLisible(2500), debitLisible(100), debitLisible(0)], ['100 Gb/s', '2.5 Gb/s', '100 Mb/s', undefined])
    assert.deepEqual([reseauDe('10.20.255.1/30'), reseauDe('10.20.120.77/24'), reseauDe('pas une adresse')], ['10.20.255.0/30', '10.20.120.0/24', undefined])
  })
})

describe('relevé : placement des nouveaux équipements', () => {
  it('ne pose jamais un nouvel équipement sur un équipement déjà placé', () => {
    const schema = {
      title: 'Placé',
      nodes: [
        { id: 'c', kind: 'core-switch', name: 'Coeur-SG', x: 400, y: 100 },
        // Déjà là, exactement où l'éventail poserait le premier voisin.
        { id: 'g', kind: 'server', name: 'Gêneur', x: 400, y: 250 },
        { id: 'h', kind: 'server', name: 'Gêneur 2', x: 560, y: 260 },
      ],
      links: [],
    }
    const pose = appliquer(schema, planifier(schema, RELEVE))
    for (const a of pose.nodes) {
      for (const b of pose.nodes) {
        if (a.id < b.id) assert.ok(Math.abs(a.x - b.x) >= 160 || Math.abs(a.y - b.y) >= 90, `${a.name} recouvre ${b.name}`)
      }
    }
    assert.deepEqual([pose.nodes[1].x, pose.nodes[1].y], [400, 250], 'l\'existant ne bouge pas')
  })
})
