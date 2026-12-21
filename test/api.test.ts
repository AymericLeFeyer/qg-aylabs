import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Agent, Team } from '../shared/types.ts';

const PORT = 3899;
const base = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:', NO_PROBES: '1', MOTEUR_TOKEN: 'y'.repeat(32), AGENT_TOKEN: 'a'.repeat(32) }, stdio: 'ignore',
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
  assert.ok(team.agents.some((a) => a.id === 'ayko' && a.look));
  assert.ok(team.tools.some((t) => t.id === 'creator-studio'));
  assert.deepEqual(team.probes, {});
});

test('renommer un agent, puis revenir au nom d’origine', async () => {
  let r = await put('/api/agents/archiviste', { name: 'Philippe', phrase: 'Je range la mémoire' });
  assert.equal(r.status, 200);
  let a = await r.json() as Agent;
  assert.equal(a.name, 'Philippe');
  assert.equal(a.defaultName, 'Archiviste');

  // changer seulement la phrase garde le nom
  a = await (await put('/api/agents/archiviste', { phrase: 'Toujours là' })).json() as Agent;
  assert.equal(a.name, 'Philippe');
  assert.equal(a.phrase, 'Toujours là');

  a = await (await put('/api/agents/archiviste', { name: null })).json() as Agent;
  assert.equal(a.name, 'Archiviste');
  assert.equal(a.phrase, 'Toujours là');
});

test('refus : agent inconnu, nom trop long, autre origine', async () => {
  assert.equal((await put('/api/agents/personne', { name: 'X' })).status, 404);
  assert.equal((await put('/api/agents/archiviste', { name: 'x'.repeat(41) })).status, 400);
  assert.equal((await put('/api/agents/archiviste', { name: 'X' }, { origin: 'https://ailleurs.example' })).status, 403);
});

test('Standardiste : sans moteur connecté, la demande est enregistrée en erreur', async () => {
  const r = await fetch(`${base}/api/asks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'monte l’intro' }) });
  assert.equal(r.status, 200);
  const a = await r.json() as { status: string; error: string };
  assert.equal(a.status, 'error');
  assert.match(a.error, /moteur/);
  const st = await (await fetch(`${base}/api/moteur`)).json() as { connected: boolean };
  assert.equal(st.connected, false);
});

test('moteur : sans la bonne clé, ni connexion ni résultat', async () => {
  assert.equal((await fetch(`${base}/api/moteur/connect`)).status, 401);
  assert.equal((await fetch(`${base}/api/moteur/connect`, { headers: { authorization: 'Bearer ' + 'x'.repeat(40) } })).status, 401);
  assert.equal((await fetch(`${base}/api/moteur/jobs/abc`, { method: 'POST', body: '{}' })).status, 401);
});

test('parler à un agent : inconnu → 404, sans moteur → erreur claire', async () => {
  const post = (id: string) => fetch(`${base}/api/agents/${id}/talk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'bonjour', mode: 'reply' }) });
  assert.equal((await post('pirate')).status, 404);
  const r = await post('coach');
  assert.equal(r.status, 503);
  assert.match((await r.json() as { error: string }).error, /moteur/);
});

test('applis de la maison → leur agent : sans la clé 401, sans moteur 503, demande incomplète 400', async () => {
  const post = (headers: Record<string, string>, body: unknown) => fetch(`${base}/api/agent/secretaire`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({}, { system: 's', prompt: 'p' })).status, 401);
  assert.equal((await post({ authorization: 'Bearer ' + 'y'.repeat(32) }, { system: 's', prompt: 'p' })).status, 401);
  assert.equal((await post({ authorization: 'Bearer ' + 'a'.repeat(32) }, { system: 's' })).status, 400);
  const r = await post({ authorization: 'Bearer ' + 'a'.repeat(32) }, { system: 's', prompt: 'p' });
  assert.equal(r.status, 503);
  assert.match((await r.json() as { error: string }).error, /moteur/);
});
