// Le labo : un grand open space en vue isométrique où vit l'équipe.
// Chaque agent a son poste (bureau, comptoir, canapé…) et y reste assis. Il ne se lève que pour aller voir un collègue,
// rejoindre la salle de réunion ou prendre un café, en passant par l'allée centrale, puis il revient s'asseoir.
// Les rôles proposés (pas encore créés) dorment à leur poste. Tant que le moteur du Mac n'est pas branché, tout est simulé.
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
import { CharacterArt, type Mood, type Posture } from '@/components/CharacterArt';

// ─── le monde ───
const W = 34, D = 22;
const CORRIDOR = 9.1;

interface Room { label: string; color: string; x: number; y: number; w: number; d: number; labelAt: Pt }
const ROOMS: Room[] = [
  { label: 'STUDIO SON', color: '#c084fc', x: 0, y: 0, w: 7, d: 8.5, labelAt: { x: 0.5, y: 8.1 } },
  { label: 'SALLE VIDÉO', color: '#f4a261', x: 7, y: 0, w: 21, d: 8.5, labelAt: { x: 7.5, y: 8.1 } },
  { label: 'ACCUEIL', color: '#398fba', x: 28, y: 0, w: 6, d: 8.5, labelAt: { x: 28.4, y: 8.1 } },
  { label: 'LA MAISON', color: '#f48fb1', x: 0, y: 9.7, w: 11, d: 12.3, labelAt: { x: 0.5, y: 21.6 } },
  { label: 'SALLE DE RÉUNION', color: '#a78bfa', x: 11, y: 9.7, w: 6.5, d: 6.3, labelAt: { x: 11.4, y: 15.6 } },
  { label: 'COIN CAFÉ', color: '#c08457', x: 11, y: 16, w: 6.5, d: 6, labelAt: { x: 11.4, y: 21.6 } },
  { label: 'BUREAU BUSINESS', color: '#e9c46a', x: 17.5, y: 9.7, w: 8, d: 12.3, labelAt: { x: 17.9, y: 21.6 } },
  { label: 'INFRA & SERVEURS', color: '#7bd88f', x: 25.5, y: 9.7, w: 8.5, d: 12.3, labelAt: { x: 25.9, y: 21.6 } },
];

const CAFE_LANE = 11.5;

