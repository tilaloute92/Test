import { ApercuReleve } from './ApercuReleve'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Btn } from './ui'
import * as api from '../lib/api'
import { deviceMeta } from '../lib/catalog'
import { devinerType } from '../lib/discovery'
import { CHAMPS_A_SAISIR, CHAMPS_LIEN_NON_LUS, debitLisible, planifier, resumer, type LigneReleve, type Releve } from '../lib/releve'
import { useDiagram } from '../store/useDiagram'
import { useSession } from '../store/useSession'

/**
 * Relevé par le serveur.
 *
 * On donne une ou plusieurs adresses ; le serveur interroge l'équipement en SNMP, puis ses
 * voisins, de proche en proche. L'écran montre ensuite, champ par champ, ce qui changerait
 * sur le schéma. Rien n'est écrit avant « Appliquer » — sauf si l'on a coché la case pour
 * s'en passer.
 */

const CLE_AUTO = 'netschema:releve:auto'

const RESULTAT: Record<LigneReleve['etat'], [string, string]> = {
  attente: ['bg-slate-100 text-slate-600', 'En attente'],
  cours: ['bg-blue-100 text-blue-800', 'Interrogation…'],
  lu: ['bg-emerald-100 text-emerald-800', 'Lu'],
  'non-interroge': ['bg-slate-100 text-slate-600', 'Non interrogé'],
  muet: ['bg-slate-100 text-slate-600', 'Ne répond pas'],
  acces: ['bg-red-100 text-red-800', 'Accès refusés'],
  erreur: ['bg-red-100 text-red-800', 'Lecture interrompue'],
}

const MOTIF: Record<NonNullable<LigneReleve['motif']>, string> = {
  seuil: 'sous le seuil de liaisons : posé d’après son voisin',
  perimetre: 'hors du périmètre autorisé : posé d’après son voisin',
  'sans-adresse': 'aucune adresse annoncée : posé d’après son voisin',
  limite: 'plafond d’équipements atteint',
  annule: 'relevé arrêté',
}

