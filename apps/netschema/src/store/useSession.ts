import { create } from 'zustand'
import * as api from '../lib/api'
import { classeurJson, clearLocal, emptyDiagram, parseClasseur } from '../lib/storage'
import { useDiagram } from './useDiagram'

/**
 * Séance de travail côté serveur.
 *
 * Ce magasin ne connaît que l'accès distant : qui est connecté, quel schéma est ouvert, dans
 * quelle version, et si l'enregistrement a réussi. Le schéma lui-même reste dans `useDiagram`
 * — ce qui permet à l'application de fonctionner exactement pareil sans serveur.
 */

export interface SessionState {
  ready: boolean
  mode: 'server' | 'local'
  user: api.SessionUser | null
  setupRequired: boolean
  /** Schéma serveur ouvert, et version connue pour détecter les modifications concurrentes. */
  currentId: string | null
  version: string | null
  projects: api.DiagramSummary[]
  saving: boolean
  savedAt: string | null
  error: string | null
  /** Conflit détecté : quelqu'un d'autre a enregistré entre-temps. */
  conflict: boolean
  projectsOpen: boolean
  /** Fenêtre de gestion des comptes (administrateurs). */
  usersOpen: boolean

  start: () => Promise<void>
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refreshProjects: () => Promise<void>
  open: (id: string) => Promise<void>
  /**
   * Ferme le schéma ouvert sans rien enregistrer et suspend sa réouverture d'office : c'est la
   * sortie d'un schéma qui ne s'affiche pas. Le plan de travail est laissé à l'appelant.
   */
  fermer: () => void
  /** `from: 'current'` publie le schéma ouvert sous un nouveau nom ; sinon on part de zéro. */
  createProject: (title: string, from?: 'empty' | 'current') => Promise<void>
  removeProject: (id: string) => Promise<void>
  save: (options?: { force?: boolean }) => Promise<void>
  setProjectsOpen: (open: boolean) => void
  setUsersOpen: (open: boolean) => void
  dismissError: () => void
}

/** Un lecteur ne modifie rien : le schéma s'ouvre alors en lecture seule. */
export function canEdit(user: api.SessionUser | null): boolean {
  return user?.role === 'editeur' || user?.role === 'admin'
}

const LAST_PROJECT_KEY = 'netschema:lastProject'
/**
 * Posée quand on ferme un schéma qui ne s'affichait pas : tant qu'elle est là, on ne rouvre
 * rien d'office. Sans elle, le schéma fautif revenait à chaque visite — c'est le dernier
 * travaillé, ou le premier de la liste — et l'écran de secours tournait en rond.
 */
const SANS_REPRISE_KEY = 'netschema:sansReprise'

function lire(cle: string): string | null {
  try {
    return localStorage.getItem(cle)
  } catch {
    return null
  }
}

function ecrire(cle: string, valeur: string | null): void {
  try {
    if (valeur === null) localStorage.removeItem(cle)
    else localStorage.setItem(cle, valeur)
  } catch {
    // Stockage indisponible : la préférence ne tient que le temps de la page.
  }
}

/**
 * Schéma à rouvrir en arrivant : le dernier travaillé, sinon le premier de la liste — et
 * aucun quand la reprise est suspendue.
 */
export function schemaARouvrir<T extends { id: string }>(projets: T[], dernier: string | null, suspendue: boolean): T | undefined {
  if (suspendue) return undefined
  return projets.find((projet) => projet.id === dernier) ?? projets[0]
}

function aRouvrir(projets: api.DiagramSummary[]): api.DiagramSummary | undefined {
  return schemaARouvrir(projets, lire(LAST_PROJECT_KEY), lire(SANS_REPRISE_KEY) === '1')
}

