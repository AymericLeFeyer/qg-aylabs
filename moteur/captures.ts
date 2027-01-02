// Les captures des testeurs, lisibles depuis le téléphone. `moteur/capture.ts` les écrit sur le Mac dans
// <tmpdir>/qg-captures/<lot>/ ; le compte rendu du Tech lead cite ces chemins, illisibles ailleurs. Avant que le compte
// rendu parte, le moteur envoie les PNG de ces lots au QG (`POST /api/moteur/captures/<lot>/<fichier>.png`, clé du
// moteur ; le QG les garde 7 jours) et remplace chaque chemin par son lien : la galerie `…/captures/<lot>` ou l'image
// `…/captures/<lot>/<fichier>.png`. 3 liens distincts au plus. Un envoi raté : le compte rendu reste tel quel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Un lot : le dossier daté de capture.ts (2026-12-23T10-15-30-123Z), ou un nom simple du même genre. */
export const LOT_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
/** Une capture : 1-accueil-mobile-sombre.png ; jamais de `..`, de `/` ni d'autre extension. */
export const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.png$/;
export const validLot = (lot: string) => LOT_RE.test(lot);
export const validFile = (file: string) => FILE_RE.test(file);

export const MAX_LOTS = 3;
export const MAX_PER_LOT = 12;
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_LINKS = 3;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (b: Buffer) => b.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);

/** Le dossier où capture.ts range ses lots. */
export const capturesRoot = () => path.join(os.tmpdir(), 'qg-captures');

export interface CaptureRef {
  /** le texte trouvé */ match: string; index: number; lot: string; file?: string;
  /** le dossier qg-captures cité (chemin absolu), s'il y en a un */ dir?: string;
  /** une image hors d'un lot de capture.ts (…/scratchpad/shots/x.png) : son chemin complet */ loose?: string;
}

