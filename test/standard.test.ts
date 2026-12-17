import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS } from '../shared/team.ts';
import { withOverrides } from '../shared/org.ts';
import { parseRouting, routingPrompt } from '../shared/routing.ts';
import { commandScript, firstMessage } from '../moteur/launch.ts';
import { chunks, esc, plan } from '../moteur/telegram.ts';
import { confirmation, frDate, parseActions } from '../moteur/actions.ts';

const agents = withOverrides(AGENTS, { montage: { name: 'Philippe' } });
const ids = agents.filter((a) => a.kind !== 'standard').map((a) => a.id);

test('la consigne du Standardiste contient l’annuaire avec les noms choisis, sans lui-même', () => {
  const { system, prompt } = routingPrompt(agents, [{ text: 'fais la miniature', agent: 'miniatures' }], 'monte l’intro');
  assert.match(system, /- montage : Philippe \(Montage\)/);
  assert.match(system, /session Claude Code sur le Mac/);
  assert.match(system, /« fais la miniature » → miniatures/);
  assert.doesNotMatch(system, /- standard :/);
  assert.match(prompt, /monte l’intro/);
});

test('lecture de la réponse : JSON entouré de texte, agent inconnu, autres filtrés', () => {
  assert.deepEqual(parseRouting('Voici : {"agent":"montage","why":"Tu parles d’intro.","others":["animations","nimp","montage"]}', ids),
    { agent: 'montage', why: 'Tu parles d’intro.', others: ['animations'], also: [] });
  assert.equal(parseRouting('{"agent":"pirate","why":"x"}', ids).agent, null);
  assert.equal(parseRouting('{"agent":null}', ids).why, 'Je ne vois personne dans l’équipe pour ça.');
  assert.throws(() => parseRouting('pas de json', ids), /illisible/);
});

test('chaque agent qui se lance a un dossier ; les autres ont une page ou tournent seuls', () => {
  for (const a of AGENTS.filter((x) => x.kind !== 'standard' && x.running && x.running !== 'autonome')) {
    assert.ok(a.launch || a.open || a.reply, a.id);
  }
});

test('le script de session cite tout ce qui vient de l’extérieur', () => {
  const s = commandScript({ cwd: "/tmp/l'agent", claude: '/bin/claude', promptFile: '/tmp/p.txt', title: "QG AyLabs · O'Neil", mcpFile: '/tmp/m.json' });
  assert.match(s, /cd '\/tmp\/l'\\''agent' \|\| exit 1/);
  assert.match(s, /exec '\/bin\/claude' -n 'QG AyLabs · O'\\''Neil' --remote-control='QG AyLabs · O'\\''Neil' --mcp-config '\/tmp\/m.json' "\$PROMPT"/);
  assert.match(firstMessage({ id: 'coach' }, 'Coach', 'Coach sportif', '$(rm -rf ~)'), /\$\(rm -rf ~\)$/);
});

test('Telegram : on fait directement ce qu’on peut, sans demander', () => {
  const coach = { id: 'coach', name: 'Coach', role: 'Coach sportif', reply: true, launch: true, open: null };
  const monteur = { id: 'montage', name: 'Monteur', role: 'Montage', reply: false, launch: true, open: null };
  const mini = { id: 'miniatures', name: 'Miniaturiste', role: 'Miniatures', reply: false, launch: false, open: { url: 'https://x.test', label: 'Miniatures' } };
  const routed = { agent: 'x', status: 'routed' as const };
  assert.equal(plan(routed, [coach, monteur]), 'reply');
  assert.equal(plan(routed, [monteur]), 'launch');
  assert.equal(plan(routed, [mini]), 'open');
  assert.equal(plan({ agent: null, status: 'routed' }, []), 'none');
  assert.equal(plan({ agent: 'coach', status: 'error' }, [coach]), 'none');
});

test('Telegram : le texte est échappé et les longues réponses découpées', () => {
  assert.equal(esc('<b>&'), '&lt;b&gt;&amp;');
  const parts = chunks(('ligne\n').repeat(2000), 3900);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 3900));
});

test('Intendant : seules les actions permises et bien formées passent', () => {
  const raw = `Ajouté pour jeudi.
\`\`\`actions
{"add": [{"title": "Appeler le garagiste", "dueDate": "2026-12-19", "duration": 15, "tags": ["perso"], "recurrence": "weekly"},
         {"title": ""}, {"title": "Sans date", "dueDate": "jeudi", "duration": 45, "recurrence": "weekly"}],
 "complete": ["t1", "inconnue"], "delete": ["t1"]}
\`\`\``;
  const { text, actions } = parseActions(raw, new Set(['t1']));
  assert.equal(text, 'Ajouté pour jeudi.');
  assert.deepEqual(actions.add, [
    { title: 'Appeler le garagiste', dueDate: '2026-12-19', duration: 15, tags: ['perso'], recurrence: 'weekly' },
    { title: 'Sans date' },
  ]);
  assert.deepEqual(actions.complete, ['t1']);
  assert.deepEqual(parseActions('rien à faire', new Set()).actions, { add: [], update: [], complete: [] });
  assert.deepEqual(parseActions('```actions\npas du json```', new Set()).actions, { add: [], update: [], complete: [] });
});

