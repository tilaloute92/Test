/**
 * Bibliothèque d'équipements de l'éditeur : ce qui se calcule sans écran.
 *
 * Le catalogue compte plus de cent types. On en pose une dizaine par schéma, toujours les
 * mêmes : la bibliothèque garde donc, en tête, ceux qui viennent de servir.
 */

/** Nombre de types récents gardés. */
export const RECENTS_MAX = 8

/** Clé du réglage : il appartient au poste, pas au document. */
export const CLE_RECENTS = 'netschema:recents'

/** Un type de plus dans les récents : en tête, sans doublon, borné. */
export function ajouterRecent(recents: readonly string[], kind: string): string[] {
  const propre = kind.trim()
  if (!propre) return [...recents]
  return [propre, ...recents.filter((autre) => autre !== propre)].slice(0, RECENTS_MAX)
}

/**
 * Relit les récents gardés par le navigateur.
 *
 * Ce stockage est modifiable par n'importe quelle extension et survit aux versions : on
 * n'en garde que ce qui a la forme attendue, et un contenu abîmé vaut une liste vide.
 */
export function lireRecents(brut: string | null | undefined): string[] {
  if (!brut) return []
  try {
    const lus: unknown = JSON.parse(brut)
    if (!Array.isArray(lus)) return []
    const sortie: string[] = []
    for (const valeur of lus) {
      if (typeof valeur !== 'string') continue
      const propre = valeur.trim()
      if (!propre || propre.length > 64 || sortie.includes(propre)) continue
      sortie.push(propre)
      if (sortie.length === RECENTS_MAX) break
    }
    return sortie
  } catch {
    return []
  }
}

/** Les récents qui existent encore dans le catalogue chargé (un lot peut avoir été retiré). */
export function recentsConnus(recents: readonly string[], connu: (kind: string) => boolean): string[] {
  return recents.filter((kind) => connu(kind))
}

/**
 * Familles ouvertes à l'arrivée.
 *
 * Les premières seulement : déplier d'emblée cent types, c'est rendre la liste aussi longue
 * que le catalogue. Une recherche, elle, ouvre tout — on ne cache pas un résultat.
 */
export function familleOuverte(
  titre: string,
  index: number,
  bascules: ReadonlySet<string>,
  ouvertesParDefaut = 3,
): boolean {
  const defaut = index < ouvertesParDefaut
  return bascules.has(titre) ? !defaut : defaut
}

/** Bascule l'état d'une famille par rapport à son état d'arrivée. */
export function basculerFamille(bascules: ReadonlySet<string>, titre: string): Set<string> {
  const suite = new Set(bascules)
  if (suite.has(titre)) suite.delete(titre)
  else suite.add(titre)
  return suite
}
