/**
 * Trimestres, semestres et années — les périodes du bilan d'activité.
 *
 * Périodes CIVILES : T1 = janvier-mars, S1 = janvier-juin. Un exercice décalé se
 * paramétrerait, mais tant que personne ne l'a demandé, un décalage silencieux ferait plus
 * de dégâts qu'il n'en éviterait : un bilan « T4 » qui ne couvre pas octobre-décembre ne se
 * remarque qu'une fois la réunion commencée.
 */

export type Granularite = 'trimestre' | 'semestre' | 'annee';

export const GRANULARITES: Granularite[] = ['trimestre', 'semestre', 'annee'];

export interface Periode {
  granularite: Granularite;
  annee: number;
  /** 1 à 4 pour un trimestre, 1 ou 2 pour un semestre, 1 pour une année. */
  rang: number;
  /** « 2026-T4 », « 2026-S2 », « 2026 » — la clé de rangement et d'enregistrement. */
  id: string;
  /** « T4 2026 », « S2 2026 », « 2026 ». */
  libelle: string;
  /** Premier et dernier jour, en ISO. */
  debut: string;
  fin: string;
}

const LONGUEUR: Record<Granularite, number> = { trimestre: 3, semestre: 6, annee: 12 };

function iso(annee: number, moisIndex: number, jour: number): string {
  return `${annee}-${String(moisIndex + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

export function periode(granularite: Granularite, annee: number, rang: number): Periode {
  const longueur = LONGUEUR[granularite];
  const premierMois = (rang - 1) * longueur;
  const dernierMois = premierMois + longueur - 1;
  const prefixe = granularite === 'trimestre' ? 'T' : granularite === 'semestre' ? 'S' : '';
  const id = prefixe ? `${annee}-${prefixe}${rang}` : `${annee}`;
  return {
    granularite,
    annee,
    rang,
    id,
    libelle: prefixe ? `${prefixe}${rang} ${annee}` : String(annee),
    debut: iso(annee, premierMois, 1),
    fin: iso(annee, dernierMois, new Date(annee, dernierMois + 1, 0).getDate()),
  };
}

/** La période de cette granularité qui contient cette date. */
export function periodeContenant(date: Date, granularite: Granularite): Periode {
  const rang = granularite === 'annee' ? 1 : Math.floor(date.getMonth() / LONGUEUR[granularite]) + 1;
  return periode(granularite, date.getFullYear(), rang);
}

export function periodePrecedente(p: Periode): Periode {
  const max = 12 / LONGUEUR[p.granularite];
  return p.rang > 1 ? periode(p.granularite, p.annee, p.rang - 1) : periode(p.granularite, p.annee - 1, max);
}

export function periodeSuivante(p: Periode): Periode {
  const max = 12 / LONGUEUR[p.granularite];
  return p.rang < max ? periode(p.granularite, p.annee, p.rang + 1) : periode(p.granularite, p.annee + 1, 1);
}

/** Relit un identifiant (« 2026-T4 ») ; null si la forme n'est pas reconnue. */
export function periodeDepuisId(id: string): Periode | null {
  const m = /^(\d{4})(?:-([TS])([1-4]))?$/.exec(id.trim());
  if (!m) return null;
  const annee = Number(m[1]);
  if (!m[2]) return periode('annee', annee, 1);
  const granularite: Granularite = m[2] === 'T' ? 'trimestre' : 'semestre';
  const rang = Number(m[3]);
  if (granularite === 'semestre' && rang > 2) return null;
  return periode(granularite, annee, rang);
}

/** Les clés « AAAA-MM » des mois de la période, dans l'ordre. */
export function moisDeLaPeriode(p: Periode): string[] {
  const premier = Number(p.debut.slice(5, 7)) - 1;
  return Array.from({ length: LONGUEUR[p.granularite] }, (_, i) => {
    const d = new Date(p.annee, premier + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

/** La période est-elle entièrement passée à cette date ? Un bilan ne s'arrête pas avant. */
export function periodeClose(p: Periode, maintenant: Date): boolean {
  return p.fin < maintenant.toISOString().slice(0, 10);
}

/**
 * Les périodes que la réunion de ce vendredi clôture.
 *
 * C'est le DERNIER vendredi du dernier mois de la période : la réunion suivante tomberait
 * dans la période d'après, et le bilan arriverait avec cinq semaines de retard. Un vendredi
 * de fin décembre clôture donc à la fois le trimestre, le semestre et l'année — les trois
 * sections se suivent, ce qui est l'ordre dans lequel on les lit.
 */
export function cloturesDuVendredi(vendredi: Date): Periode[] {
  const mois = vendredi.getMonth();
  const dernierJour = new Date(vendredi.getFullYear(), mois + 1, 0).getDate();
  // Dernier vendredi du mois : il reste moins de sept jours avant le changement de mois.
  if (vendredi.getDay() !== 5 || dernierJour - vendredi.getDate() >= 7) return [];
  const closes: Periode[] = [];
  for (const g of GRANULARITES) {
    const p = periodeContenant(vendredi, g);
    if (p.fin.slice(0, 7) === `${vendredi.getFullYear()}-${String(mois + 1).padStart(2, '0')}`) closes.push(p);
  }
  return closes;
}

/** La prochaine clôture à partir de cette date — pour annoncer « prochain bilan le … ». */
export function prochaineCloture(depuis: Date): { date: Date; periodes: Periode[] } | null {
  const d = new Date(depuis.getFullYear(), depuis.getMonth(), depuis.getDate());
  for (let i = 0; i <= 400; i++) {
    const jour = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    const closes = cloturesDuVendredi(jour);
    if (closes.length > 0) return { date: jour, periodes: closes };
  }
  return null;
}
