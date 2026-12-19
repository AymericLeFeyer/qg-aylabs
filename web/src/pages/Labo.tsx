// Le labo : un grand open space en vue isométrique où vit l'équipe, avec son espace détente, sa salle de jeux et sa
// terrasse. Flex office : un agent ne va à un bureau que quand il travaille (il y court), et rentre en pause ensuite.
// En pause, il vit sa vie (ping-pong, babyfoot, café, poissons, papotages). Quand il travaille en plusieurs
// exemplaires (2 Animateurs), il se dédouble pour de vrai. Les rôles proposés (pas encore créés) font la sieste.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Hammer, Loader2, Maximize2, MessageSquareText, Minimize2, Pause, Play, ScrollText, Send, X } from 'lucide-react';
import { Notice, Empty, cx, useMedia } from 'vibe-design';
import { exists, type Agent, type Ask, type Chantier, type Team, type Working } from '@shared/types';
import { api } from '@/lib/api';
import { Composer } from '@/components/Composer';
import { Steps, useWorking } from '@/components/Steps';
import { useMoteur } from '@/pages/Demander';
import { Avatar } from '@/components/Avatar';
import { AgentModal } from '@/components/AgentModal';
import { StateChip } from '@/components/StateChip';
import { useTeam } from '@/lib/queries';
import { iconOf } from '@/lib/icons';
import { P, T, boxFaces, flat, FloorText, wallMatrix, type Item, type Pt } from '@/lib/iso';
import * as F from '@/lib/furniture';
import * as Dt from '@/lib/detente';
import { CharacterArt, type Mood, type Posture } from '@/components/CharacterArt';

// ─── le monde ───
// Le bâtiment (W × D), et la terrasse au bout, côté détente : le labo n'est plus un simple rectangle.
const W = 48, D = 22;
const TERRASSE = { x: 34, y: 22, w: 14, d: 7 };
const CORRIDOR = 9.1;
const DOOR_X = 41.1; // l'allée de la salle de jeux, qui mène à la porte de la terrasse
const LANE_JEUX = 15, LANE_TERRASSE = 23.2;

interface Room { label: string; color: string; x: number; y: number; w: number; d: number; labelAt: Pt }
const ROOMS: Room[] = [
  { label: 'STUDIO SON', color: '#c084fc', x: 0, y: 0, w: 7, d: 8.5, labelAt: { x: 0.5, y: 8.1 } },
  { label: 'SALLE VIDÉO', color: '#f4a261', x: 7, y: 0, w: 21, d: 8.5, labelAt: { x: 7.5, y: 8.1 } },
  { label: 'ACCUEIL', color: '#398fba', x: 28, y: 0, w: 6, d: 8.5, labelAt: { x: 28.4, y: 8.1 } },
  { label: 'ESPACE DÉTENTE', color: '#2dd4bf', x: 34, y: 0, w: 14, d: 8.5, labelAt: { x: 34.4, y: 8.1 } },
  { label: 'LA MAISON', color: '#f48fb1', x: 0, y: 9.7, w: 11, d: 12.3, labelAt: { x: 0.5, y: 21.6 } },
  { label: 'SALLE DE RÉUNION', color: '#a78bfa', x: 11, y: 9.7, w: 6.5, d: 6.3, labelAt: { x: 11.4, y: 15.6 } },
  { label: 'COIN CAFÉ', color: '#c08457', x: 11, y: 16, w: 6.5, d: 6, labelAt: { x: 11.4, y: 21.6 } },
  { label: 'BUREAU BUSINESS', color: '#e9c46a', x: 17.5, y: 9.7, w: 8, d: 12.3, labelAt: { x: 17.9, y: 21.6 } },
  { label: 'INFRA & SERVEURS', color: '#7bd88f', x: 25.5, y: 9.7, w: 8.5, d: 12.3, labelAt: { x: 25.9, y: 21.6 } },
  { label: 'SALLE DE JEUX', color: '#f472b6', x: 34, y: 9.7, w: 14, d: 12.3, labelAt: { x: 34.4, y: 21.6 } },
];

const CAFE_LANE = 11.5;

/**
 * Une place : où l'on s'assoit (ou se tient), et le chemin pour y aller depuis l'allée centrale (`cx` : où on la
 * quitte, `path` : les points jusqu'au siège, siège compris). Bureaux, postes, coins de la détente, jeux.
 */
export interface Place { id: string; seat: Pt; cx: number; path: Pt[]; posture: Posture; flip?: boolean; zone: string; nap?: boolean; home?: boolean }
type Salle = 'video' | 'business' | 'infra' | 'maison';

// flex office : des bureaux par salle, pris par qui travaille (le sien d'abord s'il est libre, sinon un autre)
const FLEX: { id: string; desk: Pt; screen: string; salle: Salle }[] = [
  { id: 'scenariste', desk: { x: 8.4, y: 2.2 }, screen: '#f0782f', salle: 'video' },
  { id: 'redacteur', desk: { x: 13.1, y: 2.2 }, screen: '#e9c46a', salle: 'video' },
  { id: 'referenceur', desk: { x: 17.8, y: 2.2 }, screen: '#f48fb1', salle: 'video' },
  { id: 'miniatures', desk: { x: 22.5, y: 2.2 }, screen: '#c792ea', salle: 'video' },
  { id: 'montage', desk: { x: 8.4, y: 5.9 }, screen: '#38bdf8', salle: 'video' },
  { id: 'animations', desk: { x: 13.1, y: 5.9 }, screen: '#7bd88f', salle: 'video' },
  { id: 'diffuseur', desk: { x: 17.8, y: 5.9 }, screen: '#f0782f', salle: 'video' },
  { id: 'journaliste', desk: { x: 22.5, y: 5.9 }, screen: '#f5b14c', salle: 'video' },
  { id: 'chef-video', desk: { x: 26.0, y: 4.05 }, screen: '#f0782f', salle: 'video' }, // en tête de la salle, face à son équipe
  { id: 'video-a', desk: { x: 26.0, y: 1.25 }, screen: '#38bdf8', salle: 'video' },
  { id: 'video-b', desk: { x: 26.0, y: 6.85 }, screen: '#c792ea', salle: 'video' },
  { id: 'contrats', desk: { x: 18.7, y: 11.8 }, screen: '#f4f6fb', salle: 'business' },
  { id: 'secretaire', desk: { x: 22.2, y: 11.8 }, screen: '#5fd4ff', salle: 'business' },
  { id: 'comptable', desk: { x: 18.7, y: 15.2 }, screen: '#e9c46a', salle: 'business' },
  { id: 'analyste', desk: { x: 18.7, y: 18.6 }, screen: '#93c5fd', salle: 'business' },
  { id: 'chef-projet', desk: { x: 22.2, y: 18.6 }, screen: '#7bd88f', salle: 'business' },
  { id: 'deploiement', desk: { x: 29.6, y: 11.4 }, screen: '#38bdf8', salle: 'infra' },
  { id: 'infra-a', desk: { x: 26.4, y: 11.4 }, screen: '#7bd88f', salle: 'infra' },
  { id: 'archiviste', desk: { x: 26.4, y: 14.8 }, screen: '#c792ea', salle: 'infra' },
  { id: 'developpeur', desk: { x: 29.6, y: 14.8 }, screen: '#a5b4fc', salle: 'infra' },
  { id: 'infra-b', desk: { x: 26.4, y: 18.2 }, screen: '#93c5fd', salle: 'infra' },
  { id: 'mecano', desk: { x: 29.6, y: 18.2 }, screen: '#ef4444', salle: 'infra' },
  { id: 'domotique', desk: { x: 2.2, y: 13.9 }, screen: '#ffd166', salle: 'maison' },
];
const TEAM_SALLE: Record<string, Salle> = { video: 'video', business: 'business', infra: 'infra', maison: 'maison', perso: 'business' };
const salleOf = (a: Agent): Salle => FLEX.find((f) => f.id === a.id)?.salle ?? TEAM_SALLE[a.team ?? ''] ?? 'infra';

const deskPlace = (id: string, d: Pt, zone: string): Place => {
  const seat = { x: d.x + 0.6, y: d.y - 0.55 }, exit = { x: d.x - 0.45, y: d.y - 0.55 };
  return { id, seat, cx: exit.x, path: [exit, seat], posture: 'sit', zone };
};
const post = (id: string, sx: number, sy: number, ex: number, ey: number, zone: string, flip?: boolean): Place =>
  ({ id, seat: { x: sx, y: sy }, cx: ex, path: [{ x: ex, y: ey }, { x: sx, y: sy }], posture: 'sit', zone, flip });
/** Un coin de la détente (ou de la terrasse) : on y va par `via` (depuis l'allée), puis on s'y pose. */
const spot = (id: string, x: number, y: number, o: { posture?: Posture; flip?: boolean; via?: Pt[]; zone: string; nap?: boolean; home?: boolean }): Place => {
  const via = o.via ?? [];
  return { id, seat: { x, y }, cx: via[0]?.x ?? x, path: [...via, { x, y }], posture: o.posture ?? 'sit', flip: o.flip, zone: o.zone, nap: o.nap, home: o.home ?? true };
};
const jeux = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_JEUX }, { x, y: LANE_JEUX }, ...more];
const terrasse = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_TERRASSE }, { x, y: LANE_TERRASSE }, ...more];

