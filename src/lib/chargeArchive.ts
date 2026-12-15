import { chargeDesMois } from './chargeHistory';
import type { Absence, MoisArchive, ProjectTask, TeamMember, TimeEntry } from '../types';

/**
 * Le relevé mensuel de la charge, en mode AUTONOME.
 *
 * C'est le pendant de server/src/chargeArchive.js, qui fait la même chose en mode
 * client/serveur. Le besoin est identique dans les deux modes : une saisie de temps part
 * avec sa tâche à la purge, donc sans relevé le graphique 3/6/12 mois et les bilans se
 * vident par la gauche à mesure que la conservation raccourcit — ils montreraient un
 * effondrement de la charge qui n'a jamais eu lieu. Tant que la conservation était de
 * treize mois, le mode autonome pouvait s'en passer ; à quatre-vingt-dix jours, non.
 *
 * CE QUI EST PERDU reste perdu : le détail par tâche, par personne, par jour. Le relevé ne
 * garde que ce que le graphique et le bilan montrent.
 *
 * Contrairement au serveur, le calcul n'est PAS réécrit ici : il délègue à `chargeDesMois`,
 * qui sert déjà au graphique et au bilan. Un mois archivé affiche donc forcément le même
 * chiffre que le mois vivant qu'il remplace — c'est la seule façon de garantir que la
 * bascule du vivant vers le relevé ne fasse pas bouger un nombre sous les yeux de l'équipe.
 */

/** Cinq ans de relevés. Une ligne par mois : l'empreinte reste négligeable. */
export const RELEVES_MAX = 60;

/** Jusqu'où remonter pour rattraper des mois jamais relevés (application restée fermée). */
const MOIS_RATTRAPAGE = 36;

/**
 * Cent ans de conservation : on veut les chiffres VIVANTS du mois, jamais ceux d'un relevé.
 * C'est précisément le relevé qu'on est en train de fabriquer — le laisser se substituer à
 * lui-même recopierait indéfiniment le premier arrêté.
 */
const JAMAIS_PURGE = 36_600;

function cleMois(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function finDuMois(annee: number, mois: number): string {
  const dernier = new Date(annee, mois + 1, 0);
  return `${dernier.getFullYear()}-${String(dernier.getMonth() + 1).padStart(2, '0')}-${String(dernier.getDate()).padStart(2, '0')}`;
}

export interface DonneesReleve {
  tasks: ProjectTask[];
  timeEntries: TimeEntry[];
  members: TeamMember[];
  absences: Absence[];
}

/**
 * Les relevés à ajouter : les mois CLOS qui n'en ont pas encore un.
 *
 * Le mois en cours n'est jamais arrêté — il n'est pas fini, et les données vivantes le
 * décrivent mieux. Un mois déjà arrêté n'est jamais recalculé : son relevé a été pris quand
 * les données étaient complètes, le refaire après une purge le ferait rétrécir.
 */
export function relevesAAjouter(
  donnees: DonneesReleve,
  archive: MoisArchive[] | undefined,
  { maintenant = new Date(), cutoff }: { maintenant?: Date; cutoff?: string } = {}
): MoisArchive[] {
  const lignes = Array.isArray(archive) ? archive : [];
  const connus = new Set(lignes.map((l) => l.mois));
  // AU PREMIER PASSAGE, rien n'est « partiel » : le relevé est pris avant la purge du même
  // passage, les données qu'il voit sont celles qui existent. Ce n'est qu'ensuite qu'un mois
  // arrêté tardivement signifie qu'une purge est passée entre-temps.
  const dejaEnPlace = lignes.length > 0;

  const aArreter: { cle: string; annee: number; mois: number }[] = [];
  for (let i = MOIS_RATTRAPAGE; i >= 1; i--) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    const cle = cleMois(d);
    if (connus.has(cle)) continue;
    aArreter.push({ cle, annee: d.getFullYear(), mois: d.getMonth() });
  }
  if (aArreter.length === 0) return [];

  const mesures = chargeDesMois({
    cles: aArreter.map((m) => m.cle),
    ...donnees,
    retentionJours: JAMAIS_PURGE,
    maintenant,
  });

  const nouveaux: MoisArchive[] = [];
  mesures.forEach((m, i) => {
    // UN MOIS SANS LA MOINDRE HEURE N'EST PAS ARCHIVÉ, même s'il porte des compteurs : le
    // relevé gèlerait un zéro qu'une saisie faite en retard — chose courante — ne pourrait
    // plus corriger. Un mois où l'on n'a rien saisi n'est pas un mois où l'on n'a rien fait.
    if (m.total === 0) return;
    const { annee, mois, cle } = aArreter[i];
    nouveaux.push({
      mois: cle,
      heures: m.heures,
      heuresSansTache: m.heuresSansTache,
      total: m.total,
      capacite: m.capacite,
      compteurs: m.compteurs,
      partiel: dejaEnPlace && Boolean(cutoff && finDuMois(annee, mois) < cutoff),
      arreteLe: maintenant.toISOString(),
    });
  });
  return nouveaux;
}

/** Les relevés, du plus ancien au plus récent, bornés à RELEVES_MAX. */
export function fusionner(archive: MoisArchive[] | undefined, nouveaux: MoisArchive[]): MoisArchive[] {
  const tout = [...(Array.isArray(archive) ? archive : []), ...nouveaux];
  tout.sort((a, b) => a.mois.localeCompare(b.mois));
  return tout.slice(-RELEVES_MAX);
}
