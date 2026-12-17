import type { Diagram } from '../types'
import type { Releve } from './releve'

/**
 * Client de l'API NetSchema.
 *
 * L'application fonctionne de deux façons, sans qu'il faille la recompiler :
 *
 * - **locale** : ouverte comme un fichier ou servie en statique, elle enregistre dans le
 *   navigateur. C'est le mode d'origine, et il reste le repli si le serveur ne répond pas.
 * - **serveur** : servie par le service NetSchema, elle demande une authentification et
 *   travaille sur des schémas partagés.
 *
 * Le mode est déduit au démarrage d'un seul appel : inutile de configurer quoi que ce soit
 * côté client.
 */


export type Role = 'lecteur' | 'editeur' | 'admin'

export interface SessionUser {
  id: string
  username: string
  displayName: string
  role: Role
}

export interface SessionInfo {
  mode: 'server' | 'local'
  authenticated: boolean
  user: SessionUser | null
  /** Aucun compte n'existe encore : la page de connexion explique comment en créer un. */
  setupRequired: boolean
}

/**
 * Document tel qu'il voyage sur le réseau : une ou plusieurs pages, mises en forme par
 * `storage.ts`. L'API ne cherche pas à en connaître la structure.
 */
export type DocumentJson = Record<string, unknown>

export interface DiagramSummary {
  id: string
  title: string
  updatedAt: string
  updatedBy: string
  version: string
  nodes: number
  links: number
  /** Nombre de pages du document. */
  pages?: number
  locked: boolean
}

export class ApiError extends Error {
  readonly status: number
  /** Version côté serveur, renvoyée en cas de conflit d'enregistrement. */
  readonly version?: string

  constructor(status: number, message: string, version?: string) {
    super(message)
    this.status = status
    this.version = version
  }
}

const CSRF_COOKIE = 'netschema_csrf'

function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)netschema_csrf=([^;]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : ''
}

/**
 * Message de repli quand la réponse n'est pas celle de l'API.
 *
 * Entre le navigateur et le service peuvent s'intercaler un proxy d'entreprise, IIS, un
 * portail d'authentification : tous répondent en HTML. `JSON.parse` échouait alors sur un
 * « Unexpected token < » incompréhensible pour qui installe l'application. On nomme ce qui
 * s'est réellement passé, avec le code HTTP, qui est la seule information utile au support.
 */
function erreurHorsApi(status: number, texte: string): ApiError {
  const debut = texte.trim().slice(0, 80)
  if (status === 0) return new ApiError(0, 'Serveur injoignable. Vérifiez qu’il est démarré.')
  if (status === 401 || status === 403) {
    return new ApiError(status, 'Session expirée ou accès refusé. Rechargez la page pour vous reconnecter.')
  }
  if (status >= 500) {
    return new ApiError(status, `Le serveur a répondu une erreur ${status}. Consultez son journal.`)
  }
  return new ApiError(
    status,
    `Réponse inattendue du serveur (HTTP ${status})${debut ? ` : « ${debut}… »` : ''}. ` +
      'Un proxy ou un portail d’authentification s’intercale peut-être.',
  )
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? 'GET'
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  // Le jeton du cookie, répété en en-tête : c'est ce qu'une page tierce ne peut pas faire.
  if (!['GET', 'HEAD'].includes(method)) headers.set('X-CSRF-Token', csrfToken())

  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...init, headers, credentials: 'same-origin' })
  } catch {
    // Coupure réseau, service arrêté, certificat refusé : fetch rejette sans réponse.
    throw new ApiError(0, 'Serveur injoignable. Vérifiez la connexion réseau et le service NetSchema.')
  }

  const text = await response.text()
  let payload: Record<string, unknown>
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    throw erreurHorsApi(response.status, text)
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof payload.error === 'string' ? payload.error : `Erreur ${response.status}.`,
      typeof payload.version === 'string' ? payload.version : undefined,
    )
  }
  return payload as T
}

/**
 * Détecte le mode de fonctionnement. Un serveur absent, un 404 ou une réponse qui n'est pas
 * la nôtre : on retombe sur le mode local, sans message d'erreur — c'est un fonctionnement
 * normal, pas une panne.
 */
