import { formatWeekRange, toISODate } from '../lib/date';
import type { BlocAnnee, BlocCloture } from '../lib/bilanRapport';
import { valeurEnClair } from '../lib/indicateurs';
import { COULEUR_ABSENCE, COULEUR_NATURE, estNature, ETIQUETTES_ABSENCE, type MeetingReport } from '../lib/meetingReport';
import { weatherMeta } from '../lib/weeklyReport';
import { resultatMeteo, type ResultatMeteo } from '../lib/meteoVote';
import { formatDureeAbsence } from '../lib/presence';
import type { TeamMember } from '../types';

/**
 * Vue Synthèse : tout sur une page, sans défiler.
 *
 * Elle s'adresse à qui n'était pas dans la salle — la direction, un collègue d'une autre
 * équipe. Elle coupe donc au lieu de résumer : six sujets, trois incidents, le reste
 * renvoie au document complet. Un « résumé » qui reprend tout n'est qu'un document long
 * écrit en plus petit.
 */

const ENCRE = '#0f172a';
const ENCRE2 = '#475569';
const ENCRE3 = '#94a3b8';
const TRAIT = '#e2e8f0';
const AMBRE = '#b45309';
const POLICE = '-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';

export function ReunionSynthese({
  report,
  members,
  teamLabel,
  auteur,
  meteo,
}: {
  report: MeetingReport;
  members: TeamMember[];
  teamLabel: string;
  auteur?: string;
  meteo?: ResultatMeteo;
}) {
  const h = report.hebdo;
  const resultat = meteo ?? resultatMeteo(null, h.weather);
  const m = weatherMeta[resultat.niveau];
  const s1 = report.semaines[0];
  const sujets = report.semaines.flatMap((s) => s.sujets);

  return (
    <div className="overflow-x-auto rounded-xl bg-slate-200/60 p-4 print:bg-white print:p-0 dark:bg-slate-800">
      <div
        id="document-reunion"
        style={{
          maxWidth: 820,
          margin: '0 auto',
          background: '#fff',
          color: ENCRE,
          borderRadius: 8,
          padding: '18px 22px 20px',
          fontFamily: POLICE,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, borderBottom: `2px solid ${ENCRE}`, paddingBottom: 8, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>
              {teamLabel} — semaine du {formatWeekRange(report.semaineEcoulee)}
            </div>
            <div style={{ fontSize: 12, color: ENCRE3 }}>
              Synthèse pour la réunion du {report.dateReunion.getDate()}/{report.dateReunion.getMonth() + 1}
              {auteur ? ` · ${auteur}` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '4px 10px' }}>
            <span style={{ fontSize: 18 }}>{m.emoji}</span>
            <span style={{ fontSize: 13, color: '#78350f' }}>
              <strong>{m.label}</strong> · charge {Math.round(h.avgWorkloadRatio * 100)} %
              {/* La synthèse part à qui n'était pas là : sans cette ligne, rien ne dirait
                  si la météo vient de l'équipe ou d'un calcul. */}
              <span style={{ display: 'block', fontSize: 11, color: '#92400e' }}>{resultat.mention}</span>
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px', margin: '10px 0 14px', fontSize: 13, color: ENCRE2 }}>
          <span>
            <strong style={{ fontSize: 17, color: ENCRE }}>{Math.round(h.totalHoursLogged * 10) / 10} h</strong> / {Math.round(h.totalHoursTarget)} h saisies
          </span>
          <span>
            <strong style={{ fontSize: 17, color: ENCRE }}>{h.tasksCompleted.length}</strong> terminées
          </span>
          <span>
            <strong style={{ fontSize: 17, color: ENCRE }}>{h.openCriticalIncidents.length}</strong> incidents ouverts
          </span>
          <span>
            <strong style={{ fontSize: 17, color: h.overdueTasks.length > 0 ? '#b91c1c' : ENCRE }}>{h.overdueTasks.length}</strong> en retard
          </span>
          {s1 && (
            <span>
              <strong style={{ fontSize: 17, color: ENCRE }}>{Math.round(s1.remplissage * 100)} %</strong> du planning S+1 rempli
            </span>
          )}
        </div>

        <Titre>À arbitrer en réunion</Titre>
        {report.points.length === 0 ? (
          <Rien texte="Rien que les données signalent cette semaine." />
        ) : (
          <ol style={{ margin: '0 0 14px', paddingLeft: 18, listStyle: 'decimal', fontSize: 13, lineHeight: 1.5, color: ENCRE }}>
            {report.points.slice(0, 5).map((p) => (
              <li key={p.id} style={{ marginBottom: 2 }}>
                {p.texte}
                {p.manuel && p.source && <span style={{ color: ENCRE3 }}> — {p.source}</span>}
              </li>
            ))}
          </ol>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          <div>
            <Titre>Incidents ouverts</Titre>
            {h.openCriticalIncidents.length === 0 ? (
              <Rien texte="Aucun." />
            ) : (
              h.openCriticalIncidents.slice(0, 4).map((t) => (
                <div key={t.id} style={{ fontSize: 12.5, padding: '4px 0', borderTop: `1px solid ${TRAIT}` }}>
                  <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: t.priority === 'critique' ? '#b91c1c' : '#ea580c', marginRight: 6 }} />
                  {t.title}
                  <div style={{ color: ENCRE3, fontSize: 11, marginLeft: 13 }}>
                    {t.assigneeIds.map((id) => members.find((x) => x.id === id)?.name).filter(Boolean).join(', ') || 'non assigné'}
                  </div>
                </div>
              ))
            )}

            {/* Les notes en version courte : le sujet et sa dernière note, trois au plus.
                La synthèse tient sur une page — le texte entier est dans la vue Réunion,
                et la mention le dit pour qu'on ne croie pas que c'est tout. */}
            <Titre style={{ marginTop: 14 }}>Notes de la semaine</Titre>
            {report.notes.length === 0 ? (
              <Rien texte="Aucune note écrite cette semaine." />
            ) : (
              <>
                {report.notes.slice(0, 3).map((g) => {
                  const derniere = g.notes[g.notes.length - 1];
                  return (
                    <div key={g.taskId} style={{ fontSize: 12.5, padding: '4px 0', borderTop: `1px solid ${TRAIT}` }}>
                      <span
                        style={{
                          display: 'inline-block',
                          width: 7,
                          height: 7,
                          borderRadius: 2,
                          background: g.type ? COULEUR_NATURE[g.type] : ENCRE3,
                          marginRight: 6,
                        }}
                      />
                      {g.titre}
                      <div style={{ color: ENCRE3, fontSize: 11, marginLeft: 13, lineHeight: 1.45 }}>
                        {derniere.auteur} — {derniere.texte.length > 110 ? `${derniere.texte.slice(0, 110)}…` : derniere.texte}
                      </div>
                    </div>
                  );
                })}
                <div style={{ fontSize: 11, color: ENCRE3, marginTop: 4 }}>
                  {report.notes.length > 3 && `${report.notes.length - 3} autre(s) sujet(s) commenté(s). `}
                  Le texte entier est dans la vue Réunion.
                </div>
              </>
            )}

            {/* Une page de synthèse n'a pas la place d'un tableau : trois lignes suffisent
                à dire où la semaine est passée, et surtout ce qui l'a mangée sans être
                cité nulle part ailleurs. */}
            {report.activite.total > 0 && (
              <>
                <Titre style={{ marginTop: 14 }}>Où est passée la semaine</Titre>
                <div style={{ fontSize: 12, color: ENCRE2, lineHeight: 1.6 }}>
                  {report.activite.lignes.slice(0, 3).map((l) => (
                    <div key={l.cle}>
                      <span style={{ color: l.auRapport ? ENCRE : '#b91c1c', fontWeight: 500 }}>{l.titre}</span> —{' '}
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{l.heures} h</span>
                      {!l.auRapport && <span style={{ color: '#b91c1c' }}> · jamais cité</span>}
                    </div>
                  ))}
                  <div style={{ color: ENCRE3, marginTop: 2 }}>
                    {report.activite.horsRapport} h sur {report.activite.total} h hors des sujets du rapport.
                  </div>
                </div>
              </>
            )}

            <Titre style={{ marginTop: 14 }}>Référent du jour — semaine prochaine</Titre>
            <TourDeGarde report={report} />

            <Titre style={{ marginTop: 14 }}>Absences à venir</Titre>
            <Absences report={report} />
          </div>

          <div>
            <Titre>Projets</Titre>
            {report.projets.length === 0 ? (
              <Rien texte="Aucun projet suivi." />
            ) : (
              report.projets.slice(0, 6).map((p) => (
                <div key={p.nom} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, padding: '4px 0', borderTop: `1px solid ${TRAIT}` }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.nom}>
                    {p.nom}
                  </span>
                  <span style={{ width: 70, flexShrink: 0 }}>
                    <span style={{ display: 'block', height: 6, background: '#f1f5f9', borderRadius: 3 }}>
                      <span style={{ display: 'block', width: `${Math.min(100, p.avance)}%`, height: 6, background: COULEUR_NATURE.Projet, borderRadius: 3 }} />
                    </span>
                  </span>
                  <span
                    style={{ width: 34, textAlign: 'right', color: ENCRE3, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
                    title={`${p.avanceTerminees} % des heures terminées`}
                  >
                    {p.avance} %
                  </span>
                </div>
              ))
            )}

            <Titre style={{ marginTop: 14 }}>Sujets des deux semaines — sous réserve</Titre>
            {sujets.length === 0 ? (
              <Rien texte="Rien de planifié ni d'échu." />
            ) : (
              sujets.slice(0, 6).map((l) => (
                <div key={l.taskId} style={{ fontSize: 12.5, padding: '3px 0', borderTop: `1px solid ${TRAIT}`, color: ENCRE2 }}>
                  <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: COULEUR_NATURE[l.nature], marginRight: 6 }} />
                  {l.titre}
                  {(l.reserve || l.sansCreneau) && <span style={{ color: '#b45309' }}> ⚠</span>}
                </div>
              ))
            )}
            <div style={{ fontSize: 11, color: ENCRE3, marginTop: 4 }}>
              ⚠ = sujet qui peut sauter.
              {sujets.length > 6 ? ` ${sujets.length - 6} autre(s) sujet(s) et la` : ' La'} grille jour par jour sont dans la
              vue Réunion.
            </div>
          </div>
        </div>

        {/* Le long terme en bande de pied : la synthèse s'adresse d'abord à qui n'était pas
            dans la salle, et c'est pour cette lectrice-là que le trimestre compte le plus.
            Une bande, pas une colonne : la page doit rester sur une page. */}
        {(report.annee || report.clotures.length > 0) && (
          <div style={{ marginTop: 14, borderTop: `2px solid ${ENCRE}`, paddingTop: 8 }}>
            {report.annee && <BandeAnnee bloc={report.annee} />}
            {report.clotures.map((bloc) => (
              <BandeBilan key={bloc.periode.id} bloc={bloc} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Une ligne : les indicateurs hors cible, puis le compte des objectifs. */
function BandeAnnee({ bloc }: { bloc: BlocAnnee }) {
  return (
    <div style={{ fontSize: 12.5, color: ENCRE2, lineHeight: 1.5 }}>
      <strong style={{ color: ENCRE }}>Année {bloc.annee}</strong>
      {bloc.horsCible.length === 0
        ? ' — indicateurs à leur cible.'
        : bloc.horsCible.map((m) => (
            <span key={m.indicateur.id} style={{ color: AMBRE }}>
              {' · '}
              {m.indicateur.libelle.toLowerCase()} {valeurEnClair(m)}
            </span>
          ))}
      {bloc.objectifs.total > 0 && (
        <>
          {' · '}
          {bloc.objectifs.atteints}/{bloc.objectifs.total} objectif(s) atteint(s)
          {bloc.objectifs.enRetard.length > 0 && <span style={{ color: AMBRE }}>, {bloc.objectifs.enRetard.length} en retard</span>}
        </>
      )}
    </div>
  );
}

/** Deux lignes par période close : les chiffres, puis la suite. */
function BandeBilan({ bloc }: { bloc: BlocCloture }) {
  const b = bloc.bilan;
  return (
    <div style={{ fontSize: 12.5, color: ENCRE2, lineHeight: 1.5, marginTop: 4 }}>
      <strong style={{ color: ENCRE }}>Bilan {bloc.periode.libelle}</strong> — {b.total} h ({b.tauxOccupation} % de la capacité),{' '}
      {b.partParNature.Projet} % sur les projets
      {/* Jamais « 0 tâche » pour une période dont les comptages n'existent pas. */}
      {b.totalTerminees === null ? (
        <span style={{ color: ENCRE3 }}>, tâches terminées non relevées</span>
      ) : (
        <>, {b.totalTerminees} tâches terminées</>
      )}
      {b.echeances && b.echeances.avecDate > 0 && <>, échéances tenues à {b.echeances.part} %</>}.
      <div>
        <strong style={{ color: ENCRE }}>Perspectives {bloc.periodeSuivante.libelle} : </strong>
        {bloc.perspectives ?? <span style={{ color: AMBRE }}>pas encore arrêtées.</span>}
      </div>
    </div>
  );
}

function Titre({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.07em', color: ENCRE3, marginBottom: 4, ...style }}>
      {children}
    </div>
  );
}

function Rien({ texte }: { texte: string }) {
  return <div style={{ fontSize: 12.5, color: ENCRE3, marginBottom: 6 }}>{texte}</div>;
}

/** Une ligne par jour, tenue serrée : la synthèse tient sur une page. */
function TourDeGarde({ report }: { report: MeetingReport }) {
  const { jours } = report.referents;
  return (
    // Flex plutôt qu'un enchaînement de spans : en ligne, la cinquième journée débordait
    // de sa colonne et venait se poser sur le texte de la colonne de droite.
    <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 10, fontSize: 12, color: ENCRE2, lineHeight: 1.6 }}>
      {jours.map((j) => {
        const manque = !j.membre || j.indisponible;
        return (
          <span key={j.iso} style={{ whiteSpace: 'nowrap' }}>
            <span style={{ color: ENCRE3 }}>{j.date.toLocaleDateString('fr-FR', { weekday: 'short' })}</span>{' '}
            <span style={{ color: manque ? '#b91c1c' : ENCRE, fontWeight: 500 }}>
              {j.membre ? j.membre.name.split(' ').slice(-1)[0] : 'à désigner'}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function Absences({ report }: { report: MeetingReport }) {
  // `demi` compte les CASES de la grille, qui valent chacune une demi-journée ; `jours`
  // ne sert qu'à ne pas répéter une date. Les confondre affichait « 5 demi-journée(s) »
  // pour cinq jours entiers de congés.
  const lignes = new Map<string, { nom: string; type: string; jours: string[]; demi: number }>();
  report.grille.forEach((ligne) => {
    ligne.creneaux.forEach((code, i) => {
      if (estNature(code) || code === 'libre') return;
      const iso = toISODate(report.joursAVenir[Math.floor(i / 2)]);
      const cle = `${ligne.member.id}|${code}`;
      const e = lignes.get(cle) ?? { nom: ligne.member.name, type: code, jours: [], demi: 0 };
      e.demi += 1;
      if (!e.jours.includes(iso)) e.jours.push(iso);
      lignes.set(cle, e);
    });
  });

  if (lignes.size === 0) return <Rien texte="Aucune — toute l'équipe est là." />;

  return (
    <>
      {[...lignes.values()].map((l) => (
        // Pastille dans sa propre colonne : en pastille « en ligne », la deuxième ligne
        // d'une absence longue repartait sous elle, collée à la marge.
        <div key={`${l.nom}-${l.type}`} style={{ display: 'flex', gap: 6, fontSize: 12.5, padding: '3px 0', borderTop: `1px solid ${TRAIT}`, color: ENCRE2 }}>
          <span style={{ width: 7, height: 7, borderRadius: 2, background: COULEUR_ABSENCE[l.type as keyof typeof COULEUR_ABSENCE] ?? '#d9f99d', flexShrink: 0, marginTop: 5 }} />
          <span>
            <strong style={{ color: ENCRE, fontWeight: 600 }}>{l.nom}</strong> —{' '}
            {ETIQUETTES_ABSENCE[l.type as keyof typeof ETIQUETTES_ABSENCE] ?? l.type}, {formatDureeAbsence(l.demi)}
          </span>
        </div>
      ))}
    </>
  );
}
