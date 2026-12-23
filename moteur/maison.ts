// La maison : le Domoticien lit et pilote Home Assistant par ha-mcp, et l'IA locale (Ollama) pour les agents `llm: 'local'`.
// Décision d'Aymeric (2026-12-20) : aucune donnée de Home Assistant ne part chez Claude. Le Domoticien lit, analyse et agit sur ce
// Mac ; seule sa réponse (son résumé) peut ensuite aller ailleurs (Telegram, le Journaliste, le podcast).
// Depuis le 2026-12-22 (choix d'Aymeric, qwen3 trop lent), ses réponses passent par Claude (Sonnet) avec ha-mcp (claudeMcpArgs) ;
// restent en local : la météo du podcast, la ronde (sans IA) et les autres agents `llm: 'local'`.
// L'adresse de ha-mcp est au Domoticien : MCP_HOME_ASSISTANT_URL dans le .env du Mac (pas le MCP de l'app Claude).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connectMcp, type McpClient } from './mcp-http.ts';
import { LOCAL_MODEL, localAgent, localReady, pickTools, type LocalCall } from './ollama.ts';

export const RICK = 'domoticien';

/** L'adresse d'un serveur MCP pour l'IA locale : MCP_<NOM>_URL dans le .env du Mac (home-assistant → MCP_HOME_ASSISTANT_URL). */
export const mcpEnv = (server: string) => `MCP_${server.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL`;
export const mcpUrl = (server: string, env: NodeJS.ProcessEnv = process.env) => env[mcpEnv(server)]?.trim() || null;

/** Le journal de ce que les agents locaux ont appelé (sur le Mac seulement). */
const JOURNAL = path.join(os.homedir(), 'Library/Logs/qg-aylabs-local.log');
function journal(agent: string, c: LocalCall) {
  const line = `${new Date().toISOString()} ${agent} ${c.write ? 'ÉCRIT' : 'lit'} ${c.tool} ${JSON.stringify(c.args).slice(0, 400)} ${c.ok ? 'ok' : 'ÉCHEC'}\n`;
  try { fs.appendFileSync(JOURNAL, line); } catch { /* journal facultatif */ }
}

export class Indisponible extends Error {}

/** Ouvre le serveur MCP d'un agent ; une erreur `Indisponible` si l'adresse manque ou s'il ne répond pas. */
export async function openMcp(server: string): Promise<McpClient> {
  const url = mcpUrl(server);
  if (!url) throw new Indisponible(`l’adresse de ${server} n’est pas réglée (${mcpEnv(server)} dans le .env du Mac)`);
  try { return await connectMcp(url, { name: server, timeoutMs: 30_000 }); } catch (e) {
    throw new Indisponible(`le serveur MCP ${server} ne répond pas (${(e as Error).message})`);
  }
}

/** La réponse d'un agent `llm: 'local'` : Ollama, avec les outils de son serveur MCP s'il en a. `readOnly` : rien que lire (interviews, ronde). */
// Un seul modèle sur le Mac : les demandes locales passent une à une (la réunion du matin en lance plusieurs d'un coup),
// et le délai de chacune ne court qu'à partir de son tour.
let file: Promise<unknown> = Promise.resolve();
const unParUn = <T,>(f: () => Promise<T>): Promise<T> => { const p = file.then(f, f); file = p.catch(() => {}); return p; };

export function thinkLocal(o: { agent: string; system: string; prompt: string; mcp?: { server: string; tools?: string[]; params?: Record<string, string[]> }; readOnly?: boolean; maxSteps?: number; timeoutMs?: number; schema?: Record<string, unknown> }): Promise<{ text: string; cost: number; writes: number }> {
  return unParUn(() => thinkLocalNow(o));
}

async function thinkLocalNow(o: Parameters<typeof thinkLocal>[0]): Promise<{ text: string; cost: number; writes: number }> {
  const start = Date.now();
  let writes = 0, calls = 0, failed = 0;
  const run = (r: Partial<LocalRun>) => logRun({ at: new Date(start).toISOString(), agent: o.agent, ms: Date.now() - start, ok: false, calls, failed, writes, chars: 0, ...r });
  try {
    const missing = await localReady();
    if (missing) throw new Error(missing);
    const mcp = o.mcp ? await openMcp(o.mcp.server) : null;
    try {
      const r = await localAgent({
        system: o.system, prompt: o.prompt, mcp, allow: o.mcp?.tools, params: o.mcp?.params, readOnly: o.readOnly, maxSteps: o.maxSteps, timeoutMs: o.timeoutMs, schema: o.schema,
        onCall: (c) => { calls++; if (!c.ok) failed++; if (c.write) writes++; journal(o.agent, c); },
      });
      run({ ok: true, chars: r.text.length });
      return { text: r.text, cost: 0, writes };
    } finally { await mcp?.close(); }
  } catch (e) {
    run({ error: (e as Error).message.slice(0, 200) });
    throw e;
  }
}