const PLACE_LIST: Place[] = [
  ...FLEX.map((f) => deskPlace(f.id, f.desk, f.salle)),
  // les postes à part : le studio son, l'accueil, la maison, le café
  post('ayko', 1.7, 1.95, 1.7, 3.0, 'studio'),
  post('transcripteur', 3.5, 4.15, 2.1, 4.15, 'studio'),
  post('interprete', 5.7, 4.15, 2.1, 4.15, 'studio'),
  post('coach', 13.65, 20.7, CAFE_LANE, 20.7, 'cafe'),
  post('videothecaire', 7.9, 18.2, 9.2, 18.2, 'maison', true),
  post('cuisinier', 1.7, 18.4, 2.6, 18.4, 'maison'),
  post('standard', 31.2, 2.3, 28.4, 2.3, 'accueil'),
  post('intendant', 32.5, 2.3, 33.6, 2.3, 'accueil'),
  post('ameliorateur', 29.75, 6.6, 28.4, 6.6, 'accueil'), // le fauteuil face au Standardiste : il voit passer les demandes
  // espace détente : bornes d'arcade, canapé devant la télé, poufs, fauteuils près des fenêtres, coin lecture
  ...[35.45, 36.75, 38.05].map((x, i) => spot(`arcade-${i}`, x, 1.55, { posture: 'stand', zone: 'detente' })),
  ...[2.95, 3.65, 4.35].map((y, i) => spot(`canape-tele-${i}`, 43.1, y, { flip: true, via: [{ x: 41.8, y: 6.4 }, { x: 41.8, y }], zone: 'detente' })),
  spot('pouf-1', 39.4, 6.8, { zone: 'detente' }), spot('pouf-2', 40.8, 7.4, { zone: 'detente', flip: true }),
  spot('fauteuil-1', 45.65, 6.2, { zone: 'detente' }), spot('fauteuil-2', 47.05, 6.2, { zone: 'detente', flip: true }),
  spot('pouf-3', 45.4, 2.6, { via: [{ x: 44.6, y: 4.5 }], zone: 'detente' }), spot('pouf-4', 46.8, 3.4, { via: [{ x: 44.6, y: 4.5 }], zone: 'detente', flip: true }),
  // salle de jeux : le salon (deux canapés face à face), le coin lecture
  ...[16.95, 17.65, 18.35].map((y, i) => spot(`salon-g-${i}`, 35.95, y, { via: jeux(37.0, { x: 37.0, y }), zone: 'jeux' })),
  ...[16.95, 17.65, 18.35].map((y, i) => spot(`salon-d-${i}`, 39.4, y, { flip: true, via: jeux(38.6, { x: 38.6, y }), zone: 'jeux' })),
  spot('lecture-1', 44.9, 17.6, { via: jeux(44.9), zone: 'jeux' }), spot('lecture-2', 46.5, 18.0, { via: jeux(46.5), zone: 'jeux', flip: true }),
  spot('lecture-3', 43.05, 17.5, { via: jeux(43.05), zone: 'jeux' }),
  // terrasse : tables sous les parasols, quelques-uns debout sur le deck, transats et hamac pour la sieste
  spot('parasol-1', 35.7, 24.4, { via: terrasse(35.7), zone: 'terrasse' }), spot('parasol-2', 37.1, 24.4, { via: terrasse(37.1), zone: 'terrasse', flip: true }),
  spot('parasol-3', 38.7, 25.4, { via: terrasse(38.7), zone: 'terrasse' }), spot('parasol-4', 40.1, 25.4, { via: terrasse(40.1), zone: 'terrasse', flip: true }),
  spot('deck-1', 35.3, 26.1, { posture: 'stand', via: terrasse(34.9), zone: 'terrasse' }), spot('deck-2', 36.3, 26.4, { posture: 'stand', via: terrasse(34.9, { x: 34.9, y: 26.4 }), zone: 'terrasse', flip: true }),
  spot('deck-3', 37.8, 26.2, { posture: 'stand', via: terrasse(37.8), zone: 'terrasse' }),
  ...[42.6, 43.7, 44.8, 45.9].map((x, i) => spot(`transat-${i}`, x + 0.35, 24.5, { via: terrasse(x + 0.35), zone: 'terrasse', nap: true })),
  spot('hamac', 44.6, 27.6, { via: terrasse(DOOR_X, { x: DOOR_X, y: 26.6 }, { x: 44.6, y: 26.6 }), zone: 'terrasse', nap: true }),
  // les jeux et sorties (pas des places où l'on reste) : ping-pong, babyfoot, aquarium, café, réunion
  spot('pingpong-g', 34.9, 11.95, { posture: 'stand', zone: 'jeux', home: false }),
  spot('pingpong-d', 38.6, 11.95, { posture: 'stand', zone: 'jeux', flip: true, home: false }),
  spot('babyfoot-h', 42.75, 10.6, { posture: 'stand', zone: 'jeux', home: false }),
  spot('babyfoot-b', 42.75, 12.7, { posture: 'stand', zone: 'jeux', flip: true, via: [{ x: 44.1, y: 12.7 }], home: false }),
  spot('aquarium', 46.3, 11.6, { posture: 'stand', zone: 'jeux', via: [{ x: 44.8, y: 11.6 }], home: false }),
  ...[{ x: 13.8, y: 18.9 }, { x: 15.1, y: 18.3 }, { x: 12.4, y: 18.2 }, { x: 15.6, y: 20 }].map((p, i) =>
    spot(`cafe-${i}`, p.x, p.y, { posture: 'stand', via: [{ x: CAFE_LANE, y: p.y }], zone: 'cafe', home: false })),
  // réunion : trois chaises de chaque côté de la table ; celles du côté proche se rejoignent en contournant la table
  ...[13.4, 14.6, 15.8].flatMap((x, i) => [
    spot(`reunion-${i}-a`, x, 10.55, { zone: 'reunion', home: false }),
    spot(`reunion-${i}-b`, x, 14.05, { via: [{ x: 12.1, y: 14.05 }], zone: 'reunion', home: false }),
  ]),
];
const PLACES: Record<string, Place> = Object.fromEntries(PLACE_LIST.map((p) => [p.id, p]));
const HOMES = PLACE_LIST.filter((p) => p.home && ['detente', 'jeux', 'terrasse'].includes(p.zone));

