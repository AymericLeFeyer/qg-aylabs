import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, TOOLS } from '../shared/team.ts';
import { checkTeam, initials, reportsTo, stateOf, withOverrides } from '../shared/org.ts';

test('l’équipe est cohérente (ids uniques, chefs, outils et collègues connus, pas de boucle)', () => {
  assert.deepEqual(checkTeam(AGENTS, TOOLS), []);
});

test('chaque agent remonte jusqu’à Ayko', () => {
  for (const a of AGENTS) {
    let cur = a;
    while (cur.chef) cur = AGENTS.find((x) => x.id === cur.chef)!;
    assert.equal(cur.id, 'ayko', a.id);
  }
});

test('checkTeam repère un outil inconnu et une boucle', () => {
  const broken = [
    { ...AGENTS[0]! },
    { ...AGENTS[1]!, chef: 'x' },
    { ...AGENTS[2]!, id: 'x', chef: 'y', grants: [{ tool: 'nulle-part', access: 'lecture' as const, via: 'api' as const }] },
    { ...AGENTS[3]!, id: 'y', chef: 'x' },
  ];
  const errors = checkTeam(broken, TOOLS);
  assert.ok(errors.some((e) => e.includes('outil inconnu nulle-part')));
  assert.ok(errors.some((e) => e.includes('boucle')));
});

test('état : ce qui tourne l’emporte, sinon un branchement à faire rend l’agent « à outiller »', () => {
  const cuisine = AGENTS.find((a) => a.id === 'cuisine')!;
  const domotique = AGENTS.find((a) => a.id === 'domotique')!;
  const archiviste = AGENTS.find((a) => a.id === 'archiviste')!;
  assert.equal(stateOf(cuisine), 'a-outiller');
  assert.equal(stateOf(domotique), 'a-brancher');
  assert.equal(stateOf(archiviste), 'autonome');
});

test('un nom choisi remplace le nom affiché sans toucher à l’identifiant ni aux droits', () => {
  const [cuisine] = withOverrides(AGENTS, { cuisine: { name: '  Philippe ', phrase: 'Chef !' } }).filter((a) => a.id === 'cuisine');
  assert.equal(cuisine!.name, 'Philippe');
  assert.equal(cuisine!.defaultName, 'Cuisine');
  assert.equal(cuisine!.phrase, 'Chef !');
  assert.deepEqual(cuisine!.grants, AGENTS.find((a) => a.id === 'cuisine')!.grants);
  const [reset] = withOverrides(AGENTS, { cuisine: { name: '' } }).filter((a) => a.id === 'cuisine');
  assert.equal(reset!.name, 'Cuisine');
});

test('les chefs passent avant les agents sous le standard', () => {
  const under = reportsTo(AGENTS, 'standard');
  const firstAgent = under.findIndex((a) => a.kind === 'agent');
  assert.ok(under.slice(0, firstAgent).every((a) => a.kind === 'chef'));
  assert.ok(under.slice(firstAgent).every((a) => a.kind === 'agent'));
});

test('initiales', () => {
  assert.equal(initials('Chef vidéo'), 'CV');
  assert.equal(initials('Philippe'), 'PH');
  assert.equal(initials('Négociateur'), 'NÉ');
});
