// La relance de lecture du Bibliothécaire (Books, https://books.lefeyer.fr) : chaque soir à RELANCE_LECTURE (20:30 par
// défaut, heure de Paris, « off » pour la couper), le moteur lit les livres en cours (`GET /api/agent/relance?days=3`,
// jeton BOOKS_TOKEN) et, pour chaque livre qui dort, envoie un mot dans le sujet Loisirs avec le lien du livre.
// Sans IA. Au plus une relance tous les 3 jours par livre (`relance-lecture.json` dans le cache). Books injoignable :
// une ligne de log, rien d'autre (la ressource Pangolin peut manquer).
import fs from 'node:fs';
import path from 'node:path';

export interface LivreEnCours {
  id: string | number;
  title: string;
  authors?: string[];
  currentChapter?: string | number | null;
  currentPage?: number | null;
  currentVolume?: string | number | null;
  lastActivity?: string | null;
  idle?: number | null;
  sleeping?: boolean;
}

/** Livre → jour (Paris, AAAA-MM-JJ) de sa dernière relance ; `day` = le dernier soir où la routine est passée. */
export interface EtatLecture { day?: string; livres: Record<string, string> }

export const ECART_JOURS = 3;
const PAR_SOIR = 3;

export const BOOKS_URL = () => (process.env.BOOKS_URL || 'https://books.lefeyer.fr').replace(/\/$/, '');
export const lienLivre = (id: string | number) => `${BOOKS_URL()}/livres/${encodeURIComponent(String(id))}`;

const jours = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Les livres à relancer ce soir : ceux qui dorment, pas relancés depuis 3 jours, les plus endormis d'abord (3 au plus). */
export function aRelancer(livres: LivreEnCours[], etat: EtatLecture, today: string): LivreEnCours[] {
  return livres
    .filter((l) => l.sleeping && l.id != null && l.title)
    .filter((l) => { const last = etat.livres[String(l.id)]; return !last || jours(last, today) >= ECART_JOURS; })
    .sort((a, b) => (b.idle ?? 0) - (a.idle ?? 0))
    .slice(0, PAR_SOIR);
}

/** « Ça fait 5 jours que tu n'as rien raconté sur Dune (tu en étais au chapitre 12) : un petit résumé vocal ce soir ? » */
export function texteRelance(l: LivreEnCours): string {
  const n = Math.max(1, Math.floor(l.idle ?? ECART_JOURS));
  const tome = l.currentVolume != null && String(l.currentVolume).trim() ? `tome ${l.currentVolume}, ` : '';
  const ou = l.currentChapter != null && String(l.currentChapter).trim() ? ` (tu en étais au ${tome}chapitre ${l.currentChapter})`
    : l.currentPage ? ` (tu en étais à la page ${l.currentPage})` : '';
  return `📚 Ça fait ${n} jour${n > 1 ? 's' : ''} que tu n’as rien raconté sur « ${l.title} »${ou} : un petit résumé vocal ce soir ?`;
}

export function lireEtat(file: string): EtatLecture {
  try {
    const e = JSON.parse(fs.readFileSync(file, 'utf8')) as EtatLecture;
    return { day: e.day, livres: e.livres && typeof e.livres === 'object' ? e.livres : {} };
  } catch { return { livres: {} }; }
}

export async function livresEnCours(days = ECART_JOURS): Promise<LivreEnCours[]> {
  const token = process.env.BOOKS_TOKEN || '';
  if (token.length < 16) throw new Error('BOOKS_TOKEN manquant dans le .env du Mac');
  const res = await fetch(`${BOOKS_URL()}/api/agent/relance?days=${days}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(15_000), redirect: 'manual',
  });
  if (!res.ok) throw new Error(`Books a répondu ${res.status}`);
  const data = await res.json().catch(() => null) as unknown;
  if (!Array.isArray(data)) throw new Error('Books : réponse inattendue (pas une liste)');
  return data as LivreEnCours[];
}

const parisNow = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ') as [string, string]; // « 2026-12-26 », « 20:30:12 »

/** La routine : vérifie chaque minute ; passe une fois par soir, entre l'heure dite et 23 h. */
export function startRelanceLecture(o: {
  cache: string; at: string;
  send: (text: string, lien: { label: string; url: string }) => Promise<unknown>;
  log: (m: string) => void;
}): void {
  const file = path.join(o.cache, 'relance-lecture.json');
  let busy = false;
  const tick = async () => {
    const [day, time] = parisNow();
    if (busy || time.slice(0, 5) < o.at || time.slice(0, 5) >= '23:00') return;
    const etat = lireEtat(file);
    if (etat.day === day) return;
    busy = true;
    const save = () => { fs.mkdirSync(o.cache, { recursive: true }); fs.writeFileSync(file, JSON.stringify(etat)); };
    try {
      etat.day = day; save(); // une fois par soir, même si Books ne répond pas (pas de nouvel essai chaque minute)
      const livres = aRelancer(await livresEnCours(), etat, day);
      for (const l of livres) {
        await o.send(texteRelance(l), { label: 'Raconter dans Books', url: lienLivre(l.id) });
        etat.livres[String(l.id)] = day; save();
      }
      o.log(`relance de lecture : ${livres.length ? livres.map((l) => l.title).join(', ') : 'aucun livre à relancer'}`);
    } catch (e) {
      o.log(`relance de lecture : ${(e as Error).message}`);
    } finally { busy = false; }
  };
  setInterval(() => void tick(), 60_000).unref();
}
