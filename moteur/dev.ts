// Le Développeur : une demande de modif d'appli, faite seule, de bout en bout, sur le Mac.
//   1. le dépôt : Claude Haiku le choisit parmi ~/Git, d'après la carte des projets (jamais le QG) ;
//   2. le code : Claude Code tourne seul dans ce dépôt (`claude -p`, garde-fou moteur/guards/dev-guard.py),
//      modifie, vérifie, commite sur main ;
//   3. la mise en ligne : le Déployeur lance `~/.claude/bin/ship <dépôt>` (pipeline Release puis Dockhand).
// Chaque étape part au QG (`POST /api/moteur/asks/:id/step`), le compte rendu final aussi, puis sur Telegram.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { conversation } from '../shared/routing.ts';
import { publishCaptures } from './captures.ts';
import { DEFAUT_RULES, LANGUE_RULES } from './projets.ts';
import type { Turn } from '../shared/types.ts';

export const GIT = path.join(os.homedir(), 'Git');
export const CARTE = path.join(os.homedir(), '.claude/memory/carte-des-projets.md');
const SHIP = path.join(os.homedir(), '.claude/bin/ship');
/** L'identité des commits d'Aymeric (jamais l'identité .local du Mac). */
export const IDENTITY = { GIT_AUTHOR_NAME: 'AymericLeFeyer', GIT_AUTHOR_EMAIL: 'lefeyer.aymeric@gmail.com', GIT_COMMITTER_NAME: 'AymericLeFeyer', GIT_COMMITTER_EMAIL: 'lefeyer.aymeric@gmail.com' };
const CODE_MS = 90 * 60_000; // le Tech lead peut faire travailler une équipe (développeurs, testeurs) avant de finir

/**
 * L'équipe du Tech lead : des sous-agents Claude Code qu'il crée lui-même dans sa session (outil Agent), autant qu'il
 * en faut, quand une tâche mérite d'être découpée, testée à part ou revue. Ils travaillent dans le même dépôt, sous le
 * même garde-fou ; seul le Tech lead commite.
 */
export const CREW = {
  developpeur: {
    description: 'Développeur de l’équipe : code une partie bien délimitée d’une tâche (fichiers précisés par le Tech lead).',
    prompt: `Tu es un développeur de l'équipe du Tech lead, dans un dépôt d'Aymeric (~/Git). Fais exactement la partie qu'on te
confie, dans le style du code autour, sans toucher aux autres fichiers (un autre développeur peut y travailler en même
temps). Vérifie ce que tu peux (typecheck, tests du module). Ne commite pas, ne pousse pas : le Tech lead s'en charge.
Le garde-fou refuse une commande : ne le contourne jamais, dis-le. Un serveur ou un processus que tu as lancé, arrête-le
toi-même avant de rendre la main (\`kill <pid>\`, \`pkill -f "<motif>"\` ou par son port) : rien ne reste au Tech lead ni à Aymeric.
Termine par : fichiers modifiés, vérifications, doutes, en français (le Tech lead le reprend pour Aymeric).`,
    tools: ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'MultiEdit'],
    model: 'opus',
  },
  testeur: {
    description: 'Testeur de l’équipe : relit le travail fait, écrit les tests qui manquent, lance toutes les vérifications du projet et dit ce qui casse.',
    prompt: `Tu es le testeur de l'équipe du Tech lead, dans un dépôt d'Aymeric (~/Git). Relis le changement en cours (git diff),
cherche ce qui peut casser (cas limites, régressions, données réelles), écris les tests qui manquent dans les fichiers de
test du projet, puis lance toutes les vérifications du projet (tests, typecheck, lint, build). Ne corrige pas le code de
l'appli toi-même : décris précisément chaque souci (fichier, ligne, comment le reproduire). Ne commite pas.
Un changement d'interface (page, composant, style) : regarde-le pour de vrai avant de dire que ça passe. Lance
\`node ~/Git/qg-aylabs/moteur/capture.ts --serve "<commande du serveur de dev>" <http://127.0.0.1:PORT/la-page>\` :
le script démarre le serveur de dev de l'appli, prend une capture sur ordinateur (1280 px) et sur mobile (375 px), dans
le thème clair et le sombre, puis arrête le serveur. Ouvre chaque capture (Read) et dis ce que tu y vois (mise en page,
débordements, textes coupés, thème). Seulement le serveur local : jamais une adresse en ligne.
Un serveur que tu lances toi-même (hors capture.ts, qui arrête le sien), arrête-le avant de rendre la main :
\`kill <pid>\`, \`pkill -f "<motif>"\` ou \`/usr/sbin/lsof -ti tcp:PORT -sTCP:LISTEN | xargs kill\`, puis vérifie que le port
est libre. Rien ne doit rester au Tech lead ni à Aymeric.
Termine par : ce qui passe, ce qui casse, les tests ajoutés, et pour une interface les chemins des captures, tels que
capture.ts les affiche (chemins complets, un par ligne, sans les déplacer ni les recopier ailleurs) : le moteur les
envoie au QG et les remplace par des liens https://qg.lefeyer.fr/captures/… qu'Aymeric ouvre depuis son téléphone. Ton rapport est en français (le Tech lead le reprend pour Aymeric).`,
    tools: ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep'],
    model: 'sonnet',
  },
} as const;

