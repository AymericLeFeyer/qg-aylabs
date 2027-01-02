import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { findCaptures, localShots, publishCaptures, rewriteCaptures, validFile, validLot } from '../moteur/captures.ts';
import { isPng, purgeCaptures, saveCapture } from '../server/captures.ts';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR-faux-mais-signé')]);
const LOT = '2026-12-23T10-15-30-123Z', LOT2 = '2026-12-23T11-00-00-000Z';
const T = '/var/folders/2k/xyz/T/qg-captures';
const BASE = 'https://qg.lefeyer.fr';
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `qg-test-${name}-`));

// --- moteur : trouver et réécrire les chemins ---------------------------------------------------------------------

test('captures : chemins de lots et de fichiers trouvés dans un compte rendu', () => {
  const text = `Captures : ${T}/${LOT}/ (dossier)
- \`${T}/${LOT}/1-accueil-mobile-sombre.png\`
- [ordi](/private${T}/${LOT2}/1-labo-ordinateur-clair.png).
Lot : ${T}/${LOT2}.
Pas une capture : ${T}/${LOT}/notes.txt, /tmp/autre/1-a.png, ${T}/../etc/x.png`;
  const refs = findCaptures(text);
  assert.deepEqual(refs.map((r) => [r.lot, r.file ?? null]), [
    [LOT, null], [LOT, '1-accueil-mobile-sombre.png'], [LOT2, '1-labo-ordinateur-clair.png'], [LOT2, null],
  ]);
  assert.equal(refs[2]!.match, `/private${T}/${LOT2}/1-labo-ordinateur-clair.png`);
  assert.equal(refs[3]!.match, `${T}/${LOT2}`); // le point final reste dans la phrase
});

test('captures : chaque chemin devient son lien, un lot pas publié garde son chemin', () => {
  const published = new Map([[LOT, new Set(['1-accueil-mobile-sombre.png'])]]);
  const text = `Voir ${T}/${LOT}/ et ${T}/${LOT}/1-accueil-mobile-sombre.png, puis ${T}/${LOT}/2-trop-mobile-clair.png ; ailleurs ${T}/${LOT2}/1-x-mobile-clair.png.`;
  assert.equal(rewriteCaptures(text, published, BASE),
    `Voir ${BASE}/captures/${LOT} et ${BASE}/captures/${LOT}/1-accueil-mobile-sombre.png, puis ${BASE}/captures/${LOT} ; ailleurs ${T}/${LOT2}/1-x-mobile-clair.png.`);
  assert.equal(rewriteCaptures('rien à voir', published, BASE), 'rien à voir');
});

test('captures : 3 liens distincts au plus, les surnuméraires vont à la galerie de leur lot', () => {
  const files = ['1-a-ordinateur-clair.png', '1-a-ordinateur-sombre.png', '1-a-mobile-clair.png', '1-a-mobile-sombre.png'];
  const published = new Map([[LOT, new Set(files)], [LOT2, new Set(['1-b-mobile-clair.png'])]]);
  const text = `${files.map((f) => `${T}/${LOT}/${f}`).join('\n')}\n${T}/${LOT2}/1-b-mobile-clair.png`;
  const out = rewriteCaptures(text, published, BASE);
  const links = new Set(out.match(/https:\/\/\S+/g));
  assert.ok(links.size <= 3, [...links].join(' '));
  assert.deepEqual([...links], [`${BASE}/captures/${LOT}`, `${BASE}/captures/${LOT2}/1-b-mobile-clair.png`]);
  assert.ok(!out.includes('qg-captures'));

  // 3 fichiers distincts : tels quels
  const three = files.slice(0, 3).map((f) => `${T}/${LOT}/${f}`).join(' ');
  assert.equal(new Set(rewriteCaptures(three, published, BASE).match(/https:\/\/\S+/g)).size, 3);
  assert.match(rewriteCaptures(three, published, BASE), /\/captures\/2026-12-23T10-15-30-123Z\/1-a-mobile-clair\.png/);
});

test('captures : noms validés (pas de .., seulement du .png)', () => {
  for (const ok of [LOT, 'lot-1']) assert.ok(validLot(ok), ok);
  for (const ko of ['..', '.', '', 'a/b', '-lot', 'a..b', 'a.b', 'x'.repeat(65)]) assert.ok(!validLot(ko), ko);
  for (const ok of ['1-accueil-mobile-sombre.png', 'A_b.png']) assert.ok(validFile(ok), ok);
  for (const ko of ['..png', '../a.png', 'a.PNG', 'a.png.exe', 'a.jpg', 'a/b.png', '.a.png', 'a..png', 'a b.png', '']) assert.ok(!validFile(ko), ko);
});

