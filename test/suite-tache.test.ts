import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpTask, pickElsewhere, titleFromAsk, type ProjetItem } from '../moteur/projets.ts';

const item = (id: string, status: ProjetItem['status'], updatedAt: string, kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
  ({ id, projectId: 'projets', parentId: null, kind, title: id, description: '', status, dueDate: null, updatedAt });

test('une suite rouvre la tâche « à valider » la plus récente du projet, jamais une « en cours »', () => {
  const now = Date.parse('2026-12-19T16:34:00Z');
  const items = [
    item('ancienne', 'a_valider', '2026-12-19T09:00:00Z'),
    item('filtres', 'a_valider', '2026-12-19T15:38:47Z'),
    item('chantier', 'en_cours', '2026-12-19T16:30:00Z'),
    item('story', 'a_valider', '2026-12-19T16:00:00Z', 'story'),
  ];
  assert.equal(followUpTask(items, now)?.id, 'filtres');
  assert.equal(followUpTask([item('vieille', 'a_valider', '2026-12-17T09:00:00Z')], now), null);
  assert.equal(followUpTask([item('chantier', 'en_cours', '2026-12-19T16:30:00Z')], now), null);
});

test('le titre d’une tâche née d’une demande : la première phrase, sans l’en-tête du projet', () => {
  assert.equal(titleFromAsk('Dans le projet « Projets » : fais aussi le filtre pour les tâches à valider. Merci'), 'Fais aussi le filtre pour les tâches à valider');
  assert.ok(titleFromAsk('x'.repeat(300)).length <= 120);
  // le 20/12 : toute la demande était devenue le titre
  assert.equal(titleFromAsk('Projet Money, story « Lancement de Money » : fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent » (id d4336f73). Lis la description.'), 'Relier Money à Creator Studio pour les rentrées d’argent');
  assert.equal(titleFromAsk('Dans le projet « News », story « Idées » : fais la tâche « le journaliste regarde des vidéos ». Fais chaque tâche…'), 'Le journaliste regarde des vidéos');
});

test('une tâche nommée dans un autre projet que celui du dépôt (Money, sans dépôt, travaillé dans Creator Studio) : on suit l’originale', () => {
  const t = (id: string, projectId: string, title: string, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId, parentId: null, kind, title, description: '', status, dueDate: null });
  const items = [t('d4336f73-a00b', 'money', 'Relier Money à Creator Studio pour les rentrées d’argent'), t('s1', 'money', 'Lancement de Money', 'a_faire', 'story'),
    t('cs1', 'aylabs-creator-studio', 'Autre chose'), t('m2', 'money', 'Déjà prise', 'en_cours')];
  const projets = [{ id: 'money', name: 'Money', folder: null, archived: false }, { id: 'aylabs-creator-studio', name: 'Creator Studio', folder: '~/Git/aylabs-creator-studio', archived: false }];
  const ask = 'Projet Money, story « Lancement de Money » : fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent » (id d4336f73-a00b).';
  const got = pickElsewhere(ask, 'aylabs-creator-studio', items, projets);
  assert.equal(got?.project.id, 'money');
  assert.deepEqual(got?.named.map((i) => i.id), ['d4336f73-a00b']);
  // par son titre seul, aussi ; rien de nommé ailleurs → null (le projet du dépôt garde la main)
  assert.equal(pickElsewhere('fais la tâche « Relier Money à Creator Studio pour les rentrées d’argent »', null, items, projets)?.project.id, 'money');
  assert.equal(pickElsewhere('dépile les tâches de Creator Studio', 'aylabs-creator-studio', items, projets), null);
  assert.equal(pickElsewhere('fais la tâche « Autre chose »', 'aylabs-creator-studio', items, projets), null);
});