/** « 2 développeurs et 1 testeur » : l'équipe qui travaille en ce moment pour le Tech lead. */
export function crewLabel(types: string[]): string {
  const n = (t: string) => types.filter((x) => x === t).length;
  const parts = [[n('developpeur'), 'développeur'], [n('testeur'), 'testeur']].filter(([k]) => (k as number) > 0).map(([k, w]) => `${k} ${w}${(k as number) > 1 ? 's' : ''}`);
  return parts.join(' et ');
}
const SHIP_MS = 50 * 60_000;

/** Les dépôts Git de ~/Git. */
export function listRepos(root = GIT): string[] {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && fs.existsSync(path.join(root, d.name, '.git')))
    .map((d) => d.name).sort();
}

/** La consigne pour choisir le dépôt : la carte des projets, la liste, la demande. */
export function repoPrompt(repos: string[], carte: string, text: string, history: Turn[] = []): { system: string; prompt: string } {
  const system = `Tu aides le Développeur du QG AyLabs : il doit modifier une appli d'Aymeric. Chaque appli est un dépôt dans ~/Git.
Le labo, l'organigramme, l'annuaire des agents, le Standardiste, Telegram et le moteur du QG sont tous dans le dépôt qg-aylabs.
Les demandes viennent souvent de l'appli Projets (« Dans le projet « Money » : fais la tâche … ») : le dépôt est celui de
ce projet (Money → money), jamais projets. Le dépôt projets seulement si la demande parle de l'appli Projets elle-même (son code, ses écrans).

Carte des projets :
${carte.slice(0, 8000)}

Dépôts présents dans ~/Git : ${repos.join(', ')}

Choisis LE dépôt où faire la modification demandée. Réponds uniquement par un objet JSON, sans texte autour :
{"repo": "<nom exact d'un dépôt de la liste, ou null si la demande ne dit pas de quelle appli il s'agit>", "why": "<une phrase courte en français, adressée à Aymeric (tu)>"}`;
  const before = history.length ? `Conversation en cours (du plus ancien au plus récent) :\n${conversation(history)}\n\n` : '';
  return { system, prompt: `${before}Demande d'Aymeric :\n${text}` };
}

/** Lit le choix du dépôt ; un nom absent de la liste devient null. */
export function parseRepo(raw: string, repos: string[]): { repo: string | null; why: string; unreadable?: boolean } {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  let v: { repo?: unknown; why?: unknown };
  try { v = JSON.parse(json); } catch { return { repo: null, why: 'Je n’ai pas compris de quelle appli il s’agit.', unreadable: true }; }
  const repo = typeof v.repo === 'string' && repos.includes(v.repo) ? v.repo : null;
  const why = typeof v.why === 'string' ? v.why.trim().slice(0, 300) : '';
  return { repo, why: why || (repo ? '' : 'Je ne vois pas de quelle appli il s’agit : dis-moi laquelle.') };
}