/** Postes de travail : où l'agent s'assoit, et par où il sort (pour rejoindre l'allée sans traverser son bureau). */
interface Post { seat: Pt; exit: Pt; room: string }
const post = (sx: number, sy: number, ex: number, ey: number, room: string): Post => ({ seat: { x: sx, y: sy }, exit: { x: ex, y: ey }, room });
const DESKS: Record<string, { desk: Pt; screen: string }> = {
  // salle vidéo : 8 bureaux bien espacés, de la place pour les suivants
  scenariste: { desk: { x: 8.4, y: 2.2 }, screen: '#f0782f' },
  redacteur: { desk: { x: 13.1, y: 2.2 }, screen: '#e9c46a' },
  referenceur: { desk: { x: 17.8, y: 2.2 }, screen: '#f48fb1' },
  miniatures: { desk: { x: 22.5, y: 2.2 }, screen: '#c792ea' },
  montage: { desk: { x: 8.4, y: 5.9 }, screen: '#38bdf8' },
  animations: { desk: { x: 13.1, y: 5.9 }, screen: '#7bd88f' },
  diffuseur: { desk: { x: 17.8, y: 5.9 }, screen: '#f0782f' },
  journaliste: { desk: { x: 22.5, y: 5.9 }, screen: '#f5b14c' },
  'chef-video': { desk: { x: 26.0, y: 4.05 }, screen: '#f0782f' }, // en tête de la salle vidéo, face à son équipe // le dernier bureau libre de la salle vidéo, à côté du Diffuseur
  // business (au fond), deux colonnes bien aérées
  contrats: { desk: { x: 18.7, y: 11.8 }, screen: '#f4f6fb' },
  secretaire: { desk: { x: 22.2, y: 11.8 }, screen: '#5fd4ff' },
  comptable: { desk: { x: 18.7, y: 15.2 }, screen: '#e9c46a' },
  analyste: { desk: { x: 18.7, y: 18.6 }, screen: '#93c5fd' },
  'chef-projet': { desk: { x: 22.2, y: 18.6 }, screen: '#7bd88f' }, // à côté du Comptable et de l'Analyste
  // infra : deux colonnes de bureaux, la baie dans le coin
  deploiement: { desk: { x: 29.6, y: 11.4 }, screen: '#38bdf8' },
  archiviste: { desk: { x: 26.4, y: 14.8 }, screen: '#c792ea' },
  developpeur: { desk: { x: 29.6, y: 14.8 }, screen: '#a5b4fc' }, // en face du Mécano, sous le Déployeur
  mecano: { desk: { x: 29.6, y: 18.2 }, screen: '#ef4444' }, // devant les baies
  domotique: { desk: { x: 2.2, y: 13.9 }, screen: '#ffd166' },
};
const POSTS: Record<string, Post> = {
  ...Object.fromEntries(Object.entries(DESKS).map(([id, { desk }]) => [id, post(desk.x + 0.6, desk.y - 0.55, desk.x - 0.45, desk.y - 0.55, id)])),
  // studio son : les trois voix à la console
  ayko: post(1.7, 1.95, 1.7, 3.0, 'studio'),
  transcripteur: post(3.5, 4.15, 2.1, 4.15, 'studio'),
  interprete: post(5.7, 4.15, 2.1, 4.15, 'studio'),
  // le coach, au coin café
  coach: post(13.65, 20.7, CAFE_LANE, 20.7, 'cafe'),
  // la maison : le vidéothécaire dans le canapé devant la télé, le cuisinier au plan de travail
  videothecaire: post(7.9, 18.2, 9.2, 18.2, 'maison'),
  cuisinier: post(1.7, 18.4, 2.6, 18.4, 'maison'),
  standard: post(31.2, 2.3, 28.4, 2.3, 'accueil'),
  // l'Intendant, derrière le comptoir à côté du Standardiste : il sort par la droite, sans passer devant lui
  intendant: post(32.5, 2.3, 33.6, 2.3, 'accueil'),
  // l'Améliorateur, dans le fauteuil de l'accueil, face au Standardiste : il voit passer toutes les demandes
  ameliorateur: post(29.75, 6.6, 28.4, 6.6, 'accueil'),
};
// réunion : trois chaises de chaque côté de la table, alignées et tournées vers elle
const MEETING: Pt[] = [13.4, 14.6, 15.8].flatMap((x) => [{ x, y: 10.55 }, { x, y: 14.05 }]);
/** Chemin depuis l'allée jusqu'à une chaise de réunion : celles du côté proche se rejoignent en contournant la table. */
const toMeeting = (s: Pt): Pt[] => (s.y > 12 ? [{ x: 12.1, y: CORRIDOR }, { x: 12.1, y: s.y }, s] : [{ x: s.x, y: CORRIDOR }, s]);
const CAFE: Pt[] = [{ x: 13.8, y: 18.9 }, { x: 15.1, y: 18.3 }, { x: 12.4, y: 18.2 }, { x: 15.6, y: 20 }];

