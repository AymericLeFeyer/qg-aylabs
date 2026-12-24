import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localModel, withModel } from '../moteur/ollama.ts';

test('le modèle local est « maison » par défaut, lu à l’appel', () => {
  const before = process.env.OLLAMA_MODEL;
  delete process.env.OLLAMA_MODEL;
  assert.equal(localModel(), 'maison');
  process.env.OLLAMA_MODEL = 'autre:1b';
  assert.equal(localModel(), 'autre:1b');
  if (before === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = before;
});

test('« maison » reste chargé par Mac admin : pas de keep_alive', () => {
  assert.deepEqual(withModel('maison'), { model: 'maison' });
  assert.deepEqual(withModel('maison:latest'), { model: 'maison:latest' });
  assert.deepEqual(withModel('ministral-3:8b'), { model: 'ministral-3:8b', keep_alive: '30m' });
});
