# Feuilles de score

Feuilles de score pour jouer en famille, pensées pour le téléphone.
Dans chaque jeu, le bouton **?** à côté du nom ouvre ses règles (`regles.js`).
La page d'accueil propose les jeux suivants :

## Dix-mille (`dix-mille.html`)

- Liste des joueurs en haut : prénom, couleur, score total et dernier ajout.
- Classement en direct : la place de chacun (1er, 2e, 3e…) s'affiche dans sa pastille de couleur
  et suit chaque validation, annulation ou correction ; 👑 marque le premier, les ex æquo partagent
  la même place, et la liste reste dans l'ordre du tour.
- Pavé numérique toujours affiché en bas : on tape la valeur, **Valider** l'ajoute
  au score et passe automatiquement au joueur suivant (valider à vide = 0, tour raté).
- Saisie *Lancer par lancer* (bouton *Joueurs*, réglage « Saisie », désactivée par défaut) : on tape
  chaque lancer puis **+**, le total du tour s'affiche au-dessus du pavé, et **✓ Fait** l'enregistre ou
  **✗ Raté** met 0, avant de passer au suivant. `⌫` et `↶` reprennent le dernier lancer ; annuler un tour
  validé rend ses lancers. Test : `tests/addition.test.js`.
- Toucher un joueur le sélectionne (la rotation reprend à partir de lui).
- Toucher le **score** d'un joueur (ou le bouton *Corriger*) permet de fixer son score à la main.
- `±` pour une valeur négative, `↶` pour annuler la dernière action, puis « ↷ Rétablir » pour la refaire.
- Poignée `⋮⋮` : glisser pour réorganiser l'ordre des joueurs (aussi en cours de partie).
- Règles appliquées : un tour doit rapporter au moins 250 points, 500 à partir de 5 000 (sinon l'app
  refuse de valider ; un tour raté vaut 0). Un joueur arrivé à 10 000 ne rejoue pas : la main saute au
  suivant. *Corriger* permet toujours de fixer n'importe quel score. Test : `tests/minimums.test.js`.
- Les scores peuvent dépasser 10 000 ; ils passent en doré.

## Yams (`yams.html`)

- Grille : As à 6, bonus de 35 points à partir de 63 en haut, brelan et carré (total des 5 dés),
  full (25), petite suite (30), grande suite (40), yams (50), chance.
- Toucher une case : des bulles proposent les choix possibles — nombre de dés (1 à 5)
  pour As à 6, pour le brelan et le carré, une ligne de dés pour la face de la
  combinaison et une ligne par dé restant, valeur fixe pour le full, les
  suites et le yams ; pour la chance, un pavé numérique (total de 5 à 30). `✗ Barrer` met 0, `Autre…` permet une
  valeur libre, `Vider` efface la case.
- Le tour passe au joueur suivant dès qu'une case vide est remplie (toucher un nom
  en haut d'une colonne choisit qui joue) ; la colonne du
  joueur dont c'est le tour est surlignée. Totaux et bonus calculés automatiquement.

## Scoppa (`scoppa.html`)

- Saisie manche par manche : pour chaque équipe, un bouton par point
  (carte, denari, settebello, primiera) — un seul gagnant possible par point,
  aucun en cas d'égalité — et un compteur −/+ pour les scope.
- Bouton « 🧮 Calculer » sur la primiera : pour chaque équipe, on touche la meilleure
  carte de chaque couleur (7 = 21, 6 = 18, 1 = 16, 5 = 15, 4 = 14, 3 = 13, 2 = 12,
  têtes = 10) ; le meilleur total gagne la primiera (une équipe à qui il manque une
  couleur ne peut pas la gagner, égalité = personne).
- « Valider la manche » ajoute les points au total ; les manches jouées restent
  listées et peuvent être modifiées (✎) ou supprimées (✕).
- Score à atteindre au choix (11, 16, 21 ou 31) dans le menu *Équipes* ; l'équipe
  seule en tête au-delà de l'objectif gagne.

