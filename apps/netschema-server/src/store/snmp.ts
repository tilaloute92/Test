import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import type { AccesSnmp, AlgoAuth } from '../snmp/client.ts'
import { reseauValide, type AccesNomme } from '../snmp/releve.ts'
import { ensureDir, readJson, writeJsonAtomic } from './files.ts'

/**
 * Réglages du relevé SNMP : les accès en lecture et le périmètre autorisé.
 *
 * Les secrets vivent dans le dossier de données du serveur, à côté du secret de session, et
 * n'en sortent jamais : l'API ne sait que dire « un secret est enregistré ». Ils ne figurent
 * ni dans le navigateur, ni dans les fichiers de schéma, ni dans le journal.
 *
 * Ils sont écrits en clair dans ce fichier — les chiffrer avec une clé posée dans le même
 * dossier ne protégerait de rien. La protection est celle du dossier de données, que
 * l'installeur réserve au compte du service.
 */

interface AccesStocke {
  id: string
  nom: string
  version: '2c' | '3'
  communaute?: string
  utilisateur?: string
  authAlgo?: AlgoAuth
  authSecret?: string
  chiffrementSecret?: string
}

interface Fichier {
  acces: AccesStocke[]
  perimetre: string[]
}

/** Ce que l'API montre d'un accès : tout, sauf les secrets. */
export interface AccesVisible {
  id: string
  nom: string
  version: '2c' | '3'
  utilisateur?: string
  authAlgo?: AlgoAuth
  /** Niveau de sécurité effectif. */
  niveau: 'communauté' | 'sans authentification' | 'authentifié' | 'authentifié et chiffré'
}

const MAX_ACCES = 12
const MAX_RESEAUX = 64
const ALGOS: AlgoAuth[] = ['sha256', 'sha1', 'md5']

const chaine = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined)

export class ReglagesSnmp {
  private readonly file: string
  private donnees: Fichier

  constructor(dataDir: string) {
    ensureDir(dataDir)
    this.file = resolve(dataDir, 'snmp.json')
    const lu = readJson<Partial<Fichier>>(this.file, {})
    this.donnees = { acces: Array.isArray(lu.acces) ? lu.acces : [], perimetre: Array.isArray(lu.perimetre) ? lu.perimetre : [] }
  }

  perimetre(): string[] {
    return [...this.donnees.perimetre]
  }

  visibles(): AccesVisible[] {
    return this.donnees.acces.map((a) => ({
      id: a.id, nom: a.nom, version: a.version, utilisateur: a.utilisateur, authAlgo: a.authSecret ? a.authAlgo : undefined,
      niveau: a.version === '2c' ? 'communauté' : !a.authSecret ? 'sans authentification' : a.chiffrementSecret ? 'authentifié et chiffré' : 'authentifié',
    }))
  }

  /** Les accès prêts à l'emploi, dans l'ordre d'essai ; `ids` en retient une partie. */
  pourReleve(ids?: string[]): AccesNomme[] {
    return this.donnees.acces
      .filter((a) => !ids || ids.includes(a.id))
      .map((a): AccesNomme => {
        const acces: AccesSnmp = a.version === '2c'
          ? { version: '2c', communaute: a.communaute ?? '' }
          : {
              version: '3', utilisateur: a.utilisateur ?? '',
              auth: a.authSecret ? { algo: a.authAlgo ?? 'sha1', secret: a.authSecret } : undefined,
              chiffrement: a.authSecret && a.chiffrementSecret ? { secret: a.chiffrementSecret } : undefined,
            }
        return { id: a.id, nom: a.nom, acces }
      })
  }

  /**
   * Remplace les réglages. Un accès envoyé avec son identifiant et sans secret garde le
   * secret déjà enregistré : l'écran peut ainsi renommer ou réordonner sans jamais avoir à
   * connaître — ni à renvoyer — ce qu'il n'a pas le droit de lire.
   */
  remplacer(saisie: unknown): { ok: true } | { ok: false; error: string } {
    const { acces, perimetre } = (saisie ?? {}) as { acces?: unknown; perimetre?: unknown }
    if (!Array.isArray(acces) || !Array.isArray(perimetre)) return { ok: false, error: 'Réglages incomplets.' }
    if (acces.length > MAX_ACCES) return { ok: false, error: `Au plus ${MAX_ACCES} accès.` }
    if (perimetre.length > MAX_RESEAUX) return { ok: false, error: `Au plus ${MAX_RESEAUX} réseaux dans le périmètre.` }

    const reseaux: string[] = []
    for (const brut of perimetre) {
      const reseau = typeof brut === 'string' ? reseauValide(brut) : null
      if (!reseau) return { ok: false, error: `Réseau invalide dans le périmètre : « ${String(brut).slice(0, 40)} » (attendu 10.20.0.0/16).` }
      // Un périmètre trop large revient à ne pas en avoir.
      if (Number(reseau.split('/')[1]) < 8) return { ok: false, error: `Réseau trop large : « ${reseau} ». Le périmètre accepte au plus un /8.` }
      if (!reseaux.includes(reseau)) reseaux.push(reseau)
    }

    const nouveaux: AccesStocke[] = []
    for (const brut of acces) {
      const a = (brut ?? {}) as Record<string, unknown>
      const ancien = this.donnees.acces.find((x) => x.id === a.id)
      const nom = chaine(a.nom, 60)?.trim()
      if (!nom) return { ok: false, error: 'Chaque accès doit porter un nom.' }
      const id = ancien?.id ?? randomBytes(8).toString('base64url')
      if (a.version === '2c') {
        const communaute = chaine(a.communaute, 128) ?? (ancien?.version === '2c' ? ancien.communaute : undefined)
        if (!communaute) return { ok: false, error: `Accès « ${nom} » : communauté manquante.` }
        nouveaux.push({ id, nom, version: '2c', communaute })
      } else if (a.version === '3') {
        const utilisateur = chaine(a.utilisateur, 64)
        if (!utilisateur) return { ok: false, error: `Accès « ${nom} » : utilisateur manquant.` }
        const garde = ancien?.version === '3' ? ancien : undefined
        const sansAuth = a.authSecret === null
        const authSecret = sansAuth ? undefined : (chaine(a.authSecret, 128) ?? garde?.authSecret)
        const chiffrementSecret = sansAuth || a.chiffrementSecret === null ? undefined : (chaine(a.chiffrementSecret, 128) ?? garde?.chiffrementSecret)
        for (const secret of [authSecret, chiffrementSecret]) {
          if (secret !== undefined && secret.length < 8) return { ok: false, error: `Accès « ${nom} » : un secret SNMPv3 fait au moins 8 caractères.` }
        }
        const authAlgo = ALGOS.find((x) => x === a.authAlgo) ?? garde?.authAlgo ?? 'sha1'
        nouveaux.push({ id, nom, version: '3', utilisateur, authAlgo, authSecret, chiffrementSecret })
      } else {
        return { ok: false, error: `Accès « ${nom} » : version SNMP inconnue.` }
      }
    }
    this.donnees = { acces: nouveaux, perimetre: reseaux }
    writeJsonAtomic(this.file, this.donnees)
    return { ok: true }
  }
}
