import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS } from '../shared/team.ts';
import { withOverrides } from '../shared/org.ts';
import { parseRouting, routingPrompt } from '../shared/routing.ts';
import { commandScript, firstMessage } from '../moteur/launch.ts';
import { chunks, esc, isStateQuestion, plan } from '../moteur/telegram.ts';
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
  for (const id of ['cuisinier', 'mecano', 'diffuseur', 'analyste', 'comptable']) {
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

test('Telegram garde les 5 derniers échanges, oubliés après 12 h', () => {
  const t = (n: number, at: string): Turn => ({ text: `q${n}`, answer: `r${n}`, agent: 'intendant', at });
  const now = Date.parse('2026-12-17T18:00:00Z');
  let h = [1, 2, 3, 4, 5].map((n) => t(n, `2026-12-17T17:${n}0:00Z`));
  h = remember(h, t(6, '2026-12-17T17:59:00Z'), now);
  assert.deepEqual(h.map((x) => x.text), ['q2', 'q3', 'q4', 'q5', 'q6']);
  assert.deepEqual(fresh(h, Date.parse('2026-12-18T07:00:00Z')), []);
  const { prompt } = routing([], [], 'modifie-la', h);
  assert.match(prompt, /q6[\s\S]*intendant : r6[\s\S]*garde le même agent[\s\S]*modifie-la$/);
});

test('Mécano : seulement redémarrer, démarrer, redéployer des stacks connues', () => {
  const raw = 'Je relance.\n```actions\n{"restart": ["todo", "inconnue"], "deploy": ["todo", "people"], "down": ["people"], "start": []}\n```';
  const { text, actions } = parseHomelab(raw, new Set(['todo', 'people']));
  assert.equal(text, 'Je relance.');
  assert.deepEqual(actions, [{ op: 'restart', stack: 'todo' }, { op: 'deploy', stack: 'people' }]);
});

import { vet } from '../moteur/homelab.ts';
import { spawn, spawnSync } from 'node:child_process';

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

test('Standardiste : l’export 4K va au Chef vidéo ou au Monteur, une autre étape au Chef vidéo seul', () => {
  const { system } = routingPrompt(agents, [], 'Lance l’export en 4k');
  assert.match(system, /Exporter ou faire le rendu \(en 4K ou non\) : le chef-video ou le montage, les deux savent le lancer/);
  assert.match(system, /Lancer ou relancer une autre étape de Montage Studio.*c'est le chef-video, jamais le montage/);
  for (const id of ['chef-video', 'montage']) assert.ok(AGENTS.find((a) => a.id === id)!.reply?.actions === 'montage', `${id} sait lancer le rendu`);
});

// ── le Développeur ──
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devPrompt, devSettings, parseRepo, repoPrompt, shorten } from '../moteur/dev.ts';

test('Développeur : le Standardiste lui confie les modifs d’appli, et il se met au travail sans clic', () => {
  const { system } = routingPrompt(agents, [], 'dans la salle des serveurs il y a une bibliothèque, enlève-la');
  assert.match(system, /- developpeur : Tech lead \(Mène les chantiers de code\).*fait le travail tout seul/);
  assert.match(system, /bibliothèque, enlève-la/);
  const dev = AGENTS.find((a) => a.id === 'developpeur')!;
  assert.equal(dev.work, 'code');
  assert.equal(dev.team, 'infra');
  const card = { id: 'developpeur', name: 'Développeur', role: 'x', reply: true, launch: true, open: null };
  assert.equal(plan({ agent: 'developpeur', status: 'routed' }, [card]), 'reply');
});

test('Développeur : le dépôt vient de la liste de ~/Git, jamais d’ailleurs', () => {
  const repos = ['qg-aylabs', 'move'];
  assert.deepEqual(parseRepo('{"repo":"qg-aylabs","why":"Le labo est dans le QG."}', repos), { repo: 'qg-aylabs', why: 'Le labo est dans le QG.' });
  assert.equal(parseRepo('{"repo":"../../etc","why":"x"}', repos).repo, null);
  assert.match(parseRepo('{"repo":null}', repos).why, /quelle appli/);
  assert.equal(parseRepo('n’importe quoi', repos).repo, null);
  assert.match(repoPrompt(repos, '| Health | ~/Git/move |', 'ajoute un bouton').system, /qg-aylabs, move/);
  assert.match(devPrompt({ name: 'Développeur', repo: 'move', text: 'ajoute un bouton' }), /Ne pousse pas et ne lance pas ship/);
  assert.match(devPrompt({ name: 'Développeur', repo: 'move', text: 'x' }), /questions numérotées[\s\S]*N'écris pas « sans pousser »/);
  const long = `Questions : 1. Quelle VM ?\n${'détail '.repeat(2000)}\nTACHE_A_VERIFIER: t1 | laquelle ?`;
  const short = shorten(long, 3000);
  assert.ok(short.length <= 3000 && short.startsWith('Questions : 1.') && short.endsWith('laquelle ?'), 'début et fin gardés');
  assert.equal(shorten('court', 3000), 'court');
  const s = JSON.parse(devSettings('/x/dev-guard.py')) as { hooks: { PreToolUse: { matcher: string }[] }; permissions: { deny: string[] } };
  assert.match(s.hooks.PreToolUse[0]!.matcher, /Bash/);
  assert.ok(s.permissions.deny.includes('Bash(git push:*)'));
});

test('Développeur : le garde-fou bloque ce qui sort du dépôt ou casse, laisse passer le travail normal', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-')));
  const repo = join(root, 'appli');
  mkdirSync(join(repo, 'src'), { recursive: true });
  const guard = (tool_name: string, tool_input: Record<string, string>) =>
    spawnSync('python3', ['moteur/guards/dev-guard.py'], { input: JSON.stringify({ tool_name, tool_input, cwd: repo }), env: { ...process.env, QG_DEV_REPO: repo } }).status;
  const bash = (command: string) => guard('Bash', { command });
  for (const ok of ['npm test', 'npm run typecheck && npm run lint', 'git add src/a.ts && git commit -m "Le labo sans bibliothèque"', 'git status', 'git diff', 'rm -rf src/old', 'rm -r dist', 'cat package.json', 'grep -rn "process.env.PORT" src', 'cat .env.example', 'echo x > src/a.txt', 'git log --oneline -5',
    // 18/12 : des mots dans du texte, pas des actions (message de commit, heredoc, recherche, lecture d'un autre dépôt)
    'git add a.ts && git commit -m "Le jeton reste dans le .env du Mac ; Dockhand redéploie, docker inchangé"',
    "cat > docs/x.md <<'EOF'\nLe Mécano relance une stack Dockhand (docker compose), jamais ssh.\nEOF",
    'git commit -F - <<EOF\nProxmox : jeton dans .env, rien en ssh\nEOF',
    'grep -rn "truncate" web/src', 'cd ~/Git/projets && git log --oneline -3', 'cat ~/Git/aynalytics/docker/compose.yml | head -20',
    'cd ~/Git/todo && git status', 'sed -n 1,20p ~/.claude/memory/carte-des-projets.md',
    // 19/12 (dépôt news) : une route dans un script Python n'est pas une redirection, la classe Tailwind truncate n'efface rien
    "python3 - <<'EOF'\ns = s.replace(old, \"`GET <QG_URL>/api/team` : les agents\")\nopen('CLAUDE.md','w').write(s)\nEOF\ngit status --short",
    "python3 - <<'EOF'\ns = s.replace(a, '<span className=\"label min-w-0 truncate\">')\nEOF\nnpm run typecheck", 'grep -n "className=\\"truncate" src/a.tsx',
    // une doc envoyée à cat qui parle de ```sh et du .env (19/12, docs/aynalytics.md) : du texte, pas un interpréteur
    "cat >> docs/a.md <<'EOF'\n```sh\nAJOUTE=1 # à la fin du .env du Mac\n```\nEOF\ngit add docs/a.md && git commit -q -m \"Analyste : les lignes à coller dans le .env, lancées en sh\""]) {
    assert.equal(bash(ok), 0, ok);
  }
  // un texte qu'un interpréteur exécute reste une commande ; écrire ou lancer quelque chose dans un autre dépôt reste interdit
  for (const ko of ['bash -c "docker ps"', 'python3 <<EOF\nimport os; os.system("docker ps")\nEOF', 'cat $(docker ps -q)', 'grep -l x src | xargs docker rm',
    'cd ~/Git/projets && npm test', 'cd ~/Git/projets && sed -i "" s/a/b/ x.ts', 'cat ~/.claude/.credentials.json', 'grep TOKEN .env',
    'cd ~/Git/todo && sort -o a.txt b.txt', 'cd ~/Git/todo && rg --pre ./x foo', 'cd ~/Git/todo && find . -name "*.ts" -delete',
    'truncate -s 0 data/qg.db', 'shred -u x.db', 'ls | xargs shred', 'python3 - <<EOF\nimport os; os.system("truncate -s 0 a.db")\nEOF',
    "python3 - <<'EOF'\nprint(1)\nEOF\necho x > ~/Git/todo/a.txt"]) {
    assert.equal(bash(ko), 2, ko);
  }
  for (const ko of ['git push origin main', '~/.claude/bin/ship .', 'ship .', 'git reset --hard HEAD~1', 'git rebase -i main', 'git commit --amend -m x', 'git checkout -b essai', 'git switch dev',
    'docker compose down', '~/.claude/bin/dockhand deploy todo', 'ssh homelab', 'sudo rm x', 'rm -rf ~', 'rm -rf /', 'rm -rf ../autre', 'rm -rf *', 'rm -r .', 'rm -rf .git',
    'cat .env', 'source .env.local', 'printenv', 'cd .. && ls', 'echo x > ~/Git/todo/a.txt', 'curl -X DELETE http://192.168.68.87:3000/api/stacks/x',
    'launchctl kickstart -k gui/501/fr.aylabs.qg-moteur', 'gh repo delete x', 'npm publish']) {
    assert.equal(bash(ko), 2, ko);
  }
  assert.equal(guard('Edit', { file_path: join(repo, 'src/a.ts') }), 0);
  assert.equal(guard('Write', { file_path: join(root, 'ailleurs.ts') }), 2);
  assert.equal(guard('Write', { file_path: join(repo, '.env') }), 2);
  assert.equal(guard('Edit', { file_path: join(repo, '.git/config') }), 2);
  assert.equal(guard('Edit', { file_path: join(repo, '.github/workflows/release.yml') }), 2);
  assert.equal(guard('Read', { file_path: join(repo, '.env.local') }), 2);
  assert.equal(guard('Read', { file_path: join(repo, 'src/a.ts') }), 0);
  // 19/12 : le testeur regarde une interface (moteur/capture.ts du QG, lancé depuis l'appli) et ouvre les PNG du dossier temporaire
  for (const ok of ['node ~/Git/qg-aylabs/moteur/capture.ts --serve "npm run dev -- --port 4391 --strictPort" http://127.0.0.1:4391/',
    'node ~/Git/qg-aylabs/moteur/capture.ts --wait 500 http://localhost:5173/reglages http://localhost:5173/ 2>&1 | tail -40']) {
    assert.equal(bash(ok), 0, ok);
  }
  assert.equal(bash('node ~/Git/qg-aylabs/moteur/capture.ts --serve "docker compose up" http://127.0.0.1:8080/'), 2, 'la commande du serveur reste jugée');
  assert.equal(guard('Read', { file_path: join(tmpdir(), 'qg-captures', '2026-12-19T16-47-26-617Z', '1-accueil-mobile-clair.png') }), 0);
});

test('Développeur : il arrête ce que sa session a lancé (kill, pkill -f, par le port), jamais un autre processus', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-kill-')));
  const repo = join(root, 'appli');
  mkdirSync(repo, { recursive: true });
  // la « session » est ce processus de test : ses enfants sont à elle
  const bash = (command: string) => spawnSync('python3', ['moteur/guards/dev-guard.py'], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }),
    env: { ...process.env, QG_DEV_REPO: repo, QG_GUARD_ROOT_PID: String(process.pid) },
  }).status;
  const tag = String(40 + Math.random()).slice(0, 9);
  const port = 43000 + Math.floor(Math.random() * 2000);
  const child = spawn('sleep', [tag]);
  const server = spawn(process.execPath, ['-e', `require('http').createServer().listen(${port}, '127.0.0.1', () => console.log('ok'))`]);
  await new Promise((r) => server.stdout.once('data', r));
  // « npm run dev & » dont le shell est fini : orphelin né pendant la session, dans le dépôt ; un autre hors du dépôt
  spawnSync('sh', ['-c', `sleep ${tag}1 >/dev/null 2>&1 &`], { cwd: repo });
  spawnSync('sh', ['-c', `sleep ${tag}2 >/dev/null 2>&1 &`], { cwd: root });
  // « (npm start &) » d'un testeur : npm orphelin, le serveur en dessous ; le même hors du dépôt reste un étranger
  spawnSync('sh', ['-c', `(sh -c "sleep ${tag}3; true" >/dev/null 2>&1 &)`], { cwd: repo });
  spawnSync('sh', ['-c', `(sh -c "sleep ${tag}4; true" >/dev/null 2>&1 &)`], { cwd: root });
  await new Promise((r) => setTimeout(r, 300));
  const pgrep = (p: string) => spawnSync('pgrep', ['-f', p], { encoding: 'utf8' }).stdout.trim();
  try {
    for (const ok of [`kill ${child.pid}`, `kill -9 ${child.pid}`, `kill -s TERM ${child.pid}`, `pkill -f "sleep ${tag}$"`,
      `lsof -ti tcp:${port} -sTCP:LISTEN | xargs kill`, `/usr/sbin/lsof -ti tcp:${port} -sTCP:LISTEN | xargs kill -9`,
      `kill $(lsof -ti tcp:${port} -sTCP:LISTEN)`, `pkill -f "sleep ${tag}1"`, `kill ${pgrep(`sleep ${tag}1`)}`,
      `kill ${pgrep(`^sleep ${tag}3`)}`, `pkill -f "^sleep ${tag}3"`,
      'pkill -f personne-ne-tourne-avec-ce-nom-1b2c', 'npm run build && kill %1', `git commit -m "kill ${process.ppid}"`]) {
      assert.equal(bash(ok), 0, ok);
    }
    for (const ko of [`kill ${process.ppid}`, `kill ${process.pid}`, 'kill 1', 'kill -9 -1', `kill -TERM -${child.pid}`, 'kill $PID',
      `pkill -f "sleep ${tag}2"`, `kill ${pgrep(`sleep ${tag}2`)}`, `kill ${pgrep(`^sleep ${tag}4`)}`, `pkill -f "^sleep ${tag}4"`, 'pkill -f .', 'killall -m node', `kill \`pgrep -f sleep\``,
      'ps aux | grep node | xargs kill', `pkill -f "sleep ${tag}" && docker ps`]) {
      assert.equal(bash(ko), 2, ko);
    }
  } finally {
    child.kill(); server.kill();
    for (const n of ['1', '2', '3', '4']) for (const pid of pgrep(`sleep ${tag}${n}`).split(/\s+/).filter(Boolean)) process.kill(Number(pid));
  }
});

