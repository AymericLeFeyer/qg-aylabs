import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSIENT, decide, diff, errorLines, keepReruns, latestByWorkflow, mark, rerunKey, transientCause, type Run } from '../moteur/ci.ts';

const run = (id: number, wf: string, conclusion: string, at: string, branch = 'main'): Run =>
  ({ databaseId: id, workflowName: wf, headBranch: branch, status: 'completed', conclusion, displayTitle: `commit ${id}`, createdAt: at, url: `https://x/${id}` });

test('ronde CI : le dernier run de chaque workflow sur main', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const latest = latestByWorkflow([
    run(1, 'Release', 'failure', '2026-12-19T10:00:00Z'),
    run(2, 'Release', 'success', '2026-12-19T11:00:00Z'),
    run(3, 'Tests', 'failure', '2026-12-19T11:30:00Z', 'feature'),
    run(4, 'Tests', 'cancelled', '2026-12-19T11:40:00Z'),
    run(5, 'Tests', 'failure', '2026-12-19T09:00:00Z'),
    run(6, 'Vieux', 'failure', '2026-11-01T09:00:00Z'),
  ], now);
  assert.deepEqual(latest.map((r) => r.databaseId).sort(), [2, 5]);
});

test('ronde CI : signale une fois, puis le retour au vert', () => {
  const a = diff({}, [{ repo: 'news', run: run(7, 'Release', 'failure', '2026-12-19T10:00:00Z') }]);
  assert.equal(a.broken.length, 1);
  const again = diff(a.now, [{ repo: 'news', run: run(7, 'Release', 'failure', '2026-12-19T10:00:00Z') }]);
  assert.equal(again.broken.length, 0, 'le même run n’est pas resignalé');
  const newer = diff(a.now, [{ repo: 'news', run: run(8, 'Release', 'failure', '2026-12-19T11:00:00Z') }]);
  assert.equal(newer.broken.length, 1, 'un nouvel échec est signalé');
  const ok = diff(a.now, [{ repo: 'news', run: run(9, 'Release', 'success', '2026-12-19T12:00:00Z') }]);
  assert.deepEqual(ok.healed, ['news/Release']);
  assert.deepEqual(ok.now, {});
  const gone = diff(a.now, []);
  assert.deepEqual(gone.now, a.now, 'un dépôt injoignable garde son état');
  const retried = diff(a.now, [{ repo: 'news', run: { ...run(7, 'Release', 'failure', '2026-12-19T10:00:00Z'), attempt: 2 } }]);
  assert.equal(retried.broken.length, 1, 'un run relancé qui échoue encore est signalé');
  assert.equal(diff({ 'news/Release': 7 }, [{ repo: 'news', run: run(7, 'Release', 'failure', '2026-12-19T10:00:00Z') }]).broken.length, 1, 'ancien état numérique : revu une fois');
  assert.equal(mark(run(7, 'R', 'failure', 'x')), '7.1');
  assert.ok(TRANSIENT.test('unexpected status from GET request to https://registry-1.docker.io: 502 Bad Gateway'));
  assert.ok(!TRANSIENT.test("src/app.ts(12,3): error TS2322: Type 'string' is not assignable"));
});

test('ronde CI : le log garde les lignes d’erreur', () => {
  const log = 'build\tstep\t2026-12-19T08:00:20.1Z #5 ERROR: failed to fetch\nbuild\tstep\t2026-12-19T08:00:23.2Z builder removed\nbuild\tstep\t2026-12-19T08:00:23.3Z ##[error]Process completed with exit code 1.';
  assert.equal(errorLines(log), '#5 ERROR: failed to fetch\n##[error]Process completed with exit code 1.');
});

test('ronde CI : une panne passagère de GitHub se relance une fois, sans tâche', () => {
  // 22/12, dépôt aylabs : l'API GitHub ne répondait plus
  const log = 'release\tPublish\t2026-12-22T08:00:20.1Z Pushing image…\nrelease\tPublish\t2026-12-22T08:00:23.2Z No server is currently available to service your request. Sorry about that.\nrelease\tPublish\t2026-12-22T08:00:23.3Z ##[error]Process completed with exit code 1.';
  assert.match(transientCause(log) ?? '', /no server is currently available/i);
  for (const t of ['HTTP 503: Service Unavailable', 'gh: Internal Server Error (HTTP 500)', 'API rate limit exceeded for installation', 'read ECONNRESET', 'Get "https://api.github.com": dial tcp: i/o timeout', 'error: RPC failed; HTTP 504 curl 22'])
    assert.ok(transientCause(t), t);
  assert.equal(transientCause("src/app.ts(12,3): error TS2322: Type 'string' is not assignable\n##[error]Process completed with exit code 2."), null);
  assert.equal(transientCause('', 'Command failed: gh run view 1 --log-failed\nHTTP 502: Bad Gateway'), '502', 'gh lui-même en panne : passager aussi');
  // ce qui suit une vraie panne dans le log (une ligne « timeout » de réglage tout en haut) ne compte pas
  const long = ['x\ty\t2026-12-22T08:00:00Z timeout-minutes: 10', ...Array.from({ length: 60 }, (_, i) => `x\ty\t2026-12-22T08:00:01Z test ${i} ok`), 'x\ty\t2026-12-22T08:00:02Z ##[error]Process completed with exit code 1.'].join('\n');
  assert.equal(transientCause(long), null);

  const r: Run = { databaseId: 42, workflowName: 'Release', headBranch: 'main', status: 'completed', conclusion: 'failure', displayTitle: 'x', createdAt: '2026-12-22T08:00:00Z', url: 'u' };
  assert.deepEqual(decide(r, 'A/aylabs', '503', {}), { action: 'rerun', cause: '503' });
  assert.deepEqual(decide(r, 'A/aylabs', null, {}), { action: 'alert', cause: null, reran: false }, 'vraie erreur : tâche et message');
  const done = { [rerunKey('A/aylabs', r)]: '2026-12-22T08:30:00Z' };
  assert.deepEqual(decide({ ...r, attempt: 2 }, 'A/aylabs', '503', done), { action: 'alert', cause: '503', reran: true }, 'la relance échoue aussi : on alerte');
  assert.deepEqual(decide(r, 'A/aylabs', '503', done), { action: 'alert', cause: '503', reran: true }, 'jamais deux relances du même run');
  assert.equal(decide({ ...r, attempt: 2 }, 'A/aylabs', '503', {}).action, 'alert', 'déjà relancé à la main');
  assert.equal(decide(r, 'A/autre', '503', done).action, 'rerun', 'un autre dépôt, un autre run');
  const now = Date.parse('2026-12-23T00:00:00Z');
  assert.deepEqual(keepReruns({ a: '2026-12-22T00:00:00Z', b: '2026-12-01T00:00:00Z' }, now), { a: '2026-12-22T00:00:00Z' });
});
