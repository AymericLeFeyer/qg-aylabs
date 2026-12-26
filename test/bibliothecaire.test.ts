import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aRelancer, lienLivre, texteRelance, type LivreEnCours } from '../moteur/lecture.ts';
import { AGENTS, TOOLS } from '../shared/team.ts';

const livre = (o: Partial<LivreEnCours>): LivreEnCours => ({ id: 'a', title: 'Dune', authors: ['Frank Herbert'], currentChapter: 12, currentPage: null, currentVolume: null, lastActivity: '2026-12-21T20:00:00Z', idle: 5, sleeping: true, ...o });

test('Bibliothécaire : un agent de Books, sur Claude, sans prénom', () => {
  const a = AGENTS.find((x) => x.id === 'bibliothecaire')!;
  assert.equal(a.name, 'Bibliothécaire');
  assert.equal(a.team, 'loisirs');
  assert.equal(a.llm, 'claude-sonnet');
  assert.equal(a.running, 'appli');
  assert.ok(a.grants.some((g) => g.tool === 'books'));
  assert.equal(TOOLS.find((t) => t.id === 'books')!.probe?.port, 3330);
});

test('relance de lecture : seulement les livres qui dorment, une fois tous les 3 jours au plus', () => {
  const livres = [livre({ id: 'a', idle: 5 }), livre({ id: 'b', idle: 1, sleeping: false }), livre({ id: 'c', idle: 9, title: 'Sapiens' })];
  assert.deepEqual(aRelancer(livres, { livres: {} }, '2026-12-26').map((l) => l.id), ['c', 'a']);
  assert.deepEqual(aRelancer(livres, { livres: { a: '2026-12-24', c: '2026-12-23' } }, '2026-12-26').map((l) => l.id), ['c']);
  const beaucoup = Array.from({ length: 6 }, (_, i) => livre({ id: `l${i}`, idle: i + 3 }));
  assert.equal(aRelancer(beaucoup, { livres: {} }, '2026-12-26').length, 3);
});

test('relance de lecture : le message et le lien du livre', () => {
  assert.equal(texteRelance(livre({})), '📚 Ça fait 5 jours que tu n’as rien raconté sur « Dune » (tu en étais au chapitre 12) : un petit résumé vocal ce soir ?');
  assert.match(texteRelance(livre({ currentChapter: null, currentPage: 140 })), /à la page 140\)/);
  assert.match(texteRelance(livre({ currentVolume: 2, currentChapter: 3 })), /au tome 2, chapitre 3\)/);
  assert.doesNotMatch(texteRelance(livre({ currentChapter: null, idle: 3.6 })), /\(/);
  assert.match(texteRelance(livre({ currentChapter: null, idle: 3.6 })), /3 jours/);
  assert.equal(lienLivre('abc 1'), `${(process.env.BOOKS_URL || 'https://books.lefeyer.fr').replace(/\/$/, '')}/livres/abc%201`);
});
