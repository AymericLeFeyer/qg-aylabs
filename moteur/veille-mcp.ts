// Serveur MCP (stdio, sans SDK) de la veille YouTube du Journaliste : le seul outil de sa session de nuit.
//   node --disable-warning=ExperimentalWarning <dépôt>/moteur/veille-mcp.ts
// Env : NEWS_URL, NEWS_TOKEN (Bearer), VEILLE_JOURNAL (.jsonl, une ligne par publication acceptée), VEILLE_MAX (plafond de
// vidéos publiées « done » par ce process ; republier la même vidéo ne compte pas deux fois).
// JSON-RPC 2.0, un message par ligne : stdout ne porte que le protocole, le journal va sur stderr.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { closeBrowser, search, video, youtubeIdOf, type Period } from './youtube.ts';

export interface Deps {
  search: (query: string, limit: number, period: Period) => Promise<unknown>;
  video: (url: string) => Promise<unknown>;
  fetch: typeof fetch;
  newsUrl: string;
  newsToken: string;
  /** Fichier .jsonl des publications acceptées (null : pas de journal). */
  journal: string | null;
  max: number;
  /** Vidéos déjà publiées « done » par ce process (youtubeId, sinon adresse). */
  done: Set<string>;
}

interface Msg { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
type Reply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };
interface ToolResult { content: { type: 'text'; text: string }[]; isError?: boolean }

const stats = {
  type: 'object',
  properties: {
    views: { type: ['number', 'null'] }, likes: { type: ['number', 'null'] },
    comments: { type: ['number', 'null'] }, subscribers: { type: ['number', 'null'] },
  },
};

export const TOOLS = [
  {
    name: 'youtube_recherche',
    description: 'Cherche des vidéos sur YouTube. Rend une liste JSON : url, youtubeId, title, channel, channelUrl, published (texte relatif), views, duration, short.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Les mots cherchés' },
        limit: { type: 'number', description: 'Nombre de résultats (10 par défaut, 20 au plus)' },
        periode: { type: 'string', enum: ['week', 'month', 'any'], description: 'Mise en ligne cette semaine, ce mois, ou sans filtre (défaut : month)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'youtube_video',
    description: 'Lit la page d’une vidéo YouTube : titre, chaîne, date, durée, description, stats (vues, j’aime, commentaires, abonnés), 20 premiers commentaires, transcription. `errors` dit ce qui n’a pas pu être lu.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Adresse youtube.com ou youtu.be (ou id de 11 caractères)' } },
      required: ['url'],
    },
  },
  {
    name: 'news_publier',
    description: 'Publie dans News l’analyse d’une vidéo (status done), ou note une vidéo qui n’a pas pu être analysée (status failed, avec error). Un refus de News (créateur à éviter, déjà traitée…) dit de passer à une autre vidéo.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Adresse de la vidéo' },
        status: { type: 'string', enum: ['done', 'failed'] },
        title: { type: 'string' },
        channel: { type: 'string' },
        channelUrl: { type: ['string', 'null'] },
        publishedAt: { type: ['string', 'null'], description: 'AAAA-MM-JJ' },
        duration: { type: ['string', 'null'], description: '« 12:34 »' },
        format: { type: 'string', description: 'Format de la vidéo (tuto, test, vlog, short…)' },
        topic: { type: 'string', description: 'Le sujet en quelques mots' },
        stats,
        summary: { type: 'string', description: 'Résumé en 2 ou 3 phrases' },
        analysis: { type: 'string', description: 'Analyse détaillée, en Markdown' },
        audience: { type: 'string', description: 'Ce que disent les commentaires, à qui elle parle' },
        takeaways: { type: 'array', items: { type: 'string' }, description: 'Ce qu’on en retient' },
        idea: { type: 'string', description: 'Idée de vidéo pour AyLabs' },
        error: { type: 'string', description: 'Pourquoi elle n’a pas pu être analysée (status failed)' },
      },
      required: ['url', 'status'],
    },
  },
];

const text = (t: string, isError = false): ToolResult => (isError ? { content: [{ type: 'text', text: t }], isError } : { content: [{ type: 'text', text: t }] });
const log = (s: string) => process.stderr.write(`[veille-mcp] ${s}\n`);

/** Le message d'erreur d'une réponse de News (JSON { error | message } ou texte), ou d'une page HTML (Pangolin). */
function newsMessage(status: number, type: string, body: string): string {
  if (/text\/html/i.test(type) || /^\s*<(!doctype|html)/i.test(body)) {
    return `News a répondu une page HTML (${status}) : Pangolin demande sans doute une connexion, /api/agent/* doit passer sans elle`;
  }
  try {
    const j = JSON.parse(body) as { error?: unknown; message?: unknown };
    const m = j.error ?? j.message;
    if (typeof m === 'string' && m) return m;
  } catch { /* texte brut */ }
  return body.trim().slice(0, 500) || `HTTP ${status}`;
}

