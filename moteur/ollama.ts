// L'IA locale (Ollama, sur ce Mac) : un agent `llm: 'local'` y répond, avec les outils d'un serveur MCP s'il en a.
// Rien ne sort de la maison : ni la demande, ni les données lues par les outils. Le moteur fait la boucle :
// le modèle demande un outil, le moteur l'appelle, renvoie le résultat, jusqu'à la réponse.

import type { McpClient, McpTool } from './mcp-http.ts';
import http from 'node:http';

/** fetch par node:http, sans le délai de 5 min de fetch (undici) avant les en-têtes : Ollama, sans streaming,
 *  n'envoie rien avant d'avoir fini, et une grosse demande (le Stagiaire, ~20 k jetons) dépasse 5 min. Seul `signal` arrête. */
export const longFetch = ((url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal } = {}) =>
  new Promise<Response>((resolve, reject) => {
    const req = http.request(url, { method: init.method ?? 'GET', headers: init.headers, signal: init.signal }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(init.body);
  })) as unknown as typeof fetch;

export const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
/** Le modèle de l'IA locale : « maison », que Mac admin publie selon le mode (boost gpt-oss:20b, normal ministral-3:14b,
 *  léger ministral-3:8b, libre = rien) : la mémoire prise suit le mode, et Mac admin le garde chargé.
 *  Lu à l'appel, pas au chargement du module : les imports passent avant la lecture du .env par moteur.ts
 *  (jusqu'au 24/12, `OLLAMA_MODEL=maison` était ignoré et tout le monde demandait qwen3:14b, qui n'existe plus). */
export const localModel = () => process.env.OLLAMA_MODEL || 'maison';
/** Fenêtre de contexte : la même pour tous les clients (16 384, comme Mac admin et Ayko), sinon Ollama recharge le modèle. */
const ctx = () => Number(process.env.OLLAMA_CTX) || 16_384;
/** La réflexion du modèle : plus lente, mais il se trompe moins d'outil (OLLAMA_THINK=off pour la couper). */
const think = () => process.env.OLLAMA_THINK !== 'off';

/** Jamais proposés à un agent (local ou Claude) : supprimer, redémarrer ou recharger, sauvegardes, modules, caméras, installer des
 *  mises à jour (ha_manage_updates installe aussi ; les mises à jour se lisent par les entités `update.*`). */
const FORBIDDEN = /(remove|delete|restart|reboot|reload|backup|hacs|manage_app|manage_updates|camera)/i;
/** Un outil qui ne fait que lire (d'après le serveur, sinon d'après son nom). */
const READS = /(^|_)(get|list|search|eval|read|find|history|logs?|overview|traces?|status|info)(_|$)/i;
const WRITES = /(^|_)(set|call|manage|bulk|create|update|add|control|turn|toggle|trigger|run|fire|send)(_|$)/i;

export function isReadOnly(t: Pick<McpTool, 'name' | 'annotations'>): boolean {
  if (t.annotations?.readOnlyHint === true) return true;
  if (t.annotations?.readOnlyHint === false || t.annotations?.destructiveHint) return false;
  return READS.test(t.name) && !WRITES.test(t.name);
}

/** Les outils qu'un agent local reçoit : sa liste (noms exacts ou préfixes `ha_get_*`), jamais les interdits ; en lecture seule, seulement ceux qui lisent. */
/** `unlock` : des noms exacts d'outils interdits permis pour cet appel seulement (la routine des mises à jour HACS : `MAJ_OUTILS`). */
export function pickTools<T extends Pick<McpTool, 'name' | 'annotations'>>(tools: T[], o: { allow?: string[]; readOnly?: boolean; unlock?: string[] } = {}): T[] {
  const allowed = (n: string) => !o.allow?.length || o.allow.some((a) => (a.endsWith('*') ? n.startsWith(a.slice(0, -1)) : n === a));
  return tools.filter((t) => (!FORBIDDEN.test(t.name) || (!o.readOnly && !!o.unlock?.includes(t.name))) && allowed(t.name) && (!o.readOnly || isReadOnly(t)));
}

