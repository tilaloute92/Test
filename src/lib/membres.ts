import { VOLUME_HEBDO_DEFAUT } from './date';
import type { MembreExclu, TeamMember } from '../types';
import type { PersonneGroupe } from './msGroupe';

/** Les couleurs d'avatar disponibles, dans l'ordre où elles sont attribuées. */
export const COULEURS_MEMBRE = ['#7c3aed', '#0ea5e9', '#db2777', '#16a34a', '#ea580c', '#64748b', '#0891b2', '#ca8a04'];

export function initialesDe(nom: string): string {
  return nom
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/**
 * La couleur la MOINS utilisée de la palette.
 *
 * Tirée au hasard jusqu'ici, ce qui convenait pour une création à la fois. Reprendre onze
 * personnes d'un groupe Teams d'un seul geste donnait trois avatars de la même couleur —
 * or la couleur est ce qui distingue les gens d'un coup d'œil dans le planning.
 */
export function couleurLibre(membres: TeamMember[], decalage = 0): string {
  const compte = new Map(COULEURS_MEMBRE.map((c) => [c, 0]));
  for (const m of membres) compte.set(m.color, (compte.get(m.color) ?? 0) + 1);
  const triees = [...compte.entries()].sort((a, b) => a[1] - b[1]);
  return triees[decalage % triees.length][0];
}

function normaliserEmail(email?: string): string {
  return (email ?? '').trim().toLowerCase();
}

export type EtatLigneGroupe = 'present' | 'a_creer' | 'exclu';

export interface LigneGroupe {
  personne: PersonneGroupe;
  etat: EtatLigneGroupe;
  /** Le membre de l'équipe correspondant, quand il y en a un. */
  membreId?: string;
  /** Comment le rapprochement a été fait — affiché, parce qu'un rapprochement par adresse
   *  est une supposition là où un rapprochement par identifiant Entra est une certitude. */
  rapprochePar?: 'entra' | 'email';
  /** L'exclusion qui écarte cette personne, pour pouvoir la défaire. */
  exclusionId?: string;
  retireLe?: string;
}

export interface RapprochementGroupe {
  lignes: LigneGroupe[];
  /** Les membres de l'équipe qui ne sont PAS dans le groupe : saisis à la main, ou partis du
   *  groupe sans avoir été retirés de l'équipe. L'application ne les touche pas — elle le dit. */
  horsGroupe: TeamMember[];
  aCreer: number;
  exclus: number;
}

/**
 * Qui, dans le groupe Teams, est déjà de l'équipe, reste à créer, ou a été écarté.
 *
 * Le rapprochement se fait d'abord sur l'identifiant Entra — une certitude — puis sur
 * l'adresse, qui est une supposition raisonnable mais une supposition : deux personnes ne
 * partagent pas une adresse professionnelle, en revanche une personne peut en changer. Le
 * nom n'est JAMAIS utilisé : deux homonymes dans une organisation de taille moyenne, cela
 * arrive, et confondre deux personnes dans un planning ne se rattrape pas facilement.
 */
export function rapprocherMembres(
  personnes: PersonneGroupe[],
  membres: TeamMember[],
  exclus: MembreExclu[]
): RapprochementGroupe {
  const parEntra = new Map(membres.filter((m) => m.entraId).map((m) => [m.entraId as string, m]));
  const parEmail = new Map(membres.filter((m) => m.email).map((m) => [normaliserEmail(m.email), m]));
  const exclusParEntra = new Map(exclus.filter((e) => e.entraId).map((e) => [e.entraId as string, e]));
  const exclusParEmail = new Map(exclus.filter((e) => e.email).map((e) => [normaliserEmail(e.email), e]));

  const vus = new Set<string>();
  const lignes: LigneGroupe[] = personnes.map((personne) => {
    const email = normaliserEmail(personne.email);
    const membre = parEntra.get(personne.entraId) ?? (email ? parEmail.get(email) : undefined);
    if (membre) {
      vus.add(membre.id);
      return {
        personne,
        etat: 'present',
        membreId: membre.id,
        rapprochePar: membre.entraId === personne.entraId ? 'entra' : 'email',
      };
    }
    const exclusion = exclusParEntra.get(personne.entraId) ?? (email ? exclusParEmail.get(email) : undefined);
    if (exclusion) return { personne, etat: 'exclu', exclusionId: exclusion.id, retireLe: exclusion.retireLe };
    return { personne, etat: 'a_creer' };
  });

  return {
    lignes,
    horsGroupe: membres.filter((m) => !vus.has(m.id)),
    aCreer: lignes.filter((l) => l.etat === 'a_creer').length,
    exclus: lignes.filter((l) => l.etat === 'exclu').length,
  };
}

/** Le membre à créer à partir d'une personne du groupe, prêt pour `addMember`. */
export function brouillonDepuisGroupe(
  personne: PersonneGroupe,
  membres: TeamMember[],
  options: { weeklyHours?: number; decalage?: number } = {}
): Omit<TeamMember, 'id'> {
  return {
    name: personne.nom,
    // Pas de rôle inventé : « Membre équipe » est ce que l'application met déjà par défaut
    // quand on crée quelqu'un à la main sans préciser.
    role: personne.fonction || 'Membre équipe',
    email: personne.email,
    skills: [],
    weeklyHours: options.weeklyHours ?? VOLUME_HEBDO_DEFAUT,
    color: couleurLibre(membres, options.decalage ?? 0),
    initials: initialesDe(personne.nom),
    entraId: personne.entraId,
  };
}

/**
 * Les membres de l'équipe correspondant à des identifiants Entra — ceux des personnes
 * assignées dans Planner.
 *
 * Une personne assignée dans Planner mais absente de l'équipe n'est PAS créée au passage :
 * importer une tâche ne doit pas faire grossir l'effectif en silence, et la capacité de
 * l'équipe s'en trouverait faussée. Elle est simplement ignorée, et l'écran d'import dit
 * combien de personnes n'ont pas été reconnues.
 */
export function membresDepuisEntra(entraIds: string[], membres: TeamMember[]): string[] {
  const parEntra = new Map(membres.filter((m) => m.entraId).map((m) => [m.entraId as string, m.id]));
  return entraIds.map((id) => parEntra.get(id)).filter((id): id is string => Boolean(id));
}
