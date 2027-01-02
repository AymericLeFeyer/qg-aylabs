// Le Journaliste : chaque matin, il publie dans News (~/Git/news, https://news.lefeyer.fr) l'édition du jour.
//  1. Réunion des chefs : chaque chef fait d'abord le tour de son équipe (chaque membre dit ce qui compte), puis lui seul
//     répond au Journaliste en ne gardant que le plus important ; tous répondent sans rien faire (aucune action).
//  2. Il relit les échanges d'Aymeric avec les agents la veille et les commits de ~/Git, fait un peu de veille sur le web,
//     et écrit un récap bref (titre, résumé, chiffres, corps en markdown, sources).
//  3. Selon le jour (réglages de News : quel sujet quel jour), il ajoute le dossier du jour :
//     `qg` bilan de la semaine du QG, `agent` rapport approfondi d'un agent (le Coach…), `veille` recherche web sur un
//     sujet, `maison` grand bilan de la maison, fait par le Domoticien en local (Ollama + ha-mcp) : le Journaliste ne lit que son rapport.
// News est joint par Pangolin : seules les routes `/api/agent/*` y passent sans connexion, avec le jeton NEWS_TOKEN.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Ask } from '../shared/types.ts';
import { statutDemande } from '../shared/routing.ts';

export const JOURNALISTE = 'journaliste';
export const NEWS_URL = (process.env.NEWS_URL || 'https://news.lefeyer.fr').replace(/\/$/, '');

/** Les agents qu'il n'interviewe pas : lui-même, le Standardiste (aiguille), le Scénariste (il lui faut une vidéo). */
export const PAS_INTERVIEW = new Set([JOURNALISTE, 'standard', 'scenariste']);

export type ThemeKind = 'qg' | 'agent' | 'veille' | 'maison';
export interface Theme { id: string; label: string; kind: ThemeKind; brief: string; agent?: string }
export type Jour = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';
export interface NewsSettings { hour: string; schedule: Partial<Record<Jour, string | null>>; themes: Theme[] }
/** `summary` : 1 ou 2 phrases du Journaliste (le fait marquant), '' s'il n'en a pas donné ; `text` reste l'interview complète. */
export interface Interview { agent: string; name: string; text: string; summary?: string }
/** Ce qui mérite une tâche : News affiche un bouton qui la crée dans Projets (projet = son id, story « Depuis News » par défaut). */
export interface NewsAction { title: string; detail: string; project: string; story: string }
export const STORY_PAR_DEFAUT = 'Depuis News';
export interface Kpi { label: string; value: string; hint?: string }
export interface Edition {
  date: string; kind: 'daily' | 'theme'; theme: string | null; title: string; summary: string; body: string;
  interviews: Interview[]; kpis: Kpi[]; sources: { title: string; url: string }[]; actions: NewsAction[]; cost: number | null;
}

