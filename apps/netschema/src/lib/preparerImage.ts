import {
  cadreVisible,
  COTE_MAX,
  IMAGE_MAX_CARACTERES,
  IMAGES_MAX,
  lireImage,
  lireLot,
  natureDesOctets,
  reglerImagesInstallation,
  tailleSvg,
  typeDuNom,
  type ImageType,
  type Nature,
  type TypeConnu,
} from './imagesTypes'
import { fichierDeLogo } from './vendorLogos'

/**
 * Préparation d'une image choisie par l'utilisateur, dans le navigateur.
 *
 * Un fichier arrive tel qu'il sort d'un outil de dessin ou d'un appareil photo : trop grand,
 * entouré de vide, parfois porteur de données qu'on ne veut pas voir partir dans un export
 * (position GPS d'une photo). On le ramène à ce que le plan affiche :
 *   — une image matricielle est décodée, rognée à ce qui se voit, réduite, puis réécrite —
 *     rien de l'original ne subsiste que ses points ;
 *   — un SVG est gardé tel quel, parce qu'un dessin vectoriel reste net à toute échelle ; on
 *     relève seulement sa partie utile. Trop lourd, il est converti en image matricielle.
 */

/** Poids maximal du fichier choisi, avant préparation. */
export const FICHIER_MAX = 8 * 1024 * 1024
/** Une image matricielle est réduite à quatre fois sa taille sur le plan : nette au zoom et à l'impression. */
const CIBLE = { w: 320, h: 240 }
/** Côté du brouillon sur lequel on cherche ce qui se voit. */
const MESURE = 512

export type Preparation = { ok: true; image: ImageType } | { ok: false; raison: string }

const MIME: Record<Nature, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

const refus = (raison: string): Preparation => ({ ok: false, raison })

function enBase64(octets: Uint8Array): string {
  let binaire = ''
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000))
  return btoa(binaire)
}

/** Décode une image ; `null` si le navigateur n'y parvient pas. */
function decoder(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const adresse = URL.createObjectURL(blob)
    const image = new Image()
    const finir = (resultat: HTMLImageElement | null) => {
      URL.revokeObjectURL(adresse)
      resolve(resultat)
    }
    image.onload = () => finir(image)
    image.onerror = () => finir(null)
    image.src = adresse
  })
}

function toile(largeur: number, hauteur: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas')
  canvas.width = largeur
  canvas.height = hauteur
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.imageSmoothingQuality = 'high'
  return { canvas, ctx }
}

/** Ce qui se voit dans l'image, en fractions de sa largeur et de sa hauteur ; `null` si rien. */
function partVisible(image: HTMLImageElement, largeur: number, hauteur: number): { x: number; y: number; w: number; h: number } | null | 'inconnue' {
  const echelle = Math.min(1, MESURE / Math.max(largeur, hauteur))
  const l = Math.max(1, Math.round(largeur * echelle))
  const h = Math.max(1, Math.round(hauteur * echelle))
  const brouillon = toile(l, h)
  if (!brouillon) return 'inconnue'
  try {
    brouillon.ctx.drawImage(image, 0, 0, l, h)
    const cadre = cadreVisible(brouillon.ctx.getImageData(0, 0, l, h).data, l, h)
    if (!cadre) return null
    // Un point de marge : le lissage du brouillon a pu effacer un bord très fin.
    const x = Math.max(0, cadre.x - 1)
    const y = Math.max(0, cadre.y - 1)
    return { x: x / l, y: y / h, w: Math.min(l, cadre.x + cadre.w + 1) / l - x / l, h: Math.min(h, cadre.y + cadre.h + 1) / h - y / h }
  } catch {
    // Le navigateur refuse de relire ce qu'il vient de dessiner : on garde l'image entière.
    return 'inconnue'
  }
}

const VIDE = 'Cette image est entièrement transparente : il n’y a rien à afficher.'
const ILLISIBLE = 'Cette image est illisible : le fichier est peut-être abîmé.'