/** Les réglages de la session autonome : le hook du garde-fou, et des refus en double sécurité. */
export function devSettings(hook: string): string {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return JSON.stringify({
    hooks: { PreToolUse: [{ matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit|Read|Grep|Glob', hooks: [{ type: 'command', command: `python3 ${q(hook)}` }] }] },
    permissions: {
      deny: ['Bash(git push:*)', 'Bash(docker:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(sudo:*)', 'Bash(rm -rf /:*)', 'Bash(rm -rf ~:*)',
        'Bash(~/.claude/bin/ship:*)', 'Bash(~/.claude/bin/dockhand:*)', 'Read(**/.env)', 'Read(**/.env.*)', 'Edit(**/.env)', 'Edit(**/.env.*)', 'WebFetch', 'WebSearch'],
    },
  }, null, 2);
}

/** La consigne de la session : sa persona, et le cadre de cette fois. */
export function devPrompt(opts: { name: string; repo: string; text: string; history?: Turn[]; busy?: string[]; suite?: boolean; branch?: string }): string {
  const before = opts.history?.length ? `Ce qu'on s'est dit juste avant (Telegram) :\n${conversation(opts.history)}\n\n` : '';
  return `[QG AyLabs] Le Standardiste t’a transmis une demande d’Aymeric. Tu es ${opts.name}, le Tech lead. Tu mènes le chantier dans ~/Git/${opts.repo} (tu y es), sur ${opts.branch ? `la branche ${opts.branch} (une copie de travail à toi : un autre Tech lead est sur main en même temps ; le moteur fusionnera ta branche dans main quand tu auras fini)` : 'main'}, avec ton équipe si la tâche le mérite.
Fais la modification, vérifie-la, commite tes fichiers sur ${opts.branch ? 'ta branche (ne change pas de branche)' : 'main'}. Ne pousse pas et ne lance pas ship : le Déployeur met en ligne juste après toi.
Termine par ton compte rendu, court (1 500 caractères au plus) : d'abord ce qu'Aymeric doit faire ou trancher (questions numérotées),
s'il y en a ; puis une ligne par chose faite (commit, fichiers, vérification). Les détails vont dans les commits ou la doc.
N'écris pas « sans pousser » ni « pas en ligne » : le Déployeur met en ligne tes commits juste après et le dit lui-même.
${LANGUE_RULES}
${opts.busy?.length ? `\nD'autres agents (Monteur, Animateur…) travaillent en ce moment dans ce dépôt. Ces fichiers sont à eux, en cours : n'y touche pas
et ne les commite pas ; ajoute seulement tes propres fichiers (git add <tes fichiers>, jamais -A ni .) :
${opts.busy.slice(0, 40).map((f) => `- ${f}`).join('\n')}
` : ''}
${opts.suite ? '' : `\n${SUITE_RULES}\n`}
${DEFAUT_RULES}

${before}La demande :
${opts.text.slice(0, 6000)}`;
}

/** La partie d'une demande qui se fait dans un autre dépôt (le QG surtout) : le Développeur la signale, le moteur enchaîne. */
export const SUITE_RULES = `Si la demande a aussi une partie à faire dans un autre dépôt de ~/Git (le QG, ~/Git/qg-aylabs, surtout), ne pose pas la
question « je le fais ? » : fais ta partie ici, commite, puis ajoute à la fin de ton compte rendu une ligne par dépôt (2 au plus) :
SUITE_DANS: <dossier dans ~/Git> | <la consigne complète pour ce dépôt : quoi changer, pourquoi, ce qui est déjà fait ici>
Le moteur y lance un second chantier dans la foulée (commit puis Déployeur). Ne garde une question que pour un vrai choix.`;

export interface Suite { repo: string; text: string }
/** Les suites demandées par le Développeur : dépôts connus, autres que le sien, 2 au plus. */
export function readSuites(report: string, repos: string[], self: string): Suite[] {
  const out: Suite[] = [];
  for (const m of report.matchAll(/^\s*SUITE_DANS\s*:\s*(?:~\/Git\/)?([\w.-]+)\/?\s*\|\s*(.+)$/gim)) {
    const repo = m[1]!, text = m[2]!.trim();
    if (repo !== self && repos.includes(repo) && text && !out.some((x) => x.repo === repo)) out.push({ repo, text: text.slice(0, 3000) });
  }
  return out.slice(0, 2);
}
export const stripSuites = (s: string) => s.replace(/^\s*SUITE_DANS\s*:.*$/gim, '').replace(/\n{3,}/g, '\n\n').trim();

/** Une commande, sa sortie et son code (sans jamais lever). */
function run(cmd: string, args: string[], opts: { cwd: string; ms: number; env?: NodeJS.ProcessEnv }): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...opts.env } });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), opts.ms);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { out += c; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out }); });
  });
}
const git = (cwd: string, ...args: string[]) => new Promise<string>((resolve, reject) =>
  execFile('git', args, { cwd, timeout: 20_000 }, (e, out) => (e ? reject(new Error(`git ${args[0]} : ${e.message}`)) : resolve(String(out).trim()))));

