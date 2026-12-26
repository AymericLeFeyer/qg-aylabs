import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, LLMS, TOOLS, euros } from '../shared/team.ts';
import { checkTeam, initials, stateOf, withOverrides } from '../shared/org.ts';
import { TEAMS } from '../shared/types.ts';

test('l’équipe est cohérente (ids uniques, chefs, outils et collègues connus, pas de boucle)', () => {
  assert.deepEqual(checkTeam(AGENTS, TOOLS, LLMS), []);
});

test('relais : la Cheffe de projet passe la main au Tech lead (code) et au Sysadmin (homelab) ; chaque relais vise un agent qui sait le prendre', () => {
  assert.deepEqual(AGENTS.find((a) => a.id === 'chef-projet')!.reply!.relay, ['developpeur', 'mecano', 'domoticien']);
  for (const a of AGENTS) for (const id of a.reply?.relay ?? []) {
    const to = AGENTS.find((x) => x.id === id);
    assert.ok(to && (to.work || to.reply), `${a.id} → ${id}`);
  }
});

test('un chef par domaine ; Aymeric reste le chef des chefs', () => {
  for (const a of AGENTS) assert.equal(a.chef, undefined, a.id);
  const chefs = Object.fromEntries(TEAMS.map((t) => [t, AGENTS.filter((a) => a.team === t && a.kind === 'chef').map((a) => a.id)]));
  assert.deepEqual(chefs, { video: ['chef-video'], infra: ['chef-tech'], business: ['chef-business'], maison: ['domotique'], projets: ['chef-projet'], loisirs: ['chef-loisirs'] });
  assert.equal(AGENTS.find((a) => a.id === 'ayko')!.team, 'maison');
  for (const id of ['transcripteur', 'interprete']) assert.equal(AGENTS.find((a) => a.id === id)!.team, 'infra');
  for (const id of ['cuisinier', 'intendant', 'coach']) assert.equal(AGENTS.find((a) => a.id === id)!.team, 'maison');
  // chaque chef sait répondre (il parle pour son équipe dans son sujet Telegram)
  for (const a of AGENTS.filter((x) => x.kind === 'chef')) assert.ok(a.reply, a.id);
});

test('Telegram : le sujet d’un agent, le domaine d’un sujet, la signature', async () => {
  const { domainOf, keyOfThread, signe } = await import('../moteur/telegram.ts');
  const teams = [{ key: 'infra' as const, title: 'Tech', chef: 'chef-tech', members: ['chef-tech', 'mecano'] }, { key: 'maison' as const, title: 'Maison', chef: 'domotique', members: ['domotique', 'intendant'] }];
  assert.equal(domainOf(teams, 'mecano'), 'infra');
  assert.equal(domainOf(teams, 'intendant'), 'maison');
  assert.equal(domainOf(teams, 'standard'), undefined);
  const g = { chat: -100, topics: { infra: 12, maison: 14 } };
  assert.equal(keyOfThread(g, 12), 'infra');
  assert.equal(keyOfThread(g, undefined), 'general');
  assert.equal(keyOfThread(g, 99), 'general');
  assert.equal(signe('la stack news est retombée', 'Sysadmin'), 'Sysadmin : la stack news est retombée');
  assert.equal(signe('Sysadmin : déjà signé', 'Sysadmin'), 'Sysadmin : déjà signé');
  const { domainOfTopic } = await import('../moteur/telegram.ts');
  const all = [{ key: 'video' as const, title: 'Vidéo' }, { key: 'infra' as const, title: 'Tech' }, { key: 'maison' as const, title: 'Maison' }, { key: 'loisirs' as const, title: 'Loisirs' }];
  assert.equal(domainOfTopic(all, '🎬 Vidéo'), 'video');
  assert.equal(domainOfTopic(all, '🎮 Loisirs'), 'loisirs');
  assert.equal(domainOfTopic(all, 'Vidéothèque'), undefined);
  assert.equal(domainOfTopic(all, 'tech'), 'infra');
  assert.equal(domainOfTopic(all, 'Le Chef maison', { maison: 'Chef maison' }), 'maison');
  assert.equal(domainOfTopic(all, 'Divers'), undefined);
});

