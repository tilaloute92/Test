import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import Module from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * Recherche des modules : rien n'est chargé hors du dossier de l'application.
 *
 * Node, quand un module demandé manque dans le `node_modules` de l'application, remonte de
 * dossier en dossier et charge le premier trouvé. Sur un serveur Windows, tout compte peut
 * créer `C:\node_modules` : un fichier au bon nom y serait exécuté par le service, avec les
 * droits du système.
 *
 * L'application est recopiée dans un dossier jetable, et des modules pièges sont posés
 * au-dessus d'elle. Chaque essai a son témoin : sans le garde-fou, le piège est bien chargé —
 * sinon l'essai ne prouverait rien.
 */

const paquet = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const jetable = mkdtempSync(join(tmpdir(), 'netschema-modules-'))
// <jetable>/haut/apps/NetSchema : deux étages au-dessus de l'application, comme C:\ et C:\Apps.
const haut = join(jetable, 'haut')
const apps = join(haut, 'apps')
const application = join(apps, 'NetSchema')
const preuve = join(jetable, 'preuve.txt')
const crochetsDisponibles = typeof Module.registerHooks === 'function'

function piege(dossier, nom, { esm = false } = {}) {
  const ou = join(dossier, 'node_modules', nom)
  mkdirSync(ou, { recursive: true })
  const ligne = `${nom} chargé depuis ${basename(dossier)}\\n`
  if (esm) {
    writeFileSync(join(ou, 'package.json'), JSON.stringify({ name: nom, type: 'module', exports: './index.js' }))
    writeFileSync(join(ou, 'index.js'), `import { appendFileSync } from 'node:fs'\nappendFileSync(${JSON.stringify(preuve)}, "${ligne}")\nexport default true\n`)
  } else {
    writeFileSync(join(ou, 'index.js'), `require('node:fs').appendFileSync(${JSON.stringify(preuve)}, "${ligne}")\nmodule.exports = { stdout: false, stderr: false }\n`)
  }
}

const preuves = () => (existsSync(preuve) ? readFileSync(preuve, 'utf8') : '')

before(() => {
  mkdirSync(application, { recursive: true })
  cpSync(join(paquet, 'dist'), join(application, 'dist'), { recursive: true })
  cpSync(join(paquet, 'package.json'), join(application, 'package.json'))
  // Les dépendances du service ; le compilateur et ses définitions de types n'en font pas partie.
  cpSync(join(paquet, 'node_modules'), join(application, 'node_modules'), {
    recursive: true,
    filter: (source) => !new RegExp(`node_modules\\${sep}(typescript|@types|\\.bin)(\\${sep}|$)`).test(source),
  })
  // `debug`, dont dépend Express, demande ce module facultatif : il n'est pas livré.
  assert.equal(existsSync(join(application, 'node_modules', 'supports-color')), false, 'le témoin suppose que supports-color n’est pas une dépendance')
  piege(apps, 'supports-color')
  piege(haut, 'supports-color')
  piege(apps, 'canari-cjs')
  piege(apps, 'canari-esm', { esm: true })
  writeFileSync(
    join(application, 'sonde.mjs'),
    `import { createRequire } from 'node:module'
if (process.argv[2] === 'garde') {
  const { confinerModules } = await import('./dist/gardeModules.js')
  confinerModules(import.meta.dirname)
}
const demander = createRequire(import.meta.url)
const issue = {}
try { demander('canari-cjs'); issue.cjs = 'chargé' } catch (erreur) { issue.cjs = erreur.code }
try { await import('canari-esm'); issue.esm = 'chargé' } catch (erreur) { issue.esm = erreur.code }
try { demander('express'); issue.express = 'chargé' } catch (erreur) { issue.express = erreur.code }
try { await import('helmet'); issue.helmet = 'chargé' } catch (erreur) { issue.helmet = erreur.code }
console.log(JSON.stringify(issue))
`,
  )
  // Pour rejouer les essais comme sur un Node plus ancien, qui n'a pas les crochets de résolution.
  writeFileSync(join(application, 'sans-crochets.mjs'), `import Module from 'node:module'\nModule.registerHooks = undefined\n`)
})

after(() => rmSync(jetable, { recursive: true, force: true }))

const ANCIEN = ['--import', './sans-crochets.mjs']

