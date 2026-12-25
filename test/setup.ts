// Chargé avant chaque fichier de test (`npm test` : --import ./test/setup.ts) : jamais la vraie base data/qg-aylabs.db.
// Base SQLite en mémoire, dossier de données temporaire (salaires, captures…) supprimé à la sortie. Les serveurs qu'un
// test démarre avec `...process.env` en héritent. server/config.ts refuse de démarrer sous test s'ils pointent sur data/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-test-data-'));
process.env.DATA_DIR = dir;
process.env.DB_FILE = ':memory:';
process.env.NO_PROBES = '1';
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
