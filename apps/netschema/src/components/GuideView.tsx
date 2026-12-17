import { useState, type ReactNode } from 'react'
import { Btn } from './ui'
import { RENDU_PAR_DEFAUT, STYLES_AU_MENU } from '../lib/rendu'
import { VOICE_EXAMPLE_GROUPS } from '../lib/voice'
import { APP_VERSION } from '../lib/version'
import { useDiagram } from '../store/useDiagram'
import type { AppView } from '../types'

/**
 * Guide d'utilisation intégré.
 *
 * Le manuel vit dans l'application plutôt que dans un fichier à côté : il connaît l'état
 * réel du schéma, ses exemples vocaux s'exécutent d'un clic, et ses renvois ouvrent
 * directement le module concerné. Le contenu est déclaratif (`SECTIONS`) pour rester
 * filtrable par la recherche.
 */

interface Section {
  id: string
  title: string
  /** Mots supplémentaires pris en compte par la recherche. */
  keywords?: string
  body: ReactNode
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
        {n}
      </span>
      <span className="text-[13px] leading-relaxed text-slate-700">{children}</span>
    </li>
  )
}

function Keys({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-700">
      {children}
    </kbd>
  )
}

function Shortcuts({ rows }: { rows: [string, string][] }) {
  return (
    <table className="w-full border-collapse text-[13px]">
      <tbody>
        {rows.map(([keys, what]) => (
          <tr key={keys} className="border-b border-slate-100 last:border-0">
            <td className="w-44 py-1.5 pr-3 align-top">
              {keys.split(' + ').map((key, index) => (
                <span key={key}>
                  {index > 0 && <span className="px-1 text-slate-500">+</span>}
                  <Keys>{key}</Keys>
                </span>
              ))}
            </td>
            <td className="py-1.5 text-slate-700">{what}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
      {children}
    </p>
  )
}

function P({ children }: { children: ReactNode }) {
  return <p className="text-[13px] leading-relaxed text-slate-700">{children}</p>
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-slate-700">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  )
}

export function GuideView() {
  const setAppView = useDiagram((s) => s.setAppView)
  const setVoiceOpen = useDiagram((s) => s.setVoiceOpen)
  const setPanel = useDiagram((s) => s.setPanel)
  const setImportOpen = useDiagram((s) => s.setImportOpen)
  const setCommandOpen = useDiagram((s) => s.setCommandOpen)
  const setAssistantOpen = useDiagram((s) => s.setAssistantOpen)
  const setDuplicateOpen = useDiagram((s) => s.setDuplicateOpen)
  const setVueLogique = useDiagram((s) => s.setVueLogique)
  const loadSample = useDiagram((s) => s.loadSample)
  const ouvrirModeles = useDiagram((s) => s.ouvrirModeles)
  const run = useDiagram((s) => s.runVoiceCommand)
  const notify = useDiagram((s) => s.notify)

  const [query, setQuery] = useState('')
  /** Dernière commande d'exemple lancée depuis le guide, avec la réponse obtenue. */
  const [tried, setTried] = useState<{ command: string; message: string; ok: boolean } | null>(null)

  const openIn = (view: AppView, after?: () => void) => {
    setAppView(view)
    after?.()
  }

  const tryCommand = (command: string) => {
    const result = run(command)
    setTried({ command, ...result })
    notify(result.message)
  }

  const sections: Section[] = [
    {
      id: 'demarrer',
      title: 'Prise en main',
      keywords: 'debuter commencer premier schema exemple demarrage installation prise en main',
      body: (
        <>
          <P>
            NetSchema produit des schémas d'infrastructure à partir d'une description des
            équipements : vous posez les briques, l'application place, relie, contrôle et
            exporte. Tout est enregistré dans le navigateur — aucun serveur, aucun compte.
          </P>
          <ol className="flex flex-col gap-2">
            <Step n={1}>
              Partez d'un <b>modèle préparé</b> : dix infrastructures complètes, du petit bureau
              au centre de données, avec leurs zones, leurs VLAN, leur plan d'adressage et leur
              matrice de flux (<i>Un modèle préparé…</i> sur l'accueil, ou le volet{' '}
              <i>Modèles</i> de la bibliothèque). Ou d'une <b>ossature</b> : un plan vide en
              propose sept (petit site, campus trois niveaux, salle serveurs spine-leaf…),
              posées, nommées et raccordées d'un clic. Si les équipements existent déjà dans l'inventaire, <b>reprenez-les</b>{' '}
              : ils arrivent avec leurs fiches et leurs liaisons. Ou posez-les un à un : glissez-les
              depuis la palette, ou dites-les (« ajoute deux switchs cœur et quatre switchs
              d'accès »).
            </Step>
            <Step n={2}>
              Reliez-les : touche <Keys>L</Keys> puis un clic sur chaque extrémité. Le type de
              liaison est déduit des deux équipements et reste modifiable.
            </Step>
            <Step n={3}>
              Rangez : <b>Disposer</b> range le schéma en couches (cœur en haut, postes en bas)
              et respecte les sites, zones et grappes.
            </Step>
            <Step n={4}>
              Contrôlez et exportez : l'onglet <b>Haute dispo</b> note la robustesse, les boutons
              d'export produisent un PNG, un SVG ou un JSON.
            </Step>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', loadSample)}>
              Charger le schéma d'exemple
            </Btn>
            <Btn onClick={() => openIn('diagram')}>Aller au schéma</Btn>
          </div>
          <Note>
            Le travail en cours est conservé dans le stockage local du navigateur. Pour le
            transporter d'un poste à l'autre, exportez le JSON : c'est le format qui contient
            tout (positions, liaisons, VLAN, baies, inventaire).
          </Note>
        </>
      ),
    },
    {
      id: 'modeles',
      title: 'Modèles de schémas',
      keywords:
        'modele modeles template templates gabarit schema prepare pret exemple infrastructure type petit bureau pme siege agence vpn dmz publication web salle serveurs campus multi-sites sd-wan centre de donnees datacenter spine leaf niveau simple complexe galerie',
      body: (
        <>
          <P>
            Dix infrastructures préparées, de la plus simple à la plus complexe. Chacune arrive
            complète : équipements nommés et raccordés, zones, VLAN et plan d'adressage, grappes
            de haute disponibilité, matrice de flux. On ouvre celle qui ressemble à la sienne,
            puis on l'adapte.
          </P>
          <List
            items={[
              <>
                <b>Niveau 1 · Essentiel</b> — <i>Petit bureau</i> : une box, un switch, le Wi-Fi,
                un NAS et sa copie hors site.
              </>,
              <>
                <b>Niveau 2 · Cloisonné</b> — <i>Bureau cloisonné</i> (un pare-feu, trois VLAN),{' '}
                <i>Siège et agence reliés par VPN</i>, <i>PME sur un site</i> (cœur de réseau,
                deux étages, serveurs derrière le pare-feu).
              </>,
              <>
                <b>Niveau 3 · Redondé</b> — <i>Siège redondé</i> (deux opérateurs, pare-feu en
                grappe, cœur en paire) et <i>Publication web en DMZ</i> (répartiteurs, web,
                applications et données en zones séparées).
              </>,
              <>
                <b>Niveau 4 · Structuré</b> — <i>Salle serveurs virtualisée</i> (hyperviseurs,
                double fabrique de stockage, sauvegarde immuable, baies) et{' '}
                <i>Campus à trois niveaux</i> (cœur, distribution par bâtiment, accès).
              </>,
              <>
                <b>Niveau 5 · Étendu</b> — <i>Entreprise multi-sites</i> (siège, site de secours,
                agences en SD-WAN, cloud) et <i>Centre de données spine-leaf</i>.
              </>,
            ]}
          />
          <P>
            La galerie montre pour chaque modèle un aperçu, ses chiffres, à qui il s'adresse et
            ce qu'il faut savoir avant de s'en servir. Un modèle se pose sur la page ouverte si
            elle est vide, sinon sur une <b>nouvelle page</b> : il n'écrase jamais un schéma, et{' '}
            <Keys>Ctrl</Keys>+<Keys>Z</Keys> le retire.
          </P>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', ouvrirModeles)}>
              Ouvrir la galerie des modèles
            </Btn>
          </div>
          <Note>
            Les modèles ne citent ni constructeur, ni modèle, ni numéro de série, ni nom de
            port : c'est votre matériel qui les donnera. Les noms, les adresses et les numéros
            de VLAN sont des propositions à remplacer. Aux niveaux 1 et 2 rien n'est doublé :
            l'audit le signale, et c'est voulu.
          </Note>
        </>
      ),
    },
    {
      id: 'nouvelle-interface',
      title: 'Nouvelle interface (aperçu)',
      keywords: 'nouvelle interface refonte apercu accueil tableau de bord fiche equipement dock navigation menu lateral classique essai',
      body: (
        <>
          <P>
            Une seconde interface est proposée à l'essai. Elle ne change ni le document ni les
            modules : elle les range autrement. On y entre par <b>Nouvelle interface · aperçu</b>{' '}
            (en haut de l'écran) et on en sort par <b>← Interface classique</b> (en bas du
            menu). L'interface classique reste celle par défaut.
          </P>
          <List
            items={[
              <>
                <b>Un menu latéral</b> à la place des onglets : voir l'état (Accueil), documenter
                (Schéma, Inventaire, Baies, Flux), alimenter (Découverte), livrer (Dossier).
                Il se replie en pictogrammes.
              </>,
              <>
                <b>Un accueil</b> qui sert à deux choses. Créer : une phrase, une architecture
                type, l'inventaire ou une page vierge. Et voir où en est le document : qualité du
                dossier, robustesse, garanties, points d'attention classés par gravité, les
                équipements dont l'arrêt en isolerait d'autres.
              </>,
              <>
                <b>La fiche d'un équipement</b> : un clic sur son nom dans l'accueil ouvre tout
                ce que le document sait de lui — identité, liaisons vues de son côté, ce que son
                arrêt couperait, ce que la relecture lui reproche. L'inspecteur sert à modifier ;
                la fiche sert à lire.
              </>,
              <>
                <b>Un dock en bas du plan</b> : les outils de dessin près de la main, et un champ
                où taper une demande — « ajoute deux switchs d'accès » — exécutée par le même
                moteur que la commande vocale.
              </>,
              <>
                <b>La recherche à une touche</b> : <Keys>/</Keys> depuis n'importe quel module.
              </>,
              <>À la voix : « ouvre l'accueil », « ouvre la fiche de SW-CORE-01 ».</>,
            ]}
          />
          <Note>
            Les indicateurs de l'accueil décrivent la <b>documentation</b> : ce qui manque, ce
            qui n'a pas de secours, ce dont la garantie tombe. NetSchema ne dialogue pas avec
            les équipements et ne sait pas s'ils répondent — aucun voyant ne le prétend.
          </Note>
        </>
      ),
    },
    {
      id: 'assistant',
      title: 'Assistant de conception',
      keywords:
        'assistant ia intelligence artificielle aide conception decrire description generer construire ameliorer suggestions propositions corrections automatique',
      body: (
        <>
          <P>
            Le bouton <b>✦ Assistant</b> (<Keys>Ctrl</Keys> + <Keys>J</Keys>) ouvre une aide à la
            conception qui fait deux choses : construire un schéma à partir d'une description en
            français, et proposer les corrections qu'elle sait appliquer sur le schéma ouvert.
          </P>
          <Note>
            <b>Rien ne sort du poste.</b> L'assistant n'interroge aucun service distant : il
            raisonne sur le catalogue d'équipements, les règles de liaison et la base des
            mécanismes de haute disponibilité embarqués dans l'application. C'est aussi pourquoi
            il fonctionne sans connexion et reste utilisable sur un réseau fermé.
          </Note>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Onglet « Construire »</p>
          <P>
            Décrivez l'architecture, <b>un groupe d'équipements par ligne</b> (ou séparés par des
            virgules). L'assistant reconnaît la quantité, le type, le constructeur, la zone, le
            site, la grappe et les rôles :
          </P>
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 font-mono text-[12px] leading-relaxed text-slate-100">{`deux liens opérateur
deux routeurs de périmètre en grappe
deux pare-feu Fortinet en grappe actif/passif, zone DMZ
deux switches cœur en grappe, zone Datacenter
quatre switches d'accès
trois hyperviseurs en grappe avec témoin
une baie de stockage
deux onduleurs`}</pre>
          <List
            items={[
              <>
                <b>Il annonce avant d'agir.</b> « Analyser la demande » affiche le plan étape par
                étape — et, en ambre, les fragments qu'il n'a pas compris et qu'il ignorera
                donc. Rien n'est modifié tant que vous n'avez pas cliqué sur « Appliquer ».
              </>,
              <>
                <b>Il câble les couches entre elles</b> : chaque groupe est raccordé au groupe
                amont le plus proche (les accès aux switches cœur, les hyperviseurs au cœur, les
                onduleurs aux équipements critiques), avec le type de liaison qui convient.
              </>,
              <>
                <b>Il monte les grappes</b> : lien de synchronisation, rôles actif/passif ou
                actif/actif, mécanisme de bascule déduit du type et du constructeur (FGCP pour
                du Fortinet, HA active/passive pour du Palo Alto, VRRP pour un routeur…).
              </>,
              <>
                <b>Rangez ensuite</b> avec <b>Placement auto</b> : l'assistant crée la structure,
                la mise en page reste le travail du moteur de placement.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Onglet « Améliorer »</p>
          <P>
            Ici l'assistant lit le schéma ouvert et ne propose que ce qu'il sait corriger tout
            seul, sans arbitrage de votre part : membre de grappe sans lien de synchronisation,
            grappe à deux nœuds sans témoin de quorum, équipement raccordé à un seul amont,
            liens parallèles à déclarer en agrégat, double alimentation non renseignée alors que
            deux chaînes ondulées existent, données représentées sans chaîne de sauvegarde.
          </P>
          <List
            items={[
              <>
                Chaque proposition s'applique <b>séparément</b>, et s'annule d'un
                <Keys>Ctrl</Keys> + <Keys>Z</Keys>.
              </>,
              <>
                La liste se <b>fige</b> dès la première correction, pour que les cartes ne
                sautent pas sous le curseur ; « Réanalyser le schéma » la rafraîchit.
              </>,
              <>
                Ce qui demande une décision (dimensionnement, adressage, choix d'un mécanisme de
                bascule) n'apparaît pas ici : c'est le rôle du panneau <b>Haute dispo</b> et du
                module <b>Dossier</b>.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', () => setAssistantOpen(true))}>
              Ouvrir l'assistant
            </Btn>
            <Btn onClick={() => tryCommand("ouvre l'assistant de conception")}>
              Essayer la commande vocale
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'dupliquer',
      title: 'Dupliquer : un bloc, une page, un site entier',
      keywords:
        'dupliquer duplication copier coller couper presse-papiers clone replique repeter serie agence site batiment salle baie identique modele gabarit alt glisser',
      body: (
        <>
          <P>
            Une infrastructure se répète : douze agences câblées pareil, quatre salles
            jumelles, deux baies identiques. Rien de tout cela ne mérite d'être redessiné —
            et le redessiner, c'est douze occasions de se tromper, puis une modification
            reportée sur onze.
          </P>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Quatre gestes</p>
          <List
            items={[
              <>
                <b>Dupliquer sur place</b> — bouton <b>Dupliquer</b>, ou <Keys>Ctrl</Keys> +{' '}
                <Keys>D</Keys>. La copie se pose à côté de l'original, renommée
                (SW-ACC-01 → SW-ACC-02), avec les liaisons internes à la sélection.
              </>,
              <>
                <b>Alt + glisser</b> — le geste le plus direct : on attrape un équipement ou
                un bloc, on part avec une copie, l'original reste en place. Un Alt+clic qui
                ne bouge pas ne duplique rien.
              </>,
              <>
                <b>Copier / coller</b> — <Keys>Ctrl</Keys> + <Keys>C</Keys> puis{' '}
                <Keys>Ctrl</Keys> + <Keys>V</Keys>. Le bloc passe par le presse-papiers du
                système : on le colle sur une autre page, dans un autre document, dans une
                autre fenêtre du navigateur. Il se pose <b>là où est le pointeur</b>.{' '}
                <Keys>Ctrl</Keys> + <Keys>X</Keys> déplace au lieu de copier.
              </>,
              <>
                <b>Dupliquer une page entière</b> — clic droit sur l'onglet de page, ou
                « duplique la page » à la voix : tout le schéma, liaisons et annotations
                comprises, sur une nouvelle page.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Dupliquer en série : douze agences d'un coup
          </p>
          <P>
            Bouton <b>En série…</b>, <Keys>Ctrl</Keys> + <Keys>Maj</Keys> + <Keys>D</Keys>, ou
            « duplique quatre fois » à la voix. Le dialogue produit N copies et montre le
            résultat <b>avant</b> de l'écrire : les noms que porteront les copies, le nombre
            de liaisons recréées, et les réserves.
          </P>
          <List
            items={[
              <>
                <b>Renommer</b> — remplacer un fragment (« BAT-A » par « BAT-@ »), ou encadrer
                d'un préfixe et d'un suffixe. Dans ces modèles, <code>#</code> vaut le numéro
                de la copie et <code>@</code> sa lettre : un bloc BAT-A devient BAT-B, BAT-C.
                Sans règle, le numéro terminal est simplement incrémenté.
              </>,
              <>
                <b>Site et zone</b> — « Agence # » nomme les copies Agence 2, Agence 3… et le
                placement automatique les range aussitôt en groupes distincts.
              </>,
              <>
                <b>Adressage</b> — un pas de réseau décale le troisième octet des IP et les
                VLAN à chaque copie : 10.10.<b>0</b>.1 devient 10.10.<b>1</b>.1, puis
                10.10.<b>2</b>.1.
              </>,
              <>
                <b>Recâblage</b> — les copies se rebranchent sur les mêmes voisins que
                l'original (le même switch cœur, la même chaîne d'énergie). Décochez la case
                pour obtenir des blocs indépendants, à raccorder ensuite.
              </>,
              <>
                <b>Grappes HA</b> — une grappe suit son bloc : les copies forment leurs
                propres grappes, et non une grappe géante à huit membres qui ferait crier
                l'analyse de haute disponibilité.
              </>,
            ]}
          />
          <Note>
            <b>Ce qui n'est jamais recopié</b> : numéro de série, immobilisation et place en
            baie. Deux équipements ne partagent aucun des trois — les laisser en double
            ferait mentir l'inventaire et le plan des baies. Les adresses IP, elles, sont
            recopiées : décalez-les d'un pas de réseau, ou videz-les. Le module{' '}
            <b>Dossier</b> signale de toute façon les adresses et les noms en double.
          </Note>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', () => setDuplicateOpen(true))}>
              Ouvrir la duplication en série
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'modules',
      title: 'Les six modules',
      keywords: 'onglets vues modules inventaire baies racks flux matrice dossier decouverte navigation',
      body: (
        <>
          <P>
            Les six onglets travaillent sur le <b>même</b> jeu de données : un serveur créé
            dans le schéma apparaît dans l'inventaire, et l'implanter dans une baie ne le
            déplace pas sur le plan.
          </P>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              {
                view: 'diagram' as const,
                title: 'Schéma',
                text: 'Cartographie logique : équipements, liaisons, VLAN, couches OSI, analyse de haute disponibilité.',
              },
              {
                view: 'inventory' as const,
                title: 'Inventaire',
                text: 'Le parc en tableau : modèle, numéro de série, garantie, responsable, statut. Import et export CSV.',
              },
              {
                view: 'racks' as const,
                title: 'Baies',
                text: 'Implantation physique en U, façon GLPI : hauteur, position, puissance, taux de remplissage.',
              },
              {
                view: 'flows' as const,
                title: 'Flux',
                text: 'Matrice de flux contrôlée contre le schéma, et traçage du chemin entre deux équipements.',
              },
              {
                view: 'discovery' as const,
                title: 'Découverte',
                text: 'Relevés réseau (LLDP, CDP, ARP, nmap, CSV) transformés en cartographie, à fusionner avec le schéma.',
              },
              {
                view: 'dossier' as const,
                title: 'Dossier',
                text: 'Complétude du document, dossier technique imprimable, comparaison avec une version précédente.',
              },
            ].map((card) => (
              <button
                key={card.view}
                type="button"
                onClick={() => openIn(card.view)}
                className="rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40"
              >
                <p className="text-[13px] font-semibold text-slate-800">{card.title}</p>
                <p className="pt-0.5 text-[12px] leading-relaxed text-slate-600">{card.text}</p>
              </button>
            ))}
          </div>
        </>
      ),
    },
    {
      id: 'modes',
      title: 'Quatre modes de visualisation',
      keywords:
        'mode vue architecture technique presentation affichage projection lecture densite rendu',
      body: (
        <>
          <P>
            Le même schéma se regarde de quatre façons, sans jamais toucher au modèle. Le
            sélecteur est dans la barre d'outils (et dans <i>Mise en page</i>) ; chaque mode
            règle d'un coup ce qui s'affiche et comment c'est dessiné.
          </P>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              {
                title: 'Architecture',
                text: 'Qui parle à qui. Équipements colorés par type, cadres de sites et de zones bien marqués, liaisons épaisses portant leur débit — ni adressage, ni ports, ni numéros de série.',
              },
              {
                title: 'Technique',
                text: 'La documentation d’exploitation. Boîtes blanches et compactes portant adresse, modèle et numéro de série ; le port à chaque bout de liaison, VLAN et agrégat écrits une fois au milieu quand les deux bouts disent la même chose ; cadres de groupes effacés pour laisser lire les textes.',
              },
              {
                title: 'Logique',
                text: 'La vue du routage : seuls les équipements et liens de niveau 3, avec sous-réseaux, VRF et adresses aux deux bouts. Câblage, baies, alimentation et administration hors bande disparaissent du schéma.',
              },
              {
                title: 'Présentation',
                text: 'Pour projeter ou coller dans un document. Noms seuls en très gros, traits épais, boîtes ombrées, aucune étiquette technique — pas même l’adresse virtuelle des grappes.',
              },
            ].map((card) => (
              <div key={card.title} className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="text-[13px] font-semibold text-slate-800">{card.title}</p>
                <p className="pt-0.5 text-[12px] leading-relaxed text-slate-600">{card.text}</p>
              </div>
            ))}
          </div>
          <P>
            Les cases d'affichage restent modifiables après coup : le mode donne le point de
            départ, pas une prison. À la voix : « mode présentation », « vue technique »,
            « mode architecture ».
          </P>
          <Note>
            L'export <b>HTML</b> embarque les vues de votre choix dans un seul fichier : on
            passe de l'une à l'autre sans NetSchema, chez le destinataire.
          </Note>
        </>
      ),
    },
    {
      id: 'apparence',
      title: 'Symboles, cartes et vos propres images',
      keywords:
        'apparence symbole symboles silhouette carte cartes rectangle icone icones image images photo pictogramme gabarit visio stencil personnaliser personnalisee type png svg jpeg lot dossier installation',
      body: (
        <>
          <P>
            Les équipements se dessinent en <b>symboles</b> — une silhouette par type, le nom
            dessous — ou en <b>cartes</b>, le rectangle qui porte pictogramme, nom et adresse
            dans son cadre. Le plan s'ouvre en symboles ; le choix se fait dans la barre
            d'outils et se retient sur le poste. Rien ne bouge en passant de l'un à l'autre.
          </P>
          <P>
            En symboles, chaque <b>type</b> d'équipement peut porter <b>votre image</b> à la
            place de la silhouette : l'export d'un gabarit de votre outil de dessin, un
            pictogramme maison, une photo du matériel. Elle vaut pour tous les équipements de
            ce type, sur tous vos schémas.
          </P>
          <List
            items={[
              <>
                <b>Depuis la fiche d'un équipement</b> : sous <i>Type d'équipement</i>,
                « Choisir une image… ».
              </>,
              <>
                <b>Depuis le catalogue</b>, section <i>Images des types</i> : un type choisi
                dans la liste, ou plusieurs fichiers d'un coup — chacun va au type dont il porte
                le nom (<code>pare-feu.png</code>, <code>routeur.svg</code>).
              </>,
              <>
                <b>Pour tous les postes</b> : « Exporter mes images (.json) », puis déposer ce
                fichier dans le dossier <code>symboles/</code> de l'installation, sous le nom{' '}
                <code>index.json</code>.
              </>,
            ]}
          />
          <Note>
            PNG, JPEG, WebP, GIF, BMP ou SVG, 8 Mo au plus. L'image est rognée et réduite à
            l'arrivée ; un fond transparent donne le meilleur rendu. Vos images restent sur ce
            poste — elles ne voyagent pas dans le fichier du schéma — mais elles sont intégrées
            aux exports SVG, PNG et page HTML. L'application ne fournit aucune image : n'utilisez
            que celles auxquelles vous avez droit.
          </Note>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('diagram', () => setPanel('catalog'))}>
              Ouvrir les images des types
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'couches',
      title: 'Cadres de couche et marques constructeurs',
      keywords: 'couche cadre bande placement automatique agrandir reduire deplacer etaler resserrer marge poignee constructeur logo marque monogramme vendor cisco fortinet',
      body: (
        <>
          <P>
            Le placement automatique range les équipements par couches — Internet/WAN,
            périmètre, sécurité, cœur, distribution, accès… Chaque couche a désormais un{' '}
            <b>cadre en pointillés</b> que l'on peut reprendre à la main.
          </P>
          <P>
            Dans une couche, chaque équipement se range en face de ceux auxquels il est relié :
            un switch au-dessus de ses serveurs, une borne à côté de son switch. Dès qu'un
            schéma compte <b>deux sites</b>, chacun reçoit sa colonne — ses couches s'empilent
            à la verticale, et Internet ou les opérateurs coiffent l'ensemble.
          </P>
          <List
            items={[
              <>
                <b>Déplacer</b> : la poignée à gauche du cadre (les six points). Toute la couche
                suit, et ses équipements sont épinglés — le prochain placement automatique ne
                les reprendra plus.
              </>,
              <>
                <b>Étaler ou resserrer</b> : les bords dans le sens de la couche. Les équipements
                s'écartent ou se rapprochent autour du centre du cadre.
              </>,
              <>
                <b>Agrandir ou réduire le cadre</b> : les bords en travers. Là, seule la marge du
                cadre change ; les équipements ne bougent pas.
              </>,
              <>
                <b>Renommer</b> : double-clic sur le nom de la couche, en marge du schéma.
              </>,
            ]}
          />
          <Note>
            Les cadres n'apparaissent que si <i>Afficher les noms de couches</i> est coché dans
            l'inspecteur, et ne figurent pas dans les exports.
          </Note>
          <P>
            Chaque boîte porte par ailleurs le <b>monogramme de son constructeur</b>, reconnu
            par le champ <i>Constructeur</i> ou, à défaut, par le modèle. Pour afficher vos
            <b> logos officiels</b> à la place, déposez les fichiers dans{' '}
            <code className="rounded bg-slate-100 px-1">public/logos/</code> et déclarez-les dans{' '}
            <code className="rounded bg-slate-100 px-1">index.json</code> : ils sont alors
            intégrés au schéma et à ses exports. L'application ne les fournit pas — ce sont des
            marques déposées, et le droit de les utiliser est le vôtre, pas le sien.
          </P>
        </>
      ),
    },
    {
      id: 'impact',
      title: 'Analyse d’impact : « que se passe-t-il si… »',
      keywords: 'impact panne simulation coupure arret switch cable debranche isole fragile redondance continuite pra pca criticite risque que se passe t il',
      body: (
        <>
          <P>
            Onglet <b>Impact</b> de l'inspecteur. On y désigne ce qui tombe — un switch, un
            câble, plusieurs à la fois — et le schéma répond aussitôt. Rien n'est modifié : la
            simulation vit à côté du document et s'efface d'un clic sur <i>Rétablir</i>.
          </P>
          <List
            items={[
              <>
                <b>Rouge</b> : déclaré en panne. <b>Orange</b> : isolé — plus aucun chemin vers
                le réseau. <b>Ambre</b> : ne tient plus qu'à un fil — encore joignable, mais la
                prochaine panne l'emporte.
              </>,
              <>
                Le panneau donne le compte, la part d'équipements encore joignables, la liste
                des isolés et, pour chaque équipement fragile, <b>le point de passage dont il
                dépend désormais</b>.
              </>,
              <>
                <b>Par quoi commencer</b> : le classement des équipements par l'effet de leur
                arrêt, pris un par un. Le haut de la liste est ce qu'il faut doubler en premier.
                Un clic sur un nom simule directement sa panne.
              </>,
            ]}
          />
          <P>
            L'analyse descend au niveau 2. Un VLAN n'est transporté que s'il est autorisé{' '}
            <b>aux deux extrémités</b> du trunk : le rapport nomme les VLAN interrompus, les
            équipements qu'ils desservaient, et distingue le cas où <i>un chemin physique
            subsiste mais n'autorise pas le VLAN</i> — la liste d'autorisation incomplète du
            lien de secours, erreur classique et pénible à trouver le jour de la panne. Les
            ports concernés sont listés avec leur mode (accès ou trunk), prêts à recopier dans
            un ticket.
          </P>
          <P>
            Les liens en état <b>alternatif ou bloqué</b> (spanning-tree) ne transportent rien
            en temps normal mais reprennent après convergence : le rapport signale lequel prend
            le relais et rappelle le délai — 1 à 3 s en RSTP/MSTP, jusqu'à 50 s en STP
            historique.
          </P>
          <Note>
            Chaque constat est rédigé en trois temps — ce que l'on voit, ce que cela implique,
            ce qu'il faut faire — et le bouton <i>Copier l'analyse</i> met le tout dans le
            presse-papiers, à coller dans un ticket ou un compte rendu d'incident.
          </Note>
          <Note>
            Les liaisons de service — battement de cœur, réplication, administration hors bande,
            alimentation — ne comptent pas comme chemin de données : un onduleur relié par son
            seul câble d'alimentation n'est pas « isolé du réseau ». Les points de référence
            sont les accès opérateur et le périmètre.
          </Note>
          <P>
            À la voix : « simule la panne de SW-CORE-01 », « débranche la liaison entre
            SW-CORE-01 et FW-01 », « quel est l'impact », « rétablis ».
          </P>
        </>
      ),
    },
    {
      id: 'zones',
      title: 'Info-bulles, bandeaux, zones et couches',
      keywords: 'info bulle infobulle survol fiche equipement bandeau palette inspecteur masquer cacher plein ecran zone site grappe couche renommer libelle bande perimetre distribution coeur de reseau famille familles type couleur cadre serveurs switchs teinte grappe ha couleur grappe',
      body: (
        <>
          <P>
            Trois façons de gagner en confort sur un grand schéma.
          </P>
          <List
            items={[
              <>
                <b>Survoler un équipement</b> affiche sa fiche : type, adresse, VLAN, matériel
                et numéro de série, site, zone, grappe, baie, responsable, état, puissance, fin
                de support (en rouge si elle est passée), note, et <b>la liste de ses
                liaisons</b> avec le débit et le port de chaque côté. Rien à ouvrir, rien à
                déplacer. Survoler une liaison donne de la même façon son détail.
              </>,
              <>
                <b>Masquer les bandeaux</b> : les deux boutons <i>Palette</i> et{' '}
                <i>Inspecteur</i> de la barre d'outils replient le bandeau de gauche et celui de
                droite — sur un portable, le plan de travail y gagne la moitié de sa largeur.
                Une languette sur le bord les ramène, et le réglage est retenu d'une séance à
                l'autre (il appartient au poste, pas au document).
              </>,
              <>
                <b>Cadres par famille d'équipements</b> (inspecteur → <i>Afficher les familles
                d'équipements</i>) : une lecture par métier plutôt que par lieu. Tous les
                commutateurs dans un cadre, les serveurs dans un autre, l'énergie à part, chacun
                à sa couleur. C'est là où les couches ne disent rien que cette lecture sert : les
                switches de cœur et de distribution se retrouvent ensemble alors qu'ils vivent
                sur deux rangs, et la couche des serveurs se sépare en calcul, stockage et
                supervision. Cocher cette case éteint les cadres de site et de zone : trois
                niveaux de cadres sur les mêmes boîtes ne se lisent plus.
              </>,
              <>
                <b>Couleur d'une grappe HA</b> : sélectionnez un de ses membres, puis choisissez
                la teinte dans le bloc <i>Haute disponibilité</i> de l'inspecteur. Toutes les
                grappes sont roses par défaut, ce qui va très bien tant qu'il y en a une ou
                deux ; passé quatre ou cinq, on ne distingue plus laquelle encadre quoi. Le
                choix appartient au document : il part avec le fichier et se retrouve à
                l'export. Reprendre le rose efface le choix plutôt que de l'inscrire.
              </>,
              <>
                <b>Renommer une zone, un site, une grappe ou une couche</b> : double-clic sur
                son libellé, directement sur le schéma. <Keys>Entrée</Keys> valide,{' '}
                <Keys>Échap</Keys> annule. Renommer une zone met à jour tous les équipements qui
                en font partie ; renommer une couche (« Cœur de réseau », « Distribution »…) ne
                touche qu'à son nom d'affichage, propre à ce schéma.
              </>,
            ]}
          />
          <Note>
            À la voix : « renomme la zone DMZ en Périmètre public », « renomme la couche Accès
            en Étage 2 », « renomme le site Siège en Paris », « renomme la grappe FW-HA en
            Pare-feu Paris ».
          </Note>
        </>
      ),
    },
    {
      id: 'pages',
      title: 'Plusieurs pages dans un même document',
      keywords: 'page onglet classeur document plusieurs schemas siege agence vue logique physique migration renommer verrouiller dupliquer supprimer bas',
      body: (
        <>
          <P>
            Un dossier réseau tient rarement sur un seul schéma : le siège et l'agence, la vue
            logique et la vue physique, l'avant et l'après d'une migration. La barre d'onglets,
            en bas de la fenêtre, permet de les garder dans <b>un même document</b> — un seul
            fichier, un seul enregistrement sur le serveur.
          </P>
          <List
            items={[
              <>
                <b>Ajouter</b> : le bouton <b>+</b> à droite des onglets, ou « ajoute une page
                Agence Lyon » à la voix.
              </>,
              <>
                <b>Renommer</b> : double-clic sur l'onglet, ou « renomme la page en Vue
                physique ». <Keys>Entrée</Keys> valide, <Keys>Échap</Keys> annule.
              </>,
              <>
                <b>Verrouiller</b> : clic droit sur l'onglet → <i>Verrouiller la page</i>. Un
                cadenas apparaît ; la page passe en lecture seule, les autres restent
                modifiables. Le verrou est enregistré avec le document.
              </>,
              <>
                <b>Dupliquer, déplacer, supprimer</b> : le même menu au clic droit. Une page
                verrouillée ne peut être ni renommée ni supprimée, et un document garde
                toujours au moins une page.
              </>,
              <>
                <b>Naviguer</b> : clic sur un onglet, ou « page suivante », « va à la page 2 »,
                « ouvre la page Agence Lyon ».
              </>,
            ]}
          />
          <Note>
            Chaque page est un schéma complet et indépendant : ses équipements, ses liaisons,
            son plan d'adressage, ses baies. L'inventaire et les baies affichent la page
            ouverte. L'export <b>HTML</b>, lui, peut embarquer <b>plusieurs pages</b> : vous
            cochez celles que vous voulez, et les vues de chacune.
          </Note>
          <Note>
            L'annulation (<Keys>Ctrl</Keys> <Keys>Z</Keys>) ne traverse pas les pages : changer
            d'onglet repart d'un historique vierge, pour qu'un « annuler » ne modifie jamais une
            page que vous ne voyez pas.
          </Note>
        </>
      ),
    },
    {
      id: 'annoter',
      title: 'Annoter, cartouche et légende',
      keywords: 'note annotation cadre fleche commentaire reserve cartouche legende indice revision diffusion document',
      body: (
        <>
          <P>
            Un schéma porte aussi ce qu'il ne montre pas : une réserve, un périmètre de
            travaux, un renvoi. Trois outils dans la barre d'outils du module Schéma.
          </P>
          <List
            items={[
              <>
                <b>Note</b> — un texte sur fond teinté. Double-clic sur le plan pour l'écrire
                (<Keys>Maj</Keys> + <Keys>Entrée</Keys> pour une nouvelle ligne), poignée du
                coin pour la redimensionner, six couleurs dans l'inspecteur.
              </>,
              <>
                <b>Cadre</b> — un rectangle en pointillés avec un libellé, pour délimiter un
                périmètre qui n'est pas une zone du schéma (un lot, une phase de migration).
              </>,
              <>
                <b>Flèche</b> — un renvoi, avec un libellé facultatif.
              </>,
              <>
                <b>Cartouche</b> (inspecteur → <i>Document</i>) — organisation, référence,
                indice de révision, date, auteur, état et mention de diffusion, dessinés sous
                le schéma. Un plan qui circule sans indice ni mention de diffusion ne peut être
                ni daté, ni comparé, ni transmis en confiance.
              </>,
              <>
                <b>Légende</b> — construite d'après le contenu réel de la page : les types de
                liaison présents et les familles d'équipements, avec leur nombre.
              </>,
            ]}
          />
          <P>
            Annotations, cartouche et légende appartiennent au document : ils suivent les
            pages, l'enregistrement et partent dans tous les exports.
          </P>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => tryCommand('Ajoute une note Migration prévue au troisième trimestre')}>
              Essayer : « ajoute une note… »
            </Btn>
            <Btn onClick={() => tryCommand('Affiche la légende')}>Essayer : « affiche la légende »</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'flux',
      title: 'Matrice de flux et traçage de chemin',
      keywords: 'flux matrice pare-feu filtrage ports protocole justification chemin trajet redondance securite',
      body: (
        <>
          <P>
            Module <b>Flux</b>. La matrice dit qui a le droit de parler à qui, avec quel
            service et pourquoi — la pièce que réclame toute revue de sécurité.
          </P>
          <P>
            Chaque ligne est <b>contrôlée contre le schéma</b> : extrémité qui n'existe pas,
            chemin ne traversant aucun équipement de filtrage, traversée d'un lien opérateur
            sans protection déclarée, VLAN absent d'un trunk, justification manquante,
            ouverture en « any ».
          </P>
          <List
            items={[
              <>
                <b>Proposer d'après le schéma</b> — une ligne « à étudier » par couple de zones
                réellement reliées, à qualifier ensuite.
              </>,
              <>
                <b>Import / export CSV</b> — pour reprendre une matrice de tableur et la rendre
                à qui la demande.
              </>,
              <>
                <b>Tracer un chemin</b> — le chemin le plus court puis les secours
                <i> réellement indépendants</i> : filtrage traversé, maillon le plus lent, MTU
                hétérogène, liaison bloquée par spanning-tree, lien de service emprunté.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('flows')}>Ouvrir la matrice de flux</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'dossier',
      title: 'Dossier : complétude, PDF, comparaison',
      keywords: 'dossier technique pdf impression completude qualite controle comparaison version diff drawio csv',
      body: (
        <>
          <P>
            Module <b>Dossier</b> : ce qui transforme un schéma en pièce livrable.
          </P>
          <List
            items={[
              <>
                <b>Complétude</b> — cartouche, zones, équipements isolés, homonymes, adresses IP
                en double, recouvrement de sous-réseaux, VLAN orphelins, numéros de série,
                responsables, garanties, implantation en baie, sauvegarde, administration hors
                bande. Chaque constat dit quoi faire et mène aux équipements concernés.
              </>,
              <>
                <b>Dossier technique imprimable</b> — page de garde, sommaire, schémas,
                inventaire, liaisons, plan d'adressage, baies et puissance installée, matrice de
                flux, réserves. Ouvrez le fichier et imprimez-le en PDF.
              </>,
              <>
                <b>Comparer avec une version</b> — sur les données, pas sur le dessin : un
                équipement déplacé n'est pas une modification, un port renommé en est une.
              </>,
              <>
                <b>Autres exports</b> — draw.io (une page par onglet), inventaire et matrice en
                CSV.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('dossier')}>Ouvrir le dossier</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'export',
      title: 'Exporter : SVG, PNG, page interactive',
      keywords: 'export svg png html page interactive partager transmettre document imprimer navigation autonome hors ligne choisir onglets pages vues tableaux selection',
      body: (
        <>
          <P>
            Trois formats, trois usages. Les boutons sont à droite de la barre d'outils.
          </P>
          <List
            items={[
              <>
                <b>SVG</b> — une image vectorielle de la vue courante, à reprendre dans Visio,
                Illustrator, Word ou un wiki. Elle ne contient qu'une vue et ne se manipule
                pas : c'est une image.
              </>,
              <>
                <b>PNG</b> — la même chose en points, ×2, sur fond blanc. Pour un courriel ou
                une diapositive.
              </>,
              <>
                <b>HTML</b> — une <b>page autonome</b> qui contient les pages et les vues que
                vous choisissez, les informations saisies et de quoi s'y déplacer. Un seul
                fichier, qui s'ouvre d'un double-clic sur n'importe quel poste : ni serveur, ni
                Internet, ni NetSchema.
              </>,
            ]}
          />
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">
              Choisir ce que contient la page HTML
            </p>
            <P>
              <b>Exporter ▸ Page HTML…</b> ouvre un choix en trois parties ; le bas de la fenêtre
              annonce ce que contiendra le fichier (« 2 pages × 3 vues = 6 schémas, 2 tableaux »)
              avant de le produire.
            </P>
            <List
              items={[
                <>
                  <b>Les onglets</b> : les pages du document. Toutes, la page ouverte seule, ou
                  celles que vous cochez — le destinataire d'un site n'a pas à recevoir les
                  cinq autres.
                </>,
                <>
                  <b>Les vues</b> de chaque page : architecture, technique, présentation, et les
                  trois lectures logiques une à une — routage, plan VLAN, domaines de diffusion.
                  Jusqu'ici une seule des trois partait, celle qui se trouvait affichée.
                </>,
                <>
                  <b>Les tableaux</b> joints : équipements, liaisons, flux. Sans eux la page
                  reste complète — la fiche d'un équipement et le détail d'une liaison au survol
                  gardent toutes leurs informations.
                </>,
                <>
                  Vos vues et vos tableaux sont <b>retenus</b> pour l'export suivant. L'affichage
                  de l'application — mode, cases cochées, zoom — est remis tel qu'il était.
                </>,
                <>À la voix : « exporte en page HTML ».</>,
              ]}
            />
          </div>
          <P>Dans la page exportée, le destinataire retrouve :</P>
          <List
            items={[
              <>les <b>pages</b> et les <b>vues</b> choisies, en onglets ;</>,
              <>
                des <b>cases à cocher</b> pour montrer ou masquer séparément les adresses IP,
                les VLAN et les débits, ainsi que les cadres de groupes et les noms de
                couches ;
              </>,
              <>le <b>zoom</b> à la molette, le déplacement en glissant, un bouton <i>Ajuster</i> ;</>,
              <>la <b>fiche</b> d'un équipement d'un clic, le <b>détail d'une liaison</b> au survol ;</>,
              <>une <b>recherche</b> qui estompe tout ce qui ne correspond pas ;</>,
              <>
                les <b>tableaux</b> retenus — équipements, liaisons, flux — avec l'intégralité
                des informations, y compris ce que le schéma ne montre pas.
              </>,
            ]}
          />
          <Note>
            Pourquoi pas un SVG interactif ? Parce que la plupart des visionneuses de SVG en
            ignorent le script : le fichier s'ouvrirait, mais rien ne répondrait. Une page HTML
            se comporte partout de la même façon — et s'imprime correctement, la vue affichée
            tenant sur la feuille.
          </Note>
        </>
      ),
    },
    {
      id: 'verrous',
      title: 'Verrouiller un schéma',
      keywords: 'verrou verrouiller cadenas lecture seule fige protection etiquettes valider publier',
      body: (
        <>
          <P>
            Un schéma validé n'a plus à bouger — surtout s'il est ouvert par d'autres personnes.
            Deux verrous, indépendants, enregistrés <b>avec le schéma</b> : ils suivent le
            document, y compris après un export et un import sur un autre poste.
          </P>
          <List
            items={[
              <>
                <b>Verrouiller le schéma</b> (barre d'outils, ou « verrouille le schéma » à la
                voix) : lecture seule complète. On peut toujours naviguer, zoomer, replier,
                changer de vue OSI ou de mode, consulter les fiches, interroger et exporter ;
                rien ne peut plus être déplacé, ajouté, relié ni supprimé — ni à la souris, ni
                au clavier, ni à la voix, ni par un import.
              </>,
              <>
                <b>Verrouiller les étiquettes</b> : leur position calculée est inscrite dans le
                schéma et n'est plus recalculée. Utile quand on a soigné une mise en page et
                qu'on ne veut plus qu'elle bouge quand le schéma évolue. Déverrouiller les rend
                de nouveau déplaçables ; <i>Tracé auto</i> les remet au placement automatique.
              </>,
            ]}
          />
        </>
      ),
    },
    {
      id: 'serveur',
      title: 'Travailler à plusieurs (mode serveur)',
      keywords: 'serveur client compte connexion identifiant mot de passe session role lecteur editeur admin partage enregistrement automatique conflit deconnexion windows',
      body: (
        <>
          <P>
            L'application fonctionne de deux façons et choisit toute seule au démarrage. Posée
            comme fichiers statiques, elle travaille <b>en local</b> : les schémas restent dans
            le navigateur du poste. Servie par le serveur NetSchema, elle demande d'abord une
            <b> connexion</b> et range les schémas sur le serveur, où l'équipe les partage.
          </P>
          <P>
            En mode serveur, un bandeau apparaît en haut de la fenêtre :
          </P>
          <List
            items={[
              <>
                <b>Schémas</b> : la liste de ceux du serveur — ouvrir, créer, supprimer (la
                suppression est réservée aux administrateurs).
              </>,
              <>
                <b>État de l'enregistrement</b> : tout est enregistré automatiquement quelques
                secondes après la dernière modification. <Keys>Ctrl</Keys> <Keys>S</Keys> force
                l'enregistrement sans attendre.
              </>,
              <>
                <b>Compte et rôle</b>, puis <b>Quitter</b> pour fermer la session.
              </>,
            ]}
          />
          <P>
            Trois rôles : <i>lecteur</i> consulte, <i>éditeur</i> modifie, <i>admin</i> gère les
            comptes et les suppressions. Un lecteur retrouve le schéma dans l'état verrouillé
            décrit plus haut : navigation, recherche et exports restent ouverts, l'édition non.
          </P>
          <Note>
            Si deux personnes modifient le même schéma en même temps, la seconde à enregistrer
            est prévenue d'un conflit plutôt que d'écraser le travail de l'autre : rouvrez le
            schéma pour repartir de la version du serveur.
          </Note>
        </>
      ),
    },
    {
      id: 'schema',
      title: 'Construire le schéma',
      keywords: 'palette equipement materiel deplacer selection groupes zones sites grappes disposition automatique epingler motifs premier plan arriere plan empilement chevauchement ordre',
      body: (
        <>
          <List
            items={[
              <>
                <b>Ajouter</b> : glisser-déposer depuis la palette, double-clic sur une entrée de
                la palette, ou <Keys>Ctrl</Keys> <Keys>K</Keys> pour la recherche universelle.
              </>,
              <>
                <b>Sélectionner</b> : un clic ; <Keys>Maj</Keys> + clic pour ajouter ; un
                rectangle tracé dans le vide pour une sélection multiple.
              </>,
              <>
                <b>Déplacer</b> : glisser un équipement. Un équipement déplacé à la main est
                <i> épinglé</i> : la disposition automatique ne le reprend plus.
              </>,
              <>
                <b>Regrouper</b> : les champs <i>Site</i>, <i>Zone</i> et <i>Grappe</i> de
                l'inspecteur dessinent les cadres et guident le rangement automatique.
              </>,
              <>
                <b>Premier plan / arrière-plan</b> : quand deux boîtes se chevauchent, c'est
                l'ordre d'empilement qui tranche. Les quatre boutons <i>Plan d'affichage</i> de
                l'inspecteur — ou <Keys>Ctrl</Keys> <Keys>Maj</Keys> <Keys>F</Keys> et
                <Keys>Ctrl</Keys> <Keys>Maj</Keys> <Keys>B</Keys>, <Keys>]</Keys> et
                <Keys>[</Keys> pour un cran — le règlent pour la sélection.
              </>,
              <>
                <b>Motifs</b> : le panneau Haute dispo propose des ensembles prêts à poser (paire
                de pare-feu, cœur redondant, cluster hyperviseur…).
              </>,
            ]}
          />
          <Note>
            La disposition automatique est rejouable à tout moment : elle ne détruit rien, elle
            range. Épinglez ce que vous voulez figer, elle s'arrangera autour.
          </Note>
        </>
      ),
    },
    {
      id: 'styles',
      title: 'Styles de liaisons',
      keywords:
        'style styles liaisons liens traits trace couloirs courbes metro peigne rameaux classique defaut superposition superposees confondues chevauchement lisibilite brouillon angles droits tronc faisceau double trait piste rangee manuel main',
      body: (
        <>
          <P>
            Sur un schéma redondé, ce sont les liaisons qui décident si le plan se lit. Six
            styles les dessinent de six façons ; le plan s'ouvre en <b>Couloirs</b>. Changer de
            style ne déplace aucun équipement : seuls les traits sont redessinés.
          </P>
          <List
            items={STYLES_AU_MENU.map((recette) => (
              <>
                <b>{recette.label}</b>
                {recette.id === RENDU_PAR_DEFAUT ? <i> (par défaut)</i> : null} — {recette.resume}{' '}
                {recette.usage}
              </>
            ))}
          />
          <P>
            Le choix se fait dans la barre d'outils (« Liaisons : … »), dans{' '}
            <i>Mise en page → Style des liaisons</i>, ou à la voix : « style peigne », « passe au
            style métro », « liaisons en rameaux », « style classique ». Il est retenu sur ce
            poste et ne voyage pas dans le fichier du schéma : un poste qui avait déjà choisi un
            style garde le sien.
          </P>
          <P>Tous les styles sauf Classique lisent le plan entier avant de tracer :</P>
          <List
            items={[
              <>
                <b>Aucune liaison n'en recouvre une autre</b>, et aucune ne passe sur un
                équipement — sur un schéma rangé par le placement automatique comme sur un
                schéma <b>posé à la main</b>. Le compteur en bas du plan l'écrit : « aucune
                liaison superposée ».
              </>,
              <>
                <b>Un commutateur et sa colonne de serveurs</b> : sur un plan posé à la main, les
                liaisons d'un équipement très relié vers des voisins de même type se réunissent
                en un tronc qui longe la colonne et se branche sur chacun, au lieu de faire une
                boucle par liaison.
              </>,
              <>
                <b>Retracer</b> (barre du bas) remet d'un geste toutes les liaisons au tracé
                automatique : points de passage, accroches et étiquettes déplacées sont effacés.
                Ctrl+Z défait le tout.
              </>,
              <>
                <b>Le plan suit la main</b> : pendant qu'on déplace un équipement, seules ses
                liaisons sont retracées ; au lâcher, le plan entier est repris. Un groupe
                déplacé d'un bloc emporte ses liaisons et garde ses écarts : l'équipement saisi
                s'aimante à la grille, les autres le suivent du même pas.
              </>,
              <>
                <b>Le plan ne fait pas attendre</b> : renommer, saisir une adresse ou annuler
                reprend le tracé déjà calculé. Sur un grand plan, une liaison ajoutée est tracée
                tout de suite ; le plan entier est repris aussitôt après, sans figer l'écran.
              </>,
              <>
                <b>Ce que vous avez tracé est respecté</b> : point de passage, accroche posée,
                côté choisi — la liaison passe par où vous l'avez dit, et les autres s'écartent
                autour d'elle.
              </>,
              <>
                <b>Une liaison mise en « Droite »</b> reste une ligne droite, du centre d'un
                symbole au centre de l'autre ; elle peut donc couper d'autres traits. Le bouton{' '}
                <i>Tracé auto</i> la rend au style.
              </>,
              <>
                <b>Câbles parallèles réunis</b> : deux câbles entre les deux mêmes équipements
                se dessinent d'un seul trait double. Débits et ovales d'agrégat sont masqués au
                choix du style ; les cases <i>Afficher les débits</i> et{' '}
                <i>Encercler les agrégats</i> les remettent.
              </>,
              <>
                <b>Quand la place manque</b>, le compteur le dit : « couloir(s) trop étroit(s) »
                — deux rangées sont trop proches pour les liaisons qui passent entre elles,{' '}
                <i>Ranger</i> les écarte ; « liaison(s) sur un équipement » — des équipements se
                chevauchent, écartez-les.
              </>,
            ]}
          />
          <Note>
            Le style <b>Classique</b> garde ses trois réglages de <i>Mise en page</i> —{' '}
            <i>Tracé des liaisons</i>, <i>Écarter les liaisons superposées</i>,{' '}
            <i>Enjamber les croisements</i>. Ils n'apparaissent pas dans les autres styles, où
            ils n'auraient rien à régler.
          </Note>
        </>
      ),
    },
    {
      id: 'liaisons',
      title: 'Liaisons, tracés et couches OSI',
      keywords: 'liaisons liens cable fibre trunk vlan lacp agregat osi couche niveau 2 3 routage trace point de passage ancrage accroche brancher rebrancher extremite courbe orthogonal croisement pont saut port stp spanning tree superposition chevauchement confondues couloir ecarter lisibilite etiquette libelle deplacer debit texte',
      body: (
        <>
          <P>
            Une liaison porte un type physique (cuivre, fibre, agrégat, sans-fil, WAN, virtuel) et
            ses attributs de niveau 2 et 3 : débit, VLAN transportés, mode accès ou trunk,
            agrégation, sous-réseau.
          </P>
          <List
            items={[
              <>
                <b>Tracer à la main</b> : tirez le trait d'une liaison, un point de passage
                apparaît là où vous l'avez saisi. Glissez-le pour le déplacer, double-cliquez
                dessus pour le retirer.
              </>,
              <>
                <b>Choisir où la liaison se branche</b> : sélectionnez-la, puis glissez l'un des
                deux carrés verts — ses extrémités — sur la boîte d'un équipement.{' '}
                <b>Seize repères apparaissent tout autour</b> : les quatre coins, le milieu et
                les quarts de chaque côté. Le plus proche s'allume, et c'est là que la liaison
                se branche. Elle en sort perpendiculairement avant de repartir, et le point suit
                l'équipement quand on le déplace.
              </>,
              <>
                <b>Se poser entre deux repères</b> : gardez <Keys>Alt</Keys> enfoncé pendant la
                glisse — l'aimant se désactive et l'accroche se pose exactement sous le pointeur.
                Sans lui, deux liaisons voisines arriveraient à trois pixels l'une de l'autre.
                <b> Double-clic</b> sur une poignée : retour à l'accroche calculée.
              </>,
              <>
                <b>Rebrancher ailleurs</b> : lâchez cette même extrémité sur un <i>autre</i>
                équipement et la liaison change de destination, sans avoir à la supprimer.
              </>,
              <>
                <b>À la création</b> : en mode <Keys>L</Keys>, les repères s'affichent au survol
                de la boîte visée — cliquer dessus fixe l'accroche, cliquer au centre laisse
                l'application choisir.
              </>,
              <>
                <b>Forme</b> : automatique, orthogonale, droite ou courbe, au choix dans
                l'inspecteur — avec les angles arrondis pour les tracés orthogonaux.
              </>,
              <>
                <b>Ancrage</b> : forcez le côté de départ ou d'arrivée (haut, bas, gauche, droite)
                quand la liaison doit contourner un bloc.
              </>,
              <>
                <b>Jamais deux liaisons confondues</b> : c'est le travail du style des
                liaisons — voir la rubrique <i>Styles de liaisons</i>. En style{' '}
                <i>Classique</i>, les liaisons qui quittent un équipement par le même côté sont
                réparties le long de l'arête, dans l'ordre de leurs destinations, et celles qui
                emprunteraient le même couloir sont rangées dans des couloirs voisins — comme
                des câbles dans un chemin de câbles : sur le schéma d'exemple, on passe de 79
                couples de liaisons superposées à 6, et à aucun dans les autres styles. Un tracé
                que vous avez dessiné (point de passage, accroche libre) n'est jamais déplacé :
                superposer deux liaisons reste possible, mais c'est alors votre décision.
              </>,
              <>
                <b>Tout le détail au survol</b> : passez la souris sur une liaison, une
                info-bulle donne ce que le schéma ne montre pas — type, débit, sous-réseau,
                VRF, routage, MTU — et la configuration de chaque extrémité côte à côte (port,
                mode, VLAN, agrégat, rôle spanning-tree, adresse).
              </>,
              <>
                <b>Étiquettes lisibles et déplaçables</b> : débits, VLAN, ports et adresses se
                posent à côté du trait, à un endroit libre — jamais sur une boîte, sur une
                pastille d'agrégat ni sur une autre étiquette. Une qui ne vous convient pas se{' '}
                <b>glisse</b> où vous voulez ; un trait de rappel la relie alors à sa liaison,
                elle suit l'équipement quand il se déplace, et les autres s'arrangent autour
                d'elle. Double-clic dessus pour revenir au placement automatique.
              </>,
              <>
                <b>Une étiquette ne dépasse jamais deux boîtes de large</b> : au-delà, elle
                revient à la ligne — sur le point médian qui sépare les informations, puis sur
                la virgule des listes, jamais au milieu d'un numéro de VLAN. Et les{' '}
                <b>listes de VLAN sont résumées</b> : les suites deviennent des intervalles
                (<code>5,6,7,9</code> → <code>5-7,9</code>) et, au-delà de six groupes, le reste
                se compte — <code>T 5,8,11,14,17,20 +64</code>. Un trunk de cœur porte
                couramment soixante-dix VLAN : recopiés tels quels, ils donnaient une étiquette
                qui traversait le plan sans rien apprendre. La liste entière reste dans
                l'info-bulle de la liaison et dans le dossier technique.
              </>,
              <>
                <b>Trois cases indépendantes</b> — adresses IP, VLAN, débits — décident de ce
                qui s'écrit, sur les boîtes comme sur les liaisons. Elles n'encombrent pas un
                plan pour les mêmes raisons : on veut couramment le plan d'adressage sans les
                listes de VLAN, ou les débits seuls pour parler dimensionnement. Ce qui n'entre
                dans aucune des trois — ports, libellé, MTU, rôle spanning-tree, nom d'agrégat —
                suit le mode de visualisation.
              </>,
              <>
                <b>Croisements visibles</b> : en style <i>Classique</i>, quand deux liaisons
                se coupent sans se raccorder, celle du dessus enjambe l'autre par un petit pont
                — comme sur un schéma électrique. Le compteur en bas à droite du plan indique
                combien il y en a : c'est un bon indicateur de lisibilité. Se coupe dans{' '}
                <i>Mise en page</i> ou à la voix (« masque les croisements »). Les autres styles
                n'en dessinent pas : deux liaisons n'y partagent jamais un tronçon.
              </>,
              <>
                <b>Vues OSI</b> : <i>Couche 2</i> met en avant le domaine de diffusion et les
                VLAN, <i>Couche 3</i> les sous-réseaux et le routage. Les liaisons hors couche
                s'estompent — en mode strict, elles disparaissent.
              </>,
              <>
                <b>Chaque bout de câble, de son côté</b> : en couche 1 et 2, le port et sa
                configuration (mode, VLAN, VLAN natif, agrégat, rôle spanning-tree) sont écrits
                à la sortie de l'équipement concerné, pas au milieu du trait ; en couche 3, ce
                sont les adresses d'interface. L'inspecteur a un bloc par extrémité : ce qui y
                est laissé vide hérite de la valeur commune à la liaison.
              </>,
              <>
                <b>VLAN</b> : le panneau VLAN tient la table (identifiant, nom, sous-réseau,
                passerelle) et signale les incohérences d'adressage et les boucles de niveau 2.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('diagram', () => setPanel('osi'))}>Ouvrir le panneau OSI</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'vues-logiques',
      title: 'Vues logiques : routage, plan VLAN, domaines de diffusion',
      keywords:
        'vue logique vues logiques vlan vlans routage couche 3 l3 svi passerelle gateway domaine de diffusion broadcast rail rails plan vlan projecteur focus segment sous-reseau subnet inter-vlan interconnexion transit synchronisation ha1 ha2 peer-link keepalive vue physique',
      body: (
        <>
          <P>
            Le schéma d'infrastructure répond à « qu'est-ce qui est branché où ». Il ne répond
            pas à « qui parle à qui sans passer par un routeur » — la question des VLAN, et
            celle qu'on pose en exploitation, en sécurité et en migration. Le mode{' '}
            <b>Logique</b> ouvre trois lectures du même document, choisies dans le sélecteur
            bleu de la barre d'outils.
          </P>
          <Note>
            Ce sont des <b>projections</b> : elles sont recalculées depuis le document à
            chaque affichage, et <b>rien ne s'y modifie</b>. Un bandeau le rappelle en haut du
            plan. Le document, lui, ne bouge pas — on le retrouve intact en revenant sur
            <b> Architecture</b>.
          </Note>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Routage (couche 3)</p>
          <P>
            Ne survit que ce qui décide d'un chemin : routeurs, pare-feu, répartiteurs, cœur de
            niveau 3, extrémités WAN, et tout équipement qui porte une passerelle. Les chaînes
            de commutation disparaissent, remplacées par les <b>réseaux qu'elles desservent</b>
            — un nuage par VLAN adressé, raccroché à l'équipement qui porte sa passerelle. Le
            plan de routage tient alors sur une page et se lit comme un plan d'adressage.
          </P>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Plan VLAN — un rail par VLAN
          </p>
          <P>
            Chaque VLAN devient une ligne de sa couleur, et les équipements s'y accrochent. Il
            n'y a plus de câble : dans un domaine de diffusion, tout le monde se parle
            directement, et c'est précisément ce que le rail veut dire. Les commutateurs de
            transit y figurent aussi — c'est ainsi qu'on repère un VLAN qui traverse un
            bâtiment qu'il ne devrait pas traverser.
          </P>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Domaines de diffusion
          </p>
          <P>
            Le même découpage, mais avec le routage : un cadre par VLAN, sa passerelle, et un
            trait vers le point de routage central. <b>Chaque trait est un franchissement de
            routeur</b> — donc un endroit où l'on filtre. Un VLAN sans trait ne sort pas du
            niveau 2 : la synchronisation de grappe, le VLAN natif, tout ce qui doit rester
            confiné se voit immédiatement.
          </P>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            VLAN d'interconnexion : ce que la vue physique montre et que la vue logique tait
          </p>
          <P>
            Tous les VLAN ne portent pas des utilisateurs. Le HA2 d'une paire Palo Alto, le
            peer-link d'un vPC, le /29 de transit entre un pare-feu et un cœur : ce sont des{' '}
            <b>VLAN d'interconnexion</b>. Sur un plan de câblage ils existent — ils ont un
            numéro, ils sont autorisés sur un trunk, ils se voient sur le câble. Sur un plan
            logique ils n'ont rien à y faire : les dessiner en domaine de diffusion donne à
            lire un réseau là où il n'y a qu'un cordon entre deux boîtiers.
          </P>
          <P>
            L'application classe donc chaque VLAN, en le déduisant du schéma — vous n'avez rien
            à saisir dans la plupart des cas — et traite les deux vues différemment :
          </P>
          <List
            items={[
              <>
                <b>VLAN de service</b> : il porte des équipements. Il veut un sous-réseau et une
                passerelle, et il apparaît partout.
              </>,
              <>
                <b>VLAN de transit</b> — un /29 entre un pare-feu et un cœur, reconnu à son
                masque étroit ou au fait qu'il ne relie que des équipements qui routent. En vue
                physique, c'est un VLAN sur un trunk. En <b>vue routage</b>, c'est une{' '}
                <b>adjacence</b> : le trait entre les deux équipements, étiqueté du sous-réseau,
                et non un réseau desservi de plus. Une grappe y compte pour une seule extrémité.
              </>,
              <>
                <b>VLAN de synchronisation</b> — HA1/HA2, peer-link, keepalive, lien de pile,
                reconnu au fait qu'il ne circule que sur des liaisons de grappe. En vue physique
                il se voit sur les cordons ; en <b>vue routage</b> il <b>disparaît</b>, puisqu'il
                ne se route pas. Sur le plan VLAN et les domaines de diffusion, il est regroupé
                en bas avec les autres interconnexions.
              </>,
            ]}
          />
          <Note>
            Un bandeau sous le titre de la projection dit à chaque fois ce qui a été écarté et
            pourquoi : on ne cherche pas un VLAN qu'on ne retrouve plus. Et deux contrôles en
            découlent : on ne réclame plus de plan d'adressage à un VLAN de synchronisation — il
            n'en veut pas —, et l'on signale au contraire celui qui <b>circule hors de sa
            grappe</b>, autorisé par erreur sur des trunks de production, ce qui expose le
            battement de cœur à toute perturbation du réseau.
          </Note>
          <Note>
            Pour trancher vous-même : panneau <b>L2/L3</b>, dépliez un VLAN, champ{' '}
            <b>Usage</b>. Laissé sur <i>Déduit du schéma</i>, il suit le document. À l'import du
            plan d'adressage, une colonne <i>usage</i> (ou <i>nature</i>, <i>type</i>) est
            reconnue, avec les mots courants : interco, HA, heartbeat, prod…
          </Note>
          <P>
            <b>Sur le plan physique, les câbles sont marqués.</b> Un câble qui ne porte que des
            VLAN d'interconnexion — les cordons HA1/HA2 d'une paire de pare-feu, un trunk de
            transit dédié — est tracé en <b>vert olive</b>. Un câble qui en porte parmi des VLAN
            de service reçoit un <b>liseré pointillé</b> de la même couleur : la question « ce
            trunk transporte-t-il du HA ? » se lit alors d'un coup d'œil, et un battement de
            cœur autorisé par erreur sur un lien de production saute aux yeux avant d'avoir
            ouvert l'analyse.
          </P>
          <Note>
            Le vert olive n'est la couleur d'aucun type de liaison — c'est la seule plage de
            teintes que les douze types laissaient libre —, de sorte qu'un câble marqué ne se
            confond avec aucun média. La convention apparaît dans la <b>légende</b> quand le
            schéma en contient, et part dans les exports SVG, PNG, HTML et draw.io. Pour la
            retirer : inspecteur → <i>Mise en page</i> → décochez <b>Marquer les VLAN
            d'interconnexion</b>.
          </Note>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Châssis virtuels : deux boîtiers, un commutateur
          </p>
          <P>
            Un StackWise Virtual, un VSS, un IRF, un VSF, un Virtual Chassis : deux châssis,
            mais <b>un seul plan de contrôle</b> et un seul jeu d'interfaces de niveau 3. Le
            réseau desservi l'est donc par les deux, et la vue routage les raccorde tous les
            deux — le second en pointillés, pour ne pas superposer deux traits identiques.
          </P>
          <P>
            <b>Un châssis virtuel est actif / actif</b> au plan de données, et le schéma doit
            le montrer. « Actif » et « passif » ne décrivent que le <b>plan de contrôle</b> :
            un seul châssis tient la configuration et les protocoles, l'autre le suit par SSO
            et reprend en moins d'une seconde. Les deux, eux, commutent en permanence — un
            agrégat réparti sur les deux (MEC) utilise les ports des deux. C'est pour cela que
            le second trait de la vue routage est un pointillé de lisibilité et non une
            « liaison de secours » : il n'en est pas une. La distinction vaut pour tous les
            mécanismes, pas seulement pour les châssis virtuels : voir{' '}
            <i>Haute disponibilité, pannes et audit</i>.
          </P>
          <Note>
            Pour que l'application le sache, il faut lui dire. Sur <b>chaque</b> membre :
            la même <b>grappe</b>, et surtout le <b>mécanisme de bascule</b> — c'est lui qui
            porte l'information « plan de contrôle commun ». Sans mécanisme déclaré, deux
            commutateurs en grappe restent deux commutateurs distincts, et le réseau ne se
            raccroche qu'au premier.
          </Note>
          <List
            items={[
              <>
                <b>Grappe</b> : le même nom sur les deux châssis (CORE-VSS, STACK-ACCES…).
              </>,
              <>
                <b>Mécanisme de bascule</b> : StackWise Virtual / VSS, StackWise, VSF, IRF,
                Virtual Chassis, SummitStack, iStack/CSS. Le bouton <b>Déduire</b> du panneau{' '}
                <b>Haute dispo</b> le remplit tout seul d'après le matériel et le lien tracé —
                deux Catalyst 9500 reliés par un lien de pile donnent StackWise Virtual.
              </>,
              <>
                <b>Le lien entre les deux</b>, de type pile : c'est le SVL, le lien
                d'empilement. L'analyse le réclame s'il manque.
              </>,
              <>
                <b>Rôles</b> : actif et passif pour décrire le plan de contrôle, ou
                actif / actif pour décrire le plan de données — l'analyse accepte les deux sur
                un châssis virtuel, et ne signale que les rôles qui n'ont pas de sens pour le
                mécanisme. Le <b>modèle</b> est vérifié au passage : vPC n'est pas un mécanisme
                Catalyst, et VSX pas un mécanisme CX 6000.
              </>,
              <>
                À l'import rapide : <code>cluster=CORE-VSS ; bascule=vss ; role=actif</code>.
                Le champ <code>bascule=</code> accepte l'identifiant, l'abréviation ou le nom
                complet.
              </>,
            ]}
          />
          <P>
            Attention à ce que cela veut dire : un châssis virtuel n'est <b>pas</b> un vPC, un
            VSX, un MLAG ou un VLT. Ceux-là gardent <b>deux</b> plans de contrôle — ce sont
            bien deux commutateurs, et la vue logique les traite comme tels. C'est aussi
            pourquoi l'analyse signale le plan de contrôle commun comme une réserve : la
            grappe protège d'une panne matérielle, pas d'une mise à jour ratée.
          </P>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Importer le plan d'adressage
          </p>
          <P>
            Le plan VLAN existe presque toujours avant le schéma — dans un tableur, dans un
            wiki, ou simplement dans la sortie d'un <code>show vlan</code>. Le retaper ligne à
            ligne est la meilleure façon d'y introduire une faute qui se retrouvera ensuite
            dans tout le document. Panneau <b>L2/L3</b> → <i>importer</i> : collez ce que vous
            avez, tel quel.
          </P>
          <List
            items={[
              <>
                <b>Un tableau</b>, séparé par des points-virgules, des tabulations (collage
                direct depuis un tableur), des virgules, ou des barres verticales (tableau
                Markdown d'un wiki). Avec ou sans ligne d'en-tête : sans en-tête, l'ordre
                attendu est numéro, nom, sous-réseau, passerelle, commentaire.
              </>,
              <>
                <b>Les en-têtes sont reconnus dans les deux langues</b> et dans l'ordre que
                vous voulez : <i>VLAN</i>, <i>ID</i>, <i>Numéro</i>, <i>Nom</i>, <i>Name</i>,
                <i> Sous-réseau</i>, <i>Subnet</i>, <i>CIDR</i>, <i>Passerelle</i>,
                <i> Gateway</i>, <i>Commentaire</i>.
              </>,
              <>
                <b>La sortie brute d'un commutateur</b> — <code>show vlan brief</code> chez
                Cisco, <code>show vlan</code> chez Aruba et HPE. Numéros et noms sont repris ;
                sous-réseaux et passerelles restent à compléter, puisqu'un commutateur ne les
                connaît pas.
              </>,
              <>
                <b>Compléter</b> enrichit le plan existant sans rien écraser : une cellule
                vide ne dit rien et n'efface donc pas ce qui était renseigné. <b>Remplacer</b>
                repart de la liste collée.
              </>,
              <>
                <b>Exporter</b> rend le plan en CSV, prêt à rouvrir dans un tableur — et à
                réimporter tel quel.
              </>,
              <>
                Dans l'<b>import rapide</b> (<Keys>Ctrl</Keys> + <Keys>I</Keys>), une ligne
                <code> vlan 20 ; Bureautique ; 10.10.20.0/24 ; 10.10.20.254</code> fait la
                même chose : plan d'adressage, équipements et liaisons dans un seul collage.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Les VLAN suivent les trunks
          </p>
          <P>
            Un VLAN ne vit pas là où on l'écrit, il vit là où il est <b>étendu</b>. Déclarez
            « 10,20,30 » sur le champ <b>VLAN</b> d'un switch cœur : les trois atteindront
            tout ce que ses liaisons en <b>mode trunk</b> desservent, de commutateur en
            commutateur, et les vues logiques le montreront. C'est ce qui distingue le domaine
            de diffusion réel de la seule case où l'on a saisi le numéro.
          </P>
          <List
            items={[
              <>
                La propagation ne passe que par les <b>trunks</b> : une liaison de type trunk
                ou pile, ou dont un port est déclaré en mode trunk. Un port d'accès ne porte
                qu'un VLAN et n'étend rien.
              </>,
              <>
                Une <b>liste de VLAN autorisés</b> renseignée sur la liaison fait autorité :
                le VLAN qui n'y figure pas s'arrête là — c'est précisément à quoi sert cette
                liste. Une liaison qui ne dit rien laisse tout passer, comme un trunk qu'on
                n'a pas restreint.
              </>,
              <>
                Seuls les équipements qui <b>commutent</b> relaient : un serveur ou un poste
                entre dans le domaine, il ne le prolonge pas.
              </>,
              <>
                Au survol, un équipement atteint par propagation le dit : « VLAN 20 reçu par
                trunk, non déclaré sur cet équipement ».
              </>,
              <>
                Le panneau <b>L2/L3</b> affiche la portée de chaque VLAN — combien
                d'équipements, dont combien atteints par trunk — et la case <i>Suivre les VLAN
                sur les trunks</i> permet de revenir à la seule lecture littérale.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Contrôles de cohérence L2 / L3
          </p>
          <P>
            Le bas du panneau <b>L2/L3</b> liste ce qui ne tient pas debout, du plus grave au
            plus anodin, et un clic sélectionne les équipements concernés. Deux familles s'y
            mêlent : la forme du plan d'adressage — VLAN non déclaré, sous-réseau illisible,
            adresse hors de sa plage —, et ce que la configuration produirait réellement sur le
            terrain.
          </P>
          <List
            items={[
              <>
                <b>VLAN natif discordant</b> sur un trunk : les trames non étiquetées changent
                de VLAN en traversant le lien. Deux domaines se rejoignent sans passer par
                aucun filtrage — le défaut le plus dangereux d'un trunk.
              </>,
              <>
                <b>VLAN autorisés asymétriques</b> : un VLAN permis d'un seul côté est accepté
                puis jeté, sans message d'erreur. C'est la panne « ça marche sauf pour ce
                service-là ».
              </>,
              <>
                <b>VLAN coupé en plusieurs domaines</b> : même numéro, même sous-réseau, mais
                deux réseaux qu'aucun trunk ne relie.
              </>,
              <>
                <b>MTU hétérogènes</b> sur le chemin d'un VLAN : le plus petit s'impose à tout
                le domaine, et les grandes trames disparaissent par intermittence.
              </>,
              <>
                <b>Niveau 3</b> : passerelle posée sur une adresse de réseau ou de diffusion,
                même passerelle sur deux VLAN, sous-réseau trop petit pour les équipements qui
                y sont documentés, VLAN adressé qu'aucun routeur n'atteint, plan de liaison qui
                recouvre celui d'un VLAN.
              </>,
              <>
                Chaque règle ne se déclenche que sur des données réellement saisies : un champ
                vide ne vaut pas un reproche. Les plus graves remontent dans le{' '}
                <b>dossier technique</b>.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Projecteur VLAN</p>
          <P>
            Indépendant des trois lectures, et disponible dans <b>toutes</b> les vues : le
            sélecteur « Tous les VLAN » allume un VLAN et estompe le reste, sans rien retirer
            du plan. C'est l'outil de dépannage — « par où passe le 20 ? », « ce trunk le
            transporte-t-il ? », « quel bâtiment atteint-il ? ». <Keys>Ctrl</Keys> +{' '}
            <Keys>K</Keys> puis « vlan 20 » fait la même chose au clavier.
          </P>
          <List
            items={[
              <>
                Un VLAN cité sur une liaison mais absent du plan d'adressage apparaît quand
                même : le module <b>Dossier</b> le signale comme orphelin.
              </>,
              <>
                Les vues logiques s'exportent comme le reste — SVG, PNG, page interactive —
                puisqu'elles sont dessinées avec la même machinerie.
              </>,
              <>
                À la voix : « plan VLAN », « domaines de diffusion », « vue du routage »,
                « projecteur sur le VLAN 20 », « tous les VLAN ».
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', () => setVueLogique('rails'))}>
              Voir le plan VLAN
            </Btn>
            <Btn onClick={() => openIn('diagram', () => setVueLogique('domaines'))}>
              Voir les domaines de diffusion
            </Btn>
            <Btn onClick={() => tryCommand('projecteur sur le VLAN 20')}>
              Essayer le projecteur
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'agregats',
      title: 'Agrégats de liens : port-channels, LACP, MLAG',
      keywords:
        'agregat agrégat port-channel portchannel po lacp 802.3ad 802.1ax bundle bonding lag teaming etherchannel faisceau ovale mlag vpc vsx vlt multi-chassis brins debit cumule negociation active passive statique',
      body: (
        <>
          <P>
            Deux câbles entre les mêmes équipements et un port-channel de deux membres se
            dessinent de la même façon : deux traits. Ce n'est pourtant pas la même chose.
            Deux câbles indépendants, ce sont deux chemins que le spanning-tree va arbitrer —
            un seul travaille. Un port-channel, c'est <b>un seul lien logique</b> dont les
            débits s'additionnent et qui ne coupe pas quand un brin tombe.
          </P>
          <Note>
            NetSchema matérialise donc les agrégats selon l'usage du métier : un{' '}
            <b>ovale encercle les brins</b> et porte le nom du bundle et son débit — « Po21 ·
            2 × 10 Gb/s ». C'est le symbole que tout le monde reconnaît depuis les premiers
            EtherChannel, et le seul de la légende qui ne se devine pas.
          </Note>

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Déclarer un agrégat</p>
          <List
            items={[
              <>
                Sélectionnez une liaison, puis, dans <b>Niveau 2 — liaison</b>, renseignez{' '}
                <b>Agrégat (port-channel)</b> : <code>Po1</code>, <code>ag1</code>,{' '}
                <code>bond0</code>, ce que vous voulez. Donnez le <b>même nom</b> aux brins qui
                vont ensemble : c'est ce qui les réunit.
              </>,
              <>
                Le nom du port-channel est <b>local à chaque châssis</b>. Quand il diffère
                d'un bout à l'autre, saisissez-le côté par côté plus bas dans le même panneau ;
                l'ovale est alors posé côté de l'équipement qui porte le faisceau.
              </>,
              <>
                <b>Négociation de l'agrégat</b> : LACP actif, LACP passif, ou statique (mode
                « on »). Un agrégat statique est tracé en pointillés — il ne détecte pas un
                brin resté allumé mais muet.
              </>,
              <>
                À l'import rapide : <code>lag=Po1 lacp=actif</code> sur chacune des deux lignes
                de liaison. L'assistant, lui, propose de déclarer l'agrégat quand il voit des
                liens parallèles non documentés.
              </>,
            ]}
          />

          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">Ce que l'ovale raconte</p>
          <List
            items={[
              <>
                <b>Faisceau entre deux mêmes équipements</b> : l'ovale se pose au milieu. C'est
                le cas d'un peer-link MLAG, qui n'est jamais un seul câble en production.
              </>,
              <>
                <b>Agrégat multi-châssis</b> (vPC, VSX, MLAG, VLT) : les brins montent vers
                deux châssis différents, et l'ovale se pose près de l'équipement qui porte le
                port-channel. Le schéma montre alors, d'un coup d'œil, qu'un seul lien logique
                s'appuie sur deux boîtiers.
              </>,
              <>
                <b>En ambre</b>, l'agrégat est incohérent. Survolez-le : débits inégaux entre
                brins, MTU ou VLAN divergents, brin marqué « secours » alors que tous les
                membres d'un agrégat sont actifs, deux extrémités en LACP passif — qui ne
                formeront jamais le bundle —, ou agrégat multi-châssis sans mécanisme déclaré
                côté réseau.
              </>,
              <>
                Un <b>clic sur l'ovale</b> sélectionne tous les brins d'un coup ; l'inspecteur
                résume alors le faisceau et le module <b>Dossier</b> en dresse le tableau
                complet.
              </>,
            ]}
          />
          <p className="pt-1 text-[12.5px] font-semibold text-slate-700">
            Déplacer, renommer, masquer
          </p>
          <P>
            L'ovale se manipule comme le reste du plan — il n'est pas une décoration imposée.
          </P>
          <Shortcuts
            rows={[
              ['Glisser l’anneau', 'Le fait coulisser le long du faisceau, sans jamais quitter les câbles'],
              ['Glisser l’étiquette', 'La pose où l’on veut autour de l’ovale'],
              ['Double-clic sur l’anneau', 'Replacement automatique'],
              ['Double-clic sur l’étiquette', 'Renomme le port-channel sur tous ses brins'],
              ['Clic sur l’ovale', 'Sélectionne les brins ; l’inspecteur résume le faisceau'],
            ]}
          />
          <Note>
            <b>Masquer un ovale en particulier</b> : sélectionnez un brin, puis décochez
            <i> Encercler ce faisceau sur le plan</i> dans l'inspecteur. Le faisceau continue
            d'exister — le dossier, les contrôles de cohérence et l'inventaire le voient
            toujours —, seul son ovale disparaît, et le bandeau d'état le rappelle. Pour tous
            les masquer d'un coup : <i>Encercler les agrégats</i> dans Mise en page, ou
            « masque les agrégats » à la voix. Ils disparaissent aussi d'eux-mêmes en mode{' '}
            <b>Présentation</b>, où le plan doit rester nu.
          </Note>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => openIn('diagram', loadSample)}>
              Voir sur le schéma d'exemple
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'ha',
      title: 'Haute disponibilité',
      keywords: 'haute disponibilite ha redondance spof panne cluster grappe vip actif passif actif-actif plan de controle plan de donnees dimensionnement temoin score audit onduleur alimentation mecanisme bascule vpc vsx mlag fgcp clusterxl vrrp hsrp vsphere metrocluster stack empilement',
      body: (
        <>
          <P>
            Le panneau <b>Haute dispo</b> relit le schéma comme le ferait un auditeur : il note la
            robustesse sur 100 et liste les constats, du plus grave au plus anodin.
          </P>
          <List
            items={[
              <>
                <b>Points de défaillance unique</b> : les équipements dont la panne coupe le
                schéma en deux sont identifiés par calcul (points d'articulation du graphe).
              </>,
              <>
                <b>Rôles</b> : actif, passif, actif-actif, témoin. Une grappe sans témoin, un
                actif sans secours, une VIP absente sont signalés.
              </>,
              <>
                <b>Alimentation</b> : un équipement à une seule alimentation dans une salle
                redondée ressort dans les constats.
              </>,
              <>
                <b>Motifs</b> : insérez une architecture de référence (paire de pare-feu en
                actif-passif, cœur en pile, cluster à trois nœuds) et adaptez-la.
              </>,
            ]}
          />

          <P>
            <b>Le mécanisme de bascule.</b> « Deux pare-feu en grappe » ne dit pas lequel : un
            FGCP Fortinet, un ClusterXL Check Point et un chassis cluster SRX ne se câblent pas
            pareil et ne basculent pas dans le même temps. L'inspecteur propose donc, pour
            chaque équipement de grappe, la liste des mécanismes de son type et de son
            constructeur — 65 en tout, du vPC au MetroCluster.
          </P>
          <List
            items={[
              <>
                Chaque mécanisme dit ce qu'il faut <b>câbler</b> entre les membres (peer-link,
                HA1/HA2, control link + fabric link…), s'il faut un <b>témoin</b>, l'ordre de
                grandeur de la <b>bascule</b>, et le piège qui lui est propre.
              </>,
              <>
                <b>Plan de contrôle commun</b> : un empilement ou un châssis virtuel se met à
                jour d'un bloc. La grappe protège du matériel, pas d'un bogue logiciel —
                l'analyse le dit explicitement.
              </>,
              <>
                <b>Plan de données</b> : qui achemine réellement le trafic. La question est
                posée aux soixante-cinq mécanismes, et la réponse ne se lit pas dans le rôle
                déclaré (voir ci-dessous).
              </>,
              <>
                <b>Déduire</b> : le bouton du panneau propose un mécanisme pour les grappes qui
                n'en déclarent pas, d'après le matériel et la liaison déjà tracée.
              </>,
              <>
                L'analyse vérifie ensuite la cohérence : mécanisme impossible chez ce
                constructeur, membres trop nombreux, liaison de synchronisation absente, témoin
                manquant, rôles incohérents.
              </>,
              <>
                <b>La gamme compte autant que la marque.</b> vPC est un mécanisme Nexus et non
                Catalyst ; VSX s'adresse aux CX 8000 et non aux CX 6000 ; l'actif/actif PAN-OS
                demande une PA-3400 ou au-dessus, une PA-450 n'en fait pas. L'analyse nomme
                alors le mécanisme attendu sur ce matériel.
              </>,
              <>
                <b>Le compte des liaisons</b> suit le mécanisme : une paire Palo Alto
                actif/passif demande HA1 et HA2, une paire actif/actif y ajoute HA3. Un seul
                lien tracé, et l'analyse dit lequel manque.
              </>,
            ]}
          />
          <p className="pt-2 text-[12.5px] font-semibold text-slate-700">
            Deux plans, deux questions : qui décide, qui achemine
          </p>
          <P>
            Une grappe fait deux choses, et un schéma n'en écrit qu'une. Le <b>plan de
            contrôle</b> décide : il porte la configuration, les protocoles, l'élection. Le{' '}
            <b>plan de données</b> achemine. Les rôles <i>actif</i> et <i>passif</i> que l'on
            note sur les équipements décrivent le premier — et c'est le second qui sert à
            dimensionner. Confondre les deux mène à des conclusions fausses dans les deux
            sens : croire qu'un membre chôme alors qu'il porte la moitié du trafic, ou compter
            sur deux équipements alors qu'un seul travaille.
          </P>
          <P>
            La base répond donc à la question pour chacun des 65 mécanismes, et l'application
            l'affiche partout où le rôle apparaît : fiche du mécanisme dans l'inspecteur,
            infobulle d'équipement, panneau <b>Haute dispo</b>, colonne <b>Plan de données</b>{' '}
            du dossier technique. Trois réponses possibles :
          </P>
          <List
            items={[
              <>
                <b>Tous les membres acheminent</b> (35 mécanismes) : châssis virtuel, paire vPC
                / VSX / MLAG / VLT, GLBP, passerelle anycast EVPN, FGSP, actif/actif PAN-OS,
                paire HA NetApp, cluster de contrôleurs Wi-Fi, double chaîne ondulée 2N… Aucun
                membre n'est en veille. <b>Conséquence</b> : au-delà de 50 % de charge par
                membre sur une paire, l'incident sature le rescapé. C'est le piège du 2N, et
                c'est le même calcul pour un cœur de réseau.
              </>,
              <>
                <b>Un seul membre achemine</b> (14 mécanismes) : VRRP et HSRP par groupe,
                actif/passif PAN-OS, HA SNS, basculement Secure Firewall, paire HA NetScaler,
                HA SSO et N+1 Wi-Fi, Synology SHA, Peer Persistence, secours 4G/5G… Le veilleur
                ne voit passer <b>aucun paquet</b> avant la bascule. <b>Conséquence</b> : il
                doit être dimensionné comme l'actif, et sa capacité n'est éprouvée que le jour
                où elle sert — d'où l'intérêt de tester la bascule en charge, pas à vide.
              </>,
              <>
                <b>Selon le mode configuré</b> (15 mécanismes) : FGCP, ClusterXL, chassis
                cluster SRX, FireCluster, HA Sophos XGS, F5 DSC, keepalived, WSFC, Pacemaker,
                groupe de disponibilité SQL, multihoming BGP… Le mécanisme accepte les deux, et
                c'est la configuration qui tranche. <b>Déclarez le rôle des membres</b> : sans
                lui, ni le dimensionnement ni le câblage ne sont décidables, et l'analyse le
                signale comme une réserve du dossier.
              </>,
            ]}
          />
          <Note>
            Attention aux faux actif/actif, que la base signale au cas par cas : en FGCP
            actif/actif, le maître reçoit tout le trafic et ne délègue que l'inspection ; en
            ClusterXL Load Sharing unicast, tout entre par un membre pivot ; en actif/actif
            PAN-OS, chaque session appartient à un seul membre et HA3 lui renvoie les paquets.
            Dans les trois cas, le débit ne double pas : chaque membre doit être dimensionné
            pour la totalité.
          </Note>
          <Note>
            Et aux faux actif/passif, symétriquement : un châssis virtuel élit un actif et un
            veilleur au plan de contrôle, et pourtant tous ses membres commutent. C'est le seul
            cas où le rôle déclaré ne décrit pas le plan de données — l'application l'y accepte
            donc aussi bien en <i>actif / passif</i> qu'en <i>actif / actif</i>, et l'analyse
            rappelle alors que « passif » ne veut pas dire « en veille ».
          </Note>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('diagram', () => setPanel('ha'))}>Ouvrir l'analyse</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'lisibilite',
      title: 'Simplifier un schéma complexe',
      keywords: 'simplifier detail synthese replier plier groupes lisibilite masquer postes complexite',
      body: (
        <>
          <P>
            Une architecture de 200 équipements ne se lit pas d'un bloc. Trois leviers, cumulables
            et réversibles, sans rien supprimer :
          </P>
          <List
            items={[
              <>
                <b>Niveau de détail</b> : <i>Complet</i>, <i>Sans les postes</i> (les terminaux
                disparaissent) ou <i>Synthèse</i> (seules l'ossature et les liaisons structurantes
                restent).
              </>,
              <>
                <b>Replier un groupe</b> : double-cliquez sur le cadre d'une zone ou d'un site. Il
                devient une brique unique, ses liaisons sortantes sont regroupées et comptées.
              </>,
              <>
                <b>Vue par couche</b> : afficher la seule couche 2 ou la seule couche 3 retire de
                l'image tout ce qui relève de l'autre.
              </>,
            ]}
          />
          <P>
            À la voix : « synthèse », « masque les postes », « replie la zone Bâtiment A »,
            « couche 3 », « détail complet ».
          </P>
        </>
      ),
    },
    {
      id: 'voix',
      title: 'Commande vocale',
      keywords: 'voix vocal vocale micro microphone dictee dicter parler reconnaissance commandes phrases exemples chrome edge f2 pronom enchainer note confirmation architecture',
      body: (
        <>
          <P>
            Le bouton <b>Voix</b> (en haut à droite) ou la touche <Keys>F2</Keys> ouvre le
            panneau et allume le micro — <Keys>F2</Keys> à nouveau le coupe, où que soit le
            curseur. Tout ce qui se fait à la souris se dit : créer, relier, renseigner,
            annoter, supprimer, interroger, exporter. Le même champ accepte les commandes{' '}
            <b>tapées</b> — utile sur Firefox, sans micro, ou dans un local bruyant.
          </P>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">Parler comme on parle</p>
            <List
              items={[
                <>
                  <b>Pas besoin de réciter</b> : « euh, alors, tu peux ajouter un switch s'il te
                  plaît » vaut « ajoute un switch ». Hésitations, politesse et infinitifs sont
                  ignorés.
                </>,
                <>
                  <b>Ne répétez pas les noms</b> : « relie-le au cœur », « appelle-le FW-EDGE »,
                  « son adresse est 10.0.0.1 », « passe-la en fibre » désignent ce dont vous
                  venez de parler — à défaut, la sélection.
                </>,
                <>
                  <b>Enchaînez</b> : « ajoute un serveur SRV-01, relie-le à SW-ACC-01 puis
                  mets-le dans la zone Serveurs ». Si une commande échoue, l'application
                  s'arrête là et dit laquelle.
                </>,
                <>
                  <b>Plusieurs équipements d'une phrase</b> : « ajoute deux switchs cœur, quatre
                  switchs d'accès et trois serveurs » les crée, les nomme selon la convention
                  du schéma (SW-ACC-03 après SW-ACC-02), les range avec leurs pairs et les
                  raccorde à la couche du dessus — la réponse dit à quoi. Ajoutez « sans les
                  relier » pour garder la main.
                </>,
                <>
                  <b>Une architecture entière</b> : « monte une architecture trois tiers »,
                  « construis une agence », « crée un réseau wifi ».
                </>,
                <>
                  <b>Désignez par le type</b> : « le routeur », « aux deux cœurs », « tous les
                  switchs d'accès ». S'il y en a plusieurs et que la phrase n'en veut qu'un,
                  l'application nomme les candidats au lieu d'en choisir un.
                </>,
                <>
                  <b>Dites où</b> : « ajoute un switch d'accès sous SW-CORE-01 », « à droite de
                  FW-01 ».
                </>,
              ]}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">Dicter du texte</p>
            <List
              items={[
                <>
                  <b>Une note sur un équipement</b> : « note sur SW-CORE-01 : baie B12, port
                  console 3 ». « Ajoute à la note de SW-CORE-01 : … » complète sans écraser.
                </>,
                <>
                  <b>Une dictée continue</b> : « dictée sur SW-CORE-01 », puis parlez. Chaque
                  phrase s'ajoute à la note au fil de l'eau, et les commandes sont suspendues —
                  « relie » y est un mot comme un autre — jusqu'à « fin de dictée ». Le panneau
                  l'affiche tant que la dictée est ouverte.
                </>,
                <>
                  <b>Sur le plan</b> : « note : migration prévue en mars », « le titre est Réseau
                  du siège ».
                </>,
              ]}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">Ce qui vous protège</p>
            <List
              items={[
                <>
                  <b>Une phrase, un cran d'annulation</b> : « annule » (ou « oups ») retire tout ce
                  que la dernière phrase a fait, même si elle a posé huit liaisons. « Annule
                  3 fois » remonte de trois phrases.
                </>,
                <>
                  <b>Une confirmation avant les suppressions lourdes</b> : « supprime tout », ou
                  plus de trois équipements d'un coup, attend un « oui ». Toute autre phrase
                  abandonne.
                </>,
                <>
                  <b>Rien n'est deviné</b> : un mot qui n'est pas un type du catalogue n'est pas
                  rapproché de force du plus ressemblant. La commande est dite non comprise, et
                  l'assistant liste ce qu'il a laissé de côté.
                </>,
                <>
                  <b>Pas de doublons</b> : relier deux équipements déjà reliés ne pose pas de
                  second brin (dites « double le lien » pour cela), et un nom déjà pris est
                  refusé.
                </>,
                <>
                  <b>L'application ne s'écoute pas</b> : pendant qu'elle répond à voix haute, le
                  micro est ignoré. Décochez « réponse » pour enchaîner plus vite.
                </>,
              ]}
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">
              Bien se faire comprendre
            </p>
            <List
              items={[
                <>
                  <b>Marquez une pause en fin de phrase</b> : elle part après un court silence,
                  ce qui évite qu'elle soit coupée en deux.
                </>,
                <>
                  <b>Épelez les sigles</b> : « S W core zéro un » est recollé en « SW-CORE-01 ».
                  Les lettres isolées sont rassemblées automatiquement.
                </>,
                <>
                  <b>Dites les nombres comme ils se lisent</b> : « dix point dix point zéro point
                  onze » devient <code>10.10.0.11</code>, « zéro deux » devient <code>02</code>,
                  « slash vingt-quatre » devient <code>/24</code>, « 40 giga » devient{' '}
                  <code>40 Gb/s</code>.
                </>,
                <>
                  <b>Un mot écorché n'est pas grave</b> : « pare-fou », « un suisse d'accès »,
                  « relit » retombent sur le bon mot. Les noms d'équipements sont eux aussi
                  rapprochés du plus ressemblant.
                </>,
                <>
                  <b>Quand la phrase n'est pas comprise</b>, le panneau propose les commandes les
                  plus proches : un clic les exécute.
                </>,
                <>
                  <b>Micro et navigateur</b> : Chrome ou Edge, en HTTPS ou sur
                  <code> localhost</code>, avec une connexion réseau (la reconnaissance est faite
                  par le navigateur, en ligne). Un casque-micro vaut mieux qu'un micro de portable
                  en salle machine.
                </>,
              ]}
            />
          </div>
          <P>
            Cliquez un exemple pour l'exécuter tout de suite — c'est la façon la plus rapide de
            voir ce que l'application comprend. Une commande qui modifie le schéma vous y ramène
            aussitôt, la réponse s'affiche en bas de l'écran.
          </P>
          {tried && (
            <p
              className={`rounded-lg px-3 py-2 text-[12px] ${
                tried.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'
              }`}
            >
              « {tried.command} » → {tried.message}
            </p>
          )}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {VOICE_EXAMPLE_GROUPS.map((group) => (
              <div key={group.title} className="rounded-xl border border-slate-200 bg-white p-2.5">
                <p className="pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {group.title}
                </p>
                <ul className="flex flex-col gap-0.5">
                  {group.examples.map((example) => (
                    <li key={example}>
                      <button
                        type="button"
                        onClick={() => tryCommand(example)}
                        className="text-left text-[12px] leading-snug text-slate-600 hover:text-blue-700 hover:underline"
                      >
                        « {example} »
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn variant="primary" onClick={() => setVoiceOpen(true)}>
              Ouvrir le panneau vocal
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'imports',
      title: 'Imports et exports',
      keywords: 'import export drawio draw.io diagrams csv json png svg image texte visio vsdx microsoft sauvegarde fichier',
      body: (
        <>
          <List
            items={[
              <>
                <b>draw.io / diagrams.net</b> : déposez un fichier <code>.drawio</code> ou
                <code> .xml</code> (y compris compressé). Les formes sont rapprochées du catalogue
                par leur libellé et leur style, les liens deviennent des liaisons.
              </>,
              <>
                <b>Import rapide</b> (<Keys>Ctrl</Keys> <Keys>I</Keys>) : une ligne par liaison,
                <code> SW-CORE-01 &gt; FW-01</code>. Les équipements manquants sont créés, leur
                type déduit du nom. Sur leur ligne : <code>ip=</code>, <code>vlan=</code>,
                <code>site=</code>, <code>zone=</code>, <code>cluster=</code>,{' '}
                <code>bascule=</code>, <code>role=</code>, <code>modele=</code>,{' '}
                <code>alim=</code> et <code>couche=</code> (0 à 8) pour forcer la couche quand
                celle du type ne convient pas — un switch d'interconnexion entre le pare-feu et
                le cœur, par exemple, tomberait sinon en distribution, sous le cœur qu'il dessert.
              </>,
              <>
                <b>CSV d'inventaire</b> : colonnes libres (nom, modèle, série, garantie,
                responsable, baie, U…). Les lignes existantes sont mises à jour, les autres
                créées.
              </>,
              <>
                <b>JSON NetSchema</b> : le format complet, pour sauvegarder, versionner ou passer
                le schéma à un collègue.
              </>,
              <>
                <b>PNG et SVG</b> : l'export reprend exactement ce qui est affiché — niveau de
                détail, groupes repliés, vue OSI comprise. Le SVG reste modifiable dans un
                éditeur vectoriel.
              </>,
              <>
                <b>Visio (.vsdx)</b> : module Dossier → « Exporter en Visio ». Formes et
                connecteurs natifs, un onglet par page : chaque équipement reste déplaçable,
                recolorable et relié dans Visio, contrairement à une image collée. Les boîtes
                sont des rectangles aux couleurs du catalogue, non les pictogrammes des gabarits
                réseau de Microsoft, que l'on n'a pas le droit de redistribuer. Les étiquettes
                de liaison se posent au milieu du câble : sur un plan dense, un « Réorganiser la
                page » dans Visio les remet d'aplomb.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('diagram', () => setImportOpen(true))}>
              Ouvrir l'import rapide
            </Btn>
            <Btn onClick={() => openIn('diagram', () => setCommandOpen(true))}>
              Recherche universelle
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'decouverte',
      title: 'Découverte du réseau',
      keywords: 'decouverte lldp cdp arp nmap snmp snmpv3 communaute releve adresse ip interroger api interfaces perimetre collecteur scan sonde cartographie fusion',
      body: (
        <>
          <P>
            Avec le serveur, l'onglet « Relevé par adresse IP » suffit : donnez l'adresse d'un
            équipement, le serveur le lit en SNMP (lecture seule) puis suit ses liaisons LLDP et
            CDP. Seuls les équipements reliés sont interrogés, les plus reliés d'abord ; le seuil
            de liaisons règle jusqu'où aller. L'écran montre champ par champ ce qui change —
            ports, débits, VLAN, agrégats, adresses, routage — et dessine le schéma tel qu'il sera,
            avant « Appliquer au schéma » ; une
            case permet d'appliquer sans demander. Un administrateur règle les accès SNMP et le
            périmètre autorisé ; ils ne quittent jamais le serveur.
          </P>
          <P>
            Sans serveur, un navigateur ne peut ni envoyer un ping ni interroger en SNMP : la
            collecte se fait à côté, puis le relevé est interprété dans l'onglet « Relevé collé ».
          </P>
          <ol className="flex flex-col gap-2">
            <Step n={1}>
              Collectez : sortie de <code>show lldp neighbors detail</code>, de
              <code> show cdp neighbors</code>, table ARP, export nmap, ou le collecteur fourni
              (<code>tools/collector/netschema-collect.mjs</code>) qui produit un JSON prêt à
              déposer.
            </Step>
            <Step n={2}>
              Déposez le fichier ou collez le texte : le format est reconnu tout seul et
              l'aperçu montre les équipements et les voisinages détectés.
            </Step>
            <Step n={3}>
              Fusionnez : les équipements déjà présents sont enrichis (adresse, modèle, voisins),
              les nouveaux sont créés et placés.
            </Step>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('discovery')}>Ouvrir la découverte</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'inventaire',
      title: 'Inventaire et baies',
      keywords: 'inventaire baies racks glpi parc garantie numero de serie responsable modele constructeur rack unite u puissance implantation reprendre reprise reutiliser nouveau schema nouvelle page selection deja enregistre',
      body: (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="pb-1.5 text-[12px] font-semibold text-slate-700">
              Repartir des équipements déjà enregistrés
            </p>
            <P>
              Un équipement saisi une fois ne se ressaisit pas pour figurer sur un second schéma.
              Il arrive avec sa <b>fiche</b> (modèle, numéro de série, adresse, garantie…), les{' '}
              <b>liaisons déjà tracées</b> entre les équipements repris — débit, ports, agrégats
              compris —, sa <b>baie</b> et les <b>VLAN</b> qu'il cite.
            </P>
            <List
              items={[
                <>
                  <b>Depuis l'inventaire</b> : filtrez (site, constructeur, baie…), sélectionnez
                  les lignes — Maj pour une plage, « Tout sélectionner » pour le filtre entier —
                  puis <b>Créer un schéma avec la sélection</b>. Une nouvelle page s'ouvre, les
                  équipements disposés comme sur la page d'origine.
                </>,
                <>
                  <b>Depuis une page vide</b> : <b>Reprendre de l'inventaire…</b> liste tous les
                  équipements du document, toutes pages confondues, chacun une seule fois avec sa
                  fiche la mieux renseignée. Le pied du dialogue annonce ce qui suivra avant que
                  vous ne validiez.
                </>,
                <>
                  <b>Depuis un autre document</b> : le même dialogue lit un autre schéma du
                  serveur, ou un fichier NetSchema enregistré.
                </>,
                <>
                  <b>Dans un schéma déjà dessiné</b> : chaque équipement repris rejoint la rangée
                  de ses pairs, rien ne bouge, et ce qui est déjà sur la page n'est pas repris
                  une seconde fois.
                </>,
                <>
                  À la voix : « reprends SW-CORE-01 et FW-01 », « reprends tous les switchs
                  d'accès », « reprends les équipements du site Lyon », « crée une page Agence
                  avec la sélection ».
                </>,
                <>
                  <b>Les exemplaires sont indépendants</b> : modifier l'adresse d'un équipement
                  sur une page ne la change pas sur les autres.
                </>,
              ]}
            />
          </div>
          <List
            items={[
              <>
                <b>Choisir un modèle</b> : le catalogue constructeurs (Dell, HPE, Cisco, Juniper,
                Fortinet, Palo Alto, Nutanix, Aruba, Ubiquiti, Synology…) renseigne d'un clic la
                hauteur en U et la puissance.
              </>,
              <>
                <b>Implanter</b> : dans le module Baies, glissez un équipement à l'emplacement
                voulu. Les chevauchements et les débordements sont refusés.
              </>,
              <>
                <b>Suivre</b> : garantie, responsable, statut (en service, en panne, en
                maintenance, en stock) et consommation totale par baie.
              </>,
              <>
                À la voix : « implante SRV-APP-01 dans la baie A1 », « combien de U libres dans
                la baie A1 ? », « retire PDU-B de la baie ».
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('inventory')}>Inventaire</Btn>
            <Btn onClick={() => openIn('racks')}>Baies</Btn>
          </div>
        </>
      ),
    },
    {
      id: 'catalogue',
      title: 'Tenir le catalogue à jour',
      keywords: 'catalogue mise a jour paquets packs icones types nouvelles technologies extension constructeurs gpon olt ont onu ftth ftto optique splitter coupleur odf nid adva nokia huawei calix adtran pon',
      body: (
        <>
          <P>
            Les types d'équipements ne sont pas figés dans le code : ils viennent de paquets que
            l'on ajoute sans recompiler l'application.
          </P>
          <Note>
            <b>Accès optique (GPON / FTTH)</b> — le lot livré apporte l'<b>OLT</b> (tête de
            réseau), l'<b>ONT / ONU</b> (terminaison client), le <b>coupleur optique</b>, le{' '}
            <b>tiroir optique / ODF</b> et la <b>démarcation opérateur (NID)</b>. Les mêmes
            boîtes décrivent la desserte FTTH d'un opérateur et le GPON de campus (FTTO) : c'est
            la couche où on les pose qui dit de quoi il s'agit. Le constructeur, lui, se
            renseigne dans le champ <i>Matériel</i> — ADVA, Nokia, Huawei, Calix, Adtran et DZS y
            sont reconnus, avec leurs gammes. Deux protections PON (types B et C) complètent la
            base de haute disponibilité pour les OLT redondés.
          </Note>
          <List
            items={[
              <>
                <b>Depuis l'application</b> : le panneau <i>Catalogue</i> accepte un paquet JSON
                collé ou déposé, et le conserve dans le navigateur.
              </>,
              <>
                <b>Par fichier</b> : déposez un paquet dans <code>public/catalog/</code> et
                référencez-le dans <code>public/catalog/index.json</code>.
              </>,
              <>
                <b>Depuis une source distante</b> : indiquez une URL, l'application ira y chercher
                les paquets au démarrage.
              </>,
              <>
                Un paquet décrit des types (identifiant, libellé, famille, icône, couleur,
                synonymes) et, si besoin, des modèles constructeurs.
              </>,
            ]}
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <Btn onClick={() => openIn('diagram', () => setPanel('catalog'))}>
              Ouvrir le catalogue
            </Btn>
          </div>
        </>
      ),
    },
    {
      id: 'raccourcis',
      title: 'Raccourcis clavier',
      keywords: 'raccourcis clavier touches souris zoom molette ctrl suppr echap',
      body: (
        <>
          <Shortcuts
            rows={[
              ['Ctrl + K', 'Recherche universelle : équipements, types, actions'],
              ['Ctrl + I', 'Import rapide (texte, liste de liaisons)'],
              ['Ctrl + Z', 'Annuler'],
              ['Ctrl + Maj + Z', 'Rétablir'],
              ['Ctrl + D', 'Dupliquer la sélection'],
              ['Ctrl + Maj + D', 'Dupliquer en série (plusieurs copies renommées)'],
              ['Alt + glisser', 'Emporter une copie, laisser l’original en place'],
              ['Ctrl + C / X / V', 'Copier, couper, coller — d’une page ou d’un document à l’autre'],
              ['L', 'Mode liaison : cliquer les deux extrémités'],
              ['N', 'Poser une note sur le plan'],
              ['Ctrl + A', 'Tout sélectionner'],
              ['Flèches', 'Déplacer la sélection (Alt : au pixel, Maj : cinq pas)'],
              ['Maj + glisser', 'Sélection au lasso sur le fond du plan'],
              ['Ctrl + Maj + F', 'Mettre la sélection au premier plan'],
              ['Ctrl + Maj + B', 'Mettre la sélection à l’arrière-plan'],
              ['] / [', 'Avancer / reculer la sélection d’un cran'],
              ['Suppr', 'Supprimer la sélection'],
              ['Échap', 'Quitter le mode courant, fermer les fenêtres'],
            ]}
          />
          <P>
            À la souris : molette pour zoomer, glisser le fond pour déplacer la vue, glisser dans
            le vide pour un rectangle de sélection, double-clic sur un cadre de groupe pour le
            replier, et sur une liaison sélectionnée : glisser le trait pour poser un point de
            passage, glisser un carré vert pour choisir où elle se branche.
          </P>
        </>
      ),
    },
    {
      id: 'depannage',
      title: 'Dépannage',
      keywords: 'depannage probleme panne micro erreur schema perdu sauvegarde firefox https localhost stockage',
      body: (
        <>
          <List
            items={[
              <>
                <b>Le micro ne démarre pas</b> : la dictée demande Chrome ou Edge, une page servie
                en HTTPS ou depuis <code>localhost</code>, et l'autorisation micro du navigateur
                (icône dans la barre d'adresse). Sans micro, les commandes tapées font tout.
              </>,
              <>
                <b>La dictée comprend mal</b> : marquez une pause en fin de phrase, épelez les
                sigles, vérifiez que la langue du navigateur est le français. Le panneau propose
                les commandes proches quand il hésite.
              </>,
              <>
                <b>« Je ne sais pas de quel équipement vous parlez »</b> : « le », « la », « les »
                reprennent le dernier équipement dont vous avez parlé, à défaut la sélection.
                Nommez-le une fois, ou sélectionnez-le.
              </>,
              <>
                <b>Les commandes ne partent plus</b> : une dictée est peut-être ouverte — le
                panneau l'indique. Dites « fin de dictée ».
              </>,
              <>
                <b>Un schéma disparu</b> : il vit dans le stockage local du navigateur — une
                navigation privée, un nettoyage des données de site ou un autre navigateur ne le
                verra pas. Exportez le JSON pour le mettre à l'abri.
              </>,
              <>
                <b>Un export tronqué</b> : l'export reprend ce qui est affiché. Repassez en détail
                complet et dépliez les groupes si vous voulez tout voir.
              </>,
              <>
                <b>Un import draw.io pauvre</b> : les formes sans libellé explicite tombent en
                équipement générique ; renommez-les côté draw.io ou corrigez le type après
                l'import (« change SW-01 en switch cœur »).
              </>,
            ]}
          />
        </>
      ),
    },
  ]

  // Recherche sans accents : « decouverte » doit trouver « Découverte ».
  const fold = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
  const needle = fold(query.trim())
  const visible = needle
    ? sections.filter((section) => fold(`${section.title} ${section.keywords ?? ''}`).includes(needle))
    : sections

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden bg-slate-50">
      <aside className="hidden w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r border-slate-200 bg-white p-3 lg:flex">
        <p className="pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Guide
        </p>
        {sections.map((section) => (
          <a
            key={section.id}
            href={`#guide-${section.id}`}
            className="rounded-lg px-2 py-1.5 text-[13px] text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            {section.title}
          </a>
        ))}
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-5 px-5 py-6">
          <header className="flex flex-col gap-2">
            <h1 className="flex items-baseline gap-2 text-[20px] font-semibold text-slate-900">
              Guide d'utilisation de NetSchema
              <span className="text-[12px] font-medium text-slate-500">version {APP_VERSION}</span>
            </h1>
            <p className="text-[13px] leading-relaxed text-slate-600">
              Comment dessiner, documenter et contrôler une infrastructure : les gestes, les
              commandes vocales, les imports et les points de vigilance.
            </p>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher dans le guide (voix, baies, export, OSI…)"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </header>

          {visible.length === 0 && (
            <p className="rounded-lg bg-white px-3 py-2 text-[13px] text-slate-500 ring-1 ring-slate-200">
              Aucune section ne correspond à « {query} ».
            </p>
          )}

          {visible.map((section) => (
            <section
              key={section.id}
              id={`guide-${section.id}`}
              className="flex scroll-mt-4 flex-col gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
            >
              <h2 className="text-[15px] font-semibold text-slate-900">{section.title}</h2>
              {section.body}
            </section>
          ))}

          <p className="pb-6 text-[12px] text-slate-500">
            Une question sans réponse ici ? Le fichier <code>README.md</code> du dépôt détaille
            l'installation, le collecteur réseau et le format des paquets de catalogue.
          </p>
        </div>
      </div>
    </div>
  )
}
