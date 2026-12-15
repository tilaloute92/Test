import { useMemo, useState } from 'react';
import { useStore } from '../store/useStore';
import { useAuteur } from '../hooks/useAuteur';
import { useConfirm } from './ConfirmProvider';
import { bilanActivite, ecartBilans, NATURES_BILAN, type BilanActivite } from '../lib/bilan';
import { COULEUR_NATURE } from '../lib/meetingReport';
import {
  GRANULARITES,
  periodeContenant,
  periodePrecedente,
  periodeSuivante,
  type Granularite,
  type Periode,
} from '../lib/periodes';
import { CATALOGUE, definition, depuisCatalogue, mesurer, valeurEnClair, type MesureIndicateur } from '../lib/indicateurs';
import { Avatar, Card, PrintButton, PrintHeader } from './ui';
import type { CleIndicateur, EtatObjectif, Indicateur, ObjectifAnnuel } from '../types';

/**
 * Bilan, perspectives et plan annuel — l'écran où se prépare ce qui sera lu en réunion.
 *
 * La séparation qui structure tout : à GAUCHE ce que disent les données, calculé et non
 * modifiable ; à DROITE ce que l'équipe en dit, écrit à la main. Laisser corriger les
 * chiffres à côté du texte ferait un bilan qu'on peut réécrire, donc un bilan qui ne vaut
 * pas d'être lu.
 */