/** Un schéma d'outil allégé pour un petit modèle : `X | null` devient `X`, sans valeurs par défaut, descriptions coupées. */
export function compactSchema(v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) return v.map((x) => compactSchema(x, depth + 1));
  if (!v || typeof v !== 'object') return v;
  const o = { ...(v as Record<string, unknown>) };
  if (Array.isArray(o.anyOf)) {
    const rest = (o.anyOf as Record<string, unknown>[]).filter((x) => x?.type !== 'null');
    if (rest.length === 1) { const { anyOf: _, ...others } = o; return compactSchema({ ...rest[0], ...others }, depth); }
  }
  delete o.default; delete o.title; delete o.examples;
  if (typeof o.description === 'string' && o.description.length > 160) o.description = `${o.description.slice(0, 157)}…`;
  for (const [k, x] of Object.entries(o)) if (k !== 'description' && x && typeof x === 'object') o[k] = compactSchema(x, depth + 1);
  return o;
}

/** Les entity_id (`light.salon`) cités dans les arguments d'un appel. */
export function entityIds(args: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') { if (/^[a-z_]+\.[a-z0-9_]+$/.test(v)) out.push(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(args);
  return out;
}

/** Ne garde que certains paramètres d'un outil (un petit modèle s'égare dans 17 options). */
export function onlyParams(schema: unknown, keep?: string[]): unknown {
  if (!keep || !schema || typeof schema !== 'object') return schema;
  const o = schema as { properties?: Record<string, unknown>; required?: string[] };
  return { ...o, properties: Object.fromEntries(Object.entries(o.properties ?? {}).filter(([k]) => keep.includes(k))), ...(o.required ? { required: o.required.filter((k) => keep.includes(k)) } : {}) };
}

/** Le « mode bonnes pratiques strict » de ha-mcp : ses outils d'écriture de configuration (automatisations, scripts, scènes…)
 *  veulent la clé d'accusé de lecture publiée en tête de son guide (ha_get_skill_guide), qui change chaque heure.
 *  Un petit modèle ne sait pas faire cet aller-retour (le 22/12 il a demandé à Aymeric de « lancer » l'outil dans son terminal) :
 *  le moteur lit le guide et ajoute la clé lui-même ; le modèle ne voit jamais ces paramètres. */
const RECEIPT = 'BestPracticeKey';
const RECEIPT_PARAMS = [RECEIPT, 'MandatoryBPS'];
export const needsReceipt = (t: Pick<McpTool, 'inputSchema'>) => !!(t.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties?.[RECEIPT];
export function withoutReceipt(schema: unknown): unknown {
  const o = schema as { properties?: Record<string, unknown>; required?: string[] } | undefined;
  if (!o?.properties || !RECEIPT_PARAMS.some((k) => k in o.properties!)) return schema;
  return { ...o, properties: Object.fromEntries(Object.entries(o.properties).filter(([k]) => !RECEIPT_PARAMS.includes(k))), ...(o.required ? { required: o.required.filter((k) => !RECEIPT_PARAMS.includes(k)) } : {}) };
}
/** La clé d'accusé de lecture du guide de ha-mcp (null si le serveur n'en publie pas). */
export async function readReceipt(mcp: McpClient): Promise<string | null> {
  const guide = mcp.tools.find((t) => /skill_guide$/.test(t.name));
  if (!guide) return null;
  const text = await mcp.call(guide.name, {});
  return /Acknowledgment key:\s*([A-Za-z0-9_-]+)/i.exec(text)?.[1] ?? null;
}

/** Le début d'une description, coupé à la fin d'une phrase. */
function firstLines(d: string, max: number): string {
  if (d.length <= max) return d;
  const cut = d.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('\n'));
  return (end > max / 3 ? cut.slice(0, end + 1) : cut).trim();
}

