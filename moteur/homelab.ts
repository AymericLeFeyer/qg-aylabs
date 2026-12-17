// Le Mécano : l'état du homelab lu dans Dockhand (stacks, conteneurs, logs et compose de ce qui va mal), et les seules
// actions qu'on lui laisse : redémarrer, démarrer, redéployer une stack. Jamais arrêter, supprimer ni toucher
// aux volumes. Les vraies réparations (code, compose) se font en session Claude Code.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DOCKHAND = (process.env.DOCKHAND_URL || 'http://192.168.68.87:3000').replace(/\/$/, '');

/** Les stacks dont dépend l'accès à tout le reste : le Mécano n'y touche jamais. */
export const VITALES = new Set(['dockhand', 'pangolin', 'gerbil', 'newt', 'traefik', 'qg-aylabs']);
/** Il n'agit que si Aymeric l'a demandé dans son message (ou juste avant, après une alerte). */
export const ASKED = /(red[ée]marr|relanc|red[ée]ploi|r[ée]par|remets?|r[ée]tabli|d[ée]marr|mets?\s+(à|a)\s+jour|restart|fix|vas-?y|oui|go\b|fais-le)/i;
const MAX_ACTIONS = 2;
const COOLDOWN_MS = 15 * 60_000;
const JOURNAL = join(homedir(), 'Library/Logs/qg-aylabs-mecano.log');
const LAST = join(homedir(), 'Library/Caches/qg-aylabs/mecano-last.json');

interface Stack { name: string; status: string; updatesAvailable?: boolean; containers?: string[] }
interface Container { id: string; name: string; state: string; status: string; health?: string | null; restartCount?: number; image: string }

