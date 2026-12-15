import { useMemo, useState, type ReactNode } from 'react'
import { ARCHITECTURES } from '../../lib/architectures'
import { analyserDescription } from '../../lib/assistant'
import { emptyDiagram } from '../../lib/storage'
import { tableauDeBord, type Part, type PointAttention, type Ton } from '../../lib/tableauDeBord'
import type { GraviteQualite } from '../../lib/quality'
import { useDiagram } from '../../store/useDiagram'
import { Icone } from './Icone'

/**
 * Accueil : créer, puis voir où en est le document.
 *
 * Le haut de la page vient de Cloudairy — « generate with AI, import a file or start blank » :
 * une phrase, un modèle, l'inventaire ou une page vierge, sans passer par un menu. Le bas
 * vient de SolarWinds — une page d'accueil faite de widgets, les alertes d'abord, puis les
 * dix équipements à regarder, chacun cliquable vers sa fiche.
 *
 * Une différence que la page dit elle-même : ces voyants décrivent la documentation. NetSchema
 * ne supervise pas ; aucun d'eux n'affirme qu'un équipement répond.
 */

const TONS: Record<Ton, { bord: string; valeur: string }> = {
  neutre: { bord: 'border-l-slate-300', valeur: 'text-slate-800' },
  bon: { bord: 'border-l-emerald-600', valeur: 'text-emerald-700' },
  attention: { bord: 'border-l-amber-500', valeur: 'text-amber-700' },
  critique: { bord: 'border-l-red-600', valeur: 'text-red-700' },
}

const GRAVITES: Record<GraviteQualite, { libelle: string; pastille: string }> = {
  critique: { libelle: 'Critique', pastille: 'bg-red-100 text-red-800' },
  majeur: { libelle: 'Majeur', pastille: 'bg-amber-100 text-amber-900' },
  mineur: { libelle: 'Mineur', pastille: 'bg-slate-200 text-slate-700' },
  info: { libelle: 'Info', pastille: 'bg-blue-100 text-blue-800' },
}

function Widget({ titre, aide, action, children, className = '' }: { titre: string; aide?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={titre} className={`flex flex-col rounded-xl border border-slate-200 bg-white ${className}`}>
      <header className="flex items-baseline gap-2 border-b border-slate-100 px-4 py-2.5">
        <h2 className="text-[13px] font-semibold text-slate-800">{titre}</h2>
        {aide && <p className="min-w-0 flex-1 truncate text-[11.5px] text-slate-500">{aide}</p>}
        {action && <span className="ml-auto shrink-0">{action}</span>}
      </header>
      <div className="min-h-0 flex-1 px-4 py-3">{children}</div>
    </section>
  )
}

