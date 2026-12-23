// Les captures des testeurs, lisibles depuis le téléphone : le moteur du Mac les envoie (`POST
// /api/moteur/captures/<lot>/<fichier>.png`, corps = le PNG brut, clé du moteur vérifiée par index.ts), le QG les range
// dans son dossier de données (`captures/<lot>/`) et les sert : `/captures/<lot>` = la galerie, `/captures/<lot>/<f>.png`
// = l'image. Un lot de plus de 7 jours est supprimé (au démarrage, puis toutes les heures).
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError, bad, notFound } from './http.ts';
import { DATA_DIR } from './config.ts';

export const CAPTURES_DIR = path.join(DATA_DIR, 'captures');
export const KEEP_MS = 7 * 24 * 3600_000;
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PER_LOT = 12;

/** Mêmes règles que le moteur (moteur/captures.ts) : un nom simple, jamais `..` ni `/`, seulement du .png. */
export const LOT_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
export const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.png$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const isPng = (b: Buffer) => b.length > PNG_SIGNATURE.length && b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

/** Le corps brut d'une requête, `max` octets au plus. Un peu trop gros : lu jusqu'au bout sans être gardé, pour que
 *  le 413 arrive au moteur ; beaucoup trop gros : connexion coupée. */
export function readRaw(req: IncomingMessage, max = MAX_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0;
    const tooBig = () => new HttpError(413, 'Capture trop grosse (5 Mo au plus)');
    req.on('error', reject);
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 3 * max) { reject(tooBig()); req.destroy(); } else if (size <= max) chunks.push(c);
    });
    req.on('end', () => (size > max ? reject(tooBig()) : resolve(Buffer.concat(chunks))));
  });
}

/** Range une capture reçue du moteur. */
export function saveCapture(lot: string, file: string, png: Buffer, dir = CAPTURES_DIR): void {
  if (!LOT_RE.test(lot) || !FILE_RE.test(file)) throw bad('Nom de lot ou de capture refusé');
  if (png.length > MAX_BYTES) throw new HttpError(413, 'Capture trop grosse (5 Mo au plus)');
  if (!isPng(png)) throw bad('Ce n’est pas un PNG');
  const lotDir = path.join(dir, lot);
  fs.mkdirSync(lotDir, { recursive: true });
  const target = path.join(lotDir, file);
  if (!fs.existsSync(target) && shots(lotDir).length >= MAX_PER_LOT) throw bad(`${MAX_PER_LOT} captures au plus par lot`);
  const tmp = path.join(lotDir, `.${file}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, png);
  fs.renameSync(tmp, target);
}

const shots = (lotDir: string) => fs.readdirSync(lotDir).filter((f) => FILE_RE.test(f))
  .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));

/** Supprime les lots de plus de 7 jours (date du dossier) ; rend leurs noms. */
export function purgeCaptures(now = Date.now(), dir = CAPTURES_DIR, keep = KEEP_MS): string[] {
  if (!fs.existsSync(dir)) return [];
  const gone: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const full = path.join(dir, e.name);
    if (now - fs.statSync(full).mtimeMs > keep) { fs.rmSync(full, { recursive: true, force: true }); gone.push(e.name); }
  }
  return gone;
}

/** Purge au démarrage puis toutes les heures (sans retenir le processus). */
export function startPurge(): () => void {
  const run = () => { try { const gone = purgeCaptures(); if (gone.length) console.log(`captures : ${gone.length} lot(s) de plus de 7 jours supprimé(s)`); } catch (e) { console.error(e); } };
  run();
  const timer = setInterval(run, 3600_000);
  timer.unref();
  return () => clearInterval(timer);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** « 1-reglages-mobile-sombre.png » → « reglages · mobile sombre ». */
function label(file: string): string {
  const m = /^\d+-(.+)-(ordinateur|mobile)-(clair|sombre)\.png$/.exec(file);
  return m ? `${m[1]} · ${m[2]} ${m[3]}` : file.replace(/\.png$/, '');
}
/** « 2026-12-23T10-15-30-123Z » → « 23/12/2026 10:15 » (heure de Paris) ; un autre nom reste tel quel. */
function when(lot: string): string {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)(?:-(\d{3}))?Z$/.exec(lot);
  const d = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }) : lot;
}

/** La galerie d'un lot : images en pleine largeur, lisible sur mobile, thème clair ou sombre selon le système. */
export function galleryHtml(lot: string, files: string[]): string {
  const items = files.map((f) => `<figure><a href="/captures/${lot}/${esc(f)}"><img src="/captures/${lot}/${esc(f)}" alt="${esc(label(f))}" loading="lazy"></a><figcaption>${esc(label(f))}</figcaption></figure>`).join('\n');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Captures du ${esc(when(lot))} · QG AyLabs</title>
<style>
  :root { color-scheme: light dark; --bg: #f6f7f9; --fg: #1b1f24; --muted: #5d6673; --card: #fff; --line: #dde1e6; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111418; --fg: #e8eaed; --muted: #9aa3ad; --card: #1b1f24; --line: #2c323a; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.45 system-ui, -apple-system, sans-serif; }
  main { max-width: 1320px; margin: 0 auto; padding: 16px; }
  h1 { font-size: 1.25rem; margin: 4px 0 2px; }
  p { margin: 0 0 16px; color: var(--muted); font-size: .9rem; }
  figure { margin: 0 0 20px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  img { display: block; max-width: 100%; width: auto; height: auto; margin: 0 auto; }
  figcaption { padding: 8px 12px; font-size: .9rem; color: var(--muted); border-top: 1px solid var(--line); }
</style>
</head>
<body>
<main>
<h1>Captures du testeur</h1>
<p>${esc(when(lot))} · ${files.length} capture${files.length > 1 ? 's' : ''} · gardées 7 jours</p>
${items || '<p>Aucune capture dans ce lot.</p>'}
</main>
</body>
</html>`;
}

/** GET /captures/<lot> et /captures/<lot>/<fichier>.png ; faux si l'adresse n'est pas une capture. */
export function serveCapture(res: ServerResponse, pathname: string, head = false, dir = CAPTURES_DIR): boolean {
  const m = /^\/captures\/([^/]+)(?:\/([^/]*))?\/?$/.exec(pathname);
  if (!m) return false;
  const lot = m[1]!, file = m[2];
  if (!LOT_RE.test(lot) || (file !== undefined && file !== '' && !FILE_RE.test(file))) throw notFound();
  const lotDir = path.join(dir, lot);
  if (!fs.existsSync(lotDir) || !fs.statSync(lotDir).isDirectory()) throw notFound();
  if (file) {
    const full = path.join(lotDir, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw notFound();
    res.writeHead(200, { 'content-type': 'image/png', 'content-length': String(fs.statSync(full).size), 'cache-control': 'private, max-age=604800, immutable' });
    if (head) res.end(); else fs.createReadStream(full).pipe(res);
    return true;
  }
  const html = galleryHtml(lot, shots(lotDir));
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(head ? undefined : html);
  return true;
}

/** POST /api/moteur/captures/<lot>/<fichier>.png (le moteur, déjà authentifié) ; faux si l'adresse ne correspond pas. */
export async function receiveCapture(req: IncomingMessage, pathname: string): Promise<{ ok: true; url: string } | false> {
  const m = /^\/api\/moteur\/captures\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (!m) return false;
  const lot = m[1]!, file = m[2]!;
  if (!LOT_RE.test(lot) || !FILE_RE.test(file)) throw bad('Nom de lot ou de capture refusé');
  saveCapture(lot, file, await readRaw(req));
  return { ok: true, url: `/captures/${lot}/${file}` };
}