test('checkTeam repère un outil inconnu et une boucle', () => {
  const broken = [
    { ...AGENTS[0]! },
    { ...AGENTS[1]!, chef: 'x' },
    { ...AGENTS[2]!, id: 'x', chef: 'y', grants: [{ tool: 'nulle-part', access: 'lecture' as const, via: 'api' as const }] },
    { ...AGENTS[3]!, id: 'y', chef: 'x' },
    { ...AGENTS[4]! },
    { ...AGENTS[5]! },
  ];
  const errors = checkTeam(broken, TOOLS, LLMS);
  assert.ok(errors.some((e) => e.includes('outil inconnu nulle-part')));
  assert.ok(errors.some((e) => e.includes('boucle')));
});

test('état : ce qui tourne l’emporte, sinon un branchement à faire rend l’agent « à outiller »', () => {
  const base = AGENTS.find((a) => a.id === 'archiviste')!;
  assert.equal(stateOf(base), 'autonome');
  assert.equal(stateOf(AGENTS.find((a) => a.id === 'interprete')!), 'autonome');
  const { running: _r, ...proposed } = base;
  assert.equal(stateOf(proposed), 'a-brancher');
  assert.equal(stateOf({ ...proposed, grants: [{ tool: 'mealie', access: 'ecriture', via: 'a-faire' }] }), 'a-outiller');
});

// Seuls les rôles qu'Aymeric a demandés peuvent exister avant d'être branchés.
const PROPOSES = ['interprete'];
test('l’équipe ne compte que des agents qui existent vraiment (sauf les rôles demandés par Aymeric)', () => {
  for (const a of AGENTS) assert.ok(a.running || PROPOSES.includes(a.id), a.id);
});

test('un nom choisi remplace le nom affiché sans toucher à l’identifiant ni aux droits', () => {
  const [arch] = withOverrides(AGENTS, { archiviste: { name: '  Philippe ', phrase: 'Je range !' } }).filter((a) => a.id === 'archiviste');
  assert.equal(arch!.name, 'Philippe');
  assert.equal(arch!.defaultName, 'Archiviste');
  assert.equal(arch!.phrase, 'Je range !');
  assert.deepEqual(arch!.grants, AGENTS.find((a) => a.id === 'archiviste')!.grants);
  const [reset] = withOverrides(AGENTS, { archiviste: { name: '' } }).filter((a) => a.id === 'archiviste');
  assert.equal(reset!.name, 'Archiviste');
});

test('chaque agent a une équipe', () => {
  assert.deepEqual(checkTeam(AGENTS.map((a) => (a.id === 'montage' ? { ...a, team: undefined } : a)), TOOLS, LLMS), ['montage : sans équipe']);
});

test('initiales', () => {
  assert.equal(initials('Chef vidéo'), 'CV');
  assert.equal(initials('Philippe'), 'PH');
  assert.equal(initials('Négociateur'), 'NÉ');
});

test('checkTeam repère un LLM inconnu', () => {
  const errors = checkTeam([{ ...AGENTS[0]!, llm: 'gpt' }], TOOLS, LLMS);
  assert.ok(errors.some((e) => e.includes('LLM inconnu gpt')));
});

test('en local : Ayko, la voix (Whisper, synthèse), le Stagiaire, le Comptable, le Juriste, le Coach, le Cuisinier et le Voyagiste ; le reste passe par le cloud', () => {
  for (const a of AGENTS) {
    const llm = LLMS.find((l) => l.id === a.llm)!;
    assert.equal(llm.where, ['ayko', 'transcripteur', 'interprete', 'intendant', 'comptable', 'contrats', 'coach', 'cuisinier', 'voyagiste', 'secretaire', 'deploiement', 'chef-loisirs', 'eclaireur', 'bibliothecaire', 'diffuseur', 'analyste'].includes(a.id) ? 'local' : 'cloud', a.id);
  }
});

test('sondes : depuis le Mac, seul Dockhand est vérifiable sur le homelab', async () => {
  const { HERE, reachable } = await import('../server/config.ts');
  if (HERE !== 'mac') return;
  assert.equal(reachable('homelab', 3010), false);
  assert.equal(reachable('homelab', 3000), true);
  assert.equal(reachable('nas', 445), true);
});

