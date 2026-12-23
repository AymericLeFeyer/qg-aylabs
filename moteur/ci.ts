// La ronde CI du Veilleur : toutes les 30 minutes, regarde les GitHub Actions de chaque dépôt d'Aymeric dans ~/Git
// (branche main ou master). Quand une pipeline casse : un message Telegram, et une tâche dans le projet de ce dépôt
// (story « Pipelines en échec »), avec le lien et la fin du log. Quand elle repasse au vert : un message « rétabli ».
// Une panne passagère (API GitHub, registre, réseau) : le Sysadmin relance une fois les jobs en échec, sans rien dire ;
// la tâche et le message seulement si la relance échoue aussi.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DONE, addTask, listItems, listProjets, commentItem } from './projets.ts';

const GIT = path.join(os.homedir(), 'Git');
const OWNER = 'AymericLeFeyer';
const STATE = path.join(os.homedir(), 'Library/Caches/qg-aylabs/ci.json');
/** Les runs déjà relancés (slug#id → date) : jamais deux relances pour un même run. */
const RERUNS = path.join(os.homedir(), 'Library/Caches/qg-aylabs/ci-relances.json');
const GH = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'].find((p) => fs.existsSync(p)) ?? 'gh';
const STORY = 'Pipelines en échec';
const MAX_AGE_MS = 7 * 24 * 3600_000;

