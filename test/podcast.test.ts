import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE, FPS, VOICES, assemble, assignVoices, cleanForSpeech, dossierSegments, envelope, fitToDuration, jourFrom, jourText, parseMeteo, podcastPrompt, PODCAST_SYSTEM, parseScript, parseScriptFull, placeCards, sentences, toWav } from '../moteur/podcast.ts';

test('podcast : une voix par agent, retenue d’une édition à l’autre', () => {
  const first = assignVoices(['chef-tech', 'journaliste', 'chef-projet'], {});
  assert.equal(first.changed, true);
  assert.equal(first.map.journaliste, 'siwis', 'le Journaliste garde la voix la plus claire');
  assert.equal(new Set(Object.values(first.map)).size, 3, 'trois voix différentes');
  // le lendemain : mêmes voix, plus une pour le nouveau venu, rien d'autre ne bouge
  const next = assignVoices(['chef-projet', 'chef-loisirs', 'journaliste', 'chef-tech'], first.map);
  for (const a of ['chef-tech', 'journaliste', 'chef-projet']) assert.equal(next.map[a], first.map[a]);
  assert.ok(next.map['chef-loisirs'] && !Object.values(first.map).includes(next.map['chef-loisirs']!));
  assert.equal(assignVoices(['chef-tech'], next.map).changed, false);
  // une voix retirée de la liste est réattribuée
  assert.notEqual(assignVoices(['chef-tech'], { 'chef-tech': 'voix-disparue' }).map['chef-tech'], 'voix-disparue');
  // plus d'agents que de voix : ça reboucle sans planter
  const many = assignVoices(Array.from({ length: VOICES.length + 3 }, (_, i) => `a${i}`), {});
  assert.equal(Object.keys(many.map).length, VOICES.length + 3);
});

test('podcast : le script, nettoyé pour la voix', () => {
  const raw = 'voilà\n```podcast\n{"segments":[{"agent":"journaliste","text":"Bonjour **Aymeric** 👋 ! 92 % des [stacks](https://x.y) vont bien."},{"agent":"inconnu","text":"rien"},{"agent":"chef-tech","text":"Proxmox coince."}]}\n```';
  const s = parseScript(raw, new Set(['journaliste', 'chef-tech']));
  assert.deepEqual(s.map((x) => x.agent), ['journaliste', 'chef-tech']);
  assert.equal(s[0]!.text, 'Bonjour Aymeric ! 92 pour cent des stacks vont bien.');
  assert.throws(() => parseScript('```podcast\n{"segments":[]}\n```', new Set(['journaliste'])));
  assert.equal(cleanForSpeech('voir https://news.lefeyer.fr ## ok'), 'voir ok');
});

test('podcast : les phrases (une synthèse chacune)', () => {
  assert.deepEqual(sentences('Bonjour Aymeric. Oui. Les sauvegardes échouent ! Et après ?'), ['Bonjour Aymeric. Oui.', 'Les sauvegardes échouent ! Et après ?']);
  assert.deepEqual(sentences('Sans point final'), ['Sans point final']);
});

test('podcast : 5 minutes au plus, les dernières prises de parole sautent, la conclusion reste', () => {
  const t = (agent: string, seconds: number) => ({ agent, seconds });
  const turns = [t('journaliste', 40), t('chef-tech', 90), t('chef-projet', 90), t('chef-maison', 90), t('journaliste', 20)];
  const { kept, dropped } = fitToDuration(turns, 300, 5);
  assert.deepEqual(kept.map((x) => x.agent), ['journaliste', 'chef-tech', 'chef-projet', 'journaliste']);
  assert.deepEqual(dropped.map((x) => x.agent), ['chef-maison']);
  assert.ok(5 + kept.reduce((s, x) => s + x.seconds, 0) <= 300);
  assert.equal(fitToDuration(turns.slice(0, 2), 300, 5).dropped.length, 0);
});

test('podcast : le son monté, la frise et la bouche', () => {
  const tone = (s: number) => Float32Array.from({ length: Math.round(s * RATE) }, (_, i) => 0.3 * Math.sin(i / 10));
  const { audio, turns, voiced } = assemble([
    { agent: 'journaliste', lines: [{ text: 'Bonjour.', audio: tone(1) }, { text: 'Voici.', audio: tone(0.5) }] },
    { agent: 'chef-tech', lines: [{ text: 'Proxmox.', audio: tone(1) }] },
  ]);
  assert.equal(turns.length, 2);
  assert.ok(turns[0]!.from > 2 * FPS, 'le jingle passe avant');
  assert.ok(turns[1]!.from > turns[0]!.to, 'un silence entre deux prises de parole');
  assert.equal(turns[0]!.lines.length, 2);
  const env = envelope(audio, voiced);
  assert.equal(env.length, Math.ceil(audio.length / (RATE / FPS)));
  assert.equal(env[10], 0, 'le jingle ne fait pas parler');
  assert.ok(env[turns[0]!.from + 10]! > 0.5, 'la bouche s’ouvre quand il parle');
  const wav = toWav(audio);
  assert.equal(wav.toString('latin1', 0, 4), 'RIFF');
  assert.equal(wav.length, 44 + audio.length * 2);
});

