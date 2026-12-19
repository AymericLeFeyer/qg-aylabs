// Les salaires des agents : ce que chacun consomme de l'abonnement Claude (décidé le 19/12).
// Toutes les sessions Claude du Mac laissent un journal dans ~/.claude/projects (une ligne par message, avec ses tokens) :
// celles des agents (moteur, Tech lead, Journaliste, Sysadmin, Montage Studio…) comme les tiennes. Le moteur les relit,
// attribue chaque session à un agent (ou à toi), compte les tokens et leur prix en équivalent API, jour par jour,
// et envoie le tout au QG, qui en déduit la part de chacun dans le forfait.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.join(os.homedir(), '.claude/projects');
const DAYS = 62;

/** Prix en dollars par million de tokens : entrée, sortie, lecture du cache, écriture 5 min, écriture 1 h. */
const PRICES: [RegExp, [number, number, number, number, number]][] = [
  [/fable-5-2|mythos-5-2/, [8, 40, 0.2, 10, 16]],
  [/fable|mythos/, [10, 50, 1, 12.5, 20]],
  [/opus-5-5/, [4, 20, 0.2, 5, 8]],
  [/opus-4-[0-5]\b|opus-4-1|opus-4-2/, [15, 75, 1.5, 18.75, 30]],
  [/opus/, [5, 25, 0.5, 6.25, 10]],
  [/sonnet-5-5/, [2, 10, 0.1, 2.5, 4]],
  [/sonnet-5/, [2, 10, 0.2, 2.5, 4]],
  [/sonnet/, [3, 15, 0.3, 3.75, 6]],
  [/haiku-5-5/, [0.1, 0.5, 0.01, 0.125, 0.2]],
  [/haiku/, [1, 5, 0.1, 1.25, 2]],
];

export interface Usage { input?: number; output_tokens?: number; input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } }

