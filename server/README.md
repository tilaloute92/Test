# Serveur d'authentification — Suivi Infra & Réseau

Petit service Express qui vérifie les connexions (compte local, Active Directory/LDAP, ou finalisation du SSO Microsoft) et ouvre une session sécurisée (cookie signé, non lisible par le JavaScript de la page). C'est ce service, et lui seul, qui décide si quelqu'un est réellement connecté — le navigateur ne peut pas se l'auto-attribuer.

Ce service est **optionnel** : sans lui, l'application continue de fonctionner normalement en mode 100% statique, avec le SSO Microsoft (géré uniquement côté navigateur) comme unique option de connexion automatique. Il devient nécessaire dès que vous voulez du login/mot de passe local et/ou de l'authentification LDAP.

## Démarrage (développement)

```bash
cd server
npm install
cp .env.example .env
# Éditez .env : au minimum JWT_SECRET (voir les commentaires dans le fichier),
# et mettez COOKIE_SECURE=false puisqu'il n'y a pas de HTTPS en local.
npm run create-user -- admin MotDePasseSolide123 "Administrateur"
npm start
```

Le service écoute sur `http://127.0.0.1:4000` (port configurable). Lancez ensuite le frontend (`npm run dev` à la racine du dépôt) : il détecte automatiquement le backend et affiche les options de connexion locale/LDAP dans l'onglet Paramètres et sur l'écran de connexion.

## Programme du jour par mail

Le service peut envoyer à chaque membre de l'équipe son programme de la journée : ses
créneaux du matin et de l'après-midi, et ses tâches ouvertes. C'est un message du **matin**,
qui annonce ce qui est prévu — il ne contient aucun temps saisi, qui n'existe pas encore
quand il part.

Le service ne délivre rien lui-même : il remet le message à un **relais SMTP** (Exchange,
Microsoft 365, relais interne). Configurez `SMTP_HOST`, `SMTP_FROM` et, si le relais l'exige,
`SMTP_USER` / `SMTP_PASS` dans `.env` — voir `.env.example` pour le détail commenté. Sans
`SMTP_HOST` ni `SMTP_FROM`, la fonction est simplement annoncée indisponible dans
l'application et rien d'autre ne change.

Chaque personne doit avoir une **adresse mail** renseignée dans l'onglet Équipe ; sans
adresse, elle est signalée comme telle et ne reçoit rien — ce n'est pas une erreur.

L'envoi se déclenche à la main depuis l'onglet **Activité du jour** (bouton « Programme par
mail », avec aperçu du message avant envoi et résultat détaillé destinataire par
destinataire). Pour un envoi automatique quotidien, renseignez `DAILY_MAIL_AT` (format
`HH:MM`, heure du serveur). Si le service est arrêté à l'heure dite, l'envoi part au
redémarrage le même jour plutôt que d'être sauté, et jamais deux fois dans la journée.

## Seuil de présence du service

`config.json`, clé `service.seuilPresence` (0 → 1, 0,5 par défaut). Lu par
`GET /api/data/service-config`, ouvert à toute session parce que l'alerte doit s'afficher
pour tout le monde ; écrit par `PUT /api/data/service-config`, **réservé à
l'administrateur** — abaisser le seuil ferait taire l'alerte pour toute l'équipe.

Côté serveur et non dans le navigateur : rangé dans le stockage local, chacun aurait le
sien, et deux personnes regardant le même planning n'y verraient pas la même alerte. En
mode autonome la valeur d'origine s'applique et le réglage est annoncé indisponible.

## Météo de la semaine votée, anonymement

Chaque membre dépose une voix (ensoleillé, éclaircies, nuageux, orageux) depuis « Ma
journée », du jeudi matin au vendredi à l'heure de clôture — `config.json`, clé
`service.meteoCloture` (heure pleine, 15 par défaut, modifiable dans Paramètres par
l'administrateur). Routes : `GET/POST/PATCH /api/data/meteo/:semaine`, la semaine étant
la date du **lundi**.

L'anonymat tient à la façon dont c'est rangé, pas à une promesse d'interface :

- `data/meteo-votes.json` ne porte **aucune identité** : semaine, niveau, mot éventuel, et
  un identifiant aléatoire sans rapport avec la personne ;
- `data/meteo-jetons.json` ne porte **aucune voix** : l'empreinte HMAC-SHA256 de
  l'identifiant de session, de la semaine et du secret du serveur. Elle suffit à refuser
  un second vote, elle ne se retourne pas en identifiant ;
- ni horodatage, ni ordre d'arrivée : les deux listes sont remélangées à chaque écriture,
  faute de quoi, à cinq, la première voix du jeudi matin s'attribuerait toute seule.

Conséquence assumée : le serveur ne sait pas quelle voix est la vôtre, donc **seul le
navigateur qui l'a déposée** peut la modifier (il conserve l'identifiant remis au dépôt).
Changer de poste, ou effacer son stockage local, coûte cette possibilité — l'interface le
dit au lieu de laisser croire à un bogue.

