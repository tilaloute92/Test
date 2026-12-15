import { bilanActivite, ecartBilans, type BilanActivite, type Ecart } from './bilan';
import { mesurer, type MesureIndicateur } from './indicateurs';
import {
  cloturesDuVendredi,
  periodeContenant,
  periodePrecedente,
  periodeSuivante,
  prochaineCloture,
  periodeDepuisId,
  type Periode,
} from './periodes';
import type { Absence, MoisArchive, ObjectifAnnuel, PerspectivePeriode, PlanAnnuel, ProjectTask, TeamMember, TimeEntry } from '../types';

/**
 * Ce que le rapport du vendredi reprend du bilan et du plan annuel.
 *
 * Deux choses de nature différente, et c'est voulu :
 *
 * - UN BLOC PERMANENT de trois lignes, « Où en est l'année » : les indicateurs hors cible,
 *   les objectifs en retard, la date du prochain bilan. C'est ce qui maintient le plan
 *   vivant le reste de l'année — un plan qu'on ne relit qu'au moment de le refaire ne sert
 *   à rien.
 * - LES SECTIONS COMPLÈTES, bilan et perspectives, aux seuls vendredis de clôture. Mettre
 *   un bilan trimestriel dans les cinquante-deux rapports de l'année noierait le rapport
 *   hebdomadaire, qui tient en une page et demie.
 */

/** Deux semaines : au-delà, le rappel arrive trop tôt pour qu'on s'en saisisse. */
export const JOURS_RAPPEL_CLOTURE = 14;

export interface ObjectifEnRetard {
  objectif: ObjectifAnnuel;
  /** L'échéance en clair (« T3 2027 »), telle qu'elle a été saisie si elle n'est pas lisible. */
  echeance: string;
}

export interface BlocAnnee {
  annee: number;
  vision: string;
  /** Tous les indicateurs du plan, mesurés sur l'année en cours. */
  indicateurs: MesureIndicateur[];
  /** Ceux qui ne sont pas à leur cible — le cœur des trois lignes. */
  horsCible: MesureIndicateur[];
  objectifs: { total: number; atteints: number; enRetard: ObjectifEnRetard[] };
  prochaineCloture: { date: Date; libelles: string[] } | null;
}

export interface BlocCloture {
  periode: Periode;
  bilan: BilanActivite;
  precedent: BilanActivite;
  ecart: Ecart;
  /** Ce qui avait été annoncé POUR cette période, à la clôture de la précédente. */
  annonce?: string;
  /** La période que les perspectives décrivent. */
  periodeSuivante: Periode;
  perspectives?: string;
  perspectivesAuteur?: string;
  perspectivesArreteLe?: string;
}

interface Donnees {
  tasks: ProjectTask[];
  timeEntries: TimeEntry[];
  members: TeamMember[];
  absences: Absence[];
  archive?: MoisArchive[];
  retentionJours?: number;
}

/** Un objectif est en retard si son échéance est passée et qu'il n'est ni atteint ni abandonné. */
export function objectifsEnRetard(objectifs: ObjectifAnnuel[], maintenant: Date): ObjectifEnRetard[] {
  const aujourdhui = maintenant.toISOString().slice(0, 10);
  const retards: ObjectifEnRetard[] = [];
  for (const o of objectifs) {
    if (o.etat === 'atteint' || o.etat === 'abandonne' || !o.echeance) continue;
    const p = periodeDepuisId(o.echeance);
    // Une échéance qu'on ne sait pas lire n'est pas un retard : on ne déclare pas quelqu'un
    // en retard sur la foi d'un texte qu'on n'a pas compris.
    if (!p || p.fin >= aujourdhui) continue;
    retards.push({ objectif: o, echeance: p.libelle });
  }
  return retards;
}

/**
 * Le bloc permanent. `null` quand l'année n'a pas de plan : une section qui dirait
 * « aucun objectif » toutes les semaines serait un reproche hebdomadaire, pas une information.
 */
