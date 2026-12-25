import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { alertComptaAccess, checkComptaAccess, lsProbe } from '../moteur/compta.ts';
import { backupJobs, backupReport, errorLines, type PveRead } from '../moteur/proxmox.ts';
import { INTERVENTION_RULES } from '../moteur/intervention.ts';
import { HOMELAB_RULES } from '../moteur/homelab.ts';

// ── Comptable : l'accès aux dossiers des exports ──

test('Comptable : un dossier lisible ou absent passe, un ls qui ne répond pas est coupé', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compta-'));
  try {
    assert.equal(await lsProbe(dir, 3000), null);
    assert.equal(await lsProbe(path.join(dir, 'pas-la'), 3000), null);
    // un « ls » qui reste bloqué (comme macOS sur ~/Documents) : coupé à temps, le moteur n'attend pas
    const t0 = Date.now();
    const why = await lsProbe('30', 300, 'sleep');
    assert.match(why!, /pas de réponse/);
    assert.ok(Date.now() - t0 < 3000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Comptable : l’alerte donne les deux façons de régler l’accès', async () => {
  assert.equal(await checkComptaAccess(['/a'], 100, async () => null), null);
  const msg = await checkComptaAccess([path.join(os.homedir(), 'Documents/Indy')], 100, async () => 'accès refusé par macOS');
  assert.match(msg!, /~\/Documents\/Indy : accès refusé par macOS/);
  assert.match(msg!, /Confidentialité et sécurité → Fichiers et dossiers/);
  assert.match(msg!, /Accès complet au disque/);
  assert.match(msg!, /~\/Compta[\s\S]*COMPTA_INDY/);
});

test('Comptable : une seule alerte tant que ça échoue, une nouvelle après un retour', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compta-'));
  const state = path.join(dir, 'cache', 'compta-acces.txt');
  const sent: string[] = [];
  const send = async (t: string) => { sent.push(t); };
  let broken = true;
  const probe = async () => (broken ? 'accès refusé par macOS' : null);
  try {
    assert.equal(await alertComptaAccess(state, send, ['/x'], 100, probe), 'alerte');
    assert.equal(await alertComptaAccess(state, send, ['/x'], 100, probe), 'deja');
    broken = false;
    assert.equal(await alertComptaAccess(state, send, ['/x'], 100, probe), 'ok');
    assert.ok(!fs.existsSync(state));
    broken = true;
    assert.equal(await alertComptaAccess(state, send, ['/x'], 100, probe), 'alerte');
    assert.equal(sent.length, 2);
    // un envoi raté ne compte pas comme « déjà alerté »
    fs.rmSync(state);
    await assert.rejects(alertComptaAccess(state, async () => { throw new Error('Telegram'); }, ['/x'], 100, probe));
    assert.ok(!fs.existsSync(state));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── Sysadmin : les sauvegardes Proxmox, lues sans GO ──

const UPID_KO = 'UPID:minix:0000A1B2:00C0FFEE:6763A0C0:vzdump::root@pam:';
const UPID_OK = 'UPID:minix:0000A1B3:00C0FFEF:6763A0D0:vzdump:101:root@pam:';
const LOG = [
  ...Array.from({ length: 40 }, (_, n) => `INFO: ligne ${n}`),
  'INFO: Starting Backup of VM 105 (lxc)',
  'ERROR: Backup of VM 105 failed - unable to create temporary directory on storage nas',
  'INFO: Backup job finished with errors',
  'TASK ERROR: job errors',
];

function fakePve(fail: Record<string, string> = {}): { get: PveRead; paths: string[] } {
  const paths: string[] = [];
  const get = (async (p: string) => {
    paths.push(p);
    for (const [k, why] of Object.entries(fail)) if (p.startsWith(k)) throw new Error(why);
    if (p === '/cluster/backup') return [{ id: 'backup-nas', schedule: 'sun 01:00', storage: 'nas', all: 1, exclude: '125', mode: 'snapshot', enabled: 1 }];
    if (p.startsWith('/nodes/minix/tasks?')) return [
      { upid: UPID_OK, type: 'vzdump', id: '101', node: 'minix', starttime: 1_766_000_000, endtime: 1_766_000_100, status: 'OK' },
      { upid: UPID_KO, type: 'vzdump', node: 'minix', starttime: 1_766_050_000, endtime: 1_766_050_900, status: 'job errors' },
    ];
    if (p.startsWith('/nodes/beelink/tasks?')) return [];
    if (p === `/nodes/minix/tasks/${UPID_KO}/log?limit=5000`) return LOG.map((t, n) => ({ n: n + 1, t }));
    throw new Error(`chemin inattendu ${p}`);
  }) as PveRead;
  return { get, paths };
}

test('Sysadmin : jobs de sauvegarde, dernières tâches vzdump, et la fin du log de celles en échec', async () => {
  const { get, paths } = fakePve();
  const r = await backupReport(get, ['minix', 'beelink']);
  assert.deepEqual(r.jobs, [{ id: 'backup-nas', actif: true, quand: 'sun 01:00', prochain: null, stockage: 'nas', mode: 'snapshot', noeud: 'tous', invites: 'tous sauf 125', note: undefined }]);
  const minix = r.dernieresParNoeud.find((n) => n.noeud === 'minix')!;
  assert.deepEqual((minix.taches as { statut: string }[]).map((t) => t.statut), ['job errors', 'OK']);
  assert.equal(r.echecs.length, 1);
  const e = r.echecs[0]!;
  assert.equal(e.cible, 'tout le job');
  assert.deepEqual(e.erreurs, ['ERROR: Backup of VM 105 failed - unable to create temporary directory on storage nas', 'TASK ERROR: job errors']);
  assert.equal(e.finDuLog!.length, 30);
  assert.equal(e.finDuLog!.at(-1), 'TASK ERROR: job errors');
  // seulement des lectures, et l'UPID tel quel dans le chemin
  assert.ok(paths.includes(`/nodes/minix/tasks/${UPID_KO}/log?limit=5000`));
  assert.ok(!paths.some((p) => p.includes(UPID_OK)));
});

test('Sysadmin : une lecture qui échoue est dite, avec son erreur, et le reste est rapporté', async () => {
  const { get } = fakePve({ '/cluster/backup': 'Proxmox 403 (droit manquant au token)', '/nodes/beelink/': 'Proxmox ne répond pas', [`/nodes/minix/tasks/${UPID_KO}`]: 'Proxmox 500' });
  const r = await backupReport(get, ['minix', 'beelink']);
  assert.equal(r.jobs, 'illisible (/cluster/backup) : Proxmox 403 (droit manquant au token)');
  assert.equal(r.dernieresParNoeud.find((n) => n.noeud === 'beelink')!.taches, 'illisible (/nodes/beelink/tasks) : Proxmox ne répond pas');
  assert.match(r.echecs[0]!.erreurs as string, /^illisible \(log de la tâche du .*\) : Proxmox 500$/);
  assert.equal(r.echecs[0]!.finDuLog, undefined);
});

test('Sysadmin : petits morceaux de la lecture des sauvegardes', () => {
  assert.deepEqual(errorLines(['INFO: ok', 'ERROR: x', 'command failed: y']), ['ERROR: x', 'command failed: y']);
  assert.equal(backupJobs([{ id: 'j', enabled: 0, vmid: '101,102', dow: 'sat', starttime: '02:00' }])[0]!.actif, false);
  assert.equal(backupJobs([{ id: 'j', vmid: '101,102', dow: 'sat', starttime: '02:00' }])[0]!.quand, 'sat 02:00');
});

test('Sysadmin : consignes, lire et rapporter sans GO, le GO seulement pour ce qui modifie', () => {
  for (const rules of [HOMELAB_RULES, INTERVENTION_RULES]) {
    assert.match(rules, /ni tâche ni GO|jamais de tâche ni\s+n'attend de GO/);
    assert.match(rules, /dis laquelle et (l'erreur exacte|pourquoi)/);
  }
  assert.match(INTERVENTION_RULES, /Le job vzdump échoue parce que/);
  assert.match(INTERVENTION_RULES, /le GO n'est que pour ce qui modifie/i);
  const persona = fs.readFileSync(new URL('../agents/mecano/CLAUDE.md', import.meta.url), 'utf8');
  assert.match(persona, /Une lecture ne demande jamais de GO/);
  assert.match(persona, /quelle lecture a échoué et pourquoi/);
  assert.ok(!persona.includes('\0'));
});

// ── Sysadmin : un ordre explicite d'Aymeric vaut GO ──
import { isExplicitOrder } from '../moteur/intervention.ts';

test('Sysadmin : « tu peux redémarrer minix oui » vaut GO ; une question, un rapport ou un refus non', () => {
  for (const t of ['tu peux redemarrer minix oui', 'Tu peux redémarrer minix, vas-y', 'Redémarre minix', 'mets à jour minix',
    'vas-y fais-le', 'lance-la', 'fais le', 'oui', 'GO', 'ok pour la mise à jour', 'mets à jour beelink puis minix', 'relance la sauvegarde de la 105',
    'Il y a pas mal de mises à jour à faire, vas-y, mets à jour. Juste, Optiplex, tu le mets à jour plus tard.',
    'Go pour les mises à jour, je te le donne ici, vas-y, fais les mises à jour', 'dépile les tâches du projet Homelab', 'corrige les erreurs de Gitea',
    'Mets à jour Gitea.\n\nLa demande d’origine d’Aymeric : « mets à jour Gitea »'])
    assert.ok(isExplicitOrder(t), t);
  for (const t of ['tu peux redémarrer minix ?', 'faut-il mettre à jour minix ?', 'regarde les backups', 'fais-moi un rapport sur minix',
    'ne redémarre pas minix', 'non', 'attends avant de mettre à jour', 'pourquoi la sauvegarde échoue', 'il y a des paquets à mettre à jour ?',
    'GO, mets à jour.\n\nLa demande d’origine d’Aymeric : « regarde les backups »', 'mets à jour minix plus tard',
    // 23/12 : un compte rendu au passé n'est pas un « lance-le », et « ne lance rien » l'emporte sur le reste
    'Au démarrage, pve-guests a lancé le 133 à 11:00:06 et le NFS n’a été monté qu’à 11:00:10.',
    'Le 133 a été relancé et tourne. Prépare une intervention pour minix, avec retour en arrière. Ne lance rien : Aymeric décidera dans la tâche.',
    'Fais un diagnostic sans rien modifier, puis corrige le plan.'])
    assert.ok(!isExplicitOrder(t), t);
  assert.match(INTERVENTION_RULES, /vaut GO : le moteur la note comme GO et la lance tout de suite/);
});

// ── Sysadmin : attendre la fin d'une sauvegarde (vzdump) puis reprendre le plan seul ──
import { WAIT_EVERY, WAIT_MAX, describe as describeIntervention, goNow, machinesOf, parseAttente, runningBackups, waitDue, waitStep } from '../moteur/intervention.ts';

test('Sysadmin : une sauvegarde en cours fait attendre, sa fin fait reprendre, 3 h d’attente font abandonner', () => {
  const since = Date.UTC(2026, 11, 19, 22, 0);
  assert.equal(waitStep({ since }, since + 60_000, null), 'reprendre');
  assert.equal(waitStep({ since }, since + 2 * 3600_000, 'vzdump de 106 sur optiplex depuis 23:00'), 'attendre');
  assert.equal(waitStep({ since }, since + WAIT_MAX, 'vzdump de 106 sur optiplex depuis 23:00'), 'abandonner');
  // fini au-delà de 3 h : on reprend quand même
  assert.equal(waitStep({ since }, since + WAIT_MAX + 60_000, null), 'reprendre');
  const w = { since, checked: since, what: 'x' };
  assert.ok(!waitDue(w, since + WAIT_EVERY - 1));
  assert.ok(waitDue(w, since + WAIT_EVERY));
  assert.ok(!waitDue({ ...w, ready: true }, since + WAIT_EVERY));
});

test('Sysadmin : la ligne ATTENTE_SAUVEGARDE du compte rendu est lue et retirée ; la phrase du 19/12 aussi', () => {
  const r = parseAttente('RÉSUMÉ : arrêté à l’étape 1.\n---\nUn vzdump tourne.\nATTENTE_SAUVEGARDE: vzdump du LXC 106 sur optiplex depuis 23:00');
  assert.equal(r.what, 'vzdump du LXC 106 sur optiplex depuis 23:00');
  assert.ok(!r.text.includes('ATTENTE_SAUVEGARDE'));
  assert.equal(parseAttente('**ATTENTE_SAUVEGARDE: vzdump de 106**').what, 'vzdump de 106');
  assert.equal(parseAttente('Fait. Le vzdump en cours n’a pas été touché, pas besoin de relancer.').what, null, 'sans la ligne, pas de pause');
  for (const t of ['RÉSUMÉ : minix à jour, aucune sauvegarde en cours.\n---\n26 paquets.', 'Fait. La sauvegarde de 23:00 s’est bien terminée.'])
    assert.equal(parseAttente(t).what, null, t);
});

test('Sysadmin : seuls les vzdump qui tournent comptent, sur les machines visées par la tâche', () => {
  const start = Date.UTC(2026, 11, 19, 22, 0) / 1000; // 23:00 à Paris
  assert.equal(runningBackups([
    { upid: 'UPID:a', type: 'vzdump', id: '106', node: 'optiplex', starttime: start },
    { upid: 'UPID:b', type: 'vzdump', id: '105', node: 'optiplex', starttime: start - 86400, endtime: start - 80000, status: 'OK' },
    { upid: 'UPID:c', type: 'qmstart', id: '101', node: 'optiplex', starttime: start },
  ], 'optiplex'), 'vzdump de 106 sur optiplex depuis 23:00');
  assert.equal(runningBackups([{ upid: 'UPID:b', type: 'vzdump', node: 'minix', starttime: start, endtime: start + 60, status: 'OK' }], 'minix'), null);
  const i = { titre: 'Mettre à jour minix', machines: ['minix'], probleme: '', plan: ["ssh root@192.168.68.102 'apt-get update'"], risques: 'r', retour: '' };
  assert.deepEqual(machinesOf(describeIntervention(i, 'mets à jour minix')), ['minix']);
  // la parenthèse sur l'optiplex ne compte pas comme machine
  assert.deepEqual(machinesOf(describeIntervention({ ...i, machines: ['minix'], plan: ['pct snapshot 125 avant'] }, 'x')), ['minix']);
  assert.deepEqual(machinesOf(describeIntervention({ ...i, machines: [], plan: ['echo'] }, 'x')), ['beelink', 'optiplex', 'minix']);
  assert.match(INTERVENTION_RULES, /vzdump en cours/);
});

test('Sysadmin : une intervention abandonnée après 3 h ne repart pas seule, un nouveau GO la relance', () => {
  const i = { titre: 'Mettre à jour minix', machines: ['minix'], probleme: '', plan: ['echo'], risques: 'r', retour: '' };
  const base = { id: 't', projectId: 'p', parentId: null, kind: 'tache' as const, title: 'x', description: describeIntervention(i, 'x'), status: 'a_verifier' as const, dueDate: null };
  const go = { author: 'Aymeric', text: 'GO' }, ab = { author: 'Sysadmin', text: 'Abandonné : la sauvegarde est toujours en cours après 3 h.' };
  assert.ok(goNow({ ...base, comments: [go] } as never));
  assert.ok(!goNow({ ...base, comments: [go, ab] } as never));
  assert.ok(goNow({ ...base, comments: [go, ab, go] } as never));
});

test('Projets : une tâche finie passe « fait », sans étape « à valider » (Aymeric, 23/12)', async () => {
  const { DONE, DONE_WORD, doneLine, deliveredReply, PROJETS_RULES } = await import('../moteur/projets.ts');
  assert.equal(DONE, 'fait');
  // ce que lit Aymeric (récap, étapes, réponse dans la tâche, consignes de la Cheffe de projet) : plus jamais « à valider » (25/12)
  assert.equal(DONE_WORD, 'fait');
  assert.equal(doneLine(['A', 'B']), '\n\nFaites dans Projets : A · B.');
  assert.doesNotMatch(deliveredReply('719ffac'), /valider/);
  assert.doesNotMatch(PROJETS_RULES, /« À valider »|passe « à valider »/);
  // le moteur n'écrit plus « à valider » en dur dans un texte : seulement par DONE_WORD / doneLine
  const { readFileSync } = await import('node:fs');
  const code = readFileSync(new URL('../moteur/moteur.ts', import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /à valider/i);
});
