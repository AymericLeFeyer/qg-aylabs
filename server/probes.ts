// Sondes : chaque outil qui a un port est-il joignable ? Connexion TCP, sans rien lui demander.
import net from 'node:net';
import { HOSTS, reachable } from './config.ts';
import { TOOLS } from '../shared/team.ts';
import type { Probe, Tool } from '../shared/types.ts';

const results: Record<string, Probe> = {};
export const probes = (): Record<string, Probe> => ({ ...results });

export function tcpCheck(host: string, port: number, timeout = 2500): Promise<number | null> {
  return new Promise((resolve) => {
    const start = performance.now();
    const sock = net.connect({ host, port });
    const done = (ok: boolean) => { sock.destroy(); resolve(ok ? Math.round(performance.now() - start) : null); };
    sock.setTimeout(timeout, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

export async function probeAll(tools: Tool[] = TOOLS): Promise<void> {
  await Promise.all(tools.filter((t) => t.probe).map(async (t) => {
    if (!reachable(t.probe!.host, t.probe!.port)) {
      results[t.id] = { up: false, ms: null, at: new Date().toISOString(), blind: true };
      return;
    }
    const ms = await tcpCheck(HOSTS[t.probe!.host], t.probe!.port);
    results[t.id] = { up: ms !== null, ms, at: new Date().toISOString() };
  }));
}

/** Sonde tout de suite, puis chaque minute. */
export function startProbes(every = 60_000): () => void {
  void probeAll();
  const timer = setInterval(() => void probeAll(), every);
  return () => clearInterval(timer);
}
