import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moteurRoute, reportWorking, working } from '../server/asks.ts';

test('Équipe du Tech lead : chaque équipier traverse le QG jusqu’au labo, avec sa tâche', async () => {
  const since = new Date().toISOString();
  await moteurRoute('POST', '/api/moteur/working', { list: [
    { agent: 'developpeur', ask: 'c1', text: 'refais le labo', step: 'confie à un testeur', since },
    { agent: 'developpeur', ask: 'c1', text: 'ajoute le champ crew', step: 'au travail', since, crew: 'developpeur' },
    { agent: 'developpeur', ask: 'c1', text: 'écris les tests', step: 'au travail', since, crew: 'testeur' },
    { agent: 'developpeur', ask: 'c1', text: 'vérifie le build', step: 'au travail', since: new Date(Date.parse(since) + 5).toISOString(), crew: 'testeur' },
  ] });
  const list = working().filter((w) => w.ask === 'c1');
  assert.equal(list.length, 4, 'ni dédoublonnés avec le Tech lead, ni entre eux');
  assert.deepEqual(list.map((w) => w.crew ?? null), [null, 'developpeur', 'testeur', 'testeur']);
  // la tâche de l'équipier reste la sienne
  assert.equal(list.find((w) => w.crew === 'developpeur')?.text, 'ajoute le champ crew');
  assert.equal(list.find((w) => w.crew === 'developpeur')?.step, 'au travail');
});

test('Équipe du Tech lead : un même équipier envoyé deux fois ne compte qu’une', () => {
  const since = new Date().toISOString();
  const dev = { agent: 'developpeur', ask: 'c2', text: 'corrige', step: 'au travail', since, crew: 'developpeur' };
  reportWorking([dev, { ...dev }]);
  assert.equal(working().filter((w) => w.ask === 'c2').length, 1);
});

test('Équipe du Tech lead : un champ crew trop long est refusé', async () => {
  await assert.rejects(moteurRoute('POST', '/api/moteur/working', { list: [{ agent: 'developpeur', ask: 'c3', text: 't', step: null, since: '', crew: 'x'.repeat(41) }] }));
});
