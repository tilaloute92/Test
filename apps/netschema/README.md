# NetSchema — schémas d'infrastructure réseau semi-automatisés

Application web autonome pour dessiner des schémas d'infrastructure réseau : on décrit les
équipements et leurs liaisons, le **placement automatique** construit le schéma par couches,
puis on ajuste à la main ce qui doit l'être. Le résultat s'exporte en **SVG**, en **PNG**, en
**page interactive autonome**, en **draw.io** et en **dossier technique imprimable**.

L'application est construite autour des pratiques des **infrastructures haute disponibilité** :
grappes actif/passif et actif/actif, VRRP/HSRP, MLAG et agrégats LACP, témoin de quorum,
double attachement, double adduction opérateur, site de secours, double chaîne électrique.
Elle sait non seulement les représenter, mais aussi **analyser le schéma** et signaler les
points de défaillance uniques.

L'application tient six modules sur la même base de données : le **schéma**, l'**inventaire**
du parc, l'**implantation en baies**, la **matrice de flux**, la **découverte réseau** et le
**dossier** (complétude, dossier technique, comparaison de versions) — auxquels s'ajoutent les
**commandes vocales** et un **guide intégré**. Un serveur posé dans une baie est le même objet
que celui câblé sur le schéma, listé à l'inventaire et cité dans la matrice de flux.

Le catalogue d'équipements couvre l'état de l'art 2026 — SD-WAN et SASE/SSE, fabric
spine-leaf VXLAN/EVPN, Wi-Fi 7 et **contrôleurs Wi-Fi**, 5G, SAN Fibre Channel, hyperconvergé
(Nutanix, VxRail, SimpliVity), Kubernetes et serverless, serveurs GPU, pile Zero Trust (ZTNA,
WAF, EDR/XDR, SIEM/SOAR, PAM, HSM), **voix sur IP**, brassage et accès hors bande,
OT/industriel — et il se met à jour **sans recompiler l'application**.

Elle vit dans `apps/netschema/` et ne partage rien avec l'application de suivi d'équipe à la
racine du dépôt : dépendances, build et déploiement sont indépendants.

## Démarrer

```bash
cd apps/netschema
npm install
npm run dev      # http://localhost:5174
npm run build    # génère dist/ (fichiers statiques, ouvrables tels quels)
npm run lint
```

Le build utilise `base: './'` : le contenu de `dist/` fonctionne depuis n'importe quel
sous-répertoire d'un serveur web (IIS, nginx, partage réseau).

### Version

La version vient de `package.json` et n'est écrite qu'à un seul endroit : `vite.config.ts`
l'injecte au build, `src/lib/version.ts` l'expose, et c'est la même qui nomme le paquet
d'installation Windows. Elle apparaît dans la barre de modules (`NETSCHEMA v1.1.0`), dans
l'en-tête du guide, au pied du dossier technique et de la page interactive exportée, et dans
le fichier JSON enregistré — un schéma qui circule porte ainsi la version qui l'a produit.

## Deux interfaces

L'application s'ouvre dans l'interface **classique**. Une **nouvelle interface**, à l'essai,
range les mêmes fonctions autrement : une navigation à gauche (accueil, schéma, inventaire,
baies, flux, découverte, dossier), un accueil qui résume l'état du parc, une fiche par
équipement. On y entre par le bouton **Nouvelle interface · aperçu** de la barre de modules,
on en revient par le lien **Interface classique** au pied de la navigation ; le choix se
retient sur le poste, et une adresse peut l'imposer (`?interface=nouvelle`,
`?interface=classique`). Les deux lisent et écrivent les mêmes schémas.

### L'éditeur de la nouvelle interface

Le plan est encadré par deux panneaux repliables, et tout ce qui agit sur lui tient en une
ligne au-dessus et une ligne au-dessous.

- **Bibliothèque** (à gauche) — trois volets. *Équipements* : le catalogue par famille, une
  recherche par nom ou par mot-clé (« k8s », « sd-wan », « pare-feu »), les types posés
  récemment en tête ;
  un clic pose l'équipement, un glisser le pose où l'on veut. Les tuiles reprennent
  l'apparence du plan : pictogrammes en cartes, silhouettes — ou vos images — en symboles. *Modèles* : les
  schémas préparés (dix infrastructures complètes, du petit bureau au centre de données) et
  les ossatures à compléter. *Légende* : ce que veulent dire les traits des liaisons.
- **Propriétés** (à droite) — quatre volets. *Sélection* : la fiche de ce qui est sélectionné,
  ouverte d'elle-même quand on clique un équipement, une liaison ou une note. *Schéma* : mise
  en page, lisibilité, document. *Analyse* : haute disponibilité, niveaux 2 et 3, impact
  d'une panne — la pastille compte les constats critiques. *Catalogue* : les lots de types.
- **Affichage** (barre du haut) — un seul menu pour ce qu'on voit : mettre en avant un VLAN,
  une couche ou un niveau de détail, et cocher ce qui s'écrit sur le plan (adresses, débits,
  cadres de site, grille, légende…). Le bouton compte les filtres actifs ; *Tout afficher*
  les retire.
- **Barre d'actions** — elle apparaît en haut du plan avec la sélection et ne propose que ce
  qui a un sens pour elle : relier, dupliquer, dupliquer en série, figer la position, ouvrir
  la fiche, marquer une liaison de secours, supprimer. Schéma verrouillé, les actions qui
  modifient restent visibles mais grisées.
- **Dock** (en bas) — les outils de dessin (sélection, liaison, note, cadre, flèche), le
  rangement, le zoom, et la ligne de commande de l'assistant.

Les raccourcis clavier sont ceux de l'interface classique.

## Le « semi-automatisé » en pratique

Le placement automatique (`src/lib/layout.ts`) fait le gros du travail :

1. **Couches** — chaque équipement reçoit une couche déduite de son type : Internet/WAN →
   périmètre → sécurité → cœur → distribution → accès → serveurs → postes. La couche est
   modifiable équipement par équipement dans l'inspecteur (« Couche pour le placement auto »).
   Les couches vides sont supprimées : un schéma sans pare-feu ne laisse pas de trou.
2. **Ordre dans la couche** — quatre allers-retours de tri par barycentre font glisser chaque
   équipement en face de ses voisins, ce qui réduit fortement les croisements de liaisons. Le
   tri porte sur les positions réelles, et les voisins comptent quelle que soit la distance :
   un serveur relié à un switch deux couches plus haut se range quand même dessous. Une borne
   reliée à un switch de sa propre couche vient se ranger à côté de lui.
3. **Regroupements** — site, zone et grappe HA rangent côte à côte, dans chaque couche, les
   équipements qui vont ensemble, avec un espacement resserré entre membres d'une même
   grappe. C'est le groupe entier qui glisse vers ses voisins : les zones ne sont pas rangées
   par ordre alphabétique mais là où vont leurs liaisons. Chaque groupe reçoit un cadre : site
   (trait plein), zone (pointillés), grappe (rose, avec son adresse virtuelle). Un groupe
   étalé sur plusieurs couches est dessiné en rangées soudées, pour ne jamais englober des
   équipements qui n'en font pas partie.
4. **Un site par colonne** — à partir de deux sites, chacun reçoit sa colonne : ses couches
   s'empilent à la verticale les unes des autres, et deux sites ne se chevauchent sur aucune
   rangée. Ce qui n'a pas de site coiffe l'ensemble quand il est seul sur sa couche (Internet,
   les opérateurs, chacun au-dessus des sites qu'il dessert) ; mêlé à des équipements de site,
   il part dans une colonne de fin (un témoin ou une copie dans le cloud).
5. **Positions** — les rangées ne sont plus centrées une à une : chacune glisse en face de ses
   voisines, sans changer d'ordre ni resserrer les écarts. Un switch se centre au-dessus de
   ses serveurs, les postes se rangent sous leur switch d'accès, une grappe se déplace d'un
   bloc. Rejouer le placement sur son propre résultat ne déplace plus rien. Les espacements
   se règlent au curseur dans l'inspecteur, le sens des couches peut être vertical
   (haut → bas) ou horizontal (gauche → droite).

La part manuelle reste entière : on déplace n'importe quel équipement à la souris (aimantation
sur une grille de 20 px), et **figer une position** (`Figer la position`) exclut définitivement
l'équipement des replacements automatiques suivants. C'est le mode de travail visé : lancer le
placement auto, figer ce qui est bien placé, relancer.

Les liaisons sont tracées en orthogonal à angles arrondis (ou en direct), les câbles multiples
entre deux mêmes équipements sont automatiquement étalés pour ne pas se superposer.

## Modèles de schémas

Dix infrastructures préparées, de la plus simple à la plus complexe : chacune arrive avec ses
équipements nommés et raccordés, ses zones, ses VLAN et leur plan d'adressage, ses grappes de
haute disponibilité et sa matrice de flux. On ouvre celle qui ressemble à la sienne, puis on
l'adapte.

| Niveau | Modèle | Ce qu'il montre |
| --- | --- | --- |
| 1 · Essentiel | **Petit bureau** | Une box, un switch, le Wi-Fi, un NAS et sa copie hors site |
| 2 · Cloisonné | **Bureau cloisonné** | Un pare-feu et trois VLAN : bureautique, téléphonie, invités |
| 2 · Cloisonné | **Siège et agence reliés par VPN** | Deux sites, un tunnel IPsec, les serveurs au siège |
| 2 · Cloisonné | **PME sur un site** | Cœur de réseau, deux étages, six VLAN, serveurs derrière le pare-feu |
| 3 · Redondé | **Siège redondé** | Deux opérateurs, pare-feu en grappe, cœur en paire, accès doublement attaché |
| 3 · Redondé | **Publication web en DMZ** | Répartiteurs, serveurs web en DMZ, applications et données en zones séparées |
| 4 · Structuré | **Salle serveurs virtualisée** | Trois hyperviseurs, stockage en double fabrique, sauvegarde immuable, deux chaînes électriques, trois baies |
| 4 · Structuré | **Campus à trois niveaux** | Cœur, distribution par bâtiment, accès : le modèle hiérarchique, tout redondé |
| 5 · Étendu | **Entreprise multi-sites** | Siège redondé, site de secours, deux agences en SD-WAN, ressources dans le cloud |
| 5 · Étendu | **Centre de données spine-leaf** | Fabrique routée, bordure filtrée, calcul, conteneurs et stockage sur leurs travées |

**Les ouvrir** : *Un modèle préparé…* sur l'accueil, *Schémas préparés…* dans le volet
*Modèles* de la bibliothèque, *Fichier → Modèles préparés…* dans l'interface classique, ou
« modèle » dans la palette de commandes. La galerie range les modèles par niveau ; chacun
montre son aperçu, ses chiffres (équipements, liaisons, VLAN, zones, sites, flux), à qui il
s'adresse, ce qu'il contient et ce qu'il faut savoir avant de s'en servir.

**Où il se pose** : sur la page ouverte si elle est vide, sinon sur une **nouvelle page** du
document — un modèle n'écrase jamais un schéma. Un clic sur *Annuler* (Ctrl+Z) le retire.

**Ce que les modèles ne contiennent pas, exprès** : ni constructeur, ni modèle, ni numéro de
série, ni nom de port — c'est votre matériel qui les donnera. Les adresses publiques viennent
des plages réservées à la documentation (RFC 5737), chaque modèle a sa plage privée, et les
noms, adresses et numéros de VLAN sont des propositions à remplacer.

**Ce que les relectures en disent** : chaque modèle passe la matrice de flux et les contrôles
de cohérence de l'application sans constat. L'audit de haute disponibilité, lui, dit la vérité
du niveau : aux niveaux 1 et 2 tout est point de passage obligé et il le signale ; à partir du
niveau 3 il ne reste que ce qui est annoncé dans la fiche du modèle (une seule baie de stockage
dans la salle serveurs ; un seul boîtier au site de secours et dans les agences du multi-sites).
Les essais (`tools/tests/modeles.test.mjs`) tiennent ces promesses une à une.

Le code est dans `src/lib/modeles.ts` (le registre) et `src/lib/modeles*.ts` (les schémas) ;
la galerie dans `src/components/GalerieModeles.tsx`.

## Assistant de conception

Bouton **✦ Assistant** de la barre d'outils, `Ctrl+J`, la palette de commandes ou la voix
(« ouvre l'assistant de conception »). Il rend deux services, sans jamais rien envoyer à
l'extérieur : il raisonne sur le catalogue, les règles de liaison et la base des mécanismes de
haute disponibilité embarqués (`src/lib/assistant.ts`). Pas de service distant, donc pas de
connexion requise et rien qui quitte le poste — ce qui le rend utilisable sur un réseau fermé.

### Construire à partir d'une description

Un groupe d'équipements par ligne, en français :

```
deux liens opérateur
deux routeurs de périmètre en grappe
deux pare-feu Fortinet en grappe actif/passif, zone DMZ
deux switches cœur en grappe, zone Datacenter
quatre switches d'accès
trois hyperviseurs en grappe avec témoin
une baie de stockage
deux onduleurs
```

Sont reconnus dans chaque clause : la **quantité** (chiffres et nombres écrits), le **type**
(rapproché du catalogue par recouvrement de mots, donc tolérant aux pluriels, aux accents et
aux synonymes), le **constructeur**, la **zone**, le **site**, la mise en **grappe**, les
**rôles** actif/passif ou actif/actif, et le **témoin** de quorum.

À partir de là l'assistant nomme les équipements selon les conventions habituelles (`FW-01`,
`SW-CORE-02`, `ESXi-03`…), les raccorde **de couche à couche** avec le type de liaison qui
convient, monte les grappes (lien de synchronisation, rôles, mécanisme de bascule déduit du
type et du constructeur — FGCP en Fortinet, HA active/passive en Palo Alto, VRRP sur un
routeur…) et câble la double chaîne d'énergie.

Il **annonce avant d'agir** : « Analyser la demande » affiche le plan étape par étape, et, en
ambre, les fragments qu'il n'a pas compris et qu'il ignorera. Rien n'est modifié avant le clic
sur « Appliquer », et tout le plan s'annule d'un seul `Ctrl+Z`. La mise en page reste au
moteur de placement : **Placement auto** range l'ensemble juste après.

### Améliorer un schéma existant

Le second onglet lit le schéma ouvert et ne propose que ce qu'il sait corriger sans arbitrage :

| Constat | Correction proposée |
| --- | --- |
| Membres de grappe sans lien de synchronisation | Ajout du lien (heartbeat ou pile) étiqueté |
| Grappe de calcul ou de données à deux nœuds | Ajout d'un témoin de quorum et de ses deux liens |
| Équipement d'infrastructure à un seul amont | Second raccordement vers le pair de même type |
| Liens parallèles non déclarés | Passage en agrégat LACP (`Po1`) |
| Deux chaînes ondulées, équipements mono-alimentés | Double alimentation déclarée |
| Stockage ou virtualisation sans sauvegarde | Ajout de la chaîne de sauvegarde |

Chaque proposition s'applique séparément et s'annule d'un `Ctrl+Z`. La liste se fige dès la
première correction pour que les cartes ne sautent pas sous le curseur ; « Réanalyser le
schéma » la rafraîchit. Ce qui demande une décision — dimensionnement, adressage, choix d'un
mécanisme de bascule — n'est volontairement pas proposé ici : c'est le rôle du panneau **Haute
dispo** et du module **Dossier**.

## Dupliquer : un bloc, une page, un site entier

Une infrastructure se répète — douze agences câblées pareil, quatre salles jumelles, deux
baies identiques. Redessiner chacune, c'est douze occasions de se tromper, puis une
modification reportée sur onze.

### Quatre gestes

| Geste | Ce qu'il fait |
| --- | --- |
| **Dupliquer** (`Ctrl+D`) | La copie se pose à côté de l'original, renommée (SW-ACC-01 → SW-ACC-02), liaisons internes comprises |
| **Alt + glisser** | On part avec une copie, l'original reste en place. Un Alt+clic immobile ne duplique rien |
| **Copier / coller** (`Ctrl+C`, `Ctrl+V`) | Le bloc passe par le presse-papiers du **système** : autre page, autre document, autre fenêtre. Il se pose là où est le pointeur. `Ctrl+X` déplace |
| **Dupliquer la page** | Clic droit sur l'onglet de page : tout le schéma, annotations comprises |

### Dupliquer en série

Bouton **En série…**, `Ctrl+Maj+D`, ou « duplique quatre fois » à la voix. Le dialogue produit
N copies et montre le résultat **avant** de l'écrire : les noms que porteront les copies, le
nombre de liaisons recréées, et les réserves.

- **Renommer** — remplacer un fragment (« BAT-A » → « BAT-@ »), ou encadrer d'un préfixe et
  d'un suffixe. Dans ces modèles `#` vaut le numéro de la copie et `@` sa lettre : BAT-A
  devient BAT-B, BAT-C. Sans règle, le numéro terminal est incrémenté.
- **Site et zone** — « Agence # » nomme les copies Agence 2, Agence 3… et le placement
  automatique les range aussitôt en groupes distincts.
- **Adressage** — un pas de réseau décale le troisième octet des IP et les VLAN à chaque
  copie : 10.10.**0**.1 devient 10.10.**1**.1, puis 10.10.**2**.1.
- **Recâblage** — les copies se rebranchent sur les mêmes voisins que l'original (même switch
  cœur, même chaîne d'énergie) ; décochez la case pour obtenir des blocs indépendants.
- **Grappes HA** — une grappe suit son bloc : les copies forment leurs propres grappes, pas
  une grappe géante à huit membres.