const JOURS: Jour[] = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
/** Le jour de la semaine d'une date AAAA-MM-JJ. */
export const jourDe = (iso: string): Jour => JOURS[new Date(`${iso}T12:00:00Z`).getUTCDay()]!;
/** AAAA-MM-JJ, N jours avant. */
export const daysBefore = (iso: string, n: number): string => new Date(Date.parse(`${iso}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const paris = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

// --- News ---
export async function news<T>(method: string, p: string, body?: unknown): Promise<T> {
  const token = process.env.NEWS_TOKEN || '';
  if (token.length < 24) throw new Error('NEWS_TOKEN manquant dans le .env du Mac');
  const res = await fetch(`${NEWS_URL}${p}`, {
    method, signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (/^\s*<!doctype html/i.test(text)) throw new Error('News répond par la page de connexion Pangolin : laisser passer /api/agent/* sans connexion');
  if (!res.ok) throw new Error(`News ${res.status} ${text.slice(0, 160)}`);
  return JSON.parse(text) as T;
}
export const newsSettings = () => news<NewsSettings>('GET', '/api/agent/settings');
export const publish = (e: Edition) => news<{ id: string }>('POST', '/api/agent/editions', e);
/** Ses derniers numéros (pour lui répondre et ne pas répéter la même veille). */
export async function lastEditions(limit = 7): Promise<string> {
  const list = await news<{ date: string; kind: string; theme: string | null; title: string; summary: string; body?: string }[]>('GET', `/api/agent/editions?limit=${limit}`);
  if (!list.length) return 'Aucune édition publiée pour l’instant.';
  return list.map((e) => `### ${e.date} · ${e.kind === 'daily' ? 'quotidien' : `dossier ${e.theme}`} · ${e.title}\n${e.summary}\n${clip(e.body ?? '', 3000)}`).join('\n\n');
}

// --- Matière première ---
/** Les échanges d'Aymeric avec les agents entre deux jours (inclus, heure de Paris), regroupés par agent. */
export function exchangesBetween(asks: Ask[], names: Map<string, string>, from: string, to: string, per = 600): string {
  const shown = asks.filter((a) => { const d = paris(a.at).slice(0, 10); return d >= from && d <= to; }).sort((a, b) => a.at.localeCompare(b.at));
  if (!shown.length) return 'Aucun échange.';
  const by = new Map<string, string[]>();
  for (const a of shown) {
    const ids = [a.chosen ?? a.agent ?? 'personne', ...(a.also ?? [])];
    const answer = a.answers?.length ? a.answers.map((x) => `${names.get(x.agent) ?? x.agent} : ${x.text}`).join(' / ') : a.answer ?? '';
    const line = `- ${paris(a.at).slice(5, 16)} (${a.via === 'telegram' ? 'Telegram' : a.via === 'ayko' ? 'Ayko' : 'QG'}, ${statutDemande(a)}) « ${clip(a.text, 300)} »${a.error ? ` → erreur : ${clip(a.error, 200)}` : answer ? ` → ${clip(answer.replace(/\s+/g, ' '), per)}` : ''}`;
    for (const id of ids) { const l = by.get(id) ?? []; l.push(line); by.set(id, l); }
  }
  return [...by].map(([id, l]) => `## ${names.get(id) ?? id} (${l.length} échange${l.length > 1 ? 's' : ''})\n${l.join('\n')}`).join('\n\n');
}

/** Les commits de ~/Git depuis une date (sans les mises à jour automatiques de données). */
export function commitsSince(root: string, since: string, until?: string): string {
  const out: string[] = [];
  for (const d of fs.readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('.') || !fs.existsSync(path.join(root, d.name, '.git'))) continue;
    try {
      const args = ['log', `--since=${since} 00:00`, ...(until ? [`--until=${until} 23:59:59`] : []), '--format=%ad %s', '--date=format:%d/%m %H:%M'];
      const lines = execFileSync('git', args, { cwd: path.join(root, d.name), encoding: 'utf8', timeout: 5000 }).trim()
        .split('\n').filter((l) => l && !/\bdata\(|update data|chore\(deps\)/i.test(l));
      if (lines.length) out.push(`## ${d.name} (${lines.length} commit${lines.length > 1 ? 's' : ''})\n${lines.slice(0, 25).map((l) => `- ${clip(l, 220)}`).join('\n')}`);
    } catch { /* dépôt illisible */ }
  }
  return out.join('\n\n') || 'Aucun commit.';
}

// --- Consignes ---
/** Ce qu'Aymeric ne veut plus voir dans la newsletter ni dans le daily (ses retours du 02/01/2027). */
export const REGLES_AYMERIC = `Les règles d'Aymeric (elles passent avant tout, même si un agent ou un ancien numéro dit le contraire) :
- Posts Instagram, TikTok et shorts : tout est programmé et part TOUT SEUL. Ne dis jamais qu'il doit les publier, les caler ou les surveiller. N'en parle que si leur état dit ÉCHEC.
- Vidéos : « en ligne » ou « sortie » seulement si elle est publique. Avant sa date de sortie, elle est réservée aux membres ou programmée. Le jour J, dis « aujourd'hui, la vidéo devient publique ».
- Anniversaires : seulement à J-2, J-1 et le jour même. Plus tôt, n'en parle pas.
- Bambu Lab (l'imprimante, son intégration, sa déconnexion, son watchdog, ses nouveautés) : n'en parle jamais.
- Repas : seulement ceux qui sont planifiés dans Bonap. Rien de planifié : n'en parle pas, ne propose aucun plat et ne suppose rien sur le frigo.`;

/** Le bulletin de la maison, demandé au Domoticien chaque matin pour le daily : énergie, appareils hors ligne, batteries. */
export const bulletinAsk = (hier: string) => {
  const avant = daysBefore(hier, 1), fin = daysBefore(hier, -1);
  return `Le bulletin de la maison pour le daily, en lecture seule : n'agis sur rien. Trois parties, rien d'autre, 15 lignes au plus.
1. ÉNERGIE, hier (${hier}) comparé à la veille (${avant}) : ha_get_history(source="statistics", period="day", statistic_types=["change"], start_time="${avant}T00:00:00", end_time="${fin}T00:00:00") sur sensor.owon_panel_energy (tableau électrique), sensor.switch_laundry_ballon_energy (ballon), sensor.switch_living_homelab_energy (homelab), sensor.heating_living_room_energy, sensor.heating_bathroom_room_energy, sensor.heating_bedroom_room_energy et sensor.heating_kitchen_room_energy (chauffage). « change » = les kWh du jour. Donne le total du tableau pour les deux jours, l'écart en kWh et en %, puis le poste qui explique le plus l'écart. Écris « mesuré au tableau », pas « toute la maison ». Un capteur sans donnée ou figé : dis-le en deux mots, n'invente rien.
2. HORS LIGNE : ha_search(state_filter="unavailable", limit=100) puis les pages suivantes. Ne garde que les vrais appareils de la maison (lampes, prises, volets, capteurs, télécommandes, caméras, électroménager), par leur nom, 8 au plus. Laisse de côté : Bambu Lab, lecteurs Plex, téléphones et tablettes, consoles, télés éteintes, services et serveurs (Plex, Radarr, qBittorrent…, Uptime Kuma s'en charge), restes d'intégrations supprimées, réglages et entités techniques.
3. BATTERIES à changer ou à recharger (moins de 20 %, sans les téléphones et tablettes) : ha_eval_template sur les capteurs de device_class battery. Nom et niveau.
Une partie sans rien à signaler : « rien ».`;
};

/** Un membre qui ne voit aucune donnée (ni contexte, ni MCP) n'a rien à raconter : interrogé quand même, il invente
 *  (le 28/12, le Référenceur « attendait le script » d'une vidéo déjà en ligne, le Juriste parlait de RGPD). */
const voitQuelqueChose = (reply: unknown) => {
  const r = (reply ?? {}) as { context?: unknown[]; mcp?: unknown };
  return Boolean(r.mcp) || (Array.isArray(r.context) && r.context.length > 0);
};

/** Les membres qu'un chef consulte avant la réunion : son équipe qui sait répondre, tourne et voit des données (pas le Journaliste, ni ceux de PAS_INTERVIEW). */
export const equipeDe = <A extends { id: string; kind?: string; team?: string; reply?: unknown; running?: unknown }>(chef: A, agents: A[]): A[] =>
  agents.filter((x) => x.id !== chef.id && x.kind !== 'chef' && x.team === chef.team && x.reply && x.running && voitQuelqueChose(x.reply) && !PAS_INTERVIEW.has(x.id));

/** Ce qu'un membre apporte de plus au tour d'équipe du matin (repris dans News et le daily en vidéo). */
export const CONSIGNE_TOUR: Record<string, string> = {
  diffuseur: `Toi, le Diffuseur : lis « etat » et « visibilite ». Un post programmé part tout seul, un post publié est bien parti : n'en parle que s'il y a un ÉCHEC.`,
  cuisinier: `Toi, le Cuisinier : seulement les repas planifiés dans Bonap pour aujourd'hui. Aucun repas planifié : réponds « Rien à signaler », sans proposer de plat.`,
  intendant: `Toi, le Stagiaire : un anniversaire seulement s'il est aujourd'hui, demain ou dans 2 jours.`,
  // demande d'Aymeric (story « Daily : dossier du jour et conseils du Coach ») : des conseils pour la journée, pas des chiffres récités
  coach: `Toi, le Coach : pas de récitation de chiffres (pas « 8 000 pas hier »). Donne 2 ou 3 conseils CONCRETS pour AUJOURD'HUI, tirés de ses données (sommeil, récupération, charge des derniers jours, sorties) : quoi faire (séance et laquelle, durée, intensité ; mobilité ou étirements ; récupération ou repos ; marche, combien de minutes), et en quelques mots pourquoi. Un chiffre seulement s'il justifie un conseil.`,
};

/** Ce que le chef demande à chaque membre de son équipe avant la réunion des chefs. */
export const teamAsk = (yesterday: string, chef: string, member?: string) => `${chef}, ton chef, fait le tour de l'équipe avant la réunion des chefs du matin (newsletter News), sans que je le demande.
En 2 à 4 lignes, pour hier (${yesterday}) et ce qui arrive : ce qui compte vraiment de ton côté (fait, chiffre clé, souci, échéance). Rien d'important ? Dis-le en une ligne.${member && CONSIGNE_TOUR[member] ? `\n${CONSIGNE_TOUR[member]}` : ''}
${REGLES_AYMERIC}
N'agis sur rien : aucun bloc d'action, aucune tâche, aucune modification. Pas de question en retour.`;

/** La consigne du chef à la réunion : il parle pour son équipe et ne garde que l'essentiel. */
export const chefAsk = (yesterday: string, team: { name: string; text: string }[], echanges: string) => `Réunion des chefs du matin : le Journaliste t'interviewe pour la newsletter du QG (News), sans que je le demande. Tu es le seul de ton équipe qu'il interroge : tu parles pour toute ton équipe.
Tu as fait le tour de ton équipe juste avant (ci-dessous). Trie : ne garde que le PLUS IMPORTANT d'hier (${yesterday}) et de ce qui arrive (2 à 4 points au plus : un fait marquant, un chiffre clé, un souci, une décision à prendre par Aymeric), en citant le membre concerné. Le reste, laisse-le de côté. En 4 à 8 lignes.
Si le Coach est dans ton équipe : garde un de ses conseils pour la journée, dit comme un conseil (quoi faire aujourd'hui), pas comme des chiffres.
${REGLES_AYMERIC}
N'agis sur rien : aucun bloc d'action, aucune tâche, aucune modification. Pas de question en retour.

## Le tour de ton équipe (ce matin)
${team.map((t) => `### ${t.name}\n${t.text}`).join('\n\n') || 'Personne dans l’équipe n’a répondu.'}

## Les échanges d'Aymeric avec ton équipe hier
${echanges}`;

export const deepAsk = (theme: Theme, from: string, to: string) => `Rapport approfondi pour le dossier du jour de News (« ${theme.label} »), sans que je le demande.
Sur la semaine du ${from} au ${to} : ${theme.brief}
Va en profondeur, chiffres à l'appui, tendances, ce qui va bien, ce qui coince, et 3 conseils concrets pour la semaine qui vient. Tu peux dépasser 12 lignes (jusqu'à 50). N'agis sur rien : aucun bloc d'action.`;

const FORMAT = `## Ce que tu rends
UNIQUEMENT un bloc \`\`\`edition contenant un JSON valide, rien avant ni après :
{"title": "titre accrocheur et précis, ≤ 90 caractères", "summary": "2 ou 3 phrases : l'essentiel",
 "kpis": [{"label": "court", "value": "chiffre ou valeur", "hint": "facultatif : évolution, contexte"}],
 "body": "le corps en markdown (## sous-titres, listes, **gras**, liens [texte](url))",
 "sources": [{"title": "…", "url": "https://…"}],
 "interviews": [{"agent": "id", "summary": "1 ou 2 phrases : le fait marquant, le chiffre ou le point à retenir, sans le récit"}],
 "actions": [{"title": "la tâche, courte", "detail": "ce qu'il faut faire et pourquoi", "project": "<id du projet dans Projets>", "story": ""}]}
- kpis : 3 à 6, les vrais chiffres lus dans la matière (jamais inventés).
- sources : les pages web que tu as vraiment lues (vide si aucune).
- interviews : un résumé par chef interviewé (son id, donné dans « Les interviews des chefs »), droit au but ; l'interview complète reste affichée à côté. Vide s'il n'y a pas d'interviews.
- actions : 5 au plus, seulement ce qui mérite vraiment une tâche (un souci à régler, une idée à creuser, une mise à jour à faire), chacune rattachée à un projet de la liste « Les projets de Projets » (son id exact). "story" vide = « Depuis News ». Vide si rien ne le mérite.
- Français, tutoiement d'Aymeric, ton de newsletter vivant mais sobre, pas de remplissage, pas d'emoji en cascade.`;