## Fléchettes (`flechettes.html`)

- Départ à 301, 501 ou 701 (menu *Joueurs*) ; on tape le total de chaque volée
  (180 au maximum), qui est retiré du score.
- Il faut arriver **exactement à 0** : une volée qui ferait passer sous 0 est
  annulée (« dépassé ») et la main passe au joueur suivant.

## Poker (`poker.html`)

Une banque de jetons, tous de même valeur : l'app ne connaît ni les cartes ni les
règles, elle tient seulement les comptes.

- Menu *Joueurs* : **cave** de départ (10 à 200 jetons) et, si on joue de l'argent,
  **valeur d'un jeton** (de 0,01 € à 1 €) ; « Autre… » permet de taper n'importe
  quelle cave ou valeur (0,02 €, 0,25 €…) sur un pavé numérique qui suit le réglage
  téléphone / ordinateur. Changer la cave avant la première mise
  redonne à chacun le nouveau montant. **Blindes** au choix (aucune, 1/2, 2/4, 5/10,
  10/20), posées toutes seules à chaque main.
- Chaque joueur a son **tapis** (jetons devant lui) et, sous son nom, son **bilan**
  (tapis − jetons achetés, en comptant sa mise en cours). Le `D` marque le donneur,
  qui passe à chaque main au joueur suivant ayant encore des jetons. Avec blindes,
  `PB` et `GB` sont les deux joueurs suivants (en tête-à-tête, le donneur fait la
  petite blinde) et la parole est au joueur après la grosse blinde, qui garde le
  droit de relancer si tout le monde a seulement suivi. Sans blindes, elle commence
  au joueur après le donneur. Après le flop, elle repart toujours du premier joueur
  encore en jeu après le donneur ; les joueurs couchés, à tapis ou sans jetons sont
  sautés.
