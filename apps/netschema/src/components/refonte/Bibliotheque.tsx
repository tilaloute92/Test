import { useMemo, useState } from 'react'
import { ARCHITECTURES } from '../../lib/architectures'
import { ajouterRecent, basculerFamille, CLE_RECENTS, familleOuverte, lireRecents, recentsConnus } from '../../lib/bibliotheque'
import { deviceMeta, familyGroups, hasDevice, LINKS, searchDevices, type DeviceMeta } from '../../lib/catalog'
import { DRAG_MIME } from '../../lib/dnd'
import { DeviceIcon } from '../../lib/icons'
import { GRID, useDiagram } from '../../store/useDiagram'
import type { DeviceKind, LinkKind } from '../../types'
import { FigureType } from '../FigureType'
import { Icone } from './Icone'

/**
 * Bibliothèque de l'éditeur (bandeau de gauche de la nouvelle interface).
 *
 * Trois volets au lieu d'une seule liste : les équipements, les architectures toutes faites,
 * la légende. Les équipements se présentent en grille de pictogrammes, comme la bibliothèque
 * de formes de Cloudairy — on reconnaît un pare-feu à sa forme plus vite qu'on ne lit son nom
 * dans une liste de cent lignes — avec, en tête, ceux qu'on vient de poser : un schéma se
 * monte avec une dizaine de types, toujours les mêmes.
 */

type Volet = 'equipements' | 'modeles' | 'legende'

const VOLETS: { id: Volet; label: string }[] = [
  { id: 'equipements', label: 'Équipements' },
  { id: 'modeles', label: 'Modèles' },
  { id: 'legende', label: 'Légende' },
]

function recentsDuPoste(): string[] {
  try {
    return lireRecents(localStorage.getItem(CLE_RECENTS))
  } catch {
    return []
  }
}

