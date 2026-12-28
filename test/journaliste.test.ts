import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chefAsk, daysBefore, equipeDe, exchangesBetween, jourDe, parseEdition, projetsBrief, withSummaries, withoutBlocks } from '../moteur/journaliste.ts';
import type { Ask } from '../shared/types.ts';

test('Journaliste : jours de la semaine et dates', () => {
  assert.equal(jourDe('2026-12-21'), 'lun');
  assert.equal(jourDe('2026-12-20'), 'dim');
  assert.equal(daysBefore('2027-01-01', 1), '2026-12-31');
});

test('Journaliste : l’édition se lit dans le bloc ```edition```, sources et chiffres filtrés', () => {
  const e = parseEdition('voilà\n```edition\n{"title":"Une","summary":"S","body":"## A\\nB","kpis":[{"label":"Demandes","value":12},{"label":""}],"sources":[{"title":"x","url":"https://a.b"},{"url":"javascript:alert(1)"}]}\n```');
  assert.equal(e.title, 'Une');
  assert.deepEqual(e.kpis, [{ label: 'Demandes', value: '12' }]);
  assert.deepEqual(e.sources, [{ title: 'x', url: 'https://a.b' }]);
  assert.throws(() => parseEdition('```edition\n{"title":"","body":""}\n```'));
});

test('Journaliste : une interview ne garde aucun bloc d’action', () => {
  assert.equal(withoutBlocks('Hier : 3 tâches.\n```actions\n{"add":[{"title":"x"}]}\n```'), 'Hier : 3 tâches.');
});

