import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysBefore, exchangesBetween, jourDe, parseEdition, withoutBlocks, HA_LECTURE, HA_INTERDITS } from '../moteur/journaliste.ts';
import type { Ask } from '../shared/types.ts';

test('Journaliste : jours de la semaine et dates', () => {
  assert.equal(jourDe('2026-12-21'), 'lun');
  assert.equal(jourDe('2026-12-20'), 'dim');
  assert.equal(daysBefore('2027-01-01', 1), '2026-12-31');
});

test('Journaliste : l’édition se lit dans le bloc ```edition```, sources et chiffres filtrés', () => {
  const e = parseEdition('voilà\n```edition\n{"title":"Une","summary":"S","body":"## A\\nB","kpis":[{"label":"Demandes","value":12},{"label":""}],"sources":[{"title":"x","url":"https://a.b"},{"url":"javascript:alert(1)"}]}\n```');
  assert.equal(e.title, 'Une');
  assert.deepEqual(e.kpis, [{ label: 'Demandes', value: '12' }]);
  assert.deepEqual(e.sources, [{ title: 'x', url: 'https://a.b' }]);
  assert.throws(() => parseEdition('```edition\n{"title":"","body":""}\n```'));
});

test('Journaliste : une interview ne garde aucun bloc d’action', () => {
  assert.equal(withoutBlocks('Hier : 3 tâches.\n```actions\n{"add":[{"title":"x"}]}\n```'), 'Hier : 3 tâches.');
});

test('Journaliste : les échanges de la veille, regroupés par agent', () => {
  const ask = (id: string, at: string, agent: string): Ask => ({ id, text: `demande ${id}`, at, agent, why: '', others: [], also: [], chosen: agent, status: 'answered', via: 'telegram', answer: `réponse ${id}` });
  const out = exchangesBetween([ask('a', '2026-12-17T10:00:00Z', 'coach'), ask('b', '2026-12-17T11:00:00Z', 'coach'), ask('c', '2026-12-18T10:00:00Z', 'intendant')], new Map([['coach', 'Coach']]), '2026-12-17', '2026-12-17');
  assert.match(out, /## Coach \(2 échanges\)/);
  assert.doesNotMatch(out, /intendant/);
});

test('Journaliste : Home Assistant en lecture seule', () => {
  for (const t of HA_LECTURE) assert.ok(!HA_INTERDITS.includes(t), t);
  assert.ok(HA_INTERDITS.includes('mcp__home-assistant__ha_call_service'));
});
