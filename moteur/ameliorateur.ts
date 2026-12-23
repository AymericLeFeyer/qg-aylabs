// L'Améliorateur : il relit tous les échanges d'Aymeric avec les agents (labo, « Demander », Telegram), prend ses
// retours (« j'aurais préféré que… ») et les fait noter en tâches par la Cheffe de projet. Chaque soir, il fait le récap
// de ce qu'il a fait noter et analyse la journée ; ses idées vont dans la story « Suggestions d'amélioration ».
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Ask } from '../shared/types.ts';
import { sansReponse, statutDemande } from '../shared/routing.ts';

export const AMELIORATEUR = 'ameliorateur';
/** Les derniers échanges qu'il lit en entier (les autres agents n'en voient que 3). */
export const RECENT = 5;

const paris = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }); // « 2026-12-18 09:00:12 »
// le début et la fin (les questions d'un compte rendu sont à la fin, ou en tête depuis le 19/12)
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.ceil(n * 0.6))} […] ${s.slice(-Math.floor(n * 0.4))}` : s);

/**
 * Les échanges à lui montrer : tous ceux du jour (heure de Paris) et au moins les 5 derniers, du plus ancien au plus
 * récent. Les 5 derniers sont presque entiers ; les autres, résumés. Les siens n'y sont pas.
 */
export function exchangesBrief(asks: Ask[], names: Map<string, string>, now = new Date(), budget = 150_000): string {
  const day = paris(now.toISOString()).slice(0, 10);
  const all = asks.filter((a) => (a.chosen ?? a.agent) !== AMELIORATEUR).sort((a, b) => a.at.localeCompare(b.at));
  const recent = new Set(all.slice(-RECENT).map((a) => a.id));
  const shown = all.filter((a) => recent.has(a.id) || paris(a.at).slice(0, 10) === day);
  if (!shown.length) return 'Aucun échange récent.';
  const who = (id: string | null | undefined) => (id ? names.get(id) ?? id : 'personne');
  const blocks = shown.map((a) => {
    const full = recent.has(a.id);
    const routed = a.agent && a.chosen && a.agent !== a.chosen ? `${who(a.agent)} proposé, ${who(a.chosen)} lancé` : who(a.chosen ?? a.agent);
    const answer = a.answers?.length ? a.answers.map((x) => `${who(x.agent)} : ${x.text}`).join('\n\n') : a.answer ?? '';
    return [
      `### ${paris(a.at).slice(0, 16)} · ${a.via === 'telegram' ? 'Telegram' : a.via === 'ayko' ? 'Ayko' : 'QG'} · ${routed} · ${statutDemande(a, now.getTime())}`,
      `Aymeric : ${clip(a.text, full ? 4000 : 800)}`,
      a.why ? `Aiguillage du Standardiste : ${clip(a.why, 300)}` : '',
      a.steps?.length ? `Étapes : ${a.steps.map((s) => `${paris(s.at).slice(11, 16)} ${who(s.agent)} ${s.text}`).join(' → ')}` : '',
      a.error ? `Erreur : ${clip(a.error, 500)}` : '',
      answer ? `Réponse : ${clip(answer, full ? 6000 : 1200)}` : '(pas de réponse)',
    ].filter(Boolean).join('\n');
  });
  // trop long : on garde les plus récents
  const out: string[] = [];
  let size = 0;
  for (const b of blocks.reverse()) { if (size + b.length > budget) break; out.unshift(b); size += b.length; }
  return `${out.length < blocks.length ? `(${blocks.length - out.length} échanges plus anciens omis)\n\n` : ''}${out.join('\n\n')}`;
}

/**
 * Ce qui a changé ces 2 derniers jours dans les applis (les commits de ~/Git) : pour ne pas proposer ce qui vient
 * d'être fait, et juger si un souci d'avant est déjà corrigé.
 */
export function recentChanges(root: string, days = 2): string {
  const out: string[] = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.') || !fs.existsSync(path.join(root, d.name, '.git'))) continue;
    try {
      const log = execFileSync('git', ['log', `--since=${days} days ago`, '--format=%ad %s', '--date=format:%d/%m %H:%M'], { cwd: path.join(root, d.name), encoding: 'utf8', timeout: 5000 }).trim();
      // les mises à jour automatiques de données (aylabs-fetcher…) ne disent rien du flow
      const lines = log.split('\n').filter((l) => !/\bdata\(|update data|chore\(deps\)/i.test(l));
      if (lines.length) out.push(`## ${d.name}\n${lines.slice(0, 30).map((l) => `- ${l.slice(0, 220)}`).join('\n')}`);
    } catch { /* dépôt illisible */ }
  }
  return out.join('\n\n') || 'Aucun changement ces 2 derniers jours.';
}