test('captures : seulement les PNG du lot, 12 au plus, 5 Mo au plus, jamais hors du dossier', () => {
  const root = tmp('root');
  const dir = path.join(root, LOT);
  fs.mkdirSync(dir);
  for (let i = 1; i <= 14; i++) fs.writeFileSync(path.join(dir, `${i}-p-mobile-clair.png`), PNG);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(dir, '0-gros.png'), Buffer.alloc(5 * 1024 * 1024 + 1));
  const shots = localShots(root, LOT);
  assert.equal(shots.length, 12);
  assert.equal(shots[0]!.file, '1-p-mobile-clair.png');
  assert.ok(shots.every((s) => s.file.endsWith('.png') && s.file !== '0-gros.png'));
  // un lien symbolique qui sort du dossier est ignoré
  const outside = tmp('dehors');
  fs.writeFileSync(path.join(outside, '1-x.png'), PNG);
  fs.symlinkSync(outside, path.join(root, 'fuite'));
  assert.deepEqual(localShots(root, 'fuite'), []);
  assert.deepEqual(localShots(root, '..'), []);
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true });
});

test('captures : envoi au QG puis liens ; un échec laisse le compte rendu tel quel', async () => {
  const root = tmp('pub');
  for (const lot of [LOT, LOT2, 'c', 'd']) {
    fs.mkdirSync(path.join(root, lot));
    fs.writeFileSync(path.join(root, lot, '1-a-mobile-clair.png'), PNG);
  }
  const sent: string[] = [];
  // capture.ts écrit sous <tmp>/qg-captures : le texte cite ce chemin, le moteur lit `root`
  const report = `Lots : ${T}/${LOT}/ ${T}/${LOT2}/1-a-mobile-clair.png ${T}/c ${T}/d`;
  const out = await publishCaptures(report, { root, base: BASE, post: async (lot, file) => { sent.push(`${lot}/${file}`); return true; } });
  assert.deepEqual(sent, [`${LOT}/1-a-mobile-clair.png`, `${LOT2}/1-a-mobile-clair.png`, 'c/1-a-mobile-clair.png']); // 3 lots au plus
  assert.equal(out, `Lots : ${BASE}/captures/${LOT} ${BASE}/captures/${LOT2}/1-a-mobile-clair.png ${BASE}/captures/c ${T}/d`);

  assert.equal(await publishCaptures(report, { root, base: BASE, post: async () => false }), report);
  assert.equal(await publishCaptures(report, { root, base: BASE, post: async () => { throw new Error('QG injoignable'); } }), report);
  assert.equal(await publishCaptures('rien', { root, post: async () => { throw new Error('jamais appelé'); } }), 'rien');
  fs.rmSync(root, { recursive: true, force: true });
});

test('captures : la mise en forme autour d’un chemin reste, un motif (*, {a,b}) devient la galerie', () => {
  const published = new Map([[LOT, new Set(['1-a.png'])]]);
  const gallery = `${BASE}/captures/${LOT}`;
  for (const [text, want] of [
    [`**${T}/${LOT}/1-a.png**`, `**${gallery}/1-a.png**`],
    [`Captures:${T}/${LOT}/`, `Captures:${gallery}`],
    [`|${T}/${LOT}/1-a.png|`, `|${gallery}/1-a.png|`],
    [`file://${T}/${LOT}/1-a.png`, `${gallery}/1-a.png`],
    [`…/qg-captures/${LOT}/1-a.png`, `${gallery}/1-a.png`],
    [`${T}/${LOT}/*.png`, gallery],
    [`${T}/${LOT}/1-a-*.png`, gallery],
    [`(${T}/${LOT}/1-a-{clair,sombre}.png)`, `(${gallery})`],
    [`TACHE_FAITE: abc | vu dans ${T}/${LOT}/1-a.png`, `TACHE_FAITE: abc | vu dans ${gallery}/1-a.png`],
  ] as const) assert.equal(rewriteCaptures(text, published, BASE), want, text);
});