Le rapport de réunion affiche la météo votée **à côté** du score calculé, jamais à la
place : l'écart entre les deux est l'information la plus utile des deux. En dessous de
trois voix, ou tant que le vote est ouvert, c'est le score calculé qui est affiché, avec
la raison écrite noir sur blanc. Les voix de plus de 53 semaines sont effacées.

Ces voix ne sont volontairement **pas** une collection partagée : l'instantané
`GET /api/data/` part à tout le monde et se retrouve dans les sauvegardes du navigateur.

## Modifier un champ, le vider : `null` veut dire « retire-le »

Un `PATCH` sur une tâche, une fiche d'équipe, une initiative FDR ou un COPIL applique les
champs reçus et **supprime ceux reçus à `null`** (voir `appliquerPatch` dans
`businessData.js`). Le navigateur ne peut pas dire « vide ce champ » autrement :
`JSON.stringify({ dueDate: undefined })` produit `{}` — la modification partait amputée, le
serveur ne voyait rien à changer et renvoyait l'ancienne valeur. Effacer une échéance, un
projet ou un demandeur semblait alors marcher, jusqu'au rechargement.

Cela ne vaut pas pour `PUT /api/data/service-config`, qui n'est pas la modification d'un
enregistrement mais un réglage par champs nommés : un champ absent n'y est pas touché, et
un `null` y est une valeur invalide, refusée.

## Demandes et créneaux horaires des tâches

Deux champs facultatifs de plus sur une tâche, stockés tels quels dans
`data/business-tasks.json` : `demandeur` (texte libre, pour les tâches de nature
`Demande`) et `creneaux`, une liste de `{ id, memberId, date, debut (décimal), duree }`.

Le serveur ne les interprète pas : ce sont des créneaux PRÉVISIONNELS, et c'est le
navigateur qui propose de les valider — une validation produit une saisie de temps
ordinaire (`POST /api/data/time-entries`), avec la durée du créneau et son heure de début.
Rien n'est généré automatiquement, ici non plus : une intervention prévue n'est pas une
intervention faite.

## Créneaux récurrents

`config.json`, clé `service.recurrences` — une liste de `{ id, libelle, jour (1–5), debut
(décimal : 14,5 = 14:30), duree (heures), participants (liste d'identifiants ou null pour
toute l'équipe) }`. Lue par `GET /api/data/service-config`, écrite par `PUT`, **réservé à
l'administrateur**. Liste absente = la réunion d'équipe du vendredi 14:00 → 16:00 ; liste
vide = aucun créneau, et elle le reste (on ne repeuple pas ce qui a été supprimé).

C'est une RÈGLE, pas un enregistrement : rien n'est écrit chaque semaine, les heures sont
déduites à l'affichage (voir `src/lib/recurrences.ts`). Donc pas de doublon à nettoyer,
pas de rattrapage sur les semaines passées — mais, en contrepartie, changer l'horaire
change aussi ce qu'affichent les semaines déjà écoulées, ce que la page Paramètres
annonce.

Ces heures s'ajoutent aux heures saisies dans Activité du jour, Ma journée et le rapport
de réunion. Un créneau ne compte pas pour une personne déclarée absente sur la
demi-journée, ni pour un jour à venir — un créneau qui n'a pas encore eu lieu n'est pas du
temps passé.

