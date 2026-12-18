# Des agents qui se dédoublent quand la charge monte : cadrage

Idée d'Aymeric du 18/12 : « les agents pourraient se dédoubler en cas de besoin, par exemple le Développeur s'il y a
beaucoup de tâches ». Rien n'est branché : ce document pose les choix à faire avant d'écrire le code.

## Où ça coince aujourd'hui
- **Réponses directes** (Cuisinier, Intendant, Mécano…) : chaque demande lance déjà son propre `claude -p`. Deux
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