function Barres({ parts, vide }: { parts: Part[]; vide: string }) {
  const maximum = Math.max(1, ...parts.map((part) => part.nombre))
  if (parts.length === 0) return <p className="text-[12.5px] text-slate-500">{vide}</p>
  return (
    <ul className="flex flex-col gap-1.5">
      {parts.map((part) => (
        <li key={part.libelle} className="grid grid-cols-[minmax(0,9.5rem)_1fr_2rem] items-center gap-2 text-[12.5px]">
          <span className="truncate text-slate-700" title={part.libelle}>
            {part.libelle}
          </span>
          <span className="h-2 rounded-full bg-slate-100">
            <span className="block h-2 rounded-full bg-blue-600" style={{ width: `${(part.nombre / maximum) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-slate-600">{part.nombre}</span>
        </li>
      ))}
    </ul>
  )
}

export function Accueil() {
  const diagram = useDiagram((s) => s.diagram)
  const pagesStockees = useDiagram((s) => s.pages)
  const pageActive = useDiagram((s) => s.activePage)
  const verrouille = diagram.locked === true
  const pages = useMemo(
    () => pagesStockees.map((page, index) => (index === pageActive ? diagram : page)),
    [pagesStockees, pageActive, diagram],
  )
  const tableau = useMemo(() => tableauDeBord(pages, diagram.title, pageActive), [pages, diagram.title, pageActive])
  const store = useDiagram.getState

  const [phrase, setPhrase] = useState('')
  const [retour, setRetour] = useState<string | null>(null)
  const [filtre, setFiltre] = useState<GraviteQualite | 'tout'>('tout')
  const [toutVoir, setToutVoir] = useState(false)
  const [repartition, setRepartition] = useState<'type' | 'site' | 'constructeur'>('type')

  /** Une page qui porte déjà un schéma n'est pas l'endroit où en poser un autre : on en ouvre une. */
  const surUnePageLibre = (nom?: string) => {
    if (store().diagram.nodes.length > 0 || store().diagram.locked) store().addPage(nom)
  }

  const construire = () => {
    const texte = phrase.trim()
    if (!texte) return
    // On regarde d'abord ce que l'assistant comprend : inutile d'ouvrir une page pour rien.
    const essai = analyserDescription(texte, emptyDiagram())
    if (essai.noeuds === 0) {
      setRetour(
        'Je n’ai reconnu aucun équipement dans cette phrase. Nommez-les comme dans la palette : « deux pare-feu en grappe, deux switchs cœur, quatre switchs d’accès ».',
      )
      return
    }
    surUnePageLibre()
    const plan = analyserDescription(texte, store().diagram)
    const fait = store().appliquerPlan(plan.etapes.flatMap((etape) => etape.operations))
    store().setAppView('diagram')
    store().notify(
      `${fait.noeuds} équipement(s) et ${fait.liaisons} liaison(s) posés.${plan.ignores.length > 0 ? ` Non compris : « ${plan.ignores.join(' », « ')} ».` : ''}`,
    )
    setPhrase('')
    setRetour(null)
  }

  const poser = (id: string, titre: string) => {
    surUnePageLibre(titre)
    store().poserArchitecture(id)
  }

  const visibles = tableau.attention.filter((constat) => filtre === 'tout' || constat.gravite === filtre)
  const montres = toutVoir ? visibles : visibles.slice(0, 6)
  const ouvrirPage = (index: number) => {
    store().selectPage(index)
    store().setAppView('diagram')
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-4 px-5 py-5">
        {/* ── Créer ─────────────────────────────────────────────────────────── */}
        <section aria-label="Créer un schéma" className="rounded-2xl border border-slate-200 bg-white p-5">
          <h1 className="text-[17px] font-semibold text-slate-900">Que voulez-vous dessiner ?</h1>
          <p className="pt-0.5 text-[12.5px] text-slate-500">
            Décrivez le réseau en une phrase : les équipements sont posés, nommés, raccordés et rangés. Tout reste modifiable ensuite.
          </p>
          <form
            className="flex flex-wrap items-center gap-2 pt-3"
            onSubmit={(event) => {
              event.preventDefault()
              construire()
            }}
          >
            <input
              value={phrase}
              onChange={(event) => {
                setPhrase(event.target.value)
                setRetour(null)
              }}
              disabled={verrouille && pages.length === 0}
              aria-label="Décrire le réseau à dessiner"
              placeholder="deux pare-feu en grappe, deux switchs cœur, quatre switchs d’accès et trois hyperviseurs avec témoin"
              className="min-w-[280px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-[14px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="submit"
              disabled={!phrase.trim()}
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-[14px] font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Construire
            </button>
            <button
              type="button"
              onClick={() => store().basculerEcoute()}
              title="Dicter (F2)"
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-[14px] font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Icone nom="micro" taille={16} />
              Dicter
            </button>
          </form>
          {retour && <p className="pt-2 text-[12.5px] text-amber-800">{retour}</p>}

          <p className="pt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Ou partir de</p>
          <ul className="grid grid-cols-2 gap-2 pt-1.5 md:grid-cols-4">
            <li>
              <button
                type="button"
                onClick={() => store().ouvrirModeles()}
                className="flex h-full w-full flex-col gap-0.5 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="text-[13px] font-medium text-slate-800">Un modèle préparé…</span>
                <span className="line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                  Dix schémas finis, du petit bureau au centre de données.
                </span>
              </button>
            </li>
            {ARCHITECTURES.map((architecture) => (
              <li key={architecture.id}>
                <button
                  type="button"
                  onClick={() => poser(architecture.id, architecture.titre)}
                  title={architecture.resume}
                  className="flex h-full w-full flex-col gap-0.5 rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50"
                >
                  <span className="text-[13px] font-medium text-slate-800">{architecture.titre}</span>
                  <span className="line-clamp-2 text-[11.5px] leading-snug text-slate-500">{architecture.resume}</span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => store().ouvrirReprise()}
                className="flex h-full w-full flex-col gap-0.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-left transition hover:border-blue-400 hover:bg-blue-50"
              >
                <span className="text-[13px] font-medium text-slate-800">L’inventaire…</span>
                <span className="line-clamp-2 text-[11.5px] leading-snug text-slate-500">
                  Des équipements déjà enregistrés, avec leurs fiches et leurs liaisons.
                </span>
              </button>
            </li>
          </ul>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-3 text-[12.5px]">
            <button type="button" className="text-blue-700 hover:underline" onClick={() => { store().setAppView('diagram'); store().setImportOpen(true) }}>
              Importer une liste d’équipements…
            </button>
            <button type="button" className="text-blue-700 hover:underline" onClick={() => store().setAppView('discovery')}>
              Fusionner un relevé réseau…
            </button>
            <button type="button" className="text-blue-700 hover:underline" onClick={() => { store().addPage(); store().setAppView('diagram') }}>
              Page vierge
            </button>
          </div>
        </section>

        {/* ── État du document ──────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-1">
          <h2 className="shrink-0 whitespace-nowrap text-[15px] font-semibold text-slate-900">État du document</h2>
          <p className="text-[12px] text-slate-500">
            Ces indicateurs décrivent la documentation — ce qui manque, ce qui n’a pas de secours. NetSchema ne supervise pas les équipements.
          </p>
        </div>

        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {tableau.tuiles.map((tuile) => (
            <li key={tuile.id} className={`rounded-xl border border-l-4 border-slate-200 bg-white px-3.5 py-3 ${TONS[tuile.ton].bord}`}>
              <p className="text-[11.5px] font-medium text-slate-500">{tuile.libelle}</p>
              <p className={`pt-0.5 text-[22px] font-semibold leading-tight tabular-nums ${TONS[tuile.ton].valeur}`}>{tuile.valeur}</p>
              <p className="pt-1 text-[11.5px] leading-snug text-slate-500">{tuile.detail}</p>
            </li>
          ))}
        </ul>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Widget
            titre="Points d’attention"
            aide="Ce que la relecture du dossier relève, le plus grave d’abord"
            className="xl:col-span-2"
            action={
              <button type="button" className="text-[12px] text-blue-700 hover:underline" onClick={() => store().setAppView('dossier')}>
                Ouvrir le dossier
              </button>
            }
          >
            <div className="flex flex-wrap gap-1.5 pb-2.5">
              {(['tout', 'critique', 'majeur', 'mineur'] as const).map((gravite) => {
                const nombre = gravite === 'tout' ? tableau.attention.length : tableau.qualite.compte[gravite]
                return (
                  <button
                    key={gravite}
                    type="button"
                    aria-pressed={filtre === gravite}
                    onClick={() => {
                      setFiltre(gravite)
                      setToutVoir(false)
                    }}
                    className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium transition ${
                      filtre === gravite ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {gravite === 'tout' ? 'Tous' : GRAVITES[gravite].libelle} · {nombre}
                  </button>
                )
              })}
            </div>
            {visibles.length === 0 ? (
              <p className="py-3 text-[13px] text-slate-500">
                {tableau.attention.length === 0 ? 'Rien à signaler : le dossier se relit sans réserve.' : 'Aucun constat de cette gravité.'}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {montres.map((constat) => (
                  <Constat key={constat.id} constat={constat} />
                ))}
              </ul>
            )}
            {visibles.length > montres.length && (
              <button type="button" className="pt-2 text-[12.5px] text-blue-700 hover:underline" onClick={() => setToutVoir(true)}>
                Voir les {visibles.length - montres.length} autres
              </button>
            )}
          </Widget>

          <div className="flex flex-col gap-4">
            <Widget titre="Par quoi commencer" aide={`Page « ${diagram.pageName ?? 'Schéma'} »`}>
              {tableau.criticite.length === 0 ? (
                <p className="text-[12.5px] text-slate-500">
                  {diagram.nodes.length === 0 ? 'La page ouverte est vide.' : 'Aucun équipement dont l’arrêt en isolerait d’autres.'}
                </p>
              ) : (
                <ol className="flex flex-col gap-1">
                  {tableau.criticite.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => store().ouvrirFiche(item.id)}
                        className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] transition hover:bg-slate-50"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{item.nom}</span>
                        <span className="shrink-0 text-slate-600">
                          {item.isoles > 0 ? `isole ${item.isoles}` : ''}
                          {item.isoles > 0 && item.fragiles > 0 ? ' · ' : ''}
                          {item.fragiles > 0 ? `fragilise ${item.fragiles}` : ''}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <p className="pt-2 text-[11.5px] leading-snug text-slate-500">
                Ce que l’arrêt de chacun couperait, d’après la simulation de panne.
              </p>
            </Widget>

            <Widget titre="Garanties à suivre" aide="Échues, ou dans les six mois">
              {tableau.echeances.length === 0 ? (
                <p className="text-[12.5px] text-slate-500">Aucune échéance renseignée dans les six mois.</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {tableau.echeances.slice(0, 6).map((echeance) => (
                    <li key={`${echeance.page}-${echeance.id}`}>
                      <button
                        type="button"
                        onClick={() => store().ouvrirFiche(echeance.id, echeance.page)}
                        className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left text-[12.5px] transition hover:bg-slate-50"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{echeance.nom}</span>
                        <span className={`shrink-0 tabular-nums ${echeance.jours < 0 ? 'font-medium text-red-700' : 'text-amber-700'}`}>
                          {echeance.jours < 0 ? `échue depuis ${-echeance.jours} j` : `dans ${echeance.jours} j`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
          <Widget titre="Pages du document" aide={`${tableau.pages.length} page(s)`} className="xl:col-span-2">
            <ul className="flex flex-col divide-y divide-slate-100">
              {tableau.pages.map((page) => (
                <li key={page.index}>
                  <button
                    type="button"
                    onClick={() => ouvrirPage(page.index)}
                    className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-[13px] transition hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                      {page.nom}
                      {page.index === pageActive && <span className="pl-1.5 text-[11.5px] font-normal text-slate-500">ouverte</span>}
                      {page.verrouillee && <span className="pl-1.5 text-[11.5px] font-normal text-amber-700">verrouillée</span>}
                    </span>
                    <span className="shrink-0 text-[12px] tabular-nums text-slate-600">
                      {page.equipements} équip. · {page.liaisons} liaisons
                    </span>
                    <span
                      className={`w-16 shrink-0 text-right text-[12px] tabular-nums ${
                        page.robustesse === null ? 'text-slate-500' : page.robustesse >= 80 ? 'text-emerald-700' : page.robustesse >= 50 ? 'text-amber-700' : 'text-red-700'
                      }`}
                      title="Robustesse de la page, sur 100"
                    >
                      {page.robustesse === null ? 'vide' : `${page.robustesse} / 100`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Widget>

          <Widget
            titre="Parc"
            action={
              <span className="flex gap-1 text-[11.5px]">
                {(['type', 'site', 'constructeur'] as const).map((axe) => (
                  <button
                    key={axe}
                    type="button"
                    aria-pressed={repartition === axe}
                    onClick={() => setRepartition(axe)}
                    className={`rounded px-1.5 py-0.5 ${repartition === axe ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                  >
                    {axe}
                  </button>
                ))}
              </span>
            }
          >
            <Barres
              parts={repartition === 'type' ? tableau.parType : repartition === 'site' ? tableau.parSite : tableau.parConstructeur}
              vide={repartition === 'type' ? 'Aucun équipement.' : `Aucun ${repartition} renseigné.`}
            />
          </Widget>

          <Widget titre="Baies" aide="Unités occupées">
            {tableau.baies.length === 0 ? (
              <p className="text-[12.5px] text-slate-500">Aucune baie décrite.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {tableau.baies.slice(0, 6).map((baie) => (
                  <li key={`${baie.page}-${baie.id}`} className="text-[12.5px]">
                    <p className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{baie.nom}</span>
                      <span className="shrink-0 tabular-nums text-slate-600">
                        {baie.occupees} / {baie.total} U
                      </span>
                    </p>
                    <span className="mt-1 block h-2 rounded-full bg-slate-100">
                      <span
                        className={`block h-2 rounded-full ${baie.taux >= 90 ? 'bg-amber-500' : 'bg-blue-600'}`}
                        style={{ width: `${Math.min(100, baie.taux)}%` }}
                      />
                    </span>
                    {baie.aPlacer > 0 && <p className="pt-0.5 text-[11.5px] text-slate-500">{baie.aPlacer} équipement(s) à placer</p>}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="pt-2 text-[12px] text-blue-700 hover:underline" onClick={() => store().setAppView('racks')}>
              Ouvrir les baies
            </button>
          </Widget>
        </div>
      </div>
    </div>
  )
}

function Constat({ constat }: { constat: PointAttention }) {
  const gravite = GRAVITES[constat.gravite]
  const store = useDiagram.getState
  return (
    <li className="flex gap-3 py-2">
      <span className={`mt-0.5 h-fit w-[4.25rem] shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-semibold ${gravite.pastille}`}>
        {gravite.libelle}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-slate-800">
          {constat.titre}
          <span className="pl-2 text-[11.5px] font-normal text-slate-500">
            {constat.categorie}
            {constat.page ? ` · ${constat.page}` : ''}
          </span>
        </p>
        <p className="text-[12.5px] leading-snug text-slate-600">{constat.detail}</p>
        <p className="pt-0.5 text-[12.5px] leading-snug text-slate-800">→ {constat.action}</p>
        {constat.equipements.length > 0 && (
          <p className="flex flex-wrap gap-1 pt-1">
            {constat.equipements.slice(0, 8).map((equipement) => (
              <button
                key={`${equipement.page}-${equipement.id}`}
                type="button"
                onClick={() => store().ouvrirFiche(equipement.id, equipement.page)}
                title="Ouvrir la fiche de l’équipement"
                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11.5px] text-slate-700 transition hover:border-blue-400 hover:bg-blue-50"
              >
                {equipement.nom}
              </button>
            ))}
            {constat.equipements.length > 8 && <span className="px-1 text-[11.5px] text-slate-500">+ {constat.equipements.length - 8}</span>}
          </p>
        )}
      </div>
    </li>
  )
}