Il compte **les tranches d'une heure qu'il occupe**, et non sa durée exacte : un point
déclaré de 14:30 à 16:00 occupe les tranches de 14 h et de 15 h, il compte donc 2 h. La
réunion d'équipe, de 14:00 à 16:00, tient exactement dans ces deux tranches. Deux règles
ont été écartées en chemin — le tout ou rien (une saisie sur l'une des heures faisait
sauter le créneau entier, ce qui faisait disparaître la réunion du vendredi sans rien
dire) et le prorata (durée moins le temps déjà saisi, exact à la minute mais une réunion
d'1 h 30 finissait comptée 1 h). L'interface affiche le créneau dans tous les cas, avec ce
qu'il compte, la durée réelle quand elle diffère, et les saisies faites en parallèle.

## Journal d'avancement

Une huitième collection partagée, `journalEntries` (fichier `data/business-journalEntries.json`),
porte le fil de chaque tâche : les notes écrites à la main et les changements enregistrés
automatiquement par le navigateur (statut, priorité, échéance, assignation).

Le serveur **enregistre ce qu'on lui donne** plutôt que de recalculer les entrées
automatiques à partir du `PATCH` de la tâche : les recalculer imposerait de dupliquer la
logique de comparaison, et l'entrée porterait un autre identifiant que celui que le
navigateur affiche déjà — il faudrait alors réconcilier. Une entrée rattachée à une tâche
inconnue est refusée : elle ne serait jamais lue.

Pas de contrôle de concurrence sur cette collection : une entrée s'ajoute, elle n'est jamais
réécrite par quelqu'un d'autre. Deux personnes qui commentent en même temps produisent deux
entrées — exactement ce qu'on veut, contrairement à une tâche où la seconde écriture
écraserait la première. Seules les notes sont modifiables (`PATCH /api/data/journal-entries/:id`) ;
une entrée automatique est un fait, pas un avis.

Deux durées de rétention, parce que ces données n'ont pas la même utilité dans le temps :
**90 jours** pour les tâches terminées et leurs saisies de temps, **10 jours** pour les
absences, qui sont des données personnelles sans usage une fois la date passée. Voir
`src/retention.js`.

C'était 400 jours — treize mois — tant que l'historique de charge se lisait directement dans
les saisies : les purger vidait le graphique à mesure, 440 h saisies tombant à 40 h sur six
mois. Le **relevé mensuel** (`src/chargeArchive.js`) a cassé ce lien, et la durée est
redescendue à 90 jours. Ce qu'elle coûte toujours : le détail. Passé ce délai, on ne rouvre
plus une tâche close et les heures d'un mois ancien ne se relisent plus tâche par tâche.

Une exception de plus depuis cette bascule : **une tâche close dont le projet a encore au
moins une tâche ouverte n'est pas purgée**. Les heures consommées d'un projet se recomptent
depuis ses tâches ; les purger ferait baisser le total et éteindrait l'alerte de budget
dépassé. À 400 jours le cas était marginal, à 90 jours il concernerait presque tous les
projets.

Le fil part avec sa tâche, à la suppression comme à la purge. En revanche, **une tâche
terminée qui porte au moins une note n'est jamais purgée** : quelqu'un a
pris la peine de l'expliquer, et c'est six mois plus tard qu'on y revient. Les entrées
automatiques ne comptent pas — toute tâche en a, et plus rien ne serait jamais purgé.

## Rapport de réunion par mail

Le même relais SMTP sert à envoyer le **rapport de réunion** préparé dans l'onglet Rapport
(bouton « Envoyer par mail… »). Un seul message, à tous les destinataires en copie visible :
contrairement au programme du jour, qui est personnel et part donc en autant de messages que
de personnes, le rapport est le même pour tout le monde et les destinataires ont intérêt à
savoir qui d'autre l'a reçu.

Le corps du message et le fichier joint sont rendus par **la même fonction**
(`corpsDocument` dans `reunionReport.js`) : mêmes sections, mêmes couleurs, même grille.
Seuls le mot d'introduction et la dernière ligne diffèrent. Le corps est compacté (on
retire l'indentation, jamais le texte) parce que Gmail tronque un message au-delà
d'environ 102 ko, et que le rapport complet en pèse déjà 67 avec cinq personnes

Le navigateur envoie au serveur des **chiffres et des libellés déjà calculés**, jamais du
HTML (voir `src/lib/reunionPayload.ts` côté application et `src/mail/reunionReport.js` ici) :
c'est le serveur qui met en page et qui échappe le contenu. Refaire le calcul côté serveur
imposerait de maintenir deux fois la même logique métier, et un rapport envoyé qui ne dit pas
la même chose que l'écran serait pire que pas de rapport du tout.

Deux sections du rapport viennent du **plan annuel** (voir plus bas) : « Où en est l'année »,
présente dans tous les envois dès qu'un plan existe, et un « Bilan — <période> » par période
close, les vendredis de clôture. Elles arrivent dans le payload sous `annee` et `clotures`,
déjà rédigées côté navigateur — le serveur ne décide ni de la période, ni de ce qui est hors
cible. Un **ancien envoi rejoué** (rendu d'un document conservé dans l'historique) n'a ni
l'un ni l'autre : les deux sections sont alors simplement absentes, et la numérotation suit,
puisqu'elle voyage elle aussi dans le payload. Même règle que partout ailleurs : un comptage
qui n'existe pas s'écrit **« non relevé »**, jamais zéro.

Routes (toutes derrière une session, voir `src/routes/mail.js`) :

| Route | Rôle |
|---|---|
| `GET /api/mail/rapport-reunion/config` | destinataires extérieurs enregistrés, trace du dernier envoi |
| `PUT /api/mail/rapport-reunion/config` | modifie cette liste — **administrateur uniquement** : ajouter une adresse, c'est décider qui reçoit l'activité de l'équipe |
| `POST /api/mail/rapport-reunion/apercu` | qui serait joignable, sans rien envoyer |
| `POST /api/mail/rapport-reunion/document` | le document complet en HTML (bouton « Télécharger ») |
| `POST /api/mail/rapport-reunion` | l'envoi |
| `GET /api/mail/rapport-reunion/envois` | historique (30 derniers) |
| `GET /api/mail/rapport-reunion/envois/:id` | le document **tel qu'il est parti** |

Les envois sont conservés dans `data/config.json`, document compris : un rapport se
recalcule, un envoi non — c'est la seule trace de ce qu'on avait annoncé en octobre quand on
le relit en novembre. Les trente derniers sont gardés, au-delà les plus anciens sont oubliés.

Déclenchement **à la demande uniquement** : il n'y a pas d'équivalent de `DAILY_MAIL_AT` pour
le rapport de réunion. Rien ne part sans un clic, après relecture et choix des destinataires.

## Points d'ordre du jour écrits à la main

Collection `pointsReunion` (`data/equipes/<id>/business-pointsReunion.json`), un
enregistrement par point :

```json
{ "id": "pr…", "semaine": "2026-12-07", "texte": "Commander les switchs de secours",
  "auteur": "K. Belkacem", "creeLe": "2026-12-09T08:12:00Z", "reporteDe": "2026-11-30" }
```

`semaine` est le LUNDI de la semaine de réunion : un point sert une séance. Reporter un
point, c'est en créer un sur la semaine suivante avec `reporteDe` et retirer celui-ci —
d'où la mention « reporté » à l'affichage, et le fait qu'un report répété se voie.

| Route | Ce qu'elle fait |
|---|---|
| `POST /api/data/points-reunion` | Inscrit un point. |
| `PATCH /api/data/points-reunion/:id` | Réécrit son texte. |
| `DELETE /api/data/points-reunion/:id` | Le retire. |

Le rapport les ajoute **à la suite** des points déduits (voir `numeroterSections` et
`computeMeetingReport`), avec le nom de leur auteur au lieu d'une origine de calcul.

## Groupe Teams et personnes écartées

Deux collections d'équipe, écrites par le navigateur comme les autres.

`groupeTeams` (`data/equipes/<id>/business-groupeTeams.json`) ne contient **au plus un
enregistrement** — une équipe est rattachée à un groupe, ou à aucun :

```json
[{ "id": "groupe-teams", "groupId": "4f2c8a11-…", "nom": "Infra & Réseau",
   "verifieLe": "2026-12-15T09:12:00Z", "verifiePar": "A. Virgo" }]
```

C'est une donnée d'**équipe** et non un réglage de navigateur, contrairement au locataire et
à l'application Entra : si chacun saisissait son groupe, la liste des plans Planner ne serait
pas la même d'un poste à l'autre — exactement le défaut que le rattachement corrige.

`membresExclus` (`business-membresExclus.json`) retient les personnes du groupe que l'équipe
a retirées, pour que la lecture suivante du groupe ne les repropose pas :

```json
[{ "id": "mx…", "entraId": "…", "email": "p.durand@exemple.fr", "nom": "P. Durand",
   "retireLe": "2026-11-12T16:40:00Z", "retirePar": "A. Virgo" }]
```

Un enregistrement y est ajouté **automatiquement** quand on retire un membre qui porte un
identifiant Entra ou une adresse, et seulement si l'équipe est rattachée à un groupe. Le
retirer de cette liste (« Réintégrer ») suffit à reproposer la personne.

| Route | Ce qu'elle fait |
|---|---|
| `PUT /api/data/groupe-teams` | Rattache l'équipe (remplace le rattachement existant). |
| `DELETE /api/data/groupe-teams` | Détache l'équipe. Les exclusions subsistent. |
| `POST /api/data/membres-exclus` | Écarte une personne. |
| `DELETE /api/data/membres-exclus/:id` | La réintègre. |

Le serveur ne parle **jamais** à Microsoft Graph : tous les appels partent du navigateur avec
le jeton délégué de la personne connectée. Le serveur ne stocke donc ni jeton, ni secret
d'application.

## Perspectives et plan annuel

Deux collections d'équipe de plus, écrites par le navigateur.

`perspectives` (`business-perspectives.json`), **un enregistrement par période close** :

```json
[{ "id": "pp-2026-T4", "periodeId": "2026-T4", "perspectives": "Fin de la refonte Wi-Fi…",
   "etat": "arrete", "auteur": "A. Virgo", "modifieLe": "…", "arreteLe": "…" }]
```

`plansAnnuels` (`business-plansAnnuels.json`), **un par année**, envoyé en entier à chaque
modification — objectifs et indicateurs sont peu nombreux et toujours modifiés depuis le
même écran ; une route par sous-objet n'ouvrirait que la porte aux écritures partielles
incohérentes.

| Route | Ce qu'elle fait |
|---|---|
| `PUT /api/data/perspectives/:periodeId` | Écrit les perspectives d'une période. |
| `DELETE /api/data/perspectives/:periodeId` | Les retire. |
| `PUT /api/data/plans-annuels/:annee` | Écrit le plan de l'année (année validée côté serveur). |

**Les chiffres du bilan ne sont jamais stockés** : ils se recalculent à partir des saisies et
du relevé mensuel (voir `src/lib/bilan.ts` côté navigateur). Les figer à côté du texte
reviendrait à garder deux vérités, dont l'une vieillit mal.

## Relevé mensuel de la charge

`data/equipes/<id>/charge-archive.json`, une ligne par mois clos :

```json
{ "mois": "2026-10", "heures": { "Projet": 67, "Incident": 41, "MCO": 65, "Demande": 1.5 },
  "heuresSansTache": 24, "total": 198.5, "capacite": 737, "partiel": false, "arreteLe": "2026-11-06T10:54:12Z",
  "compteurs": { "terminees": { "Projet": 9, "Incident": 12, "MCO": 7, "Demande": 3 },
                 "echeancesTenues": 24, "echeancesAvecDate": 31, "incidentsCritiques": 3 } }
```

`compteurs` a été **ajouté après coup**, pour le bilan trimestriel et annuel : les heures
seules ne disent ni combien de tâches ont abouti, ni si les échéances ont été tenues. Il ne
peut pas être reconstitué pour les mois déjà archivés — un relevé pris avant son existence
n'en porte pas, et le bilan écrit alors « non relevé » plutôt que zéro. Hors de la fenêtre
de conservation, ces compteurs ne sont JAMAIS recalculés sur les tâches restantes : les
tâches du mois ont été purgées, et les compter donnerait « 0 tâche terminée » pour un mois
où l'équipe en a terminé trente.

À quoi ça sert : l'historique de charge se calcule sur les saisies de temps, qui partent
avec leur tâche à la purge. Sans relevé, raccourcir la conservation vide le graphique par
la gauche et affiche un effondrement de la charge qui n'a jamais eu lieu. Le relevé casse
ce lien — la durée de conservation redevient un choix d'organisation.

Trois règles, dans `src/chargeArchive.js` :

1. **Le relevé passe AVANT la purge**, dans le même tour du planificateur (toutes les
   heures). L'inverse archiverait ce qui reste.
2. **Un mois archivé n'est jamais recalculé.** Son relevé a été pris quand les données
   étaient complètes ; le refaire après une purge le ferait rétrécir.
3. **Un mois sans la moindre saisie n'est pas archivé.** Un zéro gelé empêcherait une
   saisie faite en retard de compter.

`partiel: true` marque un mois rattrapé après coup — serveur arrêté plusieurs mois — dont
une partie des saisies avait déjà pu être purgée : le chiffre est un plancher, et
l'application l'écrit à côté du mois plutôt que de le présenter comme les autres.

Le relevé voyage dans l'instantané (`chargeArchive`) et l'écrire incrémente la version,
sans quoi les navigateurs ne verraient le nouveau mois qu'à la prochaine modification.

## Référent du jour

Le tour de garde : une personne par jour prend ce qui arrive. Collection `referents`
(fichier `data/equipes/<id>/business-referents.json`), une entrée par journée :

```json
{ "id": "rj…", "date": "2026-10-26", "memberId": "m1" }
```

| Route | Ce qu'elle fait |
|---|---|
| `PUT /api/data/referents/:date` | Désigne (corps `{ "memberId": "…" }`). **La date est la clé** : la désignation précédente est remplacée, jamais doublée. |
| `DELETE /api/data/referents/:date` | Retire le référent de ce jour. |

Le serveur **ne vérifie pas** que la personne est disponible ce jour-là, et c'est
délibéré : l'absence peut être déclarée après coup, et refuser ici ferait disparaître la
désignation sans que personne ne le voie. La règle est appliquée là où on la lit —
l'écran du planning ne propose que les personnes disponibles, et le jour désigné devenu
intenable passe en rouge, dans l'application comme dans le rapport (voir
`src/lib/referents.ts`).

