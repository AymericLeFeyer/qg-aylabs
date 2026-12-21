# Des agents qui se dédoublent quand la charge monte : cadrage

Idée d'Aymeric du 18/12 : « les agents pourraient se dédoubler en cas de besoin, par exemple le Développeur s'il y a
beaucoup de tâches ».

## Décidé (19/12)
- Nombre de copies : « autant qu'il en faut » (Aymeric). Pas de plafond.
- Dépôts différents (option 3) : **en place**. Le moteur lance autant de Tech leads que de demandes, chacun dans son
  dépôt. Une demande qui touche aussi le QG enchaîne un second chantier là-bas (`SUITE_DANS`).
- Même dépôt (option 1, décidé le 19/12 : « plusieurs branches et après vous mergez comme des humains ») : **en place**.
  Plus aucun refus. Si le main d'un dépôt est déjà pris par un chantier, la nouvelle demande (ou une `SUITE_DANS`) part
  tout de suite dans une copie du Tech lead : `git worktree add -b qg/<demande> ~/Git/.qg-copies/<dépôt>-<demande> main`,
  session `develop()` avec `cwd`, `branch`, `noShip`. Quand la copie a fini, le **moteur** (pas la session) fusionne sa
  branche dans main (`git merge --no-ff`, « Fusion de la copie du Tech lead : … », identité d'Aymeric), seulement quand
  le main du dépôt est libre (chantier principal et son ship finis), une fusion à la fois, puis range la copie
  (`git worktree remove`, `git branch -d`) et passe au Déployeur s'il y a une pipeline Release.
- Conflit : `git merge --abort`, main inchangé, branche `qg/…` gardée, le compte rendu le dit et les tâches de Projets
  du chantier passent « à vérifier » (pas « à valider »). Main sale ou pas sur main au moment de fusionner : pareil.
- Un seul `ship` à la fois par dépôt : le main de chaque dépôt est un verrou avec file d'attente (`RepoLocks`,
  `moteur/copies.ts`) tenu par le chantier principal jusqu'à la fin de son ship, puis par chaque fusion et son ship.
  Copie impossible à créer : la demande attend en file (« en attente derrière le chantier en cours dans … »).
- Moteur redémarré pendant une copie : le chantier noté dans `chantiers-en-cours.json` porte la copie ; ses commits
  restent sur la branche (rien de fusionné ni mis en ligne tout seul), une copie vide est rangée. La relance du moteur
  attend qu'aucune demande, copie ni file ne reste.

## Où ça coince aujourd'hui
- **Réponses directes** (Cuisinier, Stagiaire, Mécano…) : chaque demande lance déjà son propre `claude -p`. Deux
  questions au Comptable en même temps donnent deux réponses en parallèle. **Elles se dédoublent déjà**, sans le
  montrer. Rien à faire, sauf l'afficher dans le labo.
- **Le Développeur** : `busyRepos` refuse un deuxième chantier dans le même dépôt (« le Développeur travaille déjà dans
  … »), et une demande « dépile les tâches » fait toutes les tâches **à la suite** dans une seule session. C'est là que
  le dédoublement servirait.

## Ce qu'il faudrait décider

### Qui se dédouble
Proposé : **le Développeur seulement** au début. Les agents de réponse le font déjà ; le Mécano et le Scénariste
agissent sur un état partagé (une stack, un script) : deux copies se marcheraient dessus.

### À partir de quelle charge
Proposé : une demande de dépilage avec **4 tâches ou plus**, ou une deuxième demande pendant qu'un chantier tourne
**dans un autre dépôt** (ça, on peut l'autoriser dès maintenant : seul le même dépôt est vraiment risqué).

### Combien de copies
Proposé : **2 au plus** au début (3 avec ton accord). Chaque copie est une session Opus : le coût double.

### Comment elles ne se gênent pas (le point dur)
Deux sessions qui écrivent dans le **même dépôt** en même temps se marchent dessus (fichiers, commits, tests). Trois
façons :
1. **Un worktree Git par copie** (`git worktree add` sur une branche `dev/<tâche>`), puis le moteur ramène chaque
   branche sur main l'une après l'autre (fusion en avance rapide ou rebase, tests relancés) avant le Déployeur. Propre,
   mais il faut gérer les conflits : une fusion qui coince → la tâche passe « à vérifier ». Le garde-fou interdit
   aujourd'hui de changer de branche : il faudrait que **le moteur**, pas la session, crée et fusionne les branches.
2. **Découper par fichiers** : le Chef de projet répartit les tâches pour que deux copies ne touchent jamais les mêmes
   fichiers. Simple, mais deviner les fichiers d'avance est peu fiable.
3. **Des dépôts différents seulement** : on ne dédouble que si les tâches visent des applis différentes. Zéro conflit,
   gain plus limité.

Proposé : commencer par **3** (déblocage de `busyRepos` par dépôt, plusieurs chantiers en parallèle sur des dépôts
différents), puis **1** si ça ne suffit pas.

### Le Déployeur
Un seul `ship` à la fois par dépôt (sinon deux pipelines se doublent). Il faut une file par dépôt dans le moteur.

### Dans le labo
Une copie = un personnage « Développeur 2 » avec la même tenue et un badge, assis à un bureau libre de la salle Infra,
qui disparaît à la fin. Le journal et les bulles suivent chaque copie.

## Questions pour Aymeric
1. D'accord pour commencer par « plusieurs chantiers en parallèle sur des dépôts différents » (option 3) ?
2. Combien de copies au plus, vu le coût (2 ? 3 ?)
3. Pour le même dépôt plus tard : d'accord pour que le moteur crée des branches temporaires et les fusionne lui-même ?
