// Les interventions du Sysadmin sur Proxmox et les nœuds (mises à jour, réparations), décidées par Aymeric le 19/12 :
// 1. Diagnostic : quand Aymeric le demande, le Sysadmin prépare l'intervention (bloc ```intervention```) ; le moteur en
//    fait une tâche « à vérifier » dans le projet Homelab de Projets : problème, plan (commandes exactes), risques,
//    retour en arrière.
// 2. Accord : Aymeric répond GO en commentaire de la tâche. Rien ne se fait sans ce GO, ni sur une tâche que le
//    Sysadmin n'a pas préparée.
// 3. Exécution : une ronde voit le GO et lance le Sysadmin seul (Claude Code, SSH root vers les trois nœuds) sur ce plan,
//    rien de plus ; il commente le résultat, la tâche passe « à valider ».
// Le LXC 125 de l'optiplex porte toute l'IA : on n'y touche (ni à l'optiplex) que si aucun agent ne travaille.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { PROJETS_URL, type ProjetItem, type ProjetProject } from './projets.ts';
import { proxmoxConfig, proxmoxGet, type PveNodeTask } from './proxmox.ts';

export const NODES: Record<string, string> = { beelink: '192.168.68.100', optiplex: '192.168.68.101', minix: '192.168.68.102' };
const MARK = '— Intervention préparée par le Sysadmin (réponds GO en commentaire pour qu’il la fasse).';
const AUTHOR = 'Sysadmin';
/** Le début de la demande que le moteur fait au Sysadmin pour préparer les suites d'une intervention faite. */
export const SUITE = 'Suite de l’intervention';
const RUN_MS = 60 * 60_000;

export const INTERVENTION_RULES = `## Intervenir sur Proxmox et les nœuds (mises à jour, réparations)
D'abord lire et rapporter, toujours, dans cette réponse même. Proxmox (nœuds, VM/LXC, stockage, snapshots, tâches en
échec, sauvegardes : jobs, dernières tâches vzdump de chaque nœud, fin du log de celles qui ont échoué) et les paquets
des nœuds sont lus ci-dessus. « Regarde les backups », « fais-moi un rapport », « pourquoi ça échoue » : tu réponds avec
ce que tu y lis (quel job, quel invité, quelle date, la ligne d'erreur du log). Une lecture ne fait jamais de tâche ni
n'attend de GO. Si une lecture a échoué, dis laquelle et pourquoi (l'erreur écrite à sa place, ex. « Proxmox 403 »).

Le GO n'est que pour ce qui modifie. Tu as un accès complet : l'API Proxmox en administrateur et SSH root sur les trois
nœuds du cluster aylabs-cluster (beelink 192.168.68.100, optiplex 192.168.68.101, minix 192.168.68.102). Mais tu ne
modifies JAMAIS rien tout de suite : pour une mise à jour d'un nœud (apt update + apt full-upgrade), une réparation ou une
action sur une VM/LXC, tu prépares l'intervention et tu termines ta réponse par :
\`\`\`intervention
{"titre": "Mettre à jour minix", "machines": ["minix"],
 "probleme": "26 paquets à mettre à jour (dont le noyau ?)",
 "plan": ["ssh root@192.168.68.102 'apt-get update'", "ssh root@192.168.68.102 'DEBIAN_FRONTEND=noninteractive apt-get -y full-upgrade'", "ssh root@192.168.68.102 'test -f /var/run/reboot-required && echo REBOOT'"],
 "risques": "ce qui peut casser, ce qui est coupé et combien de temps, ce qui tourne sur la machine",
 "retour": "comment revenir en arrière (snapshot, ancien noyau au démarrage…)"}
\`\`\`
- "probleme" porte le diagnostic déjà fait, avec ce que tu as lu (« vzdump du 18/12 en échec sur LXC 105 : ERROR: … ») ;
  "plan" ne contient que la réparation ou la mise à jour, jamais des commandes pour aller lire ce qu'il fallait lire avant.
- Une réponse type : « Le job vzdump échoue parce que … (log du 18/12, invité X). Je propose de … : réponds GO. »
- Le moteur en fait une tâche dans le projet Homelab de Projets ; Aymeric répond GO, en commentaire de la tâche OU directement ici
  (Telegram, QG) : le moteur la lance aussitôt, sans attendre de ronde. Alors seulement tu la fais, exactement ce plan.
- Si sa demande ordonne déjà l'action (« tu peux redémarrer minix oui », « mets à jour minix », « vas-y, fais-le »), elle
  vaut GO : le moteur la note comme GO et la lance tout de suite. Ne lui demande PAS de répondre GO ; dis « Tu l'as
  demandé, je m'y mets. » Le second GO ne reste que pour ce qu'il n'a pas demandé explicitement (une question, un
  rapport, une réparation que tu proposes toi-même). L'optiplex attend toujours que personne ne travaille.
- N'invente jamais d'horaire de ronde ni de délai : un GO part dans la minute.
- Le plan : des commandes exactes, une machine à la fois. Snapshot d'abord avant de toucher une VM/LXC.
- Un nœud ne redémarre que si /var/run/reboot-required existe, et seulement si le plan le dit (dis-le dans les risques).
- L'optiplex porte le LXC 125 (toute l'IA, le QG) : il passe en dernier, et le moteur attend qu'aucun agent ne travaille pour y toucher.
- Regarde toujours les vzdump en cours sur les machines visées (dernières tâches vzdump ci-dessus, statut « en cours ») :
  s'il y en a un, dis-le dans "probleme" et "risques" (« vzdump du LXC 106 en cours sur optiplex depuis 23:00 »). Le
  moteur attend seul sa fin avant de lancer le plan (il revérifie toutes les 10 min, 3 h au plus), avec le même GO.
- Dans ta réponse : d'abord le diagnostic (ce que tu as lu, la cause), puis ce que tu proposes en deux lignes, et qu'il
  n'a plus qu'à répondre GO. Pas de bloc intervention pour une simple lecture, ni si rien n'est à modifier.`;

