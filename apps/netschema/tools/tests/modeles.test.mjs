import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

/**
 * Modèles de schémas : des infrastructures préparées, du plus simple au plus complexe.
 *
 * Un modèle est ce que l'utilisateur ouvre pour ne pas partir d'une page blanche : il n'a pas
 * le droit d'être faux. On vérifie donc ici ce qu'on vérifierait à la main avant de le
 * livrer — rien de dépareillé dans les données, un plan d'adressage qui tient, des flux que
 * l'application valide, et des relectures qui ne relèvent que ce qui est annoncé.
 */

const { MODELES, NIVEAUX, modeleParId, mesurerModele } = await import('../../src/lib/modeles.ts')
const { autoLayout } = await import('../../src/lib/layout.ts')
const { controlesCoherence } = await import('../../src/lib/coherence.ts')
const { controlerMatrice } = await import('../../src/lib/flows.ts')
const { auditDiagram } = await import('../../src/lib/ha.ts')
const { controlerDossier } = await import('../../src/lib/quality.ts')
const { ipInSubnet, parseVlanList } = await import('../../src/lib/osi.ts')
const { rankOf, deviceMeta } = await import('../../src/lib/catalog.ts')
const { rackOccupancy } = await import('../../src/lib/racks.ts')
const { emptyDiagram } = await import('../../src/lib/storage.ts')
const { useDiagram } = await import('../../src/store/useDiagram.ts')
const { NODE_W, NODE_H } = await import('../../src/types.ts')
assert.equal(typeof NODE_W, 'number')
assert.equal(typeof NODE_H, 'number')

const DISPOSITION = { direction: 'TB', nodeGap: 52, layerGap: 96, groupByZone: true, groupBySite: true }
const place = (schema) => ({ ...schema, nodes: autoLayout(schema, DISPOSITION) })
const taille = (schema) => schema.nodes.length + schema.links.length
const doublons = (valeurs) => valeurs.filter((valeur, index) => valeurs.indexOf(valeur) !== index)
const vlansDuNoeud = (node) => parseVlanList(node.vlan?.replace(/vlan/gi, ''))

describe('la galerie des modèles', () => {
  it('propose dix modèles, chacun sous un identifiant et un titre distincts', () => {
    assert.equal(MODELES.length, 10)
    assert.deepEqual(doublons(MODELES.map((m) => m.id)), [])
    assert.deepEqual(doublons(MODELES.map((m) => m.titre)), [])
    for (const modele of MODELES) assert.equal(modeleParId(modele.id), modele)
    assert.equal(modeleParId('inconnu'), undefined)
  })

  it('va du plus simple au plus complexe : niveaux croissants, taille strictement croissante', () => {
    const niveaux = MODELES.map((m) => m.niveau)
    assert.deepEqual(niveaux, [...niveaux].sort((a, b) => a - b), 'les niveaux ne redescendent jamais')
    const tailles = MODELES.map((m) => taille(m.construire()))
    for (let rang = 1; rang < tailles.length; rang += 1) {
      assert.ok(
        tailles[rang] > tailles[rang - 1],
        `« ${MODELES[rang].titre} » (${tailles[rang]}) doit être plus fourni que « ${MODELES[rang - 1].titre} » (${tailles[rang - 1]})`,
      )
    }
    assert.ok(tailles[0] < 20, 'le premier se lit d’un coup d’œil')
    assert.ok(tailles[tailles.length - 1] > 120, 'le dernier est une vraie grande infrastructure')
  })

  it('couvre les cinq niveaux, et chaque niveau est décrit', () => {
    for (const niveau of [1, 2, 3, 4, 5]) {
      assert.ok(MODELES.some((m) => m.niveau === niveau), `niveau ${niveau}`)
      assert.ok(NIVEAUX[niveau].label && NIVEAUX[niveau].detail, `libellé du niveau ${niveau}`)
    }
  })

  it('dit pour chacun à qui il s’adresse, ce qu’il contient et ce qu’il laisse de côté', () => {
    for (const modele of MODELES) {
      assert.ok(modele.resume.length > 20 && modele.resume.length < 120, `${modele.id} : résumé d’une ligne`)
      assert.ok(modele.pour.length > 20, `${modele.id} : destinataire`)
      assert.ok(modele.contenu.length >= 3, `${modele.id} : contenu`)
      assert.ok(modele.aSavoir.length > 20, `${modele.id} : limites`)
      assert.equal(modele.construire().title, modele.titre, `${modele.id} : le schéma porte le titre annoncé`)
    }
  })

  it('compte ce qu’un modèle contient', () => {
    const mesure = mesurerModele(modeleParId('multi-sites').construire())
    assert.equal(mesure.sites, 4)
    assert.ok(mesure.zones >= 8)
    assert.ok(mesure.equipements > 40 && mesure.liaisons > 80 && mesure.vlans === 10 && mesure.flux >= 5)
    assert.equal(mesurerModele(modeleParId('petit-bureau').construire()).sites, 0)
  })
})

