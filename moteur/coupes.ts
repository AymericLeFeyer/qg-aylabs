// Chantiers coupés : le moteur note chaque travail du Développeur tant qu'il dure (fichier du cache). S'il redémarre
// pendant ce temps, le travail est mort avec lui : au démarrage suivant, ce qui reste noté est « coupé », Aymeric est
// prévenu, et les commits restés sur le Mac repartent en ligne.
import fs from 'node:fs';

export interface EnCours { ask: string; repo: string; name: string; agent: string; text: string; at: string; last: string }

const read = (file: string): Record<string, EnCours> => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, EnCours>; } catch { return {}; }
};
const write = (file: string, all: Record<string, EnCours>) => fs.writeFileSync(file, JSON.stringify(all, null, 2), { mode: 0o600 });

/** Le chantier commence, ou avance d'une étape. */
export function note(file: string, e: EnCours): void { write(file, { ...read(file), [e.ask]: e }); }
export function step(file: string, ask: string, last: string): void {
  const all = read(file);
  if (all[ask]) { all[ask].last = last.slice(0, 200); write(file, all); }
}
/** Le chantier est fini (bien ou mal) : on l'oublie. */
export function forget(file: string, ask: string): void {
  const all = read(file);
  if (all[ask]) { delete all[ask]; write(file, all); }
}
/** Au démarrage : les chantiers restés notés sont coupés ; le fichier est vidé. */
export function takeOrphans(file: string): EnCours[] {
  const list = Object.values(read(file));
  if (list.length) write(file, {});
  return list;
}

/** Ce qu'on dit à Aymeric (QG et Telegram). */
export function cutMessage(e: EnCours, left: { commits: string[]; canShip: boolean; why: string }, shipped: { ok: boolean; text: string } | null): string {
  const lines = [`Chantier coupé (le moteur du Mac a redémarré pendant le travail), après l’étape « ${e.last} ».`];
  if (!left.commits.length) lines.push(`Aucun commit en attente dans ${e.repo} : rien n’a été perdu en ligne, mais le travail n’est peut-être pas fini. Redemande-le si besoin.`);
  else if (shipped) lines.push(`${left.commits.length > 1 ? `${left.commits.length} commits étaient restés` : 'Un commit était resté'} sur le Mac (${left.commits.map((c) => c.split(' ')[0]).join(', ')}) : mise en ligne relancée. Le Déployeur : ${shipped.text}`);
  else lines.push(`Commits restés sur le Mac (${left.commits.map((c) => c.split(' ')[0]).join(', ')}), pas remis en ligne : ${left.why}.`);
  return lines.join('\n');
}