/** Image matricielle — ou SVG trop lourd — : rognée, réduite, réécrite. */
function matricielle(image: HTMLImageElement, largeur: number, hauteur: number): Preparation {
  const visible = partVisible(image, largeur, hauteur)
  if (visible === null) return refus(VIDE)
  const part = visible === 'inconnue' ? { x: 0, y: 0, w: 1, h: 1 } : visible
  const sx = part.x * largeur
  const sy = part.y * hauteur
  const sw = Math.max(1, part.w * largeur)
  const sh = Math.max(1, part.h * hauteur)
  // Jamais agrandie : une petite image reste à sa taille, le plan la met à l'échelle.
  let reduction = Math.min(1, CIBLE.w / sw, CIBLE.h / sh)
  for (let essai = 0; essai < 3; essai += 1) {
    const w = Math.max(1, Math.round(sw * reduction))
    const h = Math.max(1, Math.round(sh * reduction))
    const sortie = toile(w, h)
    if (!sortie) return refus('Le navigateur ne peut pas préparer cette image.')
    try {
      sortie.ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h)
      const points = sortie.ctx.getImageData(0, 0, w, h).data
      let opaque = true
      for (let i = 3; i < points.length; i += 4) {
        if (points[i] < 250) {
          opaque = false
          break
        }
      }
      // Une photo, sans transparence, pèse dix fois moins en JPEG ; un pictogramme garde son fond vide en PNG.
      const href = opaque ? sortie.canvas.toDataURL('image/jpeg', 0.9) : sortie.canvas.toDataURL('image/png')
      const prete = href.length <= IMAGE_MAX_CARACTERES ? lireImage({ href, w, h }) : null
      if (prete) return { ok: true, image: prete }
    } catch {
      return refus('Le navigateur ne peut pas préparer cette image.')
    }
    // Trop lourde encore (image très détaillée sur fond transparent) : on réduit davantage.
    reduction *= 0.7
  }
  return refus('Cette image reste trop lourde une fois réduite : choisissez-en une plus simple.')
}

async function vectorielle(octets: Uint8Array): Promise<Preparation> {
  const image = await decoder(new Blob([octets as BlobPart], { type: MIME.svg }))
  if (!image) return refus(ILLISIBLE)
  const annoncee = tailleSvg(new TextDecoder().decode(octets))
  const naturelle = image.naturalWidth > 0 && image.naturalHeight > 0 ? { w: image.naturalWidth, h: image.naturalHeight } : null
  const taille = annoncee ?? naturelle ?? { w: 64, h: 48 }
  const href = `data:${MIME.svg};base64,${enBase64(octets)}`
  // Trop lourd pour être gardé en vectoriel : une image matricielle fera l'affaire.
  if (href.length > IMAGE_MAX_CARACTERES) {
    const echelle = Math.max(CIBLE.w / taille.w, CIBLE.h / taille.h, 1)
    const l = Math.min(COTE_MAX, Math.round(taille.w * echelle))
    const h = Math.min(COTE_MAX, Math.round(taille.h * echelle))
    const brouillon = toile(l, h)
    if (!brouillon) return refus('Le navigateur ne peut pas préparer cette image.')
    brouillon.ctx.drawImage(image, 0, 0, l, h)
    const reprise = await decoder(await new Promise<Blob>((resolve) => brouillon.canvas.toBlob((blob) => resolve(blob ?? new Blob()), 'image/png')))
    return reprise ? matricielle(reprise, l, h) : refus(ILLISIBLE)
  }
  const visible = partVisible(image, taille.w, taille.h)
  if (visible === null) return refus(VIDE)
  const brut: Record<string, unknown> = { href, w: taille.w, h: taille.h }
  if (visible !== 'inconnue' && (visible.w < 0.98 || visible.h < 0.98)) {
    brut.vue = [visible.x * taille.w, visible.y * taille.h, visible.w * taille.w, visible.h * taille.h]
  }
  const prete = lireImage(brut)
  return prete ? { ok: true, image: prete } : refus(ILLISIBLE)
}

/**
 * Prépare le fichier choisi pour un type. Le format se lit dans le contenu : un fichier
 * renommé en « .png » qui n'en est pas un est refusé, quel que soit son nom.
 */
