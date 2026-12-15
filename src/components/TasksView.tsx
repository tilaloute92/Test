import { useMemo, useState } from 'react';
import { useStore } from '../store/useStore';
import { Avatar, Card, ModeSwitcher, PrintButton, PrintHeader, PriorityBadge, RagBadge, StatusBadge, TaskTypeBadge } from './ui';
import { useConfirm } from './ConfirmProvider';
import { computeFlashReport, listProjects } from '../lib/flashReport';
import { FlashReportModal } from './FlashReportModal';
import { PlannerImportModal } from './PlannerImportModal';
import { useViewMode } from '../hooks/useViewMode';
import { bucketTasksByDueDate, KANBAN_STATUSES } from '../lib/taskViews';
import { nextSort, sortTasks, type TaskSort, type TaskSortKey } from '../lib/taskSort';
import type { Priority, ProjectTask, TaskCreneau, TaskStatus, TaskType, TeamMember } from '../types';
import { conflitCreneau, formatDuree, formatPlage, periodeDuCreneau } from '../lib/creneaux';
import { avancementSaisi, avancementTache } from '../lib/avancement';
import { formatHeure } from '../lib/hours';
import { useRecurrences } from '../hooks/useRecurrences';
import { makeId } from '../lib/ids';
import { useModalDismiss } from './Modal';
import { TaskJournal } from './TaskJournal';
import { useAuteur } from '../hooks/useAuteur';
import { activiteParTache, type ActiviteTache } from '../lib/journal';

type ConfirmFn = ReturnType<typeof useConfirm>;

const TASK_VIEW_MODES = ['tableau', 'kanban', 'echeancier'] as const;
type TaskViewMode = (typeof TASK_VIEW_MODES)[number];

const statusColumnLabels: Record<TaskStatus, string> = {
  a_faire: 'À faire',
  en_cours: 'En cours',
  en_attente: 'En attente',
  termine: 'Terminé',
};