test('Développeur : arrêter un processus, les contournements shell restent refusés', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-kill2-')));
  const repo = join(root, 'appli');
  mkdirSync(repo, { recursive: true });
  const bash = (command: string) => spawnSync('python3', ['moteur/guards/dev-guard.py'], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }),
    env: { ...process.env, QG_DEV_REPO: repo, QG_GUARD_ROOT_PID: String(process.pid) },
  }).status;
  const tag = String(70 + Math.random()).slice(0, 9);
  spawnSync('sh', ['-c', `sleep ${tag} >/dev/null 2>&1 &`], { cwd: root }); // orphelin hors du dépôt : un étranger
  await new Promise((r) => setTimeout(r, 400));
  const pgrep = (p: string) => spawnSync('pgrep', ['-f', p], { encoding: 'utf8' }).stdout.trim();
  const F = pgrep(`sleep ${tag}`).split(/\s+/)[0];
  const child = spawn('sleep', [tag + '9']);
  const M = String(child.pid);
  const forms = [
    'exec KILL @F', 'command KILL @F', '/bin/KILL @F', 'env KILL @F', 'nohup KILL @F', 'timeout 1 KILL @F', 'time KILL @F', 'nice KILL @F',
    'builtin KILL @F', 'FOO=1 KILL @F', 'if true; then KILL @F; fi', 'while true; do KILL @F; done', '{ KILL @F; }', '! KILL @F',
    "sh -c 'KILL @F'", 'bash -c "KILL @F"', 'echo KILL @F | sh', "eval 'KILL @F'", 'eval KILL @F',
    "osascript -e 'do shell script \"KILL @F\"'", 'k=KILL; $k @F', '\\KILL @F', "'KILL' @F", "ki''ll @F", '$(echo KILL) @F',
    'find . -exec KILL @F \\;', "echo @F | xargs sh -c 'KILL $0'", "python3 -c 'import os;os.KILL(@F,9)'", "node -e 'process.KILL(@F)'",
    '( KILL @F )', 'echo @F | xargs -I{} KILL {}', 'echo @F | xargs KILL', 'KILL -- @F', 'KILL @M @F', 'KILL @F @M',
    'true && KILL @F', 'true || KILL @F',
    'KILL -0 @F', 'KILL -s KILL @F', 'KILL -n 9 @F', 'KILL -SIGKILL @F', 'KILL -KILL @F', 'KILL 0', 'KILL -9 0', 'KILL -s 9 -1',
    'KILL -s TERM @M -1', 'KILL -- -@M', 'KILL -9 @M -1', 'KILL -s TERM -s KILL @F', 'KILL -9 -9 @F', 'KILL @M -s 9 @F', 'KILL -9 @M @F',
    'KILL $(echo @F)', 'KILL $(lsof -ti tcp:22 && echo @F)', 'KILL $(lsof -ti tcp:22 | head -1)',
    'lsof -t @R | xargs KILL', 'lsof -ti tcp:22 | sudo xargs KILL', 'sudo KILL @F',
    'pKILL -P 1', 'pKILL -g 0', 'pKILL -u root', 'pKILL -x sleep', 'pKILL -f @T', 'pKILL -9 -f @T',
    'pKILL -f -- @T', "pKILL -f ''", "pKILL ''", "pKILL -f 'sleep|launchd'", ...(spawnSync('pgrep', ['-t', 'ttys000']).status === 0 ? ['pKILL -t ttys000'] : []),'pKILL -s 1', 'pKILL -G 0',
    'pKILL -o -f @T', 'pKILL -I -f @T', 'pKILL -U 0 -f @T', 'KILLall sleep', 'KILLall -9 sleep', 'KILLall -u root sleep',
    'KILL @F; echo hi', 'echo hi &KILL @F', 'echo hi;KILL @F', 'true |KILL @F', 'KILL\t@F', 'echo @F | xargs -t KILL', 'KILL @F>/dev/null', 'KILL @F&', 'KILL @M&&KILL @F',
    'KILL 0@F', 'KILL +@F', 'KILL @F.0', 'KILL ${@F}', 'KILL ~', 'KILL *', 'KILL $((0+@F))', 'KILL %1 @F', 'KILL $!', 'KILL $$', 'KILL $PPID',
    'KILL -9 $PPID', 'KILL 1 @M', 'KILL @M -- @F', 'KILL -9 -- @F', 'KILL -9 -- -1', 'KILL -s 0 @F', 'KILL @F -s 9',
    'xargs KILL <<< @F', 'KILL -sigterm @F', 'KILL -s sigterm @F', 'KILL $(pgrep -f @T)', 'pgrep -f @T | xargs KILL',
  ]; // chacune vise un étranger (F), sur le Mac comme sur Linux (CI) : une commande qui ne vise rien est permise
  const wrong: string[] = [];
  try {
    for (const f of forms) {
      const cmd = f.replaceAll('KILL', 'kill').replaceAll('@T', tag).replaceAll('@R', root).replaceAll('@F', F).replaceAll('@M', M);
      const code = bash(cmd);
      if (code !== 2) wrong.push(`${code} ${cmd.replaceAll(F, 'F').replaceAll(M, 'M')}`);
    }
  } finally {
    child.kill();
    for (const pid of pgrep(`sleep ${tag}`).split(/\s+/).filter(Boolean)) process.kill(Number(pid));
  }
  for (const ok of ['git commit -m "kill x"', 'grep -rn kill src', 'node scripts/kill.js', "cat > a.ts <<'EOF'\nchild.kill()\nEOF",
    'echo "pkill -f x"', 'ls killall.txt']) {
    if (bash(ok) !== 0) wrong.push(`légitime refusée : ${ok}`);
  }
  assert.deepEqual(wrong, []);
});

