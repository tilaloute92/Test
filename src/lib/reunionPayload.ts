import { formatDateLong, formatWeekRange, isWeekend, toISODate } from './date';
import {
  COULEUR_ABSENCE,
  COULEUR_NATURE,
  estNature,
  ETIQUETTES_ABSENCE,
  libelleSemaine,
  numeroterSections,
  rangerNotes,
  type CodeCreneau,
  type GroupeNotes,
  type MeetingReport,
} from './meetingReport';
import { heuresDeNature, NATURES_BILAN } from './bilan';
import { valeurEnClair, type MesureIndicateur } from './indicateurs';
import { weatherMeta } from './weeklyReport';
import { NIVEAUX, resultatMeteo, type ResultatMeteo } from './meteoVote';
import { formatDureeAbsence } from './presence';
import { workloadColors, workloadHex } from './workload';
import type { BlocAnnee, BlocCloture } from './bilanRapport';
import type { ProjectTask, TeamMember } from '../types';

/**
 * Le rapport, mis à plat pour le serveur.
 *
 * Le navigateur envoie des CHIFFRES ET DES LIBELLÉS DÉJÀ FORMATÉS, jamais du HTML : le
 * serveur ne fait que de la mise en page, et c'est lui qui échappe le contenu. Deux
 * raisons. D'abord, relayer du HTML fabriqué par un navigateur vers la boîte de toute
 * l'équipe est une mauvaise idée même entre gens de confiance. Ensuite, refaire le calcul
 * côté serveur imposerait de maintenir deux fois la même logique métier, qui aurait dérivé
 * dans six mois — et un rapport envoyé qui ne dit pas la même chose que l'écran est pire
 * que pas de rapport du tout.
 *
 * Conséquence volontaire : aucun arbitrage ici. Tout ce qui demande une décision (quel
 * projet est en retard, quel sujet peut sauter) a déjà été tranché dans meetingReport.ts.
 */

export interface PayloadMeteo {
  /** La météo AFFICHÉE : celle votée par l'équipe quand le vote a abouti, sinon celle calculée. */
  emoji: string;
  label: string;
  /** Le score composite et ses facteurs restent envoyés dans tous les cas : ils disent ce
   *  que montrent les chiffres, que l'équipe les rejoigne ou non. */
  score: number;
  facteurs: string[];
  /** D'où vient la météo affichée, en une phrase — jamais sous-entendu. */
  mention: string;
  /** Le dépouillement, absent tant qu'aucun vote n'a abouti. */
  vote?: {
    repartition: { emoji: string; label: string; n: number }[];
    total: number;
    effectif: number;
    mots: string[];
    /** Ce que disait le calcul, pour l'afficher face au vote. */
    calculEmoji: string;
    calculLabel: string;
    /** Vrai quand le ressenti et les chiffres ne disent pas la même chose. */
    ecart: boolean;
  };
}

export interface PayloadChiffre {
  valeur: string;
  libelle: string;
  sous?: string;
}

export interface PayloadPoint {
  texte: string;
  source: string;
  /** Écrit à la main : `source` est alors un nom de personne, pas une origine de calcul. */
  manuel?: boolean;
  /** Semaine d'origine, pour les points reportés (jolie date). */
  reporteDe?: string;
}

/** Une ligne de « Où est passée la semaine ». */
export interface PayloadSujetSemaine {
  titre: string;
  nature: string;
  couleurNature?: string;
  heures: number;
  /** Largeur de la barre, en pixels : calculée ici, le gabarit ne fait pas de maths. */
  barre: number;
  auRapport: boolean;
}

export interface PayloadNote {
  /** Déjà mis en forme côté client — le serveur ne refait aucun calcul de date. */
  quand: string;
  auteur: string;
  texte: string;
  retouchee: boolean;
}

export interface PayloadGroupeNotes {
  titre: string;
  nature: string;
  couleur: string;
  projet?: string;
  lignes: PayloadNote[];
}

