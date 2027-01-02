import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byAymeric, deliveredCommit, deliveredReply, hasQuestion, pickRepo, storyOfOrigin, stuckCommit, stuckNote, stuckTasks, withoutProjetWord, type ProjetComment, type ProjetItem, type ProjetProject } from '../moteur/projets.ts';

const projet = (id: string, name: string, folder: string | null): ProjetProject => ({ id, name, folder, archived: false });
const tache = (id: string, projectId: string, title: string, parentId: string | null = null, kind: ProjetItem['kind'] = 'tache'): ProjetItem =>
  ({ id, projectId, parentId, kind, title, description: '', status: 'a_faire', dueDate: null });
const said = (author: string, text: string): ProjetComment => ({ author, text, at: '2026-12-20T10:00:00Z' });

const repos = ['money', 'projets', 'qg-aylabs', 'news', 'aylabs-creator-studio'];
const projets = [projet('money', 'Money', null), projet('projets', 'Projets', '~/Git/projets'), projet('qg-aylabs', 'QG AyLabs', '~/Git/qg-aylabs'),
  projet('news', 'News', '~/Git/news'), projet('homelab', 'Homelab', null)];
const items = [tache('fb735fa1-1111-4222-8333-444455556666', 'money', 'Ajoute le KPI d’argent gagné par mois moyen sur les 3 derniers mois', 's-money'),
  tache('s-money', 'money', 'Lancement de Money', null, 'story'), tache('q1', 'qg-aylabs', 'Le labo a une plante')];

test('le 20/12 : une tâche de Money lancée depuis Projets ouvre ~/Git/money, jamais ~/Git/projets', () => {
  const lancer = 'Dans le projet « Money », story « Lancement de Money » : fais la tâche « Ajoute le KPI d’argent gagné par mois moyen sur les 3 derniers mois ». Fais chaque tâche que tu peux faire seul.';
  assert.equal(pickRepo(lancer, repos, projets, items), 'money');
  // relayée par la Cheffe de projet, sans guillemets autour du projet, avec seulement l'id abrégé
  assert.equal(pickRepo('Projet Money, tâche fb735fa1 : dépile-la. La Cheffe de projet', repos, projets, items), 'money');
  // l'id entier, sans nom de projet
  assert.equal(pickRepo('fais la tâche fb735fa1-1111-4222-8333-444455556666', repos, projets, items), 'money');
  // « projet » tout court ne désigne pas l'appli Projets
  assert.equal(pickRepo('Dans ce projet, ajoute un filtre', repos, projets, items), null);
  assert.equal(pickRepo('la Cheffe de projet ne voit pas le labo du QG AyLabs', repos, projets, items), 'qg-aylabs');
  // l'appli Projets elle-même, oui
  assert.equal(pickRepo('Dans Projets, ajoute un filtre sur les tâches à valider', repos, projets, items), 'projets');
  assert.equal(pickRepo('Dans le projet « Projets » : fais la tâche « X »', repos, projets, items), 'projets');
  // un projet sans dépôt du tout (Homelab) n'ouvre rien
  assert.equal(pickRepo('Dans le projet « Homelab » : fais la tâche « Y »', repos, projets, items), null);
});

test('le mot « projet » de tous les jours est retiré, « Projets » (le nom de l’appli) reste', () => {
  assert.doesNotMatch(withoutProjetWord('Dans le projet « Money », Cheffe de projet, dépile les projets'), /projet/i);
  assert.match(withoutProjetWord('ajoute un filtre dans Projets'), /Projets/);
});

test('« ses questions t’y attendent » seulement quand le commentaire pose une question', () => {
  assert.equal(hasQuestion('Fait dans le commit 719ffac : à Aymeric de l’essayer.'), false);
  assert.equal(hasQuestion('Voir https://projects.lefeyer.fr/p/x?t=1 et `a ? b : c`.'), false);
  assert.equal(hasQuestion('1. Quel jeton veux-tu utiliser ?'), true);
  assert.equal(hasQuestion('Deux options, dis-moi laquelle.'), true);
});

