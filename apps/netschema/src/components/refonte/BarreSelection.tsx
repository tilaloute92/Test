import type { ReactNode } from 'react'
import { actionsSelection, type ActionSelection } from '../../lib/actionsSelection'
import { useDiagram } from '../../store/useDiagram'
import { Icone } from './Icone'

/**
 * Barre d'actions de la sélection, posée en haut du plan.
 *
 * Ce qu'on fait le plus souvent d'un équipement qu'on vient de choisir — le relier, le
 * dupliquer, le figer, ouvrir sa fiche, le supprimer — demandait un raccourci clavier à
 * connaître ou un détour par l'inspecteur. La barre apparaît avec la sélection et disparaît
 * avec elle ; elle ne propose que ce qui a un sens pour ce qui est sélectionné.
 */

const ICONES: Record<ActionSelection['id'], string> = {
  relier: 'relier',
  dupliquer: 'copie',
  serie: 'serie',
  figer: 'epingle',
  fiche: 'fiche',
  secours: 'etiquette',
  supprimer: 'corbeille',
}

function Bouton({ action, onClick, children }: { action: ActionSelection; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={action.inactif}
      title={action.aide}
      aria-pressed={action.actif}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-[12.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
        action.id === 'supprimer'
          ? 'text-red-700 hover:bg-red-50'
          : action.actif
            ? 'bg-slate-900 text-white hover:bg-slate-800'
            : 'text-slate-700 hover:bg-slate-100'
      }`}
    >
      {children}
    </button>
  )
}

export function BarreSelection() {
  const diagram = useDiagram((s) => s.diagram)
  const selectedNodes = useDiagram((s) => s.selectedNodes)
  const selectedLinks = useDiagram((s) => s.selectedLinks)
  const selectedAnnotations = useDiagram((s) => s.selectedAnnotations)
  const mode = useDiagram((s) => s.mode)
  const connectFrom = useDiagram((s) => s.connectFrom)
  const lectureSeule = useDiagram((s) => s.diagram.locked === true || s.viewMode === 'logique')

  const noeuds = diagram.nodes.filter((n) => selectedNodes.includes(n.id))
  const liaisons = diagram.links.filter((l) => selectedLinks.includes(l.id))
  const { titre, actions } = actionsSelection({
    noeuds,
    liaisons,
    annotations: selectedAnnotations.length,
    lectureSeule,
    enLiaison: mode === 'connect' && connectFrom !== null && selectedNodes.includes(connectFrom),
  })
  if (actions.length === 0) return null

  const executer = (id: ActionSelection['id']) => {
    const s = useDiagram.getState()
    if (id === 'relier') {
      // Second appui : on renonce à la liaison en cours.
      if (s.mode === 'connect' && s.connectFrom === noeuds[0]?.id) s.setMode('select')
      else {
        s.setMode('connect')
        s.setConnectFrom(noeuds[0].id)
      }
    } else if (id === 'dupliquer') {
      const copies = s.duplicateSelection()
      if (copies.length > 0) s.notify(`${copies.length} copie(s) posée(s) à côté de l’original.`)
    } else if (id === 'serie') s.setDuplicateOpen(true)
    else if (id === 'figer') s.updateNodes(noeuds.map((n) => n.id), { pinned: !noeuds.every((n) => n.pinned) })
    else if (id === 'fiche') s.ouvrirFiche(noeuds[0].id)
    else if (id === 'secours') for (const liaison of liaisons) s.updateLink(liaison.id, { redundant: !liaisons.every((l) => l.redundant) })
    else if (id === 'supprimer') s.deleteSelection()
  }

  return (
    // Le conteneur prend toute la largeur du plan et centre la barre : positionnée seule à
    // « left: 50 % », elle n'aurait eu que la moitié du plan pour s'étaler.
    <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex justify-center">
      <div
        role="toolbar"
        aria-label="Actions sur la sélection"
        className="pointer-events-auto flex min-w-0 max-w-full items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 px-1.5 py-1 shadow-lg backdrop-blur"
      >
        <span className="min-w-[3rem] max-w-[14rem] truncate px-2 text-[12.5px] font-semibold text-slate-900" title={titre}>
          {titre}
        </span>
        <span className="mx-0.5 h-5 w-px shrink-0 bg-slate-200" aria-hidden />
        {actions.map((action) => (
          <Bouton key={action.id} action={action} onClick={() => executer(action.id)}>
            <Icone nom={ICONES[action.id]} taille={15} />
            <span className="hidden lg:inline">{action.label}</span>
          </Bouton>
        ))}
      </div>
    </div>
  )
}