for (const modele of MODELES) {
  describe(`modèle « ${modele.titre} »`, () => {
    const schema = modele.construire()
    const parId = new Map(schema.nodes.map((node) => [node.id, node]))
    const plan = new Map((schema.vlans ?? []).map((vlan) => [vlan.id, vlan]))

    it('est une donnée propre : rien en double, rien qui pende', () => {
      assert.deepEqual(doublons(schema.nodes.map((n) => n.id)), [], 'identifiants d’équipement')
      assert.deepEqual(doublons(schema.nodes.map((n) => n.name)), [], 'noms d’équipement')
      assert.deepEqual(doublons(schema.links.map((l) => l.id)), [], 'identifiants de liaison')
      for (const link of schema.links) {
        assert.ok(parId.has(link.from) && parId.has(link.to), `${link.id} relie deux équipements du schéma`)
        assert.notEqual(link.from, link.to, `${link.id} ne boucle pas sur lui-même`)
      }
      const relies = new Set(schema.links.flatMap((l) => [l.from, l.to]))
      assert.deepEqual(schema.nodes.filter((n) => !relies.has(n.id)).map((n) => n.name), [], 'aucun équipement isolé')
    })

    it('se reconstruit à l’identique, sans positions ni matériel imposé', () => {
      assert.deepEqual(modele.construire(), schema, 'deux poses donnent le même schéma, identifiants compris')
      for (const node of schema.nodes) {
        assert.equal(node.x, 0)
        assert.equal(node.y, 0)
        for (const champ of ['vendor', 'model', 'serial']) assert.equal(node[champ], undefined, `${node.name} : ${champ}`)
      }
    })

    it('range chaque équipement dans une zone', () => {
      const sansZone = schema.nodes.filter((n) => rankOf(n.kind, n.rank) < 8 && deviceMeta(n.kind).rank < 8 && !n.zone?.trim())
      assert.deepEqual(sansZone.map((n) => n.name), [])
    })

    it('tient son plan d’adressage', () => {
      // Tout VLAN cité est déclaré, tout VLAN déclaré est porté.
      const cites = new Set([...schema.nodes.flatMap(vlansDuNoeud), ...schema.links.flatMap((l) => parseVlanList(l.vlans))])
      assert.deepEqual([...cites].filter((id) => !plan.has(id)), [], 'VLAN cités mais absents du plan')
      assert.deepEqual([...plan.keys()].filter((id) => !cites.has(id)), [], 'VLAN déclarés mais portés nulle part')
      assert.deepEqual(doublons([...plan.values()].map((v) => v.subnet).filter(Boolean)), [], 'un sous-réseau par VLAN')

      for (const vlan of plan.values()) {
        if (vlan.gateway) assert.equal(ipInSubnet(vlan.gateway, vlan.subnet), true, `passerelle du VLAN ${vlan.id}`)
      }
      // Une adresse posée sur un équipement appartient au VLAN qu'il déclare.
      for (const node of schema.nodes) {
        const vlans = vlansDuNoeud(node)
        if (!node.ip || vlans.length !== 1) continue
        const vlan = plan.get(vlans[0])
        assert.equal(ipInSubnet(node.ip, vlan.subnet), true, `${node.name} : ${node.ip} hors de ${vlan.subnet}`)
        if (node.vip) assert.equal(ipInSubnet(node.vip, vlan.subnet), true, `${node.name} : VIP ${node.vip} hors de ${vlan.subnet}`)
      }
      assert.deepEqual(doublons(schema.nodes.map((n) => n.ip).filter(Boolean)), [], 'aucune adresse donnée deux fois')
      for (const link of schema.links) {
        if (!link.subnet) continue
        assert.equal(ipInSubnet(link.ipA, link.subnet), true, `${link.id} : extrémité A`)
        assert.equal(ipInSubnet(link.ipB, link.subnet), true, `${link.id} : extrémité B`)
        assert.notEqual(link.ipA, link.ipB, `${link.id} : deux adresses distinctes`)
      }
    })

    it('passe les contrôles de cohérence sans avertissement', () => {
      const serieux = controlesCoherence(schema).filter((f) => f.severity !== 'info')
      assert.deepEqual(serieux.map((f) => f.title), [])
    })

    it('ne déclare que des flux que l’application valide', () => {
      const rapport = controlerMatrice(schema)
      const releves = rapport.controles.flatMap((c) => c.constats.map((x) => `${c.flow.id} : ${x.texte}`))
      assert.deepEqual(releves, [])
      assert.deepEqual(doublons((schema.flows ?? []).map((f) => f.id)), [])
    })

    it('n’a ni grappe sans lien, ni grappe sans quorum, ni équipement sans amont', () => {
      const audit = auditDiagram(schema).findings
      const interdits = audit.filter((f) => /^(hb|quorum|nouplink|lonely|roleconflict|role):/.test(f.id))
      assert.deepEqual(interdits.map((f) => f.title), [])
    })

    it('se pose sans empiler deux équipements', () => {
      const nodes = place(schema).nodes
      const paires = []
      for (let i = 0; i < nodes.length; i += 1) {
        assert.ok(Number.isFinite(nodes[i].x) && Number.isFinite(nodes[i].y), `${nodes[i].name} a une position`)
        for (let j = i + 1; j < nodes.length; j += 1) {
          const [a, b] = [nodes[i], nodes[j]]
          if (Math.abs(a.x - b.x) < NODE_W * 0.8 && Math.abs(a.y - b.y) < NODE_H * 0.8) paires.push(`${a.name}/${b.name}`)
        }
      }
      assert.deepEqual(paires, [])
    })

    it('ne laisse au dossier que ce qui reste à remplir', () => {
      const rapport = controlerDossier([{ ...place(schema), pageName: 'Schéma' }], schema.title)
      // Ce qui manque à un modèle par construction : le matériel, les ports, le cartouche.
      const attendus = /sans responsable|sans constructeur|sans numéro de série|sans interface|Cartouche|mécanisme de bascule/
      // Ce qui est voulu aux premiers niveaux, et annoncé dans la galerie.
      const voulus = /Point de défaillance unique|hors bande|Aucune matrice de flux/
      const restes = rapport.constats.filter((c) => !attendus.test(c.titre) && !voulus.test(c.titre))
      assert.deepEqual(restes.map((c) => `[${c.gravite}] ${c.titre}`), [])
    })
  })
}