Le mail du programme du jour porte la mention « vous êtes référent » dans son **objet** :
c'est ce qu'on lit sur un téléphone sans ouvrir le message.

## Compteur de tickets GLPI

Le serveur interroge GLPI et sert un relevé mis en cache ; le navigateur ne parle jamais
à GLPI. Deux raisons, l'une et l'autre rédhibitoires : GLPI ne renvoie pas d'en-têtes
CORS, et le jeton du compte de service finirait dans le stockage local de chaque poste.

Configuration **par équipe**, dans `data/equipes/<id>/glpi.json` — mêmes protections de
fichier que le reste du dossier de données, car **ce fichier contient deux jetons** :

```json
{
  "actif": true,
  "url": "https://glpi.exemple.fr/apirest.php",
  "appToken": "…",            // jamais renvoyé au navigateur
  "userToken": "…",           // jamais renvoyé au navigateur
  "criteres": [],              // critères repris d'une recherche GLPI
  "champStatut": 12,
  "champTechnicien": 5,
  "intervalleMinutes": 5,
  "correspondances": { "jdupont": "j.dupont" }
}
```

Éprouvé contre **GLPI 10.0.x** (`apirest.php`). Côté GLPI : *Configuration → Générale →
API* — activer l'API REST, **autoriser la connexion par jeton externe** (sans quoi
`initSession` est refusé), créer un client API → `App-Token`, restreindre sa plage d'IP.
Puis un compte de service en lecture seule dont les *Clés d'accès distantes* fournissent
le `user_token`. Le compteur ne voit que ce que le profil de ce compte autorise.

