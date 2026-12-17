import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Agent, Team } from '../shared/types.ts';

const PORT = 3899;
const base = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:', NO_PROBES: '1' }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('le serveur ne démarre pas');
});
after(() => { server.kill(); });

const put = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('GET /api/team renvoie agents, outils et sondes', async () => {
  const team = await (await fetch(`${base}/api/team`)).json() as Team;
  assert.ok(team.agents.length > 10);
  assert.ok(team.tools.some((t) => t.id === 'creator-studio'));
  assert.deepEqual(team.probes, {});
});

test('renommer un agent, puis revenir au nom d’origine', async () => {
  let r = await put('/api/agents/cuisine', { name: 'Philippe', phrase: 'Je gère les repas' });
  assert.equal(r.status, 200);
  let a = await r.json() as Agent;
  assert.equal(a.name, 'Philippe');
  assert.equal(a.defaultName, 'Cuisine');

  // changer seulement la phrase garde le nom
  a = await (await put('/api/agents/cuisine', { phrase: 'Toujours là' })).json() as Agent;
  assert.equal(a.name, 'Philippe');
  assert.equal(a.phrase, 'Toujours là');

  a = await (await put('/api/agents/cuisine', { name: null })).json() as Agent;
  assert.equal(a.name, 'Cuisine');
  assert.equal(a.phrase, 'Toujours là');
});

test('refus : agent inconnu, nom trop long, autre origine', async () => {
  assert.equal((await put('/api/agents/personne', { name: 'X' })).status, 404);
  assert.equal((await put('/api/agents/cuisine', { name: 'x'.repeat(41) })).status, 400);
  assert.equal((await put('/api/agents/cuisine', { name: 'X' }, { origin: 'https://ailleurs.example' })).status, 403);
});
