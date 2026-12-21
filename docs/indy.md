# Le Comptable et Indy : les options

Analyse demandée le 18/12 (tâche « Modifier l'agent Comptable pour prendre en compte les données Indy »). Rien n'est
branché : ce document sert à choisir.

## Ce que le Comptable a aujourd'hui
Il lit Creator Studio (revenus et dépenses par mois, par catégorie, par chaîne ; sponsos et leur statut). C'est la vue
« business de la chaîne », saisie ou importée dans Creator Studio. Ce qui lui manque, et qu'Indy a : la **vraie
compta** (transactions bancaires catégorisées, recettes encaissées, charges, TVA, cotisations, bénéfice, 2035 / bilan),
donc la réponse à « combien j'ai vraiment gagné », « combien je vais payer d'URSSAF / d'impôt », « cette dépense est-
elle déjà catégorisée ».

## Le point dur
Indy n'a **pas d'API publique** ni de jeton d'intégration (à notre connaissance, à revérifier dans Paramètres →
Intégrations le jour où on s'y met). Toute solution passe donc soit par ce qu'Indy **exporte**, soit par la **source**
des données d'Indy (la banque), soit par son API **privée** (celle de son site web).

## Les options

### 1. Exports d'Indy déposés dans un dossier du Mac (recommandé pour commencer)
Indy exporte : les transactions (CSV / Excel, avec catégorie comptable), le grand livre, le FEC (fichier des écritures
comptables, format normé), la déclaration 2035 et le bilan en PDF.
- **Comment** : tu exportes (une fois par mois, ou avant une question), tu déposes le fichier dans
  `~/Documents/Indy/` (ou iCloud Drive, pour le faire depuis le téléphone). Le moteur lit le plus récent de chaque
  sorte (nouveau contexte `indy:` dans `moteur/`, même modèle que `file:`), le réduit (totaux par mois et par
  catégorie, 200 dernières transactions) et le donne au Comptable.
- **Le FEC** est le meilleur format : normé (colonnes fixes : date, compte, libellé, débit, crédit), il ne casse pas
  quand Indy change son interface, et il contient tout (comptes 706 = recettes, 6xx = charges, 44x = TVA…).
- **Pour** : aucun accès à donner, rien qui sort de la maison, zéro risque, robuste. 1 h de travail.
- **Contre** : manuel, donc daté (le Comptable doit dire « d'après l'export du 2 décembre »). Le Stagiaire peut te
  relancer le 1er du mois (« exporte le FEC d'Indy »).

### 2. Partir de la banque, pas d'Indy
Indy ne fait que lire ta banque. Le QG peut la lire aussi :
- **Banque pro avec API** (Qonto, Shine, etc.) : clé API en **lecture seule** côté banque, le moteur lit les
  transactions en direct. Propre et officiel. Dépend de ta banque pro : laquelle est-ce ?
- **Agrégateur** (GoCardless Bank Account Data, Powens, Bridge) : connexion DSP2 en lecture, à renouveler tous les
  180 jours. GoCardless avait une offre gratuite pour un usage perso ; son ouverture aux nouveaux comptes est à
  vérifier. Les autres sont payants.
- **Pour** : en direct, officiel, lecture seule.
- **Contre** : on obtient les **mouvements**, pas la **compta** d'Indy (pas ses catégories, ni la TVA, ni les
  cotisations calculées). Le Comptable devrait recatégoriser lui-même : moins fiable que l'export.

### 3. L'API privée du site d'Indy (déconseillé)
Le site app.indy.fr parle à une API JSON interne. On pourrait la lire avec ta session (jeton de connexion copié du
navigateur, ou identifiants + 2FA).
- **Contre** : non documentée, change sans prévenir, session à renouveler, probablement contraire aux conditions
  d'utilisation, et un jeton qui donne **tous** les droits sur ta compta (lecture **et** écriture) stocké sur le Mac.
  Le risque est sans rapport avec le gain.

### 4. Le mail
Indy envoie des récapitulatifs et des rappels (échéances URSSAF, TVA, déclaration). Un relevé de ces mails donnerait
les **échéances**, pas les chiffres. Utile en complément de l'option 1, pas seule. Demande l'accès Gmail (le
connecteur n'est pas branché sur le QG aujourd'hui).

### 5. Saisir dans Creator Studio
Reporter dans Creator Studio ce qui manque (charges hors chaîne, cotisations). Double saisie : à éviter, sauf pour
2 ou 3 montants annuels (impôt, URSSAF), qu'on pourrait mettre dans une note lue par le Comptable.

## Recommandation
1. **Maintenant** : option 1 avec le **FEC** + l'export CSV des transactions, dans `~/Documents/Indy/`. Le Comptable
   compare Creator Studio (ce que la chaîne déclare) et Indy (ce qui est vraiment passé en compta), et signale les
   écarts (un sponso « payé » dans Creator Studio absent des recettes d'Indy).
2. **Relance** : le Stagiaire te rappelle l'export le 1er du mois si le dernier date de plus de 35 jours.
3. **Plus tard, si le manuel pèse** : option 2 avec l'API de ta banque pro, en lecture seule, en plus de l'export
   (en direct pour les mouvements, l'export pour la compta).

## Ce qu'il faut de toi pour lancer l'option 1
- Un premier export FEC et CSV déposés dans `~/Documents/Indy/` (ou dis-moi un autre dossier).
- Le nom de ta banque pro (pour savoir si l'option 2 est possible).

## Décidé (19/12)
- Aymeric dépose **chaque semaine** un export d'Indy et un export de PayPal (CSV). Dossiers : `~/Documents/Indy/` et
  `~/Documents/PayPal/` (à changer par `COMPTA_INDY` / `COMPTA_PAYPAL` dans le .env du Mac).
- Branché : contexte `compta:` du Comptable (`moteur/compta.ts`) : le plus récent export de chaque source, ses 400
  dernières lignes, sa date. Le Comptable rapproche ces entrées de Creator Studio et dit ce qui manque d'un côté ou de
  l'autre.
- Rappel : le lundi à `COMPTABLE_RAPPEL` (09:00, `off` pour couper), une tâche dans Todo s'il manque un export de la
  semaine et qu'aucun rappel n'est déjà ouvert.
- Projet « Money » : créé dans Projets par le Chef de projet.
- À trancher : écrire tout seul dans Creator Studio les rentrées d'argent trouvées dans les exports (aujourd'hui le
  Comptable dit quoi saisir, il n'écrit rien).
- macOS peut refuser au moteur (node lancé par launchd) l'accès à `~/Documents` : le Comptable dit alors « dossier
  illisible ». Dans ce cas, Réglages Système → Confidentialité → Fichiers et dossiers (ou Accès complet au disque) → node.