function decor(): Item[] {
  const items: Item[] = [];
  const add = (list: Item[]) => items.push(...list);
  // studio son : cabine vitrée, micros, console et ses trois sièges, tapis
  add(F.booth(0.3, 0.3, 3.2, 2.2)); add(F.mic(2.3, 1.2)); add(F.stool(1.7, 1.95));
  add(F.rug(2.4, 3.2, 4.2, 3.6, '#5b4d8a'));
  add(F.mixingDesk(2.8, 4.7, 4));
  [3.5, 5.7].forEach((x) => add(F.chair(x, 4.15, '#4c1d95')));
  add(F.plant(0.3, 7.2, 1.1)); add(F.floorLamp(6.4, 7.4)); add(F.sofa(5.5, 0.3, 2.2, '#7c3aed'));
  // les bureaux du flex office, et leurs chaises
  for (const f of FLEX) { add(F.desk(f.desk.x, f.desk.y, 1.8, 0.9, f.screen)); add(F.chair(PLACES[f.id]!.seat.x, PLACES[f.id]!.seat.y)); }
  add(F.plant(7.3, 0.4, 0.9));
  // accueil : comptoir, logo au mur
  items.push({
    key: 'counter', depth: 31 + 3.5,
    node: <g>{boxFaces({ x: 29.2, y: 3, w: 3.8, d: 0.8, h: 1.05, color: '#e9eef5', top: '#ffffff' })}<polygon points={flat(29.2, 3.65, 3.8, 0.15, 1.051)} style={{ fill: '#398fba' }} />{boxFaces({ x: 29.2, y: 3.62, w: 3.8, d: 0.18, h: 0.9, color: '#398fba' })}</g>,
  });
  add(F.chair(31.2, 2.3)); add(F.chair(32.5, 2.3)); add(F.plant(33.3, 0.4, 1.2)); add(F.armchair(29.3, 6.3, '#398fba')); add(F.armchair(31, 6.3, '#398fba'));
  // business : étagère des dossiers, coin fauteuil
  add(F.bookshelf(22.2, 15.2, 2.8)); add(F.armchair(23.3, 20.4, '#e9c46a')); add(F.plant(17.9, 20.9, 1.1)); add(F.floorLamp(24.9, 18.8)); add(F.plant(24.9, 10.2, 0.9));
  // infra & serveurs : la baie dans le coin
  add(F.plant(33.5, 10.2, 1)); add(F.rack(32.7, 20.8, 0)); add(F.plant(25.9, 20.9, 1)); add(F.armchair(28.3, 20.6, '#7bd88f'));
  // maison : salon, cuisine, bureau domotique
  add(F.rug(4.4, 15.8, 4.6, 4.6, '#f6c7d6'));
  add(F.tvSide(4.6, 16.9)); add(F.sofa(7.4, 16.9, 2.6, '#8e7cc3', 'droite')); add(F.armchair(8.9, 12.7, '#f4a261'));
  add(F.kitchen(0, 15.2, 5.2)); add(F.stool(1.7, 18.4)); add(F.plant(10.2, 10.2, 1.2)); add(F.plant(0.3, 21.3, 1)); add(F.floorLamp(9.8, 15.4));
  // réunion, café
  add(F.meetingTable(12.6, 11.1, 4, 2.4));
  PLACE_LIST.filter((p) => p.zone === 'reunion').forEach((m) => add(F.chair(m.seat.x, m.seat.y, '#5b4d8a', m.seat.y > 12 ? 'y-' : 'y+')));
  add(F.coffeeBar(12.1, 16.6, 3)); add(F.highTable(14.3, 18.6)); add(F.plant(16.9, 16.5, 1));
  add(F.plant(15.3, 16.6, 0.8));
  add(F.armchair(13.2, 20.4, '#34d399')); add(F.bistroTable(14.7, 20.9));
  add(F.sofa(16.3, 18.8, 2.4, '#c08457', 'droite'));
  // espace détente : enseigne au néon, bornes d'arcade, télé et canapé, poufs, coin lecture près des fenêtres
  add(Dt.neon(39.3, -0.3, 2.75, 'DÉTENTE', '#2dd4bf'));
  add(Dt.arcade(35.0, 0.3, '#f472b6')); add(Dt.arcade(36.3, 0.3, '#38bdf8')); add(Dt.arcade(37.6, 0.3, '#facc15'));
  add(F.rug(39.0, 1.9, 4.9, 3.6, '#5eead4')); add(F.tvSide(39.2, 2.4)); add(F.sofa(42.6, 2.3, 2.7, '#14b8a6', 'droite'));
  add(Dt.lowTable(40.6, 3.1, 0.9, 1.2));
  add(Dt.beanbag(39.4, 6.8, '#f472b6')); add(Dt.beanbag(40.8, 7.4, '#facc15'));
  add(F.armchair(45.2, 5.9, '#2dd4bf')); add(F.armchair(46.6, 5.9, '#2dd4bf'));
  add(F.bookshelf(44.8, 0.3, 2.6)); add(Dt.beanbag(45.4, 2.6, '#a78bfa')); add(Dt.beanbag(46.8, 3.4, '#38bdf8'));
  add(F.plant(47.3, 0.4, 1.2)); add(F.plant(34.3, 7.4, 1)); add(F.floorLamp(44.3, 7.6));
  // salle de jeux : ping-pong, babyfoot, aquarium, le salon, le coin lecture
  add(Dt.pingPong(35.4, 11.2)); add(Dt.babyfoot(41.9, 11.2)); add(Dt.aquarium(45.2, 10.2));
  add(F.rug(35.0, 16.0, 5.6, 4.4, '#fbcfe8')); add(F.sofa(35.3, 16.3, 2.7, '#ec4899', 'gauche')); add(F.sofa(38.9, 16.3, 2.7, '#f472b6', 'droite'));
  add(Dt.lowTable(37.2, 17.0, 1.0, 1.3, '#6d5a4b'));
  add(Dt.beanbag(44.9, 17.6, '#fb923c')); add(Dt.beanbag(46.5, 18.0, '#22c55e')); add(F.armchair(42.6, 17.2, '#f472b6')); add(F.bookshelf(44.4, 20.4, 2.8));
  add(F.plant(47.4, 14.6, 1)); add(F.plant(34.3, 20.9, 1.1)); add(F.plant(47.4, 21.0, 1)); add(F.floorLamp(42.2, 20.6));
  // terrasse : parasols, transats, hamac entre les arbres, buissons, barrière
  add(Dt.parasol(36.4, 24.4, '#f97316')); add(F.stool(35.7, 24.4)); add(F.stool(37.1, 24.4));
  add(Dt.parasol(39.4, 25.4, '#38bdf8')); add(F.stool(38.7, 25.4)); add(F.stool(40.1, 25.4));
  [['#f43f5e', 42.6], ['#38bdf8', 43.7], ['#facc15', 44.8], ['#22c55e', 45.9]].forEach(([c, x]) => add(Dt.deckchair(x as number, 23.4, c as string)));
  add(Dt.hammock(43.0, 27.6, 3.2, '#f59e0b')); add(Dt.tree(42.2, 28.2, 1.1)); add(Dt.tree(47.2, 26.6, 1.2)); add(Dt.tree(35.0, 28.2, 1.3)); add(Dt.tree(38.4, 28.4, 1));
  add(Dt.bush(36.7, 28.6)); add(Dt.bush(40.0, 28.4, 1.1)); add(Dt.bush(47.4, 23.0, 0.9));
  add(Dt.fence(34.2, 28.95, 13.7, 'x')); add(Dt.fence(47.95, 22.2, 6.8, 'y'));
  // parois vitrées basses (aucune ne coupe l'allée centrale ni la porte de la terrasse)
  add(F.glass(6.95, 0.3, 0.1, 3)); add(F.glass(27.95, 0.3, 0.1, 0.8));
  add(F.glass(10.95, 10.4, 0.1, 4)); add(F.glass(17.45, 10.4, 0.1, 4)); add(F.glass(12.6, 15.95, 4.6, 0.1)); add(F.glass(25.45, 10.4, 0.1, 4));
  add(F.glass(33.95, 11.2, 0.1, 4)); add(F.glass(34.3, 21.95, 6.2, 0.1)); add(F.glass(41.7, 21.95, 6.0, 0.1));
  return items;
}

function Shell() {
  const T0 = TERRASSE;
  return (
    <g>
      {/* terrasse : pelouse, puis le deck en bois */}
      {boxFaces({ x: T0.x, y: T0.y, w: T0.w, d: T0.d, h: 0.4, z: -0.42, color: '#7cb66a', top: '#9fd38a' })}
      <polygon points={flat(34.4, 22.3, 6.4, 4.5, 0.005)} style={{ fill: '#d6a86c' }} />
      {Array.from({ length: 9 }, (_, i) => <line key={i} x1={P(34.4, 22.3 + i * 0.5, 0.006)[0]} y1={P(34.4, 22.3 + i * 0.5, 0.006)[1]} x2={P(40.8, 22.3 + i * 0.5, 0.006)[0]} y2={P(40.8, 22.3 + i * 0.5, 0.006)[1]} stroke="#b9874f" strokeWidth="1" />)}
      <polygon points={flat(40.5, 22, 1.2, 1.4, 0.006)} style={{ fill: '#d9c9ab' }} />
      <FloorText x={34.5} y={28.6} size={11} fill="#3f6b33">TERRASSE</FloorText>
      {/* dalle */}
      {boxFaces({ x: 0, y: 0, w: W, d: D, h: 0.45, z: -0.45, color: '#e9dcc3', top: '#f3e9d6' })}
      {/* parquet : lames */}
      {Array.from({ length: Math.floor(W / 1.5) }, (_, i) => (
        <line key={i} x1={P(i * 1.5, 0)[0]} y1={P(i * 1.5, 0)[1]} x2={P(i * 1.5, D)[0]} y2={P(i * 1.5, D)[1]} stroke="#e2d2b4" strokeWidth="1" />
      ))}
      {/* pièces */}
      {ROOMS.map((r) => (
        <polygon key={r.label} points={flat(r.x + 0.2, r.y + 0.2, r.w - 0.4, r.d - 0.4, 0.003)}
          style={{ fill: `color-mix(in srgb, ${r.color} 14%, transparent)`, stroke: `color-mix(in srgb, ${r.color} 50%, transparent)`, strokeWidth: 1.6, strokeDasharray: '7 6' }} />
      ))}
      {/* allée centrale, et l'allée de la salle de jeux jusqu'à la terrasse */}
      <polygon points={flat(0, CORRIDOR - 0.55, W, 1.1, 0.004)} style={{ fill: '#d9c9ab' }} />
      <polygon points={flat(DOOR_X - 0.45, CORRIDOR, 0.9, D - CORRIDOR, 0.004)} style={{ fill: '#e3d4b8' }} />
      {ROOMS.map((r) => <FloorText key={r.label} x={r.labelAt.x} y={r.labelAt.y} size={11} fill={`color-mix(in srgb, ${r.color} 75%, black)`}>{r.label}</FloorText>)}
      {/* murs du fond, plinthes */}
      {boxFaces({ x: -0.3, y: -0.3, w: 0.3, d: D + 0.3, h: 3, color: '#f4efe6' })}
      {boxFaces({ x: 0, y: -0.3, w: W, d: 0.3, h: 3, color: '#f4efe6' })}
      <polygon points={flat(0, 0, W, 0.06, 0.006)} style={{ fill: '#cbb894' }} />
      {/* fenêtres (une grande baie côté détente) */}
      {[[9, 3.4], [13.7, 3.4], [18.4, 3.4], [23.1, 3.4], [43.6, 3.6]].map(([x, w]) => (
        <g key={x}>
          {boxFaces({ x: x!, y: -0.32, w: w!, d: 0.04, h: 1.3, z: 1.2, color: '#9fd8ff', top: '#9fd8ff' })}
          <line x1={P(x! + w! / 2, -0.28, 1.2)[0]} y1={P(x! + w! / 2, -0.28, 1.2)[1]} x2={P(x! + w! / 2, -0.28, 2.5)[0]} y2={P(x! + w! / 2, -0.28, 2.5)[1]} stroke="white" strokeWidth="2" />
        </g>
      ))}
      {/* logo AyLabs */}
      <rect transform={wallMatrix(29.1, -0.3, 2.65)} width={4 * T} height={1.55 * T} rx="6" fill="#ffffff" opacity="0.92" />
      <image href="/aylabs-logo.svg" transform={wallMatrix(29.35, -0.3, 2.45)} width={3.5 * T} height={1.32 * T} preserveAspectRatio="xMidYMid meet" />
      {/* cadres au mur de gauche (maison), affiches dans la salle vidéo */}
      {[12, 14.5].map((y, i) => <g key={y}>{boxFaces({ x: -0.32, y, w: 0.04, d: 1.6, h: 1.1, z: 1.3, color: i ? '#f4a261' : '#38bdf8', top: '#fff' })}</g>)}
      {[[7.6, '#f0782f'], [27.0, '#c792ea']].map(([x, c]) => <rect key={x} transform={wallMatrix(x as number, -0.3, 2.5)} width={0.9 * T} height={1.2 * T} rx="3" fill={c as string} opacity="0.85" />)}
    </g>
  );
}

