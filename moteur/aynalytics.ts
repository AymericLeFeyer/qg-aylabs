// Aynalytics (statistiques des sites, sur le VPS) lu par le moteur du Mac pour l'Analyste : option A de docs/aynalytics.md.
// Le Mac tire les chiffres (le VPS ne connaît pas la maison) à travers deux verrous : le jeton d'accès Pangolin de la
// ressource du dashboard, puis le jeton en LECTURE SEULE d'Aynalytics (GET sur /api/stats/* et /api/sites seulement).
// Rien n'est réglé tant que AYNALYTICS_URL et AYNALYTICS_READ_TOKEN ne sont pas dans le .env du Mac : tout reste éteint.

/** Une adresse qu'on ne joint que par le tunnel : alias Pangolin (.internal, .home.arpa) ou IP privée. */
export function privateHost(h: string): boolean {
  if (/\.(internal|home\.arpa)$/i.test(h)) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export interface AynalyticsConfig { url: string; read: string; pangolin: { id: string; token: string } | null }

export function aynalyticsConfig(env: Record<string, string | undefined> = process.env): AynalyticsConfig | null {
  const url = (env.AYNALYTICS_URL || '').trim().replace(/\/+$/, '');
  const read = (env.AYNALYTICS_READ_TOKEN || '').trim();
  if (!url || !read) return null;
  // https:// sur internet ; http:// seulement vers une adresse privée, jointe par le client Pangolin du Mac (tunnel chiffré)
  if (!/^https:\/\//.test(url) && !(/^http:\/\//.test(url) && privateHost(new URL(url).hostname))) {
    throw new Error('AYNALYTICS_URL doit commencer par https://, ou http:// vers une adresse privée (alias .internal, 10.x, 100.x…)');
  }
  const id = (env.AYNALYTICS_PANGOLIN_TOKEN_ID || '').trim(), token = (env.AYNALYTICS_PANGOLIN_TOKEN || '').trim();
  return { url, read, pangolin: id && token ? { id, token } : null };
}

/** Les en-têtes : jeton Pangolin (ressource protégée), puis jeton en lecture seule d'Aynalytics. */
export const aynalyticsHeaders = (cfg: AynalyticsConfig): Record<string, string> => ({
  authorization: `Bearer ${cfg.read}`, accept: 'application/json',
  ...(cfg.pangolin ? { 'P-Access-Token-Id': cfg.pangolin.id, 'P-Access-Token': cfg.pangolin.token } : {}),
});

async function get<T>(cfg: AynalyticsConfig, path: string, q: Record<string, string | number> = {}): Promise<T> {
  const url = new URL(`${cfg.url}${path}`);
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: aynalyticsHeaders(cfg), redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  // Pangolin renvoie vers sa page de connexion quand son jeton manque ou est refusé
  if (res.status >= 300 && res.status < 400) throw new Error('Pangolin demande une connexion (jeton d’accès manquant ou refusé)');
  if (!res.ok) throw new Error(`Aynalytics ${res.status}${res.status === 401 ? ' (jeton en lecture seule refusé)' : ''}`);
  const text = await res.text();
  if (/^\s*<!doctype html/i.test(text)) throw new Error('Aynalytics : page HTML au lieu de chiffres (Pangolin ?)');
  return JSON.parse(text) as T;
}

/** Ce que lit l'Analyste : 30 derniers jours de tous les sites (comparés aux 30 d'avant), par site, pages et sources. */
export async function aynalyticsBrief(now = Date.now()): Promise<string> {
  let cfg: AynalyticsConfig | null;
  try { cfg = aynalyticsConfig(); } catch (e) { return `Aynalytics mal réglé sur le Mac : ${(e as Error).message}`; }
  if (!cfg) return 'Aynalytics n’est pas encore branché (jetons à régler sur le Mac : docs/aynalytics.md).';
  const range = { from: now - 30 * 86_400_000, to: now };
  const parts = await Promise.all([
    get(cfg, '/api/sites'),
    get(cfg, '/api/stats/overview', range),
    get(cfg, '/api/stats/sites', range),
    get(cfg, '/api/stats/top', { ...range, dimension: 'path', limit: 15 }),
    get(cfg, '/api/stats/top', { ...range, dimension: 'source', limit: 10 }),
    get(cfg, '/api/stats/top', { ...range, dimension: 'country', limit: 10 }),
    get(cfg, '/api/stats/engagement', range),
  ]).catch((e: Error) => e);
  if (parts instanceof Error) return `Aynalytics illisible : ${parts.message}`;
  const [sites, vueGenerale, parSite, pages, sources, pays, engagement] = parts;
  return JSON.stringify({ periode: '30 derniers jours (comparés aux 30 d’avant quand Aynalytics le donne)', sites, vueGenerale, parSite, pages, sources, pays, engagement }).slice(0, 60_000);
}