const ETATS_OBJECTIF: { valeur: EtatObjectif; libelle: string; classe: string }[] = [
  { valeur: 'a_lancer', libelle: 'À lancer', classe: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
  { valeur: 'en_cours', libelle: 'En cours', classe: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' },
  { valeur: 'atteint', libelle: 'Atteint', classe: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' },
  { valeur: 'abandonne', libelle: 'Abandonné', classe: 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500' },
];

function etatObjectif(etat: EtatObjectif) {
  return ETATS_OBJECTIF.find((e) => e.valeur === etat) ?? ETATS_OBJECTIF[0];
}

export function BilanView({ canEdit = true }: { canEdit?: boolean }) {
  const { tasks, timeEntries, members, absences, chargeArchive, perspectives, setPerspective } = useStore();
  const auteur = useAuteur();
  const maintenant = useMemo(() => new Date(), []);

  const [granularite, setGranularite] = useState<Granularite>('trimestre');
  // On ouvre sur la période PRÉCÉDENTE : celle qui est terminée, donc celle dont on fait le
  // bilan. Ouvrir sur la période en cours montrerait un bilan incomplet comme s'il était fini.
  const [p, setP] = useState<Periode>(() => periodePrecedente(periodeContenant(new Date(), 'trimestre')));

  const changerGranularite = (g: Granularite) => {
    setGranularite(g);
    setP(periodePrecedente(periodeContenant(maintenant, g)));
  };

  const bilan = useMemo(
    () => bilanActivite({ periode: p, tasks, timeEntries, members, absences, archive: chargeArchive, maintenant }),
    [p, tasks, timeEntries, members, absences, chargeArchive, maintenant]
  );
  const precedent = useMemo(
    () => bilanActivite({ periode: periodePrecedente(p), tasks, timeEntries, members, absences, archive: chargeArchive, maintenant }),
    [p, tasks, timeEntries, members, absences, chargeArchive, maintenant]
  );
  const ecart = ecartBilans(bilan, precedent);

  const suivante = periodeSuivante(p);
  const courante = perspectives.find((x) => x.periodeId === p.id);
  const annoncePrecedemment = perspectives.find((x) => x.periodeId === periodePrecedente(p).id);
  const [texte, setTexte] = useState<string | null>(null);
  const valeurTexte = texte ?? courante?.perspectives ?? '';
  const modifie = texte !== null && texte !== (courante?.perspectives ?? '');

  const enregistrer = (etat?: 'brouillon' | 'arrete') => {
    setPerspective(p.id, { perspectives: valeurTexte, ...(etat ? { etat } : {}) }, auteur);
    setTexte(null);
  };

  return (
    <div className="space-y-5">
      <PrintHeader title={`Bilan ${p.libelle}`} />

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {GRANULARITES.map((g) => (
          <button
            key={g}
            onClick={() => changerGranularite(g)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              granularite === g
                ? 'bg-violet-600 text-white'
                : 'border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {g === 'trimestre' ? 'Trimestre' : g === 'semestre' ? 'Semestre' : 'Année'}
          </button>
        ))}
        <div className="ml-2 flex items-center gap-1">
          <button onClick={() => setP(periodePrecedente(p))} className="btn-ghost text-xs" title="Période précédente">
            ◀
          </button>
          <span className="min-w-20 text-center text-sm font-semibold text-slate-900 dark:text-white">{p.libelle}</span>
          <button onClick={() => setP(periodeSuivante(p))} className="btn-ghost text-xs" title="Période suivante">
            ▶
          </button>
        </div>
        {!bilan.close && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
            Période en cours — point d'étape, pas un bilan
          </span>
        )}
        <span className="ml-auto"><PrintButton /></span>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4 p-4">
          <h2 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Ce que disent les données · {p.libelle}
          </h2>
          <BarresNature bilan={bilan} />
          <Tuiles bilan={bilan} ecart={ecart} libellePrecedent={periodePrecedente(p).libelle} />
          {bilan.projets.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Projets les plus servis :{' '}
              {bilan.projets.map((pr, i) => (
                <span key={pr.nom}>
                  {i > 0 && ' · '}
                  <strong className="text-slate-800 dark:text-slate-100">{pr.nom}</strong> {pr.heures} h
                </span>
              ))}
              {bilan.projetsPartiels && ' — sur les seuls mois encore détaillés.'}
            </p>
          )}
          {bilan.moisSansCompteurs.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              {bilan.moisSansCompteurs.join(', ')} : seules les heures ont été relevées. Les comptages de tâches et d'échéances
              indiquent « non relevé », et non zéro.
            </p>
          )}
        </Card>

        <Card className="space-y-3 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Perspectives {suivante.libelle}</h2>
            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
              votre texte
            </span>
          </div>
          <textarea
            value={valeurTexte}
            onChange={(e) => setTexte(e.target.value)}
            disabled={!canEdit}
            rows={8}
            placeholder={`Ce que l'équipe annonce pour ${suivante.libelle} : ce qui se termine, ce qui démarre, ce qui inquiète.`}
            className="input resize-none"
          />
          {annoncePrecedemment?.perspectives && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
              <strong>Ce qui avait été annoncé pour {p.libelle}</strong> — « {annoncePrecedemment.perspectives} »
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {courante ? (
                <>
                  <span
                    className={`mr-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                      courante.etat === 'arrete'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    }`}
                  >
                    {courante.etat === 'arrete' ? 'Arrêté' : 'Brouillon'}
                  </span>
                  {courante.auteur ? `modifié par ${courante.auteur} ` : ''}
                  le {new Date(courante.modifieLe).toLocaleDateString('fr-FR')}
                </>
              ) : (
                'Rien d’écrit pour cette période.'
              )}
            </span>
            {canEdit && (
              <div className="ml-auto flex gap-2">
                {courante?.etat === 'arrete' ? (
                  <button onClick={() => enregistrer('brouillon')} className="btn-ghost text-xs">
                    Rouvrir
                  </button>
                ) : (
                  <button
                    onClick={() => enregistrer('arrete')}
                    disabled={!valeurTexte.trim()}
                    className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
                  >
                    Arrêter les perspectives
                  </button>
                )}
                <button onClick={() => enregistrer()} disabled={!modifie} className="btn-ghost text-xs">
                  Enregistrer le brouillon
                </button>
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            Tant qu'elles sont en brouillon, le rapport du vendredi ne les reprend pas : une réunion ne doit pas tomber sur une
            phrase à moitié écrite.
          </p>
        </Card>
      </div>

      <PlanAnnuelCard annee={p.annee} canEdit={canEdit} bilanAnnee={null} />
    </div>
  );
}

function BarresNature({ bilan }: { bilan: BilanActivite }) {
  const max = Math.max(...NATURES_BILAN.map((n) => bilan.heures[n]), 1);
  return (
    <div className="space-y-1.5">
      {NATURES_BILAN.map((n) => (
        <div key={n} className="grid grid-cols-[72px_1fr_84px] items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: COULEUR_NATURE[n] }} />
            {n}
          </span>
          <span className="h-2.5 overflow-hidden rounded bg-slate-100 dark:bg-slate-800">
            <span className="block h-full rounded" style={{ background: COULEUR_NATURE[n], width: `${(bilan.heures[n] / max) * 100}%` }} />
          </span>
          <span className="tabular-nums">
            <strong className="text-slate-900 dark:text-white">{bilan.heures[n]} h</strong>{' '}
            <span className="text-slate-400">{bilan.partParNature[n]} %</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function Tuile({ valeur, legende, detail, ton }: { valeur: string; legende: string; detail?: string; ton?: 'bon' | 'alerte' }) {
  return (
    <div className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-700">
      <div className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">{valeur}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{legende}</div>
      {detail && (
        <div
          className={`mt-1 text-[11px] ${
            ton === 'bon' ? 'text-emerald-700 dark:text-emerald-400' : ton === 'alerte' ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'
          }`}
        >
          {detail}
        </div>
      )}
    </div>
  );
}

function Tuiles({
  bilan,
  ecart,
  libellePrecedent,
}: {
  bilan: BilanActivite;
  ecart: ReturnType<typeof ecartBilans>;
  libellePrecedent: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tuile
        valeur={`${bilan.total} h`}
        legende="saisies"
        detail={ecart.totalPct === null ? undefined : `${ecart.totalPct >= 0 ? '+' : ''}${ecart.totalPct} % vs ${libellePrecedent}`}
        ton={ecart.totalPct !== null && ecart.totalPct >= 0 ? 'bon' : 'alerte'}
      />
      <Tuile valeur={`${bilan.tauxOccupation} %`} legende="de la capacité" detail={`${bilan.capacite} h disponibles`} />
      <Tuile
        valeur={bilan.totalTerminees === null ? 'non relevé' : String(bilan.totalTerminees)}
        legende="tâches terminées"
        detail={bilan.terminees ? `dont ${bilan.terminees.Incident} incidents` : undefined}
      />
      <Tuile
        valeur={bilan.echeances && bilan.echeances.avecDate > 0 ? `${bilan.echeances.part} %` : 'non relevé'}
        legende="échéances tenues"
        detail={
          bilan.echeances && bilan.echeances.avecDate > 0
            ? ecart.echeancesPts === null
              ? `${bilan.echeances.tenues} sur ${bilan.echeances.avecDate}`
              : `${ecart.echeancesPts >= 0 ? '+' : ''}${ecart.echeancesPts} pts vs ${libellePrecedent}`
            : undefined
        }
        ton={ecart.echeancesPts !== null && ecart.echeancesPts < 0 ? 'alerte' : 'bon'}
      />
    </div>
  );
}

/** Le plan de développement de l'année : vision, objectifs, indicateurs. */
export function PlanAnnuelCard({ annee, canEdit, bilanAnnee }: { annee: number; canEdit: boolean; bilanAnnee: BilanActivite | null }) {
  const {
    tasks,
    timeEntries,
    members,
    absences,
    chargeArchive,
    plansAnnuels,
    majPlanAnnuel,
    addObjectifAnnuel,
    updateObjectifAnnuel,
    removeObjectifAnnuel,
    addIndicateur,
    updateIndicateur,
    removeIndicateur,
  } = useStore();
  const auteur = useAuteur();
  const confirm = useConfirm();
  const plan = plansAnnuels.find((p) => p.annee === annee);

  // Les indicateurs calculés se mesurent sur l'ANNÉE du plan : un plan annuel se juge sur
  // son année, pas sur le trimestre qu'on regarde par ailleurs.
  const bilan = useMemo(
    () =>
      bilanAnnee ??
      bilanActivite({
        periode: { granularite: 'annee', annee, rang: 1, id: String(annee), libelle: String(annee), debut: `${annee}-01-01`, fin: `${annee}-12-31` },
        tasks,
        timeEntries,
        members,
        absences,
        archive: chargeArchive,
      }),
    [bilanAnnee, annee, tasks, timeEntries, members, absences, chargeArchive]
  );

  const [vision, setVision] = useState<string | null>(null);
  const valeurVision = vision ?? plan?.vision ?? '';

  const [nouvelObjectif, setNouvelObjectif] = useState('');
  const [nouvelIndicateur, setNouvelIndicateur] = useState<CleIndicateur | 'saisi' | ''>('');
  const [libelleSaisi, setLibelleSaisi] = useState('');

  const mesures: MesureIndicateur[] = (plan?.indicateurs ?? []).map((i) => mesurer(i, bilan));

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Plan de développement annuel — {annee}</h2>
        {plan?.modifieLe && (
          <span className="text-[11px] text-slate-400">
            {plan.modifiePar ? `${plan.modifiePar}, ` : ''}
            {new Date(plan.modifieLe).toLocaleDateString('fr-FR')}
          </span>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Vision stratégique</p>
        <textarea
          value={valeurVision}
          onChange={(e) => setVision(e.target.value)}
          onBlur={() => {
            if (vision !== null && vision !== (plan?.vision ?? '')) majPlanAnnuel(annee, { vision }, auteur);
            setVision(null);
          }}
          disabled={!canEdit}
          rows={3}
          placeholder="Où l'équipe veut être au bout de l'année, et pourquoi."
          className="input resize-none"
        />
      </div>

      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Objectifs annuels</p>
        {(plan?.objectifs ?? []).length === 0 ? (
          <p className="text-xs text-slate-400">Aucun objectif. Un plan sans objectif n'engage personne.</p>
        ) : (
          <table className="w-full text-sm">
            <tbody>
              {(plan?.objectifs ?? []).map((o) => (
                <LigneObjectif
                  key={o.id}
                  objectif={o}
                  canEdit={canEdit}
                  membres={members}
                  onChange={(patch) => updateObjectifAnnuel(annee, o.id, patch, auteur)}
                  onRemove={async () => {
                    if (await confirm({ title: "Retirer l'objectif", message: `Retirer « ${o.libelle} » du plan ${annee} ?` }))
                      removeObjectifAnnuel(annee, o.id, auteur);
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
        {canEdit && (
          <div className="mt-2 flex gap-2">
            <input
              value={nouvelObjectif}
              onChange={(e) => setNouvelObjectif(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && nouvelObjectif.trim()) {
                  addObjectifAnnuel(annee, { libelle: nouvelObjectif.trim(), porteurIds: [], etat: 'a_lancer' }, auteur);
                  setNouvelObjectif('');
                }
              }}
              placeholder="Ajouter un objectif pour l'année"
              className="input flex-1"
            />
            <button
              onClick={() => {
                if (!nouvelObjectif.trim()) return;
                addObjectifAnnuel(annee, { libelle: nouvelObjectif.trim(), porteurIds: [], etat: 'a_lancer' }, auteur);
                setNouvelObjectif('');
              }}
              disabled={!nouvelObjectif.trim()}
              className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
            >
              Ajouter
            </button>
          </div>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Indicateurs · mesurés sur {annee}</p>
        {mesures.length === 0 ? (
          <p className="text-xs text-slate-400">Aucun indicateur. Un objectif sans indicateur se juge à l'impression qu'il laisse.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                {['Indicateur', 'Cible', 'Mesuré', 'Écart', 'Source', ''].map((t) => (
                  <th key={t} className="pb-1.5 pr-2 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {mesures.map((m) => (
                <LigneIndicateur
                  key={m.indicateur.id}
                  mesure={m}
                  canEdit={canEdit}
                  onChange={(patch) => updateIndicateur(annee, m.indicateur.id, patch, auteur)}
                  onRemove={async () => {
                    if (await confirm({ title: "Retirer l'indicateur", message: `Retirer « ${m.indicateur.libelle} » du plan ${annee} ?` }))
                      removeIndicateur(annee, m.indicateur.id, auteur);
                  }}
                />
              ))}
            </tbody>
          </table>
        )}
        {canEdit && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              value={nouvelIndicateur}
              onChange={(e) => setNouvelIndicateur(e.target.value as CleIndicateur | 'saisi' | '')}
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="">— Ajouter un indicateur —</option>
              <optgroup label="Mesurés par l'application">
                {CATALOGUE.filter((d) => !(plan?.indicateurs ?? []).some((i) => i.cle === d.cle)).map((d) => (
                  <option key={d.cle} value={d.cle}>
                    {d.libelle}
                  </option>
                ))}
              </optgroup>
              <option value="saisi">Autre — valeur saisie à la main</option>
            </select>
            {nouvelIndicateur === 'saisi' && (
              <input
                value={libelleSaisi}
                onChange={(e) => setLibelleSaisi(e.target.value)}
                placeholder="Nom de l'indicateur"
                className="input w-56"
              />
            )}
            <button
              onClick={() => {
                if (nouvelIndicateur === 'saisi') {
                  if (!libelleSaisi.trim()) return;
                  addIndicateur(annee, { libelle: libelleSaisi.trim(), source: 'saisi', sens: 'min', cible: 0 }, auteur);
                  setLibelleSaisi('');
                } else {
                  const def = definition(nouvelIndicateur as CleIndicateur);
                  if (!def) return;
                  addIndicateur(annee, depuisCatalogue(def), auteur);
                }
                setNouvelIndicateur('');
              }}
              disabled={!nouvelIndicateur || (nouvelIndicateur === 'saisi' && !libelleSaisi.trim())}
              className="btn-ghost text-xs"
            >
              Ajouter l'indicateur
            </button>
            {nouvelIndicateur && nouvelIndicateur !== 'saisi' && (
              <span className="text-[11px] text-slate-400">{definition(nouvelIndicateur as CleIndicateur)?.explication}</span>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] text-slate-400">
          Un indicateur <strong>calculé</strong> se met à jour tout seul à chaque saisie de temps. Un indicateur <strong>saisi</strong>{' '}
          affiche la date de sa dernière saisie — sans elle, un chiffre de l'an dernier ressemblerait à une mesure du jour.
        </p>
      </div>
    </Card>
  );
}

function LigneObjectif({
  objectif,
  canEdit,
  membres,
  onChange,
  onRemove,
}: {
  objectif: ObjectifAnnuel;
  canEdit: boolean;
  membres: { id: string; name: string; color: string; initials: string }[];
  onChange: (patch: Partial<ObjectifAnnuel>) => void;
  onRemove: () => void;
}) {
  const etat = etatObjectif(objectif.etat);
  const porteurs = membres.filter((m) => objectif.porteurIds.includes(m.id));
  return (
    <tr className="border-t border-slate-100 dark:border-slate-800">
      <td className="py-2 pr-2 text-slate-800 dark:text-slate-100">{objectif.libelle}</td>
      <td className="py-2 pr-2 w-28">
        <input
          value={objectif.echeance ?? ''}
          onChange={(e) => onChange({ echeance: e.target.value || undefined })}
          disabled={!canEdit}
          placeholder="T3 2027"
          className="w-24 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
      </td>
      <td className="py-2 pr-2 w-44">
        <select
          value={objectif.porteurIds[0] ?? ''}
          onChange={(e) => onChange({ porteurIds: e.target.value ? [e.target.value] : [] })}
          disabled={!canEdit}
          className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        >
          <option value="">— porteur —</option>
          {membres.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </td>
      <td className="py-2 pr-2 w-32">
        {canEdit ? (
          <select
            value={objectif.etat}
            onChange={(e) => onChange({ etat: e.target.value as EtatObjectif })}
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${etat.classe}`}
          >
            {ETATS_OBJECTIF.map((e) => (
              <option key={e.valeur} value={e.valeur}>
                {e.libelle}
              </option>
            ))}
          </select>
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${etat.classe}`}>{etat.libelle}</span>
        )}
      </td>
      <td className="py-2 text-right">
        <span className="mr-2 inline-flex">
          {porteurs.map((m) => (
            <Avatar key={m.id} name={m.name} color={m.color} initials={m.initials} size={20} />
          ))}
        </span>
        {canEdit && (
          <button onClick={onRemove} className="btn-ghost text-xs text-red-600 dark:text-red-400">
            Retirer
          </button>
        )}
      </td>
    </tr>
  );
}

function LigneIndicateur({
  mesure,
  canEdit,
  onChange,
  onRemove,
}: {
  mesure: MesureIndicateur;
  canEdit: boolean;
  onChange: (patch: Partial<Indicateur>) => void;
  onRemove: () => void;
}) {
  const { indicateur } = mesure;
  const auteur = useAuteur();
  const ton =
    mesure.etat === 'atteint'
      ? 'text-emerald-700 dark:text-emerald-400'
      : mesure.etat === 'ecart'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-400';
  return (
    <tr className="border-t border-slate-100 dark:border-slate-800">
      <td className="py-2 pr-2 text-slate-800 dark:text-slate-100">{indicateur.libelle}</td>
      <td className="py-2 pr-2 w-28">
        <span className="inline-flex items-center gap-1">
          {canEdit ? (
            <select
              value={indicateur.sens}
              onChange={(e) => onChange({ sens: e.target.value as 'min' | 'max' })}
              className="rounded-md border border-slate-200 bg-white px-1 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="min">≥</option>
              <option value="max">≤</option>
            </select>
          ) : (
            <span className="text-xs">{indicateur.sens === 'min' ? '≥' : '≤'}</span>
          )}
          <input
            type="number"
            value={indicateur.cible}
            onChange={(e) => onChange({ cible: Number(e.target.value) })}
            disabled={!canEdit}
            className="w-14 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <span className="text-xs text-slate-400">{indicateur.unite}</span>
        </span>
      </td>
      <td className="py-2 pr-2 w-28">
        {indicateur.source === 'saisi' && canEdit ? (
          <input
            type="number"
            step="0.1"
            value={indicateur.valeur ?? ''}
            onChange={(e) =>
              onChange(
                e.target.value === ''
                  ? { valeur: undefined, saisiLe: undefined, saisiPar: undefined }
                  : { valeur: Number(e.target.value), saisiLe: new Date().toISOString(), saisiPar: auteur || undefined }
              )
            }
            placeholder="—"
            className="w-20 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        ) : (
          <strong className={mesure.valeur === null ? 'text-sm font-normal text-slate-400' : 'text-sm text-slate-900 dark:text-white'}>
            {valeurEnClair(mesure)}
          </strong>
        )}
      </td>
      <td className={`py-2 pr-2 text-xs ${ton}`}>{mesure.etat === 'atteint' ? 'Atteint' : mesure.commentaire}</td>
      <td className="py-2 pr-2 text-[11px] text-slate-400">
        {indicateur.source === 'calcule'
          ? 'Calculé'
          : indicateur.saisiLe
            ? `Saisi le ${new Date(indicateur.saisiLe).toLocaleDateString('fr-FR')}`
            : 'À saisir'}
      </td>
      <td className="py-2 text-right">
        {canEdit && (
          <button onClick={onRemove} className="btn-ghost text-xs text-red-600 dark:text-red-400">
            Retirer
          </button>
        )}
      </td>
    </tr>
  );
}
