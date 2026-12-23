import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byAymeric, deliveredCommit, deliveredReply, hasQuestion, pickRepo, storyOfOrigin, withoutProjetWord, type ProjetComment, type ProjetItem, type ProjetProject } from '../moteur/projets.ts';

const projet = (id: string, name: string, folder: string | null): ProjetProject => ({ id, name, folder, archived: false });
const tache = (id: string, projectId: string, title: string, parentId: string | null = null, kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
  ({ id, projectId, parentId, kind, title, description: '', status: 'a_faire', dueDate: null });
const said = (author: string, text: string): ProjetComment => ({ author, text, at: '2026-12-20T10:00:00Z' });

const repos = ['money', 'projets', 'qg-aylabs', 'news', 'aylabs-creator-studio'];
const projets = [projet('money', 'Money', null), projet('projets', 'Projets', '~/Git/projets'), projet('qg-aylabs', 'QG AyLabs', '~/Git/qg-aylabs'),
  projet('news', 'News', '~/Git/news'), projet('homelab', 'Homelab', null)];
const items = [tache('fb735fa1-1111-4222-8333-444455556666', 'money', 'Ajoute le KPI d’argent gagné par mois moyen sur les 3 derniers mois', 's-money'),
  tache('s-money', 'money', 'Lancement de Money', null, 'story'), tache('q1', 'qg-aylabs', 'Le labo a une plante')];

test('le 20/12 : une tâche de Money lancée depuis Projets ouvre ~/Git/money, jamais ~/Git/projets', () => {
  const lancer = 'Dans le projet « Money », story « Lancement de Money » : fais la tâche « Ajoute le KPI d’argent gagné par mois moyen sur les 3 derniers mois ». Fais chaque tâche que tu peux faire seul.';
  assert.equal(pickRepo(lancer, repos, projets, items), 'money');
  // relayée par la Cheffe de projet, sans guillemets autour du projet, avec seulement l'id abrégé
  assert.equal(pickRepo('Projet Money, tâche fb735fa1 : dépile-la. La Cheffe de projet', repos, projets, items), 'money');
  // l'id entier, sans nom de projet
  assert.equal(pickRepo('fais la tâche fb735fa1-1111-4222-8333-444455556666', repos, projets, items), 'money');
  // « projet » tout court ne désigne pas l'appli Projets
  assert.equal(pickRepo('Dans ce projet, ajoute un filtre', repos, projets, items), null);
  assert.equal(pickRepo('la Cheffe de projet ne voit pas le labo du QG AyLabs', repos, projets, items), 'qg-aylabs');
  // l'appli Projets elle-même, oui
  assert.equal(pickRepo('Dans Projets, ajoute un filtre sur les tâches à valider', repos, projets, items), 'projets');
  assert.equal(pickRepo('Dans le projet « Projets » : fais la tâche « X »', repos, projets, items), 'projets');
  // un projet sans dépôt du tout (Homelab) n'ouvre rien
  assert.equal(pickRepo('Dans le projet « Homelab » : fais la tâche « Y »', repos, projets, items), null);
});

test('le mot « projet » de tous les jours est retiré, « Projets » (le nom de l’appli) reste', () => {
  assert.doesNotMatch(withoutProjetWord('Dans le projet « Money », Cheffe de projet, dépile les projets'), /projet/i);
  assert.match(withoutProjetWord('ajoute un filtre dans Projets'), /Projets/);
});

test('« ses questions t’y attendent » seulement quand le commentaire pose une question', () => {
  assert.equal(hasQuestion('Fait dans le commit 719ffac : à Aymeric de l’essayer.'), false);
  assert.equal(hasQuestion('Voir https://projects.lefeyer.fr/p/x?t=1 et `a ? b : c`.'), false);
  assert.equal(hasQuestion('1. Quel jeton veux-tu utiliser ?'), true);
  assert.equal(hasQuestion('Deux options, dis-moi laquelle.'), true);
});

test('une tâche livrée, repassée « à faire » par Aymeric avec « pourquoi pas à valider » ou « ok go » : réponse, pas de refait', () => {
  const start = said('Tech lead', 'Je m’y mets (demande : « (1) id 944c8448-3e86-42ee-abb7-0f2 »).');
  const fait = said('Tech lead', 'Fait dans le commit 719ffac (hors liste ci-dessus) : l’Intendant renomme un rendez-vous. Aymeric doit l’essayer. (établi par le Chef de projet)');
  assert.equal(deliveredCommit({ comments: [start, fait, said('Aymeric', 'pourquoi c\'est pas dans "a valider" si c\'est fait')] }), '719ffac');
  assert.equal(deliveredCommit({ comments: [start, fait, said('Aymeric', 'ok go')] }), '719ffac');
  assert.equal(deliveredCommit({ comments: [start, said('Tech lead', 'Commit c7aba3f : le Chef de projet passe la main.'), said('Aymeric', 'Pourquoi elle n’est pas à valider ?')] }), 'c7aba3f');
  // un « Pas faite cette fois » de la Cheffe entre les deux n'efface pas la livraison
  assert.equal(deliveredCommit({ comments: [fait, said('Cheffe de projet', 'Pas faite cette fois : sans compte rendu du Développeur.'), said('Aymeric', 'ok')] }), '719ffac');
  // « ok go » sous un compte rendu qui posait une question : c'est la réponse, la tâche repart
  assert.equal(deliveredCommit({ comments: [said('Tech lead', 'Fait (commit 5c11747), mais veux-tu aussi le bouton sur mobile ?'), said('Aymeric', 'ok go')] }), null);
  // une vraie suite demandée, ou aucun commit cité (le « Je m'y mets » cite un id, pas un commit) : elle repart
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'fais aussi un filtre pour les tâches en cours')] }), null);
  assert.equal(deliveredCommit({ comments: [start, said('Aymeric', 'ok go')] }), null);
  // un reproche (« pas fait ») n'est pas une question sur le statut : la tâche repart
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'pourquoi le tri n’est pas fait ?')] }), null);
  // le dernier mot n'est pas d'Aymeric : rien à corriger
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'ok go'), said('Claude', 'Je la passe à valider.')] }), null);
  assert.match(deliveredReply('719ffac'), /^Livrée par le commit 719ffac : elle aurait dû passer à valider, c'est corrigé\.$/);
});

test('les auteurs : Aymeric, pas les agents ni Claude', () => {
  assert.equal(byAymeric('Aymeric'), true);
  for (const a of ['Tech lead', 'Développeur', 'Cheffe de projet', 'Chef de projet', 'Sysadmin', 'Claude', 'Domoticien (relayé par Claude)']) assert.equal(byAymeric(a), false, a);
  assert.equal(byAymeric('Rex'), true);
  assert.equal(byAymeric('Rex', ['Rex']), false);
});

test('une tâche de suivi va dans la story de la tâche d’origine', () => {
  assert.equal(storyOfOrigin('suite de la tâche fb735fa1 : ajoute aussi la courbe', items), 's-money');
  assert.equal(storyOfOrigin('dans la story « Lancement de Money », ajoute la courbe', items), 's-money');
  assert.equal(storyOfOrigin('ajoute une plante', items), null);
});
