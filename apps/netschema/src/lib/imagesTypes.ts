/**
 * Images personnalisées des types d'équipement.
 *
 * En apparence « symboles », chaque type a une silhouette dessinée par l'application. Celui
 * qui exploite le schéma peut lui préférer son image : un export de ses gabarits Visio, un
 * pictogramme maison, la photo du matériel. Une image vaut pour un **type** — tous les
 * pare-feu, tous les commutateurs d'accès —, pas pour un équipement.
 *
 * Deux provenances, la seconde l'emportant sur la première :
 *   — l'**installation** : le dossier `symboles/` déposé à côté de l'application, le même
 *     pour tous les postes (voir `chargerImagesInstallation`) ;
 *   — le **poste** : les images choisies dans l'application, gardées dans le navigateur.
 *
 * Comme les types maison du catalogue, les images ne voyagent pas dans le schéma : un poste
 * qui ne les a pas voit les silhouettes. Elles se partagent par un lot, que l'on importe sur
 * un autre poste ou que l'on dépose dans le dossier de l'installation.
 *
 * Une image n'est jamais une adresse : elle est intégrée (`data:image/…`), contrôlée à
 * l'entrée, et ne sert qu'à remplir un élément `<image>` — là où un navigateur n'exécute rien
 * et ne va rien chercher ailleurs. Les exports l'emportent donc telle quelle.
 */

export interface ImageType {
  /** L'image, intégrée : `data:image/png|jpeg|svg+xml;base64,…`. */
  href: string
  /** Dimensions de l'image, dans ses propres unités. */
  w: number
  h: number
  /**
   * Partie utile de l'image — marges transparentes exclues —, dans ses unités : `x y w h`.
   * Absente, l'image entière est utile. Les images matricielles sont rognées à l'entrée ;
   * seule une image vectorielle, gardée intacte, porte ce cadre.
   */
  vue?: [number, number, number, number]
}

export type Provenance = 'installation' | 'poste'

/** Taille, en caractères, d'une image intégrée : environ 270 Ko de fichier. */
export const IMAGE_MAX_CARACTERES = 360_000
/** Nombre d'images qu'un poste, un lot ou une installation peut porter. */
export const IMAGES_MAX = 150
/** Côté le plus grand qu'on accepte de lire dans un fichier ou dans un lot. */
export const COTE_MAX = 8192

const CLE_STOCKAGE = 'netschema:images-types'
const FORMAT_LOT = 'netschema-images-types'

// ── Contrôle d'une image intégrée ───────────────────────────────────────────────────────

export type Nature = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'svg'

const debutePar = (octets: Uint8Array, signature: number[], depart = 0) =>
  signature.every((octet, index) => octets[depart + index] === octet)

/**
 * Ce qu'un fichier est réellement, d'après ses premiers octets. Ni son nom ni le type que le
 * navigateur lui prête ne font foi : c'est le contenu qui décide de ce qu'on en fera.
 */