// ─── la simulation ───
type Step =
  | { k: 'walk'; to: Pt; speed: number }
  | { k: 'settle'; place: string }
  | { k: 'talk'; ms: number; with: string; host?: string }
  | { k: 'chat'; ms: number }
  | { k: 'play'; ms: number }
  | { k: 'pause'; ms: number }
  | { k: 'vanish' };

/** Un personnage du labo : un agent, ou une de ses copies quand il travaille en plusieurs exemplaires (2 Animateurs). */
interface Ent { key: string; agent: Agent; copy: number }

/** État d'un personnage. Pendant une marche, il va de `from` (à t0) à `pos` (à t1) : sa position se calcule à chaque
 * image, jamais par une transition CSS, qui sauterait à l'arrivée chaque fois que le tri par profondeur le déplace.
 * `place` : où il est (ou va) ; `home` : son coin de détente quand il ne travaille pas ; `busy` : il travaille. */
interface Runtime {
  pos: Pt; from: Pt; t0: number; t1: number; posture: Posture; mood: Mood; steps: Step[]; started: boolean; stepEnd?: number;
  with?: string; hostUntil?: number; flip: boolean; place?: string; home?: string; busy: boolean; born?: number; leaving?: number;
}

/** Position d'un personnage à l'instant `now`. */
export function where(r: Pick<Runtime, 'pos' | 'from' | 't0' | 't1'>, now: number): Pt {
  if (now >= r.t1 || r.t1 <= r.t0) return r.pos;
  const k = Math.max(0, (now - r.t0) / (r.t1 - r.t0));
  return { x: r.from.x + (r.pos.x - r.from.x) * k, y: r.from.y + (r.pos.y - r.from.y) * k };
}
interface Ev { at: number; text: string }

const WALK = 3.2, RUN = 7.5, BACK = 4.2; // cases par seconde : on flâne, on court au bureau, on rentre d'un bon pas
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const corridor = (x: number): Pt => ({ x, y: CORRIDOR });
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
const walks = (pts: Pt[], speed: number): Step[] => pts.map((to) => ({ k: 'walk', to, speed }));

/** Le chemin d'une place à une autre : on ressort par où on est venu, l'allée centrale, puis le chemin de l'arrivée.
 * Deux places qui partagent le début de leur chemin (le salon et la terrasse, par l'allée de la salle de jeux) se
 * rejoignent sans repasser par l'allée centrale. */