test('une tâche livrée, repassée « à faire » par Aymeric avec « pourquoi pas à valider » ou « ok go » : réponse, pas de refait', () => {
  const start = said('Tech lead', 'Je m’y mets (demande : « (1) id 944c8448-3e86-42ee-abb7-0f2 »).');
  const fait = said('Tech lead', 'Fait dans le commit 719ffac (hors liste ci-dessus) : l’Intendant renomme un rendez-vous. Aymeric doit l’essayer. (établi par le Chef de projet)');
  assert.equal(deliveredCommit({ comments: [start, fait, said('Aymeric', 'pourquoi c\'est pas dans "a valider" si c\'est fait')] }), '719ffac');
  assert.equal(deliveredCommit({ comments: [start, fait, said('Aymeric', 'ok go')] }), '719ffac');
  assert.equal(deliveredCommit({ comments: [start, said('Tech lead', 'Commit c7aba3f : le Chef de projet passe la main.'), said('Aymeric', 'Pourquoi elle n’est pas à valider ?')] }), 'c7aba3f');
  // un « Pas faite cette fois » de la Cheffe entre les deux n'efface pas la livraison
  assert.equal(deliveredCommit({ comments: [fait, said('Cheffe de projet', 'Pas faite cette fois : sans compte rendu du Développeur.'), said('Aymeric', 'ok')] }), '719ffac');
  // « ok go » sous un compte rendu qui posait une question : c'est la réponse, la tâche repart
  assert.equal(deliveredCommit({ comments: [said('Tech lead', 'Fait (commit 5c11747), mais veux-tu aussi le bouton sur mobile ?'), said('Aymeric', 'ok go')] }), null);
  // une vraie suite demandée, ou aucun commit cité (le « Je m'y mets » cite un id, pas un commit) : elle repart
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'fais aussi un filtre pour les tâches en cours')] }), null);
  assert.equal(deliveredCommit({ comments: [start, said('Aymeric', 'ok go')] }), null);
  // un reproche (« pas fait ») n'est pas une question sur le statut : la tâche repart
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'pourquoi le tri n’est pas fait ?')] }), null);
  // le dernier mot n'est pas d'Aymeric : rien à corriger
  assert.equal(deliveredCommit({ comments: [fait, said('Aymeric', 'ok go'), said('Claude', 'Je la passe à valider.')] }), null);
  assert.equal(deliveredReply('719ffac'), 'Livrée par le commit 719ffac : elle est faite.');
});

test('les auteurs : Aymeric, pas les agents ni Claude', () => {
  assert.equal(byAymeric('Aymeric'), true);
  for (const a of ['Tech lead', 'Développeur', 'Cheffe de projet', 'Chef de projet', 'Sysadmin', 'Claude', 'Domoticien (relayé par Claude)']) assert.equal(byAymeric(a), false, a);
  assert.equal(byAymeric('Rex'), true);
  assert.equal(byAymeric('Rex', ['Rex']), false);
});

test('une tâche de suivi va dans la story de la tâche d’origine', () => {
  assert.equal(storyOfOrigin('suite de la tâche fb735fa1 : ajoute aussi la courbe', items), 's-money');
  assert.equal(storyOfOrigin('dans la story « Lancement de Money », ajoute la courbe', items), 's-money');
  assert.equal(storyOfOrigin('ajoute une plante', items), null);
});

