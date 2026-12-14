import { useState, type ReactNode } from 'react'
import { APP_VERSION } from '../../lib/version'
import { useDiagram } from '../../store/useDiagram'
import { canEdit, useSession } from '../../store/useSession'
import type { AppView } from '../../types'
import { Icone } from './Icone'

/**
 * Coque de la nouvelle interface.
 *
 * Trois emprunts, chacun pour ce qu'il résout :
 *  - la navigation latérale d'une console (SolarWinds, Scanopy) : les modules ne sont plus
 *    sept onglets d'égale importance, mais un parcours — voir l'état, documenter, alimenter,
 *    livrer ;
 *  - la recherche à une touche de Scanopy (« / ») ;
 *  - le « créer » toujours à portée de Cloudairy, dans la barre du haut.
 *
 * La coque ne refait aucun module : elle les range. Tout ce qui marchait marche pareil.
 */

interface Entree {
  id: AppView
  libelle: string
  icone: string
  /** Ce que le module répond, dit en une ligne dans l'infobulle. */
  aide: string
}

const GROUPES: { titre: string; entrees: Entree[] }[] = [
  { titre: 'Vue d’ensemble', entrees: [{ id: 'home', libelle: 'Accueil', icone: 'accueil', aide: 'État du document, points d’attention, création' }] },
  {
    titre: 'Documenter',
    entrees: [
      { id: 'diagram', libelle: 'Schéma', icone: 'schema', aide: 'Dessiner et lire le réseau' },
      { id: 'inventory', libelle: 'Inventaire', icone: 'inventaire', aide: 'Parc, garanties, responsables' },
      { id: 'racks', libelle: 'Baies', icone: 'baies', aide: 'Implantation physique en salle' },
      { id: 'flows', libelle: 'Flux', icone: 'flux', aide: 'Matrice de flux et traçage de chemin' },
    ],
  },
  { titre: 'Alimenter', entrees: [{ id: 'discovery', libelle: 'Découverte', icone: 'decouverte', aide: 'Relevés réseau à interpréter et à fusionner' }] },
  { titre: 'Livrer', entrees: [{ id: 'dossier', libelle: 'Dossier', icone: 'dossier', aide: 'Complétude, dossier technique, comparaison de versions' }] },
  { titre: 'Aide', entrees: [{ id: 'guide', libelle: 'Guide', icone: 'guide', aide: 'Mode d’emploi de l’application' }] },
]

const LIBELLES = Object.fromEntries(GROUPES.flatMap((groupe) => groupe.entrees.map((entree) => [entree.id, entree.libelle]))) as Record<AppView, string>

const CLE_MENU = 'netschema:menu'
function menuReplieAuDepart(): boolean {
  try {
    return localStorage.getItem(CLE_MENU) === 'replie'
  } catch {
    return false
  }
}

