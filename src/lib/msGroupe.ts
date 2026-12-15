import { GRAPH_V1, describeGraphError, graphGet, graphGetAll } from './msGraph';

/**
 * Le rattachement de l'équipe à un groupe Microsoft 365 — celui qui porte l'équipe Teams.
 *
 * POURQUOI. L'import Planner lisait `/me/planner/plans` : les plans de la personne connectée.
 * La liste n'était donc pas la même d'un poste à l'autre, et Graph omet un plan de groupe que
 * la personne n'a jamais ouvert dans Planner. En nommant le groupe une fois pour l'équipe, on
 * lit `/groups/{id}/planner/plans` : tout le monde voit les mêmes plans, y compris celui que
 * personne n'a encore ouvert.
 *
 * Ce module ne fait que LIRE. Il n'écrit rien dans Teams, ni dans l'annuaire, ni dans Planner :
 * retirer quelqu'un de l'équipe ici ne le retire pas du groupe.
 */

/** Scopes délégués nécessaires. `Group.Read.All` couvre le groupe, ses plans et ses membres ;
 *  il exige le consentement d'un administrateur, une fois pour toute l'organisation. */
export const GROUPE_SCOPES = ['Group.Read.All', 'Tasks.Read'];

export interface GroupeInfo {
  id: string;
  nom: string;
  /** Adresse du groupe, affichée en appui du nom : deux équipes peuvent porter le même. */
  email?: string;
}

export interface PersonneGroupe {
  /** L'objectId Entra — la clé de rapprochement. */
  entraId: string;
  nom: string;
  email?: string;
  /** Intitulé de poste chez Microsoft, repris comme rôle par défaut à la création. */
  fonction?: string;
}

/**
 * L'identifiant collé par l'utilisateur, ramené à un GUID.
 *
 * On accepte le lien complet de l'équipe (« Obtenir un lien vers l'équipe » met le groupe en
 * paramètre `groupId=`), parce que c'est ce que les gens ont sous la main — exiger le GUID nu
 * reviendrait à leur demander de faire l'extraction eux-mêmes.
 */
export function extraireGroupId(saisie: string): string | null {
  const texte = (saisie ?? '').trim();
  if (!texte) return null;
  const guid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const dansLien = texte.match(/groupId=([0-9a-f-]{36})/i);
  if (dansLien) return dansLien[1].toLowerCase();
  const seul = texte.match(guid);
  return seul ? seul[0].toLowerCase() : null;
}

/** Le groupe, pour confirmer à l'écran qu'on a bien collé le bon identifiant. */
export async function lireGroupe(token: string, groupId: string): Promise<GroupeInfo> {
  const body = await graphGet<{ id: string; displayName?: string; mail?: string }>(
    GRAPH_V1,
    `/groups/${encodeURIComponent(groupId)}?$select=id,displayName,mail`,
    token
  );
  return { id: body.id, nom: body.displayName?.trim() || 'Groupe sans nom', email: body.mail ?? undefined };
}

/** Les plans Planner du groupe. */
export async function listerPlansDuGroupe(token: string, groupId: string): Promise<{ id: string; title: string }[]> {
  const plans = await graphGetAll<{ id: string; title?: string }>(
    GRAPH_V1,
    `/groups/${encodeURIComponent(groupId)}/planner/plans`,
    token
  );
  return plans.map((p) => ({ id: p.id, title: p.title?.trim() || 'Plan sans titre' }));
}

/**
 * Les membres du groupe.
 *
 * `/members` rend aussi les groupes imbriqués et les objets de service ; on ne garde que les
 * utilisateurs. Une personne sans adresse est conservée — elle existe, et l'équipe peut vouloir
 * la planifier ; c'est l'envoi de mail qui s'en passera, comme pour un membre saisi à la main.
 */
export async function listerMembresDuGroupe(token: string, groupId: string): Promise<PersonneGroupe[]> {
  const brut = await graphGetAll<{
    '@odata.type'?: string;
    id: string;
    displayName?: string;
    mail?: string;
    userPrincipalName?: string;
    jobTitle?: string;
  }>(GRAPH_V1, `/groups/${encodeURIComponent(groupId)}/members?$select=id,displayName,mail,userPrincipalName,jobTitle&$top=100`, token);

  return brut
    .filter((m) => !m['@odata.type'] || m['@odata.type'] === '#microsoft.graph.user')
    .map((m) => ({
      entraId: m.id,
      nom: m.displayName?.trim() || m.userPrincipalName || 'Sans nom',
      email: (m.mail || m.userPrincipalName || '').trim() || undefined,
      fonction: m.jobTitle?.trim() || undefined,
    }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

export function describeErreurGroupe(error: unknown): string {
  return describeGraphError(error, GROUPE_SCOPES);
}
