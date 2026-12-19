import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpTask, titleFromAsk, type ProjetItem } from '../moteur/projets.ts';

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
});
