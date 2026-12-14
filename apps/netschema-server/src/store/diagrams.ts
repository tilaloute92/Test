import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { ensureDir, pathInside, readJson, safeId, version, writeJsonAtomic } from './files.ts'

/**
 * Magasin de schémas.
 *
 * Un schéma par fichier, dans un dossier connu : une sauvegarde est une copie de dossier,
 * une restauration aussi. Chaque enregistrement porte un numéro de version — l'empreinte du
 * contenu — que le client renvoie : deux personnes qui modifient le même schéma ne
 * s'écrasent pas en silence, la seconde reçoit un conflit et recharge.
 */

export interface DiagramRecord {
  id: string
  title: string
  /** Contenu du schéma, tel que l'application le produit. */
  diagram: unknown
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

export interface DiagramSummary {
  id: string
  title: string
  updatedAt: string
  updatedBy: string
  version: string
  nodes: number
  links: number
  locked: boolean
  /** Nombre de pages du document (1 pour un schéma d'avant les onglets). */
  pages: number
}

/** Limites de garde : un schéma légitime reste très en deçà. */
const MAX_NODES = 5000
const MAX_LINKS = 10000
const MAX_PAGES = 50

/**
 * Nettoyage d'une valeur venue du réseau.
 *
 * Le serveur ne cherche pas à connaître le format d'un schéma — c'est l'application qui le
 * valide à l'ouverture, et elle sait le faire. Il s'assure en revanche qu'aucune clé
 * dangereuse (`__proto__`, `constructor`) ne se promène dans les données, que la structure
 * reste raisonnable, et que rien n'est stocké qui ne soit du JSON simple.
 */
function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 12) return null
  if (value === null) return null
  if (Array.isArray(value)) return value.slice(0, 20000).map((item) => sanitize(item, depth + 1))
  switch (typeof value) {
    case 'string':
      return value.length > 20000 ? value.slice(0, 20000) : value
    case 'number':
      return Number.isFinite(value) ? value : 0
    case 'boolean':
      return value
    case 'object': {
      const out: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
        if (key.length > 64) continue
        out[key] = sanitize(item, depth + 1)
      }
      return out
    }
    default:
      return undefined
  }
}

export function checkDiagram(raw: unknown): { ok: true; diagram: Record<string, unknown> } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Schéma attendu : un objet JSON.' }
  }
  const diagram = sanitize(raw) as Record<string, unknown>

  // Un document porte une ou plusieurs pages ; les fichiers d'avant les onglets n'en ont pas
  // et valent pour une page unique. Dans les deux cas, on compte l'ensemble.
  const pages = Array.isArray(diagram.pages) ? (diagram.pages as unknown[]) : [diagram]
  if (pages.length > MAX_PAGES) return { ok: false, error: `Trop de pages (${MAX_PAGES} au plus).` }

  let nodes = 0
  let links = 0
  for (const page of pages) {
    if (typeof page !== 'object' || page === null || Array.isArray(page)) {
      return { ok: false, error: 'Document invalide : chaque page doit être un objet JSON.' }
    }
    const contenu = page as Record<string, unknown>
    if (!Array.isArray(contenu.nodes) || !Array.isArray(contenu.links)) {
      return { ok: false, error: 'Schéma invalide : « nodes » et « links » sont attendus.' }
    }
    nodes += contenu.nodes.length
    links += contenu.links.length
  }
  if (nodes > MAX_NODES) return { ok: false, error: `Trop d'équipements (${MAX_NODES} au plus).` }
  if (links > MAX_LINKS) return { ok: false, error: `Trop de liaisons (${MAX_LINKS} au plus).` }
  return { ok: true, diagram }
}

/** Compte les équipements (ou les liaisons) de toutes les pages d'un document. */
function total(diagram: Record<string, unknown>, champ: 'nodes' | 'links'): number {
  const pages = Array.isArray(diagram.pages) ? (diagram.pages as unknown[]) : [diagram]
  return pages.reduce<number>((somme, page) => {
    const contenu = (page ?? {}) as Record<string, unknown>
    return somme + (Array.isArray(contenu[champ]) ? (contenu[champ] as unknown[]).length : 0)
  }, 0)
}

/**
 * Nombre de versions précédentes gardées par schéma.
 *
 * Le verrou optimiste empêche deux personnes de s'écraser sans le savoir, mais il ne
 * protège de rien quand on s'écrase soi-même : un import mal réglé, un placement
 * automatique appliqué à la mauvaise page, un « tout supprimer » suivi d'un enregistrement.
 * Sans copie, c'est définitif. Vingt versions couvrent largement le temps qu'il faut pour
 * s'apercevoir de l'erreur, et coûtent quelques mégaoctets.
 */
