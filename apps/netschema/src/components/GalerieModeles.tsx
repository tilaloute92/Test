import { useEffect, useMemo, useRef, useState } from 'react'
import { LINKS, deviceMeta } from '../lib/catalog'
import { autoLayout, diagramBounds, groupBoxes } from '../lib/layout'
import { MODELES, NIVEAUX, mesurerModele } from '../lib/modeles'
import type { ModeleSchema, NiveauModele } from '../lib/modeles'
import { useDiagram } from '../store/useDiagram'
import { NODE_H, NODE_W } from '../types'
import type { Diagram } from '../types'
import { Btn } from './ui'

/** Encombrement de l'aperçu, en pixels d'écran. */
const APERCU_L = 660
const APERCU_H = 330
const MARGE = 14

const NIVEAUX_ORDONNES: NiveauModele[] = [1, 2, 3, 4, 5]

/** Couleur de la pastille de niveau : du vert des débuts au violet des architectures étendues. */
const TEINTES: Record<NiveauModele, string> = {
  1: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  2: 'bg-sky-50 text-sky-800 ring-sky-200',
  3: 'bg-blue-50 text-blue-800 ring-blue-200',
  4: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  5: 'bg-violet-50 text-violet-800 ring-violet-200',
}

function Pastille({ niveau, long = false }: { niveau: NiveauModele; long?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${TEINTES[niveau]}`}>
      Niveau {niveau}
      {long ? ` · ${NIVEAUX[niveau].label}` : ''}
    </span>
  )
}

/**
 * Aperçu d'un modèle : le schéma tel que le placement automatique le posera.
 *
 * Ce n'est pas une image jointe au modèle, qui vieillirait à la première retouche : c'est le
 * modèle lui-même, passé au placement avec les réglages de l'utilisateur. Ce qu'on voit ici
 * est donc ce qu'on obtient — sites, zones, couches et liaisons —, en plus petit.
 */
function Apercu({ schema }: { schema: Diagram }) {
  const dessin = useMemo(() => {
    const bornes = diagramBounds(schema.nodes)
    // Les cadres de zone et de site débordent des équipements : on leur laisse la place.
    const debord = 64
    const largeur = Math.max(1, bornes.maxX - bornes.minX + debord * 2)
    const hauteur = Math.max(1, bornes.maxY - bornes.minY + debord * 2)
    const echelle = Math.min((APERCU_L - MARGE * 2) / largeur, (APERCU_H - MARGE * 2) / hauteur, 1)
    const dx = (APERCU_L - largeur * echelle) / 2 - (bornes.minX - debord) * echelle
    const dy = (APERCU_H - hauteur * echelle) / 2 - (bornes.minY - debord) * echelle
    const versEcran = (x: number, y: number) => ({ x: x * echelle + dx, y: y * echelle + dy })
    return {
      echelle,
      versEcran,
      centres: new Map(schema.nodes.map((node) => [node.id, versEcran(node.x, node.y)])),
      sites: groupBoxes(schema.nodes, (node) => node.site, 50, 28),
      zones: groupBoxes(schema.nodes, (node) => node.zone, 26, 14),
    }
  }, [schema])

  const { echelle, versEcran, centres } = dessin
  const boite = (cadre: { x: number; y: number; width: number; height: number }) => {
    const coin = versEcran(cadre.x, cadre.y)
    return { x: coin.x, y: coin.y, width: cadre.width * echelle, height: cadre.height * echelle }
  }
  // Un libellé ne s'écrit que s'il tient dans son cadre : mieux vaut un cadre muet qu'un texte coupé.
  const tient = (texte: string, largeur: number, corps: number) => texte.length * corps * 0.56 + 8 <= largeur

  return (
    <svg
      role="img"
      aria-label={`Aperçu du modèle ${schema.title}`}
      viewBox={`0 0 ${APERCU_L} ${APERCU_H}`}
      className="block h-auto w-full rounded-lg bg-slate-50 ring-1 ring-slate-200"
    >
      {dessin.sites.map((cadre) => {
        const b = boite(cadre)
        return (
          <g key={`site-${cadre.key}`}>
            <rect {...b} rx={6} fill="none" stroke="#64748b" strokeWidth={1} strokeDasharray="5 4" />
            {cadre.label && tient(cadre.label, b.width, 9.5) && (
              <text x={b.x + 6} y={b.y + 11} fontSize={9.5} fontWeight={600} fill="#475569">
                {cadre.label}
              </text>
            )}
          </g>
        )
      })}
      {dessin.zones.map((cadre) => {
        const b = boite(cadre)
        return (
          <g key={`zone-${cadre.key}`}>
            <rect {...b} rx={4} fill="#e2e8f0" fillOpacity={0.45} stroke="#cbd5e1" strokeWidth={0.75} />
            {cadre.label && tient(cadre.label, b.width, 8) && (
              <text x={b.x + 4} y={b.y + 9} fontSize={8} fill="#64748b">
                {cadre.label}
              </text>
            )}
          </g>
        )
      })}
      <g fill="none" strokeLinecap="round">
        {schema.links.map((link) => {
          const de = centres.get(link.from)
          const vers = centres.get(link.to)
          if (!de || !vers) return null
          const meta = LINKS[link.kind]
          return (
            <line
              key={link.id}
              x1={de.x}
              y1={de.y}
              x2={vers.x}
              y2={vers.y}
              stroke={meta.color}
              strokeWidth={meta.service ? 0.6 : 0.9}
              strokeDasharray={meta.service ? '2 2' : undefined}
              opacity={meta.service ? 0.55 : 0.8}
            />
          )
        })}
      </g>
      {schema.nodes.map((node) => {
        const coin = versEcran(node.x - NODE_W / 2, node.y - NODE_H / 2)
        const w = Math.max(4, NODE_W * echelle)
        const h = Math.max(3, NODE_H * echelle)
        return (
          <g key={node.id}>
            <rect x={coin.x} y={coin.y} width={w} height={h} rx={Math.min(3, h / 3)} fill={deviceMeta(node.kind).accent} stroke="#ffffff" strokeWidth={0.6} />
            {/* Sur les petits modèles, la boîte est assez large pour porter son nom. */}
            {echelle >= 0.42 && (
              <text x={coin.x + w / 2} y={coin.y + h / 2 + 3} fontSize={8.5} fontWeight={600} textAnchor="middle" fill="#ffffff">
                {node.name.length > 15 ? `${node.name.slice(0, 14)}…` : node.name}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function Chiffre({ valeur, libelle }: { valeur: number; libelle: string }) {
  if (valeur === 0) return null
  return (
    <span className="rounded-md bg-slate-100 px-2 py-1 text-[11.5px] text-slate-600">
      <b className="font-semibold tabular-nums text-slate-900">{valeur}</b> {libelle}
    </span>
  )
}

const pluriel = (nombre: number, mot: string) => (nombre > 1 ? `${mot}s` : mot)

/**
 * Galerie des modèles.
 *
 * Dix schémas finis, rangés du plus simple au plus complexe. À gauche on choisit, à droite
 * on voit ce qu'on aura — le plan, ce qu'il contient, ce qu'il laisse de côté — avant de
 * l'ouvrir. Un modèle ne recouvre jamais un travail en cours : si la page porte déjà quelque
 * chose, il s'ouvre sur une page neuve du même document.
 */
export default function GalerieModeles() {
  const layout = useDiagram((s) => s.layout)
  const pageOccupee = useDiagram(
    (s) =>
      s.diagram.locked === true ||
      s.diagram.nodes.length > 0 ||
      s.diagram.links.length > 0 ||
      (s.diagram.annotations ?? []).length > 0 ||
      (s.diagram.flows ?? []).length > 0 ||
      (s.diagram.vlans ?? []).length > 0 ||
      (s.diagram.racks ?? []).length > 0,
  )
  const [choisi, setChoisi] = useState(MODELES[0].id)
  const modele: ModeleSchema = MODELES.find((item) => item.id === choisi) ?? MODELES[0]
  const liste = useRef<HTMLDivElement>(null)

  // Le schéma placé : c'est lui qu'on dessine, et lui qu'on compte.
  const schema = useMemo(() => {
    const brut = modele.construire()
    return { ...brut, nodes: autoLayout(brut, layout) }
  }, [modele, layout])
  const mesure = useMemo(() => mesurerModele(schema), [schema])

  const fermer = () => useDiagram.getState().fermerModeles()
  const ouvrir = (cible: ModeleSchema = modele) => useDiagram.getState().poserModele(cible.construire())

  // Le clavier arrive sur le modèle choisi : flèches pour parcourir, Entrée pour ouvrir.
  useEffect(() => {
    liste.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus()
  }, [])
  const auClavier = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const rang = MODELES.findIndex((item) => item.id === choisi)
    const suivant = MODELES[Math.max(0, Math.min(MODELES.length - 1, rang + (event.key === 'ArrowDown' ? 1 : -1)))]
    setChoisi(suivant.id)
    liste.current?.querySelector<HTMLButtonElement>(`[data-modele="${suivant.id}"]`)?.focus()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-6" onPointerDown={fermer}>
      <div
        role="dialog"
        aria-label="Modèles de schémas"
        className="flex max-h-[92vh] w-[1120px] max-w-full flex-col overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-slate-200"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="border-b border-slate-100 px-5 py-3">
          <h2 className="text-[15px] font-semibold text-slate-800">Modèles de schémas</h2>
          <p className="text-[12px] leading-relaxed text-slate-500">
            {MODELES.length} infrastructures préparées, de la plus simple à la plus complexe : équipements nommés et raccordés,
            zones, VLAN, plan d’adressage, grappes et matrice de flux. Ouvrez celle qui ressemble à la vôtre, puis adaptez-la.
          </p>
        </header>

        <div className="flex min-h-0 flex-1">
          <div
            ref={liste}
            onKeyDown={auClavier}
            className="w-[330px] shrink-0 overflow-y-auto border-r border-slate-100 px-3 py-2"
          >
            {NIVEAUX_ORDONNES.map((niveau) => (
              <section key={niveau} aria-label={`Niveau ${niveau}, ${NIVEAUX[niveau].label}`} className="pb-2">
                <h3 className="flex items-baseline gap-1.5 px-1 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Niveau {niveau}
                  <span className="font-medium normal-case tracking-normal text-slate-400">— {NIVEAUX[niveau].label}</span>
                </h3>
                <ul className="flex flex-col gap-1">
                  {MODELES.filter((item) => item.niveau === niveau).map((item) => {
                    const actif = item.id === modele.id
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          data-modele={item.id}
                          aria-current={actif ? 'true' : undefined}
                          onClick={() => setChoisi(item.id)}
                          onDoubleClick={() => ouvrir(item)}
                          title="Double-clic pour ouvrir"
                          className={`w-full rounded-lg border px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-200 ${
                            actif ? 'border-blue-400 bg-blue-50' : 'border-slate-200 hover:border-blue-300 hover:bg-blue-50/50'
                          }`}
                        >
                          <span className="block text-[12.5px] font-semibold text-slate-800">{item.titre}</span>
                          <span className="block pt-0.5 text-[11.5px] leading-snug text-slate-500">{item.resume}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="min-w-0 flex-1 overflow-y-auto px-5 py-4">
            <Apercu schema={schema} />

            <div className="flex flex-wrap items-center gap-2 pt-3">
              <h3 className="text-[15px] font-semibold text-slate-900">{modele.titre}</h3>
              <Pastille niveau={modele.niveau} long />
            </div>
            <p className="pt-0.5 text-[12px] text-slate-500">{NIVEAUX[modele.niveau].detail}</p>

            <div className="flex flex-wrap gap-1.5 pt-2.5">
              <Chiffre valeur={mesure.equipements} libelle={pluriel(mesure.equipements, 'équipement')} />
              <Chiffre valeur={mesure.liaisons} libelle={pluriel(mesure.liaisons, 'liaison')} />
              <Chiffre valeur={mesure.vlans} libelle="VLAN" />
              <Chiffre valeur={mesure.zones} libelle={pluriel(mesure.zones, 'zone')} />
              <Chiffre valeur={mesure.sites} libelle={pluriel(mesure.sites, 'site')} />
              <Chiffre valeur={mesure.flux} libelle={`flux ${mesure.flux > 1 ? 'déclarés' : 'déclaré'}`} />
            </div>

            <dl className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-2 pt-3 text-[12.5px] leading-relaxed">
              <dt className="font-medium text-slate-500">Pour</dt>
              <dd className="text-slate-700">{modele.pour}</dd>
              <dt className="font-medium text-slate-500">Contient</dt>
              <dd className="text-slate-700">
                <ul className="list-disc pl-4">
                  {modele.contenu.map((ligne) => (
                    <li key={ligne}>{ligne}</li>
                  ))}
                </ul>
              </dd>
              <dt className="font-medium text-slate-500">À savoir</dt>
              <dd className="text-slate-700">{modele.aSavoir}</dd>
              <dt className="font-medium text-slate-500">À compléter</dt>
              <dd className="text-slate-700">
                Constructeurs et modèles, numéros de série, noms des ports, cartouche. Les noms, les adresses et les numéros de VLAN
                sont des propositions : remplacez-les par les vôtres.
              </dd>
            </dl>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <p className="text-[12px] text-slate-500">
            {pageOccupee
              ? 'La page ouverte porte déjà un schéma : le modèle s’ouvrira sur une nouvelle page du document.'
              : 'Le modèle sera posé sur la page ouverte, qui est vide.'}
          </p>
          <div className="flex items-center gap-2">
            <Btn variant="ghost" onClick={fermer}>
              Annuler
            </Btn>
            <Btn variant="primary" onClick={() => ouvrir()}>
              Ouvrir ce modèle
            </Btn>
          </div>
        </footer>
      </div>
    </div>
  )
}
