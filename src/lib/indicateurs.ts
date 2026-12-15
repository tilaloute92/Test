import type { BilanActivite } from './bilan';
import type { CleIndicateur, Indicateur } from '../types';

/**
 * Les indicateurs que l'application sait mesurer elle-même, et ceux qu'elle ne sait pas.
 *
 * La distinction est le cœur de l'écran : un indicateur CALCULÉ se choisit dans ce catalogue
 * et se met à jour tout seul à chaque saisie de temps ; un indicateur SAISI se tape à la
 * main, avec la date de sa saisie affichée à côté — sans elle, un chiffre de l'an dernier
 * ressemblerait à une mesure du jour.
 *
 * Un indicateur calculé peut rendre `null` : la période n'a pas été mesurée (relevé pris
 * avant l'existence des compteurs), ou elle ne contient rien à mesurer. L'écran écrit alors
 * « non relevé », jamais zéro.
 */

export interface DefinitionIndicateur {
  cle: CleIndicateur;
  libelle: string;
  unite: string;
  /** Sens habituel de la cible : un plancher (« au moins ») ou un plafond (« au plus »). */
  sens: 'min' | 'max';
  cibleParDefaut: number;
  /** Ce que l'indicateur mesure, en une phrase — affiché au choix de l'indicateur. */
  explication: string;
  mesurer: (bilan: BilanActivite) => number | null;
}

export const CATALOGUE: DefinitionIndicateur[] = [
  {
    cle: 'part_projet',
    libelle: 'Part des heures sur les projets',
    unite: '%',
    sens: 'min',
    cibleParDefaut: 60,
    explication: "Heures saisies sur des tâches de nature Projet, rapportées au total saisi.",
    mesurer: (b) => (b.total > 0 ? b.partParNature.Projet : null),
  },
  {
    cle: 'part_mco',
    libelle: 'Part des heures de MCO',
    unite: '%',
    sens: 'max',
    cibleParDefaut: 30,
    explication: 'Heures de maintien en condition opérationnelle, rapportées au total saisi.',
    mesurer: (b) => (b.total > 0 ? b.partParNature.MCO : null),
  },
  {
    cle: 'echeances_tenues',
    libelle: 'Échéances tenues',
    unite: '%',
    sens: 'min',
    cibleParDefaut: 80,
    explication: "Parmi les tâches terminées QUI PORTAIENT une échéance, celles achevées à la date ou avant.",
    mesurer: (b) => (b.echeances && b.echeances.avecDate > 0 ? b.echeances.part : null),
  },
  {
    cle: 'incidents_critiques',
    libelle: 'Incidents critiques ouverts',
    unite: '',
    sens: 'max',
    cibleParDefaut: 4,
    explication: 'Incidents ouverts en priorité critique sur la période.',
    mesurer: (b) => b.incidentsCritiques,
  },
  {
    cle: 'taux_occupation',
    libelle: "Taux d'occupation de l'équipe",
    unite: '%',
    sens: 'max',
    cibleParDefaut: 85,
    explication: 'Heures saisies rapportées à la capacité de la période, absences déduites.',
    mesurer: (b) => (b.capacite > 0 ? b.tauxOccupation : null),
  },
  {
    cle: 'taches_terminees',
    libelle: 'Tâches terminées',
    unite: '',
    sens: 'min',
    cibleParDefaut: 100,
    explication: 'Toutes natures confondues, sur la période.',
    mesurer: (b) => b.totalTerminees,
  },
];

export function definition(cle?: CleIndicateur): DefinitionIndicateur | undefined {
  return CATALOGUE.find((d) => d.cle === cle);
}

export type EtatIndicateur = 'atteint' | 'ecart' | 'non_mesure';

export interface MesureIndicateur {
  indicateur: Indicateur;
  /** null = non mesuré : la période n'a pas été relevée, ou la valeur n'a jamais été saisie. */
  valeur: number | null;
  etat: EtatIndicateur;
  /** Écart à la cible, dans l'unité de l'indicateur. Positif = au-delà de la cible, quel
   *  que soit le sens : un écart de +9 sur un plafond est un dépassement. */
  ecart: number | null;
  /** « 9 points en dessous de la cible », « au double de la cible »… en clair. */
  commentaire: string;
}

function formater(valeur: number, unite: string): string {
  const nombre = Number.isInteger(valeur) ? String(valeur) : valeur.toFixed(1).replace('.', ',');
  return unite ? `${nombre} ${unite}` : nombre;
}

/**
 * Où en est un indicateur face à sa cible.
 *
 * Une cible atteinte EXACTEMENT est atteinte : « au moins 80 % » et 80 % mesurés, c'est tenu.
 */
export function mesurer(indicateur: Indicateur, bilan: BilanActivite | null): MesureIndicateur {
  const def = definition(indicateur.cle);
  const valeur =
    indicateur.source === 'calcule' ? (def && bilan ? def.mesurer(bilan) : null) : (indicateur.valeur ?? null);
  const unite = indicateur.unite ?? def?.unite ?? '';

  if (valeur === null) {
    return {
      indicateur,
      valeur: null,
      etat: 'non_mesure',
      ecart: null,
      commentaire: indicateur.source === 'calcule' ? 'non relevé sur la période' : 'jamais saisi',
    };
  }

  const atteint = indicateur.sens === 'min' ? valeur >= indicateur.cible : valeur <= indicateur.cible;
  const ecart = Math.round((indicateur.sens === 'min' ? indicateur.cible - valeur : valeur - indicateur.cible) * 10) / 10;
  if (atteint) {
    return { indicateur, valeur, etat: 'atteint', ecart: 0, commentaire: `cible ${indicateur.sens === 'min' ? '≥' : '≤'} ${formater(indicateur.cible, unite)}` };
  }
  const manque = formater(Math.abs(ecart), unite === '%' ? 'points' : unite);
  return {
    indicateur,
    valeur,
    etat: 'ecart',
    ecart,
    commentaire: indicateur.sens === 'min' ? `${manque} sous la cible` : `${manque} au-dessus de la cible`,
  };
}

/** Le texte d'une valeur mesurée, prêt à afficher. */
export function valeurEnClair(mesure: MesureIndicateur): string {
  if (mesure.valeur === null) return 'non relevé';
  return formater(mesure.valeur, mesure.indicateur.unite ?? definition(mesure.indicateur.cle)?.unite ?? '');
}

/** Un indicateur neuf à partir d'une entrée du catalogue. */
export function depuisCatalogue(def: DefinitionIndicateur): Omit<Indicateur, 'id'> {
  return { libelle: def.libelle, source: 'calcule', cle: def.cle, sens: def.sens, cible: def.cibleParDefaut, unite: def.unite };
}
