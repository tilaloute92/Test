import { chargeDesMois, type MoisCharge } from './chargeHistory';
import { moisDeLaPeriode, periodeClose, type Periode } from './periodes';
import type { Absence, MoisArchive, ProjectTask, TaskType, TeamMember, TimeEntry } from '../types';

/**
 * Le bilan d'activité d'un trimestre, d'un semestre ou d'une année.
 *
 * TOUT EST CALCULÉ, rien n'est saisi : c'est la contrepartie des perspectives, qui elles
 * sont entièrement écrites à la main. Mélanger les deux dans un même bloc de texte reviendrait
 * à laisser l'équipe corriger ses propres chiffres, et un bilan qu'on peut réécrire ne vaut
 * pas d'être lu.
 *
 * Les heures viennent de `chargeDesMois`, donc du relevé mensuel pour les mois dont les
 * saisies ont été purgées : un bilan annuel reste juste même avec une conservation courte.
 * Les COMPTEURS (tâches terminées, échéances, incidents critiques) n'existent que depuis
 * qu'ils ont été ajoutés au relevé : un mois archivé avant eux n'en porte pas, et le bilan
 * écrit « non relevé » plutôt que zéro. Les deux sont différents, et présenter l'un pour
 * l'autre ferait croire à un trimestre sans travail.
 */

export const NATURES_BILAN: TaskType[] = ['Projet', 'MCO', 'Incident', 'Demande'];

/** L'élision écrite à la main : « d'incident », et MCO qui reste un sigle. Un
 *  `toLowerCase()` donnait « 12.5 h de incident » et « 36 h de mco ». */
const DE_NATURE: Record<string, string> = {
  Projet: 'de projet',
  MCO: 'de MCO',
  Incident: "d'incident",
  Demande: 'de demande',
};

/** « 72 h de projet ». Écrit une fois, servi à l'écran, dans le mail et en projection. */
export function heuresDeNature(nature: TaskType, heures: number): string {
  return `${heures} h ${DE_NATURE[nature] ?? `de ${nature}`}`;
}

export interface LigneProjet {
  nom: string;
  heures: number;
}

export interface BilanActivite {
  periode: Periode;
  mois: MoisCharge[];
  heures: Record<TaskType, number>;
  heuresSansTache: number;
  total: number;
  capacite: number;
  /** Part de la capacité effectivement saisie, en %. */
  tauxOccupation: number;
  partParNature: Record<TaskType, number>;
  /** null quand AUCUN mois de la période n'a été mesuré. */
  terminees: Record<TaskType, number> | null;
  totalTerminees: number | null;
  /** `part` en %, sur les seules tâches qui portaient une échéance. */
  echeances: { tenues: number; avecDate: number; part: number } | null;
  incidentsCritiques: number | null;
  /** Les mois dont les compteurs n'ont pas été relevés, en clair (« janv. 25 »). */
  moisSansCompteurs: string[];
  projets: LigneProjet[];
  /** Le détail par projet ne couvre pas toute la période : les mois purgés n'en portent pas. */
  projetsPartiels: boolean;
  /** La période est terminée. Sinon le bilan est un point d'étape, et doit le dire. */
  close: boolean;
}

function arrondi(n: number): number {
  return Math.round(n * 10) / 10;
}