Les numéros de champ `12` (statut) et `5` (technicien attribué) sont les valeurs usuelles
de GLPI 10, mais ils dépendent de la version et des plugins — et un numéro faux ne lève
aucune erreur, il compte simplement autre chose. `POST /api/glpi/champs` les **relève sur
l'instance** (via `listSearchOptions/Ticket`) en cherchant la colonne plutôt que le
numéro : `status` sur `glpi_tickets`, et le champ dont la clé de liaison est
`users_id_assign`. C'est ce que fait le bouton « Lire les numéros dans GLPI ».

Routes (`/api/glpi`, session requise ; le réglage exige d'être référent de l'équipe) :

| Route | Qui | Ce qu'elle fait |
|---|---|---|
| `GET /tickets` | membre | Le relevé : total, répartition par état, nombre personnel, date du relevé, erreur éventuelle. |
| `GET /config` · `PUT /config` | référent | Le raccordement, jetons masqués en lecture (`appTokenSet`, `userTokenSet`). |
| `POST /test` | référent | Essai immédiat avec les valeurs saisies, **sans les enregistrer**. |
| `POST /champs` | référent | Relève les numéros de champ sur l'instance (`listSearchOptions/Ticket`). |
| `POST /criteres-depuis-url` | référent | Extrait les critères d'une URL de recherche GLPI collée. |
| `GET /historique` | référent | Les relevés quotidiens archivés (`glpi-historique.json`, 400 jours). |

