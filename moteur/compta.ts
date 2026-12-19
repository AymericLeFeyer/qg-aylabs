// Les exports d'Aymeric pour le Comptable (docs/indy.md) : chaque semaine, le grand livre d'Indy (seule source de vérité,
// PayPal y est ressaisi), déposé dans ~/Documents/Indy. Le moteur l'envoie à Money (~/Git/money, money.lefeyer.fr) qui le
// contrôle et en fait la synthèse ; le Comptable lit cette synthèse (contexte `compta:`), à défaut les lignes brutes.
// Un export PayPal reste lu s'il y en a un, sans rappel. Le lundi, si le grand livre a plus de 6 jours, une tâche dans Todo.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const home = (p: string) => p.replace(/^~(?=\/|$)/, os.homedir());
/** Les sources et leur dossier : COMPTA_INDY, COMPTA_PAYPAL pour les changer. */
export const SOURCES = () => [
  { id: 'indy', label: 'Indy (grand livre)', dir: home(process.env.COMPTA_INDY || '~/Documents/Indy'), optional: false },
  // PayPal est ressaisi dans Indy : son export n'est plus réclamé, mais lu s'il est là
  { id: 'paypal', label: 'PayPal', dir: home(process.env.COMPTA_PAYPAL || '~/Documents/PayPal'), optional: true },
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

// ── Money : la synthèse du grand livre ──
// Joint par Pangolin depuis le Mac : seules les routes /api/agent/* y passent sans connexion, jeton MONEY_TOKEN.
export const MONEY_URL = () => (process.env.MONEY_URL || 'https://money.lefeyer.fr').replace(/\/$/, '');
const moneyToken = () => process.env.MONEY_TOKEN || '';
/** Un grand livre d'Indy commence par l'en-tête d'un compte : « 108000;Compte de l'exploitant;Debit;Credit;Solde ». */
export const isGrandLivre = (text: string) => /^\uFEFF?\d{3,10};[^\n]*;D[ée]bit;Cr[ée]dit;Solde/i.test(text);
/** UTF-8, ou Windows-1252 si des caractères ne passent pas. */
export const decode = (buf: Buffer) => { const u = buf.toString('utf8'); return u.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : u; };

async function money(p: string, body?: unknown): Promise<unknown> {
  if (moneyToken().length < 24) throw new Error('MONEY_TOKEN manquant dans le .env du Mac');
  const res = await fetch(`${MONEY_URL()}${p}`, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${moneyToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => { throw new Error(`Money a répondu ${res.status} sans JSON (Pangolin laisse-t-il passer /api/agent/* ?)`); }) as { error?: string };
  if (!res.ok) throw new Error(j.error || `Money : erreur ${res.status}`);
  return j;
}

/**
 * Envoie à Money le dernier grand livre déposé dans le dossier d'Indy, s'il a changé depuis le dernier envoi (empreinte
 * gardée dans `stateFile`). Money le refuse s'il ne colle pas aux totaux d'Indy. Renvoie ce qui s'est passé, ou null.
 */
export async function syncMoney(stateFile: string): Promise<string | null> {
  const l = await latest(SOURCES()[0]!.dir);
  if (!l) return null;
  const buf = await fs.readFile(l.file);
  const content = decode(buf);
  if (!isGrandLivre(content)) return null;
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  if (await fs.readFile(stateFile, 'utf8').catch(() => '') === sha) return null;
  const r = await money('/api/agent/import', { fileName: path.basename(l.file), content }) as { entries: number; added: number; removed: number };
  await fs.mkdir(path.dirname(stateFile), { recursive: true });
  await fs.writeFile(stateFile, sha);
  return `${path.basename(l.file)} → Money : ${r.entries} écritures, ${r.added} nouvelles, ${r.removed} retirées`;
}

const eur = (c: number) => `${(c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
interface MLine { label: string; amount: number; count: number; date?: string; detail?: MLine[] }
interface MSummary {
  year: string; to: string | null; lastImport: { at: string; fileName: string } | null;
  totals: Record<'recettes' | 'autresProduits' | 'charges' | 'urssaf' | 'prelevements' | 'resultat' | 'bank' | 'bankOpening' | 'exploitant' | 'urssafRate', number>;
  sources: MLine[]; charges: MLine[]; urssaf: MLine[]; months: { month: string; recettes: number; charges: number; urssaf: number; prelevements: number; bank: number }[];
  checks: { ok: boolean; label: string }[];
}
/** La synthèse de Money mise en texte pour le Comptable (montants en euros). */
export function moneyText(s: MSummary): string {
  const t = s.totals;
  const ko = s.checks.filter((c) => !c.ok);
  return [
    `Synthèse ${s.year} du grand livre d'Indy (Money, ${MONEY_URL()}) : écritures jusqu'au ${s.to ?? '—'}, dernier import ${s.lastImport ? `${s.lastImport.at.slice(0, 10)} (${s.lastImport.fileName})` : 'aucun'}. Contrôle contre les totaux d'Indy : ${ko.length ? `écart sur ${ko.map((c) => c.label).join(', ')}` : `${s.checks.length}/${s.checks.length} postes justes`}.`,
    `Recettes ${eur(t.recettes)} · dépenses ${eur(t.charges)} · URSSAF ${eur(t.urssaf)} (${t.urssafRate} % des recettes) · produits reçus ${eur(t.autresProduits)} · résultat ${eur(t.resultat)} · prélèvements perso ${eur(t.prelevements)} · banque pro ${eur(t.bank)} (${eur(t.bankOpening)} au 1er janvier) · hors banque pro (compte de l'exploitant) ${eur(t.exploitant)}.`,
    `Recettes par source : ${s.sources.map((l) => `${l.label} ${eur(l.amount)} (${l.count}×${l.detail && l.detail.length > 1 ? ` : ${l.detail.map((d) => `${d.label} ${eur(d.amount)}`).join(', ')}` : ''})`).join(' ; ')}.`,
    `Dépenses par poste : ${s.charges.map((l) => `${l.label} ${eur(l.amount)}${l.detail?.length ? ` (${l.detail.map((d) => `${d.label} ${eur(d.amount)}`).join(', ')})` : ''}`).join(' ; ') || 'aucune'}.`,
    `URSSAF : ${s.urssaf.map((l) => `${l.date} ${l.label} ${eur(l.amount)}`).join(' ; ') || 'rien'}.`,
    'Mois par mois (recettes / dépenses / URSSAF / prélèvements / banque fin de mois) :',
    ...s.months.map((m) => `- ${m.month} : ${eur(m.recettes)} / ${eur(m.charges)} / ${eur(m.urssaf)} / ${eur(m.prelevements)} / ${eur(m.bank)}`),
  ].join('\n');
}

