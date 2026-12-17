import { demiAccroche } from './accroches'
import { tracerPlan, type PlanTrace } from './plan'
import { preparerDemande, type EntreesPlan, type ReponsePlan } from './planDemande'

/**
 * Le plan, suivi d'un changement à l'autre.
 *
 * Tracer un plan en entier coûte quelques millisecondes quand il est rangé, une fraction de
 * seconde quand il est grand et posé à la main. Or le plan de travail redemande le tracé à
 * chaque modification du document : une lettre tapée dans un nom, une adresse saisie, un
 * équipement posé. Refaire tout le calcul à chaque fois, c'est figer l'écran à chaque frappe.
 *
 * Trois règles l'évitent :
 *
 * 1. **Ce qui se trace pareil n'est pas retracé.** Les plans complets sont gardés en mémoire ;
 *    si le plan demandé a les mêmes places, les mêmes liaisons et les mêmes cadres que l'un
 *    d'eux, on le reprend. Renommer ne coûte plus rien, annuler non plus, revenir sur une
 *    page déjà vue non plus.
 * 2. **Sur un plan long à tracer, on ne reprend que ce qui a changé.** Les liaisons que la
 *    modification touche sont retracées autour des autres, tout de suite.
 * 3. **Le plan complet est refait à côté.** Un ouvrier le calcule hors du fil principal ; le
 *    plan de travail le prend quand il arrive. Sans ouvrier — navigateur qui les refuse,
 *    fichier ouvert depuis le disque — il est refait ici, quand la main est levée.
 *
 * Le plan affiché au repos ne dépend donc toujours que de ce que le schéma contient, pas du
 * chemin pris pour y arriver : c'est ce que les essais vérifient.
 */

/**
 * Durée d'un tracé complet, en millisecondes, au-delà de laquelle il se sent sous la main.
 * En dessous, on trace tout, tout de suite : le plan est exact sans attendre.
 */
const SEUIL_LENT = 50
/** Plans complets gardés en mémoire : de quoi annuler quelques fois et changer de page. */
const MEMOIRE = 8
/** Silence attendu avant de demander le plan complet à l'ouvrier. */
const ATTENTE = 120
/** Sans ouvrier, le calcul fige l'écran : on attend que l'utilisateur ait levé la main. */
const REPOS = 500

interface Demande {
  numero: number
  entrees: EntreesPlan
  pret: () => void
}

/** Réglages du suivi : ceux de l'application par défaut, d'autres pour les essais. */
export interface ReglagesSuivi {
  seuil?: number
  attente?: number
  repos?: number
}

export class SuiviDuPlan {
  private readonly seuil: number
  private readonly attente: number
  private readonly repos: number
  private connus: PlanTrace[] = []
  private dernier: PlanTrace | null = null
  private lent = false
  /** `undefined` : pas encore essayé ; `null` : indisponible ici. */
  private ouvrier: Worker | null | undefined = undefined
  private numero = 0
  private minuterie: ReturnType<typeof setTimeout> | undefined
  /** Demande que l'ouvrier est en train de traiter. */
  private enCours: Demande | null = null
  /** Demande plus récente, à lui confier dès qu'il aura rendu la précédente. */
  private suivante: Demande | null = null
  /** Entrées pour lesquelles un plan complet vient d'arriver. */
  private recuPour: EntreesPlan | null = null
  /** Plans complets rendus par l'ouvrier, et plans complets refaits ici faute d'ouvrier. */
  private rendus = 0
  private surPlace = 0

  constructor(reglages: ReglagesSuivi = {}) {
    this.seuil = reglages.seuil ?? SEUIL_LENT
    this.attente = reglages.attente ?? ATTENTE
    this.repos = reglages.repos ?? REPOS
  }

  /** Le tracé à afficher maintenant. Provisoire s'il n'a repris qu'une partie des liaisons. */
  tracer(entrees: EntreesPlan, enGeste: boolean): PlanTrace {
    const options = {
      style: entrees.style,
      direction: entrees.direction,
      cadres: entrees.cadres,
      faisceaux: entrees.faisceaux,
      aspect: entrees.aspect,
      connus: this.connus,
    }
    const debut = performance.now()
    let plan = tracerPlan(entrees.nodes, entrees.links, {
      ...options,
      precedent: enGeste || this.lent ? this.dernier ?? undefined : undefined,
    })
    if (plan.provisoire && !enGeste && this.recuPour === entrees) {
      /*
        L'ouvrier a rendu un plan pour ces entrées mêmes, et il ne leur correspond pas : les
        deux fils ne voient pas le même plan. On ne s'y fie plus, et on trace ici.
      */
      this.congedier()
      plan = tracerPlan(entrees.nodes, entrees.links, options)
    }
    if (!plan.provisoire) {
      if (!plan.deMemoire) this.lent = performance.now() - debut > this.seuil
      this.retenir(plan)
    }
    return plan
  }