test('Lancer : une story au nom partagé (« Depuis News ») prend celle du bon projet, et des tâches citées par id passent avant la story', async () => {
  const { pickBacklog, scopeOf } = await import('../moteur/projets.ts');
  const t = (id: string, projectId: string, title: string, parentId: string | null = null, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId, parentId, kind, title, description: '', status, dueDate: null });
  const projets = [
    { id: 'money', name: 'Money', folder: null, archived: false },
    { id: 'aylabs-creator-studio', name: 'Creator Studio', folder: '~/Git/aylabs-creator-studio', archived: false },
    { id: 'qg', name: 'QG AyLabs', folder: '~/Git/qg-aylabs', archived: false },
  ];
  const items = [
    t('sm', 'money', 'Depuis News', null, 'a_faire', 'story'), t('d1ae9033-2d4c-4c8b-8c87-fe27c4132213', 'money', 'Corriger les montants ×100 du Comptable', 'sm'),
    t('sc', 'aylabs-creator-studio', 'Depuis News', null, 'a_faire', 'story'), t('cs-done', 'aylabs-creator-studio', 'Livrée', 'sc', 'a_valider'),
    t('sq1', 'qg', 'Depuis News', null, 'a_faire', 'story'), t('sq2', 'qg', 'Captures', null, 'a_faire', 'story'),
    t('a9db65ed-d1a7-40e3-b6aa-a59d12f5f0e9', 'qg', 'Comptable en euros', 'sq1'), t('437095c2-a1e1-4fa7-b94c-e899bf00a44a', 'qg', 'Lancer', 'sq1'),
    t('cf9c1298-49b3-4062-8851-4a1dbb2646e2', 'qg', 'Captures visibles', 'sq2'), t('b2a21b0a-ba0d-4eb9-8473-a3b3744b60f6', 'qg', 'Mémoire', 'sq2'),
  ];
  const cs = scopeOf(projets[1]!, items);
  // le bouton Lancer de Money, travaillé dans Creator Studio : la story de Money, pas celle (vide) de Creator Studio
  const lancer = 'Dans le projet « Money », story « Depuis News » : fais la tâche « Corriger les montants ×100 du Comptable ».';
  const a = pickBacklog(lancer, cs, items, projets);
  assert.equal(a.all?.project.id, 'money');
  assert.deepEqual(a.named.map((i) => i.id), ['d1ae9033-2d4c-4c8b-8c87-fe27c4132213']);
  // la story seule, dans le projet nommé
  const b = pickBacklog('Projet « Money » : lance la story « Depuis News »', cs, items, projets);
  assert.equal(b.story?.id, 'sm');
  // la story par son id, même sans projet nommé
  assert.equal(pickBacklog('lance la story sm (« Depuis News »)', cs, items, projets).story?.id, 'sm');
  // la tâche par son id, même si la story nommée est celle d'un autre projet
  const c = pickBacklog('story « Depuis News », tâche d1ae9033-2d4c-4c8b-8c87-fe27c4132213', cs, items, projets);
  assert.equal(c.all?.project.id, 'money');
  assert.equal(c.story, null);
  // le 23/12 : 4 tâches de deux stories citées par leur id, toutes données (pas seulement celles de « Depuis News »)
  const qg = scopeOf(projets[2]!, items);
  const d = pickBacklog('Projet QG AyLabs. Dépile (1) cf9c1298-49b3-4062-8851-4a1dbb2646e2 (2) b2a21b0a-ba0d-4eb9-8473-a3b3744b60f6 (story 8a6f) (3) 437095c2-a1e1-4fa7-b94c-e899bf00a44a (4) a9db65ed-d1a7-40e3-b6aa-a59d12f5f0e9 (story « Depuis News »)', qg, items, projets);
  assert.equal(d.named.length, 4);
  // rien de nommé : le projet du dépôt, sa story au titre
  assert.equal(pickBacklog('lance la story « Captures »', qg, items, projets).story?.id, 'sq2');
  assert.equal(pickBacklog('dépile les tâches du QG', qg, items, projets).all?.project.id, 'qg');
});

test('Lancer : une tâche citée par son id est prise même « en cours », jamais remplacée par les autres de sa story (25/12)', async () => {
  const { pickBacklog, scopeOf } = await import('../moteur/projets.ts');
  const t = (id: string, title: string, parentId: string | null, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId: 'qg', parentId, kind, title, description: '', status, dueDate: null });
  const projets = [{ id: 'qg', name: 'QG AyLabs', folder: '~/Git/qg-aylabs', archived: false }];
  const items = [t('8a6f05f4', 'Suggestions d’amélioration', null, 'a_faire', 'story'),
    t('04facd15-dc5e-4d74-bee9-08f56d152a6f', 'Fin de chantier : passer « fait » soi-même', '8a6f05f4', 'en_cours'),
    t('8279e0c9-ba42-41ce-a3e0-00066e5cd3bd', 'Dépiler un projet', '8a6f05f4'), t('a88efb3d-8b14-471a-bb20-a4365e3d3bff', 'Dépôt propre', '8a6f05f4')];
  const got = pickBacklog('Projet QG AyLabs, story « Suggestions d’amélioration », tâche 04facd15-dc5e-4d74-bee9-08f56d152a6f « Fin de chantier : passer « fait » soi-même »', scopeOf(projets[0]!, items), items, projets);
  assert.equal(got.story, null);
  assert.deepEqual(got.named.map((i) => i.id), ['04facd15-dc5e-4d74-bee9-08f56d152a6f']);
});

