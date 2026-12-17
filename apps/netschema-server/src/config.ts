import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Configuration du serveur, lue une fois au démarrage.
 *
 * Tout se règle par variables d'environnement (fichier `.env` chargé au lancement sous
 * Windows par le script de service) : rien de sensible n'est écrit dans le code, et une
 * installation se déplace d'un serveur à l'autre en copiant un seul fichier.
 */

const here = dirname(fileURLToPath(import.meta.url))
/** Racine du paquet serveur, que l'on soit lancé depuis `src/` ou depuis `dist/`. */
const packageRoot = resolve(here, '..')

function env(name: string): string | undefined {
  const value = process.env[name]
  return value !== undefined && value.trim() !== '' ? value.trim() : undefined
}

function envNumber(name: string, fallback: number): number {
  const raw = env(name)
  if (!raw) return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} doit être un nombre positif (valeur lue : « ${raw} »).`)
  }
  return value
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = env(name)?.toLowerCase()
  if (!raw) return fallback
  return raw === '1' || raw === 'true' || raw === 'oui' || raw === 'yes'
}

/**
 * Liste d'origines, séparées par des virgules ou des espaces.
 *
 * Seules des origines complètes sont acceptées (« https://depot.interne:8443 »), jamais un
 * chemin ni un joker : une directive de sécurité de contenu trop large ne protège plus de
 * rien, et une faute de frappe doit se voir au démarrage plutôt qu'en production.
 */
function envOrigins(name: string): string[] {
  const raw = env(name)
  if (!raw) return []
  const origines: string[] = []
  for (const morceau of raw.split(/[\s,;]+/).filter(Boolean)) {
    let url: URL
    try {
      url = new URL(morceau)
    } catch {
      throw new Error(`${name} : « ${morceau} » n'est pas une adresse valide (attendu https://hote[:port]).`)
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`${name} : « ${morceau} » doit commencer par http:// ou https://.`)
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      throw new Error(`${name} : indiquez une origine seule, sans chemin (« ${url.origin} »).`)
    }
    if (!origines.includes(url.origin)) origines.push(url.origin)
  }
  return origines
}

function absolute(value: string): string {
  return isAbsolute(value) ? value : resolve(packageRoot, value)
}

/**
 * Secret de signature des sessions.
 *
 * Fourni par l'environnement en production. À défaut, il est tiré au hasard puis conservé
 * dans le dossier de données : redémarrer le service ne déconnecte pas tout le monde, et
 * personne n'a à inventer un secret à la main pour une première mise en route.
 */
const SECRET_MIN_LENGTH = 32

function resolveSecret(dataDir: string): string {
  const provided = env('NETSCHEMA_SESSION_SECRET')
  if (provided) {
    if (provided.length < SECRET_MIN_LENGTH) {
      throw new Error(`NETSCHEMA_SESSION_SECRET doit faire au moins ${SECRET_MIN_LENGTH} caractères.`)
    }
    return provided
  }

  const file = resolve(dataDir, 'session-secret.key')
  if (existsSync(file)) {
    const stored = readFileSync(file, 'utf8').trim()
    // Un fichier vide ou tronqué — disque plein, copie interrompue, restauration partielle —
    // donnerait une clé de signature vide ou devinable : toutes les sessions deviendraient
    // forgeables. On refuse de démarrer plutôt que d'ouvrir silencieusement la porte, et on
    // dit quoi faire : supprimer le fichier en régénère un, au prix d'une reconnexion.
    if (stored.length < SECRET_MIN_LENGTH) {
      throw new Error(
        `Le secret de session ${file} est vide ou tronqué (${stored.length} caractères, ` +
          `${SECRET_MIN_LENGTH} attendus au minimum).\n` +
          'Supprimez ce fichier pour en régénérer un — chacun devra se reconnecter — ou ' +
          'fournissez NETSCHEMA_SESSION_SECRET.',
      )
    }
    return stored
  }

  const secret = randomBytes(48).toString('base64url')
  mkdirSync(dataDir, { recursive: true })
  // Écriture en deux temps : une coupure pendant l'écriture laisserait sinon un fichier
  // à moitié rempli, que le prochain démarrage prendrait pour un secret valide.
  const temporaire = `${file}.${randomBytes(6).toString('hex')}.tmp`
  writeFileSync(temporaire, secret, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporaire, file)
  return secret
}

export interface Config {
  host: string
  port: number
  /** Dossier des données : comptes, schémas, journal d'audit. */
  dataDir: string
  /** Dossier de l'application web compilée (dist de `apps/netschema`). */
  webDir: string
  sessionSecret: string
  /** Durée de vie d'une session, en minutes. */
  sessionMinutes: number
  /** Certificat TLS : le serveur écoute en HTTPS dès que les deux fichiers sont fournis. */
  tlsCert?: string
  tlsKey?: string
  /**
   * Certificat au format PFX/PKCS#12 — celui qu'exporte le magasin Windows.
   * Il évite la conversion en PEM, qui demande OpenSSL sur un serveur qui n'en a pas.
   */
  tlsPfx?: string
  tlsPassphrase?: string
  /** Vrai dès qu'un certificat, sous une forme ou l'autre, est configuré. */
  https: boolean
  /** Derrière IIS/ARR ou un autre reverse proxy : on fait confiance à X-Forwarded-For. */
  trustProxy: boolean
  /** Cookies marqués Secure : automatique en HTTPS, forçable derrière un proxy TLS. */
  secureCookies: boolean
  /** Taille maximale d'un schéma envoyé, en octets. */
  maxBodyBytes: number
  /**
   * Origines supplémentaires autorisées pour les appels sortants du navigateur
   * (`connect-src`). Sert à une seule chose : un dépôt de catalogue d'équipements hébergé
   * ailleurs sur le réseau interne. Vide par défaut — l'application n'appelle qu'elle-même.
   */
  catalogOrigins: string[]
  /** Tentatives de connexion autorisées par fenêtre de 15 minutes et par adresse. */
  loginAttempts: number
  /** Nombre d'échecs consécutifs avant blocage temporaire d'un compte. */
  lockAfterFailures: number
  /** Durée du blocage d'un compte, en minutes. */
  lockMinutes: number
  /**
   * Nombre de schémas que le serveur accepte de porter. Sans borne, un compte éditeur peut
   * remplir le disque — chaque schéma garde en plus vingt versions — et ralentir la liste,
   * qui les parcourt tous.
   */
  maxDiagrams: number
  /** Port UDP interrogé par le relevé SNMP (161, sauf banc d'essai). */
  snmpPort: number
  /** Nombre d'équipements qu'un même relevé peut interroger. */
  snmpMaxEquipements: number
}

