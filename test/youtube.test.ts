import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { json3Text, likesOf, parseCount, parseSearch, pickTrack, searchUrl, secondsToDuration, shortLabel, youtubeIdOf } from '../moteur/youtube.ts';
import { handle, type Deps } from '../moteur/veille-mcp.ts';

test('YouTube : les nombres de la page', () => {
  assert.equal(parseCount('1.23M subscribers'), 1_230_000);
  assert.equal(parseCount('1,234'), 1234);
  assert.equal(parseCount('12K'), 12_000);
  assert.equal(parseCount('No views'), 0);
  assert.equal(parseCount('1,234,567 views'), 1_234_567);
  assert.equal(parseCount('2.5B'), 2_500_000_000);
  assert.equal(parseCount('342 Comments'), 342);
  assert.equal(parseCount('1.5 thousand views'), 1500);
  assert.equal(parseCount('2 million'), 2_000_000);
  assert.equal(parseCount('abc'), null);
  assert.equal(parseCount(''), null);
  assert.equal(parseCount(null), null);
  assert.equal(likesOf('like this video along with 1,234 other people'), 1235);
  assert.equal(likesOf('12K likes'), 12_000);
  assert.equal(likesOf('Like'), null);
});

test('YouTube : id d’une vidéo', () => {
  const id = 'dQw4w9WgXcQ';
  for (const ok of [`https://www.youtube.com/watch?v=${id}`, `https://youtube.com/watch?v=${id}&t=42s`, `https://m.youtube.com/watch?feature=share&v=${id}`,
    `https://youtu.be/${id}?si=abc`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`, `www.youtube.com/watch?v=${id}`, id]) {
    assert.equal(youtubeIdOf(ok), id, ok);
  }
  for (const ko of ['https://vimeo.com/123', `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://www.youtube.com/watch?v=court',
    'https://www.youtube.com/@AyLabs', `javascript:alert('${id}')`, '', 'dQw4w9WgXc']) {
    assert.equal(youtubeIdOf(ko), null, ko);
  }
});

test('YouTube : durées', () => {
  assert.equal(secondsToDuration(754), '12:34');
  assert.equal(secondsToDuration(3725), '1:02:05');
  assert.equal(secondsToDuration(5), '0:05');
});

test('YouTube : recherche, sous-titres', () => {
  assert.match(searchUrl('home assistant', 'week'), /search_query=home\+assistant&sp=EgIIAw%3D%3D&hl=en&gl=FR$/);
  assert.doesNotMatch(searchUrl('x'), /sp=/);
  assert.deepEqual(shortLabel('Unlock an Old Echo Dot, 1.5 thousand views, 1 day ago - play Short'), { title: 'Unlock an Old Echo Dot', views: 1500, published: '1 day ago' });
  const data = { contents: [{ reelItemRenderer: { videoId: 'abcdefghijk', headline: { simpleText: 'Un short' }, viewCountText: { simpleText: '12K views' } } }, { videoRenderer: {
    videoId: 'dQw4w9WgXcQ', title: { runs: [{ text: 'Titre' }] }, publishedTimeText: { simpleText: '3 days ago' },
    viewCountText: { simpleText: '1,234 views' }, lengthText: { simpleText: '12:34' },
    ownerText: { runs: [{ text: 'Chaîne', navigationEndpoint: { browseEndpoint: { canonicalBaseUrl: '/@chaine' } } }] },
  } }] };
  assert.deepEqual(parseSearch(data), [
    { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', youtubeId: 'dQw4w9WgXcQ', title: 'Titre', channel: 'Chaîne', channelUrl: 'https://www.youtube.com/@chaine',
      published: '3 days ago', views: 1234, duration: '12:34', short: false },
    { url: 'https://www.youtube.com/shorts/abcdefghijk', youtubeId: 'abcdefghijk', title: 'Un short', channel: '', channelUrl: null,
      published: null, views: 12_000, duration: null, short: true },
  ]);
  assert.equal(pickTrack([{ languageCode: 'de' }, { languageCode: 'en', kind: 'asr' }, { languageCode: 'en' }])?.languageCode, 'en');
  assert.equal(pickTrack([{ languageCode: 'en' }, { languageCode: 'fr', kind: 'asr' }])?.languageCode, 'fr');
  assert.equal(pickTrack([]), null);
  assert.equal(json3Text({ events: [{ segs: [{ utf8: 'Bonjour' }, { utf8: ' à' }] }, { segs: [{ utf8: '\n' }] }, { segs: [{ utf8: 'tous' }] }] }), 'Bonjour à tous');
});

// --- Serveur MCP ----------------------------------------------------------------------------------------------------

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'veille-')), 'journal.jsonl');

function deps(over: Partial<Deps> & { responses?: { status: number; body: string; type?: string }[] } = {}): Deps & { calls: { url: string; init: RequestInit }[] } {
  const calls: { url: string; init: RequestInit }[] = [];
  const responses = over.responses ?? [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift() ?? { status: 201, body: '{"ok":true}' };
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.type ?? 'application/json' } });
  }) as unknown as typeof fetch;
  return {
    search: async () => [{ youtubeId: 'x' }], video: async () => ({ title: 'v' }), fetch: fake,
    newsUrl: 'https://news.test', newsToken: 'jeton', journal: tmp(), max: 2, done: new Set(), calls, ...over,
  };
}