test('25/12 : une tâche restée « en cours » sans chantier repart, ou passe « fait » si un commit la livre', () => {
  const now = Date.parse('2026-12-25T08:00:00Z');
  const at = (iso: string) => ({ author: 'Cheffe de projet', text: 'Je m’y mets (demande : « … »).', at: iso });
  const enCours = (id: string, projectId: string, iso: string, comments: ProjetComment[] = []): ProjetItem =>
    ({ ...tache(id, projectId, `Tâche ${id}`, 'st'), status: 'en_cours', updatedAt: iso, comments: [at(iso), ...comments] });
  const bloquee = enCours('04facd15-aaaa-4bbb-8ccc-ddddeeeeffff', 'qg-aylabs', '2026-12-24T23:30:00Z');
  const recente = enCours('11111111-aaaa-4bbb-8ccc-ddddeeeeffff', 'qg-aylabs', '2026-12-25T07:30:00Z');
  const news = enCours('22222222-aaaa-4bbb-8ccc-ddddeeeeffff', 'news', '2026-12-24T20:00:00Z');
  const list = [bloquee, recente, news, tache('a', 'qg-aylabs', 'à faire')];
  // personne ne travaille : seules les tâches « en cours » depuis plus de 2 h
  assert.deepEqual(stuckTasks(list, projets, [], now).map((t) => t.id), [bloquee.id, news.id]);
  // un chantier dans le dépôt du projet, ou une demande qui cite la tâche (id abrégé) : elle est encore tenue
  assert.deepEqual(stuckTasks(list, projets, [{ repo: 'qg-aylabs', text: 'autre chose' }], now).map((t) => t.id), [news.id]);
  assert.deepEqual(stuckTasks(list, projets, [{ repo: 'money', text: 'fais la tâche 22222222' }], now).map((t) => t.id), [bloquee.id]);
  // un commentaire récent compte comme une activité
  const commentee = { ...bloquee, comments: [...bloquee.comments!, { author: 'Aymeric', text: 'alors ?', at: '2026-12-25T07:00:00Z' }] };
  assert.deepEqual(stuckTasks([commentee], projets, [], now), []);
  // livrée : le dernier compte rendu d'agent qui cite un commit ; « Je m'y mets », « Pas faite » et Aymeric ne comptent pas
  assert.equal(stuckCommit({ comments: [said('Tech lead', 'Fait dans le commit e403c27 : le récap dit « fait ».'), said('Cheffe de projet', 'Pas faite cette fois (commit abcdef12 ?)'), said('Aymeric', 'commit 1234567 ?')] }), 'e403c27');
  assert.equal(stuckCommit(bloquee), null);
  assert.match(stuckNote(2), /« à faire ».*plus de 2 h/);
});

