import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBody, htmlToText, namedThreads, scoreThread, threadText, MAIL_MAX, type ThreadLine } from '../moteur/mails.ts';

const fils: ThreadLine[] = [
  { id: 'joy', subject: 'Partnership proposal', lastDate: '2026-12-20T09:00:00Z', brandName: null, participants: [{ name: 'Lisa Chen', address: 'partners@joybuy.com' }] },
  { id: 'ugreen', subject: 'Chargeur Nexode : test', lastDate: '2026-12-21T09:00:00Z', brandName: 'Ugreen', participants: [{ name: 'Marketing', address: 'pr@ugreen.com' }] },
  { id: 'promo', subject: 'Ta facture Free', lastDate: '2026-12-22T09:00:00Z', participants: [{ name: 'Free', address: 'noreply@free.fr' }] },
  { id: 'agence', subject: 'Campagne Anker Soundcore', lastDate: '2026-12-19T09:00:00Z', participants: [{ name: 'Jane', address: 'jane@agency.io' }] },
];

test('Secrétaire : le fil nommé par l’expéditeur, son adresse ou la marque', () => {
  assert.deepEqual(namedThreads(fils, 'Donne-moi le contenu exact du mail de Joybuy, la liste des infos d’analytics').map((t) => t.id), ['joy']);
  assert.deepEqual(namedThreads(fils, 'qu’est-ce que veut ugreen ?').map((t) => t.id), ['ugreen']);
  assert.deepEqual(namedThreads(fils, 'relis-moi le mail de Lisa').map((t) => t.id), ['joy']);
  // un mot du sujet suffit quand l'expéditeur est une agence
  assert.deepEqual(namedThreads(fils, 'le mail pour Soundcore, il disait quoi ?').map((t) => t.id), ['agence']);
});

test('Secrétaire : les mots communs (gmail, mail, free, partenariat…) ne désignent aucun fil', () => {
  assert.deepEqual(namedThreads(fils, 'le dernier mail de partenariat reçu sur gmail'), []);
  assert.deepEqual(namedThreads(fils, 'quels mails attendent ma réponse ?'), []);
  assert.equal(scoreThread(fils[2]!, 'free'), 0);
});

test('Secrétaire : l’expéditeur l’emporte sur un mot du sujet, 3 fils au plus', () => {
  assert.deepEqual(namedThreads(fils, 'joybuy, la campagne ?').map((t) => t.id), ['joy']);
  // les deux nommés : les deux, le mieux noté d'abord
  assert.deepEqual(namedThreads(fils, 'joybuy ou la campagne anker ?').map((t) => t.id), ['agence', 'joy']);
  const beaucoup = Array.from({ length: 5 }, (_, i) => ({ id: `n${i}`, subject: 'x', lastDate: `2026-12-1${i}T00:00:00Z`, brandName: 'Nothing' }));
  assert.deepEqual(namedThreads(beaucoup, 'nothing').map((t) => t.id), ['n4', 'n3', 'n2']);
});

test('Secrétaire : le HTML devient du texte, sans styles ni fil cité', () => {
  const html = '<html><head><style>p{color:red}</style></head><body><p>Bonjour Aymeric,</p><p>Pourriez-vous nous envoyer :</p>'
    + '<ul><li>les vues sur 90&nbsp;jours</li><li>l&#39;âge &amp; le pays</li></ul><br>Merci<div class="gmail_quote">Le lun. a écrit : vieux message</div></body></html>';
  const t = htmlToText(html);
  assert.match(t, /Bonjour Aymeric,/);
  assert.match(t, /- les vues sur 90 jours/);
  assert.match(t, /- l'âge & le pays/);
  assert.doesNotMatch(t, /color|vieux message/);
});

test('Secrétaire : le corps sans les citations, texte brut d’abord', () => {
  const text = 'Hi Aymeric,\nPlease share:\n1. Audience by country\n2. CTR\n\nOn Mon, Dec 21, 2026 at 10:02 AM Aymeric <a@b.fr> wrote:\n> Hello\n> old';
  assert.equal(cleanBody({ textBody: text, htmlBody: '<p>autre</p>' }), 'Hi Aymeric,\nPlease share:\n1. Audience by country\n2. CTR');
  assert.equal(cleanBody({ textBody: 'Merci !\n\nLe 20 déc. 2026 à 18:00, Joybuy <p@joybuy.com> a écrit :\nancien' }), 'Merci !');
  // en-tête Outlook : « De : » suivi de « Envoyé : »
  assert.equal(cleanBody({ textBody: 'Ok pour moi\nDe : Lisa\nEnvoyé : lundi\nancien' }), 'Ok pour moi');
  // « De : » dans une phrase n'est pas une citation
  assert.equal(cleanBody({ textBody: 'Infos demandées\nDe : 18 à 34 ans\nFin' }), 'Infos demandées\nDe : 18 à 34 ans\nFin');
  // texte brut vide : le HTML nettoyé
  assert.equal(cleanBody({ textBody: '  ', htmlBody: '<p>Depuis le HTML</p>' }), 'Depuis le HTML');
});

test('Secrétaire : un mail trop long est coupé et le dit', () => {
  const out = cleanBody({ textBody: 'a'.repeat(MAIL_MAX + 500) });
  assert.ok(out.startsWith('a'.repeat(MAIL_MAX)));
  assert.match(out, /coupé : 500 caractères de plus/);
});

test('Secrétaire : un fil en texte, messages dans l’ordre, ceux d’Aymeric signalés', () => {
  const t = threadText({
    id: 'joy', subject: 'Partnership proposal', lastDate: '2026-12-21T10:00:00Z', brandName: 'Joybuy',
    messages: [
      { date: '2026-12-21T10:00:00Z', outgoing: false, from: { name: 'Lisa', address: 'partners@joybuy.com' }, textBody: 'Please send your analytics.', attachments: [{ filename: 'brief.pdf' }] },
      { date: '2026-12-20T09:00:00Z', outgoing: true, from: { address: 'a@lefeyer.fr' }, textBody: 'Hello, my rates are attached.' },
    ],
  });
  assert.match(t, /^## Fil « Partnership proposal » \(marque : Joybuy\)/);
  assert.ok(t.indexOf('my rates') < t.indexOf('Please send'));
  assert.match(t, /de Aymeric \(a@lefeyer\.fr\)/);
  assert.match(t, /Pièces jointes : brief\.pdf/);
  // trop long : les plus anciens sautent, et c'est dit
  const long = threadText({ id: 'x', subject: 's', lastDate: '', messages: [
    { date: '2026-12-01T00:00:00Z', outgoing: false, textBody: 'vieux '.repeat(1000) },
    { date: '2026-12-02T00:00:00Z', outgoing: false, textBody: 'récent' },
  ] }, 500);
  assert.match(long, /récent/);
  assert.doesNotMatch(long, /vieux/);
  assert.match(long, /1 message\(s\) plus ancien\(s\) non repris/);
});
