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

test('l’état du Monteur : bulle de Montage Studio, sessions dans aylabs-remotion, dernier échange', async () => {
  const { etatAgent } = await import('../moteur/etat.ts');
  const { AGENTS } = await import('../shared/team.ts');
  const monteur = AGENTS.find((a) => a.id === 'montage')!;
  assert.ok(monteur.reply?.context.some((c) => c.url === 'atelier:'), 'le Monteur répond avec son état');
  const now = Date.parse('2026-12-18T15:11:00Z');
  const home = (await import('node:os')).homedir();
  const etat = etatAgent(monteur, {
    actifs: [{ agent: 'montage', ask: '', text: 'Vidéo Raspberry', step: 'Analyse des rushs 12/30', since: '2026-12-18T15:00:00Z' }],
    chantiers: [{ dossier: `${home}/Git/aylabs-remotion/montage`, depot: 'aylabs-remotion', session: 's1', depuis: 20, quoi: 'analyse les rushs' },
      { dossier: `${home}/Git/news`, depot: 'news', session: 's2', depuis: 5, quoi: 'autre chose' }],
    asks: [],
  }, now);
  assert.match(etat, /Bulle allumée depuis 11 min : Vidéo Raspberry · étape : Analyse des rushs 12\/30/);
  assert.match(etat, /aylabs-remotion\/montage \(actif il y a 20 s, « analyse les rushs »\)/);
  assert.doesNotMatch(etat, /news/);
  const rien = etatAgent(monteur, { actifs: [], chantiers: [], asks: [] }, now);
  assert.match(rien, /Bulle éteinte/);
  assert.match(rien, /Aucune session Claude Code active dans ~\/Git\/aylabs-remotion/);
});
