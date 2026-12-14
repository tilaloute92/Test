import { resolve } from 'node:path'
import { readJson, writeJsonAtomic } from './files.ts'

/**
 * Registre des séances fermées.
 *
 * Les séances tiennent dans un cookie signé, sans état côté serveur : c'est ce qui permet de
 * redémarrer le service sans déconnecter personne. Le revers, c'est qu'un cookie signé reste
 * valable jusqu'à son expiration, quoi que fasse son titulaire. Se déconnecter effaçait le
 * cookie du navigateur, pas sa validité : copié avant — poste partagé, sauvegarde de profil,
 * outil de capture — il rouvrait la séance douze heures durant.
 *
 * Ce registre retient donc l'identifiant des séances fermées, jusqu'à la date où leur cookie
 * aurait expiré de toute façon. Il est écrit sur disque : un redémarrage ne doit pas
 * ressusciter une séance qu'on a fermée.
 */

/** Au-delà, les entrées les plus proches de leur expiration cèdent la place. */
const MAX_ENTREES = 20000

export class Revocations {
  private readonly file: string
  /** Identifiant de séance → expiration du cookie, en millisecondes epoch. */
  private readonly fermees = new Map<string, number>()

  constructor(dataDir: string) {
    this.file = resolve(dataDir, 'seances-fermees.json')
    const lues = readJson<unknown>(this.file, {})
    if (lues && typeof lues === 'object' && !Array.isArray(lues)) {
      const maintenant = Date.now()
      for (const [sid, exp] of Object.entries(lues as Record<string, unknown>)) {
        if (typeof exp === 'number' && exp > maintenant) this.fermees.set(sid, exp)
      }
    }
  }

  /** La séance a-t-elle été fermée ? */
  has(sid: string): boolean {
    const exp = this.fermees.get(sid)
    if (exp === undefined) return false
    if (exp > Date.now()) return true
    // Expirée : le cookie ne vaut plus rien de lui-même, inutile de la retenir.
    this.fermees.delete(sid)
    return false
  }

  /** Ferme une séance jusqu'à l'expiration de son cookie. */
  revoke(sid: string, exp: number): void {
    const maintenant = Date.now()
    if (exp <= maintenant) return
    for (const [autre, fin] of this.fermees) if (fin <= maintenant) this.fermees.delete(autre)
    this.fermees.set(sid, exp)
    if (this.fermees.size > MAX_ENTREES) {
      const triees = [...this.fermees].sort((a, b) => a[1] - b[1])
      for (const [autre] of triees.slice(0, this.fermees.size - MAX_ENTREES)) this.fermees.delete(autre)
    }
    try {
      writeJsonAtomic(this.file, Object.fromEntries(this.fermees))
    } catch {
      // Disque indisponible : la séance reste fermée en mémoire, jusqu'au prochain redémarrage.
    }
  }
}
