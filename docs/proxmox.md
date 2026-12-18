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

Dans `~/Git/qg-aylabs/.env` (jamais versionné) :

```sh
PROXMOX_URL=https://<ip-du-nœud>:8006
PROXMOX_TOKEN=qg@pve!veilleur=<le secret>
# Proxmox a un certificat auto-signé : on épingle son empreinte plutôt que de couper la vérification TLS
PROXMOX_FINGERPRINT=<empreinte SHA-256>
```

L'empreinte se lit dans l'interface (nœud → System → Certificates → `pve-ssl.pem`, « Fingerprint ») ou par
`openssl x509 -in /etc/pve/local/pve-ssl.pem -noout -fingerprint -sha256` sur le nœud.

Puis redémarrer le moteur (seulement quand aucun travail n'est « en cours » dans le QG) :
`launchctl kickstart -k gui/$(id -u)/fr.aylabs.qg-moteur`.

Le port 8006 doit être joignable depuis le Mac (d'autres ports du homelab ne le sont pas toujours : vérifier avec
`curl -k https://<ip-du-nœud>:8006/api2/json/version`, qui doit répondre 401).