describe('ce que chaque niveau promet', () => {
  const audit = (id) => auditDiagram(modeleParId(id).construire()).findings
  const critiques = (id) => audit(id).filter((f) => f.severity === 'critique').map((f) => f.title)

  it('niveau 3 et au-delà : plus aucun point de défaillance critique sur un site redondé', () => {
    for (const id of ['siege-redonde', 'publication-web', 'salle-serveurs', 'campus', 'centre-de-donnees']) {
      assert.deepEqual(critiques(id), [], id)
    }
  })

  it('les deux grands modèles redondés ne laissent aucun avertissement', () => {
    for (const id of ['publication-web', 'campus', 'centre-de-donnees']) {
      assert.deepEqual(audit(id).filter((f) => f.severity !== 'info').map((f) => f.title), [], id)
    }
  })

  it('multi-sites : les seuls points critiques sont ceux que la galerie annonce', () => {
    assert.deepEqual(critiques('multi-sites').sort(), [
      'Point de défaillance unique : FW-SECOURS-01',
      'Point de défaillance unique : SDW-AGENCE-A',
      'Point de défaillance unique : SDW-AGENCE-B',
      'Point de défaillance unique : SDW-SECOURS-01',
    ])
    assert.match(modeleParId('multi-sites').aSavoir, /site de secours et les agences/)
  })

  it('à partir du niveau 3, l’administration hors bande apparaît dès qu’il y a une zone d’administration', () => {
    for (const modele of MODELES) {
      const schema = modele.construire()
      const zoneAdmin = schema.nodes.some((n) => /administration/i.test(n.zone ?? ''))
      const horsBande = schema.links.some((l) => l.kind === 'oob')
      assert.equal(horsBande, zoneAdmin, modele.id)
    }
  })

  it('salle serveurs : chaque équipement a sa place en baie, sans chevauchement', () => {
    const schema = modeleParId('salle-serveurs').construire()
    assert.equal(schema.racks.length, 3)
    for (const rack of schema.racks) {
      const occupation = rackOccupancy(schema, rack)
      assert.ok(occupation.slots.length > 0, `${rack.name} est occupée`)
      assert.deepEqual(occupation.conflicts, [], `${rack.name} : chevauchements`)
      assert.deepEqual(occupation.outOfBounds, [], `${rack.name} : hors gabarit`)
      assert.deepEqual(occupation.floating, [], `${rack.name} : sans position`)
    }
    const rapport = controlerDossier([{ ...schema, pageName: 'Schéma' }], schema.title)
    assert.ok(!rapport.constats.some((c) => /non implantés en baie|surcapacité/.test(c.titre)))
    // Les deux moitiés d'une paire ne partagent jamais la même baie.
    for (const [a, b] of [['fw1', 'fw2'], ['prod1', 'prod2'], ['sanA', 'sanB'], ['upsA', 'upsB']]) {
      const baie = (id) => schema.nodes.find((n) => n.id === id).rack
      assert.notEqual(baie(a), baie(b), `${a} / ${b}`)
    }
  })

  it('centre de données : chaque leaf monte sur chaque spine, sur un /31 qui lui est propre', () => {
    const schema = modeleParId('centre-de-donnees').construire()
    const spines = schema.nodes.filter((n) => n.kind === 'spine')
    const leafs = schema.nodes.filter((n) => n.kind === 'leaf')
    assert.equal(spines.length, 2)
    assert.equal(leafs.length, 8)
    const sousCouche = schema.links.filter((l) => l.routing === 'bgp' && l.kind === 'fiber')
    assert.equal(sousCouche.length, 16)
    for (const leaf of leafs) {
      const montees = sousCouche.filter((l) => l.to === leaf.id).map((l) => l.from).sort()
      assert.deepEqual(montees, spines.map((s) => s.id).sort(), leaf.name)
    }
    assert.deepEqual(doublons(sousCouche.map((l) => l.subnet)), [])
    assert.ok(sousCouche.every((l) => l.subnet.endsWith('/31')))
  })
})

