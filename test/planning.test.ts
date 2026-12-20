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

test('Intendant : renommer ou supprimer un rendez-vous de l’agenda perso ou couple, seulement si la demande le dit', async () => {
  const { askedFor } = await import('../moteur/planning.ts');
  const k = knownFrom({ days: [{ date: '2026-12-20', events: [
    { uid: 'g-1', calendarId: 'calendar.lefeyer_aymeric_gmail_com', summary: 'test', date: '2026-12-20', start: 1080, end: 1140 },
    { uid: 'g-2', calendarId: 'calendar.vacances_scolaires', summary: 'Vacances', date: '2026-12-20', start: null, end: null },
    { uid: 'calendar.aymeric_emilie:2026-12-20:600', calendarId: 'calendar.aymeric_emilie', summary: 'sans uid', date: '2026-12-20', start: 600, end: 660 },
  ] }] });
  assert.deepEqual([...k.events!.keys()], ['g-1'], 'seulement un vrai uid, dans un agenda où il peut agir');
  const raw = 'C’est fait.\n```planning\n' + JSON.stringify({ edit: [{ eventId: 'g-1', summary: 'test 3' }, { eventId: 'g-2', summary: 'x' }, { eventId: 'g-1', startTime: '19:30' }], remove: ['g-1', 'g-2', 'g-1'] }) + '\n```';
  const { text, actions } = parsePlanningActions(raw, k);
  assert.equal(text, 'C’est fait.');
  assert.deepEqual(actions.edit, [{ eventId: 'g-1', summary: 'test 3' }, { eventId: 'g-1', startTime: '19:30', endTime: '20:30' }], 'décalé : la fin suit, même durée');
  assert.deepEqual(actions.remove, ['g-1']);
  assert.equal(actions.skipped?.length, 2, 'un agenda où il ne peut pas agir : dit, pas fait');
  actions.edit = actions.edit!.slice(0, 1);
  const calls: [string, string, unknown][] = [];
  const out = await runPlanning(async (m, p, b) => { calls.push([m, p, b]); return null; }, actions, k);
  assert.deepEqual(calls[0], ['PATCH', '/api/planning/appointments', { calendarId: 'calendar.lefeyer_aymeric_gmail_com', uid: 'g-1', date: '2026-12-20', startTime: '18:00', endTime: '19:00', changes: { summary: 'test 3' } }]);
  assert.deepEqual(calls[1]!.slice(0, 2), ['DELETE', '/api/planning/appointments?calendarId=calendar.lefeyer_aymeric_gmail_com&uid=g-1']);
  assert.match(out, /« test » renommé « test 3 », le 2026-12-20 de 18:00 à 19:00/);
  assert.match(out, /« test » du 2026-12-20 à 18:00 supprimé/);
  assert.deepEqual(askedFor('renomme-le en test 3'), { edit: true, remove: false });
  assert.deepEqual(askedFor('Supprime le rendez-vous test'), { edit: false, remove: true });
  assert.deepEqual(askedFor('qu’est-ce que j’ai ce soir ?'), { edit: false, remove: false });
});

test('Intendant : déplacer un rendez-vous au jour suivant garde ses heures ; un titre vide ou un id inconnu ne part pas', async () => {
  const k = knownFrom({ days: [{ date: '2026-12-20', events: [{ uid: 'g-1', calendarId: 'calendar.aymeric_emilie', summary: 'Resto', date: '2026-12-20', start: 1170, end: 1290 }] }] });
  const raw = '```planning\n' + JSON.stringify({ edit: [{ eventId: 'g-1', date: '2026-12-21' }, { eventId: 'g-1', summary: '   ' }, { eventId: 'inconnu', summary: 'x' }], remove: ['inconnu', 42] }) + '\n```';
  const { actions } = parsePlanningActions(raw, k);
  assert.deepEqual(actions.edit, [{ eventId: 'g-1', date: '2026-12-21' }]);
  assert.deepEqual(actions.remove, []);
  const calls: [string, string, unknown][] = [];
  const out = await runPlanning(async (m, p, b) => { calls.push([m, p, b]); return null; }, actions, k);
  assert.deepEqual((calls[0]![2] as { changes: unknown }).changes, { date: '2026-12-21' });
  assert.match(out, /Aymeric & Émilie : « Resto », le 2026-12-21 de 19:30 à 21:30/);
});

test('Intendant : un rendez-vous récurrent (même uid sur plusieurs jours) n’est ni renommé ni supprimé', () => {
  const ev = (date: string) => ({ uid: 'rec-1', calendarId: 'calendar.lefeyer_aymeric_gmail_com', summary: 'Sport', date, start: 1080, end: 1140 });
  const k = knownFrom({ days: [{ date: '2026-12-21', events: [ev('2026-12-21')] }, { date: '2026-12-28', events: [ev('2026-12-28')] }] });
  assert.equal(k.events!.size, 0);
  const { actions } = parsePlanningActions('```planning\n{"remove":["rec-1"]}\n```', k);
  assert.deepEqual(actions.remove, []);
  assert.match(actions.skipped![0]!, /récurrent/);
});
