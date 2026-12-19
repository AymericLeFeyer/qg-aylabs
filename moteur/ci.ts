// La ronde CI du Veilleur : toutes les 30 minutes, regarde les GitHub Actions de chaque dépôt d'Aymeric dans ~/Git
// (branche main ou master). Quand une pipeline casse : un message Telegram, et une tâche dans le projet de ce dépôt
// (story « Pipelines en échec »), avec le lien et la fin du log. Quand elle repasse au vert : un message « rétabli ».
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addTask, listItems, listProjets, commentItem } from './projets.ts';

const GIT = path.join(os.homedir(), 'Git');
const OWNER = 'AymericLeFeyer';
const STATE = path.join(os.homedir(), 'Library/Caches/qg-aylabs/ci.json');
const GH = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'].find((p) => fs.existsSync(p)) ?? 'gh';
const STORY = 'Pipelines en échec';
const MAX_AGE_MS = 7 * 24 * 3600_000;

export interface Run { databaseId: number; workflowName: string; headBranch: string; status: string; conclusion: string; displayTitle: string; createdAt: string; url: string }
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

/** Le dernier run terminé de chaque workflow sur la branche principale (les autres branches ne comptent pas). */
export function latestByWorkflow(runs: Run[], now = Date.now()): Run[] {
  const out = new Map<string, Run>();
  for (const r of [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (r.status !== 'completed' || !['main', 'master'].includes(r.headBranch)) continue;
    if (r.conclusion === 'cancelled' || r.conclusion === 'skipped') continue;
    if (now - Date.parse(r.createdAt) > MAX_AGE_MS) continue;
    if (!out.has(r.workflowName)) out.set(r.workflowName, r);
  }
  return [...out.values()];
}

/** Ce qui vient de casser et ce qui vient de repasser au vert, d'après l'état précédent (clé dépôt/workflow → run en échec). */
export function diff(before: Record<string, number>, latest: { repo: string; run: Run }[]): { broken: { repo: string; run: Run }[]; healed: string[]; now: Record<string, number> } {
  const now: Record<string, number> = {}, broken: { repo: string; run: Run }[] = [], healed: string[] = [];
  const seen = new Set<string>();
  for (const { repo, run } of latest) {
    const key = `${repo}/${run.workflowName}`;
    seen.add(key);
    if (FAILED.has(run.conclusion)) {
      now[key] = run.databaseId;
      if (before[key] !== run.databaseId) broken.push({ repo, run });
    } else if (key in before) healed.push(key);
  }
  // un workflow qu'on ne voit plus (dépôt injoignable, run trop vieux) garde son état : pas de faux « rétabli »
  for (const [k, v] of Object.entries(before)) if (!seen.has(k)) now[k] = v;
  return { broken, healed, now };
}

const gh = (args: string[], ms = 30_000) => new Promise<string>((resolve, reject) =>
  execFile(GH, args, { timeout: ms, maxBuffer: 8 << 20 }, (e, out) => (e ? reject(e) : resolve(out))));

/** Les dépôts de ~/Git dont l'origine est un dépôt GitHub d'Aymeric : dossier → owner/nom. */
function repos(): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of fs.readdirSync(GIT)) {
    try {
      const cfg = fs.readFileSync(path.join(GIT, d, '.git/config'), 'utf8');
      const m = /url\s*=\s*.*github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\s*$/m.exec(cfg);
      if (m && m[1] === OWNER) out.set(d, `${m[1]}/${m[2]}`);
    } catch { /* pas un dépôt */ }
  }
  return out;
}