- Pavé numérique : on tape une mise, **Miser** la met au pot. Sans rien taper, le
  bouton **suit** (complète jusqu'à la plus grosse mise de la main) ou **passe parole**.
  **Tapis** met tous les jetons du joueur, **Couché** le sort de la main.
- **🏆 Pot** : toucher le ou les gagnants, puis **Donner**. À plusieurs, le pot est
  partagé (les jetons impairs vont aux premiers après le donneur). Quand tout le
  monde s'est couché sauf un, le pot lui est proposé directement.
- **Pots annexes automatiques** : un joueur à tapis ne peut gagner de chaque
  adversaire que ce qu'il a lui-même misé. L'app découpe le pot à chaque niveau de
  tapis : pot principal (tout le monde), puis pot(s) annexe(s) réservé(s) à ceux qui
  ont misé plus. Un message le rappelle quand un pot annexe apparaît, le montant
  s'affiche au-dessus du pavé (« pot 90 + 40 »), et à l'abattage on donne pot par
  pot : seuls les joueurs qui peuvent gagner le pot en cours sont touchables. Une
  mise que personne n'a suivie revient à son propriétaire.
- **Bip quand les mises sont égales** : dès que chacun des joueurs encore en jeu a
  parlé depuis la dernière relance et que tous ont misé autant (ceux à tapis restent
  pour ce qu'ils ont mis), deux bips (et une vibration) signalent la fin du tour
  d'enchères avec la carte à retourner (flop, turn, river), et la parole revient au
  premier joueur après le donneur. Après la river (ou quand plus personne ne peut
  miser), trois bips annoncent l'**abattage** et le choix du gagnant du pot s'ouvre.
  L'étape en cours s'affiche au-dessus du pavé.
- **🏦 Banque** : on touche le joueur qui achète, puis une bulle (½ cave, 1 cave,
  2 caves, 3 caves) ou un nombre de jetons tapé au pavé ; avec une valeur de jeton,
  « Taper en € » permet d'acheter pour un montant (10 € → 100 jetons à 0,10 €).
  Le prix s'affiche avant de valider « Acheter ».
- `↶` / `↷` annulent et rétablissent chaque action.
- **🏦 Comptes de la banque** : d'abord les **remboursements**, comme dans Tricount :
  le solde de chacun (barre verte s'il récupère de l'argent, rouge s'il en doit), puis
  qui doit combien à qui, avec le moins de virements possible. On touche un
  remboursement une fois réglé pour le cocher ; « 📤 Partager le récap » envoie le
  résumé (ou le copie). Ensuite : tapis, jetons achetés, recaves, bilan en jetons et
  en euros, courbe des bilans main par main. Les remboursements restent consultables
  et cochables depuis la partie dans l'historique. **🏁 Terminer la partie** enregistre la partie dans
  l'historique (score = bilan en jetons, gagnant = meilleur bilan).

## Autre jeu (`autre.html`)

Pour garder dans les statistiques une partie jouée sans l'app (tarot, belote, Uno…) :
nom du jeu (les noms déjà utilisés sont proposés), joueurs, puis
- **un seul vainqueur** : on touche le gagnant (1 point, 0 pour les autres) ;
- **aux points** : les points de chacun (± pour un score négatif), le plus haut ou le
  plus bas gagnant.

La partie compte comme les autres dans les statistiques globales, avec une ligne par
nom de jeu dans le détail par jeu.

## Joueurs & statistiques globales (`joueurs.html`)

- Les joueurs sont communs à tous les jeux : nom, couleur et ordre se règlent
  dans la fenêtre **Gérer les joueurs** (bouton « Gérer » en haut de la page, ou dans le menu *Joueurs* d'un jeu, qui les met à jour partout).
  Dans un jeu, on ajoute un joueur de la liste d'un toucher, ou on en crée un nouveau.
- À la scoppa, une équipe est composée de joueurs de la liste : son nom suit ses
  membres (« Alice & Bob ») et la victoire compte pour chacun.
- Chaque partie terminée est enregistrée (dix-mille : derniers tours à 0 ou bouton « 🏁 Fin » ; yams :
  grille pleine ; scoppa : objectif atteint ; fléchettes : pile à 0 ; poker : « 🏁 Terminer la partie »). Une annulation
  qui défait la fin retire la partie. Changer les joueurs après la fin n'y touche pas.
- Retirer un joueur ne demande confirmation que pendant une partie : ni avant le premier
  coup, ni une fois la partie terminée.
- Statistiques sur les dernières 24 h, les 7 derniers jours, par mois, par année
  (flèches ‹ › pour remonter dans le temps) ou depuis toujours :
  classement (victoires, parties, %), détail par jeu, courbe des victoires cumulées,
  records et liste des dernières parties (une partie peut en être retirée).

- **Classement** à l'indice : victoires ÷ victoires attendues au hasard (selon le nombre
  d'adversaires de chaque partie), avec une partie moyenne ajoutée pour ne pas favoriser
  ceux qui ont peu joué. 1 = dans la moyenne. Les joueurs qui ne jouent pas toujours
  ensemble restent ainsi comparables.
- **Filtre par jeu** (bulles sous les périodes) : toutes les statistiques, faits marquants
  et graphiques ne portent alors que sur ce jeu ; il se combine avec la période.
- **Faits marquants** : plus longue disette au dix-mille (tours à 0 d'affilée), plus longue série de victoires, série en cours, plus belle
  journée, grande rivalité, partie la plus serrée, spécialiste d'un jeu, joueur le plus
  assidu, jeu le plus joué, journée la plus chargée.
- **Toutes les parties**, repliées sur une ligne (jeu, date, gagnant) et affichées par
  pages de 20 : un toucher déplie les scores, « 📊 Statistiques » rouvre les stats de la
  partie (courbe tour par tour, résumé, feuille complète au yams). Le détail tour par
  tour est gardé avec chaque partie terminée sur le téléphone où elle a été jouée.
- **Graphiques** : victoires cumulées, indice de chacun au fil des parties (ligne de la
  moyenne), activité (parties par jour, semaine ou mois), parties par jeu, et tableau
  des duels (victoires–défaites de chaque joueur face à chaque autre).
- **Invités** (« + Invité » dans un jeu ou dans « Gérer les joueurs », ou bouton « Invité » d'un
  joueur) : ils jouent normalement mais ne comptent pas dans les statistiques globales,
  même dans le classement d'un groupe dont ils feraient partie.
- **Groupes** (facultatifs, désactivés et invisibles par défaut : accueil → Réglages →
  « Plus de réglages ») : des groupes de joueurs (Famille, Amis…) composés dans « Gérer les
  joueurs ». Un joueur peut être dans plusieurs groupes ou dans aucun. Chaque jeu filtre
  alors les joueurs à ajouter par groupe, avec « + Tout le groupe », et les statistiques
  proposent un classement par groupe : seuls ses membres sont classés, sur les parties
  où au moins deux d'entre eux ont joué. Les désactiver les masque sans les effacer.
  La synchronisation globale les transmet (masqués si l'autre téléphone ne les a pas activés).
- **Poker** : un tableau dédié (aussi avec le filtre ♣ Poker) donne pour chaque joueur
  son bilan cumulé en jetons et en euros, ses parties, le nombre de fois où il a fini
  meilleur bilan, son bilan moyen, sa meilleure et sa pire partie, ses recaves et son
  plus gros pot ; les records ajoutent le plus gros gain en une partie et le plus
  gros pot remporté. Au poker, la victoire d'une partie revient au meilleur bilan.
- **Partage entre téléphones** : bouton « QR » d'un joueur (dans « Gérer les joueurs »), ou « QR de synchronisation globale » (tous les joueurs et tout l'historique),
  puis « 📷 Scanner un QR code » sur l'autre téléphone. Le joueur y arrive **avec toutes
  ses parties terminées** ; les parties déjà présentes sont reconnues et ignorées, donc
  relire un QR code ne crée jamais de doublon. Avant de recevoir, une fenêtre demande qui
  est chaque joueur inconnu : « Nouveau joueur », ou un joueur d'ici (un joueur du même nom
  est proposé d'office). Le choix est retenu pour les envois suivants.
- **Fusionner des doublons** (dans « Gérer les joueurs ») : réunit plusieurs fiches de la même
  personne en une seule, avec les parties, victoires et groupes de toutes, et le nom choisi.
  Aussi pour les joueurs supprimés ou reçus qui n'existent plus que dans l'historique. Refusé
  si deux d'entre eux ont joué ensemble. Le résultat n'est invité que si tous l'étaient. Les
  anciens identifiants sont retenus (`aliases-v1`) : une synchronisation ne recrée pas le doublon.

  Format : joueurs, jeux et noms d'équipes en dictionnaire, chaque partie réduite à
  `[identifiant, jeu, minute, options, [[joueur, score, tours, équipe]…], [gagnants]]`,
  le tout compressé (deflate) et encodé en base64url, puis découpé en QR codes de
  480 caractères qui défilent tout seuls (`FDS2|envoi|n°|total|z|données`) ; le lecteur
  les collecte dans n'importe quel ordre. Chaque partie terminée porte un identifiant
  aléatoire de 12 caractères (environ 62 bits) qui la rend unique d'un téléphone à
  l'autre. Environ 70 parties tiennent en 6 QR codes.
- **Sauvegarde** : « Exporter » produit un fichier JSON avec tout ce qui est enregistré
  (joueurs, parties en cours, historique) ; « Importer… » ajoute ses joueurs et
  parties terminées à ceux du téléphone (avec la même fenêtre de correspondance), ou
  remplace tout.

Lecture des QR codes reprise de QRProtec : `BarcodeDetector` natif quand il existe, sinon
zxing-cpp en WebAssembly dans un worker (`decoder.js`), avec jsQR en secours
(`camera-scan.js`). Bibliothèques copiées dans `vendor/` avec leurs licences :
zxing-wasm (MIT), jsQR (Apache 2.0), qrcode-generator (MIT).

## Statistiques de partie

À la fin de la partie, un écran de statistiques s'ouvre (aussi accessible à tout
moment depuis le menu *Joueurs / Équipes*) :

- un graphique de progression du score cumulé de chacun, tour par tour (ou manche
  par manche), avec la ligne d'objectif ; toucher le graphique affiche les scores ;
- un tableau récapitulatif : tours joués, tour du 10 000, moyenne, meilleur tour et
  tours à 0 au dix-mille ; haut, bonus, bas, combinaisons, yams et cases barrées au
  yams ; manches gagnées, meilleure manche et répartition des points à la scoppa.

Fin de partie : au dix-mille, dès qu'un joueur a atteint 10 000 et que chacun des autres a
fait 0 depuis (un tour qui marque laisse la partie ouverte, car la main peut être
reprise), ou avant avec le bouton « 🏁 Fin » ; au yams, quand la grille est pleine ; à la scoppa, quand une
équipe est seule en tête au-delà de l'objectif. Les graphiques sont dessinés en SVG
par `stats.js`, sans bibliothèque externe.

## Commun

- **Réglages** (en bas de l'accueil) : pavé numérique en mode téléphone (1 2 3 en haut)
  ou ordinateur (7 8 9 en haut), pour tous les pavés (dix-mille, fléchettes, chance du yams).

- **Langue** (`i18n.js`, `en.js`) : français ou anglais, réglable en bas de l'accueil ; par défaut, celle du
  téléphone (anglais s'il n'est ni en français ni en anglais). Le code reste écrit en français :
  `tx('Texte {0}', valeur)` et `nb(3, 'partie')` cherchent la traduction dans `en.js`, dont la clé est le texte
  français ; les textes des pages HTML et de `regles.js` y sont aussi. Tout nouveau texte a sa ligne dans
  `en.js` : `tests/langue.test.js` liste ceux qui manquent.
- **Installation** (`install.js`) : l'accueil propose une fois par appareil d'installer l'app, puis le
  bouton reste dans les réglages (masqué dans l'app installée). Chrome et Edge ouvrent leur fenêtre
  d'installation ; un autre navigateur de téléphone rouvre la page dans Chrome ou Safari ; Safari
  affiche les gestes à suivre. Test : `tests/installation.test.js`.
- Bouton **Joueurs / Équipes** : renommer, changer la couleur, réordonner, ajouter/supprimer, nouvelle partie.
- **Bouton retour du téléphone** : il ferme la fenêtre du dessus (statistiques, joueurs, QR code,
  scanner, primiera, pavé de saisie…) ou le menu *Joueurs / Équipes*, et ne quitte la page que
  si rien n'est ouvert.
- Effets sonores (bouton ♪ pour couper), écran maintenu allumé (☀), plein écran (⛶ ;
  sur iPhone, ajouter l'app à l'écran d'accueil via Partager).
- Chaque partie est sauvegardée automatiquement dans le navigateur ; fonctionne hors ligne.
- **Sans réseau** (`sw.js`) : toute l'app est téléchargée à la première visite, puis s'ouvre toujours depuis
  ce cache, même avec un réseau faible ou un wifi à page de connexion. Le bas de l'accueil affiche
  « s'ouvre sans réseau » quand c'est prêt. Une livraison n'arrive sur les téléphones que si le numéro
  change dans `sw.js` **et** `common.js` ; tout nouveau fichier va dans `ASSETS`. Test : `tests/hors-ligne.test.js`.

## Tests

`node tests/poker.test.js` joue des mains de poker dans Chromium en format téléphone
(Playwright) et vérifie les pots : pas de pot annexe sans joueur à tapis (blindes,
relance pas encore suivie, joueurs couchés, mise non suivie, recave, annuler), et le
bon découpage quand un joueur est vraiment à tapis.

`node tests/fusion.test.js` vérifie la fusion de joueurs, seule et pendant un import.

## Déploiement GitHub Pages

Site 100 % statique, sans build. Dans *Settings → Pages*, choisir
« Deploy from a branch », la branche `main` et le dossier `/ (root)`.
