// Serveur HTTP (sans authentification : l'accès est réservé au réseau local / VPN) : sécurité, API, fichiers statiques, sondes des outils.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.ts';
import { routes, readBody, HttpError, notFound } from './http.ts';
import { PORT, HOST, PUBLIC_URL, DATA_DIR, NO_PROBES, HOSTS } from './config.ts';
import { startProbes } from './probes.ts';
import './routes.ts';
import './video.ts';
import './chiffres.ts';
import { moteurRoute } from './asks.ts';
import { appAuthorized, attach, authorized, call, settle } from './moteur.ts';
import { filmVu } from './watched.ts';
import { receiveCapture, serveCapture, startPurge } from './captures.ts';
import { mcpMessage } from './mcp.ts';

const STATIC = path.resolve(process.env.STATIC_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'));

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; script-src 'self'",
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff',
};

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  if (host === req.headers.host) return true;
  try { return !!PUBLIC_URL && host === new URL(PUBLIC_URL).host; } catch { return false; }
}

function sendFile(res: ServerResponse, file: string, cache: string) {
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': cache });
  fs.createReadStream(file).pipe(res);
}
const isFile = (file: string, base: string) => file.startsWith(base + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();

function serveFile(res: ServerResponse, pathname: string) {
  const file = path.join(STATIC, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (pathname !== '/' && isFile(file, STATIC)) {
    return sendFile(res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  if (path.extname(pathname) || /^\/api(\/|$)/.test(pathname)) throw notFound();
  const index = path.join(STATIC, 'index.html');
  if (!fs.existsSync(index)) throw new HttpError(503, 'Interface non compilée : lance « npm run build ».');
  sendFile(res, index, 'no-cache');
}

type Send = (status: number, data: unknown, headers?: Record<string, string>) => void;

async function handle(req: IncomingMessage, res: ServerResponse, url: URL, send: Send) {
  const method = req.method || 'GET';
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (url.pathname === '/healthz') return send(200, 'ok');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !sameOrigin(req)) throw new HttpError(403, 'Origine refusée');

  // le moteur du Mac : sa clé, son flux de travaux, ses résultats
  if (url.pathname.startsWith('/api/moteur/')) {
    if (!authorized(req)) throw new HttpError(401, 'Clé du moteur refusée');
    if (method === 'GET' && url.pathname === '/api/moteur/connect') return attach(req, res);
    const m = /^\/api\/moteur\/jobs\/([\w-]{1,64})$/.exec(url.pathname);
    if (method === 'POST' && m) return send(settle(m[1]!, await readBody(req)) ? 200 : 410, { ok: true });
    // une capture d'un testeur (PNG brut, pas du JSON) : gardée 7 jours, servie sous /captures/
    if (method === 'POST' && url.pathname.startsWith('/api/moteur/captures/')) {
      const saved = await receiveCapture(req, url.pathname);
      if (saved) return send(200, saved);
      throw notFound();
    }
    const out = await moteurRoute(method, url.pathname, method === 'POST' ? await readBody(req) : {});
    if (out !== undefined) return send(200, out);
    throw notFound();
  }


  // Watched : un film fini sur Plex → le Vidéothécaire demande la note sur Telegram (le moteur envoie les boutons)
  if (url.pathname === '/api/agent/videothecaire/vu' && method === 'POST') {
    if (!appAuthorized(req)) throw new HttpError(401, 'Clé refusée');
    return send(200, await call('film_vu', filmVu(await readBody(req)), 60_000));
  }

  // le serveur MCP du QG pour Ayko (JSON-RPC en réponse JSON, sans flux SSE : un GET n'ouvre rien)
  if (url.pathname === '/api/agent/mcp') {
    if (method !== 'POST') return send(405, { error: 'POST seulement' }, { allow: 'POST' });
    if (!appAuthorized(req)) throw new HttpError(401, 'Clé refusée');
    const out = await mcpMessage(await readBody(req));
    if (!out) { res.writeHead(202); return void res.end(); }
    return send(200, out);
  }

  // une appli de la maison confie une tâche à son agent (la boîte mail de Creator Studio → la Secrétaire, en local)
  const app = /^\/api\/agent\/([\w-]{1,40})$/.exec(url.pathname);
  if (app && method === 'POST') {
    if (!appAuthorized(req)) throw new HttpError(401, 'Clé refusée');
    const b = await readBody(req) as { system?: unknown; prompt?: unknown; schema?: unknown; label?: unknown };
    if (typeof b.system !== 'string' || typeof b.prompt !== 'string' || !b.prompt.trim()) throw new HttpError(400, 'system et prompt attendus');
    const schema = b.schema && typeof b.schema === 'object' ? b.schema : undefined;
    const out = await call<{ text: string }>('local', { agent: app[1], system: b.system.slice(0, 20_000), prompt: b.prompt.slice(0, 200_000), schema, label: typeof b.label === 'string' ? b.label.slice(0, 200) : undefined }, 15 * 60_000);
    return send(200, out);
  }

  if (url.pathname.startsWith('/api/')) {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readBody(req) : {};
      const out = await r.handler({ params: { ...m.groups }, body, query: url.searchParams });
      return send(200, out ?? { ok: true });
    }
    throw notFound();
  }
  // les captures des testeurs (galerie et images), avant l'interface : pas avalées par le repli de l'appli
  if ((method === 'GET' || method === 'HEAD') && url.pathname.startsWith('/captures/') && serveCapture(res, url.pathname, method === 'HEAD')) return;
  serveFile(res, url.pathname);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const send: Send = (status, data, headers = {}) => {
    const isStr = typeof data === 'string';
    res.writeHead(status, { 'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', ...headers });
    res.end(isStr ? data : JSON.stringify(data));
  };
  try {
    await handle(req, res, url, send);
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    if (!res.headersSent) send(known ? e.status : 500, { error: known ? e.message : 'Erreur serveur' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  QG AyLabs → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n  Données : ${DATA_DIR} · homelab ${HOSTS.homelab} · Mac ${HOSTS.mac}\n`);
});

const stopProbes = NO_PROBES ? () => {} : startProbes();
const stopPurge = startPurge();

function shutdown() {
  stopProbes();
  stopPurge();
  server.close();
  server.closeAllConnections?.();
  try { db.close(); } catch { /* déjà fermée */ }
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
if (process.connected) process.once('disconnect', shutdown);