export function Bibliotheque() {
  const addNode = useDiagram((s) => s.addNode)
  const catalogRevision = useDiagram((s) => s.catalogRevision)
  const verrouille = useDiagram((s) => s.diagram.locked === true || s.viewMode === 'logique')
  const vide = useDiagram((s) => s.diagram.nodes.length === 0)
  const [volet, setVolet] = useState<Volet>('equipements')
  const [recherche, setRecherche] = useState('')
  const [bascules, setBascules] = useState<Set<string>>(new Set())
  const [recents, setRecents] = useState<string[]>(recentsDuPoste)

  const familles = useMemo(() => {
    void catalogRevision
    return familyGroups()
  }, [catalogRevision])
  const resultats = useMemo(() => {
    void catalogRevision
    return recherche.trim() ? searchDevices(recherche).slice(0, 60) : null
  }, [recherche, catalogRevision])
  const recentsAffiches = useMemo(() => {
    void catalogRevision
    return recentsConnus(recents, hasDevice).map((kind) => deviceMeta(kind))
  }, [recents, catalogRevision])
  const total = familles.reduce((somme, famille) => somme + famille.devices.length, 0)

  const retenir = (kind: string) =>
    setRecents((courants) => {
      const suite = ajouterRecent(courants, kind)
      try {
        localStorage.setItem(CLE_RECENTS, JSON.stringify(suite))
      } catch {
        // Stockage indisponible : les récents valent pour la séance.
      }
      return suite
    })

  /** Ajout au clic : l'équipement apparaît au centre de la zone visible. */
  const poser = (kind: DeviceKind) => {
    const { view, canvasSize, snap } = useDiagram.getState()
    const x = (canvasSize.width / 2 - view.tx) / view.zoom
    const y = (canvasSize.height / 2 - view.ty) / view.zoom
    addNode(kind, snap ? Math.round(x / GRID) * GRID : Math.round(x), snap ? Math.round(y / GRID) * GRID : Math.round(y))
    retenir(kind)
  }

  const tuiles = (types: DeviceMeta[], familleVisible = false) => (
    <div className="grid grid-cols-3 gap-1">
      {types.map((type) => (
        <Tuile key={type.id} type={type} verrouille={verrouille} familleVisible={familleVisible} onPoser={poser} onGlisse={retenir} />
      ))}
    </div>
  )

  return (
    <aside aria-label="Bibliothèque" className="flex w-[17rem] shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between px-3 pt-2.5">
        <h2 className="text-[13px] font-semibold text-slate-900">Bibliothèque</h2>
        <button
          type="button"
          onClick={() => useDiagram.getState().setPanelOpen('palette', false)}
          title="Masquer la bibliothèque"
          aria-label="Masquer la bibliothèque"
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <Icone nom="replier" taille={16} />
        </button>
      </div>

      <div role="tablist" aria-label="Volets de la bibliothèque" className="mx-3 mt-2 flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
        {VOLETS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={volet === item.id}
            onClick={() => setVolet(item.id)}
            className={`flex-1 rounded-md px-1.5 py-1 text-[12px] font-medium transition ${
              volet === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {volet === 'equipements' && (
        <>
          <div className="px-3 pt-2.5">
            <label className="relative block">
              <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-slate-400">
                <Icone nom="recherche" taille={15} />
              </span>
              <input
                value={recherche}
                onChange={(event) => setRecherche(event.target.value)}
                aria-label="Rechercher un type d’équipement"
                placeholder="Pare-feu, k8s, sd-wan…"
                className="w-full rounded-lg border border-slate-200 py-1.5 pl-7 pr-2 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <p className="pt-1.5 text-[11px] leading-snug text-slate-500">
              {verrouille
                ? 'Schéma en lecture seule : déverrouillez-le pour poser un équipement.'
                : resultats
                  ? `${resultats.length} type(s) trouvé(s)`
                  : `${total} types — cliquez, ou glissez sur le plan`}
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1.5">
            {resultats ? (
              resultats.length > 0 ? (
                tuiles(resultats, true)
              ) : (
                <p className="px-1 py-3 text-[12px] leading-relaxed text-slate-500">
                  Aucun type ne correspond. Vous pouvez en créer un dans le volet Catalogue des propriétés.
                </p>
              )
            ) : (
              <>
                {recentsAffiches.length > 0 && (
                  <section className="pb-2">
                    <h3 className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Récents</h3>
                    {tuiles(recentsAffiches)}
                  </section>
                )}
                {familles.map((famille, index) => {
                  const ouverte = familleOuverte(famille.title, index, bascules)
                  return (
                    <section key={famille.title} className="border-t border-slate-100 first:border-t-0">
                      <button
                        type="button"
                        aria-expanded={ouverte}
                        onClick={() => setBascules((courantes) => basculerFamille(courantes, famille.title))}
                        className="flex w-full items-center gap-1 px-1 py-1.5 text-left text-[12px] font-semibold text-slate-700 hover:text-slate-900"
                      >
                        <Icone nom={ouverte ? 'chevron-bas' : 'deplier'} taille={13} className="shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1 truncate">{famille.title}</span>
                        <span className="text-[11px] font-normal tabular-nums text-slate-400">{famille.devices.length}</span>
                      </button>
                      {ouverte && <div className="pb-2">{tuiles(famille.devices)}</div>}
                    </section>
                  )
                })}
              </>
            )}
          </div>
        </>
      )}

      {volet === 'modeles' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2.5">
          <button
            type="button"
            onClick={() => useDiagram.getState().ouvrirModeles()}
            className="mb-3 w-full rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50"
          >
            <span className="block text-[12.5px] font-semibold text-slate-800">Schémas préparés…</span>
            <span className="block pt-0.5 text-[11.5px] leading-snug text-slate-500">
              Dix schémas finis, du plus simple au plus complexe, avec aperçu. Ils s’ouvrent sur une page libre.
            </span>
          </button>
          <h3 className="pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Ossatures</h3>
          <p className="pb-2 text-[11.5px] leading-snug text-slate-500">
            Une architecture complète en un clic, à compléter ensuite.{' '}
            {vide ? 'Le plan est vide : elle s’y posera et sera cadrée.' : 'Elle s’ajoute à ce qui est déjà sur le plan.'}
          </p>
          <ul className="flex flex-col gap-1.5">
            {ARCHITECTURES.map((architecture) => (
              <li key={architecture.id}>
                <button
                  type="button"
                  disabled={verrouille}
                  onClick={() => useDiagram.getState().poserArchitecture(architecture.id)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block text-[12.5px] font-semibold text-slate-800">{architecture.titre}</span>
                  <span className="block pt-0.5 text-[11.5px] leading-snug text-slate-500">{architecture.resume}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {volet === 'legende' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2.5">
          <h3 className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Liaisons</h3>
          <ul className="flex flex-col gap-1.5">
            {(Object.keys(LINKS) as LinkKind[]).map((kind) => {
              const meta = LINKS[kind]
              return (
                <li key={kind} className="flex items-center gap-2 text-[12px] text-slate-700">
                  <svg width="30" height="8" aria-hidden className="shrink-0">
                    <line x1="1" y1="4" x2="29" y2="4" stroke={meta.color} strokeWidth={meta.width} strokeDasharray={meta.dash} strokeLinecap="round" />
                  </svg>
                  {meta.label}
                </li>
              )
            })}
          </ul>
          <p className="pt-1.5 text-[11.5px] leading-snug text-slate-500">Pointillés larges : liaison de secours.</p>

          <h3 className="pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Haute disponibilité</h3>
          <ul className="flex flex-col gap-1.5 text-[12px] leading-snug text-slate-600">
            <li>
              <span className="font-semibold text-emerald-700">ACTIF</span> / <span className="font-semibold text-slate-700">PASSIF</span> /{' '}
              <span className="font-semibold text-blue-700">A/A</span> / <span className="font-semibold text-yellow-700">QUORUM</span> — rôle dans la grappe
            </li>
            <li>
              <span className="font-semibold text-yellow-700">⚡ A/B</span> — double alimentation électrique
            </li>
            <li>Cadre de couleur — grappe et son adresse virtuelle</li>
            <li>Pastille rouge — point de défaillance unique détecté</li>
          </ul>
        </div>
      )}
    </aside>
  )
}

function Tuile({
  type,
  verrouille,
  familleVisible,
  onPoser,
  onGlisse,
}: {
  type: DeviceMeta
  verrouille: boolean
  familleVisible: boolean
  onPoser: (kind: DeviceKind) => void
  onGlisse: (kind: string) => void
}) {
  const symboles = useDiagram((s) => s.apparence === 'symboles')
  return (
    <button
      type="button"
      draggable={!verrouille}
      disabled={verrouille}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_MIME, type.id)
        event.dataTransfer.effectAllowed = 'copy'
      }}
      // Le plan accepte le dépôt en « copie » : toute autre issue veut dire qu'il n'a rien reçu.
      onDragEnd={(event) => {
        if (event.dataTransfer.dropEffect === 'copy') onGlisse(type.id)
      }}
      onClick={() => onPoser(type.id)}
      title={[type.label, familleVisible ? type.family : null, ...(type.aliases ?? [])].filter(Boolean).join(' · ')}
      className="group flex min-w-0 flex-col items-center gap-1 rounded-lg border border-transparent px-1 pb-1.5 pt-2 text-center transition hover:border-slate-200 hover:bg-slate-50 focus-visible:border-blue-400 focus-visible:outline-none active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-45"
    >
      {/* La tuile montre ce qui sera posé : la figure du type en symboles, le pictogramme en cartes. */}
      {symboles ? (
        <svg width="45" height="34" viewBox="0 0 80 60" aria-hidden data-figure className="shrink-0 transition group-hover:scale-105">
          <FigureType type={type} />
        </svg>
      ) : (
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition group-hover:scale-105"
          style={{ backgroundColor: type.fill, border: `1px solid ${type.accent}40` }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
            <DeviceIcon icon={type.icon} color={type.accent} />
          </svg>
        </span>
      )}
      <span className="line-clamp-2 w-full break-words text-[10.5px] leading-tight text-slate-700">{type.label}</span>
    </button>
  )
}
