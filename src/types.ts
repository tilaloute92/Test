/**
 * Nature d'une tâche.
 *
 * « Demande » est à part des trois autres : c'est le travail qui vient de QUELQU'UN —
 * un service, un collègue — et qui attend une réponse. Elle tombe quand elle tombe, donc
 * elle est acceptée le matin comme l'après-midi (voir NATURES_PAR_PERIODE dans hours.ts),
 * et elle porte le nom du demandeur, sans quoi « qui attend depuis quand » reste dans la
 * tête de celui qui a pris l'appel.
 */
export type TaskType = 'MCO' | 'Incident' | 'Projet' | 'Demande';

export type TaskStatus = 'a_faire' | 'en_cours' | 'en_attente' | 'termine';

export type Priority = 'basse' | 'normale' | 'haute' | 'critique';

export type Period = 'matin' | 'apres_midi';

export type AbsenceType = 'conge' | 'formation' | 'teletravail' | 'astreinte' | 'autre';

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  /** Adresse professionnelle, pour l'envoi du programme du jour (voir server/src/mail/).
   *  Absente = la personne ne reçoit pas de message ; ce n'est pas une erreur. */
  email?: string;
  skills: string[];
  weeklyHours: number;
  color: string;
  initials: string;
  /** Identifiant de la personne dans Microsoft Entra ID, quand elle a été reprise du groupe
   *  Teams (voir src/lib/msGroupe.ts). C'est lui qui permet de reconnaître la personne dans
   *  les assignations Planner : l'adresse ne suffit pas, elle change et peut manquer. */
  entraId?: string;
}

/**
 * Le groupe Teams auquel l'équipe est rattachée.
 *
 * Collection partagée d'AU PLUS UN enregistrement — une équipe est rattachée à un groupe ou
 * à aucun. C'est une donnée d'équipe et non un paramètre de navigateur, contrairement au
 * tenant et au client Entra : si chacun saisissait son groupe, la liste des plans Planner
 * ne serait pas la même d'un poste à l'autre, ce qui est exactement le défaut qu'on corrige.
 */
export interface GroupeTeams {
  id: string;
  /** L'objectId du groupe dans Entra ID (celui qui figure dans le lien de l'équipe Teams). */
  groupId: string;
  /** Nom affiché du groupe, relevé à la vérification — pour que l'écran montre autre chose
   *  qu'un identifiant illisible. Jamais réécrit tout seul : s'il a changé côté Teams, c'est
   *  la vérification suivante qui le met à jour. */
  nom: string;
  verifieLe: string;
  verifiePar?: string;
}

/**
 * Une personne du groupe Teams que l'équipe a écartée.
 *
 * Sans cette liste, retirer quelqu'un de l'équipe ne servirait à rien : la lecture suivante
 * du groupe le reproposerait, et il faudrait le retirer encore. On retient donc la décision,
 * et elle se défait d'un bouton.
 *
 * L'application n'écrit JAMAIS dans l'annuaire : la personne reste dans le groupe Teams.
 */
export interface MembreExclu {
  id: string;
  /** Identifiant Entra de la personne écartée. C'est la clé : l'adresse est un repli. */
  entraId?: string;
  email?: string;
  nom: string;
  retireLe: string;
  retirePar?: string;
}

export interface ProjectTask {
  id: string;
  title: string;
  type: TaskType;
  project?: string;
  /** Plusieurs personnes peuvent travailler ensemble sur un même incident/MCO/projet. */
  assigneeIds: string[];
  status: TaskStatus;
  priority: Priority;
  estimatedHours: number;
  dueDate?: string;
  createdAt: string;
  completedAt?: string;
  description?: string;
  /**
   * Avancement déclaré, de 0 à 100 — une appréciation humaine, pas un calcul.
   *
   * Absent sur l'immense majorité des tâches, et c'est voulu : une tâche vaut alors 0 ou
   * 100 selon son statut, exactement comme avant. Il sert surtout aux tâches de projet
   * assez grosses pour qu'« en cours » ne dise rien d'utile.
   */
  avancement?: number;
  /** Qui a formulé la demande (service, personne) — pour les tâches de nature Demande.
   *  Texte libre : l'annuaire n'est pas dans l'application, et un demandeur peut être
   *  « la direction » ou « le standard » autant qu'une personne nommée. */
  demandeur?: string;
  /**
   * Créneaux horaires posés sur la tâche : ils alimentent Activité du jour à la date et à
   * l'heure dites (voir src/lib/creneaux.ts). Prévisionnels — ils se valident d'un clic,
   * ils ne comptent jamais tout seuls comme du temps passé.
   */
  creneaux?: TaskCreneau[];
  /** Identifiant de la tâche Microsoft Planner d'origine, si la tâche a été importée depuis
   *  Teams (voir src/lib/msPlanner.ts). Sert à ne pas ré-importer deux fois la même tâche. */
  plannerTaskId?: string;
  /** Récurrence Planner en clair ("Toutes les semaines"...), informative — l'appli ne recrée
   *  pas les occurrences elle-même, c'est Planner qui le fait. */
  recurrence?: string;
  /** Renseignés uniquement en mode client/serveur (voir server/src/businessData.js) —
   *  absents si la donnée n'a jamais transité par le serveur partagé. */
  updatedAt?: string;
  updatedBy?: string;
}

