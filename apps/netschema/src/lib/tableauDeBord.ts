import { deviceMeta, LINKS } from './catalog'
import { auditDiagram } from './ha'
import { analyseImpact, classementCriticite, type Classement } from './impact'
import { linkEnd } from './osi'
import { controlerDossier, type Completude, type ConstatQualite, type GraviteQualite } from './quality'
import { rackOccupancy } from './racks'
import type { AssetStatus, Diagram, NetLink, NetNode } from '../types'

/**
 * Le tableau de bord du document, et la fiche d'un équipement.
 *
 * Une console de supervision ouvre sur l'état du réseau : ce qui est en panne, ce qui
 * alerte, les dix équipements à regarder d'abord. NetSchema ne supervise rien — il ne
 * dialogue pas avec les équipements et n'en connaît pas l'état à l'instant. Ce qu'il sait,
 * c'est l'état de la *documentation* : ce qui manque, ce qui se contredit, ce qui n'a pas de
 * secours, ce dont la garantie tombe. C'est cela que ce module rassemble, et rien d'autre :
 * aucun voyant ici ne prétend qu'un équipement répond ou non.
 *
 * Rien n'est recalculé à sa façon : les constats viennent de la relecture du dossier, le
 * score de robustesse de l'audit de haute disponibilité, le classement de la simulation de
 * panne. Ce module les met côte à côte.
 */

export type Ton = 'neutre' | 'bon' | 'attention' | 'critique'

export interface Tuile {
  id: string
  libelle: string
  valeur: string
  /** Une ligne sous le chiffre : ce qui le compose ou ce qu'il veut dire. */
  detail: string
  ton: Ton
}

export interface PointAttention extends ConstatQualite {
  /** Identifiants des équipements concernés sur leur page, pour ouvrir leur fiche. */
  equipements: { id: string; nom: string; page: number }[]
}

export interface Echeance {
  id: string
  nom: string
  page: number
  /** Date de fin de garantie, telle que saisie (AAAA-MM-JJ). */
  date: string
  /** Jours restants ; négatif quand la garantie est échue. */
  jours: number
}

export interface RemplissageBaie {
  id: string
  nom: string
  page: number
  occupees: number
  total: number
  /** Part occupée, de 0 à 100. */
  taux: number
  /** Équipements rattachés à la baie sans emplacement. */
  aPlacer: number
}

export interface Part {
  libelle: string
  nombre: number
}

export interface ResumePage {
  index: number
  nom: string
  equipements: number
  liaisons: number
  verrouillee: boolean
  /** Score de robustesse de la page, 0–100, ou `null` quand elle est vide. */
  robustesse: number | null
}

export interface TableauDeBord {
  tuiles: Tuile[]
  statuts: Record<AssetStatus | 'nonRenseigne', number>
  qualite: { score: number; niveau: string; compte: Record<GraviteQualite, number> }
  attention: PointAttention[]
  /** Par quoi commencer : ce que l'arrêt de chacun isolerait, sur la page ouverte. */
  criticite: Classement[]
  /** Équipements de la page ouverte dont la panne coupe le réseau en deux. */
  pointsUniques: { id: string; nom: string }[]
  echeances: Echeance[]
  baies: RemplissageBaie[]
  parType: Part[]
  parSite: Part[]
  parConstructeur: Part[]
  completude: Completude[]
  pages: ResumePage[]
}

const ORDRE_GRAVITE: Record<GraviteQualite, number> = { critique: 0, majeur: 1, mineur: 2, info: 3 }
const nomDePage = (page: Diagram, index: number) => page.pageName?.trim() || `Schéma ${index + 1}`
const cle = (nom: string) => nom.trim().toLowerCase()

/** Jours entiers entre deux dates, sans se laisser décaler par l'heure. */
function joursEntre(depuis: Date, jusqua: Date): number {
  const jour = 24 * 60 * 60 * 1000
  const a = Date.UTC(depuis.getFullYear(), depuis.getMonth(), depuis.getDate())
  const b = Date.UTC(jusqua.getFullYear(), jusqua.getMonth(), jusqua.getDate())
  return Math.round((b - a) / jour)
}

