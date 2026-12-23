// Le Sysadmin rend compte dans les tâches reçues, lit la config avant le GO, et ne dit « à valider » que quand tout est fait (22-23/12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  INTERVENTION_RULES, bindMounts, bindMountsFromLog, blocking, describe, goNow, interventionOutcome, isChatGo, isCheck,
  isExplicitOrder, isGoWord, lxcBindMounts, needsQuiet, outcomeHead, parseIntervention, parsePctConfig, placeIntervention,
  receivedOf, sameSubject, snapshotProblems, snapshotTargets, withIntervention, type Intervention,
} from '../moteur/intervention.ts';
import { vet } from '../moteur/homelab.ts';
import type { ProjetItem } from '../moteur/projets.ts';

const c = (author: string, text: string) => ({ author, text, at: '' });
const task = (o: Partial<ProjetItem> & { id: string; title: string }): ProjetItem =>
  ({ projectId: 'homelab', parentId: null, kind: 'tache', description: '', status: 'a_faire', dueDate: null, comments: [], ...o });
const vider: Intervention = { titre: 'Vider /var/tmp du LXC 125', machines: ['optiplex'], probleme: '/var/tmp plein',
  plan: ["ssh root@192.168.68.101 'pct exec 125 -- find /var/tmp -mindepth 1 -mtime +2 -delete'"], risques: 'aucun', retour: '—' };

// ── 1. l'intervention vit dans la tâche reçue, jamais une copie ──

test('Tâches reçues : une seule nommée porte l’intervention ; plusieurs : une tâche dans leur story, chacune y renvoie', () => {
  const liberer = task({ id: '9bbf3299', title: 'Libérer l’espace temporaire du LXC 125', parentId: 'story-lxc', description: 'Le /var/tmp du 125 déborde.' });
  const goVider = task({ id: '4d8e7c4b', title: 'GO : vider /var/tmp', parentId: 'story-lxc' });
  const autre = task({ id: 'aaaa1111', title: 'Mettre à jour minix' });
  const open = [liberer, goVider, autre];
  const one = placeIntervention(vider, 'Fais la tâche 9bbf3299', false, open);
  assert.equal(one.host?.id, '9bbf3299', 'la tâche reçue porte l’intervention');
  assert.deepEqual(one.received, []);
  const two = placeIntervention(vider, 'Dans le projet « Homelab » : fais les tâches 9bbf3299 et 4d8e7c4b', false, open);
  assert.equal(two.host, null, 'une tâche d’intervention neuve…');
  assert.equal(two.parentId, 'story-lxc', '… rangée dans la story d’origine');
  assert.deepEqual(two.received.map((x) => x.id), ['9bbf3299', '4d8e7c4b']);
  // la tâche « GO : vider /var/tmp » d'Aymeric : son titre est le GO
  assert.match(two.go!, /titre de la tâche « GO : vider \/var\/tmp »/);
  // rien de nommé : comme avant, une tâche neuve dans Homelab
  const none = placeIntervention(vider, 'le /var/tmp du 125 est plein, nettoie', true, open);
  assert.equal(none.host, null); assert.equal(none.parentId, null); assert.equal(none.projectId, null);
  assert.match(none.go!, /dans la demande même/);
});

test('Tâches reçues : une intervention ouverte du même sujet est reprise, pas doublée ; une en cours n’est pas touchée', () => {
  const prev = task({ id: '109add85', title: 'Vider /var/tmp du LXC 125', status: 'a_verifier', description: describe(vider, 'x') });
  assert.equal(placeIntervention(vider, 'vide le /var/tmp du 125', false, [prev]).host?.id, '109add85');
  assert.equal(placeIntervention(vider, 'vide le /var/tmp du 125', false, [{ ...prev, status: 'en_cours' }]).host, null);
  assert.ok(sameSubject('Mettre à jour minix', 'Mettre à jour minix et redémarrer'));
  assert.ok(!sameSubject('Mettre à jour minix', 'Mettre à jour beelink'));
});

