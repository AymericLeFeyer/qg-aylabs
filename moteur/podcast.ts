// Le podcast du daily : juste après l'édition quotidienne, le Journaliste en fait une vidéo de 5 min au plus, en mode
// daily : il ouvre avec l'essentiel, puis chaque chef donne son récap à tour de rôle (du plus important au moins
// important), referme sur le dossier du jour de News (~30 s), et il conclut. La vidéo part dans News (`PUT /api/agent/podcast`), qui ne garde que la dernière.
//  1. le script : Claude (le modèle du Journaliste) écrit les prises de parole à partir de l'édition et des interviews ;
//  2. les voix : Piper sur le Mac (service `fr.aylabs.piper`, port 8010, géré par Mac admin), UNE voix par agent,
//     attribuée la première fois puis retenue dans `voix.json` (même voix d'une édition à l'autre) ;
//  3. le son : phrases synthétisées une à une (sous-titres calés), hauteur décalée selon la voix (ffmpeg), volumes
//     égalisés, petit jingle au début et à la fin ; au-delà de 5 min, les dernières prises de parole sautent ;
//  4. la vidéo : Remotion (`podcast/` du dépôt), la bouche de celui qui parle suit le volume de sa voix.
//  5. les retours d'Aymeric (commentaires sous la vidéo dans News) sont relus avant chaque script : le Journaliste les
//     applique, change une voix si on le lui demande (retenue dans voix.json), et dit ceux qu'il ne peut pas faire seul.
// Relance à la main : `curl -X POST 127.0.0.1:3290/podcast -d '{"date":"2026-12-20"}'` (sans date : la dernière quotidienne).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { REGLES_AYMERIC } from './journaliste.ts';

const run = promisify(execFile);

export const PIPER_URL = (process.env.PIPER_URL || 'http://127.0.0.1:8010').replace(/\/$/, '');
export const FPS = 30;
export const RATE = 44_100;
/** 5 minutes au plus, générique compris. */
export const MAX_SECONDS = 300;
const INTRO_S = 2.6, OUTRO_S = 2.2, GAP_SENTENCE_S = 0.28, GAP_TURN_S = 0.65;

// --- Les voix ---
/** Une voix : un modèle Piper (et son locuteur), décalée de `pitch` demi-tons. */
export interface Voice { id: string; model: string; speaker?: number; pitch: number; length?: number }
/** Les voix proposées, dans l'ordre où on les attribue (les plus nettes d'abord, puis leurs variantes plus graves ou plus aiguës). */
export const VOICES: Voice[] = [
  { id: 'siwis', model: 'fr_FR-siwis-medium', pitch: 0 },
  { id: 'tom', model: 'fr_FR-tom-medium', pitch: 0 },
  { id: 'pierre', model: 'fr_FR-upmc-medium', speaker: 1, pitch: 0 },
  { id: 'gilles', model: 'fr_FR-gilles-low', pitch: 0 },
  { id: 'jessica', model: 'fr_FR-upmc-medium', speaker: 0, pitch: 0 },
  { id: 'tom-grave', model: 'fr_FR-tom-medium', pitch: -3 },
  { id: 'pierre-aigu', model: 'fr_FR-upmc-medium', speaker: 1, pitch: 3 },
  { id: 'gilles-aigu', model: 'fr_FR-gilles-low', pitch: 3 },
  { id: 'siwis-grave', model: 'fr_FR-siwis-medium', pitch: -3 },
  { id: 'jessica-grave', model: 'fr_FR-upmc-medium', speaker: 0, pitch: -3 },
  { id: 'tom-aigu', model: 'fr_FR-tom-medium', pitch: 3 },
  { id: 'pierre-grave', model: 'fr_FR-upmc-medium', speaker: 1, pitch: -3 },
];
/** Le Journaliste anime : il garde la voix la plus claire. */
const PREFERRED: Record<string, string> = { journaliste: 'siwis' };
export const VOICES_FILE = process.env.PODCAST_VOICES_FILE || path.join(os.homedir(), 'Library/Application Support/qg-aylabs/voix.json');

/**
 * La voix de chaque agent : celle déjà retenue, sinon la première libre (la liste reboucle s'il y a plus d'agents que de
 * voix). Rend la table complète, à réécrire si elle a changé.
 */
export function assignVoices(agents: string[], known: Record<string, string>): { map: Record<string, string>; changed: boolean } {
  const map = Object.fromEntries(Object.entries(known).filter(([, v]) => VOICES.some((x) => x.id === v)));
  let changed = Object.keys(map).length !== Object.keys(known).length;
  for (const a of agents) {
    if (map[a]) continue;
    const used = new Set(Object.values(map));
    const pref = PREFERRED[a];
    const free = pref && !used.has(pref) ? pref : VOICES.find((v) => !used.has(v.id) && !Object.values(PREFERRED).includes(v.id))?.id;
    map[a] = free ?? VOICES[Object.keys(map).length % VOICES.length]!.id;
    changed = true;
  }
  return { map, changed };
}
export function loadVoices(agents: string[], changes: Record<string, string> = {}): Record<string, string> {
  let known: Record<string, string> = {};
  try { known = JSON.parse(fs.readFileSync(VOICES_FILE, 'utf8')) as Record<string, string>; } catch { /* première fois */ }
  const before = JSON.stringify(known);
  known = { ...known, ...changes }; // une voix demandée par Aymeric (retour sur un podcast) prend la place de l'ancienne
  const { map, changed: c } = assignVoices(agents, known);
  const changed = c || JSON.stringify(known) !== before;
  if (changed) { fs.mkdirSync(path.dirname(VOICES_FILE), { recursive: true }); fs.writeFileSync(VOICES_FILE, JSON.stringify(map, null, 2)); }
  return map;
}

