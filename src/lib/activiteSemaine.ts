import { toISODate } from './date';
import type { ProjectTask, TaskType, TimeEntry } from '../types';

/**
 * Ce sur quoi la semaine est réellement passée, face à ce dont le rapport parle.
 *
 * Le rapport de réunion dit beaucoup de ce qui ne va pas — incidents ouverts, projets à
 * l'arrêt, tâches en retard — et donne par ailleurs un total d'heures par personne. Il ne
 * disait nulle part le lien entre les deux : un projet annoncé « Orange » pouvait n'avoir
 * reçu aucune heure de la semaine sans que rien ne le signale, et vingt-huit heures de
 * MCO courant pouvaient manger le tiers de la semaine sans figurer dans une seule
 * section.
 *
 * Deux usages, nés de la même mesure :
 *
 * - LES HEURES ACCROCHÉES À CHAQUE SUJET, dans les tableaux existants (incidents,
 *   projets, retards) : « cette semaine, 0 h » en face d'un projet en difficulté est la
 *   phrase la plus courte qui soit sur son état réel.
 * - OÙ EST PASSÉE LA SEMAINE, une section qui part des heures et non de l'ordre du jour,
 *   et marque les sujets dont le rapport ne parle jamais. C'est là que se cachent les
 *   surprises : le travail invisible ne se voit, par construction, dans aucune des
 *   sections qui l'ignorent.
 *
 * LE REGROUPEMENT SUIT LA FAÇON DONT LE RAPPORT PARLE : le travail de projet est compté
 * par PROJET — c'est de lui qu'on discute, pas de ses douze tâches — le reste par tâche.
 */

/** La clé d'un sujet : le projet quand il y en a un, la tâche sinon. */
export function cleSujet(task: Pick<ProjectTask, 'id' | 'type' | 'project'>): string {
  return task.type === 'Projet' && task.project ? `projet:${task.project}` : `tache:${task.id}`;
}

/** Ce qui porte des heures sans qu'on sache à quoi les rattacher. */
const CLE_SUPPRIMEES = 'supprimees';

export interface SujetSemaine {
  cle: string;
  titre: string;
  /** Absent pour les saisies dont la tâche n'existe plus. */
  type: TaskType | null;
  heures: number;
  /** Le sujet figure dans au moins une section du rapport. */
  auRapport: boolean;
}

export interface ActiviteSemaine {
  /** Tous les sujets ayant reçu des heures, du plus gros consommateur au plus petit. */
  lignes: SujetSemaine[];
  /** Heures saisies dans la semaine, toutes tâches confondues. */
  total: number;
  /** Part des heures portée par des sujets dont le rapport ne parle pas. */
  horsRapport: number;
  /** Les sujets dont le rapport parle et qui n'ont reçu aucune heure cette semaine. */
  citesSansHeures: { cle: string; titre: string; type: TaskType | null }[];
  /** Heures de la semaine par tâche, pour les colonnes des tableaux existants. */
  parTache: Map<string, number>;
  /** Heures de la semaine par projet. */
  parProjet: Map<string, number>;
}

export function activiteDeLaSemaine(opts: {
  semaine: Date[];
  timeEntries: TimeEntry[];
  tasks: ProjectTask[];
  /** Les sujets dont le rapport parle : clé → libellé. Voir cleSujet. */
  cites: Map<string, { titre: string; type: TaskType | null }>;
}): ActiviteSemaine {
  const { semaine, timeEntries, tasks, cites } = opts;
  const jours = new Set(semaine.map(toISODate));
  const parId = new Map(tasks.map((t) => [t.id, t]));

  const parTache = new Map<string, number>();
  const parProjet = new Map<string, number>();
  const sujets = new Map<string, SujetSemaine>();
  let total = 0;

  for (const e of timeEntries) {
    if (!jours.has(e.date)) continue;
    total += e.hours;
    parTache.set(e.taskId, (parTache.get(e.taskId) ?? 0) + e.hours);

    const t = parId.get(e.taskId);
    // Une saisie dont la tâche a disparu compte dans le total mais ne s'attribue pas :
    // l'effacer du décompte ferait un total qui ne tombe jamais juste.
    const cle = t ? cleSujet(t) : CLE_SUPPRIMEES;
    if (t?.type === 'Projet' && t.project) parProjet.set(t.project, (parProjet.get(t.project) ?? 0) + e.hours);

    const existant = sujets.get(cle);
    if (existant) {
      existant.heures += e.hours;
      continue;
    }
    sujets.set(cle, {
      cle,
      titre: t ? (t.type === 'Projet' && t.project ? t.project : t.title) : 'Tâches supprimées',
      type: t?.type ?? null,
      heures: e.hours,
      auRapport: cites.has(cle),
    });
  }

  const arrondi = (n: number) => Math.round(n * 10) / 10;
  const lignes = [...sujets.values()]
    .map((l) => ({ ...l, heures: arrondi(l.heures) }))
    .sort((a, b) => b.heures - a.heures || a.titre.localeCompare(b.titre));

  const citesSansHeures = [...cites.entries()]
    .filter(([cle]) => !sujets.has(cle))
    .map(([cle, v]) => ({ cle, titre: v.titre, type: v.type }));

  return {
    lignes,
    total: arrondi(total),
    horsRapport: arrondi(lignes.filter((l) => !l.auRapport).reduce((n, l) => n + l.heures, 0)),
    citesSansHeures,
    parTache: new Map([...parTache].map(([k, v]) => [k, arrondi(v)])),
    parProjet: new Map([...parProjet].map(([k, v]) => [k, arrondi(v)])),
  };
}