test('Intendant : la confirmation dit ce qui a vraiment été fait', () => {
  assert.equal(frDate('2026-12-17', '2026-12-17'), 'aujourd’hui');
  assert.equal(frDate('2026-12-18', '2026-12-17'), 'demain');
  assert.equal(frDate('2026-12-19', '2026-12-17'), 'samedi 19/12');
  assert.equal(confirmation([{ title: 'Appeler le garagiste', dueDate: '2026-12-18' }], ['Sortir les poubelles'], [], '2026-12-17'),
    'Ajouté : Appeler le garagiste, demain\nCoché : Sortir les poubelles');
});

import { expandUrl } from '../moteur/context.ts';
import { message, problems } from '../moteur/veille.ts';

test('adresses à dates : today, in, ago, yearStart, mealie', () => {
  assert.equal(expandUrl('x?a={today}&b={in:7}&c={ago:30}&d={yearStart}', '2026-12-28'), 'x?a=2026-12-28&b=2027-01-04&c=2026-11-28&d=2026-01-01');
  assert.equal(expandUrl('mealie:/api/recipes', '2026-12-28', { MEALIE_URL: 'http://m:9000/' }), 'http://m:9000/api/recipes');
  assert.throws(() => expandUrl('mealie:/api/recipes', '2026-12-28', {}));
});

test('le Veilleur ne parle que quand ça change', () => {
  const down = problems([{ name: 'bot', state: 'restarting', restartCount: 3 }, { name: 'todo', state: 'running', health: 'healthy' }], [{ id: 'w', name: 'Whisper', status: 'running', health: { ok: true } }]);
  assert.deepEqual([...down.keys()], ['c:bot']);
  const first = message({}, down);
  assert.match(first ?? '', /bot redémarre en boucle/);
  assert.equal(message(Object.fromEntries(down), down), null);
  assert.match(message(Object.fromEntries(down), problems([], [])) ?? '', /Rétabli :\n• bot$/);
  assert.ok(problems(null, null).has('dockhand'));
});

test('les agents qui répondent ont de quoi lire', async () => {
  const { AGENTS } = await import('../shared/team.ts');
  for (const id of ['cuisinier', 'veilleur', 'diffuseur', 'analyste', 'comptable']) {
    const a = AGENTS.find((x) => x.id === id)!;
    assert.ok(a.running && a.reply && a.reply.context.length > 0, id);
  }
});

import { parseActions as parseTodo, changeLabel } from '../moteur/actions.ts';
import { parseHomelab } from '../moteur/homelab.ts';
import { fresh, remember } from '../moteur/telegram.ts';
import { routingPrompt as routing } from '../shared/routing.ts';
import type { Turn } from '../shared/types.ts';

test('Intendant : modifier une tâche ouverte, seulement les champs valides', () => {
  const raw = 'Décalée.\n```actions\n{"update": [{"id": "t1", "dueDate": "2026-12-22", "duration": 45}, {"id": "inconnue", "title": "x"}, {"id": "t2", "dueDate": null}]}\n```';
  const { text, actions } = parseTodo(raw, new Set(['t1', 't2']));
  assert.equal(text, 'Décalée.');
  assert.deepEqual(actions.update, [{ id: 't1', dueDate: '2026-12-22' }, { id: 't2', dueDate: null }]);
  assert.equal(changeLabel(actions.update[0]!, '2026-12-17'), 'pour mardi 22/12');
  assert.equal(changeLabel(actions.update[1]!, '2026-12-17'), 'sans date');
});

test('Telegram garde les 3 derniers échanges, oubliés après 12 h', () => {
  const t = (n: number, at: string): Turn => ({ text: `q${n}`, answer: `r${n}`, agent: 'intendant', at });
  const now = Date.parse('2026-12-17T18:00:00Z');
  let h = [t(1, '2026-12-17T17:00:00Z'), t(2, '2026-12-17T17:10:00Z'), t(3, '2026-12-17T17:20:00Z')];
  h = remember(h, t(4, '2026-12-17T17:59:00Z'), now);
  assert.deepEqual(h.map((x) => x.text), ['q2', 'q3', 'q4']);
  assert.deepEqual(fresh(h, Date.parse('2026-12-18T07:00:00Z')), []);
  const { prompt } = routing([], [], 'modifie-la', h);
  assert.match(prompt, /q4[\s\S]*intendant : r4[\s\S]*garde le même agent[\s\S]*modifie-la$/);
});

test('Mécano : seulement redémarrer, démarrer, redéployer des stacks connues', () => {
  const raw = 'Je relance.\n```actions\n{"restart": ["todo", "inconnue"], "deploy": ["todo", "people"], "down": ["people"], "start": []}\n```';
  const { text, actions } = parseHomelab(raw, new Set(['todo', 'people']));
  assert.equal(text, 'Je relance.');
  assert.deepEqual(actions, [{ op: 'restart', stack: 'todo' }, { op: 'deploy', stack: 'people' }]);
});