// un chemin qui passe par …/qg-captures/<lot>[/<fichier>.png][/] ; le préfixe s'arrête aux blancs, guillemets, parenthèses,
// et à la mise en forme qui colle au chemin (**gras**, |tableau|, « Captures:/var/… ») ; un motif (*.png, {clair,sombre}.png)
// est pris en entier et vaut le lot ; un point final de phrase n'en fait pas partie
const PATH_RE = /(?:(?:file:\/\/)?[^\s`'"()<>[\]*|,;:={}]*\/)?qg-captures\/([A-Za-z0-9][A-Za-z0-9-]{0,63})(?:\/(?:[\w.,-]*(?:\*|\{[\w.,-]*\})){1,6}[\w.,-]*\.png(?![\w-]|\.\w)|\/([A-Za-z0-9][A-Za-z0-9_-]{0,99}\.png)(?![\w-]|\.\w)|\/(?![\w{-]|\.\w|\*[\w.{-])|(?![\w/-]|\.\w))/g;

/** Les chemins de captures d'un texte, dans l'ordre (lots seuls et fichiers .png). */
export function findCaptures(text: string): CaptureRef[] {
  const out: CaptureRef[] = [];
  for (const m of text.matchAll(PATH_RE)) {
    if (m[0].includes('/../') || m[0].startsWith('../')) continue;
    const at = m[0].replace(/^file:\/\//, '').indexOf('/qg-captures/');
    const dir = m[0].replace(/^file:\/\//, '').slice(0, at + '/qg-captures'.length);
    out.push({ match: m[0], index: m.index!, lot: m[1]!, ...(m[2] ? { file: m[2] } : {}), ...(dir.startsWith('/') ? { dir } : {}) });
  }
  return out;
}

// une image citée par son chemin absolu dans un dossier temporaire du Mac, hors d'un lot de capture.ts
const LOOSE_RE = /(?<![^\s`'"()<>[\]*|,;:={}])(?:file:\/\/)?((?:\/private)?\/(?:tmp|var\/folders)\/[^\s`'"()<>[\]*|,;:={}]*\/([A-Za-z0-9][\w.-]{0,99}\.png))(?![\w-]|\.\w)/g;

/** Les images citées hors d'un lot (le testeur les a rangées ailleurs, comme le 01/01 : …/scratchpad/shots/x.png). */
export function findLoose(text: string): CaptureRef[] {
  const out: CaptureRef[] = [];
  for (const m of text.matchAll(LOOSE_RE)) {
    if (m[1]!.includes('/qg-captures/') || m[1]!.includes('/../')) continue;
    out.push({ match: m[0], index: m.index!, lot: '', file: safeName(m[2]!), loose: m[1]! });
  }
  return out;
}

/** Un nom de fichier accepté par le QG (FILE_RE) : les points et caractères en trop deviennent des tirets. */
const safeName = (name: string) => `${name.slice(0, -4).replace(/[^\w-]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 96) || 'capture'}.png`;

/** Un dossier temporaire du Mac (le sien ou celui d'une session : /private/tmp/claude-501/…/scratchpad) : seul endroit
 *  où le moteur va lire une image citée. */
export function inTempDir(full: string): boolean {
  let real: string;
  try { real = fs.realpathSync(full); } catch { return false; }
  const roots = ['/private/tmp/', '/private/var/folders/'];
  try { roots.push(fs.realpathSync(os.tmpdir()) + path.sep); } catch { /* rien */ }
  return roots.some((r) => real.startsWith(r));
}

/** Les lots cités, sans doublon, dans l'ordre. */
export const lotsOf = (refs: CaptureRef[]) => [...new Set(refs.map((r) => r.lot))];

const galleryUrl = (base: string, lot: string) => `${base}/captures/${lot}`;
const fileUrl = (base: string, lot: string, file: string) => `${base}/captures/${lot}/${file}`;

/**
 * Remplace chaque chemin d'un lot publié par son lien (`published` : lot → fichiers reçus par le QG). Un fichier pas
 * publié (au-delà de 12, trop gros) pointe vers la galerie de son lot ; un lot pas publié garde son chemin. Plus de
 * `max` liens distincts : les lots qui en ont le plus sont ramenés à leur seule galerie, jusqu'à tenir.
 */
export function rewriteCaptures(text: string, published: Map<string, Set<string>>, base: string, max = MAX_LINKS): string {
  const refs = findCaptures(text).filter((r) => published.has(r.lot));
  if (!refs.length) return text;
  const link = (r: CaptureRef, collapsed: Set<string>) =>
    r.file && !collapsed.has(r.lot) && published.get(r.lot)!.has(r.file) ? fileUrl(base, r.lot, r.file) : galleryUrl(base, r.lot);
  const collapsed = new Set<string>();
  const distinct = () => new Set(refs.map((r) => link(r, collapsed)));
  while (distinct().size > max) {
    // le lot qui a le plus de liens distincts (à égalité, le dernier cité) passe à sa galerie
    const byLot = new Map<string, Set<string>>();
    for (const r of refs) if (!collapsed.has(r.lot)) byLot.set(r.lot, (byLot.get(r.lot) ?? new Set()).add(link(r, collapsed)));
    const next = [...byLot.entries()].filter(([, s]) => s.size > 1).sort((a, b) => b[1].size - a[1].size)[0];
    if (!next) break; // déjà une galerie par lot : plus rien à réunir
    collapsed.add(next[0]);
  }
  let out = '', at = 0;
  for (const r of refs) {
    out += text.slice(at, r.index) + link(r, collapsed);
    at = r.index + r.match.length;
  }
  return out + text.slice(at);
}

/** Les PNG d'un lot sur le Mac : seulement sous le dossier qg-captures, noms valides, 5 Mo au plus, 12 au plus. */
export function localShots(root: string, lot: string): { file: string; full: string }[] {
  if (!validLot(lot)) return [];
  let realRoot: string, dir: string;
  try { realRoot = fs.realpathSync(root); dir = fs.realpathSync(path.join(root, lot)); } catch { return []; }
  if (path.dirname(dir) !== realRoot || !fs.statSync(dir).isDirectory()) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && validFile(e.name))
    .map((e) => ({ file: e.name, full: path.join(dir, e.name) }))
    .filter((s) => fs.statSync(s.full).size <= MAX_BYTES)
    .sort((a, b) => a.file.localeCompare(b.file, 'fr', { numeric: true }))
    .slice(0, MAX_PER_LOT);
}

export interface PublishDeps {
  /** le dossier des lots (par défaut <tmpdir>/qg-captures) */
  root?: string;
  /** envoie une image au QG ; vrai si le QG l'a gardée */
  post?: (lot: string, file: string, png: Buffer) => Promise<boolean>;
  /** l'adresse publique du QG pour les liens */
  base?: string;
  log?: (msg: string) => void;
  /** l'heure qui nomme le lot des images en vrac (tests) */
  now?: Date;
}

/** Les images en vrac à envoyer : vrais fichiers d'un dossier temporaire, 5 Mo au plus, 12 au plus, noms sans doublon. */
function looseShots(loose: CaptureRef[], now: Date): { lot: string; shots: { file: string; full: string }[]; byPath: Map<string, string> } | null {
  const byPath = new Map<string, string>(), shots: { file: string; full: string }[] = [], taken = new Set<string>();
  for (const r of loose) {
    const full = r.loose!;
    if (byPath.has(full) || shots.length >= MAX_PER_LOT) continue;
    try { if (!inTempDir(full) || !fs.statSync(full).isFile() || fs.statSync(full).size > MAX_BYTES) continue; } catch { continue; }
    let file = r.file!;
    for (let i = 2; taken.has(file); i++) file = `${i}-${r.file!.slice(0, 90)}`;
    taken.add(file); byPath.set(full, file); shots.push({ file, full: fs.realpathSync(full) });
  }
  return shots.length ? { lot: `vrac-${now.toISOString().replace(/[:.]/g, '-')}`, shots, byPath } : null;
}

// lus à l'appel : le moteur charge son .env après l'import des modules
const qgUrl = () => (process.env.QG_URL || 'https://qg.lefeyer.fr').replace(/\/$/, '');
const publicBase = () => (process.env.QG_PUBLIC_URL || process.env.QG_URL || 'https://qg.lefeyer.fr').replace(/\/$/, '');

/** L'envoi d'une image au QG, avec la clé du moteur. */
async function postToQg(lot: string, file: string, png: Buffer): Promise<boolean> {
  const token = process.env.MOTEUR_TOKEN || '';
  if (token.length < 24) return false;
  const res = await fetch(`${qgUrl()}/api/moteur/captures/${lot}/${file}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'image/png' }, body: new Uint8Array(png), signal: AbortSignal.timeout(60_000),
  });
  return res.ok;
}

/**
 * Envoie au QG les captures citées dans un compte rendu (3 lots au plus) et y remplace les chemins par des liens.
 * Ne lève jamais : sans captures, QG injoignable, rien d'envoyé → le texte tel quel.
 */
export async function publishCaptures(text: string, deps: PublishDeps = {}): Promise<string> {
  try {
    const refs = findCaptures(text), loose = findLoose(text);
    if (!refs.length && !loose.length) return text;
    const root = deps.root ?? capturesRoot(), post = deps.post ?? postToQg;
    const published = new Map<string, Set<string>>();
    // le lot est cherché dans le dossier du moteur, puis dans celui que cite le compte rendu : la session du testeur a son
    // propre dossier temporaire (…/scratchpad/qg-captures, le 01/01), que le moteur ne connaît que par le texte
    const shotsOf = (lot: string) => {
      const dirs = [root, ...new Set(refs.filter((r) => r.lot === lot && r.dir && inTempDir(r.dir)).map((r) => r.dir!))];
      for (const dir of dirs) { const shots = localShots(dir, lot); if (shots.length) return shots; }
      return [];
    };
    // un lot absent du Mac (exemple, lot purgé) ne prend pas une des 3 places
    const lots = lotsOf(refs).map((lot) => ({ lot, shots: shotsOf(lot) })).filter((l) => l.shots.length).slice(0, MAX_LOTS);
    // les images rangées hors d'un lot forment un lot de plus, « vrac-<heure> », s'il reste une place
    const vrac = looseShots(loose, deps.now ?? new Date());
    if (vrac && lots.length < MAX_LOTS) lots.push(vrac);
    let down = false; // le QG ne répond pas (envoi qui lève) : on n'attend pas 60 s pour chacune des 36 images
    for (const { lot, shots } of lots) {
      const sent = new Set<string>();
      for (const s of shots) {
        if (down) break;
        const png = fs.readFileSync(s.full);
        if (!isPng(png)) continue; // rien d'autre qu'une image ne quitte le Mac
        const ok = await post(lot, s.file, png).catch((e: Error) => { down = true; deps.log?.(`captures : QG injoignable (${e.message})`); return false; });
        if (ok) sent.add(s.file);
      }
      if (sent.size) published.set(lot, sent);
      else deps.log?.(`captures : lot ${lot} pas envoyé au QG`);
    }
    if (!published.size) return text;
    const base = deps.base ?? publicBase();
    let out = rewriteCaptures(text, published, base);
    const sentLoose = vrac && published.get(vrac.lot);
    if (sentLoose) {
      // chaque image en vrac devient son lien, ou la galerie du lot si les liens dépasseraient 3
      const refsNow = findLoose(out).filter((r) => vrac.byPath.has(r.loose!));
      const files = new Set(refsNow.map((r) => vrac.byPath.get(r.loose!)!).filter((f) => sentLoose.has(f)));
      const gallery = captureLinks(out).length + files.size > MAX_LINKS;
      let acc = '', at = 0;
      for (const r of refsNow) {
        const file = vrac.byPath.get(r.loose!)!;
        acc += out.slice(at, r.index) + (gallery || !sentLoose.has(file) ? galleryUrl(base, vrac.lot) : fileUrl(base, vrac.lot, file));
        at = r.index + r.match.length;
      }
      out = acc + out.slice(at);
    }
    return out;
  } catch (e) {
    deps.log?.(`captures : ${(e as Error).message}`);
    return text;
  }
}

/** Les liens de captures d'un compte rendu (`…/captures/<lot>[/<fichier>.png]`), 3 au plus, dans l'ordre : le résumé
 *  Telegram retire les liens, ceux-là restent sous le résumé pour qu'Aymeric les ouvre depuis son téléphone. */
export function captureLinks(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)<>"'`*]+\/captures\/[A-Za-z0-9][A-Za-z0-9-]{0,63}(?:\/[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.png)?/g))
    if (!out.includes(m[0]) && out.length < MAX_LINKS) out.push(m[0]);
  return out;
}