test('podcast : retours appliqués, voix demandée, retours impossibles', async () => {
  const { parseScriptFull } = await import('../moteur/podcast.ts');
  const raw = '```podcast\n{"segments":[{"agent":"journaliste","text":"Bonjour."}],"applied":["f1","inconnu"],"voices":{"chef-tech":"gilles-aigu","chef-tech2":"tom","journaliste":"voix-inventee"},"unhandled":["Mettre la tête de Tony plus grosse"]}\n```';
  const r = parseScriptFull(raw, new Set(['journaliste', 'chef-tech']), new Set(['f1', 'f2']));
  assert.deepEqual(r.applied, ['f1']);
  assert.deepEqual(r.voices, { 'chef-tech': 'gilles-aigu' });
  assert.deepEqual(r.unhandled, ['Mettre la tête de Tony plus grosse']);
});

test('le point du jour : tâches non faites, rendez-vous, anniversaires à J-2, J-1 et jour J (masqués exclus)', () => {
  const board = { days: [{ date: '2026-12-21', events: [{ summary: 'Dentiste', start: 630 }, { summary: 'Noël', allDay: true }],
    tasks: [{ title: 'Test du QG', done: true }, { title: 'Répondre aux mails' }, { title: 'Navimow', overdue: true, placement: { startTime: '14:00' } }] }] };
  const contacts = [
    { name: 'Bastian Martin', next_birthday: { days: 0, turning: 30 } },
    { name: 'Léa Dupont', nickname: 'Léa', next_birthday: { days: 2 } },
    { name: 'Trop tôt', next_birthday: { days: 3 } },
    { name: 'Loin', next_birthday: { days: 20 } },
    { name: 'Caché', hidden: true, next_birthday: { days: 1 } },
  ];
  const j = jourFrom(board, contacts, '2026-12-21', { condition: 'rainy', temp: 6 });
  assert.deepEqual(j.agenda, [{ time: '10:30', title: 'Dentiste' }, { time: 'journée', title: 'Noël' }]);
  assert.deepEqual(j.taches, [{ title: 'Répondre aux mails' }, { title: 'Navimow', time: '14:00', overdue: true }]);
  assert.deepEqual(j.anniversaires, [{ name: 'Bastian Martin', when: 'aujourd’hui', age: 30 }, { name: 'Léa', when: 'dans 2 j' }]);
  assert.match(jourText(j), /pluie|rainy/);
  assert.deepEqual(jourFrom(null, null, '2026-12-21'), { meteo: null, taches: [], agenda: [], anniversaires: [] });
});

test('la météo lue dans Home Assistant : champs connus seulement, rien si pas de météo', () => {
  assert.deepEqual(parseMeteo('```meteo\n{"condition":"cloudy","temp":6.24,"min":null,"max":8,"rain":40,"summary":"Gris"}\n```'), { condition: 'cloudy', temp: 6.2, max: 8, rain: 40, summary: 'Gris' });
  assert.equal(parseMeteo('```meteo\n{"condition":null}\n```'), null);
  assert.equal(parseMeteo('rien'), null);
});

test('les encarts surgissent à la phrase qui contient leurs mots', () => {
  const lines = [{ text: 'Les sauvegardes échouent.', from: 10, to: 40 }, { text: 'Le disque du NAS est plein à 92 pour cent.', from: 50, to: 90 }];
  const c = placeCards([{ quand: 'disque du NAS', big: '92 %', label: 'NAS plein', tone: 'alert' }, { quand: 'introuvable ici', big: 'x', label: 'y' }], lines, 10);
  assert.deepEqual(c, [{ from: 50, big: '92 %', label: 'NAS plein', tone: 'alert' }, { from: 10, big: 'x', label: 'y' }]);
});