function decor(): Item[] {
  const items: Item[] = [];
  const add = (list: Item[]) => items.push(...list);
  // studio : fond vert, projecteurs, caméra, tabouret
  // studio son : cabine vitrée, micros, console et ses trois sièges, tapis
  add(F.booth(0.3, 0.3, 3.2, 2.2)); add(F.mic(2.3, 1.2)); add(F.stool(1.7, 1.95));
  add(F.rug(2.4, 3.2, 4.2, 3.6, '#5b4d8a'));
  add(F.mixingDesk(2.8, 4.7, 4));
  [3.5, 5.7].forEach((x) => add(F.chair(x, 4.15, '#4c1d95')));
  add(F.plant(0.3, 7.2, 1.1)); add(F.floorLamp(6.4, 7.4)); add(F.sofa(5.5, 0.3, 2.2, '#7c3aed'));
  // salle de montage, business, infra, maison : les bureaux
  for (const [, { desk, screen }] of Object.entries(DESKS)) add(F.desk(desk.x, desk.y, 1.8, 0.9, screen));
  for (const id of Object.keys(DESKS)) add(F.chair(POSTS[id]!.seat.x, POSTS[id]!.seat.y));
  add(F.plant(27.3, 0.4, 1)); add(F.plant(7.3, 0.4, 0.9)); add(F.plant(27.3, 7.6, 1.1)); add(F.floorLamp(26.6, 4.3));
  // accueil : comptoir, logo au mur
  items.push({
    key: 'counter', depth: 31 + 3.5,
    node: <g>{boxFaces({ x: 29.2, y: 3, w: 3.8, d: 0.8, h: 1.05, color: '#e9eef5', top: '#ffffff' })}<polygon points={flat(29.2, 3.65, 3.8, 0.15, 1.051)} style={{ fill: '#398fba' }} />{boxFaces({ x: 29.2, y: 3.62, w: 3.8, d: 0.18, h: 0.9, color: '#398fba' })}</g>,
  });
  add(F.chair(31.2, 2.3)); add(F.chair(32.5, 2.3)); add(F.plant(33.3, 0.4, 1.2)); add(F.armchair(29.3, 6.3, '#398fba')); add(F.armchair(31, 6.3, '#398fba'));
  // business (au fond) : étagère des dossiers, coin fauteuil
  add(F.bookshelf(22.2, 15.2, 2.8)); add(F.armchair(23.3, 20.4, '#e9c46a')); add(F.plant(17.9, 20.9, 1.1)); add(F.floorLamp(24.9, 18.8)); add(F.plant(24.9, 10.2, 0.9));
  // infra & serveurs : les bureaux devant, une seule baie dans le coin (le Mécano reste visible), pas de bibliothèque
  add(F.plant(33.5, 10.2, 1));
  add(F.rack(32.7, 20.8, 0));
  add(F.plant(25.9, 20.9, 1)); add(F.armchair(26.8, 19.2, '#7bd88f'));
  // maison : salon, cuisine, bureau domotique
  add(F.rug(4.4, 15.8, 4.6, 4.6, '#f6c7d6'));
  add(F.tvSide(4.6, 16.9)); add(F.sofa(7.4, 16.9, 2.6, '#8e7cc3', 'droite')); add(F.armchair(8.9, 12.7, '#f4a261'));
  add(F.kitchen(0, 15.2, 5.2)); add(F.stool(1.7, 18.4)); add(F.plant(10.2, 10.2, 1.2)); add(F.plant(0.3, 21.3, 1)); add(F.floorLamp(9.8, 15.4));
  // réunion, café
  add(F.meetingTable(12.6, 11.1, 4, 2.4));
  MEETING.forEach((m) => add(F.chair(m.x, m.y, '#5b4d8a', m.y > 12 ? 'y-' : 'y+')));
  add(F.coffeeBar(12.1, 16.6, 3)); add(F.highTable(14.3, 18.6)); add(F.plant(16.9, 16.5, 1));
  add(F.plant(15.3, 16.6, 0.8)); // petite plante au bout du comptoir
  add(F.armchair(13.2, 20.4, '#34d399')); add(F.bistroTable(14.7, 20.9));
  add(F.sofa(16.3, 18.8, 2.4, '#c08457', 'droite'));
  // parois vitrées basses (aucune ne coupe l'allée centrale)
  add(F.glass(6.95, 0.3, 0.1, 3)); add(F.glass(27.95, 0.3, 0.1, 3));
  add(F.glass(10.95, 10.4, 0.1, 4)); add(F.glass(17.45, 10.4, 0.1, 4)); add(F.glass(12.6, 15.95, 4.6, 0.1)); add(F.glass(25.45, 10.4, 0.1, 4));
  return items;
}