describe('poser un modèle', () => {
  const magasin = () => useDiagram.getState()
  const pageVide = (extra = {}) => ({ ...emptyDiagram(), title: 'Dossier réseau', ...extra })
  const repartirDe = (pages) => magasin().loadClasseur({ title: 'Dossier réseau', pages, activePage: 0 })

  beforeEach(() => {
    repartirDe([pageVide()])
    magasin().ouvrirModeles()
  })

  it('sur une page vide : le modèle s’y pose, placé, et la page prend son nom', () => {
    const modele = modeleParId('bureau-cloisonne')
    const fait = magasin().poserModele(modele.construire())
    assert.deepEqual(fait, { noeuds: 12, liaisons: 12, nouvellePage: false })
    const { diagram, pages, modelesOuverts, appView } = magasin()
    assert.equal(pages.length, 1)
    assert.equal(diagram.pageName, 'Bureau cloisonné')
    assert.equal(diagram.title, 'Dossier réseau', 'le titre du document n’est pas touché')
    assert.equal(diagram.nodes.length, 12)
    assert.equal(diagram.vlans.length, 3)
    assert.equal(diagram.flows.length, 2)
    assert.ok(diagram.nodes.some((n) => n.x !== 0 || n.y !== 0), 'les équipements sont placés')
    assert.equal(modelesOuverts, false, 'la galerie se referme')
    assert.equal(appView, 'diagram')
  })

  it('sur une page vide : un seul « Annuler » rend la page vide', () => {
    magasin().poserModele(modeleParId('petit-bureau').construire())
    assert.equal(magasin().diagram.nodes.length, 9)
    magasin().undo()
    assert.equal(magasin().diagram.nodes.length, 0)
    assert.equal(magasin().diagram.pageName, 'Schéma')
  })

  it('garde le nom d’un onglet que l’utilisateur a choisi', () => {
    repartirDe([pageVide({ pageName: 'Site de Lyon' })])
    magasin().poserModele(modeleParId('petit-bureau').construire())
    assert.equal(magasin().diagram.pageName, 'Site de Lyon')
  })

  it('sur une page occupée : ouvre une page neuve et ne touche pas à l’existant', () => {
    magasin().poserModele(modeleParId('petit-bureau').construire())
    const avant = structuredClone(magasin().diagram)
    const fait = magasin().poserModele(modeleParId('pme-un-site').construire())
    assert.equal(fait.nouvellePage, true)
    const pages = magasin().pagesCompletes()
    assert.equal(pages.length, 2)
    assert.deepEqual(pages[0], avant, 'la première page est intacte')
    assert.equal(magasin().activePage, 1)
    assert.equal(pages[1].pageName, 'PME sur un site')
    assert.equal(pages[1].title, 'Dossier réseau')
    assert.equal(pages[1].nodes.length, 20)
  })

  it('le même modèle posé deux fois donne deux pages aux noms distincts', () => {
    const modele = modeleParId('petit-bureau')
    magasin().poserModele(modele.construire())
    magasin().poserModele(modele.construire())
    assert.deepEqual(magasin().pagesCompletes().map((p) => p.pageName), ['Petit bureau', 'Petit bureau 2'])
  })

  it('une page verrouillée, même vide, n’est jamais remplie', () => {
    repartirDe([pageVide({ locked: true })])
    const fait = magasin().poserModele(modeleParId('petit-bureau').construire())
    assert.equal(fait.nouvellePage, true)
    const pages = magasin().pagesCompletes()
    assert.equal(pages[0].nodes.length, 0)
    assert.equal(pages[0].locked, true)
    assert.equal(pages[1].nodes.length, 9)
  })

  it('une page qui ne porte qu’un plan d’adressage ou une note n’est pas « vide »', () => {
    repartirDe([pageVide({ vlans: [{ id: '10', name: 'Serveurs' }] })])
    assert.equal(magasin().poserModele(modeleParId('petit-bureau').construire()).nouvellePage, true)
    assert.equal(magasin().pagesCompletes()[0].vlans.length, 1)
  })

  it('le schéma posé ne partage rien avec le modèle', () => {
    const source = modeleParId('petit-bureau').construire()
    magasin().poserModele(source)
    magasin().updateNode(magasin().diagram.nodes[0].id, { name: 'Renommé' })
    assert.notEqual(source.nodes[0].name, 'Renommé')
    assert.equal(modeleParId('petit-bureau').construire().nodes[0].name, source.nodes[0].name)
  })

  it('les rangées renommées par le modèle arrivent sur la page, et pas sur la suivante', () => {
    const source = modeleParId('centre-de-donnees').construire()
    magasin().poserModele(source)
    assert.equal(magasin().diagram.layerNames?.['7'], 'Stockage & outils')
    magasin().setLayerName(7, 'Stockage')
    assert.equal(source.layerNames['7'], 'Stockage & outils', 'renommer sur la page ne touche pas au modèle')
    magasin().poserModele(modeleParId('petit-bureau').construire())
    assert.equal(magasin().diagram.layerNames, undefined)
  })
})