export function Coque({ children }: { children: ReactNode }) {
  const appView = useDiagram((s) => s.appView)
  const setAppView = useDiagram((s) => s.setAppView)
  const titre = useDiagram((s) => s.diagram.title)
  const page = useDiagram((s) => s.diagram.pageName)
  const equipements = useDiagram((s) => s.diagram.nodes.length)
  const voixOuverte = useDiagram((s) => s.voiceOpen)
  const [replie, setReplie] = useState(menuReplieAuDepart)
  const store = useDiagram.getState

  const basculerMenu = () => {
    const suivant = !replie
    setReplie(suivant)
    try {
      localStorage.setItem(CLE_MENU, suivant ? 'replie' : 'ouvert')
    } catch {
      // Stockage indisponible : le menu reprendra sa largeur au prochain lancement.
    }
  }

  return (
    <div className="flex h-screen w-screen bg-slate-100 text-slate-900">
      <aside
        aria-label="Navigation"
        className={`flex shrink-0 flex-col bg-slate-900 text-slate-300 transition-[width] duration-150 ${replie ? 'w-[56px]' : 'w-[208px]'}`}
      >
        <div className="flex h-12 items-center gap-2 px-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-[13px] font-bold text-white">N</span>
          {!replie && (
            <span className="min-w-0 leading-tight">
              <span className="block text-[13px] font-semibold tracking-wide text-white">NetSchema</span>
              <span className="block text-[10.5px] text-slate-400">v{APP_VERSION} · nouvelle interface</span>
            </span>
          )}
        </div>

        <nav className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 py-2">
          {GROUPES.map((groupe) => (
            <div key={groupe.titre}>
              {!replie && <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{groupe.titre}</p>}
              <ul className="flex flex-col gap-0.5">
                {groupe.entrees.map((entree) => {
                  const actif = appView === entree.id
                  return (
                    <li key={entree.id}>
                      <button
                        type="button"
                        title={replie ? `${entree.libelle} — ${entree.aide}` : entree.aide}
                        aria-current={actif ? 'page' : undefined}
                        onClick={() => setAppView(entree.id)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium transition ${
                          actif ? 'bg-white text-slate-900' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                        } ${replie ? 'justify-center' : ''}`}
                      >
                        <Icone nom={entree.icone} className="shrink-0" />
                        {!replie && <span className="min-w-0 flex-1 truncate">{entree.libelle}</span>}
                        {!replie && entree.id === 'inventory' && equipements > 0 && (
                          <span className={`rounded-full px-1.5 text-[10.5px] tabular-nums ${actif ? 'bg-slate-100 text-slate-600' : 'bg-white/10 text-slate-300'}`}>
                            {equipements}
                          </span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="flex flex-col gap-1 border-t border-white/10 px-2 py-2">
          {!replie && (
            <button
              type="button"
              onClick={() => store().setInterfaceUi('classique')}
              title="Revenir à l’interface d’origine. Rien n’est perdu : c’est le même document."
              className="rounded-lg px-2 py-1.5 text-left text-[12px] text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              ← Interface classique
            </button>
          )}
          <button
            type="button"
            onClick={basculerMenu}
            title={replie ? 'Déplier le menu' : 'Replier le menu'}
            aria-label={replie ? 'Déplier le menu' : 'Replier le menu'}
            className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-slate-400 transition hover:bg-white/10 hover:text-white ${replie ? 'justify-center' : ''}`}
          >
            <Icone nom={replie ? 'deplier' : 'replier'} taille={16} />
            {!replie && 'Replier'}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <p className="flex min-w-0 items-center gap-1.5 text-[13px]">
            <input
              value={titre}
              onChange={(event) => store().setTitle(event.target.value)}
              aria-label="Titre du document"
              title="Titre du document — cliquez pour le modifier"
              style={{ width: `calc(${Math.min(34, Math.max(4, titre.length * 0.95 + 1))}ch + 14px)` }}
              className="min-w-0 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[13.5px] font-semibold text-slate-800 outline-none hover:border-slate-200 focus:border-blue-500 focus:bg-white"
            />
            <span className="hidden text-slate-400 xl:inline">›</span>
            <span className="hidden truncate text-slate-600 xl:inline">{appView === 'home' ? 'Accueil' : `${LIBELLES[appView]}${appView === 'guide' ? '' : ` · ${page ?? 'Schéma'}`}`}</span>
          </p>

          <button
            type="button"
            onClick={() => store().setCommandOpen(true)}
            title="Chercher un équipement, une commande, un module (touche / ou Ctrl+K)"
            className="ml-auto flex w-44 max-w-[32vw] shrink-0 items-center xl:w-64 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[13px] text-slate-500 transition hover:border-slate-300 hover:bg-white"
          >
            <Icone nom="recherche" taille={15} />
            <span className="min-w-0 flex-1 truncate">Rechercher…</span>
            <kbd className="rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-500">/</kbd>
          </button>

          <button
            type="button"
            onClick={() => setAppView('home')}
            title="Créer : décrire un réseau, partir d’une architecture ou de l’inventaire"
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white transition hover:bg-blue-500"
          >
            <Icone nom="plus" taille={15} />
            Créer
          </button>

          <button
            type="button"
            onClick={() => store().basculerEcoute()}
            title="Commande vocale (F2)"
            aria-pressed={voixOuverte}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition ${
              voixOuverte ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Icone nom="micro" taille={15} />
            Voix
          </button>

          <EtatServeur />
        </header>

        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  )
}

/** Séance serveur : sous quel compte on travaille, et si le travail est enregistré. */
function EtatServeur() {
  const mode = useSession((s) => s.mode)
  const user = useSession((s) => s.user)
  const saving = useSession((s) => s.saving)
  const savedAt = useSession((s) => s.savedAt)
  const conflict = useSession((s) => s.conflict)
  const currentId = useSession((s) => s.currentId)
  if (mode !== 'server' || !user) return null
  const session = useSession.getState
  const libelle = conflict
    ? 'Conflit : rechargez'
    : saving
      ? 'Enregistrement…'
      : savedAt
        ? `Enregistré ${new Date(savedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
        : 'Non enregistré'
  const bouton = 'whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-40'
  return (
    <div className="flex shrink-0 items-center gap-1 border-l border-slate-200 pl-3">
      <button type="button" className={bouton} onClick={() => session().setProjectsOpen(true)} title="Schémas du serveur">
        Schémas
      </button>
      {user.role === 'admin' && (
        <button type="button" className={bouton} onClick={() => session().setUsersOpen(true)} title="Gérer les comptes">
          Comptes
        </button>
      )}
      {canEdit(user) && (
        <button
          type="button"
          onClick={() => void session().save()}
          disabled={!currentId || saving}
          title="Enregistrer sur le serveur (Ctrl+S)"
          className={`${bouton} ${conflict ? 'bg-red-50 text-red-700 hover:bg-red-100' : ''}`}
        >
          {libelle}
        </button>
      )}
      <span className="max-w-[9rem] truncate rounded-lg bg-slate-100 px-2 py-1 text-[11.5px] text-slate-700" title={`${user.displayName} — rôle : ${user.role}`}>
        {user.displayName}
      </span>
      <button type="button" className={bouton} onClick={() => void session().signOut()} title="Se déconnecter">
        Quitter
      </button>
    </div>
  )
}