function groupePayload(g: GroupeNotes): PayloadGroupeNotes {
  return {
    titre: g.titre,
    nature: g.type ?? 'Sujet supprimé',
    couleur: g.type ? COULEUR_NATURE[g.type] : '#94a3b8',
    projet: g.projet,
    lignes: g.notes.map((n) => ({
      quand: formatDateLong(new Date(n.createdAt)),
      auteur: n.auteur,
      texte: n.texte,
      retouchee: n.retouchee,
    })),
  };
}

export interface PayloadIncident {
  id: string;
  notes: PayloadGroupeNotes[];
  titre: string;
  priorite: string;
  /** Rouge pour un critique, orange pour un haut — décidé ici, pas dans le gabarit. */
  couleur: string;
  qui: string;
  ouvertLe: string;
  etat: string;
  enAttente: boolean;
  /** Heures saisies sur ce sujet pendant la semaine rapportée. */
  heuresSemaine: number;
}

export interface PayloadProjet {
  notes: PayloadGroupeNotes[];
  nom: string;
  pilotes: string;
  avance: number;
  /** Part du budget d'heures réellement terminée, affichée à côté de l'avancement déclaré. */
  avanceTerminees: number;
  heures: string;
  depassement: boolean;
  echeance: string;
  fait: string;
  suite: string;
  alerte?: string;
  couleurEtat: string;
  heuresSemaine: number;
}

export interface PayloadRetard {
  id: string;
  notes: PayloadGroupeNotes[];
  titre: string;
  /** Pour une demande : qui attend. Absent pour les autres natures. */
  demandeur?: string;
  nature: string;
  couleurNature: string;
  qui: string;
  echeance: string;
  retard: string;
  heuresSemaine: number;
}

export interface PayloadSujet {
  titre: string;
  projet?: string;
  nature: string;
  couleurNature: string;
  qui: string;
  quand: string;
  reserve?: string;
}

export interface PayloadSemaine {
  label: string;
  remplissage: number;
  sujets: PayloadSujet[];
}

export interface PayloadCase {
  /** null = rien de planifié : le gabarit dessine alors un contour pointillé. */
  couleur: string | null;
  libelle: string;
}

export interface PayloadGrille {
  jours: { label: string; weekend: boolean }[];
  /** Index du jour où commence la deuxième semaine, pour l'écart visuel. */
  coupure: number;
  lignes: { nom: string; cases: PayloadCase[] }[];
  legende: PayloadCase[];
}

export interface PayloadAbsence {
  qui: string;
  quoi: string;
  couleur: string;
  quand: string;
}

/** Une journée du tour de garde, mise à plat pour le rendu serveur. */
export interface PayloadReferent {
  jour: string;
  qui: string | null;
  /** Désigné mais absent : la journée n'est pas couverte pour autant. */
  manque: boolean;
  motif: string | null;
}

export interface PayloadCharge {
  nom: string;
  pourcent: number;
  niveau: string;
  couleur: string;
  saisies: string;
  terminees: number;
  absences: string;
}

/** Un indicateur du plan annuel, mesuré, mis à plat. */
export interface PayloadMesure {
  libelle: string;
  /** Déjà formatée avec son unité, ou « non relevé ». */
  valeur: string;
  commentaire: string;
  etat: 'atteint' | 'ecart' | 'non_mesure';
}

/** Les trois lignes permanentes « Où en est l'année ». */
export interface PayloadAnnee {
  annee: number;
  horsCible: PayloadMesure[];
  /** Ce qui est à sa cible n'est que compté : le détail n'intéresse personne chaque semaine. */
  atteints: number;
  nonMesures: number;
  objectifs?: {
    total: number;
    atteints: number;
    enRetard: { libelle: string; echeance: string }[];
  };
  /** « vendredi 26 mars 2027 (clôture de T1 2027) » — date et périodes déjà réunies. */
  prochaineCloture?: string;
}

