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
    { agent: 'montage', why: 'Tu parles d’intro.', others: ['animations'] });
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
  assert.deepEqual(parseActions('rien à faire', new Set()).actions, { add: [], complete: [] });
  assert.deepEqual(parseActions('```actions\npas du json```', new Set()).actions, { add: [], complete: [] });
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