/** Une date saisie à la main : AAAA-MM-JJ ou JJ/MM/AAAA. Rien d'autre n'est deviné. */
export function lireDate(valeur: string | undefined): Date | null {
  const texte = valeur?.trim() ?? ''
  const iso = texte.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const fr = texte.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  const [annee, mois, jour] = iso ? [iso[1], iso[2], iso[3]] : fr ? [fr[3], fr[2], fr[1]] : []
  if (!annee) return null
  const date = new Date(Number(annee), Number(mois) - 1, Number(jour))
  return date.getMonth() === Number(mois) - 1 && date.getDate() === Number(jour) ? date : null
}

function repartir(valeurs: (string | undefined)[], limite = 8): Part[] {
  const compte = new Map<string, number>()
  for (const valeur of valeurs) {
    const libelle = valeur?.trim()
    if (libelle) compte.set(libelle, (compte.get(libelle) ?? 0) + 1)
  }
  const tries = [...compte.entries()]
    .map(([libelle, nombre]) => ({ libelle, nombre }))
    .sort((a, b) => b.nombre - a.nombre || a.libelle.localeCompare(b.libelle, 'fr'))
  if (tries.length <= limite) return tries
  const reste = tries.slice(limite - 1).reduce((total, part) => total + part.nombre, 0)
  return [...tries.slice(0, limite - 1), { libelle: 'Autres', nombre: reste }]
}

/**
 * Garanties à surveiller : échues, ou qui tombent dans les `horizon` jours.
 * Les plus urgentes d'abord. Un équipement retiré du parc n'a plus de garantie à suivre.
 */
export function echeancesDeGarantie(pages: Diagram[], aujourdhui: Date, horizon = 180): Echeance[] {
  const echeances: Echeance[] = []
  const vus = new Set<string>()
  for (const [index, page] of pages.entries()) {
    for (const node of page.nodes) {
      if (node.status === 'retire' || vus.has(cle(node.name))) continue
      const date = lireDate(node.warrantyEnd)
      if (!date) continue
      const jours = joursEntre(aujourdhui, date)
      if (jours > horizon) continue
      vus.add(cle(node.name))
      echeances.push({ id: node.id, nom: node.name, page: index, date: node.warrantyEnd as string, jours })
    }
  }
  return echeances.sort((a, b) => a.jours - b.jours)
}

