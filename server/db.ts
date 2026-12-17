// Base SQLite : ce qu'Aymeric change depuis la page (nom et phrase de chaque agent).
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { DATA_DIR } from './config.ts';
import type { Override } from '../shared/org.ts';

export const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'ayquipe.db'));
db.exec('PRAGMA journal_mode = WAL;');

const MIGRATIONS = [
  `CREATE TABLE agent_names (
     agent_id TEXT PRIMARY KEY, name TEXT, phrase TEXT, updated_at TEXT NOT NULL
   );`,
];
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
