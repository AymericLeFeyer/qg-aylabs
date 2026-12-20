// La veille vidéo du Journaliste : la nuit (ou à la demande depuis l'onglet « Vidéos » de News), il regarde des vidéos
// YouTube récentes sur les thèmes AyLabs et publie une analyse par vidéo dans News.
// - Le moteur lit `GET /api/agent/videos/plan` toutes les 5 min (`decide`) : veille demandée (manual), heure de la nuit
//   passée et veille de cette nuit pas encore faite (night, drapeau `journaliste-videos.txt` du cache), vidéos collées
//   par Aymeric en attente (request : seulement celles-là). Une veille à la fois, jamais pendant l'édition du matin.
// - La session Claude n'a qu'un navigateur de lecture et la publication dans News (serveur MCP `moteur/veille-mcp.ts`) :
//   aucun autre outil, aucune clé API YouTube, pas d'analyse de l'image ; plafond de coût `--max-budget-usd`.
// - Début et fin notés dans News (`POST /api/agent/videos/run`), coût réparti entre les vidéos publiées.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

export type Trigger = 'night' | 'manual' | 'request';
export interface VideoSettings { hour: string; perNight: number; maxCost: number; topics: string[] }
export interface Exclusion { id: string; kind: 'channel' | 'topic'; value: string }
export interface Requested { id: string; youtubeId: string; url: string; note: string }
export interface VideoPlan {
  settings: VideoSettings;
  exclusions: Exclusion[];
  requests: Requested[];
  seen: string[];
  recent: { youtubeId: string; title: string; channel: string; format: string; topic: string; takeaways: string[]; idea: string; summary?: string; stats?: { views?: number | null; subscribers?: number | null }; analyzedAt?: string | null }[];
  run: { status: string; startedAt: string | null };
  runRequested: boolean;
}

/** Combien d'heures après `settings.hour` la veille de la nuit peut encore partir (moteur arrêté à l'heure dite). */
export const FENETRE_H = 6;
/** Après une veille de demandes ratée, on attend avant de retenter les mêmes (sinon une vidéo illisible coûterait toutes les 5 min). */
export const REESSAI_MS = 60 * 60_000;

const minutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };

/** La veille de la nuit est-elle due ? `day` / `time` : date et heure de Paris ; `done` : le jour de la dernière veille de nuit. */
export function nightDue(hour: string, day: string, time: string, done: string | null): boolean {
  if (!/^\d{2}:\d{2}$/.test(hour) || done === day) return false;
  const t = minutes(time.slice(0, 5)), h = minutes(hour);
  return t >= h && t < Math.min(h + FENETRE_H * 60, 24 * 60);
}

/** Ce que le moteur lance maintenant, ou null. Priorité : veille demandée, puis celle de la nuit, puis les vidéos collées. */
export function decide(plan: VideoPlan, o: { day: string; time: string; nightDone: string | null; busy: boolean; lastRequestFail?: number; now?: number }): Trigger | null {
  if (o.busy) return null;
  if (plan.runRequested) return 'manual';
  if (nightDue(plan.settings.hour, o.day, o.time, o.nightDone)) return 'night';
  if (plan.requests.length && (!o.lastRequestFail || (o.now ?? Date.now()) - o.lastRequestFail >= REESSAI_MS)) return 'request';
  return null;
}

/** Combien de vidéos publier cette fois : les demandées d'abord, puis `perNight` trouvées seul (aucune pour `request`). */
export const budgetVideos = (plan: VideoPlan, trigger: Trigger) =>
  Math.min(20, plan.requests.length + (trigger === 'request' ? 0 : Math.max(0, plan.settings.perNight)));