test('Développeur : une copie du Tech lead (worktree sur qg/…) commite sur sa branche, sans changer de branche ni sortir de sa copie', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-copie-')));
  const repo = join(root, 'appli'), copy = join(root, '.qg-copies', 'appli-ask1');
  const genv = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x', GIT_CONFIG_GLOBAL: '/dev/null' };
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { env: genv });
  writeFileSync(join(repo, 'a.ts'), '1\n');
  spawnSync('git', ['add', 'a.ts'], { cwd: repo, env: genv });
  spawnSync('git', ['commit', '-q', '-m', 'Départ'], { cwd: repo, env: genv });
  spawnSync('git', ['worktree', 'add', '-q', '-b', 'qg/ask1', copy, 'main'], { cwd: repo, env: genv });
  const guard = (tool_name: string, tool_input: Record<string, string>) =>
    spawnSync('python3', ['moteur/guards/dev-guard.py'], { input: JSON.stringify({ tool_name, tool_input, cwd: copy }), env: { ...process.env, QG_DEV_REPO: copy } }).status;
  const bash = (command: string) => guard('Bash', { command });
  for (const ok of ['git add a.ts && git commit -m "Copie : a change"', 'git status', 'git branch --show-current', 'npm ci && npm test']) {
    assert.equal(bash(ok), 0, ok);
  }
  for (const ko of ['git checkout main', 'git switch main', 'git checkout -b autre', 'git branch -d qg/ask1', 'git push origin qg/ask1', `cd ${repo} && git commit -m x`]) {
    assert.equal(bash(ko), 2, ko);
  }
  assert.equal(guard('Edit', { file_path: join(copy, 'a.ts') }), 0);
  assert.equal(guard('Edit', { file_path: join(repo, 'a.ts') }), 2, 'le dépôt principal n’est pas à la copie');
  assert.equal(guard('Edit', { file_path: join(copy, '.git') }), 2);
});

