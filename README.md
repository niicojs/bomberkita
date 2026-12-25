# Kita Boom

**Kita Boom** est un bomberman multijoueur en ligne, jouable sur ordinateur et sur téléphone. On y incarne des **Kitas**, mi-girafes mi-cochons : crée un salon, envoie le lien à tes amis, et reste le dernier en vie.

- **2 à 4 joueurs** par salon, **une seule manche**, un seul survivant.
- **Lien de salon** à partager (`/salon/ABCD`), code court à 4 caractères.
- **Clavier** (flèches + Espace) et **tactile** (joystick virtuel + bouton BOMBE).
- **Règles classiques** : bombes à retardement, blocs destructibles, réactions en chaîne, sa propre bombe blesse, bonus `+ bombe`, `+ portée`, `+ vitesse`.
- **Pixel art 16-bit contrasté** généré en code (aucun asset externe), **effets sonores et musique chiptune** synthétisés en Web Audio.
- **3 styles de carte tirés au sort** à chaque manche : Station (existant), Minecraft (herbe, pierre, terre) et Jungle (mousse, troncs, buissons), chacun avec son décor et sa génération de blocs.
- **Émotes** entre joueurs (pas de chat libre), **reconnexion automatique** pendant 15 s, **migration de l'hôte** s'il s'absente.
- Interface entièrement en **français**.

## Stack

| Rôle                                       | Outil                                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Outillage, dev, build, lint, format, tests | **Vite+ 1.11** (`vp`) — Vite 8, Vitest 5, Oxlint, Oxfmt, Rolldown                                  |
| Gestionnaire de paquets                    | **pnpm 12.30.1** — `pnpm-lock.yaml`, catalogue et approbations de build dans `pnpm-workspace.yaml` |
| Langage                                    | TypeScript 7 strict, vérifié et compilé par **tsrs** (portage Rust, remplaçant de `tsc`)           |
| Hébergement temps réel                     | **Cloudflare Workers + Durable Objects** (stockage SQLite), plugin Vite Cloudflare v2 + CLI `cf`   |
| Rendu du jeu                               | Canvas 2D, résolution logique 240×208 (grille 15×13, tuiles 16 px)                                 |
| Audio                                      | Web Audio API (synthèse temps réel, aucun fichier audio)                                           |
| Interface                                  | DOM + CSS natifs, aucune dépendance de framework                                                   |
| Polices                                    | Press Start 2P, Silkscreen, Outfit via `@fontsource`                                               |

> Vite+ gère le front et l'outillage. La synchronisation multijoueur est assurée par un **Durable Object par salon**, autorité unique sur l'état de la partie.

## Démarrage rapide

