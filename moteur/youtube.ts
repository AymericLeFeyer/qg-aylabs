// Lecture de YouTube pour la veille du Journaliste : un navigateur headless qui LIT (recherche, page d'une vidéo,
// statistiques, commentaires, transcription). Pas de clé API, pas d'analyse de l'image.
// Playwright n'est pas une dépendance du QG : il vient d'un dépôt connu, comme pour les captures (`launch` de capture.ts,
// chromium déjà dans ~/Library/Caches/ms-playwright, rien ne s'installe). Un seul navigateur partagé, ouvert à la première
// demande, fermé par `closeBrowser()` (le serveur MCP l'appelle quand stdin se ferme).
// Seules les adresses youtube.com / youtu.be sont ouvertes. Rien n'est écrit sur stdout (stdout = le protocole MCP).
import { launch } from './capture.ts';

export interface Result {
  url: string;
  youtubeId: string;
  title: string;
  channel: string;
  channelUrl: string | null;
  /** Texte relatif de YouTube, ex. « 3 days ago » (null pour un short). */
  published: string | null;
  views: number | null;
  /** « 12:34 » (null pour un short ou un direct). */
  duration: string | null;
  short: boolean;
}

export interface Comment { author: string; text: string; likes: number | null }

export interface VideoPage {
  url: string;
  youtubeId: string;
  title: string;
  channel: string;
  channelUrl: string | null;
  publishedAt: string | null;
  duration: string | null;
  description: string;
  stats: { views: number | null; likes: number | null; comments: number | null; subscribers: number | null };
  comments: Comment[];
  transcript: string | null;
  errors: string[];
}

export type Period = 'week' | 'month' | 'any';

const DESCRIPTION_MAX = 3_000;
const COMMENT_MAX = 600;
const COMMENTS = 20;
const TRANSCRIPT_MAX = 30_000;
const PAGE_MS = 60_000;
const ID = /^[A-Za-z0-9_-]{11}$/;

// --- Fonctions pures ----------------------------------------------------------------------------------------------

/** « 1.23M subscribers » → 1230000, « 1,234 » → 1234, « 12K » → 12000, « No views » → 0 ; null si illisible. */
export function parseCount(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = String(raw).replace(/\u00a0/g, ' ').trim();
  if (/^no\b/i.test(s)) return 0;
  const m = /(\d[\d,]*(?:\.\d+)?)\s*(thousand|million|billion|[KMB])?\b/i.exec(s);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? '').toLowerCase().charAt(0) as 'k' | 'm' | 'b'] ?? (/^t/i.test(m[2] ?? '') ? 1e3 : 1);
  return Math.round(n * mult);
}

/** Id d'une vidéo YouTube (watch?v=, youtu.be/, /shorts/, /live/, /embed/, id nu de 11 caractères) ; null sinon. */
export function youtubeIdOf(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim();
  if (ID.test(s)) return s;
  let u: URL;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host === 'youtube.com' || host.endsWith('.youtube.com')) {
    if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'live', 'embed', 'v'].includes(parts[0] ?? '')) id = parts[1];
  }
  return id && ID.test(id) ? id : null;
}

/** 754 → « 12:34 », 3725 → « 1:02:05 ». */
export function secondsToDuration(total: number): string {
  const t = Math.max(0, Math.floor(total));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Paramètre `sp` de la recherche : filtre « date de mise en ligne ». */
export const PERIODS: Record<Period, string | null> = { week: 'EgIIAw==', month: 'EgIIBA==', any: null };

export function searchUrl(query: string, period: Period = 'any'): string {
  const u = new URL('https://www.youtube.com/results');
  u.searchParams.set('search_query', query);
  const sp = PERIODS[period];
  if (sp) u.searchParams.set('sp', sp);
  u.searchParams.set('hl', 'en');
  u.searchParams.set('gl', 'FR');
  return u.href;
}

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Texte d'un objet YouTube (simpleText, runs, content). */
export function textOf(o: unknown): string {
  if (o == null) return '';
  if (typeof o === 'string') return o;
  const r = o as { simpleText?: string; runs?: { text?: string }[]; content?: string };
  if (typeof r.simpleText === 'string') return r.simpleText;
  if (Array.isArray(r.runs)) return r.runs.map((x) => x.text ?? '').join('');
  if (typeof r.content === 'string') return r.content;
  return '';
}

/** Tous les objets `key` d'un arbre JSON (ytInitialData), dans l'ordre. */
function collect(root: unknown, keys: string[]): { key: string; value: Record<string, unknown> }[] {
  const out: { key: string; value: Record<string, unknown> }[] = [];
  const stack: unknown[] = [root];
  const seen = new Set<unknown>();
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    const entries = Array.isArray(node) ? node.map((v, i) => [String(i), v] as const) : Object.entries(node);
    // à l'envers sur la pile : le parcours garde l'ordre de la page
    for (let i = entries.length - 1; i >= 0; i--) {
      const [k, v] = entries[i]!;
      if (keys.includes(k) && v && typeof v === 'object' && !Array.isArray(v)) out.push({ key: k, value: v as Record<string, unknown> });
      else stack.push(v);
    }
  }
  return out;
}