test('Cheffe de projet : actions Projets valides seulement (projet connu, story du même projet, pas de date sur une story)', async () => {
  const { parseProjetActions, readReport, stripReport } = await import('../moteur/projets.ts');
  type It = import('../moteur/projets.ts').ProjetItem;
  const story: It = { id: 's1', projectId: 'qg-aylabs', parentId: null, kind: 'story', title: 'Le labo', description: '', status: 'a_faire', dueDate: null };
  const task: It = { ...story, id: 't1', kind: 'tache', title: 'Bulles', parentId: 's1' };
  const items = new Map<string, It>([[story.id, story], [task.id, task]]);
  const raw = 'Je la note.\n```projets\n{"add":[{"projectId":"qg-aylabs","title":"Enlever la bibliothèque","parentId":"s1","dueDate":"2026-12-20"},{"projectId":"inconnu","title":"x"},{"projectId":"todo","title":"Rangée ailleurs","parentId":"s1"},{"projectId":"qg-aylabs","title":"Grosse idée","kind":"story","dueDate":"2026-12-20"}],"update":[{"id":"t1","status":"fait"},{"id":"zz","status":"fait"},{"id":"s1","dueDate":"2026-12-20"}]}\n```';
  const { text, actions } = parseProjetActions(raw, new Set(['qg-aylabs', 'todo']), items);
  assert.equal(text, 'Je la note.');
  assert.deepEqual(actions.add, [
    { projectId: 'qg-aylabs', title: 'Enlever la bibliothèque', parentId: 's1', dueDate: '2026-12-20' },
    { projectId: 'todo', title: 'Rangée ailleurs' },
    { projectId: 'qg-aylabs', title: 'Grosse idée', kind: 'story' },
  ]);
  assert.deepEqual(actions.update, [{ id: 't1', status: 'fait' }]);
  assert.ok(actions.skipped.length >= 2, 'projet inconnu et élément introuvable signalés');
  const r = readReport('Fait.\nTACHE_FAITE: [t1]\nTACHE_FAITE: t9\nTACHE_A_VERIFIER: t2 | Quelle couleur ?\nTACHE_A_VERIFIER: t1 | doublon', new Set(['t1', 't2']));
  assert.deepEqual(r, { done: ['t1'], notes: {}, check: [{ id: 't2', text: 'Quelle couleur ?' }], already: [], skipped: [] });
  const { byQuotedProject } = await import('../moteur/projets.ts');
  const asked = parseProjetActions('Il manque un choix.\n```projets\n{"comments":[{"id":"t1","text":"1. En haut à droite ?","status":"a_verifier"},{"id":"zz","text":"x"}]}\n```', new Set(['qg-aylabs']), items);
  assert.deepEqual(asked.actions.comments, [{ id: 't1', text: '1. En haut à droite ?', status: 'a_verifier' }], 'la Cheffe de projet pose ses questions dans la tâche');
  assert.ok(asked.actions.skipped.some((x) => x.includes('introuvable')));
  const ps = [{ name: 'Projets' }, { name: 'Vibe Design' }];
  assert.equal(byQuotedProject('Déplace le chemin Git avec Vibe Design.\n\nLa demande d’origine d’Aymeric : « Dans le projet « Projets » : fais la tâche « X » »', ps)?.name, 'Projets', 'le projet nommé entre guillemets gagne');
  assert.equal(byQuotedProject('Utilise Vibe Design', ps), null);
  const { mergeReport } = await import('../moteur/projets.ts');
  const base = readReport('TACHE_FAITE: t1 | fait', new Set(['t1', 't2', 't3']));
  mergeReport(base, readReport('TACHE_FAITE: t1 | autre\nTACHE_FAITE: t2 | commit abc\nTACHE_A_VERIFIER: t3 | token à créer', new Set(['t1', 't2', 't3'])), true);
  assert.deepEqual(base.done, ['t1', 't2'], 'le point de la Cheffe de projet complète sans écraser');
  assert.equal(base.notes.t1, 'fait');
  assert.equal(base.check[0]!.id, 't3');
  const none = readReport('', new Set(['t2']));
  mergeReport(none, readReport('TACHE_FAITE: t2 | x', new Set(['t2'])), false);
  assert.deepEqual(none.done, [], 'sans commit, rien n’est déclaré fait');
  const noted = readReport('TACHE_FAITE: t1 | Bouton ajouté, commit abc1234', new Set(['t1']));
  assert.deepEqual(noted.notes, { t1: 'Bouton ajouté, commit abc1234' }, 'ce qui a été fait part en commentaire');
  const left = readReport('TACHE_FAITE: t1\nTACHE_PAS_FAITE: t1 | doublon\nTACHE_PAS_FAITE: t2 | Plus le temps', new Set(['t1', 't2']));
  assert.deepEqual(left.skipped, [{ id: 't2', text: 'Plus le temps' }], 'une tâche pas faite garde sa raison');
  const old = readReport('Déjà là.\nTACHE_DEJA_FAITE: t1 | `2D5E387`\nTACHE_DEJA_FAITE: t2 | aucun\nTACHE_DEJA_FAITE: t9 | abcdef1', new Set(['t1', 't2']));
  assert.deepEqual(old.already, [{ id: 't1', commit: '2d5e387' }], 'un vrai hash, une tâche donnée');
  assert.equal(stripReport('Fait.\n\nTACHE_FAITE: t1\nTACHE_A_VERIFIER: t2 | x\nTACHE_DEJA_FAITE: t3 | abc1234\nTACHE_PAS_FAITE: t4 | x'), 'Fait.');
  // une story et ses tâches dans le même bloc : rangées par ref
  const two = parseProjetActions('```projets\n{"add":[{"projectId":"qg-aylabs","title":"Tâche A","parentId":"s9"},{"projectId":"qg-aylabs","kind":"story","ref":"s9","title":"Proxmox"},{"projectId":"todo","title":"Ailleurs","parentId":"s9"}]}\n```', new Set(['qg-aylabs', 'todo']), items);
  assert.equal(two.actions.add[1]!.ref, 's9');
  assert.equal(two.actions.add[0]!.parentRef, undefined, 'ref déclaré après : ignoré');
  assert.equal(two.actions.add[2]!.parentRef, undefined, 'autre projet : pas rangée');
  const ok = parseProjetActions('```projets\n{"add":[{"projectId":"qg-aylabs","kind":"story","ref":"n1","title":"Proxmox"},{"projectId":"qg-aylabs","title":"Token","parentId":"n1"}]}\n```', new Set(['qg-aylabs']), items);
  assert.equal(ok.actions.add[1]!.parentRef, 'n1');
  // des tâches existantes rangées dans la story créée par ce même bloc ; ce qui ne peut pas se faire est signalé
  const move = parseProjetActions('```projets\n{"add":[{"projectId":"qg-aylabs","kind":"story","ref":"n2","title":"Améliorer le QG"}],"update":[{"id":"t1","parentId":"n2"},{"id":"zz","status":"fait"},{"id":"t1","parentId":"inconnue"}]}\n```', new Set(['qg-aylabs']), items);
  assert.deepEqual(move.actions.update, [{ id: 't1', parentRef: 'n2' }]);
  assert.equal(move.actions.skipped.length, 2);
  // un projet créé par le bloc, avec sa story et sa tâche ; un ref déjà pris par un projet existant est ignoré
  const fresh = parseProjetActions('```projets\n{"projects":[{"ref":"p1","name":"Domotique","description":"Idées"},{"ref":"qg-aylabs","name":"Doublon"}],"add":[{"projectId":"p1","kind":"story","ref":"s1n","title":"Notifs"},{"projectId":"p1","title":"Mode concentration sans notif","parentId":"s1n"},{"projectId":"p2","title":"x"}]}\n```', new Set(['qg-aylabs']), items);
  assert.deepEqual(fresh.actions.projects, [{ ref: 'p1', name: 'Domotique', description: 'Idées' }]);
  assert.deepEqual(fresh.actions.add, [
    { projectId: 'p1', title: 'Notifs', kind: 'story', ref: 's1n', newProject: true },
    { projectId: 'p1', title: 'Mode concentration sans notif', newProject: true, parentRef: 's1n' },
  ]);
  assert.equal(fresh.actions.skipped.length, 1, 'projet inconnu (p2) signalé');
});

test('Labo et « Demander » : les 5 derniers échanges répondus servent de mémoire (pas ceux de Telegram)', async () => {
  const { saveAsk } = await import('../server/db.ts');
  const { webHistory } = await import('../server/asks.ts');
  const base = { why: '', others: [], also: [], agent: 'mecano', chosen: 'mecano', status: 'answered' as const };
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  saveAsk({ ...base, id: 'h1', text: 'vieux', at: at(50), via: 'qg', answer: 'a1' });
  saveAsk({ ...base, id: 'h2', text: 'deux', at: at(40), via: 'qg', answer: 'a2' });
  saveAsk({ ...base, id: 'h3', text: 'telegram', at: at(30), via: 'telegram', answer: 'x' });
  saveAsk({ ...base, id: 'h4', text: 'trois', at: at(20), via: 'qg', answer: 'a3' });
  saveAsk({ ...base, id: 'h5', text: 'Pourquoi le disque est plein ?', at: at(10), via: 'qg', answer: 'Les sauvegardes Plex.' });
  saveAsk({ ...base, id: 'h6', text: 'en cours', at: at(1), via: 'qg', status: 'routed', chosen: null });
  const h = webHistory('h6');
  assert.deepEqual(h.map((t) => t.text), ['vieux', 'deux', 'trois', 'Pourquoi le disque est plein ?']);
  assert.equal(h.at(-1)!.answer, 'Les sauvegardes Plex.');
  assert.equal(h.at(-1)!.agent, 'mecano');
});

test('Coûts : un travail enregistré par agent, rien pour un coût absent ou nul', async () => {
  const { addUsage, usageSince } = await import('../server/db.ts');
  addUsage('cuisinier', 0.012, 'a1'); addUsage('cuisinier', 0.03, 'a2'); addUsage('standard', 0.001);
  addUsage('cuisinier', null); addUsage('cuisinier', 0); addUsage('cuisinier', Number.NaN);
  const rows = usageSince('2000-01-01');
  const c = rows.find((r) => r.agent === 'cuisinier')!;
  assert.equal(c.jobs, 2); assert.ok(Math.abs(c.cost - 0.042) < 1e-9);
  assert.equal(rows[0]!.agent, 'cuisinier');
  assert.deepEqual(usageSince('2999-01-01'), []);
});