test('Dépiler un projet : toutes ses stories, même si la consigne relayée en cite une, et le compte rendu dit ce qui est pris (23/12)', async () => {
  const { pickBacklog, scopeOf, namedStory, planBacklog, backlogLine, tasksBrief } = await import('../moteur/projets.ts');
  const t = (id: string, title: string, parentId: string | null, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId: 'qg', parentId, kind, title, description: '', status, dueDate: null });
  const projets = [{ id: 'qg', name: 'QG AyLabs', folder: '~/Git/qg-aylabs', archived: false }];
  const items = [t('sa', 'Suggestions d’amélioration', null, 'a_faire', 'story'), t('sn', 'Depuis News', null, 'a_faire', 'story'),
    ...Array.from({ length: 19 }, (_, i) => t(`a${i}`, `Amélioration ${i}`, 'sa')),
    ...Array.from({ length: 4 }, (_, i) => t(`n${i}`, `News ${i}`, 'sn')), t('libre', 'Sans story', null)];
  const qg = scopeOf(projets[0]!, items);
  // le 23/12 : la consigne de la Cheffe de projet citait la première story, la demande d'Aymeric voulait tout
  const relaye = 'Dépile la story « Suggestions d’amélioration » puis le reste.\n\nLa demande d’origine d’Aymeric : « Dans le projet « QG AyLabs », dépile toutes les tâches « à faire » (23). »';
  const got = pickBacklog(relaye, qg, items, projets);
  assert.equal(got.story, null);
  assert.equal(got.named.length, 0); // tout le projet : all.tasks
  assert.equal(got.all?.tasks.length, 24);
  assert.equal(namedStory('dépile toutes les stories du projet « QG AyLabs »', qg.stories), null);
  // deux stories citées : les deux, story après story
  const both = pickBacklog('fais les stories « Depuis News » et « Suggestions d’amélioration »', qg, items, projets);
  assert.equal(both.story, null);
  assert.equal(both.named.length, 23);
  // une seule story voulue reste une seule story
  assert.equal(pickBacklog('dépile toutes les tâches de la story « Depuis News »', qg, items, projets).story?.id, 'sn');
  assert.equal(pickBacklog('Dans le projet « QG AyLabs », story « Depuis News » : dépile-la', qg, items, projets).story?.id, 'sn');
  // story après story, sans story à la fin, coupé à 40 avec le reste dit
  const shuffled = [...qg.tasks].reverse();
  const plan = planBacklog(shuffled, qg.stories, 20);
  assert.deepEqual(plan.given.map((x) => x.parentId).slice(0, 19), Array(19).fill('sa'));
  assert.deepEqual(plan.cut.map((x) => x.id).at(-1), 'libre');
  assert.equal(plan.given.length + plan.cut.length, 24);
  const line = backlogLine(qg.tasks, 21, plan.cut, qg.stories);
  assert.match(line, /^24 annoncées \(Suggestions d’amélioration 19 · Depuis News 4 · sans story 1\), 21 traitées\./);
  assert.match(line, /Pas prises cette fois .* : News \d · .*Sans story\./);
  assert.match(tasksBrief({ ...qg, story: null }), /chantier du projet « QG AyLabs » \(Suggestions d’amélioration 19 · Depuis News 4 · sans story 1\)/);
});

test('Lancer : une tâche en pause citée par son id ne part pas, ni le reste de sa story à sa place (28/12)', async () => {
  const { pickBacklog, scopeOf, parseProjetActions } = await import('../moteur/projets.ts');
  const t = (id: string, title: string, parentId: string | null, status: ProjetItem['status'] = 'a_faire', kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
    ({ id, projectId: 'bonap', parentId, kind, title, description: '', status, dueDate: null });
  const projets = [{ id: 'bonap', name: 'Bonap', folder: '~/Git/bonap', archived: false }];
  const items = [t('5b0c1d2e', 'Mobile', null, 'a_faire', 'story'),
    t('fec5a083-8865-42b5-beeb-6cd7e9b8de0f', 'Améliorer la PWA', '5b0c1d2e', 'en_pause'), t('11112222-3333-4444-5555-666677778888', 'Autre', '5b0c1d2e')];
  const scope = scopeOf(projets[0]!, items);
  assert.deepEqual(scope.tasks.map((i) => i.id), ['11112222-3333-4444-5555-666677778888']);
  assert.ok(!scope.named.some((i) => i.status === 'en_pause'));
  const got = pickBacklog('Projet Bonap, story « Mobile », tâche fec5a083-8865-42b5-beeb-6cd7e9b8de0f « Améliorer la PWA »', scope, items, projets);
  assert.deepEqual(got.named, []);
  assert.equal(got.story, null);
  assert.deepEqual(got.paused?.map((i) => i.id), ['fec5a083-8865-42b5-beeb-6cd7e9b8de0f']);
  // la Cheffe de projet peut poser la pause
  const a = parseProjetActions('ok\n```projets\n{"update": [{"id": "fec5a083-8865-42b5-beeb-6cd7e9b8de0f", "status": "en_pause"}]}\n```', new Set(['bonap']), new Map(items.map((i) => [i.id, i])));
  assert.equal(a.actions.update[0]?.status, 'en_pause');
});