test('Tâches reçues : la description garde la tâche d’Aymeric, l’intervention s’ajoute (remplacée si refaite)', () => {
  const block1 = describe(vider, 'fais-la');
  const d1 = withIntervention('Le /var/tmp du 125 déborde.', block1);
  assert.ok(d1.startsWith('Le /var/tmp du 125 déborde.'));
  assert.ok(d1.includes(block1));
  const block2 = describe({ ...vider, plan: ['echo 2'] }, 'refais');
  const d2 = withIntervention(d1, block2);
  assert.ok(d2.startsWith('Le /var/tmp du 125 déborde.') && d2.includes('echo 2') && !d2.includes('-mtime +2'));
  // une tâche faite par le Sysadmin : tout est l'intervention
  assert.equal(withIntervention(block1, block2), block2);
  assert.deepEqual(receivedOf(describe(vider, 'x', { received: ['9bbf3299', '4d8e7c4b'] })), ['9bbf3299', '4d8e7c4b']);
});

// ── 2. un commentaire d'Aymeric dans la tâche reçue vaut GO ──

test('GO dans la tâche reçue : « maintenant go », « maintenant » d’Aymeric valent ; un collègue, non ; hors périmètre, il le redemande', () => {
  for (const t of ['maintenant go', 'Maintenant', 'maintenant !', 'GO', 'go pour vider', 'vas-y', 'ok go']) assert.ok(isGoWord(t), t);
  for (const t of ['maintenant que c’est fait, regarde minix', 'vérifie que le GO est passé', 'go ?', 'regarde d’abord']) assert.ok(!isGoWord(t), t);
  const liberer = (comments: ProjetItem['comments']) => task({ id: '9bbf3299', title: 'Libérer l’espace temporaire du LXC 125', comments });
  const ask = 'fais la tâche 9bbf3299';
  assert.match(placeIntervention(vider, ask, false, [liberer([c('Aymeric', 'maintenant go')])]).go!, /maintenant go/);
  assert.equal(placeIntervention(vider, ask, false, [liberer([c('Cheffe de projet', 'GO donné')])]).go, null, 'le GO d’un collègue ne vaut pas');
  assert.equal(placeIntervention(vider, ask, false, [liberer([c('Aymeric', 'GO'), c('Sysadmin', 'Fait.\n\nvidé')])]).go, null, 'un GO déjà consommé ne vaut plus');
  const plus = placeIntervention({ ...vider, horsPerimetre: 'redémarre aussi le LXC 125' }, ask, false, [liberer([c('Aymeric', 'maintenant')])]);
  assert.equal(plus.go, null);
  assert.ok(plus.given, 'le GO était donné…');
  assert.match(plus.noGo[0]!, /sort de ce qui a été demandé \(redémarre aussi le LXC 125\)/);
  assert.equal(parseIntervention('```intervention\n{"titre":"a","plan":["x"],"risques":"r","hors_perimetre":"aucun"}\n```').intervention?.horsPerimetre, undefined);
  assert.equal(parseIntervention('```intervention\n{"titre":"a","plan":["x"],"risques":"r","hors_perimetre":"reboot"}\n```').intervention?.horsPerimetre, 'reboot');
});

test('goNow : « maintenant go » d’Aymeric après la préparation lance ; un GO d’avant une nouvelle préparation, non', () => {
  const base = task({ id: 't', title: 'x', status: 'a_verifier', description: describe(vider, 'x') });
  assert.ok(goNow({ ...base, comments: [c('Sysadmin', 'Préparé. Réponds GO'), c('Aymeric', 'maintenant go')] }));
  assert.ok(!goNow({ ...base, comments: [c('Aymeric', 'GO'), c('Sysadmin', 'Préparé. Réponds GO')] }), 'plan refait : un GO neuf');
  assert.ok(!goNow({ ...base, comments: [c('Sysadmin', 'Préparé.'), c('Aymeric', 'vérifie que ça tourne')] }));
  // une tâche reçue qui a déjà eu une intervention faite peut en recevoir une nouvelle
  assert.ok(goNow({ ...base, comments: [c('Sysadmin', 'Fait.'), c('Sysadmin', 'Préparé.'), c('Aymeric', 'GO')] }));
});