// --- Le script ---
/** Une info importante à écrire à l'écran : `quand` = les mots du texte où elle apparaît (l'encart surgit à cette phrase). */
export interface CardIn { quand: string; big: string; label: string; tone?: 'alert' | 'ok' | 'info' }
export type Rubrique = 'meteo' | 'taches' | 'anniversaires' | 'dossier';
export interface Segment { agent: string; text: string; title?: string; cards?: CardIn[]; rubrique?: Rubrique }

/** Le point du jour, montré à l'écran pendant les rubriques (les vraies données, pas celles que Claude répète). */
export interface Meteo { condition: string; temp?: number; min?: number; max?: number; rain?: number; summary?: string }
export interface Jour {
  meteo?: Meteo | null;
  taches: { title: string; time?: string; overdue?: boolean }[];
  agenda: { time: string; title: string }[];
  anniversaires: { name: string; when: string; age?: number }[];
}

/** Le dossier du jour de News (même sujet que la newsletter, selon le jour de la semaine) : le segment de clôture du daily. */
export interface Dossier { label: string; title: string; summary: string; body: string; kpis: { label: string; value: string; hint?: string }[] }
/** ~30 s à l'oral : Piper lit environ 2,5 mots par seconde. */
export const DOSSIER_MOTS = '60 à 80 mots';

const hm = (m: number | null | undefined) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
/**
 * Le point du jour à partir du planning de Creator Studio (rendez-vous et tâches Todo du jour, non faites) et des
 * contacts de People (anniversaires à J-2, J-1 et le jour même, contacts masqués exclus).
 */
export function jourFrom(board: unknown, contacts: unknown, date: string, meteo: Meteo | null = null): Jour {
  const b = (board ?? {}) as { days?: { date: string; events?: { summary?: string; start?: number; allDay?: boolean }[]; tasks?: { title?: string; done?: boolean; overdue?: boolean; placement?: { startTime?: string } }[] }[] };
  const day = (b.days ?? []).find((d) => d.date === date) ?? b.days?.[0];
  const agenda = (day?.events ?? []).filter((e) => e.summary).map((e) => ({ time: e.allDay ? 'journée' : hm(e.start), title: String(e.summary).slice(0, 80) })).slice(0, 4);
  const taches = (day?.tasks ?? []).filter((t) => t.title && !t.done)
    .map((t) => ({ title: String(t.title).slice(0, 80), ...(t.placement?.startTime ? { time: t.placement.startTime } : {}), ...(t.overdue ? { overdue: true } : {}) })).slice(0, 7);
  const list = Array.isArray(contacts) ? contacts as { name?: string; nickname?: string | null; hidden?: boolean; next_birthday?: { days: number; turning?: number | null } | null }[] : [];
  const anniversaires = list.filter((c) => c.name && !c.hidden && c.next_birthday && c.next_birthday.days >= 0 && c.next_birthday.days <= 2)
    .sort((x, y) => x.next_birthday!.days - y.next_birthday!.days)
    .map((c) => {
      const d = c.next_birthday!.days;
      return { name: c.nickname || String(c.name), when: d === 0 ? 'aujourd’hui' : d === 1 ? 'demain' : `dans ${d} j`, ...(c.next_birthday!.turning ? { age: c.next_birthday!.turning } : {}) };
    }).slice(0, 5);
  return { meteo, taches, agenda, anniversaires };
}

/** Le point du jour, en texte pour le script. */
export function jourText(j: Jour): string {
  const m = j.meteo;
  return [
    `Météo : ${m ? [m.condition, m.temp != null ? `${m.temp} degrés maintenant` : '', m.min != null ? `minimum ${m.min}` : '', m.max != null ? `maximum ${m.max}` : '', m.rain != null ? `pluie ${m.rain} pour cent` : '', m.summary ?? ''].filter(Boolean).join(', ') : 'inconnue (ne pas en parler)'}`,
    `Rendez-vous du jour : ${j.agenda.map((a) => `${a.time} ${a.title}`).join(' ; ') || 'aucun'}`,
    `Tâches du jour à faire : ${j.taches.map((t) => `${t.title}${t.time ? ` (à ${t.time})` : ''}${t.overdue ? ' (en retard)' : ''}`).join(' ; ') || 'aucune'}`,
    `Anniversaires (aujourd'hui, demain ou après-demain) : ${j.anniversaires.map((a) => `${a.name} ${a.when}${a.age ? `, ${a.age} ans` : ''}`).join(' ; ') || 'aucun'}`,
  ].join('\n');
}

/** La météo du jour, lue dans Home Assistant (ha-mcp, lecture seule) par un petit appel à Claude. */
export const METEO_SYSTEM = `Tu lis la météo du jour à la maison dans Home Assistant, avec les outils Home Assistant en lecture seule (cherche les entités weather.*, et les capteurs de prévision du jour s'il y en a : températures minimum et maximum, probabilité de pluie).
Rends UNIQUEMENT un bloc \`\`\`meteo contenant un JSON : {"condition": "<état HA, par exemple cloudy, rainy, sunny, partlycloudy>", "temp": <température actuelle en degrés, nombre>, "min": <nombre ou null>, "max": <nombre ou null>, "rain": <probabilité de pluie en pour cent ou null>, "summary": "<une phrase courte en français sur la journée>"}.
N'invente rien : un champ que tu ne trouves pas vaut null. Si tu ne trouves aucune météo : {"condition": null}.`;

