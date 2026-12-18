import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePeopleActions, runPeople } from '../moteur/people.ts';

const known = new Set([12, 34]);

test('les visites sur des proches connus sont gardées, le bloc retiré de la réponse', () => {
  const raw = 'Je le note.\n```visites\n{"add":[{"contactIds":[12,99],"date":"2026-12-17","kind":"visit","note":"Resto"}],"update":[{"contactId":34,"date":"2026-12-10","newDate":"2026-12-09"}]}\n```';
  const { text, actions } = parsePeopleActions(raw, known);
  assert.equal(text, 'Je le note.');
  assert.deepEqual(actions.add, [{ contactIds: [12], date: '2026-12-17', kind: 'visit', note: 'Resto' }]);
  assert.deepEqual(actions.update, [{ contactId: 34, date: '2026-12-10', newDate: '2026-12-09' }]);
});

test('un proche inconnu, une date fausse ou une modification vide sont ignorés', () => {
  const raw = '```visites\n{"add":[{"contactIds":[99]}],"update":[{"contactId":12,"date":"hier","note":"x"},{"contactId":12,"date":"2026-12-10"}],"delete":[12]}\n```';
  const { actions } = parsePeopleActions(raw, known);
  assert.deepEqual(actions, { add: [], update: [] });
});

test('une modification retrouve la visite par sa date et garde ce qui ne change pas', async () => {
  const calls: [string, string, unknown][] = [];
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    calls.push([method, path, body]);
    return (method === 'GET' ? { visits: [{ id: 7, date: '2026-12-10', kind: 'news', note: 'Appel' }] } : { ok: true }) as T;
  };
  const out = await runPeople(call, { add: [], update: [{ contactId: 12, date: '2026-12-10', newDate: '2026-12-09' }] }, new Map([[12, 'Paul']]));
  assert.deepEqual(calls[1], ['PUT', '/api/visits/7', { date: '2026-12-09', kind: 'news', note: 'Appel' }]);
  assert.match(out, /Modifié dans People : visite avec Paul/);
});

test('sans visite unique à cette date, rien n\'est modifié', async () => {
  const call = async <T>(method: string): Promise<T> => {
    assert.equal(method, 'GET');
    return { visits: [] } as T;
  };
  const out = await runPeople(call, { add: [], update: [{ contactId: 12, date: '2026-12-10', note: null }] }, new Map([[12, 'Paul']]));
  assert.match(out, /Pas fait : aucune visite avec Paul/);
});