export const VEILLE_TOOLS = ['mcp__veille__youtube_recherche', 'mcp__veille__youtube_video', 'mcp__veille__news_publier'];
/** Tout ce que Claude Code a d'autre : refusé (il n'a besoin que du navigateur et de News). */
export const VEILLE_INTERDITS = ['Bash', 'Write', 'Edit', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Task', 'Agent'];

/** Les arguments de `claude -p` pour la veille : modèle, consigne, seul le serveur MCP de la veille, plafond de coût. */
export function veilleArgs(o: { model: string; system: string; mcpFile: string; maxCost: number }): string[] {
  return ['-p', '--model', o.model, '--output-format', 'json', '--system-prompt', o.system,
    '--mcp-config', o.mcpFile, '--strict-mcp-config',
    '--allowedTools', VEILLE_TOOLS.join(','), '--disallowedTools', VEILLE_INTERDITS.join(','),
    ...(o.maxCost > 0 ? ['--max-budget-usd', String(o.maxCost)] : [])];
}

/** La configuration MCP : le navigateur de lecture et la publication dans News, avec le jeton (fichier du cache, 0600). */
export const mcpConfig = (o: { node: string; script: string; newsUrl: string; token: string; journal: string; max: number }) => ({
  mcpServers: {
    veille: {
      command: o.node, args: ['--disable-warning=ExperimentalWarning', o.script],
      env: { NEWS_URL: o.newsUrl, NEWS_TOKEN: o.token, VEILLE_JOURNAL: o.journal, VEILLE_MAX: String(o.max) },
    },
  },
});

export const VEILLE_SYSTEM = `Tu es le Journaliste du QG AyLabs. Aymeric crée la chaîne YouTube AyLabs (domotique, homelab, impression 3D, tests de produits, applis auto-hébergées) et veut en vivre : tu regardes des vidéos YouTube d'autres créateurs pour lui dire ce qui marche et pourquoi.
Tu n'as qu'un navigateur de lecture et la publication dans News :
- youtube_recherche : une recherche YouTube (les plus récentes) ;
- youtube_video : la page d'une vidéo (titre, chaîne, date, durée, vues, j'aime, nombre de commentaires, abonnés, description, commentaires principaux, transcription affichée par YouTube si elle existe) ;
- news_publier : publie ton analyse d'une vidéo dans l'onglet « Vidéos » de News.
Tu ne regardes pas l'image : tu travailles avec les chiffres publics, la transcription et les commentaires. Tu n'inventes jamais un chiffre : un chiffre absent reste null.

## Comment tu travailles
1. D'abord les vidéos demandées par Aymeric (« À traiter d'abord »), une par une : réponds à sa note dans l'analyse.
2. Puis, si on t'en demande, trouve des vidéos RÉCENTES (de préférence de moins de 2 semaines) selon ce mélange voulu par Aymeric :
   - surtout des vidéos ÉTRANGÈRES (anglais, allemand, etc.) sur la domotique qui MARCHENT BIEN : beaucoup de vues pour leur âge, ou plus de vues que la chaîne n'a d'abonnés ; cherche en anglais (ex. « home assistant », « smart home ») ;
   - et des vidéos FRANÇAISES de PETITS créateurs (en gros moins de 50 000 abonnés) sur les thèmes donnés ;
   - pas de grosses chaînes françaises. Sur 3 vidéos : 2 étrangères et 1 française ; sur 1 : une étrangère.
   Fais plusieurs recherches. Saute les vidéos « déjà vues » et respecte la liste « À éviter » (créateurs et types de vidéos). Varie les chaînes et les formats ; ne prends pas deux vidéos de la même chaîne.
3. Pour chaque vidéo : ouvre-la avec youtube_video, puis publie-la avec news_publier :
   - url, title, channel, channelUrl, publishedAt (AAAA-MM-JJ ou null), duration, format (ex. « tuto long », « test produit », « short », « vlog », « comparatif », « live »), topic (le thème), stats {views, likes, comments, subscribers} ;
   - summary : 1 à 3 phrases, l'essentiel ;
   - analysis : markdown, ce qui fait marcher (ou pas) la vidéo : titre et promesse, accroche (début de la transcription), structure, rythme, ton, appel à l'action, sponsor éventuel ; ratio vues / abonnés (une petite chaîne qui dépasse ses abonnés = un sujet qui porte) et j'aime / vues ;
   - audience : ce que disent les commentaires (questions, critiques, demandes : ce que le public veut) ;
   - takeaways : 2 à 5 leçons concrètes pour AyLabs ;
   - idea : une idée de vidéo pour Aymeric inspirée de celle-ci (titre + angle) ;
   - status "done". Une vidéo illisible (privée, supprimée, page qui ne charge pas) : status "failed" avec error ; une vidéo demandée doit TOUJOURS être publiée, en "failed" au pire.
4. Si news_publier refuse (créateur à éviter), passe à une autre vidéo. S'il dit que le plafond est atteint, arrête-toi.
5. Pas plus de vidéos que demandé. Sobre : n'ouvre pas des dizaines de pages, quelques recherches et une page par vidéo suffisent.

## Ce que tu rends à la fin
2 ou 3 phrases en français pour Aymeric (tutoiement) : combien de vidéos, le fait marquant, la leçon principale. Rien d'autre.`;

const NO = 'aucun';
/** La consigne de la veille : ce qu'il faut traiter d'abord, combien en trouver, ce qu'il faut éviter. */
export function veillePrompt(plan: VideoPlan, trigger: Trigger, day: string): string {
  const s = plan.settings;
  const find = trigger === 'request' ? 0 : s.perNight;
  const channels = plan.exclusions.filter((e) => e.kind === 'channel').map((e) => e.value);
  const topics = plan.exclusions.filter((e) => e.kind === 'topic').map((e) => e.value);
  return `Nous sommes le ${day}. Veille ${trigger === 'night' ? 'de la nuit' : trigger === 'manual' ? 'demandée par Aymeric depuis News' : 'des vidéos collées par Aymeric'}.

## À traiter d'abord (vidéos demandées par Aymeric)
${plan.requests.map((r) => `- ${r.url}${r.note ? ` — sa note : « ${r.note} »` : ''}`).join('\n') || 'Aucune.'}

## À trouver toi-même
${find > 0 ? `${find} vidéo${find > 1 ? 's' : ''} récente${find > 1 ? 's' : ''}, sur ces thèmes : ${s.topics.join(', ') || 'domotique, homelab, impression 3D'}.` : 'Aucune : ne traite que les vidéos demandées.'}

## À éviter
- Créateurs : ${channels.join(', ') || NO}
- Types de vidéos : ${topics.join(', ') || NO}

## Déjà vues (ne les reprends pas)
${plan.seen.slice(0, 300).join(' ') || NO}

## Tes dernières analyses (ne te répète pas)
${plan.recent.map((r) => `- ${r.title} (${r.channel}, ${r.format || '?'}) : ${r.takeaways.slice(0, 2).join(' / ')}`).join('\n') || 'Aucune.'}`;
}

// --- Après la session ---
export interface Published { youtubeId: string; status: 'done' | 'failed'; body: Record<string, unknown> }
/** Ce que le serveur MCP a publié pendant la veille (une ligne JSON par publication ; la dernière d'une vidéo l'emporte). */
export function readJournal(file: string): Published[] {
  if (!fs.existsSync(file)) return [];
  const by = new Map<string, Published>();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as Partial<Published>;
      if (typeof o.youtubeId === 'string' && (o.status === 'done' || o.status === 'failed') && o.body && typeof o.body === 'object') {
        by.set(o.youtubeId, { youtubeId: o.youtubeId, status: o.status, body: o.body });
      }
    } catch { /* ligne coupée */ }
  }
  return [...by.values()];
}