/** Un rendez-vous pris sur une tâche : telle personne, tel jour, de telle heure à telle heure. */
export interface TaskCreneau {
  id: string;
  /** Qui intervient. Un créneau ne vaut que pour une personne : une demande traitée à deux
   *  se pose en deux créneaux, ce qui dit aussi qui fait quoi. */
  memberId: string;
  /** AAAA-MM-JJ */
  date: string;
  /** Heure de début en décimal : 9,5 pour 09:30. */
  debut: number;
  /** Durée en heures : 1,5 pour une heure et demie. */
  duree: number;
}

export interface TimeEntry {
  id: string;
  taskId: string;
  memberId: string;
  date: string;
  period: Period;
  hours: number;
  note?: string;
  /**
   * Heure de début réellement occupée (14 pour 14:00–15:00), quand la saisie a été validée
   * sur une tranche précise — voir la grille horaire d'Activité du jour.
   *
   * Facultatif, et il doit le rester : les saisies antérieures n'en ont pas, et celles
   * faites par le formulaire « Saisir le temps passé » portent une durée sans dire à quel
   * moment. Les unes et les autres continuent de se ranger bout à bout depuis le début du
   * créneau (voir src/lib/dayAllocation.ts). Renseigné, il fait foi : valider 16:00 avant
   * 14:00 doit afficher l'activité à 16:00, pas à la première heure libre.
   */
  hour?: number;
}

export interface PlanningSlot {
  id: string;
  memberId: string;
  date: string;
  period: Period;
  taskId: string | null;
}

export interface Absence {
  id: string;
  memberId: string;
  date: string;
  period: Period | 'jour';
  type: AbsenceType;
  label?: string;
}

/**
 * Le référent du jour : la personne qui prend ce qui arrive — demandes, incidents,
 * sollicitations — pendant que les autres restent sur leur programme.
 *
 * UN SEUL PAR JOUR, et c'est le fond du dispositif : si deux personnes « prennent »,
 * personne ne prend. La date est la clé — il n'existe jamais deux enregistrements pour
 * le même jour.
 *
 * À NE PAS CONFONDRE avec le RÉFÉRENT D'ÉQUIPE (voir server/src/auth/admin.js), qui est
 * un droit de configuration et non un tour de garde. Les deux mots se ressemblent, les
 * deux notions n'ont aucun rapport : l'une dit qui règle les paramètres de l'équipe,
 * l'autre qui décroche aujourd'hui.
 */
export interface ReferentJour {
  id: string;
  /** AAAA-MM-JJ. Unique : la journée est la clé. */
  date: string;
  memberId: string;
}

/**
 * Un point écrit à la main dans l'ordre du jour de la réunion.
 *
 * L'ordre du jour est déduit des données — c'est ce qui l'empêche d'oublier le projet
 * que personne n'a touché depuis trois semaines. Mais une réunion a aussi des sujets
 * qu'aucune donnée ne porte : une commande à passer, une astreinte à répartir, une
 * question à poser au prestataire. Ils s'écrivaient jusqu'ici sur un papier, et se
 * perdaient avec lui.
 *
 * RATTACHÉ À UNE SEMAINE, celle de la réunion. Un point sert une séance ; la semaine
 * suivante repart des données, sauf pour ceux qu'on a explicitement reportés — et un
 * point reporté trois fois se voit, ce qui est en soi une information.
 */