export function blocAnnee(opts: Donnees & { plans: PlanAnnuel[]; maintenant: Date }): BlocAnnee | null {
  const annee = opts.maintenant.getFullYear();
  const plan = opts.plans.find((p) => p.annee === annee);
  if (!plan || (plan.objectifs.length === 0 && plan.indicateurs.length === 0)) return null;

  const bilan = bilanActivite({ periode: periodeContenant(opts.maintenant, 'annee'), ...opts });
  const indicateurs = plan.indicateurs.map((i) => mesurer(i, bilan));
  const suivante = prochaineCloture(opts.maintenant);

  return {
    annee,
    vision: plan.vision,
    indicateurs,
    horsCible: indicateurs.filter((m) => m.etat === 'ecart'),
    objectifs: {
      total: plan.objectifs.length,
      atteints: plan.objectifs.filter((o) => o.etat === 'atteint').length,
      enRetard: objectifsEnRetard(plan.objectifs, opts.maintenant),
    },
    prochaineCloture: suivante ? { date: suivante.date, libelles: suivante.periodes.map((p) => p.libelle) } : null,
  };
}

/** Le bloc d'une période qui se clôt : les chiffres, ce qui avait été annoncé, et la suite. */
export function blocCloture(opts: Donnees & { periode: Periode; perspectives: PerspectivePeriode[]; maintenant: Date }): BlocCloture {
  const { periode, perspectives, maintenant, ...donnees } = opts;
  const bilan = bilanActivite({ periode, ...donnees, maintenant });
  const precedent = bilanActivite({ periode: periodePrecedente(periode), ...donnees, maintenant });
  const annonce = perspectives.find((x) => x.periodeId === periodePrecedente(periode).id);
  const pour = perspectives.find((x) => x.periodeId === periode.id);
  return {
    periode,
    bilan,
    precedent,
    ecart: ecartBilans(bilan, precedent),
    // Seules les perspectives ARRÊTÉES sont reprises : une réunion ne doit pas tomber sur
    // une phrase à moitié écrite. Un brouillon existe, le rapport l'ignore.
    annonce: annonce?.etat === 'arrete' ? annonce.perspectives : undefined,
    periodeSuivante: periodeSuivante(periode),
    perspectives: pour?.etat === 'arrete' ? pour.perspectives : undefined,
    perspectivesAuteur: pour?.etat === 'arrete' ? pour.auteur : undefined,
    perspectivesArreteLe: pour?.etat === 'arrete' ? pour.arreteLe : undefined,
  };
}

/**
 * Les blocs de clôture du rapport de ce vendredi.
 *
 * `forcer` sert quand la direction réclame le bilan hors calendrier : on reprend alors la
 * dernière période close de chaque granularité demandée.
 */
export function blocsDeCloture(
  opts: Donnees & {
    dateReunion: Date;
    perspectives: PerspectivePeriode[];
    maintenant: Date;
    /** Reprendre le bilan même si ce vendredi n'est pas une clôture. */
    forcer?: boolean;
  }
): BlocCloture[] {
  const closes = cloturesDuVendredi(opts.dateReunion);
  const periodes = closes.length > 0 ? closes : opts.forcer ? [periodePrecedente(periodeContenant(opts.dateReunion, 'trimestre'))] : [];
  return periodes.map((periode) => blocCloture({ ...opts, periode }));
}

/**
 * Faut-il rappeler à l'ordre du jour qu'un bilan est à préparer ?
 *
 * Deux semaines avant la clôture, et seulement si les perspectives ne sont pas déjà
 * arrêtées : un rappel qui s'affiche alors que le travail est fait apprend à ignorer les
 * rappels.
 */
export function rappelCloture(opts: {
  dateReunion: Date;
  perspectives: PerspectivePeriode[];
}): { periodes: Periode[]; date: Date; jours: number } | null {
  const suivante = prochaineCloture(opts.dateReunion);
  if (!suivante) return null;
  const jours = Math.round((suivante.date.getTime() - opts.dateReunion.getTime()) / 86_400_000);
  if (jours <= 0 || jours > JOURS_RAPPEL_CLOTURE) return null;
  const aPreparer = suivante.periodes.filter((p) => opts.perspectives.find((x) => x.periodeId === p.id)?.etat !== 'arrete');
  if (aPreparer.length === 0) return null;
  return { periodes: aPreparer, date: suivante.date, jours };
}
