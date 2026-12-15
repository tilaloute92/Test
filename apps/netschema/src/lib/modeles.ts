import type { Diagram } from '../types'
import { campusTroisNiveaux, centreDeDonnees, multiSites, salleServeurs } from './modelesAvances'
import { publicationWeb, siegeRedonde } from './modelesRedondes'
import { bureauCloisonne, petitBureau, pmeUnSite, siegeEtAgence } from './modelesSimples'

/**
 * Modèles de schémas : des infrastructures préparées, du plus simple au plus complexe.
 *
 * Les « architectures de départ » posent une ossature à partir d'une phrase. Un modèle va
 * plus loin : c'est un schéma fini — zones, VLAN, plan d'adressage, agrégats, grappes,
 * matrice de flux — qu'on ouvre et qu'on adapte au lieu de le construire. Chacun passe les
 * relectures de l'application : ce qu'elles relèvent encore est soit à remplir par
 * l'utilisateur (constructeurs, ports, numéros de série, cartouche), soit voulu et annoncé
 * dans `aSavoir`.
 *
 * Deux partis pris tiennent du premier au dernier modèle :
 *
 * - aucun constructeur n'est nommé : le modèle décrit une architecture, pas un achat ;
 * - les adresses publiques viennent des plages de documentation (RFC 5737), les adresses
 *   privées d'un plan lisible — une plage par modèle, un /24 par VLAN.
 */

export type NiveauModele = 1 | 2 | 3 | 4 | 5

export const NIVEAUX: Record<NiveauModele, { label: string; detail: string }> = {
  1: { label: 'Essentiel', detail: 'Un réseau à plat : un accès Internet, un switch, quelques postes.' },
  2: { label: 'Cloisonné', detail: 'Un pare-feu, un VLAN par usage, les serveurs derrière leur propre patte. Pas encore de doublon.' },
  3: { label: 'Redondé', detail: 'Tout ce qui porte le réseau est doublé : opérateurs, pare-feu, cœur.' },
  4: { label: 'Structuré', detail: 'Des zones spécialisées et une administration à part : salle serveurs, campus.' },
  5: { label: 'Étendu', detail: 'Plusieurs sites, ou la fabrique d’un centre de données.' },
}

export interface ModeleSchema {
  id: string
  niveau: NiveauModele
  titre: string
  /** Une ligne, pour choisir dans la liste. */
  resume: string
  /** À qui le modèle s'adresse. */
  pour: string
  /** Ce qu'on y trouve, en quelques points. */
  contenu: string[]
  /** Ce que le modèle ne couvre pas, ou laisse volontairement simple. */
  aSavoir: string
  /** Le schéma, sans positions : le placement automatique les calcule à la pose. */
  construire: () => Diagram
}