export interface PointManuel {
  id: string;
  /** Lundi de la semaine de réunion, AAAA-MM-JJ. */
  semaine: string;
  texte: string;
  /** Qui l'a inscrit : un point à l'ordre du jour a toujours un demandeur. */
  auteur: string;
  creeLe: string;
  /** Semaine d'origine quand le point a été reporté, pour pouvoir l'écrire. */
  reporteDe?: string;
}

/**
 * Un mois de charge arrêté, tel que le serveur l'a relevé avant de purger les tâches de
 * ce mois-là (voir server/src/chargeArchive.js).
 *
 * C'est ce qui permet à l'historique 3/6/12 mois de survivre à une rétention courte :
 * les données vivantes décrivent les mois récents, ce relevé les mois sortis de la
 * fenêtre. On ne garde que ce que le graphique montre — pas le détail par tâche.
 */
/**
 * Ce qu'un mois clos a produit, au-delà des heures.
 *
 * Ajoutés après coup au relevé mensuel : les mois archivés avant leur existence n'en portent
 * pas, et le bilan écrit alors « non relevé » — jamais zéro.
 */
export interface CompteursMois {
  /** Tâches terminées dans le mois, par nature. */
  terminees: Record<TaskType, number>;
  /** Parmi les tâches terminées QUI PORTAIENT une échéance, celles tenues. */
  echeancesTenues: number;
  echeancesAvecDate: number;
  /** Incidents critiques ouverts dans le mois. */
  incidentsCritiques: number;
}

export interface MoisArchive {
  /** « AAAA-MM ». */
  mois: string;
  heures: Record<TaskType, number>;
  heuresSansTache: number;
  total: number;
  capacite: number;
  compteurs?: CompteursMois;
  /** Des saisies avaient déjà été purgées au moment du relevé : chiffre plancher. */
  partiel?: boolean;
  arreteLe?: string;
}

/**
 * Ce que l'équipe écrit autour d'un bilan de période.
 *
 * UN enregistrement par période (le trimestre, le semestre ou l'année qui se clôt), repéré
 * par son identifiant — « 2026-T4 ». Le bilan chiffré, lui, n'est jamais stocké : il se
 * recalcule (voir src/lib/bilan.ts). Figer les chiffres à côté du texte reviendrait à
 * garder deux vérités dont l'une vieillit mal.
 *
 * `perspectives` décrit la période SUIVANTE : c'est ce qu'on annonce en clôturant. La
 * période d'après, le même texte est réaffiché en regard de ce qui s'est réellement passé —
 * sans quoi l'exercice recommencerait de zéro à chaque fois.
 */
export interface PerspectivePeriode {
  id: string;
  /** « 2026-T4 », « 2026-S2 », « 2026 » — voir src/lib/periodes.ts. */
  periodeId: string;
  perspectives: string;
  /** Lecture du bilan chiffré, facultative : les chiffres ne disent pas pourquoi. */
  commentaire?: string;
  /** Un brouillon n'est PAS repris dans le rapport du vendredi : une réunion ne doit pas
   *  tomber sur une phrase à moitié écrite. */
  etat: 'brouillon' | 'arrete';
  auteur?: string;
  modifieLe: string;
  arreteLe?: string;
}

export type EtatObjectif = 'a_lancer' | 'en_cours' | 'atteint' | 'abandonne';

export interface ObjectifAnnuel {
  id: string;
  libelle: string;
  /** Identifiant de période (« 2027-T3 ») : l'échéance d'un objectif annuel se dit en
   *  trimestres, pas en jours. Vide = pas d'échéance affichée. */
  echeance?: string;
  porteurIds: string[];
  etat: EtatObjectif;
  note?: string;
}

/** Les indicateurs que l'application sait mesurer seule — voir src/lib/indicateurs.ts. */
export type CleIndicateur =
  | 'part_projet'
  | 'part_mco'
  | 'echeances_tenues'
  | 'incidents_critiques'
  | 'taux_occupation'
  | 'taches_terminees';