const VERSIONS_GARDEES = 20

export interface VersionAnterieure {
  /** Horodatage du fichier, qui sert aussi de nom. */
  at: string
  by: string
  /** Empreinte du contenu, la même que celle du verrou optimiste. */
  version: string
  octets: number
}

export class DiagramStore {
  private readonly dir: string
  private readonly histoDir: string

  constructor(dataDir: string) {
    this.dir = resolve(dataDir, 'diagrams')
    this.histoDir = resolve(dataDir, 'historique')
    ensureDir(this.dir)
    ensureDir(this.histoDir)
  }

  /**
   * Dossier d'historique d'un schéma. Créé à l'écriture seulement (`creer`) : une lecture
   * qui créerait le dossier laisserait n'importe quel compte en semer autant qu'il veut,
   * un par identifiant inventé.
   */
  private histoDe(id: string, creer = false): string | null {
    const safe = safeId(id)
    if (!safe) return null
    const dossier = pathInside(this.histoDir, safe)
    if (!dossier) return null
    if (creer) mkdirSync(dossier, { recursive: true })
    return dossier
  }

  /**
   * Range la version actuelle avant de l'écraser, puis élague.
   *
   * Un échec ici ne doit jamais empêcher l'enregistrement : mieux vaut un schéma
   * enregistré sans copie qu'un schéma perdu parce que la copie a échoué.
   */
  private archiver(id: string, record: DiagramRecord): void {
    try {
      const dossier = this.histoDe(id, true)
      if (!dossier) return
      const nom = `${record.updatedAt.replace(/[:.]/g, '-')}.json`
      const cible = pathInside(dossier, nom)
      if (!cible) return
      writeJsonAtomic(cible, record)
      const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.json')).sort()
      for (const vieux of fichiers.slice(0, Math.max(0, fichiers.length - VERSIONS_GARDEES))) {
        const chemin = pathInside(dossier, vieux)
        if (chemin) rmSync(chemin, { force: true })
      }
    } catch {
      /* l'enregistrement prime sur sa copie */
    }
  }

  /** Versions gardées d'un schéma, de la plus récente à la plus ancienne. */
  historique(id: string): VersionAnterieure[] {
    const safe = safeId(id)
    if (!safe) return []
    const dossier = pathInside(this.histoDir, safe)
    if (!dossier || !existsSync(dossier)) return []
    const sorties: VersionAnterieure[] = []
    for (const nom of readdirSync(dossier).filter((f) => f.endsWith('.json'))) {
      const chemin = pathInside(dossier, nom)
      if (!chemin) continue
      const record = readJson<DiagramRecord | null>(chemin, null)
      if (!record?.id) continue
      sorties.push({
        at: record.updatedAt,
        by: record.updatedBy,
        version: version(record.diagram),
        octets: statSync(chemin).size,
      })
    }
    return sorties.sort((a, b) => b.at.localeCompare(a.at))
  }

