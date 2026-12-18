// Qui travaille dans quel dépôt, en ce moment : toute session Claude Code (Terminal, appli Claude, Développeur du QG,
// Montage Studio…) écrit son journal dans ~/.claude/projects/<dossier>/<session>.jsonl à chaque échange. Un journal
// modifié il y a moins de ACTIF_MIN minutes = une session qui travaille ; on lit son dossier (`cwd`) à la fin du fichier.
// Sert au labo (« En ce moment ») et en ligne de commande : `node moteur/chantiers.ts [~/Git/qg-aylabs]` (alias
// ~/.claude/bin/qui-travaille) répond « personne » ou la liste, et sort en 1 si quelqu'un travaille dans ce dossier.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Chantier { dossier: string; depot: string; session: string; depuis: number; quoi: string }

const PROJECTS = path.join(os.homedir(), '.claude/projects');
const GIT = path.join(os.homedir(), 'Git');
export const ACTIF_MIN = 3;

/** La fin d'un journal : son dossier de travail et la dernière demande écrite par une personne. */
function tail(file: string): { cwd: string | null; quoi: string } {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, len = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n').reverse();
    let cwd: string | null = null, quoi = '';
    for (const l of lines) {
      if (!l.startsWith('{')) continue;
      try {
        const e = JSON.parse(l) as { cwd?: string; type?: string; message?: { content?: unknown } };
        if (!cwd && e.cwd) cwd = e.cwd;
        const c = e.message?.content;
        const texte = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: { type?: string; text?: string }) => (b.type === 'text' ? b.text ?? '' : '')).join(' ') : '';
        if (!quoi && e.type === 'user' && texte.trim() && !texte.trimStart().startsWith('<')) quoi = texte.replace(/\s+/g, ' ').trim().slice(0, 140);
        if (cwd && quoi) break;
      } catch { /* ligne coupée au début du morceau lu */ }
    }
    return { cwd, quoi };
  } catch { return { cwd: null, quoi: '' }; } finally { if (fd !== null) fs.closeSync(fd); }
}

/** Les sessions actives dans ~/Git (une par journal récent), la plus récente d'abord. */
export function chantiers(now = Date.now(), minutes = ACTIF_MIN): Chantier[] {
  const out: Chantier[] = [];
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(PROJECTS); } catch { return []; }
  for (const d of dirs) {
    const dir = path.join(PROJECTS, d);
    let files: string[] = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const file = path.join(dir, f);
      let mtime = 0;
      try { mtime = fs.statSync(file).mtimeMs; } catch { continue; }
      if (now - mtime > minutes * 60_000) continue;
      const { cwd, quoi } = tail(file);
      if (!cwd || !(cwd === GIT || cwd.startsWith(GIT + path.sep))) continue;
      const depot = path.relative(GIT, cwd).split(path.sep)[0] || '~/Git';
      out.push({ dossier: cwd, depot, session: f.replace(/\.jsonl$/, ''), depuis: Math.round((now - mtime) / 1000), quoi });
    }
  }
  return out.sort((a, b) => a.depuis - b.depuis);
}

// en ligne de commande
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const sauf = (() => { const i = args.indexOf('--sauf'); return i >= 0 ? args.splice(i, 2)[1] : process.env.CLAUDE_SESSION_ID; })();
  const cible = args[0] ? path.resolve(args[0].replace(/^~(?=$|\/)/, os.homedir())) : null;
  const liste = chantiers().filter((c) => c.session !== sauf && (!cible || c.dossier === cible || c.dossier.startsWith(cible + path.sep)));
  if (!liste.length) { console.log(cible ? `Personne ne travaille dans ${cible}.` : 'Personne ne travaille dans ~/Git.'); process.exit(0); }
  for (const c of liste) console.log(`${c.depot}\tactif il y a ${c.depuis} s\tsession ${c.session.slice(0, 8)}\t${c.quoi}`);
  process.exit(cible ? 1 : 0);
}
