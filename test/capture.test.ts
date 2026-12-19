import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOTS, localUrl, parseArgs, sameServer, shotFile } from '../moteur/capture.ts';

test('captures : seulement le serveur local, en http', () => {
  for (const ok of ['http://127.0.0.1:5173/', 'http://localhost:3000/reglages?x=1', 'http://[::1]:4391/', 'http://LOCALHOST:80']) {
    assert.ok(localUrl(ok), ok);
  }
  for (const ko of ['https://127.0.0.1:5173/', 'http://qg.lefeyer.fr/', 'http://192.168.68.87:3000/', 'http://127.0.0.2/', 'http://localhost.lefeyer.fr/',
    'http://127.0.0.1.nip.io/', 'http://user:pw@localhost/', 'file:///etc/passwd', 'javascript:alert(1)', 'localhost:5173', '127.0.0.1', '', 'http://0.0.0.0:5173/']) {
    assert.equal(localUrl(ko), null, ko);
  }
});

test('captures : lecture des arguments', () => {
  const a = parseArgs(['--serve', 'npm run dev -- --port 4391', 'http://127.0.0.1:4391/', '--wait', '1500', 'http://localhost:4391/labo']);
  assert.equal(a.serve, 'npm run dev -- --port 4391');
  assert.equal(a.wait, 1500);
  assert.deepEqual(a.urls.map((u) => u.href), ['http://127.0.0.1:4391/', 'http://localhost:4391/labo']);
  const b = parseArgs(['--serve=npx vite', '--wait=0', 'http://[::1]:5173']);
  assert.equal(b.serve, 'npx vite');
  assert.equal(b.wait, 0);
  assert.equal(parseArgs(['http://localhost:1/']).serve, null);
  assert.throws(() => parseArgs([]), /aucune adresse/);
  assert.throws(() => parseArgs(['--serve', 'npm run dev']), /aucune adresse/);
  assert.throws(() => parseArgs(['--serve']), /--serve attend une valeur/);
  assert.throws(() => parseArgs(['--wait', 'beaucoup', 'http://localhost/']), /--wait/);
  assert.throws(() => parseArgs(['--wait', '-5', 'http://localhost/']), /--wait/);
  assert.throws(() => parseArgs(['--headed', 'http://localhost/']), /option inconnue/);
  assert.throws(() => parseArgs(['http://localhost/', 'https://qg.lefeyer.fr/']), /adresse refusée : https:\/\/qg\.lefeyer\.fr/);
});

test('captures : 4 vues (ordinateur et mobile, clair et sombre), noms de fichiers lisibles', () => {
  assert.deepEqual(SHOTS.map((s) => `${s.viewport.width}x${s.viewport.height}@${s.deviceScaleFactor} ${s.colorScheme}${s.isMobile ? ' mobile' : ''}`),
    ['1280x800@1 light', '1280x800@1 dark', '375x812@2 light mobile', '375x812@2 dark mobile']);
  assert.equal(shotFile(0, new URL('http://localhost:5173/'), SHOTS[0]!), '1-accueil-ordinateur-clair.png');
  assert.equal(shotFile(1, new URL('http://localhost:5173/Réglages/équipe?onglet=2'), SHOTS[3]!), '2-reglages-equipe-onglet-2-mobile-sombre.png');
  // Vite écoute sur « localhost » (souvent ::1 seul) : la même adresse est essayée sur chaque nom local, la demandée d'abord
  assert.deepEqual(sameServer(new URL('http://127.0.0.1:4391/labo?x=1')).map((u) => u.href),
    ['http://127.0.0.1:4391/labo?x=1', 'http://localhost:4391/labo?x=1', 'http://[::1]:4391/labo?x=1']);
});