function Pastille({ classe, children }: { classe: string; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${classe}`}>{children}</span>
}

const CHAMP = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] outline-none focus:border-blue-400'

// ─── Réglages (administrateur) ───────────────────────────────────────────────

function Reglages({ reglages, onPose, onFerme }: { reglages: api.ReglagesSnmp; onPose: (r: api.ReglagesSnmp) => void; onFerme: () => void }) {
  const [acces, setAcces] = useState<api.AccesSnmpSaisi[]>(() => reglages.acces.map((a) => ({ id: a.id, nom: a.nom, version: a.version, utilisateur: a.utilisateur, authAlgo: a.authAlgo ?? 'sha256' })))
  const [perimetre, setPerimetre] = useState(reglages.perimetre.join('\n'))
  const [erreur, setErreur] = useState('')
  const [envoi, setEnvoi] = useState(false)
  const changer = (rang: number, plus: Partial<api.AccesSnmpSaisi>) => setAcces((liste) => liste.map((a, i) => (i === rang ? { ...a, ...plus } : a)))

  const enregistrer = async () => {
    setEnvoi(true)
    setErreur('')
    try {
      onPose(await api.poserReglagesSnmp({ acces, perimetre: perimetre.split(/[\s,;]+/).filter(Boolean) }))
      onFerme()
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Enregistrement refusé.')
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3" aria-label="Réglages du relevé">
      <h2 className="text-[13px] font-semibold text-slate-800">Accès et périmètre</h2>
      <p className="pt-1 text-[12px] leading-relaxed text-slate-500">
        Les secrets restent sur le serveur : ils ne sont jamais renvoyés ici. Un champ de secret laissé vide garde celui
        qui est enregistré. Les accès sont essayés dans l’ordre.
      </p>
      <div className="flex flex-col gap-2 pt-3">
        {acces.map((a, rang) => (
          <div key={a.id ?? `nouveau-${rang}`} className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-2 md:grid-cols-6">
            <input className={CHAMP} aria-label="Nom de l’accès" placeholder="Nom" value={a.nom} onChange={(e) => changer(rang, { nom: e.target.value })} />
            <select className={CHAMP} aria-label="Version SNMP" value={a.version} onChange={(e) => changer(rang, { version: e.target.value as '2c' | '3' })}>
              <option value="3">SNMPv3</option>
              <option value="2c">SNMPv2c</option>
            </select>
            {a.version === '2c' ? (
              <input className={`${CHAMP} md:col-span-3`} type="password" autoComplete="off" aria-label="Communauté" placeholder={a.id ? 'Communauté (inchangée)' : 'Communauté'} value={a.communaute ?? ''} onChange={(e) => changer(rang, { communaute: e.target.value })} />
            ) : (
              <>
                <input className={CHAMP} aria-label="Utilisateur" placeholder="Utilisateur" value={a.utilisateur ?? ''} onChange={(e) => changer(rang, { utilisateur: e.target.value })} />
                <div className="flex gap-1">
                  <select className={CHAMP} aria-label="Algorithme d’authentification" value={a.authAlgo ?? 'sha256'} onChange={(e) => changer(rang, { authAlgo: e.target.value as 'md5' | 'sha1' | 'sha256' })}>
                    <option value="sha256">SHA-256</option>
                    <option value="sha1">SHA-1</option>
                    <option value="md5">MD5</option>
                  </select>
                </div>
                <input className={CHAMP} type="password" autoComplete="off" aria-label="Secret d’authentification" placeholder={a.id ? 'Authentification (inchangée)' : 'Secret d’authentification'} value={a.authSecret ?? ''} onChange={(e) => changer(rang, { authSecret: e.target.value })} />
                <input className={CHAMP} type="password" autoComplete="off" aria-label="Secret de chiffrement" placeholder={a.id ? 'Chiffrement AES (inchangé)' : 'Secret de chiffrement AES'} value={a.chiffrementSecret ?? ''} onChange={(e) => changer(rang, { chiffrementSecret: e.target.value })} />
              </>
            )}
            <Btn onClick={() => setAcces((liste) => liste.filter((_, i) => i !== rang))}>Retirer</Btn>
          </div>
        ))}
        <div>
          <Btn onClick={() => setAcces((liste) => [...liste, { nom: '', version: '3', authAlgo: 'sha256' }])}>Ajouter un accès</Btn>
        </div>
      </div>
      <label className="block pt-3 text-[12px] font-medium text-slate-700" htmlFor="releve-perimetre">
        Réseaux autorisés (un par ligne, par exemple 10.20.0.0/16)
      </label>
      <textarea id="releve-perimetre" className={`${CHAMP} mt-1 min-h-[70px] font-mono`} spellCheck={false} value={perimetre} onChange={(e) => setPerimetre(e.target.value)} />
      <p className="pt-1 text-[12px] text-slate-500">
        Les identifiants ne partent jamais vers une adresse hors de ces réseaux, même si un voisin l’annonce.
      </p>
      {erreur && <p className="pt-2 text-[12px] text-red-700" role="alert">{erreur}</p>}
      <div className="flex gap-2 pt-3">
        <Btn variant="primary" onClick={() => void enregistrer()} disabled={envoi}>Enregistrer</Btn>
        <Btn onClick={onFerme}>Fermer</Btn>
      </div>
    </section>
  )
}

// ─── Écran ───────────────────────────────────────────────────────────────────

export function ReleveServeur() {
  const mode = useSession((s) => s.mode)
  const user = useSession((s) => s.user)
  const diagram = useDiagram((s) => s.diagram)
  const layout = useDiagram((s) => s.layout)
  const notify = useDiagram((s) => s.notify)
  const setAppView = useDiagram((s) => s.setAppView)
  const [reglages, setReglages] = useState<api.ReglagesSnmp | null>(null)
  const [reglagesOuverts, setReglagesOuverts] = useState(false)
  const [departs, setDeparts] = useState('')
  const [seuil, setSeuil] = useState(2)
  const [releve, setReleve] = useState<Releve | null>(null)
  const [erreur, setErreur] = useState('')
  const [choisie, setChoisie] = useState<string | null>(null)
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(CLE_AUTO) === '1'
    } catch {
      return false
    }
  })
  /** Relevé déjà appliqué (ou que la case ne doit pas appliquer d'office). */
  const [appliqueId, setAppliqueId] = useState<string | null>(null)
  const peutLancer = user?.role === 'editeur' || user?.role === 'admin'

  useEffect(() => {
    if (mode !== 'server' || !peutLancer) return
    api.lireReglagesSnmp().then(setReglages, (e: unknown) => setErreur(e instanceof Error ? e.message : 'Réglages illisibles.'))
  }, [mode, peutLancer])

  const appliquer = useCallback((lu: Releve) => {
    const aPoser = planifier(useDiagram.getState().diagram, lu)
    const b = resumer(aPoser)
    setAppliqueId(lu.id)
    if (useDiagram.getState().appliquerReleve(aPoser)) {
      notify(`Relevé appliqué : ${b.crees} équipement(s) créé(s), ${b.modifies} mis à jour, ${b.liensCrees} liaison(s) tracée(s), ${b.liensModifies} complétée(s) — Ctrl+Z pour revenir en arrière.`)
      setAppView('diagram')
    } else {
      notify(useDiagram.getState().diagram.locked ? 'Le schéma est verrouillé : rien n’a été appliqué.' : 'Le schéma est déjà à jour : rien à appliquer.')
    }
  }, [notify, setAppView])

  // Suivi du relevé en cours : une question par seconde, tant qu'il tourne. Avec « appliquer
  // sans demander », le relevé est posé dès qu'il se termine.
  const enCours = releve?.etat === 'cours'
  const idReleve = releve?.id
  useEffect(() => {
    if (!enCours || !idReleve) return
    const minuterie = setInterval(() => {
      api.lireReleve(idReleve).then((lu) => {
        setReleve(lu)
        if (lu.etat === 'fini' && auto) appliquer(lu)
      }, (e: unknown) => {
        setErreur(e instanceof Error ? e.message : 'Relevé perdu.')
        setReleve((r) => (r ? { ...r, etat: 'annule' } : r))
      })
    }, 1000)
    return () => clearInterval(minuterie)
  }, [enCours, idReleve, auto, appliquer])

  const plan = useMemo(() => (releve && releve.etat !== 'cours' ? planifier(diagram, releve) : null), [releve, diagram])
  const bilan = plan ? resumer(plan) : null
  const rienAChanger = bilan !== null && bilan.crees + bilan.modifies + bilan.liensCrees + bilan.liensModifies === 0

  const lancer = async () => {
    setErreur('')
    setChoisie(null)
    try {
      const id = await api.lancerReleve(departs.split(/[\s,;]+/).filter(Boolean), seuil)
      setReleve(await api.lireReleve(id))
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Le relevé n’a pas pu être lancé.')
    }
  }

  if (mode !== 'server') {
    return (
      <p className="max-w-3xl rounded-lg border border-slate-200 bg-white p-3 text-[13px] leading-relaxed text-slate-600">
        Le relevé par adresse IP est fait par le serveur NetSchema : un navigateur ne peut pas interroger un équipement.
        Ouvrez l’application depuis le serveur pour l’utiliser, ou collez un relevé dans l’onglet « Relevé collé ».
      </p>
    )
  }
  if (!peutLancer) {
    return <p className="rounded-lg border border-slate-200 bg-white p-3 text-[13px] text-slate-600">Le relevé est réservé aux éditeurs et aux administrateurs.</p>
  }

  const pret = reglages !== null && reglages.acces.length > 0 && reglages.perimetre.length > 0
  const ligneChoisie = releve?.lignes.find((l) => l.cle === choisie) ?? null
  const changement = ligneChoisie && plan ? plan.noeuds.find((n) => n.nom.toLowerCase() === ligneChoisie.nom.toLowerCase() || n.apres.name.toLowerCase() === ligneChoisie.nom.toLowerCase()) : undefined
  const liensChoisis = ligneChoisie && plan ? plan.liens.filter((l) => l.de === ligneChoisie.nom || l.vers === ligneChoisie.nom) : []
  const faits = releve ? releve.lignes.filter((l) => l.etat !== 'attente' && l.etat !== 'cours').length : 0

  return (
    <div className="flex flex-col gap-4">
      {/* ── Étape 1 ── */}
      <section aria-label="Cibles et accès" className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <label className="block text-[12px] font-medium text-slate-700" htmlFor="releve-departs">Adresses de départ</label>
          <textarea id="releve-departs" className={`${CHAMP} mt-1 min-h-[64px] font-mono`} spellCheck={false} placeholder="10.20.0.2" value={departs} onChange={(e) => setDeparts(e.target.value)} />
          <p className="pt-1 text-[12px] text-slate-500">Une adresse par ligne. Les autres équipements sont trouvés en suivant les liaisons.</p>
          <label className="flex flex-wrap items-center gap-2 pt-3 text-[12px] font-medium text-slate-700" htmlFor="releve-seuil">
            Interroger un voisin à partir de
            <input id="releve-seuil" type="number" min={1} max={16} value={seuil} onChange={(e) => setSeuil(Math.min(16, Math.max(1, Number(e.target.value) || 1)))} className={`${CHAMP.replace('w-full ', '')} w-16 font-mono`} />
            liaisons
          </label>
          <p className="pt-1 text-[12px] leading-relaxed text-slate-500">
            En dessous, l’équipement est posé d’après ce que son voisin annonce, sans être lu. À 1, tous les équipements
            reliés sont interrogés.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[12px] font-medium text-slate-700">Accès en lecture seule, gardés sur le serveur</div>
          {reglages === null ? (
            <p className="pt-2 text-[12px] text-slate-500">Lecture des réglages…</p>
          ) : (
            <>
              <ul className="flex flex-col gap-1.5 pt-2">
                {reglages.acces.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[13px]">
                    <Pastille classe="bg-slate-200 text-slate-700">SNMP{a.version === '3' ? 'v3' : 'v2c'}</Pastille>
                    <span className="font-medium text-slate-800">{a.nom}</span>
                    <span className="ml-auto text-[12px] text-slate-500">{a.niveau}</span>
                  </li>
                ))}
                {reglages.acces.length === 0 && <li className="text-[12px] text-amber-700">Aucun accès enregistré.</li>}
              </ul>
              <p className="pt-2 text-[12px] text-slate-500">
                Périmètre autorisé : {reglages.perimetre.length > 0 ? <span className="font-mono">{reglages.perimetre.join(', ')}</span> : <span className="text-amber-700">aucun réseau</span>}
              </p>
              {!pret && <p className="pt-1 text-[12px] text-amber-700">{user?.role === 'admin' ? 'Réglez un accès et un périmètre avant de lancer un relevé.' : 'Un administrateur doit régler un accès et un périmètre avant le premier relevé.'}</p>}
            </>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-3">
            <Btn variant="primary" onClick={() => void lancer()} disabled={!pret || enCours || !departs.trim()}>Lancer le relevé</Btn>
            {enCours && releve && <Btn onClick={() => void api.arreterReleve(releve.id)}>Arrêter</Btn>}
            {user?.role === 'admin' && <Btn onClick={() => setReglagesOuverts((o) => !o)}>Régler les accès…</Btn>}
            {releve && <span className="text-[12px] text-slate-500">{faits} sur {releve.lignes.length} équipement(s)</span>}
          </div>
          {erreur && <p className="pt-2 text-[12px] text-red-700" role="alert">{erreur}</p>}
        </div>
      </section>

      {reglagesOuverts && reglages && <Reglages reglages={reglages} onPose={setReglages} onFerme={() => setReglagesOuverts(false)} />}

      {/* ── Étape 2 ── */}
      {releve && (
        <section aria-label="Équipements reliés" className="rounded-lg border border-slate-200 bg-white p-3">
          <h2 className="text-[13px] font-semibold text-slate-800">
            Les équipements reliés, dans l’ordre d’interrogation <span className="font-normal text-slate-500">— cliquez une ligne pour voir ses interfaces</span>
          </h2>
          <div className="overflow-x-auto pt-2">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  {['Adresse', 'Équipement', 'Type reconnu', 'Trouvé par', 'Liaisons', 'Lu par', 'Interfaces', 'Résultat'].map((t) => <th key={t} className="whitespace-nowrap px-2 py-1.5 font-medium">{t}</th>)}
                </tr>
              </thead>
              <tbody>
                {releve.lignes.map((ligne) => {
                  const e = ligne.equipement
                  const type = e || ligne.annonce ? deviceMeta(devinerType(e ? [e.modele, e.description].filter(Boolean).join(' ') : ligne.annonce?.description, ligne.annonce?.capacites)).label : ''
                  const [classe, texte] = RESULTAT[ligne.etat]
                  return (
                    <tr
                      key={ligne.cle}
                      tabIndex={0}
                      aria-selected={ligne.cle === choisie}
                      onClick={() => setChoisie(ligne.cle)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setChoisie(ligne.cle)
                        }
                      }}
                      className={`cursor-pointer border-b border-slate-100 align-top last:border-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 ${ligne.cle === choisie ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="whitespace-nowrap px-2 py-1.5 font-mono">{ligne.adresse ?? '—'}</td>
                      <td className="px-2 py-1.5">
                        <div className="text-slate-800">{ligne.nom}</div>
                        <div className="text-[11.5px] text-slate-500">{e?.modele ?? (e?.description ?? ligne.annonce?.description ?? '').split(/[\r\n,]/)[0]?.slice(0, 60)}</div>
                      </td>
                      <td className="px-2 py-1.5">{type}</td>
                      <td className="px-2 py-1.5">{ligne.trouvePar === 'départ' ? 'adresse de départ' : `voisin de ${ligne.trouvePar}`}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{ligne.liaisons}</td>
                      <td className="px-2 py-1.5">{ligne.acces ?? '—'}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{e ? e.interfaces.length : ''}</td>
                      <td className="px-2 py-1.5">
                        <Pastille classe={classe}>{texte}</Pastille>
                        {(ligne.motif || ligne.message) && <div className="pt-0.5 text-[11.5px] text-slate-500">{ligne.motif ? MOTIF[ligne.motif] : ligne.message}</div>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── Étape 3 ── */}
      {plan && bilan && releve && (
        <section aria-label="Ce qui change sur le schéma" className="rounded-lg border border-slate-200 bg-white p-3">
          <h2 className="text-[13px] font-semibold text-slate-800">Ce qui change sur le schéma</h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-1 pt-2 text-[13px] text-slate-600">
            {([[bilan.crees, 'équipement(s) à créer'], [bilan.modifies, 'équipement(s) à mettre à jour'], [bilan.liensCrees, 'liaison(s) à tracer'], [bilan.liensModifies, 'liaison(s) à compléter']] as const).map(([n, t]) => (
              <li key={t}><b className="pr-1.5 text-[18px] font-semibold tabular-nums text-slate-900">{n}</b>{t}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-3">
            <Btn variant="primary" onClick={() => appliquer(releve)} disabled={rienAChanger || appliqueId === releve.id}>Appliquer au schéma</Btn>
            <Btn onClick={() => { setReleve(null); setChoisie(null) }}>Tout ignorer</Btn>
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              <input
                type="checkbox"
                checked={auto}
                onChange={(event) => {
                  setAuto(event.target.checked)
                  try {
                    localStorage.setItem(CLE_AUTO, event.target.checked ? '1' : '0')
                  } catch {
                    /* le réglage vaut pour la séance */
                  }
                }}
              />
              Appliquer sans demander aux prochains relevés
            </label>
          </div>
          {rienAChanger && <p className="pt-2 text-[12px] text-slate-500">Le schéma dit déjà tout ce que le relevé a lu.</p>}
          {!rienAChanger && (
            <div className="pt-3">
              <ApercuReleve
                diagram={diagram}
                plan={plan}
                layout={layout}
                choisi={ligneChoisie?.nom}
                onChoisir={(nom) => {
                  const ligne = releve.lignes.find((l) => l.nom.toLowerCase() === nom.toLowerCase())
                  if (ligne) setChoisie(ligne.cle)
                }}
              />
            </div>
          )}

          {ligneChoisie && (
            <div className="grid gap-3 pt-4 lg:grid-cols-2">
              <div>
                <h3 className="text-[12.5px] font-semibold text-slate-800">Fiche de {ligneChoisie.nom}</h3>
                <table className="mt-1 w-full border-collapse text-left text-[12.5px]">
                  <tbody>
                    {(changement?.champs ?? []).map((c) => (
                      <tr key={c.champ} className="border-b border-slate-100">
                        <td className="px-2 py-1 text-slate-600">{c.libelle}</td>
                        <td className="px-2 py-1">{c.avant && <span className="pr-1 text-slate-400 line-through">{c.avant}</span>}{c.apres}</td>
                        <td className="px-2 py-1 text-right"><Pastille classe={ligneChoisie.equipement ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}>{ligneChoisie.equipement ? 'lu' : 'annoncé par le voisin'}</Pastille></td>
                      </tr>
                    ))}
                    {!changement && <tr><td className="px-2 py-1 text-slate-500" colSpan={3}>Rien à changer sur la fiche.</td></tr>}
                    {CHAMPS_A_SAISIR.map((c) => (
                      <tr key={c} className="border-b border-slate-100 last:border-0">
                        <td className="px-2 py-1 text-slate-600">{c}</td>
                        <td />
                        <td className="px-2 py-1 text-right"><Pastille classe="bg-amber-100 text-amber-800">à saisir</Pastille></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {liensChoisis.map((l) => (
                  <div key={l.apres.id} className="pt-3">
                    <h3 className="text-[12.5px] font-semibold text-slate-800">Liaison {l.de} ↔ {l.vers} <span className="font-normal text-slate-500">— {l.cree ? 'à tracer' : 'à compléter'}</span></h3>
                    <table className="mt-1 w-full border-collapse text-left text-[12.5px]">
                      <tbody>
                        {l.champs.map((c) => (
                          <tr key={c.champ} className="border-b border-slate-100">
                            <td className="px-2 py-1 text-slate-600">{c.libelle}</td>
                            <td className="px-2 py-1">{c.avant && <span className="pr-1 text-slate-400 line-through">{c.avant}</span>}{c.apres}</td>
                          </tr>
                        ))}
                        <tr><td className="px-2 py-1 text-slate-500" colSpan={2}>Non lus en SNMP : {CHAMPS_LIEN_NON_LUS.join(', ').toLowerCase()}.</td></tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
              <div>
                <h3 className="text-[12.5px] font-semibold text-slate-800">Interfaces de {ligneChoisie.nom}</h3>
                {ligneChoisie.equipement ? (
                  <div className="mt-1 max-h-[420px] overflow-auto">
                    <table className="w-full border-collapse text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                          {['Interface', 'État', 'Débit', 'VLAN / IP', 'Agrégat'].map((t) => <th key={t} className="px-2 py-1 font-medium">{t}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {ligneChoisie.equipement.interfaces.map((i) => (
                          <tr key={i.index} className="border-b border-slate-100 align-top last:border-0">
                            <td className="px-2 py-1"><span className="font-mono">{i.nom}</span>{i.description && <div className="text-[11.5px] text-slate-500">{i.description}</div>}</td>
                            <td className="px-2 py-1"><Pastille classe={i.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}>{i.active ? 'active' : i.ouverte ? 'inactive' : 'fermée'}</Pastille></td>
                            <td className="whitespace-nowrap px-2 py-1">{debitLisible(i.debitMbps) ?? ''}</td>
                            <td className="px-2 py-1">{[i.mode === 'trunk' ? `trunk · ${i.vlans ?? ''}` : i.mode === 'access' ? `accès · VLAN ${i.vlans ?? ''}` : '', ...i.adresses].filter(Boolean).join(' · ')}</td>
                            <td className="px-2 py-1">{i.agregat ?? ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="pt-1 text-[12px] text-slate-500">Équipement non lu : seuls les ports vus par ses voisins sont connus.</p>
                )}
              </div>
            </div>
          )}
          <p className="pt-3 text-[12px] leading-relaxed text-slate-500">
            Un relevé ne supprime rien et ne déplace aucun équipement déjà placé. Ce qu’il n’a pas lu — site, baie, garantie,
            notes, tracé des liaisons — reste tel que vous l’avez saisi.
          </p>
        </section>
      )}
    </div>
  )
}
