import { useMemo, useState } from 'react';
import { useStore } from '../store/useStore';
import { useAuteur } from '../hooks/useAuteur';
import { acquireGraphToken, isAuthConfigured } from '../auth/msalClient';
import {
  GROUPE_SCOPES,
  describeErreurGroupe,
  extraireGroupId,
  lireGroupe,
  listerMembresDuGroupe,
  listerPlansDuGroupe,
  type PersonneGroupe,
} from '../lib/msGroupe';
import { brouillonDepuisGroupe, initialesDe, rapprocherMembres } from '../lib/membres';
import { Avatar, Card } from './ui';
import { useConfirm } from './ConfirmProvider';

/**
 * Le rattachement de l'équipe à un groupe Teams, et la reprise de ses membres.
 *
 * Deux gestes distincts, volontairement : nommer le groupe (ce qui change d'où viennent les
 * plans Planner), puis décider qui de ce groupe fait partie de l'équipe. Les fusionner
 * ferait de la saisie d'un identifiant une création de onze personnes, ce qui n'est pas ce
 * qu'on attend d'un champ de paramètres.
 *
 * Rien n'est jamais écrit dans Teams ni dans l'annuaire : ce module LIT le groupe.
 */
export function GroupeTeamsCard() {
  const { authSettings, groupeTeams, membresExclus, members, addMember, removeMember, setGroupeTeams, detacherGroupeTeams, reintegrerMembre } =
    useStore();
  const confirm = useConfirm();
  const auteur = useAuteur();
  const configure = isAuthConfigured(authSettings);
  const groupe = groupeTeams[0];

  const [saisie, setSaisie] = useState('');
  const [personnes, setPersonnes] = useState<PersonneGroupe[] | null>(null);
  const [nbPlans, setNbPlans] = useState<number | null>(null);
  const [occupe, setOccupe] = useState<'verif' | 'membres' | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const rapprochement = useMemo(
    () => (personnes ? rapprocherMembres(personnes, members, membresExclus) : null),
    [personnes, members, membresExclus]
  );

  /** Vérifie l'identifiant saisi et rattache l'équipe au groupe. */
  const verifier = async () => {
    const groupId = extraireGroupId(saisie);
    if (!groupId) {
      setErreur(
        "Cet identifiant n'a pas la forme attendue. Collez l'identifiant du groupe, ou directement le lien de l'équipe donné par Teams (⋯ à côté de l'équipe → « Obtenir un lien vers l'équipe »)."
      );
      return;
    }
    setOccupe('verif');
    setErreur(null);
    setMessage(null);
    try {
      const jeton = await acquireGraphToken(authSettings, GROUPE_SCOPES);
      const info = await lireGroupe(jeton, groupId);
      // Les plans sont lus dans la foulée : c'est la preuve que le rattachement sert à
      // quelque chose, et un groupe sans plan mérite d'être signalé tout de suite.
      const plans = await listerPlansDuGroupe(jeton, groupId).catch(() => []);
      setNbPlans(plans.length);
      setGroupeTeams({ groupId: info.id, nom: info.nom, verifieLe: new Date().toISOString(), ...(auteur ? { verifiePar: auteur } : {}) });
      setSaisie('');
    } catch (e) {
      setErreur(describeErreurGroupe(e));
    } finally {
      setOccupe(null);
    }
  };

  const lireMembres = async () => {
    if (!groupe) return;
    setOccupe('membres');
    setErreur(null);
    setMessage(null);
    try {
      const jeton = await acquireGraphToken(authSettings, GROUPE_SCOPES);
      setPersonnes(await listerMembresDuGroupe(jeton, groupe.groupId));
    } catch (e) {
      setErreur(describeErreurGroupe(e));
      setPersonnes(null);
    } finally {
      setOccupe(null);
    }
  };

  const ajouter = (personne: PersonneGroupe, decalage = 0) => {
    addMember(brouillonDepuisGroupe(personne, useStore.getState().members, { decalage }));
  };

  const toutAjouter = async () => {
    if (!rapprochement) return;
    const aCreer = rapprochement.lignes.filter((l) => l.etat === 'a_creer');
    if (aCreer.length === 0) return;
    const ok = await confirm({
      title: 'Reprendre les membres du groupe',
      message: `Créer ${aCreer.length} personne(s) dans l'équipe, avec le volume hebdomadaire par défaut ? Les personnes déjà présentes et celles que vous avez retirées ne sont pas concernées.`,
    });
    if (!ok) return;
    aCreer.forEach((ligne, i) => ajouter(ligne.personne, i));
    setMessage(`${aCreer.length} personne(s) ajoutée(s) à l'équipe.`);
  };

  const retirer = async (membreId: string, nom: string) => {
    const ok = await confirm({
      title: "Retirer de l'équipe",
      message: `Retirer ${nom} de l'équipe ? La personne reste membre du groupe Teams — l'application n'écrit pas dans votre annuaire — mais elle ne sera plus proposée à la reprise tant que vous ne l'aurez pas réintégrée. Ses heures déjà saisies restent comptées.`,
    });
    if (ok) removeMember(membreId, auteur);
  };

  const detacher = async () => {
    const ok = await confirm({
      title: 'Détacher le groupe',
      message:
        "Détacher l'équipe de ce groupe Teams ? Les plans Planner redeviendront ceux de la personne connectée. Les membres déjà créés restent dans l'équipe, et les personnes écartées restent écartées.",
    });
    if (ok) {
      detacherGroupeTeams();
      setPersonnes(null);
      setNbPlans(null);
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Groupe Teams &amp; membres</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Rattache l'équipe à un groupe Microsoft 365 — celui qui porte votre équipe Teams. Les plans Planner proposés à l'import
          deviennent alors ceux du <strong>groupe</strong> et non ceux de la personne connectée : la liste est la même pour tout le monde,
          y compris les plans que personne n'a encore ouverts. Les membres du groupe peuvent être repris dans l'équipe, un par un ou
          d'un seul geste.
        </p>
      </div>

      {!configure && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          La connexion Microsoft n'est pas configurée : renseignez d'abord le locataire, l'application et l'URI de redirection ci-dessus.
          L'inscription Entra ID doit par ailleurs avoir le consentement administrateur pour la permission déléguée{' '}
          <code>Group.Read.All</code>, qui donne accès au groupe, à ses plans et à ses membres.
        </div>
      )}

      {!groupe ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="mb-1 block text-xs text-slate-500 dark:text-slate-400">Identifiant du groupe, ou lien de l'équipe Teams</span>
            <input
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              placeholder="ex : 4f2c8a11-7d3e-4b90-9c54-1e8ab2d60f77"
              className="input"
            />
          </label>
          <button
            onClick={verifier}
            disabled={!configure || occupe !== null || !saisie.trim()}
            className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
          >
            {occupe === 'verif' ? 'Vérification…' : 'Vérifier'}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300">
            Rattachée
          </span>
          <strong className="text-sm text-slate-900 dark:text-white">{groupe.nom}</strong>
          {nbPlans !== null && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {nbPlans === 0 ? 'aucun plan Planner' : `${nbPlans} plan${nbPlans > 1 ? 's' : ''} Planner`}
            </span>
          )}
          <span className="text-xs text-slate-400">vérifié le {new Date(groupe.verifieLe).toLocaleDateString('fr-FR')}</span>
          <div className="ml-auto flex gap-2">
            <button onClick={lireMembres} disabled={occupe !== null} className="btn-ghost text-xs">
              {occupe === 'membres' ? 'Lecture…' : 'Lire les membres du groupe'}
            </button>
            <button onClick={detacher} className="btn-ghost text-xs text-red-600 dark:text-red-400">
              Détacher
            </button>
          </div>
        </div>
      )}

      {erreur && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">{erreur}</p>}
      {message && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">{message}</p>
      )}

      {rapprochement && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Membres du groupe ({rapprochement.lignes.length})
            </p>
            {rapprochement.aCreer > 0 && (
              <button onClick={toutAjouter} className="btn-ghost text-xs">
                Ajouter les {rapprochement.aCreer} personnes à créer
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {rapprochement.lignes.map((ligne) => {
                  const membre = ligne.membreId ? members.find((m) => m.id === ligne.membreId) : undefined;
                  return (
                    <tr key={ligne.personne.entraId} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <Avatar
                            name={ligne.personne.nom}
                            color={membre?.color ?? '#94a3b8'}
                            initials={membre?.initials ?? initialesDe(ligne.personne.nom)}
                            size={26}
                          />
                          <span className={ligne.etat === 'exclu' ? 'text-slate-400' : 'text-slate-800 dark:text-slate-100'}>
                            {ligne.personne.nom}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-xs text-slate-500 dark:text-slate-400">{ligne.personne.email ?? '—'}</td>
                      <td className="py-2 pr-3">
                        {ligne.etat === 'present' && (
                          <span className="text-xs text-emerald-700 dark:text-emerald-300">
                            Dans l'équipe
                            <span className="ml-1 text-slate-400">
                              {ligne.rapprochePar === 'entra' ? '(identifiant Microsoft)' : '(rapproché par adresse)'}
                            </span>
                          </span>
                        )}
                        {ligne.etat === 'a_creer' && <span className="text-xs text-violet-600 dark:text-violet-300">À créer</span>}
                        {ligne.etat === 'exclu' && (
                          <span className="text-xs text-slate-400">
                            Retiré le {new Date(ligne.retireLe ?? '').toLocaleDateString('fr-FR')} — ne sera pas repris
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        {ligne.etat === 'a_creer' && (
                          <button onClick={() => ajouter(ligne.personne)} className="btn-ghost text-xs">
                            Ajouter
                          </button>
                        )}
                        {ligne.etat === 'present' && membre && (
                          <button onClick={() => retirer(membre.id, membre.name)} className="btn-ghost text-xs text-red-600 dark:text-red-400">
                            Retirer
                          </button>
                        )}
                        {ligne.etat === 'exclu' && ligne.exclusionId && (
                          <button onClick={() => reintegrerMembre(ligne.exclusionId as string)} className="btn-ghost text-xs">
                            Réintégrer
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rapprochement.horsGroupe.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {rapprochement.horsGroupe.length} personne(s) de l'équipe ne figurent pas dans ce groupe :{' '}
              {rapprochement.horsGroupe.map((m) => m.name).join(', ')}. Elles ont été saisies à la main, ou ont quitté le groupe —
              l'application n'y touche pas.
            </p>
          )}

          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <strong>Retirer quelqu'un de l'équipe ne le retire pas du groupe Teams</strong> — l'application n'écrit rien dans votre
            annuaire. Elle retient en revanche votre décision : la personne n'est plus proposée à la reprise tant que vous ne la
            réintégrez pas. Sans cela, la lecture suivante du groupe la ferait revenir toute seule. Le retrait la sort du planning, des
            assignations et des séances de COPIL, <strong>mais ses heures saisies restent comptées</strong> : les effacer réécrirait
            l'historique de charge des mois passés.
          </div>
        </div>
      )}
    </Card>
  );
}