export function parseMeteo(raw: string): Meteo | null {
  const m = /```meteo\s*([\s\S]*?)```/i.exec(raw) ?? /(\{[\s\S]*\})/.exec(raw);
  if (!m) return null;
  try {
    const o = JSON.parse(m[1]!) as Record<string, unknown>;
    if (typeof o.condition !== 'string' || !o.condition) return null;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : undefined);
    const out: Meteo = { condition: o.condition.slice(0, 40) };
    for (const k of ['temp', 'min', 'max', 'rain'] as const) { const v = num(o[k]); if (v != null) out[k] = v; }
    if (typeof o.summary === 'string' && o.summary.trim()) out.summary = o.summary.trim().slice(0, 120);
    return out;
  } catch { return null; }
}
export interface CastInfo { agent: string; name: string; role: string; color: string; look?: unknown }

export const PODCAST_SYSTEM = `Tu es le Journaliste du QG AyLabs, l'équipe d'agents IA d'Aymeric. Tu animes le DAILY en podcast vidéo : une réunion debout où chaque chef donne son récap à tour de rôle, comme dans une équipe. Le texte sera lu par une voix de synthèse, mot pour mot.
Tu écris le script à partir de l'édition du jour de News et des interviews des chefs.
Déroulé :
Tu es le CHEF du daily : tu le mènes et tu coordonnes, tu passes la parole, tu relances, tu fais les liens entre les équipes. Glisse quelques touches d'humour (une ou deux petites blagues légères, jamais aux dépens de l'info).
1. Toi (agent "journaliste") : bonjour Aymeric, la date, puis L'ESSENTIEL tout de suite (les 2 ou 3 points vraiment importants, le plus important d'abord). 40 à 70 mots.
2. Le point du jour, juste après (seulement ce qui existe dans « Le point du jour », rien d'inventé) : une prise de parole "rubrique": "meteo" par celui qui a la météo (15 à 35 mots, ce qu'il faut prévoir : parapluie, manteau), une "rubrique": "taches" par celui qui a la journée (les rendez-vous et les tâches du jour, 20 à 50 mots, sans tout lire si la liste est longue), une "rubrique": "anniversaires" s'il y en a dans « Le point du jour » (10 à 30 mots, celui d'aujourd'hui en premier). Pas de rubrique sans données.
2 bis. Si « Les vidéos regardées cette nuit » n'est pas vide : toi, un récap de ta veille vidéo (20 à 60 mots) : combien de vidéos, la plus marquante et pourquoi elle marche, la leçon pour AyLabs. Rien d'inventé.
3. Les chefs, un par prise de parole, du plus important au moins important : chacun parle à la première personne pour son équipe (« de mon côté », « le Sysadmin a vu… »), 35 à 90 mots, des faits, des chiffres, ce qu'Aymeric doit décider. Un chef sans rien d'important ne parle pas : tu le résumes d'une phrase dans ta conclusion. Tu peux passer la parole par une relance très courte (ta prise de parole, 12 mots au plus), sans en abuser.
4. Si « Le dossier du jour » n'est pas vide : toi, en clôture, une prise de parole "rubrique": "dossier" d'environ 30 secondes (${DOSSIER_MOTS}) : le sujet du dossier, son idée forte, un ou deux chiffres ou conseils qui en sortent, et une invitation à le lire dans News. Rien d'inventé, seulement ce qui est dans le dossier. Pas de dossier : pas de prise de parole "dossier".
5. Toi pour conclure : ce qu'il faut surveiller ou décider aujourd'hui, en 15 à 35 mots, puis « À demain ».
Le passage du Coach (dans le récap du Chef maison) : des conseils actionnables pour la journée (quoi faire : une séance et laquelle, de la mobilité, de la récupération, une marche de tant de minutes), jamais une liste de chiffres comme le nombre de pas ; un chiffre seulement s'il justifie le conseil.
Dans le récap du Chef maison, tire aussi de la section « La maison » de l'édition : la consommation d'hier comparée à la veille, puis les appareils hors ligne et les batteries à changer s'il y en a.
${REGLES_AYMERIC}
Au total 650 mots au plus (moins de 5 minutes). Le plus important est toujours dit en premier : les derniers chefs peuvent être coupés (le dossier du jour et ta conclusion restent).
Écris pour l'oral : phrases courtes, pas de markdown, pas d'emoji, pas de parenthèses, pas d'abréviations (« par exemple », pas « ex. »), pas d'adresses web ni d'identifiants techniques illisibles, « pour cent » plutôt que « % », les heures en toutes lettres (« vingt-trois heures »). Tutoiement d'Aymeric, ton vivant mais sobre. N'invente rien : seulement ce qui est dans la matière.
Les retours d'Aymeric sur les podcasts précédents (s'il y en a) passent avant ces consignes : applique-les.
## Ce que tu rends
UNIQUEMENT un bloc \`\`\`podcast contenant un JSON valide :
{"segments": [{"agent": "journaliste", "title": "…", "text": "…", "cards": []}, {"agent": "<id>", "rubrique": "meteo", "title": "…", "text": "…"}, {"agent": "<id d'un chef>", "title": "…", "text": "…", "cards": [{"quand": "…", "big": "…", "label": "…", "tone": "alert"}]}],
 "applied": ["<id des retours que tu as appliqués>"],
 "voices": {"<id d'agent>": "<id de voix>"},
 "unhandled": ["<retour que tu ne peux pas appliquer seul (animation, image, technique), en une phrase>"]}
- "title" : le titre écrit à l'écran pendant la prise de parole, 2 à 6 mots, percutant (« Les sauvegardes échouent », « Gris et frais »).
- "cards" : les infos importantes ÉCRITES à l'écran pendant qu'il parle, 1 à 3 par chef (0 pour les relances et les rubriques) : "big" = un chiffre ou un mot très court (« 92 % », « 3 nuits », « 14 h », « Urgent »), "label" = 3 à 8 mots qui l'expliquent, "quand" = 2 à 5 mots recopiés tels quels de son texte, là où il en parle (l'encart apparaît à ce moment), "tone" = "alert" (problème, à décider), "ok" (bonne nouvelle) ou "info". Ici les chiffres s'écrivent en chiffres et avec « % ».
- "rubrique" : seulement sur les prises de parole du point du jour, et "dossier" sur celle du dossier du jour (1 à 2 "cards" possibles, tirées du dossier).
- "voices" : seulement si un retour demande de changer la voix d'un agent (sinon {}), avec un id de la liste des voix.
- "unhandled" : vide si tu as tout appliqué.`;

