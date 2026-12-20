// Proxmox (hyperviseur du homelab), lu par le moteur du Mac avec un token API en LECTURE SEULE (docs/proxmox.md).
// Rien n'est configuré tant que PROXMOX_URL et PROXMOX_TOKEN ne sont pas dans le .env du Mac : tout reste alors éteint.
// Certificat auto-signé de Proxmox : PROXMOX_FINGERPRINT (empreinte SHA-256 du certificat) l'épingle, plutôt que de
// couper la vérification TLS.

import { thresholdFor, type Seuil } from './memoire.ts';
import { request } from 'node:https';
import type { PeerCertificate } from 'node:tls';

export interface ProxmoxConfig { url: string; token: string; fingerprint: string | null; others?: { url: string; fingerprint: string | null }[] }

const fingerprint = (s: string) => { const fp = s.trim().toUpperCase().replace(/[^0-9A-F]/g, ''); return fp ? fp.match(/.{2}/g)!.join(':') : null; };

/** La config lue dans l'environnement, ou null si Proxmox n'est pas branché. Un cluster de plusieurs nœuds : leurs adresses
 *  (et leurs empreintes, dans le même ordre) séparées par des virgules ; le premier qui répond sert. */
export function proxmoxConfig(env: Record<string, string | undefined> = process.env): ProxmoxConfig | null {
  const urls = (env.PROXMOX_URL || '').split(',').map((u) => u.trim().replace(/\/+$/, '').replace(/\/api2\/json$/, '')).filter(Boolean);
  const token = (env.PROXMOX_TOKEN || '').trim();
  if (!urls.length || !token) return null;
  if (urls.some((u) => !/^https:\/\//.test(u))) throw new Error('PROXMOX_URL doit commencer par https:// (ex. https://192.168.68.100:8006)');
  // le format de Proxmox : utilisateur@realm!nom-du-token=secret
  if (!/^[^@\s]+@[^!\s]+![^=\s]+=[0-9a-f-]{20,}$/i.test(token)) throw new Error('PROXMOX_TOKEN attendu sous la forme qg@pve!veilleur=<secret>');
  const fps = (env.PROXMOX_FINGERPRINT || '').split(',').map(fingerprint);
  const [url, ...rest] = urls;
  return { url: url!, token, fingerprint: fps[0] ?? null, ...(rest.length ? { others: rest.map((u, i) => ({ url: u, fingerprint: fps[i + 1] ?? null })) } : {}) };
}

/** Un GET sur l'API de Proxmox (`/api2/json…`), réponse `data`. Seulement GET : ce client ne sait pas écrire.
 *  Nœud injoignable : le suivant du cluster (un refus du token, lui, ne change pas de nœud). */
export async function proxmoxGet<T>(cfg: ProxmoxConfig, path: string, timeoutMs = 15_000): Promise<T> {
  const nodes = [{ url: cfg.url, fingerprint: cfg.fingerprint }, ...(cfg.others ?? [])];
  let last: Error = new Error('Proxmox ne répond pas');
  for (const n of nodes) {
    try { return await getOne<T>({ ...cfg, ...n }, path, timeoutMs); } catch (e) {
      last = e as Error;
      if (/^Proxmox \d|certificat/.test(last.message)) throw last;
    }
  }
  throw last;
}

function getOne<T>(cfg: ProxmoxConfig, path: string, timeoutMs: number): Promise<T> {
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

/** Une ligne de `/cluster/resources` (nœuds, VM, LXC, stockages). */
export interface PveResource {
  id: string; type: string; node?: string; name?: string; vmid?: number; status?: string; template?: number;
  storage?: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number; disk?: number; maxdisk?: number; uptime?: number;
}

const pct = (a?: number, b?: number) => (b ? Math.round(((a ?? 0) / b) * 100) : null);
const FULL = 90;
const guestName = (r: PveResource) => `${r.type === 'lxc' ? 'LXC' : 'VM'} ${r.vmid}${r.name ? ` (${r.name})` : ''}`;
/** PROXMOX_IGNORE : VM ou LXC arrêtées exprès (numéros ou noms, séparés par des virgules), que le Veilleur ne signale pas. */
export const ignoredGuests = (env: Record<string, string | undefined> = process.env) =>
  new Set((env.PROXMOX_IGNORE || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

/** Ce qui ne va pas sur Proxmox, une ligne par souci, clés stables (même forme que la ronde du Veilleur). null = injoignable. */
/** `limit` : le seuil d'une machine ou d'un stockage (« HA à 92 %, c'est normal » retenu par l'Archiviste, moteur/memoire.ts). */
export function proxmoxProblems(res: PveResource[] | null, ignore: Set<string> = new Set(), limit: (names: (string | undefined)[], mesure: Seuil['mesure'], fallback: number) => number = thresholdFor): Map<string, string> {
  const out = new Map<string, string>();
  if (res === null) { out.set('pve', 'Proxmox ne répond pas'); return out; }
  for (const r of res) {
    if (r.type === 'node') {
      const n = r.node ?? r.id;
      if (r.status !== 'online') { out.set(`pve:${r.id}`, `Proxmox ${n} ne répond plus (${r.status ?? 'inconnu'})`); continue; }
      const ram = pct(r.mem, r.maxmem), disk = pct(r.disk, r.maxdisk);
      if (ram !== null && ram >= limit([n, r.id], 'ram', FULL)) out.set(`pve:${r.id}:ram`, `Proxmox ${n} : mémoire presque pleine (${ram} %)`);
      if (disk !== null && disk >= limit([n, r.id], 'disque', FULL)) out.set(`pve:${r.id}:disk`, `Proxmox ${n} : disque système presque plein (${disk} %)`);
    } else if (r.type === 'storage') {
      const s = `${r.storage ?? r.id} sur ${r.node ?? '?'}`;
      if (r.status !== 'available') out.set(`pve:${r.id}`, `Stockage Proxmox ${s} indisponible (${r.status ?? 'inconnu'})`);
      else { const used = pct(r.disk, r.maxdisk); if (used !== null && used >= limit([r.storage, r.id], 'stockage', FULL)) out.set(`pve:${r.id}:full`, `Stockage Proxmox ${s} : presque plein (${used} %)`); }
    } else if ((r.type === 'qemu' || r.type === 'lxc') && !r.template) {
      if (ignore.has(String(r.vmid)) || (r.name && ignore.has(r.name.toLowerCase()))) continue;
      if (r.status !== 'running') out.set(`pve:${r.id}`, `${guestName(r)} est arrêtée (${r.status ?? 'inconnu'})`);
    }
  }
  return out;
}

/** L'état de Proxmox, réduit pour être lu par un agent. */
export function proxmoxSummary(res: PveResource[]) {
  return {
    noeuds: res.filter((r) => r.type === 'node').map((r) => ({ nom: r.node ?? r.id, etat: r.status, cpu: r.cpu !== undefined ? Math.round(r.cpu * 100) : null, ram: pct(r.mem, r.maxmem), disque: pct(r.disk, r.maxdisk), allumeDepuisHeures: r.uptime ? Math.round(r.uptime / 3600) : null })),
    invites: res.filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template).map((r) => ({ id: r.vmid, type: r.type === 'lxc' ? 'LXC' : 'VM', nom: r.name ?? null, noeud: r.node, etat: r.status, cpu: r.cpu !== undefined ? Math.round(r.cpu * 100) : null, ram: pct(r.mem, r.maxmem), disque: pct(r.disk, r.maxdisk) })),
    stockage: res.filter((r) => r.type === 'storage').map((r) => ({ nom: r.storage ?? r.id, noeud: r.node, etat: r.status, plein: pct(r.disk, r.maxdisk) })),
  };
}

/** Ce que lit le Veilleur quand on lui parle. */
export async function proxmoxBrief(): Promise<string> {
  let cfg: ProxmoxConfig | null;
  try { cfg = proxmoxConfig(); } catch (e) { return `Proxmox mal réglé sur le Mac : ${(e as Error).message}`; }
  if (!cfg) return 'Proxmox n’est pas encore branché (token en lecture seule à créer : docs/proxmox.md).';
  const res = await proxmoxGet<PveResource[]>(cfg, '/cluster/resources').catch((e: Error) => e);
  if (res instanceof Error) return `Proxmox illisible : ${res.message}`;
  return JSON.stringify(proxmoxSummary(res));
}

interface PveSnapshot { name: string; snaptime?: number; description?: string }
interface PveTask { type: string; id?: string; node: string; user?: string; starttime: number; endtime?: number; status?: string }
const day = (s?: number) => (s ? new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ') : null);

/** Les tâches Proxmox récentes qui ont échoué (sauvegardes, démarrages…), les plus récentes d'abord. */
export const failedTasks = (tasks: PveTask[], max = 10) => tasks
  .filter((t) => t.endtime && t.status && t.status !== 'OK' && !/^WARNINGS?:/i.test(t.status))
  .sort((a, b) => b.starttime - a.starttime).slice(0, max)
  .map((t) => ({ quoi: t.type, cible: t.id || null, noeud: t.node, debut: day(t.starttime), erreur: t.status!.slice(0, 200) }));

// ── Les sauvegardes (vzdump) : jobs, dernières tâches de chaque nœud, fin du log de celles qui ont échoué ──

/** Un job de sauvegarde (`/cluster/backup`). */
export interface PveBackupJob {
  id: string; type?: string; enabled?: number | boolean; schedule?: string; starttime?: string; dow?: string; storage?: string;
  vmid?: string; all?: number | boolean; exclude?: string; pool?: string; node?: string; mode?: string; comment?: string; 'next-run'?: number;
}
/** Une tâche d'un nœud (`/nodes/{node}/tasks`) : `status` manque tant qu'elle tourne. */
export interface PveNodeTask { upid: string; type: string; id?: string; node: string; user?: string; starttime: number; endtime?: number; status?: string }
/** Une lecture Proxmox (GET) : `proxmoxGet` lié à la config ; remplaçable dans les tests. */
export type PveRead = <T>(path: string) => Promise<T>;

const failed = (t: { endtime?: number; status?: string }) => !!t.endtime && !!t.status && t.status !== 'OK' && !/^WARNINGS?:/i.test(t.status);
const oops = (what: string, e: unknown) => `illisible (${what}) : ${(e as Error).message}`;
const MAX_LOGS = 4;

/** Les jobs de sauvegarde, réduits. */
export const backupJobs = (jobs: PveBackupJob[]) => jobs.map((j) => ({
  id: j.id, actif: j.enabled === undefined ? true : !!Number(j.enabled), quand: j.schedule ?? ([j.dow, j.starttime].filter(Boolean).join(' ') || null),
  prochain: day(j['next-run']), stockage: j.storage ?? null, mode: j.mode ?? null, noeud: j.node ?? 'tous',
  invites: j.all && Number(j.all) ? `tous${j.exclude ? ` sauf ${j.exclude}` : ''}` : j.pool ? `pool ${j.pool}` : j.vmid ?? null,
  note: j.comment?.trim().slice(0, 80) || undefined,
}));

/** Les lignes d'un log vzdump qui disent ce qui a cassé (« ERROR: Backup of VM 101 failed - … »). */
export const errorLines = (lines: string[], max = 10) => lines.filter((l) => /\bERROR\b|failed|error:/i.test(l)).slice(-max);

/**
 * Ce qu'il faut pour diagnostiquer une sauvegarde : les jobs, les 5 dernières tâches vzdump de chaque nœud en ligne (statut),
 * et pour les plus récentes en échec (4 au plus) les lignes d'erreur et les 30 dernières lignes du log. Chaque lecture
 * qui échoue est dite à sa place, avec l'erreur (jamais un silence).
 */
export async function backupReport(get: PveRead, nodes: string[]) {
  const jobs = await get<PveBackupJob[]>('/cluster/backup').then(backupJobs, (e) => oops('/cluster/backup', e));
  const perNode = await Promise.all(nodes.map(async (n) => {
    const tasks = await get<PveNodeTask[]>(`/nodes/${encodeURIComponent(n)}/tasks?typefilter=vzdump&limit=10`).catch((e: Error) => e);
    return { n, tasks };
  }));
  const echecs = perNode.flatMap(({ tasks }) => (tasks instanceof Error ? [] : tasks.filter(failed)))
    .sort((a, b) => b.starttime - a.starttime).slice(0, MAX_LOGS);
  const logs = await Promise.all(echecs.map(async (t) => {
    // l'UPID va tel quel dans le chemin (deux-points compris), mais rien d'autre qu'un UPID
    if (!/^UPID:[\w.@!:=-]+$/.test(t.upid)) return { t, log: 'illisible (UPID inattendu)' as const };
    const log = await get<{ n: number; t: string }[]>(`/nodes/${encodeURIComponent(t.node)}/tasks/${t.upid}/log?limit=5000`)
      .then((l) => l.map((x) => x.t), (e) => oops(`log de la tâche du ${day(t.starttime)}`, e));
    return { t, log };
  }));
  return {
    jobs,
    dernieresParNoeud: perNode.map(({ n, tasks }) => ({
      noeud: n,
      taches: tasks instanceof Error ? oops(`/nodes/${n}/tasks`, tasks)
        : tasks.sort((a, b) => b.starttime - a.starttime).slice(0, 5).map((t) => ({ debut: day(t.starttime), fin: day(t.endtime), cible: t.id || 'tout le job', statut: t.status ?? 'en cours' })),
    })),
    echecs: logs.map(({ t, log }) => ({
      noeud: t.node, debut: day(t.starttime), cible: t.id || 'tout le job', statut: t.status!.slice(0, 200),
      erreurs: typeof log === 'string' ? log : errorLines(log),
      finDuLog: typeof log === 'string' ? undefined : log.slice(-30),
    })),
  };
}

/** Ce que lit le Mécano : l'état, les snapshots de chaque VM/LXC, les tâches en échec et les sauvegardes. Toujours en lecture. */
export async function proxmoxReport(): Promise<string> {
  let cfg: ProxmoxConfig | null;
  try { cfg = proxmoxConfig(); } catch (e) { return `Proxmox mal réglé sur le Mac : ${(e as Error).message}`; }
  if (!cfg) return 'Proxmox n’est pas encore branché (token en lecture seule à créer : docs/proxmox.md).';
  const pve = cfg;
  const get: PveRead = (p) => proxmoxGet(pve, p);
  const [res, tasks] = await Promise.all([
    get<PveResource[]>('/cluster/resources').catch((e: Error) => e),
    get<PveTask[]>('/cluster/tasks').catch((e: Error) => e),
  ]);
  if (res instanceof Error) return `Proxmox illisible (/cluster/resources) : ${res.message}`;
  const guests = res.filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template && r.node && r.vmid).slice(0, 30);
  const online = res.filter((r) => r.type === 'node' && r.status === 'online').map((r) => r.node ?? r.id.replace(/^node\//, ''));
  const offline = res.filter((r) => r.type === 'node' && r.status !== 'online').map((r) => r.node ?? r.id);
  const [snaps, sauvegardes] = await Promise.all([
    Promise.all(guests.map(async (g) => {
      const list = await get<PveSnapshot[]>(`/nodes/${encodeURIComponent(g.node!)}/${g.type}/${g.vmid}/snapshot`).catch((e: Error) => e);
      return [g.vmid, list instanceof Error ? oops('snapshots', list) : list.filter((s) => s.name !== 'current').map((s) => ({ nom: s.name, le: day(s.snaptime), note: s.description?.trim().slice(0, 80) || undefined }))] as const;
    })),
    backupReport(get, online),
  ]);
  const bySnap = new Map(snaps);
  const s = proxmoxSummary(res);
  return JSON.stringify({
    ...s,
    invites: s.invites.map((g) => ({ ...g, snapshots: bySnap.get(g.id) ?? undefined })),
    soucis: [...proxmoxProblems(res, ignoredGuests()).values()],
    tachesEnEchec: tasks instanceof Error ? oops('/cluster/tasks', tasks) : failedTasks(tasks),
    sauvegardes: { ...sauvegardes, ...(offline.length ? { noeudsHorsLigne: `${offline.join(', ')} : tâches non lues (nœud hors ligne)` } : {}) },
  });
}