test('id court d’une tâche : cité dans le brief et retrouvé dans un message de commit (tâche 3e91a7e8)', async () => {
  const { shortId, taskCommitArgs, tasksBrief } = await import('../moteur/projets.ts');
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const id = '3e91a7e8-b97c-47c4-b92f-0540009616b8';
  assert.equal(shortId(id), '3e91a7e8');
  assert.equal(shortId('3E91A7E8-B97C-47C4-B92F-0540009616B8'), '3e91a7e8');
  assert.equal(shortId('t1'), null);
  assert.equal(taskCommitArgs('/x', 't1'), null);
  const brief = tasksBrief({ project: projet('p', 'QG AyLabs', '~/Git/qg-aylabs'), stories: [], tasks: [tache(id, 'p', 'Commits')] });
  assert.match(brief, /id court.*« \(tâche 3e91a7e8\) »/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-tache-'));
  try {
    const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'Autre chose');
    const find = () => execFileSync('git', taskCommitArgs(dir, id)!, { encoding: 'utf8' }).trim();
    assert.equal(find(), '');
    git('commit', '-q', '--allow-empty', '-m', 'Consignes : citer l’id court\n\n(Tâche 3E91A7E8)');
    const sha = git('log', '-1', '--format=%h');
    git('commit', '-q', '--allow-empty', '-m', 'Encore autre chose');
    assert.equal(find(), sha);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('défaut repéré pendant un chantier : noté par DEFAUT_NOTE, sinon signalé (tâche 9c9718c1)', async () => {
  const { readDefauts, stripDefauts, defautsSansTache, defautProject, tasksBrief, DEFAUT_RULES } = await import('../moteur/projets.ts');
  // le compte rendu du 28/12 (aa1f4d0 dans Projets) : deux points laissés de côté, aucune tâche
  const cr = `- Commit aa1f4d0 : colonne « En pause ».
- Défaut antérieur, non corrigé : le titre d'une fiche de story est écrasé, et la fin d'un titre est coupée sur mobile.
- La colonne « En pause » d'un projet reste à voir à l'écran.
- Le tri par défaut est gardé.
TACHE_FAITE: abc | fait`;
  const filet = defautsSansTache(cr, []);
  assert.equal(filet.length, 2);
  assert.match(filet[0]!, /fiche de story/);
  assert.match(filet[1]!, /En pause/);
  assert.ok(!filet.some((l) => /tri par défaut/.test(l)), '« par défaut » n’est pas un défaut');

  const noted = `${cr}
DEFAUT_NOTE: projets | Fiche de story : titre écrasé et fin de titre coupée sur mobile | Vu en livrant aa1f4d0.
DEFAUT_NOTE: ~/Git/projets/ | « Vérifier à l'écran la colonne En pause d'un projet »
DEFAUT_NOTE: projets | fiche de story : titre écrasé et fin de titre coupée sur mobile | doublon`;
  const d = readDefauts(noted);
  assert.deepEqual(d.map((x) => [x.where, x.title]), [['projets', 'Fiche de story : titre écrasé et fin de titre coupée sur mobile'], ['projets', "Vérifier à l'écran la colonne En pause d'un projet"]]);
  assert.equal(d[0]!.text, 'Vu en livrant aa1f4d0.');
  assert.deepEqual(defautsSansTache(noted, d), [], 'noté : pas de filet');
  assert.ok(!/DEFAUT_NOTE/.test(stripDefauts(noted)));

  // le bon projet : dossier, nom, sinon celui du dépôt du chantier
  assert.equal(defautProject('projets', projets, 'qg-aylabs')?.id, 'projets');
  assert.equal(defautProject('Money', projets, 'qg-aylabs')?.id, 'money');
  assert.equal(defautProject('inconnu', projets, 'qg-aylabs')?.id, 'qg-aylabs');
  assert.equal(defautProject('inconnu', projets, 'ailleurs'), null);

  // la règle est dans le brief des tâches et dans les consignes de chaque chantier
  assert.match(tasksBrief({ project: projets[2]!, tasks: [items[2]!], stories: [] }), /DEFAUT_NOTE/);
  assert.match(DEFAUT_RULES, /DEFAUT_NOTE: <dossier/);
  const { devPrompt } = await import('../moteur/dev.ts');
  assert.match(devPrompt({ repo: 'qg-aylabs', name: 'Tech lead', text: 'x' }), /DEFAUT_NOTE/);
});

test('compte rendu du Tech lead : toujours en français (le 01/01 à 01:05, il était sorti en anglais)', async () => {
  const { LANGUE_RULES, tasksBrief } = await import('../moteur/projets.ts');
  const { devPrompt, retryPrompt, CREW } = await import('../moteur/dev.ts');
  const { readFileSync } = await import('node:fs');
  const fr = /compte rendu[^\n]*toujours[^\n]*en français/i;
  assert.match(LANGUE_RULES, fr);
  // le chantier seul, une suite dans un autre dépôt, une copie sur branche : la règle y est toujours
  for (const o of [{}, { suite: true }, { branch: 'qg/x' }]) assert.match(devPrompt({ repo: 'projets', name: 'Tech lead', text: 'x', ...o }), fr);
  assert.match(retryPrompt('log', 1), fr);
  assert.match(tasksBrief({ project: { id: 'p', name: 'Projets' } as never, tasks: [], stories: [] }), /toujours en français/);
  for (const m of Object.values(CREW)) assert.match(m.prompt, /en français/);
  assert.match(readFileSync(new URL('../agents/developpeur/CLAUDE.md', import.meta.url), 'utf8'), /compte rendu[^\n]*toujours en français/);
});
