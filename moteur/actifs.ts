// Qui travaille vraiment, vu du Mac : chaque travail que le moteur fait tourner (réponse, chantier du Développeur,
// mise en ligne…) s'inscrit ici tant qu'il dure, et les sessions ouvertes dans Terminal se voient dans la liste des
// processus. Le moteur envoie cette liste au QG toutes les quelques secondes : la bulle « travaille » du labo suit les
// processus vivants, quel que soit le chemin (labo, Telegram, bouton « ouvrir une session », redémarrage du QG).
import { execFile } from 'node:child_process';

/**
 * `crew` : un sous-agent du Tech lead (« developpeur », « testeur »), une entrée de plus pour le même agent et la même
 * demande : le labo le dessine comme un équipier. `source` : l'appli du Mac qui l'a signalé (Montage Studio…).
 */
export interface Actif { agent: string; ask: string; text: string; step: string | null; since: string; crew?: string; source?: string }

const live = new Map<number, Actif & { by?: string }>();
let seq = 0;

/** Inscrit un travail ; `step` met à jour ce qu'il fait (et qui : le Déployeur prend le relais), `done` le retire. */
export function track(a: { agent: string; ask?: string; text?: string; step?: string | null; crew?: string }) {
  const key = ++seq;
  live.set(key, { agent: a.agent, ask: a.ask ?? '', text: (a.text ?? '').slice(0, 160), step: a.step ?? null, since: new Date().toISOString(), ...(a.crew ? { crew: a.crew.slice(0, 40) } : {}) });
  return {
    step(text: string, by?: string) { const x = live.get(key); if (x) Object.assign(x, { step: text.slice(0, 200), by: by && by !== x.agent ? by : undefined }); },
    done() { live.delete(key); },
  };
}

/** Le titre des sessions ouvertes par le moteur : `QG AyLabs · <nom de l'agent>` (voir launch()). */
export const SESSION_TITLE = 'QG AyLabs · ';
const seen = new Map<string, string>();

/** Les sessions Claude Code ouvertes dans Terminal pour un agent, lues dans la liste des processus. */
export function sessions(agents: { id: string; name: string }[]): Promise<Actif[]> {
  return new Promise((resolve) => execFile('ps', ['-axo', 'command='], { timeout: 5000, maxBuffer: 8 << 20, env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } }, (e, out) => {
    if (e) return resolve([]);
    // `exec claude -n <titre> --remote-control=<titre> …` : les guillemets du script ont disparu dans `ps`, et sans
    // locale UTF-8 il code les accents (« · » → M-BM-7), d'où LANG ci-dessus
    const lines = String(out).split('\n');
    const names = new Set(agents.map((a) => a.name).filter((n) => lines.some((l) => (l + ' ').includes(`--remote-control=${SESSION_TITLE}${n} `))));
    for (const k of [...seen.keys()]) if (!names.has(k)) seen.delete(k);
    resolve([...names].flatMap((n) => {
      const agent = agents.find((a) => a.name === n)!;
      if (!seen.has(n)) seen.set(n, new Date().toISOString());
      return [{ agent: agent.id, ask: '', text: 'session ouverte dans Terminal', step: 'en session avec toi', since: seen.get(n)! }];
    }));
  }));
}

/**
 * Les travaux des applis du Mac (Montage Studio…) : chacune envoie sa liste complète sur le serveur local du moteur
 * (`moteur/local.ts`) tant qu'un agent y travaille ; une liste non renouvelée depuis 60 s est oubliée (appli fermée).
 */
const externes = new Map<string, { at: number; list: Actif[] }>();
export interface ActifExterne { agent: string; ask?: string; text?: string; step?: string | null; since?: string }
export function reportExterne(source: string, list: ActifExterne[], now = Date.now()): void {
  const prev = externes.get(source)?.list ?? [];
  const at = new Date(now).toISOString();
  externes.set(source, { at: now, list: list.map((a) => ({
    agent: a.agent, ask: a.ask ?? '', text: (a.text ?? '').slice(0, 160), step: a.step ? a.step.slice(0, 200) : null,
    since: a.since ?? prev.find((p) => p.agent === a.agent)?.since ?? at, source,
  })) });
}
function externesVivants(now = Date.now()): Actif[] {
  for (const [k, v] of externes) if (now - v.at > 60_000) externes.delete(k);
  return [...externes.values()].flatMap((v) => v.list);
}

/** Tout ce qui tourne : les travaux inscrits (et l'agent qui a pris le relais), les applis du Mac, puis les sessions. */
export async function snapshot(agents: { id: string; name: string }[]): Promise<Actif[]> {
  const jobs = [...live.values()].flatMap(({ by, ...a }) => (by ? [a, { ...a, agent: by, crew: undefined }] : [a]));
  return [...jobs, ...externesVivants(), ...(await sessions(agents))];
}

/** Envoie la liste au QG dès qu'elle change, et au moins toutes les 20 s (le QG l'oublie au bout de 45 s). */
export function startBeat(agents: { id: string; name: string }[], send: (list: Actif[]) => Promise<unknown>, every = 4000): void {
  let last = '', at = 0;
  setInterval(async () => {
    const list = await snapshot(agents).catch(() => null);
    if (!list) return;
    const sig = JSON.stringify(list);
    if (sig === last && Date.now() - at < 20_000) return;
    await send(list).then(() => { last = sig; at = Date.now(); }, () => {});
  }, every).unref();
}
