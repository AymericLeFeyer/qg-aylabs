// Configuration lue dans l'environnement.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProbeHost } from '../shared/types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

// .env minimal à la racine (non versionné) : CLE=valeur par ligne ; l'environnement du processus garde la main.
const envFile = path.join(here, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
}
export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 dans Docker
export const PUBLIC_URL = process.env.PUBLIC_URL || '';
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, '..', 'data'));
/** Clé partagée avec le moteur du Mac (au moins 24 caractères) ; vide : le moteur est refusé. */
export const MOTEUR_TOKEN = process.env.MOTEUR_TOKEN || '';
/** Clé des applis de la maison (Creator Studio → la Secrétaire), au moins 24 caractères ; vide : refusées. */
export const AGENT_TOKEN = process.env.AGENT_TOKEN || '';
/** Watched (journal de films), joint en réseau local : le Vidéothécaire y range les notes choisies sur Telegram. */
export const WATCHED_URL = (process.env.WATCHED_URL || 'http://192.168.68.87:3320').replace(/\/$/, '');
/** Pas de sondage des outils (tests). */
export const NO_PROBES = process.env.NO_PROBES === '1';
/** Adresses des machines sondées : le homelab, le Mac mini, le NAS, Home Assistant. */
export const HOSTS: Record<ProbeHost, string> = {
  homelab: process.env.HOMELAB_HOST || '192.168.68.87',
  mac: process.env.MAC_HOST || '192.168.68.97',
  nas: process.env.NAS_HOST || '192.168.68.99',
  /** Home Assistant OS (ha-mcp en module complémentaire). */
  ha: process.env.HA_HOST || '192.168.68.65',
};
/** Machine où tourne le QG : le Mac en développement, le homelab dans Docker. */
export const HERE: ProbeHost = (process.env.QG_HOST as ProbeHost) || (process.platform === 'darwin' ? 'mac' : 'homelab');
/** Depuis le Mac, le homelab ne répond que sur Dockhand (:3000) : le reste n'est pas vérifiable d'ici. */
export const reachable = (host: ProbeHost, port: number): boolean => !(HERE === 'mac' && host === 'homelab' && port !== 3000);
if (process.env.DB_FILE !== ':memory:') fs.mkdirSync(DATA_DIR, { recursive: true });