test('captures : un faux PNG ne quitte pas le Mac, un lot absent ne prend pas de place, QG injoignable = on arrête', async () => {
  const root = tmp('secu');
  for (const lot of [LOT, LOT2]) {
    fs.mkdirSync(path.join(root, lot));
    fs.writeFileSync(path.join(root, lot, '1-a.png'), PNG);
    fs.writeFileSync(path.join(root, lot, '2-b.png'), PNG);
  }
  fs.writeFileSync(path.join(root, LOT, '3-secret.png'), 'MOT_DE_PASSE=1');
  // un lien symbolique vers un fichier hors du dossier
  const outside = tmp('secret');
  fs.writeFileSync(path.join(outside, 'x.png'), PNG);
  fs.symlinkSync(path.join(outside, 'x.png'), path.join(root, LOT, '4-lien.png'));
  const sent: string[] = [];
  const post = async (lot: string, file: string) => { sent.push(`${lot}/${file}`); return true; };
  await publishCaptures(`${T}/purge-1 ${T}/purge-2 ${T}/purge-3 ${T}/${LOT}`, { root, base: BASE, post });
  assert.deepEqual(sent, [`${LOT}/1-a.png`, `${LOT}/2-b.png`]);

  let calls = 0;
  const report = `${T}/${LOT} ${T}/${LOT2}`;
  assert.equal(await publishCaptures(report, { root, base: BASE, post: async () => { calls++; throw new Error('délai dépassé'); } }), report);
  assert.equal(calls, 1);
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true });
});

// --- serveur : rangement et purge -----------------------------------------------------------------------------------

