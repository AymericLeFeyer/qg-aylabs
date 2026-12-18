import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportExterne, snapshot } from '../moteur/actifs.ts';

test('les travaux d’une appli du Mac donnent une bulle, puis s’oublient quand la liste se vide', async () => {
  reportExterne('montage', [{ agent: 'montage', text: 'Vidéo test', step: 'Dérush' }]);
  const avec = (await snapshot([])).filter((a) => a.agent === 'montage');
  assert.equal(avec.length, 1);
  assert.equal(avec[0]!.step, 'Dérush');
  reportExterne('montage', []);
  assert.equal((await snapshot([])).filter((a) => a.agent === 'montage').length, 0);
});
