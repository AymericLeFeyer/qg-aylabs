// Le labo : un bâtiment de deux étages en vue isométrique où vit l'équipe. Au rez-de-chaussée, on travaille (une salle
// par domaine, chacune avec le bureau de son chef) ; au 1er étage, on fait sa pause (café, sieste, détente, bibliothèque,
// salon, jeux, terrasse). Flex office : un agent ne descend à un bureau que quand il travaille (il y court), puis remonte.
// On zoome (molette, pincement, boutons) et on se promène (glisser) ; un bouton passe d'un étage à l'autre.
// En pause, il vit sa vie (ping-pong, babyfoot, café, poissons, papotages). Quand il travaille en plusieurs
// exemplaires (2 Animateurs), il se dédouble pour de vrai ; l'équipe du Tech lead (développeurs, testeurs) vient
// s'asseoir en salle Infra le temps de sa tâche. Les rôles proposés (pas encore créés) font la sieste.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Hammer, Loader2, Maximize2, MessageSquareText, Minimize2, Minus, Pause, Play, Plus, RotateCcw, ScrollText, Send, X } from 'lucide-react';
import { Notice, Empty, cx, useMedia } from 'vibe-design';
import { exists, type Agent, type Ask, type Chantier, type Team, type TeamId, type Working } from '@shared/types';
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
import * as Deco from '@/lib/deco';
import { CharacterArt, type Mood, type Posture } from '@/components/CharacterArt';

// ─── le monde ───
// Deux étages dans le même repère (W × D) : le rez-de-chaussée, où l'on travaille (une salle par domaine), et le
// 1er étage, où l'on fait sa pause (café, sieste, détente, bibliothèque, salon, jeux, terrasse). L'escalier relie
// les deux, au même endroit à chaque étage.
const W = 48, D = 22;
const UP_X0 = 12;
export type Floor = 0 | 1;
const TERRASSE = { x: UP_X0, y: 22, w: 48 - UP_X0, d: 7 }; // le jardin, sur toute la longueur de l'étage
const CORRIDOR = 9.1;
const DOOR_X = 41.1; // l'allée de la salle de jeux, qui mène à la porte de la terrasse
const LANE_JEUX = 15, LANE_TERRASSE = 23.2;
/** L'étage ne couvre pas tout : il commence en x = UP_X (à gauche, le toit du rez-de-chaussée). */
const UP_X = UP_X0;
/** L'escalier : ses marches (x 12.2 → 15.4, juste sous l'allée), et le point de l'allée où l'on monte ou descend. */
const STAIRS = { x: 12.2, y: 9.75, w: 3.2, d: 1.15 };
const STAIRS_FOOT: Pt = { x: 15.8, y: CORRIDOR };

interface Room { label: string; color: string; x: number; y: number; w: number; d: number; labelAt: Pt }
const ROOMS: Record<Floor, Room[]> = {
  0: [
    { label: 'LOISIRS', color: '#a855f7', x: 0, y: 0, w: 7, d: 8.5, labelAt: { x: 0.5, y: 8.1 } },
    { label: 'SALLE VIDÉO', color: '#f4a261', x: 7, y: 0, w: 21, d: 8.5, labelAt: { x: 7.5, y: 8.1 } },
    { label: 'ACCUEIL', color: '#398fba', x: 28, y: 0, w: 6, d: 8.5, labelAt: { x: 28.4, y: 8.1 } },
    { label: 'SALLE DE RÉUNION', color: '#a78bfa', x: 34, y: 0, w: 14, d: 8.5, labelAt: { x: 34.4, y: 8.1 } },
    { label: 'LA MAISON', color: '#f48fb1', x: 0, y: 9.7, w: 11, d: 12.3, labelAt: { x: 0.5, y: 21.6 } },
    { label: 'PROJETS', color: '#34d399', x: 11, y: 9.7, w: 6.5, d: 12.3, labelAt: { x: 11.4, y: 21.6 } },
    { label: 'BUSINESS', color: '#e9c46a', x: 17.5, y: 9.7, w: 8, d: 12.3, labelAt: { x: 17.9, y: 21.6 } },
    { label: 'TECH & SERVEURS', color: '#7bd88f', x: 25.5, y: 9.7, w: 22.5, d: 12.3, labelAt: { x: 25.9, y: 21.6 } },
  ],
  1: [
    { label: 'COIN CAFÉ', color: '#c08457', x: 12, y: 0, w: 10, d: 8.5, labelAt: { x: 12.4, y: 8.1 } },
    { label: 'COIN SIESTE', color: '#93c5fd', x: 22, y: 0, w: 12, d: 8.5, labelAt: { x: 22.4, y: 8.1 } },
    { label: 'ESPACE DÉTENTE', color: '#2dd4bf', x: 34, y: 0, w: 14, d: 8.5, labelAt: { x: 34.4, y: 8.1 } },
    { label: 'BIBLIOTHÈQUE', color: '#a78bfa', x: 12, y: 9.7, w: 10, d: 12.3, labelAt: { x: 12.4, y: 21.6 } },
    { label: 'SALON TÉLÉ', color: '#f48fb1', x: 22, y: 9.7, w: 12, d: 12.3, labelAt: { x: 22.4, y: 21.6 } },
    { label: 'SALLE DE JEUX', color: '#f472b6', x: 34, y: 9.7, w: 14, d: 12.3, labelAt: { x: 34.4, y: 21.6 } },
  ],
};

/**
 * Une place : où l'on s'assoit (ou se tient), à quel étage, et le chemin pour y aller depuis l'allée centrale (`cx` :
 * où on la quitte, `path` : les points jusqu'au siège, siège compris). Bureaux, postes, coins de pause, jeux.
 */
export interface Place { id: string; seat: Pt; cx: number; path: Pt[]; posture: Posture; flip?: boolean; zone: string; floor: Floor; nap?: boolean; home?: boolean }

// flex office : des bureaux par domaine, au rez-de-chaussée, pris par qui travaille (le sien d'abord s'il est libre,
// sinon un bureau de réserve de son domaine, sinon un autre). Les bureaux « -a », « -b »… n'ont pas de titulaire.
const FLEX: { id: string; desk: Pt; screen: string; salle: TeamId }[] = [
  { id: 'scenariste', desk: { x: 8.4, y: 2.2 }, screen: '#f0782f', salle: 'video' },
  { id: 'redacteur', desk: { x: 13.1, y: 2.2 }, screen: '#e9c46a', salle: 'video' },
  { id: 'referenceur', desk: { x: 17.8, y: 2.2 }, screen: '#f48fb1', salle: 'video' },
  { id: 'miniatures', desk: { x: 22.5, y: 2.2 }, screen: '#c792ea', salle: 'video' },
  { id: 'montage', desk: { x: 8.4, y: 5.9 }, screen: '#38bdf8', salle: 'video' },
  { id: 'animations', desk: { x: 13.1, y: 5.9 }, screen: '#7bd88f', salle: 'video' },
  { id: 'diffuseur', desk: { x: 17.8, y: 5.9 }, screen: '#f0782f', salle: 'video' },
  { id: 'video-c', desk: { x: 22.5, y: 5.9 }, screen: '#f5b14c', salle: 'video' },
  { id: 'chef-video', desk: { x: 26.0, y: 4.05 }, screen: '#f0782f', salle: 'video' }, // en tête de la salle, face à son équipe
  { id: 'video-a', desk: { x: 26.0, y: 1.25 }, screen: '#38bdf8', salle: 'video' },
  { id: 'video-b', desk: { x: 26.0, y: 6.85 }, screen: '#c792ea', salle: 'video' },
  { id: 'videothecaire', desk: { x: 0.9, y: 3.0 }, screen: '#e5a00d', salle: 'loisirs' },
  { id: 'chef-loisirs', desk: { x: 3.9, y: 3.0 }, screen: '#a855f7', salle: 'loisirs' },
  { id: 'eclaireur', desk: { x: 0.9, y: 6.0 }, screen: '#f472b6', salle: 'loisirs' },
  { id: 'voyagiste', desk: { x: 3.9, y: 6.0 }, screen: '#0e7490', salle: 'loisirs' },
  { id: 'domotique', desk: { x: 2.2, y: 12.0 }, screen: '#ffd166', salle: 'maison' },
  { id: 'intendant', desk: { x: 5.6, y: 12.0 }, screen: '#b39ddb', salle: 'maison' },
  { id: 'ayko', desk: { x: 8.4, y: 12.0 }, screen: '#5fd4ff', salle: 'maison' },
  { id: 'coach', desk: { x: 5.6, y: 15.6 }, screen: '#34d399', salle: 'maison' },
  { id: 'maison-a', desk: { x: 8.4, y: 15.6 }, screen: '#f48fb1', salle: 'maison' },
  { id: 'chef-projet', desk: { x: 12.3, y: 13.0 }, screen: '#7bd88f', salle: 'projets' },
  { id: 'ameliorateur', desk: { x: 12.3, y: 16.4 }, screen: '#38bdf8', salle: 'projets' },
  { id: 'projets-a', desk: { x: 12.3, y: 19.8 }, screen: '#34d399', salle: 'projets' },
  { id: 'contrats', desk: { x: 18.7, y: 11.8 }, screen: '#f4f6fb', salle: 'business' },
  { id: 'secretaire', desk: { x: 22.2, y: 11.8 }, screen: '#5fd4ff', salle: 'business' },
  { id: 'comptable', desk: { x: 18.7, y: 15.2 }, screen: '#e9c46a', salle: 'business' },
  { id: 'chef-business', desk: { x: 22.2, y: 15.2 }, screen: '#e9c46a', salle: 'business' },
  { id: 'analyste', desk: { x: 18.7, y: 18.6 }, screen: '#93c5fd', salle: 'business' },
  { id: 'journaliste', desk: { x: 22.2, y: 18.6 }, screen: '#f5b14c', salle: 'business' },
  { id: 'infra-a', desk: { x: 26.4, y: 11.4 }, screen: '#7bd88f', salle: 'infra' },
  { id: 'deploiement', desk: { x: 29.6, y: 11.4 }, screen: '#38bdf8', salle: 'infra' },
  { id: 'infra-c', desk: { x: 32.8, y: 11.4 }, screen: '#a5b4fc', salle: 'infra' },
  { id: 'archiviste', desk: { x: 26.4, y: 14.8 }, screen: '#c792ea', salle: 'infra' },
  { id: 'developpeur', desk: { x: 29.6, y: 14.8 }, screen: '#a5b4fc', salle: 'infra' },
  { id: 'chef-tech', desk: { x: 32.8, y: 14.8 }, screen: '#7bd88f', salle: 'infra' },
  { id: 'infra-b', desk: { x: 26.4, y: 18.2 }, screen: '#93c5fd', salle: 'infra' },
  { id: 'mecano', desk: { x: 29.6, y: 18.2 }, screen: '#ef4444', salle: 'infra' },
  { id: 'infra-d', desk: { x: 32.8, y: 18.2 }, screen: '#38bdf8', salle: 'infra' },
];
const salleOf = (a: Agent): TeamId => FLEX.find((f) => f.id === a.id)?.salle ?? a.team ?? 'infra';

