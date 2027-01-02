// Le moteur du QG, sur le Mac : c'est ici que tourne l'IA. Il se connecte au QG (flux SSE
// `GET /api/moteur/connect`, clé MOTEUR_TOKEN) et exécute les travaux qu'il reçoit :
//   - `think`  : un appel à Claude sans outils (`claude -p`, abonnement claude.ai) ; le Standardiste s'en sert pour aiguiller ;
//   - `transcribe` : la dictée (audio) → texte, par Whisper (whisper.cpp natif sur ce Mac) ;
//   - `launch` : ouvre dans Terminal une session Claude Code pour un agent, dans son dossier, avec la demande
//                (avec Remote Control : elle se reprend aussi depuis l'appli Claude du téléphone) ;
//   - `reply`  : réponse directe d'un agent, sans outils, à partir des pages que l'annuaire lui donne à lire ;
//   - `notify` : un message pour Aymeric sur Telegram.
// Il tient aussi le bot Telegram du Standardiste (moteur/telegram.ts) si TELEGRAM_BOT_TOKEN est rempli.
// Les résultats repartent par `POST /api/moteur/jobs/:id`. Aucun navigateur n'a à joindre le Mac.
//
// Réglages dans `.env` à la racine du dépôt (non versionné) : MOTEUR_TOKEN (obligatoire), QG_URL, CLAUDE_BIN,
// TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID, TODO_API_KEY (facultative : Todo est ouvert sur le réseau de la maison).
// Lancement : `npm run moteur`, ou l'agent launchd `fr.aylabs.qg-moteur` posé par moteur/install.sh.
// en premier : le .env doit être lu avant que les autres modules ne lisent process.env
import { ROOT } from './env.ts';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENTS } from '../shared/team.ts';
import { commandScript, expandHome, firstMessage, guardSettings } from './launch.ts';
import { SESSION_TITLE, snapshot, startBeat, track } from './actifs.ts';
import { REPOND, etatAgent } from './etat.ts';
import { startLocal } from './local.ts';
import { METEO_SYSTEM, jourFrom, makePodcast, parseMeteo, type CastInfo, type Dossier, type Feedback, type Jour } from './podcast.ts';
import { chantiers } from './chantiers.ts';
import { parseRelay, relayRules, type Relay } from './relais.ts';
import { AMELIORATEUR, RECENT, addNoted, eveningAsk, exchangesBrief, newSince, notedTitles, readNoted, recentChanges, roundAsk } from './ameliorateur.ts';
import { startTelegram, type FilmVu } from './telegram.ts';
import { VEILLE_SYSTEM, budgetVideos, costEach, decide, mcpConfig, readJournal, runNote, runVeille, veilleArgs, veillePrompt, type Trigger, type VideoPlan } from './veille-video.ts';
import { bulletinAsk, DAILY_SYSTEM, JOURNALISTE, NEWS_URL, chefAsk, news, commitsSince, daysBefore, deepAsk, MAISON_BILAN, equipeDe, exchangesBetween, teamAsk, jourDe, lastEditions, newsSettings, parseEdition, pool, projetsBrief, publish, runClaude, themeSystem, withSummaries, withoutBlocks, type Edition, type Interview, type Theme } from './journaliste.ts';
import { TODO_RULES, confirmation, parseActions, type NewTask, type TaskChange } from './actions.ts';
import { conversation } from '../shared/routing.ts';
import { TEAMS, TEAM_LABEL, type Ask, type ReplyContext, type Turn } from '../shared/types.ts';
import { HOMELAB_RULES, homelabReport, homelabTargets, journal, lastActions, parseHomelab, runHomelab, vet } from './homelab.ts';
import { withoutGhosts } from './voice.ts';
import { SCRIPT_RULES, getProduction, openProductions, parseScriptActions, parseWhich, runScript, whichPrompt } from './script.ts';
import { expandUrl } from './context.ts';
import { PEOPLE_RULES, parsePeopleActions, runPeople } from './people.ts';
import { askedFor, PLANNING_RULES, knownFrom, parsePlanningActions, runPlanning, studioCall, type PlanningKnown } from './planning.ts';
import { startVeille } from './veille.ts';
import { startRelanceLecture } from './lecture.ts';
import { startRappelsVoiture } from './voitures.ts';
import { startCi } from './ci.ts';
import { REPAS_RULES, parseRepas, runRepas, type Meal } from './repas.ts';
import { proxmoxBrief, proxmoxConfig, proxmoxGet, proxmoxReport, type PveBackupJob, type PveNodeTask } from './proxmox.ts';
import { DEMANDE as MAJ_NUIT_DEMANDE, apresSauvegardes, interventionNuit, messageBreaking, nuitDe, simulation } from './majnuit.ts';
import { noteSession, startSalaires } from './salaires.ts';
import { mailsBrief, mailsComplets, startMailWatch } from './mails.ts';
import { MEMOIRE_RULES, notesFor, parseMemoire, saveNotes } from './memoire.ts';
import { MONTAGE_RULES, montageBrief, parseMontage, runMontage, startMontageQueue } from './montage.ts';
import { INTERVENTION_RULES, NODES, SUITE, createIntervention, goFromChat, isExplicitOrder, nodesReport, parseInterventions, startInterventions } from './intervention.ts';
import { aynalyticsBrief } from './aynalytics.ts';
import { RAPPEL_TITLE, SOURCES, comptaBrief, staleSources, syncMoney } from './compta.ts';
import { CARTE, GIT, IDENTITY, SHARED_REPOS, deploy, develop, readSuites, stripSuites, leftovers, listRepos, parseRepo, precheck, repoPrompt, shorten, type DevDeps, type DevResult } from './dev.ts';
import { startRelance } from './relance.ts';
import { jsonOnly } from './ollama.ts';
import { RETENTE_MS, candidates, departMessage, enPause, inWindow, launchText, parseTri, pasPropre, recapMessage, sauteeNote, triPrompt, type Candidate, type Sautee } from './nuit.ts';
import { Indisponible, LOCAL_TOOLS_RULES, MAJ_DEMANDE, MAJ_OUTILS, RICK, claudeMcpArgs, majMessage, claudeMcpFile, fallbackMessage, localRunsBrief, onLocalFallback, readRuns, startRonde, thinkLocal } from './maison.ts';
import { cutMessage, forget, note, step as noteStep, takeOrphans, type EnCours } from './coupes.ts';
import { RepoLocks, addCopy, aheadOf, branchExists, branchOf, copyDir, mergeCopy, removeCopy } from './copies.ts';
import { captureLinks } from './captures.ts';
import { DONE, DONE_WORD, MAX_TACHES, doneLine, PROJETS_RULES, WANTS_TASKS, backlogFor, backlogLine, byStory, planBacklog, commentItem, deliveredCommit, deliveredReply, defautsSansTache, followUp, noteDefauts, readDefauts, stripDefauts, namedStory, namedTasks, repoFromProjets, listItems as projetItems, listProjets, parseProjetActions, mergeReport, readReport, runProjets, settleTasks, startTasks, stripReport, stuckCommit, stuckNote, stuckTasks, taskCommitArgs, tasksBrief, tasksForRepo, type ProjetItem, type ProjetProject, type Report } from './projets.ts';

const QG_URL = (process.env.QG_URL || 'https://qg.lefeyer.fr').replace(/\/$/, '');
const TOKEN = process.env.MOTEUR_TOKEN || '';
if (TOKEN.length < 24) { console.error('MOTEUR_TOKEN manquant ou trop court dans .env'); process.exit(1); }
const auth = { Authorization: `Bearer ${TOKEN}` };
const CACHE = path.join(os.homedir(), 'Library/Caches/qg-aylabs');
/** Les tâches que l'Améliorateur a fait noter (pour son récap du soir). */
const NOTED = path.join(CACHE, 'ameliorateur-taches.json');
/** Les chantiers du Développeur en cours : ce qui y reste au démarrage a été coupé par un redémarrage. */
const EN_COURS = path.join(CACHE, 'chantiers-en-cours.json');
fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 });

// --- Claude Code : le CLI de l'app Claude, sinon l'installation native ---
function newest(dir: string, sub: (d: string) => string): string | null {
  if (!fs.existsSync(dir)) return null;
  for (const d of fs.readdirSync(dir).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
    const p = sub(path.join(dir, d));
    if (fs.existsSync(p)) return p;
  }
  return null;
}
function findClaude(): string {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const app = newest(path.join(os.homedir(), 'Library/Application Support/Claude/claude-code'), (v) => {
    // l'appli range aussi des fichiers à côté des versions (predownload-version) : seulement les dossiers
    const build = fs.existsSync(v) && fs.statSync(v).isDirectory() ? fs.readdirSync(v).find((b) => fs.existsSync(path.join(v, b, 'claude.app'))) : undefined;
    return build ? path.join(v, build, 'claude.app/Contents/MacOS/claude') : '';
  });
  const native = newest(path.join(os.homedir(), '.local/share/claude/versions'), (v) => v);
  const found = app ?? native;
  if (!found) throw new Error('CLI claude introuvable (définir CLAUDE_BIN)');
  return found;
}
// l'appli Claude se met à jour seule et supprime l'ancienne version : on recherche le CLI dès que le chemin retenu a disparu
let claudePath = findClaude();
function claudeBin(): string {
  if (!fs.existsSync(claudePath)) claudePath = findClaude();
  return claudePath;
}

/** Un appel à Claude sans outils : la consigne, la demande, le texte de la réponse. */
/** `mcp` : les outils d'un serveur MCP pour cet appel (le Domoticien et ha-mcp), rien d'autre. */
/** `bare` : sans les réglages ni la mémoire de l'utilisateur (~/.claude/CLAUDE.md…), seulement la consigne donnée (tâches des applis). */
function think({ model, system, prompt, agent, mcp, bare }: { model: string; system: string; prompt: string; agent?: string; mcp?: { server: string; tools?: string[]; readOnly?: boolean; unlock?: string[] }; bare?: boolean }, ms = 80_000): Promise<{ text: string; cost: number | null }> {
  const tools = mcp ? claudeMcpArgs({ file: claudeMcpFile(mcp.server, CACHE), server: mcp.server, tools: mcp.tools ?? [], readOnly: mcp.readOnly, unlock: mcp.unlock }) : [];
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBin(), ['-p', '--model', model, '--output-format', 'json', '--tools', '', ...(bare ? ['--setting-sources', ''] : []), ...tools, '--system-prompt', system], {
      cwd: CACHE, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'qg-aylabs-moteur' },
    });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), ms);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as { result?: string; is_error?: boolean; total_cost_usd?: number; session_id?: string };
        // pour les salaires : cette session a travaillé pour cet agent (moteur/salaires.ts)
        if (agent) noteSession(CACHE, r.session_id, agent);
        if (r.is_error || typeof r.result !== 'string') return reject(new Error(r.result || 'Claude n’a pas répondu'));
        resolve({ text: r.result, cost: r.total_cost_usd ?? null });
      } catch {
        reject(new Error(`Claude a échoué (code ${code}) ${err.slice(0, 200)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Les serveurs MCP de l'app Claude (Home Assistant…), sans ses autres réglages. */
function appMcpFile(): string {
  const src = path.join(os.homedir(), 'Library/Application Support/Claude/claude_desktop_config.json');
  const servers = (JSON.parse(fs.readFileSync(src, 'utf8')) as { mcpServers?: unknown }).mcpServers ?? {};
  const file = path.join(CACHE, 'mcp-app-claude.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: servers }), { mode: 0o600 });
  return file;
}

/** Ouvre la session d'un agent dans Terminal. Seul l'identifiant vient du QG : le dossier vient de l'annuaire. */
/** Comment raccourcir un message pour Aymeric sur Telegram (il est perdu dans les longs textes). */
const TELEGRAM_BRIEF = `Tu raccourcis un message destiné à Aymeric, lu sur son téléphone dans Telegram.
Garde seulement l'essentiel : le résultat ou l'info principale, et ce qu'il doit faire ou décider (s'il y a une question
pour lui, garde-la telle quelle, et garde un GO attendu). 3 lignes au plus, phrases simples, en français.
Pas de lien, pas d'identifiant, pas de commit, pas de chemin de fichier, pas de chiffres secondaires, pas de titre,
pas de liste longue, pas de formule d'introduction. Réponds uniquement par le message raccourci.`;
const WHISPER_URL = (process.env.WHISPER_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

/** La dictée de la page « Demander » → texte, par Whisper sur ce Mac. */
async function transcribe({ audio, mime }: { audio: string; mime: string }): Promise<{ text: string }> {
  return { text: await whisper(Buffer.from(String(audio || ''), 'base64'), mime) };
}

/** En dessous (dB), l'enregistrement est muet. Une voix normale monte au-dessus de -20 dB. */
const MUET_DB = -45;
/** Le son le plus fort de l'enregistrement, en dB (ffmpeg) ; null si on ne sait pas le mesurer. */
async function loudest(bytes: Buffer): Promise<number | null> {
  const file = path.join(CACHE, `son-${process.pid}-${Date.now()}`);
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, bytes, { mode: 0o600 });
    const out = await new Promise<string>((resolve) => execFile('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 20_000 }, (_e, _o, err) => resolve(String(err))));
    const m = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(out);
    return m ? (m[1] === '-inf' ? -200 : Number(m[1])) : null;
  } catch { return null; } finally { fs.rmSync(file, { force: true }); }
}

async function whisper(bytes: Buffer, mime: string): Promise<string> {
  if (bytes.length === 0) throw new Error('Enregistrement vide');
  // sur du silence, Whisper invente (« Thank you ») : on vérifie d'abord que le micro a capté quelque chose
  const peak = await loudest(bytes);
  if (peak !== null && peak < MUET_DB) throw new Error(`le micro n’a rien capté (son maximal ${peak <= -200 ? 'nul' : `${Math.round(peak)} dB`}) : vérifie le micro choisi`);
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mime || 'audio/webm' }), `demande.${ext}`);
  form.append('model', process.env.WHISPER_MODEL || 'whisper.cpp large-v3-turbo');
  form.append('language', 'fr');
  form.append('response_format', 'json');
  // les noms qui reviennent : Whisper les écrit mieux quand on les lui souffle
  form.append('prompt', 'AyLabs, Aymeric, Ayko, Home Assistant, Creator Studio, Fine Print, Plex, Radarr, Sonarr.');
  const res = await fetch(`${WHISPER_URL}/v1/audio/transcriptions`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Whisper ${res.status} : ${(await res.text()).slice(0, 300)}`);
  const body = await res.json() as { text?: string };
  return withoutGhosts(String(body.text || '').replace(/\s*\n\s*/g, ' ').trim());
}

// --- Réponse directe : l'agent lit ses pages (adresses de l'annuaire) et répond, sans aucun outil ---
const MODELS: Record<string, string> = { 'claude-opus': 'claude-opus-5-5', 'claude-sonnet': 'claude-sonnet-5-5', 'claude-haiku': 'claude-haiku-5-5', 'claude-opus-5': 'claude-opus-5' };

const TODO_URL = (process.env.TODO_URL || 'https://todo.lefeyer.fr').replace(/\/$/, '');
/** En-têtes pour lire une page : la clé de Todo si elle est dans .env (Todo sait alors que c'est une intégration). */
const MEALIE_URL = (process.env.MEALIE_URL || '').replace(/\/$/, '');
const PEOPLE_URL = (process.env.PEOPLE_URL || 'https://people.lefeyer.fr').replace(/\/$/, '');
const headersFor = (url: string): Record<string, string> => ({
  accept: 'application/json',
  ...(url.startsWith(PEOPLE_URL + '/') && process.env.PEOPLE_TOKEN ? { authorization: `Bearer ${process.env.PEOPLE_TOKEN}` } : {}),
  ...(url.startsWith(TODO_URL + '/') && process.env.TODO_API_KEY ? { 'x-api-key': process.env.TODO_API_KEY } : {}),
  ...(MEALIE_URL && url.startsWith(MEALIE_URL + '/') && process.env.MEALIE_TOKEN ? { authorization: `Bearer ${process.env.MEALIE_TOKEN}` } : {}),
});
/** La date du jour à Paris : AAAA-MM-JJ, et en toutes lettres. */
function today(): { iso: string; long: string } {
  const now = new Date();
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const long = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(now);
  return { iso, long };
}

async function todo(method: string, p: string, body?: unknown): Promise<{ title?: string }> {
  const res = await fetch(`${TODO_URL}${p}`, {
    method, signal: AbortSignal.timeout(15_000),
    // Todo refuse un en-tête JSON sans corps (cocher) : l'en-tête seulement s'il y a un corps
    headers: { ...headersFor(`${TODO_URL}/`), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Todo ${res.status} ${(await res.text()).slice(0, 120)}`);
  return res.json() as Promise<{ title?: string }>;
}

