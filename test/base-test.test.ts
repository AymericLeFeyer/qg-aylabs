// Les tests ne touchent jamais la vraie base (data/qg-aylabs.db) : base en mémoire, dossier temporaire, refus sinon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, REAL_DATA_DIR, UNDER_TEST, testDataProblem } from '../server/config.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('sous test : base en mémoire et dossier de données temporaire', () => {
  assert.ok(UNDER_TEST);
  assert.equal(process.env.DB_FILE, ':memory:');
  assert.ok(DATA_DIR.startsWith(fs.realpathSync(os.tmpdir())) || DATA_DIR.startsWith(os.tmpdir()), DATA_DIR);
  assert.notEqual(DATA_DIR, REAL_DATA_DIR);
});

test('testDataProblem : data/ du dépôt refusé sous test, permis hors test', () => {
  const real = '/depot/data';
  assert.match(testDataProblem(true, real, ':memory:', real) ?? '', /vraie base/);
  assert.match(testDataProblem(true, '/depot/data/sous', ':memory:', real) ?? '', /vraie base/);
  assert.match(testDataProblem(true, '/tmp/x', '/depot/data/qg-aylabs.db', real) ?? '', /DB_FILE/);
  assert.equal(testDataProblem(true, '/tmp/x', ':memory:', real), null);
  assert.equal(testDataProblem(true, '/tmp/x', '/tmp/x/base.db', real), null);
  assert.equal(testDataProblem(true, '/depot/database', undefined, real), null, 'un voisin au nom proche n’est pas data/');
  assert.equal(testDataProblem(false, real, undefined, real), null, 'le serveur normal garde data/');
});

test('un test lancé sans dossier temporaire refuse d’ouvrir data/qg-aylabs.db', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_TEST_CONTEXT: 'child-v8' };
  delete env.DATA_DIR;
  delete env.DB_FILE;
  const script = `await import(${JSON.stringify(path.join(root, 'server', 'db.ts'))})`;
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script], { env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /vraie base/);
  const r2 = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script],
    { env: { ...env, DATA_DIR: os.tmpdir(), DB_FILE: path.join(REAL_DATA_DIR, 'qg-aylabs.db') }, encoding: 'utf8' });
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /DB_FILE/);
});