const deskPlace = (id: string, d: Pt, zone: string): Place => {
  const seat = { x: d.x + 0.6, y: d.y - 0.55 }, exit = { x: d.x - 0.45, y: d.y - 0.55 };
  return { id, seat, cx: exit.x, path: [exit, seat], posture: 'sit', zone, floor: 0 };
};
/** Le Journaliste : c'est lui qui tient la réunion des chefs, chaque matin. */
const JOURNALISTE_ID = 'journaliste';
/** Toujours en service, donc toujours à leur poste : Ayko (la voix de la maison) et le studio son qui l'écoute et le fait parler. */
const ALWAYS_ON = new Set(['ayko', 'transcripteur', 'interprete']);
const post = (id: string, sx: number, sy: number, ex: number, ey: number, zone: string, flip?: boolean): Place =>
  ({ id, seat: { x: sx, y: sy }, cx: ex, path: [{ x: ex, y: ey }, { x: sx, y: sy }], posture: 'sit', zone, flip, floor: 0 });
/** Un coin (de pause, de jeu, de réunion) : on y va par `via` (depuis l'allée), puis on s'y pose. */
const spot = (id: string, x: number, y: number, o: { posture?: Posture; flip?: boolean; via?: Pt[]; zone: string; nap?: boolean; home?: boolean; floor?: Floor }): Place => {
  const via = o.via ?? [];
  return { id, seat: { x, y }, cx: via[0]?.x ?? x, path: [...via, { x, y }], posture: o.posture ?? 'sit', flip: o.flip, zone: o.zone, nap: o.nap, home: o.home ?? true, floor: o.floor ?? 1 };
};
const jeux = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_JEUX }, { x, y: LANE_JEUX }, ...more];
const terrasse = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_TERRASSE }, { x, y: LANE_TERRASSE }, ...more];
/** Le pied de l'escalier, à chaque étage. */
const stairsAt = (floor: Floor): Place => ({ id: `escalier-${floor}`, seat: STAIRS_FOOT, cx: STAIRS_FOOT.x, path: [STAIRS_FOOT], posture: 'stand', zone: 'escalier', floor, home: false });

const PLACE_LIST: Place[] = [
  ...FLEX.map((f) => deskPlace(f.id, f.desk, f.salle)),
  // les postes à part : l'accueil, la cuisine, le studio son du coin tech
  post('standard', 31.2, 2.3, 28.4, 2.3, 'accueil'),
  post('cuisinier', 1.7, 18.4, 1.45, 18.4, 'maison'),
  post('transcripteur', 41.7, 16.95, 40.6, 16.95, 'infra'),
  post('interprete', 43.9, 16.95, 40.6, 16.95, 'infra'),
  // réunion (rez-de-chaussée) : six chaises de chaque côté ; celles du fond se rejoignent en contournant la table
  ...[37.6, 38.8, 40.0, 41.2, 42.4, 43.6].flatMap((x, i) => [
    spot(`reunion-${i}-a`, x, 1.65, { via: [{ x: 35.9, y: 1.65 }], zone: 'reunion', home: false, floor: 0 }),
    spot(`reunion-${i}-b`, x, 5.35, { zone: 'reunion', home: false, floor: 0 }),
  ]),
  // ── 1er étage ──
  // coin café : le comptoir (on y va debout), le canapé
  ...[{ x: 14.8, y: 2.9 }, { x: 16.1, y: 2.3 }, { x: 13.4, y: 2.2 }, { x: 16.6, y: 4.0 }].map((p, i) =>
    spot(`cafe-${i}`, p.x, p.y, { posture: 'stand', via: [{ x: 12.6, y: p.y }], zone: 'cafe', home: false })),
  ...[3.0, 3.7, 4.4].map((y, i) => spot(`cafe-canape-${i}`, 18.3, y, { flip: true, via: [{ x: 17.2, y: 6.4 }, { x: 17.2, y }], zone: 'cafe' })),
  spot('cafe-fauteuil', 14.65, 4.7, { via: [{ x: 13.6, y: 6.4 }], zone: 'cafe' }),
  // coin sieste : les transats (pour les endormis), les poufs
  ...[23.0, 24.3, 25.6, 26.9].map((x, i) => spot(`sieste-${i}`, x + 0.35, 2.1, { zone: 'sieste', nap: true })),
  spot('sieste-pouf-1', 29.6, 3.2, { zone: 'sieste' }), spot('sieste-pouf-2', 31.2, 4.3, { zone: 'sieste', flip: true }),
  spot('sieste-pouf-3', 30.2, 6.4, { zone: 'sieste' }),
  // espace détente : bornes d'arcade, canapé devant la télé, poufs, fauteuils près des fenêtres
  ...[35.45, 36.75, 38.05].map((x, i) => spot(`arcade-${i}`, x, 1.55, { posture: 'stand', zone: 'detente' })),
  ...[2.95, 3.65, 4.35].map((y, i) => spot(`canape-tele-${i}`, 43.1, y, { flip: true, via: [{ x: 41.8, y: 6.4 }, { x: 41.8, y }], zone: 'detente' })),
  spot('pouf-1', 39.4, 6.8, { zone: 'detente' }), spot('pouf-2', 40.8, 7.4, { zone: 'detente', flip: true }),
  spot('fauteuil-1', 45.65, 6.2, { zone: 'detente' }), spot('fauteuil-2', 47.05, 6.2, { zone: 'detente', flip: true }),
  spot('pouf-3', 45.4, 2.6, { via: [{ x: 44.6, y: 4.5 }], zone: 'detente' }), spot('pouf-4', 46.8, 3.4, { via: [{ x: 44.6, y: 4.5 }], zone: 'detente', flip: true }),
  // bibliothèque : fauteuils de lecture, poufs
  spot('biblio-1', 13.45, 13.8, { via: [{ x: 16.0, y: 13.8 }], zone: 'biblio' }), spot('biblio-2', 13.45, 16.0, { via: [{ x: 16.0, y: 16.0 }], zone: 'biblio' }),
  spot('biblio-3', 19.5, 19.4, { via: [{ x: 21.3, y: 19.4 }], zone: 'biblio', flip: true }), spot('biblio-4', 20.9, 18.4, { via: [{ x: 21.3, y: 18.4 }], zone: 'biblio', flip: true }),
  spot('biblio-5', 13.45, 19.8, { via: [{ x: 16.0, y: 19.8 }], zone: 'biblio' }),
  // salon télé : le canapé face à la télé, deux fauteuils
  ...[15.65, 16.35, 17.05].map((y, i) => spot(`salon-tele-${i}`, 27.9, y, { flip: true, via: [{ x: 26.9, y }], zone: 'salon' })),
  spot('salon-fauteuil-1', 31.45, 12.5, { via: [{ x: 30.4, y: 12.5 }], zone: 'salon' }), spot('salon-fauteuil-2', 31.45, 19.8, { via: [{ x: 30.4, y: 19.8 }], zone: 'salon' }),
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
  spot('jardin-transat-1', 19.95, 25.0, { via: terrasse(19.95), zone: 'terrasse', nap: true }), spot('jardin-transat-2', 21.15, 25.0, { via: terrasse(21.15), zone: 'terrasse', nap: true }),
  spot('jardin-table-1', 25.7, 25.0, { via: terrasse(25.7), zone: 'terrasse' }), spot('jardin-table-2', 27.1, 25.0, { via: terrasse(27.1), zone: 'terrasse', flip: true }),
  spot('jardin-table-3', 29.9, 24.6, { via: terrasse(29.9), zone: 'terrasse' }), spot('jardin-table-4', 31.3, 24.6, { via: terrasse(31.3), zone: 'terrasse', flip: true }),
  spot('jardin-mare', 15.4, 25.2, { posture: 'stand', via: terrasse(15.4), zone: 'terrasse' }),
  spot('hamac', 44.6, 27.6, { via: terrasse(DOOR_X, { x: DOOR_X, y: 26.6 }, { x: 44.6, y: 26.6 }), zone: 'terrasse', nap: true }),
  // les jeux (pas des places où l'on reste) : ping-pong, babyfoot, aquarium
  spot('pingpong-g', 34.9, 11.95, { posture: 'stand', zone: 'jeux', home: false }),
  spot('pingpong-d', 38.6, 11.95, { posture: 'stand', zone: 'jeux', flip: true, home: false }),
  spot('babyfoot-h', 42.75, 10.6, { posture: 'stand', zone: 'jeux', home: false }),
  spot('babyfoot-b', 42.75, 12.7, { posture: 'stand', zone: 'jeux', flip: true, via: [{ x: 44.1, y: 12.7 }], home: false }),
  spot('aquarium', 46.3, 11.6, { posture: 'stand', zone: 'jeux', via: [{ x: 44.8, y: 11.6 }], home: false }),
];
const PLACES: Record<string, Place> = Object.fromEntries([...PLACE_LIST, stairsAt(0), stairsAt(1)].map((p) => [p.id, p]));
const HOMES = PLACE_LIST.filter((p) => p.home && p.floor === 1);

