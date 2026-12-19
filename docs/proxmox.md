# Proxmox pour le Veilleur et le Mécano

Le moteur du Mac lit Proxmox avec un **token API en lecture seule**. Tant que le token n'est pas dans le `.env` du Mac,
tout ce qui touche à Proxmox reste éteint (pas d'erreur, pas d'alerte).

## 1. Créer le rôle, l'utilisateur et le token (à faire par Aymeric, sur le nœud Proxmox)

Dans un shell du nœud (Shell de l'interface web, ou ssh) :

```sh
# un rôle qui ne fait que regarder : état du nœud, des VM/LXC (snapshots compris), du stockage, des tâches
pveum role add QGLecture --privs "Sys.Audit VM.Audit Datastore.Audit"
# un utilisateur dédié au QG, sans mot de passe (il ne se connecte jamais à l'interface)
pveum user add qg@pve --comment "QG AyLabs (moteur du Mac), lecture seule"
pveum acl modify / --users qg@pve --roles QGLecture
# le token : privilèges séparés, et on lui donne le même rôle (sinon il n'a aucun droit)
pveum user token add qg@pve veilleur --privsep 1 --comment "Veilleur et Mécano"
pveum acl modify / --tokens 'qg@pve!veilleur' --roles QGLecture
```

La dernière commande `token add` affiche le secret **une seule fois** (`value`).

Ou dans l'interface : Datacenter → Permissions → Roles (QGLecture, les trois privilèges), Users (`qg`, realm `pve`),
API Tokens (`veilleur`, « Privilege Separation » cochée), puis Permissions → Add → API Token Permission sur `/`.

Vérifier :

```sh
pveum user token permissions qg@pve veilleur
```

Il ne doit y avoir que `Sys.Audit`, `VM.Audit`, `Datastore.Audit`.

## 2. Le brancher sur le Mac

Le fichier exact : **`/Users/aymeric/Git/qg-aylabs/.env`** (le `.env` à la racine du dépôt du QG sur le Mac, celui qui
contient déjà `MOTEUR_TOKEN` ; jamais versionné). Les trois nœuds (192.168.68.100, .101, .102) : si c'est un cluster
(`pvecm status` sur un nœud le dit), les commandes `pveum` du 1 se lancent **une seule fois**, sur n'importe quel nœud,
et le token vaut pour les trois. Le moteur essaie les nœuds dans l'ordre : si le premier est éteint, il passe au suivant.

Les empreintes des trois certificats, depuis le Terminal du Mac (une ligne par nœud) :

```sh
for ip in 100 101 102; do echo | openssl s_client -connect 192.168.68.$ip:8006 2>/dev/null | openssl x509 -noout -fingerprint -sha256; done
```

Puis ajouter à la fin du `.env` (adresses et empreintes dans le même ordre, séparées par des virgules) :

```sh
PROXMOX_URL=https://192.168.68.100:8006,https://192.168.68.101:8006,https://192.168.68.102:8006
PROXMOX_TOKEN=qg@pve!veilleur=<le secret affiché par « token add »>
# certificats auto-signés : on épingle leurs empreintes plutôt que de couper la vérification TLS
PROXMOX_FINGERPRINT=<empreinte du .100>,<empreinte du .101>,<empreinte du .102>
```

L'empreinte se lit aussi dans l'interface (nœud → System → Certificates → `pve-ssl.pem`, « Fingerprint »).
Trois nœuds **hors cluster** : chacun a ses propres utilisateurs, il faudrait le 1 sur chaque nœud et un token par
nœud ; le moteur n'en gère qu'un. Dans ce cas, mettre seulement le nœud principal dans `PROXMOX_URL`.

Puis redémarrer le moteur (seulement quand aucun travail n'est « en cours » dans le QG) :
`launchctl kickstart -k gui/$(id -u)/fr.aylabs.qg-moteur`.

Le port 8006 doit être joignable depuis le Mac (d'autres ports du homelab ne le sont pas toujours : vérifier avec
`curl -k https://192.168.68.100:8006/api2/json/version`, qui doit répondre 401 ; vérifié le 19/12 : les trois nœuds répondent).

## Le cluster, et la précaution qui compte (19/12)

`aylabs-cluster` : beelink (192.168.68.100), optiplex (.101), minix (.102). **Le LXC 125 « docker » sur l'optiplex porte
toutes les IA** (Dockhand, le QG). Avant de mettre à jour ou de redémarrer un nœud (surtout l'optiplex) ou ce LXC :
vérifier qu'aucun agent ne travaille (`/api/working` vide, aucune session lancée par le moteur), sinon attendre.
Mises à jour nœud par nœud, l'optiplex en dernier. Accès : SSH root du Mac (clé dans `/etc/pve/priv/authorized_keys`,
partagée par le cluster) pour `apt update` / `apt full-upgrade` ; token `qg@pve!mecano` en Administrator
(`PROXMOX_TOKEN_MECANO`), l'utilisateur `qg@pve` aussi (un token séparé n'a jamais plus de droits que son utilisateur).
Aymeric : le Mécano peut toucher à tout, sans VM « vitale » ; la seule barrière est son GO.

## 3. Ce que le Mécano peut faire sur Proxmox

### Décidé par Aymeric (19/12)
« Analyser les logs, détecter le problème, et réparer à ma demande : accès complet, mais seulement quand j'accepte. »
Le circuit retenu :
1. **Diagnostic** : le Mécano lit (Proxmox, stacks, logs) et écrit ce qu'il a trouvé dans une tâche du projet
   **Homelab** de Projets : le problème, la cause probable, la réparation proposée (les commandes exactes), et une
   **analyse de risques** (ce qui peut casser, ce qui est perdu, comment revenir en arrière, snapshot pris avant).
   La tâche passe « à vérifier ».
2. **Accord** : Aymeric répond **GO** en commentaire de la tâche. Rien ne se fait sans ce GO, ni sur une tâche qu'il
   n'a pas écrite lui-même.
3. **Réparation** : le Mécano fait exactement ce qui était proposé (snapshot d'abord), commente le résultat, la tâche
   passe « à valider ».

À brancher : le token « mecano » en écriture (ci-dessous, à créer par Aymeric), la ronde qui lit les GO dans Projets, et
les actions Proxmox du moteur. En attendant, le Mécano lit et dit quoi faire.

### Proposition d'avant (niveaux)

**Aujourd'hui : rien.** Il lit (état, snapshots, tâches en échec) et dit précisément quoi faire ; Aymeric le fait. Ses
consignes (`agents/mecano/CLAUDE.md`) le disent, et son token est en lecture seule : Proxmox lui-même refuserait.

Proposition pour la suite, une fois validée :

| Niveau | Actions | Comment |
| --- | --- | --- |
| Permis quand tu le demandes (« redémarre la VM web », « répare ») | démarrer une VM/LXC arrêtée ; la redémarrer proprement (reboot, pas d'arrêt forcé) ; prendre un snapshot avant une intervention (`qg-AAAAMMJJ-HHMM`) | mêmes règles que les stacks : seulement si la demande le dit, 2 actions au plus, pas deux fois la même VM en 15 min, journal `~/Library/Logs/qg-aylabs-mecano.log` |
| Seulement après ton « oui » explicite à sa proposition | arrêter proprement (shutdown) une VM/LXC ; revenir à un snapshot (on perd ce qui a changé depuis) ; supprimer un snapshot **qu'il a pris lui-même** | il propose, attend ton « oui » dans le message suivant, puis agit |
| Jamais | arrêt forcé (stop), suppression d'une VM/LXC ou d'un disque, le nœud lui-même (redémarrage, mises à jour), stockage, réseau, migration, redimensionnement, les VM/LXC **vitales** (celle qui porte Dockhand, Pangolin et le QG) | refusé dans le code (comme `VITALES` pour les stacks) **et** par Proxmox |

Pour que Proxmox l'impose lui-même, un second token, séparé de celui du Veilleur :

```sh
pveum role add QGMecano --privs "VM.Audit VM.PowerMgmt VM.Snapshot"
pveum user token add qg@pve mecano --privsep 1 --comment "Mécano : démarrer, redémarrer, snapshot"
# seulement sur les VM/LXC permises, une ligne par VM (les vitales n'en ont pas) :
pveum acl modify /vms/<id> --tokens 'qg@pve!mecano' --roles QGMecano
```

`VM.PowerMgmt` permet aussi l'arrêt forcé : c'est le code du moteur qui ne le proposera jamais, l'ACL limite les dégâts
aux VM non vitales.