/** Le coût de la session réparti à parts égales entre les vidéos analysées (au centime près). */
export const costEach = (total: number | null, count: number) => (total && count ? Math.round((total / count) * 10_000) / 10_000 : 0);

/** Le mot noté dans News à la fin de la veille. */
export function runNote(o: { count: number; failed: number; text: string; error?: string }): string {
  const head = o.error ? `${o.error}${o.count ? ` (${o.count} vidéo${o.count > 1 ? 's' : ''} publiée${o.count > 1 ? 's' : ''} avant)` : ''}` : o.text;
  return `${head}${o.failed ? ` · ${o.failed} illisible${o.failed > 1 ? 's' : ''}` : ''}`.trim().slice(0, 1000);
}

/** Lance la session de veille. Ne rejette jamais : rend le texte final, le coût et l'erreur éventuelle (plafond atteint…). */
export function runVeille(bin: string, cwd: string, args: string[], prompt: string, ms: number): Promise<{ text: string; cost: number | null; error?: string; sessionId?: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'qg-aylabs-journaliste' } });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), ms);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ text: '', cost: null, error: e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as { result?: string; is_error?: boolean; subtype?: string; total_cost_usd?: number; session_id?: string };
        const cost = r.total_cost_usd ?? null;
        if (r.subtype === 'error_max_budget_usd') return resolve({ text: '', cost, error: 'plafond de coût atteint', sessionId: r.session_id });
        if (r.is_error || typeof r.result !== 'string') return resolve({ text: '', cost, error: r.result || r.subtype || 'Claude n’a pas répondu', sessionId: r.session_id });
        resolve({ text: r.result.trim(), cost, sessionId: r.session_id });
      } catch { resolve({ text: '', cost: null, error: `Claude a échoué (code ${code})${code === null ? ', délai dépassé' : ''} ${err.slice(0, 200)}`.trim() }); }
    });
    child.stdin.end(prompt);
  });
}
