// Les salaires des agents : la part de chacun dans l'abonnement Claude (forfait mensuel, 100 € par défaut).
// Le moteur du Mac relève toutes les sessions Claude (les tiennes comme celles des agents), jour par jour, en tokens et
// en équivalent API (moteur/salaires.ts) ; ici, sur une période, la part de chacun dans le total devient des euros.
// Les réponses du moteur dont l'agent n'était pas encore noté (avant le 19/12) se répartissent selon les coûts que le QG
// a comptés pour chaque agent sur la même période (table usage).
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR } from './config.ts';
import { usageSince } from './db.ts';
import { fields, route } from './http.ts';
import { team } from './routes.ts';

export const FORFAIT = Number(process.env.FORFAIT_EUROS || 100);
const FILE = path.join(DATA_DIR, 'salaires.json');
const Cell = z.object({ cost: z.number().min(0).max(1e6), tokens: z.number().min(0).max(1e13), output: z.number().min(0).max(1e12), sessions: z.number().min(0).max(1e6) });
type CellT = z.infer<typeof Cell>;
let releve: { at: string; days: Record<string, Record<string, CellT>> } | null = null;
try { releve = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* pas encore reçu */ }

export function recevoir(body: Record<string, unknown>): { ok: true } {
  const { days, at } = fields({ days: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.record(z.string().max(60), Cell)), at: z.string().max(40) }, body);
  releve = { at: at!, days: days! };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(releve));
  return { ok: true };
}

export type Periode = '7j' | '30j' | 'mois';
export interface Salaire { who: string; cost: number; tokens: number | null; output: number | null; sessions: number; part: number; euros: number }
export interface Salaires { periode: Periode; depuis: string; forfait: number; budget: number; total: number; at: string | null; rows: Salaire[];
  /** la part de l'équipe dans toute la consommation Claude (le reste : les sessions d'Aymeric) */
  equipe: { euros: number; part: number } }

/** Anciens noms d'agents : leurs coûts vont à l'agent qui les a remplacés. */
const ALIAS: Record<string, string> = { veilleur: 'mecano' };
/** Ce qui n'est pas un agent : compté dans le total (pour les parts), jamais affiché. */
const HORS = new Set(['aymeric', '_autre', '_moteur', 'standard']);

/** Le calcul, à part pour les tests : relevé + coûts comptés par le QG → salaires de la période. */
export function calcul(days: Record<string, Record<string, CellT>>, usage: { agent: string; cost: number }[], depuis: string): { total: number; rows: Omit<Salaire, 'part' | 'euros'>[] } {
  const sum = new Map<string, { cost: number; tokens: number | null; output: number | null; sessions: number }>();
  const add = (who: string, c: { cost: number; tokens: number | null; output: number | null; sessions: number }) => {
    const x = sum.get(who) ?? { cost: 0, tokens: 0, output: 0, sessions: 0 };
    x.cost += c.cost; x.sessions += c.sessions;
    x.tokens = x.tokens === null || c.tokens === null ? null : x.tokens + c.tokens;
    x.output = x.output === null || c.output === null ? null : x.output + c.output;
    sum.set(who, x);
  };
  for (const [day, byWho] of Object.entries(days)) if (day >= depuis) for (const [who, c] of Object.entries(byWho)) add(ALIAS[who] ?? who, c);
  // les réponses du moteur non attribuées : réparties selon ce que le QG a compté par agent (hors Tech lead, relevé à part)
  const orphan = sum.get('_moteur');
  const known = usage.map((u) => ({ ...u, agent: ALIAS[u.agent] ?? u.agent })).filter((u) => u.agent !== 'developpeur' && u.cost > 0);
  const knownTotal = known.reduce((s, u) => s + u.cost, 0);
  if (orphan && knownTotal > 0) {
    sum.delete('_moteur');
    for (const u of known) {
      const k = u.cost / knownTotal;
      add(u.agent, { cost: orphan.cost * k, tokens: orphan.tokens === null ? null : Math.round(orphan.tokens * k), output: orphan.output === null ? null : Math.round(orphan.output * k), sessions: 0 });
    }
  }
  const rows = [...sum.entries()].map(([who, x]) => ({ who, ...x })).filter((r) => r.cost > 0).sort((a, b) => b.cost - a.cost);
  return { total: rows.reduce((s, r) => s + r.cost, 0), rows };
}

export function salaires(periode: Periode, now = new Date(), agents: string[] = []): Salaires {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const depuis = periode === 'mois' ? `${day(now).slice(0, 7)}-01` : day(new Date(now.getTime() - ((periode === '7j' ? 7 : 30) - 1) * 86_400_000));
  // le budget de la période : le forfait du mois, au prorata pour 7 et 30 jours
  const budget = periode === 'mois' ? FORFAIT : FORFAIT * (periode === '7j' ? 7 : 30) / 30.44;
  const { total, rows } = calcul(releve?.days ?? {}, usageSince(depuis), depuis);
  // tous les agents de l'équipe, même à 0 ; ni Aymeric ni les sessions hors QG
  const by = new Map(rows.map((r) => [r.who, r]));
  const list = [...new Set([...agents, ...rows.map((r) => r.who)])].filter((w) => !HORS.has(w) && !ALIAS[w] && (!agents.length || agents.includes(w)));
  const out = list.map((who) => {
    const r = by.get(who) ?? { who, cost: 0, tokens: 0, output: 0, sessions: 0 };
    return { ...r, part: total ? r.cost / total : 0, euros: total ? (budget * r.cost) / total : 0 };
  }).sort((a, b) => b.cost - a.cost);
  const eq = out.reduce((s, r) => s + r.euros, 0);
  return { periode, depuis, forfait: FORFAIT, budget, total, at: releve?.at ?? null, rows: out, equipe: { euros: eq, part: budget ? eq / budget : 0 } };
}

route('GET', '/api/salaires', ({ query }) => {
  const p = query.get('periode');
  return salaires(p === '7j' || p === 'mois' ? p : '30j', new Date(), team().agents.filter((a) => a.kind !== 'standard').map((a) => a.id));
});
