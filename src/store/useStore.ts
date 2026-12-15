import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Absence, ApiConnection, ApiRequestLog, AuthSettings, Copil, GroupeTeams, Indicateur, JournalEntry, MembreExclu, MoisArchive, ObjectifAnnuel, PerspectivePeriode, PlanAnnuel, PlanningSlot, PointManuel, ProjectTask, ReferentJour, RoadmapItem, TeamMember, TimeEntry } from '../types';
import {
  absences as seedAbsences,
  apiConnections as seedApiConnections,
  copils as seedCopils,
  journalEntries as seedJournalEntries,
  members as seedMembers,
  planningSlots as seedPlanningSlots,
  roadmapItems as seedRoadmapItems,
  tasks as seedTasks,
  timeEntries as seedTimeEntries,
} from '../data/seed';
import { addDays, isWeekend, toISODate } from '../lib/date';
import { makeId } from '../lib/ids';
import { archiveLocalCollections, archivePersistedCollections } from '../lib/localArchive';
import { repairDuplicateIds } from '../lib/repairIds';
import { entreeCreation, entreeNote, entreesDeChangement, LONGUEUR_NOTE_MAX } from '../lib/journal';
import { fusionner, relevesAAjouter } from '../lib/chargeArchive';
import { cutoffDate, findExpired } from '../lib/retention';
import { isServerMode, onModeChange } from '../lib/serverMode';
import { isSyncActive, reportSyncError, requestResync } from '../lib/syncState';
import {
  SyncError,
  syncAddAbsence,
  syncAddAbsencesBulk,
  syncAddCopil,
  syncAddJournalEntries,
  syncAddMember,
  syncAddRoadmapItem,
  syncAddTask,
  syncAddTimeEntry,
  syncAddPointReunion,
  syncClearReferent,
  syncRemoveAbsence,
  syncAddMembreExclu,
  syncRemoveMembreExclu,
  syncSetGroupeTeams,
  syncRemoveGroupeTeams,
  syncRemovePerspective,
  syncSetPerspective,
  syncSetPlanAnnuel,
  syncRemovePointReunion,
  syncRemoveCopil,
  syncRemoveJournalEntry,
  syncRemoveMember,
  syncRemoveRoadmapItem,
  syncRemoveTask,
  syncRemoveTimeEntry,
  syncSetPlanningSlot,
  syncSetReferent,
  syncUpdatePointReunion,
  syncUpdateCopil,
  syncUpdateJournalNote,
  syncUpdateMember,
  syncUpdateRoadmapItem,
  syncUpdateTask,
} from '../lib/serverSync';

const MAX_REQUEST_HISTORY = 30;

const defaultAuthSettings: AuthSettings = {
  enabled: false,
  requireLogin: false,
  tenantId: '',
  clientId: '',
  redirectUri: typeof window !== 'undefined' ? window.location.origin : '',
};

// Type des 8 collections partagées en mode client/serveur (voir src/lib/serverSync.ts et
// server/src/businessData.js) — tout le reste (connexions API, historique de requêtes,
// paramètres de connexion) reste volontairement local à chaque navigateur.
export interface SharedSnapshot {
  members: TeamMember[];
  tasks: ProjectTask[];
  planningSlots: PlanningSlot[];
  timeEntries: TimeEntry[];
  absences: Absence[];
  roadmapItems: RoadmapItem[];
  copils: Copil[];
  journalEntries: JournalEntry[];
  referents: ReferentJour[];
  /** Points d'ordre du jour écrits à la main, par semaine de réunion. */
  pointsReunion: PointManuel[];
  /** Le groupe Teams de l'équipe — au plus un enregistrement. */
  groupeTeams: GroupeTeams[];
  /** Les personnes du groupe que l'équipe a écartées, pour qu'une lecture du groupe ne les
   *  repropose pas indéfiniment. */
  membresExclus: MembreExclu[];
  /** Perspectives écrites à la clôture de chaque période — une par période. */
  perspectives: PerspectivePeriode[];
  /** Plan de développement annuel — un par année. */
  plansAnnuels: PlanAnnuel[];
  /** Relevé mensuel de la charge, produit par le serveur. En lecture seule ici : aucune
   *  action du navigateur ne l'écrit, il arrive avec l'instantané. */
  chargeArchive: MoisArchive[];
}

export interface StoreState extends SharedSnapshot {
  apiConnections: ApiConnection[];
  requestHistory: ApiRequestLog[];
  authSettings: AuthSettings;

  addMember: (member: Omit<TeamMember, 'id'>) => void;
  updateMember: (id: string, patch: Partial<TeamMember>) => void;
  /** `auteur` signe le retrait dans la liste des personnes écartées (voir MembreExclu). */
  removeMember: (id: string, auteur?: string) => void;

  addTask: (task: Omit<ProjectTask, 'id' | 'createdAt'>, auteur?: string) => string;
  /** `auteur` sert à signer les entrées de journal écrites automatiquement (statut,
   *  priorité, échéance, assignation). Vide = aucune entrée n'est écrite : mieux vaut pas
   *  d'historique qu'un historique signé « — ». */
  updateTask: (id: string, patch: Partial<ProjectTask>, auteur?: string) => void;
  removeTask: (id: string) => void;

  /** Usage interne : applique un lot d'entrées localement et les envoie au serveur. */
  journaliser: (entrees: JournalEntry[]) => void;
  /** Note libre dans le fil d'une tâche. */
  addJournalNote: (taskId: string, texte: string, auteur: string) => void;
  /** Retouche d'une note. Les entrées automatiques ne sont jamais modifiables : ce sont
   *  des faits, pas des avis. */
  updateJournalNote: (id: string, texte: string) => void;
  removeJournalEntry: (id: string) => void;

