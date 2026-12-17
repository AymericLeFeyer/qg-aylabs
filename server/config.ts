// Configuration lue dans l'environnement.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ProbeHost } from '../shared/types.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 dans Docker
export const PUBLIC_URL = process.env.PUBLIC_URL || '';
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(here, '..', 'data'));
/** Pas de sondage des outils (tests). */
export const NO_PROBES = process.env.NO_PROBES === '1';
/** Adresses des machines sondées : le homelab, le Mac mini, le NAS. */
export const HOSTS: Record<ProbeHost, string> = {
  homelab: process.env.HOMELAB_HOST || '192.168.68.87',
  mac: process.env.MAC_HOST || '192.168.68.97',
  nas: process.env.NAS_HOST || '192.168.68.99',
};
if (process.env.DB_FILE !== ':memory:') fs.mkdirSync(DATA_DIR, { recursive: true });
