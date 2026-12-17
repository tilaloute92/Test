import { FONDS, recetteFond, type FondPlan } from '../../lib/fonds'
import { useEffect, useRef, useState } from 'react'
import { COUCHES, DETAILS, filtresActifs, GROUPES_AFFICHAGE, SANS_FILTRE } from '../../lib/affichage'
import { USAGES_VLAN, usagesVlans } from '../../lib/vlanUsage'
import { useDiagram } from '../../store/useDiagram'
import type { DetailLevel, OsiView } from '../../types'
import { Icone } from './Icone'

/**
 * Menu « Affichage » de l'éditeur : tout ce qui règle ce qu'on voit, au même endroit.
 *
 * En haut, ce qu'on met en avant — un VLAN, une couche, un niveau de détail. Ce sont des
 * filtres : ils estompent ou masquent le reste, et le bouton en porte le compte pour qu'on
 * ne cherche pas un équipement « disparu ». En dessous, ce qu'on montre.
 */
export function MenuAffichage() {
  const [ouvert, setOuvert] = useState(false)
  const racine = useRef<HTMLDivElement>(null)
  const vlans = useDiagram((s) => s.diagram.vlans)
  const diagram = useDiagram((s) => s.diagram)
  const vlanFocus = useDiagram((s) => s.vlanFocus)
  const osi = useDiagram((s) => s.osi)
  const detail = useDiagram((s) => s.detail)
  const etat = useDiagram()
  const actifs = filtresActifs({ vlanFocus, osi, detail })

  // Un clic ailleurs ou Échap referme le menu.
  useEffect(() => {
    if (!ouvert) return
    const dehors = (event: PointerEvent) => {
      if (racine.current && !racine.current.contains(event.target as Node)) setOuvert(false)
    }
    const touche = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOuvert(false)
    }
    document.addEventListener('pointerdown', dehors)
    document.addEventListener('keydown', touche)
    return () => {
      document.removeEventListener('pointerdown', dehors)
      document.removeEventListener('keydown', touche)
    }
  }, [ouvert])

  const usages = ouvert ? usagesVlans(diagram) : null
  const champ = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] text-slate-700 outline-none focus:border-blue-500'

  return (
    <div ref={racine} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        onClick={() => setOuvert(!ouvert)}
        title="Ce qui est affiché sur le plan"
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium transition ${
          actifs.length > 0
            ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <Icone nom="calques" taille={15} />
        Affichage
        {actifs.length > 0 && (
          <span className="rounded-full bg-blue-600 px-1.5 text-[10.5px] font-bold leading-[1.5] text-white" title={actifs.join(' · ')}>
            {actifs.length}
          </span>
        )}
        <Icone nom="chevron-bas" taille={13} className="text-slate-400" />
      </button>

      {ouvert && (
        <div
          role="dialog"
          aria-label="Affichage du plan"
          className="absolute left-0 top-full z-40 mt-1.5 max-h-[70vh] w-[24rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
        >
          <div className="flex items-center justify-between pb-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Mettre en avant</h3>
            {actifs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  etat.setVlanFocus(SANS_FILTRE.vlanFocus)
                  etat.setOsi(SANS_FILTRE.osi)
                  etat.setDetail(SANS_FILTRE.detail)
                }}
                className="text-[12px] font-medium text-blue-700 hover:underline"
              >
                Tout afficher
              </button>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            {(vlans?.length ?? 0) > 0 && (
              <select
                value={vlanFocus ?? ''}
                onChange={(event) => etat.setVlanFocus(event.target.value || null)}
                aria-label="VLAN mis en avant"
                title="Ce qui porte ce VLAN ressort, le reste s’estompe"
                className={champ}
              >
                <option value="">Tous les VLAN</option>
                {(vlans ?? []).map((vlan) => {
                  const usage = usages?.get(vlan.id) ?? 'service'
                  const titre = vlan.name ? `VLAN ${vlan.id} — ${vlan.name}` : `VLAN ${vlan.id}`
                  return (
                    <option key={vlan.id} value={vlan.id}>
                      {usage === 'service' ? titre : `${titre} · ${USAGES_VLAN[usage].court}`}
                    </option>
                  )
                })}
              </select>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <select value={osi} onChange={(event) => etat.setOsi(event.target.value as OsiView)} aria-label="Couche mise en avant" className={champ}>
                {COUCHES.map((couche) => (
                  <option key={couche.value} value={couche.value}>
                    {couche.label}
                  </option>
                ))}
              </select>
              <select value={detail} onChange={(event) => etat.setDetail(event.target.value as DetailLevel)} aria-label="Niveau de détail" className={champ}>
                {DETAILS.map((niveau) => (
                  <option key={niveau.value} value={niveau.value}>
                    {niveau.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 border-t border-slate-100 pt-2.5">
            <label htmlFor="affichage-fond" className="block pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Fond du plan
            </label>
            <select
              id="affichage-fond"
              value={etat.fond}
              onChange={(event) => etat.setFond(event.target.value as FondPlan)}
              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[12.5px] text-slate-800 outline-none focus:border-blue-400"
            >
              {FONDS.map((recette) => (
                <option key={recette.id} value={recette.id}>
                  {recette.label}
                </option>
              ))}
            </select>
            <p className="pt-1 text-[11.5px] leading-snug text-slate-500">{recetteFond(etat.fond).resume}</p>
          </div>

          {GROUPES_AFFICHAGE.map((groupe) => (
            // Un « fieldset » aurait posé son titre sur le bord, collé aux lignes du groupe d'avant.
            <div key={groupe.titre} role="group" aria-label={groupe.titre} className="mt-3 border-t border-slate-100 pt-2.5">
              <h3 className="pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{groupe.titre}</h3>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                {groupe.cases.map((item) => (
                  <label
                    key={item.cle}
                    title={item.aide}
                    className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 text-[12.5px] leading-snug text-slate-700 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={etat[item.cle]}
                      onChange={(event) => etat.setDisplay({ [item.cle]: event.target.checked })}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 accent-blue-600"
                    />
                    <span className="min-w-0">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