export interface Intervention { titre: string; machines: string[]; probleme: string; plan: string[]; risques: string; retour: string }

/** Sépare la réponse de son bloc ```intervention``` ; null si pas de bloc ou s'il est incomplet. */
/** Tous les blocs d'une réponse (le Sysadmin peut préparer plusieurs interventions d'un coup). */
export function parseInterventions(raw: string): { text: string; list: Intervention[]; errors: string[] } {
  const text = raw.replace(/```intervention\s*[\s\S]*?```/gi, '').trim();
  const list: Intervention[] = [], errors: string[] = [];
  for (const m of raw.matchAll(/```intervention\s*([\s\S]*?)```/gi)) {
    const one = parseIntervention(m[0]);
    if (one.intervention) list.push(one.intervention); else if (one.error) errors.push(one.error);
  }
  return { text, list: list.slice(0, 5), errors };
}

export function parseIntervention(raw: string): { text: string; intervention: Intervention | null; error?: string } {
  const m = /```intervention\s*([\s\S]*?)```/i.exec(raw);
  const text = raw.replace(/```intervention\s*[\s\S]*?```/gi, '').trim();
  if (!m) return { text, intervention: null };
  try {
    const o = JSON.parse(m[1]!) as Partial<Intervention>;
    const s = (v: unknown, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const i: Intervention = {
      titre: s(o.titre, 120), probleme: s(o.probleme), risques: s(o.risques), retour: s(o.retour),
      machines: Array.isArray(o.machines) ? o.machines.map((x) => String(x).toLowerCase()).slice(0, 5) : [],
      plan: Array.isArray(o.plan) ? o.plan.map((x) => String(x).trim()).filter(Boolean).slice(0, 30) : [],
    };
    if (!i.titre || !i.plan.length || !i.risques) return { text, intervention: null, error: 'intervention incomplète (titre, plan et risques sont obligatoires)' };
    return { text, intervention: i };
  } catch { return { text, intervention: null, error: 'bloc intervention illisible' }; }
}

const toucheIA = (i: Pick<Intervention, 'machines' | 'plan' | 'titre'>) =>
  i.machines.includes('optiplex') || /optiplex|192\.168\.68\.101|\b125\b/i.test([i.titre, ...i.plan].join(' '));

export function describe(i: Intervention, request: string): string {
  return [
    `Demande d'Aymeric : « ${request.slice(0, 300)} »`, '',
    `Machines : ${i.machines.join(', ') || '—'}${toucheIA(i) ? ' (l’optiplex porte le LXC 125, toute l’IA : fait seulement quand aucun agent ne travaille)' : ''}`, '',
    `Problème : ${i.probleme || '—'}`, '',
    'Plan (exactement ces commandes, dans cet ordre) :', ...i.plan.map((c, n) => `${n + 1}. ${c}`), '',
    `Risques : ${i.risques}`, '',
    `Retour en arrière : ${i.retour || '—'}`, '',
    MARK,
  ].join('\n');
}

async function projets<T>(method: string, p: string, body?: unknown): Promise<T> {
  const res = await fetch(`${PROJETS_URL}${p}`, { method, signal: AbortSignal.timeout(20_000), headers: body !== undefined ? { 'content-type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok || /^\s*<!doctype html/i.test(text)) throw new Error(`Projets ${res.status}`);
  return JSON.parse(text) as T;
}
const comment = (id: string, text: string, status?: ProjetItem['status']) => projets('POST', `/api/items/${encodeURIComponent(id)}/comments`, { author: AUTHOR, text, ...(status ? { status } : {}) });

async function homelabProject(): Promise<string> {
  const all = await projets<ProjetProject[]>('GET', '/api/projects');
  const p = all.find((x) => !x.archived && /^homelab$/i.test(x.name.trim()));
  if (p) return p.id;
  return (await projets<ProjetProject>('POST', '/api/projects', { name: 'Homelab', description: 'Le homelab : nœuds Proxmox, VM et LXC, stacks. Les interventions du Sysadmin attendent ici le GO d’Aymeric.' })).id;
}

/**
 * La demande ordonne elle-même l'action (« tu peux redémarrer minix oui », « mets à jour minix », « vas-y, fais-le ») :
 * elle vaut GO, on ne le redemande pas. Une question sans accord (« tu peux redémarrer minix ? »), une lecture ou un
 * refus (« ne redémarre pas », « attends ») ne valent pas GO. Décidé par Aymeric le 19/12.
 */
export function isExplicitOrder(raw: string): boolean {
  // seuls les mots d'Aymeric comptent (dans un relais, sa demande d'origine)
  const t = aymericWords(raw).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  if (/^(non|attends|attendons|pas maintenant|surtout pas)\b/.test(t)) return false;
  // « ne lance rien », « sans rien modifier », « lecture seule » : où qu'il soit, un refus d'agir l'emporte (23/12)
  if (/\b(ne|n')\s*(lance|lancez|fais|faites|modifie|modifiez|touche|touchez|change|changez|execute|executez|applique|appliquez)\s+(rien|pas)\b|\bsans rien (modifier|changer|toucher|lancer)\b|\ben lecture seule\b|\baymeric decidera\b/.test(t)) return false;
  // « fais-le », « lance-la » : impératif seulement en tête de phrase ou avec le trait d'union (« a lancé le 133 » n'en est pas un, 23/12)
  const accord = /\b(vas[- ]y|fais-le|fais-la|lance-la|lance-le|go|c'?est bon|ok pour|je valide|on y va)\b|\boui\b|^(fais|lance) (le|la)\b/;
  // une question sans accord n'est pas un ordre
  if (t.includes('?') && !accord.test(t)) return false;
  const ordre = /^(tu peux |peux[- ]tu |stp |s'il te plait )?(le |la |les )?(redemarre|reboote|mets a jour|mettre a jour|upgrade|relance|repare|reparer|applique|installe|nettoie|nettoyer|redemarrer|rebooter|relancer|appliquer|installer|depile|corrige|regle|traite|occupe[- ]toi|deploie|redeploie|fais (les|la|le|ces|tout|toutes)\b)/;
  const refus = /\b(ne|n')\s*\S+\s+(pas|rien|jamais)\b|\b(pas maintenant|attends|attendons|plus tard|surtout pas|non merci)\b/;
  // phrase par phrase (23/12, Aymeric : « vas-y, mets à jour. Juste, l'optiplex plus tard » est un ordre, l'exception n'annule pas le reste)
  return t.split(/[.!;,]|\b(?:mais|juste|sauf)\b/).map((c) => c.trim()).filter(Boolean).some((c) => !refus.test(c) && (accord.test(c) || ordre.test(c)));
}

/** Crée la tâche « à vérifier » dans Homelab ; renvoie la ligne à mettre sous la réponse. `order` : la demande
 *  ordonnait déjà l'action, elle est notée comme GO et part tout de suite (mêmes règles que tout GO : l'optiplex attend). */
export async function createIntervention(i: Intervention, request: string, order = false): Promise<string> {
  const projectId = await homelabProject();
  const item = await projets<ProjetItem>('POST', '/api/items', { projectId, title: i.titre, description: describe(i, request) });
  await comment(item.id, order ? 'Préparé. Ta demande vaut GO : je le fais, exactement ce plan.' : 'Préparé. Réponds GO en commentaire et je le fais, exactement ce plan.', 'a_verifier');
  const link = `${PROJETS_URL}/p/${projectId}?t=${item.id}`;
  if (!order) return `Tâche créée dans Homelab : « ${i.titre} » (${link}). Réponds GO en commentaire et je m’y mets.`;
  await projets('POST', `/api/items/${encodeURIComponent(item.id)}/comments`, { author: 'Aymeric', text: `GO (dans la demande même) : ${request.slice(0, 500)}` });
  if (deps) setTimeout(() => void rondeGo(deps!).catch(() => {}), 500);
  return `Tâche créée dans Homelab : « ${i.titre} » (${link}). Tu l’as demandé, ça vaut GO : je m’y mets${toucheIA(i) ? ' dès que plus aucun agent ne travaille (l’optiplex porte toute l’IA)' : ' maintenant'}. Le compte rendu arrive dans la tâche et ici.`;
}

// ─── la ronde : le GO d'Aymeric ───

export interface RunDeps {
  claude: () => string;
  cache: string;
  root: string;
  /** le Sysadmin prépare les suites d'une intervention faite (sa réponse, qui crée les tâches) */
  prepare?: (item: ProjetItem, report: string, go: string) => Promise<string>;
  /** les agents qui travaillent en ce moment (hors Sysadmin) */
  busy: () => Promise<string[]>;
  track: (a: { agent: string; text: string; step: string }) => { step: (s: string) => void; done: () => void };
  notify: (text: string) => Promise<unknown>;
  log: (msg: string) => void;
  /** une sauvegarde (vzdump) en cours sur ces machines : sa description, ou null ; `backupRunning` par défaut */
  backupRunning?: (machines: string[]) => Promise<string | null>;
}

// ─── attendre la fin d'une sauvegarde (vzdump) avant de lancer, ou de reprendre, une intervention ───
// Le 19/12, une intervention avec GO s'est arrêtée à l'étape 1 sur un vzdump du LXC 106 : Aymeric a dû y revenir.
// Maintenant le moteur attend seul, revérifie toutes les 10 min, reprend le plan avec le même GO, abandonne après 3 h.

export const WAIT_EVERY = 10 * 60_000;
export const WAIT_MAX = 3 * 60 * 60_000;
/** Une intervention en attente : depuis quand, la dernière vérification, ce qui tourne ; `report` : le compte rendu
 *  où Claude s'est arrêté (reprise) ; `ready` : la sauvegarde est finie, à lancer à la prochaine ronde. */
export interface Attente { since: number; checked: number; what: string; report?: string; ready?: boolean }
export type Attentes = Record<string, Attente>;

/** Que faire d'une intervention en attente, maintenant : `current` = la sauvegarde qui tourne encore, ou null. */
export function waitStep(w: Pick<Attente, 'since'>, now: number, current: string | null): 'reprendre' | 'attendre' | 'abandonner' {
  if (!current) return 'reprendre';
  return now - w.since >= WAIT_MAX ? 'abandonner' : 'attendre';
}
/** L'heure de revérifier (toutes les 10 min). */
export const waitDue = (w: Attente, now: number) => !w.ready && now - w.checked >= WAIT_EVERY;

/** La ligne `ATTENTE_SAUVEGARDE: <ce qui tourne>` d'un compte rendu (retirée du texte). Seulement elle : une phrase qui
 *  parle d'une sauvegarde en cours peut être dans un compte rendu réussi (« le vzdump en cours n'a pas été touché »). */
export function parseAttente(raw: string): { text: string; what: string | null } {
  const m = /^[ \t>*_`]*ATTENTE_SAUVEGARDE\s*:\s*(.+?)[*_`\s]*$/im.exec(raw);
  if (m) return { text: raw.replace(m[0], '').trim(), what: m[1]!.trim().slice(0, 300) || 'une sauvegarde' };
  return { text: raw.trim(), what: null };
}

const hhmm = (s: number) => new Date(s * 1000).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
/** Les vzdump qui tournent parmi les tâches d'un nœud (`status` et `endtime` manquent tant qu'elles tournent). */
export function runningBackups(tasks: PveNodeTask[], node: string): string | null {
  const l = tasks.filter((t) => t.type === 'vzdump' && !t.endtime && (!t.status || /^running$/i.test(t.status)))
    .map((t) => `vzdump ${t.id ? `de ${t.id}` : 'du job'} sur ${t.node || node} depuis ${hhmm(t.starttime)}`);
  return l.length ? l.join(', ') : null;
}

/** Les nœuds visés par une tâche d'intervention : sa ligne « Machines : » et les adresses du plan ; tous si rien. */
export function machinesOf(description: string): string[] {
  // sans la parenthèse sur l'optiplex que `describe` ajoute
  const line = (/^Machines : (.*)$/m.exec(description)?.[1] ?? '').split(' (')[0]!;
  const found = Object.entries(NODES).filter(([n, ip]) => new RegExp(`\\b${n}\\b`, 'i').test(line) || description.includes(ip)).map(([n]) => n);
  return found.length ? found : Object.keys(NODES);
}

const sshVzdump = (node: string) => new Promise<string | null>((resolve) => execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', `root@${NODES[node]}`,
  "pgrep -af '[v]zdump' | head -3"], { timeout: 20_000 }, (e, out) => {
  // pgrep sort en 1 s'il n'y a rien ; un nœud injoignable ne bloque pas (le plan s'arrêtera de lui-même)
  const l = e ? '' : out.trim();
  resolve(l ? `vzdump en cours sur ${node} (${clip(l.split('\n')[0]!, 120)})` : null);
}));

/** Lecture seule : l'API Proxmox (tâches actives de chaque nœud), sinon SSH (`pgrep vzdump`). */
export async function backupRunning(machines: string[]): Promise<string | null> {
  const nodes = machines.filter((m) => m in NODES);
  let cfg: ReturnType<typeof proxmoxConfig> = null;
  try { cfg = proxmoxConfig(); } catch { cfg = null; }
  const found = await Promise.all((nodes.length ? nodes : Object.keys(NODES)).map(async (n) => {
    if (cfg) {
      try { return runningBackups(await proxmoxGet<PveNodeTask[]>(cfg, `/nodes/${encodeURIComponent(n)}/tasks?typefilter=vzdump&source=active`), n); } catch { /* SSH */ }
    }
    return sshVzdump(n);
  }));
  const l = found.filter((x): x is string => !!x);
  return l.length ? l.join(' ; ') : null;
}

const attFile = (d: RunDeps) => path.join(d.cache, 'interventions-attente.json');
function loadAttentes(d: RunDeps): Attentes {
  try { return JSON.parse(fs.readFileSync(attFile(d), 'utf8')) as Attentes; } catch { return {}; }
}
function saveAttentes(d: RunDeps, a: Attentes): void {
  try { fs.mkdirSync(d.cache, { recursive: true }); fs.writeFileSync(attFile(d), JSON.stringify(a, null, 2)); } catch (e) { d.log(`interventions : attente non gardée (${(e as Error).message})`); }
}

/** Met l'intervention en attente : état gardé, commentaire dans la tâche, un mot sur Telegram. */
async function attendre(d: RunDeps, att: Attentes, item: ProjetItem, what: string, report?: string): Promise<void> {
  const now = Date.now();
  att[item.id] = { since: now, checked: now, what, ...(report ? { report: report.slice(0, 6000) } : {}) };
  saveAttentes(d, att);
  d.log(`intervention ${item.title} : en attente (${what})`);
  await comment(item.id, `En attente de la fin de la sauvegarde en cours (${what}) ; je revérifie toutes les 10 min, 3 h au plus, puis je reprends le plan avec ton GO.`).catch(() => {});
  await d.notify(`⏸️ ${item.title}\n\nUne sauvegarde tourne (${clip(what, 300)}) : j’attends qu’elle finisse et je reprends seul.\n\nLe détail : ${taskUrl(item)}`).catch(() => {});
}

/** Revérifie les interventions en attente dont c'est l'heure : reprise à la prochaine ronde, attente, ou abandon après 3 h. */
async function checkAttentes(d: RunDeps, open: ProjetItem[], att: Attentes): Promise<void> {
  const check = d.backupRunning ?? backupRunning;
  for (const [id, w] of Object.entries(att)) {
    const item = open.find((i) => i.id === id);
    if (!item) { delete att[id]; continue; } // tâche fermée entre-temps
    const now = Date.now();
    if (!waitDue(w, now)) continue;
    const current = await check(machinesOf(item.description)).catch(() => null);
    const step = waitStep(w, now, current);
    if (step === 'attendre') { w.checked = now; w.what = current!; continue; }
    if (step === 'reprendre') {
      w.ready = true;
      await comment(id, `La sauvegarde est finie (${w.what}) : je reprends le plan avec ton GO.`).catch(() => {});
      continue;
    }
    delete att[id];
    await comment(id, `Abandonné : la sauvegarde est toujours en cours après 3 h (${current}). Rien n’a été lancé de plus ; redis GO quand elle sera finie.`, 'a_verifier').catch(() => {});
    await d.notify(`⚠️ ${item.title}\n\nLa sauvegarde tourne toujours après 3 h (${clip(current!, 300)}) : j’abandonne, rien n’a été lancé de plus. Redis GO quand elle sera finie.\n\nLe détail : ${taskUrl(item)}`).catch(() => {});
  }
  saveAttentes(d, att);
}

const isGo = (c: { author: string; text: string }) => /aymeric/i.test(c.author) && /^\s*go\b/i.test(c.text);

/** Une tâche à faire maintenant : préparée par le Sysadmin, ni commencée ni faite, et Aymeric y a répondu GO. */
export function goNow(item: ProjetItem): boolean {
  // répondre GO dans Projets peut repasser la tâche « à faire » : les deux valent
  if ((item.status !== 'a_verifier' && item.status !== 'a_faire') || !item.description.includes(MARK)) return false;
  const cs = item.comments ?? [];
  const lastGo = cs.map((c, n) => (isGo(c) ? n : -1)).filter((n) => n >= 0).pop();
  if (lastGo === undefined) return false;
  // une intervention faite ne se refait pas : un GO après son compte rendu vaut pour ses suites (suiteNow)
  if (cs.some((c) => c.author === AUTHOR && /^Fait\./.test(c.text))) return false;
  // déjà commencée, ou abandonnée (sauvegarde trop longue), après ce GO : on ne relance pas
  return !cs.slice(lastGo + 1).some((c) => c.author === AUTHOR && /^(GO reçu|Abandonné)/.test(c.text));
}

/** Une intervention faite, et Aymeric répond GO à son compte rendu (« GO pour 1 et 2 ») : le Sysadmin prépare les suites. */
export function suiteNow(item: ProjetItem): { report: string; go: string } | null {
  if (!item.description.includes(MARK) || item.status === 'en_cours') return null;
  const cs = item.comments ?? [];
  const done = cs.map((c, n) => (c.author === AUTHOR && /^Fait\./.test(c.text) ? n : -1)).filter((n) => n >= 0).pop();
  if (done === undefined) return null;
  const go = cs.map((c, n) => (n > done && isGo(c) ? n : -1)).filter((n) => n >= 0).pop();
  if (go === undefined || cs.slice(go + 1).some((c) => c.author === AUTHOR && /^(Je prépare les suites|Suites)/.test(c.text))) return null;
  return { report: cs[done]!.text, go: cs[go]!.text };
}

/** Le compte rendu se termine… ou commence par « RÉSUMÉ : » (quelques lignes, pour Telegram), puis « --- » et le détail. */
export function splitReport(text: string): { resume: string; detail: string } {
  const m = /^\s*(?:\*\*)?R[ÉE]SUM[ÉE]\s*:?(?:\*\*)?\s*([\s\S]*?)\n\s*-{3,}\s*\n([\s\S]*)$/i.exec(text);
  if (m) return { resume: m[1]!.trim(), detail: m[2]!.trim() };
  // pas de résumé : les premières lignes, sans titres
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !/^#/.test(l));
  return { resume: lines.slice(0, 4).join('\n'), detail: text };
}
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const taskUrl = (i: ProjetItem) => `${PROJETS_URL}/p/${i.projectId}?t=${i.id}`;

const GUARD = (hook: string) => JSON.stringify({
  hooks: { PreToolUse: [{ matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: `python3 '${hook.replace(/'/g, "'\\''")}'` }] }] },
}, null, 2);

function runClaude(d: RunDeps, prompt: string, persona: string): Promise<{ ok: boolean; text: string }> {
  const settingsFile = path.join(d.cache, `intervention-${Date.now()}.settings.json`);
  fs.writeFileSync(settingsFile, GUARD(path.join(d.root, 'moteur/guards/intervention-guard.py')), { mode: 0o600 });
  return new Promise((resolve) => {
    const child = spawn(d.claude(), ['-p', '--model', 'claude-sonnet-5-5', '--output-format', 'json',
      '--permission-mode', 'acceptEdits', '--permission-prompts', 'none', '--allowedTools', 'Bash', 'Read', 'Grep', 'Glob',
      '--settings', settingsFile, '--append-system-prompt', persona], { cwd: d.root, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'qg-aylabs-sysadmin' } });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), RUN_MS);
    child.stdout.on('data', (c: Buffer) => { out += c; });
    child.stderr.on('data', (c: Buffer) => { err += c; });
    child.stdin.end(prompt);
    child.on('close', (code) => {
      clearTimeout(timer); fs.rmSync(settingsFile, { force: true });
      try { const r = JSON.parse(out) as { result?: string; is_error?: boolean }; resolve({ ok: code === 0 && !r.is_error, text: r.result ?? '' }); } catch { resolve({ ok: false, text: (err || out).slice(-1500) }); }
    });
  });
}

let running = false;
const waited = new Set<string>();
let deps: RunDeps | null = null;

/** Les interventions préparées qui attendent encore leur GO. */
const pending = (items: ProjetItem[]) => items.filter((i) => (i.status === 'a_verifier' || i.status === 'a_faire') && i.description.includes(MARK) && !goNow(i));

/** Un GO dit au Sysadmin dans la conversation (Telegram, QG) : sur une seule intervention en attente, ou celle que la
 *  demande nomme, il vaut le GO en commentaire ; la tâche part tout de suite. Renvoie la réponse, ou null si ce n'est pas un GO. */
export function isChatGo(text: string): boolean {
  return /(^|[\s,.!])go([\s,.!]|$)/i.test(text) && /^\s*(oui|ok|vas[- ]y|c'?est bon|d'accord)?[\s,!.]*go\b|\bGO\b|\b(go|fais[- ]le|lance)\b.*\b(maintenant|tout de suite|direct)/i.test(text);
}
/** Les mots d'Aymeric seuls : dans un relais d'un collègue, sa demande d'origine (le GO d'un agent ne vaut jamais le sien :
 *  le 22/12, « GO donné » écrit par la Cheffe de projet a été noté au nom d'Aymeric sur une intervention Proxmox). */
export function aymericWords(text: string): string {
  const m = /La demande d’origine d’Aymeric : « ([\s\S]*) »\s*$/.exec(text);
  return m ? m[1]! : text;
}
/** Quelle intervention ce GO vise. Un GO court (« ok go ») vaut pour la seule en attente ; un long message (un dépilage,
 *  une consigne) ne vaut que pour celle qu'il nomme : le 23/12, « dépile les 12 tâches Homelab… c'est son GO » a lancé
 *  l'intervention Watched, la seule en attente, qu'Aymeric voulait voir plus tard. null = laquelle ? ; 'aucune' = pas un GO d'intervention. */
export function pickGo(text: string, list: ProjetItem[]): ProjetItem | null | 'aucune' {
  const words = (s: string) => new Set(s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{4,}/g) ?? []);
  const asked = words(text);
  const scored = list.map((i) => ({ i, n: [...words(i.title)].filter((w) => asked.has(w)).length })).sort((a, b) => b.n - a.n);
  if (scored[0] && scored[0].n > (scored[1]?.n ?? 0)) return scored[0].i;
  if (text.trim().length > 60) return 'aucune';
  return list.length === 1 ? list[0]! : null;
}
export async function goFromChat(raw: string): Promise<string | null> {
  const text = aymericWords(raw);
  if (!isChatGo(text)) return null;
  const list = pending(await projets<ProjetItem[]>('GET', '/api/items?status=open'));
  if (!list.length) return null;
  const pick = pickGo(text, list);
  if (pick === 'aucune') return null;
  if (!pick) return `Il y a ${list.length} interventions qui attendent ton GO : ${list.map((i) => `« ${i.title} »`).join(', ')}. Laquelle ? Redis GO avec son nom.`;
  await projets('POST', `/api/items/${encodeURIComponent(pick.id)}/comments`, { author: 'Aymeric', text: `GO (donné dans la conversation) : ${text.slice(0, 500)}` });
  if (deps) setTimeout(() => void rondeGo(deps!).catch(() => {}), 500);
  return `GO reçu pour « ${pick.title} » : je m’y mets maintenant. Le compte rendu arrive dans la tâche et ici.`;
}

export async function rondeGo(d: RunDeps): Promise<void> {
  if (running) return;
  let items: ProjetItem[];
  let open: ProjetItem[];
  try { open = await projets<ProjetItem[]>('GET', '/api/items?status=open'); } catch (e) { d.log(`interventions : ${(e as Error).message}`); return; }
  const att = loadAttentes(d);
  // en attente d'une sauvegarde : revérifiée toutes les 10 min
  if (Object.values(att).some((w) => waitDue(w, Date.now())) || Object.keys(att).some((id) => !open.some((i) => i.id === id))) {
    running = true;
    try { await checkAttentes(d, open, att); } finally { running = false; }
  }
  // une intervention en attente ne part que quand sa sauvegarde est finie (`ready`), avec le même GO
  items = open.filter((i) => (att[i.id] ? !!att[i.id]!.ready : goNow(i)));
  const item = items[0];
  if (!item) {
    // un GO sur le compte rendu d'une intervention faite : le Sysadmin prépare les suites qu'il proposait
    const suite = d.prepare ? open.map((i) => ({ i, s: suiteNow(i) })).find((x) => x.s) : undefined;
    if (!suite || !d.prepare) return;
    running = true;
    const actif = d.track({ agent: 'mecano', text: suite.i.title, step: 'prépare les suites validées par Aymeric' });
    try {
      await comment(suite.i.id, 'Je prépare les suites que tu valides.');
      const out = await d.prepare(suite.i, suite.s!.report, suite.s!.go);
      await comment(suite.i.id, `Suites préparées.\n\n${out}`, 'a_valider');
      await d.notify(`📋 Suites de « ${suite.i.title} »\n\n${clip(out, 1500)}`).catch(() => {});
    } catch (e) {
      await comment(suite.i.id, `Suites pas préparées : ${(e as Error).message}`).catch(() => {});
    } finally { actif.done(); running = false; }
    return;
  }
  // l'optiplex (LXC 125, toute l'IA) : seulement quand plus personne ne travaille
  if (/optiplex|192\.168\.68\.101|\b125\b/i.test(item.description)) {
    const who = await d.busy();
    if (who.length) {
      if (!waited.has(item.id)) { waited.add(item.id); await comment(item.id, `GO bien vu. J’attends que plus personne ne travaille avant de toucher à l’optiplex (en ce moment : ${who.join(', ')}).`).catch(() => {}); }
      return;
    }
  }
  // une sauvegarde tourne sur les machines visées : on attend sa fin au lieu de partir
  const reprise = att[item.id];
  if (!reprise) {
    running = true;
    let current: string | null = null;
    try { current = await (d.backupRunning ?? backupRunning)(machinesOf(item.description)).catch(() => null); } finally { running = false; }
    if (current) { await attendre(d, att, item, current); return; }
  } else { delete att[item.id]; saveAttentes(d, att); }
  running = true; waited.delete(item.id);
  const actif = d.track({ agent: 'mecano', text: item.title, step: reprise ? 'reprend l’intervention après la sauvegarde' : 'fait l’intervention validée par Aymeric' });
  try {
    await comment(item.id, reprise ? 'GO reçu (le même), je reprends.' : 'GO reçu, je m’y mets.', 'en_cours');
    d.log(`intervention : ${item.title}`);
    const persona = fs.readFileSync(path.join(d.root, 'agents/mecano/CLAUDE.md'), 'utf8');
    const prompt = `Aymeric a répondu GO à cette intervention que tu as préparée. Fais exactement ce plan, dans cet ordre, rien de plus.
Après chaque commande, regarde le résultat : si quelque chose ne va pas, arrête-toi et explique (ne tente pas autre chose).
Le Mac a un accès SSH root aux nœuds (ssh -o BatchMode=yes root@<ip>). Pour apt, toujours DEBIAN_FRONTEND=noninteractive et -y.
Ne redémarre un nœud que si le plan le dit et que /var/run/reboot-required existe ; après un redémarrage, attends qu'il réponde en SSH et qu'il soit dans le cluster (pvecm status).
À la fin, ton compte rendu en français pour Aymeric, sous cette forme exacte :
RÉSUMÉ : 3 lignes au plus, lues sur un téléphone (le résultat, ce qui a changé, ce qu'il doit décider s'il y a lieu).
---
Le détail : ce qui a été fait, ce qui a changé (paquets, noyau, redémarrage), l'état de la machine maintenant, et s'il reste
quelque chose à faire (des suites numérotées, qu'il pourra valider d'un GO).
Si tu t'arrêtes parce qu'une sauvegarde (vzdump) tourne sur la machine, ne force rien : termine ton compte rendu par une
ligne seule « ATTENTE_SAUVEGARDE: <ce qui tourne, sur quelle machine, depuis quand> ». Le moteur attend sa fin et te relance sur ce plan.
${reprise?.report ? `
Reprise : tu t'étais arrêté parce qu'une sauvegarde tournait (${reprise.what}). Elle est finie. Vérifie où en est la machine
et reprends le plan là où il s'est arrêté, sans refaire ce qui est déjà fait. Ton compte rendu d'alors :
${reprise.report.slice(0, 4000)}
` : ''}
# ${item.title}
${item.description.replace(MARK, '').trim()}${(() => { const go = [...(item.comments ?? [])].reverse().find(isGo); const extra = go?.text.replace(/^\s*(GO\b[^:]*:?)/i, '').trim(); return extra ? `\n\nCe qu'Aymeric a ajouté avec son GO : « ${extra} »` : ''; })()}`;
    const r = await runClaude(d, prompt, persona);
    const pause = parseAttente((r.text || 'Pas de compte rendu.').slice(0, 15_000));
    const text = pause.text;
    const { resume, detail } = splitReport(text);
    // arrêté sur une sauvegarde en cours : pas « Fait. » (ni suites), on attend sa fin puis on reprend seul
    if (pause.what) {
      await comment(item.id, `Interrompu : une sauvegarde tourne.\n\n**Résumé** : ${resume}\n\n${detail}`, 'a_verifier');
      await attendre(d, att, item, pause.what, text);
      return;
    }
    await comment(item.id, `${r.ok ? 'Fait.' : 'Pas terminé.'}\n\n**Résumé** : ${resume}\n\n${detail}`, r.ok ? 'a_valider' : 'a_verifier');
    // Telegram : le résumé seulement, le détail reste dans la tâche
    await d.notify(`${r.ok ? '✅' : '⚠️'} ${item.title}\n\n${clip(resume, 900)}\n\nLe détail : ${taskUrl(item)}`).catch(() => {});
  } catch (e) {
    d.log(`intervention ${item.title} : ${(e as Error).message}`);
    await comment(item.id, `Pas fait : ${(e as Error).message}`, 'a_verifier').catch(() => {});
  } finally { actif.done(); running = false; }
}

export function startInterventions(d: RunDeps): void {
  deps = d;
  const tick = () => void rondeGo(d).catch((e: Error) => d.log(`interventions : ${e.message}`));
  setTimeout(tick, 30_000);
  setInterval(tick, 60_000).unref();
}

/** Pour le diagnostic : l'état des paquets de chaque nœud (lecture seule, par SSH). */
export function nodesReport(): Promise<string> {
  const one = (name: string, ip: string) => new Promise<string>((resolve) => execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', `root@${ip}`,
    'echo "version: $(pveversion)"; echo "paquets à mettre à jour: $(apt list --upgradable 2>/dev/null | grep -c upgradable)"; apt list --upgradable 2>/dev/null | grep -E "^(pve-|proxmox-|linux-|qemu|lxc)" | cut -d/ -f1 | head -15 | sed "s/^/  - /"; test -f /var/run/reboot-required && echo "redémarrage demandé: oui" || echo "redémarrage demandé: non"; echo "uptime: $(uptime -p)"'],
  { timeout: 20_000 }, (e, out) => resolve(`### ${name} (${ip})\n${e ? `injoignable en SSH (${e.message.split('\n')[0]})` : out.trim()}`)));
  return Promise.all(Object.entries(NODES).map(([n, ip]) => one(n, ip))).then((l) => `${l.join('\n\n')}\n\nLe LXC 125 « docker » de l’optiplex porte toute l’IA (le QG, Dockhand).`);
}