const channelUrlOf = (nav: unknown): string | null => {
  const n = nav as { commandMetadata?: { webCommandMetadata?: { url?: string } }; browseEndpoint?: { canonicalBaseUrl?: string; browseId?: string } } | undefined;
  const p = n?.commandMetadata?.webCommandMetadata?.url ?? n?.browseEndpoint?.canonicalBaseUrl
    ?? (n?.browseEndpoint?.browseId ? `/channel/${n.browseEndpoint.browseId}` : undefined);
  return p ? new URL(p, 'https://www.youtube.com').href : null;
};

/** Libellé d'un short dans la recherche : « Titre, 1.5 thousand views, 1 day ago - play Short ». */
export function shortLabel(label: string): { title: string; views: number | null; published: string | null } {
  const m = /^(.*), ([\d.,]+(?: (?:thousand|million|billion))?|No) views?, (.+?)(?: - play Short)?$/i.exec(label.trim());
  if (!m) return { title: label.replace(/ - play Short$/i, '').trim(), views: null, published: null };
  return { title: m[1]!, views: parseCount(m[2]), published: m[3]! };
}

/** Résultats d'une recherche lus dans `ytInitialData` : les vidéos d'abord, puis les shorts quand YouTube en met. */
export function parseSearch(data: unknown): Result[] {
  const out: Result[] = [];
  const seen = new Set<string>();
  for (const { key, value: v } of collect(data, ['videoRenderer', 'reelItemRenderer', 'shortsLockupViewModel'])) {
    if (key === 'videoRenderer') {
      const id = String(v.videoId ?? '');
      if (!ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      const owner = (v.ownerText ?? v.longBylineText) as { runs?: { navigationEndpoint?: unknown }[] } | undefined;
      const views = textOf(v.viewCountText) || textOf(v.shortViewCountText);
      out.push({
        url: watchUrl(id), youtubeId: id, title: textOf(v.title), channel: textOf(owner),
        channelUrl: channelUrlOf(owner?.runs?.[0]?.navigationEndpoint),
        published: textOf(v.publishedTimeText) || null,
        views: views ? parseCount(views) : null,
        duration: textOf(v.lengthText) || null, short: false,
      });
    } else if (key === 'reelItemRenderer') {
      const id = String(v.videoId ?? '');
      if (!ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ url: `https://www.youtube.com/shorts/${id}`, youtubeId: id, title: textOf(v.headline), channel: '', channelUrl: null,
        published: null, views: parseCount(textOf(v.viewCountText)), duration: null, short: true });
    } else {
      const ep = (v.onTap as { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } } | undefined)?.innertubeCommand?.reelWatchEndpoint;
      const id = String(ep?.videoId ?? '');
      if (!ID.test(id) || seen.has(id)) continue;
      seen.add(id);
      const o = v.overlayMetadata as { primaryText?: unknown; secondaryText?: unknown } | undefined;
      const l = shortLabel(String(v.accessibilityText ?? ''));
      out.push({ url: `https://www.youtube.com/shorts/${id}`, youtubeId: id, title: textOf(o?.primaryText) || l.title, channel: '', channelUrl: null,
        published: l.published, views: parseCount(textOf(o?.secondaryText)) ?? l.views, duration: null, short: true });
    }
  }
  return [...out.filter((r) => !r.short), ...out.filter((r) => r.short)];
}

// --- Navigateur partagé -------------------------------------------------------------------------------------------