/** Ce que lit le Comptable : la synthèse de Money (le grand livre d'Indy), puis les autres exports et leurs lignes récentes. */
export async function comptaBrief(now = Date.now(), stateFile?: string): Promise<string> {
  const out: string[] = [];
  let synth = '';
  if (stateFile) await syncMoney(stateFile).catch(() => null);
  try { synth = moneyText(await money('/api/agent/summary') as MSummary); } catch (e) { synth = ''; out.push(`(Money injoignable : ${(e as Error).message} ; lignes brutes ci-dessous)`); }
  for (const s of SOURCES()) {
    const l = await latest(s.dir).catch((e: Error) => e);
    if (l instanceof Error) { out.push(`## ${s.label}\n${s.dir} : ${l.message}`); continue; }
    if (!l) { if (!s.optional) out.push(`## ${s.label}\nAucun export dans ${s.dir} (Aymeric doit y déposer le grand livre exporté d’Indy, CSV).`); continue; }
    const age = Math.floor((now - l.at) / DAY);
    const head = `## ${s.label} : ${path.basename(l.file)} (déposé il y a ${age} jour${age > 1 ? 's' : ''}${age > 7 ? ', plus vieux qu’une semaine' : ''})`;
    if (s.id === 'indy' && synth) { out.push(`${head}\n${synth}`); continue; }
    const text = await fs.readFile(l.file).then(decode).catch((e: Error) => `illisible : ${e.message}`);
    out.push(`${head}\n${tailCsv(text)}`);
  }
  return out.join('\n\n');
}

