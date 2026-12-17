import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mealBody, parseRepas, runRepas, type Meal } from '../moteur/repas.ts';

const meals = new Map<number, Meal>([
  [11, { id: 11, date: '2026-12-18', entryType: 'lunch', recipeId: 'r-boeuf', recipe: { name: 'Bœuf bourguignon' }, title: '', text: '', groupId: 'g', userId: 'u' }],
  [12, { id: 12, date: '2026-12-19', entryType: 'lunch', recipeId: 'r-gratin', recipe: { name: 'Gratin' }, groupId: 'g', userId: 'u' }],
]);
const recipes = new Map([['lasagnes', 'r-lasagnes'], ['gratin', 'r-gratin']]);

test('Cuisinier : inverser deux repas = deux update, sur des repas qui existent', () => {
  const raw = 'Je les inverse.\n```repas\n{"update": [{"id": 11, "date": "2026-12-19"}, {"id": "12", "date": "2026-12-18"}, {"id": 99, "date": "2026-12-20"}]}\n```';
  const { text, actions } = parseRepas(raw, meals, recipes);
  assert.equal(text, 'Je les inverse.');
  assert.deepEqual(actions.update, [{ id: 11, date: '2026-12-19' }, { id: 12, date: '2026-12-18' }]);
});

test('Cuisinier : recettes inconnues, types invalides et rien à changer sont écartés ; jamais de suppression', () => {
  const raw = '```repas\n{"update": [{"id": 11, "recipe": "Pizza"}, {"id": 11, "entryType": "brunch"}, {"id": 12, "recipe": "Lasagnes"}],'
    + ' "add": [{"date": "2026-12-20", "entryType": "dinner", "recipe": "gratin"}, {"date": "2026-12-21", "entryType": "lunch", "title": "Restau"}, {"date": "demain", "entryType": "dinner", "title": "x"}],'
    + ' "delete": [11]}\n```';
  const { actions } = parseRepas(raw, meals, recipes);
  assert.deepEqual(actions.update, [{ id: 12, recipeId: 'r-lasagnes', recipe: 'Lasagnes' }]);
  assert.deepEqual(actions.add, [
    { date: '2026-12-20', entryType: 'dinner', recipeId: 'r-gratin', recipe: 'gratin' },
    { date: '2026-12-21', entryType: 'lunch', title: 'Restau' },
  ]);
  assert.equal('delete' in actions, false);
});

test('Cuisinier : le PUT garde tout le repas, seuls les champs demandés changent ; confirmation d’après Mealie', async () => {
  assert.deepEqual(mealBody(meals.get(11)!, { id: 11, date: '2026-12-19' }),
    { id: 11, date: '2026-12-19', entryType: 'lunch', title: '', text: '', recipeId: 'r-boeuf', groupId: 'g', userId: 'u' });
  const calls: string[] = [];
  const out = await runRepas({ update: [{ id: 11, date: '2026-12-19' }, { id: 12, date: '2026-12-18' }], add: [] }, meals, async (m, p) => {
    calls.push(`${m} ${p}`);
    if (p.endsWith('/12')) throw new Error('Bonap 500');
  });
  assert.deepEqual(calls, ['PUT /api/households/mealplans/11', 'PUT /api/households/mealplans/12']);
  assert.match(out, /^Modifié : Bœuf bourguignon \(vendredi 18\/12 midi\) → Bœuf bourguignon \(samedi 19\/12 midi\)/);
  assert.match(out, /Pas fait : Gratin \(Bonap 500\)/);
});