function Shell() {
  return (
    <g>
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
      {/* allée centrale */}
      <polygon points={flat(0, CORRIDOR - 0.55, W, 1.1, 0.004)} style={{ fill: '#d9c9ab' }} />
      {ROOMS.map((r) => <FloorText key={r.label} x={r.labelAt.x} y={r.labelAt.y} size={11} fill={`color-mix(in srgb, ${r.color} 75%, black)`}>{r.label}</FloorText>)}
      {/* murs du fond, plinthes */}
      {boxFaces({ x: -0.3, y: -0.3, w: 0.3, d: D + 0.3, h: 3, color: '#f4efe6' })}
      {boxFaces({ x: 0, y: -0.3, w: W, d: 0.3, h: 3, color: '#f4efe6' })}
      <polygon points={flat(0, 0, W, 0.06, 0.006)} style={{ fill: '#cbb894' }} />
      {/* fenêtres */}
      {[[9, 3.4], [13.7, 3.4], [18.4, 3.4], [23.1, 3.4]].map(([x, w]) => (
        <g key={x}>
          {boxFaces({ x: x!, y: -0.32, w: w!, d: 0.04, h: 1.3, z: 1.2, color: '#9fd8ff', top: '#9fd8ff' })}
          <line x1={P(x! + w! / 2, -0.28, 1.2)[0]} y1={P(x! + w! / 2, -0.28, 1.2)[1]} x2={P(x! + w! / 2, -0.28, 2.5)[0]} y2={P(x! + w! / 2, -0.28, 2.5)[1]} stroke="white" strokeWidth="2" />
        </g>
      ))}
      {/* logo AyLabs */}
      <rect transform={wallMatrix(29.1, -0.3, 2.65)} width={4 * T} height={1.55 * T} rx="6" fill="#ffffff" opacity="0.92" />
      <image href="/aylabs-logo.svg" transform={wallMatrix(29.35, -0.3, 2.45)} width={3.5 * T} height={1.32 * T} preserveAspectRatio="xMidYMid meet" />
      {/* cadres au mur de gauche (maison) */}
      {[12, 14.5].map((y, i) => (
        <g key={y}>
          {boxFaces({ x: -0.32, y, w: 0.04, d: 1.6, h: 1.1, z: 1.3, color: i ? '#f4a261' : '#38bdf8', top: '#fff' })}
        </g>
      ))}
    </g>
  );
}

// ─── la simulation ───
type Step =
  | { k: 'walk'; to: Pt }
  | { k: 'sit' }
  | { k: 'talk'; ms: number; with: string; host?: string }
  | { k: 'meet'; with: string; ms: number }
  | { k: 'pause'; ms: number };

/** État d'un agent. Pendant une marche, il va de `from` (à t0) à `pos` (à t1) : sa position se calcule à chaque image,
 * jamais par une transition CSS, qui sauterait à l'arrivée chaque fois que le tri par profondeur déplace le personnage. */
interface Runtime { pos: Pt; from: Pt; t0: number; t1: number; posture: Posture; mood: Mood; steps: Step[]; started: boolean; stepEnd?: number; with?: string; hostUntil?: number; ready?: boolean; flip: boolean }

/** Position d'un agent à l'instant `now`. */
export function where(r: Pick<Runtime, 'pos' | 'from' | 't0' | 't1'>, now: number): Pt {
  if (now >= r.t1 || r.t1 <= r.t0) return r.pos;
  const k = Math.max(0, (now - r.t0) / (r.t1 - r.t0));
  return { x: r.from.x + (r.pos.x - r.from.x) * k, y: r.from.y + (r.pos.y - r.from.y) * k };
}
interface Ev { at: number; text: string }