Un relevé = `initSession` → une recherche `range=0-0` par état (aucun ticket n'est
transféré, seulement `totalcount`) → `killSession`. Le cas `ERROR_RANGE_EXCEED_TOTAL`,
que GLPI renvoie en 400 lorsqu'il n'y a **aucun** résultat, est traité comme un zéro :
sans cela, une file vide s'afficherait comme une panne.

En cas d'échec, le dernier relevé réussi est conservé et daté ; le serveur ne renvoie
jamais `0` pour dire « je ne sais pas ».

## Déploiement en production

Voir [`../DEPLOYMENT.md`](../DEPLOYMENT.md), section "Service Windows + authentification" : ce service tourne en tâche de fond (Windows Service via NSSM) et IIS lui relaie les appels `/api/*`, tout en continuant de servir le reste de l'application en HTTPS.

## Ce que fait — et ne fait pas — ce service

- Il **vérifie des identifiants** (local, LDAP) et **valide un jeton SSO** Microsoft déjà obtenu côté navigateur, puis émet une session.
- Il **ne stocke aucun mot de passe en clair** : les comptes locaux sont hachés (bcrypt) ; pour LDAP, le mot de passe n'est jamais conservé, seulement transmis le temps de la vérification ("bind" LDAP).
- Il **stocke les données métier** de l'équipe (membres, tâches, planning, temps saisi, absences, feuille de route, COPIL) dans `data/business-*.json` : en mode client/serveur, c'est lui la source de vérité, pas le navigateur (voir `src/businessData.js`).
- Il **envoie le programme du jour** par mail si un relais SMTP est configuré (voir plus haut).

