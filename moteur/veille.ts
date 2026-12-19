// La ronde du Veilleur : toutes les 10 minutes, regarde le homelab (Dockhand, et Proxmox s'il est branché) et le Mac (Mac admin),
// et écrit sur Telegram seulement quand quelque chose tombe ou se rétablit.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { alertComptaAccess } from './compta.ts';
import { ignoredGuests, proxmoxConfig, proxmoxGet, proxmoxProblems, type ProxmoxConfig, type PveResource } from './proxmox.ts';

export interface Container { name: string; state: string; health?: string | null; restartCount?: number }
export interface Service { id: string; name: string; status: string; health?: { ok?: boolean } | null }

/** Ce qui ne va pas, une ligne par souci, indexée par une clé stable. */
export function problems(containers: Container[] | null, services: Service[] | null): Map<string, string> {
  const out = new Map<string, string>();
  if (containers === null) out.set('dockhand', 'Dockhand ne répond pas (homelab injoignable ?)');
  for (const c of containers ?? []) {
    if (c.state === 'restarting') out.set(`c:${c.name}`, `${c.name} redémarre en boucle (${c.restartCount ?? '?'} fois)`);
    else if (c.state !== 'running') out.set(`c:${c.name}`, `${c.name} est arrêté (${c.state})`);
    else if (c.health === 'unhealthy') out.set(`c:${c.name}`, `${c.name} tourne mais ne va pas bien`);
  }
  if (services === null) out.set('mac-admin', 'Mac admin ne répond pas');
  for (const s of services ?? []) {
    if (s.status !== 'running') out.set(`s:${s.id}`, `${s.name} (Mac) est arrêté`);
    else if (s.health && s.health.ok === false) out.set(`s:${s.id}`, `${s.name} (Mac) ne répond plus`);
  }
  return out;
}

/** Le message à envoyer quand l'état change, ou null s'il n'y a rien de neuf. */
export function message(before: Record<string, string>, now: Map<string, string>): string | null {
  const fresh = [...now].filter(([k]) => !(k in before)).map(([, v]) => `• ${v}`);
  const healed = Object.entries(before).filter(([k]) => !now.has(k)).map(([, v]) => `• ${v.replace(/ (est arrêté|redémarre en boucle|tourne mais ne va pas bien|ne répond (plus|pas)|indisponible|\(\d+ %\)).*$/, '')}`);
  if (!fresh.length && !healed.length) return null;
  return [
    ...(fresh.length ? ['⚠️ Ça ne va pas :', ...fresh] : []),
    ...(healed.length ? [`${fresh.length ? '\n' : ''}✅ Rétabli :`, ...healed] : []),
  ].join('\n');
}

const STATE = join(homedir(), 'Library/Caches/qg-aylabs/veille.json');
const DOCKHAND = 'http://192.168.68.87:3000/api/containers?env=1';
const MAC_ADMIN = 'http://127.0.0.1:8090/api/services';

async function json<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return res.ok ? (await res.json()) as T : null;
  } catch { return null; }
}

export interface VeilleOptions {
  /** Tester aussi que le Comptable peut lire ses exports (~/Documents/Indy) : `state` = fichier « déjà alerté » dans le
   *  cache ; `notify` = où envoyer l'alerte (le Comptable plutôt que le Sysadmin : ce n'est rien à réparer pour lui). */
  compta?: { state: string; notify?: (text: string) => Promise<unknown> };
}

export function startVeille(send: (text: string) => Promise<unknown>, log: (s: string) => void, everyMs = 10 * 60_000, opts: VeilleOptions = {}) {
  let before: Record<string, string> = {};
  try { before = JSON.parse(readFileSync(STATE, 'utf8')); } catch { /* première ronde */ }
  // Proxmox, si son token en lecture seule est réglé sur le Mac (docs/proxmox.md) ; sinon la ronde fait sans
  let pve: ProxmoxConfig | null = null;
  try { pve = proxmoxConfig(); } catch (e) { log(`veille : Proxmox ignoré (${(e as Error).message})`); }
  const round = async () => {
    // l'accès du Comptable à ses exports : un `ls` coupé après 5 s, une alerte tant que ça échoue (puis de nouveau après un retour)
    if (opts.compta) {
      const c = opts.compta;
      void alertComptaAccess(c.state, c.notify ?? send)
        .then((r) => { if (r === 'alerte') log('veille : le Comptable ne lit pas ses exports, alerte envoyée'); })
        .catch((e: Error) => log(`veille : accès du Comptable non vérifié (${e.message})`));
    }
    const now = problems(await json<Container[]>(DOCKHAND), await json<Service[]>(MAC_ADMIN));
    if (pve) for (const [k, v] of proxmoxProblems(await proxmoxGet<PveResource[]>(pve, '/cluster/resources').catch(() => null), ignoredGuests())) now.set(k, v);
    const text = message(before, now);
    if (!text) return;
    try {
      await send(text);
      before = Object.fromEntries(now);
      mkdirSync(join(STATE, '..'), { recursive: true });
      writeFileSync(STATE, JSON.stringify(before));
      log(`veille : ${now.size} souci(s) signalé(s)`);
    } catch (e) { log(`veille : envoi impossible (${(e as Error).message})`); }
  };
  setTimeout(round, 20_000);
  setInterval(round, everyMs);
}
