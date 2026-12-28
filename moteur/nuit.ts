// Le dépilage de la nuit (demande d'Aymeric, 22/12/2026) : les tâches « à faire » de Projets qui ne sont pas critiques
// partent toutes seules la nuit, une à la fois, comme si Aymeric avait cliqué « Lancer » dans Projets.
// - À NUIT_TACHES (1 h par défaut, « off » pour couper), la Cheffe de projet trie les tâches : seules partent celles que le
//   Développeur peut faire seul dans le code d'une appli, sans risque (pas l'infra, Home Assistant, l'argent, les messages
//   à d'autres, les suppressions, ni ce qui demande une décision d'Aymeric). Le projet Homelab ne part jamais.
// - Une tâche à la fois : la suivante attend que le Développeur ait fini ; rien ne démarre après NUIT_FIN (6 h), au plus
//   NUIT_MAX tâches (6). Une tâche tentée une nuit n'est pas retentée avant 7 jours (si elle est revenue « à faire »).
// - Un message Telegram au départ (ce qui part, ce qui est gardé pour Aymeric) ; chaque tâche a ensuite le sien.
// - Dépôt pas propre (24/12 : Bonap avait des modifs non commitées, la Cheffe de projet annonçait la tâche puis le moteur
//   la refusait) : vérifié avant le tri et juste avant chaque lancement (`etatDepot`). La tâche n'est ni annoncée ni
//   tentée, elle reste « à faire » avec un commentaire qui dit pourquoi, et le récap du matin (NUIT_RECAP, 8 h) la liste.
// - En pause (28/12, le 24/12 Aymeric : « annule Bonap pour le moment ») : statut `en_pause` de Projets, posé par la
//   Cheffe de projet. Seules les « à faire » partent, donc jamais triée, annoncée ni lancée ; le départ et le récap du
//   matin disent combien attendent (`enPause`). Aymeric la reprend en la repassant « à faire ».
import type { ProjetItem, ProjetProject } from './projets.ts';

export const NUIT_RULES = 'Fais chaque tâche que tu peux faire seul. Pour celles qui bloquent (décision, accès ou token manquant), écris dans la tâche une analyse avec les options, ta recommandation et la question pour moi, puis passe-la « à vérifier ». Rends compte de chaque tâche reçue.';
/** Jamais lancés la nuit : l'infra du homelab (Proxmox, mises à jour, Home Assistant) se fait avec Aymeric. */
export const JAMAIS = new Set(['homelab']);
export const RETENTE_MS = 7 * 86_400_000;

/** Est-on dans la fenêtre de la nuit (HH:MM de Paris) ? Elle peut passer minuit. */
export function inWindow(time: string, start: string, end: string): boolean {
  const t = time.slice(0, 5);
  return start <= end ? t >= start && t < end : t >= start || t < end;
}

export interface Candidate { id: string; project: string; projectName: string; story: string | null; title: string; description: string; folder?: string | null }

/** Les tâches qui peuvent être proposées au tri : « à faire », projet actif et pas interdit, pas tentée récemment. */
export function candidates(projects: ProjetProject[], items: ProjetItem[], tried: Record<string, number>, now = Date.now()): Candidate[] {
  const live = new Map(projects.filter((p) => !p.archived && !JAMAIS.has(p.id)).map((p) => [p.id, p.name]));
  const folders = new Map(projects.map((p) => [p.id, p.folder]));
  const stories = new Map(items.filter((i) => i.kind === 'story').map((s) => [s.id, s.title]));
  return items
    .filter((i) => i.kind === 'tache' && i.status === 'a_faire' && live.has(i.projectId) && !(tried[i.id] && now - tried[i.id]! < RETENTE_MS))
    .map((i) => ({ id: i.id, project: i.projectId, projectName: live.get(i.projectId)!, story: i.parentId ? stories.get(i.parentId) ?? null : null, title: i.title, description: i.description ?? '', folder: folders.get(i.projectId) ?? null }));
}

/** Les tâches en pause des projets actifs (dites au départ et au récap du matin, jamais lancées). */
export function enPause(projects: ProjetProject[], items: ProjetItem[]): { title: string; projectName: string }[] {
  const live = new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p.name]));
  return items.filter((i) => i.kind === 'tache' && i.status === 'en_pause' && live.has(i.projectId)).map((i) => ({ title: i.title, projectName: live.get(i.projectId)! }));
}
const pauseLine = (n: number) => `${n > 1 ? `${n} tâches` : 'Une tâche'} en pause, non lancée${n > 1 ? 's' : ''} (repasse-${n > 1 ? 'les' : 'la'} « à faire » pour reprendre).`;