## Multi-équipe

Une installation sert plusieurs équipes, cloisonnées les unes des autres.

**Où vivent les données.** `data/equipes/<id>/` — un dossier par équipe, contenant ses huit
collections métier, sa méta (version, mise en service), ses règles de service, ses votes
météo, sa configuration de rapport et son état d'envoi. Restent à la racine de `data/` :
les comptes (`users.json`), la configuration commune (`config.json` : SMTP, LDAP,
administrateurs de plateforme, référents), le registre des équipes (`equipes.json`) et la
table d'appartenance (`appartenances.json`).

**Comment le cloisonnement tient.** Les 27 fonctions de `businessData.js` prennent
l'identifiant d'équipe en premier argument, SANS valeur par défaut : un oubli lève une
erreur au premier accès au lieu de servir en silence les données d'une autre équipe. Ce
choix a déjà payé — il a attrapé deux appels manqués pendant le portage même. L'identifiant
vient du middleware `auth/equipeCourante.js`, qui le tire de la session et de nulle part
ailleurs ; la seule exception est l'en-tête `X-Equipe`, honoré pour le seul administrateur
de plateforme et ignoré pour tous les autres.

**Qui appartient à quoi.** Deux sources, dans cet ordre : la correspondance
« groupe LDAP → équipe » (relue à chaque connexion, elle fait autorité) et la table
`appartenances.json` tenue à la main. Conséquence : un déplacement dans la table prend
effet à la requête suivante, un déplacement dans l'annuaire à la prochaine connexion —
rafraîchir les groupes à chaque requête voudrait dire interroger le LDAP des dizaines de
fois par minute.

**Les rôles.** `requireAdmin` / `requirePlateforme` (même garde) pour ce qui touche la
plateforme ; `requireReferent` pour les réglages d'une équipe, accordé au référent déclaré
dans `config.json` (clé `referents`) comme à l'administrateur de plateforme.

**En mémoire.** Huit espaces d'équipe au plus, chargés à la demande, les moins récemment
servis relâchés. Relâcher est sans risque : toute écriture est sur le disque avant de
rendre la main.

**Migration.** Au premier démarrage, les fichiers `data/business-*.json` de l'ancienne
disposition sont DÉPLACÉS dans `data/equipes/equipe-1/`. Tant qu'il n'existe qu'une équipe,
les comptes locaux sans affectation y sont rattachés à chaque démarrage — sans quoi la
création de la deuxième équipe mettrait tout le monde dehors d'un coup.
