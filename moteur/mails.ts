// La Secrétaire et les mails qui attendent une réponse d'Aymeric (boîte mail de Creator Studio, lecture seule).
// Un fil attend sa réponse quand son dernier message n'est pas de lui (`outgoing` faux) et qu'il n'est pas archivé.
//  - contexte `mails:` : la liste, pour la Secrétaire (ses réponses et son interview du matin dans News) ;
//  - la ronde (toutes les 2 h, de 9 h à 20 h) : un mail important qui attend depuis 2 jours ou plus → un message dans
//    le sujet Business. Une fois par fil, et de nouveau seulement si un nouveau message y arrive.
// La Secrétaire n'envoie jamais rien : elle prévient.
import fs from 'node:fs';
import path from 'node:path';

const STUDIO = (process.env.CREATOR_STUDIO_URL || 'https://aylabs-creator-studio.lefeyer.fr').replace(/\/$/, '');
const DAY = 86_400_000;

interface Msg { date: string; outgoing: boolean; removedAt?: string | null; from?: { name?: string; address?: string }; snippet?: string }
interface Thread { id: string; subject: string; archived?: boolean; lastDate: string; brandName?: string | null; productionTitle?: string | null; summary?: string | null; snippet?: string; messages?: Msg[] }

export interface Waiting { id: string; sujet: string; de: string; marque: string | null; video: string | null; depuis: string; jours: number; apercu: string; dernier: string }

const get = async <T>(p: string): Promise<T> => {
  const res = await fetch(`${STUDIO}${p}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.includes('json')) throw new Error(`Creator Studio ${p} : ${res.status}`);
  return res.json() as Promise<T>;
};

/** Le fil attend-il Aymeric ? Son dernier message (hors supprimés) vient de l'extérieur. */
export function waitingOn(t: Thread, now = Date.now()): Waiting | null {
  if (t.archived) return null;
  const msgs = (t.messages ?? []).filter((m) => !m.removedAt).sort((a, b) => a.date.localeCompare(b.date));
  const last = msgs[msgs.length - 1];
  if (!last || last.outgoing) return null;
  return {
    id: t.id, sujet: t.subject, de: last.from?.name || last.from?.address || '?', marque: t.brandName ?? null, video: t.productionTitle ?? null,
    depuis: last.date.slice(0, 10), jours: Math.floor((now - Date.parse(last.date)) / DAY),
    apercu: (t.summary || last.snippet || t.snippet || '').replace(/\s+/g, ' ').slice(0, 300), dernier: last.date,
  };
}

export async function waitingMails(now = Date.now()): Promise<Waiting[]> {
  const list = await get<Thread[]>('/api/mails/threads');
  const full = await Promise.all(list.filter((t) => !t.archived).slice(0, 60).map((t) => get<Thread>(`/api/mails/threads/${encodeURIComponent(t.id)}`).catch(() => null)));
  return full.flatMap((t) => (t ? [waitingOn(t, now)].filter((w): w is Waiting => !!w) : [])).sort((a, b) => b.jours - a.jours);
}

/** Le contexte `mails:` de la Secrétaire. */
export async function mailsBrief(now = Date.now()): Promise<string> {
  const w = await waitingMails(now);
  return JSON.stringify({
    explication: 'Les fils de la boîte mail (Creator Studio) dont le dernier message n’est pas d’Aymeric : ils attendent peut-être sa réponse. Distingue ceux qui comptent (une marque, un paiement, une date, une vraie personne qui attend) des promos et invitations automatiques.',
    enAttente: w,
  });
}

export interface MailWatchDeps {
  cache: string;
  notify: (text: string) => Promise<unknown>;
  /** trie : renvoie les id des fils importants qui méritent un message (Haiku, consignes de la Secrétaire) */
  triage: (list: Waiting[]) => Promise<string[]>;
  log: (m: string) => void;
}

/** Les fils déjà signalés : id → date du dernier message signalé. */
export function toAlert(list: Waiting[], seen: Record<string, string>, minDays = 2): Waiting[] {
  return list.filter((w) => w.jours >= minDays && seen[w.id] !== w.dernier);
}

export function alertText(list: Waiting[]): string {
  if (list.length === 1) {
    const w = list[0]!;
    return `📬 ${w.de}${w.marque ? ` (${w.marque})` : ''} attend ta réponse depuis ${w.jours} jours : « ${w.sujet} ».`;
  }
  return `📬 ${list.length} mails importants attendent ta réponse :\n${list.slice(0, 5).map((w) => `- ${w.de} : « ${w.sujet} » (${w.jours} j)`).join('\n')}`;
}

export function startMailWatch(d: MailWatchDeps): void {
  const file = path.join(d.cache, 'mails-alertes.json');
  const read = (): Record<string, string> => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const round = async () => {
    const h = Number(new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', hour12: false, timeZone: 'Europe/Paris' }).format(new Date()));
    if (h < 9 || h >= 20) return;
    const seen = read();
    const candidates = toAlert(await waitingMails(), seen);
    if (!candidates.length) return;
    const keep = new Set(await d.triage(candidates));
    // ceux qui ne comptent pas ne sont plus proposés (jusqu'à leur prochain message)
    for (const w of candidates) seen[w.id] = w.dernier;
    fs.mkdirSync(d.cache, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(seen));
    const important = candidates.filter((w) => keep.has(w.id));
    if (important.length) { await d.notify(alertText(important)); d.log(`mails : ${important.length} signalé(s)`); }
  };
  const tick = () => void round().catch((e: Error) => d.log(`mails : ${e.message}`));
  setTimeout(tick, 90_000);
  setInterval(tick, 2 * 3_600_000).unref();
}
