/**
 * Silhouettes des équipements, pour l'apparence « symboles ».
 *
 * Un outil de dessin de réseau reconnaît un équipement à sa forme avant de lire son nom : le
 * palet d'un routeur, le mur d'un pare-feu, le nuage d'un opérateur. Ce module dit quelle
 * forme porte chaque type — rien de plus : le dessin lui-même est dans `Symbole.tsx`.
 *
 * Les formes sont dessinées par l'application. Elles reprennent des conventions de métier
 * (tout le monde dessine un routeur en palet), pas les gabarits d'un éditeur : ceux-là sont
 * des œuvres protégées, que l'on n'a pas le droit de redistribuer.
 *
 * Seize silhouettes suffisent pour une centaine de types parce que le pictogramme du type
 * vient préciser la forme : un contrôleur Wi-Fi et un serveur de consoles sont tous deux un
 * boîtier, frappé chacun de son pictogramme.
 */

export type Silhouette =
  | 'nuage'
  | 'routeur'
  | 'commutateur'
  | 'chassis'
  | 'parefeu'
  | 'bouclier'
  | 'serveur'
  | 'baie'
  | 'stockage'
  | 'borne'
  | 'poste'
  | 'imprimante'
  | 'telephone'
  | 'camera'
  | 'boitier'
  | 'service'

/** Types du catalogue embarqué : la forme est choisie un par un. */
const PAR_TYPE: Record<string, Silhouette> = {
  // Extérieur & opérateurs
  internet: 'nuage',
  cloud: 'nuage',
  wan: 'nuage',
  'sase-pop': 'nuage',
  cdn: 'nuage',
  'ddos-scrubbing': 'bouclier',
  satellite: 'borne',
  modem: 'boitier',
  nid: 'boitier',
  // Périmètre & routage
  router: 'routeur',
  sdwan: 'routeur',
  'router-5g': 'routeur',
  dwdm: 'boitier',
  'wifi-bridge': 'borne',
  // Sécurité
  firewall: 'parefeu',
  ngfw: 'parefeu',
  loadbalancer: 'boitier',
  'vpn-concentrator': 'boitier',
  'api-gateway': 'service',
  waf: 'bouclier',
  ips: 'bouclier',
  ztna: 'bouclier',
  swg: 'bouclier',
  'email-security': 'bouclier',
  // Commutation
  'core-switch': 'chassis',
  switch: 'commutateur',
  spine: 'commutateur',
  leaf: 'commutateur',
  'network-tap': 'boitier',
  'san-switch': 'commutateur',
  // Sans fil & accès
  'access-switch': 'commutateur',
  wifi: 'borne',
  wifi7: 'borne',
  'wlan-controller': 'boitier',
  nac: 'boitier',
  olt: 'chassis',
  ont: 'boitier',
  // Calcul
  server: 'serveur',
  hypervisor: 'serveur',
  witness: 'serveur',
  'gpu-server': 'serveur',
  hci: 'baie',
  baremetal: 'serveur',
  rack: 'baie',
  // Données
  storage: 'stockage',
  backup: 'stockage',
  'managed-db': 'stockage',
  'object-storage': 'stockage',
  'nvme-storage': 'stockage',
  'tape-backup': 'stockage',
  // Utilisateurs
  workstation: 'poste',
  printer: 'imprimante',
  phone: 'telephone',
  camera: 'camera',
  // Énergie
  ups: 'baie',
  pdu: 'boitier',
  generator: 'baie',
  cooling: 'baie',
  // Conteneurs & cloud
  'cloud-region': 'nuage',
  vpc: 'nuage',
  'cloud-interconnect': 'nuage',
  // Voix
  ipbx: 'serveur',
  'voice-gateway': 'boitier',
  sbc: 'bouclier',
  dect: 'borne',
  visio: 'poste',
  hsm: 'boitier',
}

/** Types venus d'un lot ajouté : la forme se déduit du pictogramme qu'ils désignent. */
const PAR_PICTOGRAMME: Record<string, Silhouette> = {
  globe: 'nuage',
  'globe-grid': 'nuage',
  'globe-arrows': 'nuage',
  cloud: 'nuage',
  'cloud-shield': 'nuage',
  'cloud-link': 'nuage',
  router: 'routeur',
  'router-cloud': 'routeur',
  switch: 'commutateur',
  spine: 'commutateur',
  leaf: 'commutateur',
  'san-switch': 'commutateur',
  'switch-core': 'chassis',
  firewall: 'parefeu',
  'firewall-plus': 'parefeu',
  shield: 'bouclier',
  'shield-lock': 'bouclier',
  'shield-check': 'bouclier',
  'mail-shield': 'bouclier',
  server: 'serveur',
  hypervisor: 'serveur',
  gpu: 'serveur',
  rack: 'baie',
  database: 'stockage',
  backup: 'stockage',
  bucket: 'stockage',
  tape: 'stockage',
  wifi: 'borne',
  antenna: 'borne',
  satellite: 'borne',
  'dish-link': 'borne',
  workstation: 'poste',
  printer: 'imprimante',
  phone: 'telephone',
  camera: 'camera',
  cube: 'service',
  cubes: 'service',
  'cubes-control': 'service',
  lambda: 'service',
  queue: 'service',
  registry: 'service',
  mesh: 'service',
}

