/**
 * Table de correspondance sans prototype.
 *
 * Un objet ordinaire répond aussi à « constructor », « toString » ou « __proto__ » : indexé
 * par un mot venu d'un fichier ou d'un collage, il rend alors une fonction là où l'on
 * attendait une valeur du métier — et le rendu qui s'en sert tombe. Une table construite ici
 * ne connaît que ses propres clés.
 */
export function table<T>(entrees: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null) as Record<string, T>, entrees)
}

/** La clé appartient-elle en propre à la table ? (`in` remonterait le prototype.) */
export function possede<T extends object>(objet: T, cle: PropertyKey): cle is keyof T {
  return Object.prototype.hasOwnProperty.call(objet, cle)
}

/**
 * Adresse d'un lot annoncé par l'index d'une source.
 *
 * Un lot se lit là où l'index a été lu, et nulle part ailleurs : un index qui désignait une
 * autre machine faisait interroger cette machine par chaque poste, à chaque démarrage. Rend
 * `null` pour ce qui sort de la source — autre origine, ou remontée hors de son dossier.
 */
export function adresseDeLot(base: string, fichier: string, page: string): string | null {
  try {
    const racine = new URL(base.replace(/\/+$/, '') + '/', page)
    const cible = new URL(fichier, racine)
    if (cible.origin !== racine.origin) return null
    if (!cible.pathname.startsWith(racine.pathname)) return null
    return cible.href
  } catch {
    return null
  }
}
