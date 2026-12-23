import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS } from '../shared/team.ts';
import { withOverrides } from '../shared/org.ts';
import { goTarget, relaysOf, renvoiVers, routingPrompt } from '../shared/routing.ts';
import { parseRelay, relayRules } from '../moteur/relais.ts';
import type { Turn } from '../shared/types.ts';

const now = Date.parse('2026-12-20T18:00:00Z');
const turn = (agent: string | null, answer: string, minutes = 5): Turn => ({ text: 'mets à jour minix', agent, answer, at: new Date(now - minutes * 60_000).toISOString() });

test('GO : un accord va à l’agent qui l’attendait, sans Haiku, quoi que dise la suite', () => {
  const sysadmin = [turn('mecano', 'Intervention prête dans le projet Homelab : apt upgrade sur minix, puis reboot.\nJ’attends ton GO sur la tâche Homelab.')];
  assert.equal(goTarget('GO je mettrais ha-MCP en écriture tout à l’heure', sysadmin, AGENTS, now), 'mecano');
  for (const t of ['go', 'Oui vas-y', 'ok', 'Vas-y', 'd’accord, et préviens-moi', '« GO »']) assert.equal(goTarget(t, sysadmin, AGENTS, now), 'mecano', t);
  // d'autres façons de demander l'accord
  assert.equal(goTarget('oui', [turn('cuisinier', 'Je peux mettre la raclette samedi soir. Je le fais ?')], AGENTS, now), 'cuisinier');
  assert.equal(goTarget('go', [turn('chef-video', 'Le montage est prêt. Réponds GO pour lancer l’Animateur.')], AGENTS, now), 'chef-video');
  // pas un accord, pas de demande d'accord, trop tard, ou personne
  assert.equal(goTarget('Gogo Penguin en concert ?', sysadmin, AGENTS, now), null);
  assert.equal(goTarget('mets ha-MCP en écriture', sysadmin, AGENTS, now), null);
  assert.equal(goTarget('GO', [turn('mecano', 'Tout tourne, rien à signaler.')], AGENTS, now), null);
  assert.equal(goTarget('GO', [turn('mecano', 'J’attends ton GO.', 31)], AGENTS, now), null);
  assert.equal(goTarget('GO', [], AGENTS, now), null);
  assert.equal(goTarget('GO', [turn(null, 'J’attends ton GO.')], AGENTS, now), null);
  // seul le dernier échange compte
  assert.equal(goTarget('GO', [turn('mecano', 'J’attends ton GO.'), turn('cuisinier', 'Ce soir : raclette.')], AGENTS, now), null);
});

test('GO : dans une réponse réunie, c’est celui qui a demandé le GO qui le reçoit', () => {
  const both = turn('chef-projet', 'Je passe la main au Sysadmin pour la tâche Homelab.\n\nSysadmin :\nIntervention préparée. J’attends ton GO.');
  assert.equal(goTarget('GO', [both], AGENTS, now), 'mecano');
  const web = turn('mecano', 'chef-projet : Je passe la main.\n\nmecano : Plan prêt, donne-moi ton accord.');
  assert.equal(goTarget('ok', [web], AGENTS, now), 'mecano');
  const chef = turn('chef-projet', 'J’ai trois tâches à dépiler, je les confie au Tech lead ?\n\nSysadmin :\nRien à faire de mon côté.');
  assert.equal(goTarget('oui', [chef], AGENTS, now), 'chef-projet');
});

test('le Standardiste connaît les nouvelles règles d’aiguillage', () => {
  const { system, prompt } = routingPrompt(withOverrides(AGENTS, {}), [], 'GO', [turn('mecano', 'J’attends ton GO.')]);
  assert.match(prompt, /commence par GO, oui, ok, vas-y/);
  assert.match(system, /« dans le planning »[^.]*va au cuisinier/);
  assert.match(system, /est-ce que X tourne \?[^.]*le mecano directement/);
  assert.match(system, /consigne durable sur le comportement d'un agent[^.]*l'archiviste/);
  assert.match(system, /contenu du daily[^.]*le journaliste/);
});