/** Ce qu'on vérifie avant de laisser le Développeur entrer : main, rien qui traîne (quelqu'un d'autre y travaille). */
/** Dépôts où des sessions d'agents travaillent en continu (Montage Studio) : le Développeur y vient quand même, à côté
 *  d'eux, sans toucher à leurs fichiers en cours. Ils n'ont pas de pipeline Release : rien n'y est poussé. */
export const SHARED_REPOS = new Set(['aylabs-remotion']);
const busyFiles = async (cwd: string) => (await git(cwd, 'status', '--porcelain').catch(() => '')).split('\n').filter(Boolean).map((l) => l.slice(3));

export async function precheck(cwd: string): Promise<void> {
  const branch = await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') throw new Error(`${path.basename(cwd)} est sur la branche ${branch}, pas main : je n’y touche pas`);
  const dirty = await git(cwd, 'status', '--porcelain');
  if (dirty && !SHARED_REPOS.has(path.basename(cwd))) throw new Error(`quelqu’un travaille déjà dans ${path.basename(cwd)} (modifications non commitées : ${dirty.split('\n').slice(0, 4).map((l) => l.slice(3)).join(', ')}) : je n’y touche pas pour l’instant`);
}

/** Un texte trop long pour Telegram ou le QG : le début et la fin restent (les questions et les listes de fin ne se perdent pas). */
export function shorten(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.45), cut = '\n\n[…]\n\n';
  return `${s.slice(0, head)}${cut}${s.slice(-(max - head - cut.length))}`;
}

/** La dernière ligne utile d'une sortie (pour un compte rendu court). */
export function tail(out: string, n = 3): string {
  return out.split('\n').map((l) => l.trim()).filter(Boolean).slice(-n).join('\n');
}

export interface DevDeps {
  claude: string;
  hook: string;
  cache: string;
  /** une étape pour le QG (labo, « Demander ») */
  step: (agent: string, text: string) => Promise<void>;
  log: (msg: string) => void;
  /** un sous-agent du Tech lead se met au travail (labo : un personnage de plus) ; `done` quand il a fini */
  crew?: (c: { type: string; what: string }) => { done(): void };
  /** les captures des testeurs citées dans le compte rendu : envoyées au QG, chemins du Mac remplacés par des liens
   *  (par défaut `publishCaptures`, qui ne lève jamais) */
  captures?: (text: string) => Promise<string>;
}

/** `said` : tout ce que le Développeur a écrit pendant le travail (ses lignes TACHE_ peuvent être dans un message d'avant). */
export interface DevResult { text: string; commits: string[]; shipped: 'ok' | 'ko' | 'non'; cost?: number | null; said?: string }