test('captures : le serveur refuse ce qui n’est pas un PNG ou un nom sûr', () => {
  const dir = tmp('save');
  assert.ok(isPng(PNG));
  assert.throws(() => saveCapture('..', 'a.png', PNG, dir), /refusé/);
  assert.throws(() => saveCapture(LOT, '../a.png', PNG, dir), /refusé/);
  assert.throws(() => saveCapture(LOT, 'a.svg', PNG, dir), /refusé/);
  assert.throws(() => saveCapture(LOT, 'a.png', Buffer.from('<svg/>'), dir), /pas un PNG/);
  saveCapture(LOT, 'a.png', PNG, dir);
  assert.deepEqual(fs.readFileSync(path.join(dir, LOT, 'a.png')), PNG);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('captures : les lots de plus de 7 jours sont supprimés', () => {
  const dir = tmp('purge');
  const now = Date.parse('2026-12-23T12:00:00Z');
  for (const [lot, days] of [['vieux', 8], ['jeune', 6]] as const) {
    saveCapture(lot, 'a.png', PNG, dir);
    const t = new Date(now - days * 24 * 3600_000);
    fs.utimesSync(path.join(dir, lot), t, t);
  }
  assert.deepEqual(purgeCaptures(now, dir), ['vieux']);
  assert.deepEqual(fs.readdirSync(dir), ['jeune']);
  assert.deepEqual(purgeCaptures(now, path.join(dir, 'absent')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// --- serveur : les routes -------------------------------------------------------------------------------------------

const PORT = 3897;
const base = `http://127.0.0.1:${PORT}`;
const KEY = 'z'.repeat(32);
let server: ChildProcess;
let data: string;

before(async () => {
  data = tmp('data');
  // un vieux lot déjà là : la purge du démarrage l'enlève
  fs.mkdirSync(path.join(data, 'captures', 'ancien'), { recursive: true });
  fs.writeFileSync(path.join(data, 'captures', 'ancien', 'a.png'), PNG);
  const old = new Date(Date.now() - 8 * 24 * 3600_000);
  fs.utimesSync(path.join(data, 'captures', 'ancien'), old, old);
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:', NO_PROBES: '1', MOTEUR_TOKEN: KEY, DATA_DIR: data, STATIC_DIR: data }, stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/healthz`)).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('le serveur ne démarre pas');
});
after(() => { server.kill(); fs.rmSync(data, { recursive: true, force: true }); });

const send = (p: string, body: Buffer | string, key: string | null = KEY) =>
  fetch(base + p, { method: 'POST', headers: { 'content-type': 'image/png', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: typeof body === 'string' ? body : new Uint8Array(body) });

test('POST capture : refusé sans la clé du moteur', async () => {
  assert.equal((await send(`/api/moteur/captures/${LOT}/1-a.png`, PNG, null)).status, 401);
  assert.equal((await send(`/api/moteur/captures/${LOT}/1-a.png`, PNG, 'y'.repeat(32))).status, 401);
  assert.equal((await fetch(`${base}/captures/${LOT}/1-a.png`)).status, 404);
});

test('POST capture : noms, signature et taille vérifiés', async () => {
  assert.equal((await send(`/api/moteur/captures/${LOT}/a.svg`, PNG)).status, 400);
  assert.equal((await send(`/api/moteur/captures/a..b/a.png`, PNG)).status, 400);
  assert.equal((await send(`/api/moteur/captures/${LOT}/%2e%2e%2fa.png`, PNG)).status, 400);
  assert.equal((await send(`/api/moteur/captures/${LOT}/a.png`, '<svg/>')).status, 400);
  assert.equal((await send(`/api/moteur/captures/${LOT}/a.png`, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))).status, 413);
});

test('POST puis GET : la capture et la galerie, pas l’interface', async () => {
  const r = await send(`/api/moteur/captures/${LOT}/1-accueil-mobile-sombre.png`, PNG);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, url: `/captures/${LOT}/1-accueil-mobile-sombre.png` });
  await send(`/api/moteur/captures/${LOT}/1-accueil-ordinateur-clair.png`, PNG);

  const img = await fetch(`${base}/captures/${LOT}/1-accueil-mobile-sombre.png`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);

  const page = await fetch(`${base}/captures/${LOT}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') ?? '', /text\/html/);
  const html = await page.text();
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /name="viewport"/);
  assert.ok(html.includes(`src="/captures/${LOT}/1-accueil-mobile-sombre.png"`));
  assert.ok(html.includes(`src="/captures/${LOT}/1-accueil-ordinateur-clair.png"`));
  assert.ok(html.indexOf('1-accueil-mobile-sombre') < html.indexOf('1-accueil-ordinateur-clair'));
  assert.equal((await fetch(`${base}/captures/${LOT}/`)).status, 200);

  // ce qui n'existe pas : 404, jamais la page de l'appli (le repli SPA)
  assert.equal((await fetch(`${base}/captures/${LOT}/absent.png`)).status, 404);
  assert.equal((await fetch(`${base}/captures/inconnu`)).status, 404);
  assert.equal((await fetch(`${base}/captures/${LOT}/notes.txt`)).status, 404);
});

test('GET capture : pas de traversée, HEAD sans corps, /captures/ reste hors des fichiers du serveur', async () => {
  fs.writeFileSync(path.join(data, 'secret.png'), PNG);
  // requêtes brutes : fetch réduirait les « .. » avant l'envoi
  const raw = (p: string) => new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type']), body }));
    }).on('error', reject);
  });
  for (const p of [`/captures/${LOT}/%2e%2e%2f%2e%2e%2fsecret.png`, `/captures/${LOT}/..%2F..%2Fsecret.png`, '/captures/..%2Fsecret.png', '/captures/%3Cscript%3E']) {
    const r = await raw(p);
    assert.ok(r.status === 404 || !r.type.includes('png'), p);
    assert.ok(!r.body.includes('<script>'), p);
  }
  const head = await fetch(`${base}/captures/${LOT}/1-accueil-mobile-sombre.png`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await send(`/api/moteur/captures/${LOT}/a/b.png`, PNG)).status, 404);
});

test('purge au démarrage : le lot de plus de 7 jours a disparu', async () => {
  assert.equal((await fetch(`${base}/captures/ancien`)).status, 404);
  assert.ok(!fs.existsSync(path.join(data, 'captures', 'ancien')));
});

test('Telegram : les liens des captures restent sous le résumé, 3 au plus, sans doublon', async () => {
  const { captureLinks } = await import('../moteur/captures.ts');
  const t = 'Fait.\nCaptures : https://qg.lefeyer.fr/captures/2026-12-23T10-00-00-000Z (galerie), **https://qg.lefeyer.fr/captures/lot-2/1-a-mobile-clair.png**, https://qg.lefeyer.fr/captures/lot-2/1-a-mobile-clair.png, https://qg.lefeyer.fr/captures/lot-3, https://qg.lefeyer.fr/captures/lot-4 et https://exemple.fr/autre';
  assert.deepEqual(captureLinks(t), ['https://qg.lefeyer.fr/captures/2026-12-23T10-00-00-000Z', 'https://qg.lefeyer.fr/captures/lot-2/1-a-mobile-clair.png', 'https://qg.lefeyer.fr/captures/lot-3']);
  assert.deepEqual(captureLinks('rien ici https://qg.lefeyer.fr/demander'), []);
});

// 01/01 : la session du testeur a son propre dossier temporaire (…/scratchpad), que le moteur ne connaît pas ; ses
// captures restaient des chemins du Mac dans le compte rendu
test('captures : le lot est lu dans le dossier cité par le compte rendu (scratchpad de la session du testeur)', async () => {
  const scratch = fs.realpathSync(tmp('scratchpad'));
  const dir = path.join(scratch, 'qg-captures', LOT);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['1-fiche-ordinateur-clair.png', '1-fiche-mobile-sombre.png']) fs.writeFileSync(path.join(dir, f), PNG);
  const moteurRoot = tmp('moteur-vide'); // le dossier du moteur ne contient pas ce lot
  const sent: string[] = [];
  const report = `Captures :\n  - ${dir}/1-fiche-ordinateur-clair.png\n  - ${dir}/1-fiche-mobile-sombre.png`;
  const out = await publishCaptures(report, { root: moteurRoot, base: BASE, post: async (lot, file) => { sent.push(`${lot}/${file}`); return true; } });
  assert.deepEqual(sent.sort(), [`${LOT}/1-fiche-mobile-sombre.png`, `${LOT}/1-fiche-ordinateur-clair.png`]);
  assert.equal(out, `Captures :\n  - ${BASE}/captures/${LOT}/1-fiche-ordinateur-clair.png\n  - ${BASE}/captures/${LOT}/1-fiche-mobile-sombre.png`);
  assert.ok(!out.includes(scratch));
  fs.rmSync(scratch, { recursive: true, force: true }); fs.rmSync(moteurRoot, { recursive: true, force: true });
});

test('captures : un dossier cité hors des dossiers temporaires n’est jamais lu', async () => {
  const home = path.join(os.homedir(), 'qg-captures-jamais-la');
  const sent: string[] = [];
  const text = `${home}/qg-captures/${LOT}/1-a.png`;
  assert.equal(await publishCaptures(text, { root: tmp('vide'), base: BASE, post: async (l, f) => { sent.push(`${l}/${f}`); return true; } }), text);
  assert.deepEqual(sent, []);
});

test('captures : des images rangées hors d’un lot (…/scratchpad/shots/x.png) partent dans un lot « vrac »', async () => {
  const scratch = fs.realpathSync(tmp('scratchpad2'));
  fs.mkdirSync(path.join(scratch, 'shots'));
  fs.writeFileSync(path.join(scratch, 'shots', 'apres-board-ordinateur-clair.png'), PNG);
  fs.writeFileSync(path.join(scratch, 'shots', 'apres.board sombre.png'), PNG);
  fs.writeFileSync(path.join(scratch, 'shots', 'faux.png'), 'pas une image');
  const a = path.join(scratch, 'shots', 'apres-board-ordinateur-clair.png');
  const now = new Date('2027-01-01T00-05-00.000Z'.replace(/T(\d\d)-(\d\d)-/, 'T$1:$2:'));
  const lot = 'vrac-2027-01-01T00-05-00-000Z';
  const sent: string[] = [];
  const post = async (l: string, f: string) => { sent.push(`${l}/${f}`); return true; };
  const out = await publishCaptures(`Après : ${a} et ${path.join(scratch, 'shots', 'faux.png')}.`, { root: tmp('vide2'), base: BASE, post, now });
  assert.ok(sent.includes(`${lot}/apres-board-ordinateur-clair.png`));
  assert.ok(!sent.some((s) => s.endsWith('/faux.png')), 'un faux PNG ne quitte pas le Mac');
  assert.ok(out.startsWith(`Après : ${BASE}/captures/${lot}/apres-board-ordinateur-clair.png et `), out);
  // au-delà de 3 liens : la galerie du lot
  const many = ['a', 'b', 'c', 'd'].map((n) => { const f = path.join(scratch, 'shots', `${n}.png`); fs.writeFileSync(f, PNG); return f; });
  const out2 = await publishCaptures(many.join('\n'), { root: tmp('vide3'), base: BASE, post, now });
  assert.equal(out2, many.map(() => `${BASE}/captures/${lot}`).join('\n'));
  // un nom à points ou espaces devient un nom que le QG accepte
  sent.length = 0;
  await publishCaptures(`\`${path.join(scratch, 'shots', 'apres.board sombre.png')}\``, { root: tmp('vide4'), base: BASE, post, now });
  assert.deepEqual(sent, []); // l'espace coupe le chemin : rien d'inventé
  fs.rmSync(scratch, { recursive: true, force: true });
});
