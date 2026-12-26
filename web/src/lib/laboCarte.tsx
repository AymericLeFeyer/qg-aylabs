// Le plan du labo (rez-de-chaussée et 1er étage) : salles, bureaux et places de chacun, décor. Partagé par la page du
// labo (web/src/pages/Labo.tsx) et la vidéo du podcast du daily (podcast/, Remotion), qui filme chaque agent à son bureau.
import { memo } from 'react';
import type { Agent, TeamId } from '@shared/types';
import { P, T, boxFaces, flat, FloorText, wallMatrix, type Item, type Pt } from '@/lib/iso';
import * as F from '@/lib/furniture';
import * as Dt from '@/lib/detente';
import * as Deco from '@/lib/deco';
import type { Posture } from '@/components/CharacterArt';
import { assets } from './assets';

// ─── le monde ───
// Deux étages dans le même repère (W × D) : le rez-de-chaussée, où l'on travaille (une salle par domaine), et le
// 1er étage, où l'on fait sa pause (café, sieste, détente, bibliothèque, salon, jeux, terrasse). L'escalier relie
// les deux, au même endroit à chaque étage.
export const W = 48, D = 22;
export const UP_X0 = 12;
export type Floor = 0 | 1;
export const TERRASSE = { x: UP_X0, y: 22, w: 48 - UP_X0, d: 7 }; // le jardin, sur toute la longueur de l'étage
export const CORRIDOR = 9.1;
export const DOOR_X = 41.1; // l'allée de la salle de jeux, qui mène à la porte de la terrasse
export const LANE_JEUX = 15, LANE_TERRASSE = 23.2;
/** L'étage ne couvre pas tout : il commence en x = UP_X (à gauche, le toit du rez-de-chaussée). */
export const UP_X = UP_X0;
/** L'escalier : ses marches (x 12.2 → 15.4, juste sous l'allée), et le point de l'allée où l'on monte ou descend. */
export const STAIRS = { x: 12.2, y: 9.75, w: 3.2, d: 1.15 };
export const STAIRS_FOOT: Pt = { x: 15.8, y: CORRIDOR };

export interface Room { label: string; color: string; x: number; y: number; w: number; d: number; labelAt: Pt }
export const ROOMS: Record<Floor, Room[]> = {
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
export const FLEX: { id: string; desk: Pt; screen: string; salle: TeamId }[] = [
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
  { id: 'domoticien', desk: { x: 8.4, y: 15.6 }, screen: '#0ea5e9', salle: 'maison' },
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
export const salleOf = (a: Agent): TeamId => FLEX.find((f) => f.id === a.id)?.salle ?? a.team ?? 'infra';

export const deskPlace = (id: string, d: Pt, zone: string): Place => {
  const seat = { x: d.x + 0.6, y: d.y - 0.55 }, exit = { x: d.x - 0.45, y: d.y - 0.55 };
  return { id, seat, cx: exit.x, path: [exit, seat], posture: 'sit', zone, floor: 0 };
};
export const post = (id: string, sx: number, sy: number, ex: number, ey: number, zone: string, flip?: boolean): Place =>
  ({ id, seat: { x: sx, y: sy }, cx: ex, path: [{ x: ex, y: ey }, { x: sx, y: sy }], posture: 'sit', zone, flip, floor: 0 });
/** Un coin (de pause, de jeu, de réunion) : on y va par `via` (depuis l'allée), puis on s'y pose. */
export const spot = (id: string, x: number, y: number, o: { posture?: Posture; flip?: boolean; via?: Pt[]; zone: string; nap?: boolean; home?: boolean; floor?: Floor }): Place => {
  const via = o.via ?? [];
  return { id, seat: { x, y }, cx: via[0]?.x ?? x, path: [...via, { x, y }], posture: o.posture ?? 'sit', flip: o.flip, zone: o.zone, nap: o.nap, home: o.home ?? true, floor: o.floor ?? 1 };
};
export const jeux = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_JEUX }, { x, y: LANE_JEUX }, ...more];
export const terrasse = (x: number, ...more: Pt[]): Pt[] => [{ x: DOOR_X, y: LANE_TERRASSE }, { x, y: LANE_TERRASSE }, ...more];
/** Le pied de l'escalier, à chaque étage. */
export const stairsAt = (floor: Floor): Place => ({ id: `escalier-${floor}`, seat: STAIRS_FOOT, cx: STAIRS_FOOT.x, path: [STAIRS_FOOT], posture: 'stand', zone: 'escalier', floor, home: false });

export const PLACE_LIST: Place[] = [
  ...FLEX.map((f) => deskPlace(f.id, f.desk, f.salle)),
  // les postes à part : l'accueil, la cuisine, le studio son du coin tech
  post('standard', 31.2, 2.3, 28.4, 2.3, 'accueil'),
  post('cuisinier', 1.7, 18.4, 1.45, 18.4, 'maison'),
  post('bibliothecaire', 6.4, 6.2, 5.85, 7.0, 'loisirs'), // son fauteuil de lecture, dans le coin de la salle loisirs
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
export const PLACES: Record<string, Place> = Object.fromEntries([...PLACE_LIST, stairsAt(0), stairsAt(1)].map((p) => [p.id, p]));
export const HOMES = PLACE_LIST.filter((p) => p.home && p.floor === 1);

/**
 * L'escalier. Au rez-de-chaussée : un escalier en bois qui monte vers la gauche et file dans le plafond, garde-corps en
 * verre et main courante. À l'étage : la trémie, ses marches qui descendent, et une rambarde vitrée autour.
 */
export function stairs(floor: Floor): Item[] {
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
export function kanban(x: number, y: number): Item[] {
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

export function decor0(): Item[] {
  const items: Item[] = [];
  const add = (list: Item[]) => items.push(...list);
  // les bureaux du flex office, et leurs chaises
  for (const f of FLEX) { add(F.desk(f.desk.x, f.desk.y, 1.8, 0.9, f.screen)); add(F.chair(PLACES[f.id]!.seat.x, PLACES[f.id]!.seat.y)); }
  // loisirs : films et jeux sur l'étagère, la télé et sa console
  add(F.bookshelf(0.4, 0.3, 3.2)); add(F.tv(3.9, 0.3)); add(F.plant(6.4, 7.6, 0.9));
  add(F.armchair(5.95, 5.9, '#8d6e63')); // le fauteuil du Bibliothécaire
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

export function decor1(): Item[] {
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
export function flowers(x: number, y: number, w: number): Item[] {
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
export const Shell = memo(function Shell({ floor }: { floor: Floor }) {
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
          <image href={assets.url('aylabs-logo.svg')} transform={wallMatrix(29.35, -0.3, 2.45)} width={3.5 * T} height={1.32 * T} preserveAspectRatio="xMidYMid meet" />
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
