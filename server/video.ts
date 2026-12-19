// La dernière vidéo sortie sur les chaînes d'Aymeric (flux RSS publics de YouTube, sans clé) : l'affiche de la salle
// vidéo du labo. La miniature est renvoyée en data: (la page n'affiche que des images du QG). Relu au plus une fois par heure.
import { route } from './http.ts';

const CHANNELS = ['UClCAe7FyrIwpkt9H56XRndA', 'UCxUm463doptoyl-C0kUqxmw']; // AyLabs, Aymeric
export interface LastVideo { id: string; title: string; published: string; channel: string; thumb: string | null }
let cache: { at: number; video: LastVideo | null } | null = null;

const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, '’').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function latest(): Promise<LastVideo | null> {
  const all: Omit<LastVideo, 'thumb'>[] = [];
  for (const c of CHANNELS) {
    try {
      const xml = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${c}`, { signal: AbortSignal.timeout(10_000) })).text();
      const channel = unescape(/<author>\s*<name>(.*?)<\/name>/.exec(xml)?.[1] ?? '');
      for (const e of xml.split('<entry>').slice(1)) {
        const id = /<yt:videoId>(.*?)<\/yt:videoId>/.exec(e)?.[1], title = /<title>(.*?)<\/title>/.exec(e)?.[1], published = /<published>(.*?)<\/published>/.exec(e)?.[1];
        // les Shorts ont aussi leur entrée : on garde les vraies vidéos
        if (id && title && published && !/\/shorts\//.test(e)) all.push({ id, title: unescape(title), published, channel });
      }
    } catch { /* une chaîne injoignable : on fait avec l'autre */ }
  }
  const v = all.sort((a, b) => b.published.localeCompare(a.published))[0];
  if (!v) return null;
  let thumb: string | null = null;
  try {
    const r = await fetch(`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, { signal: AbortSignal.timeout(10_000) });
    if (r.ok) thumb = `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } catch { /* sans miniature */ }
  return { ...v, thumb };
}

route('GET', '/api/derniere-video', async () => {
  if (!cache || Date.now() - cache.at > 3600_000) cache = { at: Date.now(), video: await latest() };
  return cache.video;
});