test('GO : un « c’est bon » ou un « vas-y » avec un refus, un report ou une question ne lance rien', () => {
  for (const t of ['c’est bon', 'C’est bon, vas-y', 'vas-y', 'ok fais-le', 'GO']) assert.ok(isGoWord(t), t);
  for (const t of ['c’est bon, j’ai fait la mise à jour moi-même, ne lance rien', 'C’est bon, c’est déjà fait', 'vas-y mollo, attends demain',
    'fais-le pas maintenant', 'c’est bon ?', 'vas-y, ne le fais pas sur minix']) assert.ok(!isGoWord(t), t);
});

test('GO : l’alerte que la ronde envoie au Sysadmin n’est pas un ordre d’Aymeric', () => {
  assert.ok(!isExplicitOrder('Ta ronde vient de trouver ce souci :\nÇa ne va pas : minix ne répond plus.\n\nRépare-le toi-même si un redémarrage suffit.'));
});

// ── 3. un LXC à bind mount ne se snapshotte pas ──

test('Bind mount : lu dans la config ou les logs vzdump ; un pct snapshot sur ce LXC bloque le GO', async () => {
  assert.deepEqual(bindMounts({ mp0: '/mnt/nas,mp=/data', mp1: 'local-lvm:vm-125-disk-1,mp=/srv,size=8G', rootfs: 'local-lvm:vm-125-disk-0' }), ['mp0 (/mnt/nas)']);
  assert.deepEqual(bindMounts(parsePctConfig('arch: amd64\nmp0: /mnt/pve/nas/frigate,mp=/media\nrootfs: local-lvm:x')), ['mp0 (/mnt/pve/nas/frigate)']);
  const log = "INFO: Starting Backup of VM 125 (lxc)\nINFO: excluding bind mount point mp0 ('/mnt/nas') from backup (not a volume)\nINFO: Starting Backup of VM 130 (lxc)";
  assert.deepEqual([...bindMountsFromLog(log)], [['125', ['mp0 (/mnt/nas)']]]);
  const plan = ["ssh root@192.168.68.101 'pct snapshot 125 avant-nettoyage'", "ssh root@192.168.68.101 'pct exec 125 -- rm -rf /var/tmp/x'"];
  assert.deepEqual(snapshotTargets(plan), ['125']);
  const binds = await lxcBindMounts(plan, '', async (id) => (id === '125' ? { mp0: '/mnt/nas,mp=/data' } : null));
  assert.match(snapshotProblems(plan, binds)[0]!, /pct snapshot 125.*bind mount \(mp0 \(\/mnt\/nas\)\).*vzdump 125 --mode snapshot/);
  assert.deepEqual(snapshotProblems(plan, new Map()), []);
  const p = placeIntervention({ ...vider, plan }, 'nettoie le /var/tmp du 125, vas-y', true, [], binds);
  assert.equal(p.go, null, 'pas de GO sur un plan qui ne peut pas marcher');
  assert.match(p.noGo[0]!, /^plan à revoir/);
  assert.match(INTERVENTION_RULES, /bind mount[\s\S]*vzdump <id> --mode\s+snapshot/);
  assert.match(INTERVENTION_RULES, /lis la config de chaque élément touché/);
  const persona = fs.readFileSync(new URL('../agents/mecano/CLAUDE.md', import.meta.url), 'utf8');
  assert.match(persona, /bind mount[\s\S]*vzdump <id> --mode snapshot/);
});

// ── 4. une vérification est une lecture ; l'optiplex n'attend que pour une mise à jour ou un redémarrage ──

