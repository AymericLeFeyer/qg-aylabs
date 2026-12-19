import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macForbidden, macSick, macSummary, restartMacService, type MacService } from '../moteur/macadmin.ts';
import { HOMELAB_RULES, homelabTargets, parseHomelab, vet } from '../moteur/homelab.ts';

const svc = (id: string, status: string, ok: boolean | null = true, label = `fr.aylabs.${id}`): MacService =>
  ({ id, name: id[0]!.toUpperCase() + id.slice(1), label, status, health: ok === null ? null : { ok } });

/** Un faux fetch qui note les appels (aucun réseau). */
function fakeFetch(reply: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; method: string }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => { calls.push({ url: String(url), method: init?.method ?? 'GET' }); return reply(String(url), init); }) as typeof fetch;
  return { f, calls };
}

test('Mac admin : le moteur du QG et Mac admin ne sont jamais relancés', () => {
  for (const id of ['qg-moteur', 'fr.aylabs.qg-moteur', 'mac-admin', 'fr.aylabs.mac-admin', ' QG-Moteur ']) assert.ok(macForbidden(id), id);
  for (const id of ['whisper', 'ollama', 'searxng', 'relais']) assert.ok(!macForbidden(id), id);
  const s = macSummary([svc('whisper', 'stopped', null), svc('qg-moteur', 'running', null)]);
  assert.deepEqual(s.map((x) => [x.id, x.etat, x.relancable]), [['whisper', 'stopped', true], ['qg-moteur', 'running', false]]);
  assert.ok(macSick(svc('ollama', 'degraded', false)) && macSick(svc('ollama', 'crashed')) && !macSick(svc('ollama', 'running')));
});

test('Mac admin : relancer passe par POST /api/services/:id/restart, sans jamais appeler pour un interdit', async () => {
  const { f, calls } = fakeFetch(() => Response.json({ ...svc('whisper', 'running'), name: 'Whisper' }));
  assert.equal(await restartMacService('whisper', 'restart', f), 'Relancé : Whisper (Mac)');
  assert.deepEqual(calls, [{ url: 'http://127.0.0.1:8090/api/services/whisper/restart', method: 'POST' }]);
  assert.match(await restartMacService('qg-moteur', 'restart', f), /^Pas fait : .*interdit/);
  assert.match(await restartMacService('mac-admin', 'start', f), /^Pas fait/);
  assert.match(await restartMacService('whisper', 'stop' as 'restart', f), /seulement relancer ou démarrer/);
  assert.equal(calls.length, 1);
  const ko = fakeFetch(() => Response.json({ error: 'Service non installé' }, { status: 500 }));
  assert.equal(await restartMacService('searxng', 'start', ko.f), 'Pas fait : searxng (Mac admin 500 : Service non installé)');
  const down = (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch;
  assert.match(await restartMacService('ollama', 'restart', down), /Mac admin ne répond pas : ECONNREFUSED/);
});

test('Sysadmin : le bloc d’actions accepte les services du Mac connus, restart ou start seulement', () => {
  const raw = 'Whisper est arrêté, je le relance.\n```actions\n{"restart": ["todo"], "services": [{"service": "Whisper", "action": "restart"}, {"service": "ollama", "action": "stop"}, {"service": "inconnu"}]}\n```';
  const { text, actions } = parseHomelab(raw, new Set(['todo']), new Set(['whisper', 'ollama']));
  assert.equal(text, 'Whisper est arrêté, je le relance.');
  assert.deepEqual(actions, [{ op: 'restart', stack: 'todo' }, { op: 'restart', stack: 'whisper', kind: 'mac' }]);
  // sans liste de services (ancien appel), aucun service ne passe
  assert.deepEqual(parseHomelab(raw, new Set(['todo'])).actions, [{ op: 'restart', stack: 'todo' }]);
  assert.match(HOMELAB_RULES, /"services"/);
  assert.match(HOMELAB_RULES, /qg-moteur, mac-admin/);
});

test('Sysadmin : services du Mac, mêmes garde-fous que les stacks (demande, interdits, 15 min, clé à part)', () => {
  const now = Date.parse('2026-12-19T18:00:00Z');
  const whisper = { op: 'restart' as const, stack: 'whisper', kind: 'mac' as const };
  const moteur = { op: 'restart' as const, stack: 'qg-moteur', kind: 'mac' as const };
  assert.deepEqual(vet([whisper], 'whisper est arrêté ?', {}, now).go, []);
  const r = vet([whisper, moteur], 'relance whisper et le moteur', {}, now);
  assert.deepEqual(r.go, [whisper]);
  assert.match(r.refused[0]!, /qg-moteur \(Mac\).*je n'y touche pas/);
  assert.deepEqual(vet([whisper], 'relance whisper', { 'mac:whisper': now - 5 * 60_000 }, now).go, []);
  // une stack « whisper » relancée récemment ne bloque pas le service du Mac du même nom
  assert.deepEqual(vet([whisper], 'relance whisper', { whisper: now - 60_000 }, now).go, [whisper]);
  assert.deepEqual(vet([{ ...whisper, op: 'deploy' }], 'redéploie whisper', {}, now).go, []);
});

test('Sysadmin : les cibles permises se lisent dans le rapport homelab:', () => {
  const t = homelabTargets(JSON.stringify({ stacks: [{ nom: 'todo' }], servicesMac: [{ id: 'Whisper' }, { id: 'ollama' }] }));
  assert.deepEqual([...t.stacks], ['todo']);
  assert.deepEqual([...t.services], ['whisper', 'ollama']);
  assert.deepEqual([...homelabTargets(JSON.stringify({ stacks: [], servicesMac: 'illisible : Mac admin ne répond pas' })).services], []);
  assert.equal(homelabTargets('pas du json').stacks.size, 0);
});
