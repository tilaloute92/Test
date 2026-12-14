import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

/**
 * Images personnalisées des types d'équipement : ce qui se décide sans navigateur — le
 * contrôle d'une image reçue, la géométrie, le rapprochement d'un nom et d'un type, les lots,
 * le registre du poste et de l'installation.
 */

const {
  ajouterLot,
  ajustement,
  cadreVisible,
  cleDeType,
  definirImage,
  ecrireLot,
  imageDuType,
  imageIntegree,
  IMAGE_MAX_CARACTERES,
  IMAGES_MAX,
  imagesDuPoste,
  lireImage,
  lireLot,
  natureDesOctets,
  oublierImages,
  provenanceDuType,
  reglerImagesInstallation,
  retirerImage,
  retraitsImage,
  tailleSvg,
  typeDuNom,
  typesImages,
  vueDe,
} = await import('../../src/lib/imagesTypes.ts')

const base64 = (octets) => Buffer.from(octets).toString('base64')
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]
const SVG = '<?xml version="1.0"?>\n<!-- gabarit -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><rect width="64" height="48"/></svg>'
const png = `data:image/png;base64,${base64(PNG)}`
const jpeg = `data:image/jpeg;base64,${base64(JPEG)}`
const svg = `data:image/svg+xml;base64,${base64(Buffer.from(SVG))}`

/** Stockage du navigateur, réduit à ce dont le registre se sert. */
function poserStockage({ plein = false } = {}) {
  const contenu = new Map()
  globalThis.localStorage = {
    getItem: (cle) => contenu.get(cle) ?? null,
    setItem: (cle, valeur) => {
      if (plein) throw new Error('QuotaExceededError')
      contenu.set(cle, String(valeur))
    },
    removeItem: (cle) => contenu.delete(cle),
  }
  return contenu
}