export function tableauDeBord(pages: Diagram[], titre: string, pageActive: number, aujourdhui: Date = new Date()): TableauDeBord {
  const active = pages[pageActive] ?? pages[0]
  // Le même équipement figure souvent sur plusieurs pages : on le compte une fois.
  const parNom = new Map<string, NetNode>()
  for (const page of pages) for (const node of page.nodes) if (!parNom.has(cle(node.name))) parNom.set(cle(node.name), node)
  const parc = [...parNom.values()]
  const liaisons = pages.reduce((total, page) => total + page.links.length, 0)

  const statuts: TableauDeBord['statuts'] = { production: 0, stock: 0, maintenance: 0, retire: 0, nonRenseigne: 0 }
  for (const node of parc) statuts[node.status ?? 'nonRenseigne'] += 1

  const rapport = controlerDossier(pages, titre)
  const robustesse = active && active.nodes.length > 0 ? auditDiagram(active) : null

  const attention: PointAttention[] = rapport.constats
    .map((constat) => {
      // Un constat désigne ses équipements par identifiant. Une page dupliquée garde les
      // identifiants de son modèle : on ne retient donc chaque équipement qu'une fois.
      const cibles = new Set(constat.cibles)
      const equipements: PointAttention['equipements'] = []
      for (const [index, page] of pages.entries()) {
        if (constat.page && nomDePage(page, index) !== constat.page) continue
        for (const node of page.nodes) {
          if (cibles.has(node.id) && !equipements.some((item) => cle(item.nom) === cle(node.name))) {
            equipements.push({ id: node.id, nom: node.name, page: index })
          }
        }
      }
      return { ...constat, equipements }
    })
    .sort((a, b) => ORDRE_GRAVITE[a.gravite] - ORDRE_GRAVITE[b.gravite])

  const baies: RemplissageBaie[] = pages
    .flatMap((page, index) =>
      (page.racks ?? []).map((rack) => {
        const occupation = rackOccupancy(page, rack)
        return {
          id: rack.id,
          nom: rack.name,
          page: index,
          occupees: occupation.usedUnits,
          total: rack.units,
          taux: rack.units > 0 ? Math.round((occupation.usedUnits / rack.units) * 100) : 0,
          aPlacer: occupation.floating.length,
        }
      }),
    )
    .sort((a, b) => b.taux - a.taux || a.nom.localeCompare(b.nom, 'fr'))

  const echeances = echeancesDeGarantie(pages, aujourdhui)
  const echues = echeances.filter((item) => item.jours < 0).length
  const bloquants = rapport.compte.critique + rapport.compte.majeur
  const pointsUniques = robustesse
    ? robustesse.spof.flatMap((id) => {
        const node = active.nodes.find((item) => item.id === id)
        return node ? [{ id, nom: node.name }] : []
      })
    : []

  const pluriel = (nombre: number, mot: string) => `${nombre} ${mot}${nombre > 1 ? 's' : ''}`
  const tuiles: Tuile[] = [
    {
      id: 'equipements',
      libelle: 'Équipements',
      valeur: String(parc.length),
      detail:
        parc.length === 0
          ? 'Aucun pour l’instant'
          : `${statuts.production} en production · ${statuts.maintenance} en maintenance · ${statuts.stock} en stock`,
      ton: 'neutre',
    },
    {
      id: 'liaisons',
      libelle: 'Liaisons',
      valeur: String(liaisons),
      // « VLAN » ne prend pas la marque du pluriel.
      detail: `${pluriel(pages.length, 'page')} · ${pages.reduce((total, page) => total + (page.vlans?.length ?? 0), 0)} VLAN décrits`,
      ton: 'neutre',
    },
    {
      id: 'qualite',
      libelle: 'Qualité du dossier',
      valeur: parc.length === 0 ? '—' : `${rapport.score} / 100`,
      detail: parc.length === 0 ? 'Rien à relire' : `${rapport.niveau} · ${pluriel(bloquants, 'constat')} à traiter`,
      ton: parc.length === 0 ? 'neutre' : rapport.score >= 80 ? 'bon' : rapport.score >= 50 ? 'attention' : 'critique',
    },
    {
      id: 'robustesse',
      libelle: 'Robustesse du schéma',
      valeur: robustesse ? `${robustesse.score} / 100` : '—',
      detail: robustesse
        ? `${robustesse.level} · ${pluriel(pointsUniques.length, 'point')} de défaillance unique`
        : 'Page vide',
      ton: !robustesse ? 'neutre' : robustesse.score >= 80 ? 'bon' : robustesse.score >= 50 ? 'attention' : 'critique',
    },
    {
      id: 'garanties',
      libelle: 'Garanties à suivre',
      valeur: String(echeances.length),
      detail:
        echeances.length === 0
          ? 'Aucune échéance dans les six mois'
          : echues > 0
            ? `${pluriel(echues, 'échue')} · ${echeances.length - echues} dans les six mois`
            : 'Dans les six mois',
      ton: echues > 0 ? 'critique' : echeances.length > 0 ? 'attention' : 'bon',
    },
    {
      id: 'baies',
      libelle: 'Baies',
      valeur: String(baies.length),
      detail:
        baies.length === 0
          ? 'Aucune baie décrite'
          : `La plus remplie : ${baies[0].nom} (${baies[0].taux} %)`,
      ton: baies.some((baie) => baie.taux >= 90) ? 'attention' : 'neutre',
    },
  ]

  return {
    tuiles,
    statuts,
    qualite: { score: rapport.score, niveau: rapport.niveau, compte: rapport.compte },
    attention,
    criticite: active ? classementCriticite(active, 10).filter((item) => item.isoles + item.fragiles > 0) : [],
    pointsUniques,
    echeances,
    baies,
    parType: repartir(parc.map((node) => deviceMeta(node.kind).label)),
    parSite: repartir(parc.map((node) => node.site)),
    parConstructeur: repartir(parc.map((node) => node.vendor)),
    completude: rapport.completude,
    pages: pages.map((page, index) => ({
      index,
      nom: nomDePage(page, index),
      equipements: page.nodes.length,
      liaisons: page.links.length,
      verrouillee: page.locked === true,
      robustesse: page.nodes.length > 0 ? auditDiagram(page).score : null,
    })),
  }
}

