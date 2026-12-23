// La Secrétaire et les mails qui attendent une réponse d'Aymeric (boîte mail de Creator Studio, lecture seule).
// Un fil attend sa réponse quand son dernier message n'est pas de lui (`outgoing` faux) et qu'il n'est pas archivé.
//  - contexte `mails:` : la liste, pour la Secrétaire (ses réponses et son interview du matin dans News) ;
//  - la ronde (toutes les 2 h, de 9 h à 20 h) : un mail important qui attend depuis 2 jours ou plus → un message dans
//    le sujet Business. Une fois par fil, et de nouveau seulement si un nouveau message y arrive.
//  - contexte `mails-complets:` : le corps entier des fils dont la demande nomme l'expéditeur, la marque ou le sujet
//    (à défaut, les 3 plus récents qui attendent Aymeric) : texte brut, HTML nettoyé, citations retirées.
// La Secrétaire n'envoie jamais rien : elle prévient.
import fs from 'node:fs';
import path from 'node:path';

const STUDIO = (process.env.CREATOR_STUDIO_URL || 'https://aylabs-creator-studio.lefeyer.fr').replace(/\/$/, '');
const DAY = 86_400_000;

interface Addr { name?: string; address?: string }
interface Msg { date: string; outgoing: boolean; removedAt?: string | null; from?: Addr; to?: Addr[]; snippet?: string; textBody?: string; htmlBody?: string | null; attachments?: { filename: string }[] }
interface Thread { id: string; subject: string; archived?: boolean; lastDate: string; brandName?: string | null; productionTitle?: string | null; summary?: string | null; snippet?: string; participants?: Addr[]; messages?: Msg[] }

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

// ─── Le corps complet des mails (contexte `mails-complets:`) ───

/** Plafond d'un mail, et d'un fil entier (les messages les plus récents d'abord). */
export const MAIL_MAX = 8_000;
const THREAD_MAX = 24_000;

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);

// des mots trop communs pour désigner un fil (dans un sujet, une adresse ou la demande)
const COMMUNS = new Set(`mail mails message messages reponse reponses demande demandes envoye envoyer recu recus contenu exact exacte
liste infos info information informations quelle quelles quel quels dans pour avec sans sur sous chez leur leurs nous vous elle elles
ils est sont etait cette celui celle ceux mais donc alors aussi tout tous toute toutes plus moins tres bien peux peut faut veut
the and for you your with from this that our about re fwd tr ton ta tes mon ma mes son sa ses une des les aux du de la le un et ou
dit donne donnes donner redis lis lire relis copie colle precis precise exactement veux voudrais aimerais secretaire aymeric
gmail googlemail outlook hotmail yahoo icloud live orange free wanadoo laposte proton protonmail com fr net org io co eu de uk
www http https mailto info contact hello hi bonjour noreply reply no team support partners partner partnership marketing pr
newsletter news notification notifications service sales collab collaboration collaborations partenariat sponso sponsoring
video videos chaine youtube aylabs demain hier aujourd hui semaine dernier derniere nouveau nouvelle`.split(/\s+/));

const meaningful = (ws: string[], min: number) => ws.filter((w) => w.length >= min && !COMMUNS.has(w) && !/^\d+$/.test(w));

export interface ThreadLine { id: string; subject: string; lastDate: string; archived?: boolean; brandName?: string | null; participants?: Addr[] }

/** Le fil nommé par la demande : expéditeur, adresse (« joybuy » dans partners@joybuy.com) ou marque pèsent 3, un mot du sujet 2. */
export function scoreThread(t: ThreadLine, ask: string): number {
  const said = new Set(words(ask));
  const who = new Set(meaningful([
    ...words(t.brandName ?? ''),
    ...(t.participants ?? []).flatMap((p) => [...words(p.name ?? ''), ...words(p.address ?? '')]),
  ], 3));
  const subject = new Set(meaningful(words(t.subject), 4));
  let score = 0;
  for (const w of who) if (said.has(w)) score += 3;
  for (const w of subject) if (said.has(w) && !who.has(w)) score += 2;
  return score;
}

/** Les fils que la demande nomme (3 au plus, les mieux notés puis les plus récents). */
export function namedThreads<T extends ThreadLine>(list: T[], ask: string, max = 3): T[] {
  const scored = list.map((t) => ({ t, s: scoreThread(t, ask) })).filter((x) => x.s > 0);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((x) => x.s));
  // un fil qui nomme l'expéditeur l'emporte sur ceux qui n'ont que des mots du sujet en commun
  return scored.filter((x) => best < 3 || x.s >= 3)
    .sort((a, b) => b.s - a.s || b.t.lastDate.localeCompare(a.t.lastDate)).slice(0, max).map((x) => x.t);
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euro: '€', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—', bull: '•', middot: '·' };

