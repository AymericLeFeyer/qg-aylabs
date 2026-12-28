import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidates, departMessage, inWindow, launchText, parseTri, pasPropre, recapMessage, RETENTE_MS, sauteeNote } from '../moteur/nuit.ts';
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

test('nuit : un dépôt pas propre est sauté, annoncé à part au départ et listé le matin', () => {
  assert.equal(pasPropre({ repo: 'bonap', branch: 'main', files: [] }), null);
  assert.match(pasPropre({ repo: 'bonap', branch: 'main', files: ['CLAUDE.md', 'README.md', 'package.json', 'a.tsx', 'b.tsx'] })!, /^bonap a des modifications non commitées \(CLAUDE\.md, README\.md, package\.json, a\.tsx, \+1\)$/);
  assert.match(pasPropre({ repo: 'bonap', branch: 'essai', files: [] })!, /branche essai, pas main/);
  assert.equal(pasPropre({ repo: 'aylabs-remotion', branch: 'main', files: ['x'] }, new Set(['aylabs-remotion'])), null);
  assert.match(sauteeNote('bonap a des modifications non commitées (CLAUDE.md)'), /^Pas lancée au dépilage de nuit : bonap a des modifications/);
  const t = { id: 'a', project: 'qg', projectName: 'QG', story: null, title: 'T', description: '' };
  assert.match(departMessage([t], 0, 2)!, /2 pas lancées : dépôt pas propre/);
  assert.doesNotMatch(departMessage([t], 0)!, /pas lancée/);
  assert.equal(recapMessage([]), null);
  const r = recapMessage([{ id: 'a', title: 'Appliquer le Vibe Design', projectName: 'Bonap', repo: 'bonap', why: 'bonap a des modifications non commitées (CLAUDE.md)' }])!;
  assert.match(r, /une tâche pas lancée, dépôt pas propre\. Elle reste « à faire »/);
  assert.match(r, /• Bonap : Appliquer le Vibe Design — bonap a des modifications non commitées \(CLAUDE\.md\)/);
});

test('nuit : chaque candidate porte le dossier de son projet', () => {
  const list = candidates([{ id: 'b', name: 'Bonap', folder: '~/Git/bonap', archived: false }, P('m')], [I('x', 'b'), I('y', 'm')], {});
  assert.deepEqual(list.map((c) => c.folder), ['~/Git/bonap', null]);
});

test('nuit : une tâche en pause n’est jamais candidate, et le départ comme le récap du matin la comptent (28/12)', async () => {
  const { enPause } = await import('../moteur/nuit.ts');
  const items = [I('a', 'bonap', { status: 'en_pause', title: 'Vibe Design' }), I('b', 'bonap', { status: 'en_pause', title: 'PWA' }), I('c', 'bonap'), I('d', 'vieux', { status: 'en_pause' })];
  const projects = [{ ...P('bonap'), name: 'Bonap' }, P('vieux', true)];
  assert.deepEqual(candidates(projects, items, {}).map((c) => c.id), ['c']);
  const pauses = enPause(projects, items);
  assert.deepEqual(pauses, [{ title: 'Vibe Design', projectName: 'Bonap' }, { title: 'PWA', projectName: 'Bonap' }]);
  const t = { id: 'c', project: 'bonap', projectName: 'Bonap', story: null, title: 'T', description: '' };
  assert.match(departMessage([t], 0, 0, 2)!, /2 tâches en pause, non lancées \(repasse-les « à faire » pour reprendre\)/);
  assert.doesNotMatch(departMessage([t], 0)!, /en pause/);
  const r = recapMessage([], pauses)!;
  assert.match(r, /^☀️ Dépilage de la nuit : 2 tâches en pause, non lancées/);
  assert.match(r, /• Bonap : Vibe Design\n• Bonap : PWA$/);
  assert.match(recapMessage([], [pauses[0]!])!, /Une tâche en pause, non lancée \(repasse-la « à faire »/);
});
