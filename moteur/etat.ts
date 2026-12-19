// Où en est un agent, d'après ce que le moteur du Mac voit maintenant : sa bulle (travaux du moteur, applis du Mac
// comme Montage Studio, session ouverte dans Terminal), les sessions Claude Code actives dans son dossier (chantiers)
// et son dernier échange avec Aymeric. Sert au contexte `atelier:` (« il en est où le montage ? ») et à Telegram,
// pour répondre à une question d'état même quand l'agent n'a qu'une session.
import os from 'node:os';
import path from 'node:path';
import type { Actif } from './actifs.ts';
import type { Chantier } from './chantiers.ts';
import type { Ask } from '../shared/types.ts';

export interface EtatSources { actifs: Actif[]; chantiers: Chantier[]; asks: Ask[] }
interface Qui { id: string; name: string; launch?: { cwd: string } }

const paris = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 16); // « 2026-12-18 16:11 »
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const depuis = (iso: string, now: number) => {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
};

/** L'étape d'une réponse directe du moteur (`track({ agent, step: 'répond' })` dans handleJob). */
export const REPOND = 'répond';
/** Le nom de l'appli du Mac qui a signalé un travail (source de `POST /actifs`). */
const appli = (source: string) => (/montage/i.test(source) ? 'Montage Studio' : source);

/** L'état d'un agent en quelques lignes, lisibles telles quelles (Telegram) ou par le modèle (réponse directe). */
export function etatAgent(agent: Qui, src: EtatSources, now = Date.now(), except?: string): string {
  const lignes: string[] = [];
  const toutes = src.actifs.filter((a) => a.agent === agent.id);
  // la réponse en train de s'écrire (celle-ci) allume aussi sa bulle : elle ne doit pas masquer le vrai travail
  const reponse = (a: Actif) => a.step === REPOND && !a.source;
  const bulles = toutes.filter((a) => !reponse(a))
    .sort((a, b) => Number(!a.source) - Number(!b.source)); // les applis du Mac (Montage Studio) d'abord, avec leur étape
  if (bulles.length) {
    for (const b of bulles) {
      const qui = b.source ? ` par ${appli(b.source)}` : b.crew ? ` (équipier ${b.crew})` : '';
      lignes.push(`- Bulle allumée${qui} depuis ${depuis(b.since, now)} : ${b.text || 'au travail'}${b.step ? ` · étape : ${b.step}` : ''}`);
    }
  } else if (toutes.length) {
    lignes.push('- Rien d’autre en cours : sa seule bulle est cette réponse (ni Montage Studio ou une autre appli du Mac, ni session ouverte dans Terminal, ni autre travail du moteur).');
  } else {
    lignes.push('- Bulle éteinte : rien ne le signale au travail (ni Montage Studio ou une autre appli du Mac, ni session ouverte dans Terminal, ni travail du moteur).');
  }
  const dossier = agent.launch ? agent.launch.cwd.replace(/^~(?=$|\/)/, os.homedir()) : null;
  if (dossier) {
    const ici = src.chantiers.filter((c) => c.dossier === dossier || c.dossier.startsWith(dossier + path.sep));
    const nom = agent.launch!.cwd;
    lignes.push(ici.length
      ? `- Sessions Claude Code actives dans ${nom} : ${ici.map((c) => `${path.relative(path.dirname(dossier), c.dossier) || c.depot} (actif il y a ${c.depuis} s${c.quoi ? `, « ${clip(c.quoi, 120)} »` : ''})`).join(' ; ')}`
      : `- Aucune session Claude Code active dans ${nom} (rien d'écrit depuis 3 min).`);
  }
  const dernier = src.asks
    .filter((a) => a.id !== except && (a.chosen ?? a.agent) === agent.id && (a.answer || a.status === 'launched'))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  if (dernier) {
    const quoi = dernier.status === 'launched' && !dernier.answer ? 'session lancée' : `réponse : « ${clip((dernier.answers?.find((x) => x.agent === agent.id)?.text ?? dernier.answer ?? '').replace(/\s+/g, ' '), 300)} »`;
    lignes.push(`- Dernier échange (${paris(dernier.at)}) : « ${clip(dernier.text.replace(/\s+/g, ' '), 160)} » → ${quoi}`);
  }
  return lignes.join('\n');
}
