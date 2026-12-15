import { useEffect, useState } from 'react';
import { Dashboard } from './components/Dashboard';
import { DailyView } from './components/DailyView';
import { PlanningView } from './components/PlanningView';
import { TasksView } from './components/TasksView';
import { TimeTrackingView } from './components/TimeTrackingView';
import { TeamView } from './components/TeamView';
import { ApiConsoleView } from './components/ApiConsoleView';
import { SettingsView } from './components/SettingsView';
import { WeeklyReportView } from './components/WeeklyReportView';
import { RoadmapView } from './components/RoadmapView';
import { BilanView } from './components/BilanView';
import { CopilView } from './components/CopilView';
import { MyDayView } from './components/MyDayView';
import { CompactNav, DesktopNav, MobileTabBar } from './components/AppNav';
import { SearchPalette } from './components/SearchPalette';
import { clearLastRepairReport, getLastRepairReport } from './lib/repairIds';
import { useStore } from './store/useStore';
import { isAuthConfigured, signIn as msalLoginOnly, signInWithIdToken, trySilentAccount, signOut as msalSignOut } from './auth/msalClient';
import { backendAvailable, backendLogout, finalizeSsoSession, getBackendSession, loginLdap, loginLocal, type BackendUser } from './auth/backendAuth';
import { setSyncActive, onSyncError, setLinkState } from './lib/syncState';
import { forceServerMode, getMode, recordProbe, switchToLocalMode } from './lib/serverMode';
import { requiresServer } from './lib/deployConfig';
import { useAppMode, useLinkState } from './hooks/useAppStatus';
import { initializeServer } from './lib/serverSync';
import { useServerSync } from './hooks/useServerSync';
import { useConfirm } from './components/ConfirmProvider';
import { countArchived, readLocalArchive } from './lib/localArchive';
import type { AccountInfo } from '@azure/msal-browser';
import { prenomDe } from './lib/identity';

export type Tab =
  | 'myday'
  | 'dashboard'
  | 'daily'
  | 'planning'
  | 'tasks'
  | 'time'
  | 'team'
  | 'api'
  | 'report'
  | 'roadmap'
  | 'bilan'
  | 'copils'
  | 'settings';

// La structure de la navigation (groupes, libellés, repères) vit dans src/lib/navigation.ts :
// la barre large, la barre du téléphone et la recherche globale la lisent toutes, pour qu'un
// onglet ajouté apparaisse partout sans qu'on ait à y penser.