describe('images des types : nature d’un fichier', () => {
  it('reconnaît les formats d’image à leurs premiers octets', () => {
    assert.equal(natureDesOctets(Uint8Array.from(PNG)), 'png')
    assert.equal(natureDesOctets(Uint8Array.from(JPEG)), 'jpeg')
    assert.equal(natureDesOctets(Uint8Array.from(Buffer.from('GIF89a....'))), 'gif')
    assert.equal(natureDesOctets(Uint8Array.from(Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 '))), 'webp')
    assert.equal(natureDesOctets(Uint8Array.from(Buffer.from('BM6\x00\x00\x00'))), 'bmp')
    assert.equal(natureDesOctets(Uint8Array.from(Buffer.from(SVG))), 'svg')
    assert.equal(natureDesOctets(Uint8Array.from(Buffer.from(`﻿${SVG}`))), 'svg', 'marque d’ordre des octets en tête')
  })

  it('ne prend pas pour une image ce qui n’en est pas', () => {
    for (const contenu of ['<!doctype html><html><script>alert(1)</script>', '{"format":"netschema-images-types"}', 'MZ\x90\x00', '', 'du texte avec <svg> au milieu']) {
      assert.equal(natureDesOctets(Uint8Array.from(Buffer.from(contenu))), null, contenu)
    }
  })
})

describe('images des types : image intégrée', () => {
  it('garde un PNG, un JPEG et un SVG intégrés', () => {
    assert.equal(imageIntegree(png), png)
    assert.equal(imageIntegree(jpeg), jpeg)
    assert.equal(imageIntegree(svg), svg)
  })

  it('refuse une adresse, quelle qu’elle soit', () => {
    for (const valeur of [
      'https://exemple.test/pare-feu.png',
      '//exemple.test/pare-feu.png',
      'javascript:alert(1)',
      '../api/diagrams',
      'pare-feu.png',
      'blob:https://exemple.test/1234',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      `data:image/png,${base64(PNG)}`,
      `data:image/png;charset=utf-8;base64,${base64(PNG)}`,
      `${png}" onload="alert(1)`,
      ` ${png}`,
    ]) {
      assert.equal(imageIntegree(valeur), null, valeur)
    }
    for (const valeur of [null, undefined, 42, {}, [png]]) assert.equal(imageIntegree(valeur), null)
  })

  it('refuse un contenu qui n’est pas celui que l’en-tête annonce', () => {
    const html = base64(Buffer.from('<html><body onload="alert(1)">'))
    assert.equal(imageIntegree(`data:image/png;base64,${html}`), null, 'du HTML présenté comme un PNG')
    assert.equal(imageIntegree(`data:image/svg+xml;base64,${html}`), null, 'du HTML présenté comme un SVG')
    assert.equal(imageIntegree(`data:image/jpeg;base64,${base64(PNG)}`), null, 'un PNG présenté comme un JPEG')
    assert.equal(imageIntegree(`data:image/gif;base64,${base64(Buffer.from('GIF89a'))}`), null, 'un format qu’on ne garde pas')
  })

  it('refuse une image trop lourde', () => {
    const lourde = `data:image/png;base64,${base64(Buffer.concat([Buffer.from(PNG), Buffer.alloc(IMAGE_MAX_CARACTERES)]))}`
    assert.ok(lourde.length > IMAGE_MAX_CARACTERES)
    assert.equal(imageIntegree(lourde), null)
  })

  it('relit une image avec ses dimensions, et écarte ce qui est incohérent', () => {
    assert.deepEqual(lireImage({ href: png, w: 320, h: 240 }), { href: png, w: 320, h: 240 })
    assert.deepEqual(lireImage({ href: svg, w: 64, h: 48, vue: [8, 6, 40, 30] }), { href: svg, w: 64, h: 48, vue: [8, 6, 40, 30] })
    // Un cadre qui sort de l'image ne rogne rien : l'image est gardée entière.
    assert.deepEqual(lireImage({ href: svg, w: 64, h: 48, vue: [8, 6, 400, 30] }), { href: svg, w: 64, h: 48 })
    assert.deepEqual(lireImage({ href: svg, w: 64, h: 48, vue: [0, 0, 0, 0] }), { href: svg, w: 64, h: 48 })
    assert.deepEqual(lireImage({ href: svg, w: 64, h: 48, vue: 'tout', inconnu: true }), { href: svg, w: 64, h: 48 })
    for (const brut of [null, 'image', { href: png }, { href: png, w: 0, h: 10 }, { href: png, w: 10, h: -1 }, { href: png, w: 1e9, h: 10 }, { href: png, w: NaN, h: 10 }, { href: 'pare-feu.png', w: 10, h: 10 }]) {
      assert.equal(lireImage(brut), null, JSON.stringify(brut))
    }
  })

  it('n’accepte comme clé qu’un identifiant de type', () => {
    assert.equal(cleDeType('firewall'), 'firewall')
    assert.equal(cleDeType('perso-passerelle-edi'), 'perso-passerelle-edi')
    for (const cle of ['', '__proto__', 'constructor ', '../firewall', 'a'.repeat(81), 'pare feu', null, 7]) assert.equal(cleDeType(cle), null, String(cle))
  })
})

describe('images des types : géométrie', () => {
  const cadre = { w: 80, h: 60 }

  it('ajuste l’image entière dans le cadre, sans la déformer', () => {
    assert.deepEqual(ajustement({ href: png, w: 320, h: 240 }, cadre), { w: 80, h: 60 })
    assert.deepEqual(ajustement({ href: png, w: 100, h: 100 }, cadre), { w: 60, h: 60 })
    assert.deepEqual(ajustement({ href: png, w: 400, h: 100 }, cadre), { w: 80, h: 20 })
    // Une petite image est agrandie jusqu'au cadre : c'est le plan qui fixe la taille.
    assert.deepEqual(ajustement({ href: png, w: 16, h: 16 }, cadre), { w: 60, h: 60 })
  })

  it('ajuste sur la partie utile quand l’image est rognée', () => {
    const image = { href: svg, w: 200, h: 200, vue: [50, 80, 100, 40] }
    assert.deepEqual(vueDe(image), [50, 80, 100, 40])
    assert.deepEqual(ajustement(image, cadre), { w: 80, h: 32 })
    assert.deepEqual(vueDe({ href: png, w: 30, h: 20 }), [0, 0, 30, 20])
  })

  it('dit de combien prolonger une liaison pour qu’elle rejoigne l’image', () => {
    // Image carrée : elle touche le haut et le bas du cadre, pas les côtés.
    assert.deepEqual(retraitsImage({ href: png, w: 100, h: 100 }, cadre), { horizontal: 10, vertical: 0 })
    // Image large et basse : elle touche les côtés, pas le haut ni le bas.
    assert.deepEqual(retraitsImage({ href: png, w: 400, h: 100 }, cadre), { horizontal: 0, vertical: 20 })
    assert.deepEqual(retraitsImage({ href: png, w: 320, h: 240 }, cadre), { horizontal: 0, vertical: 0 })
  })

  it('trouve ce qui se voit dans une image entourée de vide', () => {
    const largeur = 10
    const hauteur = 8
    const pixels = new Uint8ClampedArray(largeur * hauteur * 4)
    const allumer = (x, y, alpha = 255) => {
      pixels[(y * largeur + x) * 4 + 3] = alpha
    }
    assert.equal(cadreVisible(pixels, largeur, hauteur), null, 'image entièrement transparente')
    for (let x = 3; x <= 6; x += 1) for (let y = 2; y <= 4; y += 1) allumer(x, y)
    assert.deepEqual(cadreVisible(pixels, largeur, hauteur), { x: 3, y: 2, w: 4, h: 3 })
    // Une trace presque invisible, loin du dessin, n'agrandit pas le cadre.
    allumer(9, 7, 5)
    assert.deepEqual(cadreVisible(pixels, largeur, hauteur), { x: 3, y: 2, w: 4, h: 3 })
    allumer(9, 7, 200)
    assert.deepEqual(cadreVisible(pixels, largeur, hauteur), { x: 3, y: 2, w: 7, h: 6 })
  })

  it('lit la taille qu’annonce un SVG', () => {
    assert.deepEqual(tailleSvg(SVG), { w: 64, h: 48 })
    assert.deepEqual(tailleSvg('<svg width="120" height="90">'), { w: 120, h: 90 })
    assert.deepEqual(tailleSvg('<svg width="8.5in" height="11in" viewBox="0 0 612 792">'), { w: 612, h: 792 }, 'la viewBox d’abord')
    assert.deepEqual(tailleSvg("<svg viewBox='0,0,30.5,20'>"), { w: 30.5, h: 20 })
    assert.deepEqual(tailleSvg('<svg width="25mm" height="10mm">'), { w: 25, h: 10 })
    for (const texte of ['<svg>', '<svg width="100%" height="100%">', '<svg viewBox="0 0 0 10">', '<svg viewBox="0 0 -5 10">', '<html>', '']) {
      assert.equal(tailleSvg(texte), null, texte)
    }
  })
})

describe('images des types : nom de fichier et type', () => {
  const types = [
    { id: 'firewall', label: 'Pare-feu', aliases: ['fw', 'firewall nouvelle génération'] },
    { id: 'switch-access', label: 'Commutateur d’accès', aliases: ['switch', 'commutateur'] },
    { id: 'router', label: 'Routeur' },
    { id: 'core-switch', label: 'Switch cœur' },
  ]

  it('rapproche un nom de l’identifiant, du libellé ou d’un synonyme', () => {
    assert.equal(typeDuNom('firewall.png', types), 'firewall')
    assert.equal(typeDuNom('Pare-Feu.SVG', types), 'firewall')
    assert.equal(typeDuNom('pare feu', types), 'firewall')
    assert.equal(typeDuNom('Commutateur d’accès.jpeg', types), 'switch-access')
    assert.equal(typeDuNom('commutateur-d-acces.webp', types), 'switch-access')
    assert.equal(typeDuNom('switch.png', types), 'switch-access')
    assert.equal(typeDuNom('ROUTEUR', types), 'router')
    // « œ » ne se décompose pas comme un accent : les deux graphies désignent le même type.
    assert.equal(typeDuNom('Switch cœur.svg', types), 'core-switch')
    assert.equal(typeDuNom('switch coeur.png', types), 'core-switch')
  })

  it('ne devine pas : un nom inconnu ne désigne aucun type', () => {
    for (const nom of ['pare-feu-v2.png', 'route.png', 'image1.png', '.png', '']) assert.equal(typeDuNom(nom, types), null, nom)
  })
})

describe('images des types : lots', () => {
  it('un lot écrit se relit à l’identique', () => {
    const images = new Map([
      ['firewall', { href: png, w: 320, h: 240 }],
      ['router', { href: svg, w: 64, h: 48, vue: [8, 6, 40, 30] }],
    ])
    const relu = lireLot(JSON.parse(ecrireLot(images)))
    assert.equal(relu.ecartees, 0)
    assert.deepEqual([...relu.images], [...images])
  })

  it('écarte les entrées qui ne sont pas des images, et le dit', () => {
    const lot = lireLot({
      format: 'netschema-images-types',
      version: 1,
      images: {
        firewall: { href: png, w: 320, h: 240 },
        router: { href: 'https://exemple.test/routeur.png', w: 64, h: 48 },
        'pare feu': { href: png, w: 10, h: 10 },
        switch: 'commutateur.png',
        server: { href: svg, w: 64, h: 48, onload: 'alert(1)' },
      },
    })
    assert.deepEqual([...lot.images.keys()], ['firewall', 'server'])
    assert.deepEqual(lot.images.get('server'), { href: svg, w: 64, h: 48 }, 'rien de ce qui n’est pas attendu ne survit')
    assert.equal(lot.ecartees, 3)
  })

  it('une clé piégée ne touche pas aux objets de l’application', () => {
    const lot = lireLot(JSON.parse(`{"format":"netschema-images-types","images":{"__proto__":{"href":"${png}","w":1,"h":1},"constructor":{"href":"${png}","w":1,"h":1}}}`))
    assert.deepEqual([...lot.images.keys()], ['constructor'])
    assert.equal({}.href, undefined)
    assert.equal(Object.prototype.w, undefined)
  })

  it('borne le nombre d’images d’un lot', () => {
    const images = Object.fromEntries(Array.from({ length: IMAGES_MAX + 20 }, (_, i) => [`type-${i}`, { href: png, w: 10, h: 10 }]))
    const lot = lireLot({ format: 'netschema-images-types', images })
    assert.equal(lot.images.size, IMAGES_MAX)
    assert.equal(lot.ecartees, 20)
  })

  it('refuse un fichier qui n’est pas un lot d’images', () => {
    for (const brut of [null, [], 'lot', {}, { format: 'autre', images: {} }, { format: 'netschema-images-types' }, { id: 'perso', devices: [] }]) {
      assert.throws(() => lireLot(brut), /lot d’images/, JSON.stringify(brut))
    }
  })
})

describe('images des types : registre', () => {
  beforeEach(() => {
    poserStockage()
    oublierImages()
  })

  it('un type sans image n’en a pas', () => {
    assert.equal(imageDuType('firewall'), null)
    assert.equal(provenanceDuType('firewall'), null)
    assert.deepEqual(typesImages(), [])
  })

  it('l’image du poste se garde et se retrouve après rechargement', () => {
    assert.deepEqual(definirImage('firewall', { href: png, w: 320, h: 240 }), { ok: true })
    assert.deepEqual(imageDuType('firewall'), { href: png, w: 320, h: 240 })
    assert.equal(provenanceDuType('firewall'), 'poste')
    // Rechargement : la mémoire est vide, le stockage du navigateur fait foi.
    const stockage = globalThis.localStorage
    oublierImages()
    globalThis.localStorage = stockage
    assert.deepEqual(imageDuType('firewall'), { href: png, w: 320, h: 240 })
  })

  it('l’image du poste l’emporte sur celle de l’installation, qui revient quand on la retire', () => {
    reglerImagesInstallation(new Map([['firewall', { href: jpeg, w: 100, h: 80 }], ['router', { href: svg, w: 64, h: 48 }]]))
    assert.equal(imageDuType('firewall').href, jpeg)
    assert.equal(provenanceDuType('firewall'), 'installation')
    definirImage('firewall', { href: png, w: 320, h: 240 })
    assert.equal(imageDuType('firewall').href, png)
    assert.equal(provenanceDuType('firewall'), 'poste')
    assert.deepEqual(typesImages().sort((a, b) => a.type.localeCompare(b.type)), [
      { type: 'firewall', provenance: 'poste' },
      { type: 'router', provenance: 'installation' },
    ])
    retirerImage('firewall')
    assert.equal(imageDuType('firewall').href, jpeg)
    assert.equal(provenanceDuType('firewall'), 'installation')
  })

  it('refuse une image invalide ou une clé invalide, sans rien garder', () => {
    assert.equal(definirImage('firewall', { href: 'https://exemple.test/x.png', w: 10, h: 10 }).ok, false)
    assert.equal(definirImage('pare feu', { href: png, w: 10, h: 10 }).ok, false)
    assert.equal(imagesDuPoste().size, 0)
  })

  it('un contenu abîmé dans le navigateur ne casse rien', () => {
    for (const contenu of ['pas du json', '{"format":"autre"}', `{"format":"netschema-images-types","images":{"firewall":{"href":"javascript:alert(1)","w":1,"h":1}}}`]) {
      poserStockage().set('netschema:images-types', contenu)
      oublierImages()
      assert.equal(imageDuType('firewall'), null, contenu)
    }
  })

  it('navigateur plein : l’image n’est pas gardée, la précédente reste', () => {
    definirImage('firewall', { href: jpeg, w: 100, h: 80 })
    const contenu = poserStockage({ plein: true })
    const essai = definirImage('firewall', { href: png, w: 320, h: 240 })
    assert.equal(essai.ok, false)
    assert.match(essai.raison, /plus de place/)
    assert.equal(imageDuType('firewall').href, jpeg, 'l’ancienne image est toujours là')
    const nouveau = definirImage('router', { href: png, w: 320, h: 240 })
    assert.equal(nouveau.ok, false)
    assert.equal(imageDuType('router'), null)
    assert.equal(contenu.size, 0)
  })

  it('un lot importé s’ajoute au poste et remplace les images des mêmes types', () => {
    definirImage('firewall', { href: jpeg, w: 100, h: 80 })
    definirImage('switch', { href: jpeg, w: 100, h: 80 })
    const lot = lireLot({ format: 'netschema-images-types', images: { firewall: { href: png, w: 320, h: 240 }, router: { href: svg, w: 64, h: 48 } } })
    assert.deepEqual(ajouterLot(lot.images), { ok: true, ajoutees: 2 })
    assert.equal(imageDuType('firewall').href, png)
    assert.equal(imageDuType('router').href, svg)
    assert.equal(imageDuType('switch').href, jpeg, 'les autres images du poste restent')
  })

  it('un lot que le navigateur ne peut pas garder ne laisse rien derrière lui', () => {
    definirImage('firewall', { href: jpeg, w: 100, h: 80 })
    poserStockage({ plein: true })
    const essai = ajouterLot(new Map([['firewall', { href: png, w: 320, h: 240 }], ['router', { href: svg, w: 64, h: 48 }]]))
    assert.equal(essai.ok, false)
    assert.equal(imageDuType('firewall').href, jpeg)
    assert.equal(imageDuType('router'), null)
  })

  it('les images de l’installation sont contrôlées comme les autres', () => {
    reglerImagesInstallation(new Map([['firewall', { href: 'https://exemple.test/x.png', w: 10, h: 10 }], ['pare feu', { href: png, w: 10, h: 10 }], ['router', { href: png, w: 10, h: 10 }]]))
    assert.deepEqual(typesImages(), [{ type: 'router', provenance: 'installation' }])
  })
})
