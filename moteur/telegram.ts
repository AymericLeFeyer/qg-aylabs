// Le guichet Telegram du Standardiste, dans le moteur du Mac. Le moteur interroge Telegram (long polling) :
// rien à ouvrir sur internet. Seul le compte TELEGRAM_CHAT_ID est servi ; les autres sont ignorés.
// Un message (texte ou vocal, transcrit par Whisper sur le Mac) devient une demande au QG, comme la page
// « Demander » ; la réponse arrive avec des boutons : réponse directe, session, page de l'appli.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Ask, AskCard, TeamId, Turn } from '../shared/types.ts';

export interface TelegramDeps {
  token: string;
  /** vide : le bot ne sert personne et donne son identifiant à qui lui écrit, pour le mettre dans .env */
  chatId: string;
  /** appel authentifié au QG (routes /api/moteur/…) */
  qg: <T>(path: string, body: unknown) => Promise<T>;
  /** adresse du QG pour les liens « détails » (celle qu'on ouvre depuis le téléphone) */
  publicUrl: string;
  transcribe: (audio: Buffer, mime: string) => Promise<string>;
  /** ce que le QG sait d'un agent maintenant (bulle, sessions dans son dossier, dernier échange) : moteur/etat.ts */
  etat?: (agent: string) => Promise<string>;
  /** les domaines (un sujet chacun dans le groupe du QG) et les noms des agents, pour signer */
  teams?: Domaine[];
  nameOf?: (agent: string) => string | undefined;
  /**
   * Un bot par domaine (facultatif) : son jeton (TELEGRAM_BOT_VIDEO, _TECH…). Dans le sujet du domaine, c'est lui qui
   * parle : Telegram affiche alors « Chef vidéo » et sa photo, au lieu du nom du bot du QG. Le bot du QG, lui, lit tout.
   */
  voices?: Partial<Record<TeamId, string>>;
  /** Raccourcit un message pour le téléphone (l'essentiel, sans liens ni détails) ; le texte complet reste dans le QG. */
  brief?: (text: string) => Promise<string>;
  /** la photo du groupe (PNG), posée une fois */
  photo?: string;
  /** Range la note d'un film dans Watched (par le QG) : 1 à 10, ou « à revoir » ; rend le titre du film. */
  noter?: (workId: string, note: number | 'a_revoir') => Promise<{ title: string }>;
  log: (msg: string) => void;
}

interface TgUser { id: number; username?: string; first_name?: string }
interface TgMessage { message_id: number; caption?: string; photo?: unknown[]; chat: { id: number; type?: string; is_forum?: boolean; title?: string }; message_thread_id?: number; is_topic_message?: boolean; reply_to_message?: TgMessage; forum_topic_created?: { name: string }; forum_topic_edited?: { name?: string }; from?: TgUser; text?: string; voice?: { file_id: string; mime_type?: string; duration: number }; audio?: { file_id: string; mime_type?: string } }
interface TgCallback { id: string; from: TgUser; data?: string; message?: TgMessage }
interface TgUpdate { update_id: number; message?: TgMessage; callback_query?: TgCallback }

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Ce qu'on fait d'une demande, sans rien demander : l'agent choisi répond s'il sait le faire ;
 * sinon on propose sa session (un bouton) ou sa page. Aymeric n'a pas à savoir qui s'en occupe.
 */
export function plan(ask: Pick<Ask, 'agent' | 'status'>, cards: AskCard[]): 'reply' | 'launch' | 'open' | 'none' {
  const c = cards[0];
  if (ask.status === 'error' || !ask.agent || !c) return 'none';
  return c.reply ? 'reply' : c.launch ? 'launch' : c.open ? 'open' : 'none';
}

/**
 * Un agent sans réponse directe : une question d'état (« il en est où ? ») reçoit ce que le QG sait, puis le bouton ;
 * une demande à un agent qui n'a qu'une session la lance tout de suite (20/12 : un « relance-le » restait « proposé,
 * pas lancé » alors qu'Aymeric attendait) ; un agent d'appli garde son bouton « Ouvrir ».
 */