export async function preparerImage(fichier: Blob): Promise<Preparation> {
  if (fichier.size === 0) return refus('Ce fichier est vide.')
  if (fichier.size > FICHIER_MAX) return refus('Ce fichier dépasse 8 Mo : choisissez une image plus légère.')
  let octets: Uint8Array
  try {
    octets = new Uint8Array(await fichier.arrayBuffer())
  } catch {
    return refus('Ce fichier n’a pas pu être lu.')
  }
  const nature = natureDesOctets(octets.subarray(0, 1024))
  if (!nature) return refus('Ce fichier n’est pas une image reconnue : PNG, JPEG, WebP, GIF, BMP ou SVG.')
  if (nature === 'svg') return vectorielle(octets)
  const image = await decoder(new Blob([octets as BlobPart], { type: MIME[nature] }))
  if (!image || image.naturalWidth === 0 || image.naturalHeight === 0) return refus(ILLISIBLE)
  if (image.naturalWidth > COTE_MAX || image.naturalHeight > COTE_MAX) {
    return refus(`Cette image dépasse ${COTE_MAX} points de côté : réduisez-la avant de la choisir.`)
  }
  return matricielle(image, image.naturalWidth, image.naturalHeight)
}

/**
 * Vrai si le navigateur sait afficher cette image. Un lot reçu d'ailleurs peut porter une
 * image au bon en-tête mais au contenu abîmé : elle ne montrerait rien sur le plan.
 */
export async function imageAffichable(image: ImageType): Promise<boolean> {
  try {
    const decodee = await decoder(await (await fetch(image.href)).blob())
    return decodee !== null
  } catch {
    return false
  }
}

// ── Dossier de l'installation ───────────────────────────────────────────────────────────

const BASE = './symboles'
/** Poids maximal d'un fichier du dossier : il est lu par chaque poste, à chaque ouverture. */
const FICHIER_INSTALLATION_MAX = 2 * 1024 * 1024
let charge = false

/**
 * Charge les images déposées par l'installation dans `symboles/`. Deux formes d'`index.json` :
 *
 *   — un lot exporté depuis l'application (onglet Catalogue), déposé tel quel ;
 *   — une table qui associe un type à un fichier du dossier :
 *
 *         { "Pare-feu": "pare-feu.png", "routeur": "routeur.svg" }
 *
 *     Le nom de gauche est l'identifiant du type, son libellé ou un de ses synonymes.
 *
 * L'absence du dossier est le cas normal. Rend le nombre d'images chargées.
 */
export async function chargerImagesInstallation(types: () => readonly TypeConnu[]): Promise<number> {
  if (charge) return 0
  charge = true
  const images = new Map<string, ImageType>()
  try {
    const reponse = await fetch(`${BASE}/index.json`, { cache: 'no-cache' })
    if (!reponse.ok) return 0
    const index = (await reponse.json()) as Record<string, unknown>
    if (typeof index !== 'object' || index === null) return 0
    if (index.format !== undefined) {
      // Comme à l'import sur un poste : une image que le navigateur ne sait pas afficher
      // laisserait un vide sur le plan, autant garder la silhouette.
      await Promise.all(
        [...lireLot(index).images].map(async ([type, image]) => {
          if (await imageAffichable(image)) images.set(type, image)
        }),
      )
    } else {
      // Les clés commençant par « _ » sont les commentaires du fichier d'exemple.
      const entrees = Object.entries(index)
        .filter(([nom, fichier]) => !nom.startsWith('_') && typeof fichier === 'string')
        .slice(0, IMAGES_MAX) as [string, string][]
      const connus = types()
      await Promise.all(
        entrees.map(async ([nom, brut]) => {
          // Un nom de fichier image, dans ce dossier : jamais un chemin ni une adresse.
          const fichier = fichierDeLogo(brut)
          const type = typeDuNom(nom, connus)
          if (!fichier || !type) return
          try {
            const contenu = await fetch(`${BASE}/${fichier}`, { cache: 'no-cache' })
            if (!contenu.ok) return
            const blob = await contenu.blob()
            if (blob.size > FICHIER_INSTALLATION_MAX) return
            const prete = await preparerImage(blob)
            if (prete.ok) images.set(type, prete.image)
          } catch {
            // Un fichier manquant ou illisible n'empêche pas les autres.
          }
        }),
      )
    }
  } catch {
    // Pas de dossier, ou index illisible : les silhouettes de l'application.
  }
  reglerImagesInstallation(images)
  return images.size
}
