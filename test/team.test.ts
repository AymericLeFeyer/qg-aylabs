import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENTS, LLMS, TOOLS } from '../shared/team.ts';
import { checkTeam, initials, stateOf, withOverrides } from '../shared/org.ts';

test('l’équipe est cohérente (ids uniques, chefs, outils et collègues connus, pas de boucle)', () => {
  assert.deepEqual(checkTeam(AGENTS, TOOLS, LLMS), []);
});

test('Aymeric est le seul chef : aucun agent n’en commande un autre, Ayko compris', () => {
  for (const a of AGENTS) assert.equal(a.chef, undefined, a.id);
  assert.equal(AGENTS.find((a) => a.id === 'ayko')!.team, 'maison');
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
  assert.equal(stateOf(AGENTS.find((a) => a.id === 'interprete')!), 'a-outiller');
  const { running: _r, ...proposed } = base;
  assert.equal(stateOf(proposed), 'a-brancher');
  assert.equal(stateOf({ ...proposed, grants: [{ tool: 'mealie', access: 'ecriture', via: 'a-faire' }] }), 'a-outiller');
});

// Seuls les rôles qu'Aymeric a demandés peuvent exister avant d'être branchés.
const PROPOSES = ['interprete', 'videothecaire', 'cuisinier', 'veilleur', 'diffuseur', 'analyste', 'comptable'];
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

test('en local : Ayko et la voix (Whisper, synthèse) ; le reste passe par le cloud', () => {
  for (const a of AGENTS) {
    const llm = LLMS.find((l) => l.id === a.llm)!;
    assert.equal(llm.where, ['ayko', 'transcripteur', 'interprete'].includes(a.id) ? 'local' : 'cloud', a.id);
  }
});

test('sondes : depuis le Mac, seul Dockhand est vérifiable sur le homelab', async () => {
  const { HERE, reachable } = await import('../server/config.ts');
  if (HERE !== 'mac') return;
  assert.equal(reachable('homelab', 3010), false);
  assert.equal(reachable('homelab', 3000), true);
  assert.equal(reachable('nas', 445), true);
});