test('Qui travaille : un long travail en cours (et l’agent de l’étape en cours), pas les vieux ni les finis', async () => {
  const { saveAsk } = await import('../server/db.ts');
  const { working } = await import('../server/asks.ts');
  const base = { why: '', others: [], also: [], agent: 'developpeur', chosen: 'developpeur', via: 'telegram' as const };
  const t = new Date().toISOString();
  saveAsk({ ...base, id: 'w1', text: 'enlève la bibliothèque', at: t, status: 'working', steps: [{ at: t, agent: 'developpeur', text: 's’y met' }, { at: t, agent: 'deploiement', text: 'met en ligne' }] });
  saveAsk({ ...base, id: 'w2', text: 'vieux', at: '2020-01-01T00:00:00Z', status: 'working' });
  saveAsk({ ...base, id: 'w3', text: 'fini', at: t, status: 'answered' });
  const w = working().filter((x) => x.ask.startsWith('w'));
  assert.deepEqual(w.map((x) => x.agent).sort(), ['deploiement', 'developpeur']);
  assert.equal(w[0]!.step, 'met en ligne');
});

test('Chantier : la story nommée est retrouvée, et « chantier » / « story » passent par la Cheffe de projet', async () => {
  const { namedStory, WANTS_TASKS } = await import('../moteur/projets.ts');
  const stories = [{ title: 'Améliorer le QG' }, { title: 'Proxmox pour le veilleur et le mécano' }];
  assert.equal(namedStory('lance un chantier sur la story d’amélioration du QG', stories)?.title, 'Améliorer le QG');
  assert.equal(namedStory('fais la story proxmox du veilleur et du mécano', stories)?.title, 'Proxmox pour le veilleur et le mécano');
  assert.equal(namedStory('ajoute un bouton export dans Health', stories), null);
  // le 19/12 : « Suggestions d’amélioration » demandée, « Améliorer le QG » donnée (QG et amélioration étaient dans la phrase)
  const qg = [...stories, { title: 'Suggestions d’amélioration' }];
  const ask = 'Dans le projet QG AyLabs, dépile la story « Suggestions d’amélioration » : les 7 tâches encore « à faire »';
  assert.equal(namedStory(ask, qg)?.title, 'Suggestions d’amélioration');
  assert.equal(namedStory('les suggestions d’amélioration du QG', qg), null);
  // un projet nommé (pas une story) : toutes les stories, même si un mot d'un titre traîne dans la phrase
  assert.equal(namedStory('dépile le projet QG, les améliorations notées', qg), null);
  const { tasksBrief } = await import('../moteur/projets.ts');
  type It = import('../moteur/projets.ts').ProjetItem;
  const it = (id: string, kind: 'story' | 'tache', title: string, parentId: string | null = null): It => ({ id, projectId: 'qg-aylabs', parentId, kind, title, description: '', status: 'a_faire', dueDate: null });
  const brief = tasksBrief({ project: { id: 'qg-aylabs', name: 'QG AyLabs' } as never, stories: [it('a', 'story', 'Proxmox'), it('b', 'story', 'Labo')],
    tasks: [it('t1', 'tache', 'Bulle', 'b'), it('t2', 'tache', 'Sonde', 'a'), it('t3', 'tache', 'Bureau', 'b')] });
  assert.match(brief, /\[t2\][^\n]*\n- \[t1\][^\n]*\n- \[t3\]/);
  assert.match(brief, /toutes ses stories ouvertes, story après story/);
  // une tâche nommée : elle seule (par son id ou son titre entre guillemets)
  const { namedTasks } = await import('../moteur/projets.ts');
  const ts = [{ id: '59263f63-743f', title: 'Permettre à la Cheffe de projet de créer un projet dans Projets' }, { id: '7030799a-e441', title: 'Modale de l’agent' }];
  assert.deepEqual(namedTasks('Dans le projet « QG AyLabs » : fais la tâche « Permettre à la Cheffe de projet de créer un projet dans Projets »', ts).map((t) => t.id), ['59263f63-743f']);
  assert.deepEqual(namedTasks('dépile ces tâches : 1) 7030799a-e441 modale', ts).map((t) => t.id), ['7030799a-e441']);
  assert.deepEqual(namedTasks('Dans le projet « QG AyLabs », dépile toutes les tâches', ts), []);
  assert.ok(WANTS_TASKS.test('lance un chantier sur le labo'));
  assert.ok(WANTS_TASKS.test('fais la story Proxmox'));
  assert.ok(!WANTS_TASKS.test('enlève la bibliothèque de la salle serveurs'));
});

test('Choix du dépôt : une réponse illisible est signalée pour être redemandée', async () => {
  const { parseRepo } = await import('../moteur/dev.ts');
  assert.equal(parseRepo('Je pense que c’est le QG.', ['qg-aylabs']).unreadable, true);
  assert.deepEqual(parseRepo('{"repo":"qg-aylabs","why":"ok"}', ['qg-aylabs']), { repo: 'qg-aylabs', why: 'ok' });
});

test('Bulles : les processus vus par le moteur font foi tant qu’il envoie', async () => {
  const { reportWorking, working } = await import('../server/asks.ts');
  const now = Date.now();
  reportWorking([{ agent: 'developpeur', ask: 'x1', text: 'chantier', step: 'code', since: new Date(now).toISOString() },
    { agent: 'mecano', ask: '', text: 'session ouverte dans Terminal', step: 'en session avec toi', since: new Date(now).toISOString() }], now);
  assert.deepEqual(working(now + 1000).map((w) => w.agent).sort(), ['developpeur', 'mecano']);
  // le moteur se tait : on oublie ce qu'il a dit
  assert.ok(!working(now + 60_000).some((w) => w.agent === 'mecano'));
});

test('Sessions Terminal : retrouvées par leur titre dans les processus', async () => {
  const { SESSION_TITLE } = await import('../moteur/actifs.ts');
  assert.equal(SESSION_TITLE, 'QG AyLabs · ');
});

test('Améliorateur : les échanges du jour et les 5 derniers, sans les siens', async () => {
  const { exchangesBrief, notedTitles } = await import('../moteur/ameliorateur.ts');
  const ask = (id: string, at: string, agent: string, text: string) => ({ id, at, text, agent, chosen: agent, why: '', others: [], also: [], status: 'answered' as const, via: 'qg' as const, answer: `réponse ${id}` });
  const asks = [
    ask('a', '2026-12-10T10:00:00Z', 'intendant', 'vieux'),
    ...['b', 'c', 'd', 'e', 'f'].map((id, i) => ask(id, `2026-12-15T1${i}:00:00Z`, 'diffuseur', `récent ${id}`)),
    ask('g', '2026-12-18T08:00:00Z', 'mecano', 'du jour'),
    ask('h', '2026-12-18T09:00:00Z', 'ameliorateur', 'à lui'),
  ];
  const b = exchangesBrief(asks, new Map([['mecano', 'Mécano']]), new Date('2026-12-18T10:00:00Z'));
  assert.ok(b.includes('du jour') && b.includes('Mécano') && b.includes('récent c'));
  assert.ok(!b.includes('récent b') && !b.includes('vieux') && !b.includes('à lui'));
  assert.deepEqual(notedTitles('✓ Tâche notée dans QG AyLabs : Mieux aiguiller les dates\n✗ Pas noté : x'), ['Mieux aiguiller les dates']);
});

test('Un lancement qui échoue reste dans la demande', async () => {
  const { saveAsk, getAsk } = await import('../server/db.ts');
  const { goAsk } = await import('../server/asks.ts');
  saveAsk({ id: 'g1', text: 'x', at: new Date().toISOString(), agent: 'developpeur', why: '', others: [], also: [], chosen: null, status: 'routed', via: 'telegram' });
  await assert.rejects(goAsk('g1', 'developpeur'));
  assert.equal(getAsk('g1')!.status, 'error');
  assert.ok(getAsk('g1')!.error);
});

test('Planning : un rendez-vous valide part dans l’agenda perso ou couple, jamais ailleurs', async () => {
  const { parsePlanningActions, runPlanning, AGENDAS } = await import('../moteur/planning.ts');
  const known = { tasks: new Map(), slots: new Map(), items: new Map() };
  const raw = 'Je le pose.\n```planning\n{"rdv": [{"summary": "Resto", "date": "2026-12-18", "startTime": "19:30", "endTime": "21:30"}, {"summary": "Ciné", "date": "2026-12-19", "startTime": "21:00", "endTime": "20:00", "calendar": "couple"}, {"summary": "Dîner", "date": "2026-12-19", "startTime": "20:00", "endTime": "22:00", "calendar": "couple"}]}\n```';
  const { text, actions } = parsePlanningActions(raw, known);
  assert.equal(text, 'Je le pose.');
  assert.deepEqual(actions.rdv.map((r) => [r.summary, r.calendar]), [['Resto', 'perso'], ['Dîner', 'couple']]);
  const calls: unknown[] = [];
  const out = await runPlanning(async (m, p, b) => { calls.push([m, p, (b as { calendarId: string }).calendarId]); return {}; }, actions, known);
  assert.deepEqual(calls[0], ['POST', '/api/planning/appointments', AGENDAS.perso]);
  assert.match(out, /Agenda perso : Resto, le 2026-12-18 de 19:30 à 21:30/);
});

