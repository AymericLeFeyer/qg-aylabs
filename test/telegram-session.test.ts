import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStep, plan } from '../moteur/telegram.ts';
import type { AskCard } from '../shared/types.ts';

test('Telegram : une demande à un agent qui n’a qu’une session la lance tout de suite', () => {
  const session = { id: 'montage', name: 'Monteur', launch: { cwd: '~/Git/aylabs-remotion' } } as unknown as AskCard;
  const appli = { id: 'fineprint', name: 'Juriste', open: { url: 'https://x', label: 'Fine Print' } } as unknown as AskCard;
  const p = plan({ agent: 'montage', status: 'routed' }, [session]);
  assert.equal(p, 'launch');
  // 20/12 : « relance-le » restait « session proposée, pas lancée »
  assert.equal(nextStep('launch', 'Relance le rendu de la vidéo de samedi'), 'session');
  assert.equal(nextStep('launch', 'Corrige le titre de la miniature'), 'session');
  // une question d'état garde son comportement : ce que le QG sait, puis le bouton
  assert.equal(nextStep('launch', 'Il en est où, le Monteur ?'), 'etat');
  assert.equal(nextStep('launch', 'Il en est où, le Monteur ?', false), 'session', 'sans état connu : la session part');
  // un agent d'appli garde son bouton « Ouvrir »
  assert.equal(plan({ agent: 'fineprint', status: 'routed' }, [appli]), 'open');
  assert.equal(nextStep('open', 'Lis le contrat de Nord VPN'), 'ouvrir');
  assert.equal(nextStep('open', 'ça avance, le contrat ?'), 'etat');
});