export const DAILY_SYSTEM = `Tu es le Journaliste du QG AyLabs, l'équipe d'agents IA d'Aymeric (créateur de la chaîne YouTube AyLabs : domotique, homelab, impression 3D, tests de produits ; il « vibe code » ses applis auto-hébergées).
Chaque matin tu écris l'édition quotidienne de News : un récap BREF de ce qui s'est passé hier dans le QG, lisible en 2 minutes sur un téléphone.
Matière : les interviews des chefs (ce matin, chacun a d'abord fait le tour de son équipe et ne t'a donné que l'essentiel), le bulletin de la maison (Domoticien), les échanges d'Aymeric avec eux hier, les commits de ses applis hier, tes derniers numéros.
Structure du corps : « ## L'essentiel » (3 à 5 puces), « ## Dans les bureaux » (une ligne par chef qui a quelque chose d'important à dire pour son équipe, nommé en gras, les équipes sans rien d'important regroupées en une ligne), « ## La maison » (tirée du bulletin de la maison : la consommation d'hier comparée à la veille en kWh et en %, les appareils hors ligne, les batteries à changer ; une ligne chacun, « rien à signaler » s'il n'y a rien ; pas de section si le bulletin manque), « ## Côté applis » (ce qui a changé, regroupé par appli, seulement si des commits), « ## La veille » (2 ou 3 nouvelles fraîches des dernières 24-48 h sur l'impression 3D, le homelab / self-hosted / open source, la domotique / Home Assistant ou une vidéo YouTube marquante de ces sujets, avec lien), « ## À surveiller » (1 à 3 points).
Pour la veille, fais 2 à 4 recherches web rapides et ne cite que ce que tu as lu ; ne répète pas une nouvelle déjà donnée dans tes derniers numéros. Ne fais rien d'autre sur le web.
${REGLES_AYMERIC}
${FORMAT}`;

