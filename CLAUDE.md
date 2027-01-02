# QG AyLabs — contexte pour Claude

Annuaire de l'équipe d'agents IA d'Aymeric (décisions dans la mémoire globale, `ailabs.md` ; ex-« Ayquipe », renommé le 2026-12-17).
Étape 1 livrée : organigramme, fiches, accès, outils, en lecture ; seuls le nom et la phrase des agents se changent.

## Où tourne quoi
- Ce site : stack Dockhand `qg-aylabs` sur le homelab, port hôte **3280**, volume `qg-aylabs-data` (SQLite : noms choisis).
- Toute l'IA (étape 2 et suivantes) tourne sur le **Mac** ; le site ne fait que l'annuaire et l'affichage.
- **Aymeric est le chef** (en haut de l'organigramme, photo facultative dans `web/public/aymeric.jpg`). Aucun agent n'en commande un autre.
- Ayko = l'assistant vocal, un agent comme les autres dans l'équipe Maison ; il ne pilote ni le Juriste ni l'Archiviste.
- **Ayko → QG par MCP** (23/12, `server/mcp.ts`) : `POST /api/agent/mcp` (clé `AGENT_TOKEN` en Bearer, comme les autres
  `/api/agent/*` ; Ayko l'appelle en réseau local, `http://192.168.68.87:3280/api/agent/mcp`). MCP Streamable HTTP réduit :
  JSON-RPC → réponse `application/json` (pas de SSE ni de session ; GET → 405, notification → 202). Outils :
  `demander_a_l_equipe {demande}` → `createAsk(…, 'ayko')` (le Standardiste aiguille, conversation d'Ayko = ses 3 derniers
  échanges) ; un agent qui répond a `MCP_WAIT_MS` (25 s) → « Nom : réponse », sinon « C'est transmis à … » et la réponse
  finale part par `notify` sur Telegram ; session, page d'appli ou chantier de code (`work`) : rien n'est lancé, demande
  `proposed` + mot sur Telegram (`goAsk(…, { noCode: true })` : un relais vers le Tech lead reste aussi une proposition).
  `qui_fait_quoi {}` (lecture) : organigramme court (local / Claude) et `working()`. Les demandes d'Ayko ont `via: 'ayko'`.

## Modèle
- `shared/team.ts` : `TOOLS` (outils, machine, port sondé, MCP oui/prévu/non) et `AGENTS` (id fixe, nom par défaut, chef, modèle, internet, accès `grants`, mémoire, tâches, collègues, `running`).
- `shared/org.ts` : état calculé (`stateOf` : `running` l'emporte, sinon un accès `via: 'a-faire'` → à outiller), noms choisis (`withOverrides`), `checkTeam` (cohérence, testée).
- **L'id d'un agent ne change jamais** : droits, mémoire, historique, coûts s'y rattachent. Le nom affiché vient de la table `agent_names` (`PUT /api/agents/:id`, `name`/`phrase`, `null` = défaut).
- Sondes (`server/probes.ts`) : connexion TCP chaque minute vers `HOSTS[probe.host]:port`. Depuis le Mac, les ports du homelab ne répondent pas (seul Dockhand) : en local, presque tout est rouge, c'est normal.

## Stack
Node 24 (TypeScript exécuté directement), `node:http` + petit routeur (`server/http.ts`), `node:sqlite`, zod ; React 19 + Vite + Tailwind 4 + Vibe Design 1.7.0, react-query.
Tests : `npm test` (base en mémoire, sans sondes ; `test/setup.ts` impose un `DATA_DIR` temporaire supprimé à la fin, et `server/config.ts` refuse de démarrer sous test s’il pointe sur `data/` : jamais la vraie base `data/qg-aylabs.db`). Captures du README : prises sur une base vide, sans sondes.

## Ajouter un agent ou un outil
Modifier `shared/team.ts`, lancer `npm test` (cohérence), tenir à jour la carte des projets de la mémoire globale si un outil change de port.

## Noms des agents
Seuls les chefs reçoivent un nom choisi ; les autres gardent le nom de leur métier (le Domoticien, ex-« Rick » ; le Stagiaire,
id `intendant`, ex-Intendant). Un nom choisi qui redit le défaut (« domoticien ») est ignoré (`withOverrides`).

## Seulement les vrais agents
L'équipe ne contient que des agents qui existent vraiment (`running` renseigné, testé : `autonome`, `appli` = vit dans une appli comme Creator Studio ou Fine Print, `session`). Les rôles imaginés au départ sont dans `docs/idees-agents.md` : on les recrée un par un quand ils sont branchés. Le labo garde toutes ses pièces, même vides.

## Tenues des personnages : Aymeric décrit, Claude modifie
Pas d'interface d'habillage. Quand Aymeric dit « mets une casquette rouge au Monteur » ou « change la couleur du Juriste », modifier `color` ou `look` de l'agent dans `shared/team.ts` (type `Look` dans `shared/types.ts` : `hat`, `glasses`, `shirt` avec `motif`, `neck`, `shoes`, `ring`, `antenna`). Pour un accessoire qui n'existe pas encore, l'ajouter au type puis le dessiner dans `web/src/components/CharacterArt.tsx` (repère 100 × 110), en gardant le style rond du robot. Montrer le résultat avant de commiter.

## Le labo
`web/src/pages/Labo.tsx` : chaque agent a un poste (`POSTS`, `DESKS`) où il est assis ; il ne se lève que pour aller voir un collègue, une réunion ou un café, par l'allée centrale. Les positions se calculent à chaque image (`where`) : **jamais de transition CSS sur les personnages**, le tri par profondeur les déplace dans le DOM et casse les transitions (ils « se téléportaient »).

## Sondes « pas vérifiables d'ici »
`server/config.ts` : `HERE` (le Mac en dev, le homelab dans Docker, forçable par `QG_HOST`) et `reachable()`. Depuis le Mac, le homelab ne répond que sur Dockhand : les autres outils du homelab sont gris (« Pas vérifiable d'ici »), jamais rouges. Rouge = vraie panne.

## Le Standardiste et le moteur du Mac
- Page **Demander** (`web/src/pages/Demander.tsx`) → `POST /api/asks` → le QG pousse un travail `think` au moteur → Claude Haiku (`claude -p`, abonnement, sans outils) choisit l'agent d'après l'annuaire (`shared/routing.ts`). `POST /api/asks/:id/go` lance l'agent : `launch` (session Claude Code ouverte dans Terminal, dossier `launch.cwd` de l'annuaire) ou la page `open.url` de son appli. Choisir un autre agent = une correction, réinjectée comme exemple dans les demandes suivantes (table `asks`).
- **La voix** : même dictée que le brainstorming de Creator Studio (`web/src/lib/useVoiceRecorder.ts`, copie) : Espace pour parler, Espace pour envoyer, Échap pour annuler ; morceaux coupés aux pauses, transcrits par Whisper sur le Mac via le moteur (`POST /api/transcribe` → travail `transcribe` → whisper.cpp :8000). L'audio ne sort pas de la maison.
- **Le moteur** (`moteur/moteur.ts`, launchd `fr.aylabs.qg-moteur`, `moteur/install.sh`, carte dans Mac admin) se connecte au QG (`GET /api/moteur/connect`, SSE) : jamais le QG vers le Mac. Clé `MOTEUR_TOKEN` (≥ 24 caractères) dans `.env` (non versionné) et dans l'env de la stack. Le moteur ne prend du QG que l'id de l'agent : le dossier vient de l'annuaire.
- Depuis le Mac, le QG n'est joignable que par son domaine Pangolin : la ressource `qg.lefeyer.fr` doit laisser passer `/api/moteur/*` sans la connexion Pangolin (la clé protège).
- Consignes des agents qui n'ont pas de dépôt à eux : `agents/<id>/CLAUDE.md` (Coach, Chef maison, le Domoticien…). Le Domoticien (`domoticien`, la domotique) tourne sur l'IA locale (voir « Le Domoticien et l'IA locale ») ; le Chef maison coordonne et ne touche plus à Home Assistant.
- Rôles proposés (pas encore branchés) : listés dans `PROPOSES` du test ; ils dorment dans le labo et le Standardiste ne les propose qu'en dernier recours.

## Telegram et réponses directes
- **Bot `@qg_aylabs_bot`** (`moteur/telegram.ts`), tenu par le moteur du Mac en long polling (rien d'ouvert sur internet). Ne sert que `TELEGRAM_CHAT_ID` ; `TELEGRAM_BOT_TOKEN` et l'identifiant sont dans `.env` (jamais versionnés, jamais affichés). Texte ou vocal (Whisper) → `POST /api/moteur/asks` (demande `via: 'telegram'`, visible dans « Demander ») → boutons : `r:` réponse directe, `s:` session, lien pour les agents d'appli.
- **Réponse directe** (`reply` dans l'annuaire) : le moteur lit les adresses fixées dans l'annuaire, puis l'agent répond sans aucun outil (lecture seule). Coach : Health sur 30 jours.
- **Sessions** lancées avec `--remote-control` : elles se reprennent depuis l'appli Claude du téléphone.
- **Questions d'état** : contexte spécial `atelier:` (`moteur/etat.ts` : bulle, sessions Claude Code dans le dossier de l'agent, dernier échange). Le Monteur répond avec (`agents/montage/CLAUDE.md`) ; pour un agent qui n'a qu'une session, Telegram répond à « il en est où ? » (`isStateQuestion`) avec cet état, puis le bouton de session.
- Les agents de `also` qui savent répondre répondent même si l'agent principal n'a qu'une session ou une appli (`answerAlso`, `POST /api/moteur/asks/:id/also`).
- Une demande Telegram dont l'agent n'a ni réponse directe ni travail passe `proposed` (« proposée, pas lancée ») ; `sansReponse` / `statutDemande` (`shared/routing.ts`) la font compter sans réponse par le journal et l'Améliorateur, comme une demande restée `routed` plus de 10 min.
- **Demande en erreur** (moteur cassé, QG injoignable) : gardée 24 h dans `telegram-erreurs.json` (cache), bouton « Relancer »
  (`x:<id>`) qui la refait avec la conversation d'alors ; au démarrage du moteur, celles de moins de 6 h sont rappelées une fois.
- **Notifications** : `POST /api/notify {text}` → travail `notify` → Telegram. Pour les routines et alertes (Veilleur).

## Le Stagiaire (Todo)
- État « À la demande » (`running: 'demande'`) : il n'a ni session ni appli, il répond sur Telegram et dans « Demander ».
- Il lit les tâches ouvertes de Todo (`https://todo.lefeyer.fr/api/tasks`, clé `TODO_API_KEY` facultative dans `.env`).
- Pour agir, il termine sa réponse par un bloc ```actions``` ; `moteur/actions.ts` ne garde que l'ajout et le cochage (tâches ouvertes existantes), le moteur les fait et confirme lui-même ce que Todo a accepté. Jamais de suppression ni de modification.
- Ses consignes : `agents/intendant/CLAUDE.md`. Toute réponse directe reçoit la date et l'heure de Paris.

## Les agents qui lisent (Cuisinier, Veilleur, Diffuseur, Analyste, Comptable)
- `reply.context[].url` accepte `{today}`, `{in:N}`, `{ago:N}`, `{yearStart}` et `mealie:/api/…` (Mealie de Bonap, `MEALIE_URL` / `MEALIE_TOKEN` dans le `.env` du Mac) ; `pick` réduit la réponse avant de la donner au modèle (exécuté sur le Mac).
- Tous en lecture seule. Le Diffuseur ne publie jamais : la publication reste dans Creator Studio.
- Ronde du Veilleur (`moteur/veille.ts`) : toutes les 10 min, Dockhand + Mac admin ; un message Telegram seulement quand un souci apparaît ou se règle (état gardé dans `~/Library/Caches/qg-aylabs/veille.json`). `VEILLE=off` pour la couper.
- Proxmox (`moteur/proxmox.ts`, `docs/proxmox.md`) : token API en lecture seule (`PROXMOX_URL`, `PROXMOX_TOKEN`,
  `PROXMOX_FINGERPRINT` dans le `.env` du Mac), éteint tant qu'il manque. La ronde du Veilleur y ajoute nœud, VM/LXC
  arrêtées (sauf `PROXMOX_IGNORE`), stockage et RAM/disque à 90 % ; contexte spécial `proxmox:` quand on lui parle.
- **Mises à jour Proxmox de la nuit** (`moteur/majnuit.ts`, demande d'Aymeric du 24/12, sans GO) : de `PROXMOX_MAJ` (23 h,
  `off` pour couper) à `PROXMOX_MAJ_FIN` (5 h), juste après les sauvegardes (vzdump de la nuit fini, aucun job dans les 3 h,
  sinon départ à 2 h) ; simulation `apt-get -s full-upgrade` par SSH ; pas cassant (aucun paquet retiré, pas de version
  majeure de PVE) → intervention du Sysadmin avec GO, beelink → minix → optiplex en dernier ; cassant → elle attend son GO + Telegram.
  Le Mécano lit `proxmox-detail:` (en plus : snapshots de chaque VM/LXC, tâches Proxmox en échec), sans aucune action.
- Vidéothécaire (Loisirs, sans IA) : Plex (LXC 120, 192.168.68.86) prévient Watched (webhook `media.scrobble`), Watched appelle
  `POST /api/agent/videothecaire/vu` (AGENT_TOKEN) → travail `film_vu` → le moteur envoie l'affiche et les boutons 1–10 / « à revoir »
  (`n:<workId>:<note>`) dans Loisirs ; le clic repart par `POST /api/moteur/watched/note` → le QG fait le PATCH vers Watched
  (`WATCHED_URL`, réseau local : le Mac n'atteint pas le homelab en direct). Radarr/Sonarr : pas encore branchés (`server/watched.ts`).
- Encore proposé : Interprète (pas de synthèse vocale installée).

## Le Bibliothécaire (Books)
- `bibliothecaire` (Loisirs, Sonnet, `running: 'appli'`, consignes `agents/bibliothecaire/CLAUDE.md`) : l'IA de Books
  (`~/Git/books`, stack `books` :3330, https://books.lefeyer.fr), le journal de lecture d'Aymeric. Books appelle la route
  générique `POST /api/agent/bibliothecaire` (AGENT_TOKEN, `{system, prompt, schema?, label}`) → travail `local` →
  `forApp` (`POUR_APPLI` de `moteur/moteur.ts`) : relance de discussion (réponse courte lue à voix haute), résumé de
  chapitre et question sur toute la base (schéma JSON). C'est l'appli qui donne la tâche précise.
- Relance de lecture (`moteur/lecture.ts`, sans IA) : chaque soir à `RELANCE_LECTURE` (20:30 par défaut, heure de Paris,
  `off` pour couper ; rattrapée jusqu'à 23 h si le moteur redémarre), `GET <BOOKS_URL>/api/agent/relance?days=3`
  (`BOOKS_URL`, `BOOKS_TOKEN` dans le `.env` du Mac) ; pour chaque livre `sleeping` (3 au plus, les plus endormis
  d'abord), un mot dans Loisirs avec un bouton vers `/livres/<id>` (`telegram.rappel`, sans résumé qui retirerait le
  lien). Au plus une relance tous les 3 jours par livre (`relance-lecture.json` dans le cache). Books injoignable : une
  ligne de log, pas d'alerte.
- Poste dans le labo : un fauteuil de lecture dans le coin de la salle loisirs (`post('bibliothecaire', …)`).

## Les rappels de Cars
- `moteur/voitures.ts`, sans IA : chaque matin à `RAPPELS_VOITURE` (09:00 par défaut, heure de Paris, `off` pour couper),
  `GET <CARS_URL>/api/rappels` (`~/Git/cars`, stack `cars` :3350, par le tunnel Pangolin du Mac, sans jeton) → un mot par
  voiture dans Maison, avec un bouton vers sa page. Redit si l'état change, ou chaque semaine tant qu'un contrôle ou un
  entretien dépassé n'est pas fait (`rappels-voiture.json` dans le cache). Cars injoignable : nouvel essai toutes les
  15 min jusqu'à 21 h, une ligne de log.

## Conversation, modifications, Mécano
- Telegram garde les 3 derniers échanges (oubliés après 12 h de silence, `/nouveau` pour repartir de zéro), dans
  `~/Library/Caches/qg-aylabs/telegram-conversation.json`. Ils vont au Standardiste (une suite reste chez le même agent)
  et à l'agent (« modifie-la »). Les alertes du Veilleur en font partie : « répare » juste après part au Mécano.
- Le Stagiaire modifie une tâche (`update` → `PATCH /api/tasks/:id` de Todo) au lieu de la recréer. Toujours aucune suppression.
- Le Mécano (`moteur/homelab.ts`) lit `homelab:` (stacks, conteneurs, 40 dernières lignes de logs de ce qui va mal) et peut
  seulement redémarrer, démarrer ou redéployer une stack existante. Le reste (code, compose) : session dans ~/Git, avec `ship`.
- Sous une réponse d'un agent qui a aussi une session, Telegram met un bouton « Session avec … ».
- Le Stagiaire relance aussi : tâches en retard et produits Creator Studio reçus sans vidéo. Point du matin sur Telegram
  chaque jour à `INTENDANT_MATIN` (09:00 par défaut, `off` pour le couper) ; il entre dans la conversation.
- Garde-fous du Mécano. En réponse (`vet` dans `moteur/homelab.ts`) : stacks vitales interdites (`VITALES`), action seulement
  si la demande le dit, 2 au plus, 15 min entre deux relances d'une même stack, journal `~/Library/Logs/qg-aylabs-mecano.log`.
  En session (`launch.guard: 'homelab'`) : `--settings` avec le hook `moteur/guards/homelab-guard.py` (bloque le destructif
  même accepté) et `--permission-mode default` (chaque commande demande l'accord d'Aymeric).
- Scénariste (`moteur/script.ts`) : `studio-script:` retrouve la vidéo dont il parle (Haiku sur les productions en cours) et
  donne son script HTML ; `file:` donne STYLE.md et RETOURS.md d'aylabs-scripts. Il modifie par remplacements exacts
  (tout ou rien), après sauvegarde dans `~/Library/Caches/qg-aylabs/scripts/` ; « annule » remet la version d'avant.

## Plusieurs agents pour une demande, demander depuis le labo
- Le Standardiste peut confier une demande à 3 agents au plus : `agent` (partie principale) + `also` (0 à 2, colonne `asks.also`). En mode réponse, ceux qui savent répondre répondent en parallèle, chacun à sa partie ; `answers` garde la réponse de chacun, `answer` les réunit (Telegram, page Demander). `others` reste « à sa place ».
- Le labo a sa zone de demande d'une ligne (micro, texte, Demander) ; la réponse s'affiche seule (pas de boutons, sauf « Lancer la session » / « Ouvrir » si l'agent ne répond pas directement). Le Standardiste se lève, passe à chaque bureau concerné, les agents ont une bulle tant qu'ils travaillent ; ça bouge même simulation coupée.
- Le labo est en plein cadre (`AppShell bleed`, Vibe Design 1.8.0).
- Domaines (`TEAMS`, un chef chacun, `kind: 'chef'`) : Vidéo (Chef vidéo), Tech = `infra` (Chef tech ; Tech lead, Sysadmin, Déployeur, Archiviste, Transcripteur, Interprète), Business (Chef business ; Analyste, Comptable, Juriste, Secrétaire, Journaliste), Maison (Chef maison = `domotique` ; le Domoticien (`domoticien`) pour Home Assistant, Ayko, Cuisinier, Stagiaire, Coach), Projets (Cheffe de projet ; Améliorateur), Loisirs (Chef loisirs ; Vidéothécaire, Éclaireur = veille gaming/animes, Voyagiste). Aymeric reste le chef des chefs ; le champ `chef` n'est pas utilisé.

## Le Développeur (modifie les applis, tout seul)
- `work: 'code'` dans l'annuaire, « À la demande ». Le Standardiste lui confie toute modif d'appli (code, interface, le
  labo et ses meubles, le QG lui-même) ; le labo, Telegram et « Demander » (bouton « Fais-le ») le lancent sans clic.
- `POST /api/asks/:id/go` → travail `develop` (`moteur/dev.ts`) : Haiku choisit le dépôt parmi ~/Git d'après
  `~/.claude/memory/carte-des-projets.md` ; refus si le dépôt libre n'est pas sur main ou a des modifs non commitées
  (quelqu'un y travaille), jamais parce que le Tech lead y est déjà (il se dédouble, voir « Copies du Tech lead ») ; puis `claude -p` (Opus, `acceptEdits`, `--permission-prompts none`, Bash ouvert mais garde-fou
  `moteur/guards/dev-guard.py` avec `QG_DEV_REPO`) modifie, vérifie, commite (identité AymericLeFeyer par variables d'env).
- Le moteur, pas la session, fait la suite : s'il y a un commit et une `release.yml`, le Déployeur lance
  `~/.claude/bin/ship <dépôt>`. Étapes → `POST /api/moteur/asks/:id/step` (colonne `asks.steps`, statut `working`), le
  compte rendu final (`done`) → la demande + Telegram. Les envois au QG insistent (le QG peut être en train d'être redéployé).
- Le labo relit la demande toutes les 4 s (`useWorking`, `web/src/components/Steps.tsx`) : bulle sur celui qui travaille,
  le Développeur va voir le Déployeur quand il passe la main, chaque étape au journal.
- Garde-fou (testé) : pas de push ni de ship en session, pas de réécriture Git ni de changement de branche, ni docker,
  Dockhand, ssh, sudo, launchctl ; rien hors du dépôt (cd, rm -r, redirections, Write/Edit) ; pas de `.env` ni de clés.
  Il juge la commande, pas le texte : message de commit et heredoc (sauf vers un interpréteur) ignorés, commandes de pure
  lecture libres de chercher n'importe quel mot et de lire un autre dépôt de ~/Git (`code_of`, `read_only`).
  Arrêter un processus (`kill`, `pkill`, `killall`, `lsof -ti tcp:PORT | xargs kill`) : permis seulement si tous ceux
  visés sont à la session (descendants du processus claude, ou orphelins nés pendant la session dans le dépôt) ; `kill_problem`.
- Bureau dans le labo : salle Infra, en face du Sysadmin (`DESKS.developpeur`).
- Autre dépôt dans la foulée : une demande qui a aussi une partie ailleurs (le QG surtout) → le Développeur finit par
  `SUITE_DANS: <dépôt> | <consigne>` (2 au plus, `readSuites` de `moteur/dev.ts`) ; le moteur y lance un second chantier
  (commit, Déployeur) et réunit les comptes rendus. Plus de « je le fais dans le dépôt du QG ? ».
- Relance du moteur (`moteur/relance.ts`) : chaque minute, si `~/Git/qg-aylabs` a un nouveau commit déjà sur origin/main,
  dépôt propre, aucun dépôt occupé et `pgrep -P <pid moteur> -f claude` vide, le moteur sort et launchd le relance ; le
  nouveau moteur dit sur Telegram « Moteur relancé sur <commit> » (`moteur-relance.json` dans le cache). `RELANCE=off` pour couper.
- Chantier coupé (`moteur/coupes.ts`) : le moteur note chaque chantier dans `~/Library/Caches/qg-aylabs/chantiers-en-cours.json`
  tant qu'il dure ; au démarrage, ce qui y reste est coupé : l'échange passe `cut` (« coupé », avec la dernière étape), les
  commits restés sur le Mac repartent en ligne (`leftovers` + `deploy` de `moteur/dev.ts`), Telegram prévient Aymeric.

## L'Améliorateur (tes retours sur l'équipe)
- `ameliorateur` (infra, Opus) répond avec le contexte spécial `echanges:` (`moteur/ameliorateur.ts` : tous les échanges du jour lus à `/api/asks`, et au moins les 5 derniers presque entiers, sans les siens) plus `projets:`. Il lit les 5 derniers échanges de la conversation (les autres agents : 3 ; la mémoire de Telegram et du labo en garde 5).
- Ses actions `projets` passent par la Cheffe de projet : bulle `chef-projet` pendant l'écriture, compte rendu « La Cheffe de projet : … », titres notés gardés dans `~/Library/Caches/qg-aylabs/ameliorateur-taches.json`.
- Ronde de lui-même (`AMELIORATEUR_RONDE`, `off` pour couper) : toutes les heures de 8 h à 22 h, s'il y a eu de nouveaux échanges terminés depuis la dernière (`ameliorateur-vu.txt` dans le cache), il les relit et fait noter ses suggestions ; Telegram seulement s'il a fait noter quelque chose.
- Récap du soir à `AMELIORATEUR_SOIR` (22:00 par défaut, `off` pour couper) sur Telegram : ce qu'il a fait noter, l'analyse de la journée, ses idées dans la story « Suggestions d'amélioration » (projet QG AyLabs).

## La Cheffe de projet (appli Projets) et « dépile les tâches »
- `chef-projet` (business, Sonnet) répond avec le contexte spécial `projets:` (projets + stories + tâches ouvertes de https://projects.lefeyer.fr, `PROJETS_URL`) et les actions `projets` (`moteur/projets.ts` : bloc ```projets``` add / update, validé, jamais de suppression ; une tâche datée part dans Todo, c'est l'appli Projets qui s'en charge).
- Dépiler : une demande au Développeur qui parle de tâches (`WANTS_TASKS`) reçoit les tâches ouvertes du projet du dépôt (projet dont `folder` = `~/Git/<repo>`). Il termine par `TACHES_FAITES: <id>, …` ; s'il y a eu un commit, le moteur passe ces tâches « fait » dans Projets (étapes « Cheffe de projet » dans le labo et le journal).
- Tout le projet (28/12, `wantsAll`, `planBacklog`, `backlogLine` de `moteur/projets.ts`) : « toutes les stories / toutes les tâches / tout le projet » l'emporte sur une story citée à côté (le 23/12, la consigne relayée de la Cheffe de projet en citait une : 19 tâches sur 23) ; deux stories citées = les deux. Story après story, sans story à la fin, 40 au plus (`MAX_TACHES`) ; le compte rendu dit « N annoncées (par story), M traitées » et ce qui n'a pas été pris.
- Bureau : salle business, à côté du Comptable et de l'Analyste.

## Agenda et planning (Stagiaire seul)
- `moteur/planning.ts` : bloc ```planning``` (place, unplace, move, work, **rdv**), seulement pour le Stagiaire (le Diffuseur lit le planning sans y écrire).
- `rdv` : un rendez-vous dans l'agenda via `POST /api/planning/appointments` de Creator Studio (création seulement), agenda « perso » (`calendar.lefeyer_aymeric_gmail_com`) ou « couple » (`calendar.aymeric_emilie`). Un rendez-vous ne va jamais dans Todo.

## Relais entre agents
- `moteur/relais.ts` : un agent dont la fiche a `reply.relay` (la Cheffe de projet → `developpeur`) peut finir sa réponse par un bloc ```relais``` `{agent, demande}`. Le moteur le retire de la réponse et le renvoie au QG, qui lance le collègue sur la même demande avec cette consigne (`server/asks.ts`, étapes « passe la main au Développeur » puis « s’y met dans … »).
  Un collègue sans `work` (le Sysadmin, `relay: ['developpeur', 'mecano']` de la Cheffe de projet pour les tâches Homelab) répond
  sur la même demande (réponse ajoutée sous celle de la Cheffe de projet, intervention préparée s'il le faut).
- Une tâche nommée (id ou titre) dans un autre projet que celui du dépôt (Money, sans dépôt) : le moteur suit et commente
  la tâche d'origine (`tasksNamedElsewhere`), jamais une tâche de suivi dans le projet du dépôt.

## Qui travaille, et les applis du Mac
- `moteur/chantiers.ts` : les sessions Claude Code actives dans ~/Git (journal `~/.claude/projects/*/*.jsonl` modifié il y a
  moins de 3 min, dossier lu dans le journal). Le moteur l'envoie toutes les 20 s (`POST /api/moteur/chantiers`) ; le labo
  l'affiche (bouton marteau, « En ce moment », `GET /api/chantiers`). En ligne de commande : `~/.claude/bin/qui-travaille
  ~/Git/qg-aylabs` (sort en 1 si quelqu'un y travaille) : **à lancer avant de modifier le QG ou de redémarrer le moteur**.
- `moteur/local.ts` : serveur du moteur sur **127.0.0.1:3290** (`MOTEUR_LOCAL_PORT`), jamais exposé. Les applis du Mac
  (Montage Studio) y envoient `POST /actifs {source, list}` (bulles du labo, liste oubliée après 60 s sans nouvelle) et
  `POST /notify {text, from}` (Telegram, avec la tête de l'agent).

## Le Journaliste (News)
- `journaliste` (business, Opus, internet) écrit News (`~/Git/news`, stack `news` :3300, https://news.lefeyer.fr) : `moteur/journaliste.ts` + `writeNews()` dans `moteur/moteur.ts`.
- Chaque jour à l'heure des réglages de News (07:00 par défaut, `JOURNALISTE=off` pour couper, drapeau `journaliste-matin.txt` dans le cache) : réunion des chefs : chaque chef consulte d'abord son équipe (`equipeDe`, `teamAsk` : membres avec `reply`, `running`, hors `PAS_INTERVIEW`), puis lui seul est interviewé (`chefAsk` : le plus important, 2 à 4 points) ; les membres ne paraissent pas dans News ; tout en `dry` (réponse sans aucune action, blocs retirés), échanges et commits de la veille, petite veille web (`claude -p --tools WebSearch,WebFetch`), puis `POST /api/agent/editions` ; dossier du jour selon `schedule[jour]` : `qg`, `agent` (rapport approfondi d'un agent, ex. Coach), `veille` (web), `maison` (bilan fait par le Domoticien en local, `MAISON_BILAN` ; le Journaliste ne lit que son rapport). Un mot sur Telegram avec le lien.
- **Règles d'Aymeric** (`REGLES_AYMERIC`, 02/01/2027, dans toutes les consignes du matin et du podcast) : posts toujours automatiques (seulement les ÉCHECS), vidéo « en ligne » seulement si publique (sinon réservée aux membres), anniversaires à J-2, J-1 et jour J, jamais la Bambu Lab, repas seulement s'ils sont dans Bonap. Les états viennent du code (`etatPost`, `visibiliteVideo` dans `shared/team.ts`), pas de l'IA locale.
- **Bulletin de la maison** (`bulletinAsk`) : chaque matin, le Domoticien relève l'énergie d'hier comparée à la veille (statistiques HA), les appareils hors ligne et les batteries < 20 % ; section « La maison » de l'édition, reprise par le Chef maison dans la vidéo.
- News est joint par Pangolin : `/api/agent/*` doit passer sans la connexion Pangolin ; jeton `NEWS_TOKEN` dans le `.env` du Mac et dans l'env de la stack `news`.
- L'édition porte `interviews[].summary` (1 ou 2 phrases du Journaliste, fusionnées par id d'agent, '' sinon ; le texte complet reste) et `actions` (5 au plus, projet = id de Projets donné en matière et vérifié dans `parseEdition`, story « Depuis News » par défaut) : bouton « Ajouter une tâche » de News.
- **Podcast du daily** (`moteur/podcast.ts`, `makeDailyPodcast()` dans `moteur/moteur.ts`, rendu `podcast/`) : après chaque quotidienne, en parallèle du dossier, le Journaliste fait une vidéo de 5 min au plus « en mode daily » : il ouvre avec l'essentiel, puis le point du jour (météo par le Domoticien, rendez-vous et tâches du jour puis anniversaires à 7 jours par le Stagiaire : `podcastJour()` lit Creator Studio, People, et la météo lue par le Domoticien en local, ha-mcp + Ollama en lecture seule — jamais une API météo externe), chaque chef donne son récap (du plus important au moins important), en clôture le dossier du jour de News en ~30 s (`rubrique: 'dossier'`, jamais coupé par `fitToDuration` : le podcast attend la fin du dossier, `dossierFait` de `writeNews` ; relance à la main : le dossier déjà publié ce jour-là), il conclut. Script par Claude (bloc ```podcast```), voix Piper du Mac (`fr.aylabs.piper` :8010, Mac admin), **une voix par agent retenue dans `~/Library/Application Support/qg-aylabs/voix.json`** (le Journaliste = siwis ; modifier ce fichier pour changer une voix, ids dans `VOICES`), phrases synthétisées une à une (sous-titres), hauteur décalée par ffmpeg, au-delà de 5 min les dernières prises de parole sautent (`fitToDuration`). Vidéo Remotion (`podcast/`, projet à part avec ses node_modules, hors image Docker) : **tournée dans la salle de réunion du labo** (plan et décor de `web/src/lib/laboCarte.tsx`, partagé avec la page Labo ; alias `@`/`@shared`/React/react-query dans `podcast/remotion.config.ts`), plan large puis gros plan sur chacun à son tour (il se lève, les autres s'estompent), titre animé, infos importantes écrites à l'écran (`cards` du script, placées à la phrase qui contient leurs mots `quand`), encarts météo / tâches / anniversaires avec les vraies données, sous-titres karaoké, `CharacterArt` du QG importé tel quel, animé par variables CSS (`podcast/src/chr.css`) car Remotion ne rend pas les animations CSS ; bouche = enveloppe du son. Envoi `PUT /api/agent/podcast` de News (seule la dernière vidéo est gardée), rien ne reste sur le Mac. À la main : `curl -X POST 127.0.0.1:3290/podcast -d '{"date":"AAAA-MM-JJ"}'`. Aperçu : `cd podcast && npm run studio`.
- À la main : `curl -X POST 127.0.0.1:3290/journal -d '{"theme":"homelab"}'` (`{"daily":true,"theme":null}` = récap seul).
- Quand on lui parle : contexte spécial `news:` (ses 7 derniers numéros).
- **Veille vidéo** (`moteur/veille-video.ts`, onglet « Vidéos » de News) : toutes les 5 min, `GET /api/agent/videos/plan` →
  `decide` : `manual` (« Lancer la veille maintenant »), `night` (après `settings.hour`, dans les 6 h, une fois par nuit :
  drapeau `journaliste-videos.txt` du cache), `request` (vidéos collées seulement ; après un échec, 1 h avant de retenter).
  Une veille à la fois, jamais pendant l'édition du matin (`veilleBusy` / `journalBusy`). `claude -p` avec pour seuls outils
  le serveur MCP `moteur/veille-mcp.ts` (navigateur Playwright de lecture `moteur/youtube.ts` + `news_publier` → `POST
  /api/agent/videos`, 409 = créateur évité, plafond `perNight` + demandes) et `--max-budget-usd settings.maxCost`.
  Début / fin → `POST /api/agent/videos/run` ; coût réparti entre les vidéos (republiées avec `cost`). `VEILLE_VIDEO=off` coupe.

## Le Comptable et Money
- `moteur/compta.ts` : toutes les 10 min (`MONEY=off` pour couper), le dernier grand livre d'Indy déposé dans `~/Documents/Indy` (`COMPTA_INDY`) part vers Money (`~/Git/money`, stack `money` :3310, https://money.lefeyer.fr) par `POST /api/agent/import` s'il a changé (empreinte `money-grand-livre.sha` dans le cache). Contexte `compta:` du Comptable = `GET /api/agent/summary` mis en texte (repli : lignes brutes du CSV).
- Money est joint par Pangolin : `/api/agent/*` doit passer sans la connexion Pangolin ; jeton `MONEY_TOKEN` dans le `.env` du Mac et dans l'env de la stack `money`.
- Le lundi à `COMPTABLE_RAPPEL` : tâche Todo si le grand livre a plus de 6 jours (PayPal n'est plus réclamé : ressaisi dans Indy).

## Tech lead, Chef vidéo, Sysadmin (19/12)
- **Tech lead** (id `developpeur`, `moteur/dev.ts`) : la session `claude -p` reçoit `--agents` (`CREW` : `developpeur`
  Opus, `testeur` Sonnet) et l'outil `Agent`. Il fait seul une tâche simple ; une tâche compliquée ou délicate, il la
  répartit entre autant de développeurs et de testeurs qu'il faut (consignes : `agents/developpeur/CLAUDE.md`). Le moteur
  suit chaque appel `Agent` du flux stream-json (étapes « confie à un développeur : … », « a fini : … », équipe en cours) ;
  seul le Tech lead commite. Fin : étape « prévient la Cheffe de projet », puis le board avance (`settleTasks`).
  Les sous-agents passent par le même garde-fou (les hooks PreToolUse valent pour eux). Délai : 90 min.
- **Copies du Tech lead** (`moteur/copies.ts`, `docs/dedoublement.md`) : jamais de refus pour un dépôt occupé. Main pris
  → la demande (ou une `SUITE_DANS`) part dans un worktree `~/Git/.qg-copies/<dépôt>-<demande>` sur la branche
  `qg/<demande>` ; le moteur la fusionne dans main (`--no-ff`) quand main est libre, une fusion et un ship à la fois par
  dépôt (`RepoLocks`) ; conflit → fusion annulée, branche gardée, tâches « à vérifier ».
- **Tâche bloquée « en cours »** (28/12, `recoverStuck` de `moteur/moteur.ts`, `stuckTasks` / `stuckCommit` de
  `moteur/projets.ts`) : avant chaque dépilage (nuit et « Lancer »), une tâche « en cours » depuis plus de 2 h
  (`TACHE_BLOQUEE_H`) sans chantier dans le dépôt de son projet ni demande qui la cite passe « fait » si un commit déjà sur
  main la livre (cité dans un compte rendu de la tâche, ou son id abrégé dans un message de commit), sinon « à faire » avec la raison.
  Pour ça, chaque commit qui livre une tâche cite son id court (29/12, « (tâche 3e91a7e8) ») : règle des consignes du Tech
  lead et du brief des tâches (`tasksBrief`), cherchée par `taskCommitArgs` (`git log -i -F --grep`).
- **Défaut repéré en chemin** (29/12, `readDefauts` / `noteDefauts` / `defautsSansTache` de `moteur/projets.ts`) : un
  défaut laissé de côté ou une vérification restante, le Tech lead le note par une ligne `DEFAUT_NOTE: <dépôt ou projet> |
  <titre> | <constat>` (`DEFAUT_RULES`, dans chaque chantier et dans `tasksBrief`) ; le moteur crée la tâche (story
  « Défauts repérés » du projet, sans doublon de titre ouvert) et le compte rendu dit « Noté dans Projets : … ». Filet : un
  « non corrigé », « reste à voir »… sans aucune ligne DEFAUT_NOTE → « ⚠️ Défaut cité sans tâche » au compte rendu.
- **Tâche en pause** (28/12) : statut `en_pause` de Projets (ajouté dans l'appli Projets), posé par la Cheffe de projet
  sur « annule / mets en pause / pour le moment ». Jamais prête (`ready`, `candidates`) : ni triée, ni annoncée, ni lancée,
  la nuit comme par « Lancer » ; citée par son id, rien ne part à sa place (`paused` de `pickBacklog`). Le départ de la nuit
  et le récap du matin disent combien attendent (`enPause`). Aymeric la reprend en la repassant « à faire ».
- **Captures du testeur** (`moteur/capture.ts`, testé dans `test/capture.test.ts`) : pour une modif d'interface, le
  testeur lance depuis l'appli `node ~/Git/qg-aylabs/moteur/capture.ts --serve "<serveur de dev>" <http://127.0.0.1:PORT/page>`
  (plusieurs adresses, `--wait <ms>`) : ordinateur 1280 px et mobile 375 px, clair et sombre, pleine page, 4 PNG par
  adresse dans `<tmpdir>/qg-captures/<horodatage>/` + erreurs de console et requêtes en échec. Adresses locales seulement
  (127.0.0.1, localhost, [::1] ; si 127.0.0.1 ne répond pas mais localhost oui, comme Vite, il bascule). Playwright n'est
  pas une dépendance : pris dans le dépôt courant, sinon bonap / move / creator-studio, dont le chromium est dans
  `~/Library/Caches/ms-playwright` (rien ne s'installe). Le serveur tourne dans son groupe de processus, arrêté avec ses
  enfants à la fin, même sur erreur ou Ctrl-C (personne n'a à tuer un serveur à la main). Le garde-fou laisse
  passer la commande (la commande `--serve` reste jugée) et la lecture des PNG.
- **Captures en ligne (23/12)** : à la fin du chantier, le moteur envoie au QG les PNG des lots cités dans le compte rendu
  (`moteur/captures.ts`, 3 lots × 12 PNG de 5 Mo au plus, lus seulement dans `<tmpdir>/qg-captures`) par
  `POST /api/moteur/captures/<lot>/<f>.png` (clé du moteur) et remplace les chemins par 3 liens au plus
  (`https://qg.lefeyer.fr/captures/<lot>` = galerie, ou le PNG). Le QG les garde 7 jours dans `DATA_DIR/captures`
  (`server/captures.ts`, purge au démarrage puis chaque heure). Le résumé Telegram garde ces liens ; le QG rend les URL
  des réponses cliquables (`web/src/components/Linked.tsx`).
  Le 01/01, les liens manquaient : la session du testeur a son propre dossier temporaire (`…/scratchpad/qg-captures`),
  le moteur ne cherchait que dans le sien. Il lit maintenant aussi le dossier cité dans le compte rendu (seulement sous
  /private/tmp ou /private/var/folders, `inTempDir`), et des PNG cités hors d'un lot (`…/scratchpad/shots/x.png`,
  `findLoose`) partent dans un lot `vrac-<heure>`.
- **Chef vidéo** (`chef-video`, `agents/chef-video/CLAUDE.md`) : pilote chaque vidéo ; son contexte `atelier:` réunit
  l'état de toute son équipe (`with`). L'orchestration vit dans Montage Studio (`~/Git/aylabs-remotion/montage`).
- **Sysadmin** (id `mecano`, ex-Veilleur + Mécano) : rondes du Veilleur (veille 10 min, CI 30 min) ; une alerte
  « Ça ne va pas » part aussitôt en réponse au Sysadmin, qui répare s'il le peut (`veilleAlert`, une tentative au plus
  toutes les 20 min, garde-fous de `vet`), puis Telegram dit l'alerte et ce qu'il a fait. `AUTO_REPARE=off` pour couper.
- Domotique s'appelle **Chef maison** (id `domotique` inchangé) ; depuis le 2026-12-20, il coordonne et le **Domoticien** (`domoticien`) fait la domotique. Le Chef de projet est **une cheffe** (« Cheffe de projet », voix siwis-grave).

## Le labo vivant (19/12)
- `web/src/pages/Labo.tsx` : bâtiment 48 × 22 + terrasse (x 34–48, y 22–29). Nouvelles pièces : **Espace détente**
  (arcade, télé, poufs, lecture), **Salle de jeux** (ping-pong, babyfoot, aquarium, salon), **Terrasse** (parasols,
  transats, hamac). Mobilier dans `web/src/lib/detente.tsx`.
- **Flex office** : un agent ne va à un bureau (`FLEX`, par salle ; le sien s'il est libre, sinon un de réserve, sinon un
  autre) que quand `/api/working` le dit au travail ; il y court (`RUN`), puis rentre en pause. Le Standardiste reste
  à l'accueil. Les proposés font la sieste (transats, hamac).
- **Copies** : N entrées d'un même agent dans `/api/working` = N personnages (« Animateur 2 » apparaît à côté de lui avec
  des étincelles, file à un bureau, puis disparaît quand il a fini).
- **Vie du labo** (interrupteur, allumé par défaut) : en pause, ils changent de coin, jouent au ping-pong ou au babyfoot,
  vont au café, regardent les poissons, papotent, se réunissent. Chemins : `route()` (allée centrale, allée de la salle
  de jeux, allée de la terrasse) ; une place = siège + chemin depuis l'allée (`Place`).

## Chefs de domaine, groupe Telegram, labo à deux étages (19/12)
- **Groupe Telegram du QG** (`moteur/telegram.ts`) : un groupe à sujets créés par Aymeric. Le premier groupe à sujets où il
  écrit devient le QG (`/ici` pour en changer) ; chaque sujet est reconnu à son nom (`domainOfTopic`, d'après le message de
  création que porte chaque message du sujet) ; `/sujets` crée ceux qui manquent. Le groupe est gardé dans
  `~/Library/Caches/qg-aylabs/telegram-groupe.json`. Général = le Standardiste ; un sujet de domaine = la demande part
  avec `domain` (`/api/moteur/asks`) : seule l'équipe du domaine peut la prendre, son chef par défaut. Chaque message
  spontané (`notify(text, from)`) part dans le sujet du domaine de `from`, signé de son nom. Sans groupe : tout en privé
  comme avant. Une conversation (mémoire des 3 derniers échanges) par sujet.
- Contexte `atelier:` : un chef voit l'état de tout son domaine.
- **Labo** : rez-de-chaussée = travail (une salle par domaine, bureau du chef en tête), 1er étage = pauses (café, sieste,
  détente, bibliothèque, salon télé, jeux, jardin sur toute la longueur). Décor et objets cliquables (ampoule, bloc « ? », boulier) dans `web/src/lib/deco.tsx` ; l’affiche de la salle vidéo lit `/api/derniere-video` (RSS YouTube d’AyLabs et d’Aymeric, server/video.ts). On arrive au rez-de-chaussée. En bas, le Standardiste, les chefs, Ayko et le studio son (Transcripteur, Interprète) toujours à leur poste ; chaque matin la réunion des chefs (le Journaliste interroge les chefs, qui parlent pour leur équipe ; tous autour de la table au labo) et ceux qui travaillent : en fin
  de travail, on reste 12 à 22 s à son bureau, puis on remonte ; l'escalier (x 12–15.4, pied en 15.8 sur l'allée) relie les deux
  (`trip()`, étape `floor`). Zoom molette / pincement / double-clic / boutons, glisser pour se déplacer (`View`).
- Fiche d'un agent : bouton « Avatar » = son personnage en PNG 512 × 512 (photo de bot ou de groupe).
- Telegram embelli (19/12) : réponses et alertes en HTML (`md()` convertit le Markdown des agents), en tête l'icône du
  domaine et le nom de l'agent ; photo du groupe (`moteur/assets/groupe.png`) et icônes des sujets posées une fois
  (`Groupe.decor`). **Un bot par chef** (facultatif) : `TELEGRAM_BOT_VIDEO`, `_TECH`, `_BUSINESS`, `_MAISON`,
  `_PROJETS`, `_VIDEOTHEQUE` dans `.env` ; il parle dans son sujet sous le nom du chef (le moteur fait `setMyName`) et
  reçoit les clics de ses boutons ; le bot du QG lit tout. Photo d'un bot : BotFather `/setuserpic` avec l'avatar de la fiche.
- Noms des bots (19/12) : le moteur relit `/api/team` toutes les 5 min ; chaque bot de domaine prend le nom donné au chef
  dans le QG (`setMyName`), le bot du QG celui du Standardiste dès qu'il est renommé. Le sujet « Vidéothèque » est devenu
  « Loisirs » (migration dans `decorate()`), variable `TELEGRAM_BOT_LOISIRS`.
- Interventions du Sysadmin (19/12, `moteur/intervention.ts`) : sur une demande (« mets à jour minix »), il prépare un
  bloc ```intervention``` (plan en commandes exactes, risques, retour) → tâche « à vérifier » dans le projet Homelab ;
  GO d'Aymeric en commentaire → la ronde (1 min) le lance seul (claude -p, garde-fou `intervention-guard.py` : SSH root
  vers les 3 nœuds seulement) → compte rendu, « à valider ». L'optiplex (LXC 125 = toute l'IA) attend que personne ne
  travaille. Contexte `noeuds:` : paquets à mettre à jour de chaque nœud (SSH, lecture). `INTERVENTIONS=off` coupe.
- Salaires (19/12, page /salaires, fiche agent « Coût ») : `moteur/salaires.ts` relit tous les journaux Claude du Mac
  (~/.claude/projects, sous-agents compris), attribue chaque session (entrypoint `qg-aylabs-*`, « Tu es le Monteur… »,
  registre `salaires-sessions.jsonl` des réponses du moteur via `think({ agent })`, sessions de l'app = Aymeric), compte
  tokens et prix API par jour → POST /api/moteur/salaires toutes les 15 min. `server/salaires.ts` : part de chacun ×
  forfait (FORFAIT_EUROS, 100 €/mois). Les anciennes réponses non notées (`_moteur`) se répartissent selon la table usage.
- Décor à vraies données (19/12) : `/api/labo/chiffres` (server/chiffres.ts, cache 10 min) → feuille de route (3 projets
  les plus chargés de Projets : à valider / en cours / à faire) et bourse (vues 30 j de Creator Studio, évolution, courbe
  par semaine). Les textes sur un panneau se posent avec `wallXMatrix` / `wallMatrix`, jamais un `rotate`.
- Le serveur (homelab) joint Projets et Creator Studio par l'IP locale (`HOMELAB_HOST`:3290 / :8080), jamais par `*.lefeyer.fr` (page Pangolin).
- Telegram : tout message (réponse, alerte, compte rendu) passe par `brief` (Haiku, 3 lignes, sans liens ni détails) ; le texte complet reste dans le QG / Projets.

## Dépilage du 20/12
- **Export 4K** : le Monteur lance aussi le rendu (`actions: 'montage'`, seul `rendu` permis pour lui ; étapes et consignes
  restent au Chef vidéo). La file de `moteur/montage.ts` retient qui a lancé ; un rendu parti est suivi (`renduState`,
  fichier `montage-file-rendus.json` du cache, 3 h au plus) et celui qui l'a lancé prévient à la fin ou en cas d'échec.
- **« Souviens-toi »** (`moteur/memoire.ts`) : l'Archiviste répond sans session (`actions: 'memoire'`, bloc ```memoire```).
  Notes dans `~/Library/Application Support/qg-aylabs/notes-equipe.json` (`QG_NOTES`), copiées dans
  `~/.claude/memory/notes-equipe.md` (+ une ligne MEMORY.md). Chaque note vise des agents (`pour`) : elle entre dans leurs
  consignes à chaque réponse (`notesFor`). Un `seuil` (ram / disque / stockage) relève le seuil d'alerte de la ronde
  Proxmox (`thresholdFor`, alias ha/haos/hass = Home Assistant). Semis : « HA à 92 % de RAM, normal » (seuil 95 %).
- **Pipeline rouge** (`moteur/dev.ts`, `shipAndRepair`) : le moteur reprend la session du Tech lead (`--resume`) avec le
  log (`gh run view --log-failed`), 2 essais au plus, puis le Déployeur relance ; « en ligne » seulement une fois vert.
  Pas encore pour les copies fusionnées par le moteur (`moteur.ts`, fusion puis `deploy`).
- **Sysadmin et sauvegardes** (`moteur/intervention.ts`) : une intervention avec GO ne part pas pendant un vzdump sur ses
  machines ; elle attend (`interventions-attente.json` du cache, revérifie toutes les 10 min, 3 h au plus) puis reprend
  avec le même GO. Claude peut aussi s'arrêter avec `ATTENTE_SAUVEGARDE: …` : même attente, puis reprise.
- **Agenda du Stagiaire** : actions `edit` (renommer, déplacer) et `remove` (supprimer) d'un rendez-vous des agendas
  perso et couple, par son uid (donné entre crochets dans l'agenda) ; le moteur ne les fait que si la demande le dit
  (`askedFor`). Routes `PATCH` / `DELETE /api/planning/appointments` de Creator Studio.

## Le Domoticien et l'IA locale (20/12)
- **Décision d'Aymeric : aucune donnée de Home Assistant ne part chez Claude.** Le Domoticien (`domoticien`, `llm: 'local'`) lit, analyse
  et pilote HA sur le Mac avec Ollama (qwen3:14b, `OLLAMA_MODEL`) ; seule sa réponse en sort (Telegram et son résumé Haiku,
  Standardiste, Journaliste). Plus de session Claude Code pour lui (elle enverrait HA au cloud), état « À la demande ».
- Réutilisable : tout agent `llm: 'local'` répond par `thinkLocal` (`moteur/maison.ts`) au lieu de `think` ; avec
  `reply.mcp: { server, tools }`, le moteur fait la boucle d'outils (`moteur/ollama.ts`, client MCP HTTP `moteur/mcp-http.ts`).
  Adresse du serveur : `MCP_<SERVEUR>_URL` dans le `.env` du Mac (ha-mcp : `MCP_HOME_ASSISTANT_URL`), pas le MCP de l'app Claude.
- Garde-fous (testés, `test/maison.test.ts`) : jamais supprimer, redémarrer, sauvegardes, HACS, caméras (`pickTools`) ; en `dry`
  (interviews, bilan, météo) seulement les outils qui lisent ; une action ne vise qu'un `entity_id` déjà lu dans un résultat
  d'outil (`entityIds`). La demande d'Aymeric vaut accord ; il demande si c'est ambigu. Journal : `~/Library/Logs/qg-aylabs-local.log`.
- ha-mcp éteint : le Domoticien répond « je ne peux pas lire la maison » sans faire échouer la demande (`Indisponible`).
- Ronde (`startRonde`, `RICK_RONDE=off`) : toutes les 30 min, un modèle Jinja par `ha_eval_template` (sans IA) : hors ligne
  (domaines bavards ignorés) et batteries < 20 % (sauf téléphones, tablettes, montres : `RONDE_IGNORE`) ; alerte après deux
  rondes, « réglé » quand ça revient, état dans `maison-ronde.json` du cache ; la première ronde prend ce qui est déjà hors
  ligne comme point de départ (pas d'alerte). HA injoignable = un seul message. Muette tant que l'adresse n'est pas réglée.
- **Mises à jour HACS** (24/12, `DOMOTICIEN_MAJ`, 07:00 par défaut, `off` pour couper) : chaque matin le Domoticien installe les
  mises à jour du marketplace (entités `update.*` de plateforme `hacs`) avec `ha_manage_updates`, débloqué pour cet appel seulement
  (`unlock` de `pickTools`, `MAJ_OUTILS`) ; jamais Core, OS, add-ons, firmwares, ni redémarrage. Telegram s'il a fait quelque chose.
- `reply.mcp.params` : pour un outil, les seuls paramètres montrés au modèle (`ha_search` en a 17, qwen3 les mélangeait).
  Réponses du Domoticien : 1 à 3 min (réflexion de qwen3). ha-mcp est réglé en lecture seule par Aymeric : pour qu'il pilote,
  activer les outils d'action dans ha-mcp (la liste du Domoticien les prévoit déjà).
- **Modèle « maison » (24/12)** : tous les agents locaux demandent `maison` (`localModel()`, `OLLAMA_MODEL`), que Mac admin publie
  selon le mode IA (boost gpt-oss:20b ~13 Go, normal ministral-3:14b ~9 Go, léger ministral-3:8b ~6 Go, libre = rien) et garde
  chargé : la mémoire suit le mode, et le moteur n'envoie pas de `keep_alive` pour « maison » (il le déchargerait au bout de 30 min).
  `OLLAMA_CTX` 16 384 par défaut, la même fenêtre que Mac admin et Ayko (sinon Ollama recharge), `OLLAMA_THINK=off`.
- **Le `.env` se charge dans `moteur/env.ts`, importé en premier par `moteur.ts`** : les imports d'ESM passent avant le corps du
  fichier ; avant le 24/12, `OLLAMA_MODEL=maison` était ignoré et tout le monde demandait qwen3:14b (désinstallé).
- **Modèle absent → « maison »** (27/12, `pickLocalModel` de `moteur/ollama.ts`) : si le modèle demandé manque dans Ollama, la
  réponse part sur « maison » ; le Sysadmin le dit dans le sujet Tech (`onLocalFallback`, une fois par modèle toutes les 6 h),
  la ligne de `qg-aylabs-local-runs.jsonl` porte `fallback`, et le bilan de l'Améliorateur le compte. « maison » absent aussi : échec clair.
- **Une demande locale à la fois** (`thinkLocal`, file dans `moteur/maison.ts`) : la réunion du matin en lance plusieurs ; le délai
  de chacune court à partir de son tour. Le QG attend une réponse locale jusqu'à 15 min (`server/asks.ts`).
- **Agents locaux (21/12)** : le Domoticien, le Stagiaire (`intendant` : tâches, agenda, proches ; ~20 k jetons lus), le Comptable,
  la Secrétaire (réponses + tri des mails importants de `startMailWatch`) et le Juriste répondent avec Ollama. Reste sur Claude :
  la lecture des contrats dans Fine Print (autre dépôt). Le résumé Telegram
  (`brief`, Haiku) ne voit que leur réponse finale.
- Pastilles : un LLM `where: 'local'` s'affiche « Local · maison », « Local · Whisper », « Local · Piper » (Whisper et Piper sont
  des IA locales, pas des modèles de langage).
- **Coach, Cuisinier, Voyagiste en local aussi** (21/12) : leurs réponses directes. Le Coach n'a plus de session Claude Code
  (elle enverrait Health au cloud, « À la demande ») ; celle du Voyagiste reste sur Claude (recherches web).
- **L'Améliorateur surveille l'IA locale** : chaque réponse locale ajoute une ligne à `~/Library/Logs/qg-aylabs-local-runs.jsonl`
  (agent, durée, échec, appels d'outils en erreur, longueur ; jamais le contenu). Contexte `ia-locale:` (`localRunsBrief`,
  7 jours) ; son récap du soir dit qui galère et propose de repasser un agent sur Claude (jamais le Domoticien).
- **La boîte mail de Creator Studio = la Secrétaire** (21/12) : `POST /api/agent/secretaire {system, prompt, schema?, label?}`
  (clé `AGENT_TOKEN` de la stack, = `QG_AGENT_TOKEN` de Creator Studio, qui appelle `http://192.168.68.87:3280`) → travail
  `local` du moteur (`forApp`, seulement les agents de `POUR_APPLI`) : ses consignes + celles de l'appli, Ollama, `schema` →
  `format` d'Ollama. Bulle dans le labo pendant qu'elle écrit. Plus aucun fournisseur cloud pour les mails.
- Sonde de Home Assistant : connexion TCP au port de ha-mcp (`HOSTS.ha`, `HA_HOST`, 192.168.68.65:9583), sans rien lire.

## Dépilage du 23/12 (story « Suggestions d'amélioration »)
- **Aiguillage** : un « GO / oui / vas-y » moins de 30 min après qu'un agent a demandé un accord va à cet agent sans Haiku
  (`goTarget`, `shared/routing.ts`). Repas au planning → Cuisinier ; « vérifie », état du homelab → Sysadmin ; consigne
  durable sur un agent → Archiviste ; question sur le daily / News → Journaliste.
- **Relais** : jusqu'à 2 collègues par bloc ```relais``` (liste) ; un collègue relayé qui renvoie (« hors de ma portée »,
  « Pour le Domoticien… ») déclenche un relais de plus, une fois (`renvoiVers`). La Cheffe de projet passe Home Assistant au Domoticien.
- **Board** : le dépôt suit le projet nommé (`pickRepo`) ; une tâche livrée repassée « à faire » par Aymeric avec
  « pourquoi pas à valider ? » / « ok go » passe « à valider » sans être refaite (`deliveredReply`) ; « ses questions t'y
  attendent » seulement s'il y a une question (`hasQuestion`).
- **Sysadmin** : l'intervention vit dans la tâche reçue (ou dans la story d'origine), sans doublon ; un commentaire GO
  d'Aymeric dans la tâche vaut GO ; « vérifie » n'est jamais un GO ; `pct snapshot` d'un LXC à bind mount = plan à revoir
  (vzdump) ; « à valider » seulement avec `INTERVENTION_FINIE` ; l'attente « personne ne travaille » ne vaut que pour une
  mise à jour ou un redémarrage de l'optiplex / du 125.
- **CI** : une panne passagère de GitHub est relancée une fois (`gh run rerun <id> --failed`, cache `ci-relances.json`)
  avant toute alerte ; le garde-fou permet cette commande, `--failed` obligatoire.
- **Telegram** : un agent qui n'a qu'une session la voit lancée tout de suite (sauf question d'état ou simple « merci »).
- **Domoticien** : outils ha-mcp de lecture en plus (`ha_get_logs`, `ha_get_integration`, `ha_config_list_helpers`,
  `ha_get_system_health`) ; `ha_manage_updates` interdit (il installe). La ronde alerte tout de suite sur fuite, fumée,
  gaz, CO, alarme déclenchée et HA injoignable.
- **Secrétaire** : contexte `mails-complets:` (corps entier des fils nommés dans la demande, `moteur/mails.ts`).
  **Analyste** : grille de sponsos TTC dans ses consignes, passe la main au Comptable pour la TVA.