// --- Comment s'en sort l'IA locale : une ligne par réponse (durée, outils, échec), jamais le contenu. Lu par l'Améliorateur.
export interface LocalRun { at: string; agent: string; ms: number; ok: boolean; calls: number; failed: number; writes: number; chars: number; error?: string }
export const RUNS = path.join(os.homedir(), 'Library/Logs/qg-aylabs-local-runs.jsonl');
function logRun(r: LocalRun) { if (r.agent === 'essai') return; try { fs.appendFileSync(RUNS, JSON.stringify(r) + '\n'); } catch { /* journal facultatif */ } }

export function readRuns(file = RUNS): LocalRun[] {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as LocalRun]; } catch { return []; } }); } catch { return []; }
}

/** Le bilan de l'IA locale par agent, sur `days` jours : nombre, échecs, durées, outils en erreur, dernières erreurs. */
export function localRunsBrief(runs: LocalRun[], names: Map<string, string>, now = Date.now(), days = 7): string {
  const since = now - days * 86_400_000;
  const recent = runs.filter((r) => Date.parse(r.at) >= since);
  if (!recent.length) return `Aucune réponse en IA locale ces ${days} derniers jours.`;
  const by = new Map<string, LocalRun[]>();
  for (const r of recent) by.set(r.agent, [...(by.get(r.agent) ?? []), r]);
  const s = (ms: number) => `${Math.round(ms / 1000)} s`;
  const lines = [...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([agent, rs]) => {
    const ok = rs.filter((r) => r.ok), ko = rs.filter((r) => !r.ok);
    const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
    const med = ms.length ? ms[Math.floor(ms.length / 2)]! : 0, max = ms.length ? ms[ms.length - 1]! : 0;
    const calls = rs.reduce((n, r) => n + r.calls, 0), failed = rs.reduce((n, r) => n + r.failed, 0);
    const empty = ok.filter((r) => r.chars < 40).length;
    const errs = [...new Set(ko.map((r) => r.error ?? 'échec'))].slice(-3);
    return `- ${names.get(agent) ?? agent} : ${rs.length} réponse${rs.length > 1 ? 's' : ''}, ${ko.length} échec${ko.length > 1 ? 's' : ''}` +
      (ms.length ? `, durée médiane ${s(med)} (max ${s(max)})` : '') +
      (calls ? `, ${calls} appel${calls > 1 ? 's' : ''} d'outils dont ${failed} en erreur` : '') +
      (empty ? `, ${empty} réponse${empty > 1 ? 's' : ''} presque vide${empty > 1 ? 's' : ''}` : '') +
      (errs.length ? `\n  erreurs : ${errs.join(' | ')}` : '');
  });
  return `IA locale (Ollama, ${LOCAL_MODEL}) sur ${days} jours, une demande à la fois :\n${lines.join('\n')}`;
}