export function costOf(model: string, u: Usage): number {
  const p = PRICES.find(([re]) => re.test(model))?.[1];
  if (!p) return 0;
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5m = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens ?? 0) - w1h);
  return ((u.input_tokens ?? 0) * p[0] + (u.output_tokens ?? 0) * p[1] + (u.cache_read_input_tokens ?? 0) * p[2] + w5m * p[3] + w1h * p[4]) / 1e6;
}
const tokensOf = (u: Usage) => (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

/** Qui a travaillé dans cette session : un id d'agent, « aymeric » (ses propres sessions), « _moteur » (une réponse du
 *  moteur dont l'agent n'est pas noté) ou « _autre ». */
export function attribute(entry: string | undefined, first: string, names: { id: string; name: string }[], ledger: Map<string, string>, session: string): string {
  if (ledger.has(session)) return ledger.get(session)!;
  const e = entry ?? '';
  if (e === 'qg-aylabs-developpeur') return 'developpeur';
  if (e === 'qg-aylabs-journaliste') return 'journaliste';
  if (e === 'qg-aylabs-sysadmin') return 'mecano';
  if (e === 'qg-aylabs-moteur' || e === 'ai-labs-moteur') return '_moteur';
  const t = first.slice(0, 400);
  // les sessions que le moteur ouvre dans Terminal pour un agent, et celles de Montage Studio : « Tu es le Monteur… »
  const named = /Tu es (?:le |la |l[’'])\s*([\p{L} ]+?)(?: de | du | d[’']|[,.]|$)/u.exec(t)?.[1]?.trim().toLowerCase();
  if (named) { const a = names.find((x) => x.name.toLowerCase() === named); if (a) return a.id; }
  for (const a of names) if (t.includes(`QG AyLabs · ${a.name}`)) return a.id;
  if (/lancé par l'outil « montage »/.test(t)) return /^[^.]*« montage »[^.]*\.\s*Une animation|« montage » pour illustrer/.test(t) ? 'animations' : 'montage';
  if (/^Tu rédiges la description d'un short/.test(t)) return 'referenceur';
  if (/^(claude-desktop|cli|claude-vscode|relay)$/.test(e)) return 'aymeric';
  return '_autre';
}

type Day = Record<string, { cost: number; tokens: number; output: number; sessions: number }>;
interface FileStat { mtime: number; size: number; session: string; entry?: string; first: string; days: Record<string, { cost: number; tokens: number; output: number }> }

function readFile(file: string): FileStat {
  const st = fs.statSync(file);
  const out: FileStat = { mtime: st.mtimeMs, size: st.size, session: '', first: '', days: {} };
  const seen = new Set<string>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    let e: { entrypoint?: string; sessionId?: string; type?: string; timestamp?: string; requestId?: string; message?: { id?: string; model?: string; content?: unknown; usage?: Usage } };
    try { e = JSON.parse(line); } catch { continue; }
    out.entry ??= e.entrypoint;
    if (!out.session && e.sessionId) out.session = e.sessionId;
    if (!out.first && e.type === 'user') {
      const c = e.message?.content;
      out.first = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: { text?: string }) => x?.text ?? '').join(' ') : '';
      out.first = out.first.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim().slice(0, 600);
    }
    const u = e.message?.usage;
    if (e.type !== 'assistant' || !u || !e.timestamp) continue;
    // un même message s'écrit en plusieurs lignes (un bloc par ligne) avec le même usage : on le compte une fois
    const key = `${e.message?.id}:${e.requestId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const day = e.timestamp.slice(0, 10);
    const d = (out.days[day] ??= { cost: 0, tokens: 0, output: 0 });
    d.cost += costOf(e.message?.model ?? '', u); d.tokens += tokensOf(u); d.output += u.output_tokens ?? 0;
  }
  return out;
}

function walk(dir: string, since: number, acc: string[] = []): string[] {
  let list: fs.Dirent[];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const d of list) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, since, acc);
    else if (d.name.endsWith('.jsonl')) { try { if (fs.statSync(p).mtimeMs >= since) acc.push(p); } catch { /* disparu */ } }
  }
  return acc;
}

/** Le relevé : par jour, par agent (ou « aymeric », « _moteur », « _autre »). Le cache évite de relire les journaux qui n'ont pas bougé. */
export function releve(cacheDir: string, names: { id: string; name: string }[]): Record<string, Day> {
  const cacheFile = path.join(cacheDir, 'salaires-cache.json');
  const ledger = readLedger(cacheDir);
  let cache: Record<string, FileStat> = {};
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* premier passage */ }
  const since = Date.now() - DAYS * 86_400_000;
  const next: Record<string, FileStat> = {};
  for (const f of walk(ROOT, since)) {
    let st: fs.Stats;
    try { st = fs.statSync(f); } catch { continue; }
    const c = cache[f];
    try { next[f] = c && c.mtime === st.mtimeMs && c.size === st.size ? c : readFile(f); } catch { /* illisible */ }
  }
  fs.writeFileSync(cacheFile, JSON.stringify(next));
  // un sous-agent (…/<session>/subagents/x.jsonl) travaille pour la session qui l'a lancé
  const owner = (f: string) => {
    const m = /\/([0-9a-f-]{36})\/subagents\//.exec(f);
    return m ? path.join(path.dirname(path.dirname(path.dirname(f))), `${m[1]}.jsonl`) : f;
  };
  const out: Record<string, Day> = {};
  for (const [f, s] of Object.entries(next)) {
    const o = next[owner(f)] ?? s;
    const who = attribute(o.entry, o.first, names, ledger, o.session);
    const main = owner(f) === f;
    for (const [day, d] of Object.entries(s.days)) {
      const x = ((out[day] ??= {})[who] ??= { cost: 0, tokens: 0, output: 0, sessions: 0 });
      x.cost += d.cost; x.tokens += d.tokens; x.output += d.output;
      if (main) x.sessions++;
    }
  }
  return out;
}

// ─── le registre : quelle session du moteur a travaillé pour quel agent ───
const ledgerFile = (dir: string) => path.join(dir, 'salaires-sessions.jsonl');
export function noteSession(cacheDir: string, session: string | undefined, agent: string): void {
  if (!session || !agent) return;
  try { fs.appendFileSync(ledgerFile(cacheDir), `${JSON.stringify({ session, agent, at: new Date().toISOString() })}\n`); } catch { /* tant pis */ }
}
function readLedger(dir: string): Map<string, string> {
  const m = new Map<string, string>();
  try {
    for (const l of fs.readFileSync(ledgerFile(dir), 'utf8').split('\n')) {
      if (!l) continue;
      try { const x = JSON.parse(l) as { session: string; agent: string }; m.set(x.session, x.agent); } catch { /* ligne abîmée */ }
    }
  } catch { /* pas encore de registre */ }
  return m;
}

/** Toutes les 15 min : le relevé part au QG. */
export function startSalaires(cacheDir: string, names: () => { id: string; name: string }[], send: (body: unknown) => Promise<unknown>, log: (m: string) => void): void {
  const tick = () => {
    try {
      const t0 = Date.now();
      const days = releve(cacheDir, names());
      void send({ days, at: new Date().toISOString() }).then(() => { if (Date.now() - t0 > 20_000) log(`salaires : relevé en ${Math.round((Date.now() - t0) / 1000)} s`); }, (e: Error) => log(`salaires : ${e.message}`));
    } catch (e) { log(`salaires : ${(e as Error).message}`); }
  };
  setTimeout(tick, 20_000);
  setInterval(tick, 15 * 60_000).unref();
}