async function publish(args: Record<string, unknown>, deps: Deps): Promise<ToolResult> {
  const url = typeof args.url === 'string' ? args.url.trim() : '';
  const status = args.status;
  if (!url) return text('url manquante', true);
  if (status !== 'done' && status !== 'failed') return text('status doit valoir « done » ou « failed »', true);
  if (!deps.newsUrl || !deps.newsToken) return text('NEWS_URL ou NEWS_TOKEN manquant : publication impossible', true);
  const key = youtubeIdOf(url) ?? url;
  if (status === 'done' && !deps.done.has(key) && deps.done.size >= deps.max) {
    return text(`plafond de ${deps.max} vidéos atteint pour cette nuit : arrête-toi`, true);
  }
  // place réservée avant l'envoi (deux publications en même temps ne passent pas le plafond), rendue si News refuse
  const reserved = status === 'done' && !deps.done.has(key);
  if (reserved) deps.done.add(key);
  const release = () => { if (reserved) deps.done.delete(key); };
  let res: Response;
  try {
    res = await deps.fetch(`${deps.newsUrl.replace(/\/$/, '')}/api/agent/videos`, {
      method: 'POST',
      headers: { authorization: `Bearer ${deps.newsToken}`, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    release();
    return text(`News injoignable : ${(e as Error).message}`, true);
  }
  const type = res.headers.get('content-type') ?? '';
  const body = await res.text().catch(() => '');
  if (!res.ok || /text\/html/i.test(type)) {
    release();
    const m = newsMessage(res.status, type, body);
    return text(res.status === 409 ? m : `News refuse (${res.status}) : ${m}`, true);
  }
  if (deps.journal) {
    try {
      fs.mkdirSync(path.dirname(deps.journal), { recursive: true });
      fs.appendFileSync(deps.journal, `${JSON.stringify({ at: new Date().toISOString(), youtubeId: youtubeIdOf(url), status, body: args })}\n`);
    } catch (e) {
      log(`journal ${deps.journal} : ${(e as Error).message}`);
    }
  }
  const left = Math.max(0, deps.max - deps.done.size);
  return text(`publiée${status === 'done' ? ` (${deps.done.size}/${deps.max} ; ${left ? `encore ${left} au plus` : 'plafond atteint : arrête-toi'})` : ' (échec noté)'}`);
}

async function callTool(name: string, args: Record<string, unknown>, deps: Deps): Promise<ToolResult> {
  try {
    if (name === 'youtube_recherche') {
      const query = typeof args.query === 'string' ? args.query : '';
      if (!query.trim()) return text('query manquante', true);
      const limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
      const period: Period = args.periode === 'week' || args.periode === 'any' ? args.periode : 'month';
      return text(JSON.stringify(await deps.search(query, limit, period), null, 1));
    }
    if (name === 'youtube_video') {
      const url = typeof args.url === 'string' ? args.url : '';
      if (!youtubeIdOf(url)) return text(`adresse refusée : « ${url} » (seulement une vidéo youtube.com ou youtu.be)`, true);
      return text(JSON.stringify(await deps.video(url), null, 1));
    }
    return await publish(args, deps);
  } catch (e) {
    return text(String((e as Error).message ?? e), true);
  }
}

/** Traite un message JSON-RPC ; null pour une notification (pas de réponse). */
export async function handle(msg: Msg, deps: Deps): Promise<Reply | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;
  const ok = (result: unknown): Reply => ({ jsonrpc: '2.0', id, result });
  const ko = (code: number, message: string): Reply => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || typeof msg.method !== 'string') return isNotification ? null : ko(-32600, 'requête invalide');
  switch (msg.method) {
    case 'initialize': {
      const v = msg.params?.protocolVersion;
      return ok({ protocolVersion: typeof v === 'string' ? v : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'veille-youtube', version: '1.0.0' } });
    }
    case 'ping':
      return isNotification ? null : ok({});
    case 'tools/list':
      return ok({ tools: TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!TOOLS.some((t) => t.name === name)) return ko(-32602, `outil inconnu : ${name}`);
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Record<string, unknown>;
      return ok(await callTool(name, args, deps));
    }
    default:
      // notifications/initialized, notifications/cancelled… : rien à répondre
      return isNotification ? null : ko(-32601, `méthode inconnue : ${msg.method}`);
  }
}

async function main(): Promise<void> {
  const deps: Deps = {
    search, video, fetch,
    newsUrl: (process.env.NEWS_URL || 'https://news.lefeyer.fr').replace(/\/$/, ''),
    newsToken: process.env.NEWS_TOKEN || '',
    journal: process.env.VEILLE_JOURNAL || null,
    max: Math.max(0, Number.parseInt(process.env.VEILLE_MAX || '3', 10) || 0),
    done: new Set(),
  };
  log(`prêt (plafond ${deps.max}, journal ${deps.journal ?? 'aucun'})`);
  const pending = new Set<Promise<void>>();
  const send = (r: Reply) => process.stdout.write(`${JSON.stringify(r)}\n`);
  let closing = false;
  const finish = async (code: number) => {
    if (closing) return;
    closing = true;
    await Promise.allSettled([...pending]);
    await closeBrowser();
    process.exit(code);
  };
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg: Msg;
    try { msg = JSON.parse(line) as Msg; } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON illisible' } }); return; }
    const p = handle(msg, deps)
      .then((r) => { if (r) send(r); })
      .catch((e) => { log(`erreur : ${(e as Error).message}`); if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: String((e as Error).message) } }); })
      .finally(() => pending.delete(p));
    pending.add(p);
  });
  rl.on('close', () => void finish(0));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => void finish(0));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
