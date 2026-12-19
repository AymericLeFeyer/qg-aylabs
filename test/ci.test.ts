import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSIENT, diff, errorLines, latestByWorkflow, mark, type Run } from '../moteur/ci.ts';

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
