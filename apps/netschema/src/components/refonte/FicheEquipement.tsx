import { useMemo } from 'react'
import { deviceMeta, ROLES } from '../../lib/catalog'
import { DeviceIcon } from '../../lib/icons'
import { STATUS_COLORS, STATUS_LABELS } from '../../lib/inventory'
import { ficheEquipement } from '../../lib/tableauDeBord'
import { useDiagram } from '../../store/useDiagram'
import { Icone } from './Icone'

/**
 * Fiche d'un équipement.
 *
 * Dans une console de supervision, cliquer le nom d'un nœud dans n'importe quel widget ouvre
 * sa page de détail : tout ce qu'on sait de lui au même endroit, et les alertes qui le
 * concernent. Ici, l'inspecteur du schéma sert à *modifier* un équipement ; la fiche sert à
 * le *lire* — son identité, ses liaisons vues de son côté, ce que son arrêt couperait, ce que
 * la relecture lui reproche. On y arrive depuis l'accueil, et on en repart vers le schéma.
 */
export function FicheEquipement() {
  const ouverte = useDiagram((s) => s.ficheOuverte)
  const diagram = useDiagram((s) => s.diagram)
  const pagesStockees = useDiagram((s) => s.pages)
  const pageActive = useDiagram((s) => s.activePage)
  const pages = useMemo(
    () => pagesStockees.map((page, index) => (index === pageActive ? diagram : page)),
    [pagesStockees, pageActive, diagram],
  )
  const fiche = useMemo(
    () => (ouverte ? ficheEquipement(pages, diagram.title, ouverte.page, ouverte.id) : null),
    [ouverte, pages, diagram.title],
  )
  const store = useDiagram.getState
  if (!ouverte) return null

  const fermer = () => store().fermerFiche()
  if (!fiche) {
    return (
      <Tiroir titre="Équipement introuvable" surFermer={fermer}>
        <p className="p-5 text-[13px] text-slate-600">Cet équipement n’existe plus sur cette page.</p>
      </Tiroir>
    )
  }

  const { node } = fiche
  const meta = deviceMeta(node.kind)
  const voirSurLeSchema = () => {
    store().selectPage(fiche.page)
    store().setAppView('diagram')
    fermer()
    // Le plan n'est pas encore monté quand on vient de l'accueil : il ne connaît sa taille
    // qu'après un premier rendu, et cadrer avant placerait l'équipement de travers.
    requestAnimationFrame(() => requestAnimationFrame(() => store().focusNode(node.id)))
  }
  const champs: [string, string | undefined][] = [
    ['Constructeur', node.vendor],
    ['Modèle', node.model],
    ['N° de série', node.serial],
    ['Immobilisation', node.assetTag],
    ['Adresse IP', node.ip],
    ['VLAN', node.vlan],
    ['Site', node.site],
    ['Zone', node.zone],
    ['Grappe', node.cluster ? `${node.cluster}${node.role && node.role !== 'standalone' ? ` · ${ROLES[node.role]?.label ?? node.role}` : ''}` : undefined],
    ['Baie', fiche.baie ? `${fiche.baie.nom}${fiche.baie.unite ? ` · U${fiche.baie.unite}` : ' · à placer'}` : undefined],
    ['Responsable', node.owner],
    ['Puissance', node.powerW ? `${node.powerW} W` : undefined],
  ]
  const renseignes = champs.filter(([, valeur]) => valeur)
  const manquants = champs.filter(([, valeur]) => !valeur).map(([libelle]) => libelle.toLowerCase())

  return (
    <Tiroir
      titre={node.name}
      sousTitre={meta.label}
      icone={
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden>
          <DeviceIcon icon={meta.icon} color={meta.accent} />
        </svg>
      }
      surFermer={fermer}
      actions={
        <button
          type="button"
          onClick={voirSurLeSchema}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white transition hover:bg-blue-500"
        >
          <Icone nom="voir" taille={15} />
          Voir sur le schéma
        </button>
      }
    >
      <div className="flex flex-col gap-5 px-5 py-4">
        <p className="flex flex-wrap items-center gap-2 text-[12.5px]">
          {node.status ? (
            <span className="rounded-full px-2 py-0.5 font-medium text-white" style={{ background: STATUS_COLORS[node.status] }}>
              {STATUS_LABELS[node.status]}
            </span>
          ) : (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-slate-700">Statut non renseigné</span>
          )}
          {fiche.impact.pointUnique && <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">Point de défaillance unique</span>}
          {fiche.garantie && (
            <span className={`rounded-full px-2 py-0.5 ${fiche.garantie.jours < 0 ? 'bg-red-100 text-red-800' : fiche.garantie.jours <= 180 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>
              Garantie {fiche.garantie.jours < 0 ? `échue depuis ${-fiche.garantie.jours} j` : `jusqu’au ${fiche.garantie.date}`}
            </span>
          )}
          {fiche.autresPages.length > 0 && <span className="text-slate-500">Aussi sur : {fiche.autresPages.join(', ')}</span>}
        </p>

        <section aria-label="Identité">
          <h3 className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Identité</h3>
          {renseignes.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">Rien n’est encore renseigné sur cet équipement.</p>
          ) : (
            <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1 text-[13px]">
              {renseignes.map(([libelle, valeur]) => (
                <div key={libelle} className="contents">
                  <dt className="text-slate-500">{libelle}</dt>
                  <dd className="min-w-0 break-words text-slate-800">{valeur}</dd>
                </div>
              ))}
            </dl>
          )}
          {manquants.length > 0 && renseignes.length > 0 && (
            <p className="pt-1.5 text-[11.5px] text-slate-500">Non renseigné : {manquants.join(', ')}.</p>
          )}
          {node.notes && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] leading-snug text-slate-700">{node.notes}</p>}
        </section>

        <section aria-label="Si cet équipement s’arrête">
          <h3 className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Si cet équipement s’arrête</h3>
          <div className={`rounded-lg border px-3 py-2 text-[13px] leading-snug ${fiche.impact.isoles.length > 0 ? 'border-red-200 bg-red-50 text-red-900' : fiche.impact.fragiles.length > 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
            {fiche.impact.isoles.length === 0 && fiche.impact.fragiles.length === 0 ? (
              <p>Aucun autre équipement n’est coupé du réseau : {fiche.impact.disponibilite} % du schéma reste joignable.</p>
            ) : (
              <>
                {fiche.impact.isoles.length > 0 && (
                  <p>
                    <b>{fiche.impact.isoles.length} équipement(s) isolé(s)</b> : {fiche.impact.isoles.slice(0, 8).join(', ')}
                    {fiche.impact.isoles.length > 8 ? '…' : ''}.
                  </p>
                )}
                {fiche.impact.fragiles.length > 0 && (
                  <p>
                    <b>{fiche.impact.fragiles.length} ne tiendraient plus qu’à un fil</b> : {fiche.impact.fragiles.slice(0, 8).join(', ')}
                    {fiche.impact.fragiles.length > 8 ? '…' : ''}.
                  </p>
                )}
                <p className="pt-0.5">{fiche.impact.disponibilite} % du schéma resterait joignable.</p>
              </>
            )}
          </div>
          <p className="pt-1 text-[11.5px] text-slate-500">D’après les liaisons tracées sur le schéma — une simulation, pas une mesure.</p>
        </section>

        <section aria-label="Liaisons">
          <h3 className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Liaisons ({fiche.liaisons.length})</h3>
          {fiche.liaisons.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">Aucune liaison tracée vers cet équipement.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-separate border-spacing-0 text-[12px]">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    {['Port', 'Vers', 'Port en face', 'Nature', 'Débit', 'VLAN'].map((titre) => (
                      <th key={titre} className="border-b border-slate-200 px-2 py-1.5 font-semibold">
                        {titre}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {fiche.liaisons.map((liaison) => (
                    <tr key={liaison.id} className="text-slate-700">
                      <td className="border-b border-slate-100 px-2 py-1 tabular-nums">{liaison.port || '—'}</td>
                      <td className="border-b border-slate-100 px-2 py-1">
                        <button
                          type="button"
                          onClick={() => store().ouvrirFiche(liaison.voisin.id, fiche.page)}
                          title={`Ouvrir la fiche de ${liaison.voisin.nom}`}
                          className="font-medium text-blue-700 hover:underline"
                        >
                          {liaison.voisin.nom}
                        </button>
                      </td>
                      <td className="border-b border-slate-100 px-2 py-1 tabular-nums">{liaison.portVoisin || '—'}</td>
                      <td className="border-b border-slate-100 px-2 py-1">
                        {liaison.nature}
                        {liaison.secours ? ' · secours' : ''}
                        {liaison.agregat ? ` · ${liaison.agregat}` : ''}
                      </td>
                      <td className="border-b border-slate-100 px-2 py-1 tabular-nums">{liaison.debit || '—'}</td>
                      <td className="border-b border-slate-100 px-2 py-1 tabular-nums">{liaison.vlans || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-label="Points d’attention">
          <h3 className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Points d’attention ({fiche.attention.length})</h3>
          {fiche.attention.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">La relecture du dossier ne relève rien sur cet équipement.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {fiche.attention.map((constat) => (
                <li key={constat.id} className="rounded-lg border border-slate-200 px-3 py-2 text-[12.5px] leading-snug">
                  <p className="font-medium text-slate-800">
                    <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${constat.gravite === 'critique' ? 'bg-red-100 text-red-800' : constat.gravite === 'majeur' ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-700'}`}>
                      {constat.gravite}
                    </span>
                    {constat.titre}
                  </p>
                  <p className="pt-1 text-slate-800">→ {constat.action}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Tiroir>
  )
}

function Tiroir({
  titre,
  sousTitre,
  icone,
  actions,
  surFermer,
  children,
}: {
  titre: string
  sousTitre?: string
  icone?: React.ReactNode
  actions?: React.ReactNode
  surFermer: () => void
  children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25" onPointerDown={surFermer}>
      <aside
        role="dialog"
        aria-label={`Fiche de ${titre}`}
        className="flex h-full w-[560px] max-w-[94vw] flex-col bg-white shadow-2xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
          {icone}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[16px] font-semibold text-slate-900">{titre}</h2>
            {sousTitre && <p className="truncate text-[12px] text-slate-500">{sousTitre}</p>}
          </div>
          {actions}
          <button type="button" onClick={surFermer} title="Fermer (Échap)" aria-label="Fermer la fiche" className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100">
            <Icone nom="fermer" taille={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </aside>
    </div>
  )
}
