// Les services natifs du Mac (Whisper, Ollama, SearXNG…), tenus par Mac admin (~/Git/mac-admin, http://127.0.0.1:8090) :
// chacun est un agent launchd. Le Sysadmin lit leur état (GET /api/services) et peut seulement relancer ou démarrer
// un service arrêté (POST /api/services/:id/restart|start). Jamais arrêter (`stop`), jamais le moteur du QG lui-même
// (il se couperait en pleine réponse), jamais Mac admin (celui qui fait la relance). Les garde-fous communs avec
// les stacks (demande d'Aymeric, 15 min entre deux relances, journal) sont dans moteur/homelab.ts.

export const MAC_ADMIN_URL = () => (process.env.MAC_ADMIN_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');

/** Jamais relancés par le Sysadmin : le moteur du QG (lui-même) et Mac admin (qui fait la relance). Ids et labels launchd. */
export const MAC_INTERDITS = new Set(['qg-moteur', 'fr.aylabs.qg-moteur', 'mac-admin', 'fr.aylabs.mac-admin']);
export const macForbidden = (id: string) => MAC_INTERDITS.has(id.trim().toLowerCase());

export type MacOp = 'restart' | 'start';

/** Un service tel que Mac admin le décrit (`describe` dans mac-admin/server/services.js). */
export interface MacService {
  id: string; name: string; label?: string; port?: number | null;
  /** running | degraded (tourne mais ne répond pas) | crashed | stopped */
  status: string;
  health?: { ok?: boolean; status?: number; error?: string } | null;
  launchd?: { loaded?: boolean; state?: string; pid?: number | null; lastExit?: number | string | null; runs?: number } | null;
}

type Fetch = typeof fetch;

/** L'état des services du Mac, ou une erreur qui dit pourquoi on n'a pas pu le lire. */
export async function macServices(fetcher: Fetch = fetch): Promise<MacService[]> {
  let res: Response;
  try { res = await fetcher(`${MAC_ADMIN_URL()}/api/services`, { signal: AbortSignal.timeout(15_000) }); } catch (e) {
    throw new Error(`Mac admin ne répond pas (${MAC_ADMIN_URL()} : ${(e as Error).message})`);
  }
  if (!res.ok) throw new Error(`Mac admin a répondu ${res.status}`);
  return await res.json() as MacService[];
}

/** Les services réduits pour être lus par le Sysadmin : `id` est le nom à mettre dans le bloc d'actions. */
export function macSummary(list: MacService[]) {
  return list.map((s) => ({
    id: s.id, nom: s.name, etat: s.status,
    repond: s.health ? s.health.ok ?? null : null,
    dernierCodeSortie: s.launchd?.lastExit ?? null,
    relancable: !macForbidden(s.id) && !macForbidden(s.label ?? ''),
  }));
}

/** Un service qui ne va pas (arrêté, planté, ou qui tourne sans répondre). */
export const macSick = (s: MacService) => s.status !== 'running' || s.health?.ok === false;

/**
 * Relance (ou démarre) un service du Mac par Mac admin. Refuse les services interdits sans rien appeler.
 * Renvoie la ligne à mettre sous la réponse (« Relancé : Whisper (Mac) » ou « Pas fait : … »).
 */
export async function restartMacService(id: string, op: MacOp = 'restart', fetcher: Fetch = fetch): Promise<string> {
  if (macForbidden(id)) return `Pas fait : ${id} (Mac) est interdit (le moteur du QG ou Mac admin lui-même)`;
  if (op !== 'restart' && op !== 'start') return `Pas fait : ${id} (Mac), seulement relancer ou démarrer`;
  let res: Response;
  try {
    res = await fetcher(`${MAC_ADMIN_URL()}/api/services/${encodeURIComponent(id)}/${op}`, {
      method: 'POST', signal: AbortSignal.timeout(60_000), headers: { accept: 'application/json' },
    });
  } catch (e) { return `Pas fait : ${id} (Mac admin ne répond pas : ${(e as Error).message})`; }
  const body = await res.text();
  let j: Partial<MacService> & { error?: string } = {};
  try { j = JSON.parse(body); } catch { /* réponse non JSON : on s'en tient au code HTTP */ }
  if (!res.ok) return `Pas fait : ${id} (Mac admin ${res.status}${j.error ? ` : ${j.error.slice(0, 160)}` : ''})`;
  const name = j.name || id;
  const verb = op === 'start' ? 'Démarré' : 'Relancé';
  // Mac admin renvoie l'état juste après la commande : launchd peut mettre quelques secondes à le relever
  return `${verb} : ${name} (Mac)${j.status && j.status !== 'running' ? `, état juste après : ${j.status} (à revérifier dans une minute)` : ''}`;
}
