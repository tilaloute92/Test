import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { readJson, writeJsonAtomic } from '../store/files.ts'
import { DUMMY_HASH, hashPassword, needsRehash, passwordProblem, verifyPassword } from './passwords.ts'

/**
 * Comptes locaux.
 *
 * Trois rôles, volontairement peu nombreux : un lecteur consulte, un éditeur modifie les
 * schémas, un administrateur gère en plus les comptes. Le fichier est lu à chaque opération
 * plutôt que gardé en mémoire : il change rarement, et cela évite qu'un serveur laissé en
 * route ignore un compte désactivé à la main.
 */

export type Role = 'lecteur' | 'editeur' | 'admin'

export const ROLES: Role[] = ['lecteur', 'editeur', 'admin']

export interface User {
  id: string
  /** Identifiant de connexion, comparé en minuscules. */
  username: string
  displayName: string
  role: Role
  password: string
  createdAt: string
  disabled?: boolean
  /** Échecs consécutifs et blocage temporaire, contre l'essai de mots de passe en série. */
  failures?: number
  lockedUntil?: string
  lastLoginAt?: string
  /**
   * Génération de session : incrémentée à chaque changement de mot de passe ou désactivation.
   * Les cookies émis avant ne valent plus rien — c'est ce qui permet de fermer la porte à
   * quelqu'un sans attendre l'expiration de sa session.
   */
  sessionGeneration?: number
}

export interface PublicUser {
  id: string
  username: string
  displayName: string
  role: Role
}

export function publicUser(user: User): PublicUser {
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role }
}

/** Résultat d'une vérification d'identifiants. `known` ne sort jamais du serveur. */
export type AuthResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'invalid' | 'locked' | 'disabled'; known: boolean }

/** Nombre d'identifiants inconnus dont on retient les échecs (voir `fantomes`). */
const FANTOMES_MAX = 2000

export class UserStore {
  private readonly file: string

  /**
   * File d'attente par identifiant.
   *
   * Vérifier un mot de passe prend du temps, et pendant ce temps d'autres requêtes arrivent.
   * Sans file, quarante essais lancés ensemble lisent tous « aucun échec » avant que le
   * premier n'ait fini : les quarante mots de passe sont essayés et le compte n'est jamais
   * bloqué. Un essai à la fois par identifiant : le sixième voit les cinq échecs d'avant.
   */
  private readonly files = new Map<string, Promise<unknown>>()

  /**
   * Échecs sur des identifiants qui n'existent pas.
   *
   * Un compte réel se bloque après quelques échecs et l'annonce ; si un identifiant inconnu
   * ne se « bloquait » jamais, il suffirait d'insister pour savoir lesquels existent. On
   * tient donc pour eux le même compte d'échecs, en mémoire et en nombre borné.
   */
  private readonly fantomes = new Map<string, { failures: number; lockedUntil: number }>()

  constructor(dataDir: string) {
    this.file = resolve(dataDir, 'users.json')
  }

  list(): User[] {
    return readJson<User[]>(this.file, [])
  }

  private save(users: User[]): void {
    writeJsonAtomic(this.file, users)
  }

  count(): number {
    return this.list().length
  }

  find(username: string): User | undefined {
    const wanted = username.trim().toLowerCase()
    return this.list().find((user) => user.username.toLowerCase() === wanted)
  }

  findById(id: string): User | undefined {
    return this.list().find((user) => user.id === id)
  }

  async create(input: {
    username: string
    password: string
    displayName?: string
    role?: Role
  }): Promise<User> {
    const username = input.username.trim()
    if (!/^[A-Za-z0-9._@-]{3,64}$/.test(username)) {
      throw new Error('Identifiant invalide : 3 à 64 caractères, lettres, chiffres, « . _ - @ ».')
    }
    if (this.find(username)) throw new Error(`Le compte « ${username} » existe déjà.`)
    const problem = passwordProblem(input.password, username)
    if (problem) throw new Error(problem)

    const user: User = {
      id: randomUUID(),
      username,
      // Affiché à tous : ni caractères de contrôle, ni longueur sans borne.
      displayName: (input.displayName ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) || username,
      role: input.role ?? 'editeur',
      password: await hashPassword(input.password),
      createdAt: new Date().toISOString(),
    }
    this.save([...this.list(), user])
    return user
  }

  async setPassword(username: string, password: string): Promise<void> {
    const problem = passwordProblem(password, username)
    if (problem) throw new Error(problem)
    const hash = await hashPassword(password)
    this.update(username, (user) => ({
      ...user,
      password: hash,
      failures: 0,
      lockedUntil: undefined,
      sessionGeneration: (user.sessionGeneration ?? 0) + 1,
    }))
  }

  setRole(username: string, role: Role): void {
    this.update(username, (user) => ({ ...user, role }))
  }

  setDisabled(username: string, disabled: boolean): void {
    // Désactiver ferme aussi les sessions ouvertes : sans cela, la personne continuerait de
    // travailler jusqu'à l'expiration de son cookie.
    this.update(username, (user) => ({
      ...user,
      disabled: disabled || undefined,
      sessionGeneration: (user.sessionGeneration ?? 0) + 1,
    }))
  }