/** Les tâches qu'il a fait noter, pour son récap du soir. */
export interface Noted { at: string; title: string }
export function readNoted(file: string): Noted[] {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Noted[]; } catch { return []; }
}
export function addNoted(file: string, titles: string[], now = new Date()): void {
  if (!titles.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const list = [...readNoted(file), ...titles.map((title) => ({ at: now.toISOString(), title }))].slice(-300);
  fs.writeFileSync(file, JSON.stringify(list), { mode: 0o600 });
}
/** Les lignes « ✓ Tâche notée … : <titre> » du compte rendu de Projets. */
export const notedTitles = (report: string): string[] =>
  [...report.matchAll(/^✓ (?:Tâche|Story) notée[^:]*: (.+?)(?: \(pour le .*\))?$/gm)].map((m) => m[1]!.trim());

/** Les échanges arrivés depuis sa dernière ronde (pas les siens, seulement ceux qui sont terminés, ou restés sans réponse). */
export function newSince(asks: Ask[], since: string, now = Date.now()): Ask[] {
  return asks.filter((a) => a.at > since && (a.chosen ?? a.agent) !== AMELIORATEUR && (a.status === 'answered' || a.status === 'cut' || a.status === 'error' || sansReponse(a, now)));
}

/** La demande de sa ronde de la journée : relire ce qui vient de se passer et proposer, sans qu'on le lui demande. */
export function roundAsk(since: string, count: number): string {
  return `Ta ronde, sans que je le demande : relis les ${count} échange${count > 1 ? 's' : ''} arrivé${count > 1 ? 's' : ''} depuis ${paris(since).slice(11, 16)} (dans « Les échanges »), en gardant en tête tout ce qui s'est passé aujourd'hui.
Cherche ce qui freine ou fait perdre du temps à Aymeric : mauvais agent, réponse à côté ou trop longue, action pas faite ou faite au mauvais endroit, accès qui manque, aller-retour inutile, erreur, consigne pas suivie, et aussi ce qui pourrait aller plus vite ou plus loin (un agent qui pourrait faire plus, une étape à automatiser).
Pour chaque amélioration qui vaut vraiment le coup, fais noter UNE tâche par la Cheffe de projet dans la story « Suggestions d'amélioration » du projet QG AyLabs (description : le constat avec l'heure de l'échange, ce qui aurait été mieux, la correction proposée). Pas de doublon avec une tâche déjà ouverte : s'il y en a une, n'en crée pas.
Ta réponse part sur Telegram seulement si tu fais noter quelque chose : alors une ligne par suggestion, très court. Si rien ne vaut le coup, réponds seulement « RAS ».`;
}

/** La demande du récap du soir, avec ce qu'il a fait noter aujourd'hui. */
export function eveningAsk(noted: Noted[], now = new Date()): string {
  const day = paris(now.toISOString()).slice(0, 10);
  const today = noted.filter((n) => paris(n.at).slice(0, 10) === day).map((n) => `- ${n.title}`);
  return `Le récap du soir, sans que je le demande.
1. Ce que tu as fait noter aujourd'hui : ${today.length ? `\n${today.join('\n')}` : 'rien.'}
2. Ton analyse de TOUS les échanges d'aujourd'hui (dans « Les échanges ») : ce qui a bien marché, puis ce qui a coincé (mauvais agent, réponse à côté ou trop longue, erreur, lenteur, action pas faite, consigne pas suivie), avec à chaque fois l'échange précis et ce qui aurait été mieux.
3. L'IA locale (dans « Comment les agents en IA locale s'en sortent », et leurs réponses dans « Les échanges ») : pour chaque agent local, en une ligne, s'il s'en sort ou s'il galère (lent, échecs, outils en erreur, réponses vides, à côté ou fausses). S'il galère vraiment et de façon répétée, propose de le repasser sur Claude (lequel, pourquoi, avec l'exemple) ; un seul mauvais jour ne suffit pas.
4. Pour chaque amélioration qui vaut vraiment le coup, fais noter UNE tâche par la Cheffe de projet dans la story « Suggestions d'amélioration » du projet QG AyLabs (titre clair, description : le constat, l'exemple, la correction proposée). Pas de doublon avec une tâche déjà ouverte.
S'il n'y a eu aucun échange aujourd'hui, dis-le en une ligne et ne fais rien noter.`;
}
