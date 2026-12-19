// Le moteur se relance tout seul sur le nouveau code de qg-aylabs : dès que le dépôt du Mac a avancé (commit mis en ligne,
// donc poussé sur origin/main) et qu'aucun chantier ne tourne. Un redémarrage pendant un travail tue le Développeur : on
// vérifie qu'aucun `claude` n'est un enfant du moteur (pgrep -P <pid> -f claude vide) et qu'aucun dépôt n'est occupé.
// Le moteur sort, launchd (KeepAlive) le relance, et le nouveau moteur prévient sur Telegram. RELANCE=off pour couper.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const git = (dir: string, args: string[]) => new Promise<string>((resolve, reject) =>
  execFile('git', ['-C', dir, ...args], { timeout: 15_000 }, (e, out) => (e ? reject(e) : resolve(String(out).trim()))));

/** Aucun `claude` lancé par le moteur (code 1 de pgrep = rien trouvé). */
export const noClaudeChild = (pid = process.pid) => new Promise<boolean>((resolve) =>
  execFile('pgrep', ['-P', String(pid), '-f', 'claude'], { timeout: 10_000 }, (e, out) => resolve(!!e && !String(out).trim())));

/** Le nouveau code peut-il être pris : HEAD a changé, il est sur origin/main (mis en ligne) et rien ne traîne dans le dépôt. */
export async function newCode(root: string, from: string): Promise<string | null> {
  const head = await git(root, ['rev-parse', '--short', 'HEAD']);
  if (head === from) return null;
  const pushed = await git(root, ['merge-base', '--is-ancestor', 'HEAD', 'origin/main']).then(() => true, () => false);
  if (!pushed) return null;
  if ((await git(root, ['status', '--porcelain', '--untracked-files=no'])) !== '') return null;
  return head;
}

export interface Relance { from: string; to: string; at: string }

/** À lancer au démarrage : rend la relance d'avant (pour le message Telegram) et surveille la suivante. */
export async function startRelance(o: { root: string; cache: string; busy: () => boolean; log: (m: string) => void; every?: number }): Promise<{ head: string; previous: Relance | null }> {
  const file = path.join(o.cache, 'moteur-relance.json');
  let previous: Relance | null = null;
  try { previous = JSON.parse(fs.readFileSync(file, 'utf8')) as Relance; fs.rmSync(file); } catch { /* pas de relance avant */ }
  const head = await git(o.root, ['rev-parse', '--short', 'HEAD']).catch(() => '');
  if (!head || process.env.RELANCE === 'off') return { head, previous };
  const timer = setInterval(() => {
    void (async () => {
      const to = await newCode(o.root, head).catch(() => null);
      if (!to || o.busy() || !(await noClaudeChild())) return;
      // un chantier a pu démarrer pendant la vérification
      if (o.busy() || !(await noClaudeChild())) return;
      fs.mkdirSync(o.cache, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ from: head, to, at: new Date().toISOString() } satisfies Relance));
      o.log(`relance du moteur : ${head} → ${to}, aucun chantier en cours`);
      clearInterval(timer);
      process.exit(0); // launchd (KeepAlive) relance le moteur sur le nouveau code
    })();
  }, o.every ?? 60_000);
  timer.unref();
  return { head, previous };
}
