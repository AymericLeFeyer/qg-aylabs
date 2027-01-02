import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aRappeler, passage, texteVoiture, type EtatVoitures, type RappelVoiture } from '../moteur/voitures.ts';

const r = (o: Partial<RappelVoiture>): RappelVoiture => ({ id: 'p', carId: 'c', car: 'Clio', title: 'Pression des pneus', text: 'aujourd’hui', stage: 'a_faire', ...o });

test('rappels voiture : une fois, puis chaque semaine tant que ce n’est pas fait, et tout de suite si l’état change', () => {
  const list = [r({}), r({ id: 'v', stage: 'bientot' }), r({ id: 'x', stage: 'inconnu' })];
  assert.equal(aRappeler(list, { dits: {} }, '2027-01-02').length, 3);
  const dits = { p: { stage: 'a_faire', day: '2027-01-02' }, v: { stage: 'bientot', day: '2027-01-02' }, x: { stage: 'inconnu', day: '2027-01-02' } };
  assert.equal(aRappeler(list, { dits }, '2027-01-08').length, 0);
  assert.deepEqual(aRappeler(list, { dits }, '2027-01-09').map((l) => l.id), ['p']);
  assert.deepEqual(aRappeler([r({ id: 'v', stage: 'retard' })], { dits }, '2027-01-03').map((l) => l.id), ['v']);
});

test('rappels voiture : un message par voiture, retenu seulement une fois envoyé', async () => {
  const etat: EtatVoitures = { dits: { ancien: { stage: 'retard', day: '2026-12-01' } } };
  const sent: string[] = [];
  const list = [r({}), r({ id: 'v', title: 'Révision', text: 'dépassé de 3 mois', stage: 'retard' }), r({ id: 'z', carId: 'd', car: 'Zoé' })];
  await assert.rejects(passage(list, etat, '2027-01-02', async () => { throw new Error('Telegram'); }, () => {}));
  assert.deepEqual(etat, { dits: {} });
  assert.equal(await passage(list, etat, '2027-01-02', async (t, l) => { sent.push(t + l.url); }, () => {}), 3);
  assert.equal(sent.length, 2);
  assert.match(sent[0]!, /^🚗 Clio\n\n🔴 Dépassé\n• Révision : dépassé de 3 mois\n\n🔧 À vérifier toi-même\n• Pression des pneus/);
  assert.match(sent[0]!, /\/voiture\/c\/entretien$/);
  assert.equal(etat.day, '2027-01-02');
  assert.equal(await passage(list, etat, '2027-01-03', async () => { throw new Error('rien à envoyer'); }, () => {}), 0);
  assert.doesNotMatch(texteVoiture('Clio', [r({})]), /aujourd/);
});