/** Rangés du plus simple au plus complexe : c'est l'ordre de la galerie. */
export const MODELES: ModeleSchema[] = [
  {
    id: 'petit-bureau',
    niveau: 1,
    titre: 'Petit bureau',
    resume: 'Une box, un switch, le Wi-Fi, un NAS et sa copie hors site.',
    pour: 'Un cabinet, un commerce, une association : jusqu’à une dizaine de postes.',
    contenu: ['Un seul réseau, 192.168.1.0/24', 'Fichiers sur un NAS, sauvegardés hors site', 'Postes, portables, imprimante'],
    aSavoir: 'Ni cloisonnement ni doublon : la box et le switch sont des points de défaillance uniques, et l’audit le dit.',
    construire: petitBureau,
  },
  {
    id: 'bureau-cloisonne',
    niveau: 2,
    titre: 'Bureau cloisonné',
    resume: 'Un pare-feu et trois VLAN : bureautique, téléphonie, invités.',
    pour: 'Une petite structure qui reçoit du public ou veut isoler ses invités.',
    contenu: ['Pare-feu derrière la box, switch PoE', 'Wi-Fi interne et Wi-Fi invités séparés', 'Matrice de flux : les invités ne voient qu’Internet'],
    aSavoir: 'Toujours un seul pare-feu et un seul accès Internet.',
    construire: bureauCloisonne,
  },
  {
    id: 'siege-agence',
    niveau: 2,
    titre: 'Siège et agence reliés par VPN',
    resume: 'Deux sites, un tunnel IPsec, les serveurs au siège.',
    pour: 'Une PME qui ouvre un second site et veut y retrouver ses serveurs.',
    contenu: ['Un pare-feu par site, tunnel IPsec entre les deux', 'Plan d’adressage par site, sans recouvrement', 'Serveurs du siège derrière leur propre patte'],
    aSavoir: 'Chaque site repose sur un seul pare-feu et un seul opérateur : la coupure de l’un isole l’agence.',
    construire: siegeEtAgence,
  },
  {
    id: 'pme-un-site',
    niveau: 2,
    titre: 'PME sur un site',
    resume: 'Cœur de réseau, deux étages, six VLAN, serveurs derrière le pare-feu.',
    pour: 'Une entreprise de vingt à cent postes sur un seul bâtiment.',
    contenu: ['Six VLAN : serveurs, bureautique, téléphonie, Wi-Fi interne, invités, administration', 'Annuaire, fichiers, métier, sauvegarde, téléphonie', 'Cinq flux déclarés, tous filtrés par le pare-feu'],
    aSavoir: 'Le pare-feu, le cœur et l’opérateur sont uniques : c’est le modèle à faire évoluer vers « Siège redondé ».',
    construire: pmeUnSite,
  },
  {
    id: 'siege-redonde',
    niveau: 3,
    titre: 'Siège redondé',
    resume: 'Deux opérateurs, pare-feu en grappe, cœur en paire, accès doublement attaché.',
    pour: 'Un siège où une panne de matériel ne doit plus arrêter le travail.',
    contenu: ['Pare-feu actif / passif, cœur en paire MLAG', 'Quatre switchs d’accès, chacun sur les deux cœurs', 'Serveurs sur une paire de switchs dédiée, deux contrôleurs d’annuaire'],
    aSavoir: 'Pas encore de réseau d’administration à part ; une borne Wi-Fi dépend toujours du switch qui l’alimente.',
    construire: siegeRedonde,
  },
  {
    id: 'publication-web',
    niveau: 3,
    titre: 'Publication web en DMZ',
    resume: 'Répartiteurs, serveurs web en DMZ, applications et données en zones séparées.',
    pour: 'Une application exposée sur Internet, avec ses trois tiers.',
    contenu: ['DMZ, zone applicative, zone de données, zone d’administration', 'Répartiteurs de charge et base de données en grappe, avec témoin', 'Bastion, journaux, administration hors bande'],
    aSavoir: 'Un seul site : la reprise après sinistre n’est pas traitée ici.',
    construire: publicationWeb,
  },
  {
    id: 'salle-serveurs',
    niveau: 4,
    titre: 'Salle serveurs virtualisée',
    resume: 'Trois hyperviseurs, stockage en double fabrique, sauvegarde immuable, deux chaînes électriques.',
    pour: 'La salle d’un site : virtualisation, stockage partagé et sauvegarde.',
    contenu: ['Grappe de trois hôtes, raccordée à deux switchs et à deux fabriques de stockage', 'Sauvegarde sur son VLAN, plus une copie immuable', 'Onduleurs, PDU, groupe électrogène ; implantation en baies'],
    aSavoir: 'Une seule baie de stockage, à deux contrôleurs. Le mécanisme de bascule des hôtes reste à déclarer selon l’hyperviseur retenu.',
    construire: salleServeurs,
  },
  {
    id: 'campus',
    niveau: 4,
    titre: 'Campus à trois niveaux',
    resume: 'Cœur, distribution par bâtiment, accès : le modèle hiérarchique, tout redondé.',
    pour: 'Plusieurs bâtiments sur un même site, quelques centaines de postes.',
    contenu: ['Une paire de distribution par bâtiment, chaque switch sur les deux cœurs', 'VLAN par bâtiment, Wi-Fi commun, invités renvoyés au pare-feu', 'Salle serveurs derrière le pare-feu, contrôleurs Wi-Fi, contrôle d’accès au réseau'],
    aSavoir: 'L’énergie n’est pas représentée. Le mécanisme de bascule des contrôleurs Wi-Fi reste à déclarer.',
    construire: campusTroisNiveaux,
  },
  {
    id: 'multi-sites',
    niveau: 5,
    titre: 'Entreprise multi-sites',
    resume: 'Siège redondé, site de secours, deux agences en SD-WAN, ressources dans le cloud.',
    pour: 'Une entreprise répartie, avec un plan de reprise d’activité.',
    contenu: ['Deux transports — Internet et réseau privé — sur chaque site', 'Réplication des baies et des sauvegardes vers le site de secours, copie hors site', 'Une agence sur deux accès filaires, l’autre secourue en 5G'],
    aSavoir: 'Le site de secours et les agences n’ont qu’un boîtier chacun : c’est le compromis habituel, et l’audit les signale comme points de défaillance uniques.',
    construire: multiSites,
  },
  {
    id: 'centre-de-donnees',
    niveau: 5,
    titre: 'Centre de données spine-leaf',
    resume: 'Fabrique routée, bordure filtrée, calcul, conteneurs et stockage sur leurs travées.',
    pour: 'Un centre de données d’hébergement ou de production, conçu pour grandir par ajout de travées.',
    contenu: ['Deux spines, huit leafs en paires, sous-couche routée en /31', 'Routeurs de bordure sur deux opérateurs, pare-feu, répartiteurs', 'Hyperviseurs, Kubernetes, deux baies NVMe, stockage objet, sauvegarde immuable', 'Deux switchs d’administration raccordés aux ports de gestion de toute la fabrique'],
    aSavoir: 'Un seul site. Les échanges entre travées ne traversent aucun pare-feu : la microsegmentation est à décrire dans la matrice de flux.',
    construire: centreDeDonnees,
  },
]

export function modeleParId(id: string): ModeleSchema | undefined {
  return MODELES.find((modele) => modele.id === id)
}

/** Ce qu'un modèle contient, en chiffres. */
export interface MesureModele {
  equipements: number
  liaisons: number
  vlans: number
  flux: number
  zones: number
  sites: number
}

export function mesurerModele(schema: Diagram): MesureModele {
  const distincts = (valeurs: (string | undefined)[]) => new Set(valeurs.map((valeur) => valeur?.trim()).filter(Boolean)).size
  return {
    equipements: schema.nodes.length,
    liaisons: schema.links.length,
    vlans: (schema.vlans ?? []).length,
    flux: (schema.flows ?? []).length,
    zones: distincts(schema.nodes.map((node) => node.zone)),
    sites: distincts(schema.nodes.map((node) => node.site)),
  }
}