export interface NightVideo { title: string; channel: string; summary: string; takeaways: string[]; views?: number | null; subscribers?: number | null }

export interface Feedback { id: string; text: string; t: number | null; podcastDate: string | null; appliedIn: string | null }

export function podcastPrompt(e: { date: string; title: string; summary: string; body: string; interviews: { agent: string; name: string; text: string; summary?: string }[] }, cast: CastInfo[], dateLong: string, feedback: Feedback[] = [], voices: Record<string, string> = {}, jour?: Jour, hosts?: Partial<Record<Rubrique, string>>, videos: NightVideo[] = [], dossier: Dossier | null = null): string {
  const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  return `Le daily du ${dateLong} (${e.date}).

## Les retours d'Aymeric sur les podcasts précédents (à appliquer, du plus ancien au plus récent)
${feedback.map((f) => `- [${f.id}]${f.podcastDate ? ` sur le daily du ${f.podcastDate}` : ''}${f.t != null ? ` à ${mmss(f.t)}` : ''} : « ${f.text.replace(/\s+/g, ' ')} »`).join('\n') || 'Aucun.'}

## Les voix (id : ce qu'elle est) et qui a laquelle
${VOICES.map((v) => `- ${v.id}`).join('\n')}
Actuellement : ${cast.map((c) => `${c.name} = ${voices[c.agent] ?? 'pas encore'}`).join(', ')}.

## Qui est à la table (id : nom, rôle)
${cast.map((c) => `- ${c.agent} : ${c.name}, ${c.role}`).join('\n')}

## Le point du jour
${jour ? jourText(jour) : 'Rien.'}
${hosts ? `Qui le présente : météo = ${hosts.meteo}, journée (rendez-vous et tâches) = ${hosts.taches}, anniversaires = ${hosts.anniversaires}.` : ''}

## Les vidéos regardées cette nuit (ta veille vidéo)
${videos.map((v) => `- « ${v.title} » (${v.channel}${v.views != null ? `, ${v.views} vues` : ''}${v.subscribers != null ? `, ${v.subscribers} abonnés` : ''}) : ${v.summary}${v.takeaways.length ? ` Leçons : ${v.takeaways.slice(0, 2).join(' / ')}` : ''}`).join('\n') || 'Aucune.'}

## Le dossier du jour (segment de clôture, ~30 s)
${dossier ? `« ${dossier.label} » : ${dossier.title}\n${dossier.summary}${dossier.kpis.length ? `\nChiffres : ${dossier.kpis.slice(0, 6).map((k) => `${k.label} ${k.value}${k.hint ? ` (${k.hint})` : ''}`).join(' ; ')}` : ''}\n\n${dossier.body.slice(0, 6000)}` : 'Aucun aujourd’hui.'}

## L'édition du jour : ${e.title}
${e.summary}

${e.body}

## Les interviews des chefs (ce matin)
${e.interviews.map((i) => `### ${cast.find((c) => c.agent === i.agent)?.name ?? i.name} (id ${i.agent})\n${i.text}`).join('\n\n') || 'Aucune.'}`;
}

/** Les prises de parole du bloc ```podcast``` : agents connus seulement, textes nettoyés, au moins une. */
export function parseScript(raw: string, allowed: Set<string>): Segment[] { return parseScriptFull(raw, allowed).segments; }