// --- Un agent Claude avec les outils d'un serveur MCP (le Domoticien depuis le 2026-12-22 : qwen3 était trop lent et se perdait).
// `claude -p` ne reçoit que ce serveur (--strict-mcp-config) et la liste de l'agent ; aucun outil de Claude Code (Bash, fichiers, web).
const CLAUDE_INTERDITS = ['Bash', 'Write', 'Edit', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Task', 'Agent'];

/** Les outils MCP permis à Claude pour un agent : sa liste (sans les interdits), plus le guide des bonnes pratiques de ha-mcp
 *  (il donne la clé que ses écritures exigent) ; en lecture seule, seulement ceux qui lisent. */
export function claudeMcpTools(server: string, tools: string[], readOnly = false): string[] {
  const names = [...new Set([...tools.filter((t) => !t.includes('*')), ...(server === 'home-assistant' ? ['ha_get_skill_guide'] : [])])];
  return pickTools(names.map((name) => ({ name })), { readOnly }).map((t) => `mcp__${server}__${t.name}`);
}

/** Les arguments de `claude -p` pour un agent avec un serveur MCP (fichier de configuration écrit par `claudeMcpFile`). */
export const claudeMcpArgs = (o: { file: string; server: string; tools: string[]; readOnly?: boolean }) => [
  '--mcp-config', o.file, '--strict-mcp-config',
  '--allowedTools', claudeMcpTools(o.server, o.tools, o.readOnly).join(','), '--disallowedTools', CLAUDE_INTERDITS.join(','),
];

/** Écrit la configuration MCP (adresse de ha-mcp du .env, fichier 0600 du cache) ; `Indisponible` si l'adresse manque. */
export function claudeMcpFile(server: string, dir: string): string {
  const url = mcpUrl(server);
  if (!url) throw new Indisponible(`l’adresse de ${server} n’est pas réglée (${mcpEnv(server)} dans le .env du Mac)`);
  const file = path.join(dir, `mcp-${server}.json`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { [server]: { type: 'http', url } } }), { mode: 0o600 });
  return file;
}

