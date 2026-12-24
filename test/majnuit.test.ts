import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apresSauvegardes, interventionNuit, messageBreaking, nuitDe, simulation } from '../moteur/majnuit.ts';
import { needsQuiet } from '../moteur/intervention.ts';
import type { PveBackupJob, PveNodeTask } from '../moteur/proxmox.ts';

const OUT = `Reading package lists...
The following packages will be upgraded:
  pve-qemu-kvm proxmox-kernel-7.0
2 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.
Inst pve-qemu-kvm [11.1.3-4] (11.1.3-5 Proxmox Debian Repository:stable [amd64])
Inst proxmox-kernel-7.0.14-37-pve-signed (7.0.14-37 Proxmox Debian Repository:stable [amd64])
Conf pve-qemu-kvm (11.1.3-5 Proxmox Debian Repository:stable [amd64])`;
const IPS = { beelink: '192.168.68.100', optiplex: '192.168.68.101', minix: '192.168.68.102' };

test('majnuit : une simulation ordinaire n’est pas cassante, le noyau est vu', () => {
  const s = simulation('minix', OUT);
  assert.deepEqual(s.paquets.map((p) => p.name), ['pve-qemu-kvm', 'proxmox-kernel-7.0.14-37-pve-signed']);
  assert.equal(s.paquets[0]!.from, '11.1.3-4');
  assert.ok(s.noyau);
  assert.deepEqual(s.breaking, []);
});

test('majnuit : cassant = paquet retiré, version majeure de Proxmox, simulation en échec', () => {
  assert.match(simulation('beelink', `${OUT}\nRemv ifupdown [0.8]`).breaking.join(), /retire 1 paquet \(ifupdown\)/);
  assert.match(simulation('beelink', 'Inst pve-manager [9.3.1] (10.0.2 Proxmox:stable [amd64])').breaking.join(), /version majeure \(9\.3\.1 → 10\.0\.2\)/);
  assert.deepEqual(simulation('beelink', 'Inst pve-manager [9.3.1] (9.3.2 Proxmox:stable [amd64])').breaking, []);
  assert.match(simulation('beelink', 'E: Unable to correct problems, you have held broken packages.').breaking.join(), /échoue/);
  assert.match(simulation('beelink', '', false).breaking.join(), /échoue/);
});

test('majnuit : la nuit est celle du soir', () => {
  assert.equal(nuitDe('2026-12-24', '23:10:00'), '2026-12-24');
  assert.equal(nuitDe('2026-12-25', '01:30:00'), '2026-12-24');
  assert.equal(nuitDe('2027-01-01', '03:00:00'), '2026-12-31');
});

test('majnuit : on part juste après les sauvegardes, pas avant', () => {
  const since = Date.parse('2026-12-24T19:00:00Z'), now = Date.parse('2026-12-24T22:40:00Z'), fallback = Date.parse('2026-12-25T01:00:00Z');
  const done: PveNodeTask = { upid: 'u', type: 'vzdump', node: 'optiplex', starttime: Date.parse('2026-12-24T22:00:00Z') / 1000, endtime: Date.parse('2026-12-24T22:35:00Z') / 1000, status: 'OK' };
  const daily: PveBackupJob = { id: 'd', comment: 'Daily', enabled: 1, 'next-run': Date.parse('2026-12-25T22:00:00Z') / 1000 };
  assert.equal(apresSauvegardes([daily], [done], since, now, fallback), null);
  assert.match(apresSauvegardes([daily], [{ ...done, endtime: undefined, status: undefined }], since, now, fallback)!, /en cours sur optiplex/);
  // le samedi : le job du dimanche 1 h démarre dans moins de 3 h → on l'attend
  const weekly: PveBackupJob = { id: 'w', comment: 'Weekly', enabled: 1, 'next-run': Date.parse('2026-12-25T00:00:00Z') / 1000 };
  assert.match(apresSauvegardes([daily, weekly], [done], since, now, fallback)!, /Weekly/);
  assert.equal(apresSauvegardes([daily, { ...weekly, enabled: 0 }], [done], since, now, fallback), null);
  // pas encore de sauvegarde cette nuit : on attend, jusqu'à l'heure de secours
  assert.match(apresSauvegardes([daily], [], since, now, fallback)!, /aucune sauvegarde/);
  assert.equal(apresSauvegardes([daily], [], since, fallback + 1, fallback), null);
});

test('majnuit : plan beelink → minix → optiplex en dernier, rien sans mise à jour', () => {
  assert.equal(interventionNuit([simulation('minix', ''), simulation('optiplex', '')], IPS), null);
  const i = interventionNuit([simulation('optiplex', OUT), simulation('minix', ''), simulation('beelink', OUT)], IPS)!;
  assert.deepEqual(i.machines, ['beelink', 'optiplex']);
  assert.match(i.plan[0]!, /^ssh -o BatchMode=yes root@192\.168\.68\.100 'apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y .*full-upgrade'$/);
  assert.match(i.plan[3]!, /192\.168\.68\.101/);
  assert.match(i.probleme, /Rien de cassant/);
  assert.match(i.probleme, /beelink : 2 paquets dont le noyau/);
  // le plan touche l'optiplex : le circuit habituel attend que plus personne ne travaille
  assert.ok(needsQuiet(`Plan (exactement ces commandes) :\n${i.plan.map((l, n) => `${n + 1}. ${l}`).join('\n')}\nRisques : x`));
  assert.match(messageBreaking([simulation('beelink', `${OUT}\nRemv ifupdown [0.8]`)], 'Tâche créée.'), /pas lancées[\s\S]*• beelink : elle retire 1 paquet/);
});
