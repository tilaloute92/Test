import type { Coins } from './traces'

/**
 * Styles de tracé des liaisons.
 *
 * Un schéma redondé est fait de liaisons bien plus que d'équipements : c'est leur dessin qui
 * décide si le plan se lit ou non. Chaque style est un parti pris complet — par où passent
 * les traits, ce qu'on réunit, ce qu'on écrit dessus — plutôt qu'une case de plus à cocher.
 *
 * Le style « classique » est le dessin d'origine, liaison par liaison. Les autres lisent le
 * plan avant de tracer (voir `plan.ts`) : aucune liaison n'y recouvre une autre, que le plan
 * ait été rangé ou posé à la main. Ils
 * partagent trois allègements :
 *
 * - les câbles parallèles d'un même couple d'équipements sont **réunis en un faisceau**,
 *   dessiné d'un double trait — deux brins d'un agrégat ne font plus deux liaisons ;
 * - les débits ne sont plus écrits sur chaque câble, et les ovales d'agrégat s'effacent
 *   devant le double trait ; les deux cases restent là pour les remettre ;
 * - les traits sont plus fins, les étiquettes sans cadre.
 */
export type StyleRendu = 'classique' | 'couloirs' | 'courbes' | 'metro' | 'peigne' | 'rameaux'

export interface Recette {
  id: StyleRendu
  label: string
  /** Ce que fait le style, en une phrase, pour le menu. */
  resume: string
  /** À quoi il convient le mieux. */
  usage: string
  /** Tracé d'ensemble (`traces.ts`). Sinon : le tracé d'origine, liaison par liaison. */
  range: boolean
  /** Réunir en un tronc les liaisons de même aspect qui quittent un équipement. */
  troncs: boolean
  /** Façon de tourner. */
  coins: Coins
  /** Réunir les câbles parallèles d'un même couple en un seul trait double. */
  faisceaux: boolean
  /** Étiquettes sans cadre : le texte seul, sur un fond clair. */
  etiquettesLegeres: boolean
  /** Facteur appliqué à l'épaisseur des traits du mode de visualisation. */
  epaisseur: number
  /** Ponts aux croisements. Inutiles quand les liaisons ne se rejoignent jamais. */
  ponts: boolean
  /** Cases d'affichage réglées au choix du style ; elles restent modifiables ensuite. */
  affichage: { showSpeeds?: boolean; showLags?: boolean }
}

const ALLEGE = { showSpeeds: false, showLags: false }
const RANGE = { range: true, faisceaux: true, etiquettesLegeres: true, ponts: false, affichage: ALLEGE }

export const RECETTES: Recette[] = [
  {
    id: 'classique',
    label: 'Classique',
    resume: 'Le tracé d’origine : un coude à mi-chemin, une étiquette par câble, un ovale par agrégat.',
    usage: 'Documentation câble par câble.',
    range: false,
    troncs: false,
    coins: 'arrondis',
    faisceaux: false,
    etiquettesLegeres: false,
    epaisseur: 1,
    ponts: true,
    affichage: {},
  },
  {
    id: 'couloirs',
    label: 'Couloirs',
    resume: 'Angles droits. Chaque liaison garde son trait et sa piste entre deux rangées : aucune ne se confond avec une autre.',
    usage: 'Quand chaque liaison doit pouvoir se suivre du doigt.',
    ...RANGE,
    troncs: false,
    coins: 'arrondis',
    epaisseur: 0.68,
  },
  {
    id: 'courbes',
    label: 'Courbes',
    resume: 'Les mêmes pistes que « Couloirs », prises en virages amples : le plan paraît plus souple.',
    usage: 'Présentations, schémas de taille moyenne.',
    ...RANGE,
    troncs: false,
    coins: 'amples',
    epaisseur: 0.68,
  },
  {
    id: 'metro',
    label: 'Métro',
    resume: 'Les mêmes pistes que « Couloirs », coins coupés à 45° : le dessin d’un plan de métro.',
    usage: 'Affiches et plans muraux.',
    ...RANGE,
    troncs: false,
    coins: 'coupes',
    epaisseur: 0.8,
  },
  {
    id: 'peigne',
    label: 'Peigne',
    resume: 'Angles droits. Les liaisons d’un équipement partent en un seul tronc, qui se divise au-dessus de chaque destinataire.',
    usage: 'Schémas hiérarchiques et redondés : le plus économe en traits.',
    ...RANGE,
    troncs: true,
    coins: 'arrondis',
    epaisseur: 0.72,
  },
  {
    id: 'rameaux',
    label: 'Rameaux',
    resume: 'Les troncs communs du « Peigne », en virages amples : chaque équipement se ramifie vers les siens.',
    usage: 'Vues d’ensemble et présentations de schémas redondés.',
    ...RANGE,
    troncs: true,
    coins: 'amples',
    epaisseur: 0.72,
  },
]

/**
 * Le style d'une installation neuve, tant que l'utilisateur n'a rien choisi : « Couloirs ».
 * Un trait par liaison, à angles droits, et la promesse qu'aucune n'en recouvre une autre.
 */
export const RENDU_PAR_DEFAUT: StyleRendu = 'couloirs'

/**
 * L'ordre des menus : le style par défaut en tête, le tracé d'origine en dernier. `RECETTES`
 * garde le sien, dont dépend le repli de `recetteDe`.
 */
export const STYLES_AU_MENU: Recette[] = [
  ...RECETTES.filter((recette) => recette.id === RENDU_PAR_DEFAUT),
  ...RECETTES.filter((recette) => recette.range && recette.id !== RENDU_PAR_DEFAUT),
  ...RECETTES.filter((recette) => !recette.range),
]

export function lireRendu(valeur: string | null | undefined): StyleRendu | null {
  return RECETTES.some((recette) => recette.id === valeur) ? (valeur as StyleRendu) : null
}

export function recetteDe(style: StyleRendu): Recette {
  return RECETTES.find((recette) => recette.id === style) ?? RECETTES[0]
}