describe('l’audit ne reproche pas une architecture correcte', () => {
  let compteur = 0
  const noeud = (name, kind, extra = {}) => ({ id: `n${(compteur += 1)}`, kind, name, x: 0, y: 0, zone: 'Z', ...extra })
  const lien = (a, b, kind = 'fiber', extra = {}) => ({ id: `l${(compteur += 1)}`, from: a.id, to: b.id, kind, speed: '10 Gb/s', ...extra })
  const titres = (schema) => auditDiagram(schema).findings.map((f) => f.title)

  it('une borne Wi-Fi sur un switch d’accès a bien un amont, et un seul lien lui suffit', () => {
    const fw = noeud('FW', 'firewall')
    const acc = noeud('SW-ACC', 'access-switch')
    const ap = noeud('AP-01', 'wifi')
    const schema = { title: 'T', nodes: [fw, acc, ap], links: [lien(fw, acc), lien(acc, ap, 'ethernet')] }
    assert.ok(!titres(schema).some((t) => /AP-01/.test(t)), titres(schema).join(' | '))
  })

  it('deux switchs d’accès reliés entre eux ne se servent pas d’amont l’un à l’autre', () => {
    const a = noeud('SW-A', 'access-switch')
    const b = noeud('SW-B', 'access-switch', { cluster: 'PILE' })
    const autre = noeud('SW-C', 'access-switch', { cluster: 'PILE' })
    const schema = { title: 'T', nodes: [a, b, autre], links: [lien(b, autre, 'stack')] }
    assert.ok(titres(schema).some((t) => /SW-B n'a aucun raccordement amont/.test(t)), titres(schema).join(' | '))
  })

  it('un switch SAN n’a pas d’amont, par construction', () => {
    const hv = noeud('HV', 'hypervisor')
    const san = noeud('SW-SAN-A', 'san-switch')
    const baie = noeud('BAIE', 'storage')
    const schema = { title: 'T', nodes: [hv, san, baie], links: [lien(san, hv), lien(san, baie)] }
    assert.ok(!titres(schema).some((t) => /SW-SAN-A (n'a aucun raccordement amont|est en simple attachement)/.test(t)))
  })

  it('un spine ne se raccorde qu’aux leafs, et ce n’est pas une anomalie', () => {
    const [s1, s2] = [noeud('SPINE-01', 'spine'), noeud('SPINE-02', 'spine')]
    const [l1, l2] = [noeud('LEAF-01', 'leaf'), noeud('LEAF-02', 'leaf')]
    const schema = { title: 'T', nodes: [s1, s2, l1, l2], links: [lien(s1, l1), lien(s1, l2), lien(s2, l1), lien(s2, l2)] }
    assert.ok(!titres(schema).some((t) => /SPINE/.test(t) && /amont|attachement/.test(t)), titres(schema).join(' | '))
    // Un leaf, lui, doit toujours monter sur deux spines.
    const boiteux = { ...schema, links: schema.links.filter((l) => !(l.from === s2.id && l.to === l1.id)) }
    assert.ok(titres(boiteux).some((t) => /LEAF-01 est en simple attachement/.test(t)))
  })

  it('dans une fabrique, la passerelle d’un VLAN peut être portée par les leafs', () => {
    const [l1, l2] = [noeud('LEAF-01', 'leaf', { vlan: 'VLAN 100' }), noeud('LEAF-02', 'leaf', { vlan: 'VLAN 100' })]
    const srv = noeud('SRV', 'server', { vlan: 'VLAN 100' })
    const schema = {
      title: 'T',
      nodes: [l1, l2, srv],
      links: [lien(l1, l2, 'stack', { mode: 'trunk', vlans: '100' }), lien(l1, srv, 'trunk', { mode: 'trunk', vlans: '100' })],
      vlans: [{ id: '100', name: 'Production', subnet: '10.0.100.0/24', gateway: '10.0.100.254' }],
    }
    assert.ok(!controlesCoherence(schema).some((f) => /sans équipement de routage/.test(f.title)))
    // Sur de simples switchs d'accès, le même VLAN reste sans routeur : la règle tient toujours.
    const aPlat = { ...schema, nodes: schema.nodes.map((n) => (n.kind === 'leaf' ? { ...n, kind: 'access-switch' } : n)) }
    assert.ok(controlesCoherence(aPlat).some((f) => /sans équipement de routage/.test(f.title)))
  })
})