/** Le JSON seul d'une réponse de Claude : sans ```json autour ni phrase avant ou après. */
export function jsonOnly(s: string): string {
  const t = s.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const a = t.search(/[[{]/);
  if (a < 0) return t;
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  return end > a ? t.slice(a, end + 1) : t;
}

/** Retire la réflexion du modèle (`<think>…</think>` de qwen3) de sa réponse. */
export const withoutThinking = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

interface Msg { role: 'system' | 'user' | 'assistant' | 'tool'; content: string; tool_calls?: { function: { name: string; arguments: unknown } }[]; tool_name?: string }
export interface LocalCall { tool: string; args: Record<string, unknown>; ok: boolean; write: boolean }
export interface LocalRun { text: string; cost: number; calls: LocalCall[] }

type Fetch = typeof fetch;

/** Une réponse de l'IA locale, avec ou sans outils MCP. `maxSteps` = nombre d'allers-retours avec les outils. */
export async function localAgent(o: {
  system: string; prompt: string; model?: string; mcp?: McpClient | null; allow?: string[]; readOnly?: boolean; params?: Record<string, string[]>;
  maxSteps?: number; timeoutMs?: number; fetch?: Fetch; onCall?: (c: LocalCall) => void;
  /** Schéma JSON imposé à la réponse (`format` d'Ollama), comme `output_config.format` chez Claude. */
  schema?: Record<string, unknown>;
}): Promise<LocalRun> {
  const f = o.fetch ?? longFetch;
  const deadline = Date.now() + (o.timeoutMs ?? 240_000);
  const tools = o.mcp ? pickTools(o.mcp.tools, { allow: o.allow, readOnly: o.readOnly }) : [];
  const byName = new Map(tools.map((t) => [t.name, t]));
  const spec = tools.map((t) => ({ type: 'function', function: { name: t.name, description: firstLines(t.description ?? '', 400), parameters: compactSchema(withoutReceipt(onlyParams(t.inputSchema ?? { type: 'object', properties: {} }, o.params?.[t.name]))) } }));
  const messages: Msg[] = [{ role: 'system', content: o.system }, { role: 'user', content: o.prompt }];
  const calls: LocalCall[] = [];
  // ce que les outils ont déjà rendu : une action ne vise qu'une entité lue là (un petit modèle invente sinon « light.saloon »)
  let read = '';
  const steps = o.maxSteps ?? 10;
  for (let step = 0; ; step++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('l’IA locale n’a pas fini à temps');
    // au dernier tour, plus d'outils : il doit répondre avec ce qu'il a
    const last = step >= steps;
    const res = await f(`${OLLAMA_URL}/api/chat`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(left),
      body: JSON.stringify({
        // « maison » reste chargé par Mac admin : un keep_alive ici le déchargerait au bout de 30 min
        ...withModel(o.model ?? localModel()), messages, stream: false, think: think(),
        options: { num_ctx: ctx(), temperature: 0.3 }, ...(spec.length && !last ? { tools: spec } : {}), ...(o.schema ? { format: o.schema } : {}),
      }),
    });
    if (!res.ok) throw new Error(`Ollama ${res.status} : ${(await res.text()).slice(0, 200)}`);
    const msg = ((await res.json()) as { message?: Msg }).message;
    if (!msg) throw new Error('Ollama n’a rien répondu');
    const wanted = last ? [] : msg.tool_calls ?? [];
    if (!wanted.length) {
      const text = withoutThinking(msg.content ?? '');
      if (!text) throw new Error('l’IA locale a rendu une réponse vide');
      return { text, cost: 0, calls };
    }
    messages.push({ role: 'assistant', content: msg.content ?? '', tool_calls: wanted });
    for (const w of wanted) {
      const name = w.function?.name ?? '';
      let args: Record<string, unknown> = {};
      try { args = typeof w.function?.arguments === 'string' ? JSON.parse(w.function.arguments) : (w.function?.arguments as Record<string, unknown>) ?? {}; } catch { /* arguments illisibles */ }
      const tool = byName.get(name);
      let content: string;
      let ok = false;
      const keep = o.params?.[name];
      if (keep) args = Object.fromEntries(Object.entries(args).filter(([k]) => keep.includes(k)));
      const unknown = tool && !isReadOnly(tool) ? entityIds(args).filter((e) => !read.includes(e)) : [];
      if (!tool || !o.mcp) content = `ERREUR : outil inconnu ou refusé (${name}). Outils permis : ${[...byName.keys()].join(', ')}`;
      else if (unknown.length) content = `ERREUR : rien n'a été fait. ${unknown.join(', ')} n'a été vu dans aucun résultat : cherche d'abord l'entité avec un outil de recherche, puis utilise son entity_id exact.`;
      else {
        try {
          for (const k of RECEIPT_PARAMS) delete args[k];
          // la clé change chaque heure : relue à chaque écriture concernée (le guide est sur ha-mcp, en local)
          const key = needsReceipt(tool) ? await readReceipt(o.mcp) : null;
          content = await o.mcp.call(name, key ? { ...args, [RECEIPT]: key } : args);
          ok = !content.startsWith('ERREUR');
        } catch (e) { content = `ERREUR : ${(e as Error).message}`; }
      }
      if (ok) read += `\n${content}`;
      const call = { tool: name, args, ok, write: !!tool && !isReadOnly(tool) };
      calls.push(call);
      o.onCall?.(call);
      // un résultat trop long noie un petit modèle : on coupe
      messages.push({ role: 'tool', tool_name: name, content: content.length > 8_000 ? `${content.slice(0, 8_000)}\n[… coupé, demande plus précis]` : content });
    }
  }
}

/** Le modèle demandé, et pour un autre que « maison » de quoi rester chargé 30 min. */
export function withModel(model: string): { model: string; keep_alive?: string } {
  return /^maison(:latest)?$/.test(model) ? { model } : { model, keep_alive: '30m' };
}

const MAISON = 'maison';
const OLLAMA_DOWN = 'Ollama ne répond pas sur le Mac (Mac admin → services)';
const absent = (model: string) => `le modèle ${model} n’est pas installé dans Ollama (Mac admin → Modèles)`;
/** Les modèles installés dans Ollama, null s'il ne répond pas. */
async function installed(f: Fetch): Promise<string[] | null> {
  try {
    const r = await f(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    return ((await r.json()) as { models?: { name: string }[] }).models?.map((m) => m.name) ?? [];
  } catch { return null; }
}
const has = (names: string[], model: string) => names.some((n) => n === model || n === `${model}:latest`);

/** Ollama répond-il, et le modèle est-il là ? (pour un message clair plutôt qu'une erreur obscure) */
export async function localReady(model = localModel(), f: Fetch = fetch): Promise<string | null> {
  const names = await installed(f);
  return !names ? OLLAMA_DOWN : has(names, model) ? null : absent(model);
}

/** Le modèle à appeler : celui demandé, ou « maison » s'il manque dans Ollama (`fallback` = le modèle manquant, à signaler).
 *  Le 24/12, un modèle fixé (qwen3:14b, désinstallé) a fait échouer toute l'équipe locale alors que « maison » était là.
 *  Une erreur claire si Ollama ne répond pas, ou si « maison » manque aussi (mode libre de Mac admin). */
export async function pickLocalModel(wanted = localModel(), f: Fetch = fetch): Promise<{ model: string; fallback?: string }> {
  const names = await installed(f);
  if (!names) throw new Error(OLLAMA_DOWN);
  if (has(names, wanted)) return { model: wanted };
  if (!/^maison(:latest)?$/.test(wanted) && has(names, MAISON)) return { model: MAISON, fallback: wanted };
  throw new Error(absent(wanted));
}
