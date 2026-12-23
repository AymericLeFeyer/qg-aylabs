import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Développeur : le garde-fou laisse relancer un run en échec, rien d’autre de gh en écriture', () => {
  const repo = join(realpathSync(mkdtempSync(join(tmpdir(), 'dev-guard-gh-'))), 'appli');
  mkdirSync(repo, { recursive: true });
  const bash = (command: string) => spawnSync('python3', ['moteur/guards/dev-guard.py'], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }), env: { ...process.env, QG_DEV_REPO: repo },
  }).status;
  // 22/12 : panne passagère de l'API GitHub, le Tech lead (ou le Déployeur) relance lui-même
  for (const ok of ['gh run rerun 20412345678 --failed', 'gh run rerun 20412345678 --failed -R AymericLeFeyer/aylabs',
    'gh run rerun -R AymericLeFeyer/aylabs 42 --failed', 'gh run rerun 42 --failed --repo=AymericLeFeyer/aylabs', 'gh run rerun 42 --failed && gh run watch 42',
    'gh run view 42 --log-failed', 'gh run list --limit 5']) {
    assert.equal(bash(ok), 0, ok);
  }
  // sans --failed : un run réussi (une release) serait rejoué
  for (const ko of ['gh run rerun', 'gh run rerun --failed', 'gh run rerun 42', 'gh run rerun 42 --repo=AymericLeFeyer/aylabs', 'gh run rerun 42 --job 7', 'gh run rerun 42 --debug', 'gh run rerun $(gh run list -q x)',
    'gh run cancel 42', 'gh run rerun 42; gh repo delete x', 'gh workflow run release.yml', 'gh api repos/x/y/actions/runs/42/rerun -X POST',
    'gh release create v1', 'gh secret set X']) {
    assert.equal(bash(ko), 2, ko);
  }
});