  remove(username: string): void {
    const users = this.list()
    const remaining = users.filter((user) => user.username.toLowerCase() !== username.trim().toLowerCase())
    if (remaining.length === users.length) throw new Error(`Compte « ${username} » introuvable.`)
    if (!remaining.some((user) => user.role === 'admin' && !user.disabled)) {
      throw new Error('Impossible : il ne resterait aucun administrateur actif.')
    }
    this.save(remaining)
  }

  private update(username: string, change: (user: User) => User): void {
    const wanted = username.trim().toLowerCase()
    const users = this.list()
    const index = users.findIndex((user) => user.username.toLowerCase() === wanted)
    if (index < 0) throw new Error(`Compte « ${username} » introuvable.`)
    const current = users[index]
    if (!current) throw new Error(`Compte « ${username} » introuvable.`)
    users[index] = change(current)
    this.save(users)
  }

  /**
   * Vérifie un couple identifiant / mot de passe.
   *
   * Rien dans la réponse ne dit si l'identifiant existe, tant qu'on n'a pas le bon mot de
   * passe : un compte inconnu, un compte désactivé et un mot de passe faux donnent le même
   * refus, après le même calcul. « Désactivé » n'est annoncé qu'à qui présente le bon mot
   * de passe — le titulaire, qui doit comprendre pourquoi il n'entre plus. Le blocage
   * temporaire est annoncé à tous, mais il frappe de la même façon un identifiant inventé.
   *
   * `known` sert au journal d'audit et ne doit pas atteindre le client.
   */
  authenticate(
    username: string,
    password: string,
    options: { lockAfterFailures: number; lockMinutes: number },
  ): Promise<AuthResult> {
    const cle = username.trim().toLowerCase().slice(0, 64)
    const precedent = this.files.get(cle) ?? Promise.resolve()
    const tour = precedent.then(
      () => this.verifier(cle, username, password, options),
      () => this.verifier(cle, username, password, options),
    )
    // La file ne garde que le dernier essai en cours, et s'oublie quand il n'y en a plus.
    this.files.set(cle, tour)
    const oublier = () => {
      if (this.files.get(cle) === tour) this.files.delete(cle)
    }
    tour.then(oublier, oublier)
    return tour
  }

  private async verifier(
    cle: string,
    username: string,
    password: string,
    options: { lockAfterFailures: number; lockMinutes: number },
  ): Promise<AuthResult> {
    const maintenant = Date.now()
    const user = this.find(username)

    if (!user) {
      const fantome = this.fantomes.get(cle)
      if (fantome && fantome.lockedUntil > maintenant) return { ok: false, reason: 'locked', known: false }
      // Coût identique à une vérification réelle : l'absence de compte ne se devine pas au
      // temps de réponse.
      await verifyPassword(password, DUMMY_HASH)
      const failures = (fantome && fantome.lockedUntil === 0 ? fantome.failures : 0) + 1
      const locked = failures >= options.lockAfterFailures
      this.fantomes.delete(cle)
      this.fantomes.set(cle, {
        failures: locked ? 0 : failures,
        lockedUntil: locked ? Date.now() + options.lockMinutes * 60_000 : 0,
      })
      // Borné : au-delà, les plus anciens s'oublient (une Map garde l'ordre d'insertion).
      for (const ancien of this.fantomes.keys()) {
        if (this.fantomes.size <= FANTOMES_MAX) break
        this.fantomes.delete(ancien)
      }
      return { ok: false, reason: locked ? 'locked' : 'invalid', known: false }
    }

    if (user.lockedUntil && Date.parse(user.lockedUntil) > maintenant) {
      return { ok: false, reason: 'locked', known: true }
    }

    const valid = await verifyPassword(password, user.password)
    if (!valid) {
      // Le compte d'échecs est relu au moment d'écrire : celui lu avant le calcul peut dater.
      let locked = false
      this.update(user.username, (current) => {
        const failures = (current.failures ?? 0) + 1
        locked = failures >= options.lockAfterFailures
        return {
          ...current,
          failures: locked ? 0 : failures,
          lockedUntil: locked ? new Date(Date.now() + options.lockMinutes * 60_000).toISOString() : current.lockedUntil,
        }
      })
      return { ok: false, reason: locked ? 'locked' : 'invalid', known: true }
    }

    // Bon mot de passe, compte fermé : on le dit, mais à lui seul.
    if (user.disabled) return { ok: false, reason: 'disabled', known: true }

    // Empreinte calculée avec un réglage plus faible que celui du moment : on la refait tant
    // qu'on a le mot de passe sous la main. La séance en cours n'est pas touchée.
    const renforcee = needsRehash(user.password) ? await hashPassword(password) : null
    this.update(user.username, (current) => ({
      ...current,
      ...(renforcee && current.password === user.password ? { password: renforcee } : {}),
      failures: 0,
      lockedUntil: undefined,
      lastLoginAt: new Date().toISOString(),
    }))
    return { ok: true, user }
  }
}