test('Vérification : « vérifie », « est-ce que X tourne » ne valent jamais GO, ni pour une intervention ni pour une stack', () => {
  for (const t of ['vérifie que le GO de minix est passé', 'Est-ce que Frigate tourne ?', 'vérifie que gitea a bien redémarré', 'est-ce que GO a marché',
    'Vérifie que minix est à jour.\n\nLa demande d’origine d’Aymeric : « est-ce que minix tourne ? »']) {
    assert.ok(isCheck(t), t);
    assert.ok(!isChatGo(t), t);
    assert.ok(!isExplicitOrder(t), t);
  }
  assert.ok(isExplicitOrder('regarde ce qui cloche puis redémarre minix, vas-y'), 'un ordre après la lecture reste un ordre');
  assert.ok(isChatGo('oui GO regarde pour mes backups'));
  const r = vet([{ op: 'restart', stack: 'gitea' }], 'vérifie que gitea a bien redémarré', {});
  assert.deepEqual(r.go, []);
  assert.match(r.refused[0]!, /vérifier, pas d'agir/);
  assert.equal(vet([{ op: 'restart', stack: 'gitea' }], 'redémarre gitea', {}).go.length, 1);
});

test('Optiplex : seule une mise à jour ou un redémarrage attend ; le collègue qui a passé la main ne compte pas', () => {
  const lecture = describe(vider, 'x');
  assert.ok(!needsQuiet(lecture), 'nettoyer /var/tmp du 125 n’attend pas');
  assert.ok(!needsQuiet(describe({ ...vider, plan: ["ssh root@192.168.68.101 'pct config 125'", "ssh root@192.168.68.101 'df -h'"] }, 'x')));
  assert.ok(needsQuiet(describe({ ...vider, plan: ["ssh root@192.168.68.101 'DEBIAN_FRONTEND=noninteractive apt-get -y full-upgrade'"] }, 'x')));
  assert.ok(needsQuiet(describe({ ...vider, plan: ['ssh root@192.168.68.101 reboot'] }, 'x')));
  assert.ok(needsQuiet(describe({ ...vider, machines: ['minix'], plan: ['ssh root@192.168.68.102 pct reboot 125'] }, 'x')));
  // minix seul : l'IA n'est pas touchée
  assert.ok(!needsQuiet(describe({ ...vider, machines: ['minix'], plan: ['ssh root@192.168.68.102 reboot'] }, 'x')));
  const relayed = describe(vider, 'x', { relay: ['Cheffe de projet'] });
  assert.deepEqual(blocking(['Cheffe de projet', 'Monteur'], relayed), ['Monteur']);
  assert.deepEqual(blocking(['Cheffe de projet'], lecture), ['Cheffe de projet'], 'sans relais, elle compte');
});

// ── 5. « à valider » seulement si tout le plan est fait ──

test('Fin d’intervention : INTERVENTION_FINIE = à valider ; arrêtée, sans marque ou en échec = à vérifier, avec l’étape et la question', () => {
  const fini = interventionOutcome('RÉSUMÉ : /var/tmp vidé.\n---\nTout est fait.\nINTERVENTION_FINIE', true);
  assert.ok(fini.done); assert.ok(!fini.text.includes('INTERVENTION_FINIE'));
  assert.equal(outcomeHead(fini, true), 'Fait.');
  // le 22/12 : arrêtée à l'étape 1 (snapshot refusé), le compte rendu commençait par « Fait. »
  const stop = interventionOutcome('Fait. Rien n’a été fait : le snapshot est refusé.\nINTERVENTION_ARRETEE: 1 | Je passe par vzdump --mode snapshot ?', true);
  assert.ok(!stop.done);
  assert.deepEqual(stop.stop, { step: '1', question: 'Je passe par vzdump --mode snapshot ?' });
  assert.match(outcomeHead(stop, true), /^Arrêtée à l’étape 1 : rien de plus n’a été lancé\. Je passe par vzdump/);
  assert.ok(!stop.text.includes('INTERVENTION_ARRETEE'));
  const sans = interventionOutcome('Fait. Tout est bon.', true);
  assert.ok(!sans.done, '« Fait. » en tête ne suffit pas');
  assert.match(outcomeHead(sans, true), /à vérifier/);
  assert.ok(!interventionOutcome('INTERVENTION_FINIE', false).done, 'une session en erreur n’est jamais finie');
  assert.ok(!interventionOutcome('INTERVENTION_FINIE\nINTERVENTION_ARRETEE: 3 | ?', true).done, 'un arrêt l’emporte');
  assert.ok(interventionOutcome('**INTERVENTION_FINIE**', true).done);
  assert.match(fs.readFileSync(new URL('../moteur/intervention.ts', import.meta.url), 'utf8'), /« INTERVENTION_FINIE » seulement si TOUT le plan est fait/);
});