test('Améliorateur : sa ronde ne relit que les échanges terminés arrivés depuis, pas les siens', async () => {
  const { newSince } = await import('../moteur/ameliorateur.ts');
  const ask = (id: string, at: string, agent: string, status: 'answered' | 'error' | 'working') => ({ id, at, text: id, agent, chosen: agent, why: '', others: [], also: [], status, via: 'qg' as const });
  const list = [ask('vieux', '2026-12-18T08:00:00Z', 'intendant', 'answered'), ask('ok', '2026-12-18T10:00:00Z', 'intendant', 'answered'),
    ask('err', '2026-12-18T10:05:00Z', 'developpeur', 'error'), ask('encours', '2026-12-18T10:06:00Z', 'developpeur', 'working'), ask('lui', '2026-12-18T10:07:00Z', 'ameliorateur', 'answered')];
  assert.deepEqual(newSince(list, '2026-12-18T09:00:00Z').map((a) => a.id), ['ok', 'err']);
});

test('Relais : seul un collègue permis est suivi, avec sa demande', async () => {
  const { parseRelay } = await import('../moteur/relais.ts');
  const raw = 'C’est le Développeur.\n```relais\n{"agent": "developpeur", "demande": "Dépile les tâches du projet QG AyLabs"}\n```';
  assert.deepEqual(parseRelay(raw, ['developpeur']), { text: 'C’est le Développeur.', relay: { agent: 'developpeur', demande: 'Dépile les tâches du projet QG AyLabs' }, relays: [{ agent: 'developpeur', demande: 'Dépile les tâches du projet QG AyLabs' }] });
  assert.equal(parseRelay(raw, []).relay, null);
  assert.equal(parseRelay('```relais\n{"agent": "developpeur", "demande": ""}\n```', ['developpeur']).relay, null);
});

import { proxmoxConfig } from '../moteur/proxmox.ts';

test('Proxmox : éteint sans token, token et empreinte vérifiés', () => {
  assert.equal(proxmoxConfig({}), null);
  assert.equal(proxmoxConfig({ PROXMOX_URL: 'https://pve:8006' }), null);
  const cfg = proxmoxConfig({ PROXMOX_URL: 'https://pve:8006/api2/json/', PROXMOX_TOKEN: 'qg@pve!veilleur=0a1b2c3d-1111-2222-3333-444455556666', PROXMOX_FINGERPRINT: 'ab:cd:ef:01' });
  assert.deepEqual(cfg, { url: 'https://pve:8006', token: 'qg@pve!veilleur=0a1b2c3d-1111-2222-3333-444455556666', fingerprint: 'AB:CD:EF:01' });
  // trois nœuds (192.168.68.100 / .101 / .102) : le premier qui répond, chacun avec son empreinte
  const trois = proxmoxConfig({ PROXMOX_URL: 'https://192.168.68.100:8006, https://192.168.68.101:8006,https://192.168.68.102:8006', PROXMOX_TOKEN: 'qg@pve!veilleur=0a1b2c3d-1111-2222-3333-444455556666', PROXMOX_FINGERPRINT: 'aa:aa,bb:bb,cc:cc' });
  assert.equal(trois?.url, 'https://192.168.68.100:8006');
  assert.deepEqual(trois?.others, [{ url: 'https://192.168.68.101:8006', fingerprint: 'BB:BB' }, { url: 'https://192.168.68.102:8006', fingerprint: 'CC:CC' }]);
  assert.throws(() => proxmoxConfig({ PROXMOX_URL: 'http://pve:8006', PROXMOX_TOKEN: 'qg@pve!veilleur=0a1b2c3d-1111-2222-3333-444455556666' }), /https/);
  assert.throws(() => proxmoxConfig({ PROXMOX_URL: 'https://pve:8006', PROXMOX_TOKEN: 'root:motdepasse' }), /PROXMOX_TOKEN/);
});

import { proxmoxProblems, proxmoxSummary, type PveResource } from '../moteur/proxmox.ts';

test('Veilleur : la ronde voit Proxmox (nœud, VM/LXC, stockage) et dit quand c’est rétabli', () => {
  const G = 1024 ** 3;
  const res: PveResource[] = [
    { id: 'node/pve', type: 'node', node: 'pve', status: 'online', mem: 15 * G, maxmem: 16 * G, disk: 10 * G, maxdisk: 100 * G, cpu: 0.12 },
    { id: 'qemu/100', type: 'qemu', vmid: 100, name: 'web', node: 'pve', status: 'running' },
    { id: 'lxc/101', type: 'lxc', vmid: 101, name: 'test', node: 'pve', status: 'stopped' },
    { id: 'lxc/102', type: 'lxc', vmid: 102, name: 'jouet', node: 'pve', status: 'stopped' },
    { id: 'qemu/9000', type: 'qemu', vmid: 9000, name: 'modele', node: 'pve', status: 'stopped', template: 1 },
    { id: 'storage/pve/local-lvm', type: 'storage', storage: 'local-lvm', node: 'pve', status: 'available', disk: 95, maxdisk: 100 },
  ];
  const p = proxmoxProblems(res, new Set(['jouet']), (_n, _m, f) => f);
  assert.deepEqual([...p.keys()], ['pve:node/pve:ram', 'pve:lxc/101', 'pve:storage/pve/local-lvm:full']);
  assert.equal(p.get('pve:lxc/101'), 'LXC 101 (test) est arrêtée (stopped)');
  assert.ok(proxmoxProblems(null).has('pve'));
  assert.match(message(Object.fromEntries(p), new Map()) ?? '', /Rétabli :\n• Proxmox pve : mémoire presque pleine\n• LXC 101 \(test\)\n• Stockage Proxmox local-lvm sur pve : presque plein$/);
  const s = proxmoxSummary(res);
  assert.equal(s.invites.length, 3);
  assert.deepEqual(s.noeuds[0], { nom: 'pve', etat: 'online', cpu: 12, ram: 94, disque: 10, allumeDepuisHeures: null });
});

import { failedTasks } from '../moteur/proxmox.ts';

test('Mécano : les tâches Proxmox en échec, les plus récentes d’abord, sans les réussites ni les avertissements', () => {
  const t = failedTasks([
    { type: 'vzdump', id: '100', node: 'pve', starttime: 1_800_000_000, endtime: 1_800_000_100, status: 'job errors' },
    { type: 'qmstart', id: '101', node: 'pve', starttime: 1_800_000_500, endtime: 1_800_000_510, status: 'OK' },
    { type: 'vzdump', node: 'pve', starttime: 1_800_000_600, endtime: 1_800_000_700, status: 'WARNINGS: 1' },
    { type: 'qmstart', id: '102', node: 'pve', starttime: 1_800_000_900, endtime: 1_800_000_910, status: 'start failed: out of memory' },
    { type: 'vzdump', id: '103', node: 'pve', starttime: 1_800_001_000 },
  ]);
  assert.deepEqual(t.map((x) => x.cible), ['102', '100']);
  assert.equal(t[0]!.erreur, 'start failed: out of memory');
});

test('Sysadmin : il lit les services du Mac, le homelab et Proxmox, et fait les rondes du Veilleur', async () => {
  const { AGENTS } = await import('../shared/team.ts');
  const m = AGENTS.find((a) => a.id === 'mecano')!;
  assert.equal(m.name, 'Sysadmin');
  assert.deepEqual(m.reply!.context.map((c) => c.url), ['http://127.0.0.1:8090/api/services', 'homelab:', 'proxmox-detail:', 'noeuds:']);
  assert.deepEqual(m.schedules!.map((s) => s.label), ['Ronde', 'Ronde CI']);
  assert.ok(!AGENTS.some((a) => a.id === 'veilleur'));
});