  /**
   * Demande le plan complet de ces entrées, dont on n'affiche pour l'instant qu'une retouche.
   * `pret` est appelé quand il est en mémoire : il suffit alors de redemander le tracé.
   * Rend de quoi annuler la demande si le plan change avant.
   */
  completer(entrees: EntreesPlan, pret: () => void): () => void {
    clearTimeout(this.minuterie)
    this.numero += 1
    const demande: Demande = { numero: this.numero, entrees, pret }
    this.minuterie = setTimeout(() => this.lancer(demande), this.embaucher() ? this.attente : this.repos)
    return () => {
      if (this.numero !== demande.numero) return
      clearTimeout(this.minuterie)
      this.numero += 1
      this.suivante = null
    }
  }

  /** Oublie tout : plans gardés, demande en cours, ouvrier. */
  arreter(): void {
    clearTimeout(this.minuterie)
    this.numero += 1
    this.ouvrier?.terminate()
    this.ouvrier = undefined
    this.enCours = null
    this.suivante = null
    this.connus = []
    this.dernier = null
    this.recuPour = null
    this.lent = false
    this.rendus = 0
    this.surPlace = 0
  }

  /** Le dernier tracé complet a-t-il été long ? (Pour les essais et le diagnostic.) */
  get estLent(): boolean {
    return this.lent
  }

  /** Où en est le suivi : pour les essais dans le navigateur et le diagnostic. */
  get etat() {
    return {
      lent: this.lent,
      ouvrier: this.ouvrier === undefined ? 'pas encore demandé' : this.ouvrier ? 'au travail' : 'absent',
      enAttente: this.enCours !== null || this.suivante !== null,
      connus: this.connus.length,
      rendus: this.rendus,
      surPlace: this.surPlace,
    }
  }

  private retenir(plan: PlanTrace): void {
    this.dernier = plan
    // Un plan repris de la mémoire remonte en tête, sans y entrer deux fois.
    this.connus = [plan, ...this.connus.filter((connu) => connu.memoire !== plan.memoire)].slice(0, MEMOIRE)
  }

  private lancer(demande: Demande): void {
    if (demande.numero !== this.numero) return
    const ouvrier = this.embaucher()
    if (!ouvrier) {
      this.tracerIci(demande)
      return
    }
    if (this.enCours) {
      // Une demande à la fois : il finit la sienne, puis prend la plus récente.
      this.suivante = demande
      return
    }
    this.enCours = demande
    ouvrier.postMessage(preparerDemande(demande.numero, demande.entrees, demiAccroche))
  }

  /** Sans ouvrier : le plan complet est tracé ici, une fois le navigateur au repos. */
  private tracerIci(demande: Demande): void {
    const calculer = () => {
      if (demande.numero !== this.numero) return
      const debut = performance.now()
      const plan = tracerPlan(demande.entrees.nodes, demande.entrees.links, {
        style: demande.entrees.style,
        direction: demande.entrees.direction,
        cadres: demande.entrees.cadres,
        faisceaux: demande.entrees.faisceaux,
        aspect: demande.entrees.aspect,
      })
      this.lent = performance.now() - debut > this.seuil
      this.surPlace += 1
      this.retenir(plan)
      demande.pret()
    }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(calculer, { timeout: 1500 })
    else calculer()
  }

  private recevoir(reponse: ReponsePlan): void {
    const demande = this.enCours
    this.enCours = null
    const attendue = this.suivante
    this.suivante = null
    if (!reponse.plan || reponse.erreur) {
      // Un calcul qui échoue à côté réussira peut-être ici ; en tout cas on ne le redemande pas là-bas.
      this.congedier()
      const reprise = attendue ?? demande
      if (reprise && reprise.numero === this.numero) this.tracerIci(reprise)
      return
    }
    if (demande && demande.numero === this.numero && reponse.numero === demande.numero) {
      this.lent = reponse.duree > this.seuil
      this.recuPour = demande.entrees
      this.rendus += 1
      this.retenir(reponse.plan)
      demande.pret()
    }
    if (attendue) this.lancer(attendue)
  }

  /** L'ouvrier, créé à la première demande. `null` là où il ne peut pas exister. */
  private embaucher(): Worker | null {
    if (this.ouvrier !== undefined) return this.ouvrier
    this.ouvrier = null
    if (typeof Worker !== 'function') return null
    try {
      const ouvrier = new Worker(new URL('./planOuvrier.ts', import.meta.url), { type: 'module' })
      ouvrier.onmessage = (message: MessageEvent<ReponsePlan>) => this.recevoir(message.data)
      // Script refusé, navigateur qui n'en veut pas : on s'en passe, et on rattrape la demande.
      ouvrier.onerror = () => {
        const perdue = this.suivante ?? this.enCours
        this.congedier()
        if (perdue && perdue.numero === this.numero) this.tracerIci(perdue)
      }
      this.ouvrier = ouvrier
    } catch {
      this.ouvrier = null
    }
    return this.ouvrier
  }

  private congedier(): void {
    this.ouvrier?.terminate()
    this.ouvrier = null
    this.enCours = null
    this.suivante = null
  }
}

/** Le suivi du plan de travail : il survit aux changements de module et de page. */
export const suiviDuPlan = new SuiviDuPlan()