test('le script garde titres, encarts et rubriques', () => {
  const raw = '```podcast\n{"segments":[{"agent":"journaliste","title":"Bonjour !","text":"Bonjour Aymeric."},{"agent":"domotique","rubrique":"meteo","title":"Gris","text":"Il pleut."},{"agent":"chef-tech","title":"Sauvegardes","text":"Ça casse.","cards":[{"quand":"casse","big":"3 nuits","label":"en échec","tone":"alert"},{"big":"","label":"vide"}]}]}\n```';
  const { segments } = parseScriptFull(raw, new Set(['journaliste', 'domotique', 'chef-tech']));
  assert.equal(segments[0]!.title, 'Bonjour !');
  assert.equal(segments[1]!.rubrique, 'meteo');
  assert.deepEqual(segments[2]!.cards, [{ quand: 'casse', big: '3 nuits', label: 'en échec', tone: 'alert' }]);
});

test('podcastPrompt : les vidéos de la nuit pour le récap du Journaliste', () => {
  const e = { date: '2026-12-21', title: 'T', summary: 'S', body: 'B', interviews: [] };
  const cast = [{ agent: 'journaliste', name: 'Journaliste', role: 'journaliste', color: '#fff' }];
  const p = podcastPrompt(e, cast, 'lundi 21 décembre', [], {}, undefined, undefined, [{ title: 'Ma maison HA', channel: 'SmartHome', summary: 'Un tour.', takeaways: ['Accroche forte'], views: 120000, subscribers: 30000 }]);
  assert.match(p, /« Ma maison HA » \(SmartHome, 120000 vues, 30000 abonnés\) : Un tour\. Leçons : Accroche forte/);
  assert.match(podcastPrompt(e, cast, 'lundi'), /cette nuit \(ta veille vidéo\)\nAucune\./);
  assert.match(PODCAST_SYSTEM, /CHEF du daily/);
});

test('podcast : le dossier du jour, segment de clôture qui ne saute jamais', () => {
  const t = (agent: string, seconds: number, keep?: boolean) => ({ agent, seconds, ...(keep ? { keep } : {}) });
  const turns = [t('journaliste', 40), t('chef-tech', 90), t('chef-projet', 90), t('chef-maison', 60), t('journaliste', 32, true), t('journaliste', 15)];
  const { kept, dropped } = fitToDuration(turns, 300, 5);
  assert.deepEqual(kept.map((x) => x.seconds), [40, 90, 90, 32, 15]);
  assert.deepEqual(dropped.map((x) => x.agent), ['chef-maison']);
  // tout est fixe : rien ne saute, même au-delà (le son est coupé net ensuite)
  assert.equal(fitToDuration([t('journaliste', 200), t('journaliste', 150, true)], 300, 5).dropped.length, 0);
});

test('podcast : le segment « dossier » seulement s’il y a un dossier, au Journaliste, juste avant sa conclusion', () => {
  const segs = [
    { agent: 'journaliste', text: 'Bonjour.' },
    { agent: 'chef-tech', text: 'Dossier inventé.', rubrique: 'dossier' as const },
    { agent: 'chef-tech', text: 'Les sauvegardes.' },
    { agent: 'journaliste', text: 'À demain.' },
  ];
  const d = { label: 'Rapport du Coach', title: 'Une bonne semaine', summary: 'S', body: 'B', kpis: [] };
  assert.deepEqual(dossierSegments(segs, null).map((s) => s.text), ['Bonjour.', 'Les sauvegardes.', 'À demain.']);
  const r = dossierSegments(segs, d);
  assert.deepEqual(r.map((s) => s.text), ['Bonjour.', 'Les sauvegardes.', 'Dossier inventé.', 'À demain.']);
  assert.equal(r[2]!.agent, 'journaliste');
  const { segments } = parseScriptFull('```podcast\n{"segments":[{"agent":"journaliste","rubrique":"dossier","text":"Le dossier."}]}\n```', new Set(['journaliste']));
  assert.equal(segments[0]!.rubrique, 'dossier');
});

test('podcastPrompt : le dossier du jour dans la matière, ~30 s', () => {
  const e = { date: '2026-12-22', title: 'T', summary: 'S', body: 'B', interviews: [] };
  const cast = [{ agent: 'journaliste', name: 'Journaliste', role: 'journaliste', color: '#fff' }];
  const d = { label: 'Rapport du Coach', title: 'Une semaine active', summary: 'Tu dors peu.', body: '## Conseils\n- marcher', kpis: [{ label: 'séances', value: '4' }] };
  const p = podcastPrompt(e, cast, 'mardi', [], {}, undefined, undefined, [], d);
  assert.match(p, /## Le dossier du jour \(segment de clôture, ~30 s\)\n« Rapport du Coach » : Une semaine active\nTu dors peu\.\nChiffres : séances 4/);
  assert.match(podcastPrompt(e, cast, 'mardi'), /segment de clôture, ~30 s\)\nAucun aujourd’hui\./);
  assert.match(PODCAST_SYSTEM, /"rubrique": "dossier" d'environ 30 secondes \(60 à 80 mots\)/);
});
