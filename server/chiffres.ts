// Les vraies données affichées dans le décor du labo : la feuille de route (Projets) et la bourse (vues de la chaîne,
// Creator Studio). Relues au plus toutes les 10 minutes ; une source injoignable donne null, le décor s'en passe.
import { route } from './http.ts';

// le serveur tourne sur le homelab : on passe par l'IP locale (les domaines *.lefeyer.fr y renvoient la page de connexion Pangolin)
const HOST = process.env.HOMELAB_HOST || '192.168.68.87';
const PROJETS = (process.env.PROJETS_URL || `http://${HOST}:3290`).replace(/\/$/, '');
const STUDIO = (process.env.CREATOR_STUDIO_URL || `http://${HOST}:8080`).replace(/\/$/, '');

export interface ProjetLigne { nom: string; aFaire: number; enCours: number; aValider: number }
export interface Chiffres { projets: ProjetLigne[] | null; vues: { total: number; evolution: number | null; semaines: number[]; abonnes: number | null } | null }

const get = async <T>(url: string): Promise<T> => {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
};

/** Les projets qui ont le plus de tâches ouvertes, et où elles en sont. */
export function feuille(projects: { id: string; name: string; archived?: boolean }[], items: { projectId: string; kind: string; status: string }[], n = 3): ProjetLigne[] {
  const rows = projects.filter((p) => !p.archived).map((p) => {
    const t = items.filter((i) => i.projectId === p.id && i.kind === 'tache');
    return { nom: p.name, aFaire: t.filter((i) => i.status === 'a_faire').length, enCours: t.filter((i) => i.status === 'en_cours' || i.status === 'a_verifier').length, aValider: t.filter((i) => i.status === 'a_valider').length };
  });
  return rows.filter((r) => r.aFaire + r.enCours + r.aValider > 0).sort((a, b) => b.aFaire + b.enCours + b.aValider - (a.aFaire + a.enCours + a.aValider)).slice(0, n);
}

let cache: { at: number; data: Chiffres } | null = null;
async function chiffres(): Promise<Chiffres> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.data;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const now = new Date();
  const [projets, vues] = await Promise.all([
    Promise.all([get<{ id: string; name: string; archived?: boolean }[]>(`${PROJETS}/api/projects`), get<{ projectId: string; kind: string; status: string }[]>(`${PROJETS}/api/items?status=open`)])
      .then(([p, i]) => feuille(p, i), () => null),
    get<{ totals?: { views?: number; subscribersTotal?: number }; previousTotals?: { views?: number }; series?: { views?: number }[] }>(`${STUDIO}/api/analytics?from=${day(new Date(now.getTime() - 30 * 86_400_000))}&to=${day(now)}&granularity=week`)
      .then((d) => {
        const total = d.totals?.views ?? 0, avant = d.previousTotals?.views ?? 0;
        return { total, evolution: avant ? (total - avant) / avant : null, semaines: (d.series ?? []).map((s) => s.views ?? 0).slice(0, -1) /* la semaine en cours n'est pas finie */, abonnes: d.totals?.subscribersTotal ?? null };
      }, () => null),
  ]);
  const data = { projets, vues };
  if (projets || vues) cache = { at: Date.now(), data };
  return data;
}

route('GET', '/api/labo/chiffres', () => chiffres());