/** À défaut, la famille donne la forme la plus courante chez elle. */
const PAR_FAMILLE: Record<string, Silhouette> = {
  'Extérieur & opérateurs': 'nuage',
  'Périmètre & routage': 'routeur',
  Sécurité: 'bouclier',
  'Commutation & fabric': 'commutateur',
  'Sans fil & accès': 'borne',
  'Câblage & exploitation': 'boitier',
  'Calcul & virtualisation': 'serveur',
  'Conteneurs & cloud': 'service',
  'Données & sauvegarde': 'stockage',
  'Identité & supervision': 'serveur',
  'Voix & collaboration': 'boitier',
  'Industriel (OT)': 'boitier',
  'Utilisateurs & périphériques': 'poste',
  'Énergie & environnement': 'baie',
}

/**
 * Ce que chaque silhouette occupe réellement dans son cadre de 64 × 48 : gauche, droite, haut,
 * bas. Un serveur est un pavé étroit, un commutateur une galette large — les liaisons ne
 * viennent pas les toucher sur la même largeur. À tenir à jour avec les dessins de
 * `Symbole.tsx` : un trait accroché hors de cette emprise s'arrête à côté de la figure.
 */
const EMPRISES: Record<Silhouette, [number, number, number, number]> = {
  nuage: [4.2, 59, 4.3, 41.9],
  routeur: [6, 58, 7, 43],
  commutateur: [4, 60, 11, 38],
  chassis: [9, 56, 7, 44],
  parefeu: [7, 57, 7, 44],
  bouclier: [12, 52, 3.5, 44.8],
  serveur: [17, 48, 4, 45],
  baie: [16, 49, 3, 47],
  stockage: [14, 50, 4.5, 43.5],
  borne: [13, 53, 2, 42],
  poste: [9, 55, 4.5, 44.6],
  imprimante: [7, 56, 4, 43],
  telephone: [8, 56, 9, 43],
  camera: [8, 55.5, 11.5, 42.5],
  boitier: [6, 59, 12, 41],
  service: [12, 52, 2.5, 45.5],
}

/**
 * Demi-étendue d'une silhouette autour du centre de son cadre, dans le repère du dessin :
 * en largeur pour des liaisons qui arrivent par le haut ou le bas, en hauteur pour celles qui
 * arrivent par les flancs. C'est le plus court des deux côtés qui compte.
 */
export function demiEmprise(silhouette: Silhouette, enLargeur: boolean): number {
  const [gauche, droite, haut, bas] = EMPRISES[silhouette]
  return enLargeur ? Math.min(32 - gauche, droite - 32) : Math.min(24 - haut, bas - 24)
}

export function silhouetteDe(type: { id: string; icon: string; family: string }): Silhouette {
  // `Object.hasOwn` : un type nommé « constructor » ne doit pas trouver une méthode d'objet.
  if (Object.hasOwn(PAR_TYPE, type.id)) return PAR_TYPE[type.id]
  if (Object.hasOwn(PAR_PICTOGRAMME, type.icon)) return PAR_PICTOGRAMME[type.icon]
  if (Object.hasOwn(PAR_FAMILLE, type.family)) return PAR_FAMILLE[type.family]
  return 'boitier'
}

/**
 * Pictogramme que la silhouette dit déjà à elle seule : le frapper en plus serait redire.
 * Un palet *est* un routeur ; le même palet frappé d'une antenne est un routeur 5G.
 */
const DEJA_DIT: Record<Silhouette, string[]> = {
  nuage: ['cloud'],
  routeur: ['router'],
  commutateur: ['switch'],
  chassis: ['switch-core'],
  parefeu: ['firewall'],
  bouclier: ['shield'],
  serveur: ['server'],
  baie: ['rack'],
  stockage: ['database'],
  borne: ['wifi'],
  poste: ['workstation'],
  imprimante: ['printer'],
  telephone: ['phone'],
  camera: ['camera'],
  boitier: [],
  service: [],
}

/** Vrai si le pictogramme du type apporte une précision que la silhouette ne donne pas. */
export function pictogrammeUtile(silhouette: Silhouette, pictogramme: string): boolean {
  if (silhouette === 'imprimante' || silhouette === 'telephone' || silhouette === 'camera') return false
  return !DEJA_DIT[silhouette].includes(pictogramme)
}

export interface Teintes {
  /** Face éclairée (le dessus). */
  clair: string
  /** Face principale (la façade). */
  base: string
  /** Face dans l'ombre (le flanc). */
  fonce: string
  /** Contour. */
  trait: string
  /** Fond très clair, pour les formes qui ne sont pas un volume (le nuage). */
  pale: string
}

function composantes(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = Number.parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Mélange deux couleurs `#rrggbb` ; `part` est la part de la seconde, de 0 à 1. */
export function melanger(couleur: string, vers: string, part: number): string {
  const a = composantes(couleur)
  const b = composantes(vers)
  if (!a || !b) return couleur
  const p = Math.max(0, Math.min(1, part))
  const canal = (i: number) =>
    Math.round(a[i] + (b[i] - a[i]) * p)
      .toString(16)
      .padStart(2, '0')
  return `#${canal(0)}${canal(1)}${canal(2)}`
}

/**
 * Les faces d'un volume, tirées de la couleur de la famille : le code couleur du schéma reste
 * le même d'une apparence à l'autre, un commutateur d'accès reste vert.
 */
export function teintes(accent: string): Teintes {
  return {
    clair: melanger(accent, '#ffffff', 0.5),
    base: melanger(accent, '#ffffff', 0.1),
    fonce: melanger(accent, '#0f172a', 0.3),
    trait: melanger(accent, '#0f172a', 0.55),
    pale: melanger(accent, '#ffffff', 0.84),
  }
}