  setPlanningSlot: (memberId: string, date: string, period: 'matin' | 'apres_midi', taskId: string | null) => void;

  addTimeEntry: (entry: Omit<TimeEntry, 'id'>) => void;
  removeTimeEntry: (id: string) => void;

  addAbsence: (absence: Omit<Absence, 'id'>) => void;
  /** `inclureWeekend` : les samedis et dimanches de la plage sont créés comme les autres
   *  jours. Faux par défaut — voir l'implémentation. */
  addAbsenceRange: (
    absence: Omit<Absence, 'id' | 'date'> & { startDate: string; endDate: string; inclureWeekend?: boolean }
  ) => void;
  removeAbsence: (id: string) => void;

  /** Désigne le référent d'une journée, ou le retire avec `null`. Un seul par jour :
   *  désigner remplace. */
  setReferentJour: (date: string, memberId: string | null) => void;

  /** Inscrit un point à l'ordre du jour d'une semaine. */
  addPointReunion: (semaine: string, texte: string, auteur: string, reporteDe?: string) => void;
  updatePointReunion: (id: string, texte: string) => void;
  removePointReunion: (id: string) => void;

  /** Rattache l'équipe à un groupe Teams, ou remplace le rattachement existant. */
  setGroupeTeams: (groupe: Omit<GroupeTeams, 'id'>) => void;
  detacherGroupeTeams: () => void;
  /** Réintègre une personne écartée : elle sera de nouveau proposée à l'import. */
  reintegrerMembre: (exclusionId: string) => void;

  /** Écrit (ou réécrit) les perspectives d'une période. */
  setPerspective: (periodeId: string, patch: Partial<Omit<PerspectivePeriode, 'id' | 'periodeId'>>, auteur?: string) => void;
  removePerspective: (periodeId: string) => void;

  /** Crée le plan de l'année s'il n'existe pas, puis applique la modification. */
  majPlanAnnuel: (annee: number, patch: Partial<Pick<PlanAnnuel, 'vision'>>, auteur?: string) => void;
  addObjectifAnnuel: (annee: number, objectif: Omit<ObjectifAnnuel, 'id'>, auteur?: string) => void;
  updateObjectifAnnuel: (annee: number, id: string, patch: Partial<ObjectifAnnuel>, auteur?: string) => void;
  removeObjectifAnnuel: (annee: number, id: string, auteur?: string) => void;
  addIndicateur: (annee: number, indicateur: Omit<Indicateur, 'id'>, auteur?: string) => void;
  updateIndicateur: (annee: number, id: string, patch: Partial<Indicateur>, auteur?: string) => void;
  removeIndicateur: (annee: number, id: string, auteur?: string) => void;

  addApiConnection: (connection: Omit<ApiConnection, 'id'>) => void;
  updateApiConnection: (id: string, patch: Partial<ApiConnection>) => void;
  removeApiConnection: (id: string) => void;

  addRequestLog: (log: Omit<ApiRequestLog, 'id'>) => void;
  clearRequestHistory: () => void;

  updateAuthSettings: (patch: Partial<AuthSettings>) => void;

  addRoadmapItem: (item: Omit<RoadmapItem, 'id' | 'createdAt' | 'updatedAt'>) => string;
  updateRoadmapItem: (id: string, patch: Partial<RoadmapItem>) => void;
  removeRoadmapItem: (id: string) => void;

  addCopil: (copil: Omit<Copil, 'id' | 'createdAt' | 'updatedAt'>) => string;
  updateCopil: (id: string, patch: Partial<Copil>) => void;
  removeCopil: (id: string) => void;

  /** Remplace les 7 collections partagées par ce que renvoie le serveur — ne déclenche
   *  jamais de synchronisation en retour (voir le hook de sondage périodique dans App.tsx). */
  applyServerSnapshot: (snapshot: SharedSnapshot) => void;

  /** Purge locale des tâches terminées et des absences passées, chacune selon sa durée
   *  (voir src/lib/retention.ts). N'a d'effet qu'en mode AUTONOME : en client/serveur c'est
   *  le serveur qui purge, et ce navigateur reçoit le résultat au sondage suivant. */
  purgeExpiredRecords: (now?: Date) => { tasks: number; absences: number; timeEntries: number };

  resetToSeed: () => void;
}

// Voir src/lib/ids.ts : un compteur en mémoire produisait des identifiants en double
// d'une session à l'autre (et d'un navigateur à l'autre en mode client/serveur).
const nextId = (prefix: string) => makeId(prefix);

/** Les collections partagées, dans l'ordre de SharedSnapshot — utilisé par la persistance. */
const SHARED_KEYS = ['members', 'tasks', 'planningSlots', 'timeEntries', 'absences', 'roadmapItems', 'copils', 'journalEntries', 'referents', 'pointsReunion', 'chargeArchive'] as const;

const emptyCollections = (): SharedSnapshot => ({
  members: [],
  tasks: [],
  planningSlots: [],
  timeEntries: [],
  absences: [],
  roadmapItems: [],
  copils: [],
  journalEntries: [],
  referents: [],
  pointsReunion: [],
  groupeTeams: [],
  membresExclus: [],
  perspectives: [],
  plansAnnuels: [],
  chargeArchive: [],
});