function useTheme() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Le thème sombre imprime mal (texte clair sur fond sombre devient illisible sur papier
  // dès que l'imprimante/le navigateur n'imprime pas les couleurs de fond, ce qui est le
  // réglage par défaut le plus courant) : on bascule temporairement en clair pendant
  // l'impression, quel que soit l'onglet affiché, puis on restaure l'état choisi ensuite.
  useEffect(() => {
    const root = document.documentElement;
    const before = () => root.classList.remove('dark');
    const after = () => root.classList.toggle('dark', dark);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [dark]);

  return { dark, setDark };
}

/**
 * Porte d'authentification. Deux modes selon qu'un serveur d'authentification
 * (server/) est joignable ou non :
 *
 * - Backend joignable : c'est LUI qui décide qui est connecté (cookie de session
 *   httpOnly vérifié à chaque appel). Trois façons d'obtenir cette session :
 *   compte local, identifiants LDAP/Active Directory, ou connexion Microsoft
 *   (le jeton obtenu côté navigateur est envoyé au serveur, qui vérifie sa
 *   signature avant d'ouvrir la session — voir server/src/auth/ssoAuth.js).
 * - Pas de backend : on retombe sur le fonctionnement précédent (SSO Microsoft
 *   géré uniquement côté navigateur via MSAL) — l'application reste utilisable
 *   sans serveur, avec une seule méthode de connexion disponible.
 *
 * La page Paramètres n'est PLUS accessible depuis l'écran de connexion en mode
 * client/serveur : elle permet de créer des comptes et de rediriger l'annuaire, ce
 * qu'un visiteur non authentifié ne doit pas pouvoir faire. L'issue de secours qu'elle
 * constituait est devenue inutile le jour où l'installateur s'est mis à créer un compte
 * « admin » : il y a toujours par quoi entrer. En autonome, en revanche, elle reste
 * accessible — il n'y a ni serveur ni comptes, les données sont dans ce navigateur, et
 * la « connexion » n'y protège rien qu'un visiteur ne puisse déjà lire.
 */
function useAuthGate() {
  const { authSettings } = useStore();
  const [backendUp, setBackendUp] = useState(false);
  const [session, setSession] = useState<BackendUser | null>(null);
  const [msalAccount, setMsalAccount] = useState<AccountInfo | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Incrémenté par « Réessayer » sur l'écran d'indisponibilité, pour relancer la détection
  // sans recharger la page (et donc sans perdre la session en cours).
  const [probeTick, setProbeTick] = useState(0);
  const retryProbe = () => setProbeTick((n) => n + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setChecking(true);
      // Une installation faite avec le service l'exige : on fixe le mode AVANT la sonde,
      // pour qu'un service injoignable donne « Serveur indisponible » et non une
      // application ouverte à tous sur les données du navigateur.
      if (requiresServer()) forceServerMode();
      const up = await backendAvailable();
      if (cancelled) return;
      // Mémorise l'architecture détectée : une fois qu'un navigateur a vu une installation
      // client/serveur, une panne du service ne le fait plus retomber en autonome — il
      // l'annonce et passe en lecture seule. Voir src/lib/serverMode.ts.
      const mode = recordProbe(up);
      setLinkState(mode === 'local' ? 'connecte' : up ? 'connecte' : 'indisponible');
      setBackendUp(up);
      if (up) {
        const me = await getBackendSession();
        if (!cancelled) setSession(me);
      } else if (authSettings.requireLogin) {
        const acc = await trySilentAccount(authSettings).catch(() => null);
        if (!cancelled) setMsalAccount(acc);
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [authSettings, probeTick]);

  const loginMicrosoft = async () => {
    setError(null);
    try {
      if (backendUp) {
        const { idToken } = await signInWithIdToken(authSettings);
        setSession(await finalizeSsoSession(idToken));
      } else {
        setMsalAccount(await msalLoginOnly(authSettings));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const loginLocalAccount = async (username: string, password: string) => {
    setError(null);
    try {
      setSession(await loginLocal(username, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const loginLdapAccount = async (username: string, password: string) => {
    setError(null);
    try {
      setSession(await loginLdap(username, password));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const logout = async () => {
    try {
      if (backendUp) await backendLogout();
      if (msalAccount) await msalSignOut(authSettings).catch(() => {});
    } finally {
      setSession(null);
      setMsalAccount(null);
    }
  };

  // Échanges de données actifs (voir src/lib/syncState.ts et src/hooks/useServerSync.ts) :
  // les données d'équipe ne circulent que si le serveur est joignable ET qu'une vraie session
  // serveur existe (compte local, LDAP ou SSO vérifié côté serveur) — pas juste une session
  // Microsoft gérée par le seul navigateur (msalAccount), qui n'a pas de cookie de session
  // côté serveur et à qui l'API refuserait donc tout (401).
  useEffect(() => {
    setSyncActive(backendUp && Boolean(session), session ? { username: session.username, name: session.name } : null);
  }, [backendUp, session]);

  const isAuthenticated = backendUp ? Boolean(session) : Boolean(msalAccount);
  // Qui peut modifier la configuration. En mode client/serveur, c'est le serveur qui
  // tranche (voir server/src/auth/admin.js) et le navigateur ne fait que suivre. En
  // autonome, il n'y a ni serveur ni comptes : tout est dans ce navigateur, et refuser
  // la configuration à la seule personne qui l'utilise n'empêcherait rien.
  const isAdmin = backendUp ? Boolean(session?.isAdmin) : true;
  const displayName = session?.name ?? msalAccount?.name ?? msalAccount?.username ?? null;
  // En mode client/serveur, la connexion n'est pas une option : les données vivent derrière
  // une API qui exige une session, et sans elle l'application n'aurait rien à afficher.
  // L'interrupteur « exiger la connexion » ne concerne donc que le mode autonome.
  const locked = (getMode() === 'serveur' || authSettings.requireLogin) && !checking && !isAuthenticated;

  return { checking, locked, error, backendUp, session, displayName, isAdmin, retryProbe, loginMicrosoft, loginLocalAccount, loginLdapAccount, logout };
}

type AuthGate = ReturnType<typeof useAuthGate>;

function LockScreen({ authGate }: { authGate: AuthGate }) {
  const { authSettings } = useStore();
  const [showSettings, setShowSettings] = useState(false);
  const [mode, setMode] = useState<'local' | 'ldap' | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  if (showSettings) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6">
        <button onClick={() => setShowSettings(false)} className="mb-4 text-sm text-violet-600 hover:underline dark:text-violet-400">
          ← Retour à l'écran de connexion
        </button>
        <SettingsView />
      </div>
    );
  }

  const submit = async () => {
    if (!mode || !username || !password) return;
    setBusy(true);
    if (mode === 'local') await authGate.loginLocalAccount(username, password);
    else await authGate.loginLdapAccount(username, password);
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-violet-600 text-sm font-bold text-white">IT</div>
        <h1 className="text-base font-semibold text-slate-900 dark:text-white">Suivi Infra & Réseau</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Connexion requise pour accéder à l'application.</p>

        <button
          onClick={authGate.loginMicrosoft}
          disabled={!isAuthConfigured(authSettings)}
          className="mt-4 w-full rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
        >
          Se connecter avec Microsoft
        </button>
        {!isAuthConfigured(authSettings) && (
          <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">La connexion SSO n'est pas encore configurée.</p>
        )}

        {authGate.backendUp && (
          <>
            <div className="my-4 flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-300 dark:text-slate-600">
              <hr className="flex-1 border-slate-200 dark:border-slate-700" /> ou <hr className="flex-1 border-slate-200 dark:border-slate-700" />
            </div>
            <div className="flex gap-2">
              {(['local', 'ldap'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ${
                    mode === m ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m === 'local' ? 'Compte local' : 'Identifiant Windows / LDAP'}
                </button>
              ))}
            </div>
            {mode && (
              <div className="mt-3 space-y-2 text-left">
                <input
                  placeholder="Identifiant"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="input"
                  autoComplete="username"
                />
                <input
                  type="password"
                  placeholder="Mot de passe"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  className="input"
                  autoComplete="current-password"
                />
                <button
                  onClick={submit}
                  disabled={busy || !username || !password}
                  className="w-full rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-40 dark:bg-slate-200 dark:text-slate-900"
                >
                  {busy ? 'Connexion…' : 'Se connecter'}
                </button>
              </div>
            )}
          </>
        )}

        {authGate.error && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{authGate.error}</p>}
        {/* En mode client/serveur, ce lien ouvrait la configuration — création de comptes
            locaux, adresse de l'annuaire LDAP — à quiconque atteignait la page de
            connexion, sans s'authentifier. Il n'apparaît plus que sans serveur, où il n'y
            a ni comptes ni données partagées à protéger. */}
        {!authGate.backendUp && (
          <button onClick={() => setShowSettings(true)} className="mt-4 text-xs text-slate-400 hover:text-violet-600 dark:hover:text-violet-400">
            Paramètres de connexion
          </button>
        )}
        {authGate.backendUp && (
          <p className="mt-4 text-xs text-slate-400">
            La configuration de l'application est réservée au compte « admin », une fois connecté.
          </p>
        )}
      </div>
    </div>
  );
}

/** Cadre commun aux écrans qui précèdent l'application (démarrage, panne, mise en service). */
function Gateway({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-violet-600 text-sm font-bold text-white">IT</div>
        {children}
      </div>
    </div>
  );
}

function LoadingScreen({ message }: { message: string }) {
  return (
    <Gateway>
      <p className="text-center text-sm text-slate-500 dark:text-slate-400" role="status">
        {message}
      </p>
    </Gateway>
  );
}

/**
 * Serveur injoignable alors que ce navigateur sait qu'il s'agit d'une installation
 * client/serveur. On refuse d'afficher et de laisser saisir : les données sont sur le
 * serveur, et laisser travailler hors ligne produirait des modifications que personne ne
 * reverra. On propose donc de réessayer, et — explicitement, avec confirmation — de
 * basculer en autonome pour qui saurait que le serveur ne reviendra pas.
 */
function ServerUnavailableScreen({ onRetry, onSwitchLocal }: { onRetry: () => void; onSwitchLocal: () => void }) {
  return (
    <Gateway>
      <h1 className="text-center text-base font-semibold text-slate-900 dark:text-white">Serveur indisponible</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        Cette installation fonctionne en <strong>mode client/serveur</strong> : les données de l'équipe sont sur le serveur, pas dans ce
        navigateur. Tant qu'il ne répond pas, l'application ne peut ni les afficher ni enregistrer de modification.
      </p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Causes les plus fréquentes : le service <code>SuiviInfraAuth</code> est arrêté sur le serveur, ou le relais <code>/api</code> d'IIS
        ne répond plus. Prévenez l'administrateur si cela persiste.
      </p>
      <button onClick={onRetry} className="mt-4 w-full rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700">
        Réessayer
      </button>
      <button onClick={onSwitchLocal} className="mt-3 w-full text-center text-xs text-slate-400 hover:text-violet-600 dark:hover:text-violet-400">
        Travailler en mode autonome sur ce poste
      </button>
    </Gateway>
  );
}

/**
 * Première utilisation : CETTE ÉQUIPE n'a jamais été mise en service. Deux départs
 * possibles, présentés côte à côte parce que le bon choix dépend de l'historique de
 * l'équipe — et non d'un défaut de l'un ou de l'autre.
 *
 * Depuis le multi-équipe, l'écran se reproduit pour chaque équipe nouvellement créée :
 * le drapeau de mise en service appartient à l'équipe, pas au serveur.
 */
function FirstRunScreen({ onInitialized, nomEquipe }: { onInitialized: () => void; nomEquipe?: string | null }) {
  const archive = readLocalArchive();
  const [busy, setBusy] = useState<'vide' | 'reprise' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();

  const run = async (kind: 'vide' | 'reprise') => {
    if (
      !(await confirm({
        title: kind === 'vide' ? 'Démarrer avec une équipe vide' : 'Reprendre les données de ce poste',
        message:
          kind === 'vide'
            ? "Le serveur démarrera sans aucune donnée : vous créerez l'équipe depuis l'onglet Équipe. Cette mise en service n'a lieu qu'une fois — ensuite, le serveur refusera toute nouvelle initialisation pour protéger le travail de l'équipe."
            : `Les ${archive ? countArchived(archive) : 0} enregistrement(s) conservés sur ce poste deviendront les données de référence de toute l'équipe. À ne faire que depuis le poste qui détient les bonnes données. Cette mise en service n'a lieu qu'une fois.`,
        confirmLabel: kind === 'vide' ? 'Démarrer à vide' : 'Reprendre ces données',
        danger: true,
      }))
    ) {
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      await initializeServer(
        // Une archive faite avant l'arrivée du journal ou des référents n'en contient
        // pas : on complète plutôt que de refuser la reprise, qui ferait perdre tout le
        // reste.
        kind === 'reprise' && archive ? { journalEntries: [], referents: [], pointsReunion: [], groupeTeams: [], membresExclus: [], perspectives: [], plansAnnuels: [], chargeArchive: [], ...archive.data } : undefined
      );
      onInitialized();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Gateway>
      {/* « de l'équipe » et non « du serveur » : depuis le multi-équipe, chaque équipe a
          sa propre mise en service, et le serveur peut déjà en servir dix autres. Parler
          du serveur laisserait croire qu'on s'apprête à toucher à tout le monde. */}
      <h1 className="text-center text-base font-semibold text-slate-900 dark:text-white">
        Mise en service{nomEquipe ? ` — ${nomEquipe}` : " de l'équipe"}
      </h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {nomEquipe ? <><strong>{nomEquipe}</strong> ne contient</> : 'Cette équipe ne contient'} encore aucune donnée.
        Choisissez son point de départ — <strong>une seule fois, par une seule personne</strong> : les autres postes de
        l'équipe basculeront dessus automatiquement. Les autres équipes ne sont pas concernées.
      </p>

      <button
        onClick={() => run('vide')}
        disabled={busy !== null}
        className="mt-4 w-full rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40"
      >
        {busy === 'vide' ? 'Mise en service…' : 'Démarrer avec une équipe vide'}
      </button>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">L'équipe et les tâches se saisissent ensuite dans l'application.</p>

      {archive && (
        <>
          <div className="my-4 flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-300 dark:text-slate-600">
            <hr className="flex-1 border-slate-200 dark:border-slate-700" /> ou <hr className="flex-1 border-slate-200 dark:border-slate-700" />
          </div>
          <button
            onClick={() => run('reprise')}
            disabled={busy !== null}
            className="w-full rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-40 dark:bg-slate-200 dark:text-slate-900"
          >
            {busy === 'reprise' ? 'Mise en service…' : `Reprendre les ${countArchived(archive)} enregistrement(s) de ce poste`}
          </button>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ce poste utilisait l'application en autonome jusqu'au {new Date(archive.archivedAt).toLocaleDateString('fr-FR')}. Ses données
            ont été conservées et peuvent servir de point de départ commun.
          </p>
        </>
      )}

      {error && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </Gateway>
  );
}

function App() {
  // « Ma journée » plutôt que le tableau de bord d'équipe : quatre personnes sur cinq
  // ouvrent l'application pour leur propre travail, pas pour piloter l'équipe.
  const [tab, setTab] = useState<Tab>('myday');
  /**
   * Le jour sur lequel ouvrir Activité du jour, posé par le rattrapage de « Ma journée ».
   * Remis à zéro dès qu'on quitte l'onglet : revenir dessus plus tard doit montrer
   * aujourd'hui, pas le jour qu'on rattrapait la semaine dernière. La `key` du composant
   * dépend de cette date, pour que la vue se remonte sur le bon jour même si elle est
   * déjà affichée.
   */
  const [jourAOuvrir, setJourAOuvrir] = useState<Date | undefined>(undefined);
  const ouvrirJour = (d: Date) => {
    setJourAOuvrir(d);
    setTab('daily');
  };
  /** Toute autre navigation oublie le jour rattrapé : revenir sur Activité du jour plus
   *  tard doit montrer aujourd'hui, pas le jour qu'on rattrapait la semaine dernière. */
  const allerA = (t: Tab) => {
    setJourAOuvrir(undefined);
    setTab(t);
  };
  const [searchOpen, setSearchOpen] = useState(false);
  const { dark, setDark } = useTheme();
  const authGate = useAuthGate();
  const sync = useServerSync();
  const mode = useAppMode();
  const link = useLinkState();
  const confirm = useConfirm();
  const memberCount = useStore((s) => s.members.length);
  /**
   * Le nom de l'équipe servie. Il vient du SERVEUR, jamais du navigateur : c'est lui qui
   * décide quelle équipe on regarde, et un nom décidé ici pourrait désigner autre chose
   * que ce qui s'affiche. Vide en mode autonome, où il n'y a qu'une équipe par
   * construction — celle du poste.
   */
  const equipeNom = sync.equipeNom ?? authGate.session?.equipeNom ?? null;
  /**
   * Personne ne lui a attribué d'équipe. Le serveur refuse alors toutes les données
   * (403) : sans ce bandeau, l'application paraîtrait simplement en panne. Le cas se
   * produit pour un compte d'annuaire dont aucun groupe ne correspond, ou pour un
   * compte créé après la mise en multi-équipe.
   */
  const sansEquipe = Boolean(authGate.session) && authGate.backendUp && authGate.session?.equipe === null;

  const [syncError, setSyncError] = useState<string | null>(null);
  // Réparation d'identifiants dupliqués au chargement (voir src/lib/repairIds.ts) : on le
  // dit à l'utilisateur, parce que les affectations qui visaient un identifiant dupliqué
  // sont restées sur le premier enregistrement et méritent une relecture de sa part.
  const [repairReport, setRepairReport] = useState(() => getLastRepairReport());
  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = onSyncError((message) => {
      setSyncError(message);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setSyncError(null), 8000);
    });
    return () => {
      unsubscribe();
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  // Purge des tâches terminées et absences passées de plus de 10 jours, en mode AUTONOME
  // seulement : en client/serveur c'est le serveur qui purge (server/src/retention.js), et
  // ce navigateur en voit le résultat au sondage suivant. Un passage au chargement puis un
  // par heure — l'application reste souvent ouverte plusieurs jours d'affilée sur un poste
  // d'exploitation, et sans réveil périodique rien ne serait purgé entre deux ouvertures.
  const purgeExpiredRecords = useStore((s) => s.purgeExpiredRecords);
  useEffect(() => {
    if (mode !== 'local') return;
    purgeExpiredRecords();
    const timer = setInterval(() => purgeExpiredRecords(), 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [mode, purgeExpiredRecords]);

  // Ctrl+K / Cmd+K depuis n'importe quel écran. On n'intercepte pas la frappe quand elle
  // vise un champ de saisie : Ctrl+K y est une combinaison d'édition courante, et la voler
  // rendrait la recherche agaçante au lieu d'utile.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey)) return;
      const cible = e.target as HTMLElement | null;
      if (cible && /^(INPUT|TEXTAREA|SELECT)$/.test(cible.tagName)) return;
      e.preventDefault();
      setSearchOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Qui est connecté, à la portée de « Ma journée » sans traverser trois composants.
  // Un seul endroit décide — voir src/lib/identity.ts.
  useEffect(() => {
    (window as unknown as { __suiviSession?: unknown }).__suiviSession = authGate.session
      ? {
          username: authGate.session.username,
          name: authGate.session.name,
          isAdmin: authGate.session.isAdmin,
          // Le nom de l'équipe suit : le rapport de réunion le porte en titre, et il doit
          // nommer l'équipe réellement servie plutôt qu'une constante du code.
          equipe: authGate.session.equipe,
          equipeNom: authGate.session.equipeNom,
        }
      : null;
  }, [authGate.session]);

  const goToMember = () => allerA('planning');

  /**
   * Sortie volontaire du mode client/serveur. Confirmation obligatoire : ce n'est pas un
   * réglage d'affichage, c'est un changement de source de vérité, et la personne doit savoir
   * que ce qu'elle saisira ensuite ne rejoindra pas le serveur.
   */
  const switchLocal = async () => {
    if (
      await confirm({
        title: 'Passer en mode autonome sur ce poste',
        message:
          "L'application cessera de dialoguer avec le serveur et travaillera sur les données de CE navigateur uniquement. Ce que vous saisirez ensuite ne sera pas visible par l'équipe et ne rejoindra pas le serveur, même à son retour. À ne faire que si vous savez que le serveur ne reviendra pas.",
        confirmLabel: 'Passer en autonome',
        danger: true,
      })
    ) {
      switchToLocalMode();
      window.location.reload();
    }
  };

  // ------------------------------------------------------------------------------------
  // Écrans qui précèdent l'application, dans l'ordre où les questions se posent :
  // sait-on où sont les données ? le serveur répond-il ? qui êtes-vous ? les données
  // sont-elles arrivées ? le serveur a-t-il déjà été mis en service ?
  // ------------------------------------------------------------------------------------
  if (authGate.checking) return <LoadingScreen message="Démarrage…" />;

  if (mode === 'serveur' && (!authGate.backendUp || link === 'indisponible')) {
    // On refuse d'afficher l'application plutôt que de la laisser en lecture avec des
    // écritures qui échoueraient : une saisie perdue coûte plus cher qu'un écran d'attente.
    // Le sondage continue en arrière-plan, l'écran disparaît de lui-même au retour du serveur.
    return <ServerUnavailableScreen onRetry={authGate.retryProbe} onSwitchLocal={switchLocal} />;
  }

  if (authGate.locked) return <LockScreen authGate={authGate} />;

  if (mode === 'serveur') {
    if (!sync.hydrated) return <LoadingScreen message="Chargement des données de l'équipe…" />;
    if (sync.initialized === false) return <FirstRunScreen onInitialized={sync.refresh} nomEquipe={equipeNom} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {authGate.session?.defaultPassword && (
        <div className="bg-red-600 px-4 py-2 text-center text-sm font-medium text-white print:hidden">
          Le compte « admin » utilise encore le mot de passe par défaut, qui est public. Changez-le dans
          Paramètres → Authentification locale : tant qu'il est en place, n'importe qui peut ouvrir cette application.
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur print:hidden dark:border-slate-800 dark:bg-slate-950/90">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-sm font-bold text-white">IT</div>
            <div>
              <div className="text-sm font-semibold leading-tight">Suivi Infra & Réseau</div>
              {/* L'effectif était écrit en dur (« 6 personnes ») : sur un serveur fraîchement
                  mis en service, l'en-tête annonçait donc une équipe qui n'existait pas encore. */}
              {/* Le nom de l'équipe est écrit en permanence, et non seulement quand on en
                  change : avec plus de dix équipes cloisonnées, « suis-je au bon endroit ? »
                  est la question qu'on se pose avant d'écrire. */}
              <div className="text-[11px] leading-tight text-slate-400">
                {equipeNom ? <span className="font-medium text-slate-500 dark:text-slate-300">{equipeNom}</span> : "Activité d'équipe"}
                {' · '}
                {memberCount} personne{memberCount > 1 ? 's' : ''}
              </div>
            </div>
          </div>
          <DesktopNav tab={tab} onSelect={allerA} onSearch={() => setSearchOpen(true)} />
          <CompactNav tab={tab} onSelect={allerA} />
          {authGate.displayName && (
            <div className="ml-auto hidden max-w-[220px] items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 md:flex">
              {/* Le mode n'est jamais implicite : un point vert = les données viennent du
                  serveur et y retournent ; pas de point = ce poste travaille seul. */}
              {mode === 'serveur' && authGate.session && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                  title="Mode client/serveur : les données de l'équipe sont sur le serveur, et vos modifications y sont enregistrées."
                  aria-hidden="true"
                />
              )}
              <span className="truncate" title={authGate.displayName}>
                {prenomDe(authGate.displayName)}
              </span>
              <button onClick={authGate.logout} className="shrink-0 text-slate-400 hover:text-violet-600 hover:underline dark:hover:text-violet-400">
                Déconnexion
              </button>
            </div>
          )}
          {/* Sur petit écran la barre groupée est masquée : la recherche doit rester
              atteignable, c'est le seul moyen d'atteindre un élément précis sans parcourir. */}
          <button
            onClick={() => setSearchOpen(true)}
            className={`${authGate.displayName ? '' : 'ml-auto'} rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm dark:border-slate-700 lg:hidden`}
            title="Rechercher (Ctrl+K)"
            aria-label="Rechercher"
          >
            ⌕
          </button>
          <button
            onClick={() => setDark((d) => !d)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm dark:border-slate-700"
            title="Basculer le thème"
          >
            {dark ? '☀️' : '🌙'}
          </button>
        </div>
      </header>

      {repairReport && (
        <div className="mx-auto mt-3 max-w-7xl px-4 print:hidden">
          <div className="flex items-start justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <span>
              <strong>{repairReport.total} enregistrement(s) portaient le même identifiant</strong> (anomalie d'une version précédente) et
              viennent d'être corrigés automatiquement au chargement. Les affectations qui pointaient vers un identifiant dupliqué sont
              restées sur le premier enregistrement : vérifiez les assignations des membres et tâches concernés.
            </span>
            <button
              onClick={() => {
                clearLastRepairReport();
                setRepairReport(null);
              }}
              className="shrink-0 hover:underline"
            >
              J'ai compris
            </button>
          </div>
        </div>
      )}

      {sansEquipe && (
        <div className="mx-auto max-w-3xl px-4 pt-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <div className="font-semibold">Aucune équipe ne vous est affectée</div>
            <p className="mt-1 text-xs">
              L'application est cloisonnée par équipe, et votre compte n'est rattaché à aucune : il n'y a donc rien à vous
              montrer. Demandez à l'administrateur de la plateforme de vous rattacher à votre équipe — c'est l'affaire de
              quelques secondes, dans Paramètres → Équipes.
            </p>
          </div>
        </div>
      )}

      {syncError && (
        <div className="mx-auto mt-3 max-w-7xl px-4 print:hidden">
          <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            <span>{syncError}</span>
            <button onClick={() => setSyncError(null)} className="shrink-0 hover:underline">
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* pb-20 sur petit écran : la barre fixe du bas recouvrirait sinon le dernier bloc,
          et rien n'indiquerait qu'il reste du contenu dessous. */}
      <main className="mx-auto max-w-7xl px-4 py-6 pb-20 lg:pb-6">
        {tab === 'myday' && <MyDayView onNavigate={allerA} onOuvrirJour={ouvrirJour} />}
        {tab === 'dashboard' && <Dashboard onSelectMember={goToMember} onNavigate={allerA} />}
        {tab === 'daily' && <DailyView key={jourAOuvrir?.getTime() ?? 'aujourdhui'} dateInitiale={jourAOuvrir} />}
        {tab === 'planning' && <PlanningView />}
        {tab === 'tasks' && <TasksView />}
        {tab === 'time' && <TimeTrackingView />}
        {tab === 'team' && <TeamView />}
        {tab === 'api' && <ApiConsoleView />}
        {tab === 'report' && <WeeklyReportView />}
        {tab === 'roadmap' && <RoadmapView />}
        {tab === 'bilan' && <BilanView canEdit={authGate.isAdmin} />}
        {tab === 'copils' && <CopilView />}
        {tab === 'settings' && <SettingsView canEdit={authGate.isAdmin} />}
      </main>

      <MobileTabBar tab={tab} onSelect={allerA} />
      {searchOpen && <SearchPalette onClose={() => setSearchOpen(false)} onNavigate={allerA} />}
    </div>
  );
}

export default App;
