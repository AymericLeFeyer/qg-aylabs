// Le .env du dépôt, chargé en tout premier : moteur.ts l'importe avant tout autre module, car les imports d'ESM sont
// évalués avant le corps du fichier, et un module qui lit process.env à son chargement ne verrait pas le .env
// (jusqu'au 24/12, `OLLAMA_MODEL=maison` était ignoré : tous les agents locaux demandaient qwen3:14b). Une variable
// déjà posée dans l'environnement garde sa valeur.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnv(file = path.join(ROOT, '.env'), env: NodeJS.ProcessEnv = process.env): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && env[m[1]!] === undefined) env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
}

loadEnv();