const seedCollections = (): SharedSnapshot => ({
  members: seedMembers,
  tasks: seedTasks,
  planningSlots: seedPlanningSlots,
  timeEntries: seedTimeEntries,
  absences: seedAbsences,
  roadmapItems: seedRoadmapItems,
  copils: seedCopils,
  journalEntries: seedJournalEntries,
  // Aucun référent de départ : c'est un tour de garde que l'équipe se donne, pas une
  // donnée d'exemple. Une semaine pré-remplie donnerait l'illusion d'une organisation
  // décidée par l'application.
  referents: [],
  pointsReunion: [],
  // Aucun groupe Teams d'exemple : un identifiant de groupe inventé enverrait la première
  // vérification contre un 404 que personne ne saurait interpréter.
  groupeTeams: [],
  membresExclus: [],
  // Ni perspectives ni plan d'exemple : ce sont les deux seules choses de l'application que
  // personne ne peut écrire à la place de l'équipe. Un texte d'exemple y serait pris pour
  // le sien, et se retrouverait un jour projeté en réunion.
  perspectives: [],
  plansAnnuels: [],
  // Le relevé mensuel n'existe qu'en mode client/serveur : c'est le serveur qui arrête
  // les mois, et lui seul tourne quand personne n'a l'application ouverte.
  chargeArchive: [],
});

/**
 * État de départ des collections partagées.
 *
 * En mode client/serveur, elles démarrent VIDES : les données appartiennent au serveur, et
 * afficher un jeu d'exemple en attendant sa réponse ferait croire à une équipe qui n'existe
 * pas. L'interface n'affiche d'ailleurs rien tant que la première réponse n'est pas arrivée
 * (voir l'écran de démarrage dans src/App.tsx).
 *
 * En mode autonome, elles démarrent sur le jeu d'exemple, comme avant : c'est la seule
 * source de données disponible, et une application vide au premier lancement serait
 * inutilisable pour découvrir l'outil.
 */
const initialCollections = (): SharedSnapshot => (isServerMode() ? emptyCollections() : seedCollections());

/**
 * Les collections enregistrées dans le navigateur en mode autonome.
 *
 * `chargeArchive` en fait partie depuis que le mode autonome arrête lui aussi ses mois
 * (voir purgeExpiredRecords) : ne pas l'enregistrer reviendrait à refabriquer le relevé à
 * chaque ouverture, donc à le refabriquer APRÈS la purge — c'est-à-dire à archiver ce
 * qu'il reste au lieu de ce qu'il y avait.
 */
const CLES_A_ENREGISTRER = Object.keys(emptyCollections()) as (keyof SharedSnapshot)[];

/**
 * Écriture en mode client/serveur.
 *
 * Le serveur n'est pas un miroir : il EST l'enregistrement. La modification est appliquée
 * localement d'abord (pour que l'interface réponde immédiatement), mais si le serveur la
 * refuse, elle n'a pas eu lieu — on redemande donc l'état réel du serveur et on le dit
 * franchement à l'utilisateur.
 *
 * C'est le point qui a changé par rapport à la première version, qui affichait « la
 * modification reste enregistrée dans ce navigateur » : c'était faux, puisque le sondage
 * suivant (8 secondes plus tard) réécrasait l'affichage avec l'état du serveur. La personne
 * croyait son travail sauvé et le voyait disparaître sans explication.
 */
function syncWrite(action: string, promise: Promise<unknown>) {
  if (!isSyncActive()) return;
  promise.catch((err) => {
    const conflict = err instanceof SyncError && err.conflict;
    reportSyncError(
      conflict
        ? `${err.message} Rouvrez l'élément : il affiche maintenant la version du serveur.`
        : `${action} : la modification n'a PAS été enregistrée sur le serveur (${err instanceof Error ? err.message : String(err)}). L'affichage vient d'être resynchronisé.`
    );
    requestResync();
  });
}

/**
 * Comme `syncWrite`, mais réapplique l'enregistrement renvoyé par le serveur en cas de
 * succès. Les horodatages (`updatedAt`) et l'auteur (`updatedBy`) sont décidés côté serveur :
 * les reprendre tout de suite évite que l'affichage porte une valeur inventée localement —
 * et surtout que la modification suivante s'appuie sur cet horodatage inventé, ce que le
 * serveur prendrait à tort pour un conflit.
 */
function syncWriteRecord<K extends 'tasks' | 'roadmapItems' | 'copils'>(
  action: string,
  key: K,
  promise: Promise<StoreState[K][number]>,
  set: (fn: (s: StoreState) => Partial<StoreState>) => void
) {
  if (!isSyncActive()) return;
  promise.then(
    (item) => {
      set((s) => ({ [key]: s[key].map((x) => (x.id === item.id ? item : x)) }) as Partial<StoreState>);
    },
    (err) => {
      const conflict = err instanceof SyncError && err.conflict;
      reportSyncError(
        conflict
          ? `${err.message} Rouvrez l'élément : il affiche maintenant la version du serveur.`
          : `${action} : la modification n'a PAS été enregistrée sur le serveur (${err instanceof Error ? err.message : String(err)}). L'affichage vient d'être resynchronisé.`
      );
      requestResync();
    }
  );
}

/**
 * Applique une modification au plan de l'année, en le CRÉANT s'il n'existe pas.
 *
 * Un plan annuel n'a pas d'écran de création : on ouvre l'année et on écrit. Exiger un
 * « créer le plan 2027 » préalable n'ajouterait qu'un clic et un état vide de plus.
 */