**Ce qui n'est jamais recopié** : numéro de série, immobilisation et place en baie. Deux
équipements ne partagent aucun des trois, et les laisser en double ferait mentir l'inventaire
et le plan des baies. Un bloc **coupé** (`Ctrl+X`), lui, les conserve : c'est le même matériel
qui change de page, pas un nouveau. Les adresses IP sont recopiées — décalez-les d'un pas de
réseau ou videz-les ; le module **Dossier** signale de toute façon adresses et noms en double.

Toute duplication, quelle qu'en soit l'ampleur, s'annule d'un seul `Ctrl+Z`.

## Découverte réseau

Un navigateur ne peut ni envoyer un ping, ni interroger un équipement en SNMP. Deux voies :
avec le serveur NetSchema, c'est lui qui interroge (**Relevé par adresse IP**) ; sans serveur,
la collecte se fait hors de l'application et le module interprète les relevés (**Relevé collé**).

### Relevé par adresse IP (SNMP, avec le serveur)

On donne une adresse — le cœur de réseau, en général. Le serveur lit l'équipement en SNMP,
**en lecture seule**, puis suit ses liaisons LLDP et CDP de proche en proche.

- **Seuls les équipements reliés sont interrogés**, les plus reliés d'abord. Le seuil
  « Interroger un voisin à partir de *n* liaisons » règle jusqu'où aller : à 1, tout ce qui est
  relié est lu ; à 2 et plus, un équipement relié par moins de *n* liaisons est posé sur le
  schéma d'après ce que son voisin annonce, sans être lu. Pour connaître le nombre de liaisons
  d'un voisin, le serveur lui pose une seule question courte (sa liste de voisins).
- **Tout ce que l'interface d'un équipement réseau porte dans l'application est repris** :
  port, débit, MTU, mode accès ou trunk, VLAN portés et natif, agrégat, adresse et
  sous-réseau, VRF, routage OSPF ou BGP ; et sur la fiche : modèle, constructeur, numéro de
  série, adresse d'administration, adresse virtuelle VRRP/HSRP, domaine vPC.
- **Rien n'est écrasé à l'aveugle** : l'écran montre, champ par champ, ce qui sera créé ou
  modifié, et **dessine le schéma tel qu'il sera** — en vert ce qui se crée, en bleu ce qui se
  complète, en gris ce qui ne change pas. Un clic sur un équipement de l'aperçu ouvre sa fiche. Une valeur lue remplace l'ancienne, un champ non lu reste tel quel, rien n'est
  supprimé et les équipements déjà placés ne bougent pas. « Appliquer au schéma » valide ;
  la case « Appliquer sans demander aux prochains relevés » supprime cette étape.
  `Ctrl+Z` annule un relevé appliqué.
- Les champs que le SNMP ne donne pas (site, zone, baie, rôle STP, mode LACP, type de
  câble) sont listés « à saisir ».

Les accès (communauté SNMPv2c, ou utilisateur SNMPv3 avec authentification MD5, SHA-1 ou
SHA-256 et chiffrement AES-128) et le **périmètre autorisé** se règlent par un administrateur
dans « Régler les accès… ». Ils restent sur le serveur : ni le navigateur, ni les schémas, ni
le journal ne les voient. Aucune requête ne part hors du périmètre. Les éditeurs lancent les
relevés, les lecteurs non.

Les équipements doivent annoncer leurs voisins (LLDP ou CDP actifs) et le serveur doit
pouvoir les joindre en UDP 161.

### Coller un relevé

Le module reconnaît seul le format de ce qu'on lui donne :

| Relevé | Ce qu'on en tire |
| --- | --- |
| `show lldp neighbors detail`, `show cdp neighbors detail` | **La topologie** : voisins directs, ports des deux côtés, adresse d'administration, type déduit de la plateforme annoncée |
| `nmap -sn … -oX` ou `nmap -sV … -oG` | Les hôtes actifs, leur nom, leur constructeur (OUI MAC) et un type déduit des services ouverts |
| `show ip arp`, `arp -a` | Les couples adresse IP / adresse MAC et leur VLAN |

L'aperçu liste ce qui a été reconnu avant toute modification. La fusion **complète sans
écraser** : un équipement est reconnu par son nom ou son adresse IP, et les champs déjà saisis
à la main sont conservés ; seules les liaisons inconnues sont ajoutées.

### Collecteur en ligne de commande

`tools/collector/netschema-collect.mjs` enchaîne la collecte depuis un poste d'administration
et écrit un fichier de projet ouvrable directement. Aucune dépendance npm : il s'appuie sur
`nmap` et `snmpwalk` s'ils sont présents, et sait aussi relire des relevés déjà pris.

```bash
node tools/collector/netschema-collect.mjs --subnet 10.10.0.0/24 --out site.json
node tools/collector/netschema-collect.mjs --subnet 10.10.0.0/24 --snmp-community-file communaute.txt --out site.json
node tools/collector/netschema-collect.mjs --from exemples/lldp.txt exemples/nmap.xml --out exemple.json
```

La communauté SNMP se donne dans un fichier (`--snmp-community-file`) ou par la variable
`NETSCHEMA_SNMP_COMMUNITY` plutôt que sur la ligne de commande, où elle resterait lisible dans
la liste des processus. Elle n'est envoyée qu'aux hôtes qui ont répondu au balayage ou qui
appartiennent aux réseaux balayés : une adresse seulement annoncée par un voisin LLDP/CDP ou
une table ARP n'est pas interrogée, sauf `--snmp-perimetre <réseau>`.

En SNMP, il relève le nom système, la description et la table LLDP distante de chaque hôte
trouvé. Avec `--topologie`, il lit en plus les interfaces (nom, débit, description), les
agrégats par `ifStackTable` — vendeur-neutre — et le domaine vPC : le schéma sort alors avec
les ports des deux côtés, les débits réels et les port-channels déjà formés.

Les exemples de `tools/collector/exemples/` servent à essayer la chaîne complète sans toucher
à un réseau réel.

#### Recollecter sans perdre son travail

Une collecte unique ne sert à rien : on en refait une le mois suivant, et celle-là doit se
poser sur le schéma qu'on a passé une heure à ranger. C'est ce que fait `--fusion`.

```bash
# Première fois
node tools/collector/netschema-collect.mjs --walk captures/ --out site.json

# Les fois suivantes : on regarde d'abord…
node tools/collector/netschema-collect.mjs --walk captures/ --fusion site.json --rapport

# …on applique ensuite
node tools/collector/netschema-collect.mjs --walk captures/ --fusion site.json --out site.json
```

Deux règles commandent la fusion.

**La collecte ne décide que de ce que SNMP lui a dit.** Elle est maîtresse des ports, des
débits, des agrégats et des voisinages. Elle ne sait rien des positions, des sites, des zones,
des notes, des VLAN, des baies, des annotations ni du cartouche — elle n'y touche donc pas.
Le type d'équipement non plus, dès lors qu'il a été choisi à la main : une boîte reclassée
« serveur » à chaque passage ferait abandonner la collecte automatique en deux mois.

**Rien ne disparaît en silence.** Un équipement absent du relevé n'est pas un équipement
retiré du parc : c'est peut-être une communauté SNMP changée, une maintenance, un pare-feu
qui bloque le 161. Il est conservé et annoté « Non revu lors de la dernière collecte », et
c'est l'exploitant qui tranche. Les liaisons suivent la même règle, avec une garde de plus :
une liaison n'est déclarée disparue que si **ses deux extrémités** ont répondu ce jour-là.
Sans cela, interroger un seul équipement sur dix effacerait tout le reste du schéma.
`--retirer-liens-absents` les retire vraiment, à n'utiliser qu'après avoir lu le rapport.

Le rapport affiche les disparitions en premier, parce que ce sont elles qui doivent faire
hésiter :

```
Équipements non revus (1)
    SW-ACC-B2 (10.20.0.14)
Liaisons ajoutées (1)
    SW-CORE-01 Ethernet1/4 ↔ SW-ACC-B2 Gi1/0/48
Liaisons mises à jour (1)
    SW-CORE-01 ↔ SW-ACC-A1 : speed 1 Gb/s → 10 Gb/s
```

Relancer la même collecte deux fois ne produit aucun écart : c'est la propriété qui rend la
collecte planifiée tenable.

#### Collecte planifiée

Sous Windows, `apps/netschema-server/deploy/windows/Collecter-NetSchema.ps1 -Planifier`
installe une tâche qui recollecte toutes les nuits, écrit le rapport dans un journal et
n'applique la fusion que si elle n'annonce aucune disparition. Les écarts qui méritent un
œil humain restent donc en attente au lieu d'être appliqués à trois heures du matin.

## Importer un schéma draw.io

Un fichier `.drawio` (ou `.xml`) de draw.io / diagrams.net s'ouvre directement : bouton
**Ouvrir…**, ou simple glisser-déposer du fichier sur le plan de travail.

- Les deux formats sont acceptés : XML en clair **et** XML compressé (base64 + deflate),
  celui que draw.io produit par défaut.
- Les **positions d'origine sont conservées** — on retrouve le schéma tel qu'il a été
  dessiné, quitte à relancer ensuite le placement automatique.
- Le **type d'équipement est déduit du stencil** utilisé (`mxgraph.cisco.routers`,
  `firewall`, `wireless_access_point`, `server`…) et, à défaut, du libellé de la forme.
- Les **conteneurs nommés deviennent des zones** : un cadre « DMZ » qui englobe deux
  équipements donne la zone DMZ sur ces équipements.
- Les **propriétés personnalisées** de draw.io sont reprises quand leur nom est reconnu :
  `ip`, `vlan`, `zone`, `site`, `vendor`/`constructeur`, `model`/`modèle`, `serial`,
  `owner`/`responsable`, `notes`.
- Les liaisons reprennent leur libellé ; un trait en pointillés devient une liaison de
  secours.

Ce qui n'est pas repris est annoncé : pages supplémentaires (seule la première est
importée), liaisons dont une extrémité manque, formes sans libellé.

## Inventaire du parc

Onglet **Inventaire** : la table des actifs, avec constructeur, modèle, numéro de série,
numéro d'immobilisation, site, zone, baie et position, adresse IP, VLAN, responsable, dates
d'achat et de fin de garantie, consommation et notes. Les cellules sont modifiables
directement ; le type et la baie renvoient au schéma et à la salle.

- Recherche plein texte (nom, IP, numéro de série, modèle, responsable) et filtres par site,
  statut et baie — dont « non implantés ».
- Statut d'actif : en production, en stock, en maintenance, retiré.
- **Export CSV** séparateur point-virgule avec BOM : le fichier s'ouvre tel quel dans Excel
  en français. **Import CSV** par la colonne « Nom » : les équipements connus sont mis à jour,
  les inconnus créés.
- Le total de puissance des lignes affichées est calculé en continu.

### Base de matériels constructeurs

La colonne *Modèle* est un champ de recherche sur une base d'environ 325 matériels de 90
constructeurs : on tape « r760 », « fortigate », « 9800 », « nutanix », « catalyst » et la
fiche se remplit — constructeur, modèle, hauteur en U et consommation indicative. Le type
d'équipement est aligné au passage (un FortiGate devient un pare-feu nouvelle génération, un
Catalyst 9800 un contrôleur Wi-Fi, une AFF A250 une baie de stockage).

Constructeurs couverts :

- **Réseau** : Cisco (Catalyst, Nexus, ISR/ASR, Catalyst 8000, Firepower, Meraki, MDS),
  Aruba (CX, contrôleurs 7000/9000, EdgeConnect), Juniper (EX, QFX, SRX, MX, Mist), Arista,
  Extreme, Huawei, Alcatel-Lucent Enterprise, Ubiquiti, MikroTik, Netgear, TP-Link (Omada),
  D-Link, Zyxel, Allied Telesis, Ruckus, Cambium, Peplink, Cradlepoint, Teltonika, Versa,
  Nokia, Ciena, Smartoptics.
- **Sans fil piloté** : contrôleurs Cisco 9800, Aruba 7030/7210/9012, Ruckus SmartZone,
  Huawei AC6508/AC6805, FortiWLC, ExtremeCloud IQ, Mist Edge, UniFi, Omada.
- **Calcul & hyperconvergé** : Nutanix (NX-1065 à NX-9151, Prism Central), Dell (PowerEdge,
  VxRail, XC Core, AX), HPE (ProLiant, SimpliVity, DX Nutanix, Synergy, Alletra dHCI), Cisco
  UCS et HyperFlex, Lenovo (ThinkSystem, ThinkAgile), Fujitsu, Supermicro, Scale Computing,
  NVIDIA, IBM.
- **Stockage, SAN & sauvegarde** : NetApp, Pure Storage, Dell (PowerStore, PowerScale,
  PowerProtect), HPE (Alletra, Nimble, MSA, StoreOnce), Huawei OceanStor, IBM FlashSystem,
  Synology, QNAP, Brocade, Quantum, Veeam, Veritas, Rubrik, Cohesity, ExaGrid, Commvault.
- **Sécurité** : Palo Alto Networks, Fortinet, Check Point, Sophos, Stormshield, WatchGuard,
  SonicWall, Barracuda, F5, Citrix, Radware.
- **Services réseau & visibilité** : Infoblox, EfficientIP, Meinberg, Gigamon, Keysight,
  Profitap.
- **Voix & collaboration** : Alcatel-Lucent OmniPCX, Mitel, Cisco, 3CX, Sangoma, AudioCodes,
  Spectralink, Yealink, Poly, Logitech.
- **Câblage & hors bande** : Legrand, Panduit, Nexans, Opengear, Lantronix, Vertiv, Raritan,
  Moxa.
- **Industriel (OT)** : Siemens (SCALANCE, SIMATIC), Schneider Electric (Modicon), Moxa,
  Hirschmann, Phoenix Contact, Kerlink, Milesight.
- **Énergie, environnement & périphériques** : APC, Eaton, Legrand, Schneider Electric,
  Vertiv, HP, Xerox, Axis, Orange, SFR.

Le champ reste libre : la base est une aide à la saisie, pas une contrainte. Un filtre
*constructeur* s'ajoute aux filtres de l'inventaire.

Les hauteurs sont celles des châssis ; **les puissances sont des ordres de grandeur en
fonctionnement**, pas des valeurs de plaque — elles restent modifiables équipement par
équipement. Un lot de catalogue peut apporter ses propres matériels (clé `models` à côté de
`devices`), donc la base s'étend elle aussi sans recompiler.

## Implantation en baies

Onglet **Baies** : l'élévation des baies, comme la vue « rack » d'un outil de parc.

- Une colonne par baie, numérotée en U, avec le nom, le site, le local et le nombre d'U libres.
- Chaque équipement occupe sa hauteur réelle (1 U pour un switch d'accès, 2 U pour un serveur,
  4 U pour une baie de stockage… valeur par défaut selon le type, modifiable).
- **Glisser-déposer** d'une position à l'autre, et d'une baie à l'autre.
- Liste des **équipements physiques non implantés** : un clic les pose à la première hauteur
  libre en partant du bas.
- Contrôles : chevauchements d'implantation signalés en rouge, dépassement de la hauteur de
  baie, taux d'occupation et puissance totale par baie.
- Export **SVG** et **PNG** de la salle entière.

Supprimer une baie ne supprime pas les équipements : ils redeviennent simplement non implantés.

## Commandes vocales

Bouton **Voix** dans la barre de modules. On dicte l'action, l'application l'exécute et
répond — vocalement si la réponse parlée est activée. Une quarantaine de tournures sont
reconnues, réparties en six familles :

