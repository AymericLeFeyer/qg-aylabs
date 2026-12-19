// Le guichet Telegram du Standardiste, dans le moteur du Mac. Le moteur interroge Telegram (long polling) :
// rien à ouvrir sur internet. Seul le compte TELEGRAM_CHAT_ID est servi ; les autres sont ignorés.
// Un message (texte ou vocal, transcrit par Whisper sur le Mac) devient une demande au QG, comme la page
// « Demander » ; la réponse arrive avec des boutons : réponse directe, session, page de l'appli.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Ask, AskCard, Turn } from '../shared/types.ts';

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
  log: (msg: string) => void;
}

interface TgUser { id: number; username?: string; first_name?: string }
interface TgMessage { message_id: number; chat: { id: number }; from?: TgUser; text?: string; voice?: { file_id: string; mime_type?: string; duration: number }; audio?: { file_id: string; mime_type?: string } }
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

/** « Il en est où ? », « tu vois… », « il tourne ? » : une question sur l'état, pas une demande de travail. */
export function isStateQuestion(text: string): boolean {
  const t = text.toLowerCase().replace(/[’']/g, "'");
  return /(o[uù] en (est|sont|es)|en est o[uù]|il en est|ça avance|ca avance|ça donne quoi|il (tourne|travaille|bosse)|tu (vois|tournes|travailles|bosses)|(est|sont)[- ](il|elle|ils|elles) (en train|au travail|en cours)|en cours|non \?|c'est fini|t'as fini|il a fini|tu as fini|quel état|état d)/.test(t)
    && !/\b(lance|ouvre|fais|fait|corrige|modifie|monte|refais|ajoute|change|supprime|enlève)[- ]/.test(t);
}

/** Coupe un long texte en messages Telegram (4096 caractères au plus), aux sauts de ligne si possible. */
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

/** Une demande Telegram en erreur : gardée (texte et conversation d'alors) pour la relancer d'un bouton. */
export interface Failed { id: string; text: string; history: Turn[]; error: string; at: string; recalled?: boolean }
/** Les demandes à garder : 20 au plus, celles des dernières 24 h. */
export function keepFailed(list: Failed[], f: Failed, now = Date.now()): Failed[] {
  return [...list.filter((x) => now - Date.parse(x.at) < 24 * 3600_000 && x.id !== f.id), f].slice(-20);
}
/** Au redémarrage : celles des dernières heures pas encore rappelées. */
export function toRecall(list: Failed[], now = Date.now(), hours = 6): Failed[] {
  return list.filter((x) => !x.recalled && now - Date.parse(x.at) < hours * 3600_000);
}
const retryButton = (id: string) => ({ reply_markup: { inline_keyboard: [[{ text: 'Relancer', callback_data: `x:${id}` }]] } });

export function startTelegram(d: TelegramDeps) {
  let history: Turn[] = [];
  try { history = JSON.parse(readFileSync(MEMORY, 'utf8')) as Turn[]; } catch { /* première conversation */ }
  const readFailed = (): Failed[] => { try { return JSON.parse(readFileSync(FAILED, 'utf8')) as Failed[]; } catch { return []; } };
  const writeFailed = (list: Failed[]) => { try { mkdirSync(join(FAILED, '..'), { recursive: true }); writeFileSync(FAILED, JSON.stringify(list), { mode: 0o600 }); } catch { /* en mémoire seulement */ } };
  /** La demande a échoué : on la garde, et le message d'erreur porte un bouton « Relancer ». */
  const failed = async (text: string, before: Turn[], error: string) => {
    const f: Failed = { id: Math.random().toString(36).slice(2, 10), text: text.slice(0, 4000), history: before, error: error.slice(0, 300), at: new Date().toISOString() };
    writeFailed(keepFailed(readFailed(), f));
    await send(`Je n’ai pas pu m’en occuper : ${esc(f.error)}\n\nQuand c’est réparé, relance-la d’un clic.`, retryButton(f.id));
  };
  const keep = (text: string, answer: string, agent: string | null) => {
    history = remember(history, { text: text.slice(0, 4000), answer: answer.slice(0, 8000), agent, at: new Date().toISOString() });
    try { mkdirSync(join(MEMORY, '..'), { recursive: true }); writeFileSync(MEMORY, JSON.stringify(history), { mode: 0o600 }); } catch { /* en mémoire seulement */ }
  };
  const api = async <T>(method: string, body: Record<string, unknown> = {}): Promise<T> => {
    const res = await fetch(`https://api.telegram.org/bot${d.token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const r = await res.json() as { ok: boolean; result: T; description?: string };
    if (!r.ok) throw new Error(`Telegram ${method} : ${r.description ?? res.status}`);
    return r.result;
  };
  const send = (text: string, extra: Record<string, unknown> = {}) =>
    api('sendMessage', { chat_id: d.chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra });
  const mine = (u?: TgUser) => !!d.chatId && String(u?.id) === d.chatId;

  async function download(fileId: string): Promise<Buffer> {
    const f = await api<{ file_path: string; file_size?: number }>('getFile', { file_id: fileId });
    if ((f.file_size ?? 0) > 20e6) throw new Error('Vocal trop long');
    const res = await fetch(`https://api.telegram.org/file/bot${d.token}/${f.file_path}`);
    if (!res.ok) throw new Error(`téléchargement du vocal (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** « en train d'écrire… » tant que la réponse se prépare (Telegram l'efface au bout de 5 s). */
  async function typing<T>(work: () => Promise<T>): Promise<T> {
    const tick = () => api('sendChatAction', { chat_id: d.chatId, action: 'typing' }).catch(() => {});
    void tick();
    const timer = setInterval(tick, 4500);
    try { return await work(); } finally { clearInterval(timer); }
  }
  // un lien vers localhost ne s'ouvre pas sur le téléphone (et Telegram le refuse) : pas de lien en local
  const details = (askId: string) => (/localhost|127\.0\.0\.1/.test(d.publicUrl) ? '' : `\n\n<a href="${esc(`${d.publicUrl}/demander?ask=${askId}`)}">Détails</a>`);

  async function onMessage(m: TgMessage) {
    if (!mine(m.from)) {
      d.log(`Telegram : message de ${m.from?.id} (${m.from?.username ?? m.from?.first_name ?? '?'}) ignoré`);
      if (!d.chatId) await api('sendMessage', { chat_id: m.chat.id, text: `Bot privé. Ton identifiant Telegram : ${m.from?.id}` }).catch(() => {});
      return;
    }
    if (m.text === '/start') { await send('Salut ! Écris-moi ou envoie un vocal. /nouveau pour repartir de zéro.'); return; }
    if (m.text === '/nouveau') {
      history = [];
      try { writeFileSync(MEMORY, '[]'); } catch { /* rien à oublier */ }
      await send('C’est noté, on repart de zéro.');
      return;
    }
    await typing(async () => {
      let text = m.text?.trim() ?? '';
      const voice = m.voice ?? m.audio;
      if (voice) text = await d.transcribe(await download(voice.file_id), voice.mime_type || 'audio/ogg');
      if (text.length < 2) { await send(voice ? 'Je n’ai rien entendu dans ce vocal.' : 'Dis-m’en un peu plus ?'); return; }
      const before = fresh(history);
      // une erreur (moteur cassé, QG injoignable) : la demande n'est pas perdue, un bouton la relance
      await handle(text, before).catch((e: Error) => failed(text, before, e.message));
    });
  }

  async function handle(text: string, before: Turn[]) {
    {
      const { ask, cards } = await d.qg<{ ask: Ask; cards: AskCard[] }>('/api/moteur/asks', { text: text.slice(0, 4000), history: before });
      const c = cards[0];
      switch (plan(ask, cards)) {
        case 'reply': {
          const { ask: done } = await d.qg<{ ask: Ask }>(`/api/moteur/asks/${ask.id}/go`, { agent: c!.id, mode: 'reply', history: before });
          keep(text, done.answer || '', c!.id);
          const parts = chunks(done.answer || 'Je n’ai pas de réponse.');
          // un agent qui a aussi une session : le bouton sous sa réponse, si ça demande du vrai travail
          const session = c!.launch ? { reply_markup: { inline_keyboard: [[{ text: `Session avec ${c!.name}`, callback_data: `s:${ask.id}:${c!.id}` }]] } } : {};
          for (const [i, part] of parts.entries()) {
            const last = i === parts.length - 1;
            await send(esc(part) + (last ? details(ask.id) : ''), last ? session : {});
          }
          return;
        }
        case 'launch':
        case 'open': {
          // une question d'état (« il en est où ? ») : d'abord ce que le QG sait, puis le bouton pour le vrai travail
          const etat = isStateQuestion(text) && d.etat ? await d.etat(c!.id).catch((e: Error) => { d.log(`Telegram : état de ${c!.id} : ${e.message}`); return ''; }) : '';
          const button = c!.launch
            ? { reply_markup: { inline_keyboard: [[{ text: etat ? `Session avec ${c!.name}` : 'Lancer la session', callback_data: `s:${ask.id}:${c!.id}` }]] } }
            : { reply_markup: { inline_keyboard: [[{ text: 'Ouvrir', url: c!.open!.url }]] } };
          // les agents de « also » qui savent répondre le font quand même (une remarque pour l'Améliorateur…)
          let also = '';
          if (ask.also?.length) {
            const { ask: withAlso } = await d.qg<{ ask: Ask }>(`/api/moteur/asks/${ask.id}/also`, { history: before });
            also = withAlso.answer ?? '';
            for (const part of chunks(also)) await send(esc(part));
          }
          const said = etat ? `Ce que le QG sait de ${c!.name} :\n${etat}` : c!.launch ? `(propose une session de travail avec ${c!.name})` : `(propose ${c!.open!.label})`;
          keep(text, also ? `${also}\n\n${said}` : said, c!.id);
          if (etat) await send(`Ce que je sais de ${esc(c!.name)} maintenant :\n${esc(etat)}`, button);
          else if (c!.launch) await send(`Ça demande une vraie session de travail (${esc(c!.name)}).`, button);
          else await send(`Ça se fait dans ${esc(c!.open!.label)}.`, button);
          return;
        }
        default:
          if (ask.status === 'error') await failed(text, before, ask.error ?? 'erreur');
          else await send(esc(ask.why || 'Personne ne sait faire ça pour l’instant.'));
      }
    }
  }

  /** « Relancer » : la demande gardée repart, avec la conversation d'alors. */
  async function retry(c: TgCallback, id: string) {
    const list = readFailed();
    const f = list.find((x) => x.id === id);
    await api('answerCallbackQuery', { callback_query_id: c.id, text: f ? 'Je la relance…' : 'Elle n’est plus gardée (plus de 24 h).' }).catch(() => {});
    if (!f) return;
    writeFailed(list.filter((x) => x.id !== id));
    if (c.message) await api('editMessageReplyMarkup', { chat_id: d.chatId, message_id: c.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await send(`Je relance : « ${esc(f.text.slice(0, 300))} »`);
    await typing(() => handle(f.text, f.history.length ? f.history : fresh(history)).catch((e: Error) => failed(f.text, f.history, e.message)));
  }

  /** Au démarrage du moteur : les demandes en erreur des dernières heures, chacune avec son bouton. */
  async function recall() {
    const list = readFailed();
    const due = toRecall(list);
    if (!due.length) return;
    await send(`${due.length > 1 ? `${due.length} demandes ont échoué` : 'Une demande a échoué'} avant le redémarrage du moteur :`);
    for (const f of due) await send(`« ${esc(f.text.slice(0, 300))} »\n(${esc(f.error.slice(0, 160))})`, retryButton(f.id));
    writeFailed(list.map((x) => (due.includes(x) ? { ...x, recalled: true } : x)));
  }

  async function onCallback(c: TgCallback) {
    if (!mine(c.from)) return;
    const x = /^x:([a-z0-9]{1,12})$/.exec(c.data ?? '');
    if (x) { await retry(c, x[1]!); return; }
    const m = /^s:([\w-]{1,40}):([\w-]{1,40})$/.exec(c.data ?? '');
    if (!m) return;
    const [, askId, agent] = m;
    await api('answerCallbackQuery', { callback_query_id: c.id, text: 'Je lance la session…' }).catch(() => {});
    // l'échange en cours (celui du bouton) fait partie de ce que la session doit savoir
    await d.qg(`/api/moteur/asks/${askId}/go`, { agent, mode: 'launch', history: fresh(history) });
    if (c.message) await api('editMessageReplyMarkup', { chat_id: d.chatId, message_id: c.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    await send('Session lancée. Reprends-la dans l’appli Claude, onglet Code.');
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
    d.log(`Telegram : @${me.username} écoute${d.chatId ? '' : ' (TELEGRAM_CHAT_ID vide : il ne sert personne)'}`);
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
          if (d.chatId) await send(`Ça n’a pas marché : ${esc(e.message.slice(0, 300))}`).catch(() => {});
        });
      }
    }
  }
  void loop().catch((e: Error) => d.log(`Telegram arrêté : ${e.message}`));

  return {
    /** Un message du QG pour Aymeric (alertes, routines). */
    notify: async (text: string, from?: string) => {
      if (!d.chatId) throw new Error('TELEGRAM_CHAT_ID vide dans .env');
      for (const part of chunks(text)) await api('sendMessage', { chat_id: d.chatId, text: part });
      // une alerte fait partie de la conversation : « répare-le » juste après sait de quoi on parle
      if (from) keep('(message spontané)', text, from);
      return { sent: true };
    },
  };
}