/** Les lignes utiles d'un log en échec : celles qui parlent d'erreur (les 20 dernières), sinon la fin du log. */
export function errorLines(out: string): string {
  const lines = out.split('\n').map((l) => l.replace(/^[^\t]*\t[^\t]*\t/, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '')).filter((l) => l.trim());
  const errors = lines.filter((l) => /##\[error\]|\berror\b|failed|✗|exit code [1-9]/i.test(l));
  return (errors.length ? errors.slice(-20) : lines.slice(-25)).join('\n');
}

/** La tâche dans le projet de ce dépôt (rangée dans la story « Pipelines en échec ») ; un commentaire si elle existe déjà. */
async function noteTask(dir: string, slug: string, run: Run): Promise<string> {
  const project = (await listProjets()).find((p) => !p.archived && p.folder?.replace(/^~\/Git\//, '') === dir);
  if (!project) return 'pas de projet dans Projets pour ce dépôt';
  const log = await gh(['run', 'view', String(run.databaseId), '-R', slug, '--log-failed'], 60_000)
    .then(errorLines, () => '');
  const title = `Pipeline « ${run.workflowName} » en échec`;
  const body = `Le run du ${run.createdAt.slice(0, 16).replace('T', ' ')} (commit « ${run.displayTitle} ») a échoué : ${run.url}${log ? `\n\nFin du log :\n${log.slice(-3000)}` : ''}`;
  const items = await listItems('status=open');
  const mine = items.filter((i) => i.projectId === project.id);
  const open = mine.find((i) => i.kind === 'tache' && i.title === title);
  if (open) { await commentItem(open.id, 'Veilleur', `Toujours en échec. ${body}`); return `commentaire ajouté à la tâche de ${project.name}`; }
  let story = mine.find((i) => i.kind === 'story' && i.title === STORY);
  story ??= await addTask({ projectId: project.id, kind: 'story', title: STORY, description: 'Les pipelines GitHub Actions cassées, signalées par le Veilleur.' });
  await addTask({ projectId: project.id, parentId: story.id, title, description: body });
  return `tâche créée dans ${project.name}`;
}

export async function ciRound(send: (text: string) => Promise<unknown>, log: (s: string) => void): Promise<string> {
  let before: Record<string, number> = {};
  try { before = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { /* première ronde */ }
  const all = repos();
  const latest: { repo: string; run: Run }[] = [];
  let unreachable = 0;
  for (const [dir, slug] of all) {
    try {
      const runs = JSON.parse(await gh(['run', 'list', '-R', slug, '--limit', '20', '--json', 'databaseId,workflowName,headBranch,status,conclusion,displayTitle,createdAt,url'])) as Run[];
      for (const run of latestByWorkflow(runs)) latest.push({ repo: dir, run });
    } catch { unreachable++; }
  }
  const { broken, healed, now } = diff(before, latest);
  const lines: string[] = [];
  for (const { repo, run } of broken) {
    const task = await noteTask(repo, all.get(repo)!, run).catch((e: Error) => `tâche pas créée (${e.message})`);
    lines.push(`• ${repo} : « ${run.workflowName} » a échoué (${run.displayTitle.slice(0, 80)}) — ${task}\n  ${run.url}`);
  }
  if (lines.length || healed.length) {
    const text = [
      ...(lines.length ? ['❌ Pipeline en échec :', ...lines] : []),
      ...(healed.length ? [`${lines.length ? '\n' : ''}✅ Repassé au vert :`, ...healed.map((k) => `• ${k.replace('/', ' : ')}`)] : []),
    ].join('\n');
    await send(text);
  }
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(now));
  const summary = `${all.size} dépôts, ${latest.length} workflows, ${Object.keys(now).length} en échec, ${broken.length} nouveau(x), ${healed.length} rétabli(s)${unreachable ? `, ${unreachable} injoignable(s)` : ''}`;
  log(`ronde CI : ${summary}`);
  return summary;
}

export function startCi(send: (text: string) => Promise<unknown>, log: (s: string) => void, everyMs = 30 * 60_000): () => Promise<string> {
  let busy = false;
  const run = async () => {
    if (busy) return 'ronde CI déjà en cours';
    busy = true;
    try { return await ciRound(send, log); } catch (e) { log(`ronde CI : ${(e as Error).message}`); return (e as Error).message; } finally { busy = false; }
  };
  setTimeout(run, 60_000);
  setInterval(run, everyMs);
  return run;
}
