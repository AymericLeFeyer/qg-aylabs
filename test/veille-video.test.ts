import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REESSAI_MS, VEILLE_INTERDITS, VEILLE_TOOLS, budgetVideos, costEach, decide, mcpConfig, nightDue, readJournal, runNote, veilleArgs, veillePrompt, type VideoPlan } from '../moteur/veille-video.ts';

const plan = (o: Partial<VideoPlan> = {}): VideoPlan => ({
  settings: { hour: '00:00', perNight: 3, maxCost: 2, topics: ['domotique', 'homelab'] },
  exclusions: [], requests: [], seen: [], recent: [], run: { status: 'idle', startedAt: null }, runRequested: false, ...o,
});
const req = { id: 'r1', youtubeId: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', note: 'pourquoi ça marche ?' };

test('veille vidéo : la nuit part après l’heure réglée, une fois par nuit, dans les 6 h', () => {
  assert.equal(nightDue('00:00', '2026-12-21', '00:00:30', '2026-12-20'), true);
  assert.equal(nightDue('00:00', '2026-12-21', '03:10:00', null), true);
  assert.equal(nightDue('00:00', '2026-12-21', '03:10:00', '2026-12-21'), false, 'déjà faite cette nuit');
  assert.equal(nightDue('00:00', '2026-12-21', '06:00:00', null), false, 'trop tard : le moteur était arrêté, on attend la nuit suivante');
  assert.equal(nightDue('02:30', '2026-12-21', '02:29:59', null), false, 'pas encore l’heure');
  assert.equal(nightDue('23:00', '2026-12-21', '23:30:00', null), true);
  assert.equal(nightDue('23:00', '2026-12-22', '00:30:00', '2026-12-21'), false, 'pas de débordement sur le lendemain');
  assert.equal(nightDue('minuit', '2026-12-21', '00:30:00', null), false, 'heure illisible : rien');
});

test('veille vidéo : quoi lancer, et dans quel ordre', () => {
  const day = '2026-12-21', at = (time: string) => ({ day, time, nightDone: day, busy: false });
  assert.equal(decide(plan(), at('14:00:00')), null);
  assert.equal(decide(plan({ runRequested: true }), at('14:00:00')), 'manual');
  assert.equal(decide(plan({ requests: [req] }), at('14:00:00')), 'request');
  assert.equal(decide(plan({ requests: [req] }), { ...at('00:10:00'), nightDone: '2026-12-20' }), 'night', 'la nuit traite aussi les demandes');
  assert.equal(decide(plan({ runRequested: true }), { ...at('00:10:00'), nightDone: '2026-12-20' }), 'manual', 'la demande d’Aymeric d’abord');
  // une seule à la fois, jamais pendant l'édition du matin
  assert.equal(decide(plan({ runRequested: true, requests: [req] }), { ...at('00:10:00'), nightDone: null, busy: true }), null);
});

test('veille vidéo : des demandes ratées ne repartent pas toutes les 5 min', () => {
  const now = Date.parse('2026-12-21T14:00:00Z');
  const o = { day: '2026-12-21', time: '15:00:00', nightDone: '2026-12-21', busy: false, now };
  assert.equal(decide(plan({ requests: [req] }), { ...o, lastRequestFail: now - 5 * 60_000 }), null);
  assert.equal(decide(plan({ requests: [req] }), { ...o, lastRequestFail: now - REESSAI_MS }), 'request');
  assert.equal(decide(plan({ requests: [req], runRequested: true }), { ...o, lastRequestFail: now - 60_000 }), 'manual', 'une veille demandée passe quand même');
});

test('veille vidéo : nombre de vidéos, plafond de coût, seuls outils le navigateur et News', () => {
  assert.equal(budgetVideos(plan({ requests: [req] }), 'night'), 4);
  assert.equal(budgetVideos(plan({ requests: [req] }), 'request'), 1);
  const args = veilleArgs({ model: 'claude-opus-5-5', system: 'S', mcpFile: '/tmp/m.json', maxCost: 2 });
  assert.equal(args[args.indexOf('--max-budget-usd') + 1], '2');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--allowedTools') + 1], VEILLE_TOOLS.join(','));
  for (const t of ['Bash', 'Write', 'Edit', 'WebFetch', 'WebSearch', 'Read']) assert.ok(VEILLE_INTERDITS.includes(t), t);
  assert.ok(!veilleArgs({ model: 'm', system: 'S', mcpFile: 'f', maxCost: 0 }).includes('--max-budget-usd'));
  const cfg = mcpConfig({ node: '/usr/bin/node', script: '/x/moteur/veille-mcp.ts', newsUrl: 'https://n', token: 't', journal: '/j', max: 4 });
  assert.equal(cfg.mcpServers.veille.env.VEILLE_MAX, '4');
});

test('veille vidéo : la consigne donne les demandes d’abord, les exclusions et les vidéos déjà vues', () => {
  const p = plan({
    requests: [req], seen: ['abcdefghijk'],
    exclusions: [{ id: '1', kind: 'channel', value: 'Chaîne Bruyante' }, { id: '2', kind: 'topic', value: 'unboxing' }],
  });
  const t = veillePrompt(p, 'night', '2026-12-21');
  assert.match(t, /watch\?v=dQw4w9WgXcQ — sa note : « pourquoi ça marche \? »/);
  assert.match(t, /3 vidéos récentes, sur ces thèmes : domotique, homelab/);
  assert.match(t, /Créateurs : Chaîne Bruyante/);
  assert.match(t, /Types de vidéos : unboxing/);
  assert.match(t, /abcdefghijk/);
  assert.match(veillePrompt(p, 'request', '2026-12-21'), /Aucune : ne traite que les vidéos demandées/);
});

test('veille vidéo : le journal des publications, le coût réparti, le mot de fin', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veille-'));
  const f = path.join(dir, 'j.jsonl');
  const line = (youtubeId: string, status: string, title = 'T') => JSON.stringify({ at: 'x', youtubeId, status, body: { url: `https://youtu.be/${youtubeId}`, status, title } });
  fs.writeFileSync(f, [line('aaaaaaaaaaa', 'failed'), line('aaaaaaaaaaa', 'done', 'refaite'), line('bbbbbbbbbbb', 'done'), '{coupé', line('ccccccccccc', 'failed'), ''].join('\n'));
  const j = readJournal(f);
  assert.equal(j.length, 3);
  assert.equal(j.find((p) => p.youtubeId === 'aaaaaaaaaaa')!.body.title, 'refaite');
  assert.equal(j.filter((p) => p.status === 'done').length, 2);
  assert.deepEqual(readJournal(path.join(dir, 'absent.jsonl')), []);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(costEach(1, 3), 0.3333);
  assert.equal(costEach(null, 3), 0);
  assert.equal(costEach(1.2, 0), 0);
  assert.equal(runNote({ count: 2, failed: 1, text: 'Deux vidéos.' }), 'Deux vidéos. · 1 illisible');
  assert.equal(runNote({ count: 1, failed: 0, text: '', error: 'plafond de coût atteint' }), 'plafond de coût atteint (1 vidéo publiée avant)');
});