test('Telegram : le Markdown des agents devient du HTML propre', async () => {
  const { md } = await import('../moteur/telegram.ts');
  assert.equal(md('## Le point\n- **Monteur** : dérush fini\n- *Animateur* : en cours'), '<b>Le point</b>\n• <b>Monteur</b> : dérush fini\n• <i>Animateur</i> : en cours');
  assert.equal(md('a < b & `npm test`'), 'a &lt; b &amp; <code>npm test</code>');
  assert.equal(md('voir [la vidéo](https://qg.lefeyer.fr/x)'), 'voir <a href="https://qg.lefeyer.fr/x">la vidéo</a>');
  assert.equal(md('fichier mon_fichier_test.ts'), 'fichier mon_fichier_test.ts');
});

test('Sysadmin : une intervention se prépare, et ne part qu’après le GO d’Aymeric', async () => {
  const { parseIntervention, describe, goNow } = await import('../moteur/intervention.ts');
  const raw = 'Je prépare.\n```intervention\n{"titre":"Mettre à jour minix","machines":["minix"],"probleme":"26 paquets","plan":["ssh root@192.168.68.102 apt-get update"],"risques":"rien de grave","retour":"snapshot"}\n```';
  const { text, intervention } = parseIntervention(raw);
  assert.equal(text, 'Je prépare.');
  assert.ok(intervention);
  const description = describe(intervention!, 'mets à jour minix');
  const base = { id: 'x', projectId: 'homelab', parentId: null, kind: 'tache' as const, title: 't', description, status: 'a_verifier' as const, dueDate: null };
  assert.equal(goNow({ ...base, comments: [] }), false);
  assert.equal(goNow({ ...base, comments: [{ author: 'Aymeric', text: 'GO', at: '' }] }), true);
  assert.equal(goNow({ ...base, comments: [{ author: 'Tom', text: 'go', at: '' }] }), false);
  assert.equal(goNow({ ...base, status: 'a_faire', comments: [{ author: 'Aymeric', text: 'GO', at: '' }] }), true);
  assert.equal(goNow({ ...base, status: 'a_valider', comments: [{ author: 'Aymeric', text: 'GO', at: '' }] }), false);
  assert.equal(goNow({ ...base, comments: [{ author: 'Aymeric', text: 'GO', at: '' }, { author: 'Sysadmin', text: 'GO reçu, je m’y mets.', at: '' }] }), false);
  assert.equal(goNow({ ...base, description: 'autre', comments: [{ author: 'Aymeric', text: 'GO', at: '' }] }), false);
  assert.equal(parseIntervention('```intervention\n{"titre":"x"}\n```').intervention, null);
});