export function TasksView() {
  const { members, tasks, timeEntries, journalEntries, planningSlots, addTask, updateTask, removeTask, setPlanningSlot } = useStore();
  // Qui signe ce qui sera écrit dans les journaux.
  const auteur = useAuteur();
  const [menuProjet, setMenuProjet] = useState<string | null>(null);
  const [renommage, setRenommage] = useState<string | null>(null);

  /**
   * Agir sur un « projet » revient toujours à agir sur SES TÂCHES : un projet n'est pas un
   * enregistrement, c'est la valeur du champ Projet partagée par plusieurs tâches (voir
   * listProjects). D'où ces trois actions, qui disent chacune ce qu'elles font aux tâches
   * plutôt que de laisser croire à la suppression d'un objet qui n'existe pas.
   *
   * On retient toutes les tâches portant ce nom, y compris celles qui ne sont pas de
   * nature Projet : une tâche importée peut en porter un, et la laisser derrière ferait
   * réapparaître le projet au prochain changement de nature.
   */
  const tachesDuProjet = (nom: string) => tasks.filter((t) => t.project === nom);

  /** « 1 tâche », « 3 tâches » — dans ces messages on connaît le nombre, le « (s) » de
   *  précaution utilisé ailleurs n'a plus de raison d'être. */
  const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

  const heuresDuProjet = (ids: string[]) =>
    Math.round(timeEntries.filter((e) => ids.includes(e.taskId)).reduce((somme, e) => somme + e.hours, 0) * 10) / 10;

  const renommerProjet = (ancien: string, nouveau: string) => {
    for (const t of tachesDuProjet(ancien)) updateTask(t.id, { project: nouveau }, auteur);
    setRenommage(null);
    setMenuProjet(null);
  };

  const detacherProjet = async (nom: string) => {
    const concernees = tachesDuProjet(nom);
    setMenuProjet(null);
    if (
      await confirm({
        title: `Détacher les tâches de « ${nom} »`,
        message: `${pluriel(concernees.length, 'tâche')} perdront leur rattachement au projet. Elles restent dans la liste avec leurs heures et leur journal ; « ${nom} » disparaît des flash reports et ses heures passent sous « Hors projet » dans l'onglet Temps.`,
        confirmLabel: 'Détacher',
      })
    ) {
      for (const t of concernees) updateTask(t.id, { project: undefined }, auteur);
    }
  };

  const supprimerProjet = async (nom: string) => {
    const concernees = tachesDuProjet(nom);
    const heures = heuresDuProjet(concernees.map((t) => t.id));
    setMenuProjet(null);
    if (
      await confirm({
        title: `Supprimer « ${nom} » et ses tâches`,
        message: `${pluriel(concernees.length, 'tâche')} seront supprimées définitivement, avec leur journal. ${
          heures > 0 ? `Les ${heures} h déjà saisies ne sont pas perdues : elles se regrouperont sous « Tâches supprimées » dans l'onglet Temps. ` : ''
        }Il n'y a pas de corbeille — le seul retour en arrière est une sauvegarde.`,
        confirmLabel: 'Supprimer',
        danger: true,
      })
    ) {
      for (const t of concernees) removeTask(t.id);
    }
  };

  /**
   * Un créneau réserve la demi-journée dans le planning — mais seulement si elle est
   * LIBRE. Écraser une affectation existante parce qu'on a posé une heure d'intervention
   * reviendrait à décider à la place de celui qui l'avait planifiée ; la charge gagnerait
   * en exactitude ce que la confiance perdrait.
   */
  const reserverDemiJournees = (creneaux: TaskCreneau[] | undefined, taskId: string) => {
    for (const c of creneaux ?? []) {
      const periode = periodeDuCreneau(c);
      const occupe = planningSlots.some((s) => s.memberId === c.memberId && s.date === c.date && s.period === periode && s.taskId);
      if (!occupe) setPlanningSlot(c.memberId, c.date, periode, taskId);
    }
  };
  const activite = useMemo(() => activiteParTache(journalEntries, tasks), [journalEntries, tasks]);
  const confirm = useConfirm();
  const [typeFilter, setTypeFilter] = useState<TaskType | 'Tous'>('Tous');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('Tous');
  /**
   * La liste s'ouvre sur les tâches OUVERTES, pas sur tout.
   *
   * Les tâches terminées restent quatre-vingt-dix jours en base (voir src/lib/retention.ts),
   * plus longtemps si leur projet n'est pas fini. Mais les afficher d'office allongeait la
   * liste de tout ce qui est fini, et donnait à penser que rien n'est jamais nettoyé. On
   * les montre quand on les demande : « Tous » ou « Terminé » sont à un clic.
   */
  const [statusFilter, setStatusFilter] = useState<TaskStatus | 'Tous' | 'ouvertes'>('ouvertes');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null);
  const [openAssigneeMenu, setOpenAssigneeMenu] = useState<string | null>(null);
  const [flashReportProject, setFlashReportProject] = useState<string | null>(null);
  const [showPlannerImport, setShowPlannerImport] = useState(false);
  const [mode, setMode] = useViewMode<TaskViewMode>('taches', TASK_VIEW_MODES, 'tableau');
  // `null` = ordre par défaut (terminées en bas). Le tri ne concerne que la vue Tableau :
  // le Kanban est ordonné par statut et l'Échéancier par échéance, par construction.
  const [sort, setSort] = useState<TaskSort | null>(null);

  const spentByTask = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of timeEntries) map[e.taskId] = (map[e.taskId] ?? 0) + e.hours;
    return map;
  }, [timeEntries]);

  const projects = useMemo(() => listProjects(tasks), [tasks]);
  const projectSummaries = useMemo(
    () => projects.map((p) => computeFlashReport(p, tasks, timeEntries, members)),
    [projects, tasks, timeEntries, members]
  );

  const filtered = useMemo(() => {
    const retenues = tasks
      .filter((t) => typeFilter === 'Tous' || t.type === typeFilter)
      .filter((t) => assigneeFilter === 'Tous' || t.assigneeIds.includes(assigneeFilter))
      // Le Kanban fait exception : sa colonne « Terminé » est une de ses trois colonnes,
      // la vider d'office n'aurait aucun sens. Il montre donc tout, sauf si l'on choisit
      // explicitement un statut.
      .filter((t) => {
        if (statusFilter === 'Tous') return true;
        if (statusFilter === 'ouvertes') return mode === 'kanban' || t.status !== 'termine';
        return t.status === statusFilter;
      })
      .filter(
        (t) =>
          t.title.toLowerCase().includes(search.toLowerCase()) ||
          (t.project ?? '').toLowerCase().includes(search.toLowerCase())
      );
    return sortTasks(retenues, sort, members, spentByTask);
  }, [tasks, typeFilter, assigneeFilter, statusFilter, search, sort, members, spentByTask, mode]);

  const toggleAssignee = async (t: ProjectTask, m: TeamMember) => {
    const has = t.assigneeIds.includes(m.id);
    const message = has ? `Retirer ${m.name} de "${t.title}" ?` : `Ajouter ${m.name} à "${t.title}" ?`;
    if (await confirm({ title: 'Confirmer la modification', message })) {
      const next = has ? t.assigneeIds.filter((id) => id !== m.id) : [...t.assigneeIds, m.id];
      updateTask(t.id, { assigneeIds: next }, auteur);
    }
  };

  return (
    <div className="space-y-4">
      <PrintHeader title="Tâches, demandes, incidents & projets" subtitle={`${filtered.length} élément(s)`} />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Tâches, demandes, incidents & projets</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{filtered.length} élément(s) · plusieurs personnes peuvent être assignées à une même tâche</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ModeSwitcher
            value={mode}
            onChange={setMode}
            options={[
              { value: 'tableau', label: 'Tableau', title: 'Liste filtrable, une ligne par tâche' },
              { value: 'kanban', label: 'Kanban', title: 'Colonnes par statut, glisser-déposer pour changer le statut' },
              { value: 'echeancier', label: 'Échéancier', title: 'Regroupé par échéance : en retard, cette semaine, ce mois-ci...' },
            ]}
          />
          <PrintButton />
          <button
            onClick={() => setShowPlannerImport(true)}
            title="Récupérer les tâches récurrentes d'un plan Microsoft Planner (Teams)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Importer depuis Planner
          </button>
          <button
            onClick={() => setShowForm(true)}
            className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white hover:bg-violet-700"
          >
            + Nouvelle tâche
          </button>
        </div>
      </div>

      {projectSummaries.length > 0 && (
        <Card className="p-3 print:hidden">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Projets — flash reports</h2>
          <p className="mb-2 text-xs text-slate-400">
            Un flash report est un point d'avancement rapide par projet (statut Rouge/Orange/Vert calculé à partir des retards, blocages et
            dépassements de charge — jamais une estimation à l'œil).
          </p>
          <div className="divide-y divide-slate-50 dark:divide-slate-800/60">
            {projectSummaries.map((r) => (
              <div key={r.project} className="relative flex flex-wrap items-center gap-3 py-2 text-sm">
                <RagBadge rag={r.rag} />
                <span className="min-w-0 flex-1 truncate font-medium text-slate-800 dark:text-slate-100">{r.project}</span>
                <span
                  className="text-xs text-slate-400"
                  title={`Avancement déclaré ${Math.round(r.completionRatio * 100)} % — moyenne des avancements des tâches pondérée par les heures estimées. Tâches terminées : ${Math.round(
                    r.completedRatio * 100
                  )} % du budget d'heures.`}
                >
                  {Math.round(r.completionRatio * 100)} % · {r.completedTasks.length}/{r.totalTasks} tâche(s) terminée(s)
                </span>
                <button
                  onClick={() => setFlashReportProject(r.project)}
                  className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-violet-600 hover:bg-violet-50 dark:border-slate-700 dark:text-violet-400 dark:hover:bg-violet-500/10"
                >
                  Flash report
                </button>
                <button
                  onClick={() => setMenuProjet(menuProjet === r.project ? null : r.project)}
                  title={`Renommer, détacher ou supprimer « ${r.project} »`}
                  aria-label={`Actions sur le projet ${r.project}`}
                  className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  ⋯
                </button>

                {menuProjet === r.project && (
                  <>
                    {/* Même fermeture que le menu des assignés : un fond transparent qui
                        prend le clic suivant, où qu'il tombe. */}
                    <div className="fixed inset-0 z-10" onClick={() => setMenuProjet(null)} />
                    <div className="absolute right-0 top-full z-20 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <ActionProjet
                        titre="Renommer le projet"
                        detail={`Réécrit le nom sur ${pluriel(tachesDuProjet(r.project).length, 'tâche')}.`}
                        onClick={() => {
                          setRenommage(r.project);
                          setMenuProjet(null);
                        }}
                      />
                      <ActionProjet
                        titre="Détacher les tâches"
                        detail="Les tâches restent, avec leurs heures et leur journal ; le projet disparaît."
                        onClick={() => void detacherProjet(r.project)}
                      />
                      <ActionProjet
                        titre="Supprimer le projet et ses tâches"
                        detail="Les tâches et leur journal sont supprimés. Les heures saisies restent, sous « Tâches supprimées »."
                        danger
                        onClick={() => void supprimerProjet(r.project)}
                      />
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="flex flex-wrap gap-2 p-3 print:hidden">
        <input
          placeholder="Rechercher..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-40 flex-1 rounded-md border border-slate-200 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
        <Select value={typeFilter} onChange={setTypeFilter} options={['Tous', 'MCO', 'Demande', 'Incident', 'Projet']} />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={['ouvertes', 'Tous', 'a_faire', 'en_cours', 'en_attente', 'termine']}
          labels={statusLabelMap}
        />
        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          <option value="Tous">Tous les membres</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </Card>

      {mode === 'tableau' && (
        <TaskTable
          tasks={filtered}
          members={members}
          spentByTask={spentByTask}
          activite={activite}
          sort={sort}
          onSort={(key) => setSort((c) => nextSort(c, key))}
          confirm={confirm}
          openAssigneeMenu={openAssigneeMenu}
          setOpenAssigneeMenu={setOpenAssigneeMenu}
          toggleAssignee={toggleAssignee}
          updateTask={updateTask}
          removeTask={removeTask}
          setEditingTask={setEditingTask}
        />
      )}

      {mode === 'kanban' && (
        <TaskKanban tasks={filtered} members={members} spentByTask={spentByTask} activite={activite} confirm={confirm} updateTask={updateTask} setEditingTask={setEditingTask} />
      )}

      {mode === 'echeancier' && (
        <TaskEcheancier tasks={filtered} members={members} spentByTask={spentByTask} activite={activite} setEditingTask={setEditingTask} />
      )}

      {(showForm || editingTask) && (
        <TaskForm
          members={members}
          initial={editingTask}
          auteur={auteur}
          confirm={confirm}
          onCancel={() => {
            setShowForm(false);
            setEditingTask(null);
          }}
          onCreate={(payload) => {
            const id = addTask(payload, auteur);
            reserverDemiJournees(payload.creneaux, id);
            setShowForm(false);
          }}
          onUpdate={(id, patch) => {
            updateTask(id, patch, auteur);
            reserverDemiJournees(patch.creneaux, id);
            setEditingTask(null);
          }}
        />
      )}

      {renommage && (
        <RenameProjectModal
          ancien={renommage}
          projets={projectSummaries.map((r) => r.project)}
          nbTaches={tachesDuProjet(renommage).length}
          onCancel={() => setRenommage(null)}
          onValider={(nouveau) => renommerProjet(renommage, nouveau)}
        />
      )}

      {showPlannerImport && <PlannerImportModal onClose={() => setShowPlannerImport(false)} />}

      {flashReportProject && (
        <FlashReportModal
          project={flashReportProject}
          tasks={tasks}
          timeEntries={timeEntries}
          members={members}
          onClose={() => setFlashReportProject(null)}
        />
      )}
    </div>
  );
}

interface TaskListProps {
  tasks: ProjectTask[];
  members: TeamMember[];
  spentByTask: Record<string, number>;
  /** Dernière activité du journal, par tâche — voir src/lib/journal.ts. */
  activite: Map<string, ActiviteTache>;
  setEditingTask: (t: ProjectTask) => void;
}

/**
 * En-tête de colonne triable. Le sens du tri est annoncé à la fois visuellement (▲ ▼) et
 * par aria-sort, que les lecteurs d'écran restituent — une flèche seule ne dit rien à qui
 * ne voit pas l'écran.
 */
function SortableHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: TaskSortKey;
  sort: TaskSort | null;
  onSort: (key: TaskSortKey) => void;
}) {
  const actif = sort?.key === sortKey;
  const sens = actif ? sort.direction : null;
  return (
    <th
      className="px-3 py-2 font-medium"
      aria-sort={sens === 'asc' ? 'ascending' : sens === 'desc' ? 'descending' : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title={
          actif
            ? sens === 'asc'
              ? `${label} : croissant — cliquer pour décroissant`
              : `${label} : décroissant — cliquer pour revenir à l'ordre par défaut`
            : `Trier par ${label.toLowerCase()}`
        }
        className={`-mx-1 flex items-center gap-1 rounded px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 print:hover:bg-transparent ${
          actif ? 'text-violet-600 dark:text-violet-400' : ''
        }`}
      >
        <span>{label}</span>
        {/* Le repère reste présent mais estompé sur les colonnes non triées : sans lui, rien
            n'indique qu'un en-tête est cliquable tant qu'on n'a pas essayé. */}
        <span aria-hidden className={actif ? '' : 'text-slate-300 dark:text-slate-600'}>
          {actif ? (sens === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

/** Vue Tableau (mode par défaut) : une ligne par tâche, tout modifiable en place. */
function TaskTable({
  tasks,
  members,
  spentByTask,
  activite,
  sort,
  onSort,
  confirm,
  openAssigneeMenu,
  setOpenAssigneeMenu,
  toggleAssignee,
  updateTask,
  removeTask,
  setEditingTask,
}: TaskListProps & {
  sort: TaskSort | null;
  onSort: (key: TaskSortKey) => void;
  confirm: ConfirmFn;
  openAssigneeMenu: string | null;
  setOpenAssigneeMenu: (id: string | null) => void;
  toggleAssignee: (t: ProjectTask, m: TeamMember) => void;
  updateTask: (id: string, patch: Partial<ProjectTask>, auteur?: string) => void;
  removeTask: (id: string) => void;
}) {
  const auteur = useAuteur();
  return (
    <Card className="overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[900px] text-sm print:min-w-0">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs text-slate-400 dark:border-slate-800">
            <SortableHeader label="Tâche" sortKey="titre" sort={sort} onSort={onSort} />
            <SortableHeader label="Type" sortKey="type" sort={sort} onSort={onSort} />
            <SortableHeader label="Assigné(s)" sortKey="assignes" sort={sort} onSort={onSort} />
            <SortableHeader label="Priorité" sortKey="priorite" sort={sort} onSort={onSort} />
            <SortableHeader label="Statut" sortKey="statut" sort={sort} onSort={onSort} />
            <SortableHeader label="Temps" sortKey="temps" sort={sort} onSort={onSort} />
            <SortableHeader label="Échéance" sortKey="echeance" sort={sort} onSort={onSort} />
            <th className="px-3 py-2 font-medium">Dernière activité</th>
            <th className="px-3 py-2 print:hidden" />
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const assignees = t.assigneeIds.map((id) => members.find((m) => m.id === id)).filter((m): m is TeamMember => Boolean(m));
            const spent = spentByTask[t.id] ?? 0;
            const over = spent > t.estimatedHours;
            const menuOpen = openAssigneeMenu === t.id;
            return (
              <tr key={t.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60 dark:border-slate-800/60 dark:hover:bg-slate-800/30">
                <td className="px-3 py-2">
                  <div className="font-medium text-slate-800 dark:text-slate-100">{t.title}</div>
                  {t.project && <div className="text-xs text-slate-400">{t.project}</div>}
                  {/* L'avancement n'apparaît que là où il a été renseigné : une barre à 0 %
                      sur chaque ligne ferait du bruit sans rien apprendre. */}
                  {avancementSaisi(t) && (
                    <div className="mt-1 flex items-center gap-1.5" title={`Avancement déclaré : ${avancementTache(t)} %`}>
                      <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <span className="block h-1.5 rounded-full bg-violet-500" style={{ width: `${avancementTache(t)}%` }} />
                      </span>
                      <span className="text-[11px] tabular-nums text-slate-400">{avancementTache(t)} %</span>
                    </div>
                  )}
                </td>
                <td className="px-3 py-2">
                  <TaskTypeBadge type={t.type} />
                </td>
                <td className="relative px-3 py-2">
                  <button
                    onClick={() => setOpenAssigneeMenu(menuOpen ? null : t.id)}
                    className="flex items-center gap-1.5 rounded-md border border-transparent px-1 py-1 hover:border-slate-200 dark:hover:border-slate-700"
                  >
                    {assignees.length === 0 ? (
                      <span className="text-xs text-slate-400">Non assigné</span>
                    ) : (
                      <div className="flex -space-x-1.5">
                        {assignees.slice(0, 3).map((m) => (
                          <Avatar key={m.id} name={m.name} color={m.color} initials={m.initials} size={20} />
                        ))}
                        {assignees.length > 3 && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[10px] font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                            +{assignees.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                    <span className="text-xs text-slate-400">▾</span>
                  </button>

                  {menuOpen && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setOpenAssigneeMenu(null)} />
                      <div className="absolute left-3 top-full z-20 mt-1 w-56 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                        {members.map((m) => (
                          <label
                            key={m.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <input type="checkbox" checked={t.assigneeIds.includes(m.id)} onChange={() => toggleAssignee(t, m)} />
                            <Avatar name={m.name} color={m.color} initials={m.initials} size={18} />
                            <span className="truncate text-slate-700 dark:text-slate-200">{m.name}</span>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </td>
                <td className="px-3 py-2">
                  <select
                    value={t.priority}
                    onChange={async (e) => {
                      const value = e.target.value as Priority;
                      if (await confirm({ title: 'Confirmer la modification', message: `Changer la priorité de "${t.title}" ?` })) {
                        updateTask(t.id, { priority: value }, auteur);
                      }
                    }}
                    className="rounded-md border border-transparent bg-transparent px-1 py-1 text-xs hover:border-slate-200 dark:hover:border-slate-700"
                  >
                    <option value="basse">Basse</option>
                    <option value="normale">Normale</option>
                    <option value="haute">Haute</option>
                    <option value="critique">Critique</option>
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select
                    value={t.status}
                    onChange={async (e) => {
                      const value = e.target.value as TaskStatus;
                      if (await confirm({ title: 'Confirmer la modification', message: `Changer le statut de "${t.title}" ?` })) {
                        updateTask(t.id, { status: value }, auteur);
                      }
                    }}
                    className="rounded-md border border-transparent bg-transparent px-1 py-1 text-xs hover:border-slate-200 dark:hover:border-slate-700"
                  >
                    <option value="a_faire">À faire</option>
                    <option value="en_cours">En cours</option>
                    <option value="en_attente">En attente</option>
                    <option value="termine">Terminé</option>
                  </select>
                </td>
                <td className={`px-3 py-2 tabular-nums ${over ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  {spent}h / {t.estimatedHours}h
                </td>
                <td className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">{t.dueDate ?? '—'}</td>
                <td className="px-3 py-2">
                  <DerniereActivite a={activite.get(t.id)} />
                </td>
                <td className="px-3 py-2 text-right print:hidden">
                  <button
                    onClick={() => setEditingTask(t)}
                    className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    Modifier
                  </button>
                  <button
                    onClick={async () => {
                      if (await confirm({ title: 'Supprimer la tâche', message: `Supprimer définitivement "${t.title}" ?`, confirmLabel: 'Supprimer', danger: true })) {
                        removeTask(t.id);
                      }
                    }}
                    className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                  >
                    Suppr.
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

/**
 * Âge de la dernière entrée du journal.
 *
 * Une tâche qui avance et une tâche à l'arrêt se ressemblaient exactement dans la liste :
 * même titre, même statut « En cours », même échéance. C'est cette colonne qui les
 * distingue, et le badge signale celles dont plus rien ne bouge — ce n'est pas un
 * reproche, c'est en général le signe qu'elles attendent quelque chose que personne n'a
 * noté.
 */
function DerniereActivite({ a }: { a?: ActiviteTache }) {
  if (!a || a.jours === null) return <span className="text-xs text-slate-300 dark:text-slate-600">—</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className={a.endormie ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}>
        {a.jours === 0 ? "aujourd'hui" : a.jours === 1 ? 'hier' : `il y a ${a.jours} j`}
      </span>
      {a.notes > 0 && (
        <span className="text-slate-400">
          · {a.notes} note{a.notes > 1 ? 's' : ''}
        </span>
      )}
      {a.endormie && (
        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
          sans activité
        </span>
      )}
    </span>
  );
}

/** Vue Kanban : une colonne par statut, glisser-déposer une carte pour changer le statut (confirmation demandée, comme tout changement). */
function TaskKanban({
  tasks,
  members,
  spentByTask,
  activite,
  confirm,
  updateTask,
  setEditingTask,
}: TaskListProps & { confirm: ConfirmFn; updateTask: (id: string, patch: Partial<ProjectTask>, auteur?: string) => void }) {
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);
  const auteur = useAuteur();

  const handleDrop = async (t: ProjectTask, status: TaskStatus) => {
    setDragOverColumn(null);
    if (t.status === status) return;
    if (await confirm({ title: 'Confirmer la modification', message: `Changer le statut de "${t.title}" en "${statusColumnLabels[status]}" ?` })) {
      updateTask(t.id, { status }, auteur);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4 print:gap-2">
      {KANBAN_STATUSES.map((status) => {
        const columnTasks = tasks.filter((t) => t.status === status);
        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverColumn(status);
            }}
            onDragLeave={() => setDragOverColumn((c) => (c === status ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              const taskId = e.dataTransfer.getData('text/task-id');
              const t = tasks.find((x) => x.id === taskId);
              if (t) handleDrop(t, status);
            }}
            className={`flex flex-col gap-2 rounded-xl border p-2.5 transition-colors ${
              dragOverColumn === status
                ? 'border-violet-400 bg-violet-50/60 dark:border-violet-500 dark:bg-violet-500/10'
                : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40'
            }`}
          >
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{statusColumnLabels[status]}</h3>
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {columnTasks.length}
              </span>
            </div>
            <div className="flex min-h-16 flex-col gap-2">
              {columnTasks.map((t) => {
                const assignees = t.assigneeIds.map((id) => members.find((m) => m.id === id)).filter((m): m is TeamMember => Boolean(m));
                const spent = spentByTask[t.id] ?? 0;
                const over = spent > t.estimatedHours;
                return (
                  <div
                    key={t.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                    onClick={() => setEditingTask(t)}
                    className="cursor-grab space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 text-left shadow-sm active:cursor-grabbing dark:border-slate-700 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100">{t.title}</span>
                      <TaskTypeBadge type={t.type} />
                    </div>
                    {t.project && <div className="truncate text-xs text-slate-400">{t.project}</div>}
                    <div className="flex items-center justify-between gap-2">
                      <PriorityBadge priority={t.priority} />
                      {assignees.length > 0 ? (
                        <div className="flex -space-x-1.5">
                          {assignees.slice(0, 3).map((m) => (
                            <Avatar key={m.id} name={m.name} color={m.color} initials={m.initials} size={18} />
                          ))}
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400">Non assigné</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className={over ? 'text-red-600 dark:text-red-400' : ''}>
                        {spent}h / {t.estimatedHours}h
                      </span>
                      {t.dueDate && <span>{t.dueDate}</span>}
                    </div>
                    {activite.get(t.id)?.endormie && (
                      <div className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                        sans activité depuis {activite.get(t.id)?.jours} j
                      </div>
                    )}
                  </div>
                );
              })}
              {columnTasks.length === 0 && <div className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-xs text-slate-300 dark:border-slate-700 dark:text-slate-600">—</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Vue Échéancier : regroupée par proximité d'échéance plutôt que par statut — pour voir d'un coup d'œil ce qui presse. */
function TaskEcheancier({ tasks, members, spentByTask, activite, setEditingTask }: TaskListProps) {
  const groups = useMemo(() => bucketTasksByDueDate(tasks), [tasks]);

  if (groups.length === 0) {
    return <Card className="p-6 text-center text-sm text-slate-400">Aucune tâche ne correspond aux filtres actuels.</Card>;
  }

  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <Card key={g.key} className="p-3">
          <div className="mb-2 flex items-center gap-2">
            <h3 className={`text-xs font-semibold uppercase tracking-wide ${g.key === 'retard' ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`}>
              {g.label}
            </h3>
            <span className="text-xs text-slate-300 dark:text-slate-600">({g.tasks.length})</span>
          </div>
          <div className="divide-y divide-slate-50 dark:divide-slate-800/60">
            {g.tasks.map((t) => {
              const assignees = t.assigneeIds.map((id) => members.find((m) => m.id === id)).filter((m): m is TeamMember => Boolean(m));
              const spent = spentByTask[t.id] ?? 0;
              const over = spent > t.estimatedHours;
              return (
                <button
                  key={t.id}
                  onClick={() => setEditingTask(t)}
                  className="flex w-full flex-wrap items-center gap-2.5 py-2 text-left hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                >
                  <TaskTypeBadge type={t.type} />
                  <span className={`min-w-0 flex-1 truncate text-sm font-medium ${t.status === 'termine' ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-100'}`}>
                    {t.title}
                  </span>
                  {t.project && <span className="text-xs text-slate-400">{t.project}</span>}
                  <StatusBadge status={t.status} />
                  <PriorityBadge priority={t.priority} />
                  {assignees.length > 0 && (
                    <div className="flex -space-x-1.5">
                      {assignees.slice(0, 3).map((m) => (
                        <Avatar key={m.id} name={m.name} color={m.color} initials={m.initials} size={18} />
                      ))}
                    </div>
                  )}
                  <span className={`text-xs tabular-nums ${over ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`}>
                    {spent}h / {t.estimatedHours}h
                  </span>
                  <span className="text-xs text-slate-400">{t.dueDate ?? '—'}</span>
                  <DerniereActivite a={activite.get(t.id)} />
                </button>
              );
            })}
          </div>
        </Card>
      ))}
    </div>
  );
}

const statusLabelMap: Record<string, string> = {
  ouvertes: 'Ouvertes',
  Tous: 'Tous statuts',
  a_faire: 'À faire',
  en_cours: 'En cours',
  en_attente: 'En attente',
  termine: 'Terminé',
};

function Select<T extends string>({ value, onChange, options, labels }: { value: T; onChange: (v: T) => void; options: T[]; labels?: Record<string, string> }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className="rounded-md border border-slate-200 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  );
}

interface TaskFormPayload {
  title: string;
  type: TaskType;
  project?: string;
  assigneeIds: string[];
  status: TaskStatus;
  priority: Priority;
  estimatedHours: number;
  dueDate?: string;
  description?: string;
  demandeur?: string;
  creneaux?: TaskCreneau[];
  avancement?: number;
}

function TaskForm({
  members,
  initial,
  auteur,
  confirm,
  onCancel,
  onCreate,
  onUpdate,
}: {
  members: TeamMember[];
  initial: ProjectTask | null;
  auteur: string;
  confirm: ConfirmFn;
  onCancel: () => void;
  onCreate: (payload: TaskFormPayload) => void;
  onUpdate: (id: string, patch: TaskFormPayload) => void;
}) {
  const dismiss = useModalDismiss(onCancel, initial ? 'cette tâche' : 'cette nouvelle tâche');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [type, setType] = useState<TaskType>(initial?.type ?? 'Incident');
  const [project, setProject] = useState(initial?.project ?? '');
  const [assigneeIds, setAssigneeIds] = useState<string[]>(initial?.assigneeIds ?? []);
  const [status, setStatus] = useState<TaskStatus>(initial?.status ?? 'a_faire');
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'normale');
  const [estimatedHours, setEstimatedHours] = useState(String(initial?.estimatedHours ?? '3.5'));
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [demandeur, setDemandeur] = useState(initial?.demandeur ?? '');
  const [avancement, setAvancement] = useState(initial?.avancement ?? 0);
  const [creneaux, setCreneaux] = useState<TaskCreneau[]>(initial?.creneaux ?? []);
  const [erreurCreneau, setErreurCreneau] = useState<string | null>(null);
  const recurrences = useRecurrences();
  const { tasks: toutesLesTaches, timeEntries } = useStore();

  const toggleAssignee = (id: string) => {
    setAssigneeIds((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));
  };

  const submit = async () => {
    const payload: TaskFormPayload = {
      title: title.trim(),
      type,
      project: type === 'Projet' ? project.trim() || undefined : undefined,
      assigneeIds,
      status,
      priority,
      estimatedHours: parseFloat(estimatedHours) || 0,
      dueDate: dueDate || undefined,
      description: description.trim() || undefined,
      demandeur: type === 'Demande' ? demandeur.trim() || undefined : undefined,
      // Zéro et « pas renseigné » se valent pour le calcul : on n'enregistre donc rien
      // plutôt qu'un 0, ce qui garde les tâches jamais renseignées exactement comme avant.
      avancement: type === 'Projet' && avancement > 0 ? avancement : undefined,
      creneaux: creneaux.length > 0 ? creneaux : undefined,
    };

    // Les conflits sont vérifiés à l'enregistrement et non à la saisie : on laisse poser
    // trois créneaux puis corriger, plutôt que d'interdire la frappe au deuxième champ.
    for (const c of creneaux) {
      const conflit = conflitCreneau({
        creneau: c,
        taskId: initial?.id ?? '',
        tasks: toutesLesTaches,
        recurrences,
        timeEntries,
        nomDe: (id) => members.find((m) => m.id === id)?.name ?? 'Cette personne',
      });
      if (conflit) {
        setErreurCreneau(`${new Date(`${c.date}T00:00:00`).toLocaleDateString('fr-FR')} ${formatPlage(c)} — ${conflit}`);
        return;
      }
    }
    setErreurCreneau(null);
    if (initial) {
      if (await confirm({ title: 'Confirmer la modification', message: `Enregistrer les modifications apportées à "${initial.title}" ?` })) {
        onUpdate(initial.id, payload);
      }
    } else {
      onCreate(payload);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4" {...dismiss.backdrop}>
      {/* Plus large en modification : le fil d'avancement ne se lit pas dans 28 rem, et
          replier le journal derrière un bouton reviendrait à ne jamais l'ouvrir. */}
      <div
        className={`max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white p-4 shadow-xl dark:bg-slate-900 ${
          initial ? 'max-w-2xl' : 'max-w-md'
        }`}
        {...dismiss.content}
      >
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{initial ? 'Modifier la tâche' : 'Nouvelle tâche'}</h3>
          {initial?.updatedBy && initial?.updatedAt && (
            <p className="mt-0.5 text-xs text-slate-400">
              Dernière modification par {initial.updatedBy}, le {new Date(initial.updatedAt).toLocaleString('fr-FR')}
            </p>
          )}
        </div>
        <div className="space-y-2.5">
          <Field label="Titre">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="input" />
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Type">
              <select value={type} onChange={(e) => setType(e.target.value as TaskType)} className="input">
                <option value="MCO">MCO</option>
                <option value="Demande">Demande</option>
                <option value="Incident">Incident</option>
                <option value="Projet">Projet</option>
              </select>
            </Field>
            <Field label="Priorité">
              <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className="input">
                <option value="basse">Basse</option>
                <option value="normale">Normale</option>
                <option value="haute">Haute</option>
                <option value="critique">Critique</option>
              </select>
            </Field>
          </div>
          {type === 'Projet' && (
            <Field label="Projet">
              <input value={project} onChange={(e) => setProject(e.target.value)} className="input" placeholder="Ex : Migration Datacenter Nord" />
            </Field>
          )}
          {type === 'Projet' && status !== 'termine' && (
            <Field label={`Avancement — ${avancement} %`}>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={avancement}
                  onChange={(e) => setAvancement(Number(e.target.value))}
                  className="h-1.5 flex-1 accent-violet-600"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={avancement}
                  onChange={(e) => setAvancement(Math.min(100, Math.max(0, Number(e.target.value))))}
                  className="input w-20 text-sm"
                />
              </div>
              <span className="mt-1 block text-[11px] text-slate-400">
                Votre appréciation, pas un calcul. L'avancement du projet est la moyenne de celles de ses tâches,
                pondérée par les heures estimées. Une tâche passée en « Terminé » vaut 100 % quoi qu'il en soit.
              </span>
            </Field>
          )}
          {type === 'Demande' && (
            <Field label="Demandé par">
              <input
                value={demandeur}
                onChange={(e) => setDemandeur(e.target.value)}
                className="input"
                placeholder="Ex : Service RH, Dr Martin, le standard"
              />
            </Field>
          )}
          {initial && (
            <Field label="Statut">
              <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)} className="input">
                <option value="a_faire">À faire</option>
                <option value="en_cours">En cours</option>
                <option value="en_attente">En attente</option>
                <option value="termine">Terminé</option>
              </select>
            </Field>
          )}
          <Field label="Assigné(s) à">
            <div className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-md border border-slate-200 p-2 dark:border-slate-700">
              {members.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input type="checkbox" checked={assigneeIds.includes(m.id)} onChange={() => toggleAssignee(m.id)} />
                  <Avatar name={m.name} color={m.color} initials={m.initials} size={18} />
                  <span className="truncate text-slate-700 dark:text-slate-200">{m.name}</span>
                </label>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Charge estimée (h)">
              <input type="number" step="0.5" value={estimatedHours} onChange={(e) => setEstimatedHours(e.target.value)} className="input" />
            </Field>
            <Field label="Échéance">
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="input" />
            </Field>
          </div>
          <CreneauxEditor
            creneaux={creneaux}
            setCreneaux={setCreneaux}
            members={members}
            assigneeIds={assigneeIds}
            erreur={erreurCreneau}
          />
          <Field label="Description (optionnel)">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="input" />
          </Field>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-md px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800">
            Annuler
          </button>
          <button
            disabled={!title.trim()}
            onClick={submit}
            className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
          >
            {initial ? 'Enregistrer' : 'Créer'}
          </button>
        </div>

        {/* Le journal vit en dehors du formulaire : une note part tout de suite, elle n'a
            pas à attendre « Enregistrer » ni à être perdue si on annule la modification. */}
        {initial && (
          <div className="mt-4">
            <TaskJournal taskId={initial.id} auteur={auteur} />
          </div>
        )}
      </div>
    </div>
  );
}



/** Une entrée du menu d'un projet : ce qu'elle fait, et ce qu'elle laisse derrière. Le
 *  détail n'est pas décoratif — « supprimer » et « détacher » se ressemblent dans un menu
 *  et ne se rattrapent pas de la même façon. */
function ActionProjet({
  titre,
  detail,
  danger = false,
  onClick,
}: {
  titre: string;
  detail: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`block w-full rounded-md px-2 py-1.5 text-left ${
        danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
      }`}
    >
      <span className={`block font-medium ${danger ? '' : 'text-slate-700 dark:text-slate-200'}`}>{titre}</span>
      <span className="block text-[11px] leading-snug text-slate-400">{detail}</span>
    </button>
  );
}

/**
 * Renommer un projet, c'est réécrire le même nom sur toutes ses tâches.
 *
 * D'où l'avertissement quand le nom saisi est celui d'un projet existant : l'application
 * ne peut pas l'empêcher — deux projets du même nom n'en font qu'un, par construction —
 * mais elle doit le dire avant, pas le laisser découvrir après coup.
 */
function RenameProjectModal({
  ancien,
  projets,
  nbTaches,
  onCancel,
  onValider,
}: {
  ancien: string;
  projets: string[];
  nbTaches: number;
  onCancel: () => void;
  onValider: (nouveau: string) => void;
}) {
  const dismiss = useModalDismiss(onCancel, 'ce renommage');
  const [nom, setNom] = useState(ancien);
  const propre = nom.trim();
  const fusion = propre !== ancien && projets.some((p) => p !== ancien && p.localeCompare(propre, 'fr', { sensitivity: 'base' }) === 0);

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4" {...dismiss.backdrop}>
      <div className="w-full max-w-md rounded-xl bg-white p-4 shadow-xl dark:bg-slate-900" {...dismiss.content}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Renommer « {ancien} »</h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Le nom sera réécrit sur {nbTaches} tâche{nbTaches > 1 ? 's' : ''}. Rien d'autre ne change : heures, journaux et créneaux suivent.
        </p>
        <input
          autoFocus
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && propre && propre !== ancien) onValider(propre);
          }}
          className="input mt-3 w-full text-sm"
        />
        {fusion && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            Un projet porte déjà ce nom : les deux n'en feront plus qu'un, et c'est sans retour automatique.
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-md px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800">
            Annuler
          </button>
          <button
            disabled={!propre || propre === ancien}
            onClick={() => onValider(propre)}
            className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
          >
            Renommer
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Les créneaux horaires posés sur la tâche.
 *
 * Volontairement sobre : une date, une heure, une durée, une personne. Ce n'est pas un
 * agenda — l'application n'en est pas un et ne cherche pas à le devenir ; c'est le moyen
 * de dire « cette demande, c'est mardi de 9 h à 11 h, par untel », pour que l'activité du
 * jour le sache sans qu'on le ressaisisse.
 */
function CreneauxEditor({
  creneaux,
  setCreneaux,
  members,
  assigneeIds,
  erreur,
}: {
  creneaux: TaskCreneau[];
  setCreneaux: (c: TaskCreneau[]) => void;
  members: TeamMember[];
  assigneeIds: string[];
  erreur: string | null;
}) {
  const modifier = (id: string, patch: Partial<TaskCreneau>) =>
    setCreneaux(creneaux.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const ajouter = () =>
    setCreneaux([
      ...creneaux,
      {
        id: makeId('crn'),
        // L'intervenant par défaut est le premier assigné : dans la très grande majorité
        // des cas, c'est lui qui fera le travail, et le choix reste modifiable.
        memberId: assigneeIds[0] ?? members[0]?.id ?? '',
        date: new Date().toISOString().slice(0, 10),
        debut: 9,
        duree: 1,
      },
    ]);

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-xs text-slate-500 dark:text-slate-400">Créneaux horaires (optionnel)</span>
        <button onClick={ajouter} className="text-xs text-violet-600 hover:underline dark:text-violet-400">
          + Ajouter
        </button>
      </div>
      {creneaux.length === 0 ? (
        <p className="text-[11px] text-slate-400">
          Un créneau fait apparaître la tâche dans Activité du jour à la date et à l'heure dites, prête à valider d'un clic.
        </p>
      ) : (
        <div className="space-y-1.5">
          {creneaux.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-200 p-1.5 dark:border-slate-700">
              <input
                type="date"
                value={c.date}
                onChange={(e) => modifier(c.id, { date: e.target.value })}
                className="input w-[8.5rem] text-xs"
              />
              <select value={formatHeure(c.debut)} onChange={(e) => modifier(c.id, { debut: enHeures(e.target.value) })} className="input w-20 text-xs">
                {DEBUTS.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
              <select
                value={c.duree}
                onChange={(e) => modifier(c.id, { duree: Number(e.target.value) })}
                className="input w-24 text-xs"
              >
                {DUREES.map((d) => (
                  <option key={d} value={d}>
                    {formatDuree(d)}
                  </option>
                ))}
              </select>
              <select value={c.memberId} onChange={(e) => modifier(c.id, { memberId: e.target.value })} className="input min-w-[7rem] flex-1 text-xs">
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <span className="text-[11px] tabular-nums text-slate-400">{formatPlage(c)}</span>
              <button
                onClick={() => setCreneaux(creneaux.filter((x) => x.id !== c.id))}
                className="rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                title="Retirer ce créneau"
              >
                ✕
              </button>
            </div>
          ))}
          <p className="text-[11px] text-slate-400">
            Le créneau réserve la demi-journée dans le planning si elle est libre. Il reste prévisionnel : il ne compte comme
            temps passé qu'une fois validé dans Activité du jour.
          </p>
        </div>
      )}
      {erreur && (
        <p className="mt-1.5 rounded-md bg-red-50 px-2 py-1.5 text-[11px] text-red-700 dark:bg-red-500/10 dark:text-red-300">{erreur}</p>
      )}
    </div>
  );
}

/** Débuts proposés : tous les quarts d'heure des deux demi-journées ouvrées. */
const DEBUTS = [
  ...Array.from({ length: 16 }, (_, i) => formatHeure(8 + i / 4)),
  ...Array.from({ length: 16 }, (_, i) => formatHeure(14 + i / 4)),
];
const DUREES = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4];

function enHeures(valeur: string): number {
  const [h, m] = valeur.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h + m / 60 : 9;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-slate-500 dark:text-slate-400">{label}</span>
      {children}
    </label>
  );
}
