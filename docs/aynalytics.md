# L'Analyste et Aynalytics : récupérer les chiffres sans ouvrir le VPS

Analyse demandée le 18/12 (tâche « Brancher l'analyste sur Aynalytics »). Contraintes d'Aymeric : Aynalytics reste sur
le VPS, derrière la protection actuelle ; on **tire** les données (pull) ; **le VPS ne pointe jamais vers le
homelab**, seulement l'inverse. Rien n'est branché : ce document sert à choisir.

## Ce qui existe (dépôt ~/Git/aynalytics)
- **Collector** public (`/v1/collect`, `/sdk.js`) : il reçoit les événements des sites. Il ne sert aucune statistique.
- **Dashboard** (API + interface) : aucun port publié, joignable seulement par une ressource Pangolin **protégée
  (SSO)**, puis une **basic auth** (un seul compte, qui a tous les droits), puis un anti-CSRF sur les écritures.
- L'API du dashboard a déjà tout ce que l'Analyste veut lire, en GET : `/api/stats/overview`, `/api/stats/sites`,
  `/api/stats/timeseries`, `/api/stats/top?dimension=…` (pages, sources, pays…), `/api/stats/engagement`,
  `/api/stats/activity`, `/api/sites`. Les écritures (`POST/PATCH/DELETE /api/sites…`) sont aussi là, avec le même
  compte.

Qui appelle qui : c'est le **moteur du Mac** qui lit les données de chaque agent (contexte `reply.context`), jamais le
site du QG. Le sens « maison → VPS » est donc naturel : le Mac sort sur internet vers le VPS, comme il le fait déjà
pour les autres pages ; le VPS n'a rien à connaître de la maison.

## Les obstacles
1. **Le SSO de Pangolin** : il attend un navigateur connecté. Le moteur n'en a pas.
2. **La basic auth** : le seul compte peut aussi **supprimer** un site et ses événements. Le donner au moteur, c'est lui
   donner l'écriture.

## Les options

### A. Jeton d'accès Pangolin + jeton en lecture seule dans Aynalytics (recommandé)
- **Pangolin** : sur la ressource du dashboard, créer un **jeton d'accès** (Pangolin en propose par ressource,
  utilisable par en-têtes HTTP sans navigateur ; nom exact des en-têtes à vérifier dans ta version). Option en plus :
  une règle de chemin qui n'accepte ce jeton que sur `/api/stats/*` et `/api/sites`.
- **Aynalytics** (petite modif dans son dépôt) : une variable `READ_TOKEN` ; une requête `Authorization: Bearer
  <READ_TOKEN>` est acceptée **seulement en GET** et **seulement** sur `/api/stats/*`, `/api/sites` et `/api/health`.
  Tout le reste exige toujours la basic auth. Comparaison à temps constant, comme la basic auth. Tests à ajouter.
- **QG** : un contexte `aynalytics:` dans le moteur (même modèle que `proxmox:`), qui fait 4 ou 5 appels fixes
  (30 jours : overview, par site, top pages, top sources, engagement ; plus la comparaison avec la période d'avant)
  et les réduit avant de les donner à l'Analyste. Les deux jetons dans le `.env` du Mac (`AYNALYTICS_URL`,
  `AYNALYTICS_PANGOLIN_TOKEN…`, `AYNALYTICS_READ_TOKEN`), rien dans le site du QG ni dans l'annuaire.
- **Sécurité** : deux verrous indépendants (Pangolin puis Aynalytics) ; une fuite des jetons du Mac ne donne que la
  **lecture des statistiques** ; aucune écriture possible ; le VPS ne connaît pas la maison ; les jetons se révoquent
  chacun de leur côté.
- **Coût** : ~1 h dans Aynalytics (jeton + tests + release), ~1 h dans le QG, 5 min dans Pangolin.

