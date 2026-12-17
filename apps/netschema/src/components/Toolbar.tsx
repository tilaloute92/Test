import { MenuAffichage } from './refonte/MenuAffichage'
import { VUES_LOGIQUES, type VueLogique } from '../lib/vlanViews'
import { useMemo, useRef } from 'react'
import { Btn, Menu, MenuItem, MenuSeparator } from './ui'
import { enregistrerProjet, exporterImage, ouvrirProjet } from './actionsDocument'
import { USAGES_VLAN, usagesVlans } from '../lib/vlanUsage'
import { useDiagram } from '../store/useDiagram'
import { VIEW_MODES } from '../lib/viewModes'
import { STYLES_AU_MENU, recetteDe, type StyleRendu } from '../lib/rendu'
import type { DetailLevel, OsiView, UsageVlan, ViewMode, VlanDef } from '../types'
import { useAudit } from '../store/useAudit'

/** Tableau vide partagé : une constante, pour que le sélecteur rende toujours la même valeur. */
const SANS_VLAN: VlanDef[] = []

/**
 * `compact` : la nouvelle interface a déplacé les outils de dessin dans le dock du bas et la
 * recherche dans la barre du haut. La barre ne garde alors que ce qui règle la lecture du
 * schéma et le document — une ligne au lieu de deux.
 */