export interface Indicateur {
  id: string;
  libelle: string;
  /** « calcule » : l'application le mesure et il se met à jour tout seul. « saisi » : une
   *  valeur tapée à la main, avec la date de la saisie — sans elle, un chiffre de l'an
   *  dernier ressemblerait à une mesure du jour. */
  source: 'calcule' | 'saisi';
  cle?: CleIndicateur;
  /** La cible est un plancher (« au moins ») ou un plafond (« au plus »). */
  sens: 'min' | 'max';
  cible: number;
  unite?: string;
  valeur?: number;
  saisiLe?: string;
  saisiPar?: string;
}

/**
 * Le plan de développement annuel : où l'on va, ce qu'on s'engage à faire, à quoi on le voit.
 *
 * Un enregistrement par année. Entièrement modifiable à tout moment — c'est un document de
 * travail, pas un contrat déposé.
 */
export interface PlanAnnuel {
  id: string;
  annee: number;
  vision: string;
  objectifs: ObjectifAnnuel[];
  indicateurs: Indicateur[];
  modifieLe: string;
  modifiePar?: string;
}

export type ApiAuthType = 'none' | 'bearer' | 'apiKey' | 'basic';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface KeyValue {
  key: string;
  value: string;
}

export interface ApiConnection {
  id: string;
  name: string;
  baseUrl: string;
  authType: ApiAuthType;
  apiKeyHeader?: string;
  username?: string;
  rememberSecret: boolean;
  secret?: string;
  headers: KeyValue[];
}

export interface ApiRequestLog {
  id: string;
  timestamp: string;
  connectionId: string | null;
  method: HttpMethod;
  url: string;
  requestHeaders: KeyValue[];
  requestBody?: string;
  status: number | null;
  statusText: string;
  durationMs: number;
  responseBody: string;
  error?: string;
}

export type RoadmapDomain = 'Infrastructure' | 'Réseau' | 'Sécurité' | 'Cloud' | 'Poste de travail' | 'Autre';

export type RoadmapStatus = 'idee' | 'planifie' | 'en_cours' | 'termine' | 'reporte' | 'abandonne';

/** "annee" = initiative qui court sur toute l'année plutôt que rattachée à un trimestre précis. */
export type RoadmapQuarter = 'T1' | 'T2' | 'T3' | 'T4' | 'annee';

/**
 * Feuille de route (FDR) : initiatives stratégiques à l'échelle de l'année (et des années
 * suivantes), à distinguer des tâches opérationnelles de l'onglet Tâches (horizon de
 * quelques semaines). Une initiative peut optionnellement s'appuyer sur des tâches
 * existantes (`linkedTaskIds`) pour suivre son avancement réel sans dupliquer les données.
 */
export interface RoadmapItem {
  id: string;
  title: string;
  description?: string;
  domain: RoadmapDomain;
  year: number;
  quarter: RoadmapQuarter;
  status: RoadmapStatus;
  priority: Priority;
  /** Personne(s) porteuse(s) de l'initiative — optionnel, une FDR peut avoir des lignes non encore attribuées. */
  ownerIds: string[];
  /** Avancement saisi à la main (0-100) : une FDR reflète une estimation du pilote, pas un calcul automatique. */
  progress: number;
  /** Budget prévisionnel en euros — optionnel, à ne renseigner que si un chiffrage existe réellement. */
  budgetEstimate?: number;
  /** Tâches opérationnelles liées (onglet Tâches), pour un lien de traçabilité vers le détail. */
  linkedTaskIds: string[];
  createdAt: string;
  updatedAt: string;
  /** Renseigné uniquement en mode client/serveur (voir server/src/businessData.js). */
  updatedBy?: string;
}

export type CopilStatus = 'planifie' | 'tenu' | 'annule';

/** Point de l'ordre du jour d'un COPIL. */
export interface CopilAgendaItem {
  id: string;
  label: string;
  /** Qui présente ce point — optionnel (un point peut être porté par l'équipe entière). */
  presenterId?: string;
  /** Durée prévue en minutes — optionnel, sert à vérifier que l'ordre du jour tient dans la séance. */
  durationMin?: number;
}

/** Décision actée en séance : ce qui a été tranché, pas ce qui reste à faire (voir CopilAction). */
export interface CopilDecision {
  id: string;
  label: string;
  /** Contexte/justification de la décision — optionnel. */
  detail?: string;
}