### B. Jeton Pangolin seul + basic auth existante
Comme A sans toucher à Aynalytics : le moteur envoie le jeton Pangolin **et** la basic auth. Plus rapide, mais le Mac
détient un compte qui peut **supprimer** des sites et leurs données (l'anti-CSRF ne protège que contre un navigateur,
pas contre un client qui ajoute l'en-tête). À éviter, ou seulement en attendant A.

### C. Tunnel du Mac vers le VPS (WireGuard / Tailscale / SSH)
Le Mac rejoint le réseau privé du VPS et parle au dashboard sans passer par Pangolin. Le sens est bon (Mac → VPS),
mais il faut publier le port du dashboard sur l'interface du tunnel, maintenir un client VPN sur le Mac, et la basic
auth reste le seul verrou côté appli (même problème que B). Plus lourd que A pour moins de garanties.

### D. Le VPS envoie les chiffres (push)
Le VPS pousserait un résumé vers le QG ou vers Telegram. **Écarté** : c'est le VPS qui pointe vers la maison, ce que tu
refuses (et le QG devrait accepter des écritures venues d'internet).

### E. Résumé public non sensible
Un `/api/stats/summary` sans authentification avec seulement des totaux. Écarté : même des totaux de trafic n'ont pas
à être publics, et le jeton de A coûte à peine plus.

## Recommandation
**Option A.** Ordre de travail :
1. **Aynalytics** : `READ_TOKEN` en lecture seule (GET, `/api/stats/*` et `/api/sites`), tests, release, déploiement
   sur le VPS. C'est un autre dépôt : le Développeur peut le faire, dis-le-lui (« dans Aynalytics, ajoute le jeton
   en lecture seule de docs/aynalytics.md du QG »).
2. **Pangolin** (toi) : jeton d'accès sur la ressource du dashboard, si possible limité aux chemins ci-dessus.
3. **Mac** (toi) : les trois valeurs dans le `.env` du Mac.
4. **QG** : contexte `aynalytics:` du moteur, l'Analyste passe de « Creator Studio seulement » à « Creator Studio +
   trafic de tes sites », et l'annuaire montre l'accès en lecture.

## Questions pour toi
- Quels sites suivis l'intéressent (tous, ou seulement la vitrine / les sites liés à la chaîne) ?
- Ta version de Pangolin propose-t-elle les jetons d'accès par ressource (menu de la ressource → « Access Tokens » /
  « Share links ») ? Sinon, on passe par une règle de chemin + l'option C.

## Décidé (19/12) : option A, tous les sites suivis

### Ce qui est branché côté QG
`moteur/aynalytics.ts` + contexte `aynalytics:` de l'Analyste : 30 derniers jours de **tous** les sites (vue générale,
par site, 15 pages, 10 sources, 10 pays, engagement). Éteint tant que les réglages ci-dessous manquent : l'Analyste dit
alors « pas encore branché ».

### Il reste
1. **Aynalytics** (dépôt `~/Git/aynalytics`, pas encore fait) : la variable `READ_TOKEN` du dashboard, acceptée en
   `Authorization: Bearer` seulement en GET sur `/api/stats/*` et `/api/sites`. Demande au Développeur : « dans
   Aynalytics, ajoute le jeton READ_TOKEN en lecture seule décrit dans docs/aynalytics.md du QG ». Puis mets une valeur
   longue et aléatoire (`openssl rand -hex 32` dans le Terminal du Mac) dans l'env de la stack Aynalytics du VPS.