/** Le travail lui-même : Claude Code seul dans le dépôt, puis ship si un commit est sorti. */
/** `cwd` + `branch` : une copie du Tech lead dans un worktree (branche temporaire) ; `noShip` : le moteur fusionne et met en ligne ensuite. */
export async function develop(d: DevDeps, o: { name: string; repo: string; text: string; history?: Turn[]; model: string; suite?: boolean; cwd?: string; branch?: string; noShip?: boolean }): Promise<DevResult> {
  const cwd = o.cwd ?? path.join(GIT, o.repo);
  const start = await git(cwd, 'rev-parse', 'HEAD');
  const busy = SHARED_REPOS.has(o.repo) ? await busyFiles(cwd) : [];
  const stamp = `dev-${o.repo}-${Date.now()}`;
  const settingsFile = path.join(d.cache, `${stamp}.settings.json`);
  fs.writeFileSync(settingsFile, devSettings(d.hook), { mode: 0o600 });
  const persona = fs.readFileSync(path.join(path.dirname(d.hook), '../../agents/developpeur/CLAUDE.md'), 'utf8');
  let cost: number | null = null, said = '', sessionId = '';
  /** Une session du Tech lead : la première, ou la reprise de la même (`--resume`) pour réparer une pipeline rouge. */
  const session = (prompt: string, resume?: string) => new Promise<{ ok: boolean; text: string }>((resolve) => {
    let verified = false;
    const child = spawn(d.claude, ['-p', '--model', o.model, '--output-format', 'stream-json', '--verbose',
      ...(resume ? ['--resume', resume] : []),
      '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
      '--allowedTools', 'Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'MultiEdit', 'TodoWrite', 'Agent',
      '--agents', JSON.stringify(CREW),
      '--settings', settingsFile, '--append-system-prompt', persona], {
      cwd, env: { ...process.env, ...IDENTITY, QG_DEV_REPO: cwd, CLAUDE_CODE_ENTRYPOINT: 'qg-aylabs-developpeur' },
    });
    let buf = '', result = '', err = '';
    const crew = new Map<string, { type: string; what: string; seat?: { done(): void } }>(); // les sous-agents au travail, par appel Agent
    const timer = setTimeout(() => child.kill('SIGTERM'), CODE_MS);
    child.stdout.on('data', (c: Buffer) => {
      buf += c;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        try {
          const ev = JSON.parse(line) as { type?: string; result?: string; total_cost_usd?: number; session_id?: string; parent_tool_use_id?: string | null; message?: { content?: { type: string; id?: string; tool_use_id?: string; name?: string; input?: { command?: string; subagent_type?: string; description?: string } }[] } };
          if (typeof ev.session_id === 'string' && ev.session_id) sessionId = ev.session_id;
          if (ev.type === 'result' && typeof ev.result === 'string') result = ev.result;
          if (ev.type === 'result' && typeof ev.total_cost_usd === 'number') cost = (cost ?? 0) + ev.total_cost_usd; // une reprise compte en plus
          for (const part of ev.message?.content ?? []) {
            // le Tech lead crée un développeur ou un testeur (outil Agent), puis il rend son travail (tool_result)
            if (part.type === 'tool_use' && part.name === 'Agent' && part.id && !ev.parent_tool_use_id) {
              const type = String(part.input?.subagent_type ?? 'aide'), what = String(part.input?.description ?? '').slice(0, 80);
              crew.set(part.id, { type, what, seat: d.crew?.({ type, what }) });
              const who = type === 'testeur' ? 'un testeur' : type === 'developpeur' ? 'un développeur' : `un agent ${type}`;
              void d.step('developpeur', `confie à ${who} : ${what} (équipe : ${crewLabel([...crew.values()].map((c) => c.type))})`);
            }
            if (part.type === 'tool_result' && part.tool_use_id && crew.has(part.tool_use_id)) {
              const c = crew.get(part.tool_use_id)!; crew.delete(part.tool_use_id); c.seat?.done();
              const left = crewLabel([...crew.values()].map((x) => x.type));
              void d.step('developpeur', `${c.type === 'testeur' ? 'le testeur' : c.type === 'developpeur' ? 'un développeur' : c.type} a fini : ${c.what}${left ? ` (encore au travail : ${left})` : ''}`);
            }
            if (ev.type === 'assistant' && part.type === 'text' && typeof (part as { text?: unknown }).text === 'string') said += `${(part as unknown as { text: string }).text}\n`;
            const cmd = part.type === 'tool_use' && part.name === 'Bash' ? String(part.input?.command ?? '') : '';
            if (!verified && /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|typecheck|lint|build|check)\b|\btsc\b|\bpytest\b|\bcargo\s+test\b/.test(cmd)) {
              verified = true;
              void d.step('developpeur', `vérifie (${cmd.split('\n')[0]!.slice(0, 60)})`);
            }
          }
        } catch { /* ligne partielle */ }
      }
    });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, text: e.message }); });
    child.stdin.end(prompt);
    child.on('close', (status) => {
      clearTimeout(timer);
      for (const c of crew.values()) c.seat?.done();
      resolve(result ? { ok: true, text: result.trim() } : { ok: false, text: `Claude Code s’est arrêté (code ${status}) ${tail(err, 2)}`.trim() });
    });
  });
  // les captures citées (chemins du Mac) deviennent des liens du QG, lisibles depuis le téléphone
  const links = (text: string) => (d.captures ?? ((t: string) => publishCaptures(t, { log: d.log })))(text).catch(() => text);
  // les réglages servent aussi aux reprises : supprimés seulement à la toute fin
  try {
    const code = await session(devPrompt({ ...o, busy }));
    code.text = await links(code.text);
    let commits = (await git(cwd, 'log', '--format=%h %s', `${start}..HEAD`).catch(() => '')).split('\n').filter(Boolean);
    // un travail précédent coupé entre son commit et ship (moteur redémarré) : ses commits attendent sur le Mac, on les met en ligne
    if (!commits.length) commits = (await git(cwd, 'log', '--format=%h %s', '@{u}..HEAD').catch(() => '')).split('\n').filter(Boolean);
    if (!commits.length) {
      d.log(`développeur ${o.repo} : aucun commit`);
      return { text: `${code.text}\n\nRien n’a été commité dans ${o.repo} : rien à mettre en ligne.`, commits, shipped: 'non', cost, said };
    }
    await d.step('developpeur', `a commité ${commits.length > 1 ? `${commits.length} commits` : commits[0]!.split(' ')[0]} dans ${o.repo}${o.branch ? ` (branche ${o.branch})` : ''}`);
    if (o.noShip) return { text: code.text, commits, shipped: 'non', cost, said };
    if (!fs.existsSync(path.join(cwd, '.github/workflows/release.yml'))) {
      return { text: `${code.text}\n\nCommité : ${commits.join(' · ')}. Pas de pipeline Release dans ${o.repo} : rien à mettre en ligne, le commit reste sur le Mac.`, commits, shipped: 'non', cost, said };
    }
    const dirty = await git(cwd, 'status', '--porcelain').catch(() => '');
    if (dirty) return { text: `${code.text}\n\nCommité (${commits[0]}), mais des modifications non commitées traînent dans ${o.repo} : pas mis en ligne.`, commits, shipped: 'non', cost, said };

    // pipeline rouge sur ses commits : le Tech lead répare dans la même session, puis le Déployeur relance
    const shipped = await shipAndRepair({
      step: d.step,
      ship: (n) => deploy(d, o.repo, commits, n ? `relance la mise en ligne de ${o.repo} après la réparation (essai ${n}/${REPAIRS})` : undefined),
      failedLog: async (id) => { const r = await run('gh', ['run', 'view', id, '--log-failed'], { cwd, ms: 60_000 }); return r.code === 0 ? r.out : ''; },
      // le compte rendu de la réparation remplace le premier (ses lignes TACHE_ comprises) : `said` repart de zéro
      fix: (prompt) => (sessionId ? (said = '', session(prompt, sessionId)) : Promise.resolve({ ok: false, text: 'Session du Tech lead introuvable : pas de reprise possible.' })),
      head: () => git(cwd, 'rev-parse', 'HEAD'),
      newCommits: async (since) => (await git(cwd, 'log', '--format=%h %s', `${since}..HEAD`).catch(() => '')).split('\n').filter(Boolean),
      dirty: () => git(cwd, 'status', '--porcelain').catch(() => ''),
    });
    if (shipped.tries) d.log(`développeur ${o.repo} : ${shipped.tries} réparation(s) de pipeline, ${shipped.ok ? 'verte' : 'pas en ligne'}`);
    const report = shipped.report === null ? code.text : await links(shipped.report);
    return { text: `${report}\n\n${shipped.text}`, commits: [...commits, ...shipped.commits], shipped: shipped.ok ? 'ok' : 'ko', cost, said };
  } finally { fs.rmSync(settingsFile, { force: true }); }
}

