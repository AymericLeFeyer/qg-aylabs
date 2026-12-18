import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownFrom, parsePlanningActions, runPlanning } from '../moteur/planning.ts';

const board = {
  days: [{ date: '2026-12-18', slots: [{ id: 's1', stepName: 'Tournage', productionTitle: 'Ring', done: false }, { id: 's0', label: 'Écriture', productionTitle: 'Ring', done: true }],
    tasks: [{ id: 't1', title: 'Répondre aux mails', dueDate: '2026-12-18', duration: 30, done: false }, { id: 't2', title: 'checker ovh', dueDate: '2026-12-17', duration: null, done: false }] }],
  items: [{ id: 'i1', label: 'Montage', productionTitle: 'Ring', status: 'pending' }],
};
const known = knownFrom(board);

test('seuls les id lus, des heures valides et des blocs non vides sont gardés ; le bloc est retiré', () => {
  const raw = 'Je cale ça.\n```planning\n' + JSON.stringify({
    place: [{ todoId: 't1', date: '2026-12-18', startTime: '12:00' }, { todoId: 't2', date: '2026-12-18', startTime: '12:30' }, { todoId: 'x', date: '2026-12-18', startTime: '13:00', minutes: 30 }],
    unplace: ['t2', 'nope'],
    move: [{ slotId: 's1', date: '2026-12-18', startTime: '14:00', endTime: '16:00' }, { slotId: 's0', date: '2026-12-18', startTime: '14:00', endTime: '15:00' }, { slotId: 's1', date: '2026-12-18', startTime: '16:00', endTime: '15:00' }],
    work: [{ itemId: 'i1', date: '2026-12-18', startTime: '25:00' }, { itemId: 'i1', date: '2026-12-18', startTime: '14:00', minutes: 180 }],
    delete: ['s1'],
  }) + '\n```';
  const { text, actions } = parsePlanningActions(raw, known);
  assert.equal(text, 'Je cale ça.');
  // t1 prend sa durée Todo ; t2 n'a pas de durée et aucune n'est donnée : ignorée
  assert.deepEqual(actions.place, [{ todoId: 't1', date: '2026-12-18', startTime: '12:00', minutes: 30 }]);
  assert.deepEqual(actions.unplace, ['t2']);
  assert.deepEqual(actions.move, [{ slotId: 's1', date: '2026-12-18', startTime: '14:00', endTime: '16:00' }]);
  assert.deepEqual(actions.work, [{ itemId: 'i1', date: '2026-12-18', startTime: '14:00', minutes: 180 }]);
});

test('les appels partent vers les bonnes routes et la confirmation dit ce qui a échoué', async () => {
  const calls: [string, string, unknown][] = [];
  const call = async (method: string, path: string, body?: unknown) => {
    calls.push([method, path, body]);
    if (path.includes('production-slots')) throw new Error('Creator Studio 500');
    return null;
  };
  const out = await runPlanning(call, {
    place: [{ todoId: 't1', date: '2026-12-18', startTime: '12:00', minutes: 30 }], unplace: ['t2'],
    move: [{ slotId: 's1', date: '2026-12-18', startTime: '14:00', endTime: '16:00' }], work: [{ itemId: 'i1', date: '2026-12-18', startTime: '14:00', minutes: 180 }], rdv: [],
  }, known);
  assert.deepEqual(calls.map(([m, p]) => `${m} ${p}`), [
    'PUT /api/planning/todo-tasks/t1/placement', 'DELETE /api/planning/todo-tasks/t2/placement',
    'PATCH /api/production-slots/s1', 'POST /api/planning/slots',
  ]);
  assert.deepEqual(calls[0]![2], { date: '2026-12-18', startTime: '12:00', minutes: 30, dueDate: '2026-12-18' });
  assert.deepEqual(calls[2]![2], { date: '2026-12-18', startTime: '14:00', endTime: '16:00', origin: 'manual' });
  assert.match(out, /Planning : Répondre aux mails, le 2026-12-18 de 12:00 à 12:30/);
  assert.match(out, /Pas fait : Tournage \(Ring\) \(Creator Studio 500\)/);
});