2. **Le jeton Pangolin** (toi, dans l'interface de Pangolin du VPS) : Resources → la ressource du dashboard Aynalytics →
   onglet **Authentication** (ou « Share Links ») → **Create Share Link / Access Token**, sans date d'expiration (ou
   longue). Pangolin affiche **une seule fois** un identifiant et un secret. Le moteur les envoie dans les en-têtes
   `P-Access-Token-Id` et `P-Access-Token` (en-têtes des jetons d'accès de Pangolin ; à vérifier dans ta version :
   si Pangolin renvoie quand même vers sa page de connexion, l'Analyste le dira).
3. **Sur le Mac**, à la fin de `/Users/aymeric/Git/qg-aylabs/.env` (le même fichier que `MOTEUR_TOKEN`) :

   ```sh
   AYNALYTICS_URL=https://<adresse du dashboard derrière Pangolin>
   AYNALYTICS_PANGOLIN_TOKEN_ID=<identifiant affiché par Pangolin>
   AYNALYTICS_PANGOLIN_TOKEN=<secret affiché par Pangolin>
   AYNALYTICS_READ_TOKEN=<la valeur mise dans READ_TOKEN sur le VPS>
   ```

   Puis redémarrer le moteur quand aucun travail n'est en cours (`launchctl kickstart -k gui/$(id -u)/fr.aylabs.qg-moteur`).

### Fait le 19/12 (après-midi)
- **Aynalytics** (commit 2d6310c, CI verte, images publiées) : `READ_TOKEN` en Bearer, accepté seulement en GET/HEAD sur
  `/api/stats/*` et `/api/sites` ; tout le reste (écritures, suppressions, autres pages) reste refusé. Tests ajoutés.
- **Mac** : `AYNALYTICS_URL=https://aynalytics.aycorp.dev` et un `AYNALYTICS_READ_TOKEN` aléatoire (64 caractères)
  ajoutés au `.env` du QG ; les deux lignes Pangolin sont là, vides.

### Ce qui reste à Aymeric
1. **VPS** : copier la valeur sur le Mac (`grep AYNALYTICS_READ_TOKEN ~/Git/qg-aylabs/.env | cut -d= -f2 | pbcopy`),
   la coller dans le `.env` d'Aynalytics du VPS sous le nom `READ_TOKEN=`, puis `docker compose pull && docker compose up -d`.
2. **Pangolin** : le jeton d'accès de la ressource `aynalytics.aycorp.dev` (voir plus haut), ses deux valeurs dans
   `AYNALYTICS_PANGOLIN_TOKEN_ID` et `AYNALYTICS_PANGOLIN_TOKEN` du `.env` du Mac.
3. Le moteur relit le `.env` à son prochain redémarrage (fait au calme, quand aucun agent ne travaille).

## Changement (19/12, soir) : la ressource du dashboard est **privée** dans Pangolin
Une ressource privée n'a ni lien de partage ni jeton d'accès : on la joint par un **client Pangolin**. Le Mac devient
donc un *machine client* (Clients → Machines), avec le CLI `pangolin` en service launchd :
`sudo pangolin service install client --id <ID> --secret <SECRET> --endpoint <URL de Pangolin>`. Split tunnel : seules
les ressources accordées à ce client passent par le tunnel ; le sens reste Mac → VPS.
- Dans Pangolin : la ressource privée du dashboard (cible : le conteneur `aynalytics-dashboard`, port 8081, sur le site
  du VPS), un alias (ex. `stats.aynalytics.internal`), et l'accès donné au machine client (onglet Access).
- Sur le Mac : `AYNALYTICS_URL=http://stats.aynalytics.internal:8081` (http accepté seulement vers une adresse privée :
  le tunnel chiffre déjà) ; les lignes `AYNALYTICS_PANGOLIN_TOKEN*` restent vides.
- Le `READ_TOKEN` d'Aynalytics reste le second verrou : même dans le tunnel, rien que de la lecture.

## En place (19/12, 16 h 15) : la solution retenue
- Pangolin du **VPS** : ressource **publique** « Aynalytics API » `https://aynalytics-api.aycorp.dev` → `aynalytics-dashboard:8081`,
  authentification Pangolin coupée, règles : 1) IP `82.67.0.18` (la maison) → outrepasser ; 2) chemin `*` → bloquer.
  La ressource privée « Aynalytics » (le dashboard pour Aymeric) ne change pas. Pas de client Pangolin vers le VPS sur le
  Mac : il a déjà celui du homelab (qg.lefeyer.fr passe par lui), deux clients se gêneraient.
- Dockhand du VPS, stack Git `aynalytics` : variable `READ_TOKEN` (pas de fichier `.env` pour une stack Git).
- Mac : `AYNALYTICS_URL=https://aynalytics-api.aycorp.dev` + `AYNALYTICS_READ_TOKEN` ; lignes Pangolin vides.
- Vérifié : sans jeton 401, avec jeton lecture 200 (sites, vue générale, pages, sources, pays, engagement), écriture 401.
- Si l'IP publique de la maison change, mettre à jour la règle 1.
