import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDateLong, toISODate } from '../lib/date';
import { NATURES_BILAN } from '../lib/bilan';
import type { BlocAnnee, BlocCloture } from '../lib/bilanRapport';
import { valeurEnClair } from '../lib/indicateurs';
import { COULEUR_ABSENCE, COULEUR_NATURE, estNature, ETIQUETTES_ABSENCE, type MeetingReport } from '../lib/meetingReport';
import { weatherMeta } from '../lib/weeklyReport';
import { NIVEAUX, resultatMeteo, type ResultatMeteo } from '../lib/meteoVote';
import { formatDureeAbsence } from '../lib/presence';
import type { ProjectTask, TeamMember } from '../types';

/**
 * Vue Projection : un écran par section, lisible du fond de la salle.
 *
 * Elle remplace le PowerPoint refait chaque semaine. Fond clair volontairement, comme le
 * document : un vidéoprojecteur rend un fond sombre gris sale, et la salle est rarement
 * dans le noir.
 */

const ENCRE = '#0f172a';
const ENCRE2 = '#475569';
const ENCRE3 = '#94a3b8';
const TRAIT = '#e2e8f0';
const AMBRE = '#b45309';
const VERT = '#047857';
const POLICE = '-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';

export function ReunionProjection({
  report,
  members,
  teamLabel,
  meteo: meteoRetenue,
}: {
  report: MeetingReport;
  members: TeamMember[];
  teamLabel: string;
  meteo?: ResultatMeteo;
}) {
  const resultat = meteoRetenue ?? resultatMeteo(null, report.hebdo.weather);
  const ecrans = useMemo(() => construireEcrans(report, members, resultat), [report, members, resultat]);
  const [index, setIndex] = useState(0);
  const total = ecrans.length;

  const aller = useCallback((d: number) => setIndex((i) => Math.min(total - 1, Math.max(0, i + d))), [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // On ne détourne pas les flèches quand l'utilisateur est dans un champ : il
      // déplacerait son curseur et changerait d'écran en même temps.
      const cible = e.target as HTMLElement | null;
      if (cible && /^(INPUT|TEXTAREA|SELECT)$/.test(cible.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') aller(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') aller(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aller]);

  const ecran = ecrans[Math.min(index, total - 1)];
  const meteo = weatherMeta[resultat.niveau];

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-slate-200/60 p-4 dark:bg-slate-800">
        <div
          style={{
            // 16/9 : c'est le format des écrans de salle de réunion, et c'est aussi
            // celui du plein écran une fois la touche F pressée.
            aspectRatio: '16 / 9',
            width: '100%',
            maxWidth: 960,
            margin: '0 auto',
            background: '#fff',
            color: ENCRE,
            borderRadius: 10,
            boxShadow: '0 1px 3px rgba(15,23,42,.18)',
            fontFamily: POLICE,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '14px 28px', borderBottom: `1px solid ${TRAIT}` }}>
            <span style={{ fontSize: 12, letterSpacing: '.1em', textTransform: 'uppercase', color: ENCRE3 }}>
              {teamLabel}
              {report.dateReunion ? ` · ${formatDateLong(report.dateReunion)}` : ''}
            </span>
            <span style={{ fontSize: 13, color: ENCRE2, whiteSpace: 'nowrap' }}>
              {meteo.emoji} {meteo.label} · {Math.round(report.hebdo.avgWorkloadRatio * 100)} % de charge
            </span>
          </div>

          <div style={{ flex: 1, padding: '22px 36px', minHeight: 0, overflow: 'hidden' }}>{ecran.contenu}</div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 28px', borderTop: `1px solid ${TRAIT}`, fontSize: 12, color: ENCRE3 }}>
            <span>
              {index + 1} / {total} — {ecran.titre}
            </span>
            <span className="print:hidden">Flèches ← → pour naviguer</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 print:hidden">
        {ecrans.map((e, i) => (
          <button
            key={e.titre}
            onClick={() => setIndex(i)}
            className={`rounded-lg border px-2.5 py-1 text-xs ${
              index === i
                ? 'border-violet-300 bg-violet-50 font-medium text-violet-700 dark:border-violet-500/40 dark:bg-violet-500/15 dark:text-violet-200'
                : 'border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {i + 1}. {e.titre}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Ecran {
  titre: string;
  contenu: React.ReactNode;
}

function construireEcrans(report: MeetingReport, members: TeamMember[], meteo: ResultatMeteo): Ecran[] {
  const h = report.hebdo;
  const ecrans: Ecran[] = [];

  ecrans.push({ titre: 'Points à aborder', contenu: <EcranPoints report={report} /> });
  ecrans.push({ titre: 'Météo & chiffres', contenu: <EcranChiffres report={report} meteo={meteo} /> });
  if (h.openCriticalIncidents.length > 0 || h.incidentsResolved.length > 0) {
    ecrans.push({ titre: 'Incidents', contenu: <EcranIncidents report={report} members={members} /> });
  }
  if (report.projets.length > 0) {
    ecrans.push({ titre: 'Projets', contenu: <EcranProjets report={report} /> });
  }
  if (report.notes.length > 0) {
    ecrans.push({ titre: 'Notes', contenu: <EcranNotes report={report} /> });
  }
  ecrans.push({ titre: 'Deux semaines', contenu: <EcranSujets report={report} /> });
  if (report.activite.total > 0) {
    ecrans.push({ titre: 'Où est passée la semaine', contenu: <EcranSemaine report={report} /> });
  }
  ecrans.push({ titre: 'Référent du jour', contenu: <EcranReferents report={report} /> });
  ecrans.push({ titre: 'Absences', contenu: <EcranAbsences report={report} /> });
  // Le long terme ferme la projection, dans l'ordre du document : l'année d'abord, puis
  // chaque période close. Un écran par période : projeter deux bilans côte à côte les
  // rendrait tous deux illisibles du fond de la salle.
  if (report.annee) {
    ecrans.push({ titre: `Année ${report.annee.annee}`, contenu: <EcranAnnee bloc={report.annee} /> });
  }
  for (const bloc of report.clotures) {
    ecrans.push({ titre: `Bilan ${bloc.periode.libelle}`, contenu: <EcranBilan bloc={bloc} /> });
  }

  // Un écran vide projeté devant l'équipe est pire qu'un écran en moins : les sections
  // sans contenu ne sont pas ajoutées du tout.
  return ecrans;
}

function Titre({ children, apres }: { children: React.ReactNode; apres?: string }) {
  return (
    <div style={{ fontSize: 26, fontWeight: 600, marginBottom: 16 }}>
      {children}
      {apres && <span style={{ fontSize: 15, fontWeight: 400, color: ENCRE3 }}> — {apres}</span>}
    </div>
  );
}

function Rien({ texte }: { texte: string }) {
  return <div style={{ fontSize: 17, color: ENCRE3 }}>{texte}</div>;
}

function EcranPoints({ report }: { report: MeetingReport }) {
  return (
    <>
      <Titre>Points à aborder</Titre>
      {report.points.length === 0 ? (
        <Rien texte="Rien que les données signalent cette semaine." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {report.points.slice(0, 6).map((p, i) => (
            <div key={p.id} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 14, background: '#ede9fe', color: '#6d28d9', fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {i + 1}
              </span>
              <span style={{ fontSize: 17, lineHeight: 1.35 }}>
                {p.texte}
                {/* Projeté devant l'équipe, le nom compte autant que le point : il dit à
                    qui la question revient. */}
                {p.manuel && p.source && (
                  <span style={{ marginLeft: 8, fontSize: 13, fontWeight: 600, background: '#ede9fe', color: '#5b21b6', borderRadius: 5, padding: '2px 8px' }}>
                    {p.source}
                  </span>
                )}
              </span>
            </div>
          ))}
          {report.points.length > 6 && (
            <div style={{ fontSize: 14, color: ENCRE3 }}>+ {report.points.length - 6} autre(s), dans le document complet.</div>
          )}
        </div>
      )}
    </>
  );
}

function EcranChiffres({ report, meteo }: { report: MeetingReport; meteo: ResultatMeteo }) {
  const h = report.hebdo;
  const m = weatherMeta[meteo.niveau];
  const vote = meteo.vote && meteo.agregat ? meteo.agregat : null;
  const s1 = report.semaines[0];
  const tuiles: [string, string][] = [
    [`${Math.round(h.totalHoursLogged * 10) / 10} h`, `saisies sur ${Math.round(h.totalHoursTarget)} h`],
    [String(h.tasksCompleted.length), 'tâches terminées'],
    [`${h.openCriticalIncidents.length} / ${h.incidentsResolved.length}`, 'incidents ouverts / résolus'],
    [s1 ? `${Math.round(s1.remplissage * 100)} %` : '—', 'du planning S+1 rempli'],
  ];
  return (
    <>
      <Titre>La semaine en quatre chiffres</Titre>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        {tuiles.map(([v, l]) => (
          <div key={l} style={{ border: `1px solid ${TRAIT}`, borderRadius: 10, padding: '18px 14px', textAlign: 'center' }}>
            <div style={{ fontSize: 32, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
            <div style={{ fontSize: 13, color: ENCRE2, marginTop: 4 }}>{l}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 16, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '14px 18px' }}>
        <span style={{ fontSize: 38 }}>{m.emoji}</span>
        <span style={{ fontSize: 16, color: '#78350f' }}>
          <strong>{m.label}</strong>
          {vote ? (
            <>
              {' '}
              — {NIVEAUX.filter((n) => (vote.voix[n] ?? 0) > 0)
                .map((n) => `${vote.voix[n]} ${weatherMeta[n].label.toLowerCase()}`)
                .join(', ')}
              . Les chiffres, eux : {weatherMeta[h.weather].label.toLowerCase()}, {h.weatherFactors.join(', ').toLowerCase()}.
            </>
          ) : (
            <> — {h.weatherFactors.join(', ').toLowerCase()}.</>
          )}
          <div style={{ fontSize: 13, marginTop: 4, color: '#92400e' }}>{meteo.mention}</div>
        </span>
      </div>
    </>
  );
}

function nomsDe(t: ProjectTask, members: TeamMember[]): string {
  const n = t.assigneeIds.map((id) => members.find((m) => m.id === id)?.name).filter(Boolean);
  return n.length > 0 ? n.join(', ') : 'non assigné';
}

function EcranIncidents({ report, members }: { report: MeetingReport; members: TeamMember[] }) {
  const h = report.hebdo;
  return (
    <>
      <Titre>Incidents ouverts</Titre>
      {h.openCriticalIncidents.length === 0 ? (
        <Rien texte="Aucun incident critique ou haut encore ouvert." />
      ) : (
        h.openCriticalIncidents.slice(0, 5).map((t) => (
          <div key={t.id} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: '11px 0', borderTop: `1px solid ${TRAIT}` }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: t.priority === 'critique' ? '#b91c1c' : '#ea580c', borderRadius: 4, padding: '2px 7px', marginTop: 3, whiteSpace: 'nowrap' }}>
              {t.priority === 'critique' ? 'Critique' : 'Haute'}
            </span>
            <span>
              <div style={{ fontSize: 17, fontWeight: 500 }}>{t.title}</div>
              <div style={{ fontSize: 13, color: ENCRE2, marginTop: 2 }}>
                {nomsDe(t, members)}
                {t.status === 'en_attente' && <span style={{ color: '#b45309' }}> · en attente d’un tiers</span>}
              </div>
            </span>
          </div>
        ))
      )}
      {h.incidentsResolved.length > 0 && (
        <div style={{ marginTop: 14, fontSize: 14, color: '#166534' }}>
          <strong>Résolus cette semaine ({h.incidentsResolved.length})</strong> — {h.incidentsResolved.map((t) => t.title).join(' · ')}
        </div>
      )}
    </>
  );
}

/**
 * Les notes écrites dans la semaine. Projetées, elles sont le seul écran où l'équipe lit
 * des phrases et non des chiffres — c'est là qu'on s'arrête pour en parler.
 *
 * Trois sujets au plus, et les notes tronquées : un écran projeté se lit de loin, et
 * personne ne lit un paragraphe au mur. Le document et le mail, eux, les donnent en
 * entier, et la mention le dit plutôt que de laisser croire qu'il n'y a que ça.
 */
const NOTES_PROJETEES = 3;
const LONGUEUR_PROJETEE = 220;

function EcranNotes({ report }: { report: MeetingReport }) {
  const montres = report.notes.slice(0, NOTES_PROJETEES);
  const reste = report.notes.length - montres.length;
  return (
    <>
      <Titre apres={`${report.notes.length} sujet${report.notes.length > 1 ? 's' : ''} commenté${report.notes.length > 1 ? 's' : ''}`}>
        Notes de la semaine
      </Titre>
      {montres.map((g) => (
        <div
          key={g.taskId}
          style={{
            borderLeft: `4px solid ${g.type ? COULEUR_NATURE[g.type] : ENCRE3}`,
            background: '#f8fafc',
            borderRadius: 8,
            padding: '10px 16px 12px',
            marginBottom: 10,
          }}
        >
          <div style={{ fontSize: 17, fontWeight: 500 }}>
            {g.titre}
            {g.projet && <span style={{ fontSize: 14, color: ENCRE3 }}> — {g.projet}</span>}
          </div>
          {g.notes.map((n) => (
            <div key={n.id} style={{ marginTop: 6 }}>
              <span style={{ fontSize: 12, color: ENCRE3 }}>{n.auteur} · </span>
              <span style={{ fontSize: 14, color: ENCRE2, lineHeight: 1.5 }}>
                {n.texte.length > LONGUEUR_PROJETEE ? `${n.texte.slice(0, LONGUEUR_PROJETEE)}…` : n.texte}
              </span>
            </div>
          ))}
        </div>
      ))}
      {reste > 0 && (
        <div style={{ fontSize: 14, color: ENCRE3, marginTop: 4 }}>
          … et {reste} autre{reste > 1 ? 's' : ''} sujet{reste > 1 ? 's' : ''} commenté{reste > 1 ? 's' : ''} — tout est dans le document.
        </div>
      )}
    </>
  );
}

function EcranProjets({ report }: { report: MeetingReport }) {
  const couleurEtat = { vert: '#16a34a', orange: '#d97706', rouge: '#dc2626' } as const;
  return (
    <>
      <Titre>Projets</Titre>
      {report.projets.slice(0, 6).map((p) => (
        <div key={p.nom} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 0', borderTop: `1px solid ${TRAIT}` }}>
          <span style={{ width: 9, height: 9, borderRadius: 9, background: couleurEtat[p.etat], flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 500 }}>{p.nom}</div>
            <div style={{ fontSize: 13, color: p.etat === 'vert' ? ENCRE2 : '#b45309' }}>
              {p.etat === 'vert' ? p.prochaineEtape ? `→ ${p.prochaineEtape}` : 'rien à signaler' : `⚠ ${p.etatRaison}`}
            </div>
          </span>
          <span style={{ width: 150, flexShrink: 0 }}>
            <span style={{ display: 'block', height: 8, background: '#f1f5f9', borderRadius: 4 }}>
              <span style={{ display: 'block', width: `${Math.min(100, p.avance)}%`, height: 8, background: COULEUR_NATURE.Projet, borderRadius: 4 }} />
            </span>
          </span>
          <span style={{ width: 96, textAlign: 'right', fontSize: 14, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
            <strong>{p.avance} %</strong>
            <span style={{ fontSize: 13, color: ENCRE3 }}> · {p.avanceTerminees} % terminé</span>
          </span>
        </div>
      ))}
    </>
  );
}

function EcranSujets({ report }: { report: MeetingReport }) {
  return (
    <>
      <Titre apres="sous réserve">Les deux semaines à venir</Titre>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        {report.semaines.map((s) => (
          <div key={s.label}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: ENCRE3, marginBottom: 6 }}>
              {s.label}
            </div>
            {s.sujets.length === 0 ? (
              <div style={{ fontSize: 14, color: ENCRE3 }}>Rien de planifié ni d'échu.</div>
            ) : (
              s.sujets.slice(0, 6).map((l) => (
                <div key={l.taskId} style={{ display: 'flex', gap: 8, padding: '5px 0', borderTop: `1px solid ${TRAIT}` }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: COULEUR_NATURE[l.nature], flexShrink: 0, marginTop: 5 }} />
                  <span style={{ fontSize: 14, lineHeight: 1.3 }}>
                    {l.titre}
                    {(l.reserve || l.sansCreneau) && <span style={{ color: '#b45309' }}> ⚠</span>}
                  </span>
                </div>
              ))
            )}
            {s.sujets.length > 6 && <div style={{ fontSize: 12, color: ENCRE3, marginTop: 4 }}>+ {s.sujets.length - 6} autre(s)</div>}
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * Le tour de garde, projeté. C'est l'écran sur lequel on s'arrête pour décider : les
 * jours sans personne sont en rouge et en gros, parce que c'est ce qu'on vient combler.
 */
/**
 * Où la semaine est réellement passée, projeté. Les sujets jamais cités dans le rapport
 * sont en rouge : c'est la ligne sur laquelle la salle s'arrête.
 */
function EcranSemaine({ report }: { report: MeetingReport }) {
  const { lignes, total, horsRapport } = report.activite;
  const max = Math.max(...lignes.map((l) => l.heures), 1);
  return (
    <div>
      <Titre>Où est passée la semaine — {total} h</Titre>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
        {lignes.slice(0, 7).map((l) => (
          <div key={l.cle} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ width: 300, fontSize: 17, color: l.auRapport ? ENCRE : '#b91c1c', fontWeight: l.auRapport ? 400 : 600 }}>
              {l.titre}
            </span>
            <span aria-hidden style={{ width: `${Math.round((l.heures / max) * 420)}px`, height: 14, borderRadius: 7, background: '#ddd6fe' }} />
            <span style={{ fontSize: 17, fontVariantNumeric: 'tabular-nums' }}>{l.heures} h</span>
            {!l.auRapport && <span style={{ fontSize: 14, color: '#b91c1c' }}>jamais cité</span>}
          </div>
        ))}
      </div>
      <div style={{ fontSize: 16, color: ENCRE2, marginTop: 16 }}>
        {horsRapport} h sur {total} h — {Math.round((horsRapport / total) * 100)} % de la semaine — sur des sujets dont ce
        rapport ne parle pas.
      </div>
    </div>
  );
}

function EcranReferents({ report }: { report: MeetingReport }) {
  const { jours, rotation } = report.referents;
  return (
    <div>
      <Titre>Référent du jour — semaine prochaine</Titre>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12, marginTop: 10 }}>
        {jours.map((j) => {
          const manque = !j.membre || j.indisponible;
          return (
            <div
              key={j.iso}
              style={{
                border: `2px solid ${manque ? '#fca5a5' : '#e2e8f0'}`,
                background: manque ? '#fef2f2' : '#fff',
                borderRadius: 12,
                padding: '14px 10px',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 14, color: ENCRE3, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                {j.date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}
              </div>
              <div style={{ fontSize: 22, fontWeight: 600, marginTop: 8, color: manque ? '#b91c1c' : ENCRE }}>
                {j.membre ? j.membre.name : 'à désigner'}
              </div>
              {j.indisponible && <div style={{ fontSize: 13, color: '#b91c1c', marginTop: 4 }}>absent — à remplacer</div>}
            </div>
          );
        })}
      </div>
      {rotation.length > 0 && (
        <div style={{ fontSize: 15, color: ENCRE2, marginTop: 16 }}>
          Ce mois-ci : {rotation.map((r) => `${r.membre.name} ${r.jours} j`).join(' · ')}
        </div>
      )}
    </div>
  );
}

function EcranAbsences({ report }: { report: MeetingReport }) {
  // Une ligne par personne et par type, agrégée sur les deux semaines.
  // `demi` compte les CASES (une case = une demi-journée), `jours` ne sert qu'au résumé
  // des dates : une journée entière occupe deux cases mais une seule date.
  const lignes = new Map<string, { nom: string; type: string; jours: string[]; demi: number }>();
  report.grille.forEach((ligne) => {
    ligne.creneaux.forEach((code, i) => {
      if (estNature(code) || code === 'libre') return;
      const jour = report.joursAVenir[Math.floor(i / 2)];
      const cle = `${ligne.member.id}|${code}`;
      const entree = lignes.get(cle) ?? { nom: ligne.member.name, type: code, jours: [], demi: 0 };
      entree.demi += 1;
      const iso = toISODate(jour);
      if (!entree.jours.includes(iso)) entree.jours.push(iso);
      lignes.set(cle, entree);
    });
  });

  return (
    <>
      <Titre>Absences sur les deux semaines</Titre>
      {lignes.size === 0 ? (
        <Rien texte="Aucune absence prévue — toute l'équipe est là." />
      ) : (
        [...lignes.values()].map((l) => (
          <div key={`${l.nom}-${l.type}`} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '11px 0', borderTop: `1px solid ${TRAIT}` }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: COULEUR_ABSENCE[l.type as keyof typeof COULEUR_ABSENCE] ?? '#d9f99d', flexShrink: 0 }} />
            <span style={{ fontSize: 17, fontWeight: 500, width: 180 }}>{l.nom}</span>
            <span style={{ fontSize: 16, color: ENCRE2, width: 180 }}>{ETIQUETTES_ABSENCE[l.type as keyof typeof ETIQUETTES_ABSENCE] ?? l.type}</span>
            <span style={{ fontSize: 16, color: ENCRE2 }}>{formatDureeAbsence(l.demi)} · {resume(l.jours)}</span>
          </div>
        ))
      )}
    </>
  );
}

/** Les indicateurs et objectifs de l'année, en grand. */
function EcranAnnee({ bloc }: { bloc: BlocAnnee }) {
  return (
    <>
      <Titre apres={`plan ${bloc.annee}`}>Où en est l'année</Titre>
      {bloc.vision && <div style={{ fontSize: 17, color: ENCRE2, lineHeight: 1.4, marginBottom: 14 }}>{bloc.vision}</div>}
      {bloc.indicateurs.length === 0 ? (
        <Rien texte="Aucun indicateur n'a encore été posé sur l'année." />
      ) : (
        bloc.indicateurs.map((m) => (
          <div key={m.indicateur.id} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 0', borderTop: `1px solid ${TRAIT}` }}>
            <span style={{ fontSize: 17, fontWeight: 500, flex: 1, minWidth: 0 }}>{m.indicateur.libelle}</span>
            <span style={{ fontSize: 19, fontWeight: 600, width: 110, textAlign: 'right' }}>{valeurEnClair(m)}</span>
            <span
              style={{
                fontSize: 14,
                width: 230,
                color: m.etat === 'atteint' ? VERT : m.etat === 'ecart' ? AMBRE : ENCRE3,
              }}
            >
              {m.commentaire}
            </span>
          </div>
        ))
      )}
      {bloc.objectifs.total > 0 && (
        <div style={{ fontSize: 16, color: ENCRE2, marginTop: 16 }}>
          {bloc.objectifs.atteints} objectif(s) sur {bloc.objectifs.total} atteint(s)
          {bloc.objectifs.enRetard.length > 0 && (
            <span style={{ color: AMBRE }}>
              {' '}
              · {bloc.objectifs.enRetard.length} en retard : {bloc.objectifs.enRetard.map((r) => r.objectif.libelle).join(' · ')}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/** Le bilan d'une période close : les chiffres à gauche, ce qui vient à droite. */
function EcranBilan({ bloc }: { bloc: BlocCloture }) {
  const b = bloc.bilan;
  return (
    <>
      <Titre apres="clôture de période">Bilan {bloc.periode.libelle}</Titre>
      <div style={{ display: 'flex', gap: 28, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 34, fontWeight: 700 }}>
            {b.total} h <span style={{ fontSize: 17, fontWeight: 400, color: ENCRE3 }}>sur {b.capacite} h ({b.tauxOccupation} %)</span>
          </div>
          {NATURES_BILAN.filter((n) => b.heures[n] > 0).map((n) => (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 7 }}>
              <span style={{ width: 11, height: 11, borderRadius: 3, background: COULEUR_NATURE[n], flexShrink: 0 }} />
              <span style={{ fontSize: 16, color: ENCRE2, width: 110 }}>{n}</span>
              <span style={{ fontSize: 16, fontWeight: 500 }}>{b.heures[n]} h</span>
              <span style={{ fontSize: 14, color: ENCRE3 }}>{b.partParNature[n]} %</span>
            </div>
          ))}
          <div style={{ fontSize: 16, color: ENCRE2, marginTop: 14 }}>
            {/* « Non relevé » et « zéro » ne se ressemblent pas : une période antérieure aux
                compteurs le dit, elle n'annonce pas une période sans rien de terminé. */}
            {b.totalTerminees === null ? (
              <span style={{ color: ENCRE3 }}>Tâches terminées : non relevé sur cette période.</span>
            ) : (
              <>{b.totalTerminees} tâches terminées</>
            )}
            {b.echeances && b.echeances.avecDate > 0 && (
              <>
                {' '}
                · échéances tenues à <strong>{b.echeances.part} %</strong> ({b.echeances.tenues}/{b.echeances.avecDate})
              </>
            )}
          </div>
        </div>

        <div style={{ width: 360, flexShrink: 0 }}>
          {bloc.annonce && (
            <div style={{ fontSize: 15, color: ENCRE2, lineHeight: 1.45, marginBottom: 14 }}>
              <span style={{ fontWeight: 600, color: ENCRE }}>Annoncé : </span>
              {bloc.annonce}
            </div>
          )}
          <div style={{ fontSize: 16, lineHeight: 1.45 }}>
            <span style={{ fontWeight: 600 }}>Perspectives {bloc.periodeSuivante.libelle} : </span>
            {bloc.perspectives ?? <span style={{ color: AMBRE }}>pas encore arrêtées.</span>}
          </div>
        </div>
      </div>
    </>
  );
}

function resume(isos: string[]): string {
  const tries = [...isos].sort();
  const f = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return `${['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'][d.getDay()]} ${d.getDate()}`;
  };
  if (tries.length === 1) return f(tries[0]);
  return `${f(tries[0])} → ${f(tries[tries.length - 1])}`;
}