/** Le Déployeur prend la main : ship pousse, attend la pipeline, redéploie si elle est verte. `out` : la sortie de ship. */
export async function deploy(d: Pick<DevDeps, 'step'>, repo: string, commits: string[], label?: string): Promise<{ ok: boolean; text: string; out: string }> {
  const cwd = path.join(GIT, repo);
  await d.step('deploiement', label ?? `met en ligne ${repo} (pipeline Release, puis Dockhand)`);
  const ship = await run(SHIP, [cwd], { cwd, ms: SHIP_MS, env: IDENTITY });
  const ok = ship.code === 0;
  const pipeline = /✓ pipeline verte/.test(ship.out) ? 'pipeline verte' : /✗ pipeline : (\S+)/.exec(ship.out)?.[1] ? `pipeline ${/✗ pipeline : (\S+)/.exec(ship.out)![1]}` : 'pipeline ?';
  const deployed = ok ? 'redéployé sur Dockhand' : 'pas redéployé';
  await d.step('deploiement', ok ? `en ligne : ${pipeline}, ${deployed}` : `échec : ${pipeline}, ${deployed}`);
  const line = `Commit ${commits.map((c) => c.split(' ')[0]).join(', ')} · ${pipeline} · ${deployed}`;
  return { ok, text: `${line}.${ok ? '' : `\n${tail(ship.out, 4)}`}`, out: ship.out };
}

