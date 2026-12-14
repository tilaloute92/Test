import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'

/**
 * Apparence « symboles » : chaque type a une silhouette, et le tracé des liaisons suit ce
 * qui est dessiné — la carte entière, ou la silhouette seule.
 */

const { silhouetteDe, pictogrammeUtile, melanger, teintes } = await import('../../src/lib/symboles.ts')
const { allDevices } = await import('../../src/lib/catalog.ts')
const { boiteAccroche, debordBas, lireApparence, reglerApparence, SYMBOLE_H, SYMBOLE_W } = await import('../../src/lib/empreinte.ts')
const { linkGeometry, attachToPoint, pointToAttach } = await import('../../src/lib/routing.ts')
const { groupBoxes } = await import('../../src/lib/layout.ts')
const { NODE_H, NODE_W } = await import('../../src/types.ts')

// L'apparence est un réglage de l'application : chaque essai la remet comme il l'a trouvée.
afterEach(() => reglerApparence('cartes'))

const noeud = (id, x, y, plus = {}) => ({ id, kind: 'switch', name: id, x, y, ...plus })

describe('silhouette de chaque type', () => {
  it('donne une silhouette à tous les types du catalogue', () => {
    const connues = new Set([
      'nuage', 'routeur', 'commutateur', 'chassis', 'parefeu', 'bouclier', 'serveur', 'baie',
      'stockage', 'borne', 'poste', 'imprimante', 'telephone', 'camera', 'boitier', 'service',
    ])
    const types = allDevices()
    assert.ok(types.length >= 90, 'le catalogue embarqué est chargé')
    for (const type of types) assert.ok(connues.has(silhouetteDe(type)), `silhouette de ${type.id}`)
  })

  it('reconnaît les formes que le métier attend', () => {
    const forme = (id) => silhouetteDe(allDevices().find((type) => type.id === id))
    assert.equal(forme('router'), 'routeur')
    assert.equal(forme('firewall'), 'parefeu')
    assert.equal(forme('switch'), 'commutateur')
    assert.equal(forme('core-switch'), 'chassis')
    assert.equal(forme('internet'), 'nuage')
    assert.equal(forme('server'), 'serveur')
    assert.equal(forme('storage'), 'stockage')
    assert.equal(forme('wifi'), 'borne')
    assert.equal(forme('workstation'), 'poste')
  })

  it('déduit la forme d’un type venu d’un lot ajouté : pictogramme, puis famille', () => {
    assert.equal(silhouetteDe({ id: 'mon-routeur', icon: 'router', family: 'Divers' }), 'routeur')
    assert.equal(silhouetteDe({ id: 'automate', icon: 'chip', family: 'Industriel (OT)' }), 'boitier')
    assert.equal(silhouetteDe({ id: 'sonde', icon: 'inconnu', family: 'Sécurité' }), 'bouclier')
    assert.equal(silhouetteDe({ id: 'truc', icon: 'inconnu', family: 'Famille inconnue' }), 'boitier')
  })

  it('ne prend pas une méthode d’objet pour une silhouette', () => {
    // Un lot peut nommer un type « constructor » ou « toString » : ce sont des identifiants.
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      assert.equal(silhouetteDe({ id, icon: id, family: id }), 'boitier')
    }
  })

  it('ne frappe le pictogramme que s’il précise la forme', () => {
    assert.equal(pictogrammeUtile('routeur', 'router'), false, 'un palet dit déjà « routeur »')
    assert.equal(pictogrammeUtile('routeur', 'antenna'), true, 'un routeur 5G se distingue')
    assert.equal(pictogrammeUtile('boitier', 'load-balancer'), true, 'un boîtier ne dit rien seul')
    assert.equal(pictogrammeUtile('imprimante', 'printer'), false)
  })
})

describe('teintes d’un volume', () => {
  it('mélange deux couleurs', () => {
    assert.equal(melanger('#000000', '#ffffff', 0.5), '#808080')
    assert.equal(melanger('#2563eb', '#ffffff', 0), '#2563eb')
    assert.equal(melanger('#2563eb', '#ffffff', 1), '#ffffff')
    assert.equal(melanger('#2563eb', '#ffffff', 7), '#ffffff', 'part bornée à 1')
  })

  it('rend la couleur telle quelle quand elle n’est pas un #rrggbb', () => {
    assert.equal(melanger('rouge', '#ffffff', 0.5), 'rouge')
    assert.equal(melanger('#fff', '#000000', 0.5), '#fff')
  })

  it('ordonne les faces de la plus claire à la plus sombre', () => {
    const lum = (hex) => {
      const n = Number.parseInt(hex.slice(1), 16)
      return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114
    }
    for (const accent of ['#475569', '#7c3aed', '#b91c1c', '#2563eb', '#047857', '#b45309']) {
      const t = teintes(accent)
      assert.ok(lum(t.pale) > lum(t.clair), `fond pâle plus clair que le dessus (${accent})`)
      assert.ok(lum(t.clair) > lum(t.base), `dessus plus clair que la façade (${accent})`)
      assert.ok(lum(t.base) > lum(t.fonce), `façade plus claire que le flanc (${accent})`)
      assert.ok(lum(t.fonce) > lum(t.trait), `contour le plus sombre (${accent})`)
    }
  })
})

