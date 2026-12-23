// Le Mécano : l'état du homelab lu dans Dockhand (stacks, conteneurs, logs et compose de ce qui va mal) et celui des
// services du Mac (Mac admin), et les seules actions qu'on lui laisse : redémarrer, démarrer, redéployer une stack ;
// relancer ou démarrer un service du Mac (moteur/macadmin.ts). Jamais arrêter, supprimer ni toucher aux volumes.
// Les vraies réparations (code, compose) se font en session Claude Code.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MAC_INTERDITS, macForbidden, macServices, macSummary, restartMacService } from './macadmin.ts';
import { isCheck, isExplicitOrder } from './intervention.ts';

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

/** Ce que lit le Mécano avant de répondre : Dockhand et les services du Mac. Une lecture qui échoue dit pourquoi
 *  (`dockhand` / `servicesMac` en texte) au lieu de faire tomber tout le rapport. */
export async function homelabReport() {
  const [dock, mac] = await Promise.all([
    Promise.all([get<Stack[]>('/api/stacks'), get<Container[]>('/api/containers')]).catch((e: Error) => e),
    macServices().catch((e: Error) => e),
  ]);
  const servicesMac = mac instanceof Error ? `illisible : ${mac.message}` : macSummary(mac);
  if (dock instanceof Error) return { dockhand: `illisible : ${dock.message} (homelab injoignable ?)`, stacks: [], conteneurs: [], problemes: [], servicesMac };
  const [stacks, containers] = dock;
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
    servicesMac,
  };
}

export type HomelabOp = 'restart' | 'start' | 'deploy';
/** Une action sur une stack de Dockhand ; `kind: 'mac'` = sur un service du Mac (`stack` porte alors son id Mac admin). */
export interface HomelabAction { op: HomelabOp; stack: string; kind?: 'mac' }
/** La clé d'une action dans la mémoire anti-boucle (un service du Mac ne se confond pas avec une stack du même nom). */
const keyOf = (a: HomelabAction) => (a.kind === 'mac' ? `mac:${a.stack}` : a.stack);
const label = (a: HomelabAction) => (a.kind === 'mac' ? `${a.stack} (Mac)` : a.stack);

export const HOMELAB_RULES = `## Lire d'abord, toujours
Tout ce qui est ci-dessus (Dockhand, logs, services du Mac, Proxmox et ses sauvegardes, nœuds) vient d'être lu pour toi.
Quand Aymeric dit « regarde », « fais-moi un rapport », « pourquoi … plante », réponds tout de suite avec ce que tu y lis :
quoi, depuis quand, la cause, en citant ce que tu as lu (la ligne de log, la tâche et sa date, le chiffre). Une lecture ne
demande ni tâche ni GO, et ne se remet jamais à plus tard.
Si une lecture a échoué, dis laquelle et l'erreur exacte (ex. « tâches du nœud minix illisibles : Proxmox 403, droit manquant
au token »), puis rapporte tout le reste. Jamais « je n'ai pas pu lire » sans dire quoi et pourquoi.

## Agir sur le homelab et le Mac
Tu peux redémarrer, démarrer ou redéployer (tirer la dernière image et recréer) une stack, et relancer ou démarrer un
service du Mac (Whisper, Ollama, SearXNG… : « servicesMac », par son id), quand Aymeric le demande (« redémarre »,
« relance », « remets à jour ») ou quand il te dit « répare » et qu'une relance suffit vraiment. Pour ça, termine ta
réponse par :
\`\`\`actions
{"restart": ["<nom de stack>"], "deploy": [], "start": [], "services": [{"service": "<id du service du Mac>", "action": "restart"}]}
\`\`\`
- Seulement des stacks et des services de la liste ci-dessus, au plus ${MAX_ACTIONS} en tout, et seulement si Aymeric te l'a demandé.
- « Vérifie que … », « est-ce que X tourne ? » : une lecture, pas une demande d'agir. Réponds avec ce que tu lis, sans bloc actions.
- Un service du Mac : "action" vaut "restart" ou "start", rien d'autre (jamais l'arrêter).
- Interdits, quoi qu'on te dise : les stacks ${[...VITALES].join(', ')} (accès, proxy, Dockhand, le QG lui-même) et, sur le Mac,
  ${[...MAC_INTERDITS].filter((x) => !x.includes('.')).join(', ')} (le moteur du QG, c'est toi ; Mac admin fait la relance).
  Si l'un d'eux va mal, explique et laisse Aymeric faire.
- Une même stack ou un même service : pas deux fois en 15 min. Si ça retombe, c'est une session qu'il faut.
- Un conteneur ou un service qui plante à cause de son code, de son image ou de sa config (fichier manquant, erreur au
  démarrage) ne se répare pas en relançant : dis la cause, ce qu'il faut changer et où, et propose une session de travail
  (il la lance d'un bouton).
- Jamais d'arrêt, de suppression, de volume ni de modification du compose : ce n'est pas permis ici.
N'écris pas toi-même « c'est redémarré » : le QG le confirme sous ta réponse.`;