export function route(from: Place | undefined, to: Place, here?: Pt): Pt[] {
  if (from && from.id === to.id) return [];
  if (!from) return [corridor(here?.x ?? to.cx), corridor(to.cx), ...to.path];
  let i = 0;
  while (i < from.path.length - 1 && i < to.path.length - 1 && same(from.path[i]!, to.path[i]!)) i++;
  if (i > 0) return [...from.path.slice(i, -1).reverse(), ...to.path.slice(i - 1)];
  return [...from.path.slice(0, -1).reverse(), corridor(from.cx), corridor(to.cx), ...to.path];
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/**
 * Le labo vivant. Qui travaille (d'après le moteur : `demand`, le nombre de copies au travail par agent) court à un
 * bureau libre de sa salle (flex office) ; qui ne travaille pas vit à la détente, à la salle de jeux ou sur la
 * terrasse. Avec `vie`, ceux qui sont en pause bougent : changent de coin, jouent au ping-pong ou au babyfoot,
 * vont au café, discutent. Une copie en plus (2 Animateurs) apparaît à côté de l'agent et file à son propre bureau.
 */
function useLab(agents: Agent[], vie: boolean, demand: Map<string, number>, loaded: boolean) {
  const key = agents.map((a) => a.id).join(',');
  const awake = (a: Agent) => exists(a.state);
  const rt = useRef<Record<string, Runtime>>({});
  const ents = useRef<Map<string, Ent>>(new Map());
  const taken = useRef<Map<string, string>>(new Map()); // place → personnage
  const want = useRef(demand); want.current = demand;
  const ready = useRef(loaded); ready.current = loaded;
  const first = useRef(true);
  const [, render] = useState(0);
  const [events, setEvents] = useState<Ev[]>([]);
  const byId = (id: string) => agents.find((a) => a.id === id);
  const log = (text: string) => setEvents((e) => [{ at: Date.now(), text }, ...e].slice(0, 8));
  const reduce = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const claim = (place: string, who: string) => { taken.current.set(place, who); };
  const release = (place: string | undefined, who: string) => { if (place && taken.current.get(place) === who) taken.current.delete(place); };
  const free = (p: Place) => !taken.current.has(p.id);
  /** Un coin de détente libre (les transats et le hamac sont pour les endormis, sauf s'il n'y a plus rien). */
  const freeHome = (sleepy: boolean, seed: number): Place | undefined => {
    const list = HOMES.filter((p) => free(p) && (sleepy ? p.nap : !p.nap));
    const pool = list.length ? list : HOMES.filter(free);
    return pool.length ? pool[seed % pool.length] : undefined;
  };
  /** Un bureau libre : le sien d'abord (ou son poste à part), puis un autre de sa salle, puis n'importe lequel. */
  const freeDesk = (a: Agent, copy: number): Place | undefined => {
    const own = PLACES[a.id];
    if (own && copy === 1 && free(own) && !own.home) return own;
    // les bureaux de réserve (sans titulaire) d'abord, pour laisser aux collègues le leur
    const s = salleOf(a), owned = (p: Place) => !!agents.find((x) => x.id === p.id);
    const desks = FLEX.map((f) => PLACES[f.id]!).sort((p, q) => Number(owned(p)) - Number(owned(q)));
    return desks.find((p) => p.zone === s && free(p)) ?? desks.find(free);
  };
  /** Va à une place (en marchant ou en courant), puis s'y installe. */
  const goTo = (k: string, to: Place, speed: number, then: Step[] = []) => {
    const r = rt.current[k]!;
    const atRest = !r.steps.length || (r.steps.length === 1 && r.steps[0]!.k === 'settle');
    const from = atRest && r.place ? PLACES[r.place] : undefined;
    r.steps = [...walks(route(from, to, where(r, Date.now())), speed), { k: 'settle', place: to.id }, ...then];
    r.started = false; r.stepEnd = undefined; r.with = undefined; r.place = to.id;
  };
  const sit = (k: string, p: Place) => {
    const r = rt.current[k]!;
    Object.assign(r, { pos: p.seat, from: p.seat, t0: 0, t1: 0, posture: p.posture, flip: p.flip ?? false, place: p.id, steps: [], started: false, stepEnd: undefined });
  };

  // chacun a son personnage (une seule fois : jamais de retour brutal)
  for (const a of agents) {
    if (ents.current.has(a.id)) continue;
    ents.current.set(a.id, { key: a.id, agent: a, copy: 1 });
    const r: Runtime = { pos: { x: 40, y: CORRIDOR }, from: { x: 40, y: CORRIDOR }, t0: 0, t1: 0, posture: 'sit', mood: awake(a) ? 'idle' : 'sleep', steps: [], started: false, flip: false, busy: false };
    rt.current[a.id] = r;
    // le Standardiste ne quitte pas l'accueil : c'est lui qui reçoit les demandes
    const p = a.kind === 'standard' ? PLACES.standard! : freeHome(!awake(a), hash(a.id));
    if (p) { claim(p.id, a.id); if (p.home) r.home = p.id; sit(a.id, p); }
  }

  useEffect(() => {
    const motion = !reduce();

    /** Qui doit travailler, et combien de copies : chacun court à son bureau, rentre en pause, se dédouble. */
    const sync = (now: number) => {
      if (!ready.current) return;
      const instant = first.current || !motion; first.current = false;
      for (const a of agents) {
        if (a.kind === 'standard' || !awake(a)) continue;
        const n = want.current.get(a.id) ?? 0;
        const r = rt.current[a.id]!;
        if (n > 0 && !r.busy) {
          const desk = freeDesk(a, 1);
          r.busy = true;
          if (desk) {
            release(r.place, a.id); release(r.home, a.id); r.home = undefined; claim(desk.id, a.id);
            if (instant) sit(a.id, desk); else { goTo(a.id, desk, RUN); log(`${a.name} court à son bureau`); }
          }
        } else if (n === 0 && r.busy) {
          r.busy = false;
          release(r.place, a.id);
          const home = freeHome(false, Math.floor(Math.random() * 97));
          if (home) { claim(home.id, a.id); r.home = home.id; if (instant) sit(a.id, home); else { goTo(a.id, home, BACK); log(`${a.name} a fini : pause`); } }
        }
        // les copies : une de plus par travail en parallèle, qui apparaît à côté de l'agent ; en trop, elles s'en vont
        for (let c = 2; c <= Math.max(n, 2); c++) {
          const k = `${a.id}#${c}`;
          const has = ents.current.get(k), cr = rt.current[k];
          if (c <= n && !has) {
            const desk = freeDesk(a, c);
            const here = where(r, now);
            ents.current.set(k, { key: k, agent: a, copy: c });
            rt.current[k] = { pos: { x: here.x + 0.6, y: here.y + 0.3 }, from: { x: here.x + 0.6, y: here.y + 0.3 }, t0: 0, t1: 0, posture: 'stand', mood: 'idle', steps: [], started: false, flip: false, busy: true, born: now };
            if (desk) {
              claim(desk.id, k);
              if (instant) sit(k, desk); else { goTo(k, desk, RUN); rt.current[k]!.steps.unshift({ k: 'pause', ms: 700 }); }
            }
            log(`${a.name} se dédouble : ${a.name} ${c} se met au travail`);
          } else if (c > n && has && cr && !cr.leaving) {
            cr.leaving = now; cr.steps = [{ k: 'vanish' }]; cr.started = false;
          }
        }
      }
    };

    const step = (now: number) => {
      for (const [k, ent] of ents.current) {
        const r = rt.current[k]!;
        if (r.hostUntil && now > r.hostUntil) { r.hostUntil = undefined; r.with = undefined; if (r.mood === 'talk') r.mood = 'idle'; }
        let guard = 0;
        while (r.steps.length && guard++ < 6) {
          const s = r.steps[0]!;
          if (!r.started) {
            r.started = true;
            if (s.k === 'walk') {
              const here = where(r, now);
              const ms = motion ? Math.max(120, (dist(here, s.to) / s.speed) * 1000) : 0;
              if (dist(here, s.to) > 0.05) r.flip = P(s.to.x, s.to.y)[0] < P(here.x, here.y)[0];
              r.from = here; r.pos = s.to; r.t0 = now; r.t1 = now + ms;
              r.posture = 'stand'; r.mood = 'walk'; r.stepEnd = r.t1;
            } else if (s.k === 'settle') {
              const p = PLACES[s.place]!;
              r.posture = p.posture; r.flip = p.flip ?? r.flip; r.mood = awake(ent.agent) ? 'idle' : 'sleep'; r.stepEnd = now;
            } else if (s.k === 'pause') {
              r.stepEnd = now + s.ms;
            } else if (s.k === 'play') {
              r.mood = 'idle'; r.stepEnd = now + s.ms;
            } else if (s.k === 'chat') {
              r.mood = 'talk'; r.stepEnd = now + s.ms;
            } else if (s.k === 'talk') {
              r.mood = 'talk'; r.with = s.with; r.stepEnd = now + s.ms;
              const h = s.host ? rt.current[s.host] : undefined;
              if (h) { h.mood = 'talk'; h.with = ent.agent.id; h.hostUntil = r.stepEnd; }
            } else if (s.k === 'vanish') {
              r.stepEnd = now + 650;
            }
          }
          if (r.stepEnd === undefined || now < r.stepEnd) break;
          if (s.k === 'talk' || s.k === 'chat') { r.with = undefined; r.mood = 'idle'; }
          if (s.k === 'walk') r.mood = 'idle';
          if (s.k === 'vanish') { release(r.place, k); ents.current.delete(k); delete rt.current[k]; break; }
          r.steps.shift(); r.started = false; r.stepEnd = undefined;
        }
      }
    };

    /** La vie en pause : un petit quelque chose de temps en temps, pour ceux qui ne travaillent pas. */
    const live = () => {
      const idle = agents.filter((a) => {
        const r = rt.current[a.id];
        return r && a.kind !== 'standard' && awake(a) && !r.busy && !r.steps.length && !r.hostUntil && r.home && r.place === r.home;
      });
      const out = [...ents.current.keys()].filter((k) => { const r = rt.current[k]!; return !r.busy && r.steps.length; }).length;
      if (!idle.length || out >= 7 || Math.random() > 0.7) return;
      const a = pick(idle)!, ra = rt.current[a.id]!, home = PLACES[ra.home!]!;
      const back = (from: Place): Step[] => [...walks(route(from, home), WALK), { k: 'settle', place: home.id }];
      const roll = Math.random();
      const pair = () => pick(idle.filter((b) => b.id !== a.id));
      if (roll < 0.3) {
        // il change de coin
        const to = freeHome(false, Math.floor(Math.random() * 97));
        if (!to) return;
        release(ra.home, a.id); claim(to.id, a.id); ra.home = to.id;
        goTo(a.id, to, WALK);
        if (to.zone !== home.zone) log(`${a.name} va ${to.zone === 'terrasse' ? 'prendre l’air sur la terrasse' : to.zone === 'jeux' ? 'au salon de la salle de jeux' : 'à l’espace détente'}`);
      } else if (roll < 0.52) {
        // une partie de ping-pong ou de babyfoot, à deux
        const b = pair();
        const [g, d, jeu] = Math.random() < 0.6 ? ['pingpong-g', 'pingpong-d', 'ping-pong'] : ['babyfoot-h', 'babyfoot-b', 'babyfoot'];
        if (!b || !free(PLACES[g]!) || !free(PLACES[d]!)) return;
        const ms = 12000 + Math.random() * 9000;
        for (const [who, p] of [[a, PLACES[g]!], [b, PLACES[d]!]] as const) {
          const r = rt.current[who.id]!, h = PLACES[r.home!]!;
          claim(p.id, who.id);
          r.steps = [...walks(route(h, p), WALK), { k: 'settle', place: p.id }, { k: 'play', ms }, ...walks(route(p, h), WALK), { k: 'settle', place: h.id }];
          r.started = false; r.stepEnd = undefined;
          setTimeout(() => release(p.id, who.id), 30000);
        }
        log(`${a.name} et ${b.name} se font une partie de ${jeu}`);
      } else if (roll < 0.72) {
        // il passe voir un collègue en pause, debout à côté de lui
        const b = pick(idle.filter((x) => x.id !== a.id && (a.with?.includes(x.id) || x.with?.includes(a.id) || Math.random() < 0.35)));
        if (!b) return;
        const pb = PLACES[rt.current[b.id]!.home!]!;
        const near = { x: pb.seat.x + 0.75, y: pb.seat.y + 0.15 };
        const path = route(home, pb); path[path.length - 1] = near;
        ra.steps = [...walks(path, WALK), { k: 'talk', ms: 6000 + Math.random() * 4000, with: b.id, host: b.id }, ...back(pb)];
        ra.started = false;
        log(`${a.name} passe papoter avec ${b.name}`);
      } else if (roll < 0.84) {
        // un café, ou un coup d'œil aux poissons
        const to = pick(PLACE_LIST.filter((p) => (p.zone === 'cafe' && p.id.startsWith('cafe-')) || p.id === 'aquarium').filter(free));
        if (!to) return;
        claim(to.id, a.id);
        ra.steps = [...walks(route(home, to), WALK), { k: 'settle', place: to.id }, { k: 'pause', ms: 5000 + Math.random() * 3000 }, ...back(to)];
        ra.started = false;
        setTimeout(() => release(to.id, a.id), 25000);
        log(to.id === 'aquarium' ? `${a.name} regarde les poissons` : `${a.name} va se chercher un café`);
      } else {
        // une petite réunion à deux
        const b = pair();
        const chairs = PLACE_LIST.filter((p) => p.zone === 'reunion' && free(p));
        if (!b || chairs.length < 2) return;
        const ms = 9000 + Math.random() * 4000;
        [[a, chairs[0]!], [b, chairs[chairs.length - 1]!]].forEach(([who, p]) => {
          const w = who as Agent, pl = p as Place, r = rt.current[w.id]!, h = PLACES[r.home!]!;
          claim(pl.id, w.id);
          r.steps = [...walks(route(h, pl), WALK), { k: 'settle', place: pl.id }, { k: 'chat', ms }, ...walks(route(pl, h), WALK), { k: 'settle', place: h.id }];
          r.started = false;
          setTimeout(() => release(pl.id, w.id), 35000);
        });
        log(`${a.name} et ${b.name} refont le monde en salle de réunion`);
      }
    };

    // une boucle par image : les étapes avancent toutes les 120 ms, l'image se redessine tant que quelqu'un bouge
    let raf = 0, lastStep = 0, lastSync = 0, lastLive = Date.now(), lastDraw = 0;
    const frame = () => {
      const now = Date.now();
      if (now - lastSync > 400) { sync(now); lastSync = now; }
      if (now - lastStep > 120) { step(now); lastStep = now; }
      if (vie && motion && now - lastLive > 1600) { live(); lastLive = now; }
      // on redessine à chaque image tant que quelqu'un marche, sinon quatre fois par seconde (bulles, étincelles)
      const moving = Object.values(rt.current).some((r) => r.t1 > now - 150);
      if (moving || now - lastDraw > 250) { render((n) => n + 1); lastDraw = now; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [key, vie]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Une vraie demande : le Standardiste se lève, va porter la demande à l'agent (là où il est : en pause ou à son
   * bureau), puis revient. `sender` : un autre agent passe la main (le Tech lead va voir le Déployeur).
   */
  const deliver = (to: string[], sender?: string) => {
    const s = sender ? byId(sender) : agents.find((a) => a.kind === 'standard'), crew = to.filter((id) => id !== s?.id && byId(id) && rt.current[id]);
    if (!s || !crew.length || reduce()) return;
    const r = rt.current[s.id]!, mine = PLACES[r.place ?? 'standard'] ?? PLACES.standard!;
    let route0: Step[] = [], from: Place = mine;
    for (const id of crew) {
      const pb = PLACES[rt.current[id]!.place ?? ''];
      if (!pb) continue;
      const path = route(from, pb); path[path.length - 1] = { x: pb.seat.x + 0.75, y: pb.seat.y + 0.1 };
      route0 = [...route0, ...walks(path, RUN), { k: 'talk', ms: crew.length > 1 ? 2500 : 3500, with: id, host: id }];
      from = pb;
    }
    r.steps = [...route0, ...walks(route(from, mine), BACK), { k: 'settle', place: mine.id }];
    r.started = false; r.stepEnd = undefined;
    const names = crew.map((id) => byId(id)!.name);
    log(`${s.name} ${sender ? 'passe la main' : 'passe ta demande'} à ${names.length > 1 ? names.slice(0, -1).join(', ') + ' et ' + names.at(-1) : names[0]}`);
  };
  /** Une ligne du journal (étapes d'un vrai travail). */
  const note = (text: string) => log(text);

  return { rt: rt.current, ents: ents.current, taken: taken.current, events, byId, deliver, note };
}
// ─── la page ───
const MIN_X = P(0, D)[0] - 40, MAX_X = P(W, 0)[0] + 40, MIN_Y = P(0, 0, 3.3)[1] - 20, MAX_Y = P(TERRASSE.x + TERRASSE.w, TERRASSE.y + TERRASSE.d)[1] + 0.45 * T + 16;
const VB = `${MIN_X} ${MIN_Y} ${MAX_X - MIN_X} ${MAX_Y - MIN_Y}`;
/** Sur téléphone, la scène prend toute la hauteur et se parcourt du doigt de gauche à droite. */
const MOBILE = '(max-width: 767px)';

export function Labo() {
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement du labo…</Empty>;
  return <Scene agents={team.agents} team={team} />;
}

const VIE_KEY = 'qg-aylabs:labo-vie';
/** La vie en pause (jeux, café, papotages) : allumée par défaut, l'interrupteur s'en souvient. */
const savedVie = (): boolean => { try { return localStorage.getItem(VIE_KEY) !== '0'; } catch { return true; } };

function Scene({ agents, team }: { agents: Agent[]; team: Team }) {
  const [picked, setPicked] = useState<string | null>(null);
  // où était l'agent cliqué (la fiche s'ouvre à côté de lui) ; celui que la souris survole (aperçu)
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [hover, setHover] = useState<{ id: string; el: Element } | null>(null);
  const [vie, setVie] = useState(savedVie);
  const toggleVie = () => setVie((v) => { try { localStorage.setItem(VIE_KEY, v ? '0' : '1'); } catch { /* navigation privée */ } return !v; });
  const [working, setWorking] = useState<string[]>([]);
  // qui travaille en ce moment, d'où que vienne la demande (Telegram, « Demander », fiche, labo)
  const { data: busyNow = [], isSuccess: loaded } = useQuery({ queryKey: ['working'], queryFn: () => api<Working[]>('/api/working'), refetchInterval: 4000 });
  // combien d'exemplaires de chaque agent travaillent (2 Animateurs en parallèle = 2) : chacun aura son bureau
  const demand = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of busyNow) m.set(w.agent, (m.get(w.agent) ?? 0) + 1);
    for (const id of working) if (id && !m.has(id)) m.set(id, 1);
    return m;
  }, [busyNow, working]);
  const { rt, ents, taken, events, deliver, note } = useLab(agents, vie, demand, loaded);
  const doing = (id: string) => busyNow.find((w) => w.agent === id);
  const now = Date.now();
  const furniture = useMemo(decor, []);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [journal, setJournal] = useState(false);
  // les sessions Claude Code actives dans ~/Git (toi en session, le Développeur, Montage Studio…), lues par le moteur
  const [chantiersOuvert, setChantiersOuvert] = useState(false);
  const { data: enCours } = useQuery({ queryKey: ['chantiers'], queryFn: () => api<{ moteur: boolean; list: Chantier[] }>('/api/chantiers'), refetchInterval: 15000 });
  const parDepot = useMemo(() => {
    const m = new Map<string, Chantier[]>();
    for (const c of enCours?.list ?? []) m.set(c.depot, [...(m.get(c.depot) ?? []), c]);
    return [...m.entries()];
  }, [enCours]);
  const mobile = useMedia(MOBILE);
  const scroller = useRef<HTMLDivElement>(null);
  // sur téléphone : on arrive au milieu du labo (l'allée, la salle de réunion)
  useEffect(() => {
    const el = scroller.current;
    if (mobile && el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [mobile]);

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => {});

  // personnages (et leurs copies) et meubles, du fond vers l'avant
  const people: Item[] = [...ents.values()].flatMap(({ key: k, agent: a, copy }) => {
    const r = rt[k];
    if (!r) return [];
    const at = where(r, now);
    // il travaille à son bureau : bulle ; en route ou encore en pause, pas encore
    const atWork = r.busy && !r.steps.length;
    return [{ key: `agent-${k}`, depth: at.x + at.y + (r.posture === 'sit' ? 0.05 : 0.3), node: <Bot agent={a} r={r} at={at} copy={copy} working={atWork} doing={doing(a.id)} copies={copy === 1 ? demand.get(a.id) ?? 0 : 0} onOpen={(el) => { setAnchor(el.getBoundingClientRect()); setPicked(a.id); setHover(null); }}
      onHover={(el) => setHover(el ? { id: a.id, el } : null)} /> }];
  });
  // la balle de ping-pong, quand les deux joueurs sont à la table
  const playing = (id: string) => { const k = taken.get(id), r = k ? rt[k] : undefined; return !!r && r.steps[0]?.k === 'play' && r.started; };
  const ball: Item[] = playing('pingpong-g') && playing('pingpong-d') ? [Dt.pingPongBall(35.4, 11.2)] : [];
  const scene = [...furniture, ...ball, ...people].sort((p, q) => p.depth - q.depth);
  const atDesk = [...ents.values()].filter(({ key: k }) => rt[k]?.busy).length;
  const sleeping = agents.filter((a) => !exists(a.state)).length;

  return (
    <div ref={box} className={cx('labo-sky relative h-full min-h-[420px] overflow-hidden', full && 'h-screen')}>
      <div ref={scroller} className={cx('absolute inset-0', mobile && 'overflow-x-auto overflow-y-hidden overscroll-x-contain')}>
        <svg viewBox={VB} preserveAspectRatio="xMidYMid meet"
          className={mobile ? 'block h-full max-w-none' : 'absolute inset-0 h-full w-full'}
          style={mobile ? { aspectRatio: `${MAX_X - MIN_X} / ${MAX_Y - MIN_Y}` } : undefined}>
          <Shell />
          {scene.map((it) => <g key={it.key}>{it.node}</g>)}
        </svg>
      </div>

      {/* barre du haut, par-dessus la scène */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-3 md:p-4">
        <div className="pointer-events-auto rounded-xl bg-panel/80 px-3 py-2 shadow backdrop-blur">
          <div className="label hidden !text-hud/80 md:block">QG AyLabs</div>
          <div className="text-lg font-semibold text-text">Le labo</div>
          <div className="hidden text-xs text-muted md:block">
            {atDesk ? `${atDesk} au travail` : 'personne au travail'} · {agents.filter((a) => exists(a.state)).length - atDesk - 1} en pause{sleeping ? ` · ${sleeping} proposé${sleeping > 1 ? 's' : ''} qui ${sleeping > 1 ? 'font' : 'fait'} la sieste` : ''}
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-panel/80 p-1.5 shadow backdrop-blur">
          <button type="button" role="switch" aria-checked={vie} onClick={toggleVie}
            className={cx('btn gap-1.5 !px-2.5', vie && 'btn-primary')} title="En pause, les agents jouent, vont au café, papotent (le travail, lui, est toujours réel)">
            {vie ? <Pause size={14} /> : <Play size={14} />} Vie du labo
          </button>
          <button type="button" className={cx('btn gap-1.5 !px-2', chantiersOuvert && 'btn-primary')} onClick={() => setChantiersOuvert((o) => !o)} title="Qui travaille en ce moment, et dans quel dépôt">
            <Hammer size={15} />{parDepot.length > 0 && <span className="num text-xs">{parDepot.length}</span>}
          </button>
          <button type="button" className={cx('btn !px-2', journal && 'btn-primary')} onClick={() => setJournal((j) => !j)} title="Journal du labo"><ScrollText size={15} /></button>
          <button type="button" className="btn !px-2" onClick={toggleFull} title={full ? 'Quitter le plein écran' : 'Plein écran'}>{full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        </div>
      </div>

      {picked && agents.find((a) => a.id === picked) && (
        <AgentModal agent={agents.find((a) => a.id === picked)!} team={team} doing={doing(picked)} anchor={anchor} onClose={() => setPicked(null)} />
      )}
      {hover && hover.id !== picked && agents.find((a) => a.id === hover.id) && (
        <BotTip agent={agents.find((a) => a.id === hover.id)!} el={hover.el} doing={doing(hover.id)} />
      )}

      <LabAsk agents={agents} mobile={mobile} onWorking={setWorking} onRouted={deliver} onNote={note} />

      {chantiersOuvert && (
        <aside className={cx('absolute right-4 top-20 w-80 max-w-[calc(100%-2rem)] rounded-xl bg-panel/90 p-3 shadow-lg backdrop-blur')}>
          <div className="mb-2 flex items-center justify-between"><span className="label">En ce moment</span>
            <button type="button" className="text-muted hover:text-text" onClick={() => setChantiersOuvert(false)} aria-label="Fermer"><X size={14} /></button></div>
          {!enCours?.moteur ? <p className="text-sm text-muted">Le moteur du Mac ne répond pas : impossible de savoir.</p>
            : parDepot.length === 0 ? <p className="text-sm text-muted">Personne ne travaille dans tes dépôts.</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {parDepot.map(([depot, list]) => (
                <li key={depot}>
                  <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-good" /><span className="font-semibold text-text">{depot}</span>
                    <span className="ml-auto text-xs text-muted">{list.length > 1 ? `${list.length} sessions` : '1 session'}</span></div>
                  {list.map((c) => c.quoi && <p key={c.session} className="ml-4 line-clamp-1 text-xs text-muted">« {c.quoi} »</p>)}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-faint">Sessions Claude Code actives ces 3 dernières minutes (Terminal, appli Claude, Développeur, Montage Studio).</p>
        </aside>
      )}

      {journal && (
        <aside className={cx('absolute right-4 w-72 max-w-[calc(100%-2rem)] rounded-xl bg-panel/90 p-3 shadow-lg backdrop-blur', mobile ? 'bottom-24' : 'bottom-4')}>
          <div className="mb-2 flex items-center justify-between"><span className="label">Journal du labo</span>
            <button type="button" className="text-muted hover:text-text" onClick={() => setJournal(false)} aria-label="Fermer le journal"><X size={14} /></button></div>
          {events.length === 0 ? <p className="text-sm text-muted">Calme plat pour l’instant…</p> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {events.map((e, i) => (
                <li key={`${e.at}-${i}`} className="flex gap-2 text-text/90">
                  <span className="num shrink-0 text-xs text-faint">{new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span>{e.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-faint">Le travail est réel (moteur du Mac) ; les pauses sont pour le plaisir.</p>
        </aside>
      )}
    </div>
  );
}

/** Un agent dans le labo : son personnage, son étiquette, sa bulle quand il parle. */
function Bot({ agent, r, at, onOpen, onHover, working, doing, copies = 0, copy = 1 }: { agent: Agent; r: Runtime; at: Pt; onOpen: (el: Element) => void; onHover: (el: Element | null) => void; working?: boolean; doing?: Working; copies?: number; copy?: number }): ReactNode {
  // il travaille sur ta demande : bulle « … » à son poste
  const mood: Mood = working && r.mood !== 'walk' ? 'talk' : r.mood;
  const [sx, sy] = P(at.x, at.y);
  const scale = 0.4;
  const Icon = iconOf(agent.id);
  const label = copy > 1 ? `${agent.name} ${copy}` : agent.name;
  const tagW = label.length * 6.1 + 26;
  const head = r.posture === 'sit' ? -36 : -46;
  return (
    <g className={cx('labo-bot cursor-pointer', !!r.leaving && 'labo-poof')} onClick={(e) => onOpen(e.currentTarget)} role="button" aria-label={`${agent.name}, ${agent.role}`}
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') onHover(e.currentTarget); }} onPointerLeave={() => onHover(null)}
      transform={`translate(${sx.toFixed(2)} ${sy.toFixed(2)})`}>
      {/* une copie qui apparaît : petit nuage d'étincelles, puis elle file à son bureau */}
      {r.born && Date.now() - r.born < 900 && <g className="labo-pop-burst">{[0, 60, 120, 180, 240, 300].map((d) => <circle key={d} cx={Math.cos((d * Math.PI) / 180) * 16} cy={-20 + Math.sin((d * Math.PI) / 180) * 16} r="2.4" style={{ fill: agent.color }} />)}</g>}
      <g className={r.born && Date.now() - r.born < 900 ? 'labo-pop' : undefined}>
      <g transform={`translate(${-50 * scale * (r.flip ? -1 : 1)} ${-104 * scale}) scale(${r.flip ? -scale : scale} ${scale})`}>
        <CharacterArt color={agent.color} look={agent.look} mood={mood} posture={r.posture} uid={copy > 1 ? `${agent.id}-${copy}` : agent.id} />
      </g>
      </g>
      {r.mood === 'sleep' && (
        <text x="8" y={head + 2} className="labo-zzz" fontSize="11" fontWeight="800" style={{ fill: '#7c88a3' }}>z<tspan dy="-5" fontSize="13">Z</tspan></text>
      )}
      {/* étiquette du nom, avec l'icône du métier */}
      <g transform={`translate(${-tagW / 2} ${head - 16})`} className="labo-tag">
        <rect width={tagW} height="15" rx="7.5" style={{ fill: agent.color }} opacity={r.mood === 'sleep' ? 0.6 : 1} />
        <Icon x={5} y={2.5} width={10} height={10} color="#0b1220" strokeWidth={2.6} />
        <text x="19" y="11" fontSize="9.5" fontWeight="700" style={{ fill: '#0b1220', fontFamily: 'var(--font-body)' }}>{label}</text>
      </g>
      {mood === 'talk' && (
        <g transform={`translate(0 ${head - 34})`} className="labo-bubble-svg">
          <rect x="-17" y="0" width="34" height="16" rx="8" fill="white" style={{ stroke: agent.color }} strokeWidth="1.5" />
          <path d="M-3 16 L0 21 L3 16 Z" fill="white" />
          {[-8, 0, 8].map((dx, i) => <circle key={dx} cx={dx} cy="8" r="2.2" style={{ fill: agent.color, animationDelay: `${i * 0.15}s` }} className="labo-dot" />)}
          {/* plusieurs copies au travail en même temps (2 Animateurs) */}
          {copies > 1 && (
            <g transform="translate(19 -4)">
              <rect x="0" y="0" width="20" height="13" rx="6.5" style={{ fill: agent.color }} />
              <text x="10" y="9.5" textAnchor="middle" fontSize="8.5" fontWeight="800" style={{ fill: '#0b1220', fontFamily: 'var(--font-body)' }}>×{copies}</text>
            </g>
          )}
        </g>
      )}
    </g>
  );
}

/** L'aperçu au survol d'un agent : nom, métier, état, et ce qu'il fait s'il travaille. Il suit l'agent qui marche. */
function BotTip({ agent, el, doing }: { agent: Agent; el: Element; doing?: Working }): ReactNode {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const follow = () => {
      const r = el.getBoundingClientRect(), t = tip.current;
      if (t) {
        const w = t.offsetWidth, h = t.offsetHeight;
        const below = r.top - h - 10 < 8; // pas la place au-dessus : en dessous
        const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
        t.style.left = `${left}px`;
        t.style.top = `${below ? r.bottom + 10 : r.top - h - 10}px`;
        t.dataset.below = below ? '1' : '';
        t.style.setProperty('--tip-x', `${r.left + r.width / 2 - left}px`);
      }
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [el]);
  const Icon = iconOf(agent.id);
  return (
    <div ref={tip} role="tooltip" className="bot-tip pointer-events-none fixed z-40 w-64 rounded-xl border border-line bg-panel/95 p-3 shadow-xl backdrop-blur"
      style={{ left: -9999, top: 0, borderTopColor: agent.color, borderTopWidth: 3 }}>
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full" style={{ background: agent.color }}><Icon size={15} color="#0b1220" strokeWidth={2.4} /></span>
        <div className="min-w-0 flex-1">
          <div className="overflow-hidden text-ellipsis whitespace-nowrap text-sm font-semibold text-text">{agent.name}</div>
          <div className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted">{agent.role}</div>
        </div>
        <StateChip state={agent.state} />
      </div>
      {doing ? (
        <div className="mt-2 rounded-lg bg-panel-2 px-2.5 py-1.5 text-xs text-text">
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: agent.color }}>
            <span className="bot-tip-pulse h-1.5 w-1.5 rounded-full" style={{ background: agent.color }} /> Au travail depuis {since(doing.since)}
          </span>
          {doing.step && <span className="block text-muted">{doing.step}</span>}
          <span className="mt-0.5 block line-clamp-2 text-faint">« {doing.text} »</span>
        </div>
      ) : agent.phrase ? <p className="mt-2 line-clamp-2 text-xs italic text-muted">« {agent.phrase} »</p>
        : <p className="mt-2 line-clamp-2 text-xs text-muted">{agent.mission}</p>}
      <div className="mt-2 text-[10px] uppercase tracking-wide text-faint">Clic pour sa fiche</div>
      <span className="bot-tip-arrow" style={{ background: agent.color }} />
    </div>
  );
}

/**
 * Demander depuis le labo : la même chose que la page « Demander », en bas de la scène. Le Standardiste réfléchit
 * (bulle), se lève et va porter la demande à l'agent choisi, qui travaille à son poste (bulle) jusqu'à sa réponse.
 */
function LabAsk({ agents, mobile, onWorking, onRouted, onNote }: { agents: Agent[]; mobile: boolean; onWorking: (ids: string[]) => void; onRouted: (agents: string[], from?: string) => void; onNote: (text: string) => void }) {
  const qc = useQueryClient();
  const { data: moteur } = useMoteur();
  const [current, setCurrent] = useState<Ask | null>(null);
  const [open, setAnswerOpen] = useState(false);
  // sur téléphone : un bouton rond en bas à droite (FAB) ; la zone de demande s'ouvre dessus, et à chaque réponse
  const [sheet, setSheet] = useState(false);
  const setOpen = (v: boolean) => { setAnswerOpen(v); if (v) setSheet(true); };
  const standard = agents.find((a) => a.kind === 'standard');
  const byId = (id: string | null) => agents.find((a) => a.id === id);

  const go = useMutation({
    mutationFn: ({ id, agent, mode, crew }: { id: string; agent: string; mode?: 'reply' | 'launch'; crew?: string[] }) => {
      onWorking(crew ?? [agent]);
      return api<{ ask: Ask; url: string | null }>(`/api/asks/${id}/go`, 'POST', { agent, mode });
    },
    onSuccess: ({ ask: a, url }) => {
      setCurrent(a);
      void qc.invalidateQueries({ queryKey: ['asks'] });
      if (a.status === 'working') {
        // le Développeur s'y met : il garde sa bulle, le journal suit ses étapes
        const s = a.steps?.at(-1);
        if (s) onNote(`${byId(s.agent)?.name ?? s.agent} ${s.text}`);
        onWorking([s?.agent ?? a.chosen ?? '']);
        return;
      }
      if (a.status === 'answered') return;
      const who = byId(a.chosen)?.name ?? 'L’agent';
      if (url) { window.open(url, '_blank', 'noopener'); toast.success(`${who} : la page s’ouvre dans un nouvel onglet`); }
      else toast.success(`${who} : la session s’ouvre sur le Mac, et dans l’appli Claude du téléphone`);
    },
    onError: (e) => toast.error((e as Error).message),
    onSettled: (data) => { if (data?.ask.status !== 'working') onWorking([]); },
  });
  // un travail autonome en cours : chaque étape au journal, et le Développeur va voir le Déployeur quand il passe la main
  useWorking(current, (a) => {
    setCurrent(a);
    if (a.status === 'working') onWorking([a.steps?.at(-1)?.agent ?? a.chosen ?? '']);
    else { onWorking([]); setOpen(true); void qc.invalidateQueries({ queryKey: ['asks'] }); }
  }, (s, prev) => {
    if (prev && prev.agent !== s.agent && s.agent === 'deploiement') onRouted([s.agent], prev.agent);
    onNote(`${byId(s.agent)?.name ?? s.agent} ${s.text}`);
  });
  const ask = useMutation({
    mutationFn: (text: string) => { onWorking(standard ? [standard.id] : []); return api<Ask>('/api/asks', 'POST', { text }); },
    onSuccess: (a) => {
      setCurrent(a); setOpen(true);
      void qc.invalidateQueries({ queryKey: ['asks'] });
      const agent = byId(a.agent);
      if (!agent) { onWorking([]); return; }
      const crew = [agent.id, ...(a.also ?? [])];
      onRouted(crew);
      // comme sur Telegram : s'il sait répondre, il répond tout de suite (avec ceux qui ont une partie de la demande)
      // le Développeur, lui, se met au travail tout seul (la modif, puis le Déployeur met en ligne)
      if ((agent.reply || agent.work) && a.status !== 'error') go.mutate({ id: a.id, agent: agent.id, mode: 'reply', crew: agent.work ? [agent.id] : crew.filter((id) => byId(id)?.reply) });
      else onWorking([]);
    },
    onError: (e) => { onWorking([]); toast.error((e as Error).message); },
  });
  const busyNames = (go.variables?.crew ?? [go.variables?.agent ?? '']).map((id) => byId(id)?.name).filter(Boolean).join(', ');
  const worker = current?.status === 'working' ? byId(current.steps?.at(-1)?.agent ?? current.chosen) : undefined;
  const waiting = ask.isPending ? `${standard?.name ?? 'Le Standardiste'} réfléchit…` : go.isPending ? `${busyNames || 'L’agent'} ${(go.variables?.crew?.length ?? 1) > 1 ? 'travaillent' : 'travaille'} sur ta demande…`
    : worker ? `${worker.name} ${worker.id === 'deploiement' ? 'met en ligne' : 'travaille'}…` : null;

  if (mobile && !sheet) return (
    <button type="button" onClick={() => setSheet(true)} aria-label="Demander quelque chose à l’équipe"
      className="btn btn-primary absolute bottom-4 right-4 z-20 !h-14 !w-14 !rounded-full !p-0 shadow-lg">
      {waiting ? <Loader2 size={22} className="animate-spin" /> : <MessageSquareText size={22} />}
    </button>
  );
  return (
    // en bas à gauche : le coin vide sous la maison, la scène reste visible ; sur téléphone, toute la largeur
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-start p-3 md:p-4">
      <div className="pointer-events-auto flex w-full max-w-md flex-col gap-2">
        {current && open && (
          <div className="relative max-h-[45vh] overflow-y-auto rounded-xl bg-panel/95 shadow-lg backdrop-blur">
            <button type="button" className="absolute right-2 top-2 z-10 text-muted hover:text-text" onClick={() => setOpen(false)} aria-label="Fermer la réponse"><X size={15} /></button>
            <LabAnswer ask={current} agent={byId(current.chosen ?? current.agent)} byId={byId} working={go.isPending}
              onGo={(mode) => { const a = byId(current.agent); if (a) go.mutate({ id: current.id, agent: a.id, mode }); }} />
          </div>
        )}
        <div className="relative rounded-xl bg-panel/90 p-2.5 shadow-lg backdrop-blur">
          {mobile && <button type="button" className="absolute -top-3 right-2 rounded-full bg-panel p-1 text-muted shadow hover:text-text" onClick={() => setSheet(false)} aria-label="Replier la demande"><X size={14} /></button>}
          {waiting && <div className="mb-1.5 flex items-center gap-2 text-xs text-muted"><Loader2 size={12} className="animate-spin" /> {waiting}</div>}
          {current && !open && !waiting && <button type="button" className="mb-1.5 text-xs text-muted underline decoration-dotted hover:text-text" onClick={() => setOpen(true)}>Revoir la dernière réponse</button>}
          <Composer compact
            actions={[{ id: 'ask', label: 'Demander', busyLabel: 'Il réfléchit…', icon: <Send size={14} />, primary: true }]}
            onSubmit={(text) => ask.mutate(text)} busy={ask.isPending || go.isPending ? 'ask' : null} voiceReady={!!moteur?.connected}
            placeholder="Demande quelque chose à l’équipe…" />
        </div>
      </div>
    </div>
  );
}

/** La réponse, rien d'autre : qui répond et ce qu'il dit ; un seul bouton s'il faut une session ou l'appli. */
function LabAnswer({ ask, agent, byId, working, onGo }: { ask: Ask; agent?: Agent; byId: (id: string | null) => Agent | undefined; working: boolean; onGo: (mode?: 'launch') => void }) {
  const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1');
  // plusieurs agents ont répondu : une réponse chacun, avec sa tête
  if (!working && ask.answers?.length) {
    return (
      <div className="flex flex-col gap-3 p-4 pr-8">
        <p className="line-clamp-2 border-l-2 border-line pl-3 text-xs text-muted">{ask.text}</p>
        {ask.answers.map((x) => { const a = byId(x.agent); return a && (
          <div key={x.agent} className="flex items-start gap-2.5">
            <Avatar agent={a} size={30} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold" style={{ color: a.color }}>{a.name}</div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-text">{plain(x.text)}</p>
            </div>
          </div>
        ); })}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 p-4 pr-8">
      <p className="line-clamp-2 border-l-2 border-line pl-3 text-xs text-muted">{ask.text}</p>
      {ask.status === 'error' ? <p className="text-sm text-bad">{ask.error ?? 'Ça n’a pas marché.'}</p>
        : !agent ? <p className="text-sm text-text">{ask.why || 'Personne dans l’équipe ne sait faire ça pour l’instant.'}</p>
        : (
          <div className="flex items-start gap-2.5">
            <Avatar agent={agent} size={30} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold" style={{ color: agent.color }}>{agent.name}</div>
              {working ? <p className="flex items-center gap-1.5 text-sm text-muted"><Loader2 size={13} className="animate-spin" /> Il s’en occupe…</p>
                : ask.answer ? <><p className="whitespace-pre-line text-sm leading-relaxed text-text">{plain(ask.answer)}</p>{ask.steps?.length ? <div className="mt-2 border-t border-line pt-2"><Steps ask={ask} byId={byId} /></div> : null}</>
                : ask.status === 'launched' ? <p className="text-sm text-muted">Session lancée : reprends-la dans l’appli Claude.</p>
                : agent.launch ? <button type="button" className="btn btn-primary mt-1" onClick={() => onGo('launch')}>Lancer la session</button>
                : agent.open ? <a className="btn btn-primary mt-1" href={agent.open.url} target="_blank" rel="noopener">Ouvrir {agent.open.label}</a>
                : <p className="text-sm text-muted">{ask.why}</p>}
            </div>
          </div>
        )}
    </div>
  );
}

/** « 3 min », « 1 h 05 » */
function since(at: string): string {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000));
  return m < 1 ? 'moins d’une minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
