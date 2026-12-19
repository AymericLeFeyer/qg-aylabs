// Les copies du Tech lead : une deuxième demande dans un dépôt déjà occupé part tout de suite dans une copie de travail
// (`git worktree add -b qg/<demande>`), hors de ~/Git/<dépôt>. Quand elle a fini, le moteur fusionne sa branche dans main
// comme un humain (`git merge --no-ff`), une fusion à la fois par dépôt, et seulement quand le main du dépôt est libre
// (chantier principal fini, son ship aussi). Conflit : fusion annulée, branche gardée, Aymeric tranche.
// Tout prend le dossier en paramètre : testé sur de vrais dépôts temporaires (test/copies.test.ts).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Une commande git, son code et sa sortie (sans jamais lever). */
export function gitIn(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => execFile('git', args, { cwd, timeout: 60_000, env: { ...process.env, ...env } }, (e, out, err) =>
    resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: `${String(out)}${String(err)}`.trim() })));
}
const last = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean).slice(-2).join(' ').slice(0, 300);

/** La branche d'une copie, et son dossier (hors du dépôt : `listRepos` ignore les dossiers en point). */
export const branchOf = (ask: string) => `qg/${ask}`;
export const copyDir = (root: string, repo: string, ask: string) => path.join(root, `${repo}-${ask}`);

/** Crée la copie : une branche neuve partie de `base` (main), dans son propre dossier. */
export async function addCopy(repoDir: string, dir: string, branch: string, base = 'main'): Promise<void> {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const r = await gitIn(repoDir, ['worktree', 'add', '-b', branch, dir, base]);
  if (r.code) throw new Error(`copie de ${path.basename(repoDir)} impossible (${last(r.out)})`);
}

export const branchExists = async (repoDir: string, branch: string) =>
  (await gitIn(repoDir, ['rev-parse', '-q', '--verify', `refs/heads/${branch}`])).code === 0;

/** Les commits de la copie qui ne sont pas encore dans `base`. */
export async function aheadOf(repoDir: string, branch: string, base = 'main'): Promise<string[]> {
  const r = await gitIn(repoDir, ['log', '--format=%h %s', `${base}..${branch}`]);
  return r.code ? [] : r.out.split('\n').filter(Boolean);
}

/**
 * Retire la copie : son dossier (jamais de force : s'il reste des fichiers non commités, il reste, et on le dit), puis
 * sa branche si `keepBranch` est faux (`git branch -d` : refusée si elle n'est pas fusionnée, rien ne se perd).
 */
export async function removeCopy(repoDir: string, dir: string, branch: string, o: { keepBranch?: boolean } = {}): Promise<{ removed: boolean; branchDeleted: boolean; why: string }> {
  let removed = true, why = '';
  if (fs.existsSync(dir)) {
    const r = await gitIn(repoDir, ['worktree', 'remove', dir]);
    if (r.code) { removed = false; why = `dossier ${dir} gardé (${last(r.out)})`; }
  } else await gitIn(repoDir, ['worktree', 'prune']);
  let branchDeleted = false;
  if (!o.keepBranch && removed) {
    const r = await gitIn(repoDir, ['branch', '-d', branch]);
    branchDeleted = r.code === 0;
    if (!branchDeleted) why = `branche ${branch} gardée (${last(r.out)})`;
  }
  return { removed, branchDeleted, why };
}

export type Merge = { status: 'ok'; sha: string } | { status: 'conflit'; files: string[] } | { status: 'refus'; why: string };

/**
 * Fusionne la branche d'une copie dans main, dans le dossier principal du dépôt : il doit être sur main et propre
 * (`shared` : un dépôt où d'autres agents ont des fichiers en cours, git refuse seul s'ils sont touchés).
 * Conflit → `git merge --abort` : main reste comme avant, la branche reste.
 */
export async function mergeCopy(repoDir: string, branch: string, message: string, env: NodeJS.ProcessEnv, o: { shared?: boolean } = {}): Promise<Merge> {
  const name = path.basename(repoDir);
  const head = await gitIn(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (head.code || head.out !== 'main') return { status: 'refus', why: `${name} est sur ${head.out || '?'}, pas main` };
  if (!o.shared) {
    const dirty = await gitIn(repoDir, ['status', '--porcelain', '--untracked-files=no']);
    if (dirty.code || dirty.out) return { status: 'refus', why: `des modifications non commitées traînent dans ${name}` };
  }
  const r = await gitIn(repoDir, ['merge', '--no-ff', '-m', message, branch], env);
  if (!r.code) return { status: 'ok', sha: (await gitIn(repoDir, ['rev-parse', '--short', 'HEAD'])).out };
  const merging = (await gitIn(repoDir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).code === 0;
  if (!merging) return { status: 'refus', why: `git merge a refusé (${last(r.out)})` }; // rien n'a commencé (fichiers non suivis écrasés…)
  const files = (await gitIn(repoDir, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
  await gitIn(repoDir, ['merge', '--abort']);
  return { status: 'conflit', files };
}

/**
 * Le main de chaque dépôt, un seul à la fois : le chantier principal le garde jusqu'à la fin de son ship, chaque fusion
 * de copie (et son ship) aussi. Les autres attendent leur tour, dans l'ordre d'arrivée.
 */
export class RepoLocks {
  private held = new Set<string>();
  private queue = new Map<string, (() => void)[]>();
  /** Pris tout de suite si libre. */
  tryTake(key: string): boolean {
    if (this.held.has(key)) return false;
    this.held.add(key);
    return true;
  }
  /** Attend son tour. */
  take(key: string): Promise<void> {
    if (this.tryTake(key)) return Promise.resolve();
    return new Promise((resolve) => { const q = this.queue.get(key) ?? []; q.push(resolve); this.queue.set(key, q); });
  }
  /** Rend la main : le suivant de la file la prend aussitôt (le dépôt reste tenu). */
  release(key: string): void {
    const next = this.queue.get(key)?.shift();
    if (!this.queue.get(key)?.length) this.queue.delete(key);
    if (next) next(); else this.held.delete(key);
  }
  busy(key: string): boolean { return this.held.has(key); }
  waiting(key: string): number { return this.queue.get(key)?.length ?? 0; }
  /** Dépôts tenus + travaux en file : 0 = rien ne tourne ni n'attend. */
  get size(): number { return this.held.size + [...this.queue.values()].reduce((n, q) => n + q.length, 0); }
  /** `fn` quand vient son tour, puis la main passe au suivant (même si `fn` échoue). */
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    await this.take(key);
    try { return await fn(); } finally { this.release(key); }
  }
}