/** Réparations d'une pipeline rouge par le Tech lead, au plus, avant d'abandonner. */
export const REPAIRS = 2;

/** La pipeline a échoué sur le code (conclusion `failure`) : seul cas que le Tech lead peut réparer. Pas un délai dépassé,
 *  une pipeline annulée ou introuvable, ni un redéploiement refusé après une pipeline verte. */
export const pipelineRed = (shipOut: string) => /✗ pipeline : failure(?:\s|$)/.test(shipOut);

/** L'identifiant de la pipeline dans la sortie de ship (ligne `https://github.com/<dépôt>/actions/runs/<id>`). */
export function pipelineRun(shipOut: string): string | null {
  const all = [...shipOut.matchAll(/\/actions\/runs\/(\d+)/g)];
  return all.length ? all[all.length - 1]![1]! : null;
}

/** Le log d'échec à donner au Tech lead : `gh run view --log-failed` (horodatages et couleurs retirés), sa fin seulement
 *  (150 lignes, 12 000 caractères) ; à défaut la fin de la sortie de ship. */
export function pipelineLog(shipOut: string, failed = '', lines = 150, max = 12_000): string {
  const url = /https:\/\/github\.com\/\S+\/actions\/runs\/\d+/.exec(shipOut)?.[0];
  const clean = failed
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/g, '')
    .split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  let log = clean.length ? clean.slice(-lines).join('\n') : tail(shipOut, 20);
  if (log.length > max) log = `[…]\n${log.slice(-max)}`;
  return `${url ? `Pipeline : ${url}\n` : ''}${log || '(pas de log : la sortie de ship ne dit rien de plus)'}`;
}

/** La consigne de reprise : même session, le log d'échec, réparer sans pousser. */
export function retryPrompt(log: string, n: number, max = REPAIRS): string {
  return `[QG AyLabs] La pipeline Release a échoué sur tes commits (réparation ${n}/${max}). Le log d'échec :
\`\`\`
${log}
\`\`\`
Lis ce log, corrige, vérifie (npm test, typecheck… ce que le projet a), puis commite seulement tes fichiers sur la même
branche, dans un nouveau commit (pas d'amend). Ne pousse pas : le Déployeur relance la mise en ligne juste après toi.
Si ça vient d'un workflow ou d'un secret que tu ne peux pas changer, dis-le clairement et ne commite rien.
Termine par ton compte rendu complet (il remplace le précédent), avec à nouveau toutes les lignes TACHE_… de chaque tâche.
${LANGUE_RULES}`;
}

