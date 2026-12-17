// Base SQLite : ce qu'Aymeric change depuis la page (nom et phrase de chaque agent) et les demandes passées au Standardiste.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { DATA_DIR } from './config.ts';
import type { Override } from '../shared/org.ts';
import type { Ask } from '../shared/types.ts';

export const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'qg-aylabs.db'));
db.exec('PRAGMA journal_mode = WAL;');

const MIGRATIONS = [
  `CREATE TABLE agent_names (
     agent_id TEXT PRIMARY KEY, name TEXT, phrase TEXT, updated_at TEXT NOT NULL
   );`,
  `CREATE TABLE asks (
     id TEXT PRIMARY KEY, text TEXT NOT NULL, at TEXT NOT NULL, agent TEXT, why TEXT NOT NULL DEFAULT '',
     others TEXT NOT NULL DEFAULT '[]', chosen TEXT, status TEXT NOT NULL, error TEXT
   );`,
  `ALTER TABLE asks ADD COLUMN via TEXT NOT NULL DEFAULT 'qg';
   ALTER TABLE asks ADD COLUMN answer TEXT;`,
  `ALTER TABLE asks ADD COLUMN also TEXT NOT NULL DEFAULT '[]';
   ALTER TABLE asks ADD COLUMN answers TEXT;`,
  `ALTER TABLE asks ADD COLUMN steps TEXT;`,
  `CREATE TABLE usage (at TEXT NOT NULL, agent TEXT NOT NULL, cost REAL NOT NULL, ask TEXT);
   CREATE INDEX usage_at ON usage (at);`,
];

/** Le coût estimé d'un travail (en dollars, équivalent API : Claude Code le donne à chaque appel). */
export function addUsage(agent: string, cost: number | null | undefined, ask?: string): void {
  if (typeof cost !== 'number' || !Number.isFinite(cost) || cost <= 0) return;
  db.prepare('INSERT INTO usage (at, agent, cost, ask) VALUES (?, ?, ?, ?)').run(new Date().toISOString(), agent, cost, ask ?? null);
}
export interface UsageRow { agent: string; cost: number; jobs: number }
/** Par agent, depuis une date (AAAA-MM-JJ…). */
export const usageSince = (since: string, until = '9999'): UsageRow[] =>
  db.prepare('SELECT agent, SUM(cost) AS cost, COUNT(*) AS jobs FROM usage WHERE at >= ? AND at < ? GROUP BY agent ORDER BY cost DESC').all(since, until) as unknown as UsageRow[];
const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
for (let v = version; v < MIGRATIONS.length; v++) {
  db.exec('BEGIN');
  try { db.exec(MIGRATIONS[v]!); db.exec(`PRAGMA user_version = ${v + 1}`); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function overrides(): Record<string, Override> {
  const rows = db.prepare('SELECT agent_id, name, phrase FROM agent_names').all() as { agent_id: string; name: string | null; phrase: string | null }[];
  return Object.fromEntries(rows.map((r) => [r.agent_id, { name: r.name, phrase: r.phrase }]));
}

/** Enregistre le nom et/ou la phrase d'un agent ; `null` ou vide = valeur par défaut. */
export function saveOverride(id: string, o: Override): void {
  const cur = overrides()[id] ?? {};
  const name = 'name' in o ? (o.name?.trim() || null) : (cur.name ?? null);
  const phrase = 'phrase' in o ? (o.phrase?.trim() || null) : (cur.phrase ?? null);
  db.prepare(`INSERT INTO agent_names (agent_id, name, phrase, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(agent_id) DO UPDATE SET name = excluded.name, phrase = excluded.phrase, updated_at = excluded.updated_at`)
    .run(id, name, phrase, new Date().toISOString());
}

type AskRow = Omit<Ask, 'others' | 'also' | 'answers' | 'steps'> & { others: string; also: string; answers: string | null; steps: string | null };
const toAsk = (r: AskRow): Ask => ({
  ...r, others: JSON.parse(r.others) as string[], also: JSON.parse(r.also) as string[],
  answers: r.answers ? JSON.parse(r.answers) as Ask['answers'] : null,
  steps: r.steps ? JSON.parse(r.steps) as Ask['steps'] : null,
});

export function saveAsk(a: Ask): void {
  db.prepare(`INSERT INTO asks (id, text, at, agent, why, others, chosen, status, error, via, answer, also, answers, steps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET agent = excluded.agent, why = excluded.why, others = excluded.others,
      chosen = excluded.chosen, status = excluded.status, error = excluded.error, answer = excluded.answer,
      also = excluded.also, answers = excluded.answers, steps = excluded.steps`)
    .run(a.id, a.text, a.at, a.agent, a.why, JSON.stringify(a.others), a.chosen, a.status, a.error ?? null, a.via, a.answer ?? null,
      JSON.stringify(a.also ?? []), a.answers ? JSON.stringify(a.answers) : null, a.steps?.length ? JSON.stringify(a.steps) : null);
}
export const getAsk = (id: string): Ask | null => {
  const r = db.prepare('SELECT * FROM asks WHERE id = ?').get(id) as AskRow | undefined;
  return r ? toAsk(r) : null;
};
export const recentAsks = (n = 30): Ask[] => (db.prepare('SELECT * FROM asks ORDER BY at DESC LIMIT ?').all(n) as AskRow[]).map(toAsk);
/** Ce qu'Aymeric a lancé : le Standardiste s'en sert comme exemples (les corrections d'abord). */
export const choices = (n = 20): { text: string; agent: string }[] =>
  db.prepare(`SELECT text, chosen AS agent FROM asks WHERE chosen IS NOT NULL
    ORDER BY (chosen IS NOT agent) DESC, at DESC LIMIT ?`).all(n) as { text: string; agent: string }[];
