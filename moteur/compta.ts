// Les exports d'Aymeric pour le Comptable (docs/indy.md) : chaque semaine, un export d'Indy (banque pro et compta) et un
// de PayPal, déposés dans un dossier du Mac. Le moteur lit le plus récent de chaque source et le donne au Comptable
// (contexte `compta:`), en lecture seule. Le lundi, s'il manque un export de la semaine, une tâche dans Todo le rappelle.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const home = (p: string) => p.replace(/^~(?=\/|$)/, os.homedir());
/** Les sources et leur dossier : COMPTA_INDY, COMPTA_PAYPAL pour les changer. */
export const SOURCES = () => [
  { id: 'indy', label: 'Indy (banque pro et compta)', dir: home(process.env.COMPTA_INDY || '~/Documents/Indy') },
  { id: 'paypal', label: 'PayPal', dir: home(process.env.COMPTA_PAYPAL || '~/Documents/PayPal') },
];
const READABLE = /\.(csv|txt|tsv)$/i;
const DAY = 86_400_000;

const withTimeout = <T>(p: Promise<T>, ms = 10_000) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('dossier illisible (accès refusé par macOS ?)')), ms))]);

export interface Latest { file: string; at: number }
/** Le fichier exporté le plus récent d'un dossier (CSV, TSV ou texte), ou null. */
export async function latest(dir: string): Promise<Latest | null> {
  const names = await withTimeout(fs.readdir(dir)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return [] as string[]; throw e; });
  let best: Latest | null = null;
  for (const n of names.filter((x) => READABLE.test(x) && !x.startsWith('.'))) {
    const st = await fs.stat(path.join(dir, n));
    if (!best || st.mtimeMs > best.at) best = { file: path.join(dir, n), at: st.mtimeMs };
  }
  return best;
}

/** Les dernières lignes d'un export (l'en-tête gardé) : assez pour le Comptable, pas tout l'historique. */
export function tailCsv(text: string, maxLines = 400, maxChars = 40_000): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length <= maxLines + 1) return lines.join('\n').slice(0, maxChars);
  const kept = [lines[0]!, `… (${lines.length - 1 - maxLines} lignes plus anciennes non montrées)`, ...lines.slice(-maxLines)].join('\n');
  return kept.length > maxChars ? `${lines[0]}\n${kept.slice(-maxChars)}` : kept;
}

/** Ce que lit le Comptable : pour chaque source, la date de l'export et ses lignes récentes. */
export async function comptaBrief(now = Date.now()): Promise<string> {
  const out: string[] = [];
  for (const s of SOURCES()) {
    const l = await latest(s.dir).catch((e: Error) => e);
    if (l instanceof Error) { out.push(`## ${s.label}\n${s.dir} : ${l.message}`); continue; }
    if (!l) { out.push(`## ${s.label}\nAucun export dans ${s.dir} (Aymeric doit y déposer un CSV exporté).`); continue; }
    const age = Math.floor((now - l.at) / DAY);
    const text = await fs.readFile(l.file, 'utf8').catch((e: Error) => `illisible : ${e.message}`);
    out.push(`## ${s.label} : ${path.basename(l.file)} (déposé il y a ${age} jour${age > 1 ? 's' : ''}${age > 7 ? ', plus vieux qu’une semaine' : ''})\n${tailCsv(text)}`);
  }
  return out.join('\n\n');
}

/** Les sources dont l'export a plus de 6 jours (ou manque) : de quoi rappeler Aymeric le lundi. */
export async function staleSources(now = Date.now()): Promise<string[]> {
  const stale: string[] = [];
  for (const s of SOURCES()) {
    const l = await latest(s.dir).catch(() => null);
    if (!l || now - l.at > 6 * DAY) stale.push(s.label.split(' ')[0]!);
  }
  return stale;
}
export const RAPPEL_TITLE = 'Déposer les exports de la semaine pour le Comptable';
