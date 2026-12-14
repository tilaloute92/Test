import { downloadBlob, downloadPng, downloadSvg, slugify } from '../lib/exportImage'
import { diagramFileContent, readProjectFile } from '../lib/storage'
import { useDiagram } from '../store/useDiagram'

/**
 * Commandes de document partagées par les deux barres d'outils — la classique et celle de
 * la nouvelle interface : enregistrer, ouvrir, exporter une image. Une seule écriture, pour
 * qu'un format ajouté ou un message corrigé le soit des deux côtés.
 */

const store = useDiagram.getState

/** Exporte le plan affiché en image. */
export async function exporterImage(svg: SVGSVGElement | null, format: 'svg' | 'png'): Promise<void> {
  if (!svg) return
  const filename = `${slugify(store().diagram.title)}.${format}`
  try {
    if (format === 'svg') downloadSvg(svg, filename)
    else await downloadPng(svg, filename, 2)
    store().notify(`Export ${format.toUpperCase()} généré.`)
  } catch (error) {
    store().notify(error instanceof Error ? error.message : "L'export a échoué.")
  }
}

/** Enregistre le projet : le document entier, toutes pages comprises. */
export function enregistrerProjet(): void {
  downloadBlob(
    new Blob([diagramFileContent(store().classeur())], { type: 'application/json' }),
    `${slugify(store().diagram.title)}.json`,
  )
}

/** Ouvre un projet .json ou un schéma draw.io, et dit ce qui a été chargé. */
export async function ouvrirProjet(file: File | undefined): Promise<void> {
  if (!file) return
  try {
    const { classeur, warnings } = await readProjectFile(file)
    store().loadClasseur(classeur)
    const equipements = classeur.pages.reduce((total, page) => total + page.nodes.length, 0)
    const liaisons = classeur.pages.reduce((total, page) => total + page.links.length, 0)
    store().notify(
      `« ${file.name} » chargé : ${equipements} équipement(s), ${liaisons} liaison(s), ` +
        `${classeur.pages.length} page(s).` +
        (warnings.length > 0 ? ` ${warnings[0]}` : ''),
    )
  } catch (error) {
    store().notify(error instanceof Error ? error.message : 'Fichier illisible.')
  }
}
