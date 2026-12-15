import { PERIOD_HOURS, toISODate } from './date';
import { cutoffDate, RETENTION_ACTIVITE_JOURS } from './retention';
import type { Absence, CompteursMois, MoisArchive, ProjectTask, TaskType, TeamMember, TimeEntry } from '../types';

/**
 * Historique de la charge, mois par mois.
 *
 * L'onglet Temps répondait à « qu'avons-nous fait cette semaine, ce trimestre ? ». Il ne
 * répondait pas à « est-ce qu'on absorbe plus de MCO qu'il y a six mois ? », ni à « est-ce
 * que la part projet se réduit ? » — les deux questions qu'on pose en COPIL pour demander
 * un poste ou arbitrer un arrêt.
 *
 * Les heures sont toujours présentées FACE À LA CAPACITÉ du mois. Un volume d'heures seul
 * ne dit rien : 420 h est excellent ou catastrophique selon que l'équipe en avait 480 ou
 * 350 de disponibles ce mois-là.
 */

export const NATURES: TaskType[] = ['Projet', 'Incident', 'MCO'];

export interface MoisCharge {
  /** Premier jour du mois, pour trier et pour les libellés. */
  debut: Date;
  /** « nov. 25 » — court, c'est une étiquette d'axe. */
  label: string;
  /** Heures saisies par nature de travail. */
  heures: Record<TaskType, number>;
  /** Heures saisies sur une tâche qui n'existe plus : comptées, jamais attribuées. */
  heuresSansTache: number;
  total: number;
  /** Capacité de l'équipe sur le mois, absences déduites. */
  capacite: number;
  /** Le mois vient du relevé mensuel du serveur et non des saisies, parce que celles-ci
   *  ont été purgées depuis (voir server/src/chargeArchive.js). */
  issuDuReleve?: boolean;
  /** Relevé pris alors qu'une partie des saisies avait déjà disparu : chiffre plancher. */
  partiel?: boolean;
  /** Tâches terminées, échéances tenues, incidents critiques. ABSENT quand le mois vient
   *  d'un relevé pris avant que ces compteurs n'existent : c'est « non relevé », pas zéro. */
  compteurs?: CompteursMois;
}

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function compteursVides(): CompteursMois {
  return { terminees: { Projet: 0, Incident: 0, MCO: 0, Demande: 0 }, echeancesTenues: 0, echeancesAvecDate: 0, incidentsCritiques: 0 };
}

function cleMois(iso: string): string {
  return iso.slice(0, 7);
}

/**
 * Capacité d'un mois : le volume hebdomadaire de chaque personne ramené au nombre de jours
 * du mois, moins les demi-journées d'absence.
 *
 * Volontairement calé sur le même modèle que la charge hebdomadaire (voir workload.ts) :
 * `weeklyHours` couvre une semaine de sept jours, ce qui permet les horaires décalés sans
 * fausser le calcul. Prendre « jours ouvrés × 7 h » donnerait un autre chiffre que l'onglet
 * Vue d'ensemble pour la même équipe, et personne ne saurait lequel croire.
 */
function capaciteDuMois(annee: number, mois: number, members: TeamMember[], absences: Absence[]): number {
  const jours = new Date(annee, mois + 1, 0).getDate();
  const prefixe = `${annee}-${String(mois + 1).padStart(2, '0')}`;
  let capacite = 0;
  for (const m of members) {
    capacite += (m.weeklyHours * jours) / 7;
  }
  for (const a of absences) {
    if (!a.date.startsWith(prefixe)) continue;
    if (!members.some((m) => m.id === a.memberId)) continue;
    capacite -= a.period === 'jour' ? PERIOD_HOURS * 2 : PERIOD_HOURS;
  }
  return Math.max(0, Math.round(capacite));
}

/**
 * Les `nbMois` derniers mois, le mois courant compris.
 *
 * Les mois sans la moindre saisie sont conservés : les retirer ferait d'un trou dans la
 * saisie une absence de travail, et le graphique mentirait en cachant précisément ce qu'on
 * voudrait voir.
 */
export function historiqueCharge(opts: {
  nbMois: number;
  timeEntries: TimeEntry[];
  tasks: ProjectTask[];
  members: TeamMember[];
  absences: Absence[];
  /** Le relevé mensuel du serveur, pour les mois dont les saisies ont été purgées. */
  archive?: MoisArchive[];
  /** Durée de conservation en vigueur, pour savoir à partir de quand les saisies
   *  vivantes ne sont plus fiables. */
  retentionJours?: number;
  /** Injectable pour les tests ; par défaut aujourd'hui. */
  maintenant?: Date;
}): MoisCharge[] {
  const maintenant = opts.maintenant ?? new Date();
  const cles: string[] = [];
  for (let i = opts.nbMois - 1; i >= 0; i--) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    cles.push(cleMois(toISODate(d)));
  }
  return chargeDesMois({ ...opts, cles });
}

/**
 * La charge de mois DÉSIGNÉS, par leur clé « AAAA-MM ».
 *
 * Même règle que l'historique — c'en est le cœur, extrait pour que le bilan par trimestre,
 * semestre et année (voir bilan.ts) lise exactement la même chose que le graphique. Deux
 * calculs parallèles finiraient par donner deux chiffres pour le même mois, et l'équipe ne
 * saurait pas lequel croire.
 */
