import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FONDS, FOND_PAR_DEFAUT, lireFond, pasDuMotif, recetteFond } from '../../src/lib/fonds.ts'

describe('fonds du plan', () => {
  it('propose au moins cinq fonds, tous distincts, et un fond par défaut qui existe', () => {
    assert.ok(FONDS.length >= 5)
    assert.equal(new Set(FONDS.map((f) => f.id)).size, FONDS.length)
    assert.equal(recetteFond(FOND_PAR_DEFAUT).id, FOND_PAR_DEFAUT)
  })

  it('ne retient qu’un fond connu', () => {
    assert.equal(lireFond('papier'), 'papier')
    assert.equal(lireFond('javascript:alert(1)'), null)
    assert.equal(lireFond(undefined), null)
  })

  it('garde un motif lisible en dézoomant, aligné sur la grille', () => {
    assert.equal(pasDuMotif(20), 20)
    // À 24 % de zoom, une grille de 20 donne 4,8 px : le motif passe à 19,2 px, soit 4 carreaux.
    assert.ok(Math.abs(pasDuMotif(4.8) - 19.2) < 1e-9)
    for (const pas of [0.7, 3, 9, 15.9]) {
      const motif = pasDuMotif(pas)
      assert.ok(motif >= 16 && motif < 32)
      assert.ok(Number.isInteger(Math.log2(motif / pas)))
    }
    assert.equal(pasDuMotif(0), 16)
  })
})