/**
 * L'escalier. Au rez-de-chaussée : un escalier en bois qui monte vers la gauche et file dans le plafond, garde-corps en
 * verre et main courante. À l'étage : la trémie, ses marches qui descendent, et une rambarde vitrée autour.
 */
function stairs(floor: Floor): Item[] {
  const { x, y, w, d } = STAIRS, n = 8, sw = w / n, rise = 0.24;
  const wood = '#b77a47', tread = '#d9a066', glassC = '#bfe3ff';
  if (floor === 0) {
    const top = n * rise;
    const slope = (dy: number, dz: number) => [P(x + w, dy, rise + dz), P(x, dy, top + dz)] as const;
    const [a0, a1] = slope(y + d, 0.05), [b0, b1] = slope(y + d, 0.95);
    return [{
      key: 'escalier-0', depth: x + w / 2 + y + d / 2 - 0.4,
      node: (
        <g>
          {/* le mur qui monte avec l'escalier jusqu'au plafond */}
          {boxFaces({ x: x - 0.18, y: y - 0.05, w: 0.18, d: d + 0.1, h: 3, color: '#e9e2d6' })}
          {Array.from({ length: n }, (_, i) => <g key={i}>{boxFaces({ x: x + w - (i + 1) * sw, y, w: sw + 0.01, d, h: rise * (i + 1), color: wood, top: tread })}</g>)}
          {/* nez de marche, plus clair */}
          {Array.from({ length: n }, (_, i) => <line key={`n${i}`} x1={P(x + w - i * sw, y, rise * (i + 1))[0]} y1={P(x + w - i * sw, y, rise * (i + 1))[1]} x2={P(x + w - i * sw, y + d, rise * (i + 1))[0]} y2={P(x + w - i * sw, y + d, rise * (i + 1))[1]} stroke="#f3d3a8" strokeWidth="1.2" />)}
          {/* garde-corps vitré et main courante */}
          <polygon points={[a0, a1, b1, b0].map(([u, v]) => `${u.toFixed(1)},${v.toFixed(1)}`).join(' ')} style={{ fill: glassC, opacity: 0.35 }} />
          <line x1={b0[0]} y1={b0[1]} x2={b1[0]} y2={b1[1]} stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" />
          {[0, 0.5, 1].map((k) => { const px = x + w - k * w, pz = rise + k * (top - rise); return <line key={k} x1={P(px, y + d, pz)[0]} y1={P(px, y + d, pz)[1]} x2={P(px, y + d, pz + 0.95)[0]} y2={P(px, y + d, pz + 0.95)[1]} stroke="#64748b" strokeWidth="2" />; })}
          {/* le panneau, au pied */}
          {boxFaces({ x: x + w + 0.25, y: y + d - 0.1, w: 0.06, d: 0.06, h: 1.1, color: '#475569' })}
          <rect transform={wallMatrix(x + w + 0.05, y + d - 0.1, 1.45)} width={1.6 * T} height={0.42 * T} rx="4" fill="#0f766e" />
          <text transform={wallMatrix(x + w + 0.12, y + d - 0.1, 1.17)} fontSize="8.5" fontWeight="700" fill="white">↑ 1er étage</text>
        </g>
      ),
    }];
  }
  const clip = 'tremie-clip';
  const rail = (spec: { x: number; y: number; w: number; d: number }) => boxFaces({ ...spec, h: 0.9, color: glassC, top: '#94a3b8', opacity: 0.45 });
  return [{
    key: 'escalier-1', depth: x + w / 2 + y + d / 2 + 0.2,
    node: (
      <g>
        <defs><clipPath id={clip}><polygon points={flat(x, y, w, d, 0)} /></clipPath></defs>
        <polygon points={flat(x - 0.08, y - 0.08, w + 0.16, d + 0.16, 0.004)} style={{ fill: '#8a6a4a' }} />
        <polygon points={flat(x, y, w, d, 0.005)} style={{ fill: '#2b2420' }} />
        {/* les marches qui descendent, vues par la trémie */}
        <g clipPath={`url(#${clip})`}>
          {Array.from({ length: n }, (_, i) => <g key={i}>{boxFaces({ x: x + i * sw, y, w: sw + 0.01, d, h: 0.06, z: -(i + 1) * rise, color: wood, top: i % 2 ? tread : '#c98f5a' })}</g>)}
        </g>
        {rail({ x, y: y - 0.05, w, d: 0.05 })}
        {rail({ x: x - 0.05, y, w: 0.05, d })}
        {rail({ x, y: y + d, w, d: 0.05 })}
        <rect transform={wallMatrix(x + w + 0.05, y + d - 0.1, 1.45)} width={2.3 * T} height={0.42 * T} rx="4" fill="#0f766e" />
        <text transform={wallMatrix(x + w + 0.12, y + d - 0.1, 1.17)} fontSize="8.5" fontWeight="700" fill="white">↓ Rez-de-chaussée</text>
        {boxFaces({ x: x + w + 0.25, y: y + d - 0.1, w: 0.06, d: 0.06, h: 1.1, color: '#475569' })}
      </g>
    ),
  }];
}

