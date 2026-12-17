import { useState } from 'react'
import { useDiagram } from '../../store/useDiagram'
import { Icone } from './Icone'

/**
 * Dock de l'éditeur.
 *
 * Emprunté à Cloudairy, où tout ce qui sert à dessiner tient « in the dock at the bottom »
 * et où l'on demande un diagramme dans une conversation posée à côté du tableau. Les outils
 * de dessin quittent donc la barre du haut pour le bas du plan, près de la main ; et un champ
 * reçoit une demande tapée — « ajoute deux switchs d'accès » — exécutée par le même moteur
 * que la commande vocale.
 *
 * Ce moteur est celui de l'application, pas un service d'IA : il comprend une langue de
 * commandes, répond ce qu'il a fait, et dit quand il n'a pas compris.
 */
export function Dock() {
  const mode = useDiagram((s) => s.mode)
  const zoom = useDiagram((s) => s.view.zoom)
  const verrouille = useDiagram((s) => s.diagram.locked === true || s.viewMode === 'logique')
  const paletteOuverte = useDiagram((s) => s.paletteOpen)
  const inspecteurOuvert = useDiagram((s) => s.inspectorOpen)
  const [demande, setDemande] = useState('')
  const [reponse, setReponse] = useState<{ ok: boolean; message: string } | null>(null)
  const store = useDiagram.getState

  const zoomer = (facteur: number) => {
    const { canvasSize, zoomAt } = store()
    zoomAt(facteur, canvasSize.width / 2, canvasSize.height / 2)
  }
  const executer = () => {
    const texte = demande.trim()
    if (!texte) return
    setReponse(store().runVoiceCommand(texte))
    setDemande('')
  }

  const outil = (actif: boolean) =>
    `flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
      actif ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
    }`
  // Un bandeau affiché n'est pas un outil en main : il se marque plus discrètement.
  const bascule = (ouvert: boolean) =>
    `flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium transition ${
      ouvert ? 'bg-slate-200 text-slate-900' : 'text-slate-600 hover:bg-slate-100'
    }`
  const separateur = <span className="mx-0.5 h-5 w-px shrink-0 bg-slate-200" />

  return (
    <div className="relative shrink-0 border-t border-slate-200 bg-white">
      {reponse && (
        <p
          role="status"
          className={`absolute bottom-full right-3 mb-2 flex max-w-[640px] items-start gap-2 rounded-xl px-3 py-2 text-[12.5px] leading-snug shadow-lg ring-1 ${
            reponse.ok ? 'bg-white text-slate-800 ring-slate-200' : 'bg-amber-50 text-amber-900 ring-amber-200'
          }`}
        >
          <span className="min-w-0 flex-1">{reponse.message}</span>
          <button type="button" onClick={() => setReponse(null)} aria-label="Fermer la réponse" className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-100">
            <Icone nom="fermer" taille={14} />
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1 px-3 py-1.5">
        <button type="button" className={outil(mode === 'select')} onClick={() => store().setMode('select')} title="Sélectionner et déplacer (Échap)">
          <Icone nom="selection" taille={16} />
          <span className="hidden 2xl:inline">Sélection</span>
        </button>
        <button type="button" className={outil(mode === 'connect')} disabled={verrouille} onClick={() => store().setMode(mode === 'connect' ? 'select' : 'connect')} title="Relier deux équipements (L)">
          <Icone nom="relier" taille={16} />
          <span className="hidden 2xl:inline">Relier</span>
        </button>
        {separateur}
        <button type="button" className={outil(false)} disabled={verrouille} onClick={() => store().addAnnotation('note')} title="Poser une note (N)">
          <Icone nom="note" taille={16} />
          <span className="hidden 2xl:inline">Note</span>
        </button>
        <button type="button" className={outil(false)} disabled={verrouille} onClick={() => store().addAnnotation('zone')} title="Encadrer un périmètre">
          <Icone nom="cadre" taille={16} />
          <span className="hidden 2xl:inline">Cadre</span>
        </button>
        <button type="button" className={outil(false)} disabled={verrouille} onClick={() => store().addAnnotation('arrow')} title="Poser une flèche de renvoi">
          <Icone nom="fleche" taille={16} />
          <span className="hidden 2xl:inline">Flèche</span>
        </button>
        {separateur}
        <button type="button" className={outil(false)} disabled={verrouille} onClick={() => store().applyAutoLayout()} title="Replacer automatiquement les équipements">
          <Icone nom="ranger" taille={16} />
          <span className="hidden 2xl:inline">Ranger</span>
        </button>
        <button
          type="button"
          className={outil(false)}
          disabled={verrouille}
          onClick={() => store().clearAllLinkRoutes()}
          title="Remettre toutes les liaisons au tracé automatique : points de passage, accroches et étiquettes déplacées sont effacés (Ctrl+Z pour annuler)"
        >
          <Icone nom="retracer" taille={16} />
          <span className="hidden 2xl:inline">Retracer</span>
        </button>
        <button type="button" className={outil(false)} onClick={() => store().fitView()} title="Ajuster à la fenêtre">
          <Icone nom="ajuster" taille={16} />
          <span className="hidden 2xl:inline">Ajuster</span>
        </button>
        <span className="flex items-center">
          <button type="button" className={outil(false)} onClick={() => zoomer(0.85)} title="Dézoomer" aria-label="Dézoomer">
            −
          </button>
          <span className="w-10 text-center text-[12px] tabular-nums text-slate-600">{Math.round(zoom * 100)}%</span>
          <button type="button" className={outil(false)} onClick={() => zoomer(1.18)} title="Zoomer" aria-label="Zoomer">
            +
          </button>
        </span>
        {separateur}
        <button type="button" className={bascule(paletteOuverte)} onClick={() => store().setPanelOpen('palette', !paletteOuverte)} title="Bibliothèque d’équipements (bandeau de gauche)">
          <Icone nom="bibliotheque" taille={16} />
          <span className="hidden 2xl:inline">Bibliothèque</span>
        </button>
        <button type="button" className={bascule(inspecteurOuvert)} onClick={() => store().setPanelOpen('inspecteur', !inspecteurOuvert)} title="Propriétés de la sélection (bandeau de droite)">
          <Icone nom="proprietes" taille={16} />
          <span className="hidden 2xl:inline">Propriétés</span>
        </button>

        <form
          className="ml-auto flex min-w-[320px] flex-1 items-center gap-1.5 sm:max-w-[620px]"
          onSubmit={(event) => {
            event.preventDefault()
            executer()
          }}
        >
          <input
            value={demande}
            onChange={(event) => setDemande(event.target.value)}
            aria-label="Demander une modification du schéma"
            placeholder="Demandez : « ajoute deux switchs d’accès », « relie-le à SW-CORE-01 »…"
            className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          />
          <button type="submit" disabled={!demande.trim()} className="h-8 rounded-lg bg-blue-600 px-3 text-[12.5px] font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40">
            Exécuter
          </button>
          <button type="button" onClick={() => store().basculerEcoute()} title="Dicter (F2)" aria-label="Dicter" className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 transition hover:bg-slate-50">
            <Icone nom="micro" taille={16} />
          </button>
        </form>
      </div>
    </div>
  )
}
