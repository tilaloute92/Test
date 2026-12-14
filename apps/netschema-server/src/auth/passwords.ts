import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'

/**
 * Empreintes de mots de passe.
 *
 * scrypt est fourni par Node lui-même : aucune dépendance native à compiler, ce qui compte
 * sur un serveur Windows où l'on ne veut ni Visual Studio Build Tools ni surprise à la mise
 * à jour. Les paramètres sont inscrits dans l'empreinte : les durcir n'invalide pas
 * l'existant, et une empreinte plus faible que la règle du moment est recalculée à la
 * première connexion réussie (`needsRehash`).
 *
 * Coût : N=32768, r=8, p=3 — l'un des réglages équivalents que recommande l'OWASP pour
 * scrypt. C'est celui qui demande le moins de mémoire par calcul (32 Mo) : quatre connexions
 * simultanées, le plafond du groupe de fils de Node, tiennent dans 128 Mo. L'ancien réglage
 * (N=16384, p=1) coûtait six fois moins cher à un attaquant qui aurait volé le fichier.
 */

/** scrypt en promesse, options comprises (`promisify` perd la surcharge à quatre arguments). */
function scryptAsync(password: string, salt: Buffer, length: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((done, fail) => {
    scrypt(password, salt, length, options, (error, key) => (error ? fail(error) : done(key)))
  })
}

const N = 32768
const r = 8
const p = 3
const KEY_LENGTH = 64
/** scrypt refuse de démarrer au-delà de 32 Mo sans cette marge. */
const MAXMEM = 256 * 1024 * 1024

/** Longueur au-delà de laquelle une saisie n'est pas un mot de passe : refusée sans calcul. */
export const MAX_PASSWORD_LENGTH = 200

/** Longueur minimale imposée à la création d'un compte. */
export const MIN_PASSWORD_LENGTH = 12

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, { N, r, p, maxmem: MAXMEM })
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`
}

/**
 * Vérification à temps constant. Une empreinte illisible renvoie « faux » plutôt qu'une
 * erreur : un fichier de comptes abîmé ne doit pas ouvrir la porte.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, rawN, rawR, rawP, rawSalt, rawKey] = parts
  const cost = Number(rawN)
  const block = Number(rawR)
  const parallel = Number(rawP)
  if (!Number.isFinite(cost) || !Number.isFinite(block) || !Number.isFinite(parallel)) return false

  const salt = Buffer.from(rawSalt ?? '', 'base64')
  const expected = Buffer.from(rawKey ?? '', 'base64')
  if (salt.length === 0 || expected.length === 0) return false

  try {
    const key = await scryptAsync(password.normalize('NFKC'), salt, expected.length, {
      N: cost,
      r: block,
      p: parallel,
      maxmem: MAXMEM,
    })
    const juste = key.length === expected.length && timingSafeEqual(key, expected)
    if (!juste) await completer(password, cost, block, cost * block * parallel)
    return juste
  } catch {
    return false
  }
}

/**
 * Complète un refus jusqu'au coût du réglage du moment.
 *
 * Tant qu'un compte n'a pas été rouvert depuis le durcissement, son empreinte reste à
 * l'ancien coût et son refus arrivait six fois plus vite que celui d'un identifiant inconnu
 * (vérifié contre `DUMMY_HASH`, au coût du moment) : l'écart suffisait à dresser la liste
 * des comptes existants. Le temps de scrypt suit N·r·p ; on rejoue donc, sur le même N et
 * le même r, le nombre de passes qui manque.
 */
async function completer(password: string, cost: number, block: number, fait: number): Promise<void> {
  const passes = Math.round((N * r * p - fait) / (cost * block))
  if (!(passes >= 1)) return
  try {
    await scryptAsync(password.normalize('NFKC'), Buffer.alloc(16), KEY_LENGTH, { N: cost, r: block, p: passes, maxmem: MAXMEM })
  } catch {
    /* un réglage que scrypt refuse : le refus reste un refus */
  }
}

/**
 * L'empreinte a-t-elle été calculée avec un réglage plus faible que celui du moment ?
 *
 * Vrai aussi pour une empreinte illisible : elle ne vérifiera jamais rien, la question ne se
 * posera donc qu'après une connexion réussie — c'est-à-dire jamais.
 */
export function needsRehash(stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return true
  const [cost, block, parallel] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  return !(cost >= N && cost * block * parallel >= N * r * p)
}

/**
 * Empreinte factice, au réglage du moment.
 *
 * Vérifier un mot de passe contre elle coûte autant qu'une vraie vérification : c'est ce qui
 * empêche de deviner, au temps de réponse, qu'un identifiant n'existe pas.
 */
export const DUMMY_HASH = ['scrypt', N, r, p, Buffer.alloc(16).toString('base64'), Buffer.alloc(KEY_LENGTH).toString('base64')].join('$')

/**
 * Contrôle de robustesse minimal, appliqué à la création comme au changement.
 *
 * `username`, quand il est connu, ne doit pas se retrouver dans le mot de passe : c'est la
 * première chose qu'essaie quelqu'un qui connaît l'identifiant.
 */
export function passwordProblem(password: string, username?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Le mot de passe doit faire au moins ${MIN_PASSWORD_LENGTH} caractères.`
  }
  if (password.length > MAX_PASSWORD_LENGTH) return `Mot de passe trop long (${MAX_PASSWORD_LENGTH} caractères au plus).`
  const nom = username?.trim().toLowerCase() ?? ''
  if (nom.length >= 4 && password.toLowerCase().includes(nom)) {
    return 'Le mot de passe ne doit pas contenir l’identifiant du compte.'
  }
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(password)).length
  if (classes < 3) {
    return 'Le mot de passe doit mêler au moins trois catégories : minuscules, majuscules, chiffres, symboles.'
  }
  return null
}