export interface RepairDeps {
  step: (agent: string, text: string) => Promise<void>;
  /** le Déployeur : `n` = 0 la première fois, puis le numéro de la réparation */
  ship: (n: number) => Promise<{ ok: boolean; text: string; out: string }>;
  /** le log `gh run view <id> --log-failed` ('' si introuvable) */
  failedLog: (run: string) => Promise<string>;
  /** la reprise de la session du Tech lead */
  fix: (prompt: string, n: number) => Promise<{ ok: boolean; text: string }>;
  head: () => Promise<string>;
  newCommits: (since: string) => Promise<string[]>;
  dirty: () => Promise<string>;
}

/** Mise en ligne, et tant que la pipeline est rouge sur le code (2 fois au plus) : le Tech lead lit le log, répare et
 *  commite, puis le Déployeur relance. Sans nouveau commit, on s'arrête. `report` : le dernier compte rendu du Tech lead
 *  (null s'il n'a pas eu à réparer) ; `commits` : les commits de réparation. */
export async function shipAndRepair(r: RepairDeps, max = REPAIRS): Promise<{ ok: boolean; text: string; report: string | null; commits: string[]; tries: number }> {
  let s = await r.ship(0);
  const parts = [`Le Déployeur : ${s.text}`], commits: string[] = [];
  let report: string | null = null, tries = 0;
  const end = (why?: string) => ({ ok: s.ok, text: [...parts, ...(why ? [why] : [])].join('\n\n'), report, commits, tries });
  while (!s.ok && pipelineRed(s.out)) {
    if (tries >= max) return end(`La pipeline est toujours rouge après ${max} réparations du Tech lead : pas en ligne, à regarder.`);
    tries++;
    const id = pipelineRun(s.out);
    const log = pipelineLog(s.out, id ? await r.failedLog(id).catch(() => '') : '');
    await r.step('developpeur', `la pipeline est rouge, le Tech lead répare (essai ${tries}/${max})`);
    const before = await r.head();
    const fixed = await r.fix(retryPrompt(log, tries, max), tries);
    if (fixed.ok) report = fixed.text;
    const fresh = await r.newCommits(before).catch(() => [] as string[]);
    if (!fresh.length) {
      return end(`La pipeline est rouge et le Tech lead n’a rien commité pour la réparer (essai ${tries}/${max}) : pas en ligne.${fixed.ok ? '' : ` ${fixed.text}`}`);
    }
    commits.push(...fresh);
    if (await r.dirty()) return end(`Réparation commitée (${fresh[0]}), mais des modifications non commitées traînent : pas remis en ligne.`);
    await r.step('developpeur', `a réparé : ${fresh.length > 1 ? `${fresh.length} commits` : fresh[0]!.split(' ')[0]} (essai ${tries}/${max})`);
    parts.push(`Réparation du Tech lead (essai ${tries}/${max}) : ${fresh.join(' · ')}.`);
    s = await r.ship(tries);
    parts.push(`Le Déployeur : ${s.text}`);
  }
  return end();
}

/** Un chantier coupé (moteur redémarré pendant le travail) : ses commits pas encore en ligne, et s'ils peuvent l'être. */
export async function leftovers(repo: string): Promise<{ commits: string[]; canShip: boolean; why: string }> {
  const cwd = path.join(GIT, repo);
  const commits = (await git(cwd, 'log', '--format=%h %s', '@{u}..HEAD').catch(() => '')).split('\n').filter(Boolean);
  if (!commits.length) return { commits, canShip: false, why: 'aucun commit en attente' };
  const branch = await git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => '?');
  if (branch !== 'main') return { commits, canShip: false, why: `${repo} est sur ${branch}` };
  if (await git(cwd, 'status', '--porcelain').catch(() => 'x')) return { commits, canShip: false, why: `des modifications non commitées traînent dans ${repo}` };
  if (!fs.existsSync(path.join(cwd, '.github/workflows/release.yml'))) return { commits, canShip: false, why: `pas de pipeline Release dans ${repo}` };
  return { commits, canShip: true, why: '' };
}