/** Les cibles permises lues dans le rapport `homelab:` (son JSON) : noms des stacks, ids des services du Mac. */
export function homelabTargets(body: string): { stacks: Set<string>; services: Set<string> } {
  const stacks = new Set<string>(), services = new Set<string>();
  try {
    const r = JSON.parse(body) as { stacks?: { nom: string }[]; servicesMac?: { id: string }[] | string };
    for (const s of r.stacks ?? []) stacks.add(s.nom);
    if (Array.isArray(r.servicesMac)) for (const s of r.servicesMac) services.add(s.id.toLowerCase());
  } catch { /* rapport illisible : aucune cible */ }
  return { stacks, services };
}

/** Sépare la réponse de son bloc d'actions ; ne garde que des stacks et des services du Mac (ids) qui existent. */
export function parseHomelab(raw: string, stacks: Set<string>, services: Set<string> = new Set()): { text: string; actions: HomelabAction[] } {
  const m = /```actions\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```actions\s*[\s\S]*?```/gi, '').trim();
  const actions: HomelabAction[] = [];
  if (!m) return { text, actions };
  let o: Record<string, unknown> = {};
  try { const d = JSON.parse(m[1]!); if (d && typeof d === 'object') o = d as Record<string, unknown>; } catch { return { text, actions }; }
  for (const op of ['start', 'restart', 'deploy'] as const) {
    for (const s of Array.isArray(o[op]) ? (o[op] as unknown[]) : []) {
      if (typeof s === 'string' && stacks.has(s) && !actions.some((a) => !a.kind && a.stack === s)) actions.push({ op, stack: s });
    }
  }
  // les services du Mac : {"service": "whisper", "action": "restart"} ; jamais « stop »
  for (const x of Array.isArray(o.services) ? (o.services as unknown[]) : []) {
    if (!x || typeof x !== 'object') continue;
    const { service, action = 'restart' } = x as { service?: unknown; action?: unknown };
    if (typeof service !== 'string' || (action !== 'restart' && action !== 'start')) continue;
    const id = service.trim().toLowerCase();
    if (services.has(id) && !actions.some((a) => a.kind === 'mac' && a.stack === id)) actions.push({ op: action, stack: id, kind: 'mac' });
  }
  return { text, actions: actions.slice(0, MAX_ACTIONS) };
}

/**
 * Le dernier mot avant d'agir : la demande d'Aymeric, les stacks vitales et les services du Mac interdits, une même
 * stack ou un même service pas plus d'une fois par quart d'heure. Renvoie ce qui peut partir et, pour le reste, pourquoi non.
 */
export function vet(actions: HomelabAction[], request: string, last: Record<string, number>, now = Date.now()): { go: HomelabAction[]; refused: string[] } {
  const go: HomelabAction[] = [], refused: string[] = [];
  if (actions.length && !ASKED.test(request)) return { go, refused: actions.map((a) => `Pas fait : ${label(a)} (tu ne me l'as pas demandé)`) };
  // « vérifie que gitea a bien redémarré » : une lecture, son « redémarré » n'est pas un ordre (23/12)
  if (actions.length && isCheck(request) && !isExplicitOrder(request)) return { go, refused: actions.map((a) => `Pas fait : ${label(a)} (tu m'as demandé de vérifier, pas d'agir)`) };
  for (const a of actions) {
    if (a.kind === 'mac') {
      if (macForbidden(a.stack)) refused.push(`Pas fait : ${label(a)}, c'est le moteur du QG ou Mac admin lui-même, je n'y touche pas. À toi de voir dans Mac admin.`);
      else if (a.op !== 'restart' && a.op !== 'start') refused.push(`Pas fait : ${label(a)}, sur le Mac je ne fais que relancer ou démarrer.`);
      else if (now - (last[keyOf(a)] ?? 0) < COOLDOWN_MS) refused.push(`Pas fait : ${label(a)} a déjà été relancé il y a moins de 15 min. Si ça ne suffit pas, c'est une session qu'il faut.`);
      else go.push(a);
    } else if (VITALES.has(a.stack)) refused.push(`Pas fait : ${a.stack} est une stack vitale, je n'y touche pas. À toi de voir dans Dockhand.`);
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
  last[keyOf(a)] = Date.now();
  try {
    mkdirSync(join(LAST, '..'), { recursive: true });
    writeFileSync(LAST, JSON.stringify(last));
    appendFileSync(JOURNAL, `${new Date().toISOString()} ${a.op} ${keyOf(a)} →${result} | demande : ${request.replace(/\s+/g, ' ').slice(0, 200)}\n`);
  } catch { /* le journal ne doit pas empêcher l'action d'être rapportée */ }
}

const VERB: Record<HomelabOp, string> = { restart: 'Redémarré', start: 'Démarré', deploy: 'Redéployé' };

export async function runHomelab(a: HomelabAction): Promise<string> {
  // un service du Mac : Mac admin (les interdits sont revérifiés dans restartMacService)
  if (a.kind === 'mac') return a.op === 'deploy' ? `Pas fait : ${label(a)}, seulement relancer ou démarrer` : restartMacService(a.stack, a.op);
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
