import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

/**
 * La nouvelle interface est une proposition : on y entre, on en sort, sans rien perdre.
 *
 * Ce qui se vérifie sans écran, c'est la règle du jeu — le même document sous les deux
 * interfaces, l'accueil et la fiche qui n'existent que dans la nouvelle, et la voix qui sait
 * dans laquelle elle se trouve.
 */

const { useDiagram } = await import('../../src/store/useDiagram.ts')
const magasin = () => useDiagram.getState()
const dire = (phrase) => magasin().runVoiceCommand(phrase)

beforeEach(() => {
  magasin().setInterfaceUi('classique')
  magasin().newDiagram()
  magasin().addNode('core-switch', 0, 0, { name: 'SW-CORE-01' })
  magasin().setAppView('diagram')
})

describe('passer d’une interface à l’autre', () => {
  it('l’interface classique reste celle par défaut', async () => {
    // Hors navigateur, rien ne demande la nouvelle : ni adresse, ni choix mémorisé.
    const frais = await import('../../src/store/useDiagram.ts?interface-defaut')
    assert.equal(frais.useDiagram.getState().interfaceUi, 'classique')
    assert.equal(frais.useDiagram.getState().appView, 'diagram')
  })

  it('la nouvelle ouvre sur l’accueil', () => {
    magasin().setInterfaceUi('nouvelle')
    assert.equal(magasin().interfaceUi, 'nouvelle')
    assert.equal(magasin().appView, 'home')
  })

  it('en revenant à la classique depuis l’accueil, on retrouve le schéma', () => {
    magasin().setInterfaceUi('nouvelle')
    magasin().setInterfaceUi('classique')
    assert.equal(magasin().appView, 'diagram')
  })

  it('en revenant depuis un autre module, on y reste', () => {
    magasin().setInterfaceUi('nouvelle')
    magasin().setAppView('inventory')
    magasin().setInterfaceUi('classique')
    assert.equal(magasin().appView, 'inventory')
  })

  it('le document est le même des deux côtés', () => {
    const avant = JSON.stringify(magasin().diagram)
    magasin().setInterfaceUi('nouvelle')
    magasin().setInterfaceUi('classique')
    assert.equal(JSON.stringify(magasin().diagram), avant)
    assert.equal(magasin().past.length > 0, true, 'l’historique d’annulation n’est pas vidé')
  })

  it('une fiche ouverte se referme en changeant d’interface', () => {
    magasin().setInterfaceUi('nouvelle')
    magasin().ouvrirFiche(magasin().diagram.nodes[0].id)
    assert.deepEqual(magasin().ficheOuverte, { id: magasin().diagram.nodes[0].id, page: 0 })
    magasin().setInterfaceUi('classique')
    assert.equal(magasin().ficheOuverte, null)
  })
})

describe('la voix sait dans quelle interface elle se trouve', () => {
  it('« ouvre la fiche de … » ouvre la fiche dans la nouvelle', () => {
    magasin().setInterfaceUi('nouvelle')
    const r = dire('ouvre la fiche de SW-CORE-01')
    assert.equal(r.ok, true, r.message)
    assert.equal(magasin().ficheOuverte?.id, magasin().diagram.nodes[0].id)
  })

  it('et mène à l’inspecteur dans la classique, qui n’a pas de fiche', () => {
    const r = dire('ouvre la fiche de SW-CORE-01')
    assert.equal(r.ok, true, r.message)
    assert.equal(magasin().ficheOuverte, null)
    assert.deepEqual(magasin().selectedNodes, [magasin().diagram.nodes[0].id])
    assert.match(r.message, /inspecteur/)
  })

  it('une fiche d’équipement inconnu est refusée', () => {
    magasin().setInterfaceUi('nouvelle')
    assert.equal(dire('ouvre la fiche de ZZ-99').ok, false)
    assert.equal(magasin().ficheOuverte, null)
  })

  it('« ouvre l’accueil » y mène dans la nouvelle', () => {
    magasin().setInterfaceUi('nouvelle')
    magasin().setAppView('diagram')
    assert.equal(dire('ouvre l’accueil').ok, true)
    assert.equal(magasin().appView, 'home')
    magasin().setAppView('diagram')
    assert.equal(dire('tableau de bord').ok, true)
    assert.equal(magasin().appView, 'home')
  })

  it('et dit où il se trouve dans la classique, sans changer d’interface', () => {
    const r = dire('ouvre l’accueil')
    assert.equal(r.ok, false)
    assert.match(r.message, /nouvelle interface/)
    assert.equal(magasin().interfaceUi, 'classique')
    assert.equal(magasin().appView, 'diagram')
  })

  it('les autres modules s’ouvrent pareil des deux côtés', () => {
    for (const ui of ['classique', 'nouvelle']) {
      magasin().setInterfaceUi(ui)
      assert.equal(dire('ouvre l’inventaire').ok, true)
      assert.equal(magasin().appView, 'inventory', ui)
    }
  })
})

describe('cadrage demandé pendant que le plan est masqué', () => {
  it('se rejoue quand le plan se mesure, à sa vraie taille', () => {
    const s = () => useDiagram.getState()
    s().setInterfaceUi('nouvelle')
    s().setCanvasSize(1200, 800)
    assert.equal(s().appView, 'home')
    // Depuis l'accueil : le schéma est posé sur une page libre, cadré sur la dernière taille connue.
    s().addPage('Essai')
    s().poserArchitecture('agence')
    const avant = s().view.zoom
    // Le plan s'affiche et se mesure : plus étroit que la taille supposée.
    s().setAppView('diagram')
    s().setCanvasSize(700, 600)
    assert.ok(s().view.zoom < avant, `zoom ${avant} → ${s().view.zoom}`)
    // Une fois le plan à l'écran, le redimensionner ne recadre plus de lui-même.
    const cadre = s().view.zoom
    s().setCanvasSize(1400, 900)
    assert.equal(s().view.zoom, cadre)
    s().setInterfaceUi('classique')
  })

  it('ne touche pas à la vue d’une autre page que celle demandée', () => {
    const s = () => useDiagram.getState()
    s().setInterfaceUi('nouvelle')
    s().setCanvasSize(1200, 800)
    s().addPage('Seconde')
    s().poserArchitecture('agence')
    // On repart sur la première page, dont la vue est celle qu'on y a laissée.
    s().selectPage(0)
    const laissee = { ...s().view }
    s().setAppView('diagram')
    s().setCanvasSize(700, 600)
    assert.deepEqual(s().view, laissee)
    s().setInterfaceUi('classique')
  })
})