export interface Run { databaseId: number; attempt?: number; workflowName: string; headBranch: string; status: string; conclusion: string; displayTitle: string; createdAt: string; url: string }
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
export const mark = (r: Run) => `${r.databaseId}.${r.attempt ?? 1}`;
export function diff(before: Record<string, string | number>, latest: { repo: string; run: Run }[]): { broken: { repo: string; run: Run }[]; healed: string[]; now: Record<string, string | number> } {
  const now: Record<string, string | number> = {}, broken: { repo: string; run: Run }[] = [], healed: string[] = [];
  const seen = new Set<string>();
  for (const { repo, run } of latest) {
    const key = `${repo}/${run.workflowName}`;
    seen.add(key);
    if (FAILED.has(run.conclusion)) {
      now[key] = mark(run);
      if (before[key] !== mark(run)) broken.push({ repo, run });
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
const logLines = (out: string) => out.split('\n').map((l) => l.replace(/^[^\t]*\t[^\t]*\t/, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '')).filter((l) => l.trim());
export function errorLines(out: string): string {
  const lines = logLines(out);
  const errors = lines.filter((l) => /##\[error\]|\berror\b|failed|✗|exit code [1-9]/i.test(l));
  return (errors.length ? errors.slice(-20) : lines.slice(-25)).join('\n');
}

/** Une panne passagère (registre, réseau, quota) : relancer suffit, rien à corriger dans le code. */
export const TRANSIENT = /\b50[0234]\b|no server is currently available|internal server error|bad gateway|service unavailable|gateway time-?out|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|could not resolve host|TLS handshake|rate limit|toomanyrequests|connection reset|unexpected EOF|runner .* lost communication/i;

/**
 * La panne passagère d'un run en échec, s'il y en a une : cherchée dans les lignes d'erreur et la fin du log (pas dans
 * tout le log, où un « timeout » de réglage traîne parfois), et dans l'erreur de gh lui-même quand l'API ne répond pas.
 */
export function transientCause(log: string, ghError = ''): string | null {
  const where = [errorLines(log), logLines(log).slice(-40).join('\n'), ghError].join('\n');
  return TRANSIENT.exec(where)?.[0] ?? null;
}

export const rerunKey = (slug: string, run: Run) => `${slug}#${run.databaseId}`;
export type Decision = { action: 'rerun'; cause: string } | { action: 'alert'; cause: string | null; reran: boolean };
/**
 * Relancer ou alerter : une panne passagère sur un run jamais relancé (ni par nous, ni à la main) se relance une fois ;
 * le reste (vraie erreur, relance déjà faite qui échoue encore) devient une tâche et un message.
 */
export function decide(run: Run, slug: string, cause: string | null, reruns: Record<string, string>): Decision {
  const reran = rerunKey(slug, run) in reruns;
  if (cause && !reran && (run.attempt ?? 1) < 2) return { action: 'rerun', cause };
  return { action: 'alert', cause, reran };
}
/** Les relances gardées : 14 jours (un run plus vieux ne revient plus dans la ronde, qui s'arrête à 7). */
export function keepReruns(reruns: Record<string, string>, now = Date.now()): Record<string, string> {
  return Object.fromEntries(Object.entries(reruns).filter(([, at]) => now - Date.parse(at) < 14 * 24 * 3600_000));
}

const QG = (process.env.QG_URL || 'https://qg.lefeyer.fr').replace(/\/$/, '');
/** Le Développeur reçoit la tâche (par le QG : l'échange apparaît dans le labo, la tâche suit ses commentaires). */
async function launchDev(projectName: string, dir: string, slug: string, run: Run): Promise<string> {
  const text = `Dans le projet « ${projectName} », story « ${STORY} » : la pipeline « ${run.workflowName} » du dépôt ${dir} a échoué (${run.url}). `
    + `Lis le log (gh run view ${run.databaseId} -R ${slug} --log-failed), trouve la cause dans le code et corrige-la, puis vérifie comme d'habitude. `
    + `Si la correction demande de toucher aux fichiers .github/workflows ou à un secret, ne le fais pas : explique ce qu'il faut changer dans la tâche.`;
  const res = await fetch(`${QG}/api/agents/developpeur/talk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, mode: 'reply' }), signal: AbortSignal.timeout(150_000) });
  const body = await res.json().catch(() => ({})) as { ask?: { status?: string; error?: string | null; answer?: string | null }; error?: string };
  if (!res.ok) return `le Tech lead n’a pas pu partir (${body.error ?? res.status})`;
  const a = body.ask;
  return a?.status === 'working' ? 'le Tech lead s’y met' : `le Tech lead n’a pas pu partir (${(a?.error ?? a?.answer ?? '?').toString().slice(0, 160)})`;
}

const projectOf = async (dir: string) => (await listProjets()).find((p) => !p.archived && p.folder?.replace(/^~\/Git\//, '') === dir) ?? null;
const titleOf = (wf: string) => `Pipeline « ${wf} » en échec`;

/** Repassée au vert : sa tâche passe « à valider », avec un commentaire. */
async function healTask(dir: string, wf: string): Promise<void> {
  const project = await projectOf(dir);
  if (!project) return;
  const open = (await listItems('status=open')).find((i) => i.projectId === project.id && i.kind === 'tache' && i.title === titleOf(wf));
  if (open && open.status !== 'a_valider' && open.status !== 'fait') await commentItem(open.id, 'Sysadmin', 'La pipeline est repassée au vert.', DONE);
}

/** La tâche dans le projet de ce dépôt (rangée dans la story « Pipelines en échec ») ; un commentaire si elle existe déjà. */
async function noteTask(dir: string, run: Run, log: string): Promise<{ text: string; project: string | null }> {
  const project = await projectOf(dir);
  if (!project) return { text: 'pas de projet dans Projets pour ce dépôt', project: null };
  const title = titleOf(run.workflowName);
  const body = `Le run du ${run.createdAt.slice(0, 16).replace('T', ' ')} (commit « ${run.displayTitle} ») a échoué : ${run.url}${log ? `\n\nFin du log :\n${log.slice(-3000)}` : ''}`;
  const items = await listItems('status=open');
  const mine = items.filter((i) => i.projectId === project.id);
  const open = mine.find((i) => i.kind === 'tache' && i.title === title);
  if (open) { await commentItem(open.id, 'Sysadmin', `Toujours en échec. ${body}`, open.status === 'a_valider' || open.status === 'fait' ? 'a_faire' : undefined); return { text: `commentaire ajouté à la tâche de ${project.name}`, project: project.name }; }
  let story = mine.find((i) => i.kind === 'story' && i.title === STORY);
  story ??= await addTask({ projectId: project.id, kind: 'story', title: STORY, description: 'Les pipelines GitHub Actions cassées, signalées par le Sysadmin.' });
  await addTask({ projectId: project.id, parentId: story.id, title, description: body });
  return { text: `tâche créée dans ${project.name}`, project: project.name };
}

export async function ciRound(send: (text: string) => Promise<unknown>, log: (s: string) => void): Promise<string> {
  const log_ = (s: string) => log(`ronde CI : ${s}`);
  let before: Record<string, string | number> = {};
  try { before = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { /* première ronde */ }
  const all = repos();
  const latest: { repo: string; run: Run }[] = [];
  let unreachable = 0;
  for (const [dir, slug] of all) {
    try {
      const runs = JSON.parse(await gh(['run', 'list', '-R', slug, '--limit', '20', '--json', 'databaseId,attempt,workflowName,headBranch,status,conclusion,displayTitle,createdAt,url'])) as Run[];
      for (const run of latestByWorkflow(runs)) latest.push({ repo: dir, run });
    } catch { unreachable++; }
  }
  const { broken, healed, now } = diff(before, latest);
  let reruns: Record<string, string> = {};
  try { reruns = keepReruns(JSON.parse(fs.readFileSync(RERUNS, 'utf8'))); } catch { /* aucune relance encore */ }
  const lines: string[] = [];
  let rerun = 0;
  for (const { repo, run } of broken) {
    const slug = all.get(repo)!;
    let ghError = '';
    const raw = await gh(['run', 'view', String(run.databaseId), '-R', slug, '--log-failed'], 60_000).catch((e: Error) => { ghError = e.message; return ''; });
    const log = errorLines(raw);
    const head = `• ${repo} : « ${run.workflowName} » a échoué (${run.displayTitle.slice(0, 80)})`;
    const d = decide(run, slug, transientCause(raw, ghError), reruns);
    if (d.action === 'rerun') {
      // panne passagère, premier essai : le Sysadmin relance lui-même les jobs en échec, une seule fois, sans rien dire
      reruns[rerunKey(slug, run)] = new Date().toISOString();
      const ok = await gh(['run', 'rerun', String(run.databaseId), '-R', slug, '--failed']).then(() => true, (e: Error) => { log_(`relance de ${slug} ${run.databaseId} refusée : ${e.message.slice(0, 200)}`); return false; });
      if (ok) {
        log_(`${repo} : « ${run.workflowName} » relancée (souci passager : ${d.cause})`);
        rerun++;
        // pas encore un échec : l'état d'avant reste (pas de faux « rétabli » si la relance passe)
        const key = `${repo}/${run.workflowName}`;
        if (key in before) now[key] = before[key]!; else delete now[key];
        continue;
      }
    }
    const why = d.action === 'rerun' ? ` — souci passager (${d.cause}), relance refusée par GitHub`
      : d.reran ? ` — relancée une fois après un souci passager, échoue encore${d.cause ? ` (${d.cause})` : ''}` : '';
    const task = await noteTask(repo, run, log).catch((e: Error) => ({ text: `tâche pas créée (${e.message})`, project: null }));
    const dev = task.project ? await launchDev(task.project, repo, slug, run).catch((e: Error) => `le Tech lead n’a pas pu partir (${e.message})`) : '';
    lines.push(`${head}${why} — ${[task.text, dev].filter(Boolean).join(', ')}\n  ${run.url}`);
  }
  fs.mkdirSync(path.dirname(RERUNS), { recursive: true });
  fs.writeFileSync(RERUNS, JSON.stringify(reruns));
  for (const k of healed) { const i = k.indexOf('/'); await healTask(k.slice(0, i), k.slice(i + 1)).catch(() => {}); }
  if (lines.length || healed.length) {
    const text = [
      ...(lines.length ? ['❌ Pipeline en échec :', ...lines] : []),
      ...(healed.length ? [`${lines.length ? '\n' : ''}✅ Repassé au vert :`, ...healed.map((k) => `• ${k.replace('/', ' : ')}`)] : []),
    ].join('\n');
    await send(text);
  }
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(now));
  const summary = `${all.size} dépôts, ${latest.length} workflows, ${Object.keys(now).length} en échec, ${broken.length - rerun} nouveau(x), ${rerun ? `${rerun} relancé(s), ` : ''}${healed.length} rétabli(s)${unreachable ? `, ${unreachable} injoignable(s)` : ''}`;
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
