// Proxmox (hyperviseur du homelab), lu par le moteur du Mac avec un token API en LECTURE SEULE (docs/proxmox.md).
// Rien n'est configuré tant que PROXMOX_URL et PROXMOX_TOKEN ne sont pas dans le .env du Mac : tout reste alors éteint.
// Certificat auto-signé de Proxmox : PROXMOX_FINGERPRINT (empreinte SHA-256 du certificat) l'épingle, plutôt que de
// couper la vérification TLS.

import { request } from 'node:https';
import type { PeerCertificate } from 'node:tls';

export interface ProxmoxConfig { url: string; token: string; fingerprint: string | null }

/** La config lue dans l'environnement, ou null si Proxmox n'est pas branché. */
export function proxmoxConfig(env: Record<string, string | undefined> = process.env): ProxmoxConfig | null {
  const url = (env.PROXMOX_URL || '').trim().replace(/\/+$/, '').replace(/\/api2\/json$/, '');
  const token = (env.PROXMOX_TOKEN || '').trim();
  if (!url || !token) return null;
  if (!/^https:\/\//.test(url)) throw new Error('PROXMOX_URL doit commencer par https:// (ex. https://192.168.68.x:8006)');
  // le format de Proxmox : utilisateur@realm!nom-du-token=secret
  if (!/^[^@\s]+@[^!\s]+![^=\s]+=[0-9a-f-]{20,}$/i.test(token)) throw new Error('PROXMOX_TOKEN attendu sous la forme qg@pve!veilleur=<secret>');
  const fp = (env.PROXMOX_FINGERPRINT || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  return { url, token, fingerprint: fp ? fp.match(/.{2}/g)!.join(':') : null };
}

/** Un GET sur l'API de Proxmox (`/api2/json…`), réponse `data`. Seulement GET : ce client ne sait pas écrire. */
export function proxmoxGet<T>(cfg: ProxmoxConfig, path: string, timeoutMs = 15_000): Promise<T> {
  const url = new URL(`${cfg.url}/api2/json${path}`);
  return new Promise<T>((resolve, reject) => {
    const req = request(url, {
      method: 'GET',
      headers: { authorization: `PVEAPIToken=${cfg.token}`, accept: 'application/json' },
      timeout: timeoutMs,
      // empreinte épinglée : le certificat auto-signé est accepté s'il est exactement celui-là
      ...(cfg.fingerprint ? {
        rejectUnauthorized: false,
        checkServerIdentity: (_host: string, cert: PeerCertificate) =>
          cert.fingerprint256?.toUpperCase() === cfg.fingerprint ? undefined : new Error('certificat Proxmox inattendu (PROXMOX_FINGERPRINT)'),
      } : {}),
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => { body += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Proxmox ${res.statusCode}${res.statusCode === 401 ? ' (token refusé)' : res.statusCode === 403 ? ' (droit manquant au token)' : ''}`));
        try { resolve((JSON.parse(body) as { data: T }).data); } catch { reject(new Error('Proxmox : réponse illisible')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Proxmox ne répond pas')));
    req.on('error', reject);
    req.end();
  });
}