/** La consigne de tri de la Cheffe de projet. */
export function triPrompt(list: Candidate[], max: number): { system: string; prompt: string } {
  return {
    system: `Tu es la Cheffe de projet du QG AyLabs. Cette nuit, pendant qu'Aymeric dort, le Développeur (Claude Code, dans les dépôts de ses applis, qui commit et met en ligne tout seul) peut faire des tâches sans lui. Choisis celles qui ne sont PAS critiques.
Une tâche peut partir la nuit seulement si TOUT est vrai :
- c'est du code ou de l'interface dans une appli d'Aymeric (son dépôt), que le Développeur peut faire seul ;
- une erreur se corrige facilement (un commit à annuler) : pas de migration de données risquée, pas de suppression de données ;
- pas d'infra (Proxmox, LXC, Docker, réseau, Pangolin, sauvegardes, mises à jour système), pas de Home Assistant, de domotique ni de sécurité (alarme, accès) ;
- pas d'argent, de paiement, de contrat ni de message envoyé à quelqu'un d'autre qu'Aymeric (mail, sponsor, publication) ;
- la tâche est claire : pas de choix à faire par Aymeric, pas de token ou d'accès qui manque.
Dans le doute, garde-la pour Aymeric. Au plus ${max}, les plus utiles d'abord.
Réponds seulement par des lignes :
NUIT: <id>   (une par tâche qui part)
GARDE: <id> | <pourquoi, en quelques mots>   (une par tâche gardée)`,
    prompt: `## Les tâches « à faire »\n${list.map((c) => `- [${c.id}] ${c.projectName}${c.story ? ` › ${c.story}` : ''} : ${c.title}${c.description ? ` — ${c.description.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`).join('\n')}`,
  };
}

/** Les tâches retenues par le tri (ids connus seulement, dans l'ordre, au plus `max`) et celles gardées avec leur raison. */
export function parseTri(text: string, ids: Set<string>, max: number): { nuit: string[]; garde: { id: string; why: string }[] } {
  const nuit: string[] = [], garde: { id: string; why: string }[] = [];
  for (const line of text.split('\n')) {
    const n = /^\s*NUIT:\s*\[?([\w-]+)\]?/.exec(line);
    if (n && ids.has(n[1]!) && !nuit.includes(n[1]!)) { nuit.push(n[1]!); continue; }
    const g = /^\s*GARDE:\s*\[?([\w-]+)\]?\s*\|?\s*(.*)$/.exec(line);
    if (g && ids.has(g[1]!)) garde.push({ id: g[1]!, why: g[2]!.trim() });
  }
  return { nuit: nuit.slice(0, max), garde };
}

/** Le texte envoyé à la Cheffe de projet : le même que le bouton « Lancer » de Projets pour une tâche. */
export const launchText = (c: Candidate) =>
  `Dans le projet « ${c.projectName} »${c.story ? `, story « ${c.story} »` : ''} : fais la tâche « ${c.title} ». ${NUIT_RULES} (Lancée toute seule cette nuit : Aymeric dort, ne lui pose pas de question en direct.)`;

/** Le message Telegram du départ. */
export function departMessage(parties: Candidate[], gardees: number, sautees = 0, pauses = 0): string | null {
  if (!parties.length) return null;
  return `🌙 Cette nuit, je lance ${parties.length > 1 ? `${parties.length} tâches` : 'une tâche'} toute${parties.length > 1 ? 's' : ''} seule${parties.length > 1 ? 's' : ''}, une à la fois :\n${parties.map((c) => `• ${c.projectName} : ${c.title}`).join('\n')}${gardees ? `\n\n${gardees} autre${gardees > 1 ? 's' : ''} gardée${gardees > 1 ? 's' : ''} pour toi (critique${gardees > 1 ? 's' : ''} ou à décider).` : ''}${sautees ? `\n${sautees} pas lancée${sautees > 1 ? 's' : ''} : dépôt pas propre (détail au récap du matin).` : ''}${pauses ? `\n${pauseLine(pauses)}` : ''}`;
}

/** L'état du dépôt d'une tâche : sa branche et ses fichiers non commités. */
export interface EtatDepot { repo: string; branch: string; files: string[] }
/** Une tâche sautée cette nuit parce que son dépôt n'était pas propre. */
export interface Sautee { id: string; title: string; projectName: string; repo: string; why: string }

/** Pourquoi on ne lance pas dans ce dépôt (null = propre, on peut). Même règle que `precheck` de dev.ts : main, rien qui traîne. */
export function pasPropre(e: EtatDepot, shared: Set<string> = new Set()): string | null {
  if (e.branch !== 'main') return `${e.repo} est sur la branche ${e.branch}, pas main`;
  if (e.files.length && !shared.has(e.repo)) return `${e.repo} a des modifications non commitées (${e.files.slice(0, 4).join(', ')}${e.files.length > 4 ? `, +${e.files.length - 4}` : ''})`;
  return null;
}

/** Le commentaire posé dans la tâche sautée (elle reste « à faire »). */
export const sauteeNote = (why: string) =>
  `Pas lancée au dépilage de nuit : ${why}. Quelqu'un y travaille sans doute (une session ouverte) ; elle repartira une nuit où le dépôt sera propre, ou commite / range ces fichiers puis lance-la.`;

/** Le récap du matin des tâches non lancées (null s'il n'y en a pas). */
export function recapMessage(sautees: Sautee[], pauses: { title: string; projectName: string }[] = []): string | null {
  if (!sautees.length && !pauses.length) return null;
  const n = sautees.length;
  const sale = n ? `${n > 1 ? `${n} tâches pas lancées` : 'une tâche pas lancée'}, dépôt pas propre. ${n > 1 ? 'Elles restent' : 'Elle reste'} « à faire ».\n${sautees.map((s) => `• ${s.projectName} : ${s.title} — ${s.why}`).join('\n')}` : '';
  const pause = pauses.length ? `${pauseLine(pauses.length)}\n${pauses.map((p) => `• ${p.projectName} : ${p.title}`).join('\n')}` : '';
  return `☀️ Dépilage de la nuit : ${[sale, pause].filter(Boolean).join('\n\n')}`;
}