import { vet } from '../moteur/homelab.ts';
import { spawnSync } from 'node:child_process';

test('Mécano : pas sans demande, jamais les stacks vitales, pas deux fois en 15 min', () => {
  const now = Date.parse('2026-12-17T18:00:00Z');
  const acts = [{ op: 'restart' as const, stack: 'todo' }, { op: 'deploy' as const, stack: 'pangolin' }];
  assert.deepEqual(vet(acts, 'pourquoi todo plante ?', {}, now).go, []);
  const r = vet(acts, 'redémarre todo et pangolin', {}, now);
  assert.deepEqual(r.go, [{ op: 'restart', stack: 'todo' }]);
  assert.match(r.refused[0]!, /pangolin est une stack vitale/);
  assert.deepEqual(vet(acts.slice(0, 1), 'relance todo', { todo: now - 5 * 60_000 }, now).go, []);
  assert.equal(vet(acts.slice(0, 1), 'relance todo', { todo: now - 20 * 60_000 }, now).go.length, 1);
});

test('garde-fou des sessions du Mécano', () => {
  const run = (command: string) => spawnSync('python3', ['moteur/guards/homelab-guard.py'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }) }).status;
  for (const bad of ['~/.claude/bin/dockhand down x', '~/.claude/bin/dockhand restart pangolin', 'docker volume rm data', 'curl -X DELETE http://192.168.68.87:3000/api/stacks/x', 'git push', 'git reset --hard', 'rm -rf ~/Git/x', 'ssh homelab', '~/.claude/bin/ship ~/Git/qg-aylabs', 'python3 -c "import urllib; urllib.request.urlopen(\'http://192.168.68.87:3000\')"']) assert.equal(run(bad), 2, bad);
  for (const ok of ['~/.claude/bin/dockhand deploy dofus-status-bot', '~/.claude/bin/dockhand compose dofus-status-bot', '~/.claude/bin/ship ~/Git/dofus-farm', 'git status', 'npm test']) assert.equal(run(ok), 0, ok);
  const write = spawnSync('python3', ['moteur/guards/homelab-guard.py'], { input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: '/Users/x/.ssh/config' } }) }).status;
  assert.equal(write, 2);
});

import { withoutGhosts } from '../moteur/voice.ts';

test('dictée : les inventions de Whisper sur du silence ne passent pas', () => {
  for (const g of ['Thank you.', 'thank you', 'Merci.', "Sous-titres réalisés par la communauté d'Amara.org", 'Thanks for watching!', '[Musique]']) assert.equal(withoutGhosts(g), '', g);
  assert.equal(withoutGhosts('Merci de me rappeler le garagiste'), 'Merci de me rappeler le garagiste');
  assert.equal(withoutGhosts('Thank you for the video idea, add it'), 'Thank you for the video idea, add it');
});

import { applyEdits, parseScriptActions, parseWhich } from '../moteur/script.ts';

test('Scénariste : remplacements précis, tout ou rien', () => {
  const html = '<h1>Hook</h1><p><span data-shot-angle="face">Il y a quelques jours.</span></p><p>La bague.</p>';
  const { actions } = parseScriptActions('Je l’ajoute.\n```actions\n{"edits": [{"find": "<p>La bague.</p>", "replace": "<p>La bague.</p><p>Moi, de base, je porte pas de bague.</p>"}]}\n```');
  assert.equal(applyEdits(html, actions.edits).html, '<h1>Hook</h1><p><span data-shot-angle="face">Il y a quelques jours.</span></p><p>La bague.</p><p>Moi, de base, je porte pas de bague.</p>');
  const bad = applyEdits(html, [...actions.edits, { find: 'absent du script', replace: 'x' }]);
  assert.equal(bad.html, html);
  assert.match(bad.missing[0]!, /introuvable/);
  assert.equal(applyEdits('<p>a</p><p>a</p>', [{ find: '<p>a</p>', replace: '' }]).missing.length, 1);
  assert.equal(parseScriptActions('```actions\n{"undo": true}\n```').actions.undo, true);
  const id = '908d750f-8c0c-4a06-97cd-8de72b4d77dd';
  assert.equal(parseWhich(`"${id}"`, [id]), id);
  assert.equal(parseWhich('null', [id]), null);
});

test('Standardiste : une demande peut aller à 3 agents (also), sans doublon ni inconnu', () => {
  const ids = ['cuisinier', 'intendant', 'coach', 'veilleur'];
  const r = parseRouting('{"agent":"cuisinier","also":["intendant","cuisinier","inconnu","coach","veilleur"],"why":"x","others":["intendant","veilleur"]}', ids);
  assert.equal(r.agent, 'cuisinier');
  assert.deepEqual(r.also, ['intendant', 'coach']);
  assert.deepEqual(r.others, ['veilleur']);
  assert.deepEqual(parseRouting('{"agent":null,"also":["coach"],"why":""}', ids).also, []);
  assert.deepEqual(parseRouting('{"agent":"coach","why":"x"}', ids).also, []);
});