const SPEED = 2.2; // cases par seconde
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const corridor = (x: number): Pt => ({ x, y: CORRIDOR });
const leave = (p: Post): Pt[] => [p.exit, corridor(p.exit.x)];
const back = (p: Post): Pt[] => [corridor(p.exit.x), p.exit, p.seat];
const walks = (pts: Pt[]): Step[] => pts.map((to) => ({ k: 'walk', to }));

function postOf(a: Agent, i: number): Post {
  return POSTS[a.id] ?? post(3 + i * 1.2, 13, 3 + i * 1.2, 13.8, 'maison');
}

function useLab(agents: Agent[], simulate: boolean) {
  const key = agents.map((a) => a.id).join(',');
  const posts = useMemo(() => Object.fromEntries(agents.map((a, i) => [a.id, postOf(a, i)])), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const awake = (a: Agent) => exists(a.state);
  const rt = useRef<Record<string, Runtime>>({});
  const [, render] = useState(0);
  const [events, setEvents] = useState<Ev[]>([]);
  const byId = (id: string) => agents.find((a) => a.id === id);

  // chacun à son poste (une seule fois par agent : jamais de retour brutal au centre)
  for (const a of agents) {
    if (!rt.current[a.id]) rt.current[a.id] = { pos: posts[a.id]!.seat, from: posts[a.id]!.seat, t0: 0, t1: 0, posture: 'sit', mood: awake(a) ? 'idle' : 'sleep', steps: [], started: false, flip: false };
  }

  useEffect(() => {
    if (!simulate) {
      // simulation coupée : chacun retourne s'asseoir à son poste ; seules les vraies demandes font bouger
      for (const a of agents) {
        const r = rt.current[a.id]!, seat = posts[a.id]!.seat;
        Object.assign(r, { pos: seat, from: seat, t0: 0, t1: 0, posture: 'sit', mood: awake(a) ? 'idle' : 'sleep', steps: [], started: false, stepEnd: undefined, with: undefined, hostUntil: undefined, ready: false });
      }
      render((n) => n + 1);
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const log = (text: string) => setEvents((e) => [{ at: Date.now(), text }, ...e].slice(0, 8));

    const step = (now: number) => {
      for (const a of agents) {
        const r = rt.current[a.id]!;
        if (r.hostUntil && now > r.hostUntil) { r.hostUntil = undefined; r.with = undefined; if (r.mood === 'talk') r.mood = 'idle'; }
        let guard = 0;
        while (r.steps.length && guard++ < 5) {
          const s = r.steps[0]!;
          if (!r.started) {
            r.started = true;
            if (s.k === 'walk') {
              const here = where(r, now);
              const ms = Math.max(250, (dist(here, s.to) / SPEED) * 1000);
              r.flip = P(s.to.x, s.to.y)[0] < P(here.x, here.y)[0];
              r.from = here; r.pos = s.to; r.t0 = now; r.t1 = now + ms;
              r.posture = 'stand'; r.mood = 'walk'; r.stepEnd = r.t1;
            } else if (s.k === 'sit') {
              r.posture = 'sit'; r.mood = awake(a) ? 'idle' : 'sleep'; r.stepEnd = now;
            } else if (s.k === 'pause') {
              r.mood = 'idle'; r.stepEnd = now + s.ms;
            } else if (s.k === 'talk') {
              r.mood = 'talk'; r.with = s.with; r.stepEnd = now + s.ms;
              const h = s.host ? rt.current[s.host] : undefined;
              if (h) { h.mood = 'talk'; h.with = a.id; h.hostUntil = r.stepEnd; }
            } else if (s.k === 'meet') {
              r.ready = true; r.mood = 'idle'; r.posture = 'sit';
              const o = rt.current[s.with];
              if (o?.ready && o.steps[0]?.k === 'meet') {
                const end = now + s.ms;
                r.stepEnd = end; o.stepEnd = end;
                r.mood = 'talk'; o.mood = 'talk'; r.with = s.with; o.with = a.id;
              } else r.stepEnd = undefined;
            }
          }
          if (r.stepEnd === undefined || now < r.stepEnd) break;
          if (s.k === 'talk' || s.k === 'meet') { r.with = undefined; r.ready = false; r.mood = 'idle'; }
          if (s.k === 'walk') r.mood = 'idle';
          r.steps.shift(); r.started = false; r.stepEnd = undefined;
        }
      }
    };

    const plan = () => {
      const now = Date.now();
      const free = agents.filter((a) => {
        const r = rt.current[a.id]!;
        return awake(a) && !r.steps.length && !r.hostUntil && r.posture === 'sit';
      });
      const busy = agents.filter((a) => rt.current[a.id]!.steps.length).length;
      if (busy >= 3 || !free.length || Math.random() > 0.55) return;

      // un café, seul
      if (Math.random() < 0.18) {
        const a = free[Math.floor(Math.random() * free.length)]!;
        const p = posts[a.id]!;
        const spot = CAFE[Math.floor(Math.random() * CAFE.length)]!;
        if (agents.some((o) => { const r = rt.current[o.id]!; return r.steps.some((s) => s.k === 'walk' && dist(s.to, spot) < 0.2); })) return;
        rt.current[a.id]!.steps = [...walks([...leave(p), corridor(CAFE_LANE), { x: CAFE_LANE, y: spot.y }, spot]), { k: 'pause', ms: 5000 + Math.random() * 3000 },
          ...walks([{ x: CAFE_LANE, y: spot.y }, corridor(CAFE_LANE), ...back(p)]), { k: 'sit' }];
        log(`${a.name} va se chercher un café`);
        return;
      }

      // une discussion : collègues d'abord
      const pairs: [Agent, Agent][] = [];
      for (const a of free) for (const b of free) {
        if (a.id >= b.id) continue;
        const linked = a.with?.includes(b.id) || b.with?.includes(a.id) || a.chef === b.id || b.chef === a.id;
        if (linked || Math.random() < 0.15) pairs.push([a, b]);
      }
      const pick = pairs[Math.floor(Math.random() * pairs.length)];
      if (!pick) return;
      const [a, b] = Math.random() < 0.5 ? pick : [pick[1], pick[0]];
      const pa = posts[a.id]!, pb = posts[b.id]!;
      const talk = 6500 + Math.random() * 3500;
      if (pa.room === pb.room || (DESKS[a.id] && DESKS[b.id] && Math.abs(pa.seat.y - pb.seat.y) < 4 && Math.abs(pa.seat.x - pb.seat.x) < 7)) {
        // a se lève et va au bureau de b
        const spot = { x: pb.seat.x + 0.75, y: pb.seat.y + 0.1 };
        rt.current[a.id]!.steps = [...walks([...leave(pa), corridor(pb.exit.x), pb.exit, spot]), { k: 'talk', ms: talk, with: b.id, host: b.id },
          ...walks([pb.exit, corridor(pb.exit.x), ...back(pa)]), { k: 'sit' }];
        log(`${a.name} passe voir ${b.name}`);
      } else {
        // réunion : une seule à la fois, chacun prend une chaise
        if (agents.some((o) => rt.current[o.id]!.steps.some((st) => st.k === 'meet'))) return;
        const seats = [...MEETING].sort(() => Math.random() - 0.5);
        if (seats.length < 2) return;
        const [sa, sb] = [seats[0]!, seats[1]!];
        for (const [who, p, s, other] of [[a, pa, sa, b], [b, pb, sb, a]] as const) {
          const path = toMeeting(s);
          rt.current[who.id]!.steps = [...walks([...leave(p), ...path]), { k: 'meet', with: other.id, ms: talk + 2000 },
            ...walks([...path.slice(0, -1).reverse(), ...back(p)]), { k: 'sit' }];
        }
        log(`${a.name} et ${b.name} se retrouvent en salle de réunion`);
      }
      void now;
    };

    // une boucle par image : les étapes avancent toutes les 150 ms, l'image se redessine tant que quelqu'un marche
    let raf = 0, lastStep = 0, lastPlan = Date.now(), wasBusy = true;
    const frame = () => {
      const now = Date.now();
      let dirty = false;
      if (now - lastStep > 150) {
        step(now); lastStep = now;
        // on ne redessine que si quelqu'un bouge (et une dernière fois quand tout le monde s'est rassis)
        const busyNow = agents.some((a) => rt.current[a.id]!.steps.length || rt.current[a.id]!.hostUntil);
        dirty = busyNow || wasBusy; wasBusy = busyNow;
      }
      if (simulate && now - lastPlan > 2500) { plan(); lastPlan = now; }
      if (dirty || agents.some((a) => rt.current[a.id]!.t1 > now - 100)) render((n) => n + 1);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [key, simulate]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Une vraie demande : le Standardiste se lève, va porter la demande au bureau de l'agent, puis revient.
   * `sender` : un autre agent passe la main (le Développeur va voir le Déployeur pour la mise en ligne).
   */
  const deliver = (to: string[], sender?: string) => {
    const s = sender ? byId(sender) : agents.find((a) => a.kind === 'standard'), crew = to.filter((id) => id !== s?.id && byId(id));
    if (!s || !crew.length || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ps = posts[s.id]!, r = rt.current[s.id]!;
    // il passe d'un bureau à l'autre, puis revient à l'accueil
    let route: Step[] = [], from = leave(ps);
    for (const id of crew) {
      const pb = posts[id]!, spot = { x: pb.seat.x + 0.75, y: pb.seat.y + 0.1 };
      route = [...route, ...walks([...from, corridor(pb.exit.x), pb.exit, spot]), { k: 'talk', ms: crew.length > 1 ? 2500 : 3500, with: id, host: id }];
      from = [pb.exit];
    }
    r.steps = [...route, ...walks([...from, corridor(from[0]!.x), ...back(ps)]), { k: 'sit' }];
    r.started = false; r.stepEnd = undefined;
    const names = crew.map((id) => byId(id)!.name);
    setEvents((e) => [{ at: Date.now(), text: `${s.name} ${sender ? 'passe la main' : 'passe ta demande'} à ${names.length > 1 ? names.slice(0, -1).join(', ') + ' et ' + names.at(-1) : names[0]}` }, ...e].slice(0, 8));
  };
  /** Une ligne du journal (étapes d'un vrai travail). */
  const note = (text: string) => setEvents((e) => [{ at: Date.now(), text }, ...e].slice(0, 8));

  return { rt: rt.current, events, byId, deliver, note };
}

// ─── la page ───
const MIN_X = P(0, D)[0] - 40, MAX_X = P(W, 0)[0] + 40, MIN_Y = P(0, 0, 3.3)[1] - 20, MAX_Y = P(W, D)[1] + 0.45 * T + 24;
const VB = `${MIN_X} ${MIN_Y} ${MAX_X - MIN_X} ${MAX_Y - MIN_Y}`;
/** Sur téléphone, la scène prend toute la hauteur et se parcourt du doigt de gauche à droite. */
const MOBILE = '(max-width: 767px)';

export function Labo() {
  const { data: team, error } = useTeam();
  if (error) return <Notice tone="warn">Impossible de charger l’équipe : {String((error as Error).message)}</Notice>;
  if (!team) return <Empty>Chargement du labo…</Empty>;
  return <Scene agents={team.agents} team={team} />;
}

const SIM_KEY = 'qg-aylabs:labo-simulation';
/** Simulation des allées et venues : coupée par défaut, l'interrupteur s'en souvient. */
const savedSim = (): boolean => { try { return localStorage.getItem(SIM_KEY) === '1'; } catch { return false; } };

function Scene({ agents, team }: { agents: Agent[]; team: Team }) {
  const [picked, setPicked] = useState<string | null>(null);
  // où était l'agent cliqué (la fiche s'ouvre à côté de lui) ; celui que la souris survole (aperçu)
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [hover, setHover] = useState<{ id: string; el: Element } | null>(null);
  const [simulate, setSimulate] = useState(savedSim);
  const toggleSim = () => setSimulate((v) => { try { localStorage.setItem(SIM_KEY, v ? '0' : '1'); } catch { /* navigation privée */ } return !v; });
  const { rt, events, deliver, note } = useLab(agents, simulate);
  const [working, setWorking] = useState<string[]>([]);
  // qui travaille en ce moment, d'où que vienne la demande (Telegram, « Demander », fiche, labo)
  const { data: busyNow = [] } = useQuery({ queryKey: ['working'], queryFn: () => api<Working[]>('/api/working'), refetchInterval: 4000 });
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

  // personnages et meubles, du fond vers l'avant
  const people: Item[] = agents.map((a) => {
    const r = rt[a.id]!;
    const at = where(r, now);
    return { key: `agent-${a.id}`, depth: at.x + at.y + (r.posture === 'sit' ? 0.05 : 0.3), node: <Bot agent={a} r={r} at={at} working={working.includes(a.id) || !!doing(a.id)} doing={doing(a.id)} copies={busyNow.filter((w) => w.agent === a.id).length} onOpen={(el) => { setAnchor(el.getBoundingClientRect()); setPicked(a.id); setHover(null); }}
      onHover={(el) => setHover(el ? { id: a.id, el } : null)} /> };
  });
  const scene = [...furniture, ...people].sort((p, q) => p.depth - q.depth);
  const busy = agents.filter((a) => rt[a.id]!.steps.length || rt[a.id]!.hostUntil).length;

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
            {agents.filter((a) => exists(a.state)).length} agents en place · {agents.filter((a) => !exists(a.state)).length} proposés qui dorment
            {simulate ? ` · ${busy ? `${busy} en vadrouille` : 'tout le monde à son poste'} (simulé)` : ''}
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-panel/80 p-1.5 shadow backdrop-blur">
          <button type="button" role="switch" aria-checked={simulate} onClick={toggleSim}
            className={cx('btn gap-1.5 !px-2.5', simulate && 'btn-primary')} title="Les agents se lèvent, se parlent, vont au café (simulé)">
            {simulate ? <Pause size={14} /> : <Play size={14} />} Simulation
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
          <p className="mt-2 text-[11px] text-faint">Simulé tant que le moteur du Mac n’est pas branché.</p>
        </aside>
      )}
    </div>
  );
}

/** Un agent dans le labo : son personnage, son étiquette, sa bulle quand il parle. */
function Bot({ agent, r, at, onOpen, onHover, working, doing, copies = 0 }: { agent: Agent; r: Runtime; at: Pt; onOpen: (el: Element) => void; onHover: (el: Element | null) => void; working?: boolean; doing?: Working; copies?: number }): ReactNode {
  // il travaille sur ta demande : bulle « … » à son poste
  const mood: Mood = working && r.mood !== 'walk' ? 'talk' : r.mood;
  const [sx, sy] = P(at.x, at.y);
  const scale = 0.4;
  const Icon = iconOf(agent.id);
  const label = agent.name;
  const tagW = label.length * 6.1 + 26;
  const head = r.posture === 'sit' ? -36 : -46;
  return (
    <g className="labo-bot cursor-pointer" onClick={(e) => onOpen(e.currentTarget)} role="button" aria-label={`${agent.name}, ${agent.role}`}
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') onHover(e.currentTarget); }} onPointerLeave={() => onHover(null)}
      transform={`translate(${sx.toFixed(2)} ${sy.toFixed(2)})`}>
      <g transform={`translate(${-50 * scale * (r.flip ? -1 : 1)} ${-104 * scale}) scale(${r.flip ? -scale : scale} ${scale})`}>
        <CharacterArt color={agent.color} look={agent.look} mood={mood} posture={r.posture} uid={agent.id} />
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