/**
 * Action décidée en COPIL (relevé de décisions). Volontairement distincte d'une tâche de
 * l'onglet Tâches : une action de COPIL est un engagement pris devant les parties prenantes,
 * suivi d'une séance à l'autre, alors qu'une tâche est une unité de travail planifiable sur
 * un créneau. Les deux vies sont différentes — les mélanger rendrait le relevé de décisions
 * illisible et polluerait le planning.
 */
export interface CopilAction {
  id: string;
  label: string;
  /** Responsable(s) de l'action — plusieurs personnes possibles, comme pour une tâche. */
  ownerIds: string[];
  dueDate?: string;
  status: TaskStatus;
}

/**
 * COPIL (comité de pilotage) : séance de gouvernance avec les parties prenantes (direction,
 * métiers, prestataires) où l'on passe en revue l'avancement, où l'on acte des décisions et
 * où l'on prend des engagements. À distinguer de la FDR (le *quoi* à l'échelle de l'année)
 * et du planning (le *qui fait quoi* à l'échelle de la semaine) : le COPIL est l'instance qui
 * arbitre entre les deux, et son historique doit rester consultable séance après séance.
 */
export interface Copil {
  id: string;
  title: string;
  /** Date de la séance (AAAA-MM-JJ). */
  date: string;
  /** Heure de début, format libre court (ex. "14:00") — optionnel. */
  time?: string;
  /** Lieu ou lien de visio — optionnel. */
  location?: string;
  status: CopilStatus;
  /** Participants membres de l'équipe. */
  participantIds: string[];
  /** Participants extérieurs à l'équipe (direction, métiers, prestataires) : texte libre,
   *  ces personnes n'ont pas de fiche dans l'onglet Équipe. */
  externalParticipants: string[];
  agenda: CopilAgendaItem[];
  decisions: CopilDecision[];
  actions: CopilAction[];
  /** Initiatives FDR passées en revue pendant la séance — lien de traçabilité vers l'onglet FDR. */
  roadmapItemIds: string[];
  /** Compte-rendu / notes de séance. */
  notes?: string;
  /** Date de la séance suivante, si elle est déjà fixée. */
  nextDate?: string;
  createdAt: string;
  updatedAt: string;
  /** Renseigné uniquement en mode client/serveur (voir server/src/businessData.js). */
  updatedBy?: string;
}

/**
 * Entra ID (Azure AD) single sign-on settings for the "public client" OAuth2/OIDC
 * flow (Authorization Code + PKCE) used by @azure/msal-browser.
 *
 * Only public, non-secret identifiers are stored here — tenantId and clientId are
 * meant to be visible in a browser (they identify the app registration, they don't
 * grant access on their own). A SPA public client never holds a client secret.
 */
export interface AuthSettings {
  enabled: boolean;
  requireLogin: boolean;
  tenantId: string;
  clientId: string;
  redirectUri: string;
}

/**
 * Nature d'une entrée de journal.
 *
 * « note » est ce que quelqu'un a écrit ; les autres sont des changements enregistrés tout
 * seuls. Les deux vivent dans le MÊME fil, dans le même ordre chronologique : séparer les
 * deux obligerait à lire deux listes en parallèle pour reconstituer une histoire, alors que
 * c'est précisément l'enchaînement « on a constaté ça, donc on est passé en critique » qui
 * a de la valeur six mois plus tard.
 */
export type JournalNature = 'note' | 'statut' | 'priorite' | 'echeance' | 'assignation' | 'avancement' | 'creation';

/**
 * Entrée du journal d'une tâche, d'un incident ou d'un projet.
 *
 * `auteur` est un NOM AFFICHÉ figé au moment de l'écriture, pas une référence vers une
 * fiche d'équipe : une personne qui quitte l'équipe voit sa fiche supprimée, et son nom
 * doit rester lisible dans l'historique — sans quoi le journal deviendrait une suite de
 * « — » le jour où quelqu'un part.
 */
export interface JournalEntry {
  id: string;
  taskId: string;
  nature: JournalNature;
  auteur: string;
  createdAt: string;
  /** Texte libre. Renseigné pour une note, absent pour un changement. */
  texte?: string;
  /** Valeur avant / après, déjà en clair (« À faire » et non « a_faire »). */
  de?: string;
  vers?: string;
  /** Dernière retouche d'une note par son auteur. Un changement n'est jamais modifiable. */
  editedAt?: string;
}