  /**
   * Contenu d'une version gardée, désignée par son horodatage.
   *
   * L'horodatage vient du client : on n'accepte que la forme exacte produite à
   * l'archivage. `pathInside` garderait déjà le chemin dans le dossier, mais une valeur
   * rejetée tôt vaut mieux qu'une valeur rattrapée tard.
   */
  versionAnterieure(id: string, at: string): DiagramRecord | null {
    const nom = at.replace(/[:.]/g, '-')
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(nom)) return null
    const dossier = this.histoDe(id)
    if (!dossier) return null
    const chemin = pathInside(dossier, `${nom}.json`)
    if (!chemin || !existsSync(chemin)) return null
    const record = readJson<DiagramRecord | null>(chemin, null)
    return record?.id ? record : null
  }

  private fileOf(id: string): string | null {
    const safe = safeId(id)
    if (!safe) return null
    return pathInside(this.dir, `${safe}.json`)
  }

  /** Nombre de schémas enregistrés. */
  count(): number {
    return readdirSync(this.dir).filter((name) => name.endsWith('.json')).length
  }

  /**
   * Résumés déjà calculés, par fichier, tant que le fichier n'a pas changé.
   *
   * La liste est demandée à chaque ouverture de l'application, par tous les comptes. La
   * recalculer, c'est relire et empreinter chaque schéma : avec quelques centaines de
   * schémas volumineux, un seul appel occupait le serveur, et quelques dizaines par minute
   * le rendaient indisponible pour tout le monde.
   */
  private readonly resumes = new Map<string, { mtimeMs: number; size: number; resume: DiagramSummary | null }>()

  list(): DiagramSummary[] {
    const files = readdirSync(this.dir).filter((name) => name.endsWith('.json'))
    const summaries: DiagramSummary[] = []
    const vus = new Set<string>()
    for (const name of files) {
      const chemin = resolve(this.dir, name)
      let etat: { mtimeMs: number; size: number }
      try {
        etat = statSync(chemin)
      } catch {
        continue // supprimé entre la liste du dossier et sa lecture
      }
      vus.add(name)
      const connu = this.resumes.get(name)
      if (connu && connu.mtimeMs === etat.mtimeMs && connu.size === etat.size) {
        if (connu.resume) summaries.push(connu.resume)
        continue
      }
      const record = readJson<DiagramRecord | null>(chemin, null)
      let resume: DiagramSummary | null = null
      if (record?.id) {
        const diagram = (record.diagram ?? {}) as Record<string, unknown>
        resume = {
          id: record.id,
          title: record.title,
          updatedAt: record.updatedAt,
          updatedBy: record.updatedBy,
          version: version(record.diagram),
          nodes: total(diagram, 'nodes'),
          links: total(diagram, 'links'),
          locked: diagram.locked === true,
          pages: Array.isArray(diagram.pages) ? diagram.pages.length : 1,
        }
        summaries.push(resume)
      }
      this.resumes.set(name, { mtimeMs: etat.mtimeMs, size: etat.size, resume })
    }
    for (const name of this.resumes.keys()) if (!vus.has(name)) this.resumes.delete(name)
    return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  get(id: string): { record: DiagramRecord; version: string } | null {
    const file = this.fileOf(id)
    if (!file || !existsSync(file)) return null
    const record = readJson<DiagramRecord | null>(file, null)
    if (!record?.id) return null
    return { record, version: version(record.diagram) }
  }

  create(title: string, diagram: Record<string, unknown>, author: string): { record: DiagramRecord; version: string } {
    const now = new Date().toISOString()
    const record: DiagramRecord = {
      id: randomUUID(),
      title: title.slice(0, 200),
      diagram,
      createdAt: now,
      createdBy: author,
      updatedAt: now,
      updatedBy: author,
    }
    const file = this.fileOf(record.id)
    if (!file) throw new Error('Identifiant de schéma invalide.')
    writeJsonAtomic(file, record)
    return { record, version: version(record.diagram) }
  }

  /**
   * Enregistrement avec contrôle de version. `expected` est le numéro reçu au chargement :
   * s'il ne correspond plus, quelqu'un est passé entre-temps et l'écriture est refusée.
   */
  update(
    id: string,
    diagram: Record<string, unknown>,
    author: string,
    expected: string | undefined,
    title?: string,
  ): { ok: true; version: string; record: DiagramRecord } | { ok: false; conflict: true; version: string } | null {
    const current = this.get(id)
    if (!current) return null
    if (expected && expected !== current.version) {
      return { ok: false, conflict: true, version: current.version }
    }
    const record: DiagramRecord = {
      ...current.record,
      title: (title ?? (typeof diagram.title === 'string' ? diagram.title : current.record.title)).slice(0, 200),
      diagram,
      updatedAt: new Date().toISOString(),
      updatedBy: author,
    }
    const file = this.fileOf(id)
    if (!file) return null
    // La version qu'on remplace est rangée d'abord : après l'écriture, elle n'existe plus.
    this.archiver(id, current.record)
    writeJsonAtomic(file, record)
    return { ok: true, version: version(record.diagram), record }
  }

  remove(id: string): boolean {
    const file = this.fileOf(id)
    if (!file || !existsSync(file)) return false
    // Dernière copie avant la suppression : c'est le moment où l'on en a le plus besoin.
    const actuel = this.get(id)
    if (actuel) this.archiver(id, actuel.record)
    rmSync(file)
    return true
  }

  /** Efface aussi l'historique : réservé à une suppression définitive assumée. */
  removeHistory(id: string): void {
    const safe = safeId(id)
    if (!safe) return
    const dossier = pathInside(this.histoDir, safe)
    if (dossier && existsSync(dossier)) rmSync(dossier, { recursive: true, force: true })
  }
}