export function Toolbar({ svgRef, compact = false }: { svgRef: React.RefObject<SVGSVGElement | null>; compact?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const title = useDiagram((s) => s.diagram.title)
  const mode = useDiagram((s) => s.mode)
  const zoom = useDiagram((s) => s.view.zoom)
  const canUndo = useDiagram((s) => s.past.length > 0)
  const canRedo = useDiagram((s) => s.future.length > 0)
  const hasSelection = useDiagram(
    (s) => s.selectedNodes.length + s.selectedLinks.length + s.selectedAnnotations.length > 0,
  )
  const report = useAudit()
  const detail = useDiagram((s) => s.detail)
  const osi = useDiagram((s) => s.osi)
  const vueLogique = useDiagram((s) => s.vueLogique)
  const vlanFocus = useDiagram((s) => s.vlanFocus)
  // `?? []` dans un sélecteur rendrait un tableau neuf à chaque appel, donc une boucle
  // de rendu sans fin : on garde la valeur du magasin et on la remplace à l'usage.
  const vlans = useDiagram((s) => s.diagram.vlans) ?? SANS_VLAN
  const document_ = useDiagram((s) => s.diagram)
  const vlanPropagation = useDiagram((s) => s.vlanPropagation)
  const usagesVlan = useMemo(
    () => (vlans.length > 0 ? usagesVlans(document_, vlanPropagation) : new Map<string, UsageVlan>()),
    [document_, vlanPropagation, vlans.length],
  )
  const viewMode = useDiagram((s) => s.viewMode)
  const apparence = useDiagram((s) => s.apparence)
  const rendu = useDiagram((s) => s.rendu)
  // Une vue logique est une lecture calculée du document : on n'y dessine pas.
  const locked = useDiagram((s) => s.diagram.locked === true || s.viewMode === 'logique')
  const paletteOpen = useDiagram((s) => s.paletteOpen)
  const inspectorOpen = useDiagram((s) => s.inspectorOpen)
  const labelsLocked = useDiagram((s) => s.diagram.labelsLocked === true)

  const store = useDiagram.getState

  const exportImage = (format: 'svg' | 'png') => exporterImage(svgRef.current, format)
  const saveProject = enregistrerProjet
  const openProject = ouvrirProjet

  return (
    <header
      className={`flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 ${
        // En compact, des groupes entiers disparaissent : deux séparateurs voisins n'en font qu'un.
        compact ? '[&>.sep+.sep]:hidden [&>.sep:first-child]:hidden' : ''
      }`}
    >
      {!compact && (
        <>
          <div className="flex items-center gap-2 pr-2">
            {!compact && (
              <span className="rounded-md bg-slate-900 px-2 py-1 text-[11px] font-bold tracking-wide text-white">
                NETSCHEMA
              </span>
            )}
            <input
              value={title}
              onChange={(event) => store().setTitle(event.target.value)}
              className="w-56 rounded-lg border border-transparent px-2 py-1 text-[15px] font-semibold text-slate-800 outline-none hover:border-slate-200 focus:border-blue-500"
            />
          </div>

          <Separator />
        </>
      )}

      <Btn onClick={() => store().undo()} disabled={!canUndo} title="Annuler (Ctrl+Z)">↶</Btn>
      <Btn onClick={() => store().redo()} disabled={!canRedo} title="Rétablir (Ctrl+Maj+Z)">↷</Btn>

      <Separator />

      {!compact && (
        <>
          <button
            type="button"
            onClick={() => store().setCommandOpen(true)}
            title="Palette de commandes (Ctrl+K)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] text-slate-500 transition hover:bg-slate-50"
          >
            Rechercher
            <kbd className="rounded border border-slate-200 bg-slate-50 px-1 text-[10px] text-slate-500">Ctrl K</kbd>
          </button>

          <Separator />

          <Btn
            variant={mode === 'connect' ? 'active' : 'default'}
            onClick={() => store().setMode(mode === 'connect' ? 'select' : 'connect')}
            disabled={locked}
            title="Relier deux équipements (L)"
          >
            Relier
          </Btn>
        </>
      )}
      {/* En compact, la sélection a sa propre barre d'actions, posée sur le plan. */}
      {!compact && (
        <>
          <Btn
            onClick={() => {
              const copies = store().duplicateSelection()
              store().notify(
                copies.length > 0
                  ? `${copies.length} copie(s) posée(s) à côté de l’original.`
                  : 'Sélectionnez d’abord ce qu’il faut dupliquer.',
              )
            }}
            disabled={locked || !hasSelection}
            title="Dupliquer la sélection (Ctrl+D) — Alt + glisser pour dupliquer à la souris"
          >
            Dupliquer
          </Btn>
          <Btn
            onClick={() => store().setDuplicateOpen(true)}
            disabled={locked || !hasSelection}
            title="Dupliquer en série : plusieurs copies renommées et réadressées (Ctrl+Maj+D)"
          >
            En série…
          </Btn>
          <Btn variant="danger" onClick={() => store().deleteSelection()} disabled={locked || !hasSelection} title="Supprimer (Suppr)">
            Supprimer
          </Btn>
        </>
      )}

      {!compact && (
        <>
          {/*
            Annoter : ce qu'un schéma ne peut pas dire avec des boîtes et des traits — une
            réserve, un périmètre de travaux, un renvoi.
          */}
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              disabled={locked}
              onClick={() => store().addAnnotation('note')}
              title="Poser une note sur le plan (double-clic pour en saisir le texte)"
              className="rounded-md px-2 py-1 text-[12.5px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ✎ Note
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => store().addAnnotation('zone')}
              title="Encadrer un périmètre (lot de travaux, phase de migration…)"
              className="rounded-md px-2 py-1 text-[12.5px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ▭ Cadre
            </button>
            <button
              type="button"
              disabled={locked}
              onClick={() => store().addAnnotation('arrow')}
              title="Poser une flèche de renvoi"
              className="rounded-md px-2 py-1 text-[12.5px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ↗ Flèche
            </button>
          </div>
        </>
      )}

      <Separator />

      {/* Verrous : celui du schéma protège tout le document, celui des étiquettes fige leur place. */}
      <button
        type="button"
        onClick={() => store().setLocked(!locked)}
        title={
          locked
            ? 'Schéma verrouillé (lecture seule) — cliquer pour déverrouiller'
            : 'Verrouiller le schéma : plus aucune modification possible'
        }
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition ${
          locked
            ? 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <rect x="4" y="11" width="16" height="10" rx="2" />
          {locked ? <path d="M8 11V7a4 4 0 0 1 8 0v4" /> : <path d="M8 11V7a4 4 0 0 1 7.5-2" />}
        </svg>
        {compact ? (locked ? 'Verrouillé' : null) : locked ? 'Verrouillé' : 'Verrouiller'}
      </button>
      <button
        type="button"
        onClick={() => store().setLabelsLocked(!labelsLocked, labelsLocked ? undefined : store().labelPlacements())}
        disabled={locked}
        title={
          labelsLocked
            ? 'Étiquettes figées à leur place — cliquer pour les libérer'
            : 'Figer les étiquettes de liaison à leur place actuelle'
        }
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
          labelsLocked
            ? 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M4 7h16M4 12h10M4 17h7" strokeLinecap="round" />
        </svg>
        {!compact && 'Étiquettes'}
      </button>

      <Separator />

      {!compact && (
        <>
          <Btn
            variant="primary"
            onClick={() => store().applyAutoLayout()}
            disabled={locked}
            title="Replacer automatiquement les équipements"
          >
            Placement auto
          </Btn>
          <Btn
            onClick={() => store().clearAllLinkRoutes()}
            disabled={locked}
            title="Remettre toutes les liaisons au tracé automatique (Ctrl+Z pour annuler)"
          >
            Retracer
          </Btn>
          <Btn onClick={() => store().fitView()} title="Ajuster à la fenêtre">Ajuster</Btn>

          {/* Bandeaux latéraux : sur un portable, les masquer double la surface de travail. */}
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              title={paletteOpen ? 'Masquer la palette (bandeau de gauche)' : 'Afficher la palette'}
              onClick={() => store().setPanelOpen('palette', !paletteOpen)}
              className={`rounded-md px-2 py-1 text-[12.5px] font-medium transition ${
                paletteOpen ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ▤ Palette
            </button>
            <button
              type="button"
              title={inspectorOpen ? 'Masquer l’inspecteur (bandeau de droite)' : 'Afficher l’inspecteur'}
              onClick={() => store().setPanelOpen('inspecteur', !inspectorOpen)}
              className={`rounded-md px-2 py-1 text-[12.5px] font-medium transition ${
                inspectorOpen ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Inspecteur ▤
            </button>
          </div>
          <div className="flex items-center gap-1">
            <Btn variant="ghost" onClick={() => zoomFromCenter(0.85)} title="Dézoomer">−</Btn>
            <span className="w-11 text-center text-[12px] tabular-nums text-slate-500">
              {Math.round(zoom * 100)}%
            </span>
            <Btn variant="ghost" onClick={() => zoomFromCenter(1.18)} title="Zoomer">+</Btn>
          </div>
        </>
      )}

      {/* Mode de visualisation : trois lectures du même schéma. */}
      <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
        {VIEW_MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.hint}
            onClick={() => store().setViewMode(item.id as ViewMode)}
            className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium transition ${
              viewMode === item.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Apparence des équipements : le même plan, en symboles ou en cartes. */}
      <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Apparence des équipements">
        {(
          [
            ['symboles', 'Symboles', 'Équipements en symboles : une silhouette ou votre image par type, le nom dessous'],
            ['cartes', 'Cartes', 'Équipements en cartes : nom et détails dans un cadre'],
          ] as const
        ).map(([valeur, libelle, aide]) => (
          <button
            key={valeur}
            type="button"
            title={aide}
            aria-pressed={apparence === valeur}
            onClick={() => store().setApparence(valeur)}
            className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium transition ${
              apparence === valeur ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {libelle}
          </button>
        ))}
      </div>

      {/* Style de tracé des liaisons : le même plan, dessiné autrement. Rien ne bouge. */}
      <select
        value={rendu}
        onChange={(event) => store().setRendu(event.target.value as StyleRendu)}
        aria-label="Style des liaisons"
        title={`Style des liaisons — ${recetteDe(rendu).resume}`}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] font-medium text-slate-700 outline-none hover:bg-slate-50 focus:border-blue-500"
      >
        {STYLES_AU_MENU.map((recette) => (
          <option key={recette.id} value={recette.id}>
            Liaisons : {recette.label}
          </option>
        ))}
      </select>

      {/*
        Le mode logique se lit de trois façons. Le sélecteur n'apparaît que là : ailleurs, il
        n'aurait rien à régler.
      */}
      {viewMode === 'logique' && (
        <select
          value={vueLogique}
          onChange={(event) => store().setVueLogique(event.target.value as VueLogique)}
          title={VUES_LOGIQUES.find((item) => item.value === vueLogique)?.hint}
          className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1.5 text-[13px] font-medium text-blue-800 outline-none"
        >
          {VUES_LOGIQUES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      )}

      {/* En compact, tout ce qui règle ce qu'on voit tient dans un seul menu. */}
      {compact ? (
        <MenuAffichage />
      ) : (
        <>
      {/*
        Projecteur VLAN : disponible dans toutes les vues, parce que la question « par où
        passe ce VLAN ? » se pose aussi bien sur le plan physique que sur le plan logique.
      */}
      {vlans.length > 0 && (
        <select
          value={vlanFocus ?? ''}
          onChange={(event) => store().setVlanFocus(event.target.value || null)}
          title="Mettre un VLAN en avant : ce qui le porte ressort, le reste s’estompe"
          className={`max-w-[210px] truncate rounded-lg border px-2 py-1.5 text-[13px] outline-none ${
            vlanFocus ? 'border-blue-300 bg-blue-50 font-medium text-blue-800' : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          <option value="">Tous les VLAN</option>
          {vlans.map((vlan) => {
            // La nature se voit dès le choix : un VLAN d'interconnexion ne se cherche pas
            // comme un VLAN d'utilisateurs, et il ne se lit pas pareil en vue logique.
            const usage = usagesVlan.get(vlan.id) ?? 'service'
            const titre = vlan.name ? `VLAN ${vlan.id} — ${vlan.name}` : `VLAN ${vlan.id}`
            return (
              <option key={vlan.id} value={vlan.id}>
                {usage === 'service' ? titre : `${titre} · ${USAGES_VLAN[usage].court}`}
              </option>
            )
          })}
        </select>
      )}

      <select
        value={osi}
        onChange={(event) => store().setOsi(event.target.value as OsiView)}
        title="Couche du modèle OSI mise en avant"
        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] text-slate-700 outline-none"
      >
        <option value="all">Toutes couches</option>
        <option value="l1">L1 — physique</option>
        <option value="l2">L2 — liaison</option>
        <option value="l3">L3 — réseau</option>
      </select>

      <select
        value={detail}
        onChange={(event) => store().setDetail(event.target.value as DetailLevel)}
        title="Niveau de détail affiché"
        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] text-slate-700 outline-none"
      >
        <option value="full">Détail complet</option>
        <option value="no-endpoints">Sans les postes</option>
        <option value="summary">Synthèse</option>
      </select>
        </>
      )}

      <div className="ml-auto flex items-center gap-2">
        <Btn
          variant="primary"
          onClick={() => store().setAssistantOpen(true)}
          disabled={locked}
          title="Assistant de conception : décrire une architecture, ou faire proposer des corrections (Ctrl+J)"
        >
          ✦ Assistant
        </Btn>
        {/* En compact, l'import rapide est sur l'accueil et sous Ctrl+I : la ligne tient en une. */}
        {!compact && (
          <Btn onClick={() => store().setImportOpen(true)} disabled={locked} title="Importer une liste d'équipements (Ctrl+I)">
            Import rapide
          </Btn>
        )}
        {/* En compact, la robustesse se lit dans l'onglet HA de l'inspecteur, juste à côté, et sur l'accueil. */}
        {!compact && (
          <button
            type="button"
            onClick={() => store().setPanel('ha')}
            title="Ouvrir l'analyse de haute disponibilité"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  report.counts.critique > 0 ? '#dc2626' : report.counts.avertissement > 0 ? '#d97706' : '#059669',
              }}
            />
            Haute dispo
            <span className="tabular-nums text-slate-500">{report.score}</span>
          </button>
        )}

        <Separator />

        {/*
          Fichier et Exporter sont repliés.

          Sept boutons de bout de ligne — exemple, nouveau, enregistrer, ouvrir, trois formats
          — faisaient passer la barre à la ligne, et le plan commençait cent soixante-dix-huit
          pixels plus bas. Ce sont des commandes de début ou de fin de séance ; l'assistant,
          l'import rapide et la haute disponibilité restent sous la main parce qu'on s'en sert
          en travaillant.
        */}
        <Menu label="Fichier" title="Ouvrir, enregistrer, repartir à neuf">
          {(fermer) => (
            <>
              <MenuItem
                label="Enregistrer…"
                hint="Le projet au format .json"
                onClick={() => {
                  fermer()
                  saveProject()
                }}
              />
              <MenuItem
                label="Ouvrir…"
                hint="Un projet .json, ou un schéma draw.io"
                onClick={() => {
                  fermer()
                  fileRef.current?.click()
                }}
              />
              <MenuSeparator />
              <MenuItem
                label="Nouveau"
                hint="Repartir d’un schéma vide"
                onClick={() => {
                  fermer()
                  store().newDiagram()
                }}
              />
              <MenuItem
                label="Modèles préparés…"
                hint="Dix schémas finis, du plus simple au plus complexe"
                onClick={() => {
                  fermer()
                  store().ouvrirModeles()
                }}
              />
              <MenuItem
                label="Charger l’exemple"
                hint="L’architecture de démonstration"
                onClick={() => {
                  fermer()
                  store().loadSample()
                }}
              />
            </>
          )}
        </Menu>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,.drawio,.xml"
          className="hidden"
          onChange={(event) => {
            void openProject(event.target.files?.[0])
            event.target.value = ''
          }}
        />

        <Menu label="Exporter" title="Image, page autonome, dossier technique">
          {(fermer) => (
            <>
              <MenuItem
                label="SVG"
                hint="Vectoriel, pour un traitement de texte ou Visio"
                onClick={() => {
                  fermer()
                  void exportImage('svg')
                }}
              />
              <MenuItem
                label="PNG"
                hint="Image en double résolution"
                onClick={() => {
                  fermer()
                  void exportImage('png')
                }}
              />
              <MenuItem
                label="Page HTML…"
                hint="Autonome : choisissez les pages, les vues et les tableaux"
                onClick={() => {
                  fermer()
                  store().setExportHtmlOuvert(true)
                }}
              />
              <MenuSeparator />
              <MenuItem
                label="Dossier technique…"
                hint="L’onglet Dossier : page de garde, inventaire, réserves"
                onClick={() => {
                  fermer()
                  store().setAppView('dossier')
                }}
              />
            </>
          )}
        </Menu>
      </div>
    </header>
  )
}

function zoomFromCenter(factor: number) {
  const { canvasSize, zoomAt } = useDiagram.getState()
  zoomAt(factor, canvasSize.width / 2, canvasSize.height / 2)
}

function Separator() {
  return <span className="sep h-6 w-px bg-slate-200" />
}