test('Journaliste : les échanges de la veille, regroupés par agent', () => {
  const ask = (id: string, at: string, agent: string): Ask => ({ id, text: `demande ${id}`, at, agent, why: '', others: [], also: [], chosen: agent, status: 'answered', via: 'telegram', answer: `réponse ${id}` });
  const out = exchangesBetween([ask('a', '2026-12-17T10:00:00Z', 'coach'), ask('b', '2026-12-17T11:00:00Z', 'coach'), ask('c', '2026-12-18T10:00:00Z', 'intendant')], new Map([['coach', 'Coach']]), '2026-12-17', '2026-12-17');
  assert.match(out, /## Coach \(2 échanges\)/);
  assert.doesNotMatch(out, /intendant/);
});

test('Journaliste : résumés des interviews fusionnés par agent, texte complet gardé', () => {
  const e = parseEdition('```edition\n{"title":"T","body":"B","interviews":[{"agent":"coach","summary":"  10 000 pas de moyenne.  "},{"agent":"","summary":"x"},{"agent":"inconnu","summary":"y"}]}\n```');
  const out = withSummaries([{ agent: 'coach', name: 'Coach', text: 'Récit complet' }, { agent: 'cuisinier', name: 'Cuisinier', text: 'Rien' }], e.summaries);
  assert.deepEqual(out, [
    { agent: 'coach', name: 'Coach', text: 'Récit complet', summary: '10 000 pas de moyenne.' },
    { agent: 'cuisinier', name: 'Cuisinier', text: 'Rien', summary: '' },
  ]);
  assert.equal(parseEdition('```edition\n{"title":"T","body":"B","interviews":[{"agent":"a","summary":"' + 'x'.repeat(600) + '"}]}\n```').summaries.get('a')!.length, 400);
});

test('Journaliste : actions gardées seulement pour un projet qui existe, 5 au plus, story « Depuis News » par défaut', () => {
  const acts = [
    { title: 'Batterie faible', detail: 'Changer la pile', project: 'homelab', story: '' },
    { title: 'Projet inconnu', project: 'nimporte' },
    { title: '', project: 'homelab' },
    { title: 'Idée', project: 'news', story: 'Pour la prochaine édition' },
    ...Array.from({ length: 6 }, (_, i) => ({ title: `T${i}`, project: 'news' })),
  ];
  const e = parseEdition('```edition\n' + JSON.stringify({ title: 'T', body: 'B', actions: acts }) + '\n```', new Set(['homelab', 'news']));
  assert.equal(e.actions.length, 5);
  assert.deepEqual(e.actions[0], { title: 'Batterie faible', detail: 'Changer la pile', project: 'homelab', story: 'Depuis News' });
  assert.deepEqual(e.actions[1], { title: 'Idée', detail: '', project: 'news', story: 'Pour la prochaine édition' });
  assert.ok(e.actions.every((a) => a.project !== 'nimporte'));
  assert.deepEqual(parseEdition('```edition\n' + JSON.stringify({ title: 'T', body: 'B', actions: acts }) + '\n```').actions, []);
});

test('Journaliste : la liste des projets donnée en matière (sans les archivés)', () => {
  const t = projetsBrief([{ id: 'news', name: 'News', archived: false }, { id: 'vieux', name: 'Vieux', archived: true }]);
  assert.equal(t, '- news : News');
  assert.match(projetsBrief([]), /laisse "actions" vide/);
});

test('réunion des chefs : le chef consulte son équipe (sans le Journaliste ni les agents arrêtés), lui seul est interviewé', async () => {
  const { AGENTS } = await import('../shared/team.ts');
  const chef = AGENTS.find((a) => a.id === 'chef-business')!;
  const ids = equipeDe(chef, AGENTS).map((a) => a.id);
  assert.ok(ids.includes('secretaire') && ids.includes('comptable'));
  assert.ok(!ids.includes('journaliste') && !ids.includes('chef-business'));
  const loisirs = equipeDe(AGENTS.find((a) => a.id === 'chef-loisirs')!, AGENTS).map((a) => a.id);
  assert.ok(!loisirs.includes('videothecaire'));
  const ask = chefAsk('2026-12-18', [{ name: 'Secrétaire', text: '4 mails attendent.' }], 'Aucun échange.');
  assert.match(ask, /PLUS IMPORTANT/);
  assert.match(ask, /### Secrétaire\n4 mails attendent\./);
});

test('tour d’équipe : le Coach donne des conseils pour la journée, pas des chiffres', async () => {
  const { teamAsk, CONSIGNE_TOUR } = await import('../moteur/journaliste.ts');
  const coach = teamAsk('2026-12-25', 'Chef maison', 'coach');
  assert.match(coach, /2 ou 3 conseils CONCRETS pour AUJOURD'HUI/);
  assert.match(coach, /marche/);
  assert.ok(coach.indexOf(CONSIGNE_TOUR.coach!) < coach.indexOf("N'agis sur rien"));
  assert.doesNotMatch(teamAsk('2026-12-25', 'Chef maison', 'cuisinier'), /Coach/);
  assert.match(chefAsk('2026-12-25', [], 'Aucun échange.'), /garde un de ses conseils pour la journée/);
  const { PODCAST_SYSTEM } = await import('../moteur/podcast.ts');
  assert.match(PODCAST_SYSTEM, /jamais une liste de chiffres comme le nombre de pas/);
});

test('tour d’équipe : un membre sans aucune donnée n’est pas interrogé (il inventerait), le planning montre les vidéos programmées', async () => {
  const { AGENTS } = await import('../shared/team.ts');
  const video = equipeDe(AGENTS.find((a) => a.id === 'chef-video')!, AGENTS).map((a) => a.id);
  assert.ok(!video.includes('referenceur') && !video.includes('redacteur'));
  const chef = AGENTS.find((a) => a.id === 'chef-video')!;
  const planning = chef.reply!.context.find((c) => /Planning des vidéos/.test(c.label))!;
  const demain = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const out = (planning as any).pick([
    { title: 'Ayko #2', status: 'done', plannedDate: demain, videoExternalId: 'x', stepIds: ['ecriture'], steps: [{ stepId: 'ecriture' }] },
    { title: 'Vieille vidéo', status: 'done', plannedDate: '2020-01-01' },
  ]);
  assert.deepEqual(out.map((p: any) => [p.titre, p.programmee]), [['Ayko #2', true]]);
});