/** Le bilan d'une période close, tel qu'il part dans le mail. */
export interface PayloadCloture {
  periode: string;
  /** La phrase chiffrée, déjà composée : heures, capacité, taux. */
  heures: string;
  /** « 72 h de projet », « 31 h d'incident »… dans l'ordre fixe des natures. */
  parts: string[];
  /** null = les comptages n'existent pas pour cette période (relevé antérieur aux compteurs). */
  terminees: string | null;
  echeances?: string;
  /** L'écart d'échéances face à la période précédente, et son sens. */
  echeancesEcart?: { texte: string; favorable: boolean };
  projets: { nom: string; heures: number }[];
  /** Vrai quand les projets ne sont comptés que sur les mois encore détaillés. */
  projetsPartiels: boolean;
  moisSansCompteurs: string[];
  /** Ce qui avait été annoncé POUR cette période, à la clôture de la précédente. */
  annonce?: string;
  periodeSuivante: string;
  /** Absentes tant qu'elles ne sont pas arrêtées : le mail le dit alors au lieu d'inventer. */
  perspectives?: string;
  /** « Rédigées par Camille Bernard, le 15/12/2026 ». */
  perspectivesSignature?: string;
}

export interface PayloadFdr {
  annee: number;
  resume: string;
  enCours: { titre: string; domaine: string; progression: number }[];
  enRetard: string[];
}

export interface ReunionPayload {
  teamLabel: string;
  auteur: string;
  semaineLabel: string;
  semainePrefixe: string;
  dateReunion: string;
  genereLe: string;
  meteo: PayloadMeteo;
  chiffres: PayloadChiffre[];
  points: PayloadPoint[];
  incidents: PayloadIncident[];
  resolus: string[];
  notesRecueil: PayloadGroupeNotes[];
  sections: ReturnType<typeof numeroterSections>;
  projets: PayloadProjet[];
  retards: PayloadRetard[];
  semaines: PayloadSemaine[];
  grille: PayloadGrille;
  absences: PayloadAbsence[];
  /** Où la semaine est réellement passée. */
  semaine: {
    lignes: PayloadSujetSemaine[];
    reste: { nombre: number; heures: number };
    total: number;
    horsRapport: number;
    part: number;
    citesSansHeures: string[];
  };
  /** Le tour de garde de la semaine suivante, et la rotation du mois en une phrase. */
  referents: { jours: PayloadReferent[]; rotation: string };
  charge: PayloadCharge[];
  fdr?: PayloadFdr;
  /** Le bloc permanent du plan annuel. Absent tant qu'aucun plan n'existe. */
  annee?: PayloadAnnee;
  /** Les bilans de période, aux seuls vendredis de clôture (ou sur demande). */
  clotures: PayloadCloture[];
  /** Mot d'introduction saisi dans la fenêtre d'envoi. */
  mot?: string;
}

const COULEUR_ETAT = { vert: '#16a34a', orange: '#d97706', rouge: '#dc2626' } as const;
const JOURS_COURTS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

function jolieDate(iso?: string): string {
  if (!iso) return '—';
  const [a, m, j] = iso.split('-');
  return `${j}/${m}/${a.slice(2)}`;
}