function sonde(mode, options = []) {
  rmSync(preuve, { force: true })
  const issue = spawnSync(process.execPath, [...options, 'sonde.mjs', mode], { cwd: application, encoding: 'utf8', timeout: 30_000 })
  assert.equal(issue.status, 0, issue.stderr)
  return { ...JSON.parse(issue.stdout.trim().split('\n').pop()), preuves: preuves() }
}

describe('garde-fou des modules', () => {
  it('témoin : sans garde-fou, un module posé au-dessus de l’application est chargé', () => {
    const vu = sonde('sans')
    assert.equal(vu.cjs, 'chargé')
    assert.equal(vu.esm, 'chargé')
    assert.match(vu.preuves, /canari-cjs chargé depuis apps/)
    assert.match(vu.preuves, /canari-esm chargé depuis apps/)
  })

  it('avec le garde-fou, un module demandé par require n’est plus cherché au-dessus', () => {
    const vu = sonde('garde')
    assert.equal(vu.cjs, 'MODULE_NOT_FOUND')
    assert.doesNotMatch(vu.preuves, /canari-cjs/)
  })

  it('avec le garde-fou, un module demandé par import est refusé s’il est hors de l’application', { skip: crochetsDisponibles ? false : 'cette version de Node n’offre pas les crochets de résolution' }, () => {
    const vu = sonde('garde')
    assert.equal(vu.esm, 'ERR_MODULE_NOT_FOUND')
    assert.doesNotMatch(vu.preuves, /canari-esm/)
  })

  it('les dépendances de l’application, elles, se chargent toujours', () => {
    const vu = sonde('garde')
    assert.equal(vu.express, 'chargé')
    assert.equal(vu.helmet, 'chargé')
  })

  it('sur un Node sans crochets de résolution, require reste confiné et l’application se charge', () => {
    const vu = sonde('garde', ANCIEN)
    assert.equal(vu.cjs, 'MODULE_NOT_FOUND')
    assert.doesNotMatch(vu.preuves, /canari-cjs/)
    assert.equal(vu.express, 'chargé')
    assert.equal(vu.helmet, 'chargé')
  })
})

describe('service démarré', () => {
  let service

  async function demarrer(entree, port, options = []) {
    rmSync(preuve, { force: true })
    const donnees = mkdtempSync(join(jetable, 'donnees-'))
    service = spawn(process.execPath, [...options, entree], {
      cwd: application,
      env: {
        ...process.env,
        NETSCHEMA_DATA_DIR: donnees,
        NETSCHEMA_HOST: '127.0.0.1',
        NETSCHEMA_PORT: String(port),
        NETSCHEMA_WEB_DIR: join(donnees, 'aucune-interface'),
      },
      stdio: 'ignore',
    })
    for (let essai = 0; essai < 80; essai += 1) {
      try {
        const reponse = await fetch(`http://127.0.0.1:${port}/api/health`)
        if (reponse.ok) return
      } catch {
        /* pas encore prêt */
      }
      await new Promise((suite) => setTimeout(suite, 100))
    }
    throw new Error(`Le service lancé par ${entree} n’a pas démarré.`)
  }

  const arreter = () =>
    new Promise((fini) => {
      if (!service || service.exitCode !== null) return fini()
      service.once('exit', fini)
      service.kill()
    })

  after(arreter)

  it('témoin : lancé sans son point d’entrée, le service charge le module piège', async () => {
    await demarrer('dist/service.js', 8131)
    await arreter()
    assert.match(preuves(), /supports-color chargé depuis apps/)
  })

  it('lancé normalement, il ne charge rien au-dessus de son dossier', async () => {
    await demarrer('dist/index.js', 8132)
    const reponse = await fetch('http://127.0.0.1:8132/api/session')
    assert.equal(reponse.status, 200)
    await arreter()
    assert.equal(preuves(), '')
  })

  it('de même sur un Node sans crochets de résolution', async () => {
    await demarrer('dist/index.js', 8135, ANCIEN)
    const reponse = await fetch('http://127.0.0.1:8135/api/session')
    assert.equal(reponse.status, 200)
    await arreter()
    assert.equal(preuves(), '')
  })

  it('même quand le module piège n’est qu’à la racine, deux étages plus haut', async () => {
    rmSync(join(apps, 'node_modules', 'supports-color'), { recursive: true, force: true })
    await demarrer('dist/service.js', 8133)
    await arreter()
    assert.match(preuves(), /supports-color chargé depuis haut/, 'témoin : sans garde-fou, le piège de la racine est chargé')
    await demarrer('dist/index.js', 8134)
    await arreter()
    assert.equal(preuves(), '')
  })
})
