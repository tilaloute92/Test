import { useState, type ReactNode } from 'react'
import { deviceMeta, LINKS } from '../../lib/catalog'
import { DeviceIcon } from '../../lib/icons'
import { useAudit } from '../../store/useAudit'
import { useDiagram } from '../../store/useDiagram'
import { CatalogPanel } from '../CatalogPanel'
import { HaPanel } from '../HaPanel'
import { ImpactPanel } from '../ImpactPanel'
import { AnnotationForm, DocumentForm, LayoutForm, LinkForm, MultiNodeForm, NodeForm, ReadabilityForm } from '../Inspector'
import { VlanPanel } from '../VlanPanel'
import { Icone } from './Icone'

/**
 * Panneau de propriétés de l'éditeur (bandeau de droite de la nouvelle interface).
 *
 * L'inspecteur d'origine empilait tout sur une seule colonne : la sélection, puis la mise en
 * page, la lisibilité, le cartouche et les compteurs. On faisait défiler pour atteindre un
 * réglage du schéma, et la sélection partait hors de l'écran.
 *
 * Ici, quatre volets qui répondent chacun à une question :
 *   - Sélection — que puis-je changer sur ce que j'ai sous la main ?
 *   - Schéma    — comment le plan est-il rangé, habillé, signé ?
 *   - Analyse   — est-il robuste, cohérent, que casse une panne ?
 *   - Catalogue — quels types d'équipement ai-je à disposition ?
 * Le volet suit la sélection : choisir un équipement ouvre ses propriétés, la relâcher
 * ramène au schéma. Les formulaires sont ceux de l'inspecteur : rien n'a changé dedans.
 */

type Volet = 'selection' | 'schema' | 'analyse' | 'catalogue'

const ANALYSES = [
  ['ha', 'Haute dispo.'],
  ['osi', 'L2 / L3'],
  ['impact', 'Impact'],
] as const

function Section({ titre, defaut = true, children }: { titre: string; defaut?: boolean; children: ReactNode }) {
  const [ouverte, setOuverte] = useState(defaut)
  return (
    <section className="border-b border-slate-100 last:border-b-0">
      <button
        type="button"
        aria-expanded={ouverte}
        onClick={() => setOuverte(!ouverte)}
        className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-[12px] font-semibold uppercase tracking-wide text-slate-600 hover:text-slate-900"
      >
        <Icone nom={ouverte ? 'chevron-bas' : 'deplier'} taille={13} className="shrink-0 text-slate-400" />
        {titre}
      </button>
      {ouverte && <div className="px-4 pb-4">{children}</div>}
    </section>
  )
}