// ─── Fiche d'un équipement ───────────────────────────────────────────────────

export interface LiaisonDeFiche {
  id: string
  /** Port de cet équipement, s'il est renseigné. */
  port: string
  voisin: { id: string; nom: string; type: string }
  portVoisin: string
  nature: string
  debit: string
  vlans: string
  agregat: string
  secours: boolean
}

export interface Fiche {
  node: NetNode
  type: string
  page: number
  /** Autres pages du document où l'équipement figure. */
  autresPages: string[]
  baie: { nom: string; unite?: number } | null
  liaisons: LiaisonDeFiche[]
  /** Constats de relecture qui citent cet équipement. */
  attention: ConstatQualite[]
  /** Ce que son arrêt provoquerait, d'après la simulation de panne. */
  impact: { isoles: string[]; fragiles: string[]; disponibilite: number; pointUnique: boolean }
  garantie: Echeance | null
}

function bout(link: NetLink, cote: 'a' | 'b') {
  const config = linkEnd(link, cote)
  return { port: config.port ?? '', vlans: config.vlans ?? '', agregat: config.lag ?? '' }
}

/** Tout ce que le document sait d'un équipement, rassemblé pour être lu d'un coup. */
export function ficheEquipement(pages: Diagram[], titre: string, pageIndex: number, nodeId: string, aujourdhui: Date = new Date()): Fiche | null {
  const page = pages[pageIndex]
  const node = page?.nodes.find((item) => item.id === nodeId)
  if (!page || !node) return null
  const parId = new Map(page.nodes.map((item) => [item.id, item]))

  const liaisons: LiaisonDeFiche[] = page.links
    .filter((link) => link.from === node.id || link.to === node.id)
    .flatMap((link) => {
      const depart = link.from === node.id
      const voisin = parId.get(depart ? link.to : link.from)
      if (!voisin) return []
      const [ici, enFace] = depart ? [bout(link, 'a'), bout(link, 'b')] : [bout(link, 'b'), bout(link, 'a')]
      return [
        {
          id: link.id,
          port: ici.port,
          voisin: { id: voisin.id, nom: voisin.name, type: deviceMeta(voisin.kind).label },
          portVoisin: enFace.port,
          nature: LINKS[link.kind]?.label ?? link.kind,
          debit: link.speed ?? '',
          vlans: ici.vlans || enFace.vlans,
          agregat: ici.agregat || enFace.agregat,
          secours: link.redundant === true,
        },
      ]
    })
    .sort((a, b) => a.voisin.nom.localeCompare(b.voisin.nom, 'fr', { numeric: true }))

  const rapport = analyseImpact(page, { nodes: [node.id], links: [] })
  const robustesse = auditDiagram(page)
  const baie = (page.racks ?? []).find((rack) => rack.id === node.rack)

  return {
    node,
    type: deviceMeta(node.kind).label,
    page: pageIndex,
    autresPages: pages.flatMap((autre, index) =>
      index !== pageIndex && autre.nodes.some((item) => cle(item.name) === cle(node.name)) ? [nomDePage(autre, index)] : [],
    ),
    baie: baie ? { nom: baie.name, unite: node.rackUnit } : null,
    liaisons,
    attention: controlerDossier(pages, titre)
      .constats.filter((constat) => constat.cibles.includes(node.id) && (!constat.page || constat.page === nomDePage(page, pageIndex)))
      .sort((a, b) => ORDRE_GRAVITE[a.gravite] - ORDRE_GRAVITE[b.gravite]),
    impact: {
      isoles: rapport.isoles.map((item) => item.nom),
      fragiles: rapport.fragiles.map((item) => item.nom),
      disponibilite: rapport.disponibilite,
      pointUnique: robustesse.spof.includes(node.id),
    },
    garantie: echeancesDeGarantie([{ ...page, nodes: [node] }], aujourdhui, Number.POSITIVE_INFINITY)[0] ?? null,
  }
}