/** Un HTML de mail en texte : sans styles ni scripts, sans le fil cité (gmail_quote, blockquote), listes et paragraphes gardés. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    // le fil cité : Gmail, Outlook, Apple Mail ; à partir de là, tout est l'ancien message
    .replace(/<(div|blockquote)\b[^>]*class=["'][^"']*(gmail_quote|yahoo_quoted|moz-cite-prefix)[^"']*["'][\s\S]*$/i, '')
    .replace(/<div\b[^>]*id=["'](appendonsend|divRplyFwdMsg)["'][\s\S]*$/i, '')
    .replace(/<blockquote\b[^>]*type=["']cite["'][\s\S]*?<\/blockquote>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|ul|ol|table|blockquote)>/gi, '\n')
    .replace(/<(td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : ''; }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

// la ligne qui ouvre le message cité : « Le 21 déc. 2026 à 10:02, Joybuy <…> a écrit : », « On … wrote: », Outlook
const QUOTE_HEAD = [
  /^\s*le .{4,200}a [ée]crit\s*:?\s*$/i,
  /^\s*on .{4,200}wrote\s*:?\s*$/i,
  /^\s*-{2,}\s*(original message|message d'origine|message original)\s*-{2,}\s*$/i,
  /^\s*_{10,}\s*$/,
  /^\s*(de|from)\s*:.+$/i,
];

/** Le corps d'un mail, sans ce qu'il cite : texte brut (sinon HTML nettoyé), lignes « > » et ancien message retirés, plafonné. */
export function cleanBody(m: { textBody?: string | null; htmlBody?: string | null }, max = MAIL_MAX): string {
  const fromHtml = m.htmlBody ? htmlToText(m.htmlBody) : '';
  let text = (m.textBody ?? '').trim() ? String(m.textBody) : fromHtml;
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*>/.test(l)) continue;
    // « De : … » n'ouvre une citation que suivi d'un « Envoyé : / Date : / Sent : » (en-tête Outlook), pas une phrase
    const outlook = /^\s*(de|from)\s*:/i.test(l);
    if (QUOTE_HEAD.some((r) => r.test(l)) && (!outlook || /^\s*(envoy[ée]|sent|date|[àa]|to)\s*:/i.test(lines[i + 1] ?? '')) && out.some((x) => x.trim())) break;
    out.push(l.replace(/[ \t\u00a0]+/g, ' ').trimEnd());
  }
  text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}\n… (coupé : ${text.length - max} caractères de plus)` : text;
}

const who = (a?: Addr) => (a ? (a.name && a.address ? `${a.name} <${a.address}>` : a.name || a.address || '?') : '?');

/** Un fil en texte : en-tête, puis chaque message (du plus ancien au plus récent) avec son corps nettoyé. */
export function threadText(t: Thread, max = THREAD_MAX): string {
  const msgs = [...(t.messages ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const parts: string[] = [];
  let room = max, left = 0;
  // les plus récents d'abord : si le fil est trop long, ce sont les plus anciens qui sautent
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!;
    const files = m.attachments?.length ? `\nPièces jointes : ${m.attachments.map((a) => a.filename).join(', ')}` : '';
    const one = `### ${m.date.slice(0, 16).replace('T', ' ')} UTC, de ${m.outgoing ? `Aymeric (${who(m.from)})` : who(m.from)}${m.to?.length ? ` à ${m.to.map((a) => who(a)).join(', ')}` : ''}${files}\n${cleanBody(m) || '(vide)'}`;
    if (one.length > room && parts.length) { left = i + 1; break; }
    parts.unshift(one);
    room -= one.length;
  }
  return [
    `## Fil « ${t.subject} »${t.brandName ? ` (marque : ${t.brandName})` : ''}${t.productionTitle ? ` (vidéo : ${t.productionTitle})` : ''}${t.archived ? ' (archivé)' : ''}`,
    ...(left ? [`(${left} message(s) plus ancien(s) non repris, trop long)`] : []),
    ...parts,
  ].join('\n\n');
}

/**
 * Le contexte `mails-complets:` de la Secrétaire : le texte entier des fils que la demande nomme (sinon que la conversation
 * nomme), cherchés dans toute la boîte, archivés compris ; à défaut, les 3 plus récents qui attendent la réponse d'Aymeric.
 */
export async function mailsComplets(ask: string, earlier = '', now = Date.now()): Promise<string> {
  const list = await get<(Thread & ThreadLine)[]>('/api/mails/threads?view=all&limit=500');
  let picked = namedThreads(list, ask);
  const why = picked.length ? 'nommés dans la demande' : (picked = namedThreads(list, earlier)).length ? 'nommés plus tôt dans la conversation' : '';
  let full: Thread[];
  if (picked.length) full = (await Promise.all(picked.map((t) => get<Thread>(`/api/mails/threads/${encodeURIComponent(t.id)}`).catch(() => null)))).filter((t): t is Thread => !!t);
  else {
    // les plus récents de la réception, jusqu'à en trouver 3 qui attendent Aymeric
    const recent = list.filter((t) => !t.archived).sort((a, b) => b.lastDate.localeCompare(a.lastDate)).slice(0, 15);
    const read = await Promise.all(recent.map((t) => get<Thread>(`/api/mails/threads/${encodeURIComponent(t.id)}`).catch(() => null)));
    full = read.filter((t): t is Thread => !!t && !!waitingOn(t, now)).slice(0, 3);
  }
  const head = why
    ? `Le texte entier des fils ${why} (citations des anciens messages retirées, ${MAIL_MAX} caractères au plus par mail). Cite-les tels quels quand Aymeric demande le contenu exact.`
    : 'Aucun fil précis nommé dans la demande : voici le texte entier des 3 fils les plus récents qui attendent la réponse d’Aymeric. Si ce n’est pas le bon, demande-lui l’expéditeur ou la marque.';
  return full.length ? `${head}\n\n${full.map((t) => threadText(t)).join('\n\n')}` : `${head}\n\n(aucun fil trouvé)`;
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
