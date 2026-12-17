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

/** La mémoire de la conversation : les 3 derniers échanges, oubliés après 12 h de silence. */
export function remember(history: Turn[], turn: Turn, now = Date.now()): Turn[] {
  return [...fresh(history, now), turn].slice(-3);
}
export function fresh(history: Turn[], now = Date.now()): Turn[] {
  const last = history.at(-1);
  return last && now - Date.parse(last.at) < 12 * 3600_000 ? history : [];
}

const MEMORY = join(homedir(), 'Library/Caches/qg-aylabs/telegram-conversation.json');

export function startTelegram(d: TelegramDeps) {
  let history: Turn[] = [];
  try { history = JSON.parse(readFileSync(MEMORY, 'utf8')) as Turn[]; } catch { /* première conversation */ }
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
          keep(text, `(propose une session de travail avec ${c!.name})`, c!.id);
          await send(`Ça demande une vraie session de travail (${esc(c!.name)}).`, {
            reply_markup: { inline_keyboard: [[{ text: 'Lancer la session', callback_data: `s:${ask.id}:${c!.id}` }]] },
          });
          return;
        case 'open':
          await send(`Ça se fait dans ${esc(c!.open!.label)}.`, { reply_markup: { inline_keyboard: [[{ text: 'Ouvrir', url: c!.open!.url }]] } });
          return;
        default:
          await send(esc(ask.status === 'error' ? `Je n’ai pas pu m’en occuper : ${ask.error ?? 'erreur'}` : ask.why || 'Personne ne sait faire ça pour l’instant.'));
      }
    });
  }

  async function onCallback(c: TgCallback) {
    if (!mine(c.from)) return;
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