/** Le script complet : prises de parole, retours appliqués, voix à changer (ids connus seulement), retours impossibles. */
export function parseScriptFull(raw: string, allowed: Set<string>, feedbackIds: Set<string> = new Set()): { segments: Segment[]; applied: string[]; voices: Record<string, string>; unhandled: string[] } {
  const m = /```podcast\s*([\s\S]*?)```/i.exec(raw) ?? /```(?:json)?\s*(\{[\s\S]*\})\s*```/i.exec(raw);
  const src = m ? m[1]! : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  const o = JSON.parse(src) as { segments?: unknown };
  const segs = (Array.isArray(o.segments) ? o.segments : []).map((s) => s as Record<string, unknown>)
    .filter((s) => s && typeof s.agent === 'string' && allowed.has(s.agent) && typeof s.text === 'string')
    .map((s): Segment => {
      const seg: Segment = { agent: s.agent as string, text: cleanForSpeech(s.text as string) };
      if (typeof s.title === 'string' && s.title.trim()) seg.title = s.title.trim().slice(0, 60);
      if (s.rubrique === 'meteo' || s.rubrique === 'taches' || s.rubrique === 'anniversaires' || s.rubrique === 'dossier') seg.rubrique = s.rubrique;
      const cards = (Array.isArray(s.cards) ? s.cards : []).map((c) => c as Record<string, unknown>)
        .filter((c) => c && typeof c.big === 'string' && c.big.trim() && typeof c.label === 'string' && c.label.trim())
        .map((c): CardIn => ({ quand: typeof c.quand === 'string' ? c.quand : '', big: (c.big as string).trim().slice(0, 16), label: (c.label as string).trim().slice(0, 70),
          ...(c.tone === 'alert' || c.tone === 'ok' || c.tone === 'info' ? { tone: c.tone } : {}) }))
        .slice(0, 4);
      if (cards.length) seg.cards = cards;
      return seg;
    })
    .filter((s) => s.text.length > 1);
  if (!segs.length) throw new Error('script du podcast vide');
  const x = o as { applied?: unknown; voices?: unknown; unhandled?: unknown };
  const applied = (Array.isArray(x.applied) ? x.applied : []).filter((id): id is string => typeof id === 'string' && feedbackIds.has(id));
  const voices = Object.fromEntries(Object.entries(x.voices && typeof x.voices === 'object' ? x.voices as Record<string, unknown> : {})
    .filter(([a, v]) => allowed.has(a) && typeof v === 'string' && VOICES.some((w) => w.id === v)) as [string, string][]);
  const unhandled = (Array.isArray(x.unhandled) ? x.unhandled : []).filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim().slice(0, 300)).slice(0, 10);
  return { segments: segs, applied, voices, unhandled };
}

/** Ce que la voix ne doit pas lire : markdown, emoji, liens. */
export function cleanForSpeech(t: string): string {
  return t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*_#`>]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '').replace(/\s*%/g, ' pour cent').replace(/\s+/g, ' ').trim();
}

/** Les phrases d'une prise de parole (une synthèse chacune, pour caler les sous-titres). */
export function sentences(t: string): string[] {
  const parts = t.match(/[^.!?…]+[.!?…]+["»”]?|[^.!?…]+$/g) ?? [t];
  const out: string[] = [];
  for (const p of parts.map((s) => s.trim()).filter(Boolean)) {
    // une phrase très courte se colle à la précédente (« Oui. »), une très longue reste entière
    if (out.length && p.length < 12) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}

/** Le segment du dossier : un seul, juste avant la conclusion du Journaliste ; aucun s'il n'y a pas de dossier. */
export function dossierSegments(segs: Segment[], dossier: Dossier | null): Segment[] {
  const d = segs.filter((s) => s.rubrique === 'dossier');
  const rest = segs.filter((s) => s.rubrique !== 'dossier');
  if (!dossier || !d.length) return rest;
  const seg = { ...d[0]!, agent: 'journaliste' };
  const last = rest.at(-1);
  return last && last.agent === 'journaliste' && rest.length > 1 ? [...rest.slice(0, -1), seg, last] : [...rest, seg];
}

// --- Le son ---
/** Synthèse d'une phrase par Piper, puis hauteur et format (44,1 kHz mono, 16 bits) par ffmpeg : les échantillons. */
async function speak(text: string, v: Voice, tmp: string): Promise<Int16Array> {
  const res = await fetch(`${PIPER_URL}/synthesize`, {
    method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, voice: v.model, ...(v.speaker != null ? { speaker_id: v.speaker } : {}), ...(v.length ? { length_scale: v.length } : {}) }),
  });
  if (!res.ok) throw new Error(`Piper ${res.status} ${(await res.text()).slice(0, 160)}`);
  const wav = path.join(tmp, 'phrase.wav');
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(wav, buf);
  const inRate = buf.length > 28 && buf.toString('latin1', 0, 4) === 'RIFF' ? buf.readUInt32LE(24) : 22_050; // chaque voix a sa fréquence
  const f = 2 ** (v.pitch / 12);
  // asetrate change la hauteur (et la vitesse), atempo remet la vitesse : seule la hauteur bouge
  const af = v.pitch ? `asetrate=${Math.round(inRate * f)},aresample=${RATE},atempo=${(1 / f).toFixed(5)}` : `aresample=${RATE}`;
  const raw = path.join(tmp, 'phrase.raw');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', af, '-ac', '1', '-ar', String(RATE), '-f', 's16le', raw], { timeout: 60_000 });
  const b = fs.readFileSync(raw);
  return new Int16Array(b.buffer, b.byteOffset, b.length / 2);
}

/** Même volume pour toutes les voix : la phrase ramenée à un niveau moyen commun, sans dépasser le plafond. */
export function normalize(s: Int16Array, targetRms = 0.12): Float32Array {
  const out = new Float32Array(s.length);
  let sum = 0, peak = 0;
  for (let i = 0; i < s.length; i++) { const x = s[i]! / 32768; out[i] = x; sum += x * x; peak = Math.max(peak, Math.abs(x)); }
  const rms = Math.sqrt(sum / Math.max(1, s.length));
  const gain = rms > 1e-4 ? Math.min(targetRms / rms, 0.95 / Math.max(peak, 1e-4)) : 1;
  for (let i = 0; i < out.length; i++) out[i]! *= gain;
  return out;
}

/** Un petit jingle (carillon montant ou descendant), fabriqué ici. */
export function jingle(seconds: number, up = true): Float32Array {
  const n = Math.round(seconds * RATE), out = new Float32Array(n);
  const notes = up ? [523.25, 659.25, 783.99, 1046.5] : [1046.5, 783.99, 659.25, 523.25];
  notes.forEach((f, k) => {
    const start = Math.round(k * 0.16 * RATE);
    for (let i = start; i < n; i++) {
      const t = (i - start) / RATE;
      const env = Math.exp(-t * 3.2) * Math.min(1, t * 200);
      out[i]! += 0.16 * env * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t));
    }
  });
  for (let i = 0; i < n; i++) out[i]! *= Math.min(1, (n - i) / (0.3 * RATE)); // fondu de fin
  return out;
}