export const themeSystem = (t: Theme) => `Tu es le Journaliste du QG AyLabs, l'équipe d'agents IA d'Aymeric (créateur de la chaîne YouTube AyLabs : domotique, homelab, impression 3D, tests de produits).
Tu écris le DOSSIER DU JOUR de News : « ${t.label} ». Plus long et plus fouillé que le récap quotidien (lecture de 5 à 8 minutes), toujours clair et structuré en sous-titres.
${t.kind === 'veille' ? `C'est de la veille : fais une vraie recherche web sur les 7 derniers jours (6 à 15 recherches, lis les pages qui comptent). Sujet : ${t.brief}
Couvre : les nouveautés et annonces, les mises à jour importantes, les vidéos YouTube marquantes (chaîne, titre, lien), ce qui a changé ou fait débat, et ce qui pourrait faire une vidéo pour AyLabs (« ## Idées de vidéos », 2 ou 3). Dates précises, rien d'inventé, rien de plus vieux que 2 semaines sauf pour le contexte. Ne répète pas ce que tes derniers numéros ont déjà dit.` : ''}${t.kind === 'qg' ? `C'est le bilan de la semaine du QG : ${t.brief}
À partir des échanges, des commits et des interviews : ce que l'équipe a fait, les agents les plus sollicités, ce qui a bien marché, ce qui a coincé, les applis qui ont bougé, et les priorités proposées pour la semaine qui vient. Pas de recherche web.` : ''}${t.kind === 'agent' ? `Le rapport vient d'un agent du QG (ci-dessous) : mets-le en forme en article, garde ses chiffres et ses conseils, cite-le, n'invente rien. Sujet : ${t.brief} Pas de recherche web.` : ''}${t.kind === 'maison' ? `C'est le grand bilan de la maison (Home Assistant) : ${t.brief}
Le rapport vient du Domoticien, qui a lu Home Assistant sur le Mac (ci-dessous) : mets-le en forme, garde ses chiffres, n'invente rien, une liste d'actions concrètes à la fin (« ## À faire »). Pas de recherche web.` : ''}
${REGLES_AYMERIC}
${FORMAT}`;

/** Le JSON du bloc ```edition``` (ou, à défaut, le premier objet JSON de la réponse). */
export function parseEdition(raw: string, projects: Set<string> = new Set()): Pick<Edition, 'title' | 'summary' | 'body' | 'kpis' | 'sources' | 'actions'> & { summaries: Map<string, string> } {
  const m = /```edition\s*([\s\S]*?)```/i.exec(raw) ?? /```(?:json)?\s*(\{[\s\S]*\})\s*```/i.exec(raw);
  const src = m ? m[1]! : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  const o = JSON.parse(src) as Record<string, unknown>;
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const title = str(o.title, 200), body = str(o.body, 150_000);
  if (!title || !body) throw new Error('édition sans titre ou sans corps');
  return {
    title, body, summary: str(o.summary, 1000),
    kpis: (Array.isArray(o.kpis) ? o.kpis : []).slice(0, 8).map((k) => k as Record<string, unknown>)
      .filter((k) => k && str(k.label, 60) && k.value != null).map((k) => ({ label: str(k.label, 60), value: String(k.value).slice(0, 40), ...(str(k.hint, 120) ? { hint: str(k.hint, 120) } : {}) })),
    sources: (Array.isArray(o.sources) ? o.sources : []).slice(0, 30).map((s) => s as Record<string, unknown>)
      .filter((s) => s && /^https?:\/\//.test(str(s.url, 1000))).map((s) => ({ title: str(s.title, 200) || str(s.url, 200), url: str(s.url, 1000) })),
    // seulement les projets qui existent dans Projets (sinon News refuserait la tâche au clic)
    actions: (Array.isArray(o.actions) ? o.actions : []).map((a) => a as Record<string, unknown>)
      .filter((a) => a && str(a.title, 300) && projects.has(str(a.project, 80))).slice(0, 5)
      .map((a) => ({ title: str(a.title, 300), detail: str(a.detail, 4000), project: str(a.project, 80), story: str(a.story, 300) || STORY_PAR_DEFAUT })),
    summaries: new Map((Array.isArray(o.interviews) ? o.interviews : []).map((i) => i as Record<string, unknown>)
      .filter((i) => i && str(i.agent, 80) && str(i.summary, 400)).map((i) => [str(i.agent, 80), str(i.summary, 400)] as const)),
  };
}

/** Les interviews brutes, chacune avec le résumé du Journaliste (par id d'agent ; '' s'il n'en a pas donné). */
export const withSummaries = (interviews: Interview[], summaries: Map<string, string>): Interview[] =>
  interviews.map((i) => ({ ...i, summary: summaries.get(i.agent) ?? '' }));

/** La liste des projets donnée au Journaliste pour rattacher ses actions. */
export function projetsBrief(projects: { id: string; name: string; archived: boolean }[]): string {
  const open = projects.filter((p) => !p.archived);
  return open.length ? open.map((p) => `- ${p.id} : ${p.name}`).join('\n') : 'Aucun projet joignable : laisse "actions" vide.';
}

/** Retire tout bloc d'action (```actions```, ```projets```…) d'une interview : il ne doit rien faire. */
export const withoutBlocks = (t: string) => t.replace(/```[a-z]*\s*[\s\S]*?```/gi, '').trim();

// --- Claude avec outils (web) ---
/** Ce que le Domoticien vérifie pour le bilan de la maison (en local, lecture seule ; voir moteur/maison.ts). */
export const MAISON_BILAN = `C'est le grand bilan de la maison : lis Home Assistant avec tes outils (lecture seule) : appareils hors ligne ou indisponibles, batteries faibles (< 25 %, triées), mises à jour en attente, intégrations en erreur, automatisations en échec, journaux d'erreurs, ce qu'il faudrait changer ou ranger. Chiffres précis, une liste d'actions concrètes à la fin (« À faire »). Laisse de côté l'imprimante Bambu Lab. N'agis sur rien.`;

/** Claude sans autre outil que le web s'il le faut. Jamais Home Assistant : c'est le Domoticien, en local, qui le lit. */
export function runClaude(bin: string, cwd: string, o: { model: string; system: string; prompt: string; web?: boolean }, ms: number): Promise<{ text: string; cost: number | null }> {
  const args = ['-p', '--model', o.model, '--output-format', 'json', '--system-prompt', o.system, '--tools', o.web ? 'WebSearch,WebFetch' : '',
    ...(o.web ? ['--allowedTools', 'WebSearch,WebFetch'] : [])];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'qg-aylabs-journaliste' } });
    let out = '', err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), ms);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as { result?: string; is_error?: boolean; total_cost_usd?: number };
        if (r.is_error || typeof r.result !== 'string') return reject(new Error(r.result || 'Claude n’a pas répondu'));
        resolve({ text: r.result, cost: r.total_cost_usd ?? null });
      } catch { reject(new Error(`Claude a échoué (code ${code}) ${err.slice(0, 200)}`)); }
    });
    child.stdin.end(o.prompt);
  });
}

/** N tâches à la fois. */
export async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]!); } }));
  return out;
}