export function bilanActivite(opts: {
  periode: Periode;
  tasks: ProjectTask[];
  timeEntries: TimeEntry[];
  members: TeamMember[];
  absences: Absence[];
  archive?: MoisArchive[];
  retentionJours?: number;
  maintenant?: Date;
  /** Combien de projets au plus dans le classement. */
  nbProjets?: number;
}): BilanActivite {
  const maintenant = opts.maintenant ?? new Date();
  const cles = moisDeLaPeriode(opts.periode);
  const mois = chargeDesMois({
    cles,
    tasks: opts.tasks,
    timeEntries: opts.timeEntries,
    members: opts.members,
    absences: opts.absences,
    archive: opts.archive,
    retentionJours: opts.retentionJours,
    maintenant,
  });

  const heures = { Projet: 0, Incident: 0, MCO: 0, Demande: 0 } as Record<TaskType, number>;
  const terminees = { Projet: 0, Incident: 0, MCO: 0, Demande: 0 } as Record<TaskType, number>;
  let heuresSansTache = 0;
  let total = 0;
  let capacite = 0;
  let echeancesTenues = 0;
  let echeancesAvecDate = 0;
  let incidentsCritiques = 0;
  let mesures = 0;
  const moisSansCompteurs: string[] = [];

  for (const m of mois) {
    for (const n of NATURES_BILAN) heures[n] += m.heures[n] ?? 0;
    heuresSansTache += m.heuresSansTache;
    total += m.total;
    capacite += m.capacite;
    if (m.compteurs) {
      mesures += 1;
      for (const n of NATURES_BILAN) terminees[n] += m.compteurs.terminees[n] ?? 0;
      echeancesTenues += m.compteurs.echeancesTenues;
      echeancesAvecDate += m.compteurs.echeancesAvecDate;
      incidentsCritiques += m.compteurs.incidentsCritiques;
    } else {
      moisSansCompteurs.push(m.label);
    }
  }

  for (const n of NATURES_BILAN) heures[n] = arrondi(heures[n]);
  total = arrondi(total);
  capacite = Math.round(capacite);

  const partParNature = { Projet: 0, Incident: 0, MCO: 0, Demande: 0 } as Record<TaskType, number>;
  for (const n of NATURES_BILAN) partParNature[n] = total > 0 ? Math.round((heures[n] / total) * 100) : 0;

  // Le détail par PROJET ne peut venir que des saisies encore présentes : le relevé mensuel
  // ne garde que des totaux par nature. On le dit plutôt que de laisser croire au classement
  // d'une période entière.
  const parProjet = new Map<string, number>();
  const taches = new Map(opts.tasks.map((t) => [t.id, t]));
  for (const e of opts.timeEntries) {
    const cle = e.date.slice(0, 7);
    if (!cles.includes(cle)) continue;
    const t = taches.get(e.taskId);
    if (!t || t.type !== 'Projet' || !t.project) continue;
    parProjet.set(t.project, (parProjet.get(t.project) ?? 0) + e.hours);
  }
  const projets = [...parProjet.entries()]
    .map(([nom, h]) => ({ nom, heures: arrondi(h) }))
    .sort((a, b) => b.heures - a.heures)
    .slice(0, opts.nbProjets ?? 5);

  const mesure = mesures > 0;
  return {
    periode: opts.periode,
    mois,
    heures,
    heuresSansTache: arrondi(heuresSansTache),
    total,
    capacite,
    tauxOccupation: capacite > 0 ? Math.round((total / capacite) * 100) : 0,
    partParNature,
    terminees: mesure ? terminees : null,
    totalTerminees: mesure ? NATURES_BILAN.reduce((s, n) => s + terminees[n], 0) : null,
    echeances: mesure
      ? { tenues: echeancesTenues, avecDate: echeancesAvecDate, part: echeancesAvecDate > 0 ? Math.round((echeancesTenues / echeancesAvecDate) * 100) : 0 }
      : null,
    incidentsCritiques: mesure ? incidentsCritiques : null,
    moisSansCompteurs,
    projets,
    projetsPartiels: mois.some((m) => m.issuDuReleve),
    close: periodeClose(opts.periode, maintenant),
  };
}

export interface Ecart {
  /** Variation du volume d'heures, en %. null si la période précédente est vide. */
  totalPct: number | null;
  /** Écart de la part projet, en points. */
  partProjetPts: number | null;
  /** Écart du respect des échéances, en points. null si l'une des deux n'est pas mesurée. */
  echeancesPts: number | null;
}

/** Ce qui a bougé d'une période à l'autre. Les comparaisons impossibles rendent `null`. */
export function ecartBilans(actuel: BilanActivite, precedent: BilanActivite | null): Ecart {
  if (!precedent) return { totalPct: null, partProjetPts: null, echeancesPts: null };
  return {
    totalPct: precedent.total > 0 ? Math.round(((actuel.total - precedent.total) / precedent.total) * 100) : null,
    partProjetPts: precedent.total > 0 && actuel.total > 0 ? actuel.partParNature.Projet - precedent.partParNature.Projet : null,
    echeancesPts:
      actuel.echeances && precedent.echeances && actuel.echeances.avecDate > 0 && precedent.echeances.avecDate > 0
        ? actuel.echeances.part - precedent.echeances.part
        : null,
  };
}