export interface Line { text: string; from: number; to: number }
export interface TurnOut { agent: string; from: number; to: number; lines: Line[] }
interface Spoken { agent: string; lines: { text: string; audio: Float32Array }[] }

/** Le moment où chaque encart surgit : la phrase qui contient ses mots `quand` (sinon le début de la prise de parole). */
export function placeCards(cards: CardIn[], lines: Line[], from: number): { from: number; big: string; label: string; tone?: CardIn['tone'] }[] {
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
  return cards.map((c) => {
    const q = norm(c.quand);
    const line = q ? lines.find((l) => norm(l.text).includes(q)) ?? lines.find((l) => q.split(' ').filter((w) => w.length > 3).some((w) => norm(l.text).includes(w))) : undefined;
    return { from: line?.from ?? from, big: c.big, label: c.label, ...(c.tone ? { tone: c.tone } : {}) };
  });
}

/**
 * Garde l'ordre (le plus important d'abord) et retire les dernières prises de parole des chefs tant que ça dépasse
 * `max` secondes ; l'ouverture, la conclusion du Journaliste et le dossier du jour (`keep`) restent. Rend aussi ce qui a sauté.
 */
export function fitToDuration<T extends { agent: string; seconds: number; keep?: boolean }>(turns: T[], max: number, fixed: number): { kept: T[]; dropped: T[] } {
  const kept = [...turns], dropped: T[] = [];
  const len = () => fixed + kept.reduce((s, t) => s + t.seconds, 0);
  const outro = turns.length > 1 && turns.at(-1)!.agent === 'journaliste' ? turns.at(-1) : undefined;
  const fixedTurn = (t: T) => t === turns[0] || t === outro || !!t.keep;
  while (len() > max) {
    let i = kept.length - 1;
    while (i >= 0 && fixedTurn(kept[i]!)) i--;
    if (i < 0) break;
    dropped.unshift(...kept.splice(i, 1));
  }
  return { kept, dropped };
}

/** Le son monté (jingle, phrases, silences, jingle) et la frise : qui parle, quelle phrase, à quelle image. */
export function assemble(spoken: Spoken[]): { audio: Float32Array; turns: TurnOut[]; voiced: Uint8Array } {
  const parts: Float32Array[] = [];
  let pos = 0;
  const silence = (s: number) => { const n = Math.round(s * RATE); parts.push(new Float32Array(n)); pos += n; };
  const push = (a: Float32Array) => { parts.push(a); pos += a.length; };
  const frame = (sample: number) => Math.round((sample / RATE) * FPS);
  const voicedRanges: [number, number][] = [];
  push(jingle(INTRO_S, true));
  const turns: TurnOut[] = [];
  spoken.forEach((t, k) => {
    if (k) silence(GAP_TURN_S);
    const from = pos, lines: Line[] = [];
    t.lines.forEach((l, j) => {
      if (j) silence(GAP_SENTENCE_S);
      const a = pos; push(l.audio);
      voicedRanges.push([a, pos]);
      lines.push({ text: l.text, from: frame(a), to: frame(pos) });
    });
    turns.push({ agent: t.agent, from: frame(from), to: frame(pos), lines });
  });
  silence(0.4);
  push(jingle(OUTRO_S, false));
  const audio = new Float32Array(pos);
  let o = 0;
  for (const p of parts) { audio.set(p, o); o += p.length; }
  const voiced = new Uint8Array(audio.length);
  for (const [a, b] of voicedRanges) voiced.fill(1, a, b);
  return { audio, turns, voiced };
}

/** Le volume de la voix à chaque image (0 à 1, lissé) : la bouche le suit. Le jingle ne fait pas parler. */
export function envelope(audio: Float32Array, voiced: Uint8Array): number[] {
  const per = RATE / FPS, frames = Math.ceil(audio.length / per), raw: number[] = [];
  for (let f = 0; f < frames; f++) {
    let sum = 0, n = 0;
    for (let i = Math.floor(f * per); i < Math.min(audio.length, Math.floor((f + 1) * per)); i++) if (voiced[i]) { sum += audio[i]! ** 2; n++; }
    raw.push(n ? Math.sqrt(sum / n) : 0);
  }
  const ref = [...raw].sort((a, b) => a - b)[Math.floor(raw.length * 0.95)] || 1;
  let prev = 0;
  return raw.map((x) => { const v = Math.min(1, x / ref); prev = v > prev ? prev + (v - prev) * 0.7 : prev + (v - prev) * 0.35; return Math.round(prev * 100) / 100; });
}

