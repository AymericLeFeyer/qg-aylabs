import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RepoLocks, addCopy, aheadOf, branchExists, branchOf, copyDir, mergeCopy, removeCopy } from '../moteur/copies.ts';
import { IDENTITY } from '../moteur/dev.ts';

const env = { ...process.env, ...IDENTITY, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
const commit = (cwd: string, file: string, content: string, msg: string) => { writeFileSync(join(cwd, file), content); git(cwd, 'add', file); git(cwd, 'commit', '-q', '-m', msg); };

/** Un dépôt sur main avec un premier commit, et le dossier où ranger ses copies. */
function repo(): { dir: string; copies: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'qg-copies-')));
  const dir = join(root, 'appli');
  execFileSync('git', ['init', '-q', '-b', 'main', dir], { env });
  commit(dir, '.gitignore', 'node_modules\n', 'Départ');
  commit(dir, 'a.txt', 'un\ndeux\ntrois\n', 'Premier fichier');
  return { dir, copies: join(root, '.qg-copies') };
}

test('Copies : la branche d’une copie se fusionne dans main (--no-ff, identité d’Aymeric), puis la copie est rangée', async () => {
  const { dir, copies } = repo();
  const branch = branchOf('ask1'), wt = copyDir(copies, 'appli', 'ask1');
  assert.equal(branch, 'qg/ask1');
  await addCopy(dir, wt, branch);
  assert.equal(git(wt, 'rev-parse', '--abbrev-ref', 'HEAD'), 'qg/ask1');
  commit(wt, 'b.txt', 'nouveau\n', 'La copie ajoute b');
  commit(dir, 'c.txt', 'autre\n', 'Le chantier principal ajoute c'); // main a avancé pendant ce temps
  mkdirSync(join(wt, 'node_modules')); writeFileSync(join(wt, 'node_modules/x.js'), '1'); // ignoré : ne bloque pas le rangement
  assert.deepEqual((await aheadOf(dir, branch)).map((c) => c.split(' ').slice(1).join(' ')), ['La copie ajoute b']);
  const m = await mergeCopy(dir, branch, 'Fusion de la copie du Tech lead : ajoute b', IDENTITY);
  assert.equal(m.status, 'ok');
  assert.equal(git(dir, 'log', '-1', '--format=%s|%an|%P'), `Fusion de la copie du Tech lead : ajoute b|AymericLeFeyer|${git(dir, 'rev-parse', 'HEAD^1')} ${git(dir, 'rev-parse', 'HEAD^2')}`);
  assert.ok(existsSync(join(dir, 'b.txt')) && existsSync(join(dir, 'c.txt')));
  const gone = await removeCopy(dir, wt, branch);
  assert.deepEqual(gone, { removed: true, branchDeleted: true, why: '' });
  assert.ok(!existsSync(wt));
  assert.equal(await branchExists(dir, branch), false);
});

test('Copies : un conflit annule la fusion, main reste comme avant, la branche est gardée', async () => {
  const { dir, copies } = repo();
  const branch = branchOf('ask2'), wt = copyDir(copies, 'appli', 'ask2');
  await addCopy(dir, wt, branch);
  commit(wt, 'a.txt', 'un\nDEUX (copie)\ntrois\n', 'La copie change deux');
  commit(dir, 'a.txt', 'un\nDEUX (main)\ntrois\n', 'Main change deux');
  const before = git(dir, 'rev-parse', 'HEAD');
  const m = await mergeCopy(dir, branch, 'Fusion de la copie du Tech lead : deux', IDENTITY);
  assert.deepEqual(m, { status: 'conflit', files: ['a.txt'] });
  assert.equal(git(dir, 'rev-parse', 'HEAD'), before);
  assert.equal(git(dir, 'status', '--porcelain'), '', 'fusion annulée, rien ne traîne');
  const gone = await removeCopy(dir, wt, branch, { keepBranch: true });
  assert.equal(gone.removed, true);
  assert.equal(await branchExists(dir, branch), true);
  assert.equal((await aheadOf(dir, branch)).length, 1, 'les commits de la copie restent sur sa branche');
  // une branche pas fusionnée ne se supprime pas (git branch -d) : rien ne se perd
  const again = await removeCopy(dir, wt, branch);
  assert.equal(again.branchDeleted, false);
  assert.equal(await branchExists(dir, branch), true);
});

test('Copies : pas de fusion si main n’est pas propre ou pas sur main ; une copie déjà prise échoue', async () => {
  const { dir, copies } = repo();
  const branch = branchOf('ask3'), wt = copyDir(copies, 'appli', 'ask3');
  await addCopy(dir, wt, branch);
  commit(wt, 'b.txt', 'b\n', 'b');
  writeFileSync(join(dir, 'a.txt'), 'quelqu’un y travaille\n');
  const m = await mergeCopy(dir, branch, 'x', IDENTITY);
  assert.equal(m.status, 'refus');
  git(dir, 'checkout', '-q', '--', 'a.txt');
  await assert.rejects(addCopy(dir, wt, branch), /copie de appli impossible/);
  git(dir, 'checkout', '-q', '-b', 'ailleurs');
  const m2 = await mergeCopy(dir, branch, 'x', IDENTITY);
  assert.ok(m2.status === 'refus' && /sur ailleurs, pas main/.test(m2.why));
});

test('Copies : le main d’un dépôt, un seul à la fois, dans l’ordre d’arrivée ; les autres dépôts ne l’attendent pas', async () => {
  const locks = new RepoLocks();
  const seen: string[] = [];
  let inside = 0, most = 0;
  const job = (name: string, ms: number) => async () => {
    inside++; most = Math.max(most, inside); seen.push(`début ${name}`);
    await new Promise((r) => setTimeout(r, ms));
    seen.push(`fin ${name}`); inside--;
    return name;
  };
  assert.equal(locks.tryTake('appli'), true); // le chantier principal tient main
  assert.equal(locks.tryTake('appli'), false);
  const a = locks.run('appli', job('fusion A', 20));
  const b = locks.run('appli', job('fusion B', 5));
  const other = locks.run('autre', async () => 'autre');
  assert.equal(await other, 'autre', 'un autre dépôt passe tout de suite');
  assert.equal(locks.waiting('appli'), 2);
  assert.equal(locks.size, 3);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen, [], 'personne ne fusionne tant que le chantier principal tient main');
  locks.release('appli');
  assert.deepEqual(await Promise.all([a, b]), ['fusion A', 'fusion B']);
  assert.deepEqual(seen, ['début fusion A', 'fin fusion A', 'début fusion B', 'fin fusion B']);
  assert.equal(most, 1);
  assert.equal(locks.size, 0);
  assert.equal(locks.busy('appli'), false);
  // une tâche qui échoue rend quand même la main
  await assert.rejects(locks.run('appli', async () => { throw new Error('raté'); }), /raté/);
  assert.equal(locks.tryTake('appli'), true);
});