/** Le tableau des tâches du coin Projets : des post-it en trois colonnes. */
function kanban(x: number, y: number): Item[] {
  const cols = ['#fde68a', '#93c5fd', '#86efac'];
  return [{
    key: 'kanban', depth: x + y + 0.3,
    node: (
      <g>
        {boxFaces({ x, y, w: 0.12, d: 2.6, h: 1.7, z: 0.35, color: '#f8fafc', top: '#e2e8f0' })}
        {boxFaces({ x: x + 0.02, y: y + 0.2, w: 0.06, d: 0.06, h: 0.35, color: '#64748b' })}{boxFaces({ x: x + 0.02, y: y + 2.34, w: 0.06, d: 0.06, h: 0.35, color: '#64748b' })}
        {cols.map((c, i) => [0, 1, 2].map((j) => (j + i) % 3 !== 2 && (
          <polygon key={`${i}-${j}`} points={[P(x + 0.125, y + 0.25 + i * 0.8, 1.75 - j * 0.42), P(x + 0.125, y + 0.85 + i * 0.8, 1.75 - j * 0.42), P(x + 0.125, y + 0.85 + i * 0.8, 1.45 - j * 0.42), P(x + 0.125, y + 0.25 + i * 0.8, 1.45 - j * 0.42)].map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')} style={{ fill: c }} />
        )))}
      </g>
    ),
  }];
}

function decor0(): Item[] {
  const items: Item[] = [];
  const add = (list: Item[]) => items.push(...list);
  // les bureaux du flex office, et leurs chaises
  for (const f of FLEX) { add(F.desk(f.desk.x, f.desk.y, 1.8, 0.9, f.screen)); add(F.chair(PLACES[f.id]!.seat.x, PLACES[f.id]!.seat.y)); }
  // loisirs : films et jeux sur l'étagère, la télé et sa console
  add(F.bookshelf(0.4, 0.3, 3.2)); add(F.tv(3.9, 0.3)); add(F.plant(6.4, 7.6, 0.9));
  add(F.plant(7.3, 0.4, 0.9));
  // accueil : comptoir, logo au mur
  items.push({
    key: 'counter', depth: 31 + 3.5,
    node: <g>{boxFaces({ x: 29.2, y: 3, w: 3.8, d: 0.8, h: 1.05, color: '#e9eef5', top: '#ffffff' })}<polygon points={flat(29.2, 3.65, 3.8, 0.15, 1.051)} style={{ fill: '#398fba' }} />{boxFaces({ x: 29.2, y: 3.62, w: 3.8, d: 0.18, h: 0.9, color: '#398fba' })}</g>,
  });
  add(F.chair(31.2, 2.3)); add(F.plant(33.3, 0.4, 1.2)); add(F.armchair(29.3, 6.3, '#398fba')); add(F.armchair(31, 6.3, '#398fba'));
  // réunion : la grande table, l'écran au mur
  add(F.meetingTable(36.8, 2.2, 7.2, 2.6));
  PLACE_LIST.filter((p) => p.zone === 'reunion').forEach((m) => add(F.chair(m.seat.x, m.seat.y, '#5b4d8a', m.seat.y > 3 ? 'y-' : 'y+')));
  add(F.plant(34.4, 7.4, 1.1)); add(F.plant(47.4, 0.4, 1.1)); add(F.floorLamp(46.9, 7.4));
  // maison : cuisine, le coin du Chef maison
  add(F.kitchen(0, 15.2, 5.2)); add(F.stool(1.7, 18.4)); add(F.rug(4.6, 18.4, 5.6, 3.0, '#f6c7d6')); add(F.armchair(5.2, 19.0, '#f4a261')); add(F.armchair(7.4, 19.0, '#8e7cc3'));
  add(F.plant(10.2, 10.2, 1.2)); add(F.plant(0.3, 21.3, 1)); add(F.floorLamp(9.8, 20.8)); add(F.mic(9.6, 10.6));
  // projets : le tableau des tâches
  add(kanban(16.7, 15.0)); add(F.plant(16.9, 21.1, 1));
  // business : un fauteuil, des plantes
  add(F.plant(24.9, 10.2, 0.9));
  // tech & serveurs : la rangée de baies, le studio son (transcription, voix), des plantes
  [35.7, 37.0, 38.3].forEach((x, i) => add(F.rack(x, 20.6, i)));
  add(F.glass(39.95, 15.0, 0.1, 5.4)); add(F.booth(44.4, 19.2, 3.2, 2.4)); add(F.mic(46.2, 20.2)); add(F.mixingDesk(41.0, 17.5, 4));
  add(F.chair(41.7, 16.95, '#4c1d95')); add(F.chair(43.9, 16.95, '#4c1d95')); add(F.rug(40.6, 15.6, 7.0, 3.0, '#5b4d8a'));
  add(F.plant(47.4, 10.4, 1.1)); [41.0, 42.3, 43.6, 44.9].forEach((x, i) => add(F.rack(x, 10.3, i + 3))); add(F.armchair(36.4, 15.2, '#7bd88f')); add(F.floorLamp(37.9, 14.6));
  add(Deco.loisirs()); add(Deco.maison()); add(Deco.projets()); add(Deco.business()); add(Deco.tech()); add(Deco.reunion()); add(Deco.video());
  add(stairs(0));
  // parois vitrées basses (aucune ne coupe l'allée centrale)
  add(F.glass(6.95, 0.3, 0.1, 3)); add(F.glass(27.95, 0.3, 0.1, 0.8)); add(F.glass(33.95, 0.3, 0.1, 3));
  add(F.glass(10.95, 10.4, 0.1, 4)); add(F.glass(17.45, 10.4, 0.1, 4)); add(F.glass(25.45, 10.4, 0.1, 4));
  return items;
}

function decor1(): Item[] {
  const items: Item[] = [];
  const add = (list: Item[]) => items.push(...list);
  // coin café : comptoir, mange-debout, fauteuil et canapé
  add(F.coffeeBar(13.1, 0.6, 3)); add(F.highTable(15.3, 2.6)); add(F.bistroTable(15.7, 4.9)); add(F.armchair(14.2, 4.4, '#34d399'));
  add(F.sofa(17.8, 2.4, 2.4, '#c08457', 'droite')); add(F.plant(21.3, 0.4, 1.1)); add(F.plant(12.4, 7.4, 1)); add(F.rug(13.6, 5.6, 4.0, 2.4, '#e7c9a9'));
  // coin sieste : transats, poufs, tapis, lumière douce
  add(Dt.neon(26.2, -0.3, 2.75, 'ZZZ', '#93c5fd'));
  [['#93c5fd', 23.0], ['#c4b5fd', 24.3], ['#a5f3fc', 25.6], ['#bfdbfe', 26.9]].forEach(([c, x]) => add(Dt.deckchair(x as number, 1.0, c as string)));
  add(F.rug(28.8, 2.4, 4.6, 4.6, '#dbeafe')); add(Dt.beanbag(29.6, 3.2, '#93c5fd')); add(Dt.beanbag(31.2, 4.3, '#c4b5fd')); add(Dt.beanbag(30.2, 6.4, '#a5f3fc'));
  add(F.plant(33.3, 0.4, 1.2)); add(F.plant(22.5, 7.4, 1)); add(F.floorLamp(32.9, 7.2));
  // espace détente : enseigne au néon, bornes d'arcade, télé et canapé, poufs, coin lecture près des fenêtres
  add(Dt.neon(39.3, -0.3, 2.75, 'DÉTENTE', '#2dd4bf'));
  add(Dt.arcade(35.0, 0.3, '#f472b6')); add(Dt.arcade(36.3, 0.3, '#38bdf8')); add(Dt.arcade(37.6, 0.3, '#facc15'));
  add(F.rug(39.0, 1.9, 4.9, 3.6, '#5eead4')); add(F.tvSide(39.2, 2.4)); add(F.sofa(42.6, 2.3, 2.7, '#14b8a6', 'droite'));
  add(Dt.lowTable(40.6, 3.1, 0.9, 1.2));
  add(Dt.beanbag(39.4, 6.8, '#f472b6')); add(Dt.beanbag(40.8, 7.4, '#facc15'));
  add(F.armchair(45.2, 5.9, '#2dd4bf')); add(F.armchair(46.6, 5.9, '#2dd4bf'));
  add(F.bookshelf(44.8, 0.3, 2.6)); add(Dt.beanbag(45.4, 2.6, '#a78bfa')); add(Dt.beanbag(46.8, 3.4, '#38bdf8'));
  add(F.plant(47.3, 0.4, 1.2)); add(F.plant(34.3, 7.4, 1)); add(F.floorLamp(44.3, 7.6));
  // bibliothèque : rayonnages, fauteuils de lecture, poufs
  add(F.bookshelf(16.6, 11.6, 3.0)); add(F.bookshelf(16.6, 14.9, 3.0)); add(F.bookshelf(18.4, 21.2, 3.0));
  [13.8, 16.0, 19.8].forEach((y) => add(F.armchair(13.0, y - 0.3, '#a78bfa')));
  add(F.rug(18.6, 17.4, 3.2, 3.0, '#ddd6fe')); add(Dt.beanbag(19.5, 19.4, '#f472b6')); add(Dt.beanbag(20.9, 18.4, '#fbbf24'));
  add(F.floorLamp(14.6, 17.9)); add(F.plant(21.4, 10.4, 1)); add(F.plant(12.4, 21.2, 1.1));
  // salon télé : la télé contre la vitre, le canapé, la table basse, deux fauteuils
  add(F.rug(24.2, 14.4, 6.0, 4.0, '#fbcfe8')); add(F.tvSide(24.6, 15.0)); add(F.sofa(27.4, 15.0, 2.6, '#8e7cc3', 'droite'));
  add(Dt.lowTable(25.9, 15.6, 0.9, 1.4)); add(F.armchair(31.0, 12.2, '#f4a261')); add(F.armchair(31.0, 19.5, '#f4a261'));
  add(F.plant(33.4, 21.1, 1)); add(F.plant(22.5, 21.1, 1.1)); add(F.floorLamp(29.6, 20.9)); add(Dt.aquarium(28.3, 10.3, 2.6, 0.6));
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
  add(Dt.fence(12.2, 28.95, 35.7, 'x')); add(Dt.fence(47.95, 22.2, 6.8, 'y')); add(Dt.fence(12.05, 22.2, 6.8, 'y'));
  // le jardin, côté gauche : la mare et ses transats, une table sous un parasol, des massifs, des arbres
  add(Dt.deckchair(19.6, 23.9, '#fb7185')); add(Dt.deckchair(20.8, 23.9, '#a78bfa'));
  add(Dt.parasol(26.4, 25.0, '#22c55e')); add(F.stool(25.7, 25.0)); add(F.stool(27.1, 25.0));
  add(Dt.parasol(30.6, 24.6, '#f43f5e')); add(F.stool(29.9, 24.6)); add(F.stool(31.3, 24.6));
  [[14.6, 28.2, 1.3], [22.4, 28.3, 1.1], [29.0, 28.4, 1.3], [33.0, 28.2, 1.0], [12.9, 24.6, 0.9]].forEach(([x, y, s]) => add(Dt.tree(x!, y!, s)));
  [[16.0, 28.6], [19.2, 28.5], [25.0, 28.6], [31.2, 28.6], [21.6, 26.4, 0.8], [13.4, 26.8, 0.8]].forEach(([x, y, s]) => add(Dt.bush(x!, y!, s ?? 1)));
  add(flowers(23.2, 26.9, 2.6)); add(flowers(33.6, 26.6, 1.8)); add(flowers(13.4, 22.3, 2.4)); add(flowers(27.0, 22.3, 2.4));
  add(Deco.etage());
  add(stairs(1));
  // parois vitrées basses (aucune ne coupe l'allée centrale ni la porte de la terrasse)
  add(F.glass(21.95, 0.3, 0.1, 3)); add(F.glass(33.95, 0.3, 0.1, 3));
  add(F.glass(21.95, 11.2, 0.1, 3.6)); add(F.glass(33.95, 11.2, 0.1, 4)); add(F.glass(12.3, 21.95, 28.2, 0.1)); add(F.glass(41.7, 21.95, 6.0, 0.1));
  return items;
}

/** Un massif de fleurs : terre et fleurs de toutes les couleurs. */
function flowers(x: number, y: number, w: number): Item[] {
  const colors = ['#f43f5e', '#facc15', '#a78bfa', '#fb923c', '#f472b6', '#ffffff'];
  return [{
    key: `fleurs-${x}-${y}`, depth: x + w / 2 + y + 0.3,
    node: (
      <g>
        {boxFaces({ x, y, w, d: 0.6, h: 0.18, color: '#7c4a2d', top: '#5b3a22' })}
        {Array.from({ length: Math.round(w * 4) }, (_, i) => { const [u, v] = P(x + 0.15 + i * 0.25, y + 0.15 + (i % 2) * 0.3, 0.32); return <circle key={i} cx={u} cy={v} r="2.6" style={{ fill: colors[i % colors.length] }} />; })}
      </g>
    ),
  }];
}

/** Le sol, les pièces, l'allée, les murs, les fenêtres : `x0` est le bord gauche de l'étage. */
const Shell = memo(function Shell({ floor }: { floor: Floor }) {
  const T0 = TERRASSE, x0 = floor === 0 ? 0 : UP_X, w = W - x0;
  const windows = floor === 0 ? [[9, 3.4], [13.7, 3.4], [23.1, 3.4], [44.6, 3.0]] : [[13.6, 3.4], [23.4, 3.6], [28.6, 3.6], [43.6, 3.6]];
  return (
    <g>
      {floor === 1 && (
        <>
          {/* le jardin, tout du long : pelouse, le deck en bois devant la porte, un chemin de dalles, la mare */}
          {boxFaces({ x: T0.x, y: T0.y, w: T0.w, d: T0.d, h: 0.4, z: -0.42, color: '#7cb66a', top: '#9fd38a' })}
          {Array.from({ length: 14 }, (_, i) => <polygon key={`dalle-${i}`} points={flat(13.0 + i * 1.55, 22.85, 0.9, 0.7, 0.004)} style={{ fill: '#e7dcc6' }} />)}
          <polygon points={Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; const [u, v] = P(17.6 + Math.cos(a) * 2.3, 26.2 + Math.sin(a) * 1.25, 0.003); return `${u.toFixed(1)},${v.toFixed(1)}`; }).join(' ')} style={{ fill: '#60a5fa', stroke: '#c7b79a', strokeWidth: 3 }} />
          <polygon points={Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; const [u, v] = P(17.2 + Math.cos(a) * 0.9, 25.9 + Math.sin(a) * 0.45, 0.004); return `${u.toFixed(1)},${v.toFixed(1)}`; }).join(' ')} style={{ fill: '#93c5fd', opacity: 0.8 }} />
          <polygon points={flat(34.4, 22.3, 6.4, 4.5, 0.005)} style={{ fill: '#d6a86c' }} />
          {Array.from({ length: 9 }, (_, i) => <line key={i} x1={P(34.4, 22.3 + i * 0.5, 0.006)[0]} y1={P(34.4, 22.3 + i * 0.5, 0.006)[1]} x2={P(40.8, 22.3 + i * 0.5, 0.006)[0]} y2={P(40.8, 22.3 + i * 0.5, 0.006)[1]} stroke="#b9874f" strokeWidth="1" />)}
          <polygon points={flat(40.5, 22, 1.2, 1.4, 0.006)} style={{ fill: '#d9c9ab' }} />
          <FloorText x={12.5} y={28.6} size={11} fill="#3f6b33">JARDIN & TERRASSE</FloorText>
        </>
      )}
      {/* dalle */}
      {boxFaces({ x: x0, y: 0, w, d: D, h: 0.45, z: -0.45, color: '#e9dcc3', top: floor === 0 ? '#f3e9d6' : '#f6eee0' })}
      {/* parquet : lames */}
      {Array.from({ length: Math.floor(w / 1.5) }, (_, i) => (
        <line key={i} x1={P(x0 + i * 1.5, 0)[0]} y1={P(x0 + i * 1.5, 0)[1]} x2={P(x0 + i * 1.5, D)[0]} y2={P(x0 + i * 1.5, D)[1]} stroke="#e2d2b4" strokeWidth="1" />
      ))}
      {/* pièces */}
      {ROOMS[floor].map((r) => (
        <polygon key={r.label} points={flat(r.x + 0.2, r.y + 0.2, r.w - 0.4, r.d - 0.4, 0.003)}
          style={{ fill: `color-mix(in srgb, ${r.color} 14%, transparent)`, stroke: `color-mix(in srgb, ${r.color} 50%, transparent)`, strokeWidth: 1.6, strokeDasharray: '7 6' }} />
      ))}
      {/* allée centrale (et, à l'étage, l'allée de la salle de jeux jusqu'à la terrasse) */}
      <polygon points={flat(x0, CORRIDOR - 0.55, w, 1.1, 0.004)} style={{ fill: '#d9c9ab' }} />
      {floor === 1 && <polygon points={flat(DOOR_X - 0.45, CORRIDOR, 0.9, D - CORRIDOR, 0.004)} style={{ fill: '#e3d4b8' }} />}
      {ROOMS[floor].map((r) => <FloorText key={r.label} x={r.labelAt.x} y={r.labelAt.y} size={11} fill={`color-mix(in srgb, ${r.color} 75%, black)`}>{r.label}</FloorText>)}
      {/* murs du fond, plinthes */}
      {boxFaces({ x: x0 - 0.3, y: -0.3, w: 0.3, d: D + 0.3, h: 3, color: '#f4efe6' })}
      {boxFaces({ x: x0, y: -0.3, w, d: 0.3, h: 3, color: '#f4efe6' })}
      <polygon points={flat(x0, 0, w, 0.06, 0.006)} style={{ fill: '#cbb894' }} />
      {windows.map(([x, ww]) => (
        <g key={x}>
          {boxFaces({ x: x!, y: -0.32, w: ww!, d: 0.04, h: 1.3, z: 1.2, color: '#9fd8ff', top: '#9fd8ff' })}
          <line x1={P(x! + ww! / 2, -0.28, 1.2)[0]} y1={P(x! + ww! / 2, -0.28, 1.2)[1]} x2={P(x! + ww! / 2, -0.28, 2.5)[0]} y2={P(x! + ww! / 2, -0.28, 2.5)[1]} stroke="white" strokeWidth="2" />
        </g>
      ))}
      {floor === 0 ? (
        <>
          {/* logo AyLabs */}
          <rect transform={wallMatrix(29.1, -0.3, 2.65)} width={4 * T} height={1.55 * T} rx="6" fill="#ffffff" opacity="0.92" />
          <image href="/aylabs-logo.svg" transform={wallMatrix(29.35, -0.3, 2.45)} width={3.5 * T} height={1.32 * T} preserveAspectRatio="xMidYMid meet" />
          {/* les cadres de la maison (le reste du décor mural est dans lib/deco) */}
          {[12, 14.5].map((y, i) => <g key={y}>{boxFaces({ x: -0.32, y, w: 0.04, d: 1.6, h: 1.1, z: 1.3, color: i ? '#f4a261' : '#38bdf8', top: '#fff' })}</g>)}
        </>
      ) : (
        <>
          {[14, 18.5].map((y, i) => <g key={y}>{boxFaces({ x: UP_X - 0.32, y, w: 0.04, d: 1.6, h: 1.1, z: 1.3, color: i ? '#a78bfa' : '#f472b6', top: '#fff' })}</g>)}
        </>
      )}
    </g>
  );
});