test('Salaires : chaque session va à son agent (ou à Aymeric), et le forfait se partage au prorata', async () => {
  const { attribute, costOf } = await import('../moteur/salaires.ts');
  const { calcul } = await import('../server/salaires.ts');
  const names = [{ id: 'animations', name: 'Animateur' }, { id: 'montage', name: 'Monteur' }, { id: 'chef-video', name: 'Chef vidéo' }];
  const none = new Map<string, string>();
  assert.equal(attribute('sdk-cli', 'Tu es l’Animateur de l\'équipe vidéo du QG AyLabs', names, none, 's'), 'animations');
  assert.equal(attribute('sdk-cli', 'Tu es le Chef vidéo de l\'équipe vidéo AyLabs.', names, none, 's'), 'chef-video');
  assert.equal(attribute('sdk-cli', 'Tu es lancé par l\'outil « montage ». Une animation 16:9 d\'une vidéo, short', names, none, 's'), 'animations');
  assert.equal(attribute('sdk-cli', 'Tu es lancé par l\'outil « montage ». Propose UN SEUL short vertical', names, none, 's'), 'montage');
  assert.equal(attribute('claude-desktop', 'fais-moi un outil', names, none, 's'), 'aymeric');
  assert.equal(attribute('qg-aylabs-moteur', '## Conteneurs', names, none, 's'), '_moteur');
  assert.equal(attribute('qg-aylabs-moteur', '## Conteneurs', names, new Map([['s', 'mecano']]), 's'), 'mecano');
  assert.equal(attribute('qg-aylabs-developpeur', '[QG AyLabs]', names, none, 's'), 'developpeur');
  // Opus 5.5 : 1 M en entrée = 4 $, 1 M en sortie = 20 $, 1 M lu en cache = 0,20 $
  assert.equal(Math.round(costOf('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6 }) * 100) / 100, 24.2);
  const cell = (cost: number) => ({ cost, tokens: cost * 1000, output: cost * 10, sessions: 1 });
  const days = { '2026-12-01': { aymeric: cell(80), animations: cell(10) }, '2026-12-18': { _moteur: cell(10) }, '2026-11-01': { animations: cell(999) } };
  const { total, rows } = calcul(days, [{ agent: 'mecano', cost: 3 }, { agent: 'standard', cost: 1 }, { agent: 'developpeur', cost: 50 }], '2026-12-01');
  assert.equal(total, 100);
  assert.deepEqual(rows.map((r) => [r.who, r.cost]), [['aymeric', 80], ['animations', 10], ['mecano', 7.5], ['standard', 2.5]]);
});

test('Sysadmin : un GO dans la conversation (Telegram, QG) vaut le GO dans la tâche', async () => {
  const { isChatGo } = await import('../moteur/intervention.ts');
  for (const s of ['GO', 'go', 'oui GO regarde pour mes backups', 'ok go', 'vas-y go', 'GO pour minix', 'corrige maintenant, go']) assert.ok(isChatGo(s), s);
  for (const s of ['c’est quand la prochaine ronde', 'regarde pour les backups', 'j’ai mis mon GO là-bas ?'.replace('GO', 'commentaire'), 'go-pro est en panne']) assert.ok(!isChatGo(s), s);
});

test('Sysadmin : résumé court pour Telegram, une intervention faite ne se refait pas, un GO après son compte rendu prépare les suites', async () => {
  const { splitReport, goNow, suiteNow, describe, parseInterventions } = await import('../moteur/intervention.ts');
  const s = splitReport('RÉSUMÉ : 117 et 138 n’existent plus ; le 125 manque de place.\n---\n# Rapport\nle détail');
  assert.equal(s.resume, '117 et 138 n’existent plus ; le 125 manque de place.');
  assert.equal(s.detail, '# Rapport\nle détail');
  assert.equal(splitReport('# Titre\nligne 1\nligne 2').resume, 'ligne 1\nligne 2');
  const i = { titre: 'Diag', machines: ['minix'], probleme: 'p', plan: ['ssh root@192.168.68.102 ls'], risques: 'aucun', retour: '—' };
  const base = { id: 'x', projectId: 'homelab', parentId: null, kind: 'tache' as const, title: 'Diag', description: describe(i, 'regarde'), status: 'a_faire' as const, dueDate: null };
  const c = (author: string, text: string) => ({ author, text, at: '' });
  const fait = [c('Aymeric', 'GO'), c('Sysadmin', 'GO reçu, je m’y mets.'), c('Sysadmin', 'Fait.\n\nÀ faire : 1. … 2. …'), c('Aymeric', 'GO pour intervention 1 et 2')];
  assert.equal(goNow({ ...base, comments: fait }), false);
  assert.equal(suiteNow({ ...base, comments: fait })?.go, 'GO pour intervention 1 et 2');
  assert.equal(suiteNow({ ...base, comments: [...fait, c('Sysadmin', 'Je prépare les suites que tu valides.')] }), null);
  assert.equal(suiteNow({ ...base, comments: fait.slice(0, 3) }), null);
  const two = '```intervention\n{"titre":"A","plan":["x"],"risques":"r"}\n```\n```intervention\n{"titre":"B","plan":["y"],"risques":"r"}\n```';
  assert.deepEqual(parseInterventions(two).list.map((x) => x.titre), ['A', 'B']);
});

test('Aynalytics : https sur internet, http seulement vers une adresse privée du tunnel Pangolin', async () => {
  const { aynalyticsConfig } = await import('../moteur/aynalytics.ts');
  const read = 'x'.repeat(64);
  assert.equal(aynalyticsConfig({ AYNALYTICS_URL: 'http://stats.aynalytics.internal:8081', AYNALYTICS_READ_TOKEN: read })?.url, 'http://stats.aynalytics.internal:8081');
  assert.equal(aynalyticsConfig({ AYNALYTICS_URL: 'http://100.90.1.5:8081', AYNALYTICS_READ_TOKEN: read })?.pangolin, null);
  assert.throws(() => aynalyticsConfig({ AYNALYTICS_URL: 'http://aynalytics.aycorp.dev', AYNALYTICS_READ_TOKEN: read }));
  assert.equal(aynalyticsConfig({ AYNALYTICS_URL: 'https://aynalytics.aycorp.dev', AYNALYTICS_READ_TOKEN: read })?.url, 'https://aynalytics.aycorp.dev');
});

test('aucun octet nul dans les consignes des agents (Claude refuse de démarrer avec)', async () => {
  const fs = await import('node:fs'), path = await import('node:path');
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk('agents').filter((f) => f.endsWith('.md'))) assert.ok(!fs.readFileSync(f).includes(0), `octet nul dans ${f}`);
});

test('Telegram : sans résumeur, les liens et les titres partent, on garde les premières lignes', async () => {
  const { briefLocal } = await import('../moteur/telegram.ts');
  assert.equal(briefLocal('## Titre\nFait (https://x.fr/p?t=1).\nReste : ton GO.'), 'Fait\nReste : ton GO.');
  assert.ok(!briefLocal('voir https://qg.lefeyer.fr/demander').includes('http'));
  assert.equal(briefLocal('1\n2\n3\n4\n5\n6\n7\n8').split('\n').length, 7);
});

test('Secrétaire : un fil attend Aymeric si son dernier message vient de l’extérieur ; un signalement par nouveau message', async () => {
  const { waitingOn, toAlert, alertText } = await import('../moteur/mails.ts');
  const now = Date.parse('2026-12-19T12:00:00Z');
  const t = (outLast: boolean) => ({ id: 'a', subject: 'Contrat', lastDate: '', brandName: 'Kaspersky', messages: [
    { date: '2026-12-10T10:00:00Z', outgoing: true }, { date: '2026-12-16T10:00:00Z', outgoing: outLast, from: { name: 'Alex' }, snippet: 'Alors ?' }] });
  const w = waitingOn(t(false), now)!;
  assert.equal(w.jours, 3); assert.equal(w.de, 'Alex');
  assert.equal(waitingOn(t(true), now), null);
  assert.equal(waitingOn({ ...t(false), archived: true }, now), null);
  assert.equal(toAlert([w], {}).length, 1);
  assert.equal(toAlert([w], { a: w.dernier }).length, 0);
  assert.equal(toAlert([{ ...w, jours: 1 }], {}).length, 0);
  assert.match(alertText([w]), /Alex \(Kaspersky\) attend ta réponse depuis 3 jours/);
});

test('Chef vidéo : il transmet une consigne à l’Animateur et lance le rendu 4K (blocs montage)', async () => {
  const { parseMontage, label } = await import('../moteur/montage.ts');
  const r = parseMontage('C’est transmis.\n```montage\n[{"projet":"health-f135","action":"message","etape":"animations","texte":"Prends la vidéo https://youtu.be/x"},{"projet":"health-f135","action":"rendu","cibles":["principal"]}]\n```');
  assert.equal(r.text, 'C’est transmis.');
  assert.equal(r.actions.length, 2);
  assert.match(label(r.actions[1]!), /4K/);
  assert.equal(parseMontage('```montage\n{"projet":"x","action":"message","etape":"cuisine","texte":"a"}\n```').actions.length, 0);
  assert.equal(parseMontage('```montage\n{"projet":"x","action":"message","etape":"animations"}\n```').errors[0], 'consigne vide');
});

test('Monteur : il suit le rendu qu’il a lancé et prévient à la fin (statuts de Montage Studio)', async () => {
  const { renduState } = await import('../moteur/montage.ts');
  assert.equal(renduState({ enCours: true, principal: { statut: 'fini' } }), 'tourne');
  assert.equal(renduState({ principal: { statut: 'fini' }, shorts: { s1: { statut: 'en-cours' } } }, ['s1']), 'tourne', 'un short suivi pour lui-même');
  assert.equal(renduState({ principal: { statut: 'fini' }, shorts: { s1: { statut: 'fini' } } }, ['principal', 's1']), 'fini');
  assert.equal(renduState({ principal: { statut: 'fini' }, shorts: { s1: { statut: 'echec' } } }, ['principal', 's1']), 'rate');
  assert.equal(renduState({ principal: { statut: 'en-cours' } }), 'tourne');
  assert.equal(renduState({ principal: { statut: 'fini' } }), 'fini');
  assert.equal(renduState({ principal: { statut: 'echec' } }), 'rate');
  assert.equal(renduState({}), null);
});

test('GO dans la conversation : seuls les mots d’Aymeric comptent, jamais le GO écrit par un collègue dans un relais', async () => {
  const { aymericWords, isChatGo } = await import('../moteur/intervention.ts');
  const relais = 'Décision d’Aymeric (valeur par défaut, GO donné) : mets PLEX_ACCOUNTS.\n\nLa demande d’origine d’Aymeric : « fais la tâche « Choisir les comptes Plex » »';
  assert.equal(isChatGo(aymericWords(relais)), false);
  const { pickGo } = await import('../moteur/intervention.ts');
  const watched = { id: 'w', title: 'Watched : ne garder que le compte propriétaire Plex' } as never;
  assert.equal(pickGo('ok go', [watched]), watched, 'GO court : la seule en attente');
  assert.equal(pickGo('Dans le projet « Homelab », dépile toutes les tâches « à faire ». C’est son GO pour minix et beelink.', [watched]), 'aucune', 'un dépilage ne vaut pas GO pour une autre tâche');
  assert.equal(pickGo('Dans le projet « Homelab », c’est son GO pour Watched et le compte propriétaire Plex, vas-y maintenant.', [watched]), watched);
  assert.equal(isChatGo(aymericWords('Mets à jour minix.\n\nLa demande d’origine d’Aymeric : « ok go »')), true);
  assert.equal(aymericWords('GO pour minix'), 'GO pour minix');
});

test('Comptable : tous les montants de son contexte arrivent en euros, aucun champ en centimes (bug ×100 du 23/12)', () => {
  assert.deepEqual(euros({ amountCents: 40000, a: [{ adsenseCents: 123456, x: 'Cents' }], nul: { manualCashCents: null } }), { amount: 400, a: [{ adsense: 1234.56, x: 'Cents' }], nul: { manualCash: null } });
  const ctx = AGENTS.find((a) => a.id === 'comptable')!.reply!.context!;
  const analytics = { totals: { adsenseCents: 50000 }, previousTotals: { adsenseCents: 1 }, series: [{ period: '2026-12', manualCashCents: 40000, inKindCents: 50000 }], byCategory: [{ category: 'sponso', amountCents: 40000 }], byExpenseCategory: [], byChannel: [] };
  const sponsos = [{ label: 'Kaspersky', amountCents: 40000, status: 'paye', deadline: null, paidAt: '2026-12-10' }, { label: 'Aqara', amountCents: 50000, status: 'a_facturer', deadline: null, paidAt: null }];
  const centimes = (v: unknown): string[] => !v || typeof v !== 'object' ? [] : Object.entries(v).flatMap(([k, x]) => [...(/cents?$/i.test(k) ? [k] : []), ...centimes(x)]);
  for (const c of ctx.filter((c) => c.pick)) {
    assert.doesNotMatch(c.label, /centime/i, c.label);
    const out = c.pick!(c.url.includes('sponsorships') ? sponsos : analytics);
    assert.deepEqual(centimes(out), [], c.label);
  }
  const s = ctx.find((c) => c.url.includes('sponsorships'))!.pick!(sponsos) as any[];
  assert.deepEqual(s.map((x) => [x.sponso, x.montant]), [['Kaspersky', 400], ['Aqara', 500]]);
  const a = ctx.find((c) => c.url.includes('analytics'))!.pick!(analytics) as any;
  assert.equal(a.parMois[0].manualCash, 400);
  assert.equal(a.totaux.adsense, 500);
});
