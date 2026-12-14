import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHmac, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * Essais de sécurité.
 *
 * Chacun rejoue une attaque qui a réussi contre une version antérieure du serveur, relevée
 * lors de l'audit : il passe quand l'attaque échoue. Comme pour les essais de l'API, c'est le
 * vrai serveur qui tourne, sur un dossier jetable, et l'on parle HTTP.
 */

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dataDir = mkdtempSync(resolve(tmpdir(), 'netschema-securite-'))
const PASSWORD = 'Motdepasse-2026!'
const BLOCAGE = 5
const MAX_SCHEMAS = 4
const env = {
  ...process.env,
  NETSCHEMA_DATA_DIR: dataDir,
  NETSCHEMA_HOST: '127.0.0.1',
  NETSCHEMA_PORT: '8126',
  NETSCHEMA_WEB_DIR: resolve(dataDir, 'aucune-interface'),
  // La limite par adresse est relevée : c'est le blocage par compte qu'on éprouve ici.
  NETSCHEMA_LOGIN_ATTEMPTS: '2000',
  NETSCHEMA_LOCK_AFTER_FAILURES: String(BLOCAGE),
  NETSCHEMA_MAX_DIAGRAMS: String(MAX_SCHEMAS),
}
const base = 'http://127.0.0.1:8126'
const REFUS = 'Identifiant ou mot de passe incorrect.'

let server

const cli = (...args) => execFileSync(process.execPath, ['tools/netschema-user.mjs', ...args], { cwd: packageRoot, env })
const comptes = () => JSON.parse(readFileSync(resolve(dataDir, 'users.json'), 'utf8'))
const journal = () =>
  readdirSync(dataDir)
    .filter((nom) => nom.startsWith('audit.log'))
    .map((nom) => readFileSync(resolve(dataDir, nom), 'utf8'))
    .join('\n')

/** Client HTTP qui garde les cookies, comme un navigateur. */
function makeClient() {
  const jar = new Map()
  return {
    jar,
    async call(path, options = {}) {
      const headers = { ...(options.headers ?? {}) }
      if (options.body) headers['Content-Type'] = 'application/json'
      if (jar.size > 0) headers.Cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
      if (options.method && !['GET', 'HEAD'].includes(options.method)) headers['X-CSRF-Token'] = jar.get('netschema_csrf') ?? ''
      const response = await fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      })
      for (const raw of response.headers.getSetCookie?.() ?? []) {
        const [pair] = raw.split(';')
        const index = pair.indexOf('=')
        if (pair.slice(index + 1) === '') jar.delete(pair.slice(0, index))
        else jar.set(pair.slice(0, index), pair.slice(index + 1))
      }
      const text = await response.text()
      return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null }
    },
  }
}

/** Client déjà connecté. */
async function connecte(username, password = PASSWORD) {
  const client = makeClient()
  await client.call('/api/session')
  const login = await client.call('/api/login', { method: 'POST', body: { username, password } })
  assert.equal(login.status, 200, `connexion de ${username} : ${login.body?.error}`)
  return client
}

/** Client prêt à tenter une connexion (jeton anti-CSRF obtenu). */
async function anonyme() {
  const client = makeClient()
  await client.call('/api/session')
  return client
}

const tenter = (client, username, password) => client.call('/api/login', { method: 'POST', body: { username, password } })

before(async () => {
  cli('add', 'chef', '--role', 'admin', '--password', PASSWORD)
  cli('add', 'invite', '--role', 'lecteur', '--password', PASSWORD)
  for (const nom of ['cible', 'ancien', 'serie', 'temoin', 'migre', 'reinit']) cli('add', nom, '--role', 'editeur', '--password', PASSWORD)
  cli('disable', 'ancien')

  // Un compte dont l'empreinte date d'avant le durcissement (N=16384, p=1).
  const sel = randomBytes(16)
  const cle = scryptSync(PASSWORD.normalize('NFKC'), sel, 64, { N: 16384, r: 8, p: 1 })
  const liste = comptes()
  liste.find((compte) => compte.username === 'migre').password = ['scrypt', 16384, 8, 1, sel.toString('base64'), cle.toString('base64')].join('$')
  writeFileSync(resolve(dataDir, 'users.json'), JSON.stringify(liste, null, 2))

  server = spawn(process.execPath, ['dist/index.js'], { cwd: packageRoot, env, stdio: 'ignore' })
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return
    } catch {
      /* pas encore prêt */
    }
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('Le serveur de test n’a pas démarré.')
})