test('Relais : une liste ou plusieurs blocs, 2 collègues différents au plus, l’objet seul marche toujours', () => {
  const allowed = ['developpeur', 'mecano', 'domoticien'];
  const liste = 'Je partage.\n```relais\n[{"agent": "mecano", "demande": "Mets à jour minix"}, {"agent": "domoticien", "demande": "Vérifie les intégrations HA"}]\n```';
  const r = parseRelay(liste, allowed);
  assert.equal(r.text, 'Je partage.');
  assert.deepEqual(r.relays, [{ agent: 'mecano', demande: 'Mets à jour minix' }, { agent: 'domoticien', demande: 'Vérifie les intégrations HA' }]);
  // le premier porte les suivants : le moteur n'envoie que `relay`, le QG retrouve les deux
  assert.deepEqual(r.relay, { agent: 'mecano', demande: 'Mets à jour minix', also: [{ agent: 'domoticien', demande: 'Vérifie les intégrations HA' }] });
  assert.deepEqual(relaysOf(JSON.parse(JSON.stringify(r.relay))), r.relays);
  const blocs = 'A.\n```relais\n{"agent": "mecano", "demande": "Infra"}\n```\nB.\n```relais\n{"agent": "domoticien", "demande": "HA"}\n```';
  assert.deepEqual(parseRelay(blocs, allowed).relays.map((x) => x.agent), ['mecano', 'domoticien']);
  assert.equal(parseRelay(blocs, allowed).text, 'A.\n\nB.');
  // doublon, non permis, demande vide, troisième : ignorés
  const trop = '```relais\n[{"agent": "mecano", "demande": "1"}, {"agent": "mecano", "demande": "2"}, {"agent": "pirate", "demande": "3"}, {"agent": "domoticien", "demande": ""}, {"agent": "developpeur", "demande": "4"}, {"agent": "domoticien", "demande": "5"}]\n```';
  assert.deepEqual(parseRelay(trop, allowed).relays, [{ agent: 'mecano', demande: '1' }, { agent: 'developpeur', demande: '4' }]);
  assert.equal(parseRelay('```relais\npas du json\n```', allowed).relay, null);
  assert.deepEqual(relaysOf(null), []);
  // un seul relais : pas de `also`
  assert.deepEqual(parseRelay('```relais\n{"agent": "mecano", "demande": "x"}\n```', allowed).relay, { agent: 'mecano', demande: 'x' });
  assert.match(relayRules([{ id: 'mecano', name: 'Sysadmin', role: 'infra' }]), /\[\{"agent": "<id du premier>"/);
});

test('Renvoi : un collègue relayé qui renvoie la balle nomme l’agent suivant', () => {
  const candidates = AGENTS.filter((a) => a.reply && !a.work && a.kind !== 'standard' && a.id !== 'mecano');
  assert.equal(renvoiVers('Mise à jour de minix préparée. Pour ha-MCP en écriture, c’est hors de ma portée : c’est pour le Domoticien.', candidates), 'domoticien');
  assert.equal(renvoiVers('C’est au Domoticien de régler les intégrations.', candidates), 'domoticien');
  assert.equal(renvoiVers('Je ne peux pas toucher à Home Assistant, voir avec domoticien.', candidates), 'domoticien');
  assert.equal(renvoiVers('Ça relève du Cuisinier.', candidates), 'cuisinier');
  // pas de renvoi : un nom cité sans renvoi, ou personne
  assert.equal(renvoiVers('J’ai redémarré la stack, le Domoticien avait vu juste.', candidates), null);
  assert.equal(renvoiVers('Hors de ma portée, désolé.', candidates), null);
  // un agent déjà passé (hors des candidats) n'est pas relancé
  assert.equal(renvoiVers('C’est pour le Domoticien.', candidates.filter((a) => a.id !== 'domoticien')), null);
});