/**
 * Lit un fichier de configuration « NOM=valeur » et pose les variables qui manquent encore.
 *
 * Le service lit ainsi lui-même `netschema.env`. Auparavant, l'installation recopiait chaque
 * ligne du fichier dans les réglages du service Windows — c'est-à-dire dans le registre, que
 * tout compte de la machine peut lire : le mot de passe du certificat s'y retrouvait en clair.
 * Le registre ne porte plus que le chemin du fichier, et le fichier est réservé au service.
 *
 * Deux règles :
 *   - seules les variables `NETSCHEMA_…` sont prises. Un fichier de configuration ne doit pas
 *     pouvoir régler Node lui-même : `NODE_OPTIONS=--require …` ferait exécuter du code au
 *     démarrage du service ;
 *   - une variable déjà posée dans l'environnement garde sa valeur.
 *
 * Rend les noms effectivement posés.
 */
export function chargerFichierEnv(chemin: string, cible: NodeJS.ProcessEnv = process.env): string[] {
  let texte: string
  try {
    texte = readFileSync(chemin, 'utf8')
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Fichier de configuration illisible (NETSCHEMA_ENV_FILE=${chemin}) : ${detail}`)
  }
  const poses: string[] = []
  // Une marque d'ordre d'octets en tête se collerait au nom de la première variable.
  for (const brute of texte.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const ligne = brute.trim()
    if (!ligne || ligne.startsWith('#')) continue
    const egal = ligne.indexOf('=')
    if (egal < 1) continue
    const nom = ligne.slice(0, egal).trim()
    if (!/^NETSCHEMA_[A-Z0-9_]+$/.test(nom) || nom === 'NETSCHEMA_ENV_FILE') continue
    const deja = cible[nom]
    if (deja !== undefined && deja.trim() !== '') continue
    cible[nom] = ligne.slice(egal + 1).trim()
    poses.push(nom)
  }
  return poses
}

export function loadConfig(): Config {
  const fichierEnv = env('NETSCHEMA_ENV_FILE')
  if (fichierEnv) chargerFichierEnv(isAbsolute(fichierEnv) ? fichierEnv : resolve(process.cwd(), fichierEnv))
  const dataDir = absolute(env('NETSCHEMA_DATA_DIR') ?? 'data')
  const webDir = absolute(env('NETSCHEMA_WEB_DIR') ?? '../netschema/dist')
  const tlsCert = env('NETSCHEMA_TLS_CERT')
  const tlsKey = env('NETSCHEMA_TLS_KEY')
  const tlsPfx = env('NETSCHEMA_TLS_PFX')
  const https = Boolean((tlsCert && tlsKey) || tlsPfx)

  return {
    host: env('NETSCHEMA_HOST') ?? '0.0.0.0',
    port: envNumber('NETSCHEMA_PORT', https ? 8443 : 8080),
    dataDir,
    webDir,
    sessionSecret: resolveSecret(dataDir),
    sessionMinutes: envNumber('NETSCHEMA_SESSION_MINUTES', 12 * 60),
    tlsCert,
    tlsKey,
    tlsPfx,
    tlsPassphrase: env('NETSCHEMA_TLS_PASSPHRASE'),
    https,
    trustProxy: envBool('NETSCHEMA_TRUST_PROXY', false),
    secureCookies: envBool('NETSCHEMA_SECURE_COOKIES', https),
    maxBodyBytes: envNumber('NETSCHEMA_MAX_BODY_BYTES', 8 * 1024 * 1024),
    catalogOrigins: envOrigins('NETSCHEMA_CATALOG_ORIGINS'),
    loginAttempts: envNumber('NETSCHEMA_LOGIN_ATTEMPTS', 10),
    lockAfterFailures: envNumber('NETSCHEMA_LOCK_AFTER_FAILURES', 10),
    lockMinutes: envNumber('NETSCHEMA_LOCK_MINUTES', 15),
    maxDiagrams: Math.max(1, Math.floor(envNumber('NETSCHEMA_MAX_DIAGRAMS', 500))),
    snmpPort: Math.min(65535, Math.max(1, Math.floor(envNumber('NETSCHEMA_SNMP_PORT', 161)))),
    snmpMaxEquipements: Math.min(2000, Math.max(1, Math.floor(envNumber('NETSCHEMA_SNMP_MAX_EQUIPEMENTS', 200)))),
  }
}
