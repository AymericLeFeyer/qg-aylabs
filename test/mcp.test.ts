// Le serveur MCP du QG pour Ayko : protocole, clé, et une demande menée avec un moteur du Mac simulé.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { orgText, answerText } from '../server/mcp.ts';
import { AGENTS } from '../shared/team.ts';
import { withOverrides } from '../shared/org.ts';

const PORT = 3897;
const base = `http://127.0.0.1:${PORT}`;
const MOTEUR = 'y'.repeat(32);
const KEY = 'a'.repeat(32);
let server: ChildProcess;

before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:', NO_PROBES: '1', MOTEUR_TOKEN: MOTEUR, AGENT_TOKEN: KEY, MCP_WAIT_MS: '400' }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('le serveur ne démarre pas');
});
after(() => { server.kill(); });

let n = 0;
const rpc = (method: string, params?: unknown, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) =>
  fetch(`${base}/api/agent/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, ...(params ? { params } : {}) }),
  });
type Res = { result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string; annotations: { readOnlyHint: boolean } }[]; protocolVersion?: string }; error?: { code: number } };
const call = async (name: string, args: unknown) => (await (await rpc('tools/call', { name, arguments: args })).json()) as Res;

test('MCP : initialize, notification, tools/list, ping, GET refusé', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ayko', version: '1' } });
  assert.equal(init.status, 200);
  assert.match(init.headers.get('content-type') ?? '', /application\/json/);
  const r = await init.json() as Res;
  assert.equal(r.result?.protocolVersion, '2025-06-18');

  const note = await fetch(`${base}/api/agent/mcp`, { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  assert.equal(note.status, 202);

  const list = await (await rpc('tools/list')).json() as Res;
  const tools = list.result?.tools ?? [];
  assert.deepEqual(tools.map((t) => t.name).sort(), ['demander_a_l_equipe', 'qui_fait_quoi']);
  assert.equal(tools.find((t) => t.name === 'qui_fait_quoi')!.annotations.readOnlyHint, true);
  assert.equal(tools.find((t) => t.name === 'demander_a_l_equipe')!.annotations.readOnlyHint, false);

  assert.deepEqual((await (await rpc('ping')).json() as Res).result, {});
  assert.equal(((await (await rpc('nimporte')).json()) as Res).error?.code, -32601);
  assert.equal((await fetch(`${base}/api/agent/mcp`, { headers: { authorization: `Bearer ${KEY}` } })).status, 405);
});

test('MCP : sans la bonne clé, rien', async () => {
  assert.equal((await rpc('tools/list', undefined, {})).status, 401);
  assert.equal((await rpc('tools/list', undefined, { authorization: 'Bearer ' + 'b'.repeat(32) })).status, 401);
});

test('MCP : qui_fait_quoi lit l’équipe', async () => {
  const r = await call('qui_fait_quoi', {});
  const text = r.result?.content?.[0]?.text ?? '';
  assert.match(text, /Standardiste/);
  assert.match(text, /Maison : /);
  assert.match(text, /personne ne travaille/);
});

test('orgText : local ou Claude, et qui travaille', () => {
  const agents = withOverrides(AGENTS, {});
  const text = orgText(agents, [{ agent: 'coach', ask: 'x', text: 'mon programme', step: 'répond', since: '' }]);
  assert.match(text, /Coach, coach sportif \(en local\)/);
  assert.match(text, /En ce moment : Coach répond \(« mon programme »\)/);
  assert.doesNotMatch(text, /Proposé/);
  assert.equal(answerText({ name: 'Coach' }, { answer: ' 3 séances. ' }), 'Coach : 3 séances.');
});

/** Un moteur du Mac simulé : il répond aux travaux d'après `answer`. */
async function fakeMoteur(answer: (job: { id: string; type: string; payload: Record<string, unknown> }) => unknown | Promise<unknown>) {
  const ctrl = new AbortController();
  const jobs: { type: string; payload: Record<string, unknown> }[] = [];
  const r = await fetch(`${base}/api/moteur/connect`, { headers: { authorization: `Bearer ${MOTEUR}` }, signal: ctrl.signal });
  assert.equal(r.status, 200);
  const reader = r.body!.getReader();
  (async () => {
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += new TextDecoder().decode(value);
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const data = /^data: (.*)$/m.exec(chunk)?.[1];
          if (!data) continue;
          const job = JSON.parse(data);
          jobs.push(job);
          Promise.resolve(answer(job)).then((out) => fetch(`${base}/api/moteur/jobs/${job.id}`, {
            method: 'POST', headers: { authorization: `Bearer ${MOTEUR}`, 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, data: out }),
          }));
        }
      }
    } catch { /* coupé */ }
  })();
  return { jobs, stop: () => ctrl.abort() };
}
const route = (agent: string) => ({ text: JSON.stringify({ agent, why: 'test', others: [], also: [] }) });

test('MCP : demander_a_l_equipe — réponse rapide, réponse lente sur Telegram, chantier de code seulement proposé', async () => {
  let target = 'coach';
  let slow = false;
  const m = await fakeMoteur(async (job) => {
    if (job.type === 'think') return route(target);
    if (job.type === 'reply') { if (slow) await new Promise((r) => setTimeout(r, 900)); return { text: 'Trois séances cette semaine.' }; }
    if (job.type === 'notify') return { sent: true };
    throw new Error(`travail inattendu ${job.type}`);
  });
  try {
    await new Promise((r) => setTimeout(r, 100));
    let r = await call('demander_a_l_equipe', { demande: 'mon programme de sport ?' });
    assert.equal(r.result?.content?.[0]?.text, 'Coach : Trois séances cette semaine.');
    assert.equal(r.result?.isError, false);

    slow = true;
    r = await call('demander_a_l_equipe', { demande: 'et la semaine prochaine ?' });
    assert.match(r.result?.content?.[0]?.text ?? '', /^C’est transmis à Coach \(coach sportif\), il te répond sur Telegram\.$/);
    await new Promise((res) => setTimeout(res, 1200));
    const note = m.jobs.find((j) => j.type === 'notify');
    assert.match(String(note?.payload.text), /^Coach : Trois séances/);

    target = 'developpeur';
    r = await call('demander_a_l_equipe', { demande: 'ajoute un bouton dans Todo' });
    assert.match(r.result?.content?.[0]?.text ?? '', /chantier de code : je ne le lance pas/);
    assert.ok(!m.jobs.some((j) => j.type === 'develop'));
    const asks = await (await fetch(`${base}/api/asks`)).json() as { text: string; via: string; status: string }[];
    const dev = asks.find((a) => a.text === 'ajoute un bouton dans Todo');
    assert.equal(dev?.via, 'ayko');
    assert.equal(dev?.status, 'proposed');

    r = await call('demander_a_l_equipe', { demande: '' });
    assert.equal(r.result?.isError, true);
  } finally { m.stop(); }
});