/** WAV 16 bits mono. */
export function toWav(audio: Float32Array): Buffer {
  const b = Buffer.alloc(44 + audio.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + audio.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(audio.length * 2, 40);
  for (let i = 0; i < audio.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(audio[i]! * 32767))), 44 + i * 2);
  return b;
}

// --- Tout ensemble ---
export interface PodcastDeps {
  /** le script brut écrit par Claude */
  write: (system: string, prompt: string) => Promise<{ text: string; cost: number | null }>;
  /** envoie la vidéo dans News */
  upload: (file: string, meta: Record<string, unknown>) => Promise<void>;
  /** les retours d'Aymeric à relire (vide si News ne répond pas) */
  feedback?: () => Promise<Feedback[]>;
  /** le point du jour : météo, rendez-vous et tâches, anniversaires (rien si les sources ne répondent pas) */
  jour?: () => Promise<Jour>;
  /** les vidéos analysées pendant la nuit (vide si News ne répond pas) */
  videos?: () => Promise<NightVideo[]>;
  /** le dossier du jour de News (null s'il n'y en a pas ce jour-là, ou s'il n'a pas pu sortir) */
  dossier?: () => Promise<Dossier | null>;
  repo: string;
  work: string;
  log: (m: string) => void;
  step?: (m: string) => void;
  /** un autre agent prend une étape (l'Interprète les voix, l'Animateur le montage) : il travaille dans le labo, rendre la fonction de fin */
  phase?: (agent: string, step: string) => () => void;
}