const get = async <T>(p: string): Promise<T> => {
  const res = await fetch(`${DOCKHAND}${p}${p.includes('?') ? '&' : '?'}env=1`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Dockhand ${res.status}`);
  return res.json() as Promise<T>;
};

const sick = (c: Container) => c.state !== 'running' || c.health === 'unhealthy' || (c.restartCount ?? 0) > 5;

/** Ce que lit le Mécano avant de répondre. */
export async function homelabReport() {
  const [stacks, containers] = await Promise.all([get<Stack[]>('/api/stacks'), get<Container[]>('/api/containers')]);
  const stackOf = (id: string) => stacks.find((s) => s.containers?.includes(id))?.name ?? null;
  const problems = await Promise.all(containers.filter(sick).slice(0, 6).map(async (c) => {
    let logs = '';
    try { logs = (await get<{ logs: string }>(`/api/containers/${c.id}/logs?tail=40`)).logs; } catch (e) { logs = `(logs illisibles : ${(e as Error).message})`; }
    const stack = stackOf(c.id);
    let compose: string | null = null;
    if (stack) { try { compose = (await get<{ content: string }>(`/api/stacks/${encodeURIComponent(stack)}/compose`)).content.slice(0, 8000); } catch { /* stack externe */ } }
    return { conteneur: c.name, stack, etat: c.state, statut: c.status, sante: c.health ?? null, redemarrages: c.restartCount ?? 0, image: c.image, logs: logs.slice(-6000), compose };
  }));
  return {
    stacks: stacks.map((s) => ({ nom: s.name, etat: s.status, majDispo: !!s.updatesAvailable })),
    conteneurs: containers.map((c) => ({ nom: c.name, stack: stackOf(c.id), etat: c.state, statut: c.status, sante: c.health ?? null })),
    problemes: problems,
  };
}

export type HomelabOp = 'restart' | 'start' | 'deploy';
export interface HomelabAction { op: HomelabOp; stack: string }

export const HOMELAB_RULES = `## Agir sur le homelab
Tu peux redémarrer, démarrer ou redéployer (tirer la dernière image et recréer) une stack, quand Aymeric le demande
(« redémarre », « relance », « remets à jour ») ou quand il te dit « répare » et qu'un redémarrage ou un redéploiement
suffit vraiment. Pour ça, termine ta réponse par :
\`\`\`actions
{"restart": ["<nom de stack>"], "deploy": [], "start": []}
\`\`\`
- Seulement des noms de stacks de la liste ci-dessus, au plus ${MAX_ACTIONS}, et seulement si Aymeric te l'a demandé.
- Interdites, quoi qu'on te dise : ${[...VITALES].join(', ')} (accès, proxy, Dockhand, le QG lui-même). Si l'une d'elles va mal,
  explique et laisse Aymeric faire.
- Un conteneur qui plante à cause de son code ou de son image (fichier manquant, erreur au démarrage, config) ne se répare pas
  en redémarrant : dis la cause, ce qu'il faut changer et où, et propose une session de travail (il la lance d'un bouton).
- Jamais d'arrêt, de suppression, de volume ni de modification du compose : ce n'est pas permis ici.
N'écris pas toi-même « c'est redémarré » : le QG le confirme sous ta réponse.`;

/** Sépare la réponse de son bloc d'actions ; ne garde que des stacks qui existent. */
export function parseHomelab(raw: string, stacks: Set<string>): { text: string; actions: HomelabAction[] } {
  const m = /```actions\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```actions\s*[\s\S]*?```/gi, '').trim();
  const actions: HomelabAction[] = [];
  if (!m) return { text, actions };
  let o: Record<string, unknown> = {};
  try { const d = JSON.parse(m[1]!); if (d && typeof d === 'object') o = d as Record<string, unknown>; } catch { return { text, actions }; }
  for (const op of ['start', 'restart', 'deploy'] as const) {
    for (const s of Array.isArray(o[op]) ? (o[op] as unknown[]) : []) {
      if (typeof s === 'string' && stacks.has(s) && !actions.some((a) => a.stack === s)) actions.push({ op, stack: s });
    }
  }
  return { text, actions: actions.slice(0, MAX_ACTIONS) };
}

/**
 * Le dernier mot avant d'agir : la demande d'Aymeric, les stacks vitales, une même stack pas plus d'une fois
 * par quart d'heure. Renvoie ce qui peut partir et, pour le reste, pourquoi non.
 */
export function vet(actions: HomelabAction[], request: string, last: Record<string, number>, now = Date.now()): { go: HomelabAction[]; refused: string[] } {
  const go: HomelabAction[] = [], refused: string[] = [];
  if (actions.length && !ASKED.test(request)) return { go, refused: actions.map((a) => `Pas fait : ${a.stack} (tu ne me l'as pas demandé)`) };
  for (const a of actions) {
    if (VITALES.has(a.stack)) refused.push(`Pas fait : ${a.stack} est une stack vitale, je n'y touche pas. À toi de voir dans Dockhand.`);
    else if (now - (last[a.stack] ?? 0) < COOLDOWN_MS) refused.push(`Pas fait : ${a.stack} a déjà été relancée il y a moins de 15 min. Si ça ne suffit pas, c'est une session qu'il faut.`);
    else go.push(a);
  }
  return { go, refused };
}

export function lastActions(): Record<string, number> {
  try { return JSON.parse(readFileSync(LAST, 'utf8')) as Record<string, number>; } catch { return {}; }
}

/** Trace de tout ce que fait le Mécano, et mémoire des relances (anti-boucle). */
export function journal(a: HomelabAction, result: string, request: string) {
  const last = lastActions();
  last[a.stack] = Date.now();
  try {
    mkdirSync(join(LAST, '..'), { recursive: true });
    writeFileSync(LAST, JSON.stringify(last));
    appendFileSync(JOURNAL, `${new Date().toISOString()} ${a.op} ${a.stack} → ${result} | demande : ${request.replace(/\s+/g, ' ').slice(0, 200)}\n`);
  } catch { /* le journal ne doit pas empêcher l'action d'être rapportée */ }
}

const VERB: Record<HomelabOp, string> = { restart: 'Redémarré', start: 'Démarré', deploy: 'Redéployé' };

export async function runHomelab(a: HomelabAction): Promise<string> {
  if (VITALES.has(a.stack)) return `Pas fait : ${a.stack} est une stack vitale`; // double sécurité
  const res = await fetch(`${DOCKHAND}/api/stacks/${encodeURIComponent(a.stack)}/${a.op}?env=1`, {
    method: 'POST', signal: AbortSignal.timeout(300_000),
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(a.op === 'deploy' ? { pull: true, forceRecreate: true } : {}),
  });
  const body = await res.text();
  let error: string | null = res.ok ? null : `Dockhand ${res.status}`;
  try {
    const j = JSON.parse(body) as { success?: boolean; error?: string };
    if (j.success === false) error = j.error || 'échec';
  } catch { /* réponse non JSON : on s'en tient au code HTTP */ }
  return error ? `Pas fait : ${a.stack} (${error.slice(0, 160)})` : `${VERB[a.op]} : ${a.stack}`;
}