function appliquerAuPlan(
  plans: PlanAnnuel[],
  annee: number,
  modifier: (plan: PlanAnnuel) => PlanAnnuel,
  auteur?: string
): PlanAnnuel[] {
  const base: PlanAnnuel = plans.find((p) => p.annee === annee) ?? {
    id: `plan-${annee}`,
    annee,
    vision: '',
    objectifs: [],
    indicateurs: [],
    modifieLe: new Date().toISOString(),
  };
  const maj: PlanAnnuel = { ...modifier(base), modifieLe: new Date().toISOString(), ...(auteur ? { modifiePar: auteur } : {}) };
  return plans.some((p) => p.annee === annee) ? plans.map((p) => (p.annee === annee ? maj : p)) : [...plans, maj];
}

function planDeLAnnee(plans: PlanAnnuel[], annee: number): PlanAnnuel {
  const plan = plans.find((p) => p.annee === annee);
  if (!plan) throw new Error(`Plan ${annee} introuvable juste après sa modification.`);
  return plan;
}

function sanitizeConnection<T extends Partial<ApiConnection>>(connection: T): T {
  if (connection.rememberSecret) return connection;
  return { ...connection, secret: undefined };
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      ...initialCollections(),
      apiConnections: seedApiConnections,
      requestHistory: [],
      authSettings: defaultAuthSettings,

      addMember: (member) => {
        const item: TeamMember = { ...member, id: nextId('m') };
        set((s) => ({ members: [...s.members, item] }));
        syncWrite('ajout membre', syncAddMember(item));
      },
      updateMember: (id, patch) => {
        set((s) => ({ members: s.members.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
        syncWrite('modification membre', syncUpdateMember(id, patch));
      },
      removeMember: (id, auteur) => {
        // Une personne reprise du groupe Teams est ÉCARTÉE, pas seulement supprimée : sans
        // cette trace, la lecture suivante du groupe la reproposerait, et il faudrait la
        // retirer à chaque fois. L'application n'écrit rien dans l'annuaire pour autant —
        // la personne reste membre du groupe, c'est l'équipe de l'application qu'elle quitte.
        const partant = get().members.find((m) => m.id === id);
        const rattache = get().groupeTeams.length > 0;
        const deja = get().membresExclus.some(
          (e) => (partant?.entraId && e.entraId === partant.entraId) || (partant?.email && e.email === partant.email)
        );
        if (partant && rattache && !deja && (partant.entraId || partant.email)) {
          const exclu: MembreExclu = {
            id: nextId('mx'),
            entraId: partant.entraId,
            email: partant.email,
            nom: partant.name,
            retireLe: new Date().toISOString(),
            ...(auteur ? { retirePar: auteur } : {}),
          };
          set((s) => ({ membresExclus: [...s.membresExclus, exclu] }));
          syncWrite('personne écartée du groupe', syncAddMembreExclu(exclu));
        }
        set((s) => ({
          members: s.members.filter((m) => m.id !== id),
          tasks: s.tasks.map((t) => (t.assigneeIds.includes(id) ? { ...t, assigneeIds: t.assigneeIds.filter((a) => a !== id) } : t)),
          planningSlots: s.planningSlots.filter((p) => p.memberId !== id),
          roadmapItems: s.roadmapItems.map((r) => (r.ownerIds.includes(id) ? { ...r, ownerIds: r.ownerIds.filter((o) => o !== id) } : r)),
          // Une personne supprimée disparaît aussi des séances de COPIL : participants,
          // porteurs d'actions et présentateurs de points d'ordre du jour.
          copils: s.copils.map((c) => ({
            ...c,
            participantIds: c.participantIds.filter((p) => p !== id),
            actions: c.actions.map((a) => ({ ...a, ownerIds: a.ownerIds.filter((o) => o !== id) })),
            agenda: c.agenda.map((point) => (point.presenterId === id ? { ...point, presenterId: undefined } : point)),
          })),
        }));
        syncWrite('suppression membre', syncRemoveMember(id));
      },

      addTask: (task, auteur = '') => {
        const id = nextId('t');
        const item: ProjectTask = { ...task, id, createdAt: new Date().toISOString() };
        set((s) => ({ tasks: [...s.tasks, item] }));
        syncWrite('ajout tâche', syncAddTask(item));
        if (auteur) get().journaliser([entreeCreation(id, auteur)]);
        return id;
      },
      updateTask: (id, patch, auteur = '') => {
        // Les entrées de journal se déduisent de l'ÉTAT D'AVANT : une fois la modification
        // appliquée, la valeur précédente n'existe plus nulle part.
        const avant = get().tasks.find((t) => t.id === id);
        const entrees = avant && auteur ? entreesDeChangement(avant, patch, auteur, get().members) : [];
        // Relevé AVANT la modification locale : c'est la version sur laquelle l'utilisateur
        // s'est basé, celle que le serveur compare pour détecter qu'un collègue est passé
        // entre-temps (voir `conflicts()` dans server/src/businessData.js).
        const base = get().tasks.find((t) => t.id === id)?.updatedAt;
        set((s) => ({
          tasks: s.tasks.map((t) => {
            if (t.id !== id) return t;
            const next = { ...t, ...patch };
            // Horodate automatiquement le passage à "Terminé" (et l'efface si la tâche est
            // rouverte) — c'est ce qui permet au rapport hebdomadaire de savoir ce qui a été
            // terminé pendant la semaine, sans champ à remplir à la main. Le serveur applique
            // exactement la même règle de son côté (voir server/src/businessData.js) à partir
            // du même `patch`, plutôt que de recevoir cette valeur déjà calculée.
            if (patch.status === 'termine' && t.status !== 'termine') next.completedAt = new Date().toISOString();
            else if (patch.status && patch.status !== 'termine') next.completedAt = undefined;
            return next;
          }),
        }));
        syncWriteRecord('modification tâche', 'tasks', syncUpdateTask(id, patch, base), set);
        if (entrees.length > 0) get().journaliser(entrees);
      },
      removeTask: (id) => {
        set((s) => ({
          tasks: s.tasks.filter((t) => t.id !== id),
          // Le fil part avec sa tâche : des commentaires orphelins ne se rattachent plus à
          // rien et ne seraient plus jamais lus. Le serveur fait de même de son côté.
          journalEntries: s.journalEntries.filter((e) => e.taskId !== id),
          planningSlots: s.planningSlots.map((p) => (p.taskId === id ? { ...p, taskId: null } : p)),
          roadmapItems: s.roadmapItems.map((r) =>
            r.linkedTaskIds.includes(id) ? { ...r, linkedTaskIds: r.linkedTaskIds.filter((t) => t !== id) } : r
          ),
        }));
        syncWrite('suppression tâche', syncRemoveTask(id));
      },

      /**
       * Enregistre des entrées de journal. Appliquées localement d'abord pour que le fil
       * réponde tout de suite ; en cas de refus du serveur, `syncWrite` redemande l'état
       * réel et les entrées fantômes disparaissent d'elles-mêmes.
       */
      journaliser: (entrees) => {
        if (entrees.length === 0) return;
        set((s) => ({ journalEntries: [...s.journalEntries, ...entrees] }));
        syncWrite('journal', syncAddJournalEntries(entrees));
      },

      addJournalNote: (taskId, texte, auteur) => {
        const propre = texte.trim();
        if (!propre) return;
        get().journaliser([entreeNote(taskId, propre, auteur)]);
      },

      updateJournalNote: (id, texte) => {
        const propre = texte.trim().slice(0, LONGUEUR_NOTE_MAX);
        if (!propre) return;
        const editedAt = new Date().toISOString();
        set((s) => ({
          journalEntries: s.journalEntries.map((e) =>
            e.id === id && e.nature === 'note' ? { ...e, texte: propre, editedAt } : e
          ),
        }));
        syncWrite('modification de note', syncUpdateJournalNote(id, propre));
      },

      removeJournalEntry: (id) => {
        set((s) => ({ journalEntries: s.journalEntries.filter((e) => e.id !== id) }));
        syncWrite('suppression de note', syncRemoveJournalEntry(id));
      },

      setPlanningSlot: (memberId, date, period, taskId) => {
        set((s) => {
          const existing = s.planningSlots.find(
            (p) => p.memberId === memberId && p.date === date && p.period === period
          );
          if (existing) {
            return {
              planningSlots: s.planningSlots.map((p) => (p.id === existing.id ? { ...p, taskId } : p)),
            };
          }
          return {
            planningSlots: [...s.planningSlots, { id: nextId('s'), memberId, date, period, taskId }],
          };
        });
        syncWrite('planning', syncSetPlanningSlot(memberId, date, period, taskId));
      },

      addTimeEntry: (entry) => {
        const item: TimeEntry = { ...entry, id: nextId('te') };
        set((s) => ({ timeEntries: [...s.timeEntries, item] }));
        syncWrite('ajout temps', syncAddTimeEntry(item));
      },
      removeTimeEntry: (id) => {
        set((s) => ({ timeEntries: s.timeEntries.filter((e) => e.id !== id) }));
        syncWrite('suppression temps', syncRemoveTimeEntry(id));
      },

      addAbsence: (absence) => {
        const item: Absence = { ...absence, id: nextId('a') };
        set((s) => ({ absences: [...s.absences, item] }));
        syncWrite('ajout absence', syncAddAbsence(item));
      },
      addAbsenceRange: ({ startDate, endDate, inclureWeekend = false, ...rest }) => {
        const start = new Date(startDate);
        const end = new Date(endDate);
        const created: Absence[] = [];
        /**
         * Les samedis et dimanches sont EXCLUS par défaut.
         *
         * Une semaine de congés posée du lundi au dimanche créait deux jours d'absence que
         * personne n'aurait travaillés de toute façon. Ils ne coûtaient rien en capacité —
         * elle est déjà tombée à zéro — mais ils remplissaient la grille de planning de
         * pastilles « congés » le week-end et gonflaient le décompte d'absences du rapport,
         * qui annonçait 14 demi-journées là où la personne en avait posé 10.
         *
         * La case reste ouverte parce que l'équipe travaille aussi le week-end : une
         * astreinte ou un télétravail du samedi sont de vraies occupations, et les refuser
         * d'office serait un autre mensonge.
         */
        for (let d = start; d <= end; d = addDays(d, 1)) {
          if (!inclureWeekend && isWeekend(d)) continue;
          created.push({ ...rest, date: toISODate(d), id: nextId('a') });
        }
        if (created.length === 0) return;
        set((s) => ({ absences: [...s.absences, ...created] }));
        syncWrite('ajout absences', syncAddAbsencesBulk(created));
      },
      removeAbsence: (id) => {
        set((s) => ({ absences: s.absences.filter((a) => a.id !== id) }));
        syncWrite('suppression absence', syncRemoveAbsence(id));
      },

      addPointReunion: (semaine, texte, auteur, reporteDe) => {
        const item: PointManuel = {
          id: nextId('pr'),
          semaine,
          texte: texte.trim(),
          auteur,
          creeLe: new Date().toISOString(),
          ...(reporteDe ? { reporteDe } : {}),
        };
        if (!item.texte) return;
        set((s) => ({ pointsReunion: [...s.pointsReunion, item] }));
        syncWrite("point d'ordre du jour", syncAddPointReunion(item));
      },
      setGroupeTeams: (groupe) => {
        // Un seul rattachement par équipe : le nouveau remplace l'ancien plutôt que de
        // s'ajouter à côté, sinon « le » groupe de l'équipe deviendrait une question.
        const item: GroupeTeams = { ...groupe, id: 'groupe-teams' };
        set(() => ({ groupeTeams: [item] }));
        syncWrite('groupe Teams', syncSetGroupeTeams(item));
      },
      detacherGroupeTeams: () => {
        // Les personnes écartées restent écartées : détacher le groupe ne veut pas dire
        // qu'on souhaite revoir arriver des gens qu'on a retirés.
        set(() => ({ groupeTeams: [] }));
        syncWrite('groupe Teams', syncRemoveGroupeTeams());
      },
      reintegrerMembre: (exclusionId) => {
        set((s) => ({ membresExclus: s.membresExclus.filter((e) => e.id !== exclusionId) }));
        syncWrite('réintégration', syncRemoveMembreExclu(exclusionId));
      },

      setPerspective: (periodeId, patch, auteur) => {
        const existant = get().perspectives.find((p) => p.periodeId === periodeId);
        const item: PerspectivePeriode = {
          id: existant?.id ?? `pp-${periodeId}`,
          periodeId,
          perspectives: existant?.perspectives ?? '',
          etat: existant?.etat ?? 'brouillon',
          ...existant,
          ...patch,
          modifieLe: new Date().toISOString(),
          ...(auteur ? { auteur } : {}),
        };
        // Arrêter horodate, revenir au brouillon efface l'horodatage : une date d'arrêt qui
        // survivrait à une réouverture ferait passer un texte en cours de réécriture pour
        // un texte validé.
        if (item.etat === 'arrete' && !item.arreteLe) item.arreteLe = item.modifieLe;
        if (item.etat === 'brouillon') delete item.arreteLe;
        set((s) => ({
          perspectives: s.perspectives.some((p) => p.periodeId === periodeId)
            ? s.perspectives.map((p) => (p.periodeId === periodeId ? item : p))
            : [...s.perspectives, item],
        }));
        syncWrite('perspectives', syncSetPerspective(item));
      },
      removePerspective: (periodeId) => {
        set((s) => ({ perspectives: s.perspectives.filter((p) => p.periodeId !== periodeId) }));
        syncWrite('perspectives', syncRemovePerspective(periodeId));
      },

      majPlanAnnuel: (annee, patch, auteur) => {
        set((s) => ({ plansAnnuels: appliquerAuPlan(s.plansAnnuels, annee, (plan) => ({ ...plan, ...patch }), auteur) }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      addObjectifAnnuel: (annee, objectif, auteur) => {
        const item: ObjectifAnnuel = { ...objectif, id: nextId('obj') };
        set((s) => ({
          plansAnnuels: appliquerAuPlan(s.plansAnnuels, annee, (plan) => ({ ...plan, objectifs: [...plan.objectifs, item] }), auteur),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      updateObjectifAnnuel: (annee, id, patch, auteur) => {
        set((s) => ({
          plansAnnuels: appliquerAuPlan(
            s.plansAnnuels,
            annee,
            (plan) => ({ ...plan, objectifs: plan.objectifs.map((o) => (o.id === id ? { ...o, ...patch } : o)) }),
            auteur
          ),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      removeObjectifAnnuel: (annee, id, auteur) => {
        set((s) => ({
          plansAnnuels: appliquerAuPlan(s.plansAnnuels, annee, (plan) => ({ ...plan, objectifs: plan.objectifs.filter((o) => o.id !== id) }), auteur),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      addIndicateur: (annee, indicateur, auteur) => {
        const item: Indicateur = { ...indicateur, id: nextId('ind') };
        set((s) => ({
          plansAnnuels: appliquerAuPlan(s.plansAnnuels, annee, (plan) => ({ ...plan, indicateurs: [...plan.indicateurs, item] }), auteur),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      updateIndicateur: (annee, id, patch, auteur) => {
        set((s) => ({
          plansAnnuels: appliquerAuPlan(
            s.plansAnnuels,
            annee,
            (plan) => ({ ...plan, indicateurs: plan.indicateurs.map((i) => (i.id === id ? { ...i, ...patch } : i)) }),
            auteur
          ),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },
      removeIndicateur: (annee, id, auteur) => {
        set((s) => ({
          plansAnnuels: appliquerAuPlan(s.plansAnnuels, annee, (plan) => ({ ...plan, indicateurs: plan.indicateurs.filter((i) => i.id !== id) }), auteur),
        }));
        syncWrite('plan annuel', syncSetPlanAnnuel(planDeLAnnee(get().plansAnnuels, annee)));
      },

      updatePointReunion: (id, texte) => {
        const propre = texte.trim();
        if (!propre) return;
        set((s) => ({ pointsReunion: s.pointsReunion.map((p) => (p.id === id ? { ...p, texte: propre } : p)) }));
        syncWrite("point d'ordre du jour", syncUpdatePointReunion(id, { texte: propre }));
      },
      removePointReunion: (id) => {
        set((s) => ({ pointsReunion: s.pointsReunion.filter((p) => p.id !== id) }));
        syncWrite("retrait d'un point", syncRemovePointReunion(id));
      },

      setReferentJour: (date, memberId) => {
        if (!memberId) {
          set((s) => ({ referents: s.referents.filter((r) => r.date !== date) }));
          syncWrite('retrait du référent', syncClearReferent(date));
          return;
        }
        // Un seul par jour : la désignation précédente est remplacée, jamais doublée.
        const item: ReferentJour = { id: nextId('rj'), date, memberId };
        set((s) => ({ referents: [...s.referents.filter((r) => r.date !== date), item] }));
        syncWrite('référent du jour', syncSetReferent(date, memberId));
      },

      addApiConnection: (connection) =>
        set((s) => ({
          apiConnections: [...s.apiConnections, { ...sanitizeConnection(connection), id: nextId('c') }],
        })),
      updateApiConnection: (id, patch) =>
        set((s) => ({
          apiConnections: s.apiConnections.map((c) => (c.id === id ? sanitizeConnection({ ...c, ...patch }) : c)),
        })),
      removeApiConnection: (id) => set((s) => ({ apiConnections: s.apiConnections.filter((c) => c.id !== id) })),

      addRequestLog: (log) =>
        set((s) => ({
          requestHistory: [{ ...log, id: nextId('req') }, ...s.requestHistory].slice(0, MAX_REQUEST_HISTORY),
        })),
      clearRequestHistory: () => set({ requestHistory: [] }),

      updateAuthSettings: (patch) => set((s) => ({ authSettings: { ...s.authSettings, ...patch } })),

      addRoadmapItem: (item) => {
        const id = nextId('r');
        const now = new Date().toISOString();
        const full: RoadmapItem = { ...item, id, createdAt: now, updatedAt: now };
        set((s) => ({ roadmapItems: [...s.roadmapItems, full] }));
        syncWrite('ajout FDR', syncAddRoadmapItem(full));
        return id;
      },
      updateRoadmapItem: (id, patch) => {
        const base = get().roadmapItems.find((r) => r.id === id)?.updatedAt;
        set((s) => ({
          roadmapItems: s.roadmapItems.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)),
        }));
        syncWriteRecord('modification FDR', 'roadmapItems', syncUpdateRoadmapItem(id, patch, base), set);
      },
      removeRoadmapItem: (id) => {
        set((s) => ({
          roadmapItems: s.roadmapItems.filter((r) => r.id !== id),
          copils: s.copils.map((c) =>
            c.roadmapItemIds.includes(id) ? { ...c, roadmapItemIds: c.roadmapItemIds.filter((r) => r !== id) } : c
          ),
        }));
        syncWrite('suppression FDR', syncRemoveRoadmapItem(id));
      },

      // Les sous-éléments d'un COPIL (ordre du jour, décisions, actions) ne sont pas des
      // collections séparées : ils appartiennent à leur séance et n'ont pas de sens en dehors
      // d'elle. Les modifier passe donc par updateCopil avec le tableau complet — une seule
      // route serveur à sécuriser, et jamais d'action orpheline dont la séance aurait disparu.
      addCopil: (copil) => {
        const id = nextId('cp');
        const now = new Date().toISOString();
        const full: Copil = { ...copil, id, createdAt: now, updatedAt: now };
        set((s) => ({ copils: [...s.copils, full] }));
        syncWrite('ajout COPIL', syncAddCopil(full));
        return id;
      },
      updateCopil: (id, patch) => {
        const base = get().copils.find((c) => c.id === id)?.updatedAt;
        set((s) => ({
          copils: s.copils.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c)),
        }));
        syncWriteRecord('modification COPIL', 'copils', syncUpdateCopil(id, patch, base), set);
      },
      removeCopil: (id) => {
        set((s) => ({ copils: s.copils.filter((c) => c.id !== id) }));
        syncWrite('suppression COPIL', syncRemoveCopil(id));
      },

      applyServerSnapshot: (snapshot) => set(snapshot),

      // Purge locale (mode autonome uniquement — voir src/lib/retention.ts). Aucun appel à
      // syncWrite : en mode client/serveur cette fonction ne fait rien, et laisser dix
      // navigateurs émettre les mêmes suppressions ferait échouer neuf d'entre elles sur
      // des éléments déjà disparus, avec autant d'erreurs affichées à des gens qui n'ont
      // rien demandé.
      purgeExpiredRecords: (now = new Date()) => {
        const vide = { tasks: 0, absences: 0, timeEntries: 0 };
        if (isServerMode()) return vide;
        const s = get();

        /**
         * D'ABORD LE RELEVÉ DES MOIS CLOS, ENSUITE LA PURGE. L'ordre n'est pas indifférent :
         * archiver après avoir supprimé reviendrait à archiver ce qui reste. C'est ce relevé
         * qui permet au graphique 3/6/12 mois et aux bilans de survivre à une conservation
         * courte — sans lui, descendre la rétention viderait l'historique par la gauche.
         */
        const releves = relevesAAjouter(
          { tasks: s.tasks, timeEntries: s.timeEntries, members: s.members, absences: s.absences },
          s.chargeArchive,
          { maintenant: now, cutoff: cutoffDate(now) }
        );
        if (releves.length > 0) set({ chargeArchive: fusionner(s.chargeArchive, releves) });

        const expired = findExpired(
          { tasks: s.tasks, absences: s.absences, timeEntries: s.timeEntries, journalEntries: s.journalEntries },
          now
        );
        if (expired.total === 0) return vide;

        const taskIds = new Set(expired.tasks.map((t) => t.id));
        const absenceIds = new Set(expired.absences.map((a) => a.id));
        const entryIds = new Set(expired.timeEntries.map((e) => e.id));
        set((st) => ({
          tasks: st.tasks.filter((t) => !taskIds.has(t.id)),
          journalEntries: st.journalEntries.filter((e) => !taskIds.has(e.taskId)),
          absences: st.absences.filter((a) => !absenceIds.has(a.id)),
          timeEntries: st.timeEntries.filter((e) => !entryIds.has(e.id)),
          planningSlots: st.planningSlots.map((p) => (p.taskId && taskIds.has(p.taskId) ? { ...p, taskId: null } : p)),
          roadmapItems: st.roadmapItems.map((r) =>
            r.linkedTaskIds.some((t) => taskIds.has(t)) ? { ...r, linkedTaskIds: r.linkedTaskIds.filter((t) => !taskIds.has(t)) } : r
          ),
        }));
        return { tasks: expired.tasks.length, absences: expired.absences.length, timeEntries: expired.timeEntries.length };
      },

      // Réinitialisation au jeu d'exemple : réservée au mode autonome. En mode
      // client/serveur, elle n'aurait aucun sens — les données appartiennent au serveur, et
      // les remplacer ici serait annulé au sondage suivant tout en donnant l'illusion d'avoir
      // agi. L'interface ne propose donc pas cette action dans ce mode (voir SettingsView).
      resetToSeed: () => {
        if (isServerMode()) return;
        set({
          ...seedCollections(),
          apiConnections: seedApiConnections,
          requestHistory: [],
          authSettings: defaultAuthSettings,
        });
      },
    }),
    {
      name: 'infra-team-tracker',
      /**
       * Ce qui est enregistré dans le navigateur.
       *
       * En mode client/serveur, les 7 collections partagées en sont EXCLUES. Les y laisser
       * créerait une deuxième source de vérité : au rechargement, le navigateur réafficherait
       * sa copie — y compris des enregistrements que l'équipe a supprimés entre-temps — avant
       * que le serveur ait répondu. Restent enregistrés localement les seuls réglages
       * réellement personnels : connexions API, historique de requêtes, paramètres de
       * connexion.
       */
      partialize: (state) => {
        const local = {
          apiConnections: state.apiConnections,
          requestHistory: state.requestHistory,
          authSettings: state.authSettings,
        };
        if (isServerMode()) return local as unknown as StoreState;
        // Les collections à enregistrer sont DÉDUITES de la liste des collections partagées,
        // et non recopiées ici. Recopiée, la liste a vécu sa propre vie : les notes de
        // journal y ont manqué un temps, puis le référent du jour et les points d'ordre du
        // jour — à chaque fois la donnée disparaissait au rechargement en mode autonome,
        // sans que rien ne le signale, le mode client/serveur masquant le défaut puisque
        // c'est le serveur qui détient tout. Une collection ajoutée est désormais
        // enregistrée d'office.
        const partage = Object.fromEntries(CLES_A_ENREGISTRER.map((cle) => [cle, state[cle]]));
        return { ...local, ...partage } as unknown as StoreState;
      },
      // Réparation des données déjà enregistrées avec l'ancienne génération d'identifiants :
      // les doublons éventuels reçoivent un identifiant neuf au chargement, sans quoi
      // l'utilisateur continuerait de voir deux enregistrements se comporter comme un seul
      // (cocher l'un cochait l'autre). Sans doublon, rien n'est réécrit.
      //
      // C'est fait dans `merge` et non dans `onRehydrateStorage` : ce dernier s'exécute
      // pendant la création du store, donc avant que la constante `useStore` ne soit
      // initialisée — y appeler `useStore.setState` échoue silencieusement. `merge` reçoit
      // l'état persisté et renvoie l'état à appliquer, sans rien référencer d'extérieur.
      merge: (persisted, current) => {
        const saved = { ...(persisted as Partial<StoreState>) };
        // Un navigateur qui a d'abord servi en autonome garde d'anciennes collections dans
        // son stockage local. En mode client/serveur, on les ignore explicitement plutôt que
        // de les fusionner : elles feraient réapparaître, le temps d'une réponse serveur, des
        // données périmées — dont des enregistrements supprimés par l'équipe.
        if (isServerMode()) {
          // Avant de les ignorer, on les met de côté : sur un poste qui utilisait
          // l'application en autonome, ce sont de vraies données, et elles doivent rester
          // récupérables (voir src/lib/localArchive.ts).
          archiveLocalCollections(saved as Record<string, unknown>);
          for (const key of SHARED_KEYS) delete saved[key];
        }
        const merged = { ...current, ...saved } as StoreState;
        const repaired = repairDuplicateIds(merged as unknown as Record<string, unknown>);
        if (!repaired) return merged;
        console.warn(
          `[Suivi Infra] ${repaired.report.total} identifiant(s) en double corrigé(s) au chargement :`,
          repaired.report.byCollection,
          "— les affectations qui pointaient vers un identifiant dupliqué sont restées sur le premier enregistrement : vérifiez-les."
        );
        return repaired.state as unknown as StoreState;
      },
    }
  )
);

/**
 * Bascule d'un poste autonome vers une installation client/serveur.
 *
 * Le mode n'est connu qu'APRÈS la première réponse du serveur, donc après que le store a
 * déjà réhydraté les données locales : le filtrage fait dans `merge` arrive trop tard pour
 * ce chargement-là. On traite donc la bascule ici, au moment exact où elle est détectée —
 * on met les données du poste de côté (elles restent proposables et exportables, voir
 * src/lib/localArchive.ts), puis on vide les collections partagées pour que rien de local ne
 * soit pris pour la référence de l'équipe. Le serveur les remplira au premier sondage.
 */
onModeChange((mode) => {
  if (mode !== 'serveur') return;
  archivePersistedCollections();
  useStore.setState(emptyCollections());
});