after(() => {
  server?.kill()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('essais de mots de passe', () => {
  it('ne laisse pas des essais simultanés dépasser le seuil de blocage', async () => {
    // Quarante essais lancés ensemble lisaient tous le même compteur d'échecs avant qu'aucun
    // ne l'ait écrit : aucun ne déclenchait le blocage, et tous étaient réellement essayés.
    const client = await anonyme()
    const reponses = await Promise.all(Array.from({ length: 40 }, (_, i) => tenter(client, 'cible', `Mauvais-essai-${i}`)))
    const essayes = reponses.filter((r) => r.body.error === REFUS).length
    const bloques = reponses.filter((r) => /bloqué/.test(r.body.error)).length
    assert.ok(essayes < BLOCAGE, `${essayes} mots de passe essayés pour un seuil de ${BLOCAGE}`)
    assert.equal(essayes + bloques, 40)
    // Le compte est bien bloqué : même le bon mot de passe n'entre plus.
    const bon = await tenter(client, 'cible', PASSWORD)
    assert.equal(bon.status, 401)
    assert.match(bon.body.error, /bloqué/)
  })

  it('bloque de la même façon un identifiant qui n’existe pas', async () => {
    // Sinon le blocage lui-même désignerait les comptes réels : seuls eux se bloqueraient.
    const client = await anonyme()
    const reels = []
    const inventes = []
    for (let i = 0; i < BLOCAGE + 1; i += 1) {
      reels.push((await tenter(client, 'serie', `Mauvais-essai-${i}`)).body.error)
      inventes.push((await tenter(client, 'nexistepas', `Mauvais-essai-${i}`)).body.error)
    }
    assert.deepEqual(inventes, reels)
    assert.match(inventes.at(-1), /bloqué/)
  })

  it('ne dit pas qu’un compte est désactivé à qui n’a pas son mot de passe', async () => {
    const client = await anonyme()
    const sans = await tenter(client, 'ancien', 'Mauvais-essai-1')
    assert.equal(sans.status, 401)
    assert.equal(sans.body.error, REFUS)
    // Le titulaire, lui, apprend pourquoi il n'entre plus.
    const avec = await tenter(client, 'ancien', PASSWORD)
    assert.equal(avec.status, 401)
    assert.equal(avec.body.error, 'Compte désactivé.')
  })

  it('met autant de temps à refuser une empreinte ancienne qu’un identifiant inconnu', async () => {
    // Une empreinte d'avant le durcissement se vérifie six fois plus vite : sans complément,
    // le temps de réponse suffisait à dire quels comptes existent. Mesure large, pour ne pas
    // dépendre de la charge de la machine : on écarte seulement l'écart d'origine (1 à 6).
    const client = await anonyme()
    const mesurer = async (username, password) => {
      const debut = performance.now()
      await tenter(client, username, password)
      return performance.now() - debut
    }
    await mesurer('echauffement', 'Mauvais-essai-0')
    const inconnu = Math.min(await mesurer('inconnu-a', 'Mauvais-essai-1'), await mesurer('inconnu-b', 'Mauvais-essai-1'))
    const ancienne = Math.min(await mesurer('migre', 'Mauvais-essai-1'), await mesurer('migre', 'Mauvais-essai-2'))
    assert.ok(ancienne > inconnu * 0.5, `empreinte ancienne refusée en ${Math.round(ancienne)} ms, identifiant inconnu en ${Math.round(inconnu)} ms`)
  })

  it('recalcule une empreinte ancienne à la première connexion réussie', async () => {
    const avant = comptes().find((compte) => compte.username === 'migre').password
    assert.match(avant, /^scrypt\$16384\$8\$1\$/)
    const client = await connecte('migre')
    const apres = comptes().find((compte) => compte.username === 'migre').password
    assert.match(apres, /^scrypt\$32768\$8\$3\$/)
    // La séance ouverte n'est pas coupée par le recalcul, et le mot de passe reste le même.
    assert.equal((await client.call('/api/diagrams')).status, 200)
    await connecte('migre')
  })
})

describe('journal d’audit', () => {
  it('ne recopie ni une saisie démesurée ni un identifiant inconnu', async () => {
    const client = await anonyme()
    const avant = statSync(resolve(dataDir, 'audit.log')).size
    for (let i = 0; i < 3; i += 1) {
      const reponse = await tenter(client, 'A'.repeat(2 * 1024 * 1024), 'x')
      assert.equal(reponse.status, 401)
      assert.equal(reponse.body.error, REFUS)
    }
    // Un mot de passe tapé dans le champ identifiant ne doit pas finir en clair au journal.
    await tenter(client, 'MonVraiMotDePasse-2026!', 'chef')
    assert.ok(statSync(resolve(dataDir, 'audit.log')).size - avant < 2000, 'le journal a grossi démesurément')
    assert.equal(existsSync(resolve(dataDir, 'audit.log.1')), false, 'le journal a tourné')
    const texte = journal()
    assert.equal(texte.includes('MonVraiMotDePasse-2026!'), false)
    assert.equal(texte.includes('AAAAAAAAAAAAAAAAAAAA'), false)
    assert.match(texte, /\(compte inconnu\)/)
    assert.match(texte, /\(saisie hors norme\)/)
  })

  it('coupe toute valeur trop longue, d’où qu’elle vienne', async () => {
    const { AuditLog } = await import('../../dist/store/audit.js')
    const dossier = mkdtempSync(resolve(tmpdir(), 'netschema-journal-'))
    try {
      new AuditLog(dossier).write('schema-cree', { title: 'T'.repeat(5000), username: 'chef', nodes: 12 })
      const ligne = JSON.parse(readFileSync(resolve(dossier, 'audit.log'), 'utf8').trim())
      assert.ok(ligne.title.length <= 201)
      assert.equal(ligne.username, 'chef')
      assert.equal(ligne.nodes, 12)
    } finally {
      rmSync(dossier, { recursive: true, force: true })
    }
  })
})

describe('séances', () => {
  it('refuse un cookie rejoué après la déconnexion', async () => {
    const chef = await connecte('chef')
    const copie = [...chef.jar].map(([name, value]) => `${name}=${value}`).join('; ')
    assert.equal((await fetch(`${base}/api/users`, { headers: { Cookie: copie } })).status, 200)
    await chef.call('/api/logout', { method: 'POST' })
    assert.equal((await fetch(`${base}/api/users`, { headers: { Cookie: copie } })).status, 401)
    // Les autres séances du même compte ne sont pas touchées.
    const autre = await connecte('chef')
    assert.equal((await autre.call('/api/users')).status, 200)
  })

  it('garde les séances fermées d’un redémarrage à l’autre', async () => {
    const { Revocations } = await import('../../dist/store/revocations.js')
    const dossier = mkdtempSync(resolve(tmpdir(), 'netschema-seances-'))
    try {
      const registre = new Revocations(dossier)
      registre.revoke('seance-fermee-1', Date.now() + 60_000)
      registre.revoke('seance-expiree', Date.now() - 1)
      const relu = new Revocations(dossier)
      assert.equal(relu.has('seance-fermee-1'), true)
      // Une séance expirée n'a plus besoin d'être retenue : son cookie ne vaut déjà plus rien.
      assert.equal(relu.has('seance-expiree'), false)
      assert.equal(relu.has('jamais-vue'), false)
    } finally {
      rmSync(dossier, { recursive: true, force: true })
    }
  })

  it('refuse un cookie signé mais sans identifiant de séance', async () => {
    // Forme des cookies d'avant le registre des séances fermées : on ne saurait pas les
    // révoquer. Ils valent une reconnexion, pas une erreur.
    const secret = readFileSync(resolve(dataDir, 'session-secret.key'), 'utf8').trim()
    const chef = comptes().find((compte) => compte.username === 'chef')
    const signer = (charge) => {
      const corps = Buffer.from(JSON.stringify(charge), 'utf8').toString('base64url')
      return `${corps}.${createHmac('sha256', secret).update(corps).digest('base64url')}`
    }
    const commun = { sub: chef.id, exp: Date.now() + 60_000, gen: chef.sessionGeneration ?? 0 }
    const sans = await fetch(`${base}/api/session`, { headers: { Cookie: `netschema_sid=${signer(commun)}` } })
    assert.equal(sans.status, 200)
    assert.equal((await sans.json()).authenticated, false)
    // Témoin : la même charge avec un identifiant de séance est acceptée — c'est bien son
    // absence qui est refusée, pas la signature.
    const avec = await fetch(`${base}/api/session`, { headers: { Cookie: `netschema_sid=${signer({ ...commun, sid: 'seance-de-test-1' })}` } })
    assert.equal((await avec.json()).authenticated, true)
  })

  it('ferme les séances ouvertes quand le mot de passe est réinitialisé en ligne de commande', async () => {
    // On réinitialise souvent un mot de passe parce qu'il a fuité : la séance de celui qui
    // l'a volé ne doit pas survivre jusqu'à son expiration.
    const ouvert = await connecte('reinit')
    assert.equal((await ouvert.call('/api/diagrams')).status, 200)
    cli('passwd', 'reinit', '--password', 'Autre-Motdepasse-2026!')
    assert.equal((await ouvert.call('/api/diagrams')).status, 401)
    await connecte('reinit', 'Autre-Motdepasse-2026!')
  })

  it('interdit la mise en cache des réponses de l’API', async () => {
    const chef = await connecte('chef')
    for (const chemin of ['/api/session', '/api/users', '/api/diagrams']) {
      assert.equal((await chef.call(chemin)).headers.get('cache-control'), 'no-store', chemin)
    }
  })
})

describe('schémas', () => {
  it('ne rend pas l’historique d’un schéma supprimé, et ne crée rien à la lecture', async () => {
    const chef = await connecte('chef')
    const cree = await chef.call('/api/diagrams', {
      method: 'POST',
      body: { title: 'Confidentiel', diagram: { title: 'Confidentiel', nodes: [{ id: 'n1', name: 'COFFRE-FORT' }], links: [] } },
    })
    assert.equal(cree.status, 201)
    const { id } = cree.body
    const at = cree.body.record.updatedAt
    assert.equal((await chef.call(`/api/diagrams/${id}`, { method: 'DELETE' })).status, 200)

    const lecteur = await connecte('invite')
    assert.equal((await lecteur.call(`/api/diagrams/${id}/historique/${encodeURIComponent(at)}`)).status, 404)
    assert.equal((await lecteur.call(`/api/diagrams/${id}/historique`)).status, 404)

    for (let i = 0; i < 3; i += 1) await lecteur.call(`/api/diagrams/invente-${i}/historique/2026-01-01T00:00:00.000Z`)
    const dossiers = existsSync(resolve(dataDir, 'historique')) ? readdirSync(resolve(dataDir, 'historique')) : []
    assert.deepEqual(dossiers.filter((nom) => nom.startsWith('invente')), [])
  })

  it('plafonne le nombre de schémas', async () => {
    const chef = await connecte('chef')
    const deja = (await chef.call('/api/diagrams')).body.diagrams.length
    const crees = []
    for (let i = deja; i < MAX_SCHEMAS; i += 1) {
      const reponse = await chef.call('/api/diagrams', { method: 'POST', body: { title: `Schéma ${i}` } })
      assert.equal(reponse.status, 201)
      crees.push(reponse.body.id)
    }
    const refus = await chef.call('/api/diagrams', { method: 'POST', body: { title: 'De trop' } })
    assert.equal(refus.status, 400)
    assert.match(refus.body.error, /maximum/)
    // La liste reflète les créations et les suppressions, sans relire ce qui n'a pas changé.
    assert.equal((await chef.call('/api/diagrams')).body.diagrams.length, MAX_SCHEMAS)
    assert.equal((await chef.call(`/api/diagrams/${crees[0]}`, { method: 'DELETE' })).status, 200)
    assert.equal((await chef.call('/api/diagrams')).body.diagrams.length, MAX_SCHEMAS - 1)
    assert.equal((await chef.call('/api/diagrams', { method: 'POST', body: { title: 'À nouveau possible' } })).status, 201)
  })

  it('tient la liste à jour quand un schéma est modifié', async () => {
    const chef = await connecte('chef')
    const liste = (await chef.call('/api/diagrams')).body.diagrams
    const { id } = liste[0]
    const lu = await chef.call(`/api/diagrams/${id}`)
    const ecrit = await chef.call(`/api/diagrams/${id}`, {
      method: 'PUT',
      headers: { 'If-Match': lu.headers.get('etag') ?? '' },
      body: { title: 'Renommé', diagram: { title: 'Renommé', nodes: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], links: [] } },
    })
    assert.equal(ecrit.status, 200, ecrit.body?.error)
    const apres = (await chef.call('/api/diagrams')).body.diagrams.find((schema) => schema.id === id)
    assert.equal(apres.title, 'Renommé')
    assert.equal(apres.nodes, 2)
  })
})

describe('comptes', () => {
  it('refuse un mot de passe qui contient l’identifiant, ou identique à l’actuel', async () => {
    const chef = await connecte('chef')
    const contient = await chef.call('/api/users', { method: 'POST', body: { username: 'martin', password: 'Martin-2026-fort!', role: 'lecteur' } })
    assert.equal(contient.status, 400)
    assert.match(contient.body.error, /identifiant/)

    const temoin = await connecte('temoin')
    const meme = await temoin.call('/api/password', { method: 'POST', body: { current: PASSWORD, next: PASSWORD } })
    assert.equal(meme.status, 400)
    // Et l'outil en ligne de commande applique la même règle.
    assert.throws(() => cli('add', 'durand', '--password', 'Durand-2026-fort!'), /identifiant/)
  })

  it('nettoie le nom affiché', async () => {
    const chef = await connecte('chef')
    const cree = await chef.call('/api/users', {
      method: 'POST',
      body: { username: 'propre', password: PASSWORD, role: 'lecteur', displayName: `  Nom\u0000 avec\u001b[31m contrôle ${'x'.repeat(300)}` },
    })
    assert.equal(cree.status, 201)
    const nom = comptes().find((compte) => compte.username === 'propre').displayName
    assert.ok(nom.length <= 80)
    assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(nom), false)
    assert.ok(nom.startsWith('Nom avec'))
  })

  it('refuse en ligne de commande de désactiver le dernier administrateur', () => {
    assert.throws(() => cli('disable', 'chef'), /administrateur/)
  })
})
