import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatPost, visibiliteVideo } from '../shared/team.ts';
import { bulletinAsk, chefAsk, DAILY_SYSTEM, teamAsk, themeSystem } from '../moteur/journaliste.ts';
import { PODCAST_SYSTEM } from '../moteur/podcast.ts';

test('posts : programmé part tout seul, publié est parti, échec signalé (heures de Paris)', () => {
  const p = { scheduledAt: '2027-01-02T09:00:00.000Z', attempts: [] };
  assert.match(etatPost(p), /partira tout seul le 2027-01-02 10:00, rien à faire/);
  assert.match(etatPost({ ...p, publishStartedAt: '2027-01-02T09:00:05Z', attempts: [{ platform: 'instagram', status: 'published' }] }), /^publié tout seul le 2027-01-02 10:00/);
  assert.equal(etatPost({ ...p, attempts: [{ platform: 'tiktok', status: 'failed' }, { platform: 'instagram', status: 'published' }] }), 'ÉCHEC sur tiktok');
  // un échec rattrapé par une nouvelle tentative n'en est plus un
  assert.match(etatPost({ ...p, attempts: [{ platform: 'tiktok', status: 'failed' }, { platform: 'tiktok', status: 'published' }] }), /^publié/);
  assert.match(etatPost({ attempts: [] }), /pas programmé/);
});

test('vidéos : réservée aux membres avant sa date, devient publique le jour J', () => {
  const v = { videoExternalId: 's7vbi4VQuao', plannedDate: '2027-01-02', discordAnnouncedAt: '2026-12-27T10:18:58Z' };
  assert.match(visibiliteVideo(v, '2027-01-01')!, /PAS PUBLIQUE.*membres.*2027-01-02/);
  assert.match(visibiliteVideo(v, '2027-01-02')!, /devient publique AUJOURD’HUI/);
  assert.match(visibiliteVideo(v, '2027-01-03')!, /^publique depuis/);
  assert.doesNotMatch(visibiliteVideo({ ...v, discordAnnouncedAt: null }, '2027-01-01')!, /membres/);
  assert.equal(visibiliteVideo({ plannedDate: '2027-01-02' }, '2027-01-01'), undefined);
});

test('les règles d’Aymeric sont dans toutes les consignes du matin', () => {
  const t = { id: 'x', label: 'x', kind: 'maison' as const, brief: 'x' };
  for (const c of [DAILY_SYSTEM, PODCAST_SYSTEM, themeSystem(t), chefAsk('2027-01-01', [], ''), teamAsk('2027-01-01', 'Chef maison', 'cuisinier')]) {
    assert.match(c, /Bambu Lab.*n'en parle jamais/);
    assert.match(c, /part TOUT SEUL/);
  }
  assert.match(bulletinAsk('2027-01-01'), /start_time="2026-12-31T00:00:00", end_time="2027-01-02T00:00:00"/);
});
