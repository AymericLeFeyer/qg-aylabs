import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filmVu, noteWatched } from '../server/watched.ts';
import { filmNoteText, filmVuText, noteButtons } from '../moteur/telegram.ts';

const ID = '42ae57c4-964e-4f93-8a5d-4b247137f15c';

test('Watched → Vidéothécaire : le film est vérifié, l’affiche ne vient que de TMDb', () => {
  const f = filmVu({ workId: ID, title: 'Avengers', year: 2012, rating: null, poster: 'https://image.tmdb.org/t/p/w342/a.jpg', viewings: 1 });
  assert.equal(f.title, 'Avengers');
  assert.throws(() => filmVu({ workId: ID, title: 'X', poster: 'https://evil.example/a.jpg' }));
  assert.throws(() => filmVu({ workId: '../admin', title: 'X' }));
});

test('les boutons de note : 1 à 10 et « à revoir », sous la limite de 64 octets de Telegram', () => {
  const k = noteButtons(ID).inline_keyboard.flat();
  assert.deepEqual(k.map((b) => b.callback_data.split(':')[2]), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'r']);
  assert.ok(k.every((b) => Buffer.byteLength(b.callback_data) <= 64));
  assert.match(filmVuText({ workId: ID, title: 'Iron Man <3', year: 2008, rating: 9, poster: null, viewings: 2 }), /Iron Man &lt;3.*\(2008\)[\s\S]*9\/10/);
  assert.match(filmNoteText('Thor', 7), /Thor<\/b> : 7\/10/);
  assert.match(filmNoteText('Thor', 'a_revoir'), /à revoir/);
});

test('la note repart vers Watched : PATCH rating, ou pending « à revoir » ; une erreur de Watched remonte', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const ok = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ title: 'Avengers' }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await noteWatched({ workId: ID, note: 8 }, ok), { title: 'Avengers' });
  await noteWatched({ workId: ID, note: 'a_revoir' }, ok);
  assert.match(calls[0]!.url, new RegExp(`/api/works/${ID}$`));
  assert.deepEqual(calls.map((c) => c.body), [{ rating: 8 }, { pending: 'a_revoir' }]);
  await assert.rejects(noteWatched({ workId: ID, note: 11 }, ok));
  const ko = (async () => new Response(JSON.stringify({ error: 'Introuvable' }), { status: 404 })) as unknown as typeof fetch;
  await assert.rejects(noteWatched({ workId: ID, note: 5 }, ko), /Introuvable/);
});
