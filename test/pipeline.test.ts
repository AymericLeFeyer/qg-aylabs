import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipelineLog, pipelineRed, pipelineRun, retryPrompt, shipAndRepair, type RepairDeps } from '../moteur/dev.ts';

// La sortie de ~/.claude/bin/ship, telle qu'elle est sur une pipeline rouge et une verte.
const RED = `To github.com:AymericLeFeyer/qg-aylabs.git
   f74370e..a1b2c3d  main -> main
→ AymericLeFeyer/qg-aylabs @ a1b2c3d : attente de la pipeline…
  https://github.com/AymericLeFeyer/qg-aylabs/actions/runs/123456789
✗ pipeline : failure`;
const GREEN = `→ AymericLeFeyer/qg-aylabs @ d4e5f6a : attente de la pipeline…
  https://github.com/AymericLeFeyer/qg-aylabs/actions/runs/123456790
✓ pipeline verte → redéploiement Dockhand de 'qg-aylabs'`;

test('Pipeline rouge : seul un échec du code se répare', () => {
  assert.equal(pipelineRed(RED), true);
  assert.equal(pipelineRed(GREEN), false);
  assert.equal(pipelineRed('✗ pipeline : timeout'), false, 'délai dépassé : rien à réparer dans le code');
  assert.equal(pipelineRed('✗ pipeline : cancelled'), false);
  assert.equal(pipelineRed('✗ pipeline : startup_failure'), false, 'workflow invalide : pas pour le Tech lead');
  assert.equal(pipelineRed('ship : aucune pipeline Release trouvée pour ce commit'), false);
});

test('Pipeline rouge : l’identifiant vient de l’adresse donnée par ship', () => {
  assert.equal(pipelineRun(RED), '123456789');
  assert.equal(pipelineRun('✗ pipeline : failure'), null);
});

test('Log d’échec : horodatages et couleurs retirés, la fin seulement', () => {
  const failed = Array.from({ length: 400 }, (_, i) => `build\tRun npm test\t2026-12-19T10:00:${String(i % 60).padStart(2, '0')}.1234567Z \x1b[31mligne ${i}\x1b[0m`).join('\n');
  const log = pipelineLog(RED, failed);
  assert.match(log, /^Pipeline : https:\/\/github\.com\/AymericLeFeyer\/qg-aylabs\/actions\/runs\/123456789\n/);
  assert.match(log, /ligne 399$/);
  assert.doesNotMatch(log, /ligne 249\b/, '150 dernières lignes seulement');
  assert.match(log, /ligne 250\b/);
  assert.doesNotMatch(log, /2026-12-19T/);
  assert.doesNotMatch(log, /\x1b/);
});

test('Log d’échec : 12 000 caractères au plus, la fin gardée', () => {
  const failed = Array.from({ length: 100 }, (_, i) => `${'x'.repeat(300)} ${i}`).join('\n');
  const log = pipelineLog('', failed);
  assert.ok(log.length <= 12_000 + 10);
  assert.match(log, /^\[…\]/);
  assert.match(log, / 99$/);
});

test('Log d’échec : sans gh, la fin de la sortie de ship', () => {
  const log = pipelineLog(RED, '');
  assert.match(log, /✗ pipeline : failure/);
});

test('Consigne de reprise : le log, le numéro d’essai, pas de push, les lignes TACHE_', () => {
  const p = retryPrompt('npm test : 1 échec', 2);
  assert.match(p, /La pipeline Release a échoué sur tes commits \(réparation 2\/2\)/);
  assert.match(p, /npm test : 1 échec/);
  assert.match(p, /Ne pousse pas/);
  assert.match(p, /nouveau commit/);
  assert.match(p, /workflow ou d'un secret/);
  assert.match(p, /TACHE_/);
});

/** Un faux chantier : `ships` = les sorties de ship successives, `fixes` = les commits de chaque réparation. */
function fake(ships: string[], fixes: string[][], over: Partial<RepairDeps> = {}) {
  const steps: string[] = [], prompts: string[] = [];
  let s = 0, f = 0;
  const deps: RepairDeps = {
    step: async (agent, text) => { steps.push(`${agent}: ${text}`); },
    ship: async () => { const out = ships[s++]!; const ok = /✓/.test(out); return { ok, text: ok ? 'pipeline verte' : 'pipeline failure', out }; },
    failedLog: async (id) => `log de ${id}`,
    fix: async (prompt) => { prompts.push(prompt); f++; return { ok: true, text: `compte rendu ${f}\nTACHE_FAITE: t1 | fait` }; },
    head: async () => `head${f}`,
    newCommits: async () => fixes[f - 1] ?? [],
    dirty: async () => '',
    ...over,
  };
  return { deps, steps, prompts, ships: () => s };
}

test('Réparation : verte du premier coup, aucune reprise', async () => {
  const t = fake([GREEN], []);
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, true);
  assert.equal(r.tries, 0);
  assert.equal(r.report, null);
  assert.equal(t.prompts.length, 0);
});

test('Réparation : rouge, le Tech lead répare, verte au second ship', async () => {
  const t = fake([RED, GREEN], [['abc1234 Corrige le test']]);
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, true);
  assert.equal(r.tries, 1);
  assert.deepEqual(r.commits, ['abc1234 Corrige le test']);
  assert.match(r.report!, /TACHE_FAITE: t1/);
  assert.match(t.prompts[0]!, /log de 123456789/);
  assert.ok(t.steps.includes('developpeur: la pipeline est rouge, le Tech lead répare (essai 1/2)'));
  assert.match(r.text, /Réparation du Tech lead \(essai 1\/2\) : abc1234/);
});

test('Réparation : toujours rouge après 2 essais, pas en ligne', async () => {
  const t = fake([RED, RED, RED], [['a1 essai 1'], ['b2 essai 2']]);
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, false);
  assert.equal(r.tries, 2);
  assert.equal(t.ships(), 3);
  assert.match(r.text, /toujours rouge après 2 réparations/);
  assert.match(r.report!, /compte rendu 2/, 'le dernier compte rendu');
});

test('Réparation : sans nouveau commit (workflow, secret), on s’arrête', async () => {
  const t = fake([RED, GREEN], [[]]);
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, false);
  assert.equal(t.ships(), 1, 'pas de relance');
  assert.match(r.text, /n’a rien commité pour la réparer/);
});

test('Réparation : un échec qui n’est pas le code (délai, Dockhand) ne relance pas le Tech lead', async () => {
  const t = fake(['✗ pipeline : timeout'], []);
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, false);
  assert.equal(r.tries, 0);
  assert.equal(t.prompts.length, 0);
});

test('Réparation : des modifications non commitées traînent, pas de relance', async () => {
  const t = fake([RED, GREEN], [['c3 fix']], { dirty: async () => ' M src/a.ts' });
  const r = await shipAndRepair(t.deps);
  assert.equal(r.ok, false);
  assert.equal(t.ships(), 1);
  assert.deepEqual(r.commits, ['c3 fix']);
  assert.match(r.text, /non commitées/);
});