interface Locator { first(): Locator; count(): Promise<number>; click(o?: { timeout?: number }): Promise<void>; isVisible(): Promise<boolean> }
interface Page {
  goto(url: string, o: { waitUntil: 'domcontentloaded' | 'load'; timeout: number }): Promise<{ status(): number } | null>;
  evaluate<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
  waitForSelector(sel: string, o: { timeout: number; state?: 'attached' | 'visible' }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  locator(sel: string): Locator;
  url(): string;
  close(): Promise<void>;
}
interface Context {
  newPage(): Promise<Page>;
  addCookies(c: { name: string; value: string; domain: string; path: string; secure?: boolean }[]): Promise<void>;
  close(): Promise<void>;
}
interface Browser { newContext(o: Record<string, unknown>): Promise<Context>; close(): Promise<void> }

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
let shared: Promise<{ browser: Browser; ctx: Context }> | null = null;

async function open(): Promise<{ browser: Browser; ctx: Context }> {
  const { browser: b } = await launch();
  const browser = b as unknown as Browser;
  try {
    const ctx = await browser.newContext({ locale: 'en-US', userAgent: UA, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { 'accept-language': 'en-US,en;q=0.9' } });
    // la page de consentement (consent.youtube.com) n'apparaît pas avec ces cookies
    await ctx.addCookies(['SOCS=CAI', 'CONSENT=YES+'].map((c) => {
      const [name, value] = c.split('=') as [string, string];
      return { name, value, domain: '.youtube.com', path: '/', secure: true };
    }));
    return { browser, ctx };
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
}

async function context(): Promise<Context> {
  shared ??= open().catch((e) => { shared = null; throw e; });
  return (await shared).ctx;
}

/** Ferme le navigateur partagé (s'il a été ouvert). */
export async function closeBrowser(): Promise<void> {
  const s = shared;
  shared = null;
  if (!s) return;
  try { await (await s).browser.close(); } catch { /* jamais ouvert ou déjà fermé */ }
}

async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  const page = await (await context()).newPage();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      fn(page),
      new Promise<never>((_, ko) => { timer = setTimeout(() => ko(new Error(`page trop lente (plus de ${PAGE_MS / 1000} s)`)), PAGE_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
    await page.close().catch(() => {});
  }
}

const consentCheck = (page: Page) => {
  if (/consent\.(youtube|google)\./.test(page.url())) throw new Error('YouTube montre la page de consentement (cookies refusés ?)');
};

// --- Recherche ----------------------------------------------------------------------------------------------------

/** Recherche YouTube : `limit` résultats au plus (20 au plus), filtrés sur la période de mise en ligne. */
export async function search(query: string, limit = 10, period: Period = 'any'): Promise<Result[]> {
  const q = String(query ?? '').trim();
  if (!q) throw new Error('recherche vide');
  const n = Math.max(1, Math.min(20, Math.floor(limit) || 10));
  return withPage(async (page) => {
    await page.goto(searchUrl(q, period), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    consentCheck(page);
    const data = await page.evaluate(() => (globalThis as { ytInitialData?: unknown }).ytInitialData ?? null);
    if (!data) throw new Error('page de recherche illisible (pas de ytInitialData)');
    return parseSearch(data).slice(0, n);
  });
}

// --- Page d'une vidéo ---------------------------------------------------------------------------------------------

interface Player {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { videoId?: string; title?: string; author?: string; channelId?: string; lengthSeconds?: string; viewCount?: string; shortDescription?: string; isLiveContent?: boolean };
  microformat?: { playerMicroformatRenderer?: { publishDate?: string; uploadDate?: string; ownerProfileUrl?: string; description?: unknown } };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode: string; kind?: string }[] } };
}

/** Piste de sous-titres préférée : fr, puis en (les manuels avant les automatiques), puis la première. */
export function pickTrack<T extends { languageCode: string; kind?: string }>(tracks: T[]): T | null {
  const rank = (t: T) => {
    const lang = t.languageCode.toLowerCase().split('-')[0];
    return (lang === 'fr' ? 0 : lang === 'en' ? 2 : 4) + (t.kind === 'asr' ? 1 : 0);
  };
  return [...tracks].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** Le texte d'une transcription au format json3 de YouTube. */
export function json3Text(data: unknown): string {
  const events = (data as { events?: { segs?: { utf8?: string }[] }[] } | null)?.events ?? [];
  return events.map((e) => (e.segs ?? []).map((s) => s.utf8 ?? '').join('')).filter((t) => t.trim()).join(' ')
    .replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** Les j'aime, d'après le libellé du bouton (« like this video along with 1,234 other people »). */
export function likesOf(label: string): number | null {
  const m = /along with ([\d,]+) other/i.exec(label);
  if (m) return Number(m[1]!.replace(/,/g, '')) + 1;
  const n = /([\d.,]+\s*[KMB]?)\s+likes?\b/i.exec(label);
  return n ? parseCount(n[1]) : null;
}

/** Page d'une vidéo : infos, statistiques, 20 premiers commentaires, transcription. Chaque partie qui échoue → null + `errors`. */
export async function video(url: string): Promise<VideoPage> {
  const id = youtubeIdOf(url);
  if (!id) throw new Error(`adresse refusée : ${url} (seulement une vidéo youtube.com ou youtu.be)`);
  return withPage(async (page) => {
    const errors: string[] = [];
    const part = async <T>(name: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
      try { return await fn(); } catch (e) { errors.push(`${name} : ${String((e as Error).message).split('\n')[0]}`); return fallback; }
    };
    await page.goto(`${watchUrl(id)}&hl=en&gl=FR`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    consentCheck(page);
    const player = await page.evaluate(() => (globalThis as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse ?? null) as Player | null;
    const status = player?.playabilityStatus?.status;
    if (!player?.videoDetails || (status && status !== 'OK' && status !== 'LIVE_STREAM_OFFLINE')) {
      throw new Error(`vidéo ${id} illisible (${status ?? 'introuvable'}${player?.playabilityStatus?.reason ? ` : ${player.playabilityStatus.reason}` : ''})`);
    }
    const d = player.videoDetails;
    const mf = player.microformat?.playerMicroformatRenderer;
    const data = await page.evaluate(() => (globalThis as { ytInitialData?: unknown }).ytInitialData ?? null);

    const owner = collect(data, ['videoOwnerRenderer'])[0]?.value;
    const subscribers = owner ? parseCount(textOf(owner.subscriberCountText)) : null;
    if (subscribers === null) errors.push('abonnés : nombre introuvable');
    const channelUrl = channelUrlOf(owner?.navigationEndpoint) ?? (d.channelId ? `https://www.youtube.com/channel/${d.channelId}` : null);

    const likes = await part('j’aime', async () => {
      const label = await page.evaluate(() => {
        const doc = (globalThis as unknown as { document: { querySelector(s: string): { getAttribute(a: string): string | null } | null } }).document;
        const b = doc.querySelector('like-button-view-model button, #segmented-like-button button, ytd-toggle-button-renderer button');
        return b?.getAttribute('aria-label') ?? '';
      });
      // repli : le même libellé dans ytInitialData
      const fromData = JSON.stringify(data ?? '').match(/like this video along with [\d,]+ other (?:people|person)/i)?.[0] ?? '';
      const n = likesOf(label) ?? likesOf(fromData);
      if (n === null) throw new Error(label ? `libellé illisible « ${label} »` : 'bouton introuvable (j’aime masqués ?)');
      return n;
    }, null);

    const transcript = await part('transcription', () => readTranscript(page, player), null);
    const comments = await part('commentaires', () => readComments(page), { total: null, list: [] as Comment[] });

    return {
      url: watchUrl(id), youtubeId: id,
      title: d.title ?? '', channel: d.author ?? '', channelUrl,
      publishedAt: (mf?.publishDate ?? mf?.uploadDate)?.slice(0, 10) ?? null,
      duration: d.lengthSeconds && Number(d.lengthSeconds) > 0 ? secondsToDuration(Number(d.lengthSeconds)) : null,
      description: clip(d.shortDescription ?? textOf(mf?.description), DESCRIPTION_MAX),
      stats: { views: d.viewCount != null ? parseCount(d.viewCount) : null, likes, comments: comments.total, subscribers },
      comments: comments.list, transcript, errors,
    };
  });
}

async function readTranscript(page: Page, player: Player): Promise<string | null> {
  const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track = pickTrack(tracks);
  const why: string[] = [];
  if (track) {
    try {
      const text = await page.evaluate(async (u: string) => {
        const r = await fetch(u, { credentials: 'include' });
        return r.ok ? r.text() : `!${r.status}`;
      }, `${track.baseUrl}&fmt=json3`);
      if (text.startsWith('!')) why.push(`sous-titres ${track.languageCode} : HTTP ${text.slice(1)}`);
      else if (!text.trim()) why.push(`sous-titres ${track.languageCode} : réponse vide`);
      else {
        const t = json3Text(JSON.parse(text));
        if (t) return clip(t, TRANSCRIPT_MAX);
        why.push(`sous-titres ${track.languageCode} : aucun texte`);
      }
    } catch (e) {
      why.push(`sous-titres : ${String((e as Error).message).split('\n')[0]}`);
    }
  } else why.push('aucune piste de sous-titres');
  // repli : le panneau « Show transcript » de la page
  try {
    const t = await transcriptPanel(page);
    if (t) return clip(t, TRANSCRIPT_MAX);
    why.push('panneau de transcription vide');
  } catch (e) {
    why.push(`panneau de transcription : ${String((e as Error).message).split('\n')[0]}`);
  }
  throw new Error(why.join(' ; '));
}

async function transcriptPanel(page: Page): Promise<string> {
  await page.waitForSelector('#description-inline-expander, ytd-watch-metadata', { timeout: 15_000 });
  const expand = page.locator('#description-inline-expander #expand, tp-yt-paper-button#expand').first();
  if (await expand.count()) await expand.click({ timeout: 5_000 }).catch(() => {});
  const button = page.locator('ytd-video-description-transcript-section-renderer button').first();
  if (!(await button.count())) throw new Error('pas de bouton « Show transcript »');
  await button.click({ timeout: 5_000 });
  await page.waitForSelector('ytd-transcript-segment-renderer, transcript-segment-view-model', { timeout: 15_000 });
  return page.evaluate(() => {
    const doc = (globalThis as unknown as { document: { querySelectorAll(s: string): ArrayLike<{ querySelector(s: string): { textContent: string | null } | null; textContent: string | null }> } }).document;
    const segs = Array.from(doc.querySelectorAll('ytd-transcript-segment-renderer, transcript-segment-view-model'));
    return segs.map((s) => (s.querySelector('.segment-text, [role="text"], span.yt-core-attributed-string') ?? s).textContent?.trim() ?? '')
      .filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
  });
}

async function readComments(page: Page): Promise<{ total: number | null; list: Comment[] }> {
  // les commentaires ne se chargent qu'en faisant défiler la page
  let found = false;
  for (let i = 0; i < 12 && !found; i++) {
    await page.evaluate(() => { (globalThis as unknown as { scrollBy(x: number, y: number): void }).scrollBy(0, 900); });
    await page.waitForTimeout(700);
    found = await page.evaluate(() => {
      const doc = (globalThis as unknown as { document: { querySelectorAll(s: string): ArrayLike<unknown> } }).document;
      return doc.querySelectorAll('ytd-comment-thread-renderer').length >= 20;
    });
    if (!found && i >= 5) {
      const some = await page.evaluate(() => {
        const doc = (globalThis as unknown as { document: { querySelector(s: string): { textContent: string | null } | null; querySelectorAll(s: string): ArrayLike<unknown> } }).document;
        return { n: doc.querySelectorAll('ytd-comment-thread-renderer').length, off: /turned off/i.test(doc.querySelector('ytd-comments, #comments')?.textContent ?? '') };
      });
      if (some.off) throw new Error('commentaires désactivés');
      if (some.n && i >= 8) break;
    }
  }
  const raw = await page.evaluate(() => {
    type El = { textContent: string | null; querySelector(s: string): El | null; getAttribute(a: string): string | null };
    const doc = (globalThis as unknown as { document: { querySelector(s: string): El | null; querySelectorAll(s: string): ArrayLike<El> } }).document;
    const txt = (e: El | null) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return {
      count: txt(doc.querySelector('ytd-comments-header-renderer #count')),
      list: Array.from(doc.querySelectorAll('ytd-comment-thread-renderer')).slice(0, 20).map((t) => ({
        author: txt(t.querySelector('#author-text')),
        text: t.querySelector('#content-text')?.textContent?.trim() ?? '',
        likes: txt(t.querySelector('#vote-count-middle')),
      })),
    };
  });
  const list = raw.list.filter((c) => c.text).slice(0, COMMENTS).map((c) => ({
    author: c.author, text: clip(c.text, COMMENT_MAX), likes: c.likes ? parseCount(c.likes) : 0,
  }));
  const total = raw.count ? parseCount(raw.count) : null;
  if (!list.length && total === null) throw new Error('aucun commentaire chargé');
  return { total, list };
}