describe('accroche des liaisons selon l’apparence', () => {
  it('ne lit que les deux apparences connues', () => {
    assert.equal(lireApparence('symboles'), 'symboles')
    assert.equal(lireApparence('cartes'), 'cartes')
    for (const valeur of [null, undefined, '', 'Symboles', 'javascript:alert(1)']) assert.equal(lireApparence(valeur), null)
  })

  it('en cartes, la liaison touche le cadre de la carte', () => {
    assert.deepEqual(boiteAccroche(), { w: NODE_W, h: NODE_H })
    assert.equal(debordBas(), 0)
    const haut = noeud('a', 0, 0)
    const bas = noeud('b', 0, 300)
    const { points } = linkGeometry(haut, bas, { style: 'orthogonal' })
    assert.equal(points[0].y, NODE_H / 2)
    assert.equal(points[points.length - 1].y, 300 - NODE_H / 2)
  })

  it('en symboles, la liaison touche le cadre de la silhouette', () => {
    reglerApparence('symboles')
    assert.deepEqual(boiteAccroche(), { w: SYMBOLE_W, h: SYMBOLE_H })
    const haut = noeud('a', 0, 0)
    const bas = noeud('b', 0, 300)
    const vertical = linkGeometry(haut, bas, { style: 'orthogonal' }).points
    assert.equal(vertical[0].y, SYMBOLE_H / 2)
    assert.equal(vertical[vertical.length - 1].y, 300 - SYMBOLE_H / 2)

    const droite = noeud('c', 400, 0)
    const horizontal = linkGeometry(haut, droite, { style: 'orthogonal' }).points
    assert.equal(horizontal[0].x, SYMBOLE_W / 2)
    assert.equal(horizontal[horizontal.length - 1].x, 400 - SYMBOLE_W / 2)
  })

  it('garde le même côté de sortie dans les deux apparences', () => {
    // Le côté se décide sur l'emplacement réservé, pas sur le dessin : basculer ne reroute rien.
    const a = noeud('a', 0, 0)
    for (const [x, y] of [[416, 154], [208, 154], [120, 308], [-300, 60], [40, -200]]) {
      const b = noeud('b', x, y)
      reglerApparence('cartes')
      const cartes = linkGeometry(a, b, { style: 'orthogonal' }).points[0]
      reglerApparence('symboles')
      const symboles = linkGeometry(a, b, { style: 'orthogonal' }).points[0]
      const cote = (p, w) => (Math.abs(Math.abs(p.x) - w / 2) < 0.01 ? (p.x > 0 ? 'droite' : 'gauche') : p.y > 0 ? 'bas' : 'haut')
      assert.equal(cote(symboles, SYMBOLE_W), cote(cartes, NODE_W), `vers ${x},${y}`)
    }
  })

  it('une accroche posée à la main reste au même endroit relatif', () => {
    // Enregistrée en fraction du cadre : le coin haut-droit reste le coin haut-droit.
    const centre = { x: 100, y: 100 }
    const coin = { dx: 0.5, dy: -0.5 }
    assert.deepEqual(attachToPoint(centre, coin), { x: 100 + NODE_W / 2, y: 100 - NODE_H / 2 })
    reglerApparence('symboles')
    assert.deepEqual(attachToPoint(centre, coin), { x: 100 + SYMBOLE_W / 2, y: 100 - SYMBOLE_H / 2 })
    // Et un point désigné sur le bord de la silhouette retombe sur ce bord.
    const relu = pointToAttach(centre, { x: 100 + SYMBOLE_W / 2, y: 100 + 6 })
    assert.equal(relu.dx, 0.5)
    assert.ok(Math.abs(relu.dy - 6 / SYMBOLE_H) < 0.001)
  })

  it('en symboles, les cadres de groupe descendent pour englober le nom', () => {
    const membres = [noeud('a', 0, 0, { zone: 'DMZ' }), noeud('b', 208, 0, { zone: 'DMZ' })]
    const [cartes] = groupBoxes(membres, (n) => n.zone, 26, 14, 'TB')
    reglerApparence('symboles')
    const [symboles] = groupBoxes(membres, (n) => n.zone, 26, 14, 'TB')
    assert.equal(symboles.x, cartes.x)
    assert.equal(symboles.y, cartes.y)
    assert.equal(symboles.width, cartes.width)
    assert.equal(symboles.height, cartes.height + debordBas())
    assert.ok(debordBas() > 0)
  })
})