export function Proprietes() {
  const diagram = useDiagram((s) => s.diagram)
  const selectedNodes = useDiagram((s) => s.selectedNodes)
  const selectedLinks = useDiagram((s) => s.selectedLinks)
  const selectedAnnotations = useDiagram((s) => s.selectedAnnotations)
  const panel = useDiagram((s) => s.panel)
  const setPanel = useDiagram((s) => s.setPanel)
  const report = useAudit()

  const nodes = diagram.nodes.filter((n) => selectedNodes.includes(n.id))
  const link = diagram.links.find((l) => selectedLinks.includes(l.id))
  const annotation = (diagram.annotations ?? []).find((a) => selectedAnnotations.includes(a.id))
  const aSelection = nodes.length > 0 || Boolean(link) || Boolean(annotation)
  const alertes = report.counts.critique + report.counts.avertissement

  /*
    Sélection ou schéma : le volet suit la sélection, sauf si l'on a choisi l'autre à la main
    — et ce choix ne vaut que pour la sélection en cours. La clé la désigne : en changer
    oublie le choix, sans effet ni minuterie.
  */
  const cle = [...selectedNodes, ...selectedLinks, ...selectedAnnotations].join('|')
  const [choix, setChoix] = useState<{ cle: string; volet: 'selection' | 'schema' } | null>(null)
  const volet: Volet =
    panel === 'catalog'
      ? 'catalogue'
      : panel !== 'properties'
        ? 'analyse'
        : choix && choix.cle === cle
          ? choix.volet
          : aSelection
            ? 'selection'
            : 'schema'

  const ouvrir = (cible: Volet) => {
    if (cible === 'catalogue') setPanel('catalog')
    else if (cible === 'analyse') setPanel(panel === 'osi' || panel === 'impact' ? panel : 'ha')
    else {
      setPanel('properties')
      setChoix({ cle, volet: cible })
    }
  }

  // L'en-tête dit sur quoi l'on travaille.
  let titre = diagram.pageName || diagram.title || 'Schéma'
  let sousTitre = `${diagram.nodes.length} équipement(s) · ${diagram.links.length} liaison(s)`
  let vignette: ReactNode = <Icone nom="schema" taille={18} className="text-slate-500" />
  if (nodes.length === 1) {
    const meta = deviceMeta(nodes[0].kind)
    titre = nodes[0].name
    sousTitre = meta.label
    vignette = (
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
        <DeviceIcon icon={meta.icon} color={meta.accent} />
      </svg>
    )
  } else if (nodes.length > 1) {
    titre = `${nodes.length} équipements`
    sousTitre = 'Modification groupée'
  } else if (link) {
    const a = diagram.nodes.find((n) => n.id === link.from)?.name ?? '?'
    const b = diagram.nodes.find((n) => n.id === link.to)?.name ?? '?'
    titre = `${a} ↔ ${b}`
    sousTitre = `Liaison · ${LINKS[link.kind].label}`
    vignette = <Icone nom="relier" taille={18} className="text-slate-500" />
  } else if (annotation) {
    titre = 'Annotation'
    sousTitre = 'Note, cadre ou flèche posé sur le plan'
    vignette = <Icone nom="note" taille={18} className="text-slate-500" />
  }

  const VOLETS: { id: Volet; label: string; pastille?: number }[] = [
    { id: 'selection', label: 'Sélection' },
    { id: 'schema', label: 'Schéma' },
    { id: 'analyse', label: 'Analyse', pastille: alertes },
    { id: 'catalogue', label: 'Catalogue' },
  ]

  return (
    <aside aria-label="Propriétés" className="flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
      <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">{vignette}</span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[13.5px] font-semibold text-slate-900" title={titre}>
            {titre}
          </h2>
          <p className="truncate text-[11.5px] text-slate-500">{sousTitre}</p>
        </div>
        {nodes.length === 1 && (
          <button
            type="button"
            onClick={() => useDiagram.getState().ouvrirFiche(nodes[0].id)}
            title="Ouvrir la fiche de l’équipement"
            aria-label="Ouvrir la fiche de l’équipement"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <Icone nom="fiche" taille={16} />
          </button>
        )}
        <button
          type="button"
          onClick={() => useDiagram.getState().setPanelOpen('inspecteur', false)}
          title="Masquer les propriétés"
          aria-label="Masquer les propriétés"
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <Icone nom="deplier" taille={16} />
        </button>
      </header>

      <div role="tablist" aria-label="Volets des propriétés" className="mx-3 mt-2.5 flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
        {VOLETS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={volet === item.id}
            onClick={() => ouvrir(item.id)}
            className={`flex flex-1 items-center justify-center gap-1 rounded-md px-1 py-1.5 text-[12px] font-medium transition ${
              volet === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
            {item.pastille ? (
              <span
                className="rounded-full px-1 text-[9.5px] font-bold leading-[1.5] text-white"
                style={{ backgroundColor: report.counts.critique > 0 ? '#dc2626' : '#d97706' }}
              >
                {item.pastille}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pt-1">
        {volet === 'selection' && (
          <div className="px-4 py-3">
            {nodes.length === 1 && <NodeForm node={nodes[0]} />}
            {nodes.length > 1 && <MultiNodeForm nodes={nodes} />}
            {nodes.length === 0 && link && <LinkForm linkId={link.id} />}
            {nodes.length === 0 && !link && annotation && <AnnotationForm annotation={annotation} />}
            {!aSelection && (
              <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center">
                <p className="text-[12.5px] font-medium text-slate-700">Rien n’est sélectionné</p>
                <p className="pt-1 text-[12px] leading-relaxed text-slate-500">
                  Cliquez un équipement, une liaison ou une note pour en modifier les propriétés. Maj+clic pour en prendre
                  plusieurs.
                </p>
              </div>
            )}
          </div>
        )}

        {volet === 'schema' && (
          <>
            <Section titre="Mise en page">
              <LayoutForm nu />
            </Section>
            <Section titre="Lisibilité">
              <ReadabilityForm nu />
            </Section>
            <Section titre="Document" defaut={false}>
              <DocumentForm nu />
            </Section>
            <Section titre="En chiffres" defaut={false}>
              <dl className="grid grid-cols-2 gap-y-1 text-[12px] text-slate-600">
                <dt className="text-slate-500">Équipements</dt>
                <dd className="text-right font-medium tabular-nums">{diagram.nodes.length}</dd>
                <dt className="text-slate-500">Liaisons</dt>
                <dd className="text-right font-medium tabular-nums">{diagram.links.length}</dd>
                <dt className="text-slate-500">Zones</dt>
                <dd className="text-right font-medium tabular-nums">
                  {new Set(diagram.nodes.map((n) => n.zone?.trim()).filter(Boolean)).size}
                </dd>
                <dt className="text-slate-500">Positions figées</dt>
                <dd className="text-right font-medium tabular-nums">{diagram.nodes.filter((n) => n.pinned).length}</dd>
              </dl>
            </Section>
          </>
        )}

        {volet === 'analyse' && (
          <div className="flex flex-col gap-4 px-4 py-3">
            <div role="tablist" aria-label="Analyses" className="flex gap-1">
              {ANALYSES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={panel === id}
                  onClick={() => setPanel(id)}
                  className={`rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${
                    panel === id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {panel === 'ha' && <HaPanel />}
            {panel === 'osi' && <VlanPanel />}
            {panel === 'impact' && <ImpactPanel />}
          </div>
        )}

        {volet === 'catalogue' && (
          <div className="px-4 py-3">
            <CatalogPanel />
          </div>
        )}
      </div>
    </aside>
  )
}
