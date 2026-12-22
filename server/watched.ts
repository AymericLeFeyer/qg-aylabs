// Watched (journal de films) et le Vidéothécaire : Watched prévient d'un film fini sur Plex (le moteur envoie les
// boutons de note sur Telegram), et la note choisie repart vers Watched d'ici, en réseau local : le Mac n'atteint
// pas le homelab en direct, le QG si.
import { z } from 'zod';
import { bad, HttpError } from './http.ts';
import { WATCHED_URL } from './config.ts';

const FilmVu = z.object({
  workId: z.string().min(1).max(40).regex(/^[\w-]+$/),
  title: z.string().trim().min(1).max(300),
  year: z.number().int().min(1870).max(2200).nullable().default(null),
  rating: z.number().int().min(1).max(10).nullable().default(null),
  poster: z.string().url().max(500).regex(/^https:\/\/image\.tmdb\.org\//).nullable().default(null),
  viewings: z.number().int().min(0).max(10_000).default(1),
});
export type FilmVu = z.infer<typeof FilmVu>;

/** Le corps envoyé par Watched, vérifié (l'affiche ne peut venir que de TMDb). */
export function filmVu(body: unknown): FilmVu {
  const r = FilmVu.safeParse(body);
  if (!r.success) throw bad(`Film invalide : ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
  return r.data;
}

const Note = z.object({ workId: z.string().min(1).max(40).regex(/^[\w-]+$/), note: z.union([z.number().int().min(1).max(10), z.literal('a_revoir')]) });

/** Range la note dans Watched : une note efface « à noter » ; « à revoir » garde le film hors de l'export. */
export async function noteWatched(body: unknown, fetcher: typeof fetch = fetch): Promise<{ title: string }> {
  const r = Note.safeParse(body);
  if (!r.success) throw bad('workId et note (1 à 10 ou « a_revoir ») attendus');
  const { workId, note } = r.data;
  const res = await fetcher(`${WATCHED_URL}/api/works/${workId}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify(note === 'a_revoir' ? { pending: 'a_revoir' } : { rating: note }),
  }).catch((e: Error) => { throw new HttpError(502, `Watched injoignable : ${e.message}`); });
  const out = await res.json().catch(() => ({})) as { title?: string; error?: string };
  if (!res.ok) throw new HttpError(502, `Watched : ${out.error ?? res.status}`);
  return { title: out.title ?? 'Le film' };
}