| Famille | Exemples |
| --- | --- |
| **Construire** | « Ajoute un pare-feu », « Ajoute un **switch cœur SW-CORE-03** dans la zone Datacenter », « Ajoute un **serveur SRV-APP-01 avec l'IP 10.10.0.60 relié à SW-CORE-01** », « Ajoute une borne Wi-Fi AP-ETAGE-3 en VLAN 40 », « Ajoute un switch accès SW-ACC-C1 dans la baie A1 », « Duplique SW-ACC-C1 », « Supprime SW-ACC-B1 », « **Supprime tous les téléphones IP** » |
| **Liaisons** | « Relie SW-CORE-01 à FW-01 en fibre », « **Liaison entre SW-CORE-01 et SW-DIST-BATA en fibre 10 Gb/s** » (créée si elle n'existe pas), « Liaison entre A et B en trunk VLAN 10,20 », « Supprime la liaison entre SW-CORE-01 et FW-01 », « Tracé courbe », « Réinitialise le tracé » |
| **Renseigner** | « Renomme SW-CORE-01 en SW-CORE-A », « Mets l'IP 10.10.0.11 sur SW-CORE-A », « La zone de FW-01 est DMZ », « **Change le type de SRV-APP-01 en nœud hyperviseur** », « **Mets le modèle PowerEdge R760 sur ESXi-01** », « FW-02 est passif », « Marque ESXi-03 en maintenance », « Crée le VLAN 60 nom Vidéo sous-réseau 10.10.60.0/24 », « Fige la position de FW-01 » |
| **En lot** | « **Sélectionne tous les postes de travail** », « **Mets tous les postes de travail dans la zone Bâtiment A** », « Marque toutes les bornes Wi-Fi en maintenance », « Supprime tous les téléphones IP » |
| **Déplacer et lire** | « Déplace FW-01 vers la droite de 200 », « Placement automatique », « Vue couche 2 », « Synthèse », « Replie la zone Datacenter », « Déplie tout », « De gauche à droite », « **Style couloirs** », « Style peigne », « Masque la grille », « Va à SAN Siège », « Zoom arrière » |
| **Parc et baies** | « Ouvre l'inventaire », « Montre les baies », « Implante SW-DIST-BATA dans la baie A1 », « Retire PDU B de la baie », « Mets la hauteur 2 sur ESXi-01 » |
| **Questions** | « Combien d'équipements ? », « Combien de pare-feu ? », « Quel est le score de haute disponibilité ? », « Y a-t-il des points de défaillance ? », « Quelle est la consommation ? », « Combien de U libres dans la baie A1 ? » |
| **Projet** | « Exporte en PNG », « Enregistre le projet », « Charge l'exemple », « Titre : Architecture agence », « Annule », « Rétablis » |

Tout ce qui se fait à la souris se dicte : **créer, modifier, supprimer** n'importe quel
composant — cœurs de réseau, switches, pare-feu, serveurs, bornes, baies, liaisons — et les
modifications s'appliquent aussi **en lot** (« tous les … ») ou à la sélection courante.
Une phrase de création accepte le nom et les attributs d'un coup : type, nom, IP, zone, site,
grappe, VLAN, baie d'implantation et équipement à raccorder.

Les **questions** reçoivent une vraie réponse, lue à voix haute : « Robustesse : 68 sur 100,
niveau Fragile, 8 constats », « 1 point de défaillance : SW-DIST-BATA », « Baie A1 : 23 U
libres ».

Quelques détails qui comptent à l'usage : les valeurs écrites dans une fiche — un nom, un
titre, une adresse — gardent la **casse d'origine** (« SW-CORE-A », pas « sw-core-a ») ; les
noms d'équipements se retrouvent **sans tenir compte des accents** ; les types se reconnaissent
**au pluriel comme au singulier** (« tous les postes de travail », « les bornes wifi ») ; et
les adresses IP gardent leurs points malgré la ponctuation de la dictée.

### Être compris du premier coup

La reconnaissance du navigateur rend rarement une phrase technique telle qu'on l'a dite. Six
mécanismes rattrapent l'écart, entre le micro et la grammaire :

- **Phrase reconstituée** : la reconnaissance découpe une phrase en plusieurs segments ; ils
  sont accumulés et la commande n'est exécutée qu'après un court silence, ce qui évite qu'une
  instruction soit coupée en deux. L'écoute redémarre toute seule tant que le micro est actif.
- **Plusieurs transcriptions par phrase** : le navigateur en propose jusqu'à cinq ; elles sont
  essayées, segment par segment, et la première combinaison comprise est retenue.
- **Nombres dictés** : « dix point dix point zéro point onze » devient `10.10.0.11`, « zéro
  deux » devient `02`, « cent quatre-vingt-douze » devient `192`, « slash vingt-quatre »
  devient `/24`. « un » reste l'article dans « ajoute un serveur », et redevient un nombre
  après « VLAN » ou « U ».
- **Sigles épelés** : « S W core zéro un » est recollé en « SW-CORE-01 ».
- **Correspondance approximative** : « pare-fou » retombe sur *Pare-feu*, « switche » sur
  *Switch*, et un nom d'équipement mal entendu est rapproché du plus ressemblant (distance
  d'édition, accents et séparateurs ignorés). La palette, elle, reste sur la recherche stricte.
- **Propositions** : quand une phrase n'est pas comprise, le panneau affiche les commandes les
  plus proches — un clic les exécute.

Le même panneau accepte les **commandes tapées** : c'est le repli quand le navigateur n'a pas
de reconnaissance vocale (Firefox), quand le micro est refusé, ou dans un local bruyant — et
c'est aussi ce qui rend la grammaire testable sans microphone.

Une phrase non reconnue n'est jamais exécutée au hasard : elle est signalée telle quelle.

## Guide intégré

Onglet **Guide**, ou « ouvre le guide » à la voix, ou encore « comment ça marche ». Le mode
d'emploi vit dans l'application plutôt que dans un fichier à côté :

- **28 sections** — prise en main, assistant de conception, duplication, agrégats de liens, vues logiques et VLAN, les six modules, construction du schéma, liaisons et
  couches OSI, annotations et cartouche, matrice de flux et chemins, dossier et complétude,
  haute disponibilité, simplification d'une architecture complexe, commande vocale, imports et
  exports, découverte, inventaire et baies, catalogue, raccourcis clavier, dépannage ;
- une **recherche** insensible aux accents (« decouverte », « export », « micro ») ;
- des **exemples vocaux cliquables** : le clic exécute la commande pour de vrai, l'application
  bascule sur le module concerné et répond ;
- des **renvois directs** : charger le schéma d'exemple, ouvrir l'analyse de haute
  disponibilité, le panneau OSI, le catalogue ou l'import rapide.

La section *Commande vocale* rassemble les conseils de dictée, et la section *Dépannage* les
cas qui reviennent : micro refusé, navigateur sans reconnaissance vocale, schéma introuvable
après un nettoyage du navigateur, export tronqué par un niveau de détail, import draw.io
pauvre en types.

## Lire et ranger le schéma

**Info-bulles.** Survoler un équipement affiche sa fiche — type, adresse, VLAN, matériel et
numéro de série, site, zone, grappe, baie, responsable, état, puissance, fin de support (en
rouge si elle est passée), note — et **la liste de ses liaisons**, avec le débit et le port de
chaque côté. Survoler une liaison donne son détail et la configuration de ses deux extrémités.
Le schéma peut donc rester lisible : ce qu'il ne montre pas est à un survol.

**Bandeaux masquables.** Les boutons *Palette* et *Inspecteur* de la barre d'outils replient le
bandeau de gauche et celui de droite ; une languette sur le bord les ramène. Sur un portable,
le plan de travail passe de 972 à 1468 px de large. Le réglage est retenu d'une séance à
l'autre — il appartient au poste, pas au document.

**Zones et couches renommables sur le schéma.** Double-clic sur le libellé d'un site, d'une
zone, d'une grappe ou d'une couche (« Cœur de réseau », « Distribution »…) : un champ s'ouvre
sur place. Renommer une zone met à jour tous les équipements qui en font partie ; renommer une
couche ne touche qu'à son nom d'affichage, mémorisé dans le schéma. À la voix : « renomme la
zone DMZ en Périmètre public », « renomme la couche Accès en Étage 2 ».

## Plusieurs pages dans un même document

Un dossier réseau tient rarement sur un seul schéma. La barre d'onglets, en bas de la fenêtre,
garde plusieurs pages dans **un même document** — un seul fichier `.json`, un seul
enregistrement sur le serveur.

| | |
| --- | --- |
| Ajouter | Le bouton **+**, ou « ajoute une page Agence Lyon » |
| Renommer | Double-clic sur l'onglet, ou « renomme la page en Vue physique » |
| Verrouiller | Clic droit → *Verrouiller la page* : cadenas, lecture seule, **page par page** |
| Dupliquer, déplacer, supprimer | Même menu au clic droit |
| Naviguer | Clic, ou « page suivante », « va à la page 2 », « ouvre la page Agence Lyon » |

Chaque page est un **schéma complet et indépendant** : ses équipements, ses liaisons, son plan
d'adressage, ses baies. Le verrou appartient à la page, pas au document : on fige le schéma
validé du siège en continuant de travailler l'agence à côté.

Deux détails qui comptent :

- **L'annulation ne traverse pas les pages.** Changer d'onglet repart d'un historique vierge :
  un `Ctrl+Z` ne peut jamais modifier une page que l'on ne regarde pas.
- **Les fichiers restent compatibles dans les deux sens.** Un document enregistré aujourd'hui
  recopie sa première page à la racine du fichier : une version antérieure, ou un outil tiers,
  y retrouve un schéma exploitable. Et un fichier d'avant les onglets s'ouvre comme un document
  d'une seule page, sans conversion.

## Quatre modes de visualisation

Le même schéma se lit de quatre façons, sans jamais toucher au modèle. Le mode règle d'un coup
ce qui s'affiche **et** comment c'est dessiné.

| | **Architecture** | **Technique** | **Logique** | **Présentation** |
| --- | --- | --- | --- | --- |
| Question posée | Qui parle à qui ? | Comment est-ce câblé et adressé ? | Qui parle à qui sans routeur ? | Comment le montrer ? |
| Contenu | Tous les équipements | Tous les équipements | **Une projection du document** | Tous les équipements |
| Boîtes | Colorées par type | Blanches, compactes | Colorées, avec l'adressage | Colorées, ombrées |
| Sur la boîte | Nom, rôle HA | Nom + adresse, modèle, série | Nom + adresse, VLAN | Nom seul, en très gros |
| Sur les liaisons | Débit et libellé | Ports, VLAN, agrégat, STP aux deux bouts | Sous-réseau, VRF, passerelle | Rien |
| Modifiable | Oui | Oui | **Non — c'est une lecture** | Oui |
| Traits | Épais | Fins | Moyens | Très épais |

En vue Technique, avec un style rangé, les étiquettes restent **contre leur trait** : le port
s'écrit à la sortie de chaque équipement, et ce que les deux bouts auraient écrit à l'identique
— la liste des VLAN d'un trunk, son agrégat — s'écrit **une seule fois**, au milieu de la
liaison. Deux bouts qui diffèrent (rôle STP, VLAN filtrés d'un côté) gardent chacun leur texte.

Le mode **Logique** ouvre trois lectures, détaillées plus bas. Les cases d'affichage restent
modifiables après coup : le mode donne le point de départ, pas une prison. À la voix :
« mode présentation », « vue technique », « mode architecture », « vue logique ».

## Cartes ou symboles

Les équipements se dessinent de deux façons, au choix dans la barre d'outils (**Symboles** /
**Cartes**) ou dans *Lisibilité → Équipements dessinés en* :

- **Symboles** — une silhouette en volume par type d'équipement, à la manière des gabarits des
  outils de dessin de réseau : le palet d'un routeur, le mur de briques d'un pare-feu, le
  châssis d'un cœur de réseau, le nuage d'un opérateur. Le nom est écrit dessous. **C'est
  l'apparence d'ouverture**, et celle où un type peut porter votre propre image (voir plus bas).
- **Cartes** — un rectangle par équipement, qui porte dans son cadre le pictogramme, le nom,
  l'adresse et le modèle. C'est l'apparence d'origine.

Le placement est le même dans les deux cas : on bascule de l'une à l'autre sans que rien ne
bouge, et un schéma enregistré se rouvre indifféremment dans les deux. Seul change ce que les
liaisons viennent toucher — le cadre de la carte, ou la silhouette. Le code couleur des
familles est conservé : un commutateur d'accès reste vert, un pare-feu reste rouge.

Seize silhouettes couvrent tous les types du catalogue (`src/lib/symboles.ts`) ; le
pictogramme du type vient préciser la forme quand elle ne suffit pas — un routeur 5G est un
palet frappé d'une antenne. Un type apporté par un lot ajouté reçoit la silhouette de son
pictogramme, à défaut celle de sa famille. Les silhouettes sont dessinées par l'application :
les gabarits des éditeurs sont des œuvres protégées, qu'on ne peut pas redistribuer.

Le choix se retient sur le poste : qui préfère les cartes les retrouve à chaque ouverture. Une
adresse peut l'imposer (`?apparence=cartes`, `?apparence=symboles`), ce qui permet d'envoyer un
lien qui ouvre directement dans l'apparence voulue. Les exports en image, en SVG et en page
interactive reprennent le plan tel qu'il est affiché ; les exports draw.io et Visio produisent
des formes natives de ces outils, indépendamment de ce réglage.

### Vos images à la place des silhouettes

En symboles, chaque **type** d'équipement peut porter une image à vous — l'export d'un gabarit
de votre outil de dessin, un pictogramme maison, une photo du matériel. L'image vaut pour tous
les équipements de ce type, sur tous les schémas ; les autres types gardent leur silhouette.

Trois façons de la poser :

- **depuis la fiche d'un équipement** — sous *Type d'équipement*, « Choisir une image… ». Le
  plus direct : on règle le type de l'équipement qu'on a sous les yeux ;
- **depuis l'onglet Catalogue**, section *Images des types* — on choisit le type dans la liste,
  ou l'on importe **plusieurs fichiers d'un coup** : chacun va au type dont il porte le nom
  (`pare-feu.png`, `routeur.svg`, `switch-coeur.png`…), comparé au libellé du type, à son
  identifiant ou à ses synonymes, sans tenir compte des accents ni de la casse ;
- **pour tous les postes**, par le dossier `symboles/` de l'installation (ci-dessous).

Formats acceptés : PNG, JPEG, WebP, GIF, BMP et SVG, 8 Mo au plus. L'image est préparée à
l'arrivée : marges vides rognées, réduction à 320 × 240 points au plus, ré-encodage (ce qui
retire au passage les métadonnées d'une photo). Un SVG reste vectoriel, cadré sur son dessin ;
il n'est jamais exécuté — l'application ne l'affiche que comme une image. Un fond transparent
donne le meilleur rendu. Les liaisons s'arrêtent au bord de l'image, comme à celui d'une
silhouette.

**Où vivent ces images.** Elles appartiennent au catalogue, pas au schéma :

| Source | Portée | Où |
| --- | --- | --- |
| Poste | l'utilisateur qui l'a choisie, sur ce navigateur | stockage local du navigateur |
| Installation | tous les postes | dossier `symboles/` à côté de l'application |

L'image du poste passe devant celle de l'installation ; la retirer rend la main à celle de
l'installation, ou à la silhouette. Elles ne voyagent pas dans le fichier du schéma : un
schéma ouvert ailleurs se dessine avec les images de cet autre poste. En revanche les
**exports** en SVG, en PNG et en page interactive les embarquent — le fichier produit est
autonome.

**Les partager.** *Exporter mes images (.json)* produit un lot ; un collègue l'importe par
*Importer un lot d'images (.json)*. Pour toute l'installation, déposez ce même fichier dans
`public/symboles/` sous le nom `index.json` — sur un serveur Windows, le dossier est
`C:\Apps\NetSchema\web\symboles`, et il est conservé d'une mise à jour à l'autre. Le dossier
accepte aussi des fichiers image déclarés dans une table, comme les logos :

```json
{ "Pare-feu": "pare-feu.png", "Routeur": "routeur.svg" }
```

**Limites.** Les images ne s'affichent qu'en symboles ; la légende et les exports draw.io et
Visio gardent pictogrammes et formes natives. 150 types au plus peuvent porter une image, et
le stockage local d'un navigateur est borné (quelques mégaoctets) : au-delà d'une cinquantaine
d'images lourdes sur un poste, préférez le dossier de l'installation. Enfin, l'application ne
fournit aucune image : les gabarits des éditeurs sont des œuvres protégées, et c'est votre
droit d'usage qui s'applique à ce que vous déposez.

## Vues logiques : routage, plan VLAN, domaines de diffusion

Le schéma d'infrastructure répond à « qu'est-ce qui est branché où ». Il ne répond pas à « qui
parle à qui sans passer par un routeur » — la question des VLAN, et celle qu'on pose en
exploitation, en sécurité et en migration.

Le mode **Logique** ouvre trois lectures du même document, choisies dans le sélecteur bleu de
la barre d'outils. Ce sont des **projections** : recalculées depuis le document à chaque
affichage, et non modifiables — un bandeau le rappelle en haut du plan. Elles sont dessinées
avec la même machinerie que le reste (couches, cadres, liaisons), donc elles s'exportent en
SVG, en PNG et dans la page interactive comme n'importe quel schéma.

### Routage (couche 3)

Ne survit que ce qui décide d'un chemin : routeurs, pare-feu, répartiteurs, cœur de niveau 3,
extrémités WAN, et tout équipement qui porte une passerelle. Les chaînes de commutation
disparaissent, remplacées par les **réseaux qu'elles desservent** — un nuage par VLAN adressé,
raccroché à l'équipement qui porte sa passerelle.

Sur le schéma d'exemple : **17 équipements et 23 liaisons** au lieu de 29 et 49, et 9
croisements au lieu de 89. Le plan tient sur une page et se lit comme un plan d'adressage.

### Plan VLAN — un rail par VLAN

Chaque VLAN devient une ligne de sa couleur, les équipements s'y accrochent par un ergot. Il
n'y a plus de câble : dans un domaine de diffusion, tout le monde se parle directement, et
c'est précisément ce que le rail veut dire. Ni site, ni zone, ni grappe — ces découpages-là
n'ont rien à dire ici et leurs cadres traverseraient les rails.

Les commutateurs de transit y figurent aussi : c'est ainsi qu'on repère un VLAN qui traverse
un bâtiment qu'il ne devrait pas traverser.

### Domaines de diffusion

Le même découpage, avec le routage : un cadre par VLAN, sa passerelle, et un trait vers le
point de routage central. **Chaque trait est un franchissement de routeur** — donc un endroit
où l'on filtre. Un VLAN sans trait ne sort pas du niveau 2 : la synchronisation de grappe, le
VLAN natif, tout ce qui doit rester confiné se voit immédiatement.

### VLAN d'interconnexion : ce que la vue physique montre et que la vue logique tait

Tous les VLAN ne portent pas des utilisateurs. Le HA2 d'une paire Palo Alto, le peer-link d'un
vPC, le /29 de transit entre un pare-feu et un cœur : ce sont des **VLAN d'interconnexion**. Sur
un plan de câblage ils existent — un numéro, une autorisation sur un trunk, un câble. Sur un
plan logique ils n'ont rien à y faire : les dessiner en domaine de diffusion donne à lire un
réseau là où il n'y a qu'un cordon entre deux boîtiers.

Chaque VLAN est donc classé, en le **déduisant du schéma** — rien à saisir dans la plupart des
cas — et les deux vues le traitent différemment :

| Nature | Reconnue à | Vue physique | Vue logique |
| --- | --- | --- | --- |
| **Service** | le cas par défaut | le VLAN sur ses trunks | un domaine de diffusion, un rail, un réseau desservi |
| **Transit** | masque /29 ou plus étroit, ou ne relie que des équipements qui routent | le VLAN sur ses trunks | une **adjacence** — le trait entre les deux équipements, étiqueté du sous-réseau —, pas un réseau de plus. Une grappe compte pour une seule extrémité |
| **Synchronisation** | ne circule que sur des liaisons de grappe (battement de cœur, pile, réplication) | le VLAN sur ses cordons HA | **absent** du plan de routage : il ne se route pas. Regroupé en bas sur le plan VLAN et les domaines |

Un bandeau sous le titre de la projection dit à chaque fois ce qui a été écarté et pourquoi :
on ne cherche pas un VLAN qu'on ne retrouve plus.

Deux contrôles en découlent. On ne réclame plus de plan d'adressage à un VLAN de
synchronisation — il n'en veut pas. Et l'on signale au contraire **celui qui circule hors de sa
grappe**, autorisé par erreur sur des trunks de production : le battement de cœur y est exposé à
toute perturbation du réseau, et une grappe qui perd son battement bascule, ou se dédouble.

Pour trancher soi-même : panneau **L2/L3**, dépliez un VLAN, champ **Usage** — laissé sur
*Déduit du schéma*, il suit le document. À l'import du plan d'adressage, une colonne *usage*
(ou *nature*, *type*) est reconnue, avec les mots courants : interco, HA, heartbeat, prod…

**Sur le plan physique, les câbles sont marqués.** Un câble qui ne porte que des VLAN
d'interconnexion — les cordons HA1/HA2 d'une paire de pare-feu, un trunk de transit dédié — est
tracé en **vert olive**. Un câble qui en porte parmi des VLAN de service reçoit un **liseré
pointillé** de la même couleur : la question « ce trunk transporte-t-il du HA ? » se lit d'un
coup d'œil, et un battement de cœur autorisé par erreur sur un lien de production saute aux yeux
avant d'avoir ouvert l'analyse.

Le vert olive n'est la couleur d'aucun type de liaison — c'est la seule plage de teintes que les
douze types laissaient libre, à plus de soixante degrés de la plus proche —, de sorte qu'un câble
marqué ne se confond avec aucun média. La convention apparaît dans la **légende** quand le schéma
en contient, et part dans les exports SVG, PNG, HTML et draw.io. Pour la retirer : inspecteur →
*Mise en page* → décochez **Marquer les VLAN d'interconnexion**.

### Châssis virtuels : deux boîtiers, un commutateur

Un StackWise Virtual, un VSS, un IRF, un VSF, un Virtual Chassis : deux châssis, mais **un
seul plan de contrôle** et un seul jeu d'interfaces de niveau 3. Le réseau desservi l'est donc
par les deux, et la vue routage les raccorde **tous les deux** — le second en pointillés, pour
ne pas superposer deux traits identiques.

**Un châssis virtuel est actif / actif** au plan de données, et le schéma doit le montrer.
« Actif » et « passif » ne décrivent que le **plan de contrôle** : un seul châssis tient la
configuration et les protocoles, l'autre le suit par SSO et reprend en moins d'une seconde. Les
deux, eux, commutent en permanence — un agrégat réparti sur les deux (MEC) utilise les ports des
deux. C'est pourquoi le second trait de la vue routage est un pointillé de lisibilité et non une
« liaison de secours » : il n'en est pas une. La distinction vaut pour **tous** les mécanismes,
pas seulement pour les châssis virtuels : voir [Plan de contrôle, plan de
données](#plan-de-contrôle-plan-de-données--qui-décide-qui-achemine).

Encore faut-il le lui dire. Sur **chaque** membre :

| Champ | Valeur |
| --- | --- |
| **Grappe** | Le même nom sur les deux châssis (`CORE-VSS`) |
| **Mécanisme de bascule** | StackWise Virtual / VSS, StackWise, VSF, IRF, Virtual Chassis, SummitStack, iStack/CSS — c'est lui qui porte l'information « plan de contrôle commun » |
| **Lien entre les deux** | De type pile (le SVL) ; l'analyse le réclame s'il manque |
| **Rôles** | Actif / passif (le plan de contrôle) ou actif / actif (le plan de données) : l'analyse accepte les deux sur un châssis virtuel |
| **Modèle** | Facultatif mais utile : l'analyse vérifie la gamme |

Le bouton **Déduire** du panneau *Haute dispo* remplit le mécanisme tout seul d'après le
matériel et le lien tracé — deux Catalyst 9500 reliés par un lien de pile donnent StackWise
Virtual. À l'import rapide : `cluster=CORE-VSS ; bascule=vss ; role=actif`, le champ
`bascule=` acceptant l'identifiant, l'abréviation ou le nom complet.

**Sans mécanisme déclaré, deux commutateurs en grappe restent deux commutateurs distincts**,
et le réseau ne se raccroche qu'au premier. C'est voulu : un vPC, un VSX, un MLAG ou un VLT
gardent, eux, **deux** plans de contrôle — ce sont bien deux commutateurs, et la vue logique
les traite comme tels.

### Importer le plan d'adressage

Le plan VLAN existe presque toujours avant le schéma — dans un tableur, dans un wiki, ou dans
la sortie d'un `show vlan`. Panneau **L2/L3** → *importer* : collez ce que vous avez, tel quel.

| Ce que vous collez | Ce qui est lu |
| --- | --- |
| Tableau `;`, tabulation, virgule ou Markdown, **avec en-tête** | Colonnes reconnues dans l'ordre que vous voulez : *VLAN, ID, Numéro, Nom, Name, Sous-réseau, Subnet, CIDR, Passerelle, Gateway, Commentaire* |
| Le même **sans en-tête** | Ordre implicite : numéro, nom, sous-réseau, passerelle, commentaire |
| `show vlan brief` (Cisco) | Numéros et noms ; le reste est à compléter — un commutateur ne connaît pas les sous-réseaux |
| `show vlan` (Aruba, HPE) | Idem, colonnes séparées par une barre verticale |

- **Compléter** enrichit le plan existant sans rien écraser : une cellule vide ne dit rien et
  n'efface donc pas ce qui était renseigné. **Remplacer** repart de la liste collée ;
- `VLAN 20`, `vlan0020` et `20` désignent le même VLAN ; une ligne sans numéro exploitable est
  signalée plutôt que devinée ;
- un VLAN cité deux fois voit ses informations réunies, et le rapport le dit ;
- **exporter** rend le plan en CSV, prêt à rouvrir dans un tableur et à réimporter tel quel.

Dans l'**import rapide** (`Ctrl+I`), une ligne `vlan 20 ; Bureautique ; 10.10.20.0/24 ;
10.10.20.254` fait la même chose : plan d'adressage, équipements et liaisons dans un seul
collage.

### Les VLAN suivent les trunks

Un VLAN ne vit pas là où on l'écrit, il vit là où il est **étendu**. Déclarez `10,20,30` dans
le champ **VLAN** d'un switch cœur : les trois atteindront tout ce que ses liaisons en **mode
trunk** desservent, de commutateur en commutateur, et les vues logiques le montreront.

- la propagation ne passe que par les **trunks** — liaison de type trunk ou pile, ou dont un
  port est déclaré en mode trunk. Un port d'accès ne porte qu'un VLAN et n'étend rien ;
- une **liste de VLAN autorisés** renseignée sur la liaison fait autorité : le VLAN qui n'y
  figure pas s'arrête là. Une liaison qui ne dit rien laisse tout passer, comme un trunk non
  restreint ;
- seuls les équipements qui **commutent** relaient : un serveur entre dans le domaine, il ne
  le prolonge pas ;
- un équipement atteint par propagation le dit au survol : « VLAN 20 reçu par trunk, non
  déclaré sur cet équipement ».

Le panneau **L2/L3** affiche la portée de chaque VLAN — combien d'équipements, dont combien
atteints par trunk — et la case *Suivre les VLAN sur les trunks* revient à la seule lecture
littérale.

### Projecteur VLAN

Indépendant des trois lectures, et disponible dans **toutes** les vues, plan physique compris.
Le sélecteur « Tous les VLAN » allume un VLAN et estompe le reste, sans rien retirer du plan :
« par où passe le 20 ? », « ce trunk le transporte-t-il ? », « quel bâtiment atteint-il ? ».
`Ctrl+K` puis « vlan 20 » fait la même chose au clavier, et « projecteur sur le VLAN 20 » à la
voix.

### Ce qui a été corrigé au passage

La vue logique retirait les trois quarts du schéma : elle exigeait que chaque liaison déclare
explicitement la couche 3, alors qu'une liaison Ethernet, fibre ou trunk est déclarée
`L1+L2` par défaut. Le niveau 3 est désormais **déduit** — adressage documenté, protocole de
routage, VRF, ou deux extrémités qui routent toutes les deux — et le filtre `L3 — réseau` de
la liste des couches, qui reste applicable au document lui-même, en profite aussi.

## Fond du plan

Le menu **Affichage** (ou l'onglet Schéma de l'interface classique) propose six fonds :
**Points** (par défaut), **Quadrillé**, **Repères en croix**, **Papier**, **Brume** et
**Classique**. C'est un réglage du poste, mémorisé d'une séance à l'autre ; `?fond=papier`
dans l'adresse le force. En dézoomant, le motif s'espace au lieu de noircir le fond. Les
exports gardent leur fond blanc, et la case « Grille » masque le motif sans changer la teinte.

## Styles de liaisons

Un schéma redondé est fait de liaisons bien plus que d'équipements : c'est leur dessin qui
décide si le plan se lit. NetSchema propose **six styles** — six partis pris complets, pas six
cases de plus à cocher. Le plan s'ouvre en **Couloirs**.

| Style | Ce qu'il dessine | À quoi il convient |
| --- | --- | --- |
| **Couloirs** *(par défaut)* | Angles droits. Chaque liaison garde son trait et sa piste entre deux rangées : aucune ne se confond avec une autre. | Quand chaque liaison doit pouvoir se suivre du doigt. |
| **Courbes** | Les mêmes pistes que « Couloirs », prises en virages amples : le plan paraît plus souple. | Présentations, schémas de taille moyenne. |
| **Métro** | Les mêmes pistes, coins coupés à 45° : le dessin d'un plan de métro. | Affiches et plans muraux. |
| **Peigne** | Angles droits. Les liaisons d'un équipement partent en un seul tronc, qui se divise au-dessus de chaque destinataire. | Schémas hiérarchiques et redondés : le plus économe en traits. |
| **Rameaux** | Les troncs communs du « Peigne », en virages amples : chaque équipement se ramifie vers les siens. | Vues d'ensemble et présentations de schémas redondés. |
| **Classique** | Le tracé d'origine : un coude à mi-chemin, une étiquette par câble, un ovale par agrégat. | Documentation câble par câble. |

Le choix se fait dans la barre d'outils (« Liaisons : … »), dans *Mise en page → Style des
liaisons*, ou à la voix : « style peigne », « passe au style métro », « liaisons en rameaux »,
« style classique ». Changer de style ne déplace aucun équipement : seuls les traits sont
redessinés.

**Un réglage du poste, pas du document.** Le style est retenu d'une séance à l'autre sur le
poste ; il ne voyage pas dans le fichier du schéma. Un poste qui n'a jamais rien choisi ouvre
en Couloirs ; un poste qui avait déjà choisi un style garde le sien. Deux réglages
d'installation : `?rendu=peigne` dans l'adresse impose un style le temps d'une séance, et
compiler avec `VITE_RENDU=classique` change le style proposé à ceux qui n'ont rien choisi.

Les cinq styles **rangés** — tous sauf Classique — lisent le plan entier avant de tracer :

- **Aucune liaison n'en recouvre une autre**, et aucune ne passe sur un équipement — sur un
  schéma rangé par le placement automatique comme sur un schéma **posé à la main**. Quand le
  plan est en rangées, chaque liaison reçoit sa piste dans le couloir qui les sépare ; quand
  il ne l'est pas, un second traceur cherche un chemin libre sur un quadrillage, liaison par
  liaison. Le compteur en bas du plan l'écrit : « aucune liaison superposée ».
- **Un commutateur et sa colonne de serveurs** — sur un plan posé à la main, quand un
  équipement porte au moins quatre liaisons de même aspect vers des voisins de même type posés
  du même côté, elles se réunissent en **un tronc** qui longe la colonne et se branche sur
  chacun, une pastille à chaque branchement. Une piste par liaison y faisait des boucles
  emboîtées que personne ne suivait. Les montées vers les cœurs, d'un autre type, restent à
  part ; un plan rangé par le placement automatique garde une piste par liaison.
- **« Retracer »** (barre du bas, barre d'outils, palette de commandes) remet d'un geste
  **toutes** les liaisons au tracé automatique : points de passage, côtés et accroches
  choisis, formes imposées, étiquettes déplacées. Une seule annulation défait le tout.
- **Le plan suit la main** — pendant qu'on déplace un équipement, seules ses liaisons sont
  retracées ; au lâcher, le plan entier est repris. Un groupe déplacé d'un bloc emporte ses
  liaisons telles quelles, et garde ses écarts : c'est l'équipement saisi qui s'aimante à la
  grille, les autres le suivent du même pas.
- **Le plan ne fait pas attendre** — relire tout un plan posé à la main peut prendre quelques
  dixièmes de seconde. L'application ne le refait donc que lorsque le tracé change : renommer
  un équipement, saisir une adresse ou annuler reprend le tracé déjà calculé. Sur un grand
  plan, ajouter ou retirer une liaison ne retrace d'abord que ce qui est touché ; le plan
  entier est repris aussitôt après, à côté, sans figer l'écran, et vient remplacer le
  premier jet.
- **Ce que vous avez tracé est respecté** — point de passage, accroche posée, côté choisi :
  la liaison passe par où vous l'avez dit, et les autres s'écartent autour d'elle.
- **Une liaison mise en « Droite »** reste une ligne droite, tirée du centre d'un symbole au
  centre de l'autre ; elle peut donc couper d'autres traits. C'est une décision, pas un
  accident : *Tracé auto* la rend au style.
- **Câbles parallèles réunis** — deux câbles entre les deux mêmes équipements se dessinent
  d'un seul trait double. Les débits et les ovales d'agrégat sont masqués au choix du style ;
  les cases *Afficher les débits* et *Encercler les agrégats* les remettent.
- **Ce que dit le compteur quand la place manque** — « n couloir(s) trop étroit(s) » : deux
  rangées sont trop proches pour le nombre de liaisons qui passent entre elles, *Ranger* les
  écarte. « n liaison(s) sur un équipement » : des équipements se chevauchent et il n'y a plus
  de chemin pour les contourner — écartez-les.

Le style **Classique** garde son propre mécanisme, décrit dans les trois sections qui
suivent, et ses trois réglages de *Mise en page* : *Tracé des liaisons* (orthogonal ou
direct), *Écarter les liaisons superposées* et *Enjamber les croisements*. Ces réglages
n'apparaissent pas dans les styles rangés, où ils n'auraient rien à régler.

## Liaisons superposées

Deux câbles qui se superposent, c'est pire qu'un croisement : le croisement se voit, la
superposition se cache — on ne voit qu'un trait là où il y en a quatre, et le schéma ment.
Les styles rangés l'excluent par construction (voir *Styles de liaisons*). Le style
**Classique**, lui, s'en défend ainsi :

- **Répartition des accroches** — les liaisons qui quittent un équipement par le même côté
  sont réparties le long de l'arête, **dans l'ordre de leurs destinations** : celle qui part le
  plus à gauche sort le plus à gauche, donc sans se croiser entre elles.
- **Couloirs** — celles qui emprunteraient malgré tout le même axe sur une portion commune
  sont rangées dans des couloirs voisins, comme des câbles dans un chemin de câbles. C'est un
  coloriage de graphe d'intervalles : une liaison qui ne gêne personne garde le couloir
  central, les autres s'écartent de part et d'autre.
- **Ce que vous avez tracé ne bouge pas** — une liaison avec des points de passage ou une
  accroche posée à la main garde exactement son tracé, et les autres s'écartent autour d'elle.
  Superposer deux liaisons reste donc possible : c'est alors une décision, pas un accident.
- **Mesure** — le compteur en bas du plan indique combien de couples de liaisons restent
  confondus. Sur le schéma d'exemple : **79 sans le mécanisme, 6 avec** — et aucun dans les
  styles rangés.
- La case *Mise en page → Écarter les liaisons superposées* (ou « masque les superpositions »
  à la voix) rend l'ancien comportement.

## Info-bulle et verrous

### Le détail au survol

Le schéma ne montre qu'une partie de ce qu'une liaison documente — c'est ce qui le garde
lisible. Le survol donne le reste, sans rien ouvrir ni déplacer : type et couches OSI, débit,
libellé, sous-réseau, VRF, protocole de routage, MTU, liaison de secours, puis **la
configuration de chaque extrémité côte à côte** (port, mode, VLAN, VLAN natif, agrégat, rôle
spanning-tree, adresse d'interface). L'info-bulle se place du côté où il reste de la place et
n'apparaît pas pendant un glisser.

### Deux verrous

Enregistrés **avec le schéma** : ils suivent le document, y compris après un export/import.

| Verrou | Ce qu'il empêche | Ce qui reste possible |
| --- | --- | --- |
| **Schéma** (`Verrouiller`) | Tout ce qui modifie le document : déplacer, ajouter, relier, supprimer, importer, disposer — à la souris, au clavier, à la voix | Naviguer, zoomer, replier, changer de mode ou de vue OSI, consulter les fiches, interroger, exporter |
| **Étiquettes** | Le replacement automatique et le déplacement des étiquettes | Tout le reste |

Le verrou du schéma est une **barrière unique posée dans le magasin d'état**, pas un
grisage de boutons : la voix, les raccourcis clavier, le glisser-déposer et les imports
passent tous par là. À la voix : « verrouille le schéma », « déverrouille les étiquettes ».

Verrouiller les étiquettes **inscrit leur position calculée dans le schéma** : elles ne
bougent plus, même si le schéma change autour d'elles.

## Étiquettes des liaisons

Une étiquette qui en recouvre une autre ne dit plus rien — et fait pire, elle fait croire
qu'on lit la valeur d'une liaison alors qu'on lit celle d'à côté. Elles sont donc placées,
pas seulement posées :

- chaque étiquette (débit, VLAN, port, adresse) se pose **à côté du trait**, au plus près de
  son point d'ancrage, à un emplacement qui ne recouvre **ni une boîte, ni une pastille
  d'agrégat, ni une autre étiquette** — l'application essaie des positions de plus en plus
  éloignées, de part et d'autre du trait puis le long de celui-ci, et retient la première
  libre. Le pas d'écartement suit la forme de l'étiquette — une hauteur en travers du trait,
  une largeur le long : un pas fixe ne dégageait jamais une étiquette large ;
- quand la place manque vraiment, elle retient le moindre recouvrement plutôt que d'empiler ;
- **une étiquette ne dépasse jamais 210 px** (moins de deux boîtes d'équipement). Au-delà,
  elle revient à la ligne — d'abord sur le point médian qui sépare les informations, puis sur
  la virgule des listes de VLAN, jamais au milieu d'un numéro ;
- **les listes de VLAN sont résumées** : les suites deviennent des intervalles (`5,6,7,9` →
  `5-7,9`) et, au-delà de six groupes, le reste se compte (`T 5,8,11,14,17,20 +64`). Un trunk
  de cœur porte couramment soixante-dix VLAN : recopiés tels quels, ils donnaient une étiquette
  de deux mètres de large qui traversait le plan. La liste entière reste dans l'info-bulle de
  la liaison et dans le dossier technique ;
- **glissez une étiquette** pour la mettre où vous voulez : un trait de rappel en pointillés
  la relie à sa liaison, elle suit l'équipement quand il se déplace, et les autres se replacent
  autour d'elle (une étiquette déplacée à la main est posée en premier) ;
- **double-clic** dessus pour revenir au placement automatique ; *Tracé auto* remet aussi les
  étiquettes de la liaison à leur place.

Sur le schéma d'exemple : **0 recouvrement** sur les 30 étiquettes de la vue d'ensemble, 6 sur
les 66 de la vue L2 (contre 41 avant).

### Choisir ce qui s'écrit

Trois cases indépendantes, dans l'inspecteur → *Mise en page* : **adresses IP**, **VLAN**,
**débits**. Elles valent pour les boîtes d'équipement comme pour les étiquettes de liaison, et
se commandent aussi à la voix (« masque les VLAN », « affiche les débits »).

Elles n'encombrent pas un plan pour les mêmes raisons et ne se masquent donc pas ensemble : on
veut couramment le plan d'adressage sans les listes de VLAN, ou les débits seuls pour parler
dimensionnement. Ce qui n'entre dans aucune des trois — ports, libellé, MTU, rôle STP, nom
d'agrégat — suit le mode de visualisation, comme avant.

## Croisements de liaisons

Deux traits qui se coupent sans rien indiquer se lisent comme un raccordement : on croit voir
une patte là où il n'y a qu'un croisement. En style **Classique**, NetSchema applique la
convention des schémas électriques — **la liaison du dessus enjambe l'autre par un petit
pont**. Les styles rangés n'en dessinent pas : deux liaisons n'y partagent jamais un tronçon,
un croisement s'y lit donc comme un croisement.

- Les croisements sont recalculés à chaque changement du schéma, segment par segment.
- Deux liaisons branchées sur le même équipement ne comptent pas comme un croisement à leurs
  abords : elles se rejoignent, c'est normal.
- Le pont revient à la liaison dessinée en dernier, celle qui passe visuellement au-dessus :
  le dessin dit la même chose que l'ordre d'empilement.
- Tous les ponts bombent du même côté, quel que soit le sens de parcours de la liaison.
- Le compteur en bas à droite du plan (« 4 croisement(s) enjambé(s) ») est un bon indicateur
  de lisibilité : moins il y en a, mieux le schéma est rangé.
- Se coupe dans *Mise en page → Enjamber les croisements de liaisons*, ou à la voix
  (« masque les croisements »).

## Tracé des liaisons

Le tracé automatique convient tant que le schéma reste rangé en couches ; dès qu'on veut
faire passer une liaison ailleurs, il faut pouvoir la prendre en main.

- **Poser un point de passage** : tirez le trait à l'endroit voulu, ou tirez l'une des
  poignées claires posées au milieu de chaque segment de la liaison sélectionnée. La
  liaison passe alors par ce point.
- **Déplacer** un point : glissez sa poignée bleue (aimantée à la grille si l'option est
  active). **Supprimer** : double-clic dessus.
- **Forme**, liaison par liaison (inspecteur → *Tracé*) : comme le schéma, orthogonale,
  directe ou **courbe**. Le réglage global — *Mise en page → Tracé des liaisons* — est celui
  du style Classique ; dans les autres styles, c'est le style qui trace.
- **En symboles, une liaison directe vise le centre des deux équipements** et s'arrête au
  bord de leur silhouette : elle ne barre plus le symbole ni son nom. Deux liaisons directes
  qui se suivraient sur le même axe sont écartées l'une de l'autre.
- **Côté d'accroche** imposé au départ et à l'arrivée : dessus, dessous, gauche, droite —
  ou automatique. C'est ce qui permet de faire sortir deux liaisons par des faces
  différentes du même équipement.
- **Tracé auto** (bouton de l'inspecteur) efface points de passage, forme et accroches.
- À la voix : « Tracé courbe », « Réinitialise le tracé » sur la liaison sélectionnée ;
  « style couloirs », « style peigne »… pour le plan entier.

### Où la liaison se branche

Le côté ne suffit pas toujours : sur un même bord, deux liaisons se superposent et l'on veut
parfois brancher *là*, précisément. Les deux extrémités de la liaison sélectionnée sont donc
des poignées (carrés verts) :

- **Glissez une extrémité sur la boîte d'un équipement** : **seize repères** apparaissent tout
  autour — les quatre coins, le milieu et les quarts de chaque côté. Le point le plus proche
  s'allume, et c'est là que la liaison se branche. Le point est mémorisé en proportion de la
  boîte : il suit l'équipement quand on le déplace et reste juste quel que soit le zoom.
- **Aimantation** : à moins de onze pixels d'un repère, l'accroche s'y cale. C'est ce qui rend
  le branchement *fixable* — sans elle, deux liaisons voisines arrivent à trois pixels l'une de
  l'autre et le schéma part de travers.
- **Placement libre** : **Alt** enfoncé désactive l'aimant, pour se poser entre deux repères.
- **Glissez-la sur un *autre* équipement** : la liaison change de destination sans être
  supprimée ni recréée — ses attributs (type, VLAN, débit, ports) sont conservés.
- **Amorce** : une accroche choisie à la main fait sortir la liaison perpendiculairement à la
  boîte sur quelques pixels avant de repartir. Sans elle, une accroche prise à revers ferait
  traverser l'équipement au trait.
- **Double-clic** sur une extrémité, ou bouton *Accroches auto* : retour au calcul
  automatique. À la voix : « Accroches automatiques ».
- **À la création** : en mode *Relier* (`L`), les repères s'affichent au survol de la boîte
  visée ; cliquer dessus fixe l'accroche, cliquer au centre laisse l'application choisir.

Les poignées sont dessinées au-dessus des équipements : un point de passage posé sur une
boîte reste attrapable. Elles n'apparaissent jamais dans les exports, et une liaison reportée
sur un bloc replié retrouve un tracé automatique — son tracé manuel ne vaut que pour ses
extrémités d'origine.

## Ranger le schéma : sélection, alignement, clavier

Ce qu'on attend d'un éditeur de schéma, et qui se fait autrement à la main :

- **Sélection au lasso** — <kbd>Maj</kbd> + glisser sur le fond trace un rectangle et
  sélectionne tout ce qu'il touche, équipements et annotations. Le glisser seul déplace la
  vue : c'est le geste le plus fréquent, il reste prioritaire.
- **Tout sélectionner** — <kbd>Ctrl</kbd>+<kbd>A</kbd>.
- **Flèches du clavier** — déplacent la sélection d'un pas de grille, d'un pixel avec
  <kbd>Alt</kbd> (le réglage fin), de cinq pas avec <kbd>Maj</kbd>. La dernière correction se
  fait au clavier, pas à la souris.
- **Aligner et répartir** — dès que deux équipements sont sélectionnés, l'inspecteur propose
  les six alignements (gauche, centre, droite, haut, milieu, bas) ; à partir de trois, la
  répartition à intervalles égaux, horizontale ou verticale. L'aimantation à la grille ne
  suffit pas : deux boîtes peuvent être sur la grille et décalées d'un pas.
- **N** — poser une note sur le plan, comme **L** bascule en mode Relier.

## Premier plan, arrière-plan

Deux boîtes qui se chevauchent, un équipement posé sur un cadre de zone, une grappe dense :
c'est l'ordre d'empilement qui décide de ce qu'on voit. Il se règle pour la sélection —
un équipement ou plusieurs, qui se déplacent alors d'un bloc :

| Action | Inspecteur | Clavier | Voix |
| --- | --- | --- | --- |
| Premier plan | *Plan d'affichage → Premier plan* | `Ctrl+Maj+F` | « Mets FW-01 au premier plan » |
| Arrière-plan | *Plan d'affichage → Arrière-plan* | `Ctrl+Maj+B` | « Place SW-ACC-A1 en arrière-plan » |
| Avancer d'un cran | *Plan d'affichage → Avancer* | `]` | « Avance FW-01 » |
| Reculer d'un cran | *Plan d'affichage → Reculer* | `[` | « Recule FW-01 » |

L'ordre est celui du schéma, pas de la vue : il est enregistré avec le projet et respecté à
l'export SVG et PNG. Les cadres de sites, de zones et de grappes restent toujours derrière les
équipements, et les liaisons sous les boîtes qu'elles relient.

## Niveaux 2 et 3 du modèle OSI

Un schéma d'infrastructure ne dit pas la même chose selon la couche regardée : le même
câble est un lien physique, un trunk 802.1Q et une interconnexion IP. L'application
documente les trois et bascule d'une lecture à l'autre **sans redessiner quoi que ce soit**.

### La vue OSI

Sélecteur dans la barre d'outils (ou `Ctrl+K` → « Vue OSI ») :

| Vue | Au milieu du trait | À chaque extrémité, côté équipement |
| --- | --- | --- |
| **Toutes couches** | Libellé libre et débit — la vue de travail | — |
| **L1 — physique** | Débit | Interface branchée (`Te1/0/1`) |
| **L2 — liaison** | MTU | Port, mode et VLAN (`T 20,40,50`, `A 20`), VLAN natif, agrégat, rôle spanning-tree |
| **L3 — réseau** | Sous-réseau, VRF, protocole de routage | Adresse de l'interface |

### Chaque bout de câble, de son côté

Un port et sa configuration n'appartiennent pas à la liaison mais à l'équipement où elle est
branchée. Au milieu du trait, « Gi1/0/1 ↔ Gi0/1 » oblige à deviner lequel est de quel côté, et
il n'y a pas de place pour dire que le trunk est racine ici et bloquant là. Chaque extrémité
porte donc sa propre étiquette, posée à la sortie de la boîte concernée — c'est ainsi que se
lisent les plans de brassage.

L'inspecteur d'une liaison suit le même découpage : les valeurs **communes aux deux
extrémités** (mode, VLAN, VLAN natif, MTU), puis un bloc **par côté**, nommé d'après
l'équipement (« Côté SW-CORE-01 », « Côté SW-DIST-BATA »), avec port, mode, VLAN, VLAN natif,
agrégat et rôle spanning-tree. Un champ laissé vide **hérite** de la valeur commune — affichée
en filigrane — de sorte qu'on ne saisit que ce qui diffère vraiment d'un équipement à l'autre :

- le **rôle spanning-tree**, qui diffère presque toujours (racine d'un côté, désigné ou
  alternatif de l'autre) ;
- le nom du **port-channel**, local à chaque châssis (`Po10` côté cœur, `Po1` côté
  distribution) ;
- un **trunk plus restreint** d'un côté que de l'autre ;
- le **VLAN natif**, quand il n'est pas symétrique.

*Inverser le sens* échange les deux côtés d'un bloc, configuration comprise.

En vue L2, une liaison qui ne transporte qu'un seul VLAN prend **la couleur de ce VLAN** :
les domaines de diffusion se lisent d'un coup d'œil.

Ce qui n'appartient pas à la couche regardée est **estompé** (l'alimentation disparaît
visuellement en L2, les commutateurs en L3) tout en gardant le contexte du schéma. La case
*Masquer ce qui n'est pas de cette couche* passe en vue stricte : les équipements et les
liaisons hors couche sont retirés, et un équipement qui n'a plus aucune liaison de cette
couche l'est aussi — on obtient un vrai schéma de niveau 3, réduit aux éléments routés.

### Ce qu'une liaison peut porter

Chaque liaison déclare les couches qu'elle documente (par défaut celles de son type : un
câble cuivre porte L1 et L2, un tunnel VPN seulement L3, un overlay VXLAN L2 au-dessus de L3)
puis, couche par couche :

- **L1** — interfaces de départ et d'arrivée, débit, type de média ;
- **L2** — mode du port (accès / trunk), VLAN transportés (`10,20,30-39`), VLAN natif,
  agrégat LACP (`Po1`), rôle spanning-tree (racine, désigné, alternatif, bloquant,
  port d'extrémité), MTU — chacun de ces champs (sauf le MTU) pouvant être précisé
  **extrémité par extrémité** ;
- **L3** — sous-réseau en CIDR, adresse de chaque extrémité, VRF, protocole de routage
  (statique, OSPF, BGP, EIGRP, IS-IS, RIP).

Les types de liaison eux-mêmes couvrent le cuivre, la fibre, le trunk/agrégat LACP, le
stack/MLAG/VSS, le lien WAN/MPLS, le tunnel VPN, le sans-fil, l'**overlay VXLAN/SD-WAN**, le
battement de cœur HA, la réplication, l'administration hors bande et l'alimentation.

### Plan d'adressage et contrôles

L'onglet **L2/L3** tient la table des VLAN — numéro, nom, sous-réseau, passerelle, couleur —
qui fait le lien entre le schéma de niveau 2 et celui de niveau 3. *Déduire du schéma*
reprend tous les VLAN déjà cités sur les équipements et les liaisons.

Les contrôles de cohérence tournent en continu :

- VLAN utilisé mais absent du plan d'adressage ;
- sous-réseau en notation invalide, ou partagé par deux VLAN ;
- passerelle hors de son sous-réseau ;
- adresse d'un équipement hors du sous-réseau de son VLAN ;
- adresse d'extrémité de liaison hors du sous-réseau de la liaison ;
- trunk sans VLAN déclarés, liaison de niveau 3 sans adressage ;
- MTU divergents entre les membres d'un même agrégat ;
- **boucle de niveau 2** : cycle entre commutateurs sans aucun rôle spanning-tree documenté.

Un clic sur un constat sélectionne les équipements et les liaisons concernés.

## Agrégats de liens : port-channels, LACP, MLAG

Deux câbles entre les mêmes équipements et un port-channel de deux membres se dessinent de la
même façon : deux traits. Ce n'est pourtant pas la même chose. Deux câbles indépendants, ce
sont deux chemins que le spanning-tree va arbitrer — un seul travaille. Un port-channel, c'est
**un seul lien logique** dont les débits s'additionnent et qui ne coupe pas quand un brin
tombe.

NetSchema matérialise donc les agrégats selon l'usage du métier : **un ovale encercle les
brins**, portant le nom du bundle et son débit — « Po21 · 2 × 10 Gb/s ». C'est le symbole
utilisé depuis les premiers EtherChannel, et le seul de la légende qui ne se devine pas — il y
figure donc explicitement dès qu'un agrégat existe.

### Déclarer un agrégat

- **Inspecteur → Niveau 2 — liaison → Agrégat (port-channel)** : `Po1`, `ag1`, `bond0`. Deux
  brins portant le **même nom** forment le faisceau. Le nom est local à chaque châssis : quand
  il diffère d'un bout à l'autre, il se saisit côté par côté juste en dessous.
- **Négociation de l'agrégat** : LACP actif, LACP passif, ou statique (mode « on », tracé en
  pointillés).
- **Import rapide** : `lag=Po1 lacp=actif` sur chacune des lignes de liaison.
- **Assistant** : il propose de déclarer l'agrégat quand il repère des liens parallèles non
  documentés.

### Ce que l'ovale raconte

| Situation | Dessin |
| --- | --- |
| Faisceau entre deux mêmes équipements (peer-link MLAG) | Ovale au milieu du faisceau |
| Agrégat multi-châssis (vPC, VSX, MLAG, VLT) | Ovale près du châssis qui porte le port-channel, les brins partant vers les deux boîtiers |
| Agrégat statique (sans LACP) | Ovale en pointillés |
| Agrégat incohérent | Ovale et étiquette en ambre, détail au survol |

Un clic sur l'ovale sélectionne tous les brins ; l'inspecteur résume le faisceau et le module
**Dossier** en dresse le tableau (porté par, vers, brins, débit cumulé, négociation,
multi-châssis, réserves).

### Déplacer, renommer, masquer

L'ovale se manipule comme le reste du plan — ce n'est pas une décoration imposée.

| Geste | Effet |
| --- | --- |
| **Glisser l'anneau** | Le fait coulisser le long du faisceau, sans jamais quitter les câbles |
| **Glisser l'étiquette** | La pose où l'on veut autour de l'ovale |
| **Double-clic sur l'anneau** | Replacement automatique |
| **Double-clic sur l'étiquette** | Renomme le port-channel sur tous ses brins à la fois |
| **Clic sur l'ovale** | Sélectionne les brins ; l'inspecteur résume le faisceau |

**Masquer un ovale en particulier** : sélectionnez un brin, puis décochez *Encercler ce
faisceau sur le plan* dans l'inspecteur. Le faisceau continue d'exister — le dossier, les
contrôles de cohérence et l'inventaire le voient toujours —, seul son ovale disparaît, et le
bandeau d'état le rappelle (« 1 agrégat sans ovale »). Pour tous les masquer d'un coup :
*Encercler les agrégats* dans Mise en page, ou « masque les agrégats » à la voix.

Le placement manuel vit sur les brins du faisceau : il est enregistré avec le document, suit
le schéma d'une page à l'autre, et s'annule d'un `Ctrl+Z` comme n'importe quelle retouche.

### Ce qui est contrôlé

- **débits inégaux** entre brins — 802.1AX demande des membres de même vitesse ;
- **MTU ou VLAN divergents** d'un brin à l'autre, alors que le bundle est un seul port logique ;
- **brin marqué « liaison de secours »** : dans un agrégat, tous les membres sont actifs ;
- **brin en rôle spanning-tree bloquant ou alternatif**, ce qu'un agrégat exclut ;
- **deux extrémités en LACP passif**, qui ne formeront jamais le bundle ;
- **agrégat multi-châssis sans mécanisme déclaré** côté réseau : sans vPC, VSX, MLAG, VLT ou
  pile, les deux châssis ne se présentent pas comme un seul ;
- **liens parallèles non déclarés en agrégat** : le schéma ne permet alors pas de trancher
  entre un port-channel et deux chemins arbitrés.

Les ovales se masquent depuis *Mise en page* (« Encercler les agrégats ») ou à la voix
(« masque les agrégats »), et disparaissent d'eux-mêmes en mode **Présentation**.

## Cadres de couche

Le placement automatique range les équipements par couches. Chaque couche porte un **cadre en
pointillés** que l'on reprend à la main :

| Geste | Effet |
| --- | --- |
| Poignée à gauche du cadre | **Déplace** toute la couche ; ses équipements sont épinglés |
| Bords dans le sens de la couche | **Étale ou resserre** les équipements autour du centre |
| Bords en travers | **Agrandit ou réduit le cadre** sans déplacer les équipements |
| Double-clic sur le nom | **Renomme** la couche |

Les cadres suivent la case *Afficher les noms de couches* et ne figurent pas dans les exports.
Les poignées sont dessinées au-dessus des liaisons : sans cela, le tracé de saisie d'un lien
les recouvrirait et personne ne pourrait les attraper.

## Marques constructeurs

Chaque boîte porte le **monogramme de son constructeur**, dès que le champ *Constructeur* ou le
modèle permet de le reconnaître — une centaine de fabricants sont connus, des équipementiers
réseau aux automates industriels, aux onduleurs et aux opérateurs français, avec la couleur de
la marque.

Ce sont volontairement des **initiales dessinées par l'application**, pas les logos officiels :
un logo est une marque déposée que l'on n'a pas le droit de redistribuer dans un logiciel, et
un schéma exporté circule — vers un client, un prestataire, un appel d'offres.

**Pour afficher vos logos officiels**, déposez les fichiers dans `public/logos/` (SVG de
préférence, PNG accepté, 512 Ko au plus) et déclarez-les dans `public/logos/index.json` :

```json
{ "Cisco": "cisco.svg", "Fortinet": "fortinet.svg", "Aruba": "aruba.png" }
```

Le nom de gauche est comparé sans accents ni casse ; il peut être celui saisi dans la fiche ou
le nom canonique de la marque. Sur une installation Windows, le dossier est
`C:\Apps\NetSchema\web\logos` : déposer un fichier et mettre `index.json` à jour suffit, sans
réinstaller ni redémarrer le service, et le dossier est conservé d'une mise à jour à l'autre.
Les logos sont **intégrés aux exports** (SVG, PNG, page
interactive) : le fichier produit reste lisible sans accès au serveur. Le dossier livré est
vide — c'est votre licence d'utilisation qui s'applique, pas celle de l'application.

La reconnaissance marche aussi sans le champ *Constructeur* : « Catalyst C9300-48P » donne
Cisco, « FortiGate 100F » donne Fortinet, « Smart-UPS SRT 5000 » donne APC.

## Catalogue d'équipements

Le catalogue est décrit **en données, pas en code** : un type d'équipement est une ligne
(identifiant, libellé, couche, famille, pictogramme, synonymes de recherche) qui désigne un
pictogramme du registre d'icônes. Ajouter une technologie ne demande donc ni composant à
écrire, ni dessin, ni compilation.

### Ce qu'il contient (version 2026.2, 7 lots embarqués, ~90 types)

| Lot | Contenu |
| --- | --- |
| **Socle réseau** | Internet, opérateur, routeur, pare-feu, répartiteur, switches cœur / distribution / accès, Wi-Fi, serveur, hyperviseur, stockage, sauvegarde, témoin, postes, onduleur, PDU |
| **Réseau moderne** | Boîtier SD-WAN, point de présence SASE/SSE, CDN / edge, filtrage anti-DDoS, routeur 5G/LTE, modem / ONT opérateur, liaison satellite, pont Wi-Fi / faisceau hertzien, multiplexeur DWDM, switches **spine** et **leaf** (fabric VXLAN/EVPN), **switch SAN Fibre Channel**, TAP / packet broker, borne **Wi-Fi 7**, **contrôleur Wi-Fi (WLC)**, **contrôleur réseau / SDN**, concentrateur VPN, passerelle API, maillage de services, DNS/DHCP/IPAM, serveur de temps NTP/PTP |
| **Sécurité & Zero Trust** | NGFW, WAF, IDS/IPS, **ZTNA**, passerelle SSE (SWG/CASB), sécurité de la messagerie, NAC 802.1X, bastion, PAM, identité/SSO/MFA, SIEM, SOAR, EDR/XDR, HSM, autorité de certification, scanner de vulnérabilités, DLP, MDM/UEM, leurre |
| **Cloud & conteneurs** | Région cloud, VPC, interconnexion cloud, cluster Kubernetes, plan de contrôle et nœuds K8s, registre d'images, fonction serverless, file de messages, base managée, stockage objet, **serveur GPU / IA**, agent CI/CD |
| **Datacenter & salle** | Nœud hyperconvergé, bare metal, baie NVMe / NVMe-oF, sauvegarde immuable / bande, baie, supervision NMS, caméra IP, groupe électrogène, climatisation |
| **Câblage & exploitation** | Panneau de brassage, convertisseur optique, serveur de console (accès hors bande) |
| **Voix & collaboration** | IPBX / serveur de téléphonie, passerelle voix / trunk SIP, contrôleur de session (SBC), borne DECT, salle de visioconférence |

Un huitième lot, **OT / industriel** (switch industriel sur rail DIN, automate, SCADA,
passerelle IT/OT, capteur IoT), est livré dans `public/catalog/` : il n'est pas compilé dans
l'application mais chargé au démarrage — c'est la démonstration du mécanisme de mise à jour.

### Trois façons de le mettre à jour

1. **Déposer un fichier** — un lot `.json` dans le dossier `catalog/` livré à côté de
   l'application, référencé dans `catalog/index.json`. Rechargez la page : les nouveaux types
   sont là. Aucune recompilation, aucun déploiement applicatif.
2. **Pointer une source distante** — onglet *Catalogue* → *Source distante* : l'URL d'un
   dossier contenant `index.json` (serveur interne, dépôt d'entreprise), puis
   *Vérifier les mises à jour*. Chaque poste suit ainsi le catalogue de l'organisation.
3. **Créer ou importer depuis l'application** — onglet *Catalogue* : créer un type maison
   (nom, famille, couche, pictogramme choisi dans une grille, synonymes), importer un lot reçu
   d'un collègue, exporter ses propres types pour les partager.

Un schéma qui référence un type absent du poste reste ouvrable et modifiable : le type
inconnu s'affiche avec un pictogramme neutre plutôt que de disparaître.

Format d'un lot :

```json
{
  "id": "mon-lot",
  "title": "Équipements maison",
  "version": "2026.1",
  "devices": [
    {
      "id": "passerelle-edi",
      "label": "Passerelle EDI",
      "rank": 2,
      "icon": "gateway-api",
      "family": "Métier",
      "aliases": ["edi", "b2b"],
      "infrastructure": true,
      "critical": true
    }
  ]
}
```

`rank` est la couche (0 Internet/WAN → 8 énergie), `icon` un identifiant du registre
(la grille de l'onglet *Catalogue* les montre tous), `infrastructure` et `critical` font
entrer le type dans l'analyse de haute disponibilité.

## Annoter le schéma

Un schéma d'infrastructure ne se limite pas à des boîtes et à des traits : il porte des
réserves (« lien opérateur B en cours de commande »), des périmètres qui ne sont pas des zones
du modèle (un lot de travaux, une phase de migration) et des renvois. Sans quoi ces
informations finissent dans un courriel que plus personne ne retrouve six mois plus tard.

Trois outils, dans la barre d'outils (*Note*, *Cadre*, *Flèche*) :

| Annotation | Ce qu'elle fait |
| --- | --- |
| **Note** | Un texte sur fond teinté, avec une bande de couleur à gauche — lisible même imprimée en noir et blanc. Le texte revient à la ligne tout seul. |
| **Cadre** | Un rectangle en pointillés avec un libellé, pour délimiter un périmètre qui n'est pas une zone du schéma. Il se dessine en arrière-plan, sous les équipements. |
| **Flèche** | Un renvoi, avec un libellé facultatif. La pointe est dessinée trait par trait, et non avec un marqueur SVG — plusieurs visionneuses et le rendu PNG ignorent les marqueurs, les flèches y disparaîtraient. |

Elles se déplacent au glisser, se redimensionnent par la poignée du coin (les deux bouts pour
une flèche), s'éditent au double-clic sur le plan (Maj+Entrée pour une nouvelle ligne) ou dans
l'inspecteur, et se colorent parmi six teintes. Elles appartiennent au document : elles suivent
les pages, l'enregistrement, le serveur, et partent dans tous les exports.

À la voix : « ajoute une note Migration prévue au troisième trimestre », « encadre Lot 2
bâtiment B », « ajoute une flèche ».

## Cartouche et légende

**Le cartouche**, au sens du dessin technique : organisation, référence du document, indice de
révision, date, auteur, état (brouillon, pour revue, validé) et mention de diffusion (interne,
diffusion restreinte, confidentiel). Il se remplit dans l'inspecteur, section *Document*, et se
dessine sous le schéma — donc dans le SVG, le PNG, la page interactive et le dossier technique.

Un schéma d'infrastructure circule : il est joint à un marché, envoyé à un prestataire,
ressorti deux ans plus tard pendant un incident. Sans indice de révision ni mention de
diffusion, personne ne sait s'il a le bon, ni s'il a le droit de le transmettre.

**La légende** est construite à partir de ce que la page contient réellement — les types de
liaison utilisés, avec leur trait et leur nombre, puis les familles d'équipements présentes.
Une légende figée mentirait vite : elle énumérerait des types absents et tairait les nouveaux.

Le cadrage *Ajuster* tient compte des annotations, de la légende et du cartouche.

## Matrice de flux

Module **Flux**. Qui a le droit de parler à qui, avec quel service, et pourquoi. C'est la pièce
que réclament la revue de sécurité, l'homologation et l'exploitation du pare-feu — et qui, tenue
dans un tableur à côté du schéma, diverge au bout de trois mois.

Chaque ligne porte : source, destination, service applicatif, protocole et ports, décision
(autorisé, refusé, à étudier), justification, demandeur, protection (TLS, IPsec…). Les
extrémités se désignent avec les mots du réseau — un nom de zone, de site ou d'équipement ; la
saisie propose ceux du schéma.

**Chaque ligne est contrôlée contre le schéma**, et c'est ce qui distingue cette matrice d'un
tableur :

- source ou destination qui n'existe nulle part dans le schéma ;
- **aucun équipement de filtrage sur le chemin** : le flux n'est contrôlé nulle part ;
- **traversée d'un lien opérateur, d'Internet ou d'un cloud sans protection déclarée** ;
- VLAN absent d'un trunk du chemin, MTU hétérogène, liaison bloquée par spanning-tree ;
- justification absente, protocole non précisé, ouverture en « any ».

*Proposer d'après le schéma* amorce la matrice : une ligne « à étudier » par couple de zones
réellement reliées, à qualifier ensuite. L'import et l'export **CSV** (point-virgule, ouvert
sans question par Excel en français) permettent de reprendre une matrice existante et de la
rendre à qui la demande. Elle part aussi dans la page interactive et dans le dossier technique.

## Tracer un chemin

Même module, en bas. « Par où passe le flux du poste comptable vers le serveur de paie ? » est
la question qu'on pose devant un schéma, et celle à laquelle un schéma seul répond mal dès
qu'il dépasse trente boîtes.

Deux listes, et l'application calcule le chemin le plus court, puis les chemins de secours —
**réellement indépendants** : un chemin de secours qui emprunte un équipement intermédiaire du
premier n'est pas un second chemin, c'est une illusion de redondance, et il n'est pas compté
comme tel.

Pour chaque chemin, elle indique les sauts, les **équipements de filtrage traversés**, les
équipements qui routent, le **maillon le plus lent** (d'après les débits saisis), et ce qui
mérite d'être dit : MTU hétérogène, VLAN manquant sur un trunk, liaison bloquée par
spanning-tree, emprunt d'une liaison de service (administration, réplication, alimentation) qui
n'est pas un chemin de production, deux zones différentes reliées sans aucun point de contrôle.

Sélectionner deux équipements sur le schéma remplit les deux listes ; *Montrer sur le schéma*
resélectionne le chemin trouvé sur le plan.

## Dossier : complétude, dossier technique, comparaison

Module **Dossier**. Trois choses qui répondent au même moment du travail — celui où l'on remet
le document.

### Complétude

Un schéma juste mais incomplet coûte cher au premier incident : la baie n'est pas renseignée,
le responsable est parti, la garantie a expiré l'an dernier, le VLAN 40 n'est documenté nulle
part. Ces manques ne se voient pas en regardant le dessin — ils se comptent.

Le contrôle passe **tout le document** (toutes les pages) : cartouche incomplet, titre par
défaut, équipements sans zone, équipements sans aucune liaison, noms en double, **adresses IP
attribuées deux fois**, **recouvrement de sous-réseaux**, VLAN utilisés mais absents du plan
d'adressage, matériel et numéros de série manquants, responsables, garanties expirées ou qui
expirent dans moins de quatre mois, équipements en stock ou retirés mais encore câblés,
équipements non implantés alors que des baies existent, **baies en surcapacité**, absence
d'administration hors bande, données sans sauvegarde au schéma, points de défaillance unique,
flux à corriger.

Chaque constat dit **ce qu'il y a à faire** et mène d'un clic aux équipements concernés. Une
note sur 100 et sept indicateurs de remplissage (zone, matériel, numéro de série, responsable,
implantation, débits, interfaces) permettent de suivre le progrès d'une revue à l'autre — la
note est un indicateur, pas un couperet.

### Dossier technique imprimable

Un bouton produit **une page HTML mise en page pour l'impression** : page de garde et
cartouche, sommaire, les schémas, l'inventaire des équipements, les liaisons avec la
configuration de leurs deux extrémités, le plan d'adressage, l'implantation en baies avec la
**puissance installée par baie**, la matrice de flux, puis les réserves (complétude et haute
disponibilité). Ouvrir le fichier et imprimer en PDF suffit, sur n'importe quel poste.

C'est le choix qui évite d'embarquer une bibliothèque PDF dans l'application : le navigateur
sait déjà faire, et le fichier intermédiaire reste lisible, archivable et modifiable.

### Comparer deux versions

« Qu'est-ce qui a changé depuis la version de mars ? » Ouvrez le projet `.json` précédent : la
comparaison se fait **sur les données, pas sur le dessin**. Un équipement déplacé n'est pas une
modification ; un port renommé, un VLAN retiré d'un trunk, une garantie mise à jour en sont.

Les équipements sont appariés par identifiant, puis par nom — un équipement supprimé puis
recréé reste le même aux yeux d'une revue de changement. Le rapport liste les ajouts, les
suppressions et, champ par champ, ce qui a changé (avant → après), pour les équipements, les
liaisons, les VLAN, les baies, les flux et les pages.

## Simplifier une architecture complexe

Les outils pensés pour que trente ou cent équipements restent lisibles :

- **Recherche dans la palette** — « k8s », « waf », « fortigate », « borne » : les types
  répondent à leurs synonymes, pas seulement à leur nom exact.
- **Palette de commandes `Ctrl+K`** — une seule entrée pour tout : lancer une action, ajouter
  n'importe quel type du catalogue, ou retrouver un équipement du schéma et s'y rendre.
- **Repli des groupes** — un site, une zone ou une grappe se replie en **un bloc unique**
  portant le nombre d'équipements qu'il contient ; les liaisons internes disparaissent, les
  liaisons externes sont reportées sur le bloc et dédoublonnées. Double-clic pour l'ouvrir.
  Les rangées vidées sont resserrées automatiquement.
- **Niveau de détail** — *complet*, *sans les postes ni l'énergie*, *synthèse* (jusqu'à la
  distribution) : trois vues du même schéma, sans rien supprimer.
- **Import rapide `Ctrl+I`** — coller une liste plutôt que poser les équipements un par un.
  Le type accepte l'identifiant, le libellé ou un synonyme ; absent, il est deviné d'après le
  nom (`SW-…` → switch, `FW-…` → pare-feu). Un équipement déjà présent est retrouvé par son
  nom et mis à jour au lieu d'être dupliqué.

  ```
  vlan 20 ; Bureautique ; 10.10.20.0/24 ; 10.10.20.254
  SW-CORE-01 ; switch cœur ; ip=10.10.0.11 ; site=Siège ; cluster=CORE-MLAG ; role=aa ; bascule=mlag
  FW-01 -> SW-CORE-01 : fibre 10 Gb/s subnet=10.0.0.0/29 ipa=10.0.0.2 ipb=10.0.0.5 routage=ospf
  SW-CORE-01 -> SW-DIST-A : fibre vlans=20,40,50 mode=trunk lag=Po10 mtu=9000 stp=racine
  FW-02 -> SW-CORE-01 : fibre !          # « ! » = liaison de secours
  ```

  Une ligne commençant par `vlan` alimente le plan d'adressage : numéro, nom, sous-réseau,
  passerelle, commentaire. Le collage peut donc décrire le plan VLAN, les équipements et les
  liaisons d'un seul tenant.

  Les champs de niveau 1, 2 et 3 s'écrivent directement sur la ligne de liaison :
  `porta=`, `portb=`, `debit=`, `vlans=`, `mode=`, `natif=`, `lag=`, `lacp=`, `mtu=`, `stp=`,
  `subnet=`, `ipa=`, `ipb=`, `vrf=`, `routage=`. Sur la ligne d'un équipement, `bascule=`
  renseigne le mécanisme de haute disponibilité (`vss`, `vpc`, `fgcp`, `vsphere-ha`…),
  `role=` son rôle (`actif`, `passif`, `actif/actif`, `temoin`) et `couche=` la couche du
  schéma, de 0 à 8, quand la couche déduite du type ne convient pas — un switch
  d'interconnexion placé entre le pare-feu et le cœur, par exemple, tomberait sinon en
  distribution, sous le cœur qu'il dessert.

- **Type de liaison déduit** — deux pare-feu d'une même grappe se relient par un battement de
  cœur, deux switches cœur par un lien de pile, un onduleur par une liaison électrique. Le
  type reste modifiable.
- **Duplication `Ctrl+D`** — le nom est incrémenté (SW-ACC-A1 → SW-ACC-A2) et les liaisons
  internes à la sélection sont dupliquées.
- **Modèles d'architecture** — sept blocs HA prêts à insérer (voir plus bas).

## Analyse d'impact : « que se passe-t-il si… »

Onglet **Impact** de l'inspecteur. On désigne ce qui tombe — un switch, un câble, plusieurs à
la fois — et le schéma répond aussitôt. Rien n'est modifié : la simulation vit à côté du
document et s'efface d'un clic.

| Couleur | État | Sens |
| --- | --- | --- |
| Rouge | **En panne** | Déclaré hors service dans l'hypothèse en cours |
| Orange | **Isolé** | Plus aucun chemin vers le réseau |
| Ambre | **Ne tient qu'à un fil** | Encore joignable, mais la prochaine panne l'emporte |

Le panneau donne le compte, la part d'équipements encore joignables, la liste des isolés, et
pour chaque équipement fragile **le point de passage dont il dépend désormais**. Une dernière
section, *Par quoi commencer*, classe les équipements par l'effet de leur arrêt pris un par un :
le haut de la liste est ce qu'il faut doubler en premier.

Le calcul suit la pratique des réseaux : des **points de référence** (les accès opérateur et le
périmètre, à défaut le cœur), une **joignabilité** calculée sur le graphe amputé, puis, pour
chaque équipement encore joignable, l'essai de chaque autre équipement comme panne suivante —
c'est ce qui fait ressortir les points de passage uniques d'un réseau déjà entamé. Les liaisons
de service (battement de cœur, réplication, administration hors bande, alimentation) ne
comptent pas comme chemin de données.

### Ce que l'analyse lit au niveau 2

- **VLAN et trunks** : un VLAN n'est transporté que s'il est autorisé **aux deux extrémités**
  du trunk — l'intersection des deux listes, comme sur un vrai commutateur. Le rapport nomme
  les VLAN interrompus (avec leur libellé du plan d'adressage) et les équipements qu'ils
  desservaient.
- **Ports d'accès** : un port en accès ne porte que son VLAN ; les équipements qui en dépendent
  tombent avec lui. Les ports concernés sont listés avec leur mode, prêts à recopier dans un
  ticket d'intervention.
- **Trunk de secours incomplet** : quand un chemin physique subsiste mais n'autorise pas le
  VLAN, l'analyse le dit explicitement plutôt que de conclure à une coupure. C'est l'erreur de
  configuration la plus banale, et la plus pénible à trouver le jour de la panne.
- **Spanning-tree** : un lien en état alternatif ou bloqué ne transporte rien en temps normal,
  mais reprend après convergence. Il est écarté de l'état nominal, compté dans l'état
  d'après-panne, et signalé — avec le délai à attendre : 1 à 3 s en RSTP/MSTP, jusqu'à 50 s en
  spanning-tree historique.

### Des constats, pas des chiffres

Chaque point est rédigé en trois temps — **ce que l'on voit**, **ce que cela implique**, **ce
qu'il faut faire** — classé par gravité (critique, majeur, mineur, information). Le bouton
*Copier l'analyse* met le tout dans le presse-papiers, à coller dans un ticket ou un compte
rendu d'incident.

Exemple, pour l'arrêt d'un switch de distribution sur le schéma d'exemple :

> **[Critique] VLAN 20 (Bureautique Bât. A) interrompu pour 2 équipement(s) sur 2**
> Plus aucune liaison ne transporte le VLAN 20 vers SW-ACC-A1, Postes Bât. A.
> *À faire : prévoir un second chemin de niveau 2 pour le VLAN 20, ou router ce segment plutôt
> que l'étendre.*

À la voix : « simule la panne de SW-CORE-01 », « débranche la liaison entre SW-CORE-01 et
FW-01 », « quel est l'impact », « rétablis ».

## Haute disponibilité

### Ce que le modèle sait décrire

| Notion | Où |
| --- | --- |
| Grappe (cluster) et rôle : actif, passif, actif/actif, témoin de quorum | Inspecteur → bloc « Haute disponibilité » ; badge sur l'équipement |
| **Mécanisme de bascule** (vPC, VSX, FGCP, ClusterXL, vSphere HA, MetroCluster…) | Inspecteur → *Mécanisme de bascule*, liste filtrée par type d'équipement et par constructeur |
| Adresse virtuelle VRRP / HSRP / VIP de répartiteur | Champ *Adresse virtuelle*, affichée sur le cadre de la grappe |
| Battement de cœur, stack / MLAG / VSS, agrégat LACP | Types de liaison |
| Réplication / synchronisation, administration hors bande, alimentation | Types de liaison |
| Liaison de secours | Case « Liaison de secours » (tracé en pointillés) |
| Site physique (siège, site de secours, site tiers) | Champ *Site* + cadre de site |
| Double alimentation A/B | Case « Double alimentation », marque ⚡ A/B sur l'équipement |
| Équipements dédiés : nœud hyperviseur, témoin de quorum, sauvegarde, onduleur, PDU | Palette |

### Le mécanisme de bascule, pas seulement « la grappe »

« Deux pare-feu en grappe » ne veut rien dire tant qu'on n'a pas dit lequel : un **FGCP**
Fortinet, un **ClusterXL** Check Point et un **chassis cluster** SRX ne se câblent pas pareil,
ne basculent pas dans le même temps et ne tombent pas pour les mêmes raisons. Un **empilement**
Cisco et une paire **VSX** Aruba se ressemblent sur un schéma et n'ont rien à voir en
exploitation : le premier n'a qu'un plan de contrôle — une mise à jour logicielle emporte les
deux châssis — le second en a deux.

### Plan de contrôle, plan de données : qui décide, qui achemine

Une grappe fait deux choses, et un schéma n'en écrit qu'une. Le **plan de contrôle** décide : il
porte la configuration, les protocoles, l'élection. Le **plan de données** achemine. Les rôles
*actif* et *passif* notés sur les équipements décrivent le premier — et c'est le second qui sert
à dimensionner. Confondre les deux mène à des conclusions fausses dans les deux sens : croire
qu'un membre chôme alors qu'il porte la moitié du trafic, ou compter sur deux équipements alors
qu'un seul travaille.

La question est donc posée à chacun des 65 mécanismes, et la réponse s'affiche partout où le
rôle apparaît : fiche du mécanisme dans l'inspecteur, infobulle d'équipement, panneau *Haute
dispo*, colonne **Plan de données** du dossier technique.

| Réponse | Mécanismes | Ce qu'il faut en faire |
| --- | --- | --- |
| **Tous les membres acheminent** | 35 — châssis virtuel, vPC / VSX / MLAG / VLT, GLBP, passerelle anycast EVPN, FGSP, actif/actif PAN-OS, paire HA NetApp, cluster de contrôleurs Wi-Fi, double chaîne 2N… | Aucun membre n'est en veille. Au-delà de 50 % de charge par membre sur une paire, l'incident sature le rescapé — le piège du 2N, et le même calcul pour un cœur de réseau. |
| **Un seul membre achemine** | 14 — VRRP et HSRP par groupe, actif/passif PAN-OS, HA SNS, basculement Secure Firewall, paire HA NetScaler, HA SSO et N+1 Wi-Fi, Synology SHA, Peer Persistence, secours 4G/5G… | Le veilleur ne voit passer **aucun paquet** avant la bascule. Il doit être dimensionné comme l'actif, et sa capacité n'est éprouvée que le jour où elle sert : testez la bascule en charge. |
| **Selon le mode configuré** | 15 — FGCP, ClusterXL, chassis cluster SRX, FireCluster, HA Sophos XGS, F5 DSC, keepalived, WSFC, Pacemaker, groupe de disponibilité SQL, multihoming BGP… | Déclarez le rôle des membres : sans lui, ni le dimensionnement ni le câblage ne sont décidables. L'analyse le signale comme une réserve du dossier. |

**Les faux actif/actif**, que la base signale au cas par cas : en FGCP actif/actif le maître
reçoit tout le trafic et ne délègue que l'inspection ; en ClusterXL Load Sharing unicast tout
entre par un membre pivot ; en actif/actif PAN-OS chaque session appartient à un seul membre et
HA3 lui renvoie les paquets. Dans les trois cas le débit ne double pas.

**Les faux actif/passif**, symétriquement : un châssis virtuel élit un actif et un veilleur au
plan de contrôle, et pourtant tous ses membres commutent. C'est le seul cas où le rôle déclaré
ne décrit pas le plan de données — l'application y accepte donc *actif / passif* comme
*actif / actif*, et rappelle que « passif » ne veut pas dire « en veille ».

L'application embarque une base de **65 mécanismes**, classés en dix familles et
rattachés aux types d'équipements et aux constructeurs qui les mettent en œuvre :

| Famille | Mécanismes |
| --- | --- |
| **Châssis et empilement** | *empilement* : StackWise, VSF, IRF, Virtual Chassis, SummitStack, iStack/CSS — *paire de châssis* : StackWise Virtual (VSS), vPC, VSX, MLAG, VLT, MC-LAG, M-LAG, EVPN multihoming (ESI-LAG) |
| **Passerelle (niveau 3)** | VRRP, HSRP, GLBP, passerelle anycast distribuée EVPN |
| **Pare-feu** | FGCP, FGSP, HA PAN-OS actif/passif et actif/actif, ClusterXL, chassis cluster SRX, failover Secure Firewall, HA SNS, FireCluster, HA Sophos XGS |
| **Répartiteurs** | F5 DSC (traffic groups), paire HA NetScaler, keepalived/VRRP logiciel |
| **Calcul** | vSphere HA, vSAN étiré + témoin, Nutanix RF2/RF3, Nutanix Metro, WSFC, Proxmox/Corosync, Scale Computing, Pacemaker |
| **Stockage** | Baie à deux contrôleurs, paire HA NetApp, MetroCluster, ActiveCluster, Peer Persistence, PowerStore Metro, HyperMetro, Synology SHA, sauvegarde 3-2-1-1-0 |
| **Contrôleurs Wi-Fi** | HA SSO, N+1, cluster Aruba, cluster SmartZone |
| **Services** | DNS/DHCP redondé, annuaire multi-contrôleurs, groupe de disponibilité SQL, grappe IPBX |
| **WAN** | Multihoming BGP, SD-WAN double concentrateur, secours 4G/5G |
| **Énergie** | Double chaîne 2N, onduleurs N+1 |

Chaque mécanisme porte ce qu'un architecte rappellerait en revue : le **nombre de membres**
admis, la **liaison à câbler** entre eux et son nom d'usage (peer-link, HA1/HA2, control link
+ fabric link, lien SVL…), la nécessité d'un **témoin**, l'**adresse virtuelle** attendue, les
**rôles cohérents**, l'**ordre de grandeur de la bascule**, et le piège propre au mécanisme.

**Ce que l'analyse en fait** — au-delà des contrôles de grappe existants :

- mécanisme **non documenté** : l'application en **propose un** d'après le constructeur, le
  type d'équipement et la liaison déjà tracée (bouton *Déduire* du panneau Haute dispo, ou
  `Ctrl+K` → « déduire le mécanisme ») ;
- mécanisme **incohérent avec le matériel** — un vPC déclaré sur un Aruba, un VSX sur un Nexus ;
- mécanisme **incohérent avec la gamme**, ce que le constructeur seul ne suffit pas à voir :
  vPC est un mécanisme Nexus et non Catalyst, VSX s'adresse aux CX 8000 et non aux CX 6000.
  L'application nomme alors le mécanisme attendu sur ce matériel (« sur un C9500, c'est
  StackWise Virtual ») ;
- **mécanismes divergents** entre les membres d'une même grappe ;
- **nombre de membres** hors des bornes du mécanisme (ClusterXL 2 à 5, FGCP 2 à 4, cluster
  SmartZone 3 au minimum, Nutanix RF2 3 nœuds…) ;
- **liaison de synchronisation absente**, nommée dans les termes du mécanisme ;
- **témoin d'arbitrage manquant** là où il est indispensable (MetroCluster, ActiveCluster,
  vSAN étiré, Nutanix Metro, WSFC à deux nœuds) ;
- **plan de contrôle commun** signalé explicitement : la grappe protège du matériel, pas d'un
  bogue logiciel ni d'une mise à jour ratée ;
- **rôle incohérent** avec le mécanisme (un « actif/passif » déclaré sur un mécanisme qui
  répartit la charge, et inversement).

Le mécanisme se retrouve dans l'info-bulle de l'équipement, dans la liste des grappes du
panneau *Haute dispo*, dans la fiche de la page interactive exportée et dans une section
**Haute disponibilité** du dossier technique — un tableau par grappe : membres et rôles,
mécanisme, bascule attendue, ce qu'il faut câbler entre les membres, témoin, adresse
virtuelle et réserves.

### Cas détaillé : la haute disponibilité Palo Alto

Les pare-feu Palo Alto sont le cas où « la grappe » recouvre le plus de choses différentes ;
l'application distingue donc quatre mécanismes plutôt qu'un seul.

| Mécanisme | Membres | À câbler | Bascule |
| --- | --- | --- | --- |
| **HA actif / passif (PAN-OS)** | 2 | HA2 (sessions) + **HA1** (contrôle) obligatoires, HA1-backup conseillé, HA2-backup facultatif | < 1 s, 2 à 3 s si le contrôle de chemin déclenche |
| **HA actif / actif (PAN-OS)** | 2 | HA2 + **HA1** + **HA3** (réacheminement niveau 2) obligatoires | pas de bascule pour les flux déjà pris par le survivant |
| **Grappe HA (HA4)** | 2 à 16 | HA4 entre membres, **en plus** des paires HA1/HA2 existantes | reprise par un autre membre, sessions conservées |
| **HA Panorama** | 2 | synchronisation de configuration entre les deux serveurs | administration seule — le trafic n'est pas concerné |

Ce que l'analyse vérifie au-delà du simple « mécanisme renseigné » :

- **la gamme**, et pas seulement le constructeur : l'actif/actif demande une PA-3400 ou
  au-dessus, ou une VM-Series. Un actif/actif déclaré sur une **PA-450** ou une PA-820 est
  signalé, avec le mécanisme attendu sur ce matériel ;
- **le nombre de liaisons** : l'actif/passif en demande deux (HA1 + HA2), l'actif/actif trois
  (HA1 + HA2 + HA3). Une paire actif/actif avec un seul lien tracé est signalée comme
  incomplète, en nommant le lien manquant ;
- **l'adresse virtuelle** : elle est attendue en actif/actif (adresses flottantes), et son
  absence en actif/passif est **normale** — les deux boîtiers portent les mêmes interfaces et
  le passif reprend les adresses par ARP gratuits. L'application ne réclame donc pas de VIP
  sur une paire actif/passif, contrairement à un VRRP ;
- **les rôles** : `actif/actif` déclaré sur un mécanisme actif/passif, et inversement.

Les réserves propres au constructeur sont rappelées dans le dossier technique : le passif ne
traite aucun trafic (une paire sécurise le débit, elle ne le double pas), les sessions
déchiffrées ne sont pas synchronisées et se rétablissent après bascule, l'actif/actif ne va
pas deux fois plus vite — il répond aux topologies asymétriques, et Palo Alto recommande
lui-même l'actif/passif hors de ce cas. Le piège le plus fréquent en production est rappelé
tel quel : **sans HA1-backup, un seul câble de contrôle coupé suffit à ce que les deux
boîtiers se croient actifs**.

### Modèles prêts à l'emploi

Onglet **Haute dispo** → *Modèles haute dispo*. Chaque modèle arrive au centre de la vue,
déjà câblé et déjà décrit (grappe, rôles, VIP, battement de cœur) ; il ne reste qu'à le
raccorder au schéma et à relancer le placement automatique. Les noms de grappes déjà
utilisés sont suffixés automatiquement.

- **Pare-feu actif / passif** — deux pare-feu, synchro HA, VIP partagée.
- **Cœur redondé MLAG** — deux switches cœur en MLAG, distribution en double attachement.
- **Ferme derrière répartiteurs actif / actif** — deux LB, trois serveurs, synchro de sessions.
- **Cluster d'hyperviseurs + témoin** — trois nœuds, stockage partagé, quorum.
- **Double adduction opérateur** — deux opérateurs, deux routeurs VRRP, liens croisés.
- **Second site (plan de reprise)** — interconnexion inter-sites, réplication, témoin tiers.
- **Double chaîne électrique A/B** — deux onduleurs, deux bandeaux PDU.

### Analyse automatique

L'onglet **Haute dispo** recalcule en continu une note de robustesse et la liste des constats ;
un clic sur un constat sélectionne les équipements concernés, et les points critiques sont
marqués d'une pastille rouge sur le schéma.

- **Points de défaillance uniques** — calcul des points d'articulation du graphe (algorithme
  de Tarjan) sur les seules liaisons de transport : tout équipement dont la panne coupe le
  réseau en deux est signalé.
- **Équipement critique sans pair** et **simple attachement** (avertissement sur le cœur et la
  distribution, conseil en couche d'accès, où le simple attachement reste la norme).
- **Grappes** — absence de battement de cœur, témoin de quorum manquant pour une grappe de
  calcul ou de données à deux nœuds (VRRP et MLAG, qui s'arbitrent autrement, ne sont pas
  concernés), rôles ambigus, adresse virtuelle non renseignée.
- **Mécanisme de bascule** — non documenté (avec une proposition), incohérent avec le
  matériel, divergent entre les membres, nombre de membres hors bornes, liaison de
  synchronisation absente, témoin manquant, plan de contrôle commun, rôle incohérent.
- **Adduction unique** vers l'extérieur, **chaîne électrique simple**, équipements critiques
  sans double alimentation.
- **Site de secours** et **sauvegarde** absents, **liens parallèles non agrégés** en LACP.
- Un raccordement latéral (interconnexion entre deux cœurs, lien inter-sites) est reconnu
  comme tel et n'est pas compté comme un défaut de raccordement.

## Prise en main

| Action | Comment |
| --- | --- |
| Ajouter un équipement | Glisser depuis la palette, ou cliquer dessus (ajout au centre de la vue) |
| Relier deux équipements | Bouton **Relier** (ou `L`), cliquer le départ puis l'arrivée |
| Sélection multiple | `Maj` + clic |
| Supprimer | `Suppr` (supprime aussi les liaisons attachées) |
| Annuler / rétablir | `Ctrl+Z` / `Ctrl+Maj+Z` |
| Zoom / déplacement | Molette · glisser le fond · bouton **Ajuster** |
| Sortir d'un mode | `Échap` |
| Voir l'analyse HA | Bouton **Haute dispo** de la barre d'outils, ou onglet du panneau droit |
| Tout faire au clavier | `Ctrl+K` — commandes, ajout d'équipement, recherche dans le schéma |
| Importer une liste | `Ctrl+I` |
| Dupliquer | `Ctrl+D` |
| Ouvrir un bloc replié | Double-clic dessus |
| Premier plan / arrière-plan | `Ctrl+Maj+F` / `Ctrl+Maj+B` · `]` / `[` pour un cran |
| Changer de mode de visualisation | Sélecteur de la barre d'outils, ou « mode présentation » à la voix |
| Brancher une liaison où l'on veut | Glisser un carré vert de la liaison sélectionnée sur un équipement |
| Déplacer une étiquette | Glisser l'étiquette · double-clic pour la replacer automatiquement |
| Voir tout le détail d'une liaison | La survoler |
| Figer le schéma | Bouton **Verrouiller** · « verrouille le schéma » à la voix |
| Retrouver comment faire | Onglet **Guide**, ou « ouvre le guide » à la voix |

Chaque équipement porte un nom, un type, un modèle, une IP, un VLAN, une zone, un site, des
notes et ses attributs de haute disponibilité (grappe, rôle, VIP, double alimentation) ;
chaque liaison un type, un libellé, un débit, un indicateur « liaison de secours » et ses
attributs de niveau 1, 2 et 3 (voir *Niveaux 2 et 3 du modèle OSI*).

## Mode client/serveur

L'application fonctionne de deux façons, sans configuration ni bascule manuelle : elle
interroge `/api/session` au démarrage et se règle sur la réponse.

| | **Mode local** (fichiers statiques) | **Mode serveur** (`apps/netschema-server`) |
| --- | --- | --- |
| Accès | Ouvrir `dist/index.html` | Page de connexion, comptes et rôles |
| Schémas | Dans le navigateur, un par poste | Sur le serveur, partagés, un fichier par schéma |
| Enregistrement | localStorage + fichiers `.json` | Automatique (2,5 s après la dernière action) et `Ctrl+S` |
| Concurrence | — | Numéro de version : la seconde écriture reçoit un conflit au lieu d'écraser |

En mode serveur, un bandeau apparaît en haut : **Schémas** (ouvrir, créer, supprimer), l'état
de l'enregistrement, le compte connecté avec son rôle, et **Quitter**.

Trois rôles : `lecteur` consulte, `editeur` modifie, `admin` gère les comptes et les
suppressions. Un compte `lecteur` ouvre le schéma dans l'état verrouillé décrit plus haut :
navigation, recherche, survol, analyse d'impact et exports restent disponibles, l'édition non —
et le serveur refuse ses écritures, indépendamment de ce que l'interface propose.

Un administrateur gère les comptes **depuis l'application** : bouton *Comptes* du bandeau
serveur. Créer un compte en lecture seule y tient en trois champs. Il peut changer un rôle,
réinitialiser un mot de passe, désactiver ou supprimer un compte — mais pas se retirer ses
propres droits ni se supprimer lui-même, la façon la plus courante de se fermer la porte du
serveur. Désactiver un compte ou changer son mot de passe **ferme aussitôt ses sessions
ouvertes**.

Le serveur, son installation sur un serveur Windows (service, HTTPS, pare-feu, sauvegarde) et
ce qu'il sécurise sont documentés dans
[`apps/netschema-server/README.md`](../netschema-server/README.md) et
[`DEPLOIEMENT-WINDOWS.md`](../netschema-server/DEPLOIEMENT-WINDOWS.md).

## Exports et sauvegarde

- **Page interactive `.html`** — un **seul fichier autonome** contenant **toutes les pages du
  document**, chacune dans **ses quatre vues**,
  toutes les informations saisies et de quoi naviguer : onglets de vue, cases à cocher
  (étiquettes de liaison, ports et adresses des extrémités, détails des équipements, cadres de
  groupes, noms de couches), zoom à la molette, fiche d'un équipement au clic, détail d'une
  liaison au survol, recherche, et jusqu'à trois tableaux (équipements, liaisons, matrice de
  flux). Il s'ouvre d'un double-clic sur n'importe quel poste — ni serveur, ni Internet, ni
  NetSchema — et s'imprime.
- **Dossier technique `.html` imprimable** — page de garde et cartouche, sommaire, schémas,
  inventaire, liaisons, plan d'adressage, baies et puissance installée, matrice de flux,
  réserves. Ouvrir, imprimer en PDF : c'est la pièce que l'on remet (module *Dossier*).
- **SVG** — vectoriel, une vue, réutilisable dans Visio, Illustrator, Word, un wiki…
- **PNG** — bitmap ×2 sur fond blanc.
- **draw.io `.drawio`** — une page par onglet, équipements, liaisons et annotations. L'import
  existait déjà : l'échange est maintenant à double sens.
- **CSV** — inventaire du parc et matrice de flux, en point-virgule (Excel en français les
  ouvre sans question).
- **Projet `.json`** — *Enregistrer* / *Ouvrir…*, pour reprendre, versionner ou **comparer**
  un schéma.
- **Reprise automatique** — le schéma courant est sauvegardé dans le navigateur (localStorage)
  et rechargé au démarrage suivant.

Les exports ne contiennent que le schéma : la grille, les poignées de sélection et l'aperçu de
liaison en cours sont marqués `data-export="false"` et retirés du fichier produit.

> Un **SVG interactif** aurait pu tenir le même rôle, mais la plupart des visionneuses en
> ignorent le script : le fichier s'ouvrirait sans que rien ne réponde. La page HTML se
> comporte partout de la même façon, et le SVG reste disponible pour ce à quoi il est bon —
> une image que l'on retouche.

## Organisation du code

```
src/
  types.ts              modèle de données (équipements, liaisons, pages, options de mise en page)
  lib/catalogData.ts    lots d'équipements embarqués (données pures, pas de code)
  lib/catalog.ts        registre du catalogue : lots chargés, recherche, couleurs, liaisons
  lib/catalogSource.ts  mise à jour du catalogue (dossier catalog/, source distante, lots locaux)
  lib/icons.tsx         registre de pictogrammes SVG, désignés par identifiant
  lib/derive.ts         vue dérivée : niveau de détail, repli des groupes, couche OSI, compactage
  lib/osi.ts            couches des liaisons, libellés par couche, plan d'adressage, contrôles L2/L3
  lib/linkRules.ts      type de liaison déduit des deux équipements reliés
  lib/quickImport.ts    import rapide par collage de texte
  lib/layout.ts         placement automatique par couches, cadres de groupes, cadrage
  lib/ha.ts             analyse haute disponibilité (points d'articulation + règles métier)
  lib/haTech.ts         mécanismes de bascule par type d'équipement et par constructeur
  lib/impact.ts         analyse d'impact : joignabilité après panne, fragilité, criticité
  lib/paths.ts          chemins entre deux équipements, filtrage traversé, cohérence VLAN/MTU
  lib/flows.ts          matrice de flux : contrôles contre le schéma, import/export CSV
  lib/quality.ts        contrôle de complétude du dossier (document, schéma, parc, sécurité)
  lib/diff.ts           comparaison de deux versions, champ par champ
  lib/dossier.ts        dossier technique imprimable (page de garde, tableaux, réserves)
  lib/annotations.ts    couleurs des annotations et découpe du texte
  lib/capture.ts        capture des pages et des vues pour les exports composites
  lib/drawioExport.ts   export vers draw.io / diagrams.net
  lib/vendorMarks.ts    monogrammes des constructeurs (dessinés, pas des logos déposés)
  lib/vendorLogos.ts    logos officiels déposés par l'installation (public/logos)
  lib/empreinte.ts      apparence du plan (symboles ou cartes) : ce que les liaisons viennent toucher
  lib/symboles.ts       silhouettes des types d'équipement, dessinées par l'application
  lib/imagesTypes.ts    images personnalisées des types : contrôle, registre poste / installation, lots
  lib/preparerImage.ts  préparation d'une image choisie (rognage, réduction) et dossier public/symboles
  lib/patterns.ts       bibliothèque de modèles d'architectures redondées
  lib/routing.ts        tracé d'une liaison : automatique, points de passage, accroches libres, courbes
  lib/rendu.ts          les six styles de liaisons et celui d'une installation neuve (Couloirs)
  lib/plan.ts           tracé d'ensemble des styles rangés, tel que l'application l'appelle
  lib/planCoeur.ts      le tracé d'ensemble lui-même : lit le plan, choisit le traceur, suit le geste
  lib/planSuivi.ts      mémoire des plans tracés, retouche des grands plans, plan complet repris à côté
  lib/planDemande.ts    ce qui part vers le calcul à côté et ce qui en revient
  lib/planOuvrier.ts    le calcul à côté (Web Worker) : trace un plan complet sans figer l'écran
  lib/traces.ts         traceur par rangées : une piste par liaison dans chaque couloir, troncs communs
  lib/libre.ts          traceur libre : chemin sur un quadrillage, pour les plans posés à la main
  lib/separer.ts        dernière passe : écarte ce qui se suivrait encore sur le même axe
  lib/faisceaux.ts      câbles parallèles d'un même couple réunis en un trait double
  lib/cadres.ts         cadres de groupe vus par le tracé : les liaisons évitent leurs bords et leurs titres
  lib/raccords.ts       prolongement des liaisons sous les symboles, sans jamais en ressortir
  lib/crossings.ts      croisements à enjamber (ponts) et détection des superpositions
  lib/spread.ts         style classique : répartition des accroches et couloirs voisins
  lib/labels.ts         placement des étiquettes de liaison sans recouvrement
  lib/viewModes.ts      modes de visualisation : architecture, technique, présentation
  lib/exportImage.ts    export SVG / PNG
  lib/exportHtml.ts     export « page interactive » : toutes les pages, leurs quatre vues, dans
                        un fichier autonome
  lib/storage.ts        sauvegarde locale, lecture/écriture des fichiers projet
  lib/api.ts            dialogue avec le serveur : session, jeton CSRF, schémas partagés
  lib/sample.ts         schéma d'exemple (architecture HA siège + site de secours, baies, parc)
  lib/discovery.ts      reconnaissance et analyse des relevés LLDP/CDP, nmap et ARP
  lib/inventory.ts      colonnes de l'inventaire, export et import CSV
  lib/racks.ts          occupation des baies, hauteurs, chevauchements
  lib/voice.ts          grammaire des commandes vocales et reconnaissance du navigateur
  lib/speech.ts         préparation de la dictée : nombres, sigles épelés, correspondance approchée
  lib/vendors.ts        base de matériels constructeurs (≈325 références)
  lib/drawio.ts         import des schémas draw.io / diagrams.net
  store/useDiagram.ts   état global (zustand) : schéma, sélection, vue, historique
  store/useAudit.ts     analyse HA mémorisée sur la version courante du schéma
  store/useSession.ts   mode local ou serveur, compte connecté, enregistrement automatique
  components/           barre d'outils, onglets de pages, palette, plan de travail, inspecteur,
                        annotations, cartouche et légende, info-bulles d'équipement et de
                        liaison, panneaux HA, L2/L3, impact et catalogue, modules Flux et
                        Dossier, palette de commandes, import rapide, guide intégré,
                        page de connexion et liste des schémas du serveur
public/catalog/         lots chargés au démarrage — la voie de mise à jour sans recompilation
tools/collector/        collecteur de découverte réseau (Node, sans dépendance) et exemples
```

## Limites connues

- Les contrôles L2/L3 ne lisent que ce qui est saisi dans le schéma : ils ne comparent pas
  l'adressage documenté aux configurations réelles des équipements.
- L'analyse raisonne sur la topologie telle qu'elle est dessinée : elle ne connaît ni les
  chemins physiques réels des fibres, ni les configurations des équipements. Deux liens
  « redondants » passant dans le même fourreau lui paraîtront redondants.
- La découverte interprète des relevés : elle ne sonde pas le réseau depuis le navigateur.
  La collecte passe par le collecteur fourni ou par un copier-coller, et un balayage nmap seul
  donne des hôtes sans liaisons — seuls LLDP et CDP donnent la topologie.
- Les caractéristiques de la base matériels sont indicatives : hauteurs de châssis fiables,
  puissances en ordre de grandeur. Vérifiez-les pour un dimensionnement électrique réel.
- L'import draw.io reprend la première page du fichier et déduit les types des stencils :
  un schéma dessiné avec des formes génériques donnera des types génériques.
- La reconnaissance vocale dépend du navigateur (Chrome, Edge) et de sa connexion aux services
  de reconnaissance ; les commandes tapées fonctionnent partout.
- Les pictogrammes sont dessinés pour cette application : ce ne sont pas les jeux d'icônes des
  constructeurs ou des fournisseurs cloud, et ils ne cherchent pas à les imiter.
- Le PDF passe par l'impression du dossier technique ou de la page interactive depuis le
  navigateur : l'application ne produit pas de fichier `.pdf` elle-même. Pas d'export PPTX
  (le SVG s'insère tel quel dans PowerPoint et Word).
- L'export draw.io rend le sens, pas le pixel : les cadres de couche, le cartouche et la
  légende n'ont pas d'équivalent dans draw.io et n'y sont pas repris.
- Les contrôles de la matrice de flux raisonnent sur le schéma : ils disent qu'un chemin
  traverse un pare-feu, pas que la règle correspondante existe dans sa configuration.
- La comparaison de versions apparie les équipements par identifiant puis par nom : deux
  équipements renommés et échangés au même moment seront vus comme modifiés, non comme
  permutés.