Prérequis : Node.js récent (22.19+, 24.11+ ou 26+), **pnpm 12.30.1** et la CLI **Vite+** `vp` ([vite.plus](https://vite.plus)). La version de pnpm attendue est déclarée dans `devEngines` et dans `pnpm-workspace.yaml` (catalogue pour `vite` et `vite-plus`, approbation du build de `workerd`).

```bash
pnpm install      # installe les dépendances (ou `vp install`, qui passe aussi par pnpm)
pnpm dev          # serveur de développement : http://localhost:5173 (ou `vp dev`)
```

> Le gestionnaire de paquets du projet est **pnpm** : `pnpm-lock.yaml` et `pnpm-workspace.yaml` remplacent `package-lock.json`. Les commandes `vp` équivalentes (`vp dev`, `vp run build`, `vp run check`, …) restent disponibles.

> Côté TypeScript, le paquet `typescript` et la commande `tsc` ne sont plus utilisés : les scripts appellent **`tsrs -b`** (tsrs 7.1.0, `--version` indique `Version 7.1.2 (tsrs 7.1.0, …)`). Les `tsconfig.json` restent inchangés et le mode project references (`-b`) est supporté. Pour activer le preset de performance : `pnpm exec tsrs -b --fast` (ou `TSRS_FAST=1`).

### Tester à plusieurs en local

1. Clique sur **Créer une partie**, choisis un pseudo et une couleur : tu arrives dans le salon en tant qu'hôte.
2. Copie le lien du salon (bouton **Copier le lien** ou le code en haut) et ouvre-le dans **une autre fenêtre de navigation privée** (ou un autre navigateur).
   - La session de jeu est stockée dans le `sessionStorage` de l'onglet : rouvrir le même lien dans un nouvel onglet crée bien un nouveau joueur.
   - Le pseudo et la couleur sont mémorisés dans le `localStorage`.
3. À partir de 2 Kitas connectés, l'hôte peut lancer la manche. Recharge la page d'un joueur pour tester la reconnexion, ou coupe brièvement son réseau pour voir l'écran « Connexion perdue… ».

Pour jouer avec des amis à distance, déploie le Worker sur ton compte Cloudflare (voir plus bas) et partage l'URL `https://kita-boom.<ton-sous-domaine>.workers.dev/salon/CODE`.

## Commandes utiles

| Commande                              | Effet                                                                        |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev`                            | Serveur de développement (front + Worker + Durable Objects dans workerd)     |
| `pnpm test`                           | Tests unitaires Vitest en une passe (moteur de jeu, validations partagées)   |
| `pnpm check`                          | Génère les types Cloudflare puis format + lint + types (`vp check`)          |
| `pnpm typecheck`                      | Génère les types puis `tsrs -b`                                              |
| `pnpm build`                          | Types Cloudflare, `tsrs -b`, puis build Cloudflare dans `.cloudflare/output` |
| `pnpm preview`                        | Prévisualise le build de production dans le runtime Workers                  |
| `pnpm smoke`                          | Test de fumée WebSocket/HTTP contre un serveur lancé (voir ci-dessous)       |
| `pnpm exec cf auth login`             | Connexion à ton compte Cloudflare (nécessaire pour déployer)                 |
| `pnpm deploy`                         | `tsrs -b` puis `cf deploy` (build + déploiement du Worker)                   |
| `pnpm art:sprites` / `pnpm art:scene` | Planches PNG de prévisualisation du pixel art dans `.preview/`               |
| `vp test`                             | Mode watch de Vitest (sans `run`)                                            |

Les commandes `vp` équivalentes (`vp dev`, `vp run check`, `vp run typecheck`, `vp run build`, `vp run smoke`, `vp run deploy`, `vp run art:sprites`, `vp run art:scene`) fonctionnent également. `vp install` passe par pnpm.

Le test de fumée a besoin d'un serveur démarré :

```bash
pnpm dev                        # dans un terminal (http://localhost:5173)
pnpm smoke                      # dans un autre (BASE_URL=http://localhost:5173 par défaut)

# Ou contre le build de prévisualisation (http://localhost:4173) :
pnpm build
pnpm preview
# PowerShell : $env:BASE_URL='http://localhost:4173'; pnpm smoke
# bash/zsh    : BASE_URL=http://localhost:4173 pnpm smoke
```

Il couvre la création de salon, les refus (couleur prise, pseudo invalide, salon plein, partie en cours), le lancement, les entrées, la pose de bombe, l'explosion, les résultats, « Rejouer », le retour au salon, les émotes, le ping, la reconnexion et les abandons.

## Déploiement Cloudflare

Le projet utilise le nouveau format `cloudflare.config.ts` du plugin Vite Cloudflare v2 (et non plus `wrangler.toml`).

```bash
pnpm exec cf auth login   # ouvre le navigateur pour se connecter
pnpm deploy               # vérifie les types, construit et déploie
```

- Le Worker s'appelle `kita-boom` et expose `GameRoom` déclaré avec `exports.durableObject({ storage: "sqlite" })`.
- Les assets statiques (SPA) sont servis par le Worker ; `/api/*` passe d'abord par le Worker, le reste est géré par les assets avec repli `single-page-application` (les liens `/salon/CODE` fonctionnent au rechargement).
- `pnpm exec cf deploy --dry-run` (ou `vp exec cf deploy --dry-run`) permet de vérifier le build et la configuration sans se connecter.
- Pour un domaine personnalisé, ajoute `domains: ["kita-boom.example.com"]` dans `worker` de `cloudflare.config.ts`. Pense alors à mettre à jour `og:image` dans `index.html` avec une URL absolue si les réseaux sociaux n'acceptent pas la valeur relative `/og.png`.

## Règles du jeu

- **Arène** : grille 15×13. Bordure et piliers aux coordonnées paires = murs indestructibles. Le style de la carte (Station, Minecraft ou Jungle) est tiré au sort à chaque manche. Environ 70 % des autres cases sont des blocs destructibles, sauf les coins de départ et leurs deux cases de couloir : semis uniforme pour Station, amas pour Minecraft, feuillage dense percé de clairières pour Jungle.
- **Départs** (2 à 4 joueurs, dans l'ordre d'arrivée) : haut-gauche, bas-droite, haut-droite, bas-gauche.
- **Manche unique** : le dernier Kita en vie gagne. Si tout le monde explose en même temps, c'est un match nul. Aucun timer de manche.
- **Bombe** : mèche de 2,5 s, explose en croix, portée de base 2 (max 6), 1 bombe simultanée au départ (max 5). La bombe bloque le passage ; son poseur peut sortir de sa case mais pas y re-rentrer. Les explosions déclenchent les autres bombes en chaîne et s'arrêtent sur les murs ; elles détruisent le premier bloc destructible de chaque bras.
- **Dégâts** : les explosions blessent tout le monde, y compris le poseur. Un joueur est touché s'il est sur une case en feu, y compris au milieu d'un déplacement (cases de départ ou d'arrivée du trajet).
- **Bonus** : 42 % de chance par bloc détruit, répartis équitablement entre `+ bombe`, `+ portée` et `+ vitesse` (3 niveaux de vitesse : 125 → 110 → 96 → 84 ms par case). Les bonus restent au sol sous les explosions. Quand un joueur est éliminé (explosion ou abandon), tous les bonus qu'il avait amassés s'éparpillent sur des cases libres de la carte, hors flammes et bombes : les autres joueurs peuvent les ramasser.
- **Déplacements** : d'une case à l'autre, avec demi-tour immédiat possible en plein trajet. On peut traverser les autres Kitas.
- **Compte à rebours** : 3,4 s (`Prêt ?`, `3`, `2`, `1`, `GO !`). Les directions maintenues sont mémorisées pour partir au GO ; les bombes sont ignorées avant le GO.
- **Fin de manche** : l'hôte peut **Rejouer** (avec les joueurs connectés, 2 minimum) ou **Retour au salon** pour rouvrir les inscriptions. Les joueurs éliminés restent spectateurs et peuvent envoyer des émotes.

### Contrôles

| Action          | Ordinateur                                                                            | Téléphone                                                                             |
| --------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Se déplacer     | Flèches directionnelles, ou `Z Q S D` (touches physiques WASD, donc AZERTY et QWERTY) | Joystick virtuel en bas à gauche : poser le doigt et glisser dans la direction voulue |
| Poser une bombe | `Espace` ou `E`                                                                       | Gros bouton **BOMBE** en bas à droite                                                 |
| Émotes          | Bouton **Émotes** dans la barre supérieure                                            | Même bouton (icône sourire)                                                           |
| Quitter         | Bouton **Quitter**                                                                    | Icône sortie dans la barre supérieure                                                 |

En vue mobile, l'écran est prévu pour le portrait ; en paysage, le joystick et le bouton bombe se superposent aux coins de l'arène pour laisser de la place au terrain. Le joystick et le bouton bombe sont désactivés dès qu'un joueur est éliminé.

## Architecture

```
Navigateur (Vite+ / TypeScript / Canvas / Web Audio)
   │  POST /api/rooms, GET /api/rooms/:code
   │  WS  /api/rooms/:code/ws  (intentions + instantanés)
   ▼
Worker  worker/index.ts
   │  ctx.exports.GameRoom.get(idFromName(code))
   ▼
Durable Object  GameRoom (worker/room.ts)  ──  un par salon
   │  boucle tick 33 ms, patchs différentiels uniquement quand l'état change
   ▼
GameEngine (worker/engine.ts)  ──  simulation pure, autoritaire, testée
```

- **Serveur autoritaire** : les clients n'envoient que des intentions (`input`, `bomb`, `emote`, `start`, `replay`, `toLobby`, `setColor`, `leave`). Le salon valide (hôte, phase, couleur, nom, capacité) puis simule.
- **Synchronisation minimale** : le `welcome` (et la reconnexion) envoie la vue complète ; ensuite le salon ne diffuse que les différences sous forme de patchs compacts (`shared/sync.ts`). Un joueur ne reçoit que son déplacement (12 nombres), les blocs détruits, les bombes/bonus/explosions ajoutés ou retirés, et rien du tout quand la partie est immobile.
- **Horloge et interpolation** : les déplacements et explosions portent des horodatages serveur ; le client estime l'heure serveur par `welcome` + `ping/pong` et extrapole les positions entre deux instantanés. Les effets (particules, secousses, bulles d'émote) sont locaux.
- **Rendu léger** : le décor (sol, murs, blocs) est mis en cache hors écran et recopié en un seul `drawImage`, les explosions utilisent 14 sprites pré-rendus (un `drawImage` par case au lieu de dizaines de `fillRect`), les halos de bonus et les sprites sont générés directement en `ImageData`, et les allocations par frame (maps, tris, dégradés) sont supprimées.
- **Reconnexion** : à la première connexion, le salon attribue un `playerId` et un jeton de session aléatoires. Le client les conserve dans le `sessionStorage` de l'onglet. En cas de coupure, le salon garde la place 15 s (le Kita reste dans l'arène, immobile) ; le client tente de se reconnecter avec backoff (fenêtre 14 s) et un heartbeat applicatif détecte les sockets morts. Passé ce délai, le joueur est retiré ou éliminé.
- **Hôte** : le premier joueur connecté est hôte. S'il se déconnecte ou part, l'hôte est transféré au premier joueur connecté suivant. L'hôte peut lancer, rejouer et revenir au salon.
- **Durable Objects** : un seul DO par code de salon, état en mémoire (pas de base de données). Le stockage SQLite du DO est déclaré dans la configuration, ce qui permet d'évoluer vers de la persistance si besoin.

### Arborescence

```
cloudflare.config.ts        Configuration Worker / Durable Object pour `cf`
index.html                  Coquille SPA, métadonnées, OG image
vite.config.ts              Plugins Vite+ / Cloudflare, fmt, lint, tests
shared/
  protocol.ts               Constantes, types réseau (dont patchs compacts), couleurs, émotes, validations
  sync.ts                   Calcul des patchs (serveur) et application côté client
  map.ts                    Grille, murs, coins de départ, cases protégées
worker/
  index.ts                  Routes HTTP + upgrade WebSocket, création de salon
  room.ts                   Durable Object GameRoom : membres, hôte, tick, diffusion
  engine.ts                 Moteur de manche : carte, déplacements, bombes, bonus, fin
  http.ts                   Réponses JSON
  engine.test.ts            Tests du moteur (23 tests)
src/
  main.ts                   Routeur SPA, déblocage audio au premier geste
  style.css                 Thème « rétro 16-bit contrasté », layouts desktop/mobile
  audio/sound.ts            Synthèse SFX + boucles musicales Web Audio
  core/clock.ts             Horloge serveur estimée
  core/storage.ts           Profil, sourdine, sessions d'onglet
  net/api.ts                Client HTTP
  net/connection.ts         WebSocket, heartbeat, reconnexion, erreurs
  game/pixel.ts             PixelGrid + palette de base des Kitas
  game/kita.ts              Construction procédurale des 4 vues × 4 frames des Kitas
  game/tiles.ts             Tuiles des 3 thèmes (sols, murs, blocs), bombe, flammes
  game/icons.ts             Badges de bonus, émotes pixel art
  game/raster.ts            Rastérisation des grilles dans des canvas
  game/art.ts               Atlas paresseux (Kitas, tuiles, badges, émotes)
  game/renderer.ts          Boucle de rendu, interpolation, effets, bulles d'émote
  ui/landing.ts             Accueil : création, code de salon, section « Comment ça marche »
  ui/identity.ts            Sélecteur pseudo + couleur + aperçu animé
  ui/room.ts                Page salon : join, attente, jeu, résultats, reconnexion
  ui/lobby.ts               Salon d'attente et partage du lien
  ui/gameView.ts            HUD, arène, compte à rebours, clavier + tactile
  ui/results.ts             Fenêtre de fin de manche, bilan, émotes, actions hôte
  ui/artUi.ts, dom.ts, page.ts   Aides UI et icônes SVG
shared/protocol.test.ts     Tests des validations (9 tests)
shared/sync.test.ts         Tests des patchs différentiels (7 tests)
scripts/
  ws-smoke.mjs              Test de fumée de bout en bout
  preview-sprites.mjs       Planche PNG des Kitas
  preview-scene.mjs         Aperçu PNG d'une arène (`[sortie.png] [station|minecraft|jungle]`)
```

## Tests et validations

- `pnpm test` : **48 tests** (moteur de jeu, validations partagées et synchronisation).
  - Moteur : génération de carte, styles tirés au sort (Station, Minecraft, Jungle), compte à rebours, déplacements, collisions, demi-tour, vitesse, bombes, limite de bombes, bombe posée en mouvement, sortie de sa propre bombe, réactions en chaîne, match nul, flammes persistantes, destruction de blocs, bonus et plafonds, abandons, nettoyage des explosions, entrées invalides.
  - Partagé : pseudos (accents, longueur, caractères interdits, nettoyage), codes de salon, couleurs, directions, émotes.
  - Synchronisation : absence de patch sans changement, déplacement compact, blocs/bombes/bonus/explosions, suppressions, nouvelle manche, nettoyage du salon, membres/hôte/résultat.
- `pnpm check` : format, lint et types sans erreur ni avertissement (Vite+ 1.11 embarque déjà tsrs pour le check typé).
- `pnpm typecheck` : `tsrs -b` réussi sur les trois projets `tsconfig` (app, worker, node), ainsi que `pnpm exec tsrs -b --fast`.
- `pnpm build` : build de production réussi (front + Worker + config Durable Object).
- `pnpm smoke` : réussi contre `pnpm dev` et contre le build de prévisualisation (`pnpm preview`).
- `pnpm exec cf deploy --dry-run` : réussi sans authentification (configuration `exports.GameRoom` bien présente dans le build output).
- Parcours navigateur vérifiés pendant le développement (Playwright + Edge, en desktop, mobile portrait et mobile paysage) : création, partage, join, émotes en salon et en jeu, clavier, joystick tactile, bombe, élimination, résultats hôte/invité, rejeu, retour au salon, vainqueur qui quitte, écran bloqué, rechargement de page, coupure réseau et reconnexion. Ces scénarios ne sont pas fournis comme suite de tests navigateur dans le dépôt.

## Limites connues (périmètre MVP)

- **Salons en mémoire** : un redéploiement du Worker ou une éviction du Durable Object pendant une partie fait perdre les salons en cours. Aucune base de données, aucun compte, aucun classement.
- **Une seule manche** par lancement (rejouable à volonté), pas de bots ni de mode entraînement, pas de chat texte (émotes uniquement), pas de spectateurs extérieurs.
- **Pas de matchmaking public** : on rejoint uniquement par lien ou par code.
- **OG image** : `og:image` est relatif (`/og.png`) ; certains réseaux sociaux exigent une URL absolue.
- Le rendu canvas est volontairement à résolution fixe (240×208) et étiré en `image-rendering: pixelated` ; sur les tailles d'écran non multiples de 16, certains pixels peuvent être très légèrement irréguliers.
- Le son ne démarre qu'après un premier geste (règle d'autoplay des navigateurs) et la musique est coupée quand l'onglet est masqué.

## Pistes d'évolution

Bots pour jouer seul, classement et statistiques (D1/KV), chat texte modéré, équipes 2v2, plusieurs arènes et règles (mort subite, kick/lancer de bombes), persistance des salons, mode spectateur, PWA installable, thèmes de personnage supplémentaires.

## Crédits

- Personnage Kita : création originale dérivée de l'image de référence fournie (mi-girafe, mi-cochon), entièrement redessinée en pixel art procédural.
- Polices : Press Start 2P (CodeMan38), Silkscreen (Jason Kottke), Outfit (Smartsheet / Rodrigo Fuenzalida) — distribuées sous licence SIL Open Font License via Fontsource.
- Musique et effets sonores : compositions et synthèse originales en Web Audio.