export async function detectSession(): Promise<SessionInfo> {
  const local: SessionInfo = { mode: 'local', authenticated: false, user: null, setupRequired: false }
  try {
    const info = await request<{
      mode: string
      authenticated: boolean
      user: SessionUser | null
      setupRequired: boolean
    }>('/session')
    if (info.mode !== 'server') return local
    return {
      mode: 'server',
      authenticated: info.authenticated,
      user: info.user,
      setupRequired: info.setupRequired === true,
    }
  } catch {
    return local
  }
}

export async function login(username: string, password: string): Promise<SessionUser> {
  const result = await request<{ user: SessionUser }>('/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
  return result.user
}

export async function logout(): Promise<void> {
  await request('/logout', { method: 'POST' })
}

export async function changePassword(current: string, next: string): Promise<void> {
  await request('/password', { method: 'POST', body: JSON.stringify({ current, next }) })
}


// ── Comptes (administrateurs) ────────────────────────────────────────────────

export interface CompteAdmin {
  id: string
  username: string
  displayName: string
  role: 'lecteur' | 'editeur' | 'admin'
  disabled: boolean
  lastLoginAt: string | null
  lockedUntil: string | null
}

export async function listUsers(): Promise<CompteAdmin[]> {
  const data = await request<{ users: CompteAdmin[] }>('/users')
  return data.users
}

export async function createUser(payload: {
  username: string
  password: string
  displayName?: string
  role: 'lecteur' | 'editeur' | 'admin'
}): Promise<void> {
  await request('/users', { method: 'POST', body: JSON.stringify(payload) })
}

export async function updateUser(
  username: string,
  patch: { role?: 'lecteur' | 'editeur' | 'admin'; disabled?: boolean; password?: string },
): Promise<void> {
  await request(`/users/${encodeURIComponent(username)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteUser(username: string): Promise<void> {
  await request(`/users/${encodeURIComponent(username)}`, { method: 'DELETE' })
}

export async function listDiagrams(): Promise<DiagramSummary[]> {
  const result = await request<{ diagrams: DiagramSummary[] }>('/diagrams')
  return result.diagrams
}

export async function fetchDiagram(id: string): Promise<{ diagram: Diagram; version: string; title: string; updatedAt: string; updatedBy: string }> {
  return request(`/diagrams/${encodeURIComponent(id)}`)
}

export async function createDiagram(
  title: string,
  diagram: DocumentJson,
): Promise<{ id: string; version: string }> {
  return request('/diagrams', { method: 'POST', body: JSON.stringify({ title, diagram }) })
}

export async function saveDiagram(
  id: string,
  diagram: DocumentJson,
  version: string | null,
): Promise<{ version: string; updatedAt: string; updatedBy: string }> {
  return request(`/diagrams/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ diagram, version, title: diagram.title }),
  })
}

export async function deleteDiagram(id: string): Promise<void> {
  await request(`/diagrams/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ─── Relevé SNMP ─────────────────────────────────────────────────────────────

export interface AccesSnmpVisible {
  id: string
  nom: string
  version: '2c' | '3'
  utilisateur?: string
  authAlgo?: 'md5' | 'sha1' | 'sha256'
  niveau: string
}

export interface ReglagesSnmp {
  acces: AccesSnmpVisible[]
  perimetre: string[]
  port: number
}

/** Un accès tel que l'écran le renvoie : un secret absent veut dire « garder celui en place ». */
export interface AccesSnmpSaisi {
  id?: string
  nom: string
  version: '2c' | '3'
  communaute?: string
  utilisateur?: string
  authAlgo?: 'md5' | 'sha1' | 'sha256'
  authSecret?: string | null
  chiffrementSecret?: string | null
}

export async function lireReglagesSnmp(): Promise<ReglagesSnmp> {
  return request<ReglagesSnmp>('/snmp/reglages')
}

export async function poserReglagesSnmp(reglages: { acces: AccesSnmpSaisi[]; perimetre: string[] }): Promise<ReglagesSnmp> {
  return request<ReglagesSnmp>('/snmp/reglages', { method: 'PUT', body: JSON.stringify(reglages) })
}

export async function lancerReleve(departs: string[], seuil: number): Promise<string> {
  return (await request<{ id: string }>('/releves', { method: 'POST', body: JSON.stringify({ departs, seuil }) })).id
}

export async function lireReleve(id: string): Promise<Releve> {
  return request<Releve>(`/releves/${encodeURIComponent(id)}`)
}

export async function arreterReleve(id: string): Promise<void> {
  await request(`/releves/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export { CSRF_COOKIE }