// ─── la simulation ───
type Step =
  | { k: 'walk'; to: Pt; speed: number }
  | { k: 'settle'; place: string }
  | { k: 'talk'; ms: number; with: string; host?: string }
  | { k: 'chat'; ms: number }
  | { k: 'play'; ms: number }
  | { k: 'pause'; ms: number }
  | { k: 'floor'; to: Floor }
  | { k: 'vanish' };

/** Un personnage du labo : un agent, ou une de ses copies quand il travaille en plusieurs exemplaires (2 Animateurs).
 * `crew` : la copie est un équipier du Tech lead (un sous-agent « developpeur » ou « testeur »), reliée à son entrée. */
interface Ent { key: string; agent: Agent; copy: number; crew?: Crew }
/** Un équipier : son type, son numéro parmi ceux de ce type (« Testeur 2 »), la clé de son entrée dans /api/working. */
interface Crew { type: string; n: number; id: string }

/** La clé d'un équipier dans /api/working : stable tant qu'il travaille (heure de départ, type, tâche). */
export const crewId = (w: Pick<Working, 'crew' | 'since' | 'text'>) => `${w.crew}|${w.since}|${w.text}`;
const CREW_NAMES: Record<string, [string, string]> = { developpeur: ['Développeur', 'DEV'], testeur: ['Testeur', 'TEST'] };
/** « Développeur », « Testeur 2 » ; un type inconnu garde son nom (« Relecteur »). */
export function crewName(c: Pick<Crew, 'type' | 'n'>): string {
  const base = CREW_NAMES[c.type]?.[0] ?? (c.type.charAt(0).toUpperCase() + c.type.slice(1));
  return c.n > 1 ? `${base} ${c.n}` : base;
}
export const crewBadge = (type: string) => CREW_NAMES[type]?.[1] ?? type.slice(0, 4).toUpperCase();

/** État d'un personnage. Pendant une marche, il va de `from` (à t0) à `pos` (à t1) : sa position se calcule à chaque
 * image, jamais par une transition CSS, qui sauterait à l'arrivée chaque fois que le tri par profondeur le déplace.
 * `place` : où il est (ou va) ; `home` : son coin de pause quand il ne travaille pas ; `busy` : il travaille ;
 * `floor` : l'étage où on le voit ; `climbing` / `arrived` : il prend l'escalier, il vient d'arriver à l'étage. */