export function natureDesOctets(octets: Uint8Array): Nature | null {
  if (debutePar(octets, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (debutePar(octets, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (debutePar(octets, [0x47, 0x49, 0x46, 0x38])) return 'gif'
  if (debutePar(octets, [0x52, 0x49, 0x46, 0x46]) && debutePar(octets, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp'
  if (debutePar(octets, [0x42, 0x4d])) return 'bmp'
  // Un SVG est du texte : une balise <svg> dans le premier millier de caractères, après un
  // éventuel prologue XML, des commentaires ou un doctype.
  let texte = ''
  for (let i = 0; i < Math.min(octets.length, 1024); i += 1) texte += String.fromCharCode(octets[i])
  texte = texte.replace(/^ï»¿/, '').trimStart()
  if (texte.startsWith('<') && /<svg[\s>]/i.test(texte)) return 'svg'
  return null
}

const MIME_GARDES: Record<string, Nature> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/svg+xml': 'svg' }

function premiersOctets(base64: string, nombre: number): Uint8Array | null {
  try {
    // Quatre caractères portent trois octets : on ne décode que le début.
    const binaire = atob(base64.slice(0, Math.ceil(nombre / 3) * 4))
    return Uint8Array.from(binaire, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/**
 * Rend l'image intégrée si c'en est bien une, `null` sinon.
 *
 * Trois formats seulement sont gardés — PNG, JPEG, SVG —, en base 64, sous une taille bornée,
 * et le contenu doit être celui que l'en-tête annonce. Une adresse (`https:`, `javascript:`,
 * un chemin) n'est jamais une image : ouvrir le lot d'un tiers ne doit rien aller chercher
 * nulle part.
 */
export function imageIntegree(valeur: unknown): string | null {
  if (typeof valeur !== 'string' || valeur.length > IMAGE_MAX_CARACTERES) return null
  const lu = /^data:(image\/(?:png|jpeg|svg\+xml));base64,([A-Za-z0-9+/]+={0,2})$/.exec(valeur)
  if (!lu) return null
  const octets = premiersOctets(lu[2], 1024)
  return octets && natureDesOctets(octets) === MIME_GARDES[lu[1]] ? valeur : null
}

const entier = (valeur: unknown, max: number) =>
  typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= 1 && valeur <= max ? valeur : null

/** Relit une image enregistrée ou reçue dans un lot : tout y est contrôlé à nouveau. */
export function lireImage(brut: unknown): ImageType | null {
  if (typeof brut !== 'object' || brut === null) return null
  const source = brut as Record<string, unknown>
  const href = imageIntegree(source.href)
  const w = entier(source.w, COTE_MAX)
  const h = entier(source.h, COTE_MAX)
  if (!href || !w || !h) return null
  const image: ImageType = { href, w, h }
  if (Array.isArray(source.vue) && source.vue.length === 4 && source.vue.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const [x, y, vw, vh] = source.vue as number[]
    // Un cadre qui sort de l'image ou qui n'a pas de surface ne rogne rien.
    if (x >= 0 && y >= 0 && vw >= 1 && vh >= 1 && x + vw <= w + 0.5 && y + vh <= h + 0.5) image.vue = [x, y, vw, vh]
  }
  return image
}

/** Identifiant de type acceptable comme clé : celui d'un type du catalogue, livré ou maison. */
export function cleDeType(valeur: unknown): string | null {
  return typeof valeur === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(valeur) ? valeur : null
}

// ── Géométrie ───────────────────────────────────────────────────────────────────────────

/** Partie utile d'une image : son cadre de rognage, ou elle entière. */
export function vueDe(image: ImageType): [number, number, number, number] {
  return image.vue ?? [0, 0, image.w, image.h]
}

/** Place qu'occupe l'image, entière et sans déformation, dans un cadre donné. */
export function ajustement(image: ImageType, cadre: { w: number; h: number }): { w: number; h: number } {
  const [, , vw, vh] = vueDe(image)
  const echelle = Math.min(cadre.w / vw, cadre.h / vh)
  return { w: vw * echelle, h: vh * echelle }
}

/**
 * Distance entre le bord du cadre d'accroche et le bord de l'image, selon que la liaison
 * arrive à l'horizontale ou à la verticale. Une liaison s'arrête au cadre : on la prolonge
 * d'autant pour qu'elle rejoigne l'image, sans passer dessous — une image a souvent un fond
 * transparent, au travers duquel le trait se verrait.
 */
export function retraitsImage(image: ImageType, cadre: { w: number; h: number }): { horizontal: number; vertical: number } {
  const place = ajustement(image, cadre)
  return { horizontal: Math.max(0, (cadre.w - place.w) / 2), vertical: Math.max(0, (cadre.h - place.h) / 2) }
}

/**
 * Rectangle englobant ce qui se voit dans une image : les points dont l'opacité dépasse le
 * seuil. `pixels` est un tableau RVBA de `largeur` × `hauteur`. Rend `null` si rien ne se voit.
 *
 * Un pictogramme exporté d'un outil de dessin arrive souvent posé au milieu d'une page
 * transparente : sans ce rognage, il apparaîtrait minuscule et les liaisons s'arrêteraient
 * loin de lui.
 */
export function cadreVisible(
  pixels: ArrayLike<number>,
  largeur: number,
  hauteur: number,
  seuil = 12,
): { x: number; y: number; w: number; h: number } | null {
  let gauche = largeur
  let droite = -1
  let haut = hauteur
  let bas = -1
  for (let y = 0; y < hauteur; y += 1) {
    for (let x = 0; x < largeur; x += 1) {
      if (pixels[(y * largeur + x) * 4 + 3] > seuil) {
        if (x < gauche) gauche = x
        if (x > droite) droite = x
        if (y < haut) haut = y
        if (y > bas) bas = y
      }
    }
  }
  return droite < 0 ? null : { x: gauche, y: haut, w: droite - gauche + 1, h: bas - haut + 1 }
}

/**
 * Dimensions qu'annonce un SVG : sa `viewBox`, à défaut sa largeur et sa hauteur. Les
 * navigateurs ne s'accordent pas sur la taille « naturelle » d'un SVG qui n'en déclare pas ;
 * la lire dans le fichier donne le même résultat partout.
 */
export function tailleSvg(texte: string): { w: number; h: number } | null {
  const racine = /<svg\b[^>]*>/i.exec(texte.slice(0, 20_000))?.[0]
  if (!racine) return null
  const attribut = (nom: string) => new RegExp(`\\s${nom}\\s*=\\s*["']([^"']*)["']`, 'i').exec(racine)?.[1]
  const borne = (n: number) => (Number.isFinite(n) && n > 0 && n <= 100_000 ? n : null)
  const boite = attribut('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (boite?.length === 4) {
    const w = borne(boite[2])
    const h = borne(boite[3])
    if (w && h) return { w, h }
  }
  // Une longueur en pourcentage ne dit rien de la taille ; une unité absolue donne au moins
  // les proportions, qui sont tout ce dont l'ajustement a besoin.
  const longueur = (valeur: string | undefined) => {
    const lu = /^\s*([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(valeur ?? '')
    return lu ? borne(Number(lu[1])) : null
  }
  const w = longueur(attribut('width'))
  const h = longueur(attribut('height'))
  return w && h ? { w, h } : null
}

// ── Rapprochement d'un nom et d'un type ─────────────────────────────────────────────────

function normaliser(valeur: string): string {
  return valeur
    // Les ligatures ne se décomposent pas : « coeur » doit valoir « cœur ».
    .replace(/[œŒ]/g, 'oe')
    .replace(/[æÆ]/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export interface TypeConnu {
  id: string
  label: string
  aliases?: readonly string[]
}

/**
 * Type que désigne un nom — celui d'un fichier (« pare-feu.png »), ou une clé du dossier de
 * l'installation. L'identifiant du type d'abord, puis son libellé, puis un de ses synonymes,
 * comparés sans accents ni casse. Pas d'à-peu-près : une image posée sur le mauvais type se
 * verrait sur tous les schémas.
 */
export function typeDuNom(nom: string, types: readonly TypeConnu[]): string | null {
  const cherche = normaliser(nom.replace(/\.[A-Za-z0-9]{2,5}$/, ''))
  if (!cherche) return null
  return (
    types.find((type) => normaliser(type.id) === cherche)?.id ??
    types.find((type) => normaliser(type.label) === cherche)?.id ??
    types.find((type) => (type.aliases ?? []).some((alias) => normaliser(alias) === cherche))?.id ??
    null
  )
}

// ── Lots ────────────────────────────────────────────────────────────────────────────────

export interface LotLu {
  images: Map<string, ImageType>
  /** Entrées écartées : clé invalide, image refusée, ou au-delà du nombre admis. */
  ecartees: number
}

/**
 * Lit un lot d'images : `{ "format": "netschema-images-types", "images": { "<type>": {…} } }`.
 * Le fichier vient d'ailleurs ; rien n'en est gardé qui n'ait été contrôlé.
 */
export function lireLot(brut: unknown): LotLu {
  const lu: LotLu = { images: new Map(), ecartees: 0 }
  if (typeof brut !== 'object' || brut === null) throw new Error('Ce fichier n’est pas un lot d’images NetSchema.')
  const source = brut as Record<string, unknown>
  if (source.format !== FORMAT_LOT || typeof source.images !== 'object' || source.images === null) {
    throw new Error('Ce fichier n’est pas un lot d’images NetSchema.')
  }
  for (const [nom, valeur] of Object.entries(source.images as Record<string, unknown>)) {
    const cle = cleDeType(nom)
    const image = cle && lu.images.size < IMAGES_MAX ? lireImage(valeur) : null
    if (cle && image) lu.images.set(cle, image)
    else lu.ecartees += 1
  }
  return lu
}

/** Écrit un lot, prêt à être importé sur un autre poste ou déposé dans `symboles/index.json`. */
export function ecrireLot(images: ReadonlyMap<string, ImageType>): string {
  return JSON.stringify({ format: FORMAT_LOT, version: 1, images: Object.fromEntries(images) }, null, 1)
}

// ── Registre ────────────────────────────────────────────────────────────────────────────

const installation = new Map<string, ImageType>()
let poste: Map<string, ImageType> | null = null

/** Les images du poste, relues du navigateur à la première demande. */
function duPoste(): Map<string, ImageType> {
  if (poste) return poste
  poste = new Map()
  try {
    const brut = typeof localStorage !== 'undefined' ? localStorage.getItem(CLE_STOCKAGE) : null
    if (brut) poste = lireLot(JSON.parse(brut)).images
  } catch {
    // Stockage illisible ou contenu abîmé : on repart sans image, les silhouettes suffisent.
  }
  return poste
}

function enregistrer(images: Map<string, ImageType>): boolean {
  try {
    if (images.size === 0) localStorage.removeItem(CLE_STOCKAGE)
    else localStorage.setItem(CLE_STOCKAGE, ecrireLot(images))
    return true
  } catch {
    // Navigateur plein, ou stockage interdit : l'appelant annule et le dit.
    return false
  }
}

/** L'image d'un type, s'il en a une : celle du poste, à défaut celle de l'installation. */
export function imageDuType(type: string): ImageType | null {
  return duPoste().get(type) ?? installation.get(type) ?? null
}

export function provenanceDuType(type: string): Provenance | null {
  return duPoste().has(type) ? 'poste' : installation.has(type) ? 'installation' : null
}

/** Types qui ont une image, toutes provenances confondues. */
export function typesImages(): { type: string; provenance: Provenance }[] {
  const types = new Map<string, Provenance>()
  for (const type of installation.keys()) types.set(type, 'installation')
  for (const type of duPoste().keys()) types.set(type, 'poste')
  return [...types].map(([type, provenance]) => ({ type, provenance }))
}

export function imagesDuPoste(): ReadonlyMap<string, ImageType> {
  return duPoste()
}

export type Resultat = { ok: true } | { ok: false; raison: string }

const PLEIN = 'Le navigateur n’a plus de place pour garder cette image : retirez-en d’autres, ou choisissez une image plus légère.'

/** Donne une image à un type, sur ce poste. */
export function definirImage(type: string, image: ImageType): Resultat {
  const cle = cleDeType(type)
  const controlee = lireImage(image)
  if (!cle || !controlee) return { ok: false, raison: 'Cette image ne peut pas être gardée.' }
  const images = duPoste()
  if (!images.has(cle) && images.size >= IMAGES_MAX) {
    return { ok: false, raison: `Un poste garde ${IMAGES_MAX} images au plus : retirez-en avant d’en ajouter.` }
  }
  const avant = images.get(cle)
  images.set(cle, controlee)
  if (enregistrer(images)) return { ok: true }
  if (avant) images.set(cle, avant)
  else images.delete(cle)
  return { ok: false, raison: PLEIN }
}

/** Retire l'image qu'un type avait sur ce poste : il retrouve celle de l'installation, ou sa silhouette. */
export function retirerImage(type: string): void {
  const images = duPoste()
  if (images.delete(type)) enregistrer(images)
}

/**
 * Ajoute au poste les images d'un lot ; celles qu'il portait déjà pour les mêmes types sont
 * remplacées. Rien n'est gardé si le navigateur ne peut pas tout enregistrer.
 */
export function ajouterLot(lot: ReadonlyMap<string, ImageType>): Resultat & { ajoutees?: number } {
  const images = duPoste()
  const avant = new Map(images)
  let ajoutees = 0
  for (const [type, image] of lot) {
    if (!images.has(type) && images.size >= IMAGES_MAX) break
    images.set(type, image)
    ajoutees += 1
  }
  if (enregistrer(images)) return { ok: true, ajoutees }
  poste = avant
  return { ok: false, raison: PLEIN }
}

/** Remplace les images de l'installation — appelé une fois, au démarrage. */
export function reglerImagesInstallation(images: ReadonlyMap<string, ImageType>): void {
  installation.clear()
  for (const [type, image] of images) {
    const cle = cleDeType(type)
    const controlee = lireImage(image)
    if (cle && controlee && installation.size < IMAGES_MAX) installation.set(cle, controlee)
  }
}

/** Pour les essais : oublie ce qui a été lu du navigateur. */
export function oublierImages(): void {
  poste = null
  installation.clear()
}
