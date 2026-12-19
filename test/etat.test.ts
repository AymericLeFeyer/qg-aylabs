import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPOND, etatAgent } from '../moteur/etat.ts';
import { reportExterne, snapshot, track } from '../moteur/actifs.ts';
import { AGENTS } from '../shared/team.ts';

const monteur = AGENTS.find((a) => a.id === 'montage')!;
const now = Date.parse('2026-12-19T10:20:00Z');
const vide = { chantiers: [], asks: [] };

test('« il en est où le montage ? » : l’étape de Montage Studio d’abord, la réponse en cours ne la masque pas', () => {
  const etat = etatAgent(monteur, {
    ...vide,
    actifs: [
      { agent: 'montage', ask: '', text: 'il en est où le montage ?', step: REPOND, since: '2026-12-19T10:19:50Z' },
      { agent: 'montage', ask: '', text: 'Vidéo Raspberry', step: 'Animations', since: '2026-12-19T10:00:00Z', source: 'montage-studio' },
    ],
  }, now);
  const lignes = etat.split('\n');
  assert.match(lignes[0]!, /^- Bulle allumée par Montage Studio depuis 20 min : Vidéo Raspberry · étape : Animations$/);
  assert.doesNotMatch(etat, /répond/);
  assert.doesNotMatch(etat, /Bulle éteinte|Rien d’autre/);
});

test('les applis du Mac passent avant les travaux du moteur', () => {
  const etat = etatAgent(monteur, {
    ...vide,
    actifs: [
      { agent: 'montage', ask: 'a1', text: 'prépare la timeline', step: 'travaille', since: '2026-12-19T10:10:00Z' },
      { agent: 'montage', ask: '', text: 'Vidéo Raspberry', step: 'Dérush', since: '2026-12-19T10:00:00Z', source: 'montage-studio' },
    ],
  }, now);
  const [a, b] = etat.split('\n');
  assert.match(a!, /Montage Studio .*Dérush/);
  assert.match(b!, /prépare la timeline/);
});

test('seule la réponse en cours : il n’a rien d’autre en cours', () => {
  const etat = etatAgent(monteur, { ...vide, actifs: [{ agent: 'montage', ask: '', text: 'ça avance ?', step: REPOND, since: '2026-12-19T10:19:50Z' }] }, now);
  assert.match(etat.split('\n')[0]!, /^- Rien d’autre en cours/);
  assert.doesNotMatch(etat, /Bulle allumée|Bulle éteinte/);
  // une étape « répond » signalée par une appli du Mac reste un vrai travail
  const appli = etatAgent(monteur, { ...vide, actifs: [{ agent: 'montage', ask: '', text: 'Vidéo', step: REPOND, since: '2026-12-19T10:00:00Z', source: 'montage-studio' }] }, now);
  assert.match(appli, /Bulle allumée par Montage Studio/);
});

test('rien du tout : bulle éteinte, comme avant', () => {
  assert.match(etatAgent(monteur, { ...vide, actifs: [] }, now), /^- Bulle éteinte/);
});

test('le moteur garde la source des applis du Mac et l’équipier du Tech lead', async () => {
  reportExterne('montage-studio', [{ agent: 'montage', text: 'Vidéo test', step: 'Animations' }]);
  const t = track({ agent: 'developpeur', ask: 'a9', text: 'écrire les tests', step: 'au travail', crew: 'testeur' });
  const list = await snapshot([]);
  assert.equal(list.find((a) => a.agent === 'montage')?.source, 'montage-studio');
  assert.equal(list.find((a) => a.agent === 'developpeur')?.crew, 'testeur');
  t.done();
  reportExterne('montage-studio', []);
  assert.ok(!(await snapshot([])).some((a) => a.agent === 'developpeur' || a.agent === 'montage'));
});
