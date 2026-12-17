import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * Le relevé SNMP vu de l'API : qui règle, qui lance, et ce qui ne sort jamais du serveur.
 *
 * Le vrai serveur tourne sur un dossier jetable ; quand `snmpd` est installé, un vrai agent
 * lui répond, et le relevé est mené de bout en bout.
 */

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dataDir = mkdtempSync(resolve(tmpdir(), 'netschema-releve-'))
const PASSWORD = 'Motdepasse-2026!'
const SECRET = 'SecretDuParc-v3!'
const PORT_SNMP = 16163
const base = 'http://127.0.0.1:8124'
const agentPresent = spawnSync('snmpd', ['-v']).status !== null
let server
let agent

function makeClient() {
  const jar = new Map()
  return {
    async call(path, options = {}) {
      const headers = {}
      if (options.body) headers['Content-Type'] = 'application/json'
      if (jar.size > 0) headers.Cookie = [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
      if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = jar.get('netschema_csrf') ?? ''
      const response = await fetch(`${base}${path}`, { method: options.method ?? 'GET', headers, body: options.body ? JSON.stringify(options.body) : undefined })
      for (const raw of response.headers.getSetCookie?.() ?? []) {
        const [pair] = raw.split(';')
        const i = pair.indexOf('=')
        if (pair.slice(i + 1) === '') jar.delete(pair.slice(0, i))
        else jar.set(pair.slice(0, i), pair.slice(i + 1))
      }
      const text = await response.text()
      return { status: response.status, body: text ? JSON.parse(text) : null }
    },
  }
}

async function connecte(username) {
  const client = makeClient()
  await client.call('/api/session') // pose le jeton anti-CSRF, comme le fait l'application
  const login = await client.call('/api/login', { method: 'POST', body: { username, password: PASSWORD } })
  assert.equal(login.status, 200)
  return client
}

before(async () => {
  for (const [nom, role] of [['chef', 'admin'], ['dessin', 'editeur'], ['autre', 'editeur'], ['invite', 'lecteur']]) {
    execFileSync(process.execPath, ['tools/netschema-user.mjs', 'add', nom, '--role', role, '--password', PASSWORD], { cwd: packageRoot, env: { ...process.env, NETSCHEMA_DATA_DIR: dataDir } })
  }
  if (agentPresent) {
    const conf = resolve(dataDir, 'snmpd.conf')
    writeFileSync(conf, [`agentaddress udp:127.0.0.1:${PORT_SNMP}`, `createUser releve SHA-256 "${SECRET}" AES "${SECRET}"`, 'rouser releve priv', 'sysName banc-api', ''].join('\n'))
    agent = spawn('snmpd', ['-f', '-Lo', '-C', '-c', conf, `--persistentDir=${resolve(dataDir, 'var')}`], { stdio: 'ignore' })
  }
  server = spawn(process.execPath, ['dist/index.js'], {
    cwd: packageRoot,
    env: { ...process.env, NETSCHEMA_DATA_DIR: dataDir, NETSCHEMA_HOST: '127.0.0.1', NETSCHEMA_PORT: '8124', NETSCHEMA_WEB_DIR: resolve(dataDir, 'aucune'), NETSCHEMA_LOGIN_ATTEMPTS: '500', NETSCHEMA_SNMP_PORT: String(PORT_SNMP) },
    stdio: 'ignore',
  })
  for (let i = 0; i < 50; i += 1) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return
    } catch { /* pas encore prêt */ }
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('Le serveur de test n’a pas démarré.')
})

after(() => {
  server?.kill()
  agent?.kill()
  rmSync(dataDir, { recursive: true, force: true })
})

const REGLAGES = {
  perimetre: ['127.0.0.1'],
  acces: [{ nom: 'SNMPv3 du parc', version: '3', utilisateur: 'releve', authAlgo: 'sha256', authSecret: SECRET, chiffrementSecret: SECRET }],
}

