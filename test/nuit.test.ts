import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidates, departMessage, inWindow, launchText, parseTri, RETENTE_MS } from '../moteur/nuit.ts';
import type { ProjetItem, ProjetProject } from '../moteur/projets.ts';

const P = (id: string, archived = false): ProjetProject => ({ id, name: id.toUpperCase(), folder: null, archived });
const I = (id: string, projectId: string, o: Partial<ProjetItem> = {}): ProjetItem => ({ id, projectId, parentId: null, kind: 'tache', title: `t-${id}`, description: '', status: 'a_faire', dueDate: null, ...o });

test('nuit : la fenêtre passe minuit ou non', () => {
  assert.ok(inWindow('01:00:12', '01:00', '06:00'));
  assert.ok(!inWindow('06:00', '01:00', '06:00'));
  assert.ok(inWindow('23:30', '23:00', '05:00') && inWindow('04:59', '23:00', '05:00') && !inWindow('12:00', '23:00', '05:00'));
});

test('nuit : seulement les tâches à faire des projets actifs, jamais le Homelab, pas retentées avant 7 jours', () => {
  const now = Date.now();
  const items = [
    I('s1', 'qg', { kind: 'story', title: 'Story' }), I('a', 'qg', { parentId: 's1' }), I('b', 'qg', { status: 'a_verifier' }),
    I('c', 'homelab'), I('d', 'vieux'), I('e', 'qg'), I('f', 'qg'),
  ];
  const list = candidates([P('qg'), P('homelab'), P('vieux', true)], items, { e: now - 1000, f: now - RETENTE_MS - 1 }, now);
  assert.deepEqual(list.map((c) => c.id), ['a', 'f']);
  assert.equal(list[0]!.story, 'Story');
  assert.match(launchText(list[0]!), /^Dans le projet « QG », story « Story » : fais la tâche « t-a »/);
});

test('nuit : le tri ne garde que des ids connus, dans l’ordre, au plus max', () => {
  const r = parseTri('NUIT: a\nNUIT: [x]\nGARDE: b | infra\nNUIT: c\nNUIT: a\nNUIT: d', new Set(['a', 'b', 'c', 'd']), 2);
  assert.deepEqual(r.nuit, ['a', 'c']);
  assert.deepEqual(r.garde, [{ id: 'b', why: 'infra' }]);
  assert.equal(departMessage([], 3), null);
  assert.match(departMessage([{ id: 'a', project: 'qg', projectName: 'QG', story: null, title: 'T', description: '' }], 2)!, /une tâche[\s\S]*2 autres gardées/);
});
