import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpTask, pickElsewhere, titleFromAsk, type ProjetItem } from '../moteur/projets.ts';

const item = (id: string, status: ProjetItem['status'], updatedAt: string, kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
  ({ id, projectId: 'projets', parentId: null, kind, title: id, description: '', status, dueDate: null, updatedAt });

test('une suite rouvre la tâche « à valider » la plus récente du projet, jamais une « en cours »', () => {
  const now = Date.parse('2026-12-19T16:34:00Z');
  const items = [
    item('ancienne', 'a_valider', '2026-12-19T09:00:00Z'),
    item('filtres', 'a_valider', '2026-12-19T15:38:47Z'),
    item('chantier', 'en_cours', '2026-12-19T16:30:00Z'),
    item('story', 'a_valider', '2026-12-19T16:00:00Z', 'story'),
  ];
  assert.equal(followUpTask(items, now)?.id, 'filtres');
  assert.equal(followUpTask([item('vieille', 'a_valider', '2026-12-17T09:00:00Z')], now), null);
  assert.equal(followUpTask([item('chantier', 'en_cours', '2026-12-19T16:30:00Z')], now), null);
});

test('le titre d’une tâche née d’une demande : la première phrase, sans l’en-tête du projet', () => {
  assert.equal(titleFromAsk('Dans le projet « Projets » : fais aussi le filtre pour les tâches à valider. Merci'), 'Fais aussi le filtre pour les tâches à valider');
  assert.ok(titleFromAsk('x'.repeat(300)).length <= 120);
  // le 20/12 : toute la demande était devenue le titre
  assert.equal(titleFromAsk('Projet Money, story « Lancement de Money » : fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent » (id d4336f73). Lis la description.'), 'Relier Money à Creator Studio pour les rentrées d’argent');
  assert.equal(titleFromAsk('Dans le projet « News », story « Idées » : fais la tâche « le journaliste regarde des vidéos ». Fais chaque tâche…'), 'Le journaliste regarde des vidéos');
});

test('une tâche nommée dans un autre projet que celui du dépôt (Money, sans dépôt, travaillé dans Creator Studio) : on suit l’originale', () => {
  const t = (id: string, projectId: string, title: string, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId, parentId: null, kind, title, description: '', status, dueDate: null });
  const items = [t('d4336f73-a00b', 'money', 'Relier Money à Creator Studio pour les rentrées d’argent'), t('s1', 'money', 'Lancement de Money', 'a_faire', 'story'),
    t('cs1', 'aylabs-creator-studio', 'Autre chose'), t('m2', 'money', 'Déjà prise', 'en_cours')];
  const projets = [{ id: 'money', name: 'Money', folder: null, archived: false }, { id: 'aylabs-creator-studio', name: 'Creator Studio', folder: '~/Git/aylabs-creator-studio', archived: false }];
  const ask = 'Projet Money, story « Lancement de Money » : fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent » (id d4336f73-a00b).';
  const got = pickElsewhere(ask, 'aylabs-creator-studio', items, projets);
  assert.equal(got?.project.id, 'money');
  assert.deepEqual(got?.named.map((i) => i.id), ['d4336f73-a00b']);
  // par son titre seul, aussi ; rien de nommé ailleurs → null (le projet du dépôt garde la main)
  assert.equal(pickElsewhere('fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent »', null, items, projets)?.project.id, 'money');
  assert.equal(pickElsewhere('dépile les tâches de Creator Studio', 'aylabs-creator-studio', items, projets), null);
  assert.equal(pickElsewhere('fais la tâche « Autre chose »', 'aylabs-creator-studio', items, projets), null);
});
