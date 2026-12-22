// Le pont avec le moteur du Mac. C'est le moteur qui se connecte au QG (flux SSE permanent), jamais
// le QG au Mac : le QG lui pousse des travaux (`job`), le moteur renvoie le résultat de chacun.
// Même principe que le relais du brainstorming de Creator Studio.
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './http.ts';
import { AGENT_TOKEN, MOTEUR_TOKEN } from './config.ts';
import type { MoteurStatus } from '../shared/types.ts';

interface Conn { res: ServerResponse; since: string; host: string | null; ping: NodeJS.Timeout }
let conn: Conn | null = null;
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();

export const status = (): MoteurStatus => ({ connected: !!conn, since: conn?.since ?? null, host: conn?.host ?? null });

/** La clé du moteur, comparée en temps constant. Sans clé configurée, personne n'entre. */
export function authorized(req: IncomingMessage): boolean {
  if (MOTEUR_TOKEN.length < 24) return false;
  const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(MOTEUR_TOKEN);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/** La clé des applis de la maison (Creator Studio) pour parler à leur agent, comparée en temps constant. */
export function appAuthorized(req: IncomingMessage): boolean {
  if (AGENT_TOKEN.length < 24) return false;
  const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(AGENT_TOKEN);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

/** Le moteur se branche : un seul à la fois, le dernier arrivé remplace l'ancien. */
export function attach(req: IncomingMessage, res: ServerResponse): void {
  if (conn) { clearInterval(conn.ping); conn.res.end(); }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.write(': bonjour\n\n');
  const host = String(req.headers['x-moteur-host'] || '').slice(0, 80) || null;
  const me: Conn = { res, since: new Date().toISOString(), host, ping: setInterval(() => res.write(': ping\n\n'), 25_000) };
  conn = me;
  console.log(`moteur connecté (${host ?? 'hôte inconnu'})`);
  req.on('close', () => {
    clearInterval(me.ping);
    if (conn === me) { conn = null; console.log('moteur déconnecté'); }
  });
}

/** Confie un travail au moteur et attend son résultat. */
export function call<T>(type: 'think' | 'launch' | 'transcribe' | 'reply' | 'notify' | 'develop' | 'local' | 'film_vu', payload: unknown, ms = 90_000): Promise<T> {
  if (!conn) return Promise.reject(new HttpError(503, 'Le moteur du Mac n’est pas connecté.'));
  const id = crypto.randomUUID();
  const job = JSON.stringify({ id, type, payload });
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new HttpError(504, 'Le moteur du Mac n’a pas répondu à temps.')); }, ms);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    conn!.res.write(`event: job\ndata: ${job}\n\n`);
  });
}

/** Le moteur rend le résultat d'un travail. */
export function settle(id: string, body: { ok?: unknown; data?: unknown; error?: unknown }): boolean {
  const p = pending.get(id);
  if (!p) return false;
  pending.delete(id);
  clearTimeout(p.timer);
  if (body.ok === true) p.resolve(body.data);
  else p.reject(new HttpError(502, `Moteur du Mac : ${String(body.error || 'échec')}`.slice(0, 300)));
  return true;
}