export function chargeDesMois(opts: {
  cles: string[];
  timeEntries: TimeEntry[];
  tasks: ProjectTask[];
  members: TeamMember[];
  absences: Absence[];
  archive?: MoisArchive[];
  retentionJours?: number;
  maintenant?: Date;
}): MoisCharge[] {
  const { cles, timeEntries, tasks, members, absences } = opts;
  const maintenant = opts.maintenant ?? new Date();

  const mois: MoisCharge[] = [];
  const index = new Map<string, MoisCharge>();
  for (const cle of cles) {
    const debut = new Date(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)) - 1, 1);
    const m: MoisCharge = {
      debut,
      label: `${MOIS_COURTS[debut.getMonth()]} ${String(debut.getFullYear()).slice(2)}`,
      heures: { Projet: 0, Incident: 0, MCO: 0, Demande: 0 },
      heuresSansTache: 0,
      total: 0,
      capacite: capaciteDuMois(debut.getFullYear(), debut.getMonth(), members, absences),
    };
    mois.push(m);
    index.set(cle, m);
  }

  // Compteurs des mois VIVANTS, calculés sur les tâches qu'on a encore. Les mois remplacés
  // par un relevé plus bas reprendront ceux du relevé, s'il en porte.
  for (const t of tasks) {
    if (t.createdAt && t.type === 'Incident' && t.priority === 'critique') {
      const ouverture = index.get(cleMois(t.createdAt));
      if (ouverture) {
        ouverture.compteurs ??= compteursVides();
        ouverture.compteurs.incidentsCritiques += 1;
      }
    }
    if (!t.completedAt) continue;
    const m = index.get(cleMois(t.completedAt));
    if (!m) continue;
    m.compteurs ??= compteursVides();
    m.compteurs.terminees[t.type] += 1;
    if (t.dueDate) {
      m.compteurs.echeancesAvecDate += 1;
      if (t.completedAt.slice(0, 10) <= t.dueDate) m.compteurs.echeancesTenues += 1;
    }
  }
  // Un mois vivant sans aucune tâche terminée a bien été MESURÉ à zéro : il porte des
  // compteurs à zéro, et non l'absence de compteurs qui signifie « non relevé ».
  for (const m of mois) m.compteurs ??= compteursVides();

  for (const e of timeEntries) {
    const m = index.get(cleMois(e.date));
    if (!m) continue;
    const t = tasks.find((x) => x.id === e.taskId);
    if (t) m.heures[t.type] += e.hours;
    else m.heuresSansTache += e.hours;
    m.total += e.hours;
  }

  for (const m of mois) {
    for (const n of NATURES) m.heures[n] = Math.round(m.heures[n] * 10) / 10;
    m.heuresSansTache = Math.round(m.heuresSansTache * 10) / 10;
    m.total = Math.round(m.total * 10) / 10;
  }

  /**
   * LES MOIS SORTIS DE LA FENÊTRE DE RÉTENTION viennent du relevé, pas des saisies.
   *
   * Dès que la limite de purge entre dans un mois, ses saisies vivantes ne sont plus
   * qu'un reste : les lire donnerait une charge qui s'effondre à mesure qu'on remonte
   * dans le temps — exactement le mensonge que le relevé existe pour éviter. On ne
   * remplace que si le serveur a bien arrêté ce mois-là ; sinon on laisse ce qu'on a,
   * faute de mieux.
   */
  const limite = cutoffDate(maintenant, opts.retentionJours ?? RETENTION_ACTIVITE_JOURS);
  const releves = new Map((opts.archive ?? []).map((l) => [l.mois, l]));
  for (const m of mois) {
    const cle = cleMois(toISODate(m.debut));
    const releve = releves.get(cle);
    if (toISODate(m.debut) >= limite) continue;
    // HORS DE LA FENÊTRE DE CONSERVATION, les compteurs ne peuvent venir que du relevé :
    // les tâches du mois ont été purgées, et les compter sur ce qui reste donnerait « 0 tâche
    // terminée » pour un mois où l'équipe en a terminé trente. Sans relevé, le mois n'est pas
    // mesuré, et le bilan l'écrit.
    m.compteurs = releve?.compteurs;
    if (!releve) continue;
    for (const n of NATURES) m.heures[n] = releve.heures[n] ?? 0;
    m.heures.Demande = releve.heures.Demande ?? 0;
    m.heuresSansTache = releve.heuresSansTache;
    m.total = releve.total;
    m.capacite = releve.capacite;
    m.issuDuReleve = true;
    m.partiel = Boolean(releve.partiel);
  }

  return mois;
}

/** Totaux de la fenêtre, pour la phrase de lecture sous le graphique. */
export function totauxFenetre(mois: MoisCharge[]): {
  total: number;
  capacite: number;
  parNature: Record<TaskType, number>;
  /** Part de chaque nature, en %, arrondie — la somme peut faire 99 ou 101. */
  partParNature: Record<TaskType, number>;
} {
  const parNature = { Projet: 0, Incident: 0, MCO: 0 } as Record<TaskType, number>;
  let total = 0;
  let capacite = 0;
  for (const m of mois) {
    for (const n of NATURES) parNature[n] += m.heures[n];
    total += m.total;
    capacite += m.capacite;
  }
  const partParNature = { Projet: 0, Incident: 0, MCO: 0 } as Record<TaskType, number>;
  for (const n of NATURES) partParNature[n] = total > 0 ? Math.round((parNature[n] / total) * 100) : 0;
  return {
    total: Math.round(total),
    capacite: Math.round(capacite),
    parNature,
    partParNature,
  };
}