export async function makePodcast(e: { date: string; title: string; summary: string; body: string; interviews: { agent: string; name: string; text: string; summary?: string }[] },
  team: CastInfo[], dateLong: string, dateLabel: string, d: PodcastDeps): Promise<{ seconds: number; speakers: string[]; dropped: string[]; cost: number | null; applied: number; unhandled: string[]; voiceChanges: string[] }> {
  const byId = new Map(team.map((c) => [c.agent, c]));
  const journaliste = byId.get('journaliste') ?? { agent: 'journaliste', name: 'Journaliste', role: 'journaliste', color: '#f5b14c' };
  const chefs = e.interviews.map((i) => byId.get(i.agent) ?? { agent: i.agent, name: i.name, role: 'chef', color: '#5fd4ff' });
  // 1. le point du jour, et qui le présente : la Domotique la météo, l'Intendant la journée et les anniversaires (sinon le Journaliste)
  d.step?.('prépare le point du jour');
  const jour: Jour = d.jour ? await d.jour().catch((err: Error) => { d.log(`point du jour illisible : ${err.message}`); return { meteo: null, taches: [], agenda: [], anniversaires: [] }; })
    : { meteo: null, taches: [], agenda: [], anniversaires: [] };
  const host = (id: string) => (byId.has(id) ? id : 'journaliste');
  const hosts: Record<Exclude<Rubrique, 'dossier'>, string> = { meteo: host('domoticien'), taches: host('intendant'), anniversaires: host('intendant') };
  const extra = [...new Set(Object.values(hosts))].filter((id) => id !== 'journaliste' && !chefs.some((c) => c.agent === id)).map((id) => byId.get(id)!);
  const table = [{ ...journaliste, role: 'animateur du daily' }, ...chefs, ...extra];
  // 2. le script
  const feedback = d.feedback ? await d.feedback().catch((err: Error) => { d.log(`retours illisibles : ${err.message}`); return []; }) : [];
  let current: Record<string, string> = {};
  try { current = JSON.parse(fs.readFileSync(VOICES_FILE, 'utf8')) as Record<string, string>; } catch { /* première fois */ }
  const videos = d.videos ? await d.videos().catch((err: Error) => { d.log(`vidéos de la nuit illisibles : ${err.message}`); return []; }) : [];
  // le dossier du jour s'écrit en même temps que le podcast : on l'attend avant le script
  if (d.dossier) d.step?.('attend le dossier du jour');
  const dossier = d.dossier ? await d.dossier().catch((err: Error) => { d.log(`dossier du jour illisible : ${err.message}`); return null; }) : null;
  d.step?.('écrit le script du podcast');
  const out = await d.write(PODCAST_SYSTEM, podcastPrompt(e, table, dateLong, feedback, current, jour, { ...hosts, dossier: 'journaliste' }, videos, dossier));
  const parsed = parseScriptFull(out.text, new Set(table.map((c) => c.agent)), new Set(feedback.map((f) => f.id)));
  // sans dossier, pas de segment « dossier » (il serait inventé)
  const script = dossierSegments(parsed.segments, dossier);
  // 2. les voix
  d.step?.('l’Interprète enregistre les voix');
  const finVoix = d.phase?.('interprete', 'enregistre les voix du daily (Piper)');
  const health = await fetch(`${PIPER_URL}/health`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!health?.ok) throw new Error(`la voix (Piper, ${PIPER_URL}) ne répond pas : la relancer dans Mac admin`);
  const voices = loadVoices(table.map((c) => c.agent), parsed.voices);
  fs.rmSync(d.work, { recursive: true, force: true });
  fs.mkdirSync(path.join(d.work, 'public'), { recursive: true });
  const spokenAll: (Spoken & { seconds: number; seg: Segment; keep?: boolean })[] = [];
  for (const s of script) {
    const v = VOICES.find((x) => x.id === voices[s.agent]) ?? VOICES[0]!;
    const lines = [];
    for (const text of sentences(s.text)) lines.push({ text, audio: normalize(await speak(text, v, d.work)) });
    const seconds = lines.reduce((t, l) => t + l.audio.length / RATE + GAP_SENTENCE_S, GAP_TURN_S);
    spokenAll.push({ agent: s.agent, lines, seconds, seg: s, ...(s.rubrique === 'dossier' ? { keep: true } : {}) });
  }
  // 3. 5 minutes au plus : les dernières prises de parole sautent (le plus important est dit en premier)
  finVoix?.();
  const { kept, dropped } = fitToDuration(spokenAll, MAX_SECONDS, INTRO_S + OUTRO_S + 0.4);
  if (dropped.length) d.log(`podcast : ${dropped.length} prise(s) de parole coupée(s) pour tenir en 5 min`);
  const { audio, turns, voiced } = assemble(kept);
  // si une seule prise de parole dépasse encore (rare), on coupe net le son à 5 min
  const capped = audio.length > MAX_SECONDS * RATE ? audio.subarray(0, MAX_SECONDS * RATE) : audio;
  fs.writeFileSync(path.join(d.work, 'public', 'podcast.wav'), toWav(capped));
  // les images du décor du labo (la photo du grand chef, le logo), servies à la racine comme dans le QG
  for (const f of ['aymeric.jpg', 'aylabs-logo.svg']) { const src = path.join(d.repo, 'web', 'public', f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(d.work, 'public', f)); }
  const totalFrames = Math.ceil((capped.length / RATE) * FPS);
  // à la table aussi, sans parler : l'Interprète (il a fait les voix) et l'Animateur (il monte la vidéo)
  const crew = ['interprete', 'animations'].map((id) => byId.get(id)).filter((c): c is CastInfo => !!c);
  const cast = [...table.filter((c) => kept.some((t) => t.agent === c.agent)), ...crew.filter((c) => !table.some((t) => t.agent === c.agent))];
  const props = { date: e.date, dateLabel, title: e.title, audio: 'podcast.wav', fps: FPS, totalFrames, envelope: envelope(capped, voiced),
    cast: cast.map(({ agent, name, role, color, look }) => ({ agent, name, role, color, ...(look ? { look } : {}) })),
    jour,
    ...(dossier ? { dossier: { label: dossier.label, title: dossier.title, kpis: dossier.kpis.slice(0, 3) } } : {}),
    turns: turns.map((t, k) => ({ ...t, seg: kept[k]!.seg })).filter((t) => t.from < totalFrames).map(({ seg, ...t }) => ({
      ...t, to: Math.min(t.to, totalFrames), title: seg.title ?? '', cards: placeCards(seg.cards ?? [], t.lines, t.from), ...(seg.rubrique ? { rubrique: seg.rubrique } : {}),
    })) };
  const propsFile = path.join(d.work, 'props.json');
  fs.writeFileSync(propsFile, JSON.stringify(props));
  // 4. la vidéo
  d.step?.('l’Animateur monte la vidéo');
  const finMontage = d.phase?.('animations', 'monte la vidéo du daily (Remotion)');
  const dir = path.join(d.repo, 'podcast');
  if (!fs.existsSync(path.join(dir, 'node_modules', '.bin', 'remotion'))) await run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: dir, timeout: 10 * 60_000 });
  const mp4 = path.join(d.work, 'podcast.mp4');
  await run(path.join(dir, 'node_modules', '.bin', 'remotion'), ['render', 'src/index.ts', 'Podcast', mp4, `--props=${propsFile}`, `--public-dir=${path.join(d.work, 'public')}`,
    '--codec=h264', '--crf=24', '--audio-codec=aac', '--log=error'], { cwd: dir, timeout: 30 * 60_000, maxBuffer: 20 * 1024 * 1024 });
  finMontage?.();
  // 5. dans News (qui remplace l'ancienne), puis on ne garde rien sur le Mac
  d.step?.('envoie la vidéo dans News');
  const seconds = Math.round((capped.length / RATE) * 10) / 10;
  const names = new Map(table.map((c) => [c.agent, c.name]));
  await d.upload(mp4, {
    date: e.date, title: e.title, duration: seconds, cost: out.cost, feedbackIds: parsed.applied,
    chapters: props.turns.map((t) => ({ t: Math.round((t.from / FPS) * 10) / 10, agent: t.agent, name: names.get(t.agent) ?? t.agent, text: (t.lines[0]?.text ?? '').slice(0, 160) })),
  });
  fs.rmSync(d.work, { recursive: true, force: true });
  return { seconds, speakers: [...new Set(kept.map((t) => names.get(t.agent) ?? t.agent))], dropped: dropped.map((t) => names.get(t.agent) ?? t.agent), cost: out.cost,
    applied: parsed.applied.length, unhandled: parsed.unhandled, voiceChanges: Object.entries(parsed.voices).map(([a, v]) => `${names.get(a) ?? a} → ${v}`) };
}