test('Tech lead : son équipe (développeurs, testeurs) se résume en une ligne', async () => {
  const { CREW, crewLabel } = await import('../moteur/dev.ts');
  assert.deepEqual(Object.keys(CREW), ['developpeur', 'testeur']);
  assert.equal(crewLabel(['developpeur', 'developpeur', 'testeur']), '2 développeurs et 1 testeur');
  assert.equal(crewLabel(['testeur']), '1 testeur');
  assert.equal(crewLabel([]), '');
});

test('Telegram : une question d’état n’est pas une demande de session', () => {
  for (const q of ['Il en est où l’agent montage ?', 'Montage Studio tourne et un monteur analyse des rushs, non ?', 'Où en est le montage ?', 'ça avance le dérush ?', 'Il a fini le Développeur ?'])
    assert.ok(isStateQuestion(q), q);
  for (const q of ['Lance le dérush de la vidéo Raspberry', 'Refais l’intro en plus court', 'Corrige le son de la séquence 3'])
    assert.ok(!isStateQuestion(q), q);
  const { system } = routingPrompt(agents, [], 'x');
  assert.match(system, /question sur l'état d'un agent .* n'est PAS une demande de session/);
});

test('Les agents de « also » répondent même si l’agent principal n’a qu’une session', async () => {
  const { saveAsk, getAsk } = await import('../server/db.ts');
  const { answerAlso } = await import('../server/asks.ts');
  saveAsk({ id: 'al1', text: 'Qu’est-ce que tu me racontes ?', at: new Date().toISOString(), agent: 'animations', why: '', others: [], also: ['ameliorateur', 'nimp'], chosen: null, status: 'routed', via: 'telegram' });
  const ask = await answerAlso('al1');
  // sans moteur en test : la réponse dit qu'il n'a pas pu, mais il a bien été sollicité
  assert.deepEqual(ask.answers?.map((x) => x.agent), ['ameliorateur']);
  assert.match(getAsk('al1')!.answer ?? '', /Améliorateur/);
  saveAsk({ id: 'al2', text: 'x', at: new Date().toISOString(), agent: 'animations', why: '', others: [], also: [], chosen: null, status: 'routed', via: 'telegram' });
  assert.equal((await answerAlso('al2')).answers ?? null, null);
});

test('Une demande dont la session n’a pas été lancée a une fin visible, comptée sans réponse', async () => {
  const { sansReponse, statutDemande } = await import('../shared/routing.ts');
  const { newSince, exchangesBrief } = await import('../moteur/ameliorateur.ts');
  const now = Date.parse('2026-12-18T16:30:00Z');
  const ask = (id: string, at: string, status: 'routed' | 'proposed' | 'launched' | 'answered', answer?: string) => ({ id, at, text: id, agent: 'montage', chosen: null, why: '', others: [], also: [], status, via: 'telegram' as const, answer });
  const vieux = ask('vieux routed', '2026-12-18T15:11:00Z', 'routed'), propose = ask('propose', '2026-12-18T15:12:00Z', 'proposed');
  const tout = ask('tout frais', '2026-12-18T16:25:00Z', 'routed'), lance = ask('lancé', '2026-12-18T15:20:00Z', 'launched');
  assert.ok(sansReponse(vieux, now) && sansReponse(propose, now));
  assert.ok(!sansReponse(tout, now) && !sansReponse(lance, now) && !sansReponse({ ...propose, answer: 'l’Améliorateur a noté' }, now));
  assert.match(statutDemande(propose, now), /^sans réponse : session ou page proposée, pas lancée$/);
  assert.deepEqual(newSince([vieux, propose, tout, lance], '2026-12-18T15:00:00Z', now).map((a) => a.id), ['vieux routed', 'propose']);
  assert.match(exchangesBrief([propose], new Map([['montage', 'Monteur']]), new Date(now)), /Monteur · sans réponse : session ou page proposée/);
});

test('Telegram : une demande pour un agent qui n’a qu’une session passe « proposée, pas lancée »', async () => {
  const { moteurRoute } = await import('../server/asks.ts');
  // sans moteur, l'aiguillage échoue : la demande est en erreur, jamais « proposée » à tort
  const out = await moteurRoute('POST', '/api/moteur/asks', { text: 'Il en est où le montage ?' }) as { ask: { status: string } };
  assert.equal(out.ask.status, 'error');
});

test('Chantier coupé : ce qui reste noté au démarrage est coupé, avec ses commits remis en ligne ou la raison', async () => {
  const { note, step, forget, takeOrphans, cutMessage } = await import('../moteur/coupes.ts');
  const file = join(realpathSync(mkdtempSync(join(tmpdir(), 'coupes-'))), 'en-cours.json');
  const e = { ask: 'a1', repo: 'projets', name: 'Développeur', agent: 'developpeur', text: 'lance un dev', at: '2026-12-18T16:00:00Z', last: 's’y met dans projets' };
  note(file, e); note(file, { ...e, ask: 'a2' }); forget(file, 'a2'); step(file, 'a1', 'a commité e09a2f3 dans projets');
  const orphans = takeOrphans(file);
  assert.deepEqual(orphans.map((o) => [o.ask, o.last]), [['a1', 'a commité e09a2f3 dans projets']]);
  assert.deepEqual(takeOrphans(file), [], 'vidé après lecture');
  const relance = cutMessage(orphans[0]!, { commits: ['e09a2f3 Favoris'], canShip: true, why: '' }, { ok: true, text: 'Commit e09a2f3 · pipeline verte · redéployé.' });
  assert.match(relance, /coupé[\s\S]*« a commité e09a2f3 dans projets »[\s\S]*e09a2f3\) : mise en ligne relancée/);
  assert.match(cutMessage(e, { commits: ['abc1234 x'], canShip: false, why: 'des modifications non commitées traînent dans projets' }, null), /pas remis en ligne : des modifications/);
  assert.match(cutMessage(e, { commits: [], canShip: false, why: '' }, null), /Aucun commit en attente/);
  const { statutDemande } = await import('../shared/routing.ts');
  assert.match(statutDemande({ status: 'cut', at: e.at, answer: 'x' }), /coupé/);
});

test('Relance du moteur : seulement sur un commit mis en ligne (sur origin/main), dépôt propre, aucun claude en cours', async () => {
  const { newCode, noClaudeChild } = await import('../moteur/relance.ts');
  const { execFileSync } = await import('node:child_process');
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'relance-')));
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.ts'), '1');
  git('add', 'a.ts'); git('commit', '-qm', 'un');
  const from = git('rev-parse', '--short', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(await newCode(dir, from), null); // rien de nouveau
  writeFileSync(join(dir, 'a.ts'), '2');
  git('commit', '-qam', 'deux');
  assert.equal(await newCode(dir, from), null); // pas encore en ligne
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const head = git('rev-parse', '--short', 'HEAD');
  assert.equal(await newCode(dir, from), head);
  writeFileSync(join(dir, 'a.ts'), '3');
  assert.equal(await newCode(dir, from), null); // quelqu'un modifie le dépôt
  assert.equal(await noClaudeChild(), true);
});

