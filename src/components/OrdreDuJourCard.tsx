import { useState } from 'react';
import { useStore } from '../store/useStore';
import { useConfirm } from './ConfirmProvider';
import { Card } from './ui';
import { addDays, toISODate } from '../lib/date';
import type { PointManuel } from '../types';

/**
 * Les points que l'équipe écrit elle-même à l'ordre du jour.
 *
 * L'ordre du jour du rapport est déduit des données, et c'est ce qui l'empêche d'oublier
 * le projet que personne n'a touché depuis trois semaines. Mais une réunion a aussi des
 * sujets qu'aucune donnée ne porte — une commande à passer, une astreinte à répartir, une
 * question pour le prestataire — qui s'écrivaient jusqu'ici sur un papier et se perdaient
 * avec lui.
 *
 * CETTE CARTE EST L'ESPACE DE TRAVAIL, le document en dessous est le résultat. On n'écrit
 * pas dans un document qui part par mail : les points se posent ici, au fil de la semaine,
 * et apparaissent là-bas à leur place, avec le nom de qui les a inscrits.
 *
 * ELLE NE S'IMPRIME PAS (`print:hidden`) : à l'impression, seul le document compte.
 */
export function OrdreDuJourCard({ semaine, auteur }: { semaine: string; auteur: string }) {
  const { pointsReunion, addPointReunion, updatePointReunion, removePointReunion } = useStore();
  const confirm = useConfirm();
  const [texte, setTexte] = useState('');
  const [edite, setEdite] = useState<{ id: string; texte: string } | null>(null);

  const points = pointsReunion.filter((p) => p.semaine === semaine);
  const semaineProchaine = toISODate(addDays(new Date(`${semaine}T12:00:00`), 7));

  const ajouter = () => {
    if (!texte.trim()) return;
    // Un point sans auteur connu reste un point utile : on ne lui colle pas une
    // étiquette « anonyme », qui ressemble à une panne. Il s'affiche simplement sans nom.
    addPointReunion(semaine, texte, auteur);
    setTexte('');
  };

  const enregistrer = () => {
    if (!edite) return;
    updatePointReunion(edite.id, edite.texte);
    setEdite(null);
  };

  const retirer = async (p: PointManuel) => {
    if (await confirm({ title: 'Retirer le point', message: `Retirer « ${p.texte} » de l'ordre du jour ?`, danger: true })) {
      removePointReunion(p.id);
    }
  };

  /** Reporter, c'est recréer le point sur la semaine suivante et retirer celui-ci : le
   *  point reste attaché à une seule réunion, et garde la trace de son origine. */
  const reporter = async (p: PointManuel) => {
    const ok = await confirm({
      title: 'Reporter à la semaine prochaine',
      message: `« ${p.texte} » passera à l'ordre du jour de la semaine suivante, avec la mention « reporté ».`,
    });
    if (!ok) return;
    addPointReunion(semaineProchaine, p.texte, p.auteur, p.reporteDe ?? p.semaine);
    removePointReunion(p.id);
  };

  return (
    <Card className="p-4 print:hidden">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Ordre du jour — vos points</h2>
        <span className="text-xs text-slate-400">
          S'ajoutent à ceux que les données signalent, et partent avec le rapport.
        </span>
      </div>

      {points.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Aucun point écrit à la main pour cette semaine. L'ordre du jour n'aura que ce que les données signalent.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {points.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-2">
              {edite?.id === p.id ? (
                <>
                  <input
                    value={edite.texte}
                    onChange={(e) => setEdite({ id: p.id, texte: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && enregistrer()}
                    autoFocus
                    className="input min-w-0 flex-1"
                  />
                  <button onClick={enregistrer} className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400">
                    Enregistrer
                  </button>
                  <button onClick={() => setEdite(null)} className="text-xs text-slate-400 hover:underline">
                    Annuler
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-sm text-slate-800 dark:text-slate-100">{p.texte}</span>
                  {p.auteur && (
                    <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 dark:bg-violet-500/20 dark:text-violet-200">
                      {p.auteur}
                    </span>
                  )}
                  {p.reporteDe && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                      reporté
                    </span>
                  )}
                  <button onClick={() => setEdite({ id: p.id, texte: p.texte })} className="text-xs text-slate-400 hover:underline">
                    modifier
                  </button>
                  <button onClick={() => void reporter(p)} className="text-xs text-slate-400 hover:underline" title="Passer ce point à la réunion suivante">
                    reporter
                  </button>
                  <button onClick={() => void retirer(p)} className="text-xs text-slate-400 hover:underline">
                    retirer
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <input
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ajouter()}
          placeholder="Ajouter un point à l'ordre du jour…"
          className="input min-w-0 flex-1"
        />
        <button
          onClick={ajouter}
          disabled={!texte.trim()}
          className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
        >
          Ajouter
        </button>
      </div>
      {!auteur && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          Vos points ne porteront aucun nom tant que vous ne vous êtes pas désigné(e) dans «&nbsp;Ma journée&nbsp;».
        </p>
      )}
      <p className="mt-2 text-xs text-slate-400">
        Visible par toute l'équipe dès l'ajout : chacun pose ses points dans la semaine, on ne les découvre pas en séance.
        Un point non traité se <strong>reporte</strong> à la réunion suivante plutôt que de se réécrire.
      </p>
    </Card>
  );
}