/** Appel à People avec le jeton des agents (lecture, ajout et modification de visites ; People refuse le reste). */
async function people<T>(method: string, p: string, body?: unknown): Promise<T> {
  if (!process.env.PEOPLE_TOKEN) throw new Error('PEOPLE_TOKEN manquant dans le .env du Mac');
  const res = await fetch(`${PEOPLE_URL}${p}`, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { ...headersFor(`${PEOPLE_URL}/`), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`People ${res.status} ${(await res.text()).slice(0, 120)}`);
  return res.json() as Promise<T>;
}

/** Écriture dans le planning de Bonap (Mealie), avec le jeton du Mac : seulement ce que `moteur/repas.ts` a validé. */
async function mealie(method: string, p: string, body: unknown): Promise<unknown> {
  if (!MEALIE_URL || !process.env.MEALIE_TOKEN) throw new Error('MEALIE_URL ou MEALIE_TOKEN manquant sur le Mac');
  const res = await fetch(`${MEALIE_URL}${p}`, {
    method, signal: AbortSignal.timeout(15_000),
    headers: { ...headersFor(`${MEALIE_URL}/`), 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Bonap ${res.status}${res.status === 401 || res.status === 403 ? ' : le jeton n’a pas le droit d’écrire' : ''} ${(await res.text()).slice(0, 120)}`);
  return res.json().catch(() => ({}));
}

/** Où en est un agent maintenant : sa bulle, les sessions Claude Code dans son dossier, son dernier échange (moteur/etat.ts). */
async function etatDe(id: string): Promise<string> {
  const agent = AGENTS.find((a) => a.id === id);
  if (!agent) throw new Error(`Agent inconnu : ${id}`);
  const asks = await fetch(`${QG_URL}/api/asks`, { headers: { ...auth, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
    .then((r) => (r.ok ? r.json() as Promise<Ask[]> : [])).catch(() => [] as Ask[]);
  return etatAgent(agent, { actifs: await snapshot(AGENTS), chantiers: chantiers(), asks });
}

/** La réponse d'un agent, et le collègue à qui il passe la main s'il le fait (bloc ```relais```). */
async function reply(p: { agent: string; name: string; role: string; text: string; history?: Turn[]; dry?: boolean; unlock?: string[] }): Promise<{ text: string; cost: number | null; relay?: Relay }> {
  const held: { relay?: Relay | null } = {};
  const r = await replyCore(p, held);
  return held.relay ? { ...r, relay: held.relay } : r;
}

async function replyCore({ agent: id, name, role, text, history = [], dry = false, unlock }: { agent: string; name: string; role: string; text: string; history?: Turn[]; dry?: boolean; unlock?: string[] }, held: { relay?: Relay | null }): Promise<{ text: string; cost: number | null }> {
  const agent = AGENTS.find((a) => a.id === id);
  if (!agent?.reply) throw new Error(`Agent sans réponse directe : ${id}`);
  // un GO dit au Sysadmin dans la conversation lance tout de suite l'intervention qui l'attend (moteur/intervention.ts)
  if (agent.reply.actions === 'homelab' && !dry && !String(text).startsWith(SUITE)) { const go = await goFromChat(String(text)).catch(() => null); if (go) return { text: go, cost: null }; }
  // TEMPORAIRE (02/01/2027, accord d'Aymeric) : installer SA carte du distributeur par HACS et ranger l'appareil en cuisine, puis à retirer
  const temporaire = id === RICK && String(text).includes('AymericLeFeyer/ha-pet-card') ? ['ha_get_hacs_info', 'ha_manage_hacs', 'ha_set_device'] : undefined;
  // la conversation : les 3 derniers échanges, 5 pour l'Améliorateur (il relit ce qui s'est passé)
  history = history.slice(id === AMELIORATEUR ? -RECENT : -3);
  // ses consignes : agents/<id>/CLAUDE.md, ou le CLAUDE.md du dossier de sa session
  const persona = [path.join(ROOT, 'agents', agent.id, 'CLAUDE.md'), agent.launch ? path.join(expandHome(agent.launch.cwd), 'CLAUDE.md') : ''].find((f) => f && fs.existsSync(f));
  const rules = persona ? fs.readFileSync(persona, 'utf8') : `Tu es ${name} (${role}) : ${agent.mission}`;
  const day = today();
  // l'IA locale (Ollama sur ce Mac) : la demande et ce que lisent ses outils ne partent pas dans le cloud
  const local = agent.llm === 'local';
  let scriptTarget: string | null = null;
  const projectNames = new Map<string, string>(), projetById = new Map<string, ProjetItem>();
  // en interview (dry), une source qui ne répond pas ne fait pas sauter le chef du daily : il dit qu'elle manque
  const tolerant = <T,>(c: ReplyContext, f: () => Promise<T>) => (dry ? f().catch((e: Error) => ({ c, body: `(source indisponible ce matin : ${e.message})`, tasks: '' }) as T) : f());
  const raw = await Promise.all(agent.reply.context.map((c) => tolerant(c, async () => {
    if (c.url === 'projets:') {
      const [projects, items] = await Promise.all([listProjets(), projetItems('status=open')]);
      for (const p of projects) projectNames.set(p.id, p.name);
      for (const i of items) projetById.set(i.id, i);
      const b = JSON.stringify(projects.filter((p) => !p.archived).map((p) => ({
        id: p.id, nom: p.name,
        stories: items.filter((i) => i.projectId === p.id && i.kind === 'story').map((s) => ({ id: s.id, titre: s.title, statut: s.status })),
        taches: items.filter((i) => i.projectId === p.id && i.kind === 'tache').map((t) => ({ id: t.id, titre: t.title, statut: t.status, date: t.dueDate, story: t.parentId, description: t.description ? t.description.slice(0, 300) : undefined,
          echanges: t.comments?.length ? t.comments.slice(-3).map((c) => `${c.author} : ${c.text.slice(0, 300)}`) : undefined })),
      })));
      return { c, body: b, tasks: '' };
    }
    if (c.url === 'echanges:') {
      // tous les échanges d'Aymeric avec les agents (labo, « Demander », Telegram), lus au QG
      const res = await fetch(`${QG_URL}/api/asks`, { headers: { ...auth, accept: 'application/json' } });
      if (!res.ok) throw new Error(`QG ${res.status} pour les échanges`);
      const b = exchangesBrief(await res.json() as Ask[], new Map(AGENTS.map((a) => [a.id, a.name])));
      return { c, body: b, tasks: '' };
    }
    if (c.url === 'atelier:') {
      // un chef voit où en est toute son équipe (tout son domaine), pas seulement lui
      const qui = agent.kind === 'chef' ? [agent.id, ...AGENTS.filter((x) => x.team === agent.team && x.id !== agent.id && x.kind !== 'standard').map((x) => x.id)] : [agent.id];
      const parts = await Promise.all(qui.map(async (q) => `### ${AGENTS.find((x) => x.id === q)?.name ?? q}\n${await etatDe(q)}`));
      return { c, body: qui.length > 1 ? parts.join('\n\n') : await etatDe(agent.id), tasks: '' };
    }
    if (c.url === 'changements:') return { c, body: recentChanges(GIT), tasks: '' };
    if (c.url === 'ia-locale:') return { c, body: localRunsBrief(readRuns(), new Map(AGENTS.map((a) => [a.id, NAMES.get(a.id) ?? a.name]))), tasks: '' };
    if (c.url === 'news:') return { c, body: await lastEditions(7), tasks: '' };
    if (c.url === 'homelab:') { const b = JSON.stringify(await homelabReport()); return { c, body: b, tasks: b }; }
    if (c.url === 'compta:') return { c, body: await comptaBrief(Date.now(), MONEY_SHA), tasks: '' };
    if (c.url === 'aynalytics:') return { c, body: await aynalyticsBrief(), tasks: '' };
    if (c.url === 'mails:') return { c, body: await mailsBrief(), tasks: '' };
    if (c.url === 'mails-complets:') return { c, body: await mailsComplets(String(text), conversation(history)), tasks: '' };
    if (c.url === 'montage:') return { c, body: await montageBrief(), tasks: '' };
    if (c.url === 'proxmox:') return { c, body: await proxmoxBrief(), tasks: '' };
    if (c.url === 'proxmox-detail:') return { c, body: await proxmoxReport(), tasks: '' };
    if (c.url === 'noeuds:') return { c, body: await nodesReport(), tasks: '' };
    if (c.url.startsWith('file:')) {
      const b = fs.readFileSync(expandHome(c.url.slice('file:'.length)), 'utf8');
      return { c, body: b, tasks: '' };
    }
    if (c.url === 'studio-script:') {
      // d'abord : de quelle vidéo parle-t-il ? (Haiku, sur la liste des vidéos en cours)
      const list = await openProductions();
      const ask = whichPrompt(list, String(text), conversation(history));
      const id = parseWhich((await think({ model: 'claude-haiku-5-5', ...ask, agent: agent.id }, 60_000)).text, list.map((p) => p.id));
      if (!id) {
        const b = `Aucune vidéo précise identifiée. Vidéos en cours :\n${list.map((p) => `- ${p.title} (${p.status})`).join('\n')}\nS'il parle d'un script, demande-lui de quelle vidéo.`;
        return { c, body: b, tasks: '' };
      }
      const p = await getProduction(id);
      scriptTarget = id;
      return { c: { ...c, label: `${c.label} : « ${p.title} » (${p.status}${p.plannedDate ? `, prévue le ${p.plannedDate}` : ''})` }, body: p.script || '(script vide)', tasks: '' };
    }
    const url = expandUrl(c.url, day.iso);
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: headersFor(url) });
    let body = await res.text();
    if (!res.ok || /^\s*<!doctype html/i.test(body)) throw new Error(`${c.label} illisible (${res.status})`);
    const tasks = body;
    if (c.pick) { try { body = JSON.stringify(c.pick(JSON.parse(body))); } catch (e) { throw new Error(`${c.label} : ${(e as Error).message}`); } }
    return { c: { ...c, url }, body, tasks };
  })));
  const pages = raw.map(({ c, body }) => `## ${c.label}\n${body.slice(0, 120_000)}`);
  // les tâches ouvertes, pour ne cocher que celles-là
  const open = new Map<string, string>();
  if (agent.reply.actions === 'todo') {
    for (const { c, tasks } of raw) {
      if (!c.url.startsWith(TODO_URL + '/')) continue;
      try { for (const x of (JSON.parse(tasks) as { tasks?: { id: string; title: string }[] }).tasks ?? []) open.set(x.id, x.title); } catch { /* page sans tâches */ }
    }
  }
  // les proches de People (id → nom), pour ne noter des visites que sur eux
  const peopleNames = new Map<number, string>();
  for (const { c, body } of raw) {
    if (!c.url.startsWith(PEOPLE_URL + '/api/contacts')) continue;
    try { for (const x of JSON.parse(body) as { id: number; nom: string }[]) peopleNames.set(x.id, x.nom); } catch { /* page illisible */ }
  }
  // le planning de Creator Studio lu juste avant (id des tâches, créneaux, lignes de la pile), pour l'organiser
  let planning: PlanningKnown | null = null;
  if (agent.reply.actions === 'todo') {
    for (const { c, tasks } of raw) {
      // seul le Stagiaire organise le planning et pose les rendez-vous ; les autres (Diffuseur) le lisent seulement
      if (!c.url.includes('/api/planning/board') || agent.id !== 'intendant') continue;
      try { planning = knownFrom(JSON.parse(tasks)); } catch { /* page illisible */ }
    }
  }
  const system = `${rules}

## Cette fois
Nous sommes le ${day.long} (${day.iso}), heure de Paris.
Tu réponds en un seul message, lu sur un téléphone (Telegram) ou dans le QG. Donne directement la réponse :
ne te présente pas, ne reformule pas la question, pas de formule d'introduction ni de conclusion. Aéré, sans tableau,
sans titre markdown, pas plus de 12 lignes sauf si la demande en exige plus (une liste de titres, un brouillon de mail).
${agent.reply.mcp ? LOCAL_TOOLS_RULES(agent.reply.mcp.server, dry, local, !local && !dry && !!unlock?.length) : `Tu n'as aucun outil${agent.reply.actions ? ' (sauf les actions décrites plus bas, qui marchent vraiment)' : ''} : seulement ce que tu sais${agent.reply.context.length ? ' et les données ci-dessous, lues à l’instant' : ''}.`}
Si ça ne suffit pas (il faudrait la fiche de la vidéo, le mail, le contrat…), réponds au mieux et dis en une phrase ce qui manque.${agent.open ? `
Le vrai travail se fait dans ${agent.open.label} : n'y renvoie que si c'est utile.` : ''}${agent.reply.actions === 'todo' ? `\n\n${TODO_RULES}` : ''}${peopleNames.size ? `\n\n${PEOPLE_RULES}` : ''}${planning ? `\n\n${PLANNING_RULES}` : ''}${agent.reply.actions === 'homelab' ? `\n\n${HOMELAB_RULES}\n\n${INTERVENTION_RULES}` : ''}${agent.reply.actions === 'script' ? `\n\n${SCRIPT_RULES}` : ''}${agent.reply.actions === 'projets' ? `\n\n${PROJETS_RULES}` : ''}${agent.reply.actions === 'repas' ? `\n\n${REPAS_RULES}` : ''}${agent.reply.actions === 'montage' ? `\n\n${MONTAGE_RULES}` : ''}${agent.reply.actions === 'memoire' ? `\n\n${MEMOIRE_RULES}` : ''}${notesFor(agent.id) ? `\n\n${notesFor(agent.id)}` : ''}${agent.launch ? `\nSi c'est du vrai travail (lire du code, corriger, redéployer après correction), dis-le : Aymeric peut ouvrir une session avec toi d'un bouton.` : ''}`;
  const relayTo = AGENTS.filter((a) => agent.reply!.relay?.includes(a.id));
  const ask = { system: relayTo.length ? `${system}\n\n${relayRules(relayTo)}` : system, prompt: `${pages.join('\n\n')}${history.length ? `\n\n## La conversation jusqu'ici (du plus ancien au plus récent)\nLa demande d'Aymeric peut s'y référer (« elle », « celle-là », « plutôt lundi »).\n${conversation(history)}` : ''}\n\n## La demande d'Aymeric\n${String(text).slice(0, 4000)}`.trim() };
  let out: { text: string; cost: number | null };
  if (local) {
    // ses outils MCP éteints : il le dit, sans rien inventer (et sans faire échouer la demande)
    try { out = await thinkLocal({ agent: agent.id, ...ask, mcp: agent.reply.mcp, readOnly: dry, timeoutMs: 420_000 }); } catch (e) {
      if (!(e instanceof Indisponible)) throw e;
      const quoi = agent.reply.mcp?.server === 'home-assistant' ? 'lire la maison' : `joindre ${agent.reply.mcp?.server}`;
      return { text: `Je ne peux pas ${quoi} pour l’instant : ${e.message}.`, cost: null };
    }
  } else if (agent.reply.mcp) {
    // un agent Claude avec ses outils MCP (le Domoticien) : plus de temps, il fait plusieurs allers-retours
    try { out = await think({ agent: agent.id, model: MODELS[agent.llm] ?? 'claude-sonnet-5-5', ...ask, mcp: { ...agent.reply.mcp, readOnly: dry, unlock: dry ? [] : unlock ?? temporaire } }, 300_000); } catch (e) {
      if (!(e instanceof Indisponible)) throw e;
      return { text: `Je ne peux pas lire la maison pour l’instant : ${e.message}.`, cost: null };
    }
  } else out = await think({ agent: agent.id, model: MODELS[agent.llm] ?? 'claude-sonnet-5-5', ...ask }, agent.reply.actions === 'script' || agent.id === AMELIORATEUR ? 400_000 : 160_000);
  // un relais vers un collègue : retiré de la réponse, suivi par le QG
  if (relayTo.length) { const r = parseRelay(out.text, relayTo.map((a) => a.id)); out.text = r.text; held.relay = r.relay; }
  // une interview du Journaliste : l'agent ne fait rien, même si sa réponse contient un bloc d'action
  if (dry) { held.relay = null; return { text: withoutBlocks(out.text), cost: out.cost }; }
  if (agent.reply.actions === 'script') {
    const { text: answer, actions } = parseScriptActions(out.text);
    if (!scriptTarget || (!actions.edits.length && !actions.undo)) return { text: answer, cost: out.cost };
    const done = await runScript(scriptTarget, actions).catch((e: Error) => `Pas fait : ${e.message}`);
    return { text: [answer, done].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions === 'projets') {
    const { text: answer, actions } = parseProjetActions(out.text, new Set(projectNames.keys()), projetById);
    if (!actions.projects.length && !actions.add.length && !actions.update.length && !actions.comments.length && !actions.skipped.length) return { text: answer, cost: out.cost };
    if (agent.id !== AMELIORATEUR) {
      const done = await runProjets(actions, projectNames, projetById, agent.name);
      return { text: [answer, done].filter(Boolean).join('\n\n'), cost: out.cost };
    }
    // l'Améliorateur ne touche pas à Projets lui-même : il passe ses tâches à la Cheffe de projet, qui les note
    const chef = track({ agent: 'chef-projet', text: 'tâches de l’Améliorateur', step: 'note les tâches de l’Améliorateur' });
    const done = await runProjets(actions, projectNames, projetById).finally(() => chef.done());
    addNoted(NOTED, notedTitles(done));
    return { text: [answer, `La Cheffe de projet :\n${done}`].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions === 'repas') {
    // les repas et recettes lus juste avant (réponses complètes de Mealie) : on n'agit que sur eux
    const meals = new Map<number, Meal>(), recipes = new Map<string, string>();
    for (const { c, tasks } of raw) {
      try {
        const items = (JSON.parse(tasks) as { items?: Record<string, unknown>[] }).items ?? [];
        if (c.url.includes('/api/households/mealplans')) for (const m of items) meals.set(Number(m.id), m as unknown as Meal);
        if (c.url.includes('/api/recipes')) for (const r of items) if (typeof r.name === 'string' && typeof r.id === 'string') recipes.set(r.name.trim().toLowerCase(), r.id);
      } catch { /* page illisible */ }
    }
    const { text: answer, actions } = parseRepas(out.text, meals, recipes);
    if (!actions.update.length && !actions.add.length) return { text: answer, cost: out.cost };
    const done = await runRepas(actions, meals, mealie);
    return { text: [answer, done].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions === 'memoire') {
    // l'Archiviste retient tout de suite (sans session) : le moteur écrit la note et confirme ce qui l'est vraiment
    const { text: answer, notes, errors } = parseMemoire(out.text, new Set(AGENTS.map((a) => a.id)), day.iso);
    if (dry || (!notes.length && !errors.length)) return { text: answer, cost: out.cost };
    let done = '';
    try { done = notes.length ? saveNotes(notes) : ''; } catch (e) { errors.push(`rien n’a été retenu : ${(e as Error).message}`); }
    return { text: [answer, done, ...errors.map((e) => `⚠️ ${e}`)].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions === 'montage') {
    const { text: answer, actions, errors } = parseMontage(out.text);
    if (!actions.length && !errors.length) return { text: answer, cost: out.cost };
    // le Monteur ne lance que le rendu (l'export) ; étapes et consignes restent au Chef vidéo
    const allowed = agent.id === 'chef-video' ? actions : actions.filter((a) => a.action === 'rendu');
    if (allowed.length < actions.length) errors.push('seul le Chef vidéo lance une étape ou transmet une consigne : demande-le-lui dans le sujet Vidéo');
    const done = allowed.length ? await runMontage(allowed, agent.id) : '';
    return { text: [answer, done, ...errors.map((e) => `⚠️ ${e}`)].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions === 'homelab') {
    const stacks = new Set<string>(), services = new Set<string>();
    for (const { c, body } of raw) if (c.url === 'homelab:') { const t = homelabTargets(body); t.stacks.forEach((s) => stacks.add(s)); t.services.forEach((s) => services.add(s)); }
    // une intervention sur Proxmox ou un nœud : elle part dans Homelab et attend le GO d'Aymeric
    const iv = parseInterventions(out.text);
    const notes: string[] = iv.errors.map((e) => `Intervention pas préparée : ${e}.`);
    // « tu peux redémarrer minix oui » : la demande vaut GO, on ne le redemande pas
    const order = isExplicitOrder(String(text));
    for (const one of iv.list) notes.push(await createIntervention(one, String(text), order).catch((e: Error) => `Intervention pas notée dans Projets : ${e.message}`));
    const prepared = notes.join('\n');
    const { text: answer0, actions } = parseHomelab(iv.text, stacks, services);
    const answer = [answer0, prepared].filter(Boolean).join('\n\n');
    // la demande, ou la dernière de la conversation (« répare » juste après l'alerte du Veilleur, « oui vas-y »)
    const { go, refused } = vet(actions, String(text), lastActions());
    const done: string[] = [];
    for (const a of go) {
      const r = await runHomelab(a).catch((e: Error) => `Pas fait : ${a.stack} (${e.message})`);
      journal(a, r, String(text));
      done.push(r);
    }
    done.push(...refused);
    return { text: [answer, done.join('\n')].filter(Boolean).join('\n\n'), cost: out.cost };
  }
  if (agent.reply.actions !== 'todo') return out;

  // d'abord les visites (bloc ```visites```), puis Todo
  let rest = out.text, visits = '';
  if (peopleNames.size) {
    const p = parsePeopleActions(out.text, new Set(peopleNames.keys()));
    rest = p.text;
    if (p.actions.add.length || p.actions.update.length) visits = await runPeople(people, p.actions, peopleNames);
  }
  let moved = '';
  if (planning) {
    const p = parsePlanningActions(rest, planning);
    rest = p.text;
    const a = p.actions;
    // renommer, déplacer ou supprimer un rendez-vous : seulement si la demande d'Aymeric le dit
    // « celui de 19 h », « oui » : la réponse à sa question vaut la demande d'avant (le dernier échange avec lui)
    const before = history.length && history[history.length - 1]!.agent === agent.id ? history[history.length - 1]!.text : '';
    const asked = askedFor(`${String(text)}\n${before}`);
    const refused = [...(!asked.edit && a.edit?.length ? ['modifier un rendez-vous'] : []), ...(!asked.remove && a.remove?.length ? ['supprimer un rendez-vous'] : [])];
    if (!asked.edit) a.edit = [];
    if (!asked.remove) a.remove = [];
    if (a.place.length || a.unplace.length || a.move.length || a.work.length || a.rdv.length || a.edit!.length || a.remove!.length) moved = await runPlanning(studioCall, a, planning);
    if (refused.length) moved = [moved, `Pas fait : ${refused.join(' et ')} (ta demande ne le disait pas ; redis-le si tu le veux)`].filter(Boolean).join('\n');
    if (a.skipped?.length) moved = [moved, ...[...new Set(a.skipped)].map((x) => `Pas fait : ${x}`)].filter(Boolean).join('\n');
  }
  const { text: answer, actions } = parseActions(rest, new Set(open.keys()));
  const added: NewTask[] = [], completed: string[] = [], failed: string[] = [];
  for (const t of actions.add) {
    try { await todo('POST', '/api/tasks', t); added.push(t); } catch (e) { failed.push(`${t.title} (${(e as Error).message})`); }
  }
  const updated: { title: string; change: TaskChange }[] = [];
  for (const c of actions.update) {
    const { id: tid, ...fields } = c;
    const title = open.get(tid) ?? tid;
    try { await todo('PATCH', `/api/tasks/${encodeURIComponent(tid)}`, fields); updated.push({ title, change: c }); } catch (e) { failed.push(`${title} (${(e as Error).message})`); }
  }
  for (const tid of actions.complete) {
    try { await todo('POST', `/api/tasks/${encodeURIComponent(tid)}/complete`); completed.push(open.get(tid) ?? tid); } catch (e) { failed.push(`${open.get(tid) ?? tid} (${(e as Error).message})`); }
  }
  const done = confirmation(added, completed, failed, day.iso, updated);
  return { text: [answer, done, visits, moved].filter(Boolean).join('\n\n'), cost: out.cost };
}

// --- Telegram ---
const qg = async <T>(p: string, body: unknown): Promise<T> => {
  const res = await fetch(`${QG_URL}${p}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) throw new Error(out.error || `QG ${res.status}`);
  return out as T;
};
/** Les noms qu'Aymeric a donnés à ses agents (dans le QG) : les bots Telegram les prennent. Relus toutes les 5 min. */
const NAMES = new Map<string, string>();
const refreshNames = async () => {
  try {
    const res = await fetch(`${QG_URL}/api/team`, { headers: { ...auth, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) for (const a of (await res.json() as { agents: { id: string; name: string }[] }).agents) NAMES.set(a.id, a.name);
  } catch { /* le QG reviendra */ }
};
void refreshNames();
setInterval(() => void refreshNames(), 5 * 60_000).unref();
/** Le nom de la variable du bot de chaque domaine dans .env : TELEGRAM_BOT_VIDEO, _TECH, _BUSINESS, _MAISON, _PROJETS, _VIDEOTHEQUE. */
const VOICE_ENV: Record<string, string> = { video: 'VIDEO', infra: 'TECH', business: 'BUSINESS', maison: 'MAISON', projets: 'PROJETS', loisirs: 'LOISIRS' };
const telegram = process.env.TELEGRAM_BOT_TOKEN
  ? startTelegram({
      token: process.env.TELEGRAM_BOT_TOKEN, chatId: (process.env.TELEGRAM_CHAT_ID || '').trim(), qg,
      publicUrl: (process.env.QG_PUBLIC_URL || (QG_URL.includes('localhost') ? 'http://localhost:5180' : QG_URL)).replace(/\/$/, ''),
      transcribe: (audio, mime) => whisper(audio, mime),
      // Telegram : 3 lignes, l'essentiel ; le texte complet reste dans le QG et dans Projets
      // (sauf les liens des captures des testeurs, remis sous le résumé : à ouvrir depuis le téléphone)
      brief: async (text) => {
        const caps = captureLinks(text);
        const withCaps = (s: string) => (caps.length ? `${s}\n\nCaptures : ${caps.join('\n')}` : s);
        const plain = text.replace(/\(?https?:\/\/\S+\)?/g, '').trim();
        if (plain.length <= 280 && plain.split('\n').filter(Boolean).length <= 4) return withCaps(plain);
        const out = await think({ model: 'claude-haiku-5-5', agent: '_moteur', system: TELEGRAM_BRIEF, prompt: text.slice(0, 12_000) }, 45_000);
        return withCaps(out.text.trim() || plain);
      },
      etat: etatDe,
      // un sujet par domaine dans le groupe du QG : son chef y parle, son équipe y relaie ses messages
      teams: TEAMS.map((key) => ({ key, title: TEAM_LABEL[key], chef: AGENTS.find((a) => a.team === key && a.kind === 'chef')?.id, members: AGENTS.filter((a) => a.team === key && a.kind !== 'standard').map((a) => a.id) })),
      nameOf: (id) => NAMES.get(id) ?? AGENTS.find((a) => a.id === id)?.name,
      // un bot par domaine, si son jeton est dans .env (TELEGRAM_BOT_VIDEO, TELEGRAM_BOT_TECH…) : le chef y parle sous son nom
      voices: Object.fromEntries(TEAMS.flatMap((key) => { const v = process.env[`TELEGRAM_BOT_${VOICE_ENV[key]}`]?.trim(); return v ? [[key, v]] : []; })),
      photo: path.join(ROOT, 'moteur/assets/groupe.png'),
      // la note d'un film repart vers Watched par le QG (le Mac n'atteint pas le homelab en direct)
      noter: (workId, note) => qg<{ title: string }>('/api/moteur/watched/note', { workId, note }),
      log: (msg) => console.log(`${new Date().toISOString()} ${msg}`),
    })
  : null;
// le point du matin du Stagiaire : chaque jour à INTENDANT_MATIN (9 h par défaut, « off » pour le couper)
const MATIN = process.env.INTENDANT_MATIN ?? '09:00';
if (telegram && /^\d{2}:\d{2}$/.test(MATIN)) {
  const flag = path.join(CACHE, 'intendant-matin.txt');
  // démarré après l'heure : pas de point du matin en plein après-midi, on attend demain
  const [today0, time0] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
  if (time0!.slice(0, 5) >= MATIN && !fs.existsSync(flag)) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(flag, today0!); }
  setInterval(() => {
    const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }); // « 2026-12-18 09:00:12 »
    const [day, time] = now.split(' ');
    if (time!.slice(0, 5) < MATIN || (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day)) return;
    fs.writeFileSync(flag, day!);
    const a = AGENTS.find((x) => x.id === 'intendant')!;
    void reply({ agent: a.id, name: a.name, role: a.role, text: 'Le point du matin, sans que je le demande : ce que j’ai aujourd’hui (retards compris), puis UNE chose importante qui traîne depuis trop longtemps (tâche ou produit sans vidéo) avec une petite étape pour avancer. Court. N’ajoute ni ne modifie rien.' })
      .then((r) => telegram.notify(r.text, 'intendant'))
      .catch((e: Error) => console.log(`${new Date().toISOString()} point du matin : ${e.message}`));
  }, 60_000);
}
// Money : toutes les 10 min, le grand livre déposé dans ~/Documents/Indy part vers Money s'il a changé (MONEY=off pour couper)
const MONEY_SHA = path.join(CACHE, 'money-grand-livre.sha');
if (process.env.MONEY !== 'off') {
  const tick = () => void syncMoney(MONEY_SHA).then((m) => { if (m) console.log(`${new Date().toISOString()} ${m}`); })
    .catch((e: Error) => console.log(`${new Date().toISOString()} Money : ${e.message}`));
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 10 * 60_000).unref();
}
// les mises à jour du marketplace (HACS) par le Domoticien : chaque jour à DOMOTICIEN_MAJ (7 h par défaut, « off » pour couper),
// Telegram seulement s'il a mis à jour quelque chose ou échoué (moteur/maison.ts, MAJ_DEMANDE)
const MAJ = process.env.DOMOTICIEN_MAJ ?? '07:00';
if (telegram && /^\d{2}:\d{2}$/.test(MAJ)) {
  const flag = path.join(CACHE, 'domoticien-maj.txt');
  const [today0, time0] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
  if (time0!.slice(0, 5) >= MAJ && !fs.existsSync(flag)) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(flag, today0!); }
  setInterval(() => {
    const [day, time] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
    if (time!.slice(0, 5) < MAJ || (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day)) return;
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(flag, day!);
    const a = AGENTS.find((x) => x.id === RICK)!;
    const actif = track({ agent: a.id, text: 'mises à jour HACS', step: 'met à jour le marketplace' });
    void reply({ agent: a.id, name: a.name, role: a.role, text: MAJ_DEMANDE, unlock: MAJ_OUTILS })
      .then((r) => { const m = majMessage(r.text); console.log(`${new Date().toISOString()} mises à jour HACS : ${m ? 'faites' : 'rien'}`); return m ? telegram.notify(m, RICK) : null; })
      .catch((e: Error) => { console.log(`${new Date().toISOString()} mises à jour HACS : ${e.message}`); return telegram.notify(`🧩 Mises à jour HACS du matin : échec (${e.message.slice(0, 200)})`, RICK); })
      .finally(() => actif.done());
  }, 60_000).unref();
}
// le rappel du Comptable : le lundi à COMPTABLE_RAPPEL (09:00 par défaut, « off » pour le couper), une tâche dans Todo
// s'il manque un export de la semaine (Indy, PayPal) et qu'aucune tâche de rappel n'est déjà ouverte
const RAPPEL = process.env.COMPTABLE_RAPPEL ?? '09:00';
if (/^\d{2}:\d{2}$/.test(RAPPEL)) {
  const flag = path.join(CACHE, 'comptable-rappel.txt');
  setInterval(() => {
    const [day, time] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
    const monday = new Date(`${day}T12:00:00Z`).getUTCDay() === 1;
    if (!monday || time!.slice(0, 5) < RAPPEL || (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day)) return;
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(flag, day!);
    void (async () => {
      const stale = await staleSources();
      if (!stale.length) return;
      const open = await fetch(`${TODO_URL}/api/tasks?status=open&limit=300`, { headers: headersFor(`${TODO_URL}/`), signal: AbortSignal.timeout(15_000) })
        .then((r) => r.json() as Promise<{ title?: string }[] | { tasks?: { title?: string }[] }>);
      const list = Array.isArray(open) ? open : open.tasks ?? [];
      if (list.some((t) => t.title?.startsWith(RAPPEL_TITLE))) return;
      const where = SOURCES().filter((s) => stale.includes(s.label.split(' ')[0]!)).map((s) => s.dir.replace(os.homedir(), '~')).join(', ');
      await todo('POST', '/api/tasks', { title: `${RAPPEL_TITLE} : ${stale.join(' et ')} (${where})`, dueDate: day, duration: 15, tags: ['compta'] });
      console.log(`${new Date().toISOString()} Comptable : rappel des exports dans Todo (${stale.join(', ')})`);
    })().catch((e: Error) => console.log(`${new Date().toISOString()} rappel du Comptable : ${e.message}`));
  }, 60_000).unref();
}
// le récap du soir de l'Améliorateur : chaque jour à AMELIORATEUR_SOIR (22 h par défaut, « off » pour le couper)
const SOIR = process.env.AMELIORATEUR_SOIR ?? '22:00';
if (telegram && /^\d{2}:\d{2}$/.test(SOIR)) {
  const flag = path.join(CACHE, 'ameliorateur-soir.txt');
  const [today0, time0] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
  if (time0!.slice(0, 5) >= SOIR && !fs.existsSync(flag)) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(flag, today0!); }
  setInterval(() => {
    const [day, time] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
    if (time!.slice(0, 5) < SOIR || (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day)) return;
    fs.writeFileSync(flag, day!);
    const a = AGENTS.find((x) => x.id === AMELIORATEUR)!;
    const actif = track({ agent: a.id, text: 'récap du soir', step: 'analyse les échanges du jour' });
    void reply({ agent: a.id, name: a.name, role: a.role, text: eveningAsk(readNoted(NOTED)) })
      .then((r) => telegram.notify(r.text, a.id))
      .catch((e: Error) => console.log(`${new Date().toISOString()} récap de l’Améliorateur : ${e.message}`))
      .finally(() => actif.done());
  }, 60_000);
}
// la ronde de l'Améliorateur : toutes les heures de 8 h à 22 h, s'il y a eu de nouveaux échanges, il les relit et
// propose ses améliorations dans Projets (Telegram seulement s'il a fait noter quelque chose)
if (process.env.AMELIORATEUR_RONDE !== 'off') {
  const seenFile = path.join(CACHE, 'ameliorateur-vu.txt');
  let busy = false;
  setInterval(async () => {
    const hour = +new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(11, 13);
    if (busy || hour < 8 || hour >= 22) return;
    const since = fs.existsSync(seenFile) ? fs.readFileSync(seenFile, 'utf8').trim() : new Date(Date.now() - 3600_000).toISOString();
    if (Date.now() - Date.parse(since) < 55 * 60_000) return;
    busy = true;
    try {
      const res = await fetch(`${QG_URL}/api/asks`, { headers: { ...auth, accept: 'application/json' } });
      if (!res.ok) return;
      const fresh = newSince(await res.json() as Ask[], since);
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(seenFile, new Date().toISOString());
      if (!fresh.length) return;
      const a = AGENTS.find((x) => x.id === AMELIORATEUR)!;
      const actif = track({ agent: a.id, text: 'ronde', step: `relit ${fresh.length} échange${fresh.length > 1 ? 's' : ''}` });
      const r = await reply({ agent: a.id, name: a.name, role: a.role, text: roundAsk(since, fresh.length) }).finally(() => actif.done());
      const noted = notedTitles(r.text);
      console.log(`${new Date().toISOString()} ronde de l’Améliorateur : ${fresh.length} échanges, ${noted.length} suggestions`);
      if (noted.length && telegram) await telegram.notify(`Suggestions d’amélioration (dans Projets) :\n${r.text}`.slice(0, 3500), a.id);
    } catch (e) {
      console.log(`${new Date().toISOString()} ronde de l’Améliorateur : ${(e as Error).message}`);
    } finally { busy = false; }
  }, 5 * 60_000).unref();
}
// --- Le Journaliste : l'édition du matin dans News (moteur/journaliste.ts) ---
// Chaque jour à l'heure réglée dans News (07:00 par défaut ; JOURNALISTE=off pour le couper) : interviews des agents,
// récap de la veille, petite veille, puis le dossier du jour s'il y en a un ce jour-là. À la main :
// `curl -X POST 127.0.0.1:3290/journal -d '{"theme":"homelab"}'` (theme seul, daily seul, ou les deux par défaut).
let journalBusy = false;
async function writeNews(o: { daily?: boolean; theme?: string | null } = {}): Promise<string> {
  if (journalBusy) throw new Error('le Journaliste est déjà en train d’écrire');
  if (veilleBusy) throw new Error('le Journaliste regarde ses vidéos de la nuit : réessaie quand il a fini');
  journalBusy = true;
  const me = AGENTS.find((a) => a.id === JOURNALISTE)!;
  const actif = track({ agent: JOURNALISTE, text: 'édition du jour', step: 'prépare l’édition' });
  const log = (m: string) => console.log(`${new Date().toISOString()} Journaliste : ${m}`);
  try {
    const settings = await newsSettings();
    const day = today().iso, yesterday = daysBefore(day, 1);
    const names = new Map(AGENTS.map((a) => [a.id, a.name]));
    const res = await fetch(`${QG_URL}/api/asks`, { headers: { ...auth, accept: 'application/json' } });
    const asks = res.ok ? await res.json() as Ask[] : [];
    const previous = await lastEditions(5).catch(() => 'Aucune.');
    // les projets de Projets : le Journaliste y rattache ses actions (bouton « Ajouter une tâche » de News)
    const projets = await listProjets().catch((e: Error) => { log(`projets illisibles : ${e.message}`); return []; });
    const projectIds = new Set(projets.filter((p) => !p.archived).map((p) => p.id));
    const projetsText = `\n\n## Les projets de Projets (pour tes actions : leur id)\n${projetsBrief(projets)}`;
    const done: string[] = [];
    let interviews: Interview[] = [];
    const doDaily = o.daily ?? !o.theme;
    const themeId = o.theme !== undefined ? o.theme : settings.schedule[jourDe(day)] ?? null;
    const theme = themeId ? settings.themes.find((t) => t.id === themeId) : undefined;
    // le dossier du jour, que le podcast attend pour son segment de clôture (null : pas de dossier, ou il a échoué)
    let finDossier: (d: Dossier | null) => void = () => {};
    const dossierFait = new Promise<Dossier | null>((r) => { finDossier = r; });
    if (doDaily) {
      // 1. la réunion des chefs : chaque chef fait d'abord le tour de son équipe (chaque membre dit ce qui compte),
      //    puis lui seul répond au Journaliste, en ne gardant que le plus important. Personne ne fait rien (dry).
      const chefs = AGENTS.filter((a) => a.kind === 'chef' && a.reply);
      actif.step('réunion des chefs');
      // le bulletin de la maison (énergie, hors ligne, batteries), à part : le tour du Chef maison n'en garderait que des miettes
      const dom = AGENTS.find((a) => a.id === RICK)!;
      const bulletinTrack = track({ agent: dom.id, text: 'bulletin de la maison', step: 'relève énergie, appareils et batteries' });
      const bulletinP = reply({ agent: dom.id, name: dom.name, role: dom.role, text: bulletinAsk(yesterday), dry: true })
        .catch((e: Error) => { log(`bulletin de la maison : ${e.message}`); return null; }).finally(() => bulletinTrack.done());
      interviews = (await pool(chefs, 3, async (c) => {
        let cost = 0;
        const membres = equipeDe(c, AGENTS);
        const tour = (await pool(membres, 2, async (m) => {
          const b = track({ agent: m.id, text: 'tour d’équipe', step: `fait le point avec ${c.name}` });
          try {
            const r = await reply({ agent: m.id, name: m.name, role: m.role, text: teamAsk(yesterday, c.name, m.id), dry: true });
            cost += r.cost ?? 0;
            return { name: m.name, text: r.text.slice(0, 1200) };
          } catch (e) { log(`tour d'équipe, ${m.name} : ${(e as Error).message}`); return null; } finally { b.done(); }
        })).filter((x): x is { name: string; text: string } => !!x);
        const b = track({ agent: c.id, text: 'réunion des chefs', step: 'résume son équipe au Journaliste' });
        try {
          const ids = new Set([c.id, ...AGENTS.filter((x) => x.team === c.team).map((x) => x.id)]);
          const mine = asks.filter((k) => [k.chosen ?? k.agent, ...(k.also ?? [])].some((id) => id && ids.has(id)));
          const r = await reply({ agent: c.id, name: c.name, role: c.role, text: chefAsk(yesterday, tour, exchangesBetween(mine, names, yesterday, yesterday, 400)), dry: true });
          return { agent: c.id, name: c.name, text: r.text.slice(0, 2500), cost: cost + (r.cost ?? 0) };
        } catch (e) { log(`interview de ${c.name} : ${(e as Error).message}`); return null; } finally { b.done(); }
      })).filter((x): x is Interview & { cost: number } => !!x);
      const bulletin = await bulletinP;
      const interviewCost = (bulletin?.cost ?? 0) + interviews.reduce((s, i) => s + ((i as { cost?: number }).cost ?? 0), 0);
      interviews = interviews.map(({ agent, name, text }) => ({ agent, name, text }));
      // 2. l'édition quotidienne
      actif.step('écrit le récap et fait sa veille');
      const prompt = `Nous sommes le ${today().long} (${day}). Hier : ${yesterday}.

## Les interviews des chefs (ce matin, après le tour de leur équipe)
${interviews.map((i) => `### ${i.name} (id ${i.agent})\n${i.text}`).join('\n\n') || 'Personne n’a répondu.'}

## Le bulletin de la maison (Domoticien, ce matin)
${bulletin?.text.slice(0, 3000) ?? 'Indisponible ce matin.'}

## Les échanges d'Aymeric avec les agents hier
${exchangesBetween(asks, names, yesterday, yesterday)}

## Les commits des applis hier (~/Git)
${commitsSince(GIT, yesterday, yesterday)}

## Tes derniers numéros (ne te répète pas)
${previous}${projetsText}`;
      const out = await runClaude(claudeBin(), CACHE, { model: MODELS[me.llm] ?? 'claude-opus-5-5', system: DAILY_SYSTEM, prompt, web: true }, 15 * 60_000);
      const { summaries, ...parsed } = parseEdition(out.text, projectIds);
      const ed: Edition = { date: day, kind: 'daily', theme: null, ...parsed, interviews: withSummaries(interviews, summaries), cost: (out.cost ?? 0) + interviewCost };
      await publish(ed);
      done.push(`📰 ${ed.title}\n${ed.summary}`);
      log(`édition du ${day} publiée`);
      // le podcast du daily, en parallèle du dossier : il attend le dossier pour son segment de clôture, puis prévient
      // sur Telegram quand la vidéo est dans News
      void makeDailyPodcast(ed, undefined, () => dossierFait).catch(() => {});
    }
    // 3. le dossier du jour
    try {
      if (themeId && !theme) throw new Error(`sujet inconnu dans News : ${themeId}`);
      if (theme) {
        const r = await dossier(theme, { day, asks, names, interviews, previous, actif, projetsText, projectIds });
        done.push(r.text);
        finDossier({ label: theme.label, title: r.ed.title, summary: r.ed.summary, body: r.ed.body, kpis: r.ed.kpis });
      }
    } finally { finDossier(null); }
    const text = `${done.join('\n\n')}\n\n${NEWS_URL}`;
    if (telegram && done.length) await telegram.notify(text, JOURNALISTE);
    return text;
  } finally { actif.done(); journalBusy = false; }
}

// --- Le podcast du daily (moteur/podcast.ts) : la vidéo des chefs qui donnent leur récap, dans News ---
// Lancé après chaque édition quotidienne ; à la main : `curl -X POST 127.0.0.1:3290/podcast -d '{"date":"2026-12-20"}'`.
let podcastBusy = false;
const frDate = (iso: string, year: boolean) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'Europe/Paris' });
/** Le point du jour du podcast : l'agenda et les tâches (Creator Studio), les anniversaires (People), la météo (Home Assistant). */
async function podcastJour(date: string): Promise<Jour> {
  const get = async (url: string) => {
    const r = await fetch(url, { headers: headersFor(url), signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`${new URL(url).host} : ${r.status}`);
    return r.json() as Promise<unknown>;
  };
  const warn = (what: string) => (err: Error) => { console.log(`${new Date().toISOString()} Journaliste (podcast) : ${what} illisible : ${err.message}`); return null; };
  const me = AGENTS.find((a) => a.id === JOURNALISTE)!;
  const [board, contacts, meteo] = await Promise.all([
    get(`https://aylabs-creator-studio.lefeyer.fr/api/planning/board?from=${date}&to=${date}&today=${date}`).catch(warn('agenda')),
    get(`${PEOPLE_URL}/api/contacts`).catch(warn('People')),
    // Le Domoticien la lit en local (ha-mcp + Ollama) : seul le petit bloc météo en sort
    thinkLocal({ agent: RICK, system: METEO_SYSTEM, prompt: `La météo d'aujourd'hui (${date}) à la maison.`, mcp: { server: 'home-assistant', tools: ['ha_search*', 'ha_get_*', 'ha_eval_template'] }, readOnly: true, timeoutMs: 4 * 60_000 })
      .then((o) => parseMeteo(o.text)).catch(warn('météo')),
  ]);
  return jourFrom(board, contacts, date, meteo);
}

/** Le dossier du jour déjà publié dans News à cette date (relance à la main du podcast), null s'il n'y en a pas. */
async function dossierDuJour(date: string): Promise<Dossier | null> {
  const [list, settings] = await Promise.all([news<Edition[]>('GET', `/api/agent/editions?kind=theme&limit=10`), newsSettings()]);
  const ed = list.find((x) => x.date === date);
  if (!ed) return null;
  return { label: settings.themes.find((t) => t.id === ed.theme)?.label ?? ed.theme ?? 'Dossier', title: ed.title, summary: ed.summary, body: ed.body, kpis: ed.kpis ?? [] };
}

async function makeDailyPodcast(ed?: Pick<Edition, 'date' | 'title' | 'summary' | 'body' | 'interviews'> | null, date?: string, dossierP?: () => Promise<Dossier | null>): Promise<string> {
  if (podcastBusy) throw new Error('le podcast est déjà en cours');
  podcastBusy = true;
  const me = AGENTS.find((a) => a.id === JOURNALISTE)!;
  const actif = track({ agent: JOURNALISTE, text: 'podcast du daily', step: 'prépare le podcast' });
  const phases: { done(): void }[] = [];
  const log = (m: string) => console.log(`${new Date().toISOString()} Journaliste (podcast) : ${m}`);
  try {
    if (!ed) {
      const list = await news<(Edition & { kind: string })[]>('GET', '/api/agent/editions?kind=daily&limit=30');
      ed = date ? list.find((x) => x.date === date) : list[0];
      if (!ed) throw new Error(`pas d’édition quotidienne${date ? ` le ${date}` : ''}`);
    }
    // l'équipe du QG telle qu'elle est (noms changés par Aymeric, couleurs, tenues)
    const res = await fetch(`${QG_URL}/api/team`, { headers: { ...auth, accept: 'application/json' } });
    const agents = res.ok ? ((await res.json()) as { agents: { id: string; name: string; role: string; color: string; look?: unknown }[] }).agents : [];
    const team: CastInfo[] = agents.map((a) => ({ agent: a.id, name: a.name, role: a.role, color: a.color, look: a.look }));
    const r = await makePodcast(ed, team, frDate(ed.date, true), frDate(ed.date, false), {
      repo: ROOT, work: path.join(CACHE, 'podcast'), log, step: (m) => actif.step(m),
      // l'Interprète (les voix) et l'Animateur (le montage) travaillent eux aussi, sous leur nom, dans le labo
      phase: (agent, step) => { const t = track({ agent, text: 'podcast du daily', step }); phases.push(t); return () => t.done(); },
      feedback: () => news<Feedback[]>('GET', '/api/agent/podcast/feedback'),
      jour: () => podcastJour(ed!.date),
      // le dossier du jour : celui qui s'écrit en ce moment (le matin), sinon celui déjà publié ce jour-là
      dossier: dossierP ?? (() => dossierDuJour(ed!.date)),
      // les vidéos de la veille de la nuit : analysées dans les 24 h avant le podcast
      videos: async () => (await news<VideoPlan>('GET', '/api/agent/videos/plan')).recent
        .filter((v) => v.analyzedAt && Date.now() - Date.parse(v.analyzedAt) < 24 * 3_600_000)
        .map((v) => ({ title: v.title, channel: v.channel, summary: v.summary ?? '', takeaways: v.takeaways, views: v.stats?.views ?? null, subscribers: v.stats?.subscribers ?? null })),
      write: (system, prompt) => runClaude(claudeBin(), CACHE, { model: MODELS[me.llm] ?? 'claude-opus-5-5', system, prompt }, 10 * 60_000),
      upload: async (file, meta) => {
        const token = process.env.NEWS_TOKEN || '';
        const up = await fetch(`${NEWS_URL}/api/agent/podcast`, {
          method: 'PUT', body: fs.readFileSync(file), signal: AbortSignal.timeout(10 * 60_000),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'video/mp4', 'x-podcast-meta': Buffer.from(JSON.stringify(meta)).toString('base64url') },
        });
        if (!up.ok) throw new Error(`News a refusé la vidéo : ${up.status} ${(await up.text()).slice(0, 160)}`);
      },
    });
    const mn = `${Math.floor(r.seconds / 60)} min ${String(Math.round(r.seconds % 60)).padStart(2, '0')}`;
    const text = [`🎙️ Le daily en vidéo est prêt (${mn}) : ${r.speakers.join(', ')}.${r.dropped.length ? ` Coupé pour tenir en 5 min : ${r.dropped.join(', ')}.` : ''}`,
      r.applied ? `J’ai appliqué ${r.applied} de tes retours.` : '', r.voiceChanges.length ? `Nouvelles voix : ${r.voiceChanges.join(', ')}.` : '',
      r.unhandled.length ? `Ce que je ne peux pas faire seul :\n${r.unhandled.map((u) => `- ${u}`).join('\n')}` : '', NEWS_URL].filter(Boolean).join('\n');
    log(text.split('\n')[0]!);
    if (telegram) await telegram.notify(text, JOURNALISTE);
    return text;
  } catch (e) {
    log((e as Error).message);
    if (telegram) void telegram.notify(`Le podcast du daily n’a pas pu sortir : ${(e as Error).message}`, JOURNALISTE);
    throw e;
  } finally { actif.done(); for (const t of phases) t.done(); podcastBusy = false; }
}

/** Le dossier du jour, selon son type. */
async function dossier(t: Theme, c: { day: string; asks: Ask[]; names: Map<string, string>; interviews: Interview[]; previous: string; actif: ReturnType<typeof track>; projetsText: string; projectIds: Set<string> }): Promise<{ text: string; ed: Edition }> {
  const me = AGENTS.find((a) => a.id === JOURNALISTE)!;
  const from = daysBefore(c.day, 7), to = daysBefore(c.day, 1);
  let prompt = `Nous sommes le ${today().long} (${c.day}). La semaine couverte : du ${from} au ${to}.\n\n## Tes derniers numéros (ne te répète pas)\n${c.previous}`;
  let extra = 0, web = false;
  c.actif.step(`écrit le dossier « ${t.label} »`);
  if (t.kind === 'qg') {
    prompt += `\n\n## Les échanges d'Aymeric avec les agents cette semaine\n${exchangesBetween(c.asks, c.names, from, to, 300)}\n\n## Les commits des applis cette semaine\n${commitsSince(GIT, from, to)}${c.interviews.length ? `\n\n## Les interviews de ce matin\n${c.interviews.map((i) => `### ${i.name}\n${i.text}`).join('\n\n')}` : ''}`;
  } else if (t.kind === 'agent') {
    const a = AGENTS.find((x) => x.id === t.agent && x.reply);
    if (!a) throw new Error(`dossier « ${t.label} » : agent sans réponse directe (${t.agent})`);
    const b = track({ agent: a.id, text: 'dossier du Journaliste', step: 'rédige son rapport de la semaine' });
    const r = await reply({ agent: a.id, name: a.name, role: a.role, text: deepAsk(t, from, to), dry: true }).finally(() => b.done());
    extra = r.cost ?? 0;
    prompt += `\n\n## Le rapport de ${a.name} (${a.role})\n${r.text}`;
  } else if (t.kind === 'veille') {
    web = true;
  } else if (t.kind === 'maison') {
    // Le Domoticien fait le bilan en local (lecture seule) ; le Journaliste ne reçoit que son rapport, jamais les données brutes
    const b = track({ agent: RICK, text: 'dossier du Journaliste', step: 'fait le bilan de la maison' });
    const rick = AGENTS.find((a) => a.id === RICK)!;
    const r = await reply({ agent: RICK, name: rick.name, role: rick.role, text: `${deepAsk(t, from, to)}\n\n${MAISON_BILAN}`, dry: true }).finally(() => b.done());
    prompt += `\n\n## Le rapport de ${rick.name} (${rick.role}), lu en local dans Home Assistant\n${r.text}`;
  }
  prompt += c.projetsText;
  const out = await runClaude(claudeBin(), CACHE, { model: MODELS[me.llm] ?? 'claude-opus-5-5', system: themeSystem(t), prompt, web }, 25 * 60_000);
  const { summaries: _, ...parsed } = parseEdition(out.text, c.projectIds);
  const ed: Edition = { date: c.day, kind: 'theme', theme: t.id, ...parsed, interviews: [], cost: (out.cost ?? 0) + extra };
  await publish(ed);
  console.log(`${new Date().toISOString()} Journaliste : dossier « ${t.label} » publié`);
  return { text: `🗞️ Dossier du jour · ${t.label}\n${ed.title}\n${ed.summary}`, ed };
}

if (process.env.JOURNALISTE !== 'off') {
  const flag = path.join(CACHE, 'journaliste-matin.txt');
  let hour = process.env.JOURNALISTE_HEURE || '07:00';
  const [today0, time0] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
  // démarré après l'heure : l'édition de ce jour est peut-être déjà faite, on attend demain
  if (time0!.slice(0, 5) >= hour && !fs.existsSync(flag)) fs.writeFileSync(flag, today0!);
  setInterval(() => {
    // l'heure de parution se règle dans News (relue tant qu'on n'a pas publié)
    const [day, time] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
    if (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day) return;
    void newsSettings().then((s) => { if (/^\d{2}:\d{2}$/.test(s.hour)) hour = s.hour; }).catch(() => {}).finally(() => {
      // jamais pendant la veille vidéo : l'édition attend qu'elle finisse (le drapeau n'est pas encore posé)
      if (time!.slice(0, 5) < hour || journalBusy || veilleBusy || (fs.existsSync(flag) && fs.readFileSync(flag, 'utf8') === day)) return;
      fs.writeFileSync(flag, day!);
      void writeNews().catch((e: Error) => {
        console.log(`${new Date().toISOString()} Journaliste : ${e.message}`);
        if (telegram) void telegram.notify(`L’édition du jour n’a pas pu sortir : ${e.message}`, JOURNALISTE);
      });
    });
  }, 60_000).unref();
}
// --- La veille vidéo du Journaliste (moteur/veille-video.ts, onglet « Vidéos » de News) ---
// Toutes les 5 min, le plan de News : veille demandée, veille de la nuit due (drapeau journaliste-videos.txt), vidéos
// collées par Aymeric. Une veille à la fois, jamais pendant l'édition du matin. VEILLE_VIDEO=off pour la couper.
let veilleBusy = false;
let lastRequestFail = 0;
async function veilleVideo(trigger: Trigger, plan: VideoPlan): Promise<void> {
  veilleBusy = true;
  const me = AGENTS.find((a) => a.id === JOURNALISTE)!;
  const log = (m: string) => console.log(`${new Date().toISOString()} Journaliste (vidéos) : ${m}`);
  const label = trigger === 'night' ? 'veille vidéo de la nuit' : trigger === 'manual' ? 'veille vidéo demandée' : 'vidéos à analyser';
  const actif = track({ agent: JOURNALISTE, text: label, step: 'regarde des vidéos YouTube' });
  const journalFile = path.join(CACHE, 'veille-videos.jsonl');
  const mcpFile = path.join(CACHE, 'mcp-veille-videos.json');
  const runPost = (status: 'running' | 'done' | 'failed', extra: { count?: number; cost?: number; note?: string } = {}) =>
    news('POST', '/api/agent/videos/run', { status, trigger, ...extra }).catch((e: Error) => log(`état de la veille non noté : ${e.message}`));
  try {
    // le journal de la veille précédente est remplacé (une veille à la fois)
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(journalFile, '');
    await runPost('running', { note: plan.requests.length ? `${plan.requests.length} vidéo(s) demandée(s) d’abord` : '' });
    const max = budgetVideos(plan, trigger);
    fs.writeFileSync(mcpFile, JSON.stringify(mcpConfig({ node: process.execPath, script: path.join(ROOT, 'moteur/veille-mcp.ts'), newsUrl: NEWS_URL, token: process.env.NEWS_TOKEN || '', journal: journalFile, max })), { mode: 0o600 });
    const args = veilleArgs({ model: MODELS[me.llm] ?? 'claude-opus-5-5', system: VEILLE_SYSTEM, mcpFile, maxCost: plan.settings.maxCost });
    log(`${label} : ${max} vidéo(s) au plus, plafond ${plan.settings.maxCost} $`);
    const r = await runVeille(claudeBin(), CACHE, args, veillePrompt(plan, trigger, today().iso), 60 * 60_000);
    noteSession(CACHE, r.sessionId, JOURNALISTE);
    const published = readJournal(journalFile);
    const done = published.filter((p) => p.status === 'done'), failed = published.length - done.length;
    // le coût de la session, réparti entre les vidéos analysées (republiées avec leur part)
    const each = costEach(r.cost, done.length);
    if (each) for (const p of done) await news('POST', '/api/agent/videos', { ...p.body, cost: each }).catch((e: Error) => log(`coût de ${p.youtubeId} non noté : ${e.message}`));
    const note = runNote({ count: done.length, failed, text: r.text, error: r.error });
    if (trigger === 'request' && (r.error || plan.requests.some((q) => !published.some((p) => p.youtubeId === q.youtubeId)))) lastRequestFail = Date.now();
    await runPost(r.error && !done.length ? 'failed' : 'done', { count: done.length, cost: Math.round((r.cost ?? 0) * 10_000) / 10_000, note });
    log(`${done.length} vidéo(s) analysée(s), ${failed} illisible(s), ${r.cost?.toFixed(2) ?? '?'} $${r.error ? ` · ${r.error}` : ''}`);
    if (telegram && (done.length || r.error)) {
      await telegram.notify(`${r.error && !done.length ? `La veille vidéo n’a pas abouti : ${r.error}` : `🎬 ${done.length} vidéo${done.length > 1 ? 's' : ''} analysée${done.length > 1 ? 's' : ''}. ${r.text || note}`}\n\n${NEWS_URL}/videos`, JOURNALISTE);
    }
  } catch (e) {
    if (trigger === 'request') lastRequestFail = Date.now();
    log((e as Error).message);
    await runPost('failed', { note: (e as Error).message.slice(0, 1000) });
  } finally { actif.done(); veilleBusy = false; }
}

if (process.env.VEILLE_VIDEO !== 'off' && process.env.JOURNALISTE !== 'off') {
  const flag = path.join(CACHE, 'journaliste-videos.txt');
  let reading = false;
  setInterval(() => {
    if (veilleBusy || journalBusy || reading) return;
    reading = true;
    void news<VideoPlan>('GET', '/api/agent/videos/plan').then((plan) => {
      const [day, time] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ');
      const nightDone = fs.existsSync(flag) ? fs.readFileSync(flag, 'utf8').trim() : null;
      const trigger = decide(plan, { day: day!, time: time!, nightDone, busy: veilleBusy || journalBusy, lastRequestFail });
      if (!trigger) return;
      // la nuit est notée dès le départ : une veille ratée ne repart pas toutes les 5 min
      if (trigger === 'night') { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(flag, day!); }
      void veilleVideo(trigger, plan);
    }).catch((e: Error) => {
      if (!/NEWS_TOKEN manquant/.test(e.message)) console.log(`${new Date().toISOString()} Journaliste (vidéos) : plan illisible : ${e.message}`);
    }).finally(() => { reading = false; });
  }, 5 * 60_000).unref();
}
// La ronde du Sysadmin (ex-Veilleur et Mécano réunis) : quand un souci apparaît, il tente la réparation lui-même
// (redémarrage ou redéploiement d'une stack ; les garde-fous de `vet` tiennent : stacks vitales interdites, 15 min entre
// deux relances d'une même stack, journal), puis dit ce qu'il a fait. Une tentative au plus toutes les 20 min.
let lastRepair = 0;
async function veilleAlert(text: string) {
  if (!telegram) return;
  const sys = AGENTS.find((a) => a.id === 'mecano');
  if (!sys || !/Ça ne va pas/.test(text) || process.env.AUTO_REPARE === 'off' || Date.now() - lastRepair < 20 * 60_000) {
    return telegram.notify(`${text}\n\nDis « répare » et le Sysadmin s’en occupe.`, 'mecano');
  }
  lastRepair = Date.now();
  const actif = track({ agent: sys.id, text: 'ronde : un souci', step: 'diagnostique et répare' });
  try {
    const out = await reply({ agent: sys.id, name: sys.name, role: sys.role, text: `Ta ronde vient de trouver ce souci :\n${text}\n\nRépare-le toi-même si un redémarrage ou un redéploiement de la stack, ou la relance d'un service du Mac, suffit (jamais une stack vitale, jamais arrêter ni supprimer). Sinon, dis précisément quoi faire. Commence par le diagnostic d'après les logs.` });
    await telegram.notify(`${text}\n\n🔧 ${out.text}`, 'mecano');
  } catch (e) {
    await telegram.notify(`${text}\n\nJe n’ai pas pu réparer tout seul (${(e as Error).message}). Dis « répare » pour que je réessaie.`, 'mecano');
  } finally { actif.done(); }
}
// la ronde teste aussi la lecture des dossiers du Comptable (~/Documents peut être bloqué par macOS) : une alerte, une seule fois
if (telegram && process.env.VEILLE !== 'off') startVeille((text) => veilleAlert(text), (msg) => console.log(`${new Date().toISOString()} ${msg}`), 10 * 60_000,
  { compta: { state: path.join(CACHE, 'compta-acces.txt'), notify: (t) => telegram.notify(t, 'comptable') } });
// la ronde du Domoticien (en local, sans IA : un modèle Jinja lu par ha-mcp) : hors ligne et batteries faibles, toutes les 30 min
// un agent local dont le modèle manque dans Ollama répond sur « maison » : le Sysadmin le dit dans le sujet Tech (6 h entre deux)
if (telegram) onLocalFallback((id, missing) => telegram.notify(fallbackMessage(NAMES.get(id) ?? AGENTS.find((a) => a.id === id)?.name ?? id, missing), 'mecano'));
if (telegram && process.env.RICK_RONDE !== 'off') startRonde({ cache: CACHE, notify: (t) => telegram.notify(t, RICK), log: (m) => console.log(`${new Date().toISOString()} ${m}`) });
// la relance de lecture du Bibliothécaire (Books) : chaque soir à RELANCE_LECTURE (20:30 par défaut, « off » pour la couper),
// sans IA, un mot dans Loisirs pour chaque livre en cours qui dort (moteur/lecture.ts)
const LECTURE = process.env.RELANCE_LECTURE ?? '20:30';
if (telegram && /^\d{2}:\d{2}$/.test(LECTURE)) startRelanceLecture({ cache: CACHE, at: LECTURE,
  send: (text, lien) => telegram.rappel(text, lien, 'bibliothecaire'), log: (m) => console.log(`${new Date().toISOString()} ${m}`) });
// les rappels de Cars : chaque matin à RAPPELS_VOITURE (09:00 par défaut, « off » pour couper), sans IA, un mot par voiture
// dans Maison (pression des pneus, révision, contrôle technique… ; moteur/voitures.ts)
const VOITURES = process.env.RAPPELS_VOITURE ?? '09:00';
if (telegram && /^\d{2}:\d{2}$/.test(VOITURES)) startRappelsVoiture({ cache: CACHE, at: VOITURES,
  send: (text, lien) => telegram.rappel(text, lien, 'domotique'), log: (m) => console.log(`${new Date().toISOString()} ${m}`) });
/** Watched : un film vient d'être fini sur Plex → le Vidéothécaire demande la note. */
async function filmVu(f: FilmVu) {
  if (!telegram) throw new Error('Telegram n’est pas configuré sur le Mac (TELEGRAM_BOT_TOKEN)');
  return telegram.filmVu(f, 'videothecaire');
}
async function notify({ text }: { text: string }) {
  if (!telegram) throw new Error('Telegram n’est pas configuré sur le Mac (TELEGRAM_BOT_TOKEN)');
  return telegram.notify(String(text));
}

async function launch({ agent: id, name, role, text, history = [] }: { agent: string; name: string; role: string; text: string; history?: Turn[] }): Promise<{ cwd: string }> {
  const agent = AGENTS.find((a) => a.id === id);
  if (!agent?.launch) throw new Error(`Agent sans session : ${id}`);
  const cwd = expandHome(agent.launch.cwd);
  if (!fs.existsSync(cwd)) throw new Error(`Dossier introuvable : ${cwd}`);
  const stamp = `${id}-${Date.now()}`;
  const promptFile = path.join(CACHE, `${stamp}.txt`);
  const script = path.join(CACHE, `${stamp}.command`);
  fs.writeFileSync(promptFile, firstMessage(agent, String(name).slice(0, 40), String(role).slice(0, 80), (history.length ? `Ce qu'on s'est dit juste avant, sur Telegram :\n${conversation(history)}\n\nMaintenant : ` : '') + String(text).slice(0, 4000)), { mode: 0o600 });
  const title = `${SESSION_TITLE}${String(name).slice(0, 40)}`;
  let settingsFile: string | undefined;
  if (agent.launch.guard === 'homelab') {
    settingsFile = path.join(CACHE, `${stamp}.settings.json`);
    fs.writeFileSync(settingsFile, guardSettings(path.join(ROOT, 'moteur/guards/homelab-guard.py')), { mode: 0o600 });
  }
  fs.writeFileSync(script, commandScript({ cwd, claude: claudeBin(), promptFile, title, settingsFile, mcpFile: agent.launch.mcp === 'app-claude' ? appMcpFile() : undefined }), { mode: 0o700 });
  await new Promise<void>((resolve, reject) => execFile('open', ['-a', 'Terminal', script], (e) => (e ? reject(e) : resolve())));
  // le script se lit au démarrage de Terminal ; on le range ensuite
  setTimeout(() => fs.rmSync(script, { force: true }), 60_000);
  return { cwd };
}

// --- Le Développeur : travail autonome dans un dépôt de ~/Git, puis mise en ligne par le Déployeur ---
/** Un envoi au QG qui insiste : le QG peut redémarrer pendant ce temps (le Développeur vient peut-être de le redéployer). */
async function qgSure(p: string, body: unknown, tries = 40): Promise<void> {
  for (let i = 0; ; i++) {
    try { await qg(p, body); return; } catch (e) {
      if (i >= tries) { console.error(`${new Date().toISOString()} QG injoignable pour ${p} : ${(e as Error).message}`); return; }
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
}
/** Le main de chaque dépôt : un chantier principal (jusqu'à la fin de son ship) ou une fusion de copie (et son ship) à la fois. */
const mains = new RepoLocks();
/** Les demandes du Tech lead en cours (la relance du moteur attend qu'il n'y en ait plus), et ses copies au travail. */
const devAsks = new Set<string>();
const copies = new Map<string, string>();
const COPIES = path.join(GIT, '.qg-copies');
const DEV_GUARD = path.join(ROOT, 'moteur/guards/dev-guard.py');
const COPY_NOTE = `Tu travailles dans une copie fraîche du dépôt : les dépendances (node_modules…) et les fichiers non versionnés n'y sont
pas. Installe les dépendances (npm ci ou l'équivalent du projet) avant de lancer les vérifications.`;
const commitExists = (dir: string, sha: string) => new Promise<boolean>((resolve) =>
  execFile('git', ['-C', dir, 'merge-base', '--is-ancestor', sha, 'HEAD'], { timeout: 10_000 }, (e) => resolve(!e)));

/**
 * Avant chaque dépilage (nuit et « Lancer ») : les tâches restées « en cours » sans chantier (`stuckTasks`). Livrée par
 * un commit (cité dans un compte rendu de la tâche, ou dont le message cite son id) déjà sur main → « fait » avec une
 * ligne ; sinon → « à faire » avec la raison, et elle rentre dans le lot. `items` est mis à jour sur place.
 */
const STUCK_HOURS = Number(process.env.TACHE_BLOQUEE_H) || 2;
async function recoverStuck(items: ProjetItem[], projects?: ProjetProject[]): Promise<void> {
  const active = Object.values((() => { try { return JSON.parse(fs.readFileSync(EN_COURS, 'utf8')) as Record<string, EnCours>; } catch { return {}; } })())
    .map((e) => ({ repo: e.repo, text: e.text }));
  const projs = projects ?? await listProjets();
  for (const t of stuckTasks(items, projs, active, Date.now(), STUCK_HOURS)) {
    const folder = projs.find((p) => p.id === t.projectId)?.folder;
    const dir = folder ? expandHome(folder.trim()).replace(/\/+$/, '') : '';
    const git = dir && fs.existsSync(path.join(dir, '.git'));
    let commit = stuckCommit(t, AGENTS.map((a) => a.name));
    if (commit && git && !(await commitExists(dir, commit))) commit = null;
    const args = git ? taskCommitArgs(dir, t.id) : null;
    if (!commit && args) commit = await new Promise<string | null>((resolve) =>
      execFile('git', args, { timeout: 10_000 }, (e, out) => resolve(e ? null : String(out).trim() || null)));
    const to = commit ? DONE : 'a_faire';
    const ok = await commentItem(t.id, 'Cheffe de projet', commit ? deliveredReply(commit) : stuckNote(STUCK_HOURS), to).then(() => true, () => false);
    console.log(`${new Date().toISOString()} tâche bloquée « ${t.title} » : ${ok ? (commit ? `livrée par ${commit}, « ${DONE_WORD} »` : 'remise à faire') : 'Projets a refusé'}`);
    if (ok) t.status = to;
  }
}

/** Le résultat d'un chantier : `merge` pour une copie (sa branche fusionnée dans main ou non), `refused` s'il n'a pas pu commencer. */
type Work = DevResult & { merge?: 'ok' | 'conflit' | 'refus'; branch?: string; refused?: string };
const stopped = (e: Error): Work => ({ text: `Le travail s’est arrêté : ${e.message}`, commits: [], shipped: 'non' });
interface WorkOpts {
  ask: string; repo: string; name: string; text: string; history: Turn[]; model: string; suite?: boolean;
  /** le main du dépôt est déjà pris (et vérifié) par l'appelant */
  held?: boolean;
  /** une phrase pour le message de fusion */
  summary: string;
  step: DevDeps['step']; log: DevDeps['log'];
  /** la copie en cours (ou plus de copie) : notée pour les chantiers coupés */
  mark: (copy: { copy: string; copyRepo: string; branch: string } | null) => void;
}

/**
 * Un chantier dans un dépôt. Main libre : le Tech lead y travaille, puis ship (comme avant). Main occupé : il se dédouble
 * dans une copie (worktree, branche qg/<demande>), puis le moteur fusionne la branche quand main est libre, et met en
 * ligne. Copie impossible : la demande attend son tour derrière le chantier en cours, puis travaille sur main.
 */
async function work(o: WorkOpts): Promise<Work> {
  const repoDir = path.join(GIT, o.repo);
  // chaque développeur ou testeur du Tech lead : un personnage de plus dans la salle Infra, tant qu'il travaille
  const d: DevDeps = { claude: claudeBin(), hook: DEV_GUARD, cache: CACHE, step: o.step, log: o.log,
    crew: ({ type, what }) => track({ agent: 'developpeur', ask: o.ask, text: what, step: 'au travail', crew: type }) };
  const dev = { name: o.name, repo: o.repo, text: o.text, history: o.history, model: o.model, suite: o.suite };
  if (!o.held && !mains.tryTake(o.repo)) {
    const branch = branchOf(o.ask), dir = copyDir(COPIES, o.repo, o.ask);
    const failed = await addCopy(repoDir, dir, branch).then(() => '', (e: Error) => e.message);
    if (!failed) return copyWork(o, d, dev, dir, branch);
    o.log(`développeur ${o.repo} : ${failed}, en file`);
    await o.step('developpeur', `en attente derrière le chantier en cours dans ${o.repo}`);
    await mains.take(o.repo);
  }
  // main est à nous (pris par l'appelant, tout de suite, ou après l'attente) : vérifié ici sauf s'il l'a déjà été
  try {
    const ready = o.held ? '' : await precheck(repoDir).then(() => '', (e: Error) => e.message);
    if (ready) return { text: `Pas lancé dans ${o.repo} : ${ready}.`, commits: [], shipped: 'non', refused: ready };
    return await develop(d, dev).catch(stopped);
  } finally { mains.release(o.repo); }
}

/** La copie du Tech lead : son travail sur sa branche, puis la fusion dans main (une à la fois par dépôt) et le Déployeur. */
async function copyWork(o: WorkOpts, d: DevDeps, dev: { name: string; repo: string; text: string; history: Turn[]; model: string; suite?: boolean }, dir: string, branch: string): Promise<Work> {
  const repoDir = path.join(GIT, o.repo), key = `${o.repo}:${o.ask}`;
  copies.set(key, dir);
  o.mark({ copy: dir, copyRepo: o.repo, branch });
  try {
    await o.step('developpeur', `se dédouble : copie sur la branche ${branch} (${o.repo} est déjà occupé)`);
    const out: Work = await develop(d, { ...dev, text: `${dev.text}\n\n${COPY_NOTE}`, cwd: dir, branch, noShip: true }).catch(stopped);
    out.branch = branch;
    const commits = await aheadOf(repoDir, branch);
    if (!commits.length) {
      const gone = await removeCopy(repoDir, dir, branch);
      if (gone.why) out.text += `\n\nCopie pas rangée : ${gone.why}.`;
      return out;
    }
    out.commits = commits;
    if (mains.busy(o.repo)) await o.step('developpeur', `en attente : fusionnera ${branch} quand main de ${o.repo} sera libre`);
    return await mains.run(o.repo, async () => {
      await o.step('developpeur', `fusionne ${branch} dans main`);
      const m = await mergeCopy(repoDir, branch, `Fusion de la copie du Tech lead : ${o.summary}`, IDENTITY, { shared: SHARED_REPOS.has(o.repo) });
      out.merge = m.status;
      if (m.status !== 'ok') {
        const gone = await removeCopy(repoDir, dir, branch, { keepBranch: true });
        await o.step('developpeur', m.status === 'conflit' ? `conflit en fusionnant ${branch} : fusion annulée, branche gardée` : `fusion de ${branch} pas faite : ${m.why}`);
        out.text += m.status === 'conflit'
          ? `\n\nFusion de ${branch} dans main annulée : conflit sur ${m.files.join(', ') || '?'}. Les commits (${commits.map((c) => c.split(' ')[0]).join(', ')}) restent sur la branche ${branch} : à fusionner à la main, rien n’est en ligne.`
          : `\n\nFusion de ${branch} dans main pas faite : ${m.why}. Les commits (${commits.map((c) => c.split(' ')[0]).join(', ')}) restent sur la branche ${branch}, rien n’est en ligne.`;
        if (gone.why) out.text += ` ${gone.why[0]!.toUpperCase()}${gone.why.slice(1)}.`;
        return out;
      }
      const gone = await removeCopy(repoDir, dir, branch);
      o.mark(null);
      await o.step('developpeur', `a fusionné ${branch} dans main (${m.sha})`);
      if (gone.why) out.text += `\n\nCopie pas tout à fait rangée : ${gone.why}.`;
      if (!fs.existsSync(path.join(repoDir, '.github/workflows/release.yml'))) {
        out.text += `\n\nFusionné dans main (${m.sha}). Pas de pipeline Release dans ${o.repo} : rien à mettre en ligne, le commit reste sur le Mac.`;
        return out;
      }
      const shipped = await deploy({ step: o.step }, o.repo, [`${m.sha} fusion`, ...commits]);
      out.shipped = shipped.ok ? 'ok' : 'ko';
      out.text += `\n\nFusionné dans main (${m.sha}). Le Déployeur : ${shipped.text}`;
      return out;
    });
  } finally { copies.delete(key); }
}

async function startDevelop({ ask, agent: id, name, text, history = [] }: { ask: string; agent: string; name: string; role: string; text: string; history?: Turn[] }): Promise<{ repo: string; why: string }> {
  const agent = AGENTS.find((a) => a.id === id);
  if (!agent?.work) throw new Error(`Agent sans travail autonome : ${id}`);
  if (!/^[\w-]{1,64}$/.test(String(ask))) throw new Error('Demande inconnue');
  const repos = listRepos();
  const carte = fs.existsSync(CARTE) ? fs.readFileSync(CARTE, 'utf8') : '';
  // une story ou un projet de Projets nommé dans la demande désigne son dépôt sans hésitation ; sinon le modèle choisit
  // (une deuxième fois si sa réponse est illisible, qu'on garde dans le journal)
  const known = await repoFromProjets(String(text), repos).catch(() => null);
  let { repo, why } = known ? { repo: known, why: `C’est le projet ${known} dans Projets.` } : { repo: null as string | null, why: '' };
  for (let i = 0; !repo && i < 2; i++) {
    const raw = (await think({ model: 'claude-haiku-5-5', agent: 'developpeur', ...repoPrompt(repos, carte, String(text), history) }, 60_000)).text;
    const r = parseRepo(raw, repos);
    ({ repo, why } = r);
    if (!r.unreadable) break;
    console.log(`${new Date().toISOString()} choix du dépôt illisible : ${raw.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  if (!repo) throw new Error(why);
  // dépôt libre : vérifié tout de suite (une erreur part au QG comme avant) ; déjà occupé par le Tech lead : jamais de refus,
  // la demande part dans une copie (ou attend son tour)
  const free = !mains.busy(repo);
  if (free) await precheck(path.join(GIT, repo));
  // « fais les tâches du labo », « lance un chantier sur la story … » : la Cheffe de projet lui passe les tâches prêtes du projet
  // de ce dépôt (celles de la story nommée, s'il y en a une), avec leur description et les réponses d'Aymeric
  // le projet nommé, puis les tâches citées par leur id, puis la story (dans ce projet seulement : « Depuis News » existe
  // dans plusieurs), puis les tâches nommées par leur titre ; nommées dans un autre projet que celui du dépôt (Money,
  // travaillé dans un autre dépôt) : c'est elles qu'on suit et qu'on commente, jamais une copie dans le projet du dépôt
  // une tâche restée « en cours » après un lancement raté repart (ou passe « fait » si un commit la livre) avant le tri
  await projetItems('status=open').then((items) => recoverStuck(items)).catch((e: Error) => console.log(`${new Date().toISOString()} tâches bloquées : ${e.message}`));
  const base = await tasksForRepo(repo).catch(() => null);
  const picked = await backlogFor(String(text), base).catch(() => {
    const story = base ? namedStory(String(text), base.stories) : null;
    return { all: base, story, named: base && !story ? namedTasks(String(text), base.named) : [] };
  });
  const { all, story, named } = picked;
  const paused = 'paused' in picked ? picked.paused ?? [] : [];
  if (paused.length) throw new Error(`${paused.map((t) => `« ${t.title} »`).join(', ')} ${paused.length > 1 ? 'sont' : 'est'} en pause dans Projets : repasse-la${paused.length > 1 ? 's' : ''} « à faire » pour la${paused.length > 1 ? 's' : ''} lancer`);
  const backlog = all && (story || named.length || WANTS_TASKS.test(String(text)))
    ? { ...all, story, tasks: named.length ? named : story ? all.tasks.filter((t) => t.parentId === story.id) : all.tasks } : null;
  // déjà livrées (commit cité), repassées « à faire » par Aymeric pour demander pourquoi elles ne sont pas finies ou dire
  // « ok go » : la Cheffe de projet lui répond et les passe « fait » (DONE), le Tech lead ne les refait pas
  const delivered = backlog ? backlog.tasks.flatMap((t) => { const c = t.status === 'a_faire' ? deliveredCommit(t, AGENTS.map((a) => a.name)) : null; return c ? [{ task: t, commit: c }] : []; }) : [];
  if (backlog && delivered.length) backlog.tasks = backlog.tasks.filter((t) => !delivered.some((d) => d.task === t));
  const settled: string[] = [];
  for (const d of delivered) await commentItem(d.task.id, 'Cheffe de projet', deliveredReply(d.commit), DONE).then(() => settled.push(d.task.title), () => {});
  if (backlog && delivered.length && !backlog.tasks.length) {
    const answer = settled.length ? `Rien à refaire : ${settled.length > 1 ? 'ces tâches étaient déjà livrées' : 'cette tâche était déjà livrée'} (${delivered.map((d) => `« ${d.task.title} », commit ${d.commit}`).join(' · ')}). Je les passe « ${DONE_WORD} » dans Projets.`
      : `Ces tâches sont déjà livrées, mais Projets n’a pas pu les passer « ${DONE_WORD} » : à faire à la main.`;
    // le QG note la demande « en cours » au retour de cet appel : le compte rendu part juste après
    setTimeout(() => void qgSure(`/api/moteur/asks/${ask}/step`, { agent: 'chef-projet', text: `tâches déjà livrées : passées « ${DONE_WORD} »`, done: true, answer }).catch(() => {}), 5_000);
    return { repo, why: `les tâches nommées sont déjà livrées, la Cheffe de projet les passe « ${DONE_WORD} »` };
  }
  // aucune tâche prête : une suite sur une tâche qui vient d'être livrée la rouvre, sinon la demande devient une tâche
  let reopened = '';
  if (backlog && !backlog.tasks.length && !story && !delivered.length) {
    const f = await followUp(all!, String(text), 'Cheffe de projet').catch(() => null);
    if (f) { backlog.tasks = [f.task]; reopened = f.how; }
  }
  if (backlog && !backlog.tasks.length) throw new Error(`aucune tâche prête dans Projets pour ${story ? `la story « ${story.title} »` : backlog.project.name}`);
  // tout le projet : story après story, les tâches sans story à la fin ; au-delà de MAX_TACHES, le reste attend le prochain
  // dépilage et le compte rendu le dit (« 23 annoncées, 21 traitées », ce qui n'a pas été pris)
  const announced = backlog ? [...delivered.map((d) => d.task), ...backlog.tasks] : [];
  let cut: ProjetItem[] = [];
  if (backlog) ({ given: backlog.tasks, cut } = planBacklog(backlog.tasks, backlog.stories));
  // main pris tout de suite s'il est libre ; vérifié s'il ne l'a pas été plus haut (libéré entre-temps)
  const held = mains.tryTake(repo);
  if (held && !free) await precheck(path.join(GIT, repo)).catch((e: Error) => { mains.release(repo); throw e; });
  devAsks.add(String(ask));
  const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
  const actif = track({ agent: agent.id, ask: String(ask), text: String(text), step: `s’y met dans ${repo}` });
  const entry: EnCours = { ask: String(ask), repo, name: String(name).slice(0, 40), agent: agent.id, text: String(text).slice(0, 200), at: new Date().toISOString(), last: `s’y met dans ${repo}` };
  note(EN_COURS, entry);
  const step = (who: string, t: string) => { actif.step(t, who); entry.last = t.slice(0, 200); noteStep(EN_COURS, String(ask), t); return qgSure(`/api/moteur/asks/${ask}/step`, { agent: who, text: t.slice(0, 300) }, 4); };
  // la copie en cours, notée avec le chantier : au redémarrage, sa branche n'est pas prise pour des commits de main
  const mark: WorkOpts['mark'] = (copy) => note(EN_COURS, { ...entry, ...(copy ?? {}) } as EnCours);
  const model = MODELS[agent.llm] ?? 'claude-opus-5-5';
  const summary = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);
  let handed = false; // main passé à work(), qui le rend lui-même
  void (async () => {
    log(`développeur : ${repo}${backlog ? ` (${backlog.tasks.length} tâches de Projets)` : ''}`);
    if (backlog) {
      if (reopened) await step('chef-projet', reopened);
      if (settled.length) await step('chef-projet', `passe « ${DONE_WORD} » ${settled.length > 1 ? `${settled.length} tâches déjà livrées` : 'une tâche déjà livrée'} (${settled.join(' · ')})`);
      const notStarted = await startTasks(backlog.tasks.map((t) => t.id), String(name), String(text));
      if (notStarted.length) await step('chef-projet', `Projets injoignable : ${notStarted.length} tâche(s) pas passée(s) en cours`);
      const per = byStory(backlog.tasks, backlog.stories);
      await step('chef-projet', `donne au Tech lead ${backlog.tasks.length > 1 ? `les ${backlog.tasks.length} tâches` : 'la tâche'} ${backlog.story ? `de la story « ${backlog.story.title} »` : `prêtes de ${backlog.project.name}${per.includes(' · ') ? ` (${per})` : ''}`} (en cours)${cut.length ? ` ; ${cut.length} pour le prochain dépilage (plus de ${MAX_TACHES})` : ''}`);
    }
    // sur main (dépôt libre) ou dans une copie fusionnée ensuite ; main relâché dès la fin de son ship (avant les suites)
    handed = true;
    const out = await work({ ask: String(ask), repo, name: String(name).slice(0, 40), text: backlog ? `${String(text)}

${tasksBrief(backlog)}` : String(text), history, model, held, summary: summary(String(text)), step, log, mark });
    if (backlog) {
      await step('developpeur', 'a fini : prévient la Cheffe de projet');
      // finies (avec un commit) → « fait » (DONE) ; bloquées → « à vérifier » avec ses questions ; pas touchées → « à faire »
      const report = readReport(`${out.text}\n${'said' in out && out.said ? out.said : ''}`, new Set(backlog.tasks.map((t) => t.id)));
      if (!out.commits.length) report.done = [];
      // le compte rendu ne dit rien de certaines tâches (coupé, illisible) : la Cheffe de projet tient le board lui-même,
      // en rapprochant les commits de ce travail et le texte du Développeur de chaque tâche, avant d'y toucher
      const silent = backlog.tasks.filter((t) => ![...report.done, ...report.check.map((c) => c.id), ...report.already.map((a) => a.id), ...report.skipped.map((x) => x.id)].includes(t.id));
      if (silent.length) {
        await step('chef-projet', `fait le point sur ${silent.length} tâche${silent.length > 1 ? 's' : ''} sans compte rendu`);
        const fixed = await reconcile(silent, out.commits, out.text).catch((e: Error) => { log(`point de la Cheffe de projet : ${e.message}`); return null; });
        if (fixed) mergeReport(report, fixed, out.commits.length > 0);
      }
      // déjà faites par un commit précédent : finies aussi, si ce commit est bien dans le dépôt
      for (const a of report.already) if (await commitExists(path.join(GIT, repo), a.commit) && !report.done.includes(a.id)) report.done.push(a.id);
      // une copie dont la branche n'a pas pu être fusionnée : ses tâches faites passent « à vérifier », pas « fait »
      if (out.merge && out.merge !== 'ok' && out.branch) {
        for (const id of report.done) report.check.push({ id, text: `${report.notes[id] ? `Fait : ${report.notes[id]}\n\n` : ''}Fait sur la branche ${out.branch}, mais pas fusionné dans main (${out.merge === 'conflit' ? 'conflit avec un autre chantier' : 'fusion refusée'}) : à fusionner à la main, rien n’est en ligne.` });
        report.done = []; report.already = [];
      }
      const shippedLine = out.commits.length ? `Commits : ${out.commits.map((c) => c.split(' ')[0]).join(', ')} · ${out.shipped === 'ok' ? 'mis en ligne (pipeline verte, Dockhand)' : out.shipped === 'ko' ? 'mise en ligne ratée' : 'pas mis en ligne'}.` : '';
      const { done: ticked, check, asked, left, failed } = await settleTasks(report, backlog.tasks.map((t) => t.id), String(name), shippedLine, new Map(backlog.tasks.map((t) => [t.id, t.status])));
      out.text = stripReport(out.text);
      if (announced.length > 1 || cut.length) out.text += `\n\n${backlogLine(announced, ticked.length + check.length + asked.length + settled.length, cut, backlog.stories)}`;
      if (ticked.length) out.text += doneLine(ticked);
      // « ses questions t’y attendent » seulement quand le commentaire posé pose vraiment une question (hasQuestion)
      if (asked.length) out.text += `\n\nÀ vérifier dans Projets (ses questions t’y attendent) : ${asked.join(' · ')}.`;
      if (check.length) out.text += `\n\nÀ vérifier dans Projets : ${check.join(' · ')}.`;
      if (left.length) out.text += `\n\nPas faites, elles repassent à faire : ${left.join(' · ')}.`;
      if (failed.length) {
        out.text += `\n\n⚠️ Projets n’a pas pu être mis à jour pour ${failed.length} tâche(s) : elles restent « en cours », à passer à la main.`;
        await step('chef-projet', `Projets injoignable : ${failed.length} tâche(s) pas mise(s) à jour`);
      }
      const toCheck = check.length + asked.length;
      if (ticked.length || toCheck) await step('chef-projet', [ticked.length && `${ticked.length} ${DONE_WORD}`, toCheck && `${toCheck} à vérifier`].filter(Boolean).join(', ') + ' dans Projets');
    }
    // défauts repérés et laissés de côté : notés en tâche par la Cheffe de projet (lignes DEFAUT_NOTE), sinon signalés
    const defauts = async (body: string, where: string, said = ''): Promise<string> => {
      const notes = readDefauts(`${body}\n${said}`);
      const loose = defautsSansTache(body, notes);
      let add = '';
      if (notes.length) {
        await step('chef-projet', `note ${notes.length > 1 ? `${notes.length} défauts repérés` : 'un défaut repéré'} dans Projets`);
        const lines = await noteDefauts(notes, where, `le chantier « ${summary(String(text))} » (${where})`).catch((e: Error) => [`pas notés (${e.message})`]);
        add += `\n\nNoté dans Projets : ${lines.join(' · ')}.`;
      }
      if (loose.length) add += `\n\n⚠️ Défaut cité sans tâche dans Projets (à noter) : ${loose.map((l) => `« ${l} »`).join(' · ')}`;
      return stripDefauts(body) + add;
    };
    out.text = await defauts(out.text, repo, 'said' in out && out.said ? out.said : '');
    // la partie de la demande qui se fait dans un autre dépôt (le QG surtout) : un second chantier dans la foulée
    const suites = readSuites(out.text, repos, repo);
    out.text = stripSuites(out.text);
    for (const s of suites) {
      // dépôt occupé : la suite part dans une copie, ou attend son tour (jamais « pas lancée » pour ça)
      await step('developpeur', `enchaîne dans ${s.repo}`);
      const more = await work({ ask: String(ask), repo: s.repo, name: String(name).slice(0, 40), suite: true, history, model, summary: summary(s.text), step, log, mark,
        text: `${s.text}\n\nC'est la suite d'une demande d'Aymeric, déjà faite dans ${repo}${out.commits.length ? ` (commits ${out.commits.map((c) => c.split(' ')[0]).join(', ')})` : ''} :\n« ${String(text).slice(0, 1500)} »` });
      if (more.refused) { out.text += `\n\nSuite dans ${s.repo} pas lancée : ${more.refused}. À redemander : ${s.text.slice(0, 300)}`; continue; }
      out.text += `\n\n**Suite dans ${s.repo}**\n${await defauts(stripSuites(stripReport(more.text)), s.repo, 'said' in more && more.said ? more.said : '')}`;
      out.commits.push(...more.commits);
      if (more.shipped === 'ko' || (more.shipped === 'ok' && out.shipped === 'non')) out.shipped = more.shipped;
    }
    const done = out.shipped === 'ok' ? 'terminé, en ligne' : out.commits.length ? 'terminé, pas mis en ligne' : 'terminé, rien de changé';
    await qgSure(`/api/moteur/asks/${ask}/step`, { agent: out.shipped === 'non' ? 'developpeur' : 'deploiement', text: done, done: true, answer: shorten(out.text, 7900), ...('cost' in out && typeof out.cost === 'number' ? { cost: out.cost } : {}) });
    if (telegram) await telegram.notify(`${name} — ${repo}\n« ${String(text).slice(0, 120)} »\n\n${shorten(out.text, 6800)}`, agent.id).catch((e: Error) => log(`Telegram : ${e.message}`));
    log(`développeur ${repo} : ${done}`);
  })().finally(() => { if (held && !handed) mains.release(repo); devAsks.delete(String(ask)); actif.done(); forget(EN_COURS, String(ask)); });
  return { repo, why };
}

/** La Cheffe de projet fait le point quand le Développeur n'a pas rendu compte d'une tâche : quel commit la fait, qu'est-ce qui reste. */
async function reconcile(tasks: ProjetItem[], commits: string[], devText: string): Promise<Report> {
  const out = await think({
    model: 'claude-sonnet-5-5', agent: 'chef-projet',
    system: `Tu es la Cheffe de projet du QG AyLabs. Le Développeur vient de travailler sur ces tâches mais son compte rendu n'en dit rien. À partir de ses commits et de son texte, dis pour CHAQUE tâche où elle en est, sans rien inventer. Réponds seulement par des lignes, une par tâche :
TACHE_FAITE: <id> | <ce qui a été fait et le commit>   (dès qu'un commit ci-dessous la fait : elle passe « fait » ; même s'il reste à l'essayer)
TACHE_A_VERIFIER: <id> | <ce qui a été fait, puis la question précise pour Aymeric, avec un « ? »>   (seulement si quelque chose bloque vraiment : un réglage, un token, une décision qu'il doit prendre)
TACHE_PAS_FAITE: <id> | <pourquoi, en une phrase>   (aucun commit ni texte ne la touche)
Un commit qui couvre la tâche = TACHE_FAITE, jamais TACHE_A_VERIFIER « à confirmer » sans question.`,
    prompt: `## Les tâches\n${tasks.map((t) => `- [${t.id}] ${t.title}${t.description ? ` — ${t.description.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`).join('\n')}\n\n## Les commits de ce travail\n${commits.join('\n') || '(aucun)'}\n\n## Le texte du Développeur\n${devText.slice(-4000)}`,
  }, 120_000);
  return readReport(out.text, new Set(tasks.map((t) => t.id)));
}

// Une appli de la maison confie une tâche à son agent (la boîte mail de Creator Studio → la Secrétaire, Books → le Bibliothécaire) :
// les consignes de l'agent d'abord, puis celles de l'appli ; avec le modèle de l'agent (Ollama ou Claude, depuis le 22/12).
const POUR_APPLI = new Set(['secretaire', 'bibliothecaire']);
/** La fiche d'un agent pour une appli : sans ses sections de conversation (« ## Quand Aymeric te pose… »). */
function appRules(md: string): string {
  return md.split(/^(?=## )/m).filter((part) => !/^## Quand Aymeric te pose/.test(part)).join('').trim();
}
async function forApp(p: { agent: string; label?: string; system: string; prompt: string; schema?: Record<string, unknown> }): Promise<{ text: string }> {
  const agent = AGENTS.find((a) => a.id === p.agent);
  if (!agent || !POUR_APPLI.has(agent.id)) throw new Error(`Agent non ouvert aux applis : ${p.agent}`);
  const persona = path.join(ROOT, 'agents', agent.id, 'CLAUDE.md');
  // les consignes de conversation (« Quand Aymeric te pose une question ») ne servent pas aux applis : la Secrétaire en faisait des comptes rendus au lieu d'un brouillon (29/12)
  const rules = appRules(fs.existsSync(persona) ? fs.readFileSync(persona, 'utf8') : `Tu es ${agent.name} (${agent.role}) : ${agent.mission}`);
  const system = `${rules}\n\n## La tâche que te confie l'appli\n${p.system}`;
  if (agent.llm === 'local') return { text: (await thinkLocal({ agent: agent.id, system, prompt: p.prompt, schema: p.schema, timeoutMs: 420_000 })).text };
  // Claude n'a pas le `format` d'Ollama : le schéma passe dans la consigne, et la réponse est débarrassée d'un éventuel ```json
  // `bare` : sans la mémoire globale d'Aymeric, qui la faisait parler de ses sorties du samedi dans un mail (29/12)
  const out = await think({ agent: agent.id, model: MODELS[agent.llm] ?? 'claude-sonnet-5-5', prompt: p.prompt, bare: true,
    system: p.schema ? `${system}\n\nRéponds UNIQUEMENT par un objet JSON valide qui suit ce schéma JSON, sans texte autour :\n${JSON.stringify(p.schema)}` : system }, 300_000);
  return { text: p.schema ? jsonOnly(out.text) : out.text };
}

async function handleJob({ id, type, payload }: { id: string; type: string; payload: Record<string, string> }) {
  console.log(`${new Date().toISOString()} travail ${type}${payload?.agent ? ` ${payload.agent}` : ''}`);
  // une réponse d'agent compte comme du travail tant qu'elle s'écrit (le chantier s'inscrit lui-même, plus longtemps)
  const actif = (type === 'reply' || type === 'local') && payload?.agent ? track({ agent: payload.agent, text: payload.text ?? payload.label, step: REPOND }) : null;
  let body: unknown;
  try {
    const run: Record<string, (p: never) => Promise<unknown>> = { think: (p: { model: string; system: string; prompt: string; agent?: string }) => think({ ...p, agent: p.agent ?? 'standard' }), launch, transcribe, reply, notify, develop: startDevelop, local: forApp, film_vu: filmVu };
    const data = run[type] ? await run[type]!(payload as never) : null;
    if (data === null) throw new Error(`Travail inconnu : ${type}`);
    body = { ok: true, data };
  } catch (e) {
    body = { ok: false, error: String((e as Error)?.message || e) };
  } finally { actif?.done(); }
  await fetch(`${QG_URL}/api/moteur/jobs/${id}`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch((e: Error) => console.error(`résultat non remis : ${e.message}`));
}

async function connect() {
  const res = await fetch(`${QG_URL}/api/moteur/connect`, { headers: { ...auth, accept: 'text/event-stream', 'x-moteur-host': os.hostname() } });
  if (!res.ok || !res.body) throw new Error(`connexion refusée (${res.status})`);
  console.log(`${new Date().toISOString()} connecté à ${QG_URL} (Claude : ${claudeBin()})`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message', data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (event === 'job' && data) void handleJob(JSON.parse(data));
    }
  }
  throw new Error('flux fermé par le QG');
}

// Qui travaille vraiment (travaux en cours, sessions Terminal) : envoyé au QG pour les bulles du labo
startBeat(AGENTS.map((a) => ({ id: a.id, name: a.name })), (list) => qg('/api/moteur/working', { list }));
// les applis du Mac (Montage Studio) : bulles du labo et messages Telegram, par 127.0.0.1 seulement
// la ronde CI du Veilleur : GitHub Actions de tous les dépôts, toutes les 30 min (CI=off pour l'éteindre)
// les salaires : la consommation de chaque agent, relevée dans les journaux de Claude, envoyée au QG toutes les 15 min
// le Chef vidéo et le Monteur : ce qui attend que l'Animateur ou DaVinci se libère part tout seul, et celui qui l'a lancé prévient
startMontageQueue(CACHE, (text, from) => telegram ? telegram.notify(text, from) : Promise.resolve(), (m) => console.log(`${new Date().toISOString()} ${m}`));
// la Secrétaire : un mail important qui attend Aymeric depuis 2 jours → un message dans le sujet Business
if (telegram && process.env.MAILS_ALERTES !== 'off') startMailWatch({
  cache: CACHE,
  notify: (text) => telegram.notify(text, 'secretaire'),
  triage: async (list) => {
    // avec le modèle de la Secrétaire (en local depuis le 26/12 ; sur Claude du 22 au 26/12)
    const sec = AGENTS.find((a) => a.id === 'secretaire')!;
    const ask = {
      system: `Tu es la Secrétaire d'AyLabs (chaîne YouTube domotique d'Aymeric). Parmi ces mails qui attendent sa réponse, garde seulement ceux qui comptent vraiment : une marque ou un partenaire en discussion, un paiement, une facture, une date ou un délai, une vraie personne qui attend une réponse. Écarte les promos, newsletters, invitations automatiques à des programmes et prospections de masse. Réponds uniquement par les id gardés, un par ligne (rien si aucun).`,
      prompt: JSON.stringify(list.map((w) => ({ id: w.id, de: w.de, marque: w.marque, video: w.video, sujet: w.sujet, jours: w.jours, apercu: w.apercu }))) };
    const out = sec.llm === 'local' ? await thinkLocal({ agent: 'secretaire', timeoutMs: 300_000, ...ask }) : await think({ agent: 'secretaire', model: MODELS[sec.llm] ?? 'claude-sonnet-5-5', ...ask }, 180_000);
    const ids = new Set(list.map((w) => w.id));
    return out.text.split(/\s+/).map((s) => s.trim()).filter((s) => ids.has(s));
  },
  log: (m) => console.log(`${new Date().toISOString()} ${m}`),
});
startSalaires(CACHE, () => AGENTS.map((a) => ({ id: a.id, name: a.name })), (body) => qg('/api/moteur/salaires', body), (m) => console.log(`${new Date().toISOString()} ${m}`));
// les interventions du Sysadmin validées par GO dans Projets (moteur/intervention.ts)
if (process.env.INTERVENTIONS !== 'off') startInterventions({
  claude: claudeBin, cache: CACHE, root: ROOT,
  busy: async () => {
    const res = await fetch(`${QG_URL}/api/working`, { headers: { ...auth, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const w = res?.ok ? await res.json() as { agent: string }[] : [{ agent: 'QG injoignable' }];
    return [...new Set(w.map((x) => x.agent).filter((a) => a !== 'mecano'))].map((a) => AGENTS.find((x) => x.id === a)?.name ?? a);
  },
  track: (a) => track(a),
  prepare: async (item, report, go) => {
    const m = AGENTS.find((a) => a.id === 'mecano')!;
    const out = await replyCore({ agent: m.id, name: m.name, role: m.role, text: `${SUITE} « ${item.title} », déjà faite. Ton compte rendu :\n${report.slice(0, 6000)}\n\nAymeric y répond : « ${go.slice(0, 500)} ». Prépare les interventions qu'il valide, chacune dans son propre bloc intervention (plan en commandes exactes). Si un choix reste ouvert, prends l'option qui ne coupe rien et dis pourquoi en une ligne.` }, {});
    return out.text;
  },
  notify: (text) => telegram ? telegram.notify(text, 'mecano') : Promise.resolve(),
  log: (msg) => console.log(`${new Date().toISOString()} ${msg}`),
});
const ciNow = telegram && process.env.CI !== 'off' ? startCi((text) => telegram.notify(text, 'mecano'), (msg) => console.log(`${new Date().toISOString()} ${msg}`)) : null;
// un message d'une appli du Mac (Montage Studio) : Telegram le signe de son agent (« Chef vidéo : le Monteur a fini… »)
startLocal({ notify: telegram ? (text, from) => telegram.notify(text, from) : null, journal: (o) => writeNews(o), podcast: (date) => makeDailyPodcast(null, date), ...(ciNow ? { ci: ciNow } : {}), log: (m) => console.log(`${new Date().toISOString()} ${m}`) });
// qui travaille dans quel dépôt (sessions Claude Code actives) : « En ce moment » dans le labo, toutes les 20 s
setInterval(() => { void qg('/api/moteur/chantiers', { list: chantiers().slice(0, 30) }).catch(() => {}); }, 20_000).unref();

// Chantiers coupés par le redémarrage : l'échange passe « coupé », Aymeric est prévenu, les commits restés repartent en ligne
async function recoverCut() {
  for (const e of takeOrphans(EN_COURS)) {
    const log = (m: string) => console.log(`${new Date().toISOString()} chantier coupé ${e.repo} : ${m}`);
    // coupé dans une copie (branche qg/… pas encore fusionnée) : ses commits sont sur la branche, pas sur main ; rien n'est
    // fusionné ni mis en ligne tout seul, la copie vide est rangée
    const c = e as EnCours & { copy?: string; copyRepo?: string; branch?: string };
    const copyDirOf = c.copy && c.copyRepo && c.branch && await branchExists(path.join(GIT, c.copyRepo), c.branch) ? c.copy : null;
    let left: { commits: string[]; canShip: boolean; why: string };
    if (copyDirOf) {
      const repoDir = path.join(GIT, c.copyRepo!);
      const commits = await aheadOf(repoDir, c.branch!);
      const gone = commits.length ? null : await removeCopy(repoDir, copyDirOf, c.branch!);
      left = { commits, canShip: false, why: `ils sont sur la branche ${c.branch} de ${c.copyRepo} (copie ${copyDirOf}), pas fusionnés dans main : à fusionner à la main${gone?.why ? ` ; ${gone.why}` : ''}` };
    } else left = await leftovers(e.repo).catch((err: Error) => ({ commits: [], canShip: false, why: err.message }));
    log(left.commits.length ? `${left.commits.length} commit(s) en attente` : 'aucun commit en attente');
    let shipped: { ok: boolean; text: string } | null = null;
    if (left.canShip && mains.tryTake(e.repo)) {
      const step = (who: string, t: string) => qgSure(`/api/moteur/asks/${e.ask}/step`, { agent: who, text: t.slice(0, 300) }, 8);
      try { shipped = await deploy({ step }, e.repo, left.commits); } finally { mains.release(e.repo); }
    }
    const answer = cutMessage(e, left, shipped);
    await qgSure(`/api/moteur/asks/${e.ask}/step`, { agent: shipped ? 'deploiement' : 'developpeur', text: shipped?.ok ? 'coupé, puis remis en ligne' : 'coupé', done: true, cut: true, answer }, 8);
    if (telegram) await telegram.notify(`${e.name} — ${e.repo}\n« ${e.text.slice(0, 120)} »\n\n${answer}`, e.agent).catch((err: Error) => log(`Telegram : ${err.message}`));
  }
}
void recoverCut();

// Relance sur le nouveau code de qg-aylabs, dès qu'aucun chantier ne tourne (moteur/relance.ts), puis un mot sur Telegram
// le dépilage de la nuit (moteur/nuit.ts) : à NUIT_TACHES (1 h, « off » pour couper), les tâches « à faire » pas critiques
// partent une à une chez la Cheffe de projet, comme le bouton « Lancer » de Projets ; rien ne démarre après NUIT_FIN (6 h)
// un dépôt pas propre (modifs non commitées, pas sur main) : la tâche n'est ni annoncée ni lancée, elle reste « à faire »
// avec un commentaire, et le récap du matin (NUIT_RECAP, 8 h, « off » pour le couper) la liste sur Telegram
const NUIT = process.env.NUIT_TACHES ?? '01:00', NUIT_FIN = process.env.NUIT_FIN ?? '06:00', NUIT_MAX = Number(process.env.NUIT_MAX) || 6;
const NUIT_RECAP = process.env.NUIT_RECAP ?? '08:00';
if (/^\d{2}:\d{2}$/.test(NUIT)) {
  const file = path.join(CACHE, 'nuit-taches.json');
  type NuitState = { day: string; tried: Record<string, number>; sautees?: Sautee[]; pauses?: { title: string; projectName: string }[]; recap?: boolean };
  const read = (): NuitState => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { day: '', tried: {} }; } };
  const save = (st: NuitState) => { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(file, JSON.stringify(st)); };
  const gitOut = (cwd: string, ...args: string[]) => new Promise<string>((resolve, reject) =>
    execFile('git', args, { cwd, timeout: 20_000 }, (e, out) => (e ? reject(e) : resolve(String(out)))));
  /** Pourquoi le dépôt de la tâche n'est pas propre (null : propre, ou pas de dépôt connu : le Développeur choisira). */
  const depotSale = async (c: Candidate): Promise<{ repo: string; why: string } | null> => {
    if (!c.folder) return null;
    const dir = expandHome(c.folder.trim()).replace(/\/+$/, '');
    if (!fs.existsSync(path.join(dir, '.git'))) return null;
    const repo = path.basename(dir);
    const [branch, status] = await Promise.all([gitOut(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), gitOut(dir, 'status', '--porcelain')])
      .catch((e: Error) => [null, e.message] as const);
    if (branch === null) return { repo, why: `${repo} illisible (git : ${String(status).slice(0, 120)})` };
    const why = pasPropre({ repo, branch: branch.trim(), files: status.split('\n').filter(Boolean).map((l) => l.slice(3)) }, SHARED_REPOS);
    return why ? { repo, why } : null;
  };
  const sauter = async (st: NuitState, c: Candidate, d: { repo: string; why: string }) => {
    log(`« ${c.title} » pas lancée : ${d.why}`);
    st.sautees = [...(st.sautees ?? []).filter((s) => s.id !== c.id), { id: c.id, title: c.title, projectName: c.projectName, repo: d.repo, why: d.why }];
    save(st);
    await commentItem(c.id, 'Cheffe de projet', sauteeNote(d.why)).catch((e: Error) => log(`commentaire de « ${c.title} » : ${e.message}`));
  };
  const devBusy = () => devAsks.size > 0 || mains.size > 0 || copies.size > 0;
  const log = (m: string) => console.log(`${new Date().toISOString()} nuit : ${m}`);
  const paris = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ') as [string, string];
  let running = false;
  setInterval(() => {
    const [day, time] = paris();
    if (running || !inWindow(time, NUIT, NUIT_FIN) || read().day === day) return;
    running = true;
    void (async () => {
      const st = read();
      // la nuit est notée dès le départ : une nuit ratée ne repart pas toutes les minutes
      st.day = day; st.sautees = []; st.pauses = []; st.recap = false; save(st);
      const [projects, items] = await Promise.all([listProjets(), projetItems('status=open')]);
      // une tâche restée « en cours » après un lancement raté : « fait » si un commit la livre, sinon remise dans le lot
      await recoverStuck(items, projects).catch((e: Error) => log(`tâches bloquées : ${e.message}`));
      // en pause (statut de Projets) : jamais candidates, seulement comptées pour le départ et le récap du matin
      st.pauses = enPause(projects, items); save(st);
      const list: Candidate[] = [];
      // un dépôt pas propre : la tâche ne va pas au tri, n'est pas annoncée et reste « à faire » (commentaire + récap du matin)
      for (const c of candidates(projects, items, st.tried)) {
        const d = await depotSale(c);
        if (d) await sauter(st, c, d); else list.push(c);
      }
      if (!list.length) return log('aucune tâche à lancer');
      const ask = triPrompt(list, NUIT_MAX);
      const tri = parseTri((await think({ model: 'claude-sonnet-5-5', agent: 'chef-projet', ...ask }, 180_000)).text, new Set(list.map((c) => c.id)), NUIT_MAX);
      const parties = tri.nuit.map((id) => list.find((c) => c.id === id)!);
      log(`${parties.length} tâche(s) lancée(s), ${list.length - parties.length} gardée(s)`);
      const msg = departMessage(parties, list.length - parties.length, st.sautees?.length ?? 0, st.pauses?.length ?? 0);
      if (msg && telegram) await telegram.notify(msg, 'chef-projet').catch((e: Error) => log(`Telegram : ${e.message}`));
      for (const c of parties) {
        // une à la fois : on attend que le Développeur ait fini la précédente, et rien ne démarre après la fin de la nuit
        while (devBusy()) await new Promise((r) => setTimeout(r, 60_000));
        if (!inWindow(paris()[1], NUIT, NUIT_FIN)) { log('fin de la nuit : le reste attend'); break; }
        // revérifié juste avant : quelqu'un a pu ouvrir une session dans le dépôt depuis le tri
        const d = await depotSale(c);
        if (d) { await sauter(st, c, d); continue; }
        st.tried[c.id] = Date.now(); save(st);
        log(`lance « ${c.title} » (${c.projectName})`);
        const res = await fetch(`${QG_URL}/api/agents/chef-projet/talk`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ text: launchText(c), mode: 'reply' }), signal: AbortSignal.timeout(15 * 60_000) })
          .catch((e: Error) => { log(`« ${c.title} » pas lancée : ${e.message}`); return null; });
        if (res && !res.ok) log(`« ${c.title} » refusée par le QG (${res.status})`);
        // le Développeur prend la main juste après la réponse de la Cheffe de projet
        await new Promise((r) => setTimeout(r, 120_000));
      }
      // les tentatives de plus de 7 jours sont oubliées
      for (const [id, at] of Object.entries(st.tried)) if (Date.now() - at > RETENTE_MS) delete st.tried[id];
      save(st);
    })().catch((e: Error) => log(e.message)).finally(() => { running = false; });
  }, 60_000).unref();
  // le récap du matin : les tâches de la nuit pas lancées (dépôt pas propre) et celles en pause, une fois, après NUIT_RECAP et avant midi
  if (/^\d{2}:\d{2}$/.test(NUIT_RECAP)) setInterval(() => {
    const [day, time] = paris();
    const st = read();
    if (running || st.day !== day || st.recap || time.slice(0, 5) < NUIT_RECAP || time.slice(0, 5) >= '12:00') return;
    st.recap = true; save(st);
    const msg = recapMessage(st.sautees ?? [], st.pauses ?? []);
    if (msg && telegram) void telegram.notify(msg, 'chef-projet').catch((e: Error) => log(`Telegram : ${e.message}`));
  }, 60_000).unref();
}
// les mises à jour Proxmox de la nuit (moteur/majnuit.ts) : de PROXMOX_MAJ (3 h, « off » pour couper) à PROXMOX_MAJ_FIN (6 h),
// juste après les sauvegardes ; pas cassant → intervention du Sysadmin avec le GO de la demande d'Aymeric (24/12), sinon elle attend son GO
const MAJ_NUIT = process.env.PROXMOX_MAJ ?? '03:00', MAJ_NUIT_FIN = process.env.PROXMOX_MAJ_FIN ?? '06:00';
if (/^\d{2}:\d{2}$/.test(MAJ_NUIT) && process.env.INTERVENTIONS !== 'off') {
  const file = path.join(CACHE, 'proxmox-maj-nuit.txt');
  const log = (m: string) => console.log(`${new Date().toISOString()} mises à jour Proxmox : ${m}`);
  const paris = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).split(' ') as [string, string];
  /** L'heure de Paris `hh:mm` de la nuit `nuit` (le soir, ou le lendemain matin si avant midi) en ms. */
  const at = (nuit: string, hhmm: string) => {
    const d = new Date(`${nuit}T12:00:00Z`);
    if (hhmm < '12:00') d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    const guess = Date.parse(`${day}T${hhmm}:00Z`);
    const off = Date.parse(new Date(guess).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).replace(' ', 'T') + 'Z') - guess;
    return guess - off;
  };
  const sim = (node: string) => new Promise<ReturnType<typeof simulation>>((resolve) => execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', `root@${NODES[node]}`, 'apt-get update -qq >/dev/null 2>&1; apt-get -s -o Debug::NoLocking=1 full-upgrade 2>&1'], { timeout: 5 * 60_000, maxBuffer: 8 << 20 }, (e, out) => resolve(simulation(node, String(out ?? ''), !e))));
  let running = false, waitLogged = '';
  setInterval(() => {
    const [day, time] = paris();
    const nuit = nuitDe(day, time);
    if (running || !inWindow(time, MAJ_NUIT, MAJ_NUIT_FIN) || (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === nuit)) return;
    running = true;
    void (async () => {
      let cfg: ReturnType<typeof proxmoxConfig>;
      try { cfg = proxmoxConfig(); } catch { cfg = null; }
      if (!cfg) return log('Proxmox pas branché sur le Mac');
      const [jobs, tasks] = await Promise.all([proxmoxGet<PveBackupJob[]>(cfg, '/cluster/backup'), proxmoxGet<PveNodeTask[]>(cfg, '/cluster/tasks')]);
      const wait = apresSauvegardes(jobs, tasks, at(nuit, '20:00'), Date.now(), at(nuit, MAJ_NUIT));
      if (wait) { if (wait !== waitLogged) log(`attend : ${wait}`); waitLogged = wait; return; }
      // la nuit est notée dès le départ : une erreur ne la relance pas toutes les 10 minutes
      fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(file, nuit);
      const sims = await Promise.all(Object.keys(NODES).map(sim));
      const i = interventionNuit(sims, NODES);
      if (!i) return log('rien à mettre à jour');
      const breaking = sims.some((s) => s.paquets.length && s.breaking.length);
      log(`${i.titre}${breaking ? ' : gardée pour Aymeric (cassant)' : ' : lancée'}`);
      const where = await createIntervention(i, MAJ_NUIT_DEMANDE, !breaking);
      if (breaking && telegram) await telegram.notify(messageBreaking(sims, where), 'mecano');
    })().catch((e: Error) => log(e.message)).finally(() => { running = false; });
  }, 10 * 60_000).unref();
}
void startRelance({ root: ROOT, cache: CACHE, busy: () => devAsks.size > 0 || mains.size > 0 || copies.size > 0, log: (m) => console.log(`${new Date().toISOString()} ${m}`) })
  .then(async ({ head, previous }) => {
    if (!previous || !telegram) return;
    const subject = await new Promise<string>((resolve) => execFile('git', ['-C', ROOT, 'log', '-1', '--format=%s', head], { timeout: 10_000 }, (e, out) => resolve(e ? '' : String(out).trim())));
    await telegram.notify(`Moteur relancé sur ${head}${subject ? ` (« ${subject.slice(0, 160)} »)` : ''}, aucun chantier n’était en cours.`, 'mecano');
  }).catch((e: Error) => console.log(`${new Date().toISOString()} relance : ${e.message}`));

// Reconnexion sans fin : redéploiement du QG, Mac qui sort de veille, coupure réseau.
let delay = 1000;
for (;;) {
  const started = Date.now();
  try { await connect(); } catch (e) { console.error(`${new Date().toISOString()} déconnecté : ${(e as Error).message}`); }
  if (Date.now() - started > 60_000) delay = 1000;
  await new Promise((r) => setTimeout(r, delay));
  delay = Math.min(delay * 2, 30_000);
}