/** Les sources réclamées dont l'export a plus de 6 jours (ou manque) : de quoi rappeler Aymeric le lundi. */
export async function staleSources(now = Date.now()): Promise<string[]> {
  const stale: string[] = [];
  for (const s of SOURCES().filter((x) => !x.optional)) {
    const l = await latest(s.dir).catch(() => null);
    if (!l || now - l.at > 6 * DAY) stale.push(s.label.split(' ')[0]!);
  }
  return stale;
}
export const RAPPEL_TITLE = 'Exporter le grand livre d’Indy pour Money et le Comptable';

// ── L'accès aux dossiers des exports ──
// macOS peut refuser (ou laisser en suspens, un `ls` a attendu 10 min) la lecture de ~/Documents par node. On teste donc
// dans un processus à part, coupé au bout de quelques secondes : le moteur, lui, n'attend jamais plus que ça.

/** Lit un dossier avec `ls` dans un processus enfant : null si c'est lisible (ou si le dossier n'existe pas), sinon pourquoi. */
export function lsProbe(dir: string, ms = 5000, cmd = 'ls'): Promise<string | null> {
  return new Promise((resolve) => {
    let err = '', settled = false;
    const done = (v: string | null) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const child = spawn(cmd, [dir], { stdio: ['ignore', 'ignore', 'pipe'] });
    // le minuteur ne dépend pas de la fin du processus : un `ls` coincé par macOS ne retient pas le moteur
    const timer = setTimeout(() => { child.kill('SIGKILL'); done(`pas de réponse en ${Math.round(ms / 1000)} s (macOS attend une autorisation ?)`); }, ms);
    timer.unref?.();
    child.stderr.on('data', (c: Buffer) => { err += c; });
    child.on('error', (e) => done(`impossible de lancer ${cmd} (${e.message})`));
    child.on('close', (code) => {
      if (code === 0 || /No such file or directory/i.test(err)) return done(null); // pas encore de dossier : pas un souci d'accès
      done(/Operation not permitted|Permission denied/i.test(err) ? 'accès refusé par macOS' : (err.trim().split('\n')[0] || `ls a échoué (code ${code})`));
    });
  });
}

/**
 * Teste que le moteur peut lire les dossiers des exports (par défaut ceux de SOURCES, ~/Documents/Indy…), chacun dans un
 * `ls` coupé après `ms`. Renvoie null si tout est lisible, sinon le message d'alerte prêt pour Telegram.
 */
export async function checkComptaAccess(dirs: string[] = SOURCES().map((s) => s.dir), ms = 5000, probe: (dir: string, ms: number) => Promise<string | null> = lsProbe): Promise<string | null> {
  const ko = (await Promise.all(dirs.map(async (d) => [d, await probe(d, ms)] as const))).filter(([, why]) => why);
  if (!ko.length) return null;
  const short = (d: string) => d.replace(os.homedir(), '~');
  return [
    '⚠️ Le Comptable ne peut pas lire ses exports :',
    ...ko.map(([d, why]) => `• ${short(d)} : ${why}`),
    '',
    'Deux façons de régler ça :',
    '1. Autoriser node : Réglages → Confidentialité et sécurité → Fichiers et dossiers (Documents), ou Accès complet au disque ; puis relancer le moteur.',
    '2. Ou déposer les exports dans ~/Compta (hors de Documents) et mettre COMPTA_INDY=~/Compta dans le .env du Mac.',
  ].join('\n');
}

/**
 * La même vérification, avec une mémoire « déjà alerté » (`stateFile`, dans le cache) : on prévient une fois tant que ça
 * échoue, et de nouveau seulement après que ça a remarché. L'alerte n'est retenue que si `send` a réussi.
 * Renvoie ce qui s'est passé : 'ok', 'alerte' (envoyée), 'deja' (déjà signalée).
 */
export async function alertComptaAccess(stateFile: string, send: (text: string) => Promise<unknown>, dirs?: string[], ms = 5000,
  probe?: (dir: string, ms: number) => Promise<string | null>): Promise<'ok' | 'alerte' | 'deja'> {
  const text = await checkComptaAccess(dirs, ms, probe);
  const alerted = await fs.access(stateFile).then(() => true, () => false);
  if (!text) { if (alerted) await fs.rm(stateFile, { force: true }); return 'ok'; }
  if (alerted) return 'deja';
  await send(text);
  await fs.mkdir(path.dirname(stateFile), { recursive: true });
  await fs.writeFile(stateFile, new Date().toISOString());
  return 'alerte';
}