const call = (id: number, name: string, args: Record<string, unknown>) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const lines = (file: string | null) => (file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const resultOf = (r: unknown) => (r as { result: { content: { text: string }[]; isError?: boolean } }).result;

test('Veille MCP : initialize, liste des outils, méthodes inconnues', async () => {
  const d = deps();
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {} } }, d);
  assert.deepEqual(init, { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'veille-youtube', version: '1.0.0' } } });
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, d), null);
  assert.deepEqual(await handle({ jsonrpc: '2.0', id: 2, method: 'ping' }, d), { jsonrpc: '2.0', id: 2, result: {} });
  const list = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, d);
  const tools = (list as { result: { tools: { name: string; inputSchema: { type: string } }[] } }).result.tools;
  assert.deepEqual(tools.map((t) => t.name), ['youtube_recherche', 'youtube_video', 'news_publier']);
  for (const t of tools) assert.equal(t.inputSchema.type, 'object');
  assert.deepEqual(await handle({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, d), { jsonrpc: '2.0', id: 4, error: { code: -32601, message: 'méthode inconnue : resources/list' } });
  assert.equal((await handle(call(5, 'bash', {}), d))?.error?.code, -32602);
});

test('Veille MCP : recherche et page, adresses refusées', async () => {
  const seen: unknown[] = [];
  const d = deps({ search: async (q, l, p) => { seen.push([q, l, p]); return [{ youtubeId: 'a' }]; } });
  const r = resultOf(await handle(call(1, 'youtube_recherche', { query: 'home assistant', limit: 99 }), d));
  assert.deepEqual(JSON.parse(r.content[0]!.text), [{ youtubeId: 'a' }]);
  assert.deepEqual(seen, [['home assistant', 20, 'month']]);
  assert.equal(resultOf(await handle(call(2, 'youtube_video', { url: 'https://evil.com/x' }), d)).isError, true);
  const failing = deps({ video: async () => { throw new Error('vidéo privée'); } });
  const ko = resultOf(await handle(call(3, 'youtube_video', { url: 'https://youtu.be/dQw4w9WgXcQ' }), failing));
  assert.deepEqual(ko, { content: [{ type: 'text', text: 'vidéo privée' }], isError: true });
});

test('Veille MCP : publier dans News (2xx → journal, 409 → refus sans ligne)', async () => {
  const d = deps({ responses: [{ status: 201, body: '{"ok":true}' }, { status: 409, body: '{"error":"Créateur à éviter (déjà vu) : passe à une autre vidéo"}' }] });
  const body = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', status: 'done', title: 'T', takeaways: ['a'] };
  const ok = resultOf(await handle(call(1, 'news_publier', body), d));
  assert.equal(ok.isError, undefined);
  assert.match(ok.content[0]!.text, /^publiée/);
  assert.equal(d.calls[0]!.url, 'https://news.test/api/agent/videos');
  assert.equal(new Headers(d.calls[0]!.init.headers).get('authorization'), 'Bearer jeton');
  assert.deepEqual(JSON.parse(String(d.calls[0]!.init.body)), body);
  const [line] = lines(d.journal);
  assert.equal(line.youtubeId, 'dQw4w9WgXcQ');
  assert.equal(line.status, 'done');
  assert.deepEqual(line.body, body);
  assert.ok(!Number.isNaN(Date.parse(line.at)));

  const refused = resultOf(await handle(call(2, 'news_publier', { ...body, url: 'https://youtu.be/abcdefghijk' }), d));
  assert.deepEqual(refused, { content: [{ type: 'text', text: 'Créateur à éviter (déjà vu) : passe à une autre vidéo' }], isError: true });
  assert.equal(lines(d.journal).length, 1);
  assert.equal(d.done.size, 1, 'un refus ne compte pas dans le plafond');
});

test('Veille MCP : page HTML de Pangolin → erreur claire', async () => {
  const d = deps({ responses: [{ status: 200, body: '<!doctype html><html>login</html>', type: 'text/html' }] });
  const r = resultOf(await handle(call(1, 'news_publier', { url: 'https://youtu.be/dQw4w9WgXcQ', status: 'done' }), d));
  assert.equal(r.isError, true);
  assert.match(r.content[0]!.text, /Pangolin/);
  assert.equal(lines(d.journal).length, 0);
});

test('Veille MCP : plafond de la nuit (la même vidéo republiée ne compte pas)', async () => {
  const d = deps({ max: 2 });
  const pub = (id: number, vid: string, status = 'done') => handle(call(id, 'news_publier', { url: `https://youtu.be/${vid}`, status }), d).then(resultOf);
  assert.equal((await pub(1, 'aaaaaaaaaaa')).isError, undefined);
  assert.equal((await pub(2, 'bbbbbbbbbbb')).isError, undefined);
  assert.equal((await pub(3, 'aaaaaaaaaaa')).isError, undefined, 'republier ne compte pas deux fois');
  assert.equal((await pub(4, 'ccccccccccc', 'failed')).isError, undefined, 'un échec noté ne compte pas');
  const calls = d.calls.length;
  const capped = await pub(5, 'ddddddddddd');
  assert.deepEqual(capped, { content: [{ type: 'text', text: 'plafond de 2 vidéos atteint pour cette nuit : arrête-toi' }], isError: true });
  assert.equal(d.calls.length, calls, 'pas d’appel réseau au-delà du plafond');
  assert.deepEqual(lines(d.journal).map((l) => [l.youtubeId, l.status]), [['aaaaaaaaaaa', 'done'], ['bbbbbbbbbbb', 'done'], ['aaaaaaaaaaa', 'done'], ['ccccccccccc', 'failed']]);
});