describe('réglages du relevé, par l\'API', () => {
  it('rien n\'est accessible sans séance, ni à un lecteur', async () => {
    assert.equal((await makeClient().call('/api/snmp/reglages')).status, 401)
    const invite = await connecte('invite')
    assert.equal((await invite.call('/api/snmp/reglages')).status, 403)
    assert.equal((await invite.call('/api/releves', { method: 'POST', body: { departs: ['127.0.0.1'] } })).status, 403)
  })

  it('un éditeur ne lance rien tant que rien n\'est réglé, et ne règle rien lui-même', async () => {
    const dessin = await connecte('dessin')
    const sans = await dessin.call('/api/releves', { method: 'POST', body: { departs: ['127.0.0.1'], seuil: 1 } })
    assert.equal(sans.status, 400)
    assert.match(sans.body.error, /périmètre/)
    assert.equal((await dessin.call('/api/snmp/reglages', { method: 'PUT', body: REGLAGES })).status, 403)
  })

  it('l\'administrateur règle ; aucun secret ne revient, ni dans la réponse ni au journal', async () => {
    const chef = await connecte('chef')
    const pose = await chef.call('/api/snmp/reglages', { method: 'PUT', body: REGLAGES })
    assert.equal(pose.status, 200)
    assert.deepEqual(pose.body.perimetre, ['127.0.0.1/32'])
    assert.equal(pose.body.acces[0].niveau, 'authentifié et chiffré')
    const dessin = await connecte('dessin')
    const vu = await dessin.call('/api/snmp/reglages')
    assert.equal(vu.status, 200)
    assert.ok(!JSON.stringify([pose.body, vu.body]).includes(SECRET))
    const journal = readFileSync(resolve(dataDir, 'audit.log'), 'utf8')
    assert.ok(journal.includes('snmp-reglages') && !journal.includes(SECRET))
  })

  it('refuse un départ hors du périmètre, ou qui n\'est pas une adresse', async () => {
    const dessin = await connecte('dessin')
    for (const depart of ['10.0.0.1', 'serveur.example', '127.0.0.1; rm', '::1']) {
      const r = await dessin.call('/api/releves', { method: 'POST', body: { departs: [depart], seuil: 1 } })
      assert.equal(r.status, 400, depart)
    }
    assert.equal((await dessin.call('/api/releves', { method: 'POST', body: { departs: [], seuil: 1 } })).status, 400)
  })
})

describe('relevé de bout en bout', { skip: !agentPresent && 'snmpd absent de ce poste' }, () => {
  it('lance, suit et lit le relevé ; un autre éditeur ne le voit pas', async () => {
    const dessin = await connecte('dessin')
    const lance = await dessin.call('/api/releves', { method: 'POST', body: { departs: ['127.0.0.1'], seuil: 1 } })
    assert.equal(lance.status, 202)
    let etat
    for (let i = 0; i < 100; i += 1) {
      etat = (await dessin.call(`/api/releves/${lance.body.id}`)).body
      if (etat.etat !== 'cours') break
      await new Promise((done) => setTimeout(done, 100))
    }
    assert.equal(etat.etat, 'fini')
    assert.equal(etat.lignes.length, 1)
    const [ligne] = etat.lignes
    assert.deepEqual([ligne.etat, ligne.nom, ligne.acces, ligne.trouvePar], ['lu', 'banc-api', 'SNMPv3 du parc', 'départ'])
    assert.ok(ligne.equipement.interfaces.some((i) => i.nom === 'lo'))
    assert.ok(!JSON.stringify(etat).includes(SECRET))

    const autre = await connecte('autre')
    assert.equal((await autre.call(`/api/releves/${lance.body.id}`)).status, 404)
    assert.equal((await (await connecte('chef')).call(`/api/releves/${lance.body.id}`)).status, 200)
    assert.match(readFileSync(resolve(dataDir, 'audit.log'), 'utf8'), /releve-lance/)
  })
})
