/**
 * Cellules CSV, à l'écriture et à la relecture.
 *
 * Un tableur traite comme une formule toute cellule qui commence par « = », « + », « - » ou
 * « @ » — y compris quand elle vient d'un fichier texte. Un nom d'équipement, une note ou
 * un nom de VLAN saisi par quelqu'un d'autre devient alors du code chez celui qui ouvre
 * l'export : lien piégé, fuite du contenu d'autres cellules, et sur d'anciens Excel
 * lancement d'un programme (DDE). La parade recommandée par l'OWASP est de faire précéder
 * ces cellules d'une apostrophe, qui les rend texte ; on l'ôte à la relecture, pour qu'un
 * export réimporté redonne exactement ce qu'on avait saisi.
 */

/** Début de cellule qu'un tableur interprète. Tabulation et retour chariot : variantes connues. */
const FORMULE = /^[=+\-@\t\r]/
/** Un nombre signé n'est pas une formule : inutile de l'alourdir. */
const NOMBRE = /^[+-]?\d+(?:[.,]\d+)?$/

/** Une valeur prête à être écrite dans un CSV séparé par des points-virgules. */
export function celluleCsv(valeur: string | undefined | null): string {
  const texte = valeur ?? ''
  const protege = FORMULE.test(texte) && !NOMBRE.test(texte)
  const sortie = protege ? `'${texte}` : texte
  return protege || /[";\r\n]/.test(sortie) ? `"${sortie.replace(/"/g, '""')}"` : sortie
}

/** Une cellule relue, déjà débarrassée de ses guillemets : on retire la marque de protection. */
export function lireCelluleCsv(valeur: string): string {
  return valeur.startsWith("'") && FORMULE.test(valeur.slice(1)) ? valeur.slice(1) : valeur
}