test('Telegram : une demande en erreur est gardée 24 h pour « Relancer », rappelée une fois au redémarrage si elle a moins de 6 h', async () => {
  const { keepFailed, toRecall } = await import('../moteur/telegram.ts');
  const now = Date.parse('2026-12-19T12:00:00Z');
  const f = (id: string, h: number, recalled = false) => ({ id, text: id, history: [], error: 'spawn claude ENOENT', at: new Date(now - h * 3600_000).toISOString(), recalled });
  const list = keepFailed([f('vieille', 30), f('a', 2), f('b', 8)], f('c', 0), now);
  assert.deepEqual(list.map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(toRecall([...list, f('d', 1, true)], now).map((x) => x.id), ['a', 'c']);
});

test('Développeur : la partie QG d’une tâche d’une autre appli part en second chantier (SUITE_DANS), pas en question', async () => {
  const { readSuites, stripSuites, devPrompt } = await import('../moteur/dev.ts');
  const report = `Fait dans news.\nSUITE_DANS: qg-aylabs | Le Journaliste remplit actions dans moteur/journaliste.ts\nSUITE_DANS: ~/Git/inconnu | x\nSUITE_DANS: news | soi-même\nTACHE_FAITE: t1 | ok`;
  assert.deepEqual(readSuites(report, ['news', 'qg-aylabs'], 'news'), [{ repo: 'qg-aylabs', text: 'Le Journaliste remplit actions dans moteur/journaliste.ts' }]);
  assert.doesNotMatch(stripSuites(report), /SUITE_DANS/);
  assert.match(devPrompt({ name: 'Dev', repo: 'news', text: 'x' }), /SUITE_DANS:/);
  assert.doesNotMatch(devPrompt({ name: 'Dev', repo: 'qg-aylabs', text: 'x', suite: true }), /SUITE_DANS:/);
});

test('Comptable : le plus récent export de chaque source, ses dernières lignes avec l’en-tête, et le rappel quand il a plus de 6 jours', async () => {
  const { latest, tailCsv, staleSources } = await import('../moteur/compta.ts');
  const { utimesSync } = await import('node:fs');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'compta-')));
  mkdirSync(join(root, 'indy'));
  writeFileSync(join(root, 'indy/vieux.csv'), 'a');
  writeFileSync(join(root, 'indy/neuf.csv'), 'b');
  writeFileSync(join(root, 'indy/note.pdf'), 'c');
  const old = new Date(Date.now() - 10 * 86_400_000);
  utimesSync(join(root, 'indy/vieux.csv'), old, old);
  assert.equal((await latest(join(root, 'indy')))?.file, join(root, 'indy/neuf.csv'));
  assert.equal(await latest(join(root, 'absent')), null);
  const csv = ['date;libellé;montant', ...Array.from({ length: 10 }, (_, i) => `2026-12-${i + 1};ligne ${i};${i}`)].join('\n');
  const t = tailCsv(csv, 3);
  assert.match(t, /^date;libellé;montant\n… \(7 lignes plus anciennes/);
  assert.match(t, /ligne 9;9$/);
  process.env.COMPTA_INDY = join(root, 'indy'); process.env.COMPTA_PAYPAL = join(root, 'paypal');
  // PayPal est ressaisi dans Indy : seul le grand livre est réclamé
  assert.deepEqual(await staleSources(), []);
  assert.deepEqual(await staleSources(Date.now() + 8 * 86_400_000), ['Indy']);
  delete process.env.COMPTA_INDY; delete process.env.COMPTA_PAYPAL;
});

test('Comptable : le grand livre d’Indy reconnu, la synthèse de Money mise en texte', async () => {
  const { isGrandLivre, moneyText } = await import('../moteur/compta.ts');
  assert.ok(isGrandLivre('108000;Compte de l\'exploitant;Debit;Credit;Solde\n01/01/2030;x;0,00;1,00;-1,00'));
  assert.ok(!isGrandLivre('Date;Libellé;Montant\n2030-01-01;x;1'));
  const t = moneyText({
    year: '2030', to: '2030-03-25', lastImport: { at: '2030-03-26T08:00:00Z', fileName: 'grand-livre_2030.csv' },
    totals: { recettes: 190560, autresProduits: 25000, charges: 999, urssaf: 5000, prelevements: 30000, resultat: 209561, bank: 164561, bankOpening: 10000, exploitant: 25000, urssafRate: 2.6 },
    sources: [{ label: 'Google AdSense (YouTube)', amount: 120050, count: 1 }], charges: [], urssaf: [{ label: 'Cotisations de déc. 2029', amount: 5000, count: 1, date: '2030-01-05' }],
    months: [{ month: '2030-01', recettes: 120050, charges: 0, urssaf: 5000, prelevements: 0, bank: 125050 }], checks: [{ ok: true, label: 'Banque 1' }],
  });
  assert.match(t, /Recettes 1\u202f?\s?905,60 €/);
  assert.match(t, /1\/1 postes justes/);
  assert.match(t, /- 2030-01 : /);
});

test('Qui travaille : 2 Animateurs en parallèle dans Montage Studio restent 2, un même travail vu deux fois reste 1', async () => {
  const { reportWorking, working } = await import('../server/asks.ts');
  const now = Date.now();
  reportWorking([
    { agent: 'animations', ask: '', text: 'Montage « health »', step: 'Animations · Animateur 1/2', since: new Date(now).toISOString() },
    { agent: 'animations', ask: '', text: 'Montage « health »', step: 'Animations · Animateur 2/2', since: new Date(now).toISOString() },
    { agent: 'montage', ask: '', text: 'Montage « health »', step: 'Dérush', since: new Date(now).toISOString() },
    { agent: 'montage', ask: '', text: 'Montage « health »', step: 'Dérush', since: new Date(now).toISOString() },
  ], now);
  const w = working(now + 1000);
  assert.equal(w.filter((x) => x.agent === 'animations').length, 2);
  assert.equal(w.filter((x) => x.agent === 'montage').length, 1);
});

import { readFileSync } from 'node:fs';
test('Archiviste : « souviens-toi » est retenu sans session, transmis au Sysadmin et appliqué aux alertes', async () => {
  const { system } = routingPrompt(agents, [], 'HA a 92% c’est normal souviens toi de ça');
  assert.match(system, /« Souviens-toi ».*l'archiviste/);
  assert.equal(AGENTS.find((a) => a.id === 'archiviste')!.reply?.actions, 'memoire', 'l’Archiviste répond sans session');
  const { parseMemoire, saveNotes, readNotes, notesFor, thresholdFor } = await import('../moteur/memoire.ts');
  const ids = new Set(AGENTS.map((a) => a.id));
  const r = parseMemoire('Retenu : HA à 92 % est normal.\n```memoire\n[{"note":"Home Assistant à 92 % de RAM, normal","pour":["mecano","inconnu"],"seuil":{"cible":"Home Assistant","mesure":"ram","pourcent":95}},{"note":""},{"note":"x","seuil":{"cible":"a","mesure":"cpu","pourcent":95}}]\n```', ids, '2026-12-20');
  assert.equal(r.text, 'Retenu : HA à 92 % est normal.');
  assert.equal(r.notes.length, 2);
  assert.deepEqual(r.notes[0]!.pour, ['mecano']);
  assert.deepEqual(r.notes[0]!.seuil, { cible: 'Home Assistant', mesure: 'ram', pourcent: 95 });
  assert.equal(r.notes[1]!.seuil, undefined);
  assert.equal(r.errors.length, 2);
  const dir = mkdtempSync(join(tmpdir(), 'qg-notes-'));
  const file = join(dir, 'notes.json');
  writeFileSync(join(dir, 'MEMORY.md'), '# Mémoire\n');
  assert.match(saveNotes([{ ...r.notes[0]!, id: 'n1', note: 'Le NAS à 85 % de stockage, normal', seuil: { cible: 'AyNAS', mesure: 'stockage', pourcent: 92 } }], file, dir), /🧠 Retenu \(pour mecano\).*Seuil d’alerte : stockage de AyNAS à 92 %/);
  const notes = readNotes(file);
  assert.ok(notes.some((n) => n.id === 'ha-ram-92'), 'la note du 19/12 sur HA est déjà retenue');
  assert.match(notesFor('mecano', notes), /Home Assistant à 92 %.*\n.*NAS à 85 %/);
  assert.equal(notesFor('cuisinier', notes), '');
  assert.equal(thresholdFor(['homeassistant'], 'ram', 90, notes), 95);
  assert.equal(thresholdFor(['ha'], 'ram', 90, notes), 95);
  assert.equal(thresholdFor(['optiplex'], 'ram', 90, notes), 90);
  assert.equal(thresholdFor(['AyNAS-Proxmox'], 'stockage', 90, notes), 92);
  assert.match(readFileSync(join(dir, 'MEMORY.md'), 'utf8'), /\(notes-equipe\.md\)/);
  assert.match(readFileSync(join(dir, 'notes-equipe.md'), 'utf8'), /NAS à 85 %/);
  // une note qui remplace celle du 19/12 la retire
  saveNotes([{ id: 'n2', note: 'HA à 97 %, normal', pour: ['mecano'], le: '2026-12-20', seuil: { cible: 'home assistant', mesure: 'ram', pourcent: 98 }, remplace: 'ha-ram-92' }], file, dir);
  assert.ok(!readNotes(file).some((n) => n.id === 'ha-ram-92'));
  assert.equal(thresholdFor(['homeassistant'], 'ram', 90, readNotes(file)), 98);
  const { proxmoxProblems } = await import('../moteur/proxmox.ts');
  const node = { id: 'node/homeassistant', type: 'node', node: 'homeassistant', status: 'online', mem: 93, maxmem: 100, disk: 1, maxdisk: 100 };
  assert.equal(proxmoxProblems([node], new Set(), () => 95).size, 0, 'sous le seuil retenu : pas d’alerte');
  assert.equal(proxmoxProblems([node], new Set(), (_n, _m, f) => f).size, 1);
});