/** Ce que l'agent sait de ses outils MCP (ajouté à sa consigne). `local` : IA du Mac, sinon Claude. */
export const LOCAL_TOOLS_RULES = (server: string, readOnly: boolean, local = true) => `## Tes outils
Tu as les outils du serveur ${server}${local ? ', appelés sur ce Mac (rien ne sort de la maison)' : ''}. Tu tutoies Aymeric (jamais « vous »). Lis toujours l'état réel avant de répondre : n'invente jamais un état, une valeur ni un entity_id.
Les pièces et les appareils ont des noms FRANÇAIS : cherche en français, un seul mot court à la fois (« salon », « chambre », « température », « lumière »), sans filtre d'abord ; ne traduis jamais en anglais. La recherche donne aussi l'état : souvent, une recherche suffit.
Avant d'agir, utilise l'entity_id exact lu dans un résultat.
Ne dis qu'une action est faite que si l'outil l'a confirmée ; sinon dis ce qui a échoué.
${readOnly ? 'Cette fois tu ne fais QUE lire : aucune action, aucun changement.' : `La demande d'Aymeric vaut accord : s'il te demande d'allumer, d'éteindre, de régler, d'afficher ou de créer une automatisation, fais-le, puis dis ce que tu as fait.
Si la demande est ambiguë (quelle pièce, quelle lampe) ou si une action te semble utile sans qu'il l'ait demandée, ne fais rien : propose-la et demande.
Tu ne supprimes jamais rien. Caméras : jamais.
Pour changer une automatisation : cherche-la (« chauffage »), puis lis-la EN ENTIER (ha_config_get_automation sans hash_only) pour voir tous ses déclencheurs et actions. Ne change QUE ce qu'Aymeric demande : si elle fait aussi autre chose (par ex. allumer à 8 h ET éteindre à 21 h), ne la désactive pas, retire seulement le déclencheur ou l'action visé avec python_transform et le config_hash lu. N'active ni ne modifie aucune autre automatisation. ${local ? "Le moteur s'occupe de la clé des bonnes pratiques" : "Avant d'écrire une automatisation, un script ou une scène, lis le guide (ha_get_skill_guide) : il donne la clé BestPracticeKey à passer telle quelle"} : ne la demande jamais à Aymeric.`}
${server === 'home-assistant' ? `Tu peux aussi lire : les journaux (ha_get_logs : logbook, system, error_log, supervisor pour un add-on), les intégrations et leurs réglages (ha_get_integration), les helpers (ha_config_list_helpers), la santé du système (ha_get_system_health). Les mises à jour disponibles : ha_search avec domain_filter « update » (état on = une mise à jour attend) ; tu ne les installes jamais.
` : ''}Si un outil répond par une erreur, réessaie au plus une fois autrement, sinon dis ce qui ne marche pas.`;

// --- La ronde du Domoticien, sans IA (un seul modèle Jinja lu par ha-mcp) : les vrais problèmes (fuite d'eau, fumée, gaz,
// monoxyde, alarme déclenchée : `a`), les batteries faibles (`b`), et les appareils indisponibles (`u`, plus signalés par défaut) ---
export const RONDE_TEMPLATE = `{% set ns = namespace(u=[], b=[], a=[]) %}{% for s in states %}{% if s.state == 'unavailable' %}{% set ns.u = ns.u + [{'id': s.entity_id, 'name': s.name}] %}{% endif %}{% if s.attributes.device_class == 'battery' and s.attributes.unit_of_measurement == '%' and s.state | is_number and s.state | float < 20 %}{% set ns.b = ns.b + [{'id': s.entity_id, 'name': s.name, 'level': s.state | float}] %}{% endif %}{% if s.domain == 'binary_sensor' and s.state == 'on' and s.attributes.device_class in ['moisture', 'smoke', 'gas', 'carbon_monoxide'] %}{% set ns.a = ns.a + [{'id': s.entity_id, 'name': s.name, 'kind': s.attributes.device_class}] %}{% endif %}{% if s.domain == 'alarm_control_panel' and s.state == 'triggered' %}{% set ns.a = ns.a + [{'id': s.entity_id, 'name': s.name, 'kind': 'alarm'}] %}{% endif %}{% endfor %}{{ {'u': ns.u, 'b': ns.b, 'a': ns.a} | tojson }}`;
/** Domaines trop bavards pour une alerte (boutons, mises à jour, aides…). */
const BRUIT = new Set(['button', 'update', 'event', 'scene', 'script', 'automation', 'number', 'select', 'text', 'image', 'input_button', 'conversation', 'tts', 'stt', 'wake_word', 'assist_satellite', 'camera', 'device_tracker', 'persistent_notification']);

/** Batteries qu'on recharge soi-même (téléphones, tablettes, montres) : pas d'alerte. RONDE_IGNORE = autre motif. */
const IGNORE = new RegExp(process.env.RONDE_IGNORE || 'iphone|ipad|phone|pixel|galaxy|watch|macbook|tablette', 'i');

/** Appareils hors ligne : plus d'alerte par défaut (demande d'Aymeric, 23/12 : trop de messages, Plex surtout). RONDE_HORS_LIGNE=on pour les remettre. */
export const HORS_LIGNE = process.env.RONDE_HORS_LIGNE === 'on';

/** Un vrai danger (`d:`) : signalé dès la première ronde qui le voit, même au démarrage. */
const DANGERS: Record<string, string> = {
  moisture: '💧 Fuite d’eau', smoke: '🔥 Fumée', gas: '⚠️ Gaz', carbon_monoxide: '☠️ Monoxyde de carbone', alarm: '🚨 Alarme déclenchée',
};
export const isDanger = (s: Souci) => s.id.startsWith('d:');

export interface Souci { id: string; label: string }
export function soucis(raw: string, horsLigne = HORS_LIGNE): Souci[] {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) throw new Error('réponse de la ronde illisible');
  type R = { u?: { id: string; name?: string }[]; b?: { id: string; name?: string; level?: number }[]; a?: { id: string; name?: string; kind?: string }[] };
  // ha-mcp rend { success, result: { u, b } } ; le modèle seul rend { u, b }
  const j = JSON.parse(m[0]) as R & { result?: R | string };
  const o: R = typeof j.result === 'string' ? JSON.parse(j.result) : j.result ?? j;
  const out: Souci[] = [];
  for (const a of o.a ?? []) out.push({ id: `d:${a.id}`, label: `${DANGERS[a.kind ?? ''] ?? '🚨 Alerte'} : ${a.name || a.id}` });
  if (horsLigne) for (const u of o.u ?? []) if (!BRUIT.has(u.id.split('.')[0]!)) out.push({ id: `u:${u.id}`, label: `${u.name || u.id} est hors ligne` });
  for (const b of o.b ?? []) if (!IGNORE.test(`${b.id} ${b.name ?? ''}`)) out.push({ id: `b:${b.id}`, label: `${b.name || b.id} : batterie à ${Math.round(b.level ?? 0)} %` });
  return out;
}

/** Ce qui change d'une ronde à l'autre. Un souci doit être vu deux rondes de suite (pas d'alerte pour un appareil qui clignote),
 *  sauf un danger (fuite, fumée, gaz, alarme) : tout de suite. */
export interface RondeState { seen: string[]; reported: Record<string, string> }
export function compare(prev: RondeState, now: Souci[]): { next: RondeState; nouveaux: Souci[]; regles: string[] } {
  const seen = new Set(prev.seen);
  const ids = new Set(now.map((s) => s.id));
  const nouveaux = now.filter((s) => (seen.has(s.id) || isDanger(s)) && !prev.reported[s.id]);
  const regles = Object.entries(prev.reported).filter(([id]) => !ids.has(id)).map(([, label]) => label);
  const reported: Record<string, string> = {};
  for (const [id, label] of Object.entries(prev.reported)) if (ids.has(id)) reported[id] = label;
  for (const s of nouveaux) reported[s.id] = s.label;
  return { next: { seen: [...ids], reported }, nouveaux, regles };
}

/** Le point de départ : les appareils déjà hors ligne comptent comme déjà signalés. */
export function baseline(now: Souci[]): RondeState {
  const reported: Record<string, string> = {};
  for (const s of now) if (s.id.startsWith('u:')) reported[s.id] = s.label;
  return { seen: now.map((s) => s.id), reported };
}

export function rondeMessage(nouveaux: Souci[], regles: string[]): string | null {
  if (!nouveaux.length && !regles.length) return null;
  const lines: string[] = [];
  const dangers = nouveaux.filter(isDanger), autres = nouveaux.filter((s) => !isDanger(s));
  if (dangers.length) lines.push(`🚨 ALERTE MAISON :\n${dangers.map((s) => `• ${s.label}`).join('\n')}`);
  if (autres.length) lines.push(`🏠 À regarder :\n${autres.slice(0, 15).map((s) => `• ${s.label}`).join('\n')}${autres.length > 15 ? `\n• … et ${autres.length - 15} autres` : ''}`);
  if (regles.length) lines.push(`✅ Réglé : ${regles.slice(0, 10).join(' ; ')}${regles.length > 10 ? '…' : ''}`);
  return lines.join('\n\n');
}

/** Une ronde : lit Home Assistant, compare à la précédente (fichier d'état), rend le message à envoyer ou null. */
export async function ronde(stateFile: string): Promise<string | null> {
  const mcp = await openMcp('home-assistant');
  let raw: string;
  // ha-mcp répond mais pas Home Assistant (ou la connexion casse en route) : c'est aussi « injoignable », dit une seule fois
  try { raw = await mcp.call('ha_eval_template', { template: RONDE_TEMPLATE }); } catch (e) {
    throw new Indisponible(`Home Assistant ne répond pas à ha-mcp (${(e as Error).message.slice(0, 200)})`);
  } finally { await mcp.close(); }
  if (raw.startsWith('ERREUR')) throw new Indisponible(`Home Assistant ne répond pas à ha-mcp (${raw.slice(0, 200)})`);
  const now = soucis(raw);
  let prev: RondeState;
  try { prev = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as RondeState; } catch {
    // première ronde : ce qui est déjà hors ligne est connu (pas 300 alertes d'un coup) ; les batteries faibles, si
    prev = baseline(now);
  }
  // alertes hors ligne coupées : on oublie celles déjà dites, sans envoyer de « Réglé » pour elles
  if (!HORS_LIGNE) prev = { seen: prev.seen.filter((id) => !id.startsWith('u:')), reported: Object.fromEntries(Object.entries(prev.reported).filter(([id]) => !id.startsWith('u:'))) };
  const { next, nouveaux, regles } = compare(prev, now);
  fs.writeFileSync(stateFile, JSON.stringify(next));
  return rondeMessage(nouveaux, regles);
}

/** Lance la ronde toutes les 30 min (RICK_RONDE=off pour la couper). Home Assistant injoignable : un seul message, puis un quand ça revient. */
export function startRonde(o: { cache: string; notify: (text: string) => Promise<unknown>; log: (m: string) => void; every?: number }) {
  const state = path.join(o.cache, 'maison-ronde.json');
  let down = false;
  const tick = async () => {
    // tant qu'Aymeric n'a pas réglé l'adresse, la ronde se tait
    if (!mcpUrl('home-assistant')) return;
    try {
      const msg = await ronde(state);
      if (down) { down = false; await o.notify('✅ Home Assistant répond de nouveau (ha-mcp).'); }
      if (msg) await o.notify(msg);
    } catch (e) {
      o.log(`Le Domoticien (ronde) : ${(e as Error).message}`);
      if (!down && e instanceof Indisponible) { down = true; await o.notify(`⚠️ Je n’arrive plus à lire Home Assistant : ${(e as Error).message}.`).catch(() => {}); }
    }
  };
  setTimeout(() => void tick(), 60_000).unref();
  setInterval(() => void tick(), o.every ?? 30 * 60_000).unref();
}