export const useSession = create<SessionState>((set, get) => ({
  ready: false,
  mode: 'local',
  user: null,
  setupRequired: false,
  currentId: null,
  version: null,
  projects: [],
  saving: false,
  savedAt: null,
  error: null,
  conflict: false,
  projectsOpen: false,
  usersOpen: false,

  start: async () => {
    const info = await api.detectSession()
    set({
      ready: true,
      mode: info.mode,
      user: info.user,
      setupRequired: info.setupRequired,
    })
    if (info.mode === 'server' && info.authenticated) {
      await get().refreshProjects()
      // On rouvre le dernier schéma travaillé : sur un serveur partagé, c'est ce qu'on
      // attend en revenant le lendemain.
      const target = aRouvrir(get().projects)
      if (target) await get().open(target.id)
    }
  },

  signIn: async (username, password) => {
    set({ error: null })
    try {
      const user = await api.login(username, password)
      set({ user })
      await get().refreshProjects()
      const target = aRouvrir(get().projects)
      if (target) await get().open(target.id)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Connexion impossible.' })
      throw error
    }
  },

  signOut: async () => {
    await api.logout().catch(() => undefined)
    const serveur = get().mode === 'server'
    set({ user: null, currentId: null, version: null, projects: [], savedAt: null })
    /*
      Poste partagé : le schéma qu'on avait sous les yeux ne doit pas rester dans le
      navigateur après la déconnexion. Il y restait de trois façons — affiché derrière la page
      de connexion, donc offert au compte suivant s'il n'avait aucun schéma à ouvrir ; dans la
      sauvegarde locale ; dans l'historique d'annulation et le presse-papiers interne. La
      séance est détachée d'abord (ligne ci-dessus) : le plan vide n'est enregistré nulle part.
    */
    if (serveur) {
      useDiagram.getState().loadClasseur({ title: 'Nouveau schéma réseau', pages: [emptyDiagram()], activePage: 0 })
      useDiagram.setState({ presse: null })
      clearLocal()
    }
  },

  refreshProjects: async () => {
    try {
      set({ projects: await api.listDiagrams() })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Liste des schémas indisponible.' })
    }
  },

  open: async (id) => {
    try {
      const loaded = await api.fetchDiagram(id)
      // Le serveur rend le document tel qu'il a été enregistré : une page ou plusieurs.
      const classeur = parseClasseur(loaded.diagram)
      const lecteur = !canEdit(get().user)
      useDiagram.getState().loadClasseur({
        ...classeur,
        // Un lecteur ne doit rien pouvoir modifier : toutes les pages s'ouvrent verrouillées.
        pages: classeur.pages.map((page) => ({ ...page, locked: page.locked || lecteur || undefined })),
      })
      ecrire(LAST_PROJECT_KEY, id)
      // Ouvert pour de bon : la reprise d'office redevient possible.
      ecrire(SANS_REPRISE_KEY, null)
      set({ currentId: id, version: loaded.version, conflict: false, error: null, savedAt: loaded.updatedAt })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Ouverture impossible.' })
    }
  },

  fermer: () => {
    ecrire(LAST_PROJECT_KEY, null)
    ecrire(SANS_REPRISE_KEY, '1')
    set({ currentId: null, version: null, savedAt: null, conflict: false, saving: false })
  },

  createProject: async (title, from = 'empty') => {
    try {
      const base =
        from === 'current'
          ? useDiagram.getState().classeur()
          : { title, pages: [emptyDiagram()], activePage: 0 }
      const classeur = { ...base, title, pages: base.pages.map((page) => ({ ...page, title })) }
      const created = await api.createDiagram(title, classeurJson(classeur))
      await get().refreshProjects()
      set({ currentId: created.id, version: created.version, conflict: false, savedAt: new Date().toISOString() })
      ecrire(LAST_PROJECT_KEY, created.id)
      ecrire(SANS_REPRISE_KEY, null)
      // Le plan de travail suit ce que l'on vient de créer, vide ou repris.
      useDiagram.getState().loadClasseur(classeur)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Création impossible.' })
    }
  },

  removeProject: async (id) => {
    try {
      await api.deleteDiagram(id)
      if (get().currentId === id) set({ currentId: null, version: null })
      await get().refreshProjects()
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Suppression impossible.' })
    }
  },

  /**
   * Enregistrement sur le serveur, avec contrôle de version. En cas de conflit, rien n'est
   * écrasé : l'utilisateur est prévenu et choisit de recharger ou de forcer.
   */
  save: async (options) => {
    const { currentId, version, user } = get()
    if (!currentId || !canEdit(user)) return
    set({ saving: true, error: null })
    try {
      const result = await api.saveDiagram(
        currentId,
        classeurJson(useDiagram.getState().classeur()),
        options?.force ? null : version,
      )
      set({ version: result.version, savedAt: result.updatedAt, saving: false, conflict: false })
    } catch (error) {
      if (error instanceof api.ApiError && error.status === 409) {
        set({ saving: false, conflict: true, error: error.message })
        return
      }
      set({ saving: false, error: error instanceof Error ? error.message : 'Enregistrement impossible.' })
    }
  },

  setProjectsOpen: (projectsOpen) => set({ projectsOpen }),
  setUsersOpen: (usersOpen) => set({ usersOpen }),
  dismissError: () => set({ error: null }),
}))
