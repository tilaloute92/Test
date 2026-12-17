import { useMemo } from 'react'
import { autoLayout, diagramBounds } from '../lib/layout'
import { appliquer, type PlanReleve } from '../lib/releve'
import { NODE_H, NODE_W } from '../types'
import type { Diagram, LayoutOptions } from '../types'

/** Encombrement de l'aperçu, en unités du dessin. */
const LARGEUR = 960
const HAUTEUR = 420
const MARGE = 26

/** Trois états, trois teintes : ce qui se crée, ce qui se complète, ce qui ne change pas. */
const TEINTES = {
  cree: { fond: '#059669', trait: '#047857', texte: '#065f46' },
  modifie: { fond: '#2563eb', trait: '#1d4ed8', texte: '#1e40af' },
  inchange: { fond: '#cbd5e1', trait: '#cbd5e1', texte: '#64748b' },
} as const

type Etat = keyof typeof TEINTES

/**
 * Le schéma tel qu'il sera après le relevé, dessiné avant de l'appliquer : on voit d'un coup
 * d'œil où arrivent les nouveaux équipements et quelles liaisons se tracent. C'est un aperçu —
 * boîtes et traits droits —, pas le plan lui-même.
 */
export function ApercuReleve({
  diagram,
  plan,
  layout,
  choisi,
  onChoisir,
}: {
  diagram: Diagram
  plan: PlanReleve
  layout: LayoutOptions
  /** Nom de l'équipement dont la fiche est ouverte, pour le cerner. */
  choisi?: string
  onChoisir?: (nom: string) => void
}) {
  const dessin = useMemo(() => {
    const pose = appliquer(diagram, plan)
    // Même règle qu'à l'application : un schéma vide est rangé d'office, un schéma placé ne bouge pas.
    const nodes = diagram.nodes.length === 0 ? autoLayout(pose, layout) : pose.nodes
    // Sur un grand schéma, on cadre ce qui change et son voisinage plutôt que le plan entier :
    // à l'échelle du plan complet, trois équipements ajoutés ne seraient qu'une tache.
    const touches = new Set(plan.noeuds.map((n) => n.apres.id))
    for (const l of plan.liens) {
      touches.add(l.apres.from)
      touches.add(l.apres.to)
    }
    const cadres = nodes.filter((n) => touches.has(n.id))
    const bornes = diagramBounds(cadres.length > 0 ? cadres : nodes)
    const debord = cadres.length > 0 && cadres.length < nodes.length ? 170 : 30
    const largeur = Math.max(1, bornes.maxX - bornes.minX + debord * 2)
    const hauteur = Math.max(1, bornes.maxY - bornes.minY + debord * 2)
    const echelle = Math.min((LARGEUR - MARGE * 2) / largeur, (HAUTEUR - MARGE * 2) / hauteur, 1)
    const dx = (LARGEUR - largeur * echelle) / 2 - (bornes.minX - debord) * echelle
    const dy = (HAUTEUR - hauteur * echelle) / 2 - (bornes.minY - debord) * echelle
    const etatNoeud = new Map<string, Etat>(plan.noeuds.map((n) => [n.apres.id, n.cree ? 'cree' : 'modifie']))
    const etatLien = new Map<string, Etat>(plan.liens.map((l) => [l.apres.id, l.cree ? 'cree' : 'modifie']))
    return {
      echelle,
      nodes: nodes.map((n) => ({ id: n.id, nom: n.name, x: n.x * echelle + dx, y: n.y * echelle + dy, etat: etatNoeud.get(n.id) ?? ('inchange' as Etat) })),
      links: pose.links.map((l) => ({ id: l.id, de: l.from, vers: l.to, etat: etatLien.get(l.id) ?? ('inchange' as Etat) })),
    }
  }, [diagram, plan, layout])

  const { echelle, nodes, links } = dessin
  const centres = new Map(nodes.map((n) => [n.id, n]))
  const w = Math.max(7, NODE_W * echelle)
  const h = Math.max(5, NODE_H * echelle)
  // Les noms ne s'écrivent que s'ils restent lisibles ; sur un grand parc, seuls les changements sont nommés.
  const corps = 10.5
  const nommer = (etat: Etat) => echelle >= 0.5 || (etat !== 'inchange' && nodes.length <= 80)
  // Les changements se dessinent par-dessus ce qui ne bouge pas.
  const ordre: Etat[] = ['inchange', 'modifie', 'cree']
  const court = (nom: string) => (nom.length > 18 ? `${nom.slice(0, 17)}…` : nom)
  // Un nom ne doit recouvrir ni une boîte ni un autre nom : on l'essaie dessous, puis dessus,
  // puis une ligne plus loin de chaque côté. Les changements passent d'abord, ce sont eux qu'on lit.
  type Cadre = { x1: number; x2: number; y1: number; y2: number }
  const pris: Cadre[] = nodes.map((n) => ({ x1: n.x - w / 2, x2: n.x + w / 2, y1: n.y - h / 2, y2: n.y + h / 2 }))
  const libre = (c: Cadre) => !pris.some((p) => p.x1 < c.x2 && p.x2 > c.x1 && p.y1 < c.y2 && p.y2 > c.y1)
  const lignes = new Map<string, number>()
  for (const etat of ['cree', 'modifie', 'inchange'] as const) {
    for (const n of nodes) {
      if (n.etat !== etat || !nommer(etat)) continue
      const demi = (court(n.nom).length * corps * 0.6) / 2 + 2
      const dessous = n.y + h / 2 + corps + 1
      const dessus = n.y - h / 2 - 5
      const essais = [dessous, dessus, dessous + corps + 2, dessus - corps - 2, dessous + 2 * (corps + 2)]
      const cadre = (y: number): Cadre => ({ x1: n.x - demi, x2: n.x + demi, y1: y - corps - 1, y2: y + 3 })
      const y = essais.find((essai) => libre(cadre(essai))) ?? dessous
      pris.push(cadre(y))
      lignes.set(n.id, y)
    }
  }

  return (
    <figure className="m-0">
      <svg role="img" aria-label="Aperçu du schéma après le relevé" viewBox={`0 0 ${LARGEUR} ${HAUTEUR}`} className="block h-auto w-full rounded-lg bg-slate-50 ring-1 ring-slate-200">
        <g fill="none" strokeLinecap="round">
          {ordre.flatMap((etat) =>
            links.filter((l) => l.etat === etat).map((l) => {
              const de = centres.get(l.de)
              const vers = centres.get(l.vers)
              if (!de || !vers) return null
              return <line key={l.id} x1={de.x} y1={de.y} x2={vers.x} y2={vers.y} stroke={TEINTES[etat].trait} strokeWidth={etat === 'inchange' ? 0.9 : 1.8} opacity={etat === 'inchange' ? 0.7 : 0.9} />
            }),
          )}
        </g>
        {ordre.flatMap((etat) =>
          nodes.filter((n) => n.etat === etat).map((n) => {
            const cerne = choisi !== undefined && n.nom.toLowerCase() === choisi.toLowerCase()
            return (
              <g key={n.id} onClick={onChoisir ? () => onChoisir(n.nom) : undefined} style={onChoisir && etat !== 'inchange' ? { cursor: 'pointer' } : undefined}>
                {cerne && <rect x={n.x - w / 2 - 4} y={n.y - h / 2 - 4} width={w + 8} height={h + 8} rx={6} fill="none" stroke="#0f172a" strokeWidth={1.6} />}
                <rect x={n.x - w / 2} y={n.y - h / 2} width={w} height={h} rx={Math.min(4, h / 3)} fill={TEINTES[etat].fond} stroke="#ffffff" strokeWidth={0.8} />
                {nommer(etat) && (
                  <text x={n.x} y={lignes.get(n.id) ?? n.y + h / 2 + corps + 1} fontSize={corps} fontWeight={etat === 'inchange' ? 400 : 600} textAnchor="middle" fill={TEINTES[etat].texte} stroke="#f8fafc" strokeWidth={3} paintOrder="stroke">
                    {court(n.nom)}
                  </text>
                )}
              </g>
            )
          }),
        )}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-[12px] text-slate-600">
        {([['cree', 'à créer ou à tracer'], ['modifie', 'à compléter'], ['inchange', 'inchangé']] as const).map(([etat, libelle]) => (
          <span key={etat} className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2.5 w-4 rounded-sm" style={{ background: TEINTES[etat].fond }} />
            {libelle}
          </span>
        ))}
        <span className="text-slate-500">Aperçu simplifié, cadré sur ce qui change : les tracés définitifs sont ceux du plan.</span>
      </figcaption>
    </figure>
  )
}
