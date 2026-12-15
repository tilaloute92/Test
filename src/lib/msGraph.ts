/**
 * Le strict nécessaire pour appeler Microsoft Graph depuis le navigateur.
 *
 * Extrait de msPlanner.ts quand le rattachement au groupe Teams (msGroupe.ts) a eu besoin
 * des mêmes appels : une seule façon de lire une erreur Graph, et donc un seul message à
 * corriger le jour où il est mauvais.
 */

export const GRAPH_V1 = 'https://graph.microsoft.com/v1.0';
export const GRAPH_BETA = 'https://graph.microsoft.com/beta';

export class GraphError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GraphError';
    this.status = status;
  }
}

export async function graphGet<T>(base: string, path: string, token: string): Promise<T> {
  const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) {
    // Graph renvoie { error: { code, message } } — on remonte le message tel quel, il est explicite
    // (consentement manquant, plan introuvable, licence absente...).
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body?.error?.message) detail = body.error.message;
    } catch {
      /* réponse non-JSON : on garde le code HTTP */
    }
    throw new GraphError(detail, response.status);
  }
  return response.json() as Promise<T>;
}

/**
 * Suit la pagination de Graph (`@odata.nextLink`) et rend toutes les pages.
 *
 * Nécessaire dès qu'on lit les membres d'un groupe : Graph en rend cent par page, et une
 * équipe de cent une personnes verrait la dernière disparaître sans un mot. Les liens de
 * page sont absolus, d'où l'appel direct plutôt que par `graphGet`.
 */
export async function graphGetAll<T>(base: string, path: string, token: string): Promise<T[]> {
  const premiere = await graphGet<{ value: T[]; '@odata.nextLink'?: string }>(base, path, token);
  const tout = [...premiere.value];
  let suivant = premiere['@odata.nextLink'];
  // Borne de sûreté : une pagination qui boucle ne doit pas figer l'onglet.
  for (let page = 0; suivant && page < 50; page++) {
    const reponse = await fetch(suivant, { headers: { Authorization: `Bearer ${token}` } });
    if (!reponse.ok) throw new GraphError(`${reponse.status} ${reponse.statusText}`, reponse.status);
    const body = (await reponse.json()) as { value: T[]; '@odata.nextLink'?: string };
    tout.push(...body.value);
    suivant = body['@odata.nextLink'];
  }
  return tout;
}

/** Message lisible pour l'utilisateur à partir de n'importe quelle erreur remontée ici. */
export function describeGraphError(error: unknown, scopes: string[]): string {
  if (error instanceof GraphError) {
    if (error.status === 401 || error.status === 403)
      return `Accès refusé par Microsoft (${error.status}). L'application doit avoir le consentement pour les permissions ${scopes.join(' et ')}. ${error.message}`;
    if (error.status === 404) return `Microsoft n'a rien trouvé à cette adresse (404). ${error.message}`;
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
