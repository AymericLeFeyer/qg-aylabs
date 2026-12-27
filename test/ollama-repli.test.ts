// Modèle demandé absent d'Ollama (le 24/12 : qwen3:14b, désinstallé, a fait échouer 7 agents locaux sur 8) :
// la réponse part sur « maison », et Aymeric est prévenu une fois.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickLocalModel } from '../moteur/ollama.ts';
import { fallbackMessage, localRunsBrief, onLocalFallback, resetFallbackWarnings, thinkLocal } from '../moteur/maison.ts';

/** Un faux Ollama : `models` installés ; garde le modèle demandé à chaque /api/chat. */
function fakeOllama(models: string[] | null) {
  const asked: string[] = [];
  const f = (async (url: string, init?: { body?: string }) => {
    if (models === null) throw new Error('ECONNREFUSED');
    if (String(url).endsWith('/api/tags')) return new Response(JSON.stringify({ models: models.map((name) => ({ name })) }));
    const body = JSON.parse(init?.body ?? '{}') as { model: string };
    asked.push(body.model);
    if (!models.some((m) => m === body.model || m === `${body.model}:latest`)) return new Response(`model "${body.model}" not found`, { status: 404 });
    return new Response(JSON.stringify({ message: { role: 'assistant', content: 'Bonjour !' } }));
  }) as unknown as typeof fetch;
  return { f, asked };
}

test('pickLocalModel : le modèle demandé s’il est là, sinon « maison », sinon une erreur claire', async () => {
  assert.deepEqual(await pickLocalModel('qwen3:14b', fakeOllama(['qwen3:14b', 'maison:latest']).f), { model: 'qwen3:14b' });
  assert.deepEqual(await pickLocalModel('qwen3:14b', fakeOllama(['maison:latest']).f), { model: 'maison', fallback: 'qwen3:14b' });
  assert.deepEqual(await pickLocalModel('maison', fakeOllama(['maison:latest']).f), { model: 'maison' });
  await assert.rejects(pickLocalModel('qwen3:14b', fakeOllama(['ministral-3:8b']).f), /qwen3:14b n’est pas installé/);
  await assert.rejects(pickLocalModel('maison', fakeOllama([]).f), /maison n’est pas installé/);
  await assert.rejects(pickLocalModel('maison', fakeOllama(null).f), /Ollama ne répond pas/);
});

test('un agent local dont le modèle manque répond quand même sur « maison », et Aymeric est prévenu une fois', async () => {
  resetFallbackWarnings();
  const alerts: [string, string][] = [];
  onLocalFallback((agent, missing) => { alerts.push([agent, missing]); });
  try {
    const { f, asked } = fakeOllama(['maison:latest', 'ministral-3:14b']);
    const r = await thinkLocal({ agent: 'essai', system: 's', prompt: 'p', model: 'qwen3:14b', fetch: f });
    assert.equal(r.text, 'Bonjour !');
    assert.deepEqual(asked, ['maison']);
    assert.deepEqual(alerts, [['essai', 'qwen3:14b']]);
    // une deuxième réponse dans la foulée : toujours sur « maison », sans deuxième alerte
    await thinkLocal({ agent: 'essai', system: 's', prompt: 'p', model: 'qwen3:14b', fetch: f });
    assert.equal(alerts.length, 1);
    // « maison » manque aussi (mode libre) : l'échec reste clair, pas de bascule
    await assert.rejects(thinkLocal({ agent: 'essai', system: 's', prompt: 'p', model: 'qwen3:14b', fetch: fakeOllama([]).f }), /qwen3:14b n’est pas installé/);
  } finally { onLocalFallback(null); resetFallbackWarnings(); }
});

test('le message d’alerte nomme l’agent et le modèle manquant ; le bilan de l’Améliorateur compte les bascules', () => {
  const m = fallbackMessage('Le Stagiaire', 'qwen3:14b');
  assert.match(m, /qwen3:14b/);
  assert.match(m, /Le Stagiaire a répondu quand même avec le modèle « maison »/);
  const at = new Date().toISOString();
  const brief = localRunsBrief([{ at, agent: 'coach', ms: 1000, ok: true, calls: 0, failed: 0, writes: 0, chars: 200, fallback: 'qwen3:14b' }], new Map([['coach', 'Coach']]));
  assert.match(brief, /1 sur « maison » faute de qwen3:14b/);
});