export function nextStep(p: 'launch' | 'open', text: string, etat = true): 'etat' | 'session' | 'ouvrir' {
  if (etat && isStateQuestion(text)) return 'etat';
  // « merci », « ok », « super » : rien à lancer, le bouton reste proposé
  if (/^\s*(merci( beaucoup)?|ok|okay|super|top|parfait|cool|nickel|d'accord|ça marche|ca marche|👍|🙏)[\s!.]*$/i.test(text.replace(/’/g, "'"))) return 'ouvrir';
  return p === 'launch' ? 'session' : 'ouvrir';
}

/** « Il en est où ? », « tu vois… », « il tourne ? » : une question sur l'état, pas une demande de travail. */
export function isStateQuestion(text: string): boolean {
  const t = text.toLowerCase().replace(/[’']/g, "'");
  return /(o[uù] en (est|sont|es)|en est o[uù]|il en est|ça avance|ca avance|ça donne quoi|il (tourne|travaille|bosse)|tu (vois|tournes|travailles|bosses)|(est|sont)[- ](il|elle|ils|elles) (en train|au travail|en cours)|en cours|non \?|c'est fini|t'as fini|il a fini|tu as fini|quel état|état d)/.test(t)
    && !/\b(lance|ouvre|fais|fait|corrige|modifie|monte|refais|ajoute|change|supprime|enlève)[- ]/.test(t);
}

/** Coupe un long texte en messages Telegram (4096 caractères au plus), aux sauts de ligne si possible. */
/** Sans résumeur : on retire les liens et on garde les premières lignes utiles. */
export function briefLocal(text: string, lines = 6): string {
  const clean = text.replace(/\(?https?:\/\/\S+\)?/g, '').replace(/[ \t]+\n/g, '\n');
  const kept = clean.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() && !/^#{1,6}\s/.test(l.trim()));
  return kept.length > lines ? `${kept.slice(0, lines).join('\n')}\n…` : kept.join('\n');
}

export function chunks(text: string, max = 3900): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// la mémoire de la conversation (3 derniers échanges, 12 h) : partagée avec le labo et « Demander »
import { fresh, remember } from '../shared/routing.ts';
export { fresh, remember };

const MEMORY = join(homedir(), 'Library/Caches/qg-aylabs/telegram-conversation.json');
const FAILED = join(homedir(), 'Library/Caches/qg-aylabs/telegram-erreurs.json');
const GROUPE = join(homedir(), 'Library/Caches/qg-aylabs/telegram-groupe.json');

/** Une demande Telegram en erreur : gardée (texte et conversation d'alors) pour la relancer d'un bouton. */
export interface Failed { id: string; text: string; history: Turn[]; error: string; at: string; recalled?: boolean; key?: Where['key'] }
/** Les demandes à garder : 20 au plus, celles des dernières 24 h. */
export function keepFailed(list: Failed[], f: Failed, now = Date.now()): Failed[] {
  return [...list.filter((x) => now - Date.parse(x.at) < 24 * 3600_000 && x.id !== f.id), f].slice(-20);
}
/** Au redémarrage : celles des dernières heures pas encore rappelées. */
export function toRecall(list: Failed[], now = Date.now(), hours = 6): Failed[] {
  return list.filter((x) => !x.recalled && now - Date.parse(x.at) < hours * 3600_000);
}
/** Un film fini sur Plex : ce que Watched envoie au Vidéothécaire. */
export interface FilmVu { workId: string; title: string; year: number | null; rating: number | null; poster: string | null; viewings: number }
/** Les boutons de note d'un film : 1 à 10 sur deux lignes, et « à revoir » quand le souvenir est trop flou. */
export const noteButtons = (workId: string) => ({ inline_keyboard: [
  [1, 2, 3, 4, 5].map((n) => ({ text: String(n), callback_data: `n:${workId}:${n}` })),
  [6, 7, 8, 9, 10].map((n) => ({ text: String(n), callback_data: `n:${workId}:${n}` })),
  [{ text: 'Pas en état de noter : à revoir', callback_data: `n:${workId}:r` }],
] });
/** Le texte du message : le film, et la note d'avant quand c'est un revisionnage. */
export const filmVuText = (f: FilmVu) => `🎬 Tu viens de finir <b>${esc(f.title)}</b>${f.year ? ` (${f.year})` : ''}.\n`
  + (f.rating !== null ? `Ta note d'avant : ${f.rating}/10. Elle tient toujours ?` : 'Ta note sur 10 ?');
/** Ce que devient le message une fois noté. */
export const filmNoteText = (title: string, note: number | 'a_revoir') =>
  note === 'a_revoir' ? `🎬 <b>${esc(title)}</b> : à revoir, noté plus tard.` : `🎬 <b>${esc(title)}</b> : ${note}/10 ✓`;

const retryButton = (id: string) => ({ reply_markup: { inline_keyboard: [[{ text: 'Relancer', callback_data: `x:${id}` }]] } });

/** Le groupe Telegram du QG (forum à sujets) : un sujet par domaine, où parle son chef. */
export interface Groupe { chat: number; topics: Partial<Record<TeamId, number>>; /** photo et icônes déjà posées */ decor?: boolean }
/** Où écrire : la conversation privée, le sujet Général du groupe, ou le sujet d'un domaine. */
export interface Where { chat: number | string; thread?: number; key: 'prive' | 'general' | TeamId }
/** Un domaine tel que Telegram le voit : son sujet, son chef, ses membres. */
export interface Domaine { key: TeamId; title: string; chef?: string; members: string[] }

/** Le domaine d'un agent (pour savoir dans quel sujet il parle) ; le Standardiste et les inconnus : Général. */
export const domainOf = (teams: Domaine[], agent?: string | null): TeamId | undefined =>
  agent ? teams.find((t) => t.chef === agent || t.members.includes(agent))?.key : undefined;
/** Le sujet d'un message reçu dans le groupe : un sujet de domaine, sinon Général. */
export function keyOfThread(g: Groupe, thread?: number): Where['key'] {
  if (!thread) return 'general';
  return (Object.entries(g.topics) as [TeamId, number][]).find(([, id]) => id === thread)?.[0] ?? 'general';
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * Le domaine d'un sujet d'après son nom (« Tech », « 🛠 Tech », « Chef vidéo », « La maison ») : Aymeric crée et nomme
 * les sujets lui-même ; le bot les reconnaît. Un nom qu'il ne reconnaît pas : Général (le Standardiste).
 */
export function domainOfTopic(teams: Pick<Domaine, 'key' | 'title'>[], name: string, chefs: Record<string, string> = {}): TeamId | undefined {
  const n = norm(name);
  if (!n) return undefined;
  const words = new Set(n.split(' '));
  // un mot exact (« Vidéothèque » n'est pas « Vidéo »), ou le nom du chef
  return (teams.find((t) => words.has(norm(t.title)) || words.has(t.key))
    ?? teams.find((t) => chefs[t.key] && n.includes(norm(chefs[t.key]!))))?.key;
}

/** L'icône de chaque domaine : en tête des messages, et comme icône de son sujet (si Telegram la propose). */
export const ICONE: Record<TeamId | 'general', string> = { video: '🎬', infra: '🛠', business: '💼', maison: '🏠', projets: '📋', loisirs: '🎮', general: '📞' };

/**
 * Le Markdown des agents (gras, italique, code, titres, listes, liens) en HTML de Telegram : plus d'astérisques bruts.
 * Le texte est échappé d'abord ; seules ces quelques balises sont produites.
 */
export function md(text: string): string {
  const out = esc(text).split('\n').map((line) => {
    let l = line;
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(l);
    if (h) l = `<b>${h[1]!.replace(/\*\*/g, '')}</b>`;
    l = l.replace(/^(\s*)[-*•]\s+/, '$1• ').replace(/^(\s*)(\d+)[.)]\s+/, '$1$2. ');
    l = l.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    l = l.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/__([^_\n]+)__/g, '<b>$1</b>');
    l = l.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>').replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
    l = l.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
    if (/^\s*-{3,}\s*$/.test(l)) l = '—';
    return l;
  });
  return out.join('\n');
}

/** Signe un message du nom de son agent (« Sysadmin : la stack news est retombée »), sans le répéter. */
export const signe = (text: string, name?: string) => (name && !text.startsWith(name) ? `${name} : ${text}` : text);

export function startTelegram(d: TelegramDeps) {
  const prive: Where = { chat: d.chatId, key: 'prive' };
  const readGroupe = (): Groupe | null => { try { return JSON.parse(readFileSync(GROUPE, 'utf8')) as Groupe; } catch { return null; } };
  let groupe = readGroupe();
  const saveGroupe = (g: Groupe) => { groupe = g; try { mkdirSync(join(GROUPE, '..'), { recursive: true }); writeFileSync(GROUPE, JSON.stringify(g), { mode: 0o600 }); } catch { /* en mémoire seulement */ } };
  /** Le sujet d'un domaine dans le groupe (Général s'il n'en a pas) ; sans groupe, la conversation privée. */
  const whereFor = (key?: Where['key']): Where => {
    if (!groupe) return prive;
    const thread = key && key !== 'prive' && key !== 'general' ? groupe.topics[key] : undefined;
    return thread ? { chat: groupe.chat, thread, key: key! } : { chat: groupe.chat, key: 'general' };
  };
  const at = (w: Where) => ({ chat_id: w.chat, ...(w.thread ? { message_thread_id: w.thread } : {}) });

  // la mémoire de la conversation : une par sujet (le Chef tech ne mélange pas sa conversation avec celle de la maison)
  let history: Record<string, Turn[]> = {};
  try {
    const saved = JSON.parse(readFileSync(MEMORY, 'utf8')) as Turn[] | Record<string, Turn[]>;
    history = Array.isArray(saved) ? { prive: saved, general: saved } : saved;
  } catch { /* première conversation */ }
  const past = (w: Where) => fresh(history[w.key] ?? []);
  const readFailed = (): Failed[] => { try { return JSON.parse(readFileSync(FAILED, 'utf8')) as Failed[]; } catch { return []; } };
  const writeFailed = (list: Failed[]) => { try { mkdirSync(join(FAILED, '..'), { recursive: true }); writeFileSync(FAILED, JSON.stringify(list), { mode: 0o600 }); } catch { /* en mémoire seulement */ } };
  /** La demande a échoué : on la garde, et le message d'erreur porte un bouton « Relancer ». */
  const failed = async (text: string, before: Turn[], error: string, w: Where) => {
    const f: Failed = { id: Math.random().toString(36).slice(2, 10), text: text.slice(0, 4000), history: before, error: error.slice(0, 300), at: new Date().toISOString(), key: w.key };
    writeFailed(keepFailed(readFailed(), f));
    await send(`Je n’ai pas pu m’en occuper : ${esc(f.error)}\n\nQuand c’est réparé, relance-la d’un clic.`, retryButton(f.id), w);
  };
  const keep = (text: string, answer: string, agent: string | null, w: Where) => {
    history[w.key] = remember(history[w.key] ?? [], { text: text.slice(0, 4000), answer: answer.slice(0, 8000), agent, at: new Date().toISOString() });
    try { mkdirSync(join(MEMORY, '..'), { recursive: true }); writeFileSync(MEMORY, JSON.stringify(history), { mode: 0o600 }); } catch { /* en mémoire seulement */ }
  };
  type Api = <T>(method: string, body?: Record<string, unknown> | FormData) => Promise<T>;
  const call = (token: string): Api => async <T>(method: string, body: Record<string, unknown> | FormData = {}): Promise<T> => {
    const form = body instanceof FormData;
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', ...(form ? {} : { headers: { 'content-type': 'application/json' } }), body: form ? body : JSON.stringify(body),
    });
    const r = await res.json() as { ok: boolean; result: T; description?: string };
    if (!r.ok) throw new Error(`Telegram ${method} : ${r.description ?? res.status}`);
    return r.result;
  };
  const api = call(d.token);
  /** Le bot du domaine (s'il y en a un) parle dans son sujet ; sinon le bot du QG. */
  const voice = (w: Where) => (w.key !== 'prive' && w.key !== 'general' ? d.voices?.[w.key] : undefined);
  const apiFor = (w: Where): Api => { const v = voice(w); return v ? call(v) : api; };
  const send = (text: string, extra: Record<string, unknown> = {}, w: Where = prive) =>
    apiFor(w)('sendMessage', { ...at(w), text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
  const short = async (text: string) => (d.brief ? d.brief(text).catch(() => briefLocal(text)) : briefLocal(text));
  const mine = (u?: TgUser) => !!d.chatId && String(u?.id) === d.chatId;
  const nameOf = (id?: string | null) => (id ? d.nameOf?.(id) : undefined);
  /** Dans le groupe, chaque réponse porte le nom de l'agent qui parle. */
  const by = (w: Where, agent?: string | null) => {
    if (w.key === 'prive' || !nameOf(agent)) return '';
    // le chef parle avec son propre bot : son nom est déjà en haut du message
    const chef = (d.teams ?? []).find((t) => t.key === w.key)?.chef;
    if (voice(w) && agent === chef) return '';
    return `${ICONE[w.key]} <b>${esc(nameOf(agent)!)}</b>\n`;
  };

  async function download(fileId: string): Promise<Buffer> {
    const f = await api<{ file_path: string; file_size?: number }>('getFile', { file_id: fileId });
    if ((f.file_size ?? 0) > 20e6) throw new Error('Vocal trop long');
    const res = await fetch(`https://api.telegram.org/file/bot${d.token}/${f.file_path}`);
    if (!res.ok) throw new Error(`téléchargement du vocal (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** « en train d'écrire… » tant que la réponse se prépare (Telegram l'efface au bout de 5 s). */
  async function typing<T>(w: Where, work: () => Promise<T>): Promise<T> {
    const tick = () => apiFor(w)('sendChatAction', { ...at(w), action: 'typing' }).catch(() => {});
    void tick();
    const timer = setInterval(tick, 4500);
    try { return await work(); } finally { clearInterval(timer); }
  }
  // un lien vers localhost ne s'ouvre pas sur le téléphone (et Telegram le refuse) : pas de lien en local

  /**
   * `/sujets` dans le groupe du QG : le bot (administrateur, droit « gérer les sujets ») crée un sujet pour chaque domaine
   * qu'il n'a pas encore vu, et chaque chef s'y présente.
   */
  async function adopt(m: TgMessage) {
    if (!m.chat.is_forum) {
      await api('sendMessage', { chat_id: m.chat.id, text: 'Active d’abord les sujets (Topics) dans les réglages du groupe, puis réécris /ici.' });
      return;
    }
    const g: Groupe = { chat: m.chat.id, topics: groupe?.chat === m.chat.id ? { ...groupe.topics } : {} };
    const made: string[] = [];
    for (const t of d.teams ?? []) {
      if (g.topics[t.key]) continue;
      try {
        const topic = await api<{ message_thread_id: number }>('createForumTopic', { chat_id: m.chat.id, name: t.title });
        g.topics[t.key] = topic.message_thread_id;
        made.push(t.title);
        const chef = nameOf(t.chef) ?? nameOf(t.members[0]);
        const team = t.members.filter((x) => x !== t.chef).map((x) => nameOf(x)).filter(Boolean);
        await send(`${chef ? `<b>${esc(chef)}</b>\n` : ''}Ici, c’est le sujet ${esc(t.title)}. Écris-moi ici${team.length ? ` : je te réponds et je relaie ce que disent ${esc(team.join(', '))}` : ''}.`, {}, { chat: m.chat.id, thread: topic.message_thread_id, key: t.key });
      } catch (e) {
        await api('sendMessage', { chat_id: m.chat.id, text: `Je n’ai pas pu créer le sujet ${t.title} : ${(e as Error).message}. Mets-moi administrateur avec le droit de gérer les sujets, puis réécris /ici.` });
        break;
      }
    }
    saveGroupe({ ...g, decor: false });
    void decorate();
    await send(made.length ? `Sujets créés : ${made.join(', ')}. Ici, dans Général, c’est le Standardiste ; dans chaque sujet, le chef du domaine.` : present(), {}, { chat: m.chat.id, key: 'general' });
    d.log(`Telegram : groupe ${m.chat.id} adopté (${Object.keys(g.topics).length} sujets)`);
  }

  /** Un message dans un sujet porte (en réponse) le message de création du sujet, avec son nom : on apprend le sujet. */
  const learn = (m: TgMessage) => {
    if (!groupe || !m.is_topic_message || !m.message_thread_id) return;
    const name = m.forum_topic_created?.name ?? m.reply_to_message?.forum_topic_created?.name ?? m.forum_topic_edited?.name;
    if (!name) return;
    const chefs = Object.fromEntries((d.teams ?? []).map((t) => [t.key, nameOf(t.chef) ?? '']));
    const key = domainOfTopic(d.teams ?? [], name, chefs);
    if (!key || groupe.topics[key] === m.message_thread_id) return;
    saveGroupe({ ...groupe, topics: { ...groupe.topics, [key]: m.message_thread_id } });
    d.log(`Telegram : sujet « ${name} » = ${key}`);
  };
  /** Ce que le bot connaît du groupe : les sujets reconnus, ceux qui manquent. */
  const present = () => {
    const teams = d.teams ?? [];
    const known = teams.filter((t) => groupe?.topics[t.key]), missing = teams.filter((t) => !groupe?.topics[t.key]);
    return `C’est le QG.${known.length ? ` Sujets reconnus : ${known.map((t) => esc(t.title)).join(', ')}.` : ''}${missing.length ? ` Pas encore vus : ${missing.map((t) => esc(t.title)).join(', ')} : écris un mot dans chacun pour que je le reconnaisse, ou /sujets pour que je les crée.` : ''} Dans Général (et tout sujet que je ne reconnais pas), c’est le Standardiste.`;
  };

  async function onMessage(m: TgMessage) {
    if (!mine(m.from)) {
      if (m.chat.type === 'private') {
        d.log(`Telegram : message de ${m.from?.id} (${m.from?.username ?? m.from?.first_name ?? '?'}) ignoré`);
        if (!d.chatId) await api('sendMessage', { chat_id: m.chat.id, text: `Bot privé. Ton identifiant Telegram : ${m.from?.id}` }).catch(() => {});
      }
      return;
    }
    const command = m.text?.trim().replace(/@\w+$/, '');
    let w: Where = prive;
    if (m.chat.type !== 'private') {
      d.log(`Telegram : message dans le groupe ${m.chat.id}${m.is_topic_message ? `, sujet ${m.message_thread_id}` : ''}`);
      if (command === '/sujets') { await adopt(m); return; }
      // le premier groupe à sujets où Aymeric écrit devient le QG (un autre groupe ensuite : /ici pour changer)
      if (!groupe || command === '/ici') {
        if (!m.chat.is_forum) { await api('sendMessage', { chat_id: m.chat.id, text: 'Active d’abord les sujets (Topics) dans les réglages du groupe, puis réécris ici.' }).catch(() => {}); return; }
        if (groupe?.chat !== m.chat.id) saveGroupe({ chat: m.chat.id, topics: {} });
      }
      if (groupe?.chat !== m.chat.id) return;
      learn(m);
      if (command === '/ici') { await send(present(), {}, whereOf(m)); return; }
      const key = keyOfThread(groupe, m.is_topic_message ? m.message_thread_id : undefined);
      w = key === 'general' ? { chat: m.chat.id, key } : { chat: m.chat.id, thread: m.message_thread_id, key };
    }
    if (command === '/start') { await send('Salut ! Écris-moi ou envoie un vocal. /nouveau pour repartir de zéro.', {}, w); return; }
    if (command === '/nouveau') {
      history[w.key] = [];
      try { writeFileSync(MEMORY, JSON.stringify(history)); } catch { /* rien à oublier */ }
      await send('C’est noté, on repart de zéro.', {}, w);
      return;
    }
    await typing(w, async () => {
      let text = m.text?.trim() ?? '';
      const voice = m.voice ?? m.audio;
      if (voice) text = await d.transcribe(await download(voice.file_id), voice.mime_type || 'audio/ogg');
      if (text.length < 2) { await send(voice ? 'Je n’ai rien entendu dans ce vocal.' : 'Dis-m’en un peu plus ?', {}, w); return; }
      const before = past(w);
      // une erreur (moteur cassé, QG injoignable) : la demande n'est pas perdue, un bouton la relance
      await handle(text, before, w).catch((e: Error) => failed(text, before, e.message, w));
    });
  }

  async function handle(text: string, before: Turn[], w: Where) {
    const domain = w.key !== 'prive' && w.key !== 'general' ? w.key : undefined;
    const { ask, cards } = await d.qg<{ ask: Ask; cards: AskCard[] }>('/api/moteur/asks', { text: text.slice(0, 4000), history: before, ...(domain ? { domain } : {}) });
    const c = cards[0];
    switch (plan(ask, cards)) {
      case 'reply': {
        const { ask: done } = await d.qg<{ ask: Ask }>(`/api/moteur/asks/${ask.id}/go`, { agent: c!.id, mode: 'reply', history: before });
        keep(text, done.answer || '', c!.id, w);
        const parts = chunks(await short(done.answer || 'Je n’ai pas de réponse.'));
        // un agent qui a aussi une session : le bouton sous sa réponse, si ça demande du vrai travail
        const session = c!.launch ? { reply_markup: { inline_keyboard: [[{ text: `Session avec ${c!.name}`, callback_data: `s:${ask.id}:${c!.id}` }]] } } : {};
        for (const [i, part] of parts.entries()) {
          const last = i === parts.length - 1;
          await send((i === 0 ? by(w, c!.id) : '') + md(part), last ? session : {}, w);
        }
        return;
      }
      case 'launch':
      case 'open': {
        // une question d'état (« il en est où ? ») : d'abord ce que le QG sait, puis le bouton pour le vrai travail
        const step = nextStep(plan(ask, cards) as 'launch' | 'open', text, !!d.etat);
        const etat = step === 'etat' ? await d.etat!(c!.id).catch((e: Error) => { d.log(`Telegram : état de ${c!.id} : ${e.message}`); return ''; }) : '';
        const button = c!.launch
          ? { reply_markup: { inline_keyboard: [[{ text: etat ? `Session avec ${c!.name}` : 'Lancer la session', callback_data: `s:${ask.id}:${c!.id}` }]] } }
          : { reply_markup: { inline_keyboard: [[{ text: 'Ouvrir', url: c!.open!.url }]] } };
        // les agents de « also » qui savent répondre le font quand même (une remarque pour l'Améliorateur…)
        let also = '';
        if (ask.also?.length) {
          const { ask: withAlso } = await d.qg<{ ask: Ask }>(`/api/moteur/asks/${ask.id}/also`, { history: before });
          also = withAlso.answer ?? '';
          for (const part of chunks(await short(also))) await send(md(part), {}, w);
        }
        if (step === 'session') {
          // un agent qui n'a qu'une session : elle part tout de suite (même appel que le bouton), le bouton reste en secours
          try {
            await d.qg(`/api/moteur/asks/${ask.id}/go`, { agent: c!.id, mode: 'launch', history: before });
          } catch (e) {
            if (also) keep(text, `${also}\n\n(session avec ${c!.name} pas lancée)`, c!.id, w);
            // agent occupé, moteur, QG : Aymeric le sait, et « Relancer » refait la demande
            await failed(text, before, `la session avec ${c!.name} n’a pas pu partir (${(e as Error).message})`, w);
            return;
          }
          const said = `(session de travail lancée avec ${c!.name})`;
          keep(text, also ? `${also}\n\n${said}` : said, c!.id, w);
          const secours = { reply_markup: { inline_keyboard: [[{ text: `Session avec ${c!.name}`, callback_data: `s:${ask.id}:${c!.id}` }]] } };
          await send(`Session lancée avec ${esc(c!.name)} : reprends-la depuis l’appli Claude.`, secours, w);
          return;
        }
        const said = etat ? `Ce que le QG sait de ${c!.name} :\n${etat}` : c!.launch ? `(propose une session de travail avec ${c!.name})` : `(propose ${c!.open!.label})`;
        keep(text, also ? `${also}\n\n${said}` : said, c!.id, w);
        if (etat) await send(`Ce que je sais de ${esc(c!.name)} maintenant :\n${esc(etat)}`, button, w);
        else if (c!.launch) await send(`Ça demande une vraie session de travail (${esc(c!.name)}).`, button, w);
        else await send(`Ça se fait dans ${esc(c!.open!.label)}.`, button, w);
        return;
      }
      default:
        if (ask.status === 'error') await failed(text, before, ask.error ?? 'erreur', w);
        else await send(esc(ask.why || 'Personne ne sait faire ça pour l’instant.'), {}, w);
    }
  }

  /** Où répondre à un bouton : là où est le message du bouton. */
  function whereOf(msg?: TgMessage): Where {
    if (!msg || msg.chat.type === 'private' || !groupe || msg.chat.id !== groupe.chat) return prive;
    const key = keyOfThread(groupe, msg.is_topic_message ? msg.message_thread_id : undefined);
    return key === 'general' ? { chat: msg.chat.id, key } : { chat: msg.chat.id, thread: msg.message_thread_id, key };
  }

  /** « Relancer » : la demande gardée repart, avec la conversation d'alors, dans le sujet d'où elle venait. */
  async function retry(c: TgCallback, id: string, api: Api) {
    const list = readFailed();
    const f = list.find((x) => x.id === id);
    await api('answerCallbackQuery', { callback_query_id: c.id, text: f ? 'Je la relance…' : 'Elle n’est plus gardée (plus de 24 h).' }).catch(() => {});
    if (!f) return;
    writeFailed(list.filter((x) => x.id !== id));
    const w = c.message ? whereOf(c.message) : whereFor(f.key);
    if (c.message) await api('editMessageReplyMarkup', { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await send(`Je relance : « ${esc(f.text.slice(0, 300))} »`, {}, w);
    await typing(w, () => handle(f.text, f.history.length ? f.history : past(w), w).catch((e: Error) => failed(f.text, f.history, e.message, w)));
  }

  /** Au démarrage du moteur : les demandes en erreur des dernières heures, chacune avec son bouton, dans son sujet. */
  async function recall() {
    const list = readFailed();
    const due = toRecall(list);
    if (!due.length) return;
    for (const f of due) await send(`Avant le redémarrage du moteur, cette demande a échoué : « ${esc(f.text.slice(0, 300))} »\n(${esc(f.error.slice(0, 160))})`, retryButton(f.id), whereFor(f.key));
    writeFailed(list.map((x) => (due.includes(x) ? { ...x, recalled: true } : x)));
  }

  /** Une note choisie sous un film : rangée dans Watched, puis le message garde la note et perd ses boutons. */
  async function note(c: TgCallback, workId: string, n: number | 'a_revoir', api: Api) {
    if (!d.noter) { await api('answerCallbackQuery', { callback_query_id: c.id, text: 'Watched n’est pas branché.' }).catch(() => {}); return; }
    try {
      const { title } = await d.noter(workId, n);
      await api('answerCallbackQuery', { callback_query_id: c.id, text: n === 'a_revoir' ? 'À revoir' : `${n}/10 rangé dans Watched` }).catch(() => {});
      if (c.message) {
        const where = { chat_id: c.message.chat.id, message_id: c.message.message_id, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } };
        const text = filmNoteText(title, n);
        await (c.message.photo ? api('editMessageCaption', { ...where, caption: text }) : api('editMessageText', { ...where, text })).catch(() => {});
      }
    } catch (e) {
      // les boutons restent : on peut recliquer quand Watched répond de nouveau
      await api('answerCallbackQuery', { callback_query_id: c.id, text: `Pas rangé : ${(e as Error).message}`.slice(0, 190), show_alert: true }).catch(() => {});
    }
  }

  async function onCallback(c: TgCallback, own: Api = api) {
    const api = own;
    if (!mine(c.from)) return;
    const x = /^x:([a-z0-9]{1,12})$/.exec(c.data ?? '');
    if (x) { await retry(c, x[1]!, own); return; }
    const n = /^n:([\w-]{1,40}):(10|[1-9]|r)$/.exec(c.data ?? '');
    if (n) { await note(c, n[1]!, n[2] === 'r' ? 'a_revoir' : Number(n[2]), own); return; }
    const m = /^s:([\w-]{1,40}):([\w-]{1,40})$/.exec(c.data ?? '');
    if (!m) return;
    const [, askId, agent] = m;
    const w = whereOf(c.message);
    await api('answerCallbackQuery', { callback_query_id: c.id, text: 'Je lance la session…' }).catch(() => {});
    // l'échange en cours (celui du bouton) fait partie de ce que la session doit savoir
    await d.qg(`/api/moteur/asks/${askId}/go`, { agent, mode: 'launch', history: past(w) });
    if (c.message) await api('editMessageReplyMarkup', { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await send('Session lancée. Reprends-la dans l’appli Claude, onglet Code.', {}, w);
  }

  let offset = 0;
  async function loop() {
    // se présenter à Telegram ; un raté réseau au démarrage ne doit pas arrêter le bot
    let me: { username: string } | null = null;
    for (let wait = 2000; !me; wait = Math.min(wait * 2, 60_000)) {
      try { me = await api<{ username: string }>('getMe'); } catch (e) {
        d.log(`Telegram injoignable (${(e as Error).message}), nouvel essai dans ${wait / 1000} s`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    d.log(`Telegram : @${me.username} écoute${d.chatId ? '' : ' (TELEGRAM_CHAT_ID vide : il ne sert personne)'}${groupe ? `, groupe du QG avec ${Object.keys(groupe.topics).length} sujets` : ''}`);
    if (d.chatId) void recall().catch((e: Error) => d.log(`Telegram : rappel des demandes en erreur : ${e.message}`));
    for (;;) {
      let updates: TgUpdate[] = [];
      try {
        updates = await api<TgUpdate[]>('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] });
      } catch (e) {
        d.log(`Telegram : ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      for (const u of updates) {
        offset = u.update_id + 1;
        const work = u.message ? onMessage(u.message) : u.callback_query ? onCallback(u.callback_query) : null;
        // chaque message à part : un long « Réponds-moi ici » ne bloque pas les suivants
        void work?.catch(async (e: Error) => {
          d.log(`Telegram : ${e.message}`);
          const w = u.message ? whereOf(u.message) : whereOf(u.callback_query?.message);
          if (d.chatId) await send(`Ça n’a pas marché : ${esc(e.message.slice(0, 300))}`, {}, w).catch(() => {});
        });
      }
    }
  }
  void loop().catch((e: Error) => d.log(`Telegram arrêté : ${e.message}`));

  /**
   * Chaque bot porte le nom que tu as donné à son agent dans le QG (« Robert », chef vidéo) ; le bot du QG, celui du
   * Standardiste dès que tu le renommes. Vérifié toutes les 5 min, changé seulement si le nom a changé.
   */
  const named = new Map<string, string>();
  const syncNames = () => {
    const want: [string, Api, string, string][] = [];
    for (const [key, token] of Object.entries(d.voices ?? {}) as [TeamId, string][]) {
      const t = (d.teams ?? []).find((x) => x.key === key), name = nameOf(t?.chef) ?? t?.title ?? key;
      want.push([key, call(token), name, `${name}, chef ${(t?.title ?? key).toLowerCase()} du QG AyLabs`]);
    }
    const std = nameOf('standard');
    if (std && std !== 'Standardiste') want.push(['standard', api, std, `${std}, le standard du QG AyLabs`]);
    for (const [key, own, name, about] of want) {
      if (named.get(key) === name) continue;
      named.set(key, name);
      // Telegram limite les renommages : on ne renomme que si le nom a vraiment changé
      void own<{ name: string }>('getMyName').then(async (cur) => {
        if (cur.name === name) return;
        await own('setMyName', { name }); await own('setMyShortDescription', { short_description: about.slice(0, 120) });
        d.log(`Telegram : bot ${key} renommé « ${name} »`);
      })
        .catch((e: Error) => { named.delete(key); d.log(`Telegram : nom du bot ${key} : ${e.message}`); });
    }
  };
  setTimeout(syncNames, 20_000);
  setInterval(syncNames, 5 * 60_000).unref();

  // chaque bot de domaine reçoit les clics sur les boutons de ses messages
  for (const [key, token] of Object.entries(d.voices ?? {}) as [TeamId, string][]) {
    const own = call(token);
    void (async () => {
      let off = 0;
      for (;;) {
        try {
          const ups = await own<TgUpdate[]>('getUpdates', { offset: off, timeout: 50, allowed_updates: ['callback_query'] });
          for (const u of ups) { off = u.update_id + 1; if (u.callback_query) void onCallback(u.callback_query, own).catch((e: Error) => d.log(`Telegram ${key} : ${e.message}`)); }
        } catch (e) { d.log(`Telegram ${key} : ${(e as Error).message}`); await new Promise((r) => setTimeout(r, 10_000)); }
      }
    })();
  }

  /** Une fois par groupe : la photo du QG, et l'icône de chaque sujet (parmi celles que Telegram propose aux bots). */
  async function decorate() {
    if (!groupe) return;
    // l'ancien domaine Vidéothèque est devenu Loisirs : son sujet change de nom
    const old = (groupe.topics as Record<string, number>).videotheque;
    if (old) {
      const { videotheque: _, ...rest } = groupe.topics as Record<string, number>;
      saveGroupe({ ...groupe, topics: { ...rest, loisirs: rest.loisirs ?? old } as Groupe['topics'], decor: false });
      await api('editForumTopic', { chat_id: groupe.chat, message_thread_id: old, name: 'Loisirs' }).catch((e: Error) => d.log(`Telegram : sujet Loisirs : ${e.message}`));
    }
    if (groupe.decor) return;
    const g = groupe;
    if (d.photo) {
      try {
        const form = new FormData();
        form.append('chat_id', String(g.chat));
        form.append('photo', new Blob([readFileSync(d.photo)], { type: 'image/png' }), 'qg.png');
        await api('setChatPhoto', form);
      } catch (e) { d.log(`Telegram : photo du groupe : ${(e as Error).message}`); }
    }
    try {
      const stickers = await api<{ emoji?: string; custom_emoji_id?: string }[]>('getForumTopicIconStickers');
      const PREF: Record<TeamId, string[]> = { video: ['🎬', '🎥', '📹'], infra: ['💻', '🛠', '⚙️', '🔧'], business: ['💼', '💰', '📈'], maison: ['🏠', '🏡'], projets: ['📋', '📝', '✅'], loisirs: ['🎮', '🕹', '✈️', '🍿'] };
      for (const [key, thread] of Object.entries(g.topics) as [TeamId, number][]) {
        const icon = PREF[key].map((e) => stickers.find((s) => s.emoji?.replace(/\uFE0F/g, '') === e.replace(/\uFE0F/g, ''))).find(Boolean);
        if (icon?.custom_emoji_id) await api('editForumTopic', { chat_id: g.chat, message_thread_id: thread, icon_custom_emoji_id: icon.custom_emoji_id }).catch((e: Error) => d.log(`Telegram : icône ${key} : ${e.message}`));
      }
    } catch (e) { d.log(`Telegram : icônes des sujets : ${(e as Error).message}`); }
    saveGroupe({ ...g, decor: true });
  }
  setTimeout(() => void decorate(), 5000);

  return {
    /**
     * Un message du QG pour Aymeric (alertes, routines), signé par son agent. Avec le groupe, il part dans le sujet du
     * domaine de l'agent (le Sysadmin dans « Tech », le Stagiaire dans « Maison ») ; sinon, en privé.
     */
    notify: async (text: string, from?: string) => {
      if (!d.chatId) throw new Error('TELEGRAM_CHAT_ID vide dans .env');
      const w = whereFor(domainOf(d.teams ?? [], from) ?? 'general');
      const head = w.key === 'prive' ? '' : by(w, from);
      const brief = await short(text);
      for (const [i, part] of chunks(w.key === 'prive' ? signe(brief, nameOf(from)) : brief).entries()) await send((i === 0 ? head : '') + md(part), {}, w);
      // une alerte fait partie de la conversation de son sujet : « répare-le » juste après sait de quoi on parle
      if (from) keep('(message spontané)', text, from, w);
      return { sent: true };
    },
    /** Un rappel court, tel quel (sans résumé, qui retirerait le lien), avec un bouton vers la page (relance de lecture). */
    rappel: async (text: string, lien: { label: string; url: string }, from?: string) => {
      if (!d.chatId) throw new Error('TELEGRAM_CHAT_ID vide dans .env');
      const w = whereFor(domainOf(d.teams ?? [], from) ?? 'general');
      const body = w.key === 'prive' ? signe(text, nameOf(from)) : text;
      await send(by(w, from) + md(body), { reply_markup: { inline_keyboard: [[{ text: lien.label, url: lien.url }]] } }, w);
      if (from) keep('(message spontané)', text, from, w);
      return { sent: true };
    },
    /** Un film fini sur Plex : le Vidéothécaire demande la note dans son sujet, sans résumé (les boutons font tout). */
    filmVu: async (f: FilmVu, from = 'videothecaire') => {
      if (!d.chatId) throw new Error('TELEGRAM_CHAT_ID vide dans .env');
      const w = whereFor(domainOf(d.teams ?? [], from) ?? 'general');
      const text = by(w, from) + filmVuText(f);
      const markup = { reply_markup: noteButtons(f.workId) };
      if (f.poster) {
        try { await apiFor(w)('sendPhoto', { ...at(w), photo: f.poster, caption: text, parse_mode: 'HTML', ...markup }); return { sent: true }; }
        catch { /* affiche refusée par Telegram : le texte seul */ }
      }
      await send(text, markup, w);
      return { sent: true };
    },
  };
}