function heureCourte(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function arrondi(n: number): number {
  return Math.round(n * 10) / 10;
}

function nomsDe(t: ProjectTask, members: TeamMember[]): string {
  const n = t.assigneeIds.map((id) => members.find((m) => m.id === id)?.name).filter(Boolean);
  return n.length > 0 ? n.join(', ') : 'non assigné';
}

function couleurCode(code: CodeCreneau): string | null {
  if (code === 'libre') return null;
  if (estNature(code)) return COULEUR_NATURE[code];
  return COULEUR_ABSENCE[code] ?? '#d9f99d';
}

function libelleCode(code: CodeCreneau): string {
  if (code === 'libre') return 'Non planifié';
  if (estNature(code)) return code;
  return ETIQUETTES_ABSENCE[code] ?? code;
}

function libelleDates(isos: string[]): string {
  if (isos.length === 0) return '—';
  const tries = [...isos].sort();
  if (tries.length === 1) return `le ${jolieDate(tries[0])}`;
  const continu = tries.every((iso, i) => i === 0 || Date.parse(`${iso}T00:00:00`) - Date.parse(`${tries[i - 1]}T00:00:00`) === 86_400_000);
  if (continu) return `du ${jolieDate(tries[0])} au ${jolieDate(tries[tries.length - 1])}`;
  return tries.map(jolieDate).join(', ');
}

/** Un indicateur mesuré, mis à plat. La valeur est formatée ici, jamais par le gabarit. */
function mesurePayload(m: MesureIndicateur): PayloadMesure {
  return {
    libelle: m.indicateur.libelle,
    valeur: valeurEnClair(m),
    commentaire: m.commentaire,
    etat: m.etat,
  };
}

function anneePayload(bloc: BlocAnnee): PayloadAnnee {
  return {
    annee: bloc.annee,
    horsCible: bloc.horsCible.map(mesurePayload),
    atteints: bloc.indicateurs.filter((m) => m.etat === 'atteint').length,
    nonMesures: bloc.indicateurs.filter((m) => m.etat === 'non_mesure').length,
    objectifs:
      bloc.objectifs.total > 0
        ? {
            total: bloc.objectifs.total,
            atteints: bloc.objectifs.atteints,
            enRetard: bloc.objectifs.enRetard.map((r) => ({ libelle: r.objectif.libelle, echeance: r.echeance })),
          }
        : undefined,
    prochaineCloture: bloc.prochaineCloture
      ? `${formatDateLong(bloc.prochaineCloture.date)} (clôture de ${bloc.prochaineCloture.libelles.join(', ')})`
      : undefined,
  };
}

function cloturePayload(bloc: BlocCloture): PayloadCloture {
  const b = bloc.bilan;
  const pts = bloc.ecart.echeancesPts;
  return {
    periode: bloc.periode.libelle,
    heures: `${b.total} h saisies sur ${b.capacite} h de capacité, soit ${b.tauxOccupation} %`,
    parts: NATURES_BILAN.filter((n) => b.heures[n] > 0).map((n) => heuresDeNature(n, b.heures[n])),
    /** « non relevé » n'est pas « zéro » : le mail doit pouvoir dire que la période est
     *  antérieure aux compteurs plutôt que d'annoncer une période sans aucune tâche close. */
    terminees:
      b.totalTerminees === null ? null : `${b.totalTerminees} tâches terminées, dont ${b.terminees?.Incident ?? 0} incidents`,
    echeances:
      b.echeances && b.echeances.avecDate > 0
        ? `Échéances tenues sur ${b.echeances.tenues} des ${b.echeances.avecDate} tâches qui en portaient (${b.echeances.part} %)`
        : undefined,
    echeancesEcart:
      b.echeances && b.echeances.avecDate > 0 && pts !== null
        ? {
            texte: `${Math.abs(pts)} point(s) ${pts < 0 ? 'sous' : 'au-dessus de'} la période précédente`,
            favorable: pts >= 0,
          }
        : undefined,
    projets: b.projets.map((pr) => ({ nom: pr.nom, heures: pr.heures })),
    projetsPartiels: b.projetsPartiels,
    moisSansCompteurs: b.moisSansCompteurs,
    annonce: bloc.annonce,
    periodeSuivante: bloc.periodeSuivante.libelle,
    perspectives: bloc.perspectives,
    perspectivesSignature: bloc.perspectives
      ? [
          bloc.perspectivesAuteur ? `Rédigées par ${bloc.perspectivesAuteur}` : 'Arrêtées',
          bloc.perspectivesArreteLe ? `, le ${new Date(bloc.perspectivesArreteLe).toLocaleDateString('fr-FR')}` : '',
        ]
          .join('')
          .concat('.')
      : undefined,
  };
}

export function buildReunionPayload(opts: {
  report: MeetingReport;
  members: TeamMember[];
  teamLabel: string;
  auteur?: string;
  /** Points décochés dans la fenêtre d'envoi : ils ne partent pas. */
  pointsRetires?: string[];
  mot?: string;
  /** Météo retenue, votée ou calculée (voir meteoVote.ts). */
  meteo?: ResultatMeteo;
}): ReunionPayload {
  const { report, members, teamLabel, auteur = '', pointsRetires = [], mot, meteo } = opts;
  const h = report.hebdo;
  const resultat: ResultatMeteo = meteo ?? resultatMeteo(null, h.weather);
  const m = weatherMeta[resultat.niveau];
  const calcul = weatherMeta[h.weather];
  const a = resultat.agregat;
  const s1 = report.semaines[0];
  const rangees = rangerNotes(report);
  // Le retard se compte depuis la référence qui a servi à le détecter (voir weeklyReport).
  const isoReference = h.referenceRetard;

  // --- Absences des deux semaines, relues depuis la grille (le rapport hebdomadaire ne
  //     porte que S+1) et regroupées par personne et par type.
  const groupes = new Map<string, { qui: string; type: CodeCreneau; jours: string[] }>();
  report.grille.forEach((ligne) => {
    ligne.creneaux.forEach((code, i) => {
      if (estNature(code) || code === 'libre') return;
      const iso = toISODate(report.joursAVenir[Math.floor(i / 2)]);
      const cle = `${ligne.member.id}|${code}`;
      const e = groupes.get(cle) ?? { qui: ligne.member.name, type: code, jours: [] };
      if (!e.jours.includes(iso)) e.jours.push(iso);
      groupes.set(cle, e);
    });
  });

  const presents = new Set<CodeCreneau>();
  for (const l of report.grille) for (const c of l.creneaux) presents.add(c);
  const ordreLegende: CodeCreneau[] = ['Projet', 'Incident', 'Demande', 'MCO', 'conge', 'formation', 'teletravail', 'astreinte', 'autre', 'libre'];

  return {
    teamLabel,
    auteur,
    semaineLabel: formatWeekRange(report.semaineEcoulee),
    /** « Semaine écoulée » ou « Semaine en cours » — calculé côté application, comme le
     *  reste des libellés : le serveur ne refait aucun calcul de date. */
    semainePrefixe: libelleSemaine(report.semaineEcoulee, report.genereLe).prefixe,
    dateReunion: formatDateLong(report.dateReunion),
    genereLe: `${formatDateLong(report.genereLe)}, ${heureCourte(report.genereLe)}`,

    meteo: {
      emoji: m.emoji,
      label: m.label,
      score: h.weatherScore,
      facteurs: h.weatherFactors,
      mention: resultat.mention,
      vote:
        resultat.vote && a
          ? {
              repartition: NIVEAUX.map((n) => ({ emoji: weatherMeta[n].emoji, label: weatherMeta[n].label, n: a.voix[n] ?? 0 })),
              total: a.total,
              effectif: a.effectif,
              mots: a.mots,
              calculEmoji: calcul.emoji,
              calculLabel: calcul.label,
              ecart: h.weather !== resultat.niveau,
            }
          : undefined,
    },

    chiffres: [
      {
        valeur: `${arrondi(h.totalHoursLogged)} h`,
        libelle: `saisies sur ${Math.round(h.totalHoursTarget)} h de capacité`,
        sous: `${Math.round(h.avgWorkloadRatio * 100)} %`,
      },
      { valeur: String(h.tasksCompleted.length), libelle: 'tâches terminées cette semaine' },
      { valeur: `${h.openCriticalIncidents.length} / ${h.incidentsResolved.length}`, libelle: 'incidents ouverts / résolus' },
      { valeur: s1 ? `${Math.round(s1.remplissage * 100)} %` : '—', libelle: 'du planning S+1 déjà rempli' },
    ],

    points: report.points
      .filter((p) => !pointsRetires.includes(p.id))
      .map((p) => ({
        texte: p.texte,
        source: p.source,
        ...(p.manuel ? { manuel: true } : {}),
        ...(p.reporteDe ? { reporteDe: jolieDate(p.reporteDe) } : {}),
      })),

    incidents: h.openCriticalIncidents.map((t) => ({
      /** Sert au repère « ✎ N » : le serveur le cherche dans `marques.taches`. */
      id: t.id,
      titre: t.title,
      /** Les notes à poser SOUS cette ligne (voir rangerNotes). */
      notes: (rangees.parIncident.get(t.id) ?? []).map(groupePayload),
      priorite: t.priority === 'critique' ? 'Critique' : 'Haute',
      couleur: t.priority === 'critique' ? '#b91c1c' : '#ea580c',
      qui: nomsDe(t, members),
      ouvertLe: jolieDate(t.createdAt.slice(0, 10)),
      etat: t.status === 'en_attente' ? 'En attente d’un tiers' : t.status === 'en_cours' ? 'En cours' : 'À faire',
      enAttente: t.status === 'en_attente',
      heuresSemaine: report.activite.parTache.get(t.id) ?? 0,
    })),

    resolus: h.incidentsResolved.map((t) => t.title),

    /** Les notes qu'aucune ligne de tableau ne porte. Les autres voyagent avec leur
     *  ligne, dans `incidents`, `projets` et `retards` ci-dessous. */
    notesRecueil: rangees.recueil.map(groupePayload),
    /** Les numéros de section, calculés une seule fois côté application (voir
     *  numeroterSections) : le serveur les reprend au lieu de les recalculer, sinon les
     *  deux numérotations finissent par diverger d'un cran. */
    sections: numeroterSections(rangees.recueil.length > 0, {
      avecAnnee: report.annee !== null,
      nbClotures: report.clotures.length,
    }),

    projets: report.projets.map((p) => ({
      nom: p.nom,
      notes: (rangees.parProjet.get(p.nom) ?? []).map(groupePayload),
      pilotes: p.pilotes.join(', ') || 'personne d’assigné',
      avance: p.avance,
      avanceTerminees: p.avanceTerminees,
      heures: `${p.heuresPassees} h / ${p.budget} h`,
      depassement: p.budget > 0 && p.heuresPassees > p.budget,
      echeance: jolieDate(p.echeance),
      fait: p.faitCetteSemaine.join(' · ') || 'rien de clos cette semaine',
      suite: p.prochaineEtape ?? '',
      alerte: p.etat === 'vert' ? undefined : p.etatRaison,
      couleurEtat: COULEUR_ETAT[p.etat],
      heuresSemaine: report.activite.parProjet.get(p.nom) ?? 0,
    })),

    retards: h.overdueTasks.map((t) => ({
      id: t.id,
      titre: t.title,
      notes: (rangees.parRetard.get(t.id) ?? []).map(groupePayload),
      demandeur: t.demandeur,
      nature: t.type,
      couleurNature: COULEUR_NATURE[t.type],
      qui: nomsDe(t, members),
      echeance: jolieDate(t.dueDate),
      retard: t.dueDate
        ? `+${Math.max(0, Math.round((Date.parse(`${isoReference}T00:00:00`) - Date.parse(`${t.dueDate}T00:00:00`)) / 86_400_000))} j`
        : '—',
      heuresSemaine: report.activite.parTache.get(t.id) ?? 0,
    })),

    semaines: report.semaines.map((s) => ({
      label: s.label,
      remplissage: Math.round(s.remplissage * 100),
      sujets: s.sujets.map((l) => ({
        titre: l.titre,
        projet: l.projet,
        nature: l.nature,
        couleurNature: COULEUR_NATURE[l.nature],
        qui: l.qui.join(', ') || '—',
        quand: l.quand,
        reserve: l.reserve ?? (l.sansCreneau ? 'aucune demi-journée réservée pour l’instant' : undefined),
      })),
    })),

    grille: {
      jours: report.joursAVenir.map((j) => ({ label: `${JOURS_COURTS[j.getDay()]} ${j.getDate()}`, weekend: isWeekend(j) })),
      coupure: report.joursAVenir.length / 2,
      lignes: report.grille.map((l) => ({
        nom: l.member.name,
        cases: l.creneaux.map((c) => ({ couleur: couleurCode(c), libelle: libelleCode(c) })),
      })),
      legende: ordreLegende.filter((c) => presents.has(c)).map((c) => ({ couleur: couleurCode(c), libelle: libelleCode(c) })),
    },

    semaine: (() => {
      const a = report.activite;
      const max = Math.max(...a.lignes.map((l) => l.heures), 1);
      const visibles = a.lignes.slice(0, 8);
      const reste = a.lignes.slice(8);
      return {
        lignes: visibles.map((l) => ({
          titre: l.titre,
          nature: l.type ?? '—',
          couleurNature: l.type ? COULEUR_NATURE[l.type] : undefined,
          heures: l.heures,
          barre: Math.round((l.heures / max) * 120),
          auRapport: l.auRapport,
        })),
        reste: { nombre: reste.length, heures: Math.round(reste.reduce((n, l) => n + l.heures, 0) * 10) / 10 },
        total: a.total,
        horsRapport: a.horsRapport,
        part: a.total > 0 ? Math.round((a.horsRapport / a.total) * 100) : 0,
        citesSansHeures: a.citesSansHeures.map((c) => c.titre),
      };
    })(),

    referents: {
      jours: report.referents.jours.map((j) => ({
        jour: j.date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }),
        qui: j.membre?.name ?? null,
        manque: !j.membre || j.indisponible,
        motif: j.indisponible ? (j.motif ?? 'absent') : null,
      })),
      rotation: report.referents.rotation.map((r) => `${r.membre.name} ${r.jours} j`).join(' · '),
    },

    absences: [...groupes.values()].map((g) => ({
      qui: g.qui,
      quoi: libelleCode(g.type),
      couleur: couleurCode(g.type) ?? '#d9f99d',
      quand: libelleDates(g.jours),
    })),

    charge: h.perMember.map((p) => ({
      nom: p.member.name,
      pourcent: Math.round(p.workloadRatio * 100),
      niveau: workloadColors[p.workloadLevel].label,
      couleur: workloadHex[p.workloadLevel],
      /** Absent toute la semaine : capacité nulle, donc hors de l'échelle de charge.
       *  Le mail remplit alors la barre en gris et écrit l'absence au lieu d'un « 0 % »
       *  qui se lirait comme une semaine vide. */
      absent: p.workloadLevel === 'absent',
      saisies: `${arrondi(p.hoursLogged)} h / ${arrondi(p.hoursTarget)} h`,
      terminees: p.tasksCompleted.length,
      absences: formatDureeAbsence(p.absenceDemiJournees),
    })),

    fdr:
      h.roadmap.total > 0
        ? {
            annee: h.roadmap.year,
            resume: `${h.roadmap.total} initiative(s) — ${(['idee', 'planifie', 'en_cours', 'termine', 'reporte', 'abandonne'] as const)
              .filter((s) => h.roadmap.byStatus[s] > 0)
              .map((s) => `${LIBELLE_FDR[s]} : ${h.roadmap.byStatus[s]}`)
              .join(' · ')}`,
            enCours: h.roadmap.inProgress.map((r) => ({ titre: r.title, domaine: r.domain, progression: r.progress })),
            enRetard: h.roadmap.notStartedButDue.map((r) => `${r.title} (${r.quarter})`),
          }
        : undefined,

    annee: report.annee ? anneePayload(report.annee) : undefined,
    clotures: report.clotures.map(cloturePayload),

    mot,
  };
}

const LIBELLE_FDR: Record<string, string> = {
  idee: 'Idée',
  planifie: 'Planifié',
  en_cours: 'En cours',
  termine: 'Terminé',
  reporte: 'Reporté',
  abandonne: 'Abandonné',
};

/** Objet par défaut du message. La météo y figure : c'est l'information qu'on veut voir
 *  dans la liste des messages sans ouvrir. */
export function objetParDefaut(payload: ReunionPayload): string {
  const jour = payload.dateReunion ? payload.dateReunion.replace(/^\w/, (c) => c.toUpperCase()) : '';
  return `Réunion d'équipe${jour ? ` — ${jour}` : ''} · ${payload.meteo.label} ${payload.meteo.emoji}`;
}