interface Runtime {
  /** à la réunion des chefs (le brief du Journaliste) */
  meeting?: boolean;
  pos: Pt; from: Pt; t0: number; t1: number; posture: Posture; mood: Mood; steps: Step[]; started: boolean; stepEnd?: number;
  with?: string; hostUntil?: number; flip: boolean; place?: string; home?: string; busy: boolean; born?: number; leaving?: number;
  floor: Floor; climbing?: number; arrived?: number;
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

/** Le trajet d'une place à une autre (`floor` : l'étage d'où l'on part), par l'escalier si elle est à l'autre étage. */
export function trip(from: Place | undefined, to: Place, speed: number, floor: Floor, here?: Pt): Step[] {
  if (floor === to.floor) return walks(route(from, to, here), speed);
  return [...walks(route(from, stairsAt(floor), here), speed), { k: 'floor', to: to.floor }, ...walks(route(stairsAt(to.floor), to), speed)];
}
/** Le trajet s'arrête à côté de la place (on vient parler à quelqu'un), pas sur sa chaise. */
function beside(steps: Step[], p: Pt): Step[] {
  let i = steps.length - 1;
  while (i >= 0 && steps[i]!.k !== 'walk') i--;
  return i < 0 ? steps : steps.map((s, j) => (j === i && s.k === 'walk' ? { ...s, to: p } : s));
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pick = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];

/**
 * Le labo vivant. Qui travaille (d'après le moteur : `demand`, le nombre de copies au travail par agent) court à un
 * bureau libre de son domaine, au rez-de-chaussée (flex office) ; qui ne travaille pas vit au 1er étage (café, sieste,
 * détente, bibliothèque, salon, jeux, terrasse) : on le voit prendre l'escalier. Avec `vie`, ceux qui sont en pause bougent : changent de coin, jouent au ping-pong ou au babyfoot,
 * vont au café, discutent. Une copie en plus (2 Animateurs) apparaît à côté de l'agent et file à son propre bureau.
 */
function useLab(agents: Agent[], vie: boolean, demand: Map<string, number>, loaded: boolean, meeting: Set<string> = new Set(), crews: Map<string, Working[]> = new Map()) {
  const key = agents.map((a) => a.id).join(',');
  const awake = (a: Agent) => exists(a.state);
  const rt = useRef<Record<string, Runtime>>({});
  const ents = useRef<Map<string, Ent>>(new Map());
  const taken = useRef<Map<string, string>>(new Map()); // place → personnage
  const want = useRef(demand); want.current = demand;
  const team = useRef(crews); team.current = crews;
  const meet = useRef(meeting); meet.current = meeting;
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
  const freeDesk = (a: Agent, copy: number, me?: string): Place | undefined => {
    // il vient de finir et n'est pas encore remonté : son bureau est toujours à lui
    const mine = me && rt.current[me]?.place, held = mine && PLACES[mine] && !PLACES[mine]!.home && PLACES[mine]!.floor === 0 && taken.current.get(mine) === me ? PLACES[mine] : undefined;
    if (held) return held;
    const own = PLACES[a.id];
    if (own && copy === 1 && free(own) && !own.home) return own;
    // les bureaux de réserve (sans titulaire) d'abord, pour laisser aux collègues le leur
    const s = salleOf(a), owned = (p: Place) => !!agents.find((x) => x.id === p.id);
    const desks = FLEX.map((f) => PLACES[f.id]!).sort((p, q) => Number(owned(p)) - Number(owned(q)));
    return desks.find((p) => p.zone === s && free(p)) ?? desks.find(free);
  };
  /** Le Standardiste et les chefs ont un poste fixe au rez-de-chaussée : ils y sont toujours, qu'ils travaillent ou pas. */
  const fixedPlace = (a: Agent): Place | undefined => (a.kind === 'standard' ? PLACES.standard : a.kind === 'chef' || ALWAYS_ON.has(a.id) ? PLACES[a.id] : undefined);
  /** Va à une place (en marchant ou en courant), puis s'y installe. */
  const goTo = (k: string, to: Place, speed: number, then: Step[] = []) => {
    const r = rt.current[k]!;
    const atRest = !r.steps.length || (r.steps.length === 1 && r.steps[0]!.k === 'settle');
    const from = atRest && r.place ? PLACES[r.place] : undefined;
    r.steps = [...trip(from, to, speed, r.floor, where(r, Date.now())), { k: 'settle', place: to.id }, ...then];
    r.started = false; r.stepEnd = undefined; r.with = undefined; r.place = to.id;
  };
  const sit = (k: string, p: Place) => {
    const r = rt.current[k]!;
    Object.assign(r, { pos: p.seat, from: p.seat, t0: 0, t1: 0, posture: p.posture, flip: p.flip ?? false, place: p.id, floor: p.floor, steps: [], started: false, stepEnd: undefined });
  };

  // chacun a son personnage (une seule fois : jamais de retour brutal)
  for (const a of agents) {
    if (ents.current.has(a.id)) continue;
    ents.current.set(a.id, { key: a.id, agent: a, copy: 1 });
    const r: Runtime = { pos: { x: 40, y: CORRIDOR }, from: { x: 40, y: CORRIDOR }, t0: 0, t1: 0, posture: 'sit', mood: awake(a) ? 'idle' : 'sleep', steps: [], started: false, flip: false, busy: false, floor: 1 };
    rt.current[a.id] = r;
    // le Standardiste ne quitte pas l'accueil, ni les chefs leur bureau (en tête de leur salle) : ils sont toujours là, à l'écoute
    const p = fixedPlace(a) ?? freeHome(!awake(a), hash(a.id));
    if (p) { claim(p.id, a.id); if (p.home) r.home = p.id; sit(a.id, p); }
  }

  useEffect(() => {
    const motion = !reduce();

    /** Qui doit travailler, et combien de copies : chacun court à son bureau, rentre en pause, se dédouble. */
    const sync = (now: number) => {
      if (!ready.current) return;
      const instant = first.current || !motion; first.current = false;
      for (const a of agents) {
        if (!awake(a)) continue;
        const n = want.current.get(a.id) ?? 0;
        const r = rt.current[a.id]!;
        // la réunion des chefs : le Journaliste et les chefs se retrouvent autour de la table, puis chacun repart
        if (meet.current.has(a.id)) {
          if (!r.meeting) {
            const seats = PLACE_LIST.filter((p) => p.zone === 'reunion' && free(p));
            const seat = a.id === JOURNALISTE_ID ? seats.find((p) => p.id === 'reunion-0-a') ?? seats[0] : seats[seats.length - 1];
            if (seat) {
              if (!fixedPlace(a)) { release(r.place, a.id); release(r.home, a.id); r.home = undefined; r.busy = true; }
              claim(seat.id, a.id); r.meeting = true;
              if (instant) sit(a.id, seat); else goTo(a.id, seat, a.id === JOURNALISTE_ID ? RUN : WALK);
              log(a.id === JOURNALISTE_ID ? `${a.name} réunit les chefs pour son brief du matin` : `${a.name} rejoint la réunion des chefs`);
            }
          }
          continue;
        }
        if (r.meeting) {
          r.meeting = false; release(r.place, a.id);
          const fixed = fixedPlace(a);
          if (fixed) { if (instant) sit(a.id, fixed); else goTo(a.id, fixed, WALK); }
          else {
            r.busy = false;
            const home = n > 0 ? undefined : freeHome(false, Math.floor(Math.random() * 97));
            if (home) { claim(home.id, a.id); r.home = home.id; if (instant) sit(a.id, home); else goTo(a.id, home, BACK); }
          }
        }
        if (fixedPlace(a)) r.busy = n > 0; // déjà à son poste : seules ses copies bougent
        else if (n > 0 && !r.busy) {
          const desk = freeDesk(a, 1, a.id);
          r.busy = true;
          if (desk) {
            if (r.place !== desk.id) release(r.place, a.id);
            release(r.home, a.id); r.home = undefined; claim(desk.id, a.id);
            if (instant) sit(a.id, desk); else { goTo(a.id, desk, RUN); log(`${a.name} court à son bureau`); }
          }
        } else if (n === 0 && r.busy) {
          // il a fini : il reste un peu à son bureau (20 s à peine), puis remonte faire sa pause
          r.busy = false;
          const desk = r.place, linger = instant ? 0 : 12000 + Math.random() * 10000;
          const home = freeHome(false, Math.floor(Math.random() * 97));
          if (!home) release(desk, a.id);
          else {
            claim(home.id, a.id); r.home = home.id;
            if (instant) { release(desk, a.id); sit(a.id, home); } else {
              goTo(a.id, home, BACK); r.steps.unshift({ k: 'pause', ms: linger });
              // le bureau reste à lui le temps qu'il traîne (il le reprend s'il se remet au travail)
              setTimeout(() => { if (!rt.current[a.id]?.busy) release(desk, a.id); }, linger + 1500);
              log(`${a.name} a fini : il souffle un peu, puis monte faire sa pause`);
            }
          }
        }
        // les copies : une de plus par travail en parallèle, qui apparaît à côté de l'agent ; en trop, elles s'en vont
        for (let c = 2; c <= Math.max(n, 2); c++) {
          const k = `${a.id}#${c}`;
          const has = ents.current.get(k), cr = rt.current[k];
          if (c <= n && !has) {
            const desk = freeDesk(a, c);
            const here = where(r, now);
            ents.current.set(k, { key: k, agent: a, copy: c });
            rt.current[k] = { pos: { x: here.x + 0.6, y: here.y + 0.3 }, from: { x: here.x + 0.6, y: here.y + 0.3 }, t0: 0, t1: 0, posture: 'stand', mood: 'idle', steps: [], started: false, flip: false, busy: true, born: now, floor: r.floor };
            if (desk) {
              claim(desk.id, k);
              if (instant) sit(k, desk); else { goTo(k, desk, RUN); rt.current[k]!.steps.unshift({ k: 'pause', ms: 700 }); }
            }
            log(`${a.name} se dédouble : ${a.name} ${c} se met au travail`);
          } else if (c > n && has && cr && !cr.leaving) {
            cr.leaving = now; cr.steps = [{ k: 'vanish' }]; cr.started = false;
          }
        }
        // l'équipe du Tech lead : un personnage par équipier, relié à son entrée ; il apparaît à côté du Tech lead,
        // file à un bureau libre de la salle (Infra), et s'en va quand son entrée disparaît
        const crew = team.current.get(a.id) ?? [];
        const ids = new Set(crew.map(crewId));
        for (const w of crew) {
          const k = `${a.id}~${crewId(w)}`;
          if (ents.current.has(k)) continue;
          const type = w.crew!;
          const used = new Set([...ents.current].filter(([kk, e]) => e.agent.id === a.id && e.crew?.type === type && !rt.current[kk]?.leaving).map(([, e]) => e.crew!.n));
          let n2 = 1; while (used.has(n2)) n2++;
          const who: Crew = { type, n: n2, id: crewId(w) };
          const desk = freeDesk(a, 2);
          const here = where(r, now);
          ents.current.set(k, { key: k, agent: a, copy: 0, crew: who });
          rt.current[k] = { pos: { x: here.x + 0.6, y: here.y + 0.3 }, from: { x: here.x + 0.6, y: here.y + 0.3 }, t0: 0, t1: 0, posture: 'stand', mood: 'idle', steps: [], started: false, flip: false, busy: true, born: now, floor: r.floor };
          if (desk) {
            claim(desk.id, k);
            if (instant) sit(k, desk); else { goTo(k, desk, RUN); rt.current[k]!.steps.unshift({ k: 'pause', ms: 700 }); }
          }
          if (!instant) log(`${a.name} confie une tâche à ${crewName(who)} : ${w.text}`);
        }
        for (const [k, e] of ents.current) {
          const cr = rt.current[k];
          if (e.agent.id !== a.id || !e.crew || ids.has(e.crew.id) || !cr || cr.leaving) continue;
          cr.leaving = now; cr.steps = [{ k: 'vanish' }]; cr.started = false;
          log(`${crewName(e.crew)} a fini sa tâche`);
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
            } else if (s.k === 'floor') {
              // il monte (ou descend) : il s'efface dans l'escalier, puis réapparaît en haut (ou en bas)
              r.climbing = now; r.mood = 'walk'; r.stepEnd = now + (motion ? 800 : 0);
            }
          }
          if (r.stepEnd === undefined || now < r.stepEnd) break;
          if (s.k === 'talk' || s.k === 'chat') { r.with = undefined; r.mood = 'idle'; }
          if (s.k === 'walk') r.mood = 'idle';
          if (s.k === 'vanish') { release(r.place, k); ents.current.delete(k); delete rt.current[k]; break; }
          if (s.k === 'floor') { r.floor = s.to; r.climbing = undefined; r.arrived = now; r.mood = 'idle'; }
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
      const back = (from: Place): Step[] => [...trip(from, home, WALK, from.floor), { k: 'settle', place: home.id }];
      const roll = Math.random();
      const pair = () => pick(idle.filter((b) => b.id !== a.id));
      if (roll < 0.3) {
        // il change de coin
        const to = freeHome(false, Math.floor(Math.random() * 97));
        if (!to) return;
        release(ra.home, a.id); claim(to.id, a.id); ra.home = to.id;
        goTo(a.id, to, WALK);
        const ZONES: Record<string, string> = { terrasse: 'prendre l’air sur la terrasse', jeux: 'au salon de la salle de jeux', detente: 'à l’espace détente', biblio: 'lire à la bibliothèque', salon: 'regarder la télé au salon', sieste: 'se poser au coin sieste', cafe: 's’installer au coin café' };
        if (to.zone !== home.zone) log(`${a.name} va ${ZONES[to.zone] ?? 'ailleurs'}`);
      } else if (roll < 0.52) {
        // une partie de ping-pong ou de babyfoot, à deux
        const b = pair();
        const [g, d, jeu] = Math.random() < 0.6 ? ['pingpong-g', 'pingpong-d', 'ping-pong'] : ['babyfoot-h', 'babyfoot-b', 'babyfoot'];
        if (!b || !free(PLACES[g]!) || !free(PLACES[d]!)) return;
        const ms = 12000 + Math.random() * 9000;
        for (const [who, p] of [[a, PLACES[g]!], [b, PLACES[d]!]] as const) {
          const r = rt.current[who.id]!, h = PLACES[r.home!]!;
          claim(p.id, who.id);
          r.steps = [...trip(h, p, WALK, h.floor), { k: 'settle', place: p.id }, { k: 'play', ms }, ...trip(p, h, WALK, p.floor), { k: 'settle', place: h.id }];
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
        ra.steps = [...beside(trip(home, pb, WALK, home.floor), near), { k: 'talk', ms: 6000 + Math.random() * 4000, with: b.id, host: b.id }, ...back(pb)];
        ra.started = false;
        log(`${a.name} passe papoter avec ${b.name}`);
      } else if (roll < 0.84) {
        // un café, ou un coup d'œil aux poissons
        const to = pick(PLACE_LIST.filter((p) => (p.zone === 'cafe' && !p.home) || p.id === 'aquarium').filter(free));
        if (!to) return;
        claim(to.id, a.id);
        ra.steps = [...trip(home, to, WALK, home.floor), { k: 'settle', place: to.id }, { k: 'pause', ms: 5000 + Math.random() * 3000 }, ...back(to)];
        ra.started = false;
        setTimeout(() => release(to.id, a.id), 25000);
        log(to.id === 'aquarium' ? `${a.name} regarde les poissons` : `${a.name} va se chercher un café`);
      } else {
        // un café à deux, au comptoir (le rez-de-chaussée, lui, est pour ceux qui travaillent)
        const b = pair();
        const chairs = PLACE_LIST.filter((p) => p.zone === 'cafe' && !p.home && free(p));
        if (!b || chairs.length < 2) return;
        const ms = 9000 + Math.random() * 4000;
        [[a, chairs[0]!], [b, chairs[1]!]].forEach(([who, p]) => {
          const w = who as Agent, pl = p as Place, r = rt.current[w.id]!, h = PLACES[r.home!]!;
          claim(pl.id, w.id);
          r.steps = [...trip(h, pl, WALK, h.floor), { k: 'settle', place: pl.id }, { k: 'chat', ms }, ...trip(pl, h, WALK, pl.floor), { k: 'settle', place: h.id }];
          r.started = false;
          setTimeout(() => release(pl.id, w.id), 35000);
        });
        log(`${a.name} et ${b.name} refont le monde autour d’un café`);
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
      if (now - lastDraw > (moving ? 33 : 250)) { render((n) => n + 1); lastDraw = now; }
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
      route0 = [...route0, ...beside(trip(from, pb, RUN, from.floor), { x: pb.seat.x + 0.75, y: pb.seat.y + 0.1 }), { k: 'talk', ms: crew.length > 1 ? 2500 : 3500, with: id, host: id }];
      from = pb;
    }
    r.steps = [...route0, ...trip(from, mine, BACK, from.floor), { k: 'settle', place: mine.id }];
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
const BASE = { x: MIN_X, y: MIN_Y, w: MAX_X - MIN_X, h: MAX_Y - MIN_Y };
const MOBILE = '(max-width: 767px)';

/**
 * Ce qu'on voit du labo : `z` le zoom (1 = tout le labo, jusqu'à ZMAX), `cx` / `cy` le point au centre, en coordonnées
 * de la scène. La vue a la forme de l'écran (elle le remplit) ; on ne peut pas la sortir du labo.
 */
export interface View { z: number; cx: number; cy: number }
const ZMAX = 5;
export function viewBox(v: View, aspect: number): { x: number; y: number; w: number; h: number } {
  const fitW = aspect > BASE.w / BASE.h ? BASE.h * aspect : BASE.w;
  const w = fitW / v.z, h = w / aspect;
  return { x: v.cx - w / 2, y: v.cy - h / 2, w, h };
}
export function clampView(v: View, aspect: number): View {
  const z = Math.min(ZMAX, Math.max(1, v.z));
  const { w, h } = viewBox({ ...v, z }, aspect);
  const keep = (c: number, lo: number, size: number, span: number) => (span >= size ? lo + size / 2 : Math.min(lo + size - span / 2, Math.max(lo + span / 2, c)));
  return { z, cx: keep(v.cx, BASE.x, BASE.w, w), cy: keep(v.cy, BASE.y, BASE.h, h) };
}
const WHOLE: View = { z: 1, cx: BASE.x + BASE.w / 2, cy: BASE.y + BASE.h / 2 };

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
  const [hover, setHover] = useState<{ id: string; el: Element; crew?: Crew } | null>(null);
  const [vie, setVie] = useState(savedVie);
  const toggleVie = () => setVie((v) => { try { localStorage.setItem(VIE_KEY, v ? '0' : '1'); } catch { /* navigation privée */ } return !v; });
  const [working, setWorking] = useState<string[]>([]);
  // qui travaille en ce moment, d'où que vienne la demande (Telegram, « Demander », fiche, labo)
  const { data: busyNow = [], isSuccess: loaded } = useQuery({ queryKey: ['working'], queryFn: () => api<Working[]>('/api/working'), refetchInterval: 4000 });
  // combien d'exemplaires de chaque agent travaillent (2 Animateurs en parallèle = 2) : chacun aura son bureau
  // (l'équipe du Tech lead n'en fait pas partie : chaque équipier a son propre personnage, relié à son entrée)
  const demand = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of busyNow) if (!w.crew) m.set(w.agent, (m.get(w.agent) ?? 0) + 1);
    for (const id of working) if (id && !m.has(id)) m.set(id, 1);
    return m;
  }, [busyNow, working]);
  // le brief du matin : tant que le Journaliste tient sa réunion, tous les chefs sont autour de la table avec lui
  const meeting = useMemo(() => {
    const on = busyNow.some((w) => w.agent === JOURNALISTE_ID && w.step === 'réunion des chefs');
    return new Set(on ? [JOURNALISTE_ID, ...agents.filter((a) => a.kind === 'chef').map((a) => a.id)] : []);
  }, [busyNow, agents]);
  const crews = useMemo(() => {
    const m = new Map<string, Working[]>();
    for (const w of busyNow) if (w.crew) m.set(w.agent, [...(m.get(w.agent) ?? []), w]);
    return m;
  }, [busyNow]);
  const { rt, ents, taken, events, deliver, note } = useLab(agents, vie, demand, loaded, meeting, crews);
  /** Ce que fait un agent (lui, pas son équipe), ou un de ses équipiers. */
  const doing = (id: string, crew?: Crew) => busyNow.find((w) => w.agent === id && (crew ? !!w.crew && crewId(w) === crew.id : !w.crew));
  const now = Date.now();
  const furniture = useMemo(() => [decor0(), decor1()] as const, []);
  const box = useRef<HTMLDivElement>(null);
  // l'étage qu'on regarde : on arrive au rez-de-chaussée, là où l'on travaille
  const [floor, setFloor] = useState<Floor>(0);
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

  // ── zoom et déplacement : molette, pincement, glisser, boutons ──
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1200, h: 700 });
  const aspect = size.w / Math.max(1, size.h);
  const [view, setView] = useState<View>(WHOLE);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  // sur téléphone, on arrive zoomé : le labo remplit la hauteur, on le parcourt du doigt
  const zoomed0 = useRef(false);
  useEffect(() => {
    if (zoomed0.current || size.w === 1200) return;
    zoomed0.current = true;
    if (mobile) setView(clampView({ ...WHOLE, z: Math.min(ZMAX, (BASE.w / aspect) / BASE.h) }, aspect));
  }, [size, mobile, aspect]);
  const vb = viewBox(clampView(view, aspect), aspect);
  /** Zoome de `f` autour d'un point de l'écran (la souris, le milieu des doigts), qui reste sous le pointeur. */
  const zoomAt = (f: number, px = size.w / 2, py = size.h / 2) => setView((v0) => {
    const v = clampView(v0, aspect), b = viewBox(v, aspect);
    const sx = b.x + (px / size.w) * b.w, sy = b.y + (py / size.h) * b.h;
    const z = Math.min(ZMAX, Math.max(1, v.z * f)), nb = viewBox({ ...v, z }, aspect);
    return clampView({ z, cx: sx - (px / size.w - 0.5) * nb.w, cy: sy - (py / size.h - 0.5) * nb.h }, aspect);
  });
  const zoomRef = useRef(zoomAt); zoomRef.current = zoomAt;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; pinch?: number } | null>(null);
  const local = (e: React.PointerEvent) => { const r = stage.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const spread = () => { const [a, b] = [...fingers.current.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const onDown = (e: React.PointerEvent) => {
    fingers.current.set(e.pointerId, local(e));
    gesture.current = { moved: gesture.current?.moved ?? false, pinch: fingers.current.size === 2 ? spread() : undefined };
  };
  const onMove = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId), g = gesture.current;
    if (!before || !g) return;
    const now = local(e);
    fingers.current.set(e.pointerId, now);
    if (g.pinch && fingers.current.size === 2) {
      const d = spread(), [a, b] = [...fingers.current.values()];
      zoomAt(d / g.pinch, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      g.pinch = d; g.moved = true;
      return;
    }
    const dx = now.x - before.x, dy = now.y - before.y;
    if (!g.moved && Math.hypot(dx, dy) < 3) { fingers.current.set(e.pointerId, before); return; }
    g.moved = true;
    setView((v0) => { const v = clampView(v0, aspect), b = viewBox(v, aspect); return clampView({ ...v, cx: v.cx - dx * (b.w / size.w), cy: v.cy - dy * (b.h / size.h) }, aspect); });
  };
  const onUp = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (gesture.current) gesture.current.pinch = undefined;
    // un glissé n'est pas un clic : on laisse passer le clic qui suit, puis on oublie le geste
    if (!fingers.current.size) setTimeout(() => { if (!fingers.current.size) gesture.current = null; }, 0);
  };
  const onClickCapture = (e: React.MouseEvent) => { if (gesture.current?.moved) { e.stopPropagation(); e.preventDefault(); } };

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch(() => {});

  // personnages (et leurs copies) et meubles, du fond vers l'avant
  const people: Item[] = [...ents.values()].flatMap(({ key: k, agent: a, copy, crew }) => {
    const r = rt[k];
    if (!r || r.floor !== floor) return [];
    const at = where(r, now);
    // il travaille à son bureau : bulle ; en route ou encore en pause, pas encore
    const atWork = r.busy && !r.steps.length;
    return [{ key: `agent-${k}`, depth: at.x + at.y + (r.posture === 'sit' ? 0.05 : 0.3), node: <Bot agent={a} r={r} at={at} copy={copy} crew={crew} working={atWork} doing={doing(a.id, crew)} copies={copy === 1 ? demand.get(a.id) ?? 0 : 0} onOpen={(el) => { setAnchor(el.getBoundingClientRect()); setPicked(a.id); setHover(null); }}
      onHover={(el) => setHover(el ? { id: a.id, el, crew } : null)} /> }];
  });
  // la balle de ping-pong, quand les deux joueurs sont à la table
  const playing = (id: string) => { const k = taken.get(id), r = k ? rt[k] : undefined; return !!r && r.steps[0]?.k === 'play' && r.started; };
  const ball: Item[] = floor === 1 && playing('pingpong-g') && playing('pingpong-d') ? [Dt.pingPongBall(35.4, 11.2)] : [];
  const scene = [...furniture[floor], ...ball, ...people].sort((p, q) => p.depth - q.depth);
  const onFloor = (f: Floor) => [...ents.values()].filter(({ key: k }) => rt[k]?.floor === f).length;
  const atDesk = [...ents.values()].filter(({ key: k }) => rt[k]?.busy).length;
  const sleeping = agents.filter((a) => !exists(a.state)).length;

  return (
    <div ref={box} className={cx('labo-sky relative h-full min-h-[420px] overflow-hidden', full && 'h-screen')}>
      <div ref={stage} className={cx('absolute inset-0 select-none', gesture.current?.moved ? 'cursor-grabbing' : 'cursor-grab')} style={{ touchAction: 'none' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp} onClickCapture={onClickCapture}
        onDoubleClick={(e) => { const r = stage.current!.getBoundingClientRect(); zoomAt(1.8, e.clientX - r.left, e.clientY - r.top); }}>
        <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
          <Shell floor={floor} />
          {scene.map((it) => <g key={it.key}>{it.node}</g>)}
        </svg>
      </div>

      {/* zoom, et l'étage qu'on regarde */}
      <div className={cx('pointer-events-auto absolute left-3 flex flex-col gap-1.5 rounded-xl bg-panel/80 p-1.5 shadow backdrop-blur md:left-4', mobile ? 'bottom-5' : 'top-1/2 -translate-y-1/2')}>
        <button type="button" className="btn !px-2" onClick={() => zoomAt(1.4)} disabled={view.z >= ZMAX} title="Zoomer (molette, pincement, double-clic)" aria-label="Zoomer"><Plus size={15} /></button>
        <button type="button" className="btn !px-2" onClick={() => zoomAt(1 / 1.4)} disabled={view.z <= 1} title="Dézoomer" aria-label="Dézoomer"><Minus size={15} /></button>
        <button type="button" className="btn !px-2" onClick={() => setView(WHOLE)} disabled={view.z <= 1} title="Voir tout le labo" aria-label="Voir tout le labo"><RotateCcw size={14} /></button>
      </div>

      {/* barre du haut, par-dessus la scène */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-3 md:p-4">
        <div className="pointer-events-auto rounded-xl bg-panel/80 px-3 py-2 shadow backdrop-blur">
          <div className="label hidden !text-hud/80 md:block">QG AyLabs</div>
          <div className="text-lg font-semibold text-text">Le labo</div>
          <div className="mt-1.5 flex gap-1" role="tablist" aria-label="Étage">
            {([[1, '1er étage', 'Les pauses : café, sieste, détente, jeux, terrasse'], [0, 'Rez-de-chaussée', 'Le travail : une salle par domaine']] as const).map(([f, label, title]) => (
              <button key={f} type="button" role="tab" aria-selected={floor === f} onClick={() => setFloor(f)} title={title}
                className={cx('btn gap-1.5 !px-2 !py-1 text-xs', floor === f && 'btn-primary')}>
                {label}<span className="num opacity-70">{onFloor(f)}</span>
              </button>
            ))}
          </div>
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
        <BotTip agent={agents.find((a) => a.id === hover.id)!} el={hover.el} doing={doing(hover.id, hover.crew)} crew={hover.crew} />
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
function Bot({ agent, r, at, onOpen, onHover, working, doing, copies = 0, copy = 1, crew }: { agent: Agent; r: Runtime; at: Pt; onOpen: (el: Element) => void; onHover: (el: Element | null) => void; working?: boolean; doing?: Working; copies?: number; copy?: number; crew?: Crew }): ReactNode {
  // il travaille sur ta demande : bulle « … » à son poste
  const mood: Mood = working && r.mood !== 'walk' ? 'talk' : r.mood;
  const [sx, sy] = P(at.x, at.y);
  const scale = 0.4;
  const Icon = iconOf(agent.id);
  const label = crew ? crewName(crew) : copy > 1 ? `${agent.name} ${copy}` : agent.name;
  const tagW = label.length * 6.1 + 26;
  const uid = crew ? `${agent.id}-${crew.type.replace(/[^\w-]/g, '')}-${crew.n}` : copy > 1 ? `${agent.id}-${copy}` : agent.id;
  const badge = crew ? crewBadge(crew.type) : null;
  // un équipier montre sa tâche dans sa bulle
  const task = crew && doing?.text ? (doing.text.length > 28 ? `${doing.text.slice(0, 27)}…` : doing.text) : null;
  const taskW = task ? task.length * 4.7 + 16 : 0;
  const head = r.posture === 'sit' ? -36 : -46;
  return (
    <g className={cx('labo-bot cursor-pointer', !!r.leaving && 'labo-poof', !!r.climbing && 'labo-climb', !!r.arrived && Date.now() - r.arrived < 700 && 'labo-arrive')} onClick={(e) => onOpen(e.currentTarget)} role="button" aria-label={`${agent.name}, ${agent.role}`}
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') onHover(e.currentTarget); }} onPointerLeave={() => onHover(null)}
      transform={`translate(${sx.toFixed(2)} ${sy.toFixed(2)})`}>
      {/* une copie qui apparaît : petit nuage d'étincelles, puis elle file à son bureau */}
      {r.born && Date.now() - r.born < 900 && <g className="labo-pop-burst">{[0, 60, 120, 180, 240, 300].map((d) => <circle key={d} cx={Math.cos((d * Math.PI) / 180) * 16} cy={-20 + Math.sin((d * Math.PI) / 180) * 16} r="2.4" style={{ fill: agent.color }} />)}</g>}
      <g className={r.born && Date.now() - r.born < 900 ? 'labo-pop' : undefined}>
      <g transform={`translate(${-50 * scale * (r.flip ? -1 : 1)} ${-104 * scale}) scale(${r.flip ? -scale : scale} ${scale})`}>
        <CharacterArt color={agent.color} look={agent.look} mood={mood} posture={r.posture} uid={uid} />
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
        {/* un équipier du Tech lead : DEV ou TEST, comme le « ×2 » des copies */}
        {badge && (
          <g transform={`translate(${tagW - 6} -7)`}>
            <rect x="0" y="0" width={badge.length * 6 + 8} height="13" rx="6.5" style={{ fill: agent.color }} stroke="white" strokeWidth="1" />
            <text x={(badge.length * 6 + 8) / 2} y="9.5" textAnchor="middle" fontSize="8.5" fontWeight="800" style={{ fill: '#0b1220', fontFamily: 'var(--font-body)' }}>{badge}</text>
          </g>
        )}
      </g>
      {working && r.mood !== 'walk' && task && (
        <g transform={`translate(0 ${head - 34})`} className="labo-bubble-svg">
          <rect x={-taskW / 2} y="0" width={taskW} height="16" rx="8" fill="white" style={{ stroke: agent.color }} strokeWidth="1.5" />
          <path d="M-3 16 L0 21 L3 16 Z" fill="white" />
          <text x="0" y="11" textAnchor="middle" fontSize="8" fontWeight="600" style={{ fill: '#0b1220', fontFamily: 'var(--font-body)' }}>{task}</text>
        </g>
      )}
      {working && r.mood !== 'walk' && !task && (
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
function BotTip({ agent, el, doing, crew }: { agent: Agent; el: Element; doing?: Working; crew?: Crew }): ReactNode {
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
          <div className="overflow-hidden text-ellipsis whitespace-nowrap text-sm font-semibold text-text">{crew ? crewName(crew) : agent.name}</div>
          <div className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted">{crew ? `Équipe de ${agent.name}` : agent.role}</div>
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
