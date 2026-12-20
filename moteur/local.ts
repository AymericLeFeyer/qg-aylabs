// Le serveur local du moteur (127.0.0.1 seulement, jamais exposé) : les applis du Mac qui font travailler des agents
// (Montage Studio) y disent qui travaille (bulles du labo) et y envoient un message Telegram pour Aymeric.
//   POST /actifs  {source, list:[{agent, text, step}]}  la liste complète de cette appli (vide = plus personne)
//   POST /notify  {text, from?}                          un message Telegram (from = id de l'agent qui parle)
//   GET  /chantiers                                      les sessions Claude Code actives dans ~/Git (moteur/chantiers.ts)
//   POST /journal  {daily?, theme?}                      le Journaliste écrit l'édition maintenant (réponse tout de suite, Telegram à la fin)
//   POST /podcast {date?}                                le podcast vidéo du daily maintenant (la dernière quotidienne, ou celle du jour donné)
//   POST /ci                                             la ronde CI du Veilleur maintenant (réponse tout de suite, Telegram s'il y a du neuf)
import http from 'node:http';
import { reportExterne, type ActifExterne } from './actifs.ts';
import { chantiers } from './chantiers.ts';

export const LOCAL_PORT = Number(process.env.MOTEUR_LOCAL_PORT || 3290);

export function startLocal(opts: { notify: ((text: string, from?: string) => Promise<unknown>) | null; journal?: (o: { daily?: boolean; theme?: string | null }) => Promise<string>; podcast?: (date?: string) => Promise<string>; ci?: () => Promise<string>; log: (m: string) => void }): void {
  const server = http.createServer((req, res) => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      try {
        const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
        if (req.method === 'GET' && req.url === '/chantiers') return send(200, chantiers());
        if (req.method === 'POST' && req.url === '/actifs') {
          const source = String(body.source ?? '').slice(0, 60);
          const list = Array.isArray(body.list) ? (body.list as ActifExterne[]).filter((a) => a && typeof a.agent === 'string').slice(0, 20) : [];
          if (!source) return send(400, { error: 'source manquante' });
          reportExterne(source, list);
          return send(200, { ok: true });
        }
        if (req.method === 'POST' && req.url === '/notify') {
          const text = String(body.text ?? '').trim().slice(0, 3500);
          if (!text) return send(400, { error: 'texte vide' });
          if (!opts.notify) return send(503, { error: 'Telegram n’est pas réglé sur le moteur' });
          await opts.notify(text, typeof body.from === 'string' ? body.from : undefined);
          return send(200, { sent: true });
        }
        if (req.method === 'POST' && req.url === '/journal' && opts.journal) {
          const o: { daily?: boolean; theme?: string | null } = {};
          if (typeof body.daily === 'boolean') o.daily = body.daily;
          if (typeof body.theme === 'string' && /^[a-z0-9-]{1,40}$/.test(body.theme)) o.theme = body.theme;
          if (body.theme === null) o.theme = null;
          void opts.journal(o).then((t) => opts.log(`Journaliste (à la main) : ${t.split('\n')[0]}`), (e: Error) => opts.log(`Journaliste (à la main) : ${e.message}`));
          return send(202, { started: true });
        }
        if (req.method === 'POST' && req.url === '/podcast' && opts.podcast) {
          const date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : undefined;
          void opts.podcast(date).then((t) => opts.log(`podcast (à la main) : ${t.split('\n')[0]}`), (e: Error) => opts.log(`podcast (à la main) : ${e.message}`));
          return send(202, { started: true });
        }
        if (req.method === 'POST' && req.url === '/ci' && opts.ci) {
          void opts.ci().then((t) => opts.log(`ronde CI (à la main) : ${t}`));
          return send(202, { started: true });
        }
        send(404, { error: 'inconnu' });
      } catch (e) { send(500, { error: (e as Error).message }); }
    });
  });
  server.on('error', (e) => opts.log(`serveur local : ${e.message}`));
  server.listen(LOCAL_PORT, '127.0.0.1', () => opts.log(`serveur local sur 127.0.0.1:${LOCAL_PORT}`));
}
